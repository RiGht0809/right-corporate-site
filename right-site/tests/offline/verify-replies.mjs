// Offline-only PGlite integration checks. No fetch, production database, secrets, or LINE/AI APIs.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

const db=new PGlite({extensions:{pgcrypto}});
const owner='10000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002';
const ownerLine='U'+'a'.repeat(32),customer='U'+'b'.repeat(32),otherLine='U'+'c'.repeat(32);
const hello='お問い合わせありがとうございます。\n空き家の状況についてお伺いできますか。';
const edited='ご相談ありがとうございます。\n相続の手続きについて、わかる範囲でお聞かせください。';
const one=async (sql,args=[]) => (await db.query(sql,args)).rows[0];
const scalar=async (...args)=>Object.values(await one(...args))[0];
const exec=async (sql,args=[])=>db.query(sql,args);
const runSql=async filename=>db.exec(readFileSync(new URL('../../database/'+filename+'.sql',import.meta.url),'utf8'));

async function as(role,sql,args=[],uid='') {
  assert.ok(['anon','authenticated','service_role'].includes(role));
  try {
    await db.exec('set role '+role);
    await one("select set_config('request.jwt.claim.role',$1,false),set_config('request.jwt.claim.sub',$2,false)",[role,uid]);
    return await scalar(sql,args);
  } finally {
    await db.exec("reset role; reset request.jwt.claim.role; reset request.jwt.claim.sub;");
  }
}
const reject=(fn,code)=>assert.rejects(fn,e=>e.code===code || (Array.isArray(code)&&code.includes(e.code)));
const check=(text)=>console.log('PASS',text);

const submit=input=>as('anon','select public.submit_contact_inquiry($1::jsonb)',[JSON.stringify(input)]);
const preference=input=>as('anon','select public.set_contact_preference($1::jsonb)',[JSON.stringify(input)]);
const view=(receipt,uid=owner)=>as('authenticated','select public.get_contact_reply($1)',[receipt],uid);
const web=(receipt,version,action,body,uid=owner)=>as('authenticated','select public.decide_contact_reply($1,$2,$3,$4)',[receipt,version,action,body],uid);
const line=(ticket,action='approve',sender=ownerLine,event=randomUUID())=>as('service_role','select public.decide_contact_reply_line($1,$2,$3,$4,$5,$6)',[ticket.receipt,ticket.version,ticket.nonce,action,sender,event]);
const bind=(t,user=customer,event=randomUUID())=>as('service_role','select public.bind_contact_reply($1,$2,$3,$4)',[t.receipt,t.lineCode,user,event]);
const claim=()=>as('service_role','select public.claim_contact_reply()');
const finish=(ticket,result,body=null)=>as('service_role','select public.finish_contact_reply($1,$2,$3,$4)',[ticket.receipt,ticket.lease,result,body]);
const forceDue=receipt=>exec("update contact_private.reply_jobs set next_at=now()-interval '1 second' where receipt=$1",[receipt]);

async function inquiry(method='line',message='実家が空き家です。') {
  const intake={requestId:randomUUID(),contactToken:randomBytes(32).toString('hex'),name:'架空のご相談者',topic:'相続',message,consent:true};
  const {receipt}=await submit(intake);
  const pref={receipt,contactToken:intake.contactToken,method,email:'fixture@example.invalid',phone:'00000000000'};
  return {receipt,pref,intake};
}
async function create(message) {
  const o=await inquiry('line',message);
  const response=await preference(o.pref);
  assert.match(response.lineCode,/^[0-9A-F]{24}$/);
  return {...o,...response};
}
async function expectClaim(t,kind) {
  const c=await claim();
  assert.equal(c?.kind,kind);
  assert.equal(c.receipt,t.receipt);
  return c;
}
async function prepare({test=false,body=hello,message}={}) {
  const t=await create(message);
  if(test) await exec("update contact_private.reply_jobs set test=true,code_hash=null where receipt=$1",[t.receipt]);
  else assert.equal(await bind(t),'linked');
  const d=await expectClaim(t,'draft');
  assert.equal(await finish(d,'drafted',body),true);
  const review=await expectClaim(t,'review');
  assert.equal(review.to,ownerLine);
  assert.equal(review.test,test);
  assert.equal(await finish(review,'accepted'),true);
  return {t,review};
}

