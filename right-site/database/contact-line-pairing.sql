-- Apply after contact-inquiries.sql, before the group notification dispatcher.
begin;

create table contact_private.line_group (
  singleton boolean primary key default true check (singleton),
  group_id text not null check (group_id ~ '^C[0-9a-fA-F]{32}$'),
  paired_at timestamptz not null default now(),
  paired_event_id text not null
);
create table contact_private.line_group_code (
  singleton boolean primary key default true check (singleton),
  code_digest bytea not null,
  expires_at timestamptz not null
);
alter table contact_private.line_group enable row level security;
alter table contact_private.line_group_code enable row level security;
revoke all on contact_private.line_group, contact_private.line_group_code from public, anon, authenticated, service_role;

create function contact_private.group_status()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare joined_at timestamptz;
begin
  perform contact_private.require_staff();
  select g.paired_at into joined_at from contact_private.line_group g where singleton;
  return jsonb_build_object('paired', joined_at is not null, 'pairedAt', joined_at,
    'pending', (select count(*) from contact_private.line_outbox where status in ('pending','sending')));
end $$;

create function contact_private.issue_group_code()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare code text; deadline timestamptz;
begin
  perform contact_private.require_staff();
  perform pg_advisory_xact_lock(1853020916, 3);
  if exists (select from contact_private.line_group where singleton) then
    raise exception using errcode='PT409', message='CONTACT_GROUP_ALREADY_PAIRED';
  end if;
  code := upper(encode(extensions.gen_random_bytes(6),'hex'));
  deadline := clock_timestamp() + interval '10 minutes';
  insert into contact_private.line_group_code(singleton,code_digest,expires_at)
    values (true,extensions.digest(code,'sha256'),deadline)
    on conflict(singleton) do update set code_digest=excluded.code_digest, expires_at=excluded.expires_at;
  return jsonb_build_object('code',code,'expiresAt',deadline);
end $$;

create function contact_private.bind_line_group(p_code text, p_group_id text, p_user_id text, p_event_id text)
returns text language plpgsql security definer set search_path = ''
as $$
declare owner_id text; previous contact_private.line_group%rowtype;
begin
  perform public.blog_assert_service();
  if p_code is null or p_code !~ '^[A-F0-9]{12}$' or p_group_id is null or p_group_id !~ '^C[0-9a-fA-F]{32}$'
     or p_user_id is null or p_user_id !~ '^U[0-9a-fA-F]{32}$' or p_event_id is null or length(p_event_id) not between 6 and 133 then
    return 'ignored';
  end if;
  -- The actual owner's account must send the exact code inside the destination group.
  owner_id := public.get_blog_line_owner();
  if owner_id is distinct from p_user_id then return 'ignored'; end if;
  perform pg_advisory_xact_lock(1853020916, 3);
  select * into previous from contact_private.line_group where singleton;
  if found then
    if previous.group_id = p_group_id and previous.paired_event_id = p_event_id then return 'duplicate'; end if;
    return 'ignored';
  end if;
  delete from contact_private.line_group_code where singleton
    and code_digest = extensions.digest(p_code,'sha256') and expires_at > clock_timestamp();
  if not found then return 'ignored'; end if;
  insert into contact_private.line_group(group_id, paired_event_id) values (p_group_id,p_event_id);
  return 'paired';
end $$;

create function public.contact_line_group_status()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select contact_private.group_status() $$;
create function public.issue_contact_line_group_code()
returns jsonb language sql security invoker set search_path = ''
as $$ select contact_private.issue_group_code() $$;
create function public.bind_contact_line_group(p_code text, p_group_id text, p_user_id text, p_event_id text)
returns text language sql security invoker set search_path = ''
as $$ select contact_private.bind_line_group(p_code,p_group_id,p_user_id,p_event_id) $$;

revoke all on function public.contact_line_group_status(), public.issue_contact_line_group_code(),
  public.bind_contact_line_group(text,text,text,text), contact_private.group_status(),
  contact_private.issue_group_code(), contact_private.bind_line_group(text,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.contact_line_group_status(), public.issue_contact_line_group_code(),
  contact_private.group_status(), contact_private.issue_group_code() to authenticated;
grant usage on schema contact_private to service_role;
grant execute on function public.bind_contact_line_group(text,text,text,text),
  contact_private.bind_line_group(text,text,text,text) to service_role;
notify pgrst, 'reload schema';
commit;
