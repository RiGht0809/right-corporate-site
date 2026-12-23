-- Apply together with the single-step form, after contact-required-reply-details.sql.
begin;
create or replace function public.submit_complete_contact_inquiry(p_input jsonb, p_source text default null)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  ticket jsonb;
begin
  if not (p_input ?& array['method','phone','email']) then
    raise exception using errcode = '22023', message = 'INVALID_CONTACT';
  end if;
  ticket := contact_private.save_inquiry(p_input - array['method','phone','email'], p_source);
  return contact_private.set_preference(jsonb_build_object(
    'receipt', ticket->>'receipt', 'contactToken', p_input->'contactToken',
    'method', p_input->'method', 'phone', p_input->'phone', 'email', p_input->'email'
  ));
end $$;
revoke all on function public.submit_complete_contact_inquiry(jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.submit_complete_contact_inquiry(jsonb,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
