-- Apply after contact-inquiries.sql and the group pairing migration.
begin;

alter table contact_private.line_outbox
  add constraint contact_line_status check (status in ('pending','sending','accepted','failed','review')),
  add column first_attempt_at timestamptz,
  add column attempts integer not null default 0,
  add column next_attempt_at timestamptz not null default now(),
  add column lease_id uuid,
  add column lease_until timestamptz,
  add column target_group text,
  add column accepted_at timestamptz,
  add column last_result text;
create index contact_line_outbox_due on contact_private.line_outbox(next_attempt_at,created_at) where status in ('pending','sending');

-- Only the digest is persisted. One brief, single-use invitation wakes the
-- fixed worker; it carries no receipt, customer information or group ID.
create table contact_private.line_dispatch_wake (
  purpose text primary key check (purpose in ('probe','dispatch')),
  digest bytea not null,
  expires timestamptz not null
);
alter table contact_private.line_dispatch_wake enable row level security;
revoke all on contact_private.line_dispatch_wake from public,anon,authenticated,service_role;

create table contact_private.line_dispatch_health (
  singleton boolean primary key default true check(singleton),
  identity_status text not null check(identity_status in ('verified','mismatched','no_credentials','provider_unavailable')),
  checked_at timestamptz not null
);
alter table contact_private.line_dispatch_health enable row level security;
revoke all on contact_private.line_dispatch_health from public,anon,authenticated,service_role;

