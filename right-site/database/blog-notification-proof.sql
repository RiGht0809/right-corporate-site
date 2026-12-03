-- Apply after blog-notification-dispatch.sql and deploy line-notify in proof mode
-- before enabling delivery. pg_net's queue receives a short-lived proof for one
-- draft. The long-lived signing secret stays in Vault and Edge secrets.
begin;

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

revoke all on function public.blog_dispatch_notification_internal(uuid)
  from public, anon, authenticated, service_role;

commit;
