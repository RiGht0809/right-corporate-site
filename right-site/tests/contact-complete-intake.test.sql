-- Run in an isolated database with contact migrations installed.
begin;
do $$
declare
  item jsonb;
  saved jsonb;
  chosen text;
begin
  foreach chosen in array array['line','phone','email'] loop
    item := jsonb_build_object('requestId', gen_random_uuid(), 'contactToken', repeat('a',64),
      'name','動作確認','topic','売却','message','テスト','consent',true,'method',chosen,
      'phone','090-0000-0000','email','test@example.com');
    begin
      perform public.submit_complete_contact_inquiry(item || '{"phone":""}'::jsonb, null);
      raise exception 'empty phone accepted';
    exception when invalid_parameter_value then null;
    end;
    begin
      perform public.submit_complete_contact_inquiry(item || '{"email":""}'::jsonb, null);
      raise exception 'empty email accepted';
    exception when invalid_parameter_value then null;
    end;
    if exists(select 1 from contact_private.inquiries where request_id=(item->>'requestId')::uuid) then
      raise exception 'incomplete inquiry persisted';
    end if;
    saved := public.submit_complete_contact_inquiry(item,null);
    if saved->>'method' is distinct from chosen or saved is distinct from public.submit_complete_contact_inquiry(item,null)
      or (select count(*) from contact_private.line_outbox where receipt=saved->>'receipt') <> 1 then
      raise exception 'receipt or notification mismatch';
    end if;
  end loop;
end $$;
rollback;
