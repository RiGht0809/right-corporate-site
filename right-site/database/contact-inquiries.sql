-- RiGht website contact intake. Apply once, after the existing site administrator setup.
begin;

create schema contact_private;
revoke all on schema contact_private from public, anon, authenticated, service_role;

create table contact_private.staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table contact_private.staff enable row level security;

-- Start with the single verified site owner. Adding a blog editor later does
-- not give that editor access to contact details.
do $$
begin
  if (select count(*) from public.blog_admins) = 1 then
    insert into contact_private.staff (user_id)
      select a.user_id from public.blog_admins a join auth.users u on u.id = a.user_id
      where u.email_confirmed_at is not null;
  end if;
  if not exists (select 1 from contact_private.staff) then
    raise exception 'A verified site owner must be identified before opening intake';
  end if;
end $$;

create table contact_private.inquiries (
  request_id uuid primary key,
  receipt text unique not null check (receipt ~ '^RGT-[0-9A-F]{16}$'),
  created_at timestamptz not null default now(),
  details jsonb not null,
  token_hash bytea not null,
  method text check (method in ('line','phone','email')),
  phone text not null default '',
  email text not null default '',
  preference_at timestamptz,
  source_bucket text,
  consent_version text not null default '2026-12-05'
);
alter table contact_private.inquiries enable row level security;
create index contact_inquiry_received on contact_private.inquiries (created_at desc, receipt desc);
create index contact_inquiry_source_rate on contact_private.inquiries (source_bucket, created_at desc);
-- The notification is enqueued in the same transaction as the form itself,
-- regardless of whether/when the visitor chooses a reply method.
create table contact_private.line_outbox (
  receipt text primary key references contact_private.inquiries(receipt),
  created_at timestamptz not null default now(),
  retry_key uuid not null unique default gen_random_uuid(),
  status text not null default 'pending'
);
alter table contact_private.line_outbox enable row level security;
revoke all on all tables in schema contact_private from public, anon, authenticated, service_role;

create function contact_private.save_inquiry(p_input jsonb, p_source text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  id uuid;
  details_in jsonb;
  existing contact_private.inquiries%rowtype;
  bucket text;
  recent timestamptz := clock_timestamp() - interval '10 minutes';
  supplied_hash bytea;
  receipt_out text;
  field text;
  fields constant text[] := array['name','address','topic','message','preferredTime'];
begin
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text) > 24576
    or (p_input - (fields || array['requestId','contactToken','consent','website'])) <> '{}'::jsonb
    or not (p_input ?& array['requestId','contactToken','name','topic','message','consent'])
    or p_input->'consent' is distinct from 'true'::jsonb
    or jsonb_typeof(p_input->'contactToken') is distinct from 'string'
    or (p_input->>'contactToken') !~ '^[a-f0-9]{64}$'
    or jsonb_typeof(p_input->'requestId') is distinct from 'string'
    or (p_input->>'requestId') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    or (p_input ? 'website' and p_input->'website' <> '""'::jsonb) then
    raise exception using errcode = '22023', message = 'INVALID_CONTACT';
  end if;
  id := (p_input->>'requestId')::uuid;
  supplied_hash := extensions.digest(p_input->>'contactToken', 'sha256');
  details_in := '{}'::jsonb;
  foreach field in array fields loop
    if p_input ? field and jsonb_typeof(p_input->field) is distinct from 'string' then
      raise exception using errcode = '22023', message = 'INVALID_CONTACT';
    end if;
    details_in := details_in || jsonb_build_object(field,
      regexp_replace(coalesce(p_input->>field,''), '^[[:space:]　]+|[[:space:]　]+$', '', 'g'));
  end loop;
  if char_length(details_in->>'name') not between 1 and 100
    or char_length(details_in->>'address') > 250
    or char_length(details_in->>'message') not between 1 and 2000
    or char_length(details_in->>'preferredTime') > 160
    or (details_in->>'topic') not in ('売却','購入','相続','住み替え','賃貸','通信','その他') then
    raise exception using errcode = '22023', message = 'INVALID_CONTACT';
  end if;

  -- One short transaction serializes deduplication and the shared intake
  -- ceiling. Direct callers of the public RPC cannot bypass the shared ceiling.
  perform pg_advisory_xact_lock(1853020916, 1);
  select * into existing from contact_private.inquiries where request_id = id;
  if found then
    if existing.token_hash <> supplied_hash or existing.details <> details_in then
      raise exception using errcode = 'PT409', message = 'CONTACT_REQUEST_CONFLICT';
    end if;
    return jsonb_build_object('receipt', existing.receipt);
  end if;
  bucket := case when char_length(p_source) = 64 and p_source ~ '^[a-f0-9]{64}$' then p_source end;
  if (select count(*) from contact_private.inquiries where created_at >= recent) >= 100
    or (bucket is not null and (select count(*) from contact_private.inquiries
        where source_bucket = bucket and created_at >= recent) >= 6) then
    raise exception using errcode = 'PT429', message = 'CONTACT_RATE_LIMIT';
  end if;
  receipt_out := 'RGT-' || upper(encode(extensions.gen_random_bytes(8), 'hex'));
  insert into contact_private.inquiries (request_id, receipt, details, token_hash, source_bucket)
    values (id, receipt_out, details_in, supplied_hash, bucket);
  insert into contact_private.line_outbox (receipt) values (receipt_out);
  return jsonb_build_object('receipt', receipt_out);
