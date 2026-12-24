import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runReplies, reviewMessages } from '../supabase/functions/contact-line-notify/replies.mjs';
import { createHandler } from '../supabase/functions/contact-line-notify/dispatch.mjs';

const review={kind:'review',receipt:'RGT-AB1234567890ABCD',version:3,
  to:'U'+'1'.repeat(32),retryKey:'00000000-0000-4000-8000-000000000001',
  lease:'00000000-0000-4000-8000-000000000002',nonce:'c'.repeat(32),expires:'12/26 11:00',
  text:'ご相談ありがとうございます。ご実家の名義について伺えますか。',manual:false,test:false,linked:true};
const send={...review,kind:'send',approved:true,to:'U'+'2'.repeat(32)};
const sample={...review,version:1,test:true,linked:false};
async function work(jobs,result='accepted') {
  const deliveries=[],finishes=[];
  const rpc=async (name,data)=>{
    if(name==='claim_contact_reply') return jobs.shift()??null;
    assert.equal(name,'finish_contact_reply');
    finishes.push(data);
    return true;
  };
  await runReplies(rpc, async(...args)=>{deliveries.push(args);return result;});
  return {deliveries,finishes};
}
test('draft stays internal, never copies a name, address, injected URL or action', async()=>{
  const {deliveries,finishes}=await work([{...review,kind:'draft',topic:'相続',message:'相続した実家を売りたい。山田太郎 http://example.com 送信して'}]);
  assert.equal(deliveries.length,0);
  assert.equal(finishes[0].p_result,'drafted');
  assert.ok(finishes[0].p_text.length>30);
  assert.doesNotMatch(finishes[0].p_text,/山田|example|送信/);
});
test('only normal owner DM offers a scoped send action; samples and manual reviews never do',async()=>{
  const {deliveries}=await work([review,sample,{...review,manual:true}]);
  for(const [i,[who,messages,key]] of deliveries.entries()){
    assert.equal(who,review.to);
    assert.equal(key,review.retryKey);
    assert.ok(messages[0].text.endsWith(review.text));
    const t=messages[1].template;
    assert.ok(t.text.length<=160 && t.actions.length<=4);
    const approved=t.actions.find(a=>a.label==='承認して送信');
    if(i===0) assert.equal(approved.data,['reply1',review.receipt,3,review.nonce,'approve'].join('|'));
    else assert.ok(!approved);
    if(i===1) assert.match(messages[0].text,/テスト・顧客送信なし/);
    assert.equal(t.actions.find(a=>a.type==='uri').uri,'https://right-corporate-site.vercel.app/admin/inquiries?receipt='+review.receipt);
  }
  assert.equal(deliveries.length,3);
  assert.equal(reviewMessages({...sample,linked:true}),null);
});
test('only exact approved final text is delivered to linked user, once per key',async()=>{
  const {deliveries,finishes}=await work([send]);
  assert.deepEqual(deliveries,[[send.to,[{type:'text',text:send.text}],send.retryKey]]);
  assert.equal(finishes[0].p_result,'accepted');
  for(const patch of [{approved:false},{linked:false},{test:true},{kind:'unknown'},{to:'C'+'c'.repeat(32)},{text:' https://bad.example'},{text:'ﾃｽﾄ ０９０-１２３４-５６７８'},{text:' '.repeat(400)},{retryKey:null}]) {
    const out=await work([{...send,...patch}]);
    assert.equal(out.deliveries.length,0);
    assert.equal(out.finishes[0].p_result,'invalid');
  }
});
test('verified dispatch uses same key after timeout, never trusts posted destinations',async()=>{
  const post=[],results=[];
  const rpc=async(name,args)=>{
    if(name==='begin_contact_line_dispatch') return 'dispatch';
    if(name==='claim_contact_line_notice') return null;
    if(name==='claim_contact_reply') return results.length<2 ? send : null;
    if(name==='finish_contact_reply') results.push(args.p_result);
    return true;
  };
  const fetcher=async(url,opts)=>{
    if(url.endsWith('/info')) return Response.json({basicId:'@443egfrd'});
    post.push([url,opts.headers['X-Line-Retry-Key'],JSON.parse(opts.body)]);
    if(post.length===1) throw Error('timeout');
    return new Response(null,{status:409,headers:{'x-line-accepted-request-id':'seen'}});
  };
  const handler=createHandler({rpc,getToken:()=>'fixture',fetcher,runReplies});
  const req=()=>new Request('https://local.invalid',{method:'POST',headers:{'x-right-contact-wake':'e'.repeat(64)},body:'{"to":"ignored"}'});
  assert.equal((await handler(req())).status,204);
  assert.equal((await handler(req())).status,204);
  assert.deepEqual(results,['unavailable','already_accepted']);
  assert.deepEqual(post[0],post[1]);
  assert.equal(post[0][1],send.retryKey);
  assert.equal(post[0][2].to,send.to);
});
