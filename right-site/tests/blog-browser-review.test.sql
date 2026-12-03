
-- Run AFTER database/blog.sql and database/blog-browser-review.sql.
-- Execute the COMPLETE file only in a dedicated privileged database session.
-- No HTTP/Edge/LINE invocation; all fixtures, trigger isolation and decisions
-- are transaction-local and the file always ends with ROLLBACK on success.
-- Existing auth.users/blog_admins are read only, never created or modified.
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
  if session_user not in ('postgres', 'supabase_admin') then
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


do $browser_review_acceptance$
declare
  v_admin uuid;
  v_stranger uuid := gen_random_uuid();
  v_run text := replace(gen_random_uuid()::text, '-', '');
  v_input jsonb;
  v_draft jsonb;
  v_next jsonb;
  v_result jsonb;
  v_id uuid;
  v_hash text;
  v_actor text;
  v_action text;
  v_table text;
  v_feedback text;
begin
  perform pg_temp.blog_test_assert(to_regprocedure(
    'public.review_my_notified_blog_draft(uuid,integer,text,text,text)') is not null,
    'browser review migration must be applied');
  perform pg_temp.blog_test_assert(has_function_privilege('authenticated',
    'public.review_my_notified_blog_draft(uuid,integer,text,text,text)','EXECUTE'),
    'authenticated may enter the guarded browser RPC');
  perform pg_temp.blog_test_assert(not has_function_privilege('anon',
    'public.review_my_notified_blog_draft(uuid,integer,text,text,text)','EXECUTE'),
    'anonymous cannot execute browser decisions');
  perform pg_temp.blog_test_assert(not has_function_privilege('service_role',
    'public.review_my_notified_blog_draft(uuid,integer,text,text,text)','EXECUTE'),
    'service role uses its existing separate entry point');
  foreach v_table in array array['anon','authenticated','service_role'] loop
    perform pg_temp.blog_test_assert(not has_function_privilege(v_table,
      'public.blog_review_draft_transaction(uuid,integer,text,text,text,text,text,boolean)','EXECUTE'),
      'internal transaction helper is not API-executable: ' || v_table);
  end loop;
  perform pg_temp.blog_test_assert(not has_function_privilege('authenticated',
    'public.review_blog_draft(uuid,integer,text,text,text,text,text,boolean)','EXECUTE'),
    'existing LINE/service entry point remains private');
  perform pg_temp.blog_test_assert(has_function_privilege('service_role',
    'public.review_blog_draft(uuid,integer,text,text,text,text,text,boolean)','EXECUTE'),
    'existing LINE/service entry point remains usable');
  perform pg_temp.blog_test_assert(not has_table_privilege('authenticated',
    'public.blog_publications','INSERT,UPDATE,DELETE,TRUNCATE'),
    'browser review does not grant direct publication writes');
  foreach v_table in array array['blog_admins','blog_drafts','blog_publications','blog_review_events'] loop
    perform pg_temp.blog_test_assert((select c.relrowsecurity from pg_class c
      where c.oid=to_regclass('public.' || v_table)), 'RLS remains enabled: ' || v_table);
  end loop;

  select user_id into v_admin from public.blog_admins order by user_id limit 1;
  perform pg_temp.blog_test_assert(v_admin is not null,
    'an existing enrolled administrator is required; no auth fixtures are created');
  while exists(select 1 from public.blog_admins where user_id=v_stranger) loop
    v_stranger := gen_random_uuid();
  end loop;
  v_input := jsonb_build_object('slug','browser-review-' || v_run,
    'title','Browser review acceptance fixture','excerpt','Private synthetic fixture.',
    'category','売却','content','PRIVATE-BROWSER-FIXTURE-' || v_run,'sources','[]'::jsonb);
  perform pg_temp.blog_test_as('authenticated',v_admin);
  v_draft := public.save_blog_draft(v_input,null);
  v_id := (v_draft->>'id')::uuid; v_hash := v_draft->>'contentHash';

  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    '42501','anonymous browser decision denied');
  perform pg_temp.blog_test_as('authenticated',v_stranger);
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    '42501','user_metadata admin flags cannot replace blog_admins membership');
  perform pg_temp.blog_test_as('authenticated');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    '42501','authenticated role without a verified user ID is denied');
  perform pg_temp.blog_test_as('service_role');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    '42501','service caller cannot use browser identity');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    '42501','security definer ownership does not impersonate an administrator');

  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform pg_temp.blog_test_error(format(
    'select public.blog_review_draft_transaction(%L,1,%L,%L,%L,%L,%L,false)',
    v_id,v_hash,'approve','forged-event','forged-actor',''),
    '42501','administrator cannot call internal helper or bypass notification');
  perform pg_temp.blog_test_error(format(
    'select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,false)',
    v_id,v_hash,'approve','forged-event','forged-actor',''),
    '42501','administrator still cannot call service entry point');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    'PT409','saving alone does not enable approval');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'publish'),
    '22023','unknown decisions are rejected');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L,%L)',v_id,v_hash,'revise',repeat('x',8001)),
    '22023','oversized feedback is rejected before any decision');

  -- Queueing is not proof that the exact revision has been notified.
  perform public.request_blog_review(v_id,1);
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    'PT409','queued but unnotified version cannot be approved');
  perform pg_temp.blog_test_as('database');
  update public.blog_drafts set notified_revision=2,notified_content_hash=v_hash,notified_at=now() where id=v_id;
  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    'PT409','wrong notified revision cannot be approved');
  perform pg_temp.blog_test_as('database');
  update public.blog_drafts set notified_revision=1,notified_content_hash=repeat('0',64),notified_at=now() where id=v_id;
  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    'PT409','wrong notified content cannot be approved');
  perform pg_temp.blog_test_as('database');
  update public.blog_drafts set notified_content_hash=v_hash,notified_at=null where id=v_id;
  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    'PT409','missing notification timestamp cannot enable approval');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_publications where draft_id=v_id),
    'all failed browser decisions leave public snapshots empty');
  perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_review_events where draft_id=v_id),
    'all failed browser decisions roll back their event writes');
  update public.blog_drafts set notified_at=now() where id=v_id;
  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,2,%L,%L)',v_id,v_hash,'approve'),
    'PT409','caller cannot approve a different revision');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,repeat('1',64),'approve'),
    'PT409','caller cannot approve different content');
  v_result := public.review_my_notified_blog_draft(v_id,1,v_hash,'approve');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='approved'
    and v_result->>'status'='published' and (v_result->>'revision')::integer=1,
    'allowlisted administrator approves exactly the notified saved version');
  v_result := public.review_my_notified_blog_draft(v_id,1,v_hash,'approve');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='duplicate','HTTP retry is idempotent');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'reject'),
    'PT409','another action cannot undo a closed approval');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_publications where draft_id=v_id),
    'retry creates exactly one immutable publication');
  perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_review_events where draft_id=v_id),
    'retry creates exactly one browser event');
  select actor into v_actor from public.blog_review_events where draft_id=v_id;
  perform pg_temp.blog_test_assert(v_actor='admin:' || v_admin::text,
    'audit actor comes from verified administrator identity');
  perform pg_temp.blog_test_assert(not exists(select 1 from public.blog_notification_outbox
    where draft_id=v_id and status in ('pending','sending')),'approval closes the pending notification outbox');

  -- Public snapshot stays unchanged after a private edit; old browser actions
  -- fail even if they are retries of a previously successful old decision.
  perform pg_temp.blog_test_as('authenticated',v_admin);
  v_next := public.save_blog_draft(v_input || jsonb_build_object('id',v_id,'content','EDITED-PRIVATE-' || v_run),1);
  perform pg_temp.blog_test_assert((v_next->>'revision')::integer=2,'content edit creates a new revision');
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
    'PT409','stale already-approved browser card cannot act after an edit');
  v_hash := v_next->>'contentHash';
  perform pg_temp.blog_test_error(format(
    'select public.review_my_notified_blog_draft(%L,2,%L,%L)',v_id,v_hash,'approve'),
    'PT409','edited version needs a new notification');
  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_assert((select content='PRIVATE-BROWSER-FIXTURE-' || v_run
    from public.blog_published_posts where id=v_id),'private edit does not alter the approved public snapshot');

  -- Rejection and revision requests cannot publish. Same-decision retries keep
  -- the first feedback, even though closing the review clears notified fields.
  foreach v_action in array array['reject','revise'] loop
    perform pg_temp.blog_test_as('authenticated',v_admin);
    v_draft := public.save_blog_draft(v_input || jsonb_build_object('slug','browser-' || v_action || '-' || v_run),null);
    v_id := (v_draft->>'id')::uuid; v_hash := v_draft->>'contentHash';
    perform pg_temp.blog_test_as('database');
    update public.blog_drafts set notified_revision=1,notified_content_hash=v_hash,notified_at=now() where id=v_id;
    perform pg_temp.blog_test_as('authenticated',v_admin);
    v_feedback := 'Original feedback: ' || v_action;
    v_result := public.review_my_notified_blog_draft(v_id,1,v_hash,v_action,v_feedback);
    perform pg_temp.blog_test_assert(v_result->>'outcome'=case when v_action='reject' then 'rejected' else 'revision_requested' end,
      'browser nonpublication decision: ' || v_action);
    v_result := public.review_my_notified_blog_draft(v_id,1,v_hash,v_action,'Retry must not replace feedback');
    perform pg_temp.blog_test_assert(v_result->>'outcome'='duplicate','nonpublication retry is idempotent: ' || v_action);
    perform pg_temp.blog_test_error(format(
      'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,'approve'),
      'PT409','closed nonpublication decision cannot later publish: ' || v_action);
    perform pg_temp.blog_test_as('database');
    perform pg_temp.blog_test_assert((select review_feedback=v_feedback from public.blog_drafts where id=v_id),
      'first feedback survives HTTP retry: ' || v_action);
    perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_publications where draft_id=v_id),
      'reject/revise creates no public snapshot: ' || v_action);
    perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_review_events where draft_id=v_id),
      'reject/revise retries have one audit event: ' || v_action);

    -- Even unchanged text starts a fresh review revision after rejection or a
    -- revision request; the prior action's retry key must not swallow it.
    perform pg_temp.blog_test_as('authenticated',v_admin);
    v_next := public.save_blog_draft(v_input || jsonb_build_object(
      'id',v_id,'slug','browser-' || v_action || '-' || v_run),1);
    perform pg_temp.blog_test_assert((v_next->>'revision')::integer=2
      and v_next->>'contentHash'=v_hash and v_next->>'status'='pending_review',
      'unchanged content reopens as a new review revision: ' || v_action);
    perform pg_temp.blog_test_error(format(
      'select public.review_my_notified_blog_draft(%L,1,%L,%L)',v_id,v_hash,v_action),
      'PT409','old decision retry cannot close the new review revision: ' || v_action);
    perform pg_temp.blog_test_error(format(
      'select public.review_my_notified_blog_draft(%L,2,%L,%L)',v_id,v_hash,v_action),
      'PT409','reopened same-content review still needs notification: ' || v_action);
    perform pg_temp.blog_test_as('database');
    update public.blog_drafts set notified_revision=2,notified_content_hash=v_hash,notified_at=now() where id=v_id;
    perform pg_temp.blog_test_as('authenticated',v_admin);
    v_result := public.review_my_notified_blog_draft(v_id,2,v_hash,v_action,'Fresh review feedback');
    perform pg_temp.blog_test_assert(v_result->>'outcome'=case when v_action='reject' then 'rejected' else 'revision_requested' end,
      'same action operates on the new notified review instead of an old retry: ' || v_action);
    perform pg_temp.blog_test_as('database');
    perform pg_temp.blog_test_assert((select count(*)=2 from public.blog_review_events where draft_id=v_id),
      'separate review revisions have separate decision events: ' || v_action);
    perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_publications where draft_id=v_id),
      'reopened rejection/revision still cannot publish: ' || v_action);
  end loop;

  -- Existing signed-LINE installations keep their original service RPC shape.
  perform pg_temp.blog_test_as('authenticated',v_admin);
  v_draft := public.save_blog_draft(v_input || jsonb_build_object('slug','line-compatible-' || v_run),null);
  v_id := (v_draft->>'id')::uuid; v_hash := v_draft->>'contentHash';
  perform pg_temp.blog_test_as('database');
  update public.blog_drafts set notified_revision=1,notified_content_hash=v_hash,notified_at=now() where id=v_id;
  perform pg_temp.blog_test_as('service_role');
  v_result := public.review_blog_draft(v_id,1,v_hash,'approve','line-compatible:' || v_run,'line:fixture','',true);
  perform pg_temp.blog_test_assert(v_result->>'outcome'='approved','service review contract remains compatible');
  v_result := public.review_blog_draft(v_id,1,v_hash,'approve','line-compatible:' || v_run,'line:fixture','',true);
  perform pg_temp.blog_test_assert(v_result->>'outcome'='duplicate','service review idempotency remains compatible');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_publications where draft_id=v_id),
    'service retries still create one snapshot');
  raise notice 'PASS: protected browser review trust boundary, exact notification, retry, stale version, rejection/revision and LINE compatibility';
end
$browser_review_acceptance$;

reset role;
rollback;