async function setup() {
  await db.exec(`
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema auth;
    create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true),'') $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz,raw_app_meta_data jsonb,banned_until timestamptz,deleted_at timestamptz);
    insert into auth.users values ('${owner}',now(),'{"providers":["google"]}'),('${other}',now(),'{"provider":"google"}');
    create table public.blog_admins (user_id uuid primary key);
    insert into public.blog_admins values ('${owner}');
    create table public.blog_settings(singleton boolean primary key,owner_line_user_id text,pairing_admin_user_id uuid);
    insert into public.blog_settings values (true,'${ownerLine}','${owner}');
    create function public.get_blog_line_owner() returns text language sql as $$ select owner_line_user_id from public.blog_settings where singleton $$;
    create function public.blog_assert_service() returns void language plpgsql as $$
      begin
        if auth.role() is distinct from 'service_role' then raise exception using errcode='42501',message='SERVICE_ONLY'; end if;
      end $$;
    -- Mock network + cron inside in-memory Postgres only, including the extension availability gate.
    create schema net;
    create table net.wakes(id bigserial, body jsonb, valid boolean);
    create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$
      declare v bigint;
      begin
        insert into net.wakes(body,valid) values ($2,($3->>'x-right-contact-wake') ~ '^[a-f0-9]{64}$') returning id into v;
        return v;
      end $$;
    create schema cron;
    create table cron.job(jobname text primary key,schedule text,command text);
    create function cron.schedule(n text,s text,c text) returns bigint language plpgsql as $$
      begin insert into cron.job values(n,s,c); return 1; end $$;
    create schema fixture;
    create view fixture.pg_extension as select extname from pg_catalog.pg_extension union all values ('pg_cron'),('pg_net');
    set search_path=fixture,pg_catalog,public;
  `);
  await runSql('contact-inquiries');
  await runSql('contact-required-reply-details');
  await runSql('contact-line-pairing');
  await runSql('contact-line-dispatch');
  await runSql('contact-jikka-line-summary');
  await db.exec('reset search_path');
  const old=await inquiry();
  assert.equal((await preference(old.pref)).lineCode,undefined);
  await runSql('contact-reply');
  assert.equal(await view(old.receipt),null);
  assert.equal((await preference(old.pref)).lineCode,undefined);
  assert.equal(await claim(),null);
  check('migrations loaded; no jobs or codes for legacy inquiries');
}

