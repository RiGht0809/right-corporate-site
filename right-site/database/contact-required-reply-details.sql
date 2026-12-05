-- Apply after contact-inquiries.sql. Existing receipts and permissions are preserved.
begin;

create or replace function contact_private.set_preference(p_input jsonb)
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
  return jsonb_build_object('receipt', row_in.receipt, 'method', choice);
end $$;

commit;
