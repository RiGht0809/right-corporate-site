import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createNotifyHandler } from "./index.ts";
import {
  articleReviewText, buildReviewMessages, notificationRetryKey,
  sendClaimedNotification, splitLineText, validateNotificationClaim,
} from "../_shared/line-notification.ts";
import { createApprovalPostback, parseApprovalPostback } from "../_shared/blog-workflow.ts";

const secret = "notify-secret-".repeat(4);
const approvalSecret = "approval-secret-".repeat(4);
const claimId = "12345678-1234-4234-8234-123456789abc";
const draftId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const owner = `U${"a".repeat(32)}`;
const draft = {
  id: draftId, title: "土地売却の前に確認したいこと", excerpt: "原稿の概要です。", category: "売却",
  content: "本文の全文です。\n\n数字は必ず確認してください。",
  sources: [{ title: "公的資料", url: "https://www.mlit.go.jp/", checkedAt: "2026-11-27" }],
  revision: 3, contentHash: "a".repeat(64), status: "pending_review",
};
const job = { claimId, claimToken: "22222222-3333-4444-8555-666666666666", draft, ownerUserId: owner };
const config = {
  BLOG_NOTIFY_SECRET: secret, LINE_CHANNEL_ACCESS_TOKEN: "line-test-token-never-a-real-key",
  LINE_APPROVAL_SECRET: approvalSecret, SUPABASE_URL: "https://project.example.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key", BLOG_SITE_URL: "https://right.example.invalid",
};
const response = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const request = (body = {}) => new Request("https://edge.example.invalid/line-notify", {
  method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify(body),
});
function fixture(overrides = {}) {
  const calls = [];
  const env = { ...config, ...(overrides.env ?? {}) };
  const fetcher = async (url, init) => {
    const call = { url: String(url), init, body: JSON.parse(init.body) }; calls.push(call);
    if (String(url).endsWith("/claim_blog_notification")) return response(overrides.job === undefined ? job : overrides.job);
    if (String(url).endsWith("/finish_blog_notification")) {
      if (overrides.finishError) throw new Error("private storage error must not escape");
      return response({ outcome: overrides.finishOutcome ?? (call.body.p_success ? "sent" : "retry_scheduled") });
    }
    if (String(url).endsWith("/push")) return overrides.line ? overrides.line(call, calls) : response({});
    throw new Error("Unexpected network destination");
  };
  const handler = createNotifyHandler({ env: (key) => env[key], fetcher, now: overrides.now });
  return { handler, calls };
}

const proofNow = Date.UTC(2026, 11, 3, 0, 0, 0);
const proofNowSeconds = proofNow / 1000;
function dispatchProof({ expiration = proofNowSeconds + 60, id = draftId, nonce = "b".repeat(32), key = secret, version = "v1" } = {}) {
  const payload = `${version}:${expiration}:${id}:${nonce}`;
  return `${payload}:${createHmac("sha256", key).update(payload, "utf8").digest("hex")}`;
}
function proofRequest(proof, body = { draftId }, extraHeaders = {}) {
  return new Request("https://edge.example.invalid/line-notify", {
    method: "POST", headers: { "content-type": "application/json", "x-right-blog-proof": proof, ...extraHeaders },
    body: JSON.stringify(body),
  });
}

test("proof-only authentication accepts the exact signed draft at both valid expiry boundaries", async () => {
  for (const expiration of [proofNowSeconds + 1, proofNowSeconds + 120]) {
    const { handler, calls } = fixture({
      env: { BLOG_NOTIFY_AUTH_MODE: "proof", BLOG_REVIEW_URL: "https://right.example.invalid/admin/blog" }, now: () => proofNow,
    });
    const result = await handler(proofRequest(dispatchProof({ expiration })));
    assert.equal(result.status, 200);
    assert.equal((await result.json()).status, "accepted");
    assert.deepEqual(calls[0].body, { p_draft_id: draftId });
  }
});

test("proof-only delivery requires a browser review URL and cannot use chat postbacks", async () => {
  const { handler, calls } = fixture({ env: { BLOG_NOTIFY_AUTH_MODE: "proof" }, now: () => proofNow });
  const result = await handler(proofRequest(dispatchProof()));
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: "invalid_blog_review_url" });
  assert.equal(calls.length, 0);
});

