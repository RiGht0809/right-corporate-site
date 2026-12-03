-- Apply after database/blog.sql. This migration does not send requests or enable a schedule.
-- Project endpoint is fixed here; neither draft data nor a caller can choose a destination.
-- Prerequisites for an operator to enable delivery AFTER LINE setup:
--   1. Install pg_net in this project (Vault is already installed).
--   2. Deploy line-notify with BLOG_NOTIFY_AUTH_MODE=proof and the HTTPS review URL.
--   3. Store that SAME secret in Vault as right_blog_notify_secret (at least 32 chars).
--      Do not put the actual secret into this file, SQL history, or client-side settings.
--   4. Pair the owner and configure LINE_CHANNEL_ACCESS_TOKEN.
--   5. As service_role/postgres, SELECT public.configure_blog_notification_dispatch(true, true);
--      The second true requires pg_cron already installed; this script never installs extensions.
-- To pause dispatch, call configure_blog_notification_dispatch(false, false).
-- Tests may SET LOCAL blog.suppress_dispatch = 'on' as service_role/postgres only.
begin;

create table if not exists public.blog_notification_dispatch_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.blog_notification_dispatch_settings(singleton, enabled)
  values (true, false) on conflict (singleton) do nothing;
alter table public.blog_notification_dispatch_settings enable row level security;
revoke all on public.blog_notification_dispatch_settings from public, anon, authenticated;
grant all on public.blog_notification_dispatch_settings to service_role;

-- Private worker used by the queue trigger. It intentionally does not assert an
-- admin JWT: an authenticated editor may request review, but cannot call this RPC.
-- A SECURITY DEFINER trigger may wake the fixed worker, never approve an article.
create or replace function public.blog_dispatch_notification_internal(p_draft_id uuid default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  secret text;
  secret_count integer;
  target_draft uuid;
  request_id bigint;
  proof_input text;
  proof text;
  is_service boolean;
begin
  is_service := coalesce(auth.role() = 'service_role', false)
    or (auth.role() is null and session_user in ('postgres', 'supabase_admin'));
  if is_service and current_setting('blog.suppress_dispatch', true) = 'on' then
    return pg_catalog.jsonb_build_object('queued', false, 'reason', 'suppressed');
  end if;
  if not coalesce((select enabled from public.blog_notification_dispatch_settings where singleton), false)
    or not exists (select 1 from public.blog_settings where singleton and owner_line_user_id is not null)
    or not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net')
    or not exists (select 1 from pg_catalog.pg_extension where extname = 'supabase_vault') then
    return pg_catalog.jsonb_build_object('queued', false, 'reason', 'not_configured');
  end if;

  select d.id into target_draft
  from public.blog_notification_outbox o
  join public.blog_drafts d on d.id = o.draft_id
  where (p_draft_id is null or d.id = p_draft_id)
    and d.status = 'pending_review' and d.revision_requested_at is null
    and d.revision = o.revision and d.content_hash = o.content_hash and o.attempts < 10
    and ((o.status = 'pending' and o.retry_after <= now())
      or (o.status = 'sending' and o.locked_until < now()))
  order by o.retry_after, o.created_at, o.id
  limit 1;
  if target_draft is null then
    return pg_catalog.jsonb_build_object('queued', false, 'reason', 'idle');
  end if;

  execute 'select count(*), min(decrypted_secret) from vault.decrypted_secrets where name = $1'
    into secret_count, secret using 'right_blog_notify_secret';
  if secret_count <> 1 or length(coalesce(secret, '')) < 32 or secret ~ '[[:space:][:cntrl:]]' then
    return pg_catalog.jsonb_build_object('queued', false, 'reason', 'not_configured');
  end if;
  proof_input := pg_catalog.format('v1:%s:%s:%s',
    floor(extract(epoch from clock_timestamp()))::bigint + 60,
    target_draft, pg_catalog.encode(extensions.gen_random_bytes(16), 'hex'));
  proof := proof_input || ':' || pg_catalog.encode(extensions.hmac(
    pg_catalog.convert_to(proof_input, 'UTF8'), pg_catalog.convert_to(secret, 'UTF8'), 'sha256'), 'hex');

  -- pg_net dispatches only after the save commits. The proof can only wake the
  -- one draft for 60 seconds. Claim leases and LINE retry keys deduplicate work.
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := $4)'
    into request_id using
    'https://zwmbmwsdamtliafkyyyg.supabase.co/functions/v1/line-notify',
    pg_catalog.jsonb_build_object('draftId', target_draft),
    pg_catalog.jsonb_build_object('content-type', 'application/json', 'x-right-blog-proof', proof),
    90000;
  return pg_catalog.jsonb_build_object('queued', request_id is not null, 'requestId', request_id);
