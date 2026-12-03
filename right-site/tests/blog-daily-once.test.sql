-- queue_blog_draft_once acceptance plan: apply database/blog.sql and
-- database/blog-daily-once.sql first, then run this COMPLETE file in a dedicated
-- postgres session with ON_ERROR_STOP. No HTTP/Edge/LINE calls. Extra dispatch
-- hooks are disabled only within this transaction and all changes ROLLBACK.
-- Tests use synthetic blog rows only; auth.users/blog_admins/FieldMap are untouched.
-- Covers grants, caller spoofing, validation, first-save delegation, identical
-- and changed retry payloads, unchanged outbox/feedback/timestamps, and a
-- previously published day. It is one transaction, not a live-write smoke test.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '5s';
set local blog.suppress_dispatch = 'on';
create temporary table blog_acceptance_bootstrap(dummy boolean) on commit drop;

-- Suppress only extra, application-defined hooks in this transaction. The two
-- draft invariants and the immutable-publication trigger remain enabled.
-- This also suppresses a production Supabase database-webhook trigger without
-- changing its configuration or letting an acceptance fixture send a message.
do $isolate$
declare t record;
begin
  if session_user <> 'postgres' then
    raise exception 'Run the complete acceptance file in a privileged database session';
  end if;
  for t in
    select c.oid::regclass as relation_name, g.tgname
    from pg_trigger g join pg_class c on c.oid = g.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in
      ('blog_admins','blog_drafts','blog_publications','blog_notification_outbox',
       'blog_review_events','blog_settings','blog_line_pairing_events')
      and not g.tgisinternal and g.tgenabled <> 'D'
      and not (c.relname = 'blog_drafts' and g.tgname in
        ('blog_prepare_draft','blog_enqueue_notification'))
      and not (c.relname = 'blog_publications' and g.tgname = 'blog_publication_immutable')
  loop
    execute format('alter table %s disable trigger %I', t.relation_name, t.tgname);
  end loop;
end
$isolate$;

create function pg_temp.blog_test_assert(p_ok boolean, p_label text)
returns void language plpgsql security invoker set search_path = pg_catalog, pg_temp
as $$ begin
  if p_ok is distinct from true then raise exception 'FAIL: %', p_label; end if;
end $$;

create function pg_temp.blog_test_error(p_sql text, p_expected_state text, p_label text)
returns void language plpgsql security invoker set search_path = pg_catalog, pg_temp
as $$ declare actual_state text; begin
  begin execute p_sql;
  exception when others then actual_state := sqlstate; end;
  if actual_state is distinct from p_expected_state then
    raise exception 'FAIL: %; expected SQLSTATE %, received %',
      p_label, p_expected_state, coalesce(actual_state, 'no error');
  end if;
end $$;

create function pg_temp.blog_test_private(p_sql text, p_label text)
returns void language plpgsql security invoker set search_path = pg_catalog, pg_temp
as $$ declare row_count bigint; denied boolean := false; begin
  begin execute p_sql into row_count;
  exception when insufficient_privilege then denied := true; end;
  if not denied and row_count is distinct from 0 then
    raise exception 'FAIL: %; private rows were readable', p_label;
  end if;
end $$;

-- JWT fixtures simulate PostgREST's already-verified identity. These claims are
-- local to this transaction, contain no credentials, and cannot be supplied by
-- an actual browser to set its database role. Deliberately misleading metadata
-- proves that admin access comes from blog_admins, not user_metadata.
create function pg_temp.blog_test_as(p_role text, p_user uuid default null)
returns void language plpgsql security invoker
as $$ begin
  if p_role not in ('database','anon','authenticated','service_role') then
    raise exception 'Unknown acceptance-test role';
  end if;
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claims', case when p_role = 'database' then '{}' else
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('role',p_role,'sub',p_user::text,
      'user_metadata',pg_catalog.jsonb_build_object('role','admin','is_admin',true)))::text end, true);
  perform pg_catalog.set_config('request.jwt.claim.role', case when p_role = 'database' then '' else p_role end, true);
  perform pg_catalog.set_config('request.jwt.claim.sub', coalesce(p_user::text,''), true);
  if p_role <> 'database' then execute format('set local role %I',p_role); end if;
end $$;

