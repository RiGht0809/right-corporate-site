-- Apply contact-inquiries.sql and contact-required-reply-details.sql first.
-- Run the whole file in one privileged session. All fixtures roll back.
-- The sender polls committed outbox records. Refuse to run with an inline
-- external trigger that might publish a transaction-local fixture.
begin;
set local statement_timeout = '30s';
do $$
begin
  if exists (select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
             join pg_namespace n on n.oid=c.relnamespace where n.nspname='contact_private'
             and not t.tgisinternal and t.tgenabled <> 'D') then
    raise exception 'Run contact tests in a test database with external triggers disabled';
  end if;
  if has_table_privilege('anon','contact_private.inquiries','SELECT')
    or has_table_privilege('authenticated','contact_private.inquiries','SELECT')
    or has_table_privilege('authenticated','contact_private.staff','INSERT')
    or has_function_privilege('anon','public.get_contact_inquiry(text)','EXECUTE')
    or has_function_privilege('anon','public.list_contact_inquiries(integer)','EXECUTE') then
    raise exception 'Private contact access is too broad';
  end if;
end $$;

create temporary table contact_fixture (payload jsonb, receipt text, staff_id uuid);
insert into contact_fixture (payload, staff_id)
  select jsonb_build_object('requestId',gen_random_uuid(),'contactToken',encode(extensions.gen_random_bytes(32),'hex'),
    'name','動作確認','address','架空の町','topic','購入','message','テスト相談','preferredTime','午前',
    'consent',true,'website',''), user_id from contact_private.staff limit 1;
grant select, update on contact_fixture to anon, authenticated;

set local role anon;
do $$
declare p jsonb; r text; pref jsonb; alias_mail text; additional jsonb; additional_r text; invalid_email text; reply_method text; missing_field text;
begin
  select payload into strict p from contact_fixture;
  r := public.submit_contact_inquiry(p)->>'receipt';
  if r is null or r !~ '^RGT-[0-9A-F]{16}$' or (public.submit_contact_inquiry(p)->>'receipt') is distinct from r then
    raise exception 'Receipt generation/retry failed';
  end if;
  update contact_fixture set receipt=r;
  begin perform public.submit_contact_inquiry(p || '{"message":"changed"}'); raise exception 'Conflicting retry accepted';
  exception when sqlstate 'PT409' then null; end;
  begin perform public.submit_contact_inquiry(p || '{"consent":false}'); raise exception 'Missing consent accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.submit_contact_inquiry(p || '{"phone":"123"}'); raise exception 'Premature contact accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.submit_contact_inquiry(p || '{"website":"bot"}'); raise exception 'Honeypot accepted';
  exception when sqlstate '22023' then null; end;
  alias_mail := lower(r) || '@example.invalid';
  pref := jsonb_build_object('receipt',r,'contactToken',p->>'contactToken','method','email','phone','090-1234-5678','email',alias_mail);
  begin perform public.set_contact_preference(pref || jsonb_build_object('contactToken',repeat('0',64)));
    raise exception 'Preference changed with unrelated capability';
  exception when sqlstate 'PT404' then null; end;
  foreach reply_method in array array['line','phone','email'] loop
    foreach missing_field in array array['phone','email'] loop
      begin
        perform public.set_contact_preference((pref - missing_field) || jsonb_build_object('method',reply_method));
        raise exception 'Missing % accepted for %', missing_field, reply_method;
      exception when sqlstate '22023' then null; end;
      begin
        perform public.set_contact_preference(pref || jsonb_build_object('method',reply_method,missing_field,'   '));
        raise exception 'Blank % accepted for %', missing_field, reply_method;
      exception when sqlstate '22023' then null; end;
    end loop;
  end loop;
  foreach invalid_email in array array['a,b@example.com','a;b@example.com','a..b@example.com',
      'Name <me@example.com>','a@example.com,copy@example.com','a@-site.example',
      'a@example..invalid','a@site-.example', 'a@example.com' || chr(10), repeat('a',65) || '@example.invalid'] loop
    begin perform public.set_contact_preference(pref || jsonb_build_object('email',invalid_email));
      raise exception 'Invalid mailbox accepted'; exception when sqlstate '22023' then null; end;
  end loop;
  if public.set_contact_preference(pref) <> jsonb_build_object('receipt',r,'method','email') then raise exception 'Email preference failed'; end if;
  begin perform public.set_contact_preference(pref || '{"method":"line"}'); raise exception 'Completed preference changed';
  exception when sqlstate 'PT409' then null; end;
  if public.set_contact_preference(pref) <> jsonb_build_object('receipt',r,'method','email') then raise exception 'Preference retry failed'; end if;
  -- Leave this inquiry pending: the first step alone must initiate its notice.
  perform public.submit_contact_inquiry(p || jsonb_build_object('requestId',gen_random_uuid()));
  additional := p || jsonb_build_object('requestId',gen_random_uuid());
  additional_r := public.submit_contact_inquiry(additional)->>'receipt';
  begin perform public.set_contact_preference(pref || jsonb_build_object('receipt',additional_r,'method','phone','phone','a'));
    raise exception 'Invalid phone accepted'; exception when sqlstate '22023' then null; end;
  perform public.set_contact_preference(jsonb_build_object('receipt',additional_r,'contactToken',p->>'contactToken',
    'method','phone','phone','０９０－１２３４－５６７８','email',alias_mail));
  additional_r := public.submit_contact_inquiry(p || jsonb_build_object('requestId',gen_random_uuid()))->>'receipt';
  perform public.set_contact_preference(jsonb_build_object('receipt',additional_r,'contactToken',p->>'contactToken','method','line','phone','090-1234-5678','email',alias_mail));
