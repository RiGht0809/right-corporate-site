-- RiGht editorial workflow. Run with the Supabase SQL editor / postgres role.
-- Drafts and review feedback never appear in the public view. Published versions
-- are append-only snapshots; saving a draft never edits an approved snapshot.
begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.blog_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.blog_admins enable row level security;
drop policy if exists blog_admins_read_self on public.blog_admins;
create policy blog_admins_read_self on public.blog_admins for select to authenticated
  using (user_id = auth.uid());

create or replace function public.blog_can_admin()
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select (auth.role() is null and session_user in ('postgres', 'supabase_admin'))
    or coalesce(auth.role() = 'service_role', false)
    or exists (select 1 from public.blog_admins where user_id = auth.uid());
$$;

create or replace function public.blog_assert_admin()
returns void language plpgsql security invoker set search_path = public, pg_temp
as $$ begin
  if not public.blog_can_admin() then
    raise exception using errcode = '42501', message = 'BLOG_ADMIN_REQUIRED';
  end if;
end $$;

create or replace function public.blog_assert_service()
returns void language plpgsql security invoker set search_path = public, pg_temp
as $$ begin
  if not ((auth.role() is null and session_user in ('postgres', 'supabase_admin'))
    or coalesce(auth.role() = 'service_role', false)) then
    raise exception using errcode = '42501', message = 'BLOG_SERVICE_ROLE_REQUIRED';
  end if;
end $$;

create or replace function public.blog_validate_content(p_input jsonb)
returns void language plpgsql immutable security invoker set search_path = public, pg_temp
as $$
declare s jsonb; u text; h text;
begin
  if jsonb_typeof(p_input) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'BLOG_INPUT_MUST_BE_OBJECT';
  end if;
  if jsonb_typeof(p_input->'slug') is distinct from 'string'
    or jsonb_typeof(p_input->'title') is distinct from 'string'
    or jsonb_typeof(p_input->'excerpt') is distinct from 'string'
    or jsonb_typeof(p_input->'category') is distinct from 'string'
    or jsonb_typeof(p_input->'content') is distinct from 'string' then
    raise exception using errcode = '22023', message = 'BLOG_TEXT_FIELDS_MUST_BE_STRINGS';
  end if;
  if coalesce(p_input->>'slug', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or length(p_input->>'slug') > 120 then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_SLUG';
  end if;
  if length(btrim(coalesce(p_input->>'title', ''))) not between 1 and 160
    or length(btrim(coalesce(p_input->>'excerpt', ''))) not between 1 and 600
    or length(btrim(coalesce(p_input->>'content', ''))) not between 1 and 20000 then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_TEXT_LENGTH';
  end if;
  if coalesce(p_input->>'category', '') not in
    ('売却', '購入', '相続', '住み替え', '名古屋・地域情報', '不動産の基礎知識') then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_CATEGORY';
  end if;
  if jsonb_typeof(p_input->'sources') is distinct from 'array'
    or jsonb_array_length(p_input->'sources') > 10 then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_SOURCES';
  end if;
  for s in select value from jsonb_array_elements(p_input->'sources') loop
    if jsonb_typeof(s) is distinct from 'object' then
      raise exception using errcode = '22023', message = 'BLOG_SOURCE_MUST_BE_OBJECT';
    end if;
    -- Sources are stored verbatim in approved snapshots: reject hidden/private
    -- extra fields rather than allowing them to escape through the public view.
    if (s - array['title','url','checkedAt']::text[]) <> '{}'::jsonb then
      raise exception using errcode = '22023', message = 'BLOG_UNEXPECTED_SOURCE_FIELDS';
    end if;
    if jsonb_typeof(s->'title') is distinct from 'string'
      or jsonb_typeof(s->'url') is distinct from 'string'
      or jsonb_typeof(s->'checkedAt') is distinct from 'string'
      or length(btrim(coalesce(s->>'title', ''))) not between 1 and 300 then
      raise exception using errcode = '22023', message = 'BLOG_INVALID_SOURCE_TITLE';
    end if;
    u := s->>'url';
    if u is null or length(u) > 2048 or u ~ '[[:space:][:cntrl:]]'
      or u !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*(?::443)?([/?#]|$)' then
      raise exception using errcode = '22023', message = 'BLOG_SOURCE_URL_MUST_BE_PUBLIC_HTTPS';
    end if;
    h := lower(substring(u from '^https://([^/?#:]+)'));
    if h is null or h !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' or h not like '%.%'
      or h ~ '^[0-9.]+$' or h like '%..%' or h like '%.-%' or h like '%-.%'
      or h ~ '(^|\.)(localhost|local|internal|lan|invalid|test|example|onion)$' then
      raise exception using errcode = '22023', message = 'BLOG_SOURCE_URL_MUST_BE_PUBLIC_HTTPS';
    end if;
    if coalesce(s->>'checkedAt', '') !~ '^\d{4}-\d{2}-\d{2}(T.*)?$' then
      raise exception using errcode = '22023', message = 'BLOG_INVALID_SOURCE_CHECKED_AT';
    end if;
    begin perform (s->>'checkedAt')::timestamptz;
    exception when others then
      raise exception using errcode = '22023', message = 'BLOG_INVALID_SOURCE_CHECKED_AT';
    end;
  end loop;
end $$;

create or replace function public.blog_content_hash(p_input jsonb)
returns text language sql immutable security invoker
set search_path = public, extensions, pg_temp
as $$
  select encode(extensions.digest(convert_to(jsonb_build_object(
    'slug', p_input->>'slug', 'title', p_input->>'title',
    'excerpt', p_input->>'excerpt', 'category', p_input->>'category',
    'content', p_input->>'content', 'sources', p_input->'sources'
  )::text, 'UTF8'), 'sha256'), 'hex');
$$;

create table if not exists public.blog_drafts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  excerpt text not null,
  category text not null,
  content text not null,
  sources jsonb not null default '[]'::jsonb,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'rejected', 'published')),
  revision integer not null default 1 check (revision > 0),
  content_hash text not null,
  origin text not null default 'manual' check (origin in ('manual', 'automation')),
  workflow_date date,
  review_feedback text not null default '',
  revision_requested_at timestamptz,
  notified_revision integer,
  notified_content_hash text,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  check ((origin = 'automation' and workflow_date is not null)
    or (origin = 'manual' and workflow_date is null))
);
create unique index if not exists blog_drafts_automation_day
  on public.blog_drafts(workflow_date) where origin = 'automation';
