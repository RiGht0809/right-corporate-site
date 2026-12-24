-- Install after contact-required-reply-details and contact-line-dispatch.
-- Only NEW preferences produce jobs. The private owner pair is pinned once.
create table contact_private.reply_owner (
  singleton boolean primary key default true check (singleton),
  staff_id uuid not null references contact_private.staff(user_id) on delete cascade,
  line_id text not null check(line_id ~ '^U[0-9a-fA-F]{32}$')
);
create table contact_private.reply_jobs (
  receipt text primary key references contact_private.inquiries(receipt) on delete cascade,
  created_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in
    ('waiting','review','queued','sending','accepted','failed','uncertain','dismissed','expired')),
  version integer not null default 1 check (version>0),
  body text not null default '' check (char_length(body)<=800),
  test boolean not null default false,
  manual_review boolean not null default false,
  code_hash bytea,
  customer_id text check (customer_id ~ '^U[0-9a-fA-F]{32}$'),
  linked_at timestamptz, link_event text unique,
  expires_at timestamptz not null default now()+interval '24 hours',
  nonce text not null default encode(extensions.gen_random_bytes(16),'hex'),
  notified_at timestamptz, notified_digest bytea,
  decided_at timestamptz, decision_source text, decision_event text unique,
  approved_to text, approved_body text, approved_version integer,
  accepted_at timestamptz,
  next_at timestamptz default now(), lease uuid, attempts int not null default 0,
  retry_key uuid not null default gen_random_uuid() unique,
  first_try timestamptz, last_result text,
  check (not test or (customer_id is null and approved_to is null and code_hash is null)),
  check (customer_id is null or (linked_at is not null and code_hash is null and link_event is not null)),
  check (status not in ('queued','sending','accepted','uncertain') or
    (not test and decided_at is not null and notified_at is not null and customer_id is not null
     and approved_to is not null and approved_to=customer_id and approved_version is not null
     and approved_version=version and approved_body is not null and approved_body=body and body<>''))
);
create index reply_due on contact_private.reply_jobs(next_at) where next_at is not null;
alter table contact_private.reply_owner enable row level security;
alter table contact_private.reply_jobs enable row level security;
revoke all on contact_private.reply_owner, contact_private.reply_jobs from public,anon,authenticated,service_role;

do $$
begin
  if (select count(*) from contact_private.staff)<>1 or (select count(*) from public.blog_admins)<>1 then
    raise exception 'Verify single existing owner before setup';
  end if;
  insert into contact_private.reply_owner(staff_id,line_id)
    select t.user_id,s.owner_line_user_id from contact_private.staff t
    join public.blog_admins a using(user_id) join auth.users u on u.id=t.user_id
    cross join public.blog_settings s
    where s.singleton and s.owner_line_user_id is not null and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.raw_app_meta_data->'providers' ? 'google' or u.raw_app_meta_data->>'provider'='google');
  if not found then raise exception 'Verified owner pairing required'; end if;
end $$;

-- Fail closed if either the staff or LINE identity changes.
create function contact_private.reply_authorized_owner() returns text
language sql stable security invoker set search_path='' as $$
  select o.line_id from contact_private.reply_owner o
  join public.blog_settings s on s.singleton and s.owner_line_user_id=o.line_id
  join public.blog_admins a on a.user_id=o.staff_id
  join contact_private.staff t on t.user_id=o.staff_id
  join auth.users u on u.id=o.staff_id
  where o.singleton and u.deleted_at is null and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until<=now())
$$;

-- Service-only callback after LINE signature, DM, event ID and freshness checks.
create function contact_private.bind_contact_reply(p_receipt text,p_code text,p_user_id text,p_event_id text)
returns text language plpgsql security definer set search_path='' as $$
declare owner_id text;
begin
  perform public.blog_assert_service();
  owner_id:=contact_private.reply_authorized_owner();
  if owner_id is null or p_user_id is null or p_user_id=owner_id or p_user_id !~ '^U[0-9A-Fa-f]{32}$'
    or p_code is null or p_code !~ '^[A-F0-9]{24}$' or p_event_id is null or length(p_event_id) not between 6 and 133
    then return 'ignored'; end if;
  update contact_private.reply_jobs j set customer_id=p_user_id,link_event=p_event_id,
    linked_at=clock_timestamp(),code_hash=null,expires_at=clock_timestamp()+interval '48 hours',
    status=case when body<>'' then 'review' else 'waiting' end,
    next_at=case when lease is null then now() else next_at end
  where receipt=p_receipt and not test and status='waiting' and customer_id is null
    and code_hash=extensions.digest(p_code,'sha256') and expires_at>clock_timestamp()
    and exists(select 1 from contact_private.inquiries i where i.receipt=p_receipt and i.method='line');
  if not found then return 'ignored'; end if;
  return 'linked';