end $$;
reset role;
do $$
declare r text; token text; drafts integer; row_count integer; queue_count integer;
begin
  select receipt,payload->>'contactToken' into strict r,token from contact_fixture;
  if (select count(*) from contact_private.line_outbox where receipt=r) <> 1 then raise exception 'Duplicate or missing notice'; end if;
  select count(*) into drafts from contact_private.inquiries where token_hash=extensions.digest(token,'sha256') and method is null;
  if drafts <> 1 then raise exception 'Expected one pending reception'; end if;
  select count(*) into row_count from contact_private.inquiries where token_hash=extensions.digest(token,'sha256');
  select count(*) into queue_count from contact_private.line_outbox o join contact_private.inquiries i using(receipt)
    where i.token_hash=extensions.digest(token,'sha256') and o.status='pending' and o.retry_key is not null;
  if row_count <> 4 or queue_count <> row_count then raise exception 'All inquiries must have one queued notice at step one'; end if;
end $$;

set local role authenticated;
do $$
declare r text; owner_id uuid; detail jsonb;
begin
  select receipt,staff_id into strict r,owner_id from contact_fixture;
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin perform public.get_contact_inquiry(r); raise exception 'Nonstaff detail permitted';
  exception when insufficient_privilege then null; end;
  begin perform public.list_contact_inquiries(0); raise exception 'Nonstaff list permitted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  detail := public.get_contact_inquiry(r);
  if detail->>'name' is distinct from '動作確認' or detail->>'method' is distinct from 'email'
    or detail->>'phone' is distinct from '090-1234-5678' or detail->>'email' is distinct from lower(r) || '@example.invalid'
    or detail ?| array['token','token_hash','contactToken','requestId','source_bucket'] then
    raise exception 'Staff detail failed';
  end if;
  if exists (select 1 from jsonb_array_elements(public.list_contact_inquiries(0)) item
    where item ?| array['name','email','phone','message','address']) then raise exception 'List shows contact details'; end if;
end $$;
reset role;
-- Recreate the pre-change state of the completed email fixture. An identical
-- retry must acknowledge the receipt without updating its historical data.
update contact_private.inquiries set phone='', preference_at=timestamptz '2026-01-01 00:00:00Z'
  where receipt=(select receipt from contact_fixture);
set local role anon;
do $$
declare legacy record; response jsonb;
begin
  select receipt, payload->>'contactToken' as token into strict legacy from contact_fixture;
  response := public.set_contact_preference(jsonb_build_object('receipt',legacy.receipt,'contactToken',legacy.token,
    'method','email','email',lower(legacy.receipt) || '@example.invalid'));
  if response is distinct from jsonb_build_object('receipt',legacy.receipt,'method','email') then
    raise exception 'Legacy retry did not acknowledge the original receipt';
  end if;
end $$;
reset role;
do $$
begin
  if not exists (select 1 from contact_private.inquiries where receipt=(select receipt from contact_fixture)
    and phone='' and preference_at=timestamptz '2026-01-01 00:00:00Z') then
    raise exception 'Legacy retry overwrote an existing preference';
  end if;
end $$;
rollback;