test("expired, far-future, tampered, noncanonical and wrongly signed proofs never reach the database", async () => {
  const valid = dispatchProof();
  for (const proof of [
    dispatchProof({ expiration: proofNowSeconds }), dispatchProof({ expiration: proofNowSeconds - 1 }),
    dispatchProof({ expiration: proofNowSeconds + 121 }), dispatchProof({ expiration: `0${proofNowSeconds + 60}` }),
    dispatchProof({ expiration: `${proofNowSeconds + 60}.0` }), dispatchProof({ id: draftId.toUpperCase() }),
    dispatchProof({ nonce: "B".repeat(32) }), dispatchProof({ nonce: "b".repeat(31) }),
    dispatchProof({ key: "wrong-secret" }), dispatchProof({ version: "v2" }),
    `${valid.slice(0, -1)}${valid.endsWith("0") ? "1" : "0"}`, `${valid}:extra`,
  ]) {
    const { handler, calls } = fixture({ env: { BLOG_NOTIFY_AUTH_MODE: "proof" }, now: () => proofNow });
    const result = await handler(proofRequest(proof));
    assert.equal(result.status, 401);
    assert.deepEqual(await result.json(), { error: "unauthorized" });
    assert.equal(calls.length, 0);
  }
});

test("proofs cannot authorize an absent, different or noncanonical body draft or caller-supplied content", async () => {
  for (const body of [
    {}, { draftId: null }, { draftId: job.claimToken }, { draftId: draftId.toUpperCase() },
    { draft_id: draftId }, { draftId, content: "caller content" }, { draftId, to: owner },
  ]) {
    const { handler, calls } = fixture({ env: { BLOG_NOTIFY_AUTH_MODE: "proof" }, now: () => proofNow });
    const result = await handler(proofRequest(dispatchProof(), body));
    assert.ok([400, 401].includes(result.status));
    assert.equal(calls.length, 0);
  }
});

