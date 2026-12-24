/** Standard Web APIs only: shared by Supabase Edge Functions and Node security tests. */
export type ReviewAction = "approve" | "reject" | "revise";
export type ApprovalTuple = { id: string; revision: number; contentHash: string };
export type WorkflowDraft = ApprovalTuple & {
  slug: string; title: string; excerpt: string; category: string; content: string;
  sources: { title: string; url: string; checkedAt: string }[];
  status: "pending_review" | "rejected" | "published";
  origin: "manual" | "automation"; workflowDate: string | null;
  createdAt: string; updatedAt: string; publishedAt: string | null;
  reviewFeedback: string; notifiedRevision: number | null;
  notifiedContentHash: string | null; notifiedAt: string | null;
};
export type WorkflowReviewResult = {
  outcome: "approved" | "rejected" | "revision_requested" | "duplicate";
  status: WorkflowDraft["status"]; draftId: string; revision: number;
};
export type ReviewRequest = ApprovalTuple & { action: ReviewAction; eventId: string; actor: string; feedback?: string };
export interface BlogWorkflowStore {
  getOwner(): Promise<string | null>;
  pairOwner(code: string, userId: string, eventId: string): Promise<unknown>;
  bindContactGroup(code: string, groupId: string, userId: string, eventId: string): Promise<"paired" | "duplicate" | "ignored">;
  bindContactReply?(receipt: string, code: string, userId: string, eventId: string): Promise<"linked" | "ignored">;
  decideContactReply?(receipt: string, version: number, nonce: string, action: "approve" | "dismiss",
    userId: string, eventId: string): Promise<"queued" | "dismissed" | "ignored">;
  review(input: ReviewRequest): Promise<WorkflowReviewResult>;
  singleNotifiedDraft(): Promise<WorkflowDraft | null>;
}

export class WorkflowStorageError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message); this.name = "WorkflowStorageError";
  }
}

export function createBlogStore(url: string, serviceKey: string, fetcher: typeof fetch = fetch): BlogWorkflowStore & {
  rpc<T>(name: string, args?: Record<string, unknown>): Promise<T>;
} {
  const base = new URL(url);
  if (base.protocol !== "https:" || !serviceKey) throw new Error("Supabase service configuration is incomplete");
  async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!/^[a-z_]+$/.test(name)) throw new Error("Invalid RPC name");
    const response = await fetcher(`${base.origin}/rest/v1/rpc/${name}`, {
      method: "POST", headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(args), signal: AbortSignal.timeout(12_000),
    });
    const data = await response.json();
    if (!response.ok) {
      const code = typeof data?.code === "string" ? data.code : "storage_error";
      throw new WorkflowStorageError(response.status, code, typeof data?.message === "string" ? data.message : "Database request failed");
    }
    return data as T;
  }
  return {
    rpc,
    getOwner: () => rpc<string | null>("get_blog_line_owner"),
    pairOwner: (code, userId, eventId) => rpc("pair_blog_line_owner", { p_code: code, p_line_user_id: userId, p_event_id: eventId }),
    bindContactGroup: (code, groupId, userId, eventId) =>
      rpc<"paired" | "duplicate" | "ignored">("bind_contact_line_group", {
        p_code: code, p_group_id: groupId, p_user_id: userId, p_event_id: eventId,
      }),
    bindContactReply: (receipt, code, userId, eventId) =>
      rpc<"linked" | "ignored">("bind_contact_reply", {
        p_receipt: receipt, p_code: code, p_user_id: userId, p_event_id: eventId,
      }),
    decideContactReply: (receipt, version, nonce, action, userId, eventId) =>
      rpc<"queued" | "dismissed" | "ignored">("decide_contact_reply_line", {
        p_receipt: receipt, p_version: version, p_nonce: nonce, p_action: action, p_user_id: userId, p_event_id: eventId,
      }),
    singleNotifiedDraft: () => rpc<WorkflowDraft | null>("resolve_single_notified_blog_draft"),
    review: (input) => rpc<WorkflowReviewResult>("review_blog_draft", {
      p_draft_id: input.id, p_revision: input.revision, p_content_hash: input.contentHash,
      p_action: input.action, p_event_id: input.eventId, p_actor: input.actor,
      p_feedback: input.feedback ?? "", p_require_notified: true,
    }),
  };
}

const textEncoder = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
function base64(bytes: Uint8Array): string { return btoa(String.fromCharCode(...bytes)); }
function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}
async function hmacKey(secret: string, usage: KeyUsage[]): Promise<CryptoKey> {
  return await crypto.subtle.importKey("raw", textEncoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usage);
}
function canonical(tuple: ApprovalTuple, action: ReviewAction): string {
  return ["blog-approval-v1", tuple.id.toLowerCase(), tuple.revision, tuple.contentHash, action].join("\n");
}
function validTuple(tuple: ApprovalTuple): boolean {
  return UUID.test(tuple.id) && Number.isSafeInteger(tuple.revision) && tuple.revision > 0 && HASH.test(tuple.contentHash);
}

