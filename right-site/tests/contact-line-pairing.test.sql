-- Run on a disposable, offline database with a site admin and the contact schema installed.
begin;
do $$ begin
  if exists(select from contact_private.line_group) or exists(select from contact_private.line_outbox)
    or exists(select from pg_trigger where tgrelid='contact_private.line_group'::regclass and not tgisinternal and tgenabled <> 'D')
  then raise exception 'Local pairing test requires unused group and no network triggers'; end if;
  if has_function_privilege('anon','public.issue_contact_line_group_code()','execute')
    or has_function_privilege('authenticated','public.bind_contact_line_group(text,text,text,text)','execute')
    or has_table_privilege('authenticated','contact_private.line_group_code','select')
    or has_table_privilege('service_role','contact_private.line_group','insert')
  then raise exception 'Pairing permissions are too broad'; end if;
end $$;

update public.blog_settings set owner_line_user_id='U'||repeat('1',32) where singleton;
create temporary table pairing_fixtures(code text, old_code text, staff_id uuid);
insert into pairing_fixtures(staff_id) select user_id from contact_private.staff limit 1;
grant select,update on pairing_fixtures to authenticated, service_role;
set local role authenticated;
do $$
declare s jsonb; expires_text text;
begin
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin perform public.issue_contact_line_group_code(); raise exception 'Unlisted staff could issue a code';
     exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',(select staff_id::text from pairing_fixtures),true);
  s := public.contact_line_group_status();
  if s->>'paired' <> 'false' or s ? 'groupId' then raise exception 'Staff status exposed unexpected fields'; end if;
  s := public.issue_contact_line_group_code();
  if s->>'code' !~ '^[A-F0-9]{12}$' or (s->>'expiresAt')::timestamptz < now() then raise exception 'Bad code or expiry'; end if;
  update pairing_fixtures set old_code=s->>'code';
  s := public.issue_contact_line_group_code();
  update pairing_fixtures set code=s->>'code';
end $$;
reset role;
set local role service_role;
do $$
declare own constant text := 'U'||repeat('1',32); grp constant text := 'C'||repeat('3',32); fixture pairing_fixtures;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  select * into strict fixture from pairing_fixtures;
  if public.bind_contact_line_group(fixture.old_code,grp,own,'line:old') <> 'ignored'
    or public.bind_contact_line_group(fixture.code,grp,'U'||repeat('2',32),'line:other') <> 'ignored'
  then raise exception 'Superseded code or unpaired sender accepted'; end if;
end $$;
reset role;
update contact_private.line_group_code set expires_at=now()-interval '1 minute';
set local role service_role;
do $$ begin
  if public.bind_contact_line_group((select code from pairing_fixtures),'C'||repeat('3',32),'U'||repeat('1',32),'line:expired') <> 'ignored'
    then raise exception 'Expired code was accepted'; end if;
end $$;
reset role;
set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.role','authenticated',true);
  update pairing_fixtures set code=public.issue_contact_line_group_code()->>'code';
end $$;
reset role;
set local role service_role;
do $$
declare own constant text := 'U'||repeat('1',32); grp constant text := 'C'||repeat('3',32); cc text;
begin
  perform set_config('request.jwt.claim.role','service_role',true);
  select code into strict cc from pairing_fixtures;
  if public.bind_contact_line_group(cc,grp,own,'line:first') <> 'paired'
    or public.bind_contact_line_group(cc,grp,own,'line:first') <> 'duplicate'
    or public.bind_contact_line_group(cc,'C'||repeat('4',32),own,'line:othergroup') <> 'ignored'
  then raise exception 'Pairing/replay/rebinding result incorrect'; end if;
end $$;
reset role;
set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.role','authenticated',true);
  if (public.contact_line_group_status()->>'paired') <> 'true' then raise exception 'Missing active binding'; end if;
  begin perform public.issue_contact_line_group_code(); raise exception 'Already paired group could be overwritten';
    exception when sqlstate 'PT409' then null; end;
end $$;
reset role;
do $$ begin
  if exists(select from contact_private.line_group_code) then raise exception 'Code not consumed'; end if;
end $$;
rollback;
