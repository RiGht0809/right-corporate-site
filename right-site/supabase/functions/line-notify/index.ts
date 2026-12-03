import { createApprovalPostback } from "../_shared/blog-workflow.ts";
import {
  NotificationError,
  sendClaimedNotification,
  validateReviewBaseUrl,
  type ApprovalSigner,
  type NotificationClaim,
} from "../_shared/line-notification.ts";

type Environment = (name: string) => string | undefined;
type Dependencies = { env: Environment; fetcher?: typeof fetch; signer?: ApprovalSigner; now?: () => number };

function json(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
  });
}

async function equalSecrets(candidate: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(left); const b = new Uint8Array(right);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

/** A short-lived, draft-scoped capability; it never contains the reusable authentication secret. */
async function validDispatchProof(proof: string, secret: string, draftId: string | null, nowMs: number): Promise<boolean> {
  const match = /^v1:([1-9][0-9]{0,15}):([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}):([0-9a-f]{32}):([0-9a-f]{64})$/.exec(proof);
  if (!match || draftId === null || draftId !== match[2]) return false;
  const expiration = Number(match[1]);
  const now = Math.floor(nowMs / 1_000);
  if (!Number.isSafeInteger(expiration) || !Number.isSafeInteger(now)
    || expiration <= now || expiration > now + 120) return false;
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signature = new Uint8Array(32);
    for (let i = 0; i < signature.length; i++) signature[i] = parseInt(match[4].slice(i * 2, i * 2 + 2), 16);
    return await crypto.subtle.verify("HMAC", key, signature, encoder.encode(`v1:${match[1]}:${match[2]}:${match[3]}`));
  } catch { return false; }
}

function serverKey(env: Environment): string | null {
  const legacy = env("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys: unknown = JSON.parse(env("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys && typeof keys === "object" && "default" in keys && typeof keys.default === "string") return keys.default;
  } catch { /* Configuration errors are reported with a fixed code only. */ }
  return null;
}

async function requestDraftId(req: Request, canonicalOnly = false): Promise<string | null> {
  const maximum = 2_048;
  if (Number(req.headers.get("content-length") ?? 0) > maximum) throw new NotificationError("request_too_large");
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = []; let total = 0;
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maximum) { await reader.cancel(); throw new NotificationError("request_too_large"); }
      chunks.push(value);
    }
  }
  if (!total) return null;
  if (!/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")) throw new NotificationError("invalid_request");
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new NotificationError("invalid_request"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new NotificationError("invalid_request");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== "draftId" && (canonicalOnly || key !== "draft_id"))
    || ("draftId" in input && "draft_id" in input)) throw new NotificationError("invalid_request");
  const id = input.draftId ?? input.draft_id ?? null;
  if (id === null) return null;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new NotificationError("invalid_request");
  }
  return id;
}

