import test from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../supabase/functions/contact-line-notify/dispatch.mjs";

const receipt = "RGT-000000000000000A";
const proof = "4".repeat(64);
const claim = { receipt, group: "C" + "a".repeat(32), lease: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", retryKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" };

async function run({ mode = "dispatch", basicId = "@443egfrd", premiumId, code = 200, accepted = "", key = proof, inputClaim = claim, networkFail = false } = {}) {
  const calls = [], pushes = [];
  let n = 0;
  const handler = createHandler({ getToken: () => "test", rpc: async (name, args) => {
    calls.push([name,args]);
    if (name === "begin_contact_line_dispatch") return mode;
    if (name === "claim_contact_line_notice") return n++ === 0 ? inputClaim : null;
    return true;
  }, fetcher: async (url, init) => {
    if (url.endsWith("/info")) return Response.json({ basicId,premiumId });
    assert.equal(url, "https://api.line.me/v2/bot/message/push");
    pushes.push({ body: JSON.parse(init.body), headers: init.headers });
    if (networkFail) throw Error("disconnected");
    return new Response(null, { status: code, headers: accepted ? { "x-line-accepted-request-id": accepted } : {} });
  }});
  const response = await handler(new Request("https://example.invalid", {
    method: "POST", headers: { "x-right-contact-wake": key },
    body: JSON.stringify({ message: "unrelated", to: "not-a-recipient" }),
  }));
  return { status: response.status, calls, pushes };
}
test("only the registered group receives its receipt and protected staff URL", async () => {
  const r = await run();
  assert.equal(r.status,204);
  assert.equal(r.pushes.length,1);
  assert.equal(r.pushes[0].body.to,claim.group);
  assert.equal(r.pushes[0].headers["X-Line-Retry-Key"],claim.retryKey);
  const text = r.pushes[0].body.messages[0].text;
  assert.ok(text.includes("https://right-corporate-site.vercel.app/admin/inquiries?receipt=" + receipt));
  assert.ok(!text.includes("unrelated"));
  assert.equal(r.calls.find(c => c[0] === "finish_contact_line_notice")[1].p_result,"accepted");
});
test("a probe and an idle queue never send messages", async () => {
  const r = await run({ mode:"probe",basicId:"@alternative",premiumId:"@443egfrd" });
  assert.deepEqual(r.calls.map(c=>c[0]),["begin_contact_line_dispatch","record_contact_line_identity"]);
  assert.equal(r.calls[1][1].p_status,"verified");
  assert.equal(r.pushes.length,0);
  assert.equal((await run({ inputClaim:null })).pushes.length,0);
});
test("bad wake, wrong account, and unknown destination fail closed", async () => {
  assert.equal((await run({ key:"invalid" })).calls.length,0);
  assert.equal((await run({ mode:null })).status,403);
  const wrong = await run({ basicId:"@different" });
  assert.equal(wrong.calls.at(-1)[1].p_status,"mismatched");
  assert.equal(wrong.pushes.length,0);
  assert.equal((await run({ inputClaim:{ ...claim,group:"U" + "b".repeat(32) } })).pushes.length,0);
});
test("stable retry key and LINE acceptance evidence govern completion", async () => {
  for (const [opts,expected] of [
    [{ code:409,accepted:"earlier-request" },"already_accepted"],
    [{ code:409 },"unknown_conflict"],[{ code:429 },"quota"],[{ code:403 },"credentials"],
    [{ code:400 },"rejected"],[{ code:503 },"unavailable"],[{ networkFail:true },"unavailable"],
  ]) {
    const r=await run(opts);
    assert.equal(r.calls.find(c=>c[0]==="finish_contact_line_notice")[1].p_result,expected);
    assert.equal(r.pushes[0].headers["X-Line-Retry-Key"],claim.retryKey);
  }
});

test("dispatch uses only the five choices and approved question from the protected queue", async () => {
  const summary = {
    topic: "相続", home: "空き家になっている", owner: "亡くなった方の名義が残っている",
    family: "まだ話していない・相談中", goal: "売るか、残すかを考えたい",
    docs: ["土地・建物の登記事項証明書", "間取り図・測量図など"],
    question: "「相続の手続き状況を整理する」について、進め方を教えてください。",
    extra: true, message: "非公開の追記", email: "dummy@example.invalid",
  };
  const result = await run({ inputClaim: { ...claim, summary } });
  assert.equal(result.pushes.length, 1);
  const { to, messages } = result.pushes[0].body;
  assert.equal(to, claim.group);
  assert.equal(messages.length, 1);
  const { text } = messages[0];
  for (const part of [summary.home, summary.owner, summary.family, summary.goal, ...summary.docs,
    summary.question, "追記・変更", "実家の売却準備チェック", "新規お問い合わせ｜相続", receipt]) assert.ok(text.includes(part));
  assert.doesNotMatch(text, /非公開|example\.invalid|unrelated/);
  assert.equal(result.calls.at(-2)[1].p_result, "accepted");
});
