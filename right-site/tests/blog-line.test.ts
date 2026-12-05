import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createApprovalPostback, createLineWebhookHandler, parseApprovalPostback, verifyLineSignature, WorkflowStorageError, type BlogWorkflowStore, type ReviewRequest, type WorkflowReviewResult } from "../supabase/functions/_shared/blog-workflow";

const SECRET = "a-channel-secret-for-tests-only";
const APPROVAL_SECRET = "approval-test-secret-is-at-least-32-characters";
const OWNER = "U" + "1".repeat(32), OTHER = "U" + "2".repeat(32);
const tuple = { id: "00000000-0000-4000-8000-000000000001", revision: 3, contentHash: "a".repeat(64) };
const config = { channelSecret: SECRET, channelAccessToken: "test-token-not-a-real-secret", approvalSecret: APPROVAL_SECRET };
function signedRequest(events: unknown, signatureOverride?: string): Request {
  const body = JSON.stringify({ events });
  const signature = signatureOverride ?? createHmac("sha256", SECRET).update(body).digest("base64");
  return new Request("https://example.supabase.co/functions/v1/line-webhook", { method: "POST", headers: { "x-line-signature": signature }, body });
}
function event(data: string, userId = OWNER, id = "event-1"): unknown {
  return { type: "postback", webhookEventId: id, timestamp: Date.now(), source: { type: "user", userId }, replyToken: "reply-token", postback: { data } };
}
function setup(review?: (input: ReviewRequest) => Promise<WorkflowReviewResult>) {
  const calls: ReviewRequest[] = []; const replies: unknown[] = []; let paired = 0, single = 0;
  const store: BlogWorkflowStore = {
    getOwner: async () => OWNER,
    bindContactGroup: async () => "ignored",
    pairOwner: async () => { paired++; return { paired: true }; },
    singleNotifiedDraft: async () => { single++; return null; },
    review: async (input) => { calls.push(input); return review ? review(input) : { outcome: input.action === "approve" ? "approved" : input.action === "reject" ? "rejected" : "revision_requested", status: input.action === "approve" ? "published" : input.action === "reject" ? "rejected" : "pending_review", draftId: input.id, revision: input.revision }; },
  };
  const fetcher = (async (_, init) => { replies.push(JSON.parse(String(init?.body))); return Response.json({}); }) as typeof fetch;
  return { store, calls, replies, fetcher, counts: () => ({ paired, single }) };
}

test("LINE HMAC checks untouched raw bytes and malformed signatures fail closed", async () => {
  const raw = new TextEncoder().encode('{"events":[]}');
  const signature = createHmac("sha256", SECRET).update(raw).digest("base64");
  assert.equal(await verifyLineSignature(raw, signature, SECRET), true);
  assert.equal(await verifyLineSignature(new TextEncoder().encode('{ "events": [] }'), signature, SECRET), false);
  assert.equal(await verifyLineSignature(raw, "invalid", SECRET), false);
});

test("article-specific postbacks bind action, ID, revision and content hash", async () => {
  const data = await createApprovalPostback(tuple, "approve", APPROVAL_SECRET);
  assert.ok(data.length <= 300);
  assert.deepEqual(await parseApprovalPostback(data, APPROVAL_SECRET), { ...tuple, action: "approve" });
  for (const modified of [data.replace("revision=3", "revision=4"), data.replace("action=approve", "action=reject"), data.replace(tuple.contentHash, "b".repeat(64)), data + "&action=approve"]) {
    assert.equal(await parseApprovalPostback(modified, APPROVAL_SECRET), null);
  }
});

test("unsigned input is rejected before JSON parsing or storage initialization; verified empty events succeed", async () => {
  let initialized = 0; const s = setup();
  const handler = createLineWebhookHandler(config, () => { initialized++; return s.store; }, s.fetcher);
  assert.equal((await handler(new Request("https://test/", { method: "POST", headers: { "x-line-signature": "wrong" }, body: "{broken" }))).status, 401);
  assert.equal(initialized, 0);
  assert.equal((await handler(signedRequest([]))).status, 200);
  assert.equal(initialized, 0);
  assert.equal((await handler(new Request("https://test/"))).status, 405);
});

test("verified empty events do not need messaging credentials, while real events fail closed without them", async () => {
  let initialized = 0; const s = setup();
  const handler = createLineWebhookHandler({ channelSecret: SECRET, channelAccessToken: "", approvalSecret: "" }, () => { initialized++; return s.store; }, s.fetcher);
  assert.equal((await handler(signedRequest([]))).status, 200);
  assert.equal((await handler(signedRequest([event("invalid")]))).status, 503);
  assert.equal(initialized, 0);
});

test("only a paired direct-message owner can use a valid approval card", async () => {
  const s = setup(), data = await createApprovalPostback(tuple, "approve", APPROVAL_SECRET);
  const handler = createLineWebhookHandler(config, () => s.store, s.fetcher);
  await handler(signedRequest([event(data, OTHER)]));
  const group = event(data) as Record<string, unknown>; group.source = { type: "group", userId: OWNER, groupId: "group" };
  await handler(signedRequest([group]));
  assert.equal(s.calls.length, 0);
  await handler(signedRequest([event(data)]));
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].contentHash, tuple.contentHash);
  assert.equal(s.calls[0].revision, 3);
  assert.equal(s.calls[0].actor, `line:${OWNER}`);
  assert.equal(s.calls[0].eventId, "line:event-1");
});