end $$;

create function contact_private.set_preference(p_input jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  choice text := p_input->>'method';
  phone_in text := btrim(coalesce(p_input->>'phone', ''));
  email_in text := btrim(coalesce(p_input->>'email', ''));
  row_in contact_private.inquiries%rowtype;
begin
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text) > 4096
    or (p_input - array['receipt','contactToken','method','phone','email']) <> '{}'::jsonb
    or not (p_input ?& array['receipt','contactToken','method'])
    or jsonb_typeof(p_input->'receipt') is distinct from 'string' or (p_input->>'receipt') !~ '^RGT-[0-9A-F]{16}$'
    or jsonb_typeof(p_input->'contactToken') is distinct from 'string' or (p_input->>'contactToken') !~ '^[a-f0-9]{64}$'
    or jsonb_typeof(p_input->'method') is distinct from 'string' or choice not in ('line','phone','email')
    or (p_input ? 'phone' and jsonb_typeof(p_input->'phone') is distinct from 'string')
    or (p_input ? 'email' and jsonb_typeof(p_input->'email') is distinct from 'string')
    or char_length(phone_in) > 30 or char_length(email_in) > 254
    or (choice = 'phone' and phone_in = '') or (choice = 'email' and email_in = '')
    or (phone_in <> '' and regexp_replace(normalize(phone_in, NFKC), '[[:space:]()‐‑‒–—−ー-]', '', 'g') !~ '^\+?[0-9]{7,15}$')
    or coalesce(p_input->>'email','') ~ '[[:cntrl:]]'
    or (email_in <> '' and (char_length(split_part(email_in,'@',1)) > 64 or email_in !~
      '^[A-Za-z0-9_%+-]+([.][A-Za-z0-9_%+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$')) then
    raise exception using errcode = '22023', message = 'INVALID_CONTACT';
  end if;
  select * into row_in from contact_private.inquiries where receipt = p_input->>'receipt'
    and token_hash = extensions.digest(p_input->>'contactToken', 'sha256') for update;
  if not found then raise exception using errcode = 'PT404', message = 'INVALID_RECEIPT'; end if;
  if row_in.method is not null then
    if row_in.method <> choice or row_in.phone <> phone_in or row_in.email <> email_in then
      raise exception using errcode = 'PT409', message = 'CONTACT_ALREADY_COMPLETED';
    end if;
  else
    if row_in.created_at < clock_timestamp() - interval '7 days' then
      raise exception using errcode = 'PT410', message = 'CONTACT_PREFERENCE_EXPIRED';
    end if;
    update contact_private.inquiries set method = choice, phone = phone_in, email = email_in, preference_at = now()
      where request_id = row_in.request_id;
  end if;
  return jsonb_build_object('receipt', row_in.receipt, 'method', choice);
end $$;

create function contact_private.require_staff()
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.role() is distinct from 'authenticated' or auth.uid() is null
    or not exists (select 1 from contact_private.staff where user_id = auth.uid()) then
    raise exception using errcode = '42501', message = 'CONTACT_STAFF_REQUIRED';
  end if;
end $$;

create function contact_private.list_inquiries(p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  perform contact_private.require_staff();
  if p_offset is null or p_offset < 0 then raise exception using errcode = '22023', message = 'INVALID_PAGE'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('receipt', i.receipt, 'createdAt', i.created_at,
    'topic', i.details->>'topic', 'method', i.method) order by i.created_at desc, i.receipt desc), '[]'::jsonb)
    into result from (select receipt, created_at, details, method from contact_private.inquiries
                       order by created_at desc, receipt desc limit 25 offset p_offset) i;
  return result;
end $$;

create function contact_private.get_inquiry(p_receipt text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform contact_private.require_staff();
  return (select i.details || jsonb_build_object('receipt', i.receipt, 'createdAt', i.created_at,
      'method', i.method, 'phone', i.phone, 'email', i.email)
    from contact_private.inquiries i where i.receipt = p_receipt);
end $$;

-- The exposed functions run with caller privileges. Only the explicitly
-- granted procedures in the private schema can operate on the protected data.
create function public.submit_contact_inquiry(p_input jsonb, p_source text default null)
returns jsonb language sql security invoker set search_path = ''
as $$ select contact_private.save_inquiry(p_input, p_source) $$;
create function public.set_contact_preference(p_input jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select contact_private.set_preference(p_input) $$;
create function public.list_contact_inquiries(p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select contact_private.list_inquiries(p_offset) $$;
create function public.get_contact_inquiry(p_receipt text)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select contact_private.get_inquiry(p_receipt) $$;

revoke all on all functions in schema contact_private from public, anon, authenticated, service_role;
revoke all on function public.submit_contact_inquiry(jsonb,text), public.set_contact_preference(jsonb), public.list_contact_inquiries(integer),
  public.get_contact_inquiry(text) from public, anon, authenticated, service_role;
grant usage on schema contact_private to anon, authenticated;
grant execute on function public.submit_contact_inquiry(jsonb,text), contact_private.save_inquiry(jsonb,text),
  public.set_contact_preference(jsonb), contact_private.set_preference(jsonb) to anon, authenticated;
grant execute on function public.list_contact_inquiries(integer), public.get_contact_inquiry(text),
  contact_private.list_inquiries(integer), contact_private.get_inquiry(text) to authenticated;
notify pgrst, 'reload schema';
commit;