/** Authenticated cron/database-webhook entry point. Caller cannot supply recipient or article text. */
export function createNotifyHandler(dependencies: Dependencies): (req: Request) => Promise<Response> {
  const fetcher = dependencies.fetcher ?? fetch;
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST" });
    const notifySecret = dependencies.env("BLOG_NOTIFY_SECRET");
    if (!notifySecret || notifySecret.length < 32) return json(503, { error: "notifier_not_configured" });
    const proofMode = dependencies.env("BLOG_NOTIFY_AUTH_MODE") === "proof";
    let draftId: string | null | undefined;
    if (proofMode) {
      const proof = req.headers.get("x-right-blog-proof");
      // A proof-only deployment never falls back to the reusable bearer credential.
      if (req.headers.has("authorization") || !proof) return json(401, { error: "unauthorized" });
      try { draftId = await requestDraftId(req, true); }
      catch (error) { return json(error instanceof NotificationError && error.code === "request_too_large" ? 413 : 400, { error: "invalid_request" }); }
      if (!await validDispatchProof(proof, notifySecret, draftId, (dependencies.now ?? Date.now)())) {
        return json(401, { error: "unauthorized" });
      }
    } else {
      const bearer = /^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
      if (!bearer || !await equalSecrets(bearer, notifySecret)) return json(401, { error: "unauthorized" });
    }

    const supabaseUrl = dependencies.env("SUPABASE_URL");
    const key = serverKey(dependencies.env);
    const lineToken = dependencies.env("LINE_CHANNEL_ACCESS_TOKEN");
    const approvalSecret = dependencies.env("LINE_APPROVAL_SECRET");
    let reviewUrl: string | undefined;
    try { reviewUrl = validateReviewBaseUrl(dependencies.env("BLOG_REVIEW_URL")); }
    catch { return json(503, { error: "invalid_blog_review_url" }); }
    if (proofMode && !reviewUrl) return json(503, { error: "invalid_blog_review_url" });
    if (!supabaseUrl || !key || !lineToken || (reviewUrl === undefined && (!approvalSecret || approvalSecret.length < 32))) {
      return json(503, { error: "notifier_not_configured" });
    }
    let origin: string;
    try {
      const url = new URL(supabaseUrl);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error();
      origin = url.origin;
    } catch { return json(503, { error: "notifier_not_configured" }); }

    if (draftId === undefined) {
      try { draftId = await requestDraftId(req); }
      catch (error) { return json(error instanceof NotificationError && error.code === "request_too_large" ? 413 : 400, { error: "invalid_request" }); }
    }

    const rpc = async (name: "claim_blog_notification" | "finish_blog_notification", args: Record<string, unknown>): Promise<unknown> => {
      const headers: Record<string, string> = { "content-type": "application/json", apikey: key };
      // New secret keys authenticate through apikey, not an invalid Bearer JWT.
      if (!key.startsWith("sb_secret_")) headers.authorization = `Bearer ${key}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetcher(`${origin}/rest/v1/rpc/${name}`, {
          method: "POST", headers, body: JSON.stringify(args), signal: controller.signal,
        });
        if (!response.ok) throw new NotificationError("notification_storage_unavailable", true);
        return await response.json();
      } catch { throw new NotificationError("notification_storage_unavailable", true); }
      finally { clearTimeout(timeout); }
    };

    let claim: unknown;
    try { claim = await rpc("claim_blog_notification", { p_draft_id: draftId }); }
    catch { return json(503, { error: "notification_storage_unavailable" }); }
    if (claim === null) return json(200, { status: "idle" });

    const finish = (success: boolean, code = "") => rpc("finish_blog_notification", {
      p_claim_id: (claim as NotificationClaim)?.claimId,
      p_claim_token: (claim as NotificationClaim)?.claimToken,
      p_success: success,
      p_error: code,
    });
    let result: { messageCount: number; acceptedBatches: number; alreadyAcceptedBatches: number };
    try {
      result = await sendClaimedNotification(claim, {
        accessToken: lineToken,
        approvalSecret: approvalSecret ?? "",
        signer: dependencies.signer ?? createApprovalPostback,
        siteUrl: dependencies.env("BLOG_SITE_URL"),
        reviewUrl,
        fetcher,
      });
    } catch (error) {
      const code = error instanceof NotificationError ? error.code : "notification_failed";
      try { await finish(false, code); } catch { /* Lease expiry recovers the same stable retry key. */ }
      return json(502, { error: code });
    }
    let completion: unknown;
    try { completion = await finish(true); }
    catch {
      // LINE may already have accepted every batch. Do not generate another outbox key on retry.
      return json(503, { error: "notification_finish_unconfirmed" });
    }
    const outcome = completion && typeof completion === "object" && "outcome" in completion
      ? completion.outcome : undefined;
    // The owner may approve immediately after LINE accepts the last batch.
    // The revision can also be edited while a network request is in flight.
    if (outcome === "stale_revision") return json(200, { status: "superseded" });
    if (outcome !== "sent" && outcome !== "duplicate_sent") {
      return json(503, { error: "notification_finish_unconfirmed" });
    }
    return json(200, { status: "accepted", messageCount: result.messageCount, acceptedBatches: result.acceptedBatches, alreadyAcceptedBatches: result.alreadyAcceptedBatches });
  };
}

type DenoRuntime = { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): unknown };
const deno = (globalThis as unknown as { Deno?: DenoRuntime }).Deno;
if (deno) deno.serve(createNotifyHandler({ env: (name) => deno.env.get(name) }));
