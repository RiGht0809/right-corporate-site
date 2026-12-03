-- Apply AFTER database/blog.sql (and its existing workflow migrations).
-- Adds protected browser approval without granting table writes or exposing the
-- service-only LINE RPC. No data is inserted, notified, approved, or published
-- by this migration. Existing RLS policies and public snapshots remain intact.
begin;

-- Requires the revision and notification invariants from database/blog.sql.

-- One transactional implementation for both trusted entry points. Invoker
-- rights deliberately inherit the guarded definer wrapper's database owner.
-- All API roles are denied direct EXECUTE, including service_role.
create or replace function public.blog_review_draft_transaction(
  p_draft_id uuid, p_revision integer, p_content_hash text, p_action text,
  p_event_id text, p_actor text, p_feedback text default '', p_require_notified boolean default true
)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp
as $$
declare d public.blog_drafts; old_event public.blog_review_events;
  actor text; review_result jsonb; inserted integer; first_published timestamptz;
begin
  if p_action not in ('approve', 'reject', 'revise') or p_action is null
    or p_revision is null or p_revision < 1
    or coalesce(p_content_hash, '') !~ '^[0-9a-f]{64}$'
    or length(btrim(coalesce(p_event_id, ''))) not between 1 and 200
    or length(coalesce(p_feedback, '')) > 8000 then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_REVIEW_INPUT';
  end if;
  actor := case when (auth.role() is null and session_user in ('postgres','supabase_admin')) or coalesce(auth.role() = 'service_role', false)
    then left(btrim(coalesce(p_actor, '')), 160) else 'admin:' || auth.uid()::text end;
  if actor = '' then raise exception using errcode = '22023', message = 'BLOG_REVIEW_ACTOR_REQUIRED'; end if;
  -- Lock before inserting the FK-backed event. A consistent draft -> event
  -- lock order avoids KEY SHARE -> FOR UPDATE upgrades between simultaneous
  -- LINE/browser decisions. Historical service retries keep their old semantics.
  select * into d from public.blog_drafts where id = p_draft_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'BLOG_DRAFT_NOT_FOUND'; end if;
  insert into public.blog_review_events(event_id, draft_id, revision, content_hash, action, actor)
    values(p_event_id, p_draft_id, p_revision, p_content_hash, p_action, actor)
    on conflict (event_id) do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then
    select * into old_event from public.blog_review_events where event_id = p_event_id;
    if old_event.draft_id is distinct from p_draft_id or old_event.revision is distinct from p_revision
      or old_event.content_hash is distinct from p_content_hash or old_event.action is distinct from p_action
      or old_event.actor is distinct from actor then
      raise exception using errcode = 'PT409', message = 'BLOG_EVENT_ID_CONFLICT';
    end if;
    return coalesce(old_event.result, '{}'::jsonb) || jsonb_build_object('outcome', 'duplicate');
  end if;
  if d.revision <> p_revision or d.content_hash <> p_content_hash then
    raise exception using errcode = 'PT409', message = 'BLOG_STALE_REVISION';
  end if;
  if d.status = 'published' and p_action = 'approve' and exists
    (select 1 from public.blog_publications where draft_id = d.id and revision = d.revision) then
    review_result := jsonb_build_object('outcome','duplicate','status','published','draftId',d.id,'revision',d.revision);
    update public.blog_review_events set result = review_result where event_id = p_event_id;
    return review_result;
  end if;
  if d.status <> 'pending_review' or d.revision_requested_at is not null then
    raise exception using errcode = 'PT409', message = 'BLOG_REVIEW_ALREADY_CLOSED';
  end if;
  if p_require_notified and (d.notified_revision is distinct from d.revision
    or d.notified_content_hash is distinct from d.content_hash or d.notified_at is null) then
    raise exception using errcode = 'PT409', message = 'BLOG_CURRENT_REVISION_NOT_NOTIFIED';
  end if;
  if p_action = 'approve' then
    first_published := coalesce(d.published_at, clock_timestamp());
    insert into public.blog_publications(draft_id, revision, content_hash, slug, title,
      excerpt, category, content, sources, created_at, updated_at, published_at)
      values(d.id, d.revision, d.content_hash, d.slug, d.title, d.excerpt, d.category,
        d.content, d.sources, d.created_at, clock_timestamp(), first_published);
    update public.blog_drafts set status = 'published', published_at = first_published
      where id = d.id returning * into d;
    review_result := jsonb_build_object('outcome','approved','status',d.status,'draftId',d.id,'revision',d.revision);
  elsif p_action = 'reject' then
    update public.blog_drafts set status = 'rejected', review_feedback = coalesce(p_feedback,''),
      notified_revision = null, notified_content_hash = null, notified_at = null
      where id = d.id returning * into d;
    review_result := jsonb_build_object('outcome','rejected','status',d.status,'draftId',d.id,'revision',d.revision);
  else
    update public.blog_drafts set review_feedback = coalesce(p_feedback,''),
      revision_requested_at = clock_timestamp(), notified_revision = null,
      notified_content_hash = null, notified_at = null
      where id = d.id returning * into d;
    review_result := jsonb_build_object('outcome','revision_requested','status',d.status,'draftId',d.id,'revision',d.revision);
  end if;
  update public.blog_notification_outbox set status = 'cancelled', locked_until = null
    where draft_id = d.id and status in ('pending','sending');
  update public.blog_review_events e set result = review_result where e.event_id = p_event_id;
  return review_result;