create function contact_private.issue_line_wake(p_probe boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  proof text;
  issued boolean;
begin
  if not p_probe and (not exists (select 1 from contact_private.line_group) or not exists (
    select 1 from contact_private.line_outbox where
      (status='pending' and next_attempt_at<=now()) or (status='sending' and lease_until<=now())
  )) then return false; end if;
  if not pg_try_advisory_xact_lock(1853020916,3) then return false; end if;
  proof := encode(extensions.gen_random_bytes(32),'hex');
  insert into contact_private.line_dispatch_wake(purpose,digest,expires)
    values(case when p_probe then 'probe' else 'dispatch' end,extensions.digest(proof,'sha256'),now()+interval '2 minutes')
    on conflict(purpose) do update set digest=excluded.digest, expires=excluded.expires
      where contact_private.line_dispatch_wake.expires<=now() returning true into issued;
  if issued then
    perform net.http_post(
      url:='https://zwmbmwsdamtliafkyyyg.supabase.co/functions/v1/contact-line-notify',
      body:='{}'::jsonb,
      headers:=jsonb_build_object('content-type','application/json','x-right-contact-wake',proof),
      timeout_milliseconds:=80000
    );
  end if;
  return coalesce(issued,false);
exception when others then
  -- The queue entry remains durable; cron retries a failed wake.
  return false;
end $$;

create function contact_private.wake_line_dispatch() returns boolean
language sql security definer set search_path='' as $$ select contact_private.issue_line_wake(false) $$;
create function contact_private.probe_line_dispatch() returns boolean
language sql security definer set search_path='' as $$ select contact_private.issue_line_wake(true) $$;

create function contact_private.after_contact_line_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin perform contact_private.wake_line_dispatch(); return null; end $$;
create trigger contact_line_enqueue_wake after insert on contact_private.line_outbox
  for each statement execute function contact_private.after_contact_line_change();
create trigger contact_line_pair_wake after insert or update on contact_private.line_group
  for each statement execute function contact_private.after_contact_line_change();

create function contact_private.begin_line_dispatch(p_proof text) returns text
language plpgsql security definer set search_path='' as $$
declare consumed text;
begin
  if p_proof is null or p_proof !~ '^[a-f0-9]{64}$' then return null; end if;
  delete from contact_private.line_dispatch_wake where expires>clock_timestamp()
    and digest=extensions.digest(p_proof,'sha256') returning purpose into consumed;
  return consumed;
end $$;

create function contact_private.claim_line_notice() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  target text;
  item contact_private.line_outbox%rowtype;
  claim_time timestamptz := clock_timestamp();
begin
  select group_id into target from contact_private.line_group where singleton;
  if target is null or target !~ '^C[0-9a-fA-F]{32}$' then return null; end if;

  -- LINE retains a retry key for 24h. Once the first delivery could be older
  -- than that, request manual review instead of risking a duplicate.
  update contact_private.line_outbox set status='review',last_result='check_previous_delivery',lease_id=null,lease_until=null
    where (status='pending' or (status='sending' and lease_until<=claim_time))
      and (first_attempt_at<=claim_time-interval '23 hours' or target_group<>target);
  select * into item from contact_private.line_outbox where
    (status='pending' and next_attempt_at<=claim_time) or (status='sending' and lease_until<=claim_time)
    order by created_at,receipt limit 1 for update skip locked;
  if not found then return null; end if;
  update contact_private.line_outbox set status='sending', attempts=attempts+1,
    lease_id=gen_random_uuid(),lease_until=claim_time+interval '90 seconds',target_group=target,
    first_attempt_at=coalesce(first_attempt_at,claim_time)
    where receipt=item.receipt returning * into item;
  return jsonb_build_object('receipt',item.receipt,'group',target,'retryKey',item.retry_key,'lease',item.lease_id);
end $$;

create function contact_private.finish_line_notice(p_receipt text,p_lease uuid,p_result text) returns boolean
language plpgsql security definer set search_path='' as $$
declare done boolean;
begin
  if p_result is null or p_result not in ('accepted','already_accepted','unavailable','quota','credentials','rejected','unknown_conflict') then
    raise exception 'Unknown delivery result';
  end if;
  update contact_private.line_outbox set
    status=case when p_result in ('accepted','already_accepted') then 'accepted'
                when p_result='rejected' then 'failed' when p_result='unknown_conflict' then 'review' else 'pending' end,
    accepted_at=case when p_result in ('accepted','already_accepted') then clock_timestamp() else null end,
    next_attempt_at=clock_timestamp()+make_interval(secs=>greatest(case when p_result='quota' then 300 else 0 end,
      least(3600,15*(1<<least(attempts,8))))), lease_id=null, lease_until=null,last_result=p_result
    where receipt=p_receipt and lease_id=p_lease and status='sending' returning true into done;
  return coalesce(done,false);
end $$;

create function contact_private.record_line_identity(p_status text) returns void
language sql security definer set search_path='' as $$
  insert into contact_private.line_dispatch_health(identity_status,checked_at) values(p_status,clock_timestamp())
    on conflict(singleton) do update set identity_status=excluded.identity_status, checked_at=excluded.checked_at
$$;
create function public.record_contact_line_identity(p_status text) returns void
language sql security invoker set search_path='' as $$ select contact_private.record_line_identity(p_status) $$;

create function public.begin_contact_line_dispatch(p_proof text) returns text
language sql security invoker set search_path='' as $$ select contact_private.begin_line_dispatch(p_proof) $$;
create function public.claim_contact_line_notice() returns jsonb
language sql security invoker set search_path='' as $$ select contact_private.claim_line_notice() $$;
create function public.finish_contact_line_notice(p_receipt text,p_lease uuid,p_result text) returns boolean
language sql security invoker set search_path='' as $$ select contact_private.finish_line_notice(p_receipt,p_lease,p_result) $$;

revoke all on function contact_private.probe_line_dispatch(),contact_private.issue_line_wake(boolean),
  contact_private.record_line_identity(text),public.record_contact_line_identity(text),contact_private.wake_line_dispatch(),contact_private.after_contact_line_change(),
  contact_private.begin_line_dispatch(text),contact_private.claim_line_notice(),contact_private.finish_line_notice(text,uuid,text),
  public.begin_contact_line_dispatch(text),public.claim_contact_line_notice(),public.finish_contact_line_notice(text,uuid,text)
  from public,anon,authenticated,service_role;
grant usage on schema contact_private to service_role;
grant execute on function contact_private.record_line_identity(text),public.record_contact_line_identity(text),
  contact_private.begin_line_dispatch(text),contact_private.claim_line_notice(),
  contact_private.finish_line_notice(text,uuid,text),public.begin_contact_line_dispatch(text),
  public.claim_contact_line_notice(),public.finish_contact_line_notice(text,uuid,text) to service_role;

do $$
begin
  if not exists (select 1 from pg_extension where extname='pg_cron')
    or not exists (select 1 from pg_extension where extname='pg_net') then
    raise exception 'Contact notification requires the project pg_net and pg_cron extensions';
  end if;
  if exists (select 1 from cron.job where jobname='right_contact_line_dispatch') then
    raise exception 'A contact dispatch schedule already exists';
  end if;
  perform cron.schedule('right_contact_line_dispatch','* * * * *','select contact_private.wake_line_dispatch();');
end $$;
notify pgrst,'reload schema';
commit;