test("proof-only mode rejects bearer credentials without fallback even alongside a valid proof", async () => {
  for (const req of [request({ draftId }), proofRequest(dispatchProof(), { draftId }, { authorization: `Bearer ${secret}` }),
    new Request("https://edge.example.invalid/line-notify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ draftId }) })]) {
    const { handler, calls } = fixture({ env: { BLOG_NOTIFY_AUTH_MODE: "proof" }, now: () => proofNow });
    const result = await handler(req);
    assert.equal(result.status, 401);
    assert.equal(calls.length, 0);
  }
});

test("text chunks preserve every character and do not split surrogate pairs", () => {
  const value = ("一二三😀四五六\n".repeat(1500));
  const pieces = splitLineText(value);
  assert.equal(pieces.join(""), value);
  assert.ok(pieces.every((piece) => piece.length <= 4900 && piece.isWellFormed()));
});

test("split rejects malformed Unicode instead of silently altering article text", () => {
  assert.throws(() => splitLineText("文字\ud800"), /invalid_text_split/);
});

test("full article and sources are included, while all three actions bind the same revision", async () => {
  const messages = await buildReviewMessages(draft, approvalSecret, createApprovalPostback, config.BLOG_SITE_URL);
  assert.equal(messages[0].text, articleReviewText(draft));
  assert.match(messages[0].text, /原稿の概要です。/);
  assert.match(messages[0].text, /https:\/\/www.mlit.go.jp\//);
  assert.ok(!messages[0].text.includes(draft.id));
  assert.ok(!messages[0].text.includes(draft.contentHash));
  const actions = messages.at(-1).contents.footer.contents;
  for (let i = 0; i < 3; i++) {
    const action = await parseApprovalPostback(actions[i].action.data, approvalSecret);
    assert.deepEqual(action, { id: draft.id, revision: draft.revision, contentHash: draft.contentHash, action: ["approve", "revise", "reject"][i] });
    assert.ok(actions[i].action.data.length <= 300);
  }
  assert.equal(actions[3].action.uri, "https://right.example.invalid/admin/blog");
});

test("configured review page sends the full draft and one exact-version URI without signing or postbacks", async () => {
  const base = "https://right.example.invalid/admin/blog/review";
  const failSigner = () => { throw new Error("review-page mode must not sign postbacks"); };
  const messages = await buildReviewMessages(draft, "", failSigner, config.BLOG_SITE_URL, base);
  assert.equal(messages[0].text, articleReviewText(draft, "page"));
  assert.ok(messages[0].text.includes(draft.content));
  assert.ok(messages[0].text.includes(draft.sources[0].url));
  const actions = messages.at(-1).contents.footer.contents;
  assert.equal(actions.length, 1);
  assert.deepEqual(actions[0].action, {
    type: "uri", label: "原稿を確認する",
    uri: `${base}?draftId=${draft.id}&revision=${draft.revision}&hash=${draft.contentHash}`,
  });
  assert.doesNotMatch(JSON.stringify(messages), /postback|displayText|OK・この原稿を公開/);

  const { handler, calls } = fixture({ env: { BLOG_REVIEW_URL: base, LINE_APPROVAL_SECRET: undefined } });
  const result = await handler(request());
  assert.equal(result.status, 200);
  const sent = calls.find((call) => call.url.endsWith("/push")).body.messages;
  assert.deepEqual(sent, messages);
});

test("invalid configured review URLs fail closed before a claim or LINE send and never fall back to postbacks", async () => {
  for (const reviewUrl of [
    "", "not a URL", "http://right.example.invalid/review", "https://user:password@right.example.invalid/review",
    "https://right.example.invalid/review?draftId=other", "https://right.example.invalid/review?",
    "https://right.example.invalid/review#draft", "https://right.example.invalid/review#",
    " https://right.example.invalid/review", "https://right.example.invalid/\\review",
  ]) {
    const { handler, calls } = fixture({ env: { BLOG_REVIEW_URL: reviewUrl } });
    const result = await handler(request());
    assert.equal(result.status, 503);
    assert.deepEqual(await result.json(), { error: "invalid_blog_review_url" });
    assert.equal(calls.length, 0);
    let sent = false;
    await assert.rejects(sendClaimedNotification(job, {
      accessToken: "test", approvalSecret, signer: createApprovalPostback, reviewUrl,
      fetcher: async () => { sent = true; return response({}); },
    }), /invalid_blog_review_url/);
    assert.equal(sent, false);
  }
});

test("large articles split into batches of at most five messages without cutting text", async () => {
  const fullDraft = { ...draft, content: "本文😀\n".repeat(8000) };
  const messages = await buildReviewMessages(fullDraft, approvalSecret, createApprovalPostback);
  const combined = messages.filter((message) => message.type === "text").map((message) => message.text.replace(/^【原稿 \d+\/\d+】\n/, "")).join("");
  assert.equal(combined, articleReviewText(fullDraft));
  assert.ok(messages.filter((message) => message.type === "text").every((message) => message.text.length <= 5000));
  const calls = [];
  await sendClaimedNotification({ ...job, draft: fullDraft }, {
    accessToken: "test", approvalSecret, signer: createApprovalPostback,
    fetcher: async (_url, init) => { calls.push({ headers: init.headers, body: JSON.parse(init.body) }); return response({}); },
  });
  assert.ok(calls.length > 1);
  assert.ok(calls.every((call) => call.body.messages.length <= 5 && call.body.to === owner));
  assert.equal(calls.at(-1).body.messages.at(-1).type, "flex");
  assert.equal(new Set(calls.map((call) => call.headers["X-Line-Retry-Key"])).size, calls.length);
});

test("durable first retry key and derived batch UUIDs are stable", async () => {
  assert.equal(await notificationRetryKey(claimId, 0), claimId);
  assert.equal(await notificationRetryKey(claimId, 1), await notificationRetryKey(claimId, 1));
  assert.notEqual(await notificationRetryKey(claimId, 0), await notificationRetryKey(claimId, 1));
  assert.match(await notificationRetryKey(claimId, 1), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("approval or editing during delivery does not claim a stale revision was completed", async () => {
  const superseded = fixture({ finishOutcome: "stale_revision" });
  const result = await superseded.handler(request());
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { status: "superseded" });
  assert.equal(superseded.calls.filter((call) => call.url.endsWith("/push")).length, 1);
  for (const finishOutcome of ["stale_claim", "retry_scheduled", "unexpected"]) {
    const stale = fixture({ finishOutcome });
    const response = await stale.handler(request());
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "notification_finish_unconfirmed" });
  }
});

test("a previously completed stable outbox claim is a successful duplicate completion", async () => {
  const duplicate = fixture({ finishOutcome: "duplicate_sent" });
  const result = await duplicate.handler(request());
  assert.equal(result.status, 200);
  assert.equal((await result.json()).status, "accepted");
});

test("missing owner, stale draft, invalid hashes and overlong articles never send", async () => {
  for (const bad of [
    { ...job, ownerUserId: null },
    { ...job, ownerUserId: "someone-else" },
    { ...job, draft: { ...draft, status: "published" } },
    { ...job, draft: { ...draft, contentHash: "invalid" } },
    { ...job, draft: { ...draft, content: "字".repeat(60001) } },
  ]) {
    let sent = false;
    await assert.rejects(sendClaimedNotification(bad, { accessToken: "test", approvalSecret, signer: createApprovalPostback,
      fetcher: async () => { sent = true; return response({}); } }));
    assert.equal(sent, false);
  }
  assert.equal(validateNotificationClaim(job).ownerUserId, owner);
});

test("GET and missing or incorrect authentication never touch the database", async () => {
  for (const req of [new Request("https://example.invalid"), new Request("https://example.invalid", { method: "POST" }),
    new Request("https://example.invalid", { method: "POST", headers: { authorization: "Bearer invalid" } })]) {
    const { handler, calls } = fixture(); const result = await handler(req);
    assert.ok([401, 405].includes(result.status)); assert.equal(calls.length, 0);
  }
});

test("missing runtime configuration is fail-closed", async () => {
  const { handler, calls } = fixture({ env: { LINE_CHANNEL_ACCESS_TOKEN: "" } });
  assert.equal((await handler(request())).status, 503); assert.equal(calls.length, 0);
});

test("caller-supplied recipient or article content is rejected before any claim", async () => {
  const { handler, calls } = fixture();
  assert.equal((await handler(request({ to: `U${"b".repeat(32)}`, content: "attacker text" }))).status, 400);
  assert.equal(calls.length, 0);
});

test("successful invocation claims stored content and owner then records only API acceptance", async () => {
  const { handler, calls } = fixture(); const result = await handler(request({ draftId }));
  assert.equal(result.status, 200); assert.equal((await result.json()).status, "accepted");
  assert.deepEqual(calls[0].body, { p_draft_id: draftId });
  const push = calls.find((call) => call.url.endsWith("/push"));
  assert.equal(push.body.to, owner); assert.equal(push.init.headers["X-Line-Retry-Key"], claimId);
  assert.deepEqual(calls.at(-1).body, { p_claim_id: job.claimId, p_claim_token: job.claimToken, p_success: true, p_error: "" });
});

test("an empty queue returns idle without contacting LINE", async () => {
  const { handler, calls } = fixture({ job: null }); const result = await handler(request());
  assert.equal((await result.json()).status, "idle"); assert.equal(calls.length, 1);
});

test("owner not registered is recorded as a safe fixed failure code", async () => {
  const { handler, calls } = fixture({ job: { ...job, ownerUserId: null } }); const result = await handler(request());
  assert.equal(result.status, 502); assert.equal((await result.json()).error, "owner_not_registered");
  assert.equal(calls.some((call) => call.url.endsWith("/push")), false);
  assert.equal(calls.at(-1).body.p_error, "owner_not_registered");
});

test("LINE duplicate-accepted 409 completes a retried notification", async () => {
  const { handler, calls } = fixture({ line: () => response({}, 409, { "x-line-accepted-request-id": "already-accepted" }) });
  const result = await handler(request());
  assert.equal((await result.json()).alreadyAcceptedBatches, 1); assert.equal(calls.at(-1).body.p_success, true);
});

test("409 without proof of previous acceptance is not silently successful", async () => {
  const { handler, calls } = fixture({ line: () => response({}, 409) });
  const result = await handler(request());
  assert.equal(result.status, 502); assert.equal(calls.at(-1).body.p_success, false);
});

test("429 response bodies and secrets never appear in errors or persisted diagnostics", async () => {
  const { handler, calls } = fixture({ line: () => response({ sensitive: config.LINE_CHANNEL_ACCESS_TOKEN }, 429) });
  const result = await handler(request()); const body = await result.text();
  assert.equal(result.status, 502); assert.doesNotMatch(body, /line-test-token|notify-secret|approval-secret/);
  assert.equal(calls.at(-1).body.p_error, "line_http_429");
});

test("finish failure after LINE acceptance is recoverable with the same stable retry key", async () => {
  const first = fixture({ finishError: true });
  assert.equal((await first.handler(request())).status, 503);
  const second = fixture({ line: () => response({}, 409, { "x-line-accepted-request-id": "original" }) });
  assert.equal((await second.handler(request())).status, 200);
  const retryKeys = [first, second].map(({ calls }) => calls.find((call) => call.url.endsWith("/push")).init.headers["X-Line-Retry-Key"]);
  assert.deepEqual(retryKeys, [claimId, claimId]);
});

test("modern Supabase secret key is sent as apikey rather than an invalid bearer JWT", async () => {
  const { handler, calls } = fixture({ env: { SUPABASE_SERVICE_ROLE_KEY: "", SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_test" }) } });
  assert.equal((await handler(request())).status, 200);
  assert.equal(calls[0].init.headers.apikey, "sb_secret_test"); assert.equal(calls[0].init.headers.authorization, undefined);
});

test("oversized and malformed authenticated input cannot reach the database", async () => {
  const { handler, calls } = fixture();
  assert.equal((await handler(request({ draftId: "x".repeat(2200) }))).status, 413);
  const invalid = new Request("https://example.invalid", { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: "not json" });
  assert.equal((await handler(invalid)).status, 400); assert.equal(calls.length, 0);
});
