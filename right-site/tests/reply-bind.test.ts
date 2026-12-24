import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createBlogStore, createLineWebhookHandler, type BlogWorkflowStore } from "../supabase/functions/_shared/blog-workflow";

// Signed fixtures only. No external calls and no real LINE identities.
const owner = "U" + "1".repeat(32);
const customer = "U" + "2".repeat(32);
const receipt = "RGT-A0123456789BCDEF";
const code = "AB".repeat(12);
const nonce = "ab".repeat(16);
const binding = receipt + " " + code;
const decision = ["reply1", receipt, 5, nonce, "approve"].join("|");
const config = { channelSecret: "channel-fixture", channelAccessToken: "unused-fixture", approvalSecret: "0".repeat(32) };

function direct(userId: string, text: string, asPostback = false) {
  return {
    source: { type: "user", userId }, timestamp: Date.now(), webhookEventId: "abc", replyToken: "test",
    ...(asPostback ? { type: "postback", postback: { data: text } } : { type: "message", message: { type: "text", text } }),
  };
}

function setup(adminUserId?: string) {
  const calls: unknown[][] = [], replies: string[] = [];
  const store: BlogWorkflowStore = {
    getOwner: async () => owner,
    bindContactReply: async (...params) => { calls.push(params); return "linked"; },
    decideContactReply: async (...params) => {
      calls.push(params);
      if (params[2] !== nonce) return "ignored";
      return params[3] === "approve" ? "queued" : "dismissed";
    },
    bindContactGroup: async () => "ignored",
    pairOwner: async () => null,
    singleNotifiedDraft: async () => null,
    review: async () => { throw new Error("An inquiry event must not affect the blog"); },
  };
  const handler = createLineWebhookHandler({ ...config, adminUserId }, () => store, async (input, init) => {
    assert.equal(input, "https://api.line.me/v2/bot/message/reply");
    replies.push(JSON.parse(String(init?.body)).messages[0].text);
    return Response.json({});
  });
  const send = (events: unknown[], signed = true) => {
    const body = JSON.stringify({ events });
    const signature = signed ? createHmac("sha256", config.channelSecret).update(body).digest("base64") : "invalid";
    return handler(new Request("https://example.invalid", { method: "POST", headers: { "x-line-signature": signature }, body }));
  };
  return { calls, replies, send };
}

test("exact, fresh, signed customer binding, no response to the customer", async () => {
  const s = setup(owner);
  assert.equal((await s.send([direct(customer, binding)])).status, 200);
  assert.deepEqual(s.calls, [[receipt, code, customer, "line:abc"]]);
  assert.deepEqual(s.replies, []);
});

test("no binding by receipt alone, normalized or edited text, or a postback", async () => {
  const s = setup();
  await s.send([receipt, binding + "\n", " " + binding, binding.replace(" ", "　"), binding.toLowerCase(),
    receipt + " " + "a".repeat(64), binding + " extra", binding.replace("R", "Ｒ")].map(v => direct(customer, v)));
  await s.send([direct(customer, binding, true)]);
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.replies, []);
});

test("unsigned, group, room, old and future events cannot bind or approve", async () => {
  const s = setup();
  const valid = [direct(customer, binding), direct(owner, decision, true)];
  assert.equal((await s.send(valid, false)).status, 401);
  for (const e of valid) {
    await s.send([
      { ...e, source: { ...e.source, type: "group", groupId: "C" + "3".repeat(32) } },
      { ...e, source: { ...e.source, type: "room" } },
      { ...e, timestamp: Date.now() - 610_000 }, { ...e, timestamp: Date.now() + 90_000 },
      { ...e, webhookEventId: "" },
    ]);
  }
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.replies, []);
});

test("only paired owner postbacks for an exact receipt, version and nonce reach the decision RPC", async () => {
  const s = setup(owner);
  await s.send([direct(customer, decision, true), direct(owner, decision), direct(owner, "OK")]);
  const other = setup(customer);
  await other.send([direct(owner, decision, true)]);
  assert.deepEqual(other.calls, []);
  for (const altered of [decision + "|extra", decision.replace("|5|","|0|"), decision.replace("|5|", "|05|"),
    decision.replace("|5|","|9999999999|"), decision.replace(nonce,nonce.toUpperCase()), decision.replace("approve","send")]) {
    await s.send([direct(owner, altered, true)]);
  }
  assert.deepEqual(s.calls, []);
  await s.send([direct(owner, decision, true)]);
  assert.deepEqual(s.calls, [[receipt, 5, nonce, "approve", owner, "line:abc"]]);
  assert.match(s.replies.at(-1)!, /受け付けました/);
  assert.doesNotMatch(s.replies.at(-1)!, /送信しました/);
  await s.send([{ ...direct(owner, decision.replace("approve","dismiss"), true), webhookEventId: "def" }]);
  assert.deepEqual(s.calls.at(-1), [receipt, 5, nonce, "dismiss", owner, "line:def"]);
  assert.match(s.replies.at(-1)!, /見送り/);
  await s.send([{ ...direct(owner, decision.replace(nonce,"c".repeat(32)), true), webhookEventId: "ghi" }]);
  assert.match(s.replies.at(-1)!, /無効/);
});

test("the two service RPCs receive fixed keys and verified identities", async () => {
  const calls: unknown[] = [];
  const db = createBlogStore("https://example.invalid", "dummy", async (input, init) => {
    calls.push([String(input).split("/").at(-1), JSON.parse(String(init?.body))]);
    return Response.json("ignored");
  });
  await db.bindContactReply!(receipt, code, customer, "line:a");
  await db.decideContactReply!(receipt, 5, nonce, "approve", owner, "line:b");
  assert.deepEqual(calls, [
    ["bind_contact_reply", { p_receipt: receipt, p_code: code, p_user_id: customer, p_event_id: "line:a" }],
    ["decide_contact_reply_line", { p_receipt: receipt, p_version: 5, p_nonce: nonce, p_action: "approve", p_user_id: owner, p_event_id: "line:b" }],
  ]);
});