export async function createApprovalPostback(tuple: ApprovalTuple, action: ReviewAction, secret: string): Promise<string> {
  if (!validTuple(tuple) || !["approve", "reject", "revise"].includes(action) || secret.length < 32) {
    throw new Error("Approval signing configuration or article version is invalid");
  }
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret, ["sign"]), textEncoder.encode(canonical(tuple, action))));
  const encoded = base64(signature).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return new URLSearchParams({ v: "1", action, draft: tuple.id.toLowerCase(), revision: String(tuple.revision), hash: tuple.contentHash, signature: encoded }).toString();
}

export async function parseApprovalPostback(value: string, secret: string): Promise<(ApprovalTuple & { action: ReviewAction }) | null> {
  if (secret.length < 32 || value.length > 300) return null;
  const params = new URLSearchParams(value);
  if (params.size !== 6 || [...params.keys()].some((key) => params.getAll(key).length !== 1)) return null;
  const action = params.get("action") as ReviewAction;
  const tuple = { id: params.get("draft") || "", revision: Number(params.get("revision")), contentHash: params.get("hash") || "" };
  if (params.get("v") !== "1" || !validTuple(tuple) || !["approve", "reject", "revise"].includes(action)) return null;
  const encoded = params.get("signature") || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(encoded)) return null;
  try {
    const signature = fromBase64(encoded.replace(/-/g, "+").replace(/_/g, "/") + "=");
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), signature, textEncoder.encode(canonical(tuple, action)));
    return valid ? { ...tuple, id: tuple.id.toLowerCase(), action } : null;
  } catch { return null; }
}

/** Verify the untouched raw body, before parsing any event or using a database credential. */
export async function verifyLineSignature(raw: Uint8Array, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  try {
    return await crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), fromBase64(signature), raw);
  } catch { return false; }
}

export type LineWebhookConfig = {
  channelSecret: string;
  channelAccessToken: string;
  approvalSecret: string;
  /** Optional additional restriction. It never substitutes for the paired DB owner. */
  adminUserId?: string;
};
type LineEvent = {
  type?: unknown; webhookEventId?: unknown; replyToken?: unknown; timestamp?: unknown;
  source?: { type?: unknown; userId?: unknown; groupId?: unknown };
  message?: { type?: unknown; text?: unknown }; postback?: { data?: unknown };
  deliveryContext?: { isRedelivery?: unknown };
};

function businessConflict(error: unknown): boolean {
  return error instanceof WorkflowStorageError
    && (error.status === 409 || (error.status === 400 && error.code === "22023"))
    && /stale|notified|pending|ambiguous|revision|conflict|expired|pair|owner|code|closed/i.test(error.message);
}