do $temp_access$
begin
  execute format('grant usage on schema %I to anon, authenticated, service_role',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
end
$temp_access$;


do $daily_once_acceptance$
declare
  v_day date := date '2090-01-01' + floor(random()*10000)::integer;
  v_run text := replace(gen_random_uuid()::text,'-','');
  v_input jsonb;
  v_changed jsonb;
  v_first jsonb;
  v_again jsonb;
  v_row jsonb;
  v_outbox jsonb;
  v_publications jsonb;
  v_id uuid;
  v_hash text;
  v_user uuid := gen_random_uuid();
begin
  while exists(select 1 from public.blog_drafts where origin='automation' and workflow_date=v_day) loop
    v_day := v_day + 1;
  end loop;
  v_input := jsonb_build_object('workflowDate',v_day::text,'slug','daily-once-' || v_run,
    'title','Daily once acceptance fixture','excerpt','Private synthetic fixture.',
    'category','売却','content','PRIVATE-DAILY-ONCE-' || v_run,'sources','[]'::jsonb);
  v_changed := v_input || jsonb_build_object('slug','changed-on-retry-' || v_run,
    'title','A changed title must not replace the first draft',
    'category','購入','content','CHANGED-PAYLOAD-MUST-NOT-BE-SAVED-' || v_run);

  perform pg_temp.blog_test_assert(has_function_privilege('service_role',
    'public.queue_blog_draft_once(jsonb)','EXECUTE'),'service role can call the once RPC');
  perform pg_temp.blog_test_assert(not has_function_privilege('anon',
    'public.queue_blog_draft_once(jsonb)','EXECUTE'),'anonymous cannot call the once RPC');
  perform pg_temp.blog_test_assert(not has_function_privilege('authenticated',
    'public.queue_blog_draft_once(jsonb)','EXECUTE'),'CMS users cannot call the once RPC');
  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_error(format('select public.queue_blog_draft_once(%L::jsonb)',v_input),
    '42501','anonymous input is denied before any draft operation');
  perform pg_temp.blog_test_as('authenticated',v_user);
  perform pg_temp.blog_test_error(format('select public.queue_blog_draft_once(%L::jsonb)',v_input),
    '42501','authenticated user_metadata cannot impersonate a service caller');

  perform pg_temp.blog_test_as('service_role');
  perform pg_temp.blog_test_error(format('select public.queue_blog_draft_once(%L::jsonb)',
    v_input || jsonb_build_object('workflowDate','2090-02-30')),
    '22023','invalid calendar date is rejected');
  perform pg_temp.blog_test_error(format('select public.queue_blog_draft_once(%L::jsonb)',
    v_input || jsonb_build_object('content',null)),
    '22023','original content type validation still applies');
  v_first := public.queue_blog_draft_once(v_input);
  v_id := (v_first->>'id')::uuid; v_hash := v_first->>'contentHash';
  perform pg_temp.blog_test_assert(v_first->>'status'='pending_review'
    and (v_first->>'revision')::integer=1 and v_first->>'workflowDate'=v_day::text
    and v_first->>'origin'='automation','first save delegates to the original private queue');

  perform pg_temp.blog_test_as('database');
  select to_jsonb(d) into v_row from public.blog_drafts d where id=v_id;
  select jsonb_agg(to_jsonb(o) order by o.id) into v_outbox
    from public.blog_notification_outbox o where draft_id=v_id;
  perform pg_temp.blog_test_assert(jsonb_array_length(v_outbox)=1,'first save creates one notification outbox row');
  perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_publications where draft_id=v_id),
    'queueing never publishes');
  perform pg_temp.blog_test_assert((select count(*)=1 from pg_locks
    where pid=pg_backend_pid() and locktype='advisory' and mode='ExclusiveLock' and granted),
    'once wrapper and original queue re-enter the same date advisory lock');

  perform pg_temp.blog_test_as('service_role');
  v_again := public.queue_blog_draft_once(v_input);
  perform pg_temp.blog_test_assert(v_again=v_first,'identical retry returns the exact same private draft JSON');
  v_again := public.queue_blog_draft_once(v_changed);
  perform pg_temp.blog_test_assert(v_again=v_first,'changed retry payload also returns the original draft JSON');
  perform pg_temp.blog_test_error(format('select public.queue_blog_draft_once(%L::jsonb)',
    jsonb_set(v_input,'{sources}',jsonb_build_array(jsonb_build_object(
      'title','Source','url','https://www.mlit.go.jp/','checkedAt',current_date::text,'privateNotes','forbidden')))),
    '22023','existing-row return cannot bypass strict source validation');
  perform pg_temp.blog_test_error(format('select public.queue_blog_draft_once(%L::jsonb)',
    v_input || jsonb_build_object('workflowDate','not-a-date')),
    '22023','existing-row return cannot bypass workflow date validation');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select to_jsonb(d)=v_row from public.blog_drafts d where id=v_id),
    'retries preserve every saved draft field including timestamps');
  perform pg_temp.blog_test_assert((select jsonb_agg(to_jsonb(o) order by o.id)=v_outbox
    from public.blog_notification_outbox o where draft_id=v_id),'retries do not edit or recreate the outbox');

  -- A failed notification is an operator retry decision, not a reason for the
  -- content-generation task to requeue, replace text or clear private feedback.
  update public.blog_notification_outbox set status='failed',attempts=3,last_error='synthetic-test-error',
    retry_after=now()+interval '1 day' where draft_id=v_id;
  update public.blog_drafts set review_feedback='Keep this existing private feedback',
    notified_revision=1,notified_content_hash=v_hash,notified_at=now() where id=v_id;
  select to_jsonb(d) into v_row from public.blog_drafts d where id=v_id;
  select jsonb_agg(to_jsonb(o) order by o.id) into v_outbox
    from public.blog_notification_outbox o where draft_id=v_id;
  perform pg_temp.blog_test_as('service_role');
  v_again := public.queue_blog_draft_once(v_changed);
  perform pg_temp.blog_test_assert(v_again->>'reviewFeedback'='Keep this existing private feedback',
    'retry preserves existing private feedback');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select to_jsonb(d)=v_row from public.blog_drafts d where id=v_id),
    'retry leaves reviewed draft metadata unchanged');
  perform pg_temp.blog_test_assert((select jsonb_agg(to_jsonb(o) order by o.id)=v_outbox
    from public.blog_notification_outbox o where draft_id=v_id),'failed notification is not automatically requeued');

  -- The existing service approval is used only for this uncommitted synthetic
  -- fixture so a same-day generator retry can be checked after publication.
  perform pg_temp.blog_test_as('service_role');
  perform public.review_blog_draft(v_id,1,v_hash,'approve','daily-once-test:' || v_run,'service:test-fixture','',true);
  perform pg_temp.blog_test_as('database');
  select to_jsonb(d) into v_row from public.blog_drafts d where id=v_id;
  select jsonb_agg(to_jsonb(p) order by p.revision) into v_publications
    from public.blog_publications p where draft_id=v_id;
  select jsonb_agg(to_jsonb(o) order by o.id) into v_outbox
    from public.blog_notification_outbox o where draft_id=v_id;
  perform pg_temp.blog_test_assert(jsonb_array_length(v_publications)=1,'synthetic fixture has one approved snapshot');
  -- Native postgres is the other supported caller. A differing slug would fail
  -- in the old queue after publication; the once RPC must simply return it.
  v_again := public.queue_blog_draft_once(v_changed);
  perform pg_temp.blog_test_assert(v_again->>'status'='published' and (v_again->>'revision')::integer=1,
    'native postgres receives the same already-published day without reopening it');
  perform pg_temp.blog_test_as('service_role');
  v_again := public.queue_blog_draft_once(v_changed);
  perform pg_temp.blog_test_assert(v_again->>'status'='published','service retry cannot reopen a published day');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select to_jsonb(d)=v_row from public.blog_drafts d where id=v_id),
    'published draft fields remain byte-for-byte unchanged');
  perform pg_temp.blog_test_assert((select jsonb_agg(to_jsonb(p) order by p.revision)=v_publications
    from public.blog_publications p where draft_id=v_id),'published snapshots are unchanged and not duplicated');
  perform pg_temp.blog_test_assert((select jsonb_agg(to_jsonb(o) order by o.id)=v_outbox
    from public.blog_notification_outbox o where draft_id=v_id),'published-day retry does not requeue a notification');
  raise notice 'PASS: daily-once grants, validation, first save, unchanged retries/outbox/feedback and published-day preservation';
end
$daily_once_acceptance$;

reset role;
rollback;