alter table public.blog_drafts enable row level security;
drop policy if exists blog_drafts_admin on public.blog_drafts;
create policy blog_drafts_admin on public.blog_drafts for select to authenticated
  using (public.blog_can_admin());

create table if not exists public.blog_publications (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.blog_drafts(id),
  revision integer not null check (revision > 0),
  content_hash text not null,
  slug text not null,
  title text not null,
  excerpt text not null,
  category text not null,
  content text not null,
  sources jsonb not null,
  status text not null default 'published' check (status = 'published'),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  published_at timestamptz not null,
  unique (draft_id, revision)
);
alter table public.blog_publications enable row level security;
drop policy if exists blog_publications_public_read on public.blog_publications;
create policy blog_publications_public_read on public.blog_publications for select
  to anon, authenticated using (status = 'published');
drop policy if exists blog_publications_admin_insert on public.blog_publications;

create or replace view public.blog_published_posts with (security_invoker = true) as
  select distinct on (draft_id)
    draft_id as id, slug, title, excerpt, category, content, sources,
    created_at, updated_at, published_at
  from public.blog_publications
  where status = 'published'
  order by draft_id, revision desc;

create table if not exists public.blog_notification_outbox (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.blog_drafts(id),
  revision integer not null,
  content_hash text not null,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'cancelled', 'failed')),
  attempts integer not null default 0,
  claim_token uuid,
  locked_until timestamptz,
  retry_after timestamptz not null default now(),
  last_error text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (draft_id, revision)
);
alter table public.blog_notification_outbox enable row level security;
create index if not exists blog_outbox_pending
  on public.blog_notification_outbox(status, retry_after, created_at);

create table if not exists public.blog_review_events (
  event_id text primary key,
  draft_id uuid not null references public.blog_drafts(id),
  revision integer not null,
  content_hash text not null,
  action text not null check (action in ('approve', 'reject', 'revise')),
  actor text not null,
  result jsonb,
  created_at timestamptz not null default now()
);
alter table public.blog_review_events enable row level security;
drop policy if exists blog_review_events_admin on public.blog_review_events;
create policy blog_review_events_admin on public.blog_review_events for select to authenticated
  using (public.blog_can_admin());