async function tests() {
  for (const method of ['email','phone']) {
    const t=await inquiry(method);
    assert.equal((await preference(t.pref)).lineCode,undefined);
    assert.equal(await view(t.receipt),null);
  }
  assert.equal(await claim(),null);
  const t=await inquiry();
  assert.deepEqual(await submit(t.intake),{receipt:t.receipt});
  assert.equal(await claim(),null);
  await reject(()=>preference({...t.pref,email:''}),'22023');
  await reject(()=>preference({...t.pref,phone:''}),'22023');
  await reject(()=>preference({...t.pref,unexpected:true}),'22023');
  await reject(()=>preference({...t.pref,contactToken:'0'.repeat(64)}),'PT404');
  assert.equal(await view(t.receipt),null);
  Object.assign(t,await preference(t.pref));
  assert.match(t.lineCode,/^[A-F0-9]{24}$/);
  assert.equal((await preference(t.pref)).lineCode,t.lineCode);
  await reject(()=>preference({...t.pref,method:'email'}),'PT409');
  assert.equal(await scalar("select count(*)::int from contact_private.reply_jobs"),1);
  assert.equal(await scalar("select count(*)::int from net.wakes where valid and body='{}'::jsonb"),1);
  check('preference deduplication, non-LINE isolation, malformed input rejection, wake without PII');
  await exec('insert into contact_private.staff (user_id) values ($1)',[other]);
  await reject(()=>view(t.receipt,other),'42501');
  await reject(()=>web(t.receipt,1,'approve',hello,other),'42501');
  await reject(()=>as('anon','select public.get_contact_reply($1)',[t.receipt]),'42501');
  await reject(()=>as('service_role','select public.decide_contact_reply($1,1,\'approve\',$2)',[t.receipt,hello]),'42501');
  await reject(()=>as('authenticated','select public.claim_contact_reply()',[],owner),'42501');
  await reject(()=>as('authenticated','select count(*) from contact_private.reply_jobs',[],owner),'42501');
  assert.equal((await view(t.receipt)).status,'waiting');
  check('only owner can view or decide, service cannot use browser approval, owner cannot claim');
  const draft=await expectClaim(t,'draft');
  assert.deepEqual(Object.keys(draft).sort(),['kind','lease','message','receipt','topic','version']);
  assert.equal(await claim(),null);
  assert.equal(await finish({...draft,lease:randomUUID()},'drafted',hello),false);
  assert.equal(await finish(draft,'drafted',hello),true);
  assert.equal(await finish(draft,'drafted',edited),false);
  assert.equal((await view(t.receipt)).status,'waiting');
  assert.equal(await claim(),null);
  await reject(()=>web(t.receipt,1,'approve',hello),'PT409');
  assert.equal(await bind(t,ownerLine),'ignored');
  assert.equal(await bind({...t,lineCode:'0'.repeat(24)}),'ignored');
  assert.equal(await bind(t,'C'+'f'.repeat(32)),'ignored');
  assert.equal(await bind(t,customer,'bad'),'ignored');
  const firstLink=randomUUID();
  assert.equal(await bind(t,customer,firstLink),'linked');
  assert.equal((await preference(t.pref)).lineCode,undefined);
  assert.equal(await bind(t,customer,firstLink),'ignored');
  assert.equal(await bind(t,otherLine),'ignored');
  const v1=await expectClaim(t,'review');
  assert.equal(v1.to,ownerLine);
  assert.equal(v1.linked,true);
  assert.equal(v1.text,hello);
  assert.equal(await line(v1),'ignored');
  await reject(()=>web(t.receipt,1,'approve',hello),'PT409');
  assert.equal(await finish(v1,'accepted'),true);
  const ownerDetail=await view(t.receipt);
  assert.equal(ownerDetail.notified,true);
  assert.equal(ownerDetail.body,hello);
  assert.equal(ownerDetail.linked,true);
  assert.equal(ownerDetail.status,'review');
  for(const k of ['to','customer_id','owner_id','lease','nonce','code_hash','retry_key']) assert.equal(ownerDetail[k],undefined);
  check('wait for binding, single use, no owner-as-customer binding, no approval before notice');
  assert.equal(await line(v1,'approve',customer),'ignored');
  assert.equal(await line({...v1,nonce:'0'.repeat(32)}),'ignored');
  assert.equal(await line({...v1,version:0}),'ignored');
  assert.equal(await line(v1,'unknown'),'ignored');
  await reject(()=>web(t.receipt,1,'approve',edited),'PT409');
  for(const bad of ['','\n','x'.repeat(801),'x'.repeat(800)+' ','a@example.invalid','https://example.invalid','090-0000-0000','０９０００００００００','a\tb']) {
    assert.equal(await scalar('select contact_private.reply_safe($1)',[bad]),false,'Invalid body should be blocked');
    await reject(()=>web(t.receipt,1,'save',bad),['PT409','22023']);
  }
  const changed=await web(t.receipt,1,'save',edited);
  assert.equal(changed.version,2);
  assert.equal(changed.notified,false);
  assert.equal(changed.body,edited);
  await reject(()=>web(t.receipt,1,'approve',hello),'PT409');
  await reject(()=>web(t.receipt,2,'approve',edited),'PT409');
  assert.equal(await line(v1),'ignored');
  const v2=await expectClaim(t,'review');
  assert.notEqual(v1.nonce,v2.nonce);
  assert.notEqual(v1.retryKey,v2.retryKey);
  assert.equal(v2.text,edited);
  assert.equal(await finish(v2,'already_accepted'),true);
  assert.equal(await line(v1),'ignored');
  assert.equal(await line({...v2,nonce:v1.nonce}),'ignored');
  const approved=await web(t.receipt,2,'approve',edited);
  assert.equal(approved.status,'queued');
  assert.equal(approved.body,edited);
  await reject(()=>web(t.receipt,2,'approve',edited),'PT409');
  assert.equal(await line(v2),'ignored');
  const send=await expectClaim(t,'send');
  assert.equal(send.text,edited);
  assert.equal(send.to,customer);
  assert.equal(send.approved,true);
  assert.equal(send.test,false);
  assert.equal(await claim(),null);
  assert.equal(await finish(send,'unavailable'),true);
  assert.equal(await claim(),null);
  await forceDue(t.receipt);
  const retry=await expectClaim(t,'send');
  assert.equal(retry.retryKey,send.retryKey);
  assert.notEqual(retry.lease,send.lease);
  assert.equal(await finish(send,'accepted'),false);
  assert.equal(await finish(retry,'already_accepted'),true);
  assert.equal((await view(t.receipt)).status,'accepted');
  assert.equal(await claim(),null);
  check('revision edits, stale and malformed rejections, web approval and single send, retry key and lease');
  const x=await prepare();
  const event=randomUUID();
  assert.equal(await line(x.review,'approve',ownerLine,event),'queued');
  assert.equal(await line(x.review,'approve',ownerLine,event),'ignored');
  await reject(()=>web(x.t.receipt,1,'approve',hello),'PT409');
  const sent=await expectClaim(x.t,'send');
  assert.equal(sent.to,customer);
  assert.equal(await finish(sent,'accepted'),true);
  assert.equal((await view(x.t.receipt)).status,'accepted');
  const y=await prepare();
  assert.equal(await line(y.review,'approve',ownerLine,event),'ignored');
  assert.equal((await view(y.t.receipt)).status,'review');
  assert.equal(await line(y.review,'dismiss'),'dismissed');
  assert.equal(await line(y.review),'ignored');
  assert.equal(await claim(),null);
  const z=await prepare({test:true});
  assert.equal(await bind(z.t),'ignored');
  assert.equal(await line(z.review),'ignored');
  await reject(()=>web(z.t.receipt,1,'approve',hello),'PT409');
  await reject(()=>web(z.t.receipt,1,'save',edited),'PT409');
  assert.equal((await web(z.t.receipt,1,'dismiss','')).status,'dismissed');
  assert.equal(await claim(),null);
  check('direct LINE approval, replay guard, dismissal, test-mode send and edit denial');
  const manual=await prepare({message:'キャンセルのため、返信不要です。'});
  assert.equal(manual.review.manual,true);
  assert.equal(await line(manual.review),'ignored');
  await reject(()=>web(manual.t.receipt,1,'approve',manual.review.text),'PT409');
  assert.equal(await claim(),null);
  assert.equal((await web(manual.t.receipt,1,'dismiss','')).status,'dismissed');
  check('sensitive inquiry requires staff review instead of single-tap LINE approval');
  for (const field of ['body','customer_id','nonce']) {
    const a=await prepare();
    const val={body:edited,customer_id:otherLine,nonce:'1'.repeat(32)}[field];
    await exec('update contact_private.reply_jobs set '+field+'=$2 where receipt=$1',[a.t.receipt,val]);
    const rt=await view(a.t.receipt);
    assert.equal(await line(a.review),'ignored');
    await reject(()=>web(a.t.receipt,1,'approve',rt.body),'PT409');
    assert.equal(await claim(),null);
  }
  const drift=await prepare();
  assert.equal(await line(drift.review),'queued');
  await exec('update contact_private.reply_jobs set body=$2,approved_body=$2 where receipt=$1',[drift.t.receipt,edited]);
  assert.equal(await claim(),null);
  assert.equal((await view(drift.t.receipt)).status,'failed');
  check('digest binds notified body, destination and nonce, plus delivery-time recheck');
  const late=await create();
  await exec("update contact_private.reply_jobs set expires_at=now()-interval '1 minute' where receipt=$1",[late.receipt]);
  assert.equal(await bind(late),'ignored');
  assert.equal(await claim(),null);
  assert.equal((await view(late.receipt)).status,'expired');
  const l2=await prepare();
  await exec("update contact_private.reply_jobs set expires_at=now()-interval '1 minute' where receipt=$1",[l2.t.receipt]);
  assert.equal((await view(l2.t.receipt)).status,'expired');
  assert.equal(await line(l2.review),'ignored');
  await reject(()=>web(l2.t.receipt,1,'approve',hello),'PT409');
  const l3=await prepare();
  assert.equal(await line(l3.review),'queued');
  const lost=await expectClaim(l3.t,'send');
  await exec("update contact_private.reply_jobs set first_try=now()-interval '23 hours' where receipt=$1",[l3.t.receipt]);
  await forceDue(l3.t.receipt);
  assert.equal(await claim(),null);
  assert.equal((await view(l3.t.receipt)).status,'uncertain');
  assert.equal(await finish(lost,'accepted'),false);
  check('expired link, approval deadline and uncertain delivery beyond retry window');
  const unsafe=await create();
  const d=await expectClaim(unsafe,'draft');
  assert.equal(await bind(unsafe),'linked');
  assert.equal(await finish(d,'drafted','Email: sample@example.invalid'),true);
  assert.equal((await view(unsafe.receipt)).status,'failed');
  assert.equal(await claim(),null);
  const race=await create();
  const pending=await expectClaim(race,'draft');
  assert.equal(await bind(race),'linked');
  assert.equal(await claim(),null);
  assert.equal(await finish(pending,'drafted',hello),true);
  const r=await expectClaim(race,'review');
  assert.equal(await finish(r,'quota'),true);
  assert.equal(await claim(),null);
  await forceDue(race.receipt);
  const r2=await expectClaim(race,'review');
  assert.equal(r2.retryKey,r.retryKey);
  assert.equal(await finish(r2,'accepted'),true);
  assert.equal(await line(r2,'dismiss'),'dismissed');
  check('malformed AI proposal, binding during draft generation and review retry idempotency');
  const ownerChanged=await prepare();
  await exec('update public.blog_settings set owner_line_user_id=$1',[otherLine]);
  assert.equal(await line(ownerChanged.review),'ignored');
  assert.equal(await line(ownerChanged.review,'approve',otherLine),'ignored');
  await reject(()=>view(ownerChanged.t.receipt),'42501');
  assert.equal(await claim(),null);
  await exec('update public.blog_settings set owner_line_user_id=$1',[ownerLine]);
  await exec("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[owner]);
  assert.equal(await line(ownerChanged.review),'ignored');
  await reject(()=>view(ownerChanged.t.receipt),'42501');
  assert.equal(await claim(),null);
  check('pinned owner mismatch or banned owner cannot approve');
}
try {
  await setup();
  await tests();
} catch(e) {
  console.error(e.stack?.split('\n').slice(0,8).join('\n'),e.code,e.where,e.detail);
  process.exitCode=1;
} finally { await db.close(); }