export function createLineWebhookHandler(
  config: LineWebhookConfig,
  storeFactory: () => BlogWorkflowStore,
  fetcher: typeof fetch = fetch,
): (request: Request) => Promise<Response> {
  async function reply(event: LineEvent, message: string): Promise<void> {
    if (typeof event.replyToken !== "string" || !event.replyToken || event.replyToken.length > 1000) return;
    try {
      const response = await fetcher("https://api.line.me/v2/bot/message/reply", {
        method: "POST", headers: { Authorization: `Bearer ${config.channelAccessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ replyToken: event.replyToken, messages: [{ type: "text", text: message }] }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) console.warn("Blog LINE reply was not accepted");
    } catch { console.warn("Blog LINE reply could not be sent"); }
  }
  return async (request) => {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
    if (!config.channelSecret) return new Response("Webhook not configured", { status: 503 });
    const raw = new Uint8Array(await request.arrayBuffer());
    if (raw.byteLength > 1_048_576) return new Response("Payload too large", { status: 413 });
    if (!await verifyLineSignature(raw, request.headers.get("x-line-signature"), config.channelSecret)) return new Response("Invalid signature", { status: 401 });
    let events: unknown;
    try { events = JSON.parse(new TextDecoder().decode(raw)).events; } catch { return new Response("Invalid JSON", { status: 400 }); }
    if (!Array.isArray(events) || events.length > 100) return new Response("Invalid events", { status: 400 });
    // LINE's Verify request has no events and must succeed without touching storage.
    if (events.length === 0) return Response.json({ ok: true });
    if (!config.channelAccessToken || config.approvalSecret.length < 32) return new Response("Webhook not configured", { status: 503 });
    let store: BlogWorkflowStore | undefined;
    const storage = () => store ??= storeFactory();
    try {
      for (const rawEvent of events) {
        if (!rawEvent || typeof rawEvent !== "object" || Array.isArray(rawEvent)) continue;
        const event = rawEvent as LineEvent;
        const userId = event.source?.userId;
        if (typeof userId !== "string" || !/^U[0-9a-f]{32}$/i.test(userId)) continue;
        if (typeof event.webhookEventId !== "string" || !event.webhookEventId || event.webhookEventId.length > 128) continue;
        if (typeof event.timestamp !== "number" || !Number.isSafeInteger(event.timestamp) || event.timestamp <= 0) continue;
        const eventId = `line:${event.webhookEventId}`;
        const message = event.type === "message" && event.message?.type === "text" && typeof event.message.text === "string"
          ? event.message.text.normalize("NFKC").trim() : null;
        if (event.source?.type === "group") {
          const code = message?.match(/^問い合わせ通知\s+([a-fA-F0-9]{12})$/)?.[1];
          const groupId = event.source.groupId;
          if (!code || typeof groupId !== "string" || !/^C[0-9a-f]{32}$/i.test(groupId)
            || (config.adminUserId && config.adminUserId !== userId)) continue;
          const outcome = await storage().bindContactGroup(code.toUpperCase(), groupId, userId, eventId);
          if (outcome === "paired") await reply(event, "このグループにRiGhtのホームページの新着問い合わせをお知らせします。");
          continue;
        }
        if (event.source?.type !== "user") continue;
        // Contact codes require a literal match to the signed one-to-one message.
        // Do not use the normalized article-command text or reply to a binding attempt.
        const age = Date.now() - event.timestamp;
        const fresh = age >= -60_000 && age <= 600_000;
        const binding = event.type === "message" && event.message?.type === "text" && typeof event.message.text === "string"
          ? event.message.text.match(/^(RGT-[0-9A-F]{16}) ([0-9A-F]{24})$/) : null;
        if (binding) {
          if (fresh) await storage().bindContactReply?.(binding[1], binding[2], userId, eventId);
          continue;
        }
        const registration = message?.match(/^登録\s+([A-Fa-f0-9]{12})$/);
        if (registration) {
          if (config.adminUserId && userId !== config.adminUserId) continue;
          try {
            await storage().pairOwner(registration[1].toUpperCase(), userId, eventId);
            await reply(event, "ブログ確認用LINEとの連携が完了しました。今後、記事の確認依頼をこのトークへお送りします。");
          } catch (error) {
            if (!businessConflict(error)) throw error;
            await reply(event, "登録コードが無効・期限切れか、すでに別の連携が設定されています。管理画面で設定をご確認ください。");
          }
          continue;
        }
        const owner = await storage().getOwner();
        if (!owner || userId !== owner || (config.adminUserId && userId !== config.adminUserId)) continue;
        let review: (ApprovalTuple & { action: ReviewAction; feedback?: string }) | null = null;
        if (event.type === "postback" && typeof event.postback?.data === "string") {
          if (event.postback.data.startsWith("reply1|")) {
            const parts = event.postback.data.match(/^reply1\|(RGT-[0-9A-F]{16})\|([1-9][0-9]{0,9})\|([0-9a-f]{32})\|(approve|dismiss)$/);
            if (!parts || !fresh || Number(parts[2]) > 2147483647) continue;
            // The DB rechecks the owner, revision, one-time nonce and event ID atomically.
            const result = await storage().decideContactReply?.(
              parts[1], Number(parts[2]), parts[3], parts[4] as "approve" | "dismiss", userId, eventId,
            );
            await reply(event, result === "queued"
              ? "返信の送信を受け付けました。送信結果はお問い合わせの詳細画面でご確認ください。"
              : result === "dismissed" ? "この返信案を見送りました。お客様には送信していません。"
              : "このボタンはすでに使用済みか無効です。お問い合わせの詳細画面で最新の状態をご確認ください。");
            continue;
          }
          review = await parseApprovalPostback(event.postback.data, config.approvalSecret);
          if (!review) { await reply(event, "この確認ボタンは利用できません。新しい確認依頼をご使用ください。"); continue; }
          if (review.action === "revise") review.feedback = "LINEの修正依頼ボタンから依頼。管理画面で修正内容を確認してください。";
        } else if (message !== null) {
          // Bare OK/NG cannot identify a revision, so only a signed article-specific button can decide publication.
          await reply(event, "届いた記事の「承認・修正依頼・見送り」ボタンでご回答ください。文章だけのOK・NGでは公開状態を変更しません。");
          continue;
        }
        if (!review) continue;
        try {
          const result = await storage().review({ ...review, eventId, actor: `line:${userId}` });
          if (result.outcome === "duplicate") continue;
          await reply(event, result.outcome === "approved"
            ? "承認した版の記事を公開しました。承認後の編集内容は、再承認されるまで公開されません。"
            : result.outcome === "rejected" ? "この記事の公開を見送りました。公開はしていません。"
            : "修正依頼を記録しました。公開はしていません。本文を修正後、新しい確認依頼をお送りします。");
        } catch (error) {
          if (!businessConflict(error)) throw error;
          await reply(event, "この記事は更新済み、確認依頼前、または回答済みです。最新の確認依頼をご使用ください。");
        }
      }
      return Response.json({ ok: true });
    } catch {
      // Retryable storage faults return 500; processed event IDs make redelivery idempotent.
      console.error("Blog LINE event could not be processed");
      return new Response("Event processing unavailable", { status: 500 });
    }
  };
}
