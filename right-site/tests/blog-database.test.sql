-- Blog database acceptance tests for database/blog.sql.
-- Run the COMPLETE file as the database postgres / supabase_admin session.
-- This file deliberately ends in ROLLBACK. It does not call Edge Functions,
-- LINE, pg_net, or any HTTP API. It selects an enrolled administrator internally
-- only to simulate verified JWT claims; it never prints that ID or uses a real
-- LINE ID. It never inserts into or changes auth.users / blog_admins.
-- Run after the migration, in a dedicated connection, with ON_ERROR_STOP when
-- using psql. An exception means FAIL; the last NOTICE is emitted only on PASS.
-- Cryptographic LINE signature/owner checks belong to the mocked Edge tests;
-- this suite verifies the database trust boundary and publication invariants.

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

do $acceptance$
declare
  v_run uuid := gen_random_uuid();
  v_admin uuid;
  v_stranger uuid := gen_random_uuid();
  v_line text;
  v_prefix text;
  v_input jsonb;
  v_next_input jsonb;
  v_auto_input jsonb;
  v_draft jsonb;
  v_next jsonb;
  v_auto jsonb;
  v_result jsonb;
  v_pair jsonb;
  v_code text;
  v_claim jsonb;
  v_claim_old jsonb;
  v_claim_next jsonb;
  v_id uuid;
  v_auto_id uuid;
  v_hash text;
  v_content text;
  v_first_published timestamptz;
  v_day date;
  v_table text;