create or replace function public.blog_draft_json(p_draft public.blog_drafts)
returns jsonb language sql stable security invoker set search_path = public, pg_temp
as $$ select jsonb_build_object(
  'id', p_draft.id, 'slug', p_draft.slug, 'title', p_draft.title,
  'excerpt', p_draft.excerpt, 'category', p_draft.category,
  'content', p_draft.content, 'sources', p_draft.sources,
  'status', p_draft.status, 'revision', p_draft.revision,
  'contentHash', p_draft.content_hash, 'origin', p_draft.origin,
  'workflowDate', p_draft.workflow_date, 'reviewFeedback', p_draft.review_feedback,
  'revisionRequestedAt', p_draft.revision_requested_at,
  'notifiedRevision', p_draft.notified_revision,
  'notifiedContentHash', p_draft.notified_content_hash,
  'notifiedAt', p_draft.notified_at, 'createdAt', p_draft.created_at,
  'updatedAt', p_draft.updated_at, 'publishedAt', p_draft.published_at
); $$;

create or replace function public.blog_prepare_draft()
returns trigger language plpgsql security invoker
set search_path = public, extensions, pg_temp
as $$
declare payload jsonb; new_hash text;
begin
  payload := jsonb_build_object('slug', new.slug, 'title', new.title,
    'excerpt', new.excerpt, 'category', new.category, 'content', new.content,
    'sources', new.sources);
  perform public.blog_validate_content(payload);
  new_hash := public.blog_content_hash(payload);
  if tg_op = 'INSERT' then
    new.revision := 1; new.status := 'pending_review';
    new.created_at := clock_timestamp(); new.updated_at := new.created_at;
    new.published_at := null;
    new.notified_revision := null; new.notified_content_hash := null;
    new.notified_at := null; new.review_feedback := '';
    new.revision_requested_at := null;
  else
    if new.origin is distinct from old.origin or new.workflow_date is distinct from old.workflow_date then
      raise exception using errcode = '22023', message = 'BLOG_ORIGIN_AND_WORKFLOW_DATE_ARE_IMMUTABLE';
    end if;
    if old.published_at is not null and new.slug is distinct from old.slug then
      raise exception using errcode = '22023', message = 'BLOG_PUBLISHED_SLUG_IMMUTABLE';
    end if;
    new.created_at := old.created_at;
    new.revision := old.revision;
    if new_hash is distinct from old.content_hash
      or (new.status = 'pending_review' and old.status in ('rejected', 'published'))
      or (old.revision_requested_at is not null and new.revision_requested_at is null) then
      new.revision := old.revision + 1; new.status := 'pending_review';
      new.notified_revision := null; new.notified_content_hash := null;
      new.notified_at := null; new.review_feedback := '';
      new.revision_requested_at := null;
    end if;
    new.updated_at := clock_timestamp();
  end if;
  new.content_hash := new_hash;
  return new;
end $$;
drop trigger if exists blog_prepare_draft on public.blog_drafts;
create trigger blog_prepare_draft before insert or update on public.blog_drafts
  for each row execute function public.blog_prepare_draft();

create or replace function public.blog_enqueue_notification()
returns trigger language plpgsql security invoker set search_path = public, pg_temp
as $$ begin
  if tg_op = 'INSERT' or new.revision is distinct from old.revision then
    update public.blog_notification_outbox set status = 'cancelled', locked_until = null
      where draft_id = new.id and revision <> new.revision and status in ('pending', 'sending');
  end if;
  return new;
end $$;
drop trigger if exists blog_enqueue_notification on public.blog_drafts;
create trigger blog_enqueue_notification after insert or update on public.blog_drafts
  for each row execute function public.blog_enqueue_notification();

create or replace function public.blog_publication_immutable()
returns trigger language plpgsql security invoker set search_path = public, pg_temp
as $$ begin
  raise exception using errcode = '42501', message = 'BLOG_PUBLICATION_SNAPSHOTS_ARE_IMMUTABLE';
end $$;
drop trigger if exists blog_publication_immutable on public.blog_publications;
create trigger blog_publication_immutable before update or delete on public.blog_publications
  for each row execute function public.blog_publication_immutable();