end $$;

-- Preserve the existing LINE / service contract and service-only access.
create or replace function public.review_blog_draft(
  p_draft_id uuid, p_revision integer, p_content_hash text, p_action text,
  p_event_id text, p_actor text, p_feedback text default '', p_require_notified boolean default true
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$ begin
  perform public.blog_assert_service();
  return public.blog_review_draft_transaction(
    p_draft_id, p_revision, p_content_hash, p_action,
    p_event_id, p_actor, p_feedback, p_require_notified
  );
end $$;

-- Browser callers supply only a saved article version and a decision. Identity,
-- actor, event key, and the mandatory notified-version check are server-owned.
create or replace function public.review_my_notified_blog_draft(
  p_draft_id uuid, p_revision integer, p_content_hash text, p_action text,
  p_feedback text default ''
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_admin_id uuid := auth.uid();
  v_draft public.blog_drafts;
  v_event_id text;
begin
  -- Do not use current_user or user_metadata: current_user is the definer here.
  -- This endpoint is intentionally not a native SQL / service-role shortcut.
  if auth.role() is distinct from 'authenticated' or v_admin_id is null
    or not exists (select 1 from public.blog_admins a where a.user_id = v_admin_id) then
    raise exception using errcode = '42501', message = 'BLOG_ADMIN_REQUIRED';
  end if;
  if p_draft_id is null or p_revision is null or p_revision < 1
    or coalesce(p_content_hash, '') !~ '^[0-9a-f]{64}$'
    or p_action is null or p_action not in ('approve','reject','revise')
    or length(coalesce(p_feedback,'')) > 8000 then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_REVIEW_INPUT';
  end if;

  -- Lock before checking the tuple so an edit/LINE decision cannot race this
  -- approval. Replays of an older version after an edit fail instead of looking
  -- like approval of the new version, even if the older event already exists.
  select * into v_draft from public.blog_drafts where id = p_draft_id for update;
  if not found then
    raise exception using errcode = 'PT404', message = 'BLOG_DRAFT_NOT_FOUND';
  end if;
  if v_draft.revision is distinct from p_revision
    or v_draft.content_hash is distinct from p_content_hash then
    raise exception using errcode = 'PT409', message = 'BLOG_STALE_REVISION';
  end if;

  -- Stable across HTTP retries and bound to this administrator, draft, revision,
  -- hash and action. A changed action is a different decision and is rejected
  -- once the first decision has closed the current review. Feedback on retries
  -- never rewrites the original decision. The key is at most 165 ASCII bytes.
  v_event_id := 'browser:' || v_admin_id::text || ':' || p_draft_id::text
    || ':' || p_revision::text || ':' || p_content_hash || ':' || p_action;
  return public.blog_review_draft_transaction(
    p_draft_id, p_revision, p_content_hash, p_action,
    v_event_id, 'admin:' || v_admin_id::text, coalesce(p_feedback,''), true
  );
end $$;

-- Fail closed even when the database has permissive function default grants.
revoke all on function public.blog_review_draft_transaction(uuid,integer,text,text,text,text,text,boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.review_blog_draft(uuid,integer,text,text,text,text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.review_blog_draft(uuid,integer,text,text,text,text,text,boolean)
  to service_role;
revoke all on function public.review_my_notified_blog_draft(uuid,integer,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.review_my_notified_blog_draft(uuid,integer,text,text,text)
  to authenticated;

comment on function public.review_my_notified_blog_draft(uuid,integer,text,text,text) is
  'Authenticated allowlisted administrators only. Reviews exactly the current notified saved version; actor and idempotency key are server-derived. No browser-supplied actor or notification bypass.';
comment on function public.blog_review_draft_transaction(uuid,integer,text,text,text,text,text,boolean) is
  'Internal atomic review implementation. Never grant API-role EXECUTE; call only from the guarded browser or service entry points.';

commit;