begin
  v_prefix := 'acceptance-' || replace(v_run::text,'-','');
  v_line := 'U' || md5(v_run::text || ':line-owner');

  foreach v_table in array array['blog_admins','blog_drafts','blog_publications',
    'blog_notification_outbox','blog_review_events','blog_settings','blog_line_pairing_events'] loop
    perform pg_temp.blog_test_assert((select c.relrowsecurity from pg_class c
      where c.oid = to_regclass('public.' || v_table)), 'RLS enabled: ' || v_table);
  end loop;
  perform pg_temp.blog_test_assert(not has_function_privilege('authenticated',
    'public.review_blog_draft(uuid,integer,text,text,text,text,text,boolean)','EXECUTE'),
    'authenticated cannot call the service review RPC');
  perform pg_temp.blog_test_assert(not has_table_privilege('authenticated',
    'public.blog_publications','INSERT'), 'authenticated cannot insert a publication');
  perform pg_temp.blog_test_assert(not has_table_privilege('service_role',
    'public.blog_publications','TRUNCATE'), 'service role cannot truncate approved snapshots');
  perform pg_temp.blog_test_assert(not has_table_privilege('service_role',
    'public.blog_publications','DELETE'), 'service role cannot delete approved snapshots directly');
  perform pg_temp.blog_test_assert(not exists (select 1 from information_schema.columns
    where table_schema='public' and table_name='blog_published_posts'
      and column_name in ('review_feedback','notified_at','notified_revision',
        'notified_content_hash','owner_line_user_id','pairing_code_hash')),
    'public view excludes private review/pairing fields');

  -- Reuse an already enrolled administrator ONLY as a local JWT identity.
  -- Do not touch auth.users or its signup hooks; the stranger needs no auth row
  -- because denied read/write calls must fail before creating any owned record.
  select user_id into v_admin from public.blog_admins order by user_id limit 1;
  perform pg_temp.blog_test_assert(v_admin is not null,
    'an administrator must already be enrolled before running this suite');
  while exists (select 1 from public.blog_admins where user_id=v_stranger) loop
    v_stranger := gen_random_uuid();
  end loop;

  -- This singleton change is uncommitted and restored by the final rollback.
  update public.blog_settings set owner_line_user_id=null, paired_at=null,
    pairing_code_hash=null, pairing_code_expires_at=null, pairing_admin_user_id=null
    where singleton;
  v_input := jsonb_build_object('slug',v_prefix,'title','SQL acceptance draft',
    'excerpt','Private synthetic fixture; never a real article.',
    'category','不動産の基礎知識','content','PRIVATE-FIXTURE-' || v_run::text,
    'sources',jsonb_build_array(jsonb_build_object('title','Official source fixture',
      'url','https://www.mlit.go.jp/','checkedAt',current_date::text)));

  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform pg_temp.blog_test_error(format('select public.save_blog_draft(%L::jsonb,null)',
    jsonb_set(v_input,'{sources,0,privateNotes}','"PRIVATE-NOT-REVIEWED"'::jsonb)),
    '22023', 'source objects cannot carry undisplayed private metadata');
  foreach v_table in array array['title','url','checkedAt'] loop
    perform pg_temp.blog_test_error(format('select public.save_blog_draft(%L::jsonb,null)',
      jsonb_set(v_input,array['sources','0',v_table],'42'::jsonb)),
      '22023', 'source field must be a JSON string: ' || v_table);
    perform pg_temp.blog_test_error(format('select public.save_blog_draft(%L::jsonb,null)',
      jsonb_set(v_input,array['sources','0',v_table],'null'::jsonb)),
      '22023', 'source field cannot be JSON null: ' || v_table);
  end loop;
  v_draft := public.save_blog_draft(v_input,null);
  v_id := (v_draft->>'id')::uuid; v_hash := v_draft->>'contentHash';
  v_content := v_draft->>'content';
  perform pg_temp.blog_test_assert(v_draft->>'status'='pending_review'
    and (v_draft->>'revision')::integer=1 and v_hash ~ '^[0-9a-f]{64}$',
    'saving creates only a private versioned draft');
  perform pg_temp.blog_test_assert(public.get_blog_draft(v_id)->>'content'=v_content,
    'administrator can retrieve the draft');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,false)',
    v_id,v_hash,'approve',v_prefix || ':admin-bypass','line:' || v_line,''), '42501',
    'even an administrator cannot bypass LINE by setting require_notified=false');
  perform pg_temp.blog_test_error(format('update public.blog_drafts set status=%L where id=%L',
    'published',v_id), '42501', 'administrator cannot directly mutate draft workflow fields');
  perform pg_temp.blog_test_error(format('insert into public.blog_notification_outbox(draft_id,revision,content_hash) values(%L,1,%L)',
    v_id,v_hash), '42501', 'administrator cannot forge a notification');
  perform pg_temp.blog_test_error(format('insert into public.blog_review_events(event_id,draft_id,revision,content_hash,action,actor) values(%L,%L,1,%L,%L,%L)',
    v_prefix || ':forged',v_id,v_hash,'approve','line:' || v_line), '42501',
    'administrator cannot forge a review event');
  perform pg_temp.blog_test_error(format('insert into public.blog_publications(draft_id,revision,content_hash,slug,title,excerpt,category,content,sources,created_at,updated_at,published_at) values(%L,1,%L,%L,%L,%L,%L,%L,%L::jsonb,now(),now(),now())',
    v_id,v_hash,v_prefix,'forged','forged','購入','forged','[]'), '42501',
    'administrator cannot insert an unapproved public snapshot');

  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_notification_outbox
    where draft_id=v_id), 'manual save does not enqueue or send');
  perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_publications
    where draft_id=v_id), 'manual save is unpublished');

  perform pg_temp.blog_test_as('authenticated',v_stranger);
  perform pg_temp.blog_test_assert(not public.blog_can_admin(), 'user metadata cannot appoint an administrator');
  perform pg_temp.blog_test_private('select count(*) from public.blog_drafts', 'non-admin draft table privacy');
  perform pg_temp.blog_test_private('select count(*) from public.blog_notification_outbox', 'non-admin outbox privacy');
  perform pg_temp.blog_test_private('select count(*) from public.blog_review_events', 'non-admin review event privacy');
  perform pg_temp.blog_test_private('select count(*) from public.blog_settings', 'non-admin LINE settings privacy');
  perform pg_temp.blog_test_error(format('select public.get_blog_draft(%L)',v_id), '42501', 'non-admin get RPC');
  perform pg_temp.blog_test_error('select public.list_blog_drafts()', '42501', 'non-admin list RPC');
  perform pg_temp.blog_test_error(format('select public.save_blog_draft(%L::jsonb,null)',v_input), '42501', 'non-admin save RPC');
  perform pg_temp.blog_test_error(format('select public.request_blog_review(%L,1)',v_id), '42501', 'non-admin review request');
  perform pg_temp.blog_test_error('select public.create_blog_pairing_code()', '42501', 'non-admin cannot pair LINE');
  perform pg_temp.blog_test_error('select public.get_blog_line_status()', '42501', 'non-admin cannot inspect pairing');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,false)',
    v_id,v_hash,'approve',v_prefix || ':stranger','line:' || v_line,''), '42501', 'non-admin review RPC');

  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_private('select count(*) from public.blog_drafts', 'anonymous draft privacy');
  perform pg_temp.blog_test_private('select count(*) from public.blog_notification_outbox', 'anonymous outbox privacy');
  perform pg_temp.blog_test_private('select count(*) from public.blog_review_events', 'anonymous review privacy');
  perform pg_temp.blog_test_private('select count(*) from public.blog_settings', 'anonymous pairing privacy');
  perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_published_posts where id=v_id),
    'anonymous visitor cannot read an unpublished draft');
  perform pg_temp.blog_test_error(format('select public.get_blog_draft(%L)',v_id), '42501', 'anonymous private RPC');

  perform pg_temp.blog_test_as('service_role');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,true)',
    v_id,v_hash,'approve',v_prefix || ':not-notified','line:' || v_line,''), 'PT409',
    'service review still requires a notified matching tuple');
  perform pg_temp.blog_test_assert(public.claim_blog_notification(v_id) is null,
    'no claim exists before explicit review request / pairing');

  perform pg_temp.blog_test_as('authenticated',v_admin);
  v_pair := public.create_blog_pairing_code(); v_code := v_pair->>'registrationCode';
  perform pg_temp.blog_test_assert(v_code ~ '^[A-F0-9]{12}$', 'registration code format');
  perform pg_temp.blog_test_error(format('select public.pair_blog_line_owner(%L,%L,%L)',
    v_code,v_line,v_prefix || ':browser-pair'), '42501', 'browser cannot appoint the LINE owner directly');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select pairing_code_hash <> v_code
    and length(pairing_code_hash)=64 from public.blog_settings where singleton), 'pairing stores a hash, not the code');
  update public.blog_settings set pairing_code_expires_at=clock_timestamp()-interval '1 second' where singleton;
  perform pg_temp.blog_test_as('service_role');
  perform pg_temp.blog_test_error(format('select public.pair_blog_line_owner(%L,%L,%L)',
    v_code,v_line,v_prefix || ':expired'), '22023', 'expired pairing code');
  perform pg_temp.blog_test_as('authenticated',v_admin);
  v_pair := public.create_blog_pairing_code(); v_code := v_pair->>'registrationCode';
  perform pg_temp.blog_test_as('service_role');
  v_result := public.pair_blog_line_owner(v_code,v_line,v_prefix || ':paired');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='paired', 'service pairs the synthetic owner');
  perform pg_temp.blog_test_assert(public.get_blog_line_owner()=v_line, 'paired owner is bound in storage');
  v_result := public.pair_blog_line_owner(v_code,v_line,v_prefix || ':paired');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='duplicate', 'pairing event redelivery is idempotent');
  perform pg_temp.blog_test_error(format('select public.pair_blog_line_owner(%L,%L,%L)',
    v_code,'U' || md5(v_run::text || ':attacker'),v_prefix || ':paired'), 'PT409', 'pairing event cannot change identity');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select pairing_code_hash is null and pairing_code_expires_at is null
    from public.blog_settings where singleton), 'pairing code is consumed once');

  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform public.request_blog_review(v_id,1);
  perform public.request_blog_review(v_id,1);
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_notification_outbox
    where draft_id=v_id and revision=1), 'duplicate request creates one outbox row');
  perform pg_temp.blog_test_as('service_role');
  v_claim_old := public.claim_blog_notification(v_id);
  perform pg_temp.blog_test_assert(v_claim_old->>'ownerUserId'=v_line
    and v_claim_old->'draft'->>'contentHash'=v_hash, 'claim binds registered owner and exact revision/hash');
  v_result := public.finish_blog_notification((v_claim_old->>'claimId')::uuid,
    (v_claim_old->>'claimToken')::uuid,false,'synthetic_failure_no_network');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='retry_scheduled', 'failed delivery remains retryable');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,true)',
    v_id,v_hash,'approve',v_prefix || ':failed-delivery','line:' || v_line,''), 'PT409', 'failed delivery clears notification authority');
  perform pg_temp.blog_test_as('database');
  update public.blog_notification_outbox set retry_after=now()-interval '1 second' where draft_id=v_id;
  perform pg_temp.blog_test_as('service_role');
  v_claim := public.claim_blog_notification(v_id);
  v_result := public.finish_blog_notification((v_claim_old->>'claimId')::uuid,
    (v_claim_old->>'claimToken')::uuid,true,'');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='stale_claim', 'obsolete claim token cannot mark notified');
  v_result := public.finish_blog_notification((v_claim->>'claimId')::uuid,(v_claim->>'claimToken')::uuid,true,'');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='sent', 'successful simulated finish records the notified tuple');
  v_result := public.finish_blog_notification((v_claim->>'claimId')::uuid,(v_claim->>'claimToken')::uuid,true,'');
  perform pg_temp.blog_test_assert(v_result->>'outcome'='duplicate_sent', 'duplicate delivery finish is idempotent');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,true)',
    v_id,repeat('0',64),'approve',v_prefix || ':wrong-hash','line:' || v_line,''), 'PT409', 'wrong content hash is rejected');
  v_result := public.review_blog_draft(v_id,1,v_hash,'approve',v_prefix || ':approved','line:' || v_line,'',true);
  perform pg_temp.blog_test_assert(v_result->>'outcome'='approved', 'exact notified version can be approved');
  v_result := public.review_blog_draft(v_id,1,v_hash,'approve',v_prefix || ':approved','line:' || v_line,'',true);
  perform pg_temp.blog_test_assert(v_result->>'outcome'='duplicate', 'review event redelivery is idempotent');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,true)',
    v_id,v_hash,'reject',v_prefix || ':approved','line:' || v_line,''), 'PT409', 'an event ID cannot change its review action');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_publications where draft_id=v_id),
    'duplicate approval does not duplicate publication');
  select published_at into v_first_published from public.blog_publications where draft_id=v_id and revision=1;
  perform pg_temp.blog_test_error(format('update public.blog_publications set content=%L where draft_id=%L',
    'tampered',v_id), '42501', 'approved snapshots cannot be updated, even by privileged application code');
  perform pg_temp.blog_test_error(format('delete from public.blog_publications where draft_id=%L',v_id),
    '42501', 'approved snapshots cannot be deleted');
  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_assert((select content=v_content from public.blog_published_posts where id=v_id),
    'public visitor receives only the approved snapshot');

  v_next_input := v_input || jsonb_build_object('id',v_id,'content',v_content || '-EDITED-PRIVATE');
  perform pg_temp.blog_test_as('authenticated',v_admin);
  v_next := public.save_blog_draft(v_next_input,1);
  perform pg_temp.blog_test_assert((v_next->>'revision')::integer=2
    and v_next->>'status'='pending_review' and v_next->>'contentHash'<>v_hash
    and v_next->>'notifiedAt' is null, 'editing requires a new unnotified revision');
  perform pg_temp.blog_test_error(format('select public.save_blog_draft(%L::jsonb,1)',v_next_input),
    'PT409', 'stale save revision is rejected');
  perform pg_temp.blog_test_error(format('select public.save_blog_draft(%L::jsonb,2)',
    v_next_input || jsonb_build_object('slug',v_prefix || '-renamed')), '22023', 'published slug remains bound to its article');
  perform pg_temp.blog_test_as('service_role');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,1,%L,%L,%L,%L,%L,true)',
    v_id,v_hash,'approve',v_prefix || ':stale-review','line:' || v_line,''), 'PT409', 'old signed tuple cannot approve an edited article');
  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_assert((select content=v_content from public.blog_published_posts where id=v_id),
    'pending edits cannot overwrite the public snapshot');
  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform public.request_blog_review(v_id,2);
  perform pg_temp.blog_test_as('service_role');
  v_claim_next := public.claim_blog_notification(v_id);
  -- The signed button may arrive immediately after LINE accepts the push,
  -- before the worker finishes. Exercise this race without any external call.
  v_result := public.review_blog_draft(v_id,2,v_next->>'contentHash','approve',
    v_prefix || ':approved-v2','line:' || v_line,'',true);
  perform pg_temp.blog_test_assert(v_result->>'outcome'='approved', 'current claimed tuple supports a fast signed-button click');
  perform public.finish_blog_notification((v_claim_next->>'claimId')::uuid,
    (v_claim_next->>'claimToken')::uuid,true,'');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select status='published' from public.blog_drafts where id=v_id),
    'late notification finish cannot revert an approved draft');
  perform pg_temp.blog_test_assert((select count(*)=2 from public.blog_publications where draft_id=v_id),
    'reapproval appends exactly one new immutable snapshot');
  perform pg_temp.blog_test_assert((select content=v_content and content_hash=v_hash
    and published_at=v_first_published from public.blog_publications where draft_id=v_id and revision=1),
    'the original approved snapshot is unchanged');
  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_assert((select content=v_next_input->>'content'
    from public.blog_published_posts where id=v_id), 'latest approved snapshot is public');

  perform pg_temp.blog_test_as('database');
  v_day := date '2300-01-01' + (abs(hashtextextended(v_run::text,0) % 36500))::integer;
  while exists (select 1 from public.blog_drafts where origin='automation' and workflow_date=v_day) loop
    v_day := v_day + 1;
  end loop;
  v_auto_input := v_input || jsonb_build_object('slug',v_prefix || '-daily','workflowDate',v_day::text);
  perform pg_temp.blog_test_as('authenticated',v_admin);
  perform pg_temp.blog_test_error(format('select public.queue_blog_draft(%L::jsonb)',v_auto_input),
    '42501', 'administrator cannot impersonate daily automation');
  perform pg_temp.blog_test_as('service_role');
  v_auto := public.queue_blog_draft(v_auto_input); v_auto_id := (v_auto->>'id')::uuid;
  v_result := public.queue_blog_draft(v_auto_input);
  perform pg_temp.blog_test_assert(v_result->>'id'=v_auto->>'id'
    and v_result->>'revision'=v_auto->>'revision', 'same JST workflow date and content are idempotent');
  perform pg_temp.blog_test_as('database');
  perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_drafts
    where origin='automation' and workflow_date=v_day), 'one automatic draft per workflow day');
  perform pg_temp.blog_test_assert((select count(*)=1 from public.blog_notification_outbox
    where draft_id=v_auto_id), 'idempotent automation creates one notification');
  perform pg_temp.blog_test_as('service_role');
  v_auto := public.queue_blog_draft(v_auto_input || jsonb_build_object('content','CHANGED-' || v_run::text));
  perform pg_temp.blog_test_assert((v_auto->>'revision')::integer=2, 'same-day changed content creates a new revision');
  v_claim := public.claim_blog_notification(v_auto_id);
  perform public.finish_blog_notification((v_claim->>'claimId')::uuid,(v_claim->>'claimToken')::uuid,true,'');
  v_result := public.review_blog_draft(v_auto_id,2,v_auto->>'contentHash','reject',
    v_prefix || ':rejected','line:' || v_line,'Synthetic rejection.',true);
  perform pg_temp.blog_test_assert(v_result->>'outcome'='rejected', 'rejection stays private');
  v_auto := public.queue_blog_draft(v_auto_input || jsonb_build_object('content','REVISE-' || v_run::text));
  v_claim := public.claim_blog_notification(v_auto_id);
  perform public.finish_blog_notification((v_claim->>'claimId')::uuid,(v_claim->>'claimToken')::uuid,true,'');
  v_result := public.review_blog_draft(v_auto_id,(v_auto->>'revision')::integer,
    v_auto->>'contentHash','revise',v_prefix || ':revise','line:' || v_line,'Synthetic revision request.',true);
  perform pg_temp.blog_test_assert(v_result->>'outcome'='revision_requested', 'revision request does not publish');
  perform pg_temp.blog_test_error(format('select public.review_blog_draft(%L,%s,%L,%L,%L,%L,%L,true)',
    v_auto_id,(v_auto->>'revision')::integer,v_auto->>'contentHash','approve',
    v_prefix || ':closed','line:' || v_line,''), 'PT409', 'revision-requested version cannot later be approved');
  perform pg_temp.blog_test_as('anon');
  perform pg_temp.blog_test_assert((select count(*)=0 from public.blog_published_posts where id=v_auto_id),
    'automation, rejection, and revision requests never expose a draft');
  perform pg_temp.blog_test_as('database');
  raise notice 'PASS: blog database acceptance assertions completed; every fixture/configuration change will now be rolled back. No external delivery was attempted.';
end
$acceptance$;

-- Restores synthetic drafts, outbox/events, singleton pairing,
-- temporary helpers, trigger enablement, all local roles/settings, and deferred
-- pg_notify messages. There is intentionally no durable result table.
rollback;