create or replace function public.save_blog_draft(p_input jsonb, p_expected_revision integer default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.blog_drafts; requested_id uuid;
begin
  perform public.blog_assert_admin(); perform public.blog_validate_content(p_input);
  if nullif(p_input->>'id', '') is not null then
    begin requested_id := (p_input->>'id')::uuid;
    exception when others then raise exception using errcode = '22023', message = 'BLOG_INVALID_DRAFT_ID'; end;
    select * into d from public.blog_drafts where id = requested_id for update;
    if not found then raise exception using errcode = 'PT404', message = 'BLOG_DRAFT_NOT_FOUND'; end if;
    if p_expected_revision is null or d.revision <> p_expected_revision then
      raise exception using errcode = 'PT409', message = 'BLOG_STALE_REVISION';
    end if;
    update public.blog_drafts set slug = p_input->>'slug', title = p_input->>'title',
      excerpt = p_input->>'excerpt', category = p_input->>'category',
      content = p_input->>'content', sources = p_input->'sources',
      status = 'pending_review', revision_requested_at = null
      where id = requested_id returning * into d;
  else
    insert into public.blog_drafts(slug, title, excerpt, category, content, sources, content_hash)
      values(p_input->>'slug', p_input->>'title', p_input->>'excerpt', p_input->>'category',
        p_input->>'content', p_input->'sources', '') returning * into d;
  end if;
  return public.blog_draft_json(d);
end $$;

create or replace function public.list_blog_drafts()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$ begin
  perform public.blog_assert_admin();
  return (select coalesce(jsonb_agg(public.blog_draft_json(d) order by d.updated_at desc), '[]'::jsonb)
    from public.blog_drafts d);
end $$;

create or replace function public.get_blog_draft(p_draft_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$ declare d public.blog_drafts; begin
  perform public.blog_assert_admin();
  select * into d from public.blog_drafts where id = p_draft_id;
  if not found then return null; end if;
  return public.blog_draft_json(d);
end $$;

create or replace function public.request_blog_review(p_draft_id uuid, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$ declare d public.blog_drafts; begin
  perform public.blog_assert_admin();
  select * into d from public.blog_drafts where id = p_draft_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'BLOG_DRAFT_NOT_FOUND'; end if;
  if p_expected_revision is null or d.revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'BLOG_STALE_REVISION';
  end if;
  if d.status <> 'pending_review' or d.revision_requested_at is not null then
    raise exception using errcode = 'PT409', message = 'BLOG_SAVE_REVISION_BEFORE_REQUESTING_REVIEW';
  end if;
  insert into public.blog_notification_outbox(draft_id, revision, content_hash)
    values(d.id, d.revision, d.content_hash)
    on conflict (draft_id, revision) do update set status = 'pending', attempts = 0,
      claim_token = null, locked_until = null, retry_after = now(), last_error = ''
      where blog_notification_outbox.status in ('failed','cancelled');
  perform pg_notify('blog_draft_queued', d.id::text);
  return public.blog_draft_json(d);
end $$;

create or replace function public.queue_blog_draft(p_input jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.blog_drafts; day date;
begin
  perform public.blog_assert_service(); perform public.blog_validate_content(p_input);
  if coalesce(p_input->>'workflowDate', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception using errcode = '22023', message = 'BLOG_WORKFLOW_DATE_REQUIRED';
  end if;
  begin day := (p_input->>'workflowDate')::date;
  exception when others then raise exception using errcode = '22023', message = 'BLOG_INVALID_WORKFLOW_DATE'; end;
  perform pg_advisory_xact_lock(hashtextextended('right-blog-auto:' || day::text, 0));
  select * into d from public.blog_drafts where origin = 'automation' and workflow_date = day for update;
  if found then
    if d.content_hash = public.blog_content_hash(p_input) then
      if d.status = 'pending_review' and d.revision_requested_at is null then
        perform public.request_blog_review(d.id, d.revision);
      end if;
      return public.blog_draft_json(d);
    end if;
    update public.blog_drafts set slug = p_input->>'slug', title = p_input->>'title',
      excerpt = p_input->>'excerpt', category = p_input->>'category', content = p_input->>'content',
      sources = p_input->'sources', status = 'pending_review', revision_requested_at = null
      where id = d.id returning * into d;
  else
    insert into public.blog_drafts(slug, title, excerpt, category, content, sources,
      content_hash, origin, workflow_date)
      values(p_input->>'slug', p_input->>'title', p_input->>'excerpt', p_input->>'category',
        p_input->>'content', p_input->'sources', '', 'automation', day) returning * into d;
  end if;
  perform public.request_blog_review(d.id, d.revision);
  return public.blog_draft_json(d);
end $$;

create or replace function public.review_blog_draft(
  p_draft_id uuid, p_revision integer, p_content_hash text, p_action text,
  p_event_id text, p_actor text, p_feedback text default '', p_require_notified boolean default true
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.blog_drafts; old_event public.blog_review_events;
  actor text; review_result jsonb; inserted integer; first_published timestamptz;
begin
  perform public.blog_assert_service();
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
  select * into d from public.blog_drafts where id = p_draft_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'BLOG_DRAFT_NOT_FOUND'; end if;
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

-- LINE pairing is initiated by an authenticated website administrator. No LINE
-- message can appoint its sender as owner without this short-lived one-use code.
create table if not exists public.blog_settings (
  singleton boolean primary key default true check (singleton),
  owner_line_user_id text check (owner_line_user_id is null or owner_line_user_id ~ '^U[0-9a-fA-F]{32}$'),
  paired_at timestamptz,
  pairing_code_hash text,
  pairing_code_expires_at timestamptz,
  pairing_admin_user_id uuid references auth.users(id)
);
insert into public.blog_settings(singleton) values(true) on conflict (singleton) do nothing;
alter table public.blog_settings enable row level security;

create table if not exists public.blog_line_pairing_events (
  event_id text primary key,
  code_hash text not null,
  line_user_id text not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.blog_line_pairing_events enable row level security;

create or replace function public.create_blog_pairing_code()
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$ declare s public.blog_settings; code text; expires_at timestamptz; begin
  perform public.blog_assert_admin();
  select * into s from public.blog_settings where singleton for update;
  if s.owner_line_user_id is not null then
    raise exception using errcode = 'PT409', message = 'BLOG_LINE_OWNER_ALREADY_PAIRED';
  end if;
  code := upper(encode(extensions.gen_random_bytes(6),'hex'));
  expires_at := clock_timestamp() + interval '10 minutes';
  update public.blog_settings set pairing_code_hash = encode(extensions.digest(convert_to(code,'UTF8'),'sha256'),'hex'),
    pairing_code_expires_at = expires_at, pairing_admin_user_id = auth.uid() where singleton;
  return jsonb_build_object('registrationCode',code,'expiresAt',expires_at);
end $$;

create or replace function public.pair_blog_line_owner(p_code text, p_line_user_id text, p_event_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$ declare s public.blog_settings; e public.blog_line_pairing_events; v_code_hash text; v_pair_result jsonb; begin
  perform public.blog_assert_service();
  if upper(btrim(coalesce(p_code,''))) !~ '^[0-9A-F]{12}$'
    or coalesce(p_line_user_id,'') !~ '^U[0-9a-fA-F]{32}$'
    or length(btrim(coalesce(p_event_id,''))) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'BLOG_INVALID_PAIRING_INPUT';
  end if;
  v_code_hash := encode(extensions.digest(convert_to(upper(btrim(p_code)),'UTF8'),'sha256'),'hex');
  select * into e from public.blog_line_pairing_events where event_id = p_event_id;
  if found then
    if e.code_hash <> v_code_hash or e.line_user_id <> p_line_user_id then
      raise exception using errcode = 'PT409', message = 'BLOG_EVENT_ID_CONFLICT';
    end if;
    return e.result || jsonb_build_object('outcome','duplicate');
  end if;
  select * into s from public.blog_settings where singleton for update;
  -- Recheck after the lock so concurrent redeliveries remain idempotent.
  select * into e from public.blog_line_pairing_events where event_id = p_event_id;
  if found then
    if e.code_hash <> v_code_hash or e.line_user_id <> p_line_user_id then
      raise exception using errcode = 'PT409', message = 'BLOG_EVENT_ID_CONFLICT';
    end if;
    return e.result || jsonb_build_object('outcome','duplicate');
  end if;
  if s.owner_line_user_id is not null then
    raise exception using errcode = 'PT409', message = 'BLOG_LINE_OWNER_ALREADY_PAIRED';
  end if;
  if s.pairing_code_hash is distinct from v_code_hash or s.pairing_code_expires_at is null
    or s.pairing_code_expires_at <= clock_timestamp() then
    raise exception using errcode = '22023', message = 'BLOG_PAIRING_CODE_INVALID_OR_EXPIRED';
  end if;
  update public.blog_settings set owner_line_user_id = p_line_user_id, paired_at = clock_timestamp(),
    pairing_code_hash = null, pairing_code_expires_at = null where singleton;
  v_pair_result := jsonb_build_object('outcome','paired','paired',true);
  insert into public.blog_line_pairing_events(event_id,code_hash,line_user_id,result)
    values(p_event_id,v_code_hash,p_line_user_id,v_pair_result);
  if to_regprocedure('public.wake_blog_notifications()') is not null then
    execute 'select public.wake_blog_notifications()';
  end if;
  return v_pair_result;
end $$;

create or replace function public.get_blog_line_status()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$ declare s public.blog_settings; begin
  perform public.blog_assert_admin();
  select * into s from public.blog_settings where singleton;
  return jsonb_build_object('paired',s.owner_line_user_id is not null,'pairedAt',s.paired_at,
    'ownerUserIdMasked',case when s.owner_line_user_id is null then null
      else left(s.owner_line_user_id,5) || '…' || right(s.owner_line_user_id,4) end);
end $$;

create or replace function public.get_blog_line_owner()
returns text language plpgsql stable security definer set search_path = public, pg_temp
as $$ begin
  perform public.blog_assert_service();
  return (select owner_line_user_id from public.blog_settings where singleton);
end $$;

create or replace function public.claim_blog_notification(p_draft_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare o public.blog_notification_outbox; d public.blog_drafts; owner_id text;
begin
  perform public.blog_assert_service();
  owner_id := public.get_blog_line_owner();
  if owner_id is null then return null; end if;
  -- All writers lock draft before outbox, avoiding save/review/finish deadlocks.
  select bd.* into d from public.blog_drafts bd where
    (p_draft_id is null or bd.id = p_draft_id) and bd.status = 'pending_review'
    and bd.revision_requested_at is null and exists (
      select 1 from public.blog_notification_outbox ob where ob.draft_id = bd.id
        and ob.revision = bd.revision and ob.content_hash = bd.content_hash and ob.attempts < 10
        and ((ob.status = 'pending' and ob.retry_after <= now())
          or (ob.status = 'sending' and ob.locked_until < now())))
    order by bd.created_at for update of bd skip locked limit 1;
  if not found then return null; end if;
  select * into o from public.blog_notification_outbox
    where draft_id = d.id and revision = d.revision and content_hash = d.content_hash
      and ((status = 'pending' and retry_after <= now()) or (status = 'sending' and locked_until < now()))
      and attempts < 10
    order by created_at for update skip locked limit 1;
  if not found then return null; end if;
  update public.blog_notification_outbox set status = 'sending', attempts = attempts + 1,
    claim_token = gen_random_uuid(), locked_until = now() + interval '5 minutes'
    where id = o.id returning * into o;
  -- The signed button can be pressed as soon as LINE accepts the push, before
  -- finish is called. Bare text approval is not used by the webhook.
  update public.blog_drafts set notified_revision = o.revision,
    notified_content_hash = o.content_hash, notified_at = now() where id = d.id returning * into d;
  return jsonb_build_object('claimId',o.id,'claimToken',o.claim_token,
    'draft',public.blog_draft_json(d),'ownerUserId',owner_id);
end $$;

create or replace function public.finish_blog_notification(
  p_claim_id uuid, p_claim_token uuid, p_success boolean, p_error text default ''
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare o public.blog_notification_outbox; d public.blog_drafts;
begin
  perform public.blog_assert_service();
  select * into o from public.blog_notification_outbox where id = p_claim_id;
  if not found then return jsonb_build_object('outcome','stale_claim'); end if;
  select * into d from public.blog_drafts where id = o.draft_id for update;
  select * into o from public.blog_notification_outbox where id = p_claim_id for update;
  if not found or o.claim_token is distinct from p_claim_token then
    return jsonb_build_object('outcome','stale_claim');
  end if;
  if o.status = 'sent' then return jsonb_build_object('outcome','duplicate_sent'); end if;
  if o.status <> 'sending' or o.locked_until < now() then
    return jsonb_build_object('outcome','stale_claim');
  end if;
  if d.revision <> o.revision or d.content_hash <> o.content_hash or d.status <> 'pending_review'
    or d.revision_requested_at is not null then
    update public.blog_notification_outbox set status = 'cancelled', locked_until = null where id = o.id;
    return jsonb_build_object('outcome','stale_revision');
  end if;
  if p_success then
    update public.blog_notification_outbox set status = 'sent', sent_at = now(),
      locked_until = null, last_error = '' where id = o.id;
    update public.blog_drafts set notified_revision = o.revision,
      notified_content_hash = o.content_hash, notified_at = now() where id = d.id;
    return jsonb_build_object('outcome','sent');
  end if;
  update public.blog_notification_outbox set status = case when attempts >= 10 then 'failed' else 'pending' end,
    locked_until = null, last_error = left(coalesce(p_error,''),500),
    retry_after = now() + make_interval(secs => least(3600, 30 * (2 ^ least(attempts,7))::integer))
    where id = o.id;
  update public.blog_drafts set notified_revision = null, notified_content_hash = null,
    notified_at = null where id = d.id and notified_revision = o.revision
      and notified_content_hash = o.content_hash;
  return jsonb_build_object('outcome','retry_scheduled');
end $$;

create or replace function public.resolve_single_notified_blog_draft()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare count_pending integer; d public.blog_drafts;
begin
  perform public.blog_assert_service();
  select count(*) into count_pending from public.blog_drafts
    where status = 'pending_review' and revision_requested_at is null
      and notified_revision = revision and notified_content_hash = content_hash and notified_at is not null;
  if count_pending = 0 then return null; end if;
  if count_pending <> 1 then
    raise exception using errcode = 'PT409', message = 'BLOG_AMBIGUOUS_PENDING_DRAFT';
  end if;
  select * into d from public.blog_drafts where status = 'pending_review' and revision_requested_at is null
    and notified_revision = revision and notified_content_hash = content_hash and notified_at is not null;
  return public.blog_draft_json(d);
end $$;

-- Explicit privileges. User-controlled JWT metadata is never used for admin access.
revoke all on public.blog_admins, public.blog_drafts, public.blog_publications,
  public.blog_notification_outbox, public.blog_review_events, public.blog_settings,
  public.blog_line_pairing_events from public, anon, authenticated;
grant select on public.blog_admins to authenticated;
grant select on public.blog_drafts, public.blog_publications, public.blog_review_events to authenticated;
-- Private mutations are possible only through the guarded definer RPCs.
drop policy if exists blog_outbox_admin on public.blog_notification_outbox;
grant select on public.blog_publications, public.blog_published_posts to anon;
grant select on public.blog_published_posts to authenticated;
-- Runtime credentials cannot truncate or delete approved snapshots. Allowlist
-- maintenance remains a privileged SQL-editor operation, outside the app.
revoke all on public.blog_admins, public.blog_drafts, public.blog_publications,
  public.blog_notification_outbox, public.blog_review_events, public.blog_settings,
  public.blog_line_pairing_events from service_role;
grant select on public.blog_admins to service_role;
grant select, insert on public.blog_publications to service_role;
grant select, insert, update on public.blog_drafts, public.blog_notification_outbox,
  public.blog_review_events, public.blog_settings, public.blog_line_pairing_events to service_role;
grant select on public.blog_published_posts to service_role;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'blog_can_admin','blog_assert_admin','blog_assert_service','blog_validate_content',
      'blog_content_hash','blog_draft_json','blog_prepare_draft','blog_enqueue_notification',
      'blog_publication_immutable','save_blog_draft','list_blog_drafts','get_blog_draft',
      'request_blog_review','queue_blog_draft','review_blog_draft','claim_blog_notification','finish_blog_notification',
      'resolve_single_notified_blog_draft','create_blog_pairing_code','pair_blog_line_owner',
      'get_blog_line_status','get_blog_line_owner')
  loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;
grant execute on function public.blog_can_admin(), public.blog_assert_admin(),
  public.blog_validate_content(jsonb), public.blog_content_hash(jsonb),
  public.blog_draft_json(public.blog_drafts), public.save_blog_draft(jsonb,integer),
  public.list_blog_drafts(), public.get_blog_draft(uuid),
  public.request_blog_review(uuid,integer), public.create_blog_pairing_code(), public.get_blog_line_status()
  to authenticated;

comment on function public.queue_blog_draft(jsonb) is
  'Privileged daily automation ingress. workflowDate is a JST YYYY-MM-DD date. Saves a private draft and outbox only; never publishes.';
comment on view public.blog_published_posts is
  'Latest approved immutable snapshot per article. No draft content, reviewer feedback, LINE IDs, or notification tokens are exposed.';

commit;
