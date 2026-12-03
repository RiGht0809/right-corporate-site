-- Apply AFTER database/blog.sql. Optional browser-review/dispatch migrations
-- remain compatible. This migration only defines a guarded RPC and its grants;
-- it does not create a draft, send a notification, or publish any article.
begin;

create or replace function public.queue_blog_draft_once(p_input jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_day date;
  v_draft public.blog_drafts;
begin
  -- current_user is the function owner here; it is not the caller's identity.
  -- Keep this ingress narrower than an authenticated CMS administrator.
  if not ((auth.role() is null and session_user = 'postgres')
    or coalesce(auth.role() = 'service_role', false)) then
    raise exception using errcode = '42501', message = 'BLOG_SERVICE_ROLE_REQUIRED';
  end if;

  -- Validate even on the existing-row path. Invalid data is never accepted just
  -- because a previous run already saved today's draft.
  perform public.blog_validate_content(p_input);
  if coalesce(p_input->>'workflowDate', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception using errcode = '22023', message = 'BLOG_WORKFLOW_DATE_REQUIRED';
  end if;
  begin v_day := (p_input->>'workflowDate')::date;
  exception when others then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_WORKFLOW_DATE';
  end;

  -- Identical key/seed to queue_blog_draft. Both RPCs serialize on the same
  -- date, and calling the original RPC below re-enters this transaction's lock.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('right-blog-auto:' || v_day::text, 0)
  );
  select * into v_draft from public.blog_drafts
    where origin = 'automation' and workflow_date = v_day for update;
  if found then
    -- Do not update content/status/revision/timestamps, recreate an outbox row,
    -- retry a failed notification, or request another review for this date.
    return public.blog_draft_json(v_draft);
  end if;

  -- First save uses all the established validation, revision, private-draft,
  -- outbox and notification-dispatch behavior. It never approves or publishes.
  return public.queue_blog_draft(p_input);
end $$;

revoke all on function public.queue_blog_draft_once(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.queue_blog_draft_once(jsonb) to service_role;

comment on function public.queue_blog_draft_once(jsonb) is
  'Daily automation ingress for postgres/service_role only. Validates input, locks the same workflowDate as queue_blog_draft, and returns an existing private automation draft without editing or requeueing it. First save delegates to queue_blog_draft; never publishes.';

commit;