exception when others then
  return pg_catalog.jsonb_build_object('queued', false, 'reason', 'dispatch_unavailable');
end $$;

-- Argument-free signature is also used by the owner-pairing hook in blog.sql.
create or replace function public.wake_blog_notifications()
returns jsonb language plpgsql security definer set search_path = ''
as $$ begin
  perform public.blog_assert_service();
  return public.blog_dispatch_notification_internal(null);
end $$;

create or replace function public.blog_wake_notification_trigger()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  perform public.blog_dispatch_notification_internal(new.draft_id);
  return new;
end $$;
drop trigger if exists blog_notification_dispatch_wake on public.blog_notification_outbox;
create trigger blog_notification_dispatch_wake
  after insert or update of status, retry_after on public.blog_notification_outbox
  for each row when (new.status = 'pending')
  execute function public.blog_wake_notification_trigger();

-- Explicit service-only activation. A matching job is the only cron job touched.
-- The SQL body contains no secret; cron executes as the configuring DB role.
create or replace function public.configure_blog_notification_dispatch(
  p_enabled boolean, p_enable_retry_cron boolean default false
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  secret_count integer;
  valid_secret_count integer;
  retry_job record;
  has_cron boolean;
  fixed_command constant text := 'select public.wake_blog_notifications();';
  fixed_name constant text := 'right_blog_line_notify_retry';
begin
  perform public.blog_assert_service();
  if p_enabled is null or p_enable_retry_cron is null then
    raise exception using errcode = '22023', message = 'BLOG_DISPATCH_INVALID_CONFIGURATION';
  end if;
  if p_enable_retry_cron and not p_enabled then
    raise exception using errcode = '22023', message = 'BLOG_DISPATCH_RETRY_REQUIRES_ENABLED';
  end if;
  has_cron := exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron');
  if p_enabled then
    if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net')
      or not exists (select 1 from pg_catalog.pg_extension where extname = 'supabase_vault')
      or not exists (select 1 from public.blog_settings where singleton and owner_line_user_id is not null) then
      raise exception using errcode = '22023', message = 'BLOG_DISPATCH_NOT_CONFIGURED';
    end if;
    execute 'select count(*), count(*) filter (where length(decrypted_secret) >= 32 and decrypted_secret !~ ''[[:space:][:cntrl:]]'') from vault.decrypted_secrets where name = $1'
      into secret_count, valid_secret_count using 'right_blog_notify_secret';
    if secret_count <> 1 or valid_secret_count <> 1 then
      raise exception using errcode = '22023', message = 'BLOG_DISPATCH_NOT_CONFIGURED';
    end if;
  end if;
  if p_enable_retry_cron and not has_cron then
    raise exception using errcode = '22023', message = 'BLOG_DISPATCH_CRON_NOT_INSTALLED';
  end if;
  if has_cron then
    for retry_job in execute 'select jobid, command, database, username from cron.job where jobname = $1' using fixed_name loop
      if retry_job.command <> fixed_command or retry_job.database <> current_database()
        or retry_job.username <> current_user then
        raise exception using errcode = 'PT409', message = 'BLOG_DISPATCH_CRON_NAME_COLLISION';
      end if;
      -- Replace only this feature's exact command, including when pausing it.
      execute 'select cron.unschedule($1)' using retry_job.jobid;
    end loop;
    if p_enable_retry_cron then
      execute 'select cron.schedule($1, $2, $3)' using fixed_name, '*/5 * * * *', fixed_command;
    end if;
  end if;
  update public.blog_notification_dispatch_settings set enabled = p_enabled, updated_at = now() where singleton;
  -- Enabling alone causes no immediate HTTP call. An operator may call
  -- wake_blog_notifications(), or the next requested review/retry job wakes it.
  return pg_catalog.jsonb_build_object('enabled', p_enabled, 'retryCronEnabled', p_enable_retry_cron);
end $$;

revoke all on function public.blog_dispatch_notification_internal(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.blog_wake_notification_trigger(), public.wake_blog_notifications(),
  public.configure_blog_notification_dispatch(boolean, boolean) from public, anon, authenticated;
grant execute on function public.wake_blog_notifications(),
  public.configure_blog_notification_dispatch(boolean, boolean) to service_role;

comment on function public.wake_blog_notifications() is
  'Service-only wake of fixed LINE notifier; no caller-supplied endpoint, recipient, content or secret. Not an approval or publication RPC.';
comment on table public.blog_notification_dispatch_settings is
  'Private dispatch switch; disabled initially. Authentication secret lives only in Vault/Edge secrets.';

commit;