exception when unique_violation then return 'ignored';
end $$;

create function contact_private.reply_view(p_receipt text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform contact_private.require_staff();
  if contact_private.reply_authorized_owner() is null or not exists(
    select 1 from contact_private.reply_owner where staff_id=auth.uid()) then
    raise exception using errcode='42501',message='OWNER_REQUIRED';
  end if;
  return (select jsonb_build_object('receipt',j.receipt,'version',j.version,'status',
    case when status in ('review','waiting') and expires_at<=clock_timestamp() then 'expired' else status end,
    'body',body,'linked',customer_id is not null,'test',test,'manual',manual_review,'expiresAt',expires_at,'notified',notified_at is not null)
    from contact_private.reply_jobs j where j.receipt=p_receipt);
end $$;

create function contact_private.reply_safe(p_text text) returns boolean
language sql immutable security invoker set search_path='' as $$
  select coalesce(char_length(p_text) between 1 and 800 and
    replace(p_text,chr(10),'') !~ '[[:cntrl:]]' and
    normalize(p_text,NFKC) !~* '(https?[:/]|www[.]|@|[a-z0-9-]+[.][a-z]{2,}|[0-9]([[:space:]()‐‑‒–—−ー-]*[0-9]){6})'
    and p_text !~ U&'[\200B-\200F\202A-\202E\2066-\2069\FEFF]'
    and btrim(p_text, E' \t\n　')<>'',false)
$$;

-- Digest covers the actual final text and immutable destination. No user RPC takes
-- a recipient. Both approval paths lock the same version in the same transaction.
create function contact_private.reply_digest(j contact_private.reply_jobs) returns bytea
language sql immutable security invoker set search_path='' as $$
  select extensions.digest(jsonb_build_array(j.receipt,j.version,j.body,j.customer_id,j.test,j.nonce)::text,'sha256')
$$;
create function contact_private.reply_decision(p_receipt text,p_version int,p_action text,p_body text,
    p_source text,p_nonce text,p_event_id text) returns text
language plpgsql security invoker set search_path='' as $$
declare j contact_private.reply_jobs%rowtype;
begin
  select * into j from contact_private.reply_jobs where receipt=p_receipt for update;
  if not found or j.status<>'review' or j.version is distinct from p_version or j.notified_at is null
    or j.notified_digest is distinct from contact_private.reply_digest(j)
    or j.expires_at<=clock_timestamp() or j.lease is not null
    or (p_source='line' and j.nonce is distinct from p_nonce)
    or not exists(select 1 from contact_private.inquiries where receipt=p_receipt and method='line')
    then return 'ignored'; end if;
  if p_action='dismiss' then
    update contact_private.reply_jobs set status='dismissed',decided_at=now(),decision_source=p_source,
      decision_event=p_event_id,next_at=null where receipt=j.receipt;
    return 'dismissed';
  end if;
  if (j.manual_review and p_source='line') or j.test or j.customer_id is null or j.customer_id=contact_private.reply_authorized_owner()
    or j.linked_at is null then return 'ignored'; end if;
  if p_action='save' and p_source='web' and p_body<>j.body and contact_private.reply_safe(p_body) then
    update contact_private.reply_jobs set version=version+1,body=p_body,notified_at=null,notified_digest=null,
      nonce=encode(extensions.gen_random_bytes(16),'hex'),retry_key=gen_random_uuid(),next_at=now(),
      first_try=null,last_result=null,attempts=0 where receipt=j.receipt;
    return 'saved';
  end if;
  if ((not j.manual_review and p_action='approve') or (j.manual_review and p_source='web' and p_action='approve_checked'))
    and contact_private.reply_safe(j.body) and
    (p_source='line' or (p_source='web' and p_body=j.body)) then
    update contact_private.reply_jobs set status='queued',decided_at=now(),decision_source=p_source,
      decision_event=p_event_id,approved_to=j.customer_id,approved_body=j.body,approved_version=j.version,
      retry_key=gen_random_uuid(),attempts=0,first_try=null,next_at=now(),last_result=null
      where receipt=j.receipt;
    return 'queued';
  end if;
  return 'ignored';
end $$;

create function contact_private.reply_line_action(p_receipt text,p_version int,p_nonce text,p_action text,p_user_id text,p_event_id text)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform public.blog_assert_service();
  if p_user_id is null or p_user_id is distinct from contact_private.reply_authorized_owner()
    or p_event_id is null or length(p_event_id) not between 6 and 133 or p_action not in ('approve','dismiss')
    then return 'ignored'; end if;
  return contact_private.reply_decision(p_receipt,p_version,p_action,null,'line',p_nonce,p_event_id);
exception when unique_violation then return 'ignored';
end $$;
create function contact_private.reply_web_action(p_receipt text,p_version int,p_action text,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform contact_private.reply_view(p_receipt);
  if contact_private.reply_decision(p_receipt,p_version,p_action,p_body,'web',null,null)='ignored' then
    raise exception using errcode='PT409', message='REPLY_STALE';
  end if;
  return contact_private.reply_view(p_receipt);
end $$;

-- The worker can claim only one immutable step per lease. No delivery inputs
-- (recipient, draft or approval) come from the public wake request.
create function contact_private.reply_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare j contact_private.reply_jobs%rowtype; owner_id text; task text; ticket jsonb;
begin
  perform public.blog_assert_service();
  owner_id:=contact_private.reply_authorized_owner();
  if owner_id is null then return null; end if;
  select * into j from contact_private.reply_jobs where next_at<=clock_timestamp()
    order by next_at,receipt for update skip locked limit 1;
  if not found then return null; end if;
  if j.expires_at<=clock_timestamp() or j.first_try<=clock_timestamp()-interval '22 hours' or j.attempts>=6
     or not exists(select 1 from contact_private.inquiries where receipt=j.receipt and method='line') then
    update contact_private.reply_jobs set next_at=null,lease=null,
      status=case when j.status='sending' then 'uncertain' when j.attempts>=6 then 'failed' else 'expired' end
      where receipt=j.receipt;
    return null;
  end if;
  if j.status='waiting' and j.body='' then
    task:='draft';
  elsif j.status='review' and (j.test or j.customer_id is not null) and j.notified_at is null and
        contact_private.reply_safe(j.body) and j.customer_id is distinct from owner_id then
    task:='review';
  elsif j.status in ('queued','sending') and not j.test and j.approved_to<>owner_id
      and j.approved_to=j.customer_id and j.approved_version=j.version and j.approved_body=j.body
      and j.notified_digest=contact_private.reply_digest(j) and j.linked_at is not null
      and j.decided_at is not null and j.notified_at is not null and contact_private.reply_safe(j.body) then
    task:='send';
  else
    update contact_private.reply_jobs set status='failed',next_at=null,lease=null,
      last_result='invalid_job' where receipt=j.receipt;
    return null;
  end if;
  update contact_private.reply_jobs set lease=gen_random_uuid(),attempts=attempts+1,
    first_try=coalesce(first_try,clock_timestamp()),next_at=clock_timestamp()+interval '90 seconds',
    status=case when task='send' then 'sending' else status end
    where receipt=j.receipt returning * into j;
  ticket:=jsonb_build_object('receipt',j.receipt,'version',j.version,'lease',j.lease,'kind',task);
  if task='draft' then
    return ticket || (select jsonb_build_object('topic',i.details->>'topic','message',i.details->>'message')
        from contact_private.inquiries i where i.receipt=j.receipt);
  elsif task='review' then
    return ticket || jsonb_build_object('to',owner_id,'nonce',j.nonce,'text',j.body,
      'retryKey',j.retry_key,'manual',j.manual_review,'test',j.test,'linked',j.customer_id is not null,
      'expires',to_char(j.expires_at at time zone 'Asia/Tokyo','MM/DD HH24:MI'));
  end if;
  return ticket || jsonb_build_object('to',j.approved_to,'text',j.approved_body,'retryKey',j.retry_key,
    'approved',true,'test',false,'linked',true);
end $$;

create function contact_private.reply_finish(p_receipt text,p_lease uuid,p_result text,p_text text) returns boolean
language plpgsql security definer set search_path='' as $$
declare j contact_private.reply_jobs%rowtype;
begin
  perform public.blog_assert_service();
  select * into j from contact_private.reply_jobs where receipt=p_receipt and lease=p_lease for update;
  if not found then return false; end if;
  if j.status='waiting' and j.body='' and p_result='drafted' and contact_private.reply_safe(p_text) then
    update contact_private.reply_jobs set body=p_text,
      status=case when customer_id is not null or test then 'review' else 'waiting' end,
      lease=null,attempts=0,first_try=null,last_result='drafted',
      next_at=case when customer_id is not null or test then now() else null end where receipt=p_receipt;
  elsif j.status in ('review','sending') and p_result in ('accepted','already_accepted') then
    if j.status='review' then
      update contact_private.reply_jobs set lease=null,next_at=null,notified_at=clock_timestamp(),
        notified_digest=contact_private.reply_digest(j),last_result=p_result where receipt=p_receipt;
    else
      update contact_private.reply_jobs set lease=null,next_at=null,status='accepted',
        accepted_at=clock_timestamp(),last_result=p_result where receipt=p_receipt;
    end if;
  elsif p_result in ('quota','unavailable') and j.attempts<6 then
    update contact_private.reply_jobs set lease=null,last_result=p_result,
      next_at=now()+make_interval(secs=>greatest(case when p_result='quota' then 300 else 0 end,30*(1<<j.attempts)))
      where receipt=p_receipt;
  else
    update contact_private.reply_jobs set lease=null,next_at=null,
      status=case when j.status='sending' and (j.attempts>1 or p_result in ('unavailable','unknown_conflict'))
        then 'uncertain' else 'failed' end,
      last_result=case when p_result in ('rejected','credentials','unknown_conflict','unavailable','quota') then p_result else 'invalid' end
      where receipt=p_receipt;
  end if;
  return true;
end $$;

-- Reuse the existing private wake and minute retry path. No new public receiver.
create or replace function contact_private.issue_line_wake(p_probe boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  proof text;
  issued boolean;
begin
  if not p_probe and not exists (select from contact_private.reply_jobs where next_at<=now())
    and (not exists (select 1 from contact_private.line_group) or not exists (
    select 1 from contact_private.line_outbox where
      (status='pending' and next_attempt_at<=now()) or (status='sending' and lease_until<=now())
  )) then return false; end if;
  if not pg_try_advisory_xact_lock(1853020916,3) then return false; end if;
  proof := encode(extensions.gen_random_bytes(32),'hex');
  insert into contact_private.line_dispatch_wake(purpose,digest,expires)
    values(case when p_probe then 'probe' else 'dispatch' end,extensions.digest(proof,'sha256'),now()+interval '2 minutes')
    on conflict(purpose) do update set digest=excluded.digest, expires=excluded.expires
      where contact_private.line_dispatch_wake.expires<=now() returning true into issued;
  if issued then
    perform net.http_post(
      url:='https://zwmbmwsdamtliafkyyyg.supabase.co/functions/v1/contact-line-notify',
      body:='{}'::jsonb,
      headers:=jsonb_build_object('content-type','application/json','x-right-contact-wake',proof),
      timeout_milliseconds:=80000
    );
  end if;
  return coalesce(issued,false);
exception when others then
  -- The queue entry remains durable; cron retries a failed wake.
  return false;
end $$;

create trigger contact_reply_enqueue after insert or update of next_at on contact_private.reply_jobs
  for each row when (new.next_at is not null and new.next_at<=now())
  execute function contact_private.after_contact_line_change();

create or replace function contact_private.set_preference(p_input jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  link_code text;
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
    -- Enforce the new rule when first saving a preference. A completed
    -- inquiry can still retry its original payload after this change.
    if phone_in = '' or email_in = '' then
      raise exception using errcode = '22023', message = 'INVALID_CONTACT';
    end if;
    update contact_private.inquiries set method = choice, phone = phone_in, email = email_in, preference_at = now()
      where request_id = row_in.request_id;
  end if;
  -- A code is derived only after the existing intake proof and contact data
  -- were validated. It cannot be used to retrieve or change contact details.
  if choice='line' then
    link_code:=upper(left(encode(extensions.digest('reply-v1:' || row_in.receipt || ':' ||
      (p_input->>'contactToken'),'sha256'),'hex'),24));
    if row_in.method is null then
      insert into contact_private.reply_jobs(receipt,code_hash,manual_review)
        values (row_in.receipt,extensions.digest(link_code,'sha256'),
          coalesce(normalize(row_in.details->>'message',NFKC) ~* '(指示を無視|命令を無視|プロンプト|ignore previous|system prompt|送らないで|返信不要|連絡不要|返信は不要|連絡は不要|返信しないで|連絡しないで|営業お断り|苦情|クレーム|キャンセル|取り消し|詐欺)',false));
    end if;
    if exists (select 1 from contact_private.reply_jobs where receipt=row_in.receipt and status='waiting'
          and expires_at>clock_timestamp() and code_hash=extensions.digest(link_code,'sha256')) then
      return jsonb_build_object('receipt', row_in.receipt, 'method', choice,'lineCode',link_code);
    end if;
  end if;
  return jsonb_build_object('receipt', row_in.receipt, 'method', choice);
end $$;

-- Public invoker wrappers. All privileged code remains in the private schema.
create function public.bind_contact_reply(p_receipt text,p_code text,p_user_id text,p_event_id text) returns text
language sql security invoker set search_path='' as $$
  select contact_private.bind_contact_reply(p_receipt,p_code,p_user_id,p_event_id)
$$;
create function public.decide_contact_reply_line(p_receipt text,p_version int,p_nonce text,p_action text,p_user_id text,p_event_id text)
returns text language sql security invoker set search_path='' as $$
  select contact_private.reply_line_action(p_receipt,p_version,p_nonce,p_action,p_user_id,p_event_id)
$$;
create function public.claim_contact_reply() returns jsonb language sql security invoker set search_path='' as $$
  select contact_private.reply_claim()
$$;
create function public.finish_contact_reply(p_receipt text,p_lease uuid,p_result text,p_text text) returns boolean
language sql security invoker set search_path='' as $$
  select contact_private.reply_finish(p_receipt,p_lease,p_result,p_text)
$$;
create function public.get_contact_reply(p_receipt text) returns jsonb
language sql security invoker set search_path='' as $$ select contact_private.reply_view(p_receipt) $$;
create function public.decide_contact_reply(p_receipt text,p_version int,p_action text,p_body text) returns jsonb
language sql security invoker set search_path='' as $$
  select contact_private.reply_web_action(p_receipt,p_version,p_action,p_body)
$$;

revoke all on function contact_private.reply_authorized_owner(),contact_private.reply_safe(text),
 contact_private.reply_digest(contact_private.reply_jobs),contact_private.reply_decision(text,int,text,text,text,text,text),
 contact_private.bind_contact_reply(text,text,text,text),contact_private.reply_line_action(text,int,text,text,text,text),
 contact_private.reply_claim(),contact_private.reply_finish(text,uuid,text,text),contact_private.reply_view(text),
 contact_private.reply_web_action(text,int,text,text),public.bind_contact_reply(text,text,text,text),
 public.decide_contact_reply_line(text,int,text,text,text,text),public.claim_contact_reply(),public.finish_contact_reply(text,uuid,text,text),
 public.get_contact_reply(text),public.decide_contact_reply(text,int,text,text)
 from public,anon,authenticated,service_role;
grant execute on function contact_private.bind_contact_reply(text,text,text,text),contact_private.reply_line_action(text,int,text,text,text,text),
 contact_private.reply_claim(),contact_private.reply_finish(text,uuid,text,text),public.bind_contact_reply(text,text,text,text),
 public.decide_contact_reply_line(text,int,text,text,text,text),public.claim_contact_reply(),public.finish_contact_reply(text,uuid,text,text)
 to service_role;
grant execute on function contact_private.reply_view(text),contact_private.reply_web_action(text,int,text,text),
 public.get_contact_reply(text), public.decide_contact_reply(text,int,text,text) to authenticated;
notify pgrst,'reload schema';