test("bare OK and NG never approve, even if one draft is pending", async () => {
  const s = setup(); const handler = createLineWebhookHandler(config, () => s.store, s.fetcher);
  for (const text of ["OK", "ＯＫ", "NG", "修正 お願いします"]) {
    await handler(signedRequest([{ type: "message", webhookEventId: text, timestamp: Date.now(), source: { type: "user", userId: OWNER }, replyToken: "reply", message: { type: "text", text } }]));
  }
  assert.equal(s.calls.length, 0);
  assert.equal(s.counts().single, 0);
});

test("revision requests cannot publish; old revision cards fail without retrying a business conflict", async () => {
  const s = setup(); const handler = createLineWebhookHandler(config, () => s.store, s.fetcher);
  await handler(signedRequest([event(await createApprovalPostback(tuple, "revise", APPROVAL_SECRET))]));
  assert.equal(s.calls[0].action, "revise");
  assert.match(s.calls[0].feedback || "", /修正依頼/);
  const stale = setup(async () => { throw new WorkflowStorageError(409, "PT409", "BLOG_STALE_REVISION"); });
  const staleHandler = createLineWebhookHandler(config, () => stale.store, stale.fetcher);
  assert.equal((await staleHandler(signedRequest([event(await createApprovalPostback(tuple, "approve", APPROVAL_SECRET))]))).status, 200);
  assert.equal(stale.replies.length, 1);
});

test("permission and infrastructure faults remain retryable instead of being reported as stale approvals", async () => {
  const data = await createApprovalPostback(tuple, "approve", APPROVAL_SECRET);
  for (const error of [new WorkflowStorageError(403, "42501", "BLOG_OWNER_PERMISSION_DENIED"), new WorkflowStorageError(503, "unavailable", "owner storage unavailable")]) {
    const s = setup(async () => { throw error; });
    const handler = createLineWebhookHandler(config, () => s.store, s.fetcher);
    assert.equal((await handler(signedRequest([event(data)]))).status, 500);
    assert.equal(s.replies.length, 0);
  }
});

test("redelivered event IDs cause at most one publication and one confirmation reply", async () => {
  const seen = new Set<string>(); let publications = 0;
  const s = setup(async (input) => {
    const duplicate = seen.has(input.eventId); seen.add(input.eventId); if (!duplicate) publications++;
    return { outcome: duplicate ? "duplicate" : "approved", status: "published", draftId: input.id, revision: input.revision };
  });
  const handler = createLineWebhookHandler(config, () => s.store, s.fetcher);
  const data = await createApprovalPostback(tuple, "approve", APPROVAL_SECRET);
  await handler(signedRequest([event(data)])); await handler(signedRequest([event(data)]));
  assert.equal(publications, 1); assert.equal(s.replies.length, 1);
});

test("a registration code is the only pre-owner write path and normal messages cannot auto-pair", async () => {
  const s = setup(); s.store.getOwner = async () => null;
  const handler = createLineWebhookHandler(config, () => s.store, s.fetcher);
  await handler(signedRequest([{ type: "message", webhookEventId: "hello", timestamp: Date.now(), source: { type: "user", userId: OWNER }, message: { type: "text", text: "hello" } }]));
  assert.equal(s.counts().paired, 0);
  await handler(signedRequest([{ type: "message", webhookEventId: "pair", timestamp: Date.now(), source: { type: "user", userId: OWNER }, message: { type: "text", text: "登録 ABCDEF123456" } }]));
  assert.equal(s.counts().paired, 1);
});

test("a signed group-only contact command binds once and group conversations do not enter blog review", async () => {
  const s = setup();
  const groupId = "C" + "3".repeat(32);
  let paired = false;
  const binding: string[][] = [];
  s.store.bindContactGroup = async (...args) => {
    binding.push(args);
    if (args[2] !== OWNER) return "ignored";
    if (paired) return "duplicate";
    paired = true;
    return "paired";
  };
  const handler = createLineWebhookHandler(config, () => s.store, s.fetcher);
  const message = (type: string, userId: string, text: string) => ({
    type: "message", source: { type, userId, groupId }, message: { type: "text", text },
    webhookEventId: "test-pair", timestamp: Date.now(), replyToken: "local-reply",
  });
  const valid = message("group", OWNER, "問い合わせ通知　ａｂｃｄｅｆ１２３４５６");
  await handler(signedRequest([valid], "unverified"));
  await handler(signedRequest([message("group", OWNER, "通常の会話"), message("room", OWNER, "問い合わせ通知 ABCDEF123456")]));
  assert.equal(binding.length, 0);
  await handler(signedRequest([message("group", OTHER, "問い合わせ通知 ABCDEF123456")]));
  assert.equal(s.replies.length, 0);
  await handler(signedRequest([valid]));
  await handler(signedRequest([valid]));
  assert.deepEqual(binding.at(-1), ["ABCDEF123456",groupId,OWNER,"line:test-pair"]);
  assert.equal(s.replies.length, 1);
  assert.equal(s.calls.length, 0);
  assert.equal(s.counts().paired, 0);
  await handler(signedRequest([message("user", OWNER, "問い合わせ通知 ABCDEF123456")]));
  assert.equal(binding.length, 3);
});
