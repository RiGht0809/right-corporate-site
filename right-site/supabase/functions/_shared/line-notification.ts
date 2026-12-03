/** LINE notification transport only. This module never approves or publishes a draft. */
export const LINE_PUSH_URL = "https://api.line.me/v2/bot/message/push";
export const LINE_TEXT_LIMIT = 5_000;
const CONTENT_CHUNK_LIMIT = 4_900;
const MAX_CONTENT_LENGTH = 60_000;
const MAX_MESSAGE_COUNT = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LINE_USER_ID = /^U[0-9a-f]{32}$/i;
const CONTENT_HASH = /^[0-9a-f]{64}$/i;

export type ReviewAction = "approve" | "revise" | "reject";
export type NotificationDraft = {
  id: string;
  title: string;
  excerpt: string;
  category: string;
  content: string;
  sources: { title: string; url: string; checkedAt: string }[];
  revision: number;
  contentHash: string;
  status: string;
};
export type NotificationClaim = {
  claimId: string;
  claimToken: string;
  draft: NotificationDraft;
  ownerUserId: string | null;
};
export type ApprovalSigner = (
  draft: { id: string; revision: number; contentHash: string },
  action: ReviewAction,
  secret: string,
) => string | Promise<string>;
export type LineMessage = Record<string, unknown>;

export class NotificationError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(code: string, retryable = false) {
    // Error text is deliberately a fixed code: never include keys, response bodies, or draft text.
    super(code);
    this.name = "NotificationError";
    this.code = code;
    this.retryable = retryable;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isWellFormed(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}

export function validateNotificationClaim(value: unknown): NotificationClaim {
  if (!isRecord(value) || typeof value.claimId !== "string" || !UUID.test(value.claimId)
    || typeof value.claimToken !== "string" || !UUID.test(value.claimToken) || !isRecord(value.draft)) {
    throw new NotificationError("invalid_notification_claim");
  }
  if (typeof value.ownerUserId !== "string" || !LINE_USER_ID.test(value.ownerUserId)) {
    throw new NotificationError("owner_not_registered");
  }
  const draft = value.draft;
  if (typeof draft.id !== "string" || !UUID.test(draft.id)
    || !Number.isSafeInteger(draft.revision) || Number(draft.revision) < 1
    || typeof draft.contentHash !== "string" || !CONTENT_HASH.test(draft.contentHash)
    || draft.status !== "pending_review") {
    throw new NotificationError("invalid_or_stale_draft");
  }
  for (const key of ["title", "excerpt", "category", "content"] as const) {
    if (typeof draft[key] !== "string" || !isWellFormed(draft[key] as string)) {
      throw new NotificationError("invalid_draft_text");
    }
  }
  if (!(draft.title as string).trim() || !(draft.content as string).trim()) {
    throw new NotificationError("empty_draft_text");
  }
  if ((draft.content as string).length > MAX_CONTENT_LENGTH) {
    throw new NotificationError("article_too_large");
  }
  if (!Array.isArray(draft.sources) || draft.sources.some((source) => !isRecord(source)
    || typeof source.title !== "string" || typeof source.url !== "string"
    || typeof source.checkedAt !== "string"
    || !isWellFormed(source.title) || !isWellFormed(source.url) || !isWellFormed(source.checkedAt))) {
    throw new NotificationError("invalid_draft_sources");
  }
  return value as NotificationClaim;
}

/** Preserve all text. LINE's 5,000 limit is treated conservatively as UTF-16 code units. */
export function splitLineText(text: string, limit = CONTENT_CHUNK_LIMIT): string[] {
  if (!Number.isInteger(limit) || limit < 2 || limit > LINE_TEXT_LIMIT || !isWellFormed(text)) {
    throw new NotificationError("invalid_text_split");
  }
  if (!text) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + limit, text.length);
    if (end < text.length) {
      const unit = text.charCodeAt(end - 1);
      if (unit >= 0xd800 && unit <= 0xdbff) end--;
      // Use a paragraph/line boundary when it does not waste most of the available message.
      const newline = text.lastIndexOf("\n", end - 1);
      if (newline >= start + Math.floor(limit * 0.65)) end = newline + 1;
    }
    chunks.push(text.slice(start, end));
    start = end;
  }
  return chunks;
}

function compactTitle(title: string): string {
  const points = Array.from(title);
  return points.length > 70 ? `${points.slice(0, 69).join("")}…` : title;
}

function adminUrl(siteUrl?: string): string | null {
  if (!siteUrl) return null;
  try {
    const base = new URL(siteUrl);
    if (base.protocol !== "https:" || base.username || base.password) return null;
    return new URL("/admin/blog", base.origin).href;
  } catch { return null; }
}

/** An absent setting preserves postbacks; a present but invalid setting must never fall back. */
export function validateReviewBaseUrl(reviewUrl?: string): string | undefined {
  if (reviewUrl === undefined) return undefined;
  try {
    if (!reviewUrl || /[\u0000-\u0020\\]/.test(reviewUrl) || reviewUrl.includes("?") || reviewUrl.includes("#")) throw new Error();
    const url = new URL(reviewUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash
      || url.href.length > 10_000) throw new Error();
    return url.href;
  } catch { throw new NotificationError("invalid_blog_review_url"); }
}

function draftReviewUrl(base: string, draft: NotificationDraft): string {
  if (!UUID.test(draft.id) || !Number.isSafeInteger(draft.revision) || draft.revision < 1
    || !CONTENT_HASH.test(draft.contentHash)) throw new NotificationError("invalid_or_stale_draft");
  const url = new URL(base);
  url.searchParams.set("draftId", draft.id);
  url.searchParams.set("revision", String(draft.revision));
  url.searchParams.set("hash", draft.contentHash);
  if (url.href.length > 10_000) throw new NotificationError("invalid_blog_review_url");
  return url.href;
}

export function articleReviewText(draft: NotificationDraft, reviewMode: "postback" | "page" = "postback"): string {
  const sources = draft.sources.length
    ? draft.sources.map((source, index) => `${index + 1}. ${source.title}\n${source.url}\n確認日：${source.checkedAt}`).join("\n\n")
    : "記載なし";
  return [
    "【RiGhtブログ・公開前の原稿確認】",
    `タイトル：${draft.title}`,
    `概要：${draft.excerpt}`,
    `分類：${draft.category}`,
    `原稿番号：${draft.id.slice(0, 8)}`,
    `版：${draft.revision}`,
    "",
    "【本文】",
    draft.content,
    "",
    "【出典】",
    sources,
    "",
    reviewMode === "page"
      ? "まだ公開されていません。全文・数字・出典を確認し、最後の「原稿を確認する」から確認画面を開いてください。"
      : "まだ公開されていません。全文・数字・出典を確認し、最後のカードで操作してください。",
    "修正された原稿には、新しい版の承認が必要です。",
  ].join("\n");
}

export async function buildReviewMessages(
  draft: NotificationDraft,
  approvalSecret: string,
  signer: ApprovalSigner,
  siteUrl?: string,
  reviewUrl?: string,
): Promise<LineMessage[]> {
  const reviewBase = validateReviewBaseUrl(reviewUrl);
  const reviewLink = reviewBase === undefined ? undefined : draftReviewUrl(reviewBase, draft);
  if (reviewLink === undefined && approvalSecret.length < 32) throw new NotificationError("approval_secret_not_configured");
  const textChunks = splitLineText(articleReviewText(draft, reviewLink ? "page" : "postback"));
  const messages: LineMessage[] = textChunks.map((text, index) => ({
    type: "text",
    text: textChunks.length > 1 ? `【原稿 ${index + 1}/${textChunks.length}】\n${text}` : text,
  }));
  const actions: Record<string, unknown>[] = [];
  if (reviewLink) {
    actions.push({
      type: "button", style: "primary", height: "sm",
      action: { type: "uri", label: "原稿を確認する", uri: reviewLink },
    });
  } else {
    const tuple = { id: draft.id, revision: draft.revision, contentHash: draft.contentHash };
    for (const [action, label, style] of [
      ["approve", "OK・この原稿を公開", "primary"],
      ["revise", "修正を依頼する", "secondary"],
      ["reject", "今回は公開しない", "secondary"],
    ] as const) {
      const data = await signer(tuple, action, approvalSecret);
      if (!data || data.length > 300) throw new NotificationError("invalid_approval_postback");
      actions.push({
        type: "button",
        style,
        height: "sm",
        action: { type: "postback", label, data, displayText: `${label}（第${draft.revision}版）` },
      });
    }
    const url = adminUrl(siteUrl);
    if (url) actions.push({
      type: "button", style: "link", height: "sm",
      action: { type: "uri", label: "管理画面を開く", uri: url },
    });
  }
  messages.push({
    type: "flex",
    altText: `RiGhtブログ原稿・第${draft.revision}版の公開確認`,
    contents: {
      type: "bubble",
      body: {
        type: "box", layout: "vertical", spacing: "md",
        contents: [
          { type: "text", text: "公開前の確認", weight: "bold", color: "#5A4638", size: "sm" },
          { type: "text", text: compactTitle(draft.title), wrap: true, weight: "bold", size: "md" },
          { type: "text", text: `第${draft.revision}版・未公開\n内容識別 ${draft.contentHash.slice(0, 12)}`, wrap: true, size: "xs", color: "#666666" },
          { type: "text", text: reviewLink
            ? "確認画面を開いただけでは公開されません。ログイン後に内容を確認し、この版の公開を承認してください。"
            : "上の全文を確認してから操作してください。OKを押すと、この版だけが公開されます。", wrap: true, size: "sm" },
        ],
      },
      footer: { type: "box", layout: "vertical", spacing: "sm", contents: actions },
    },
  });
  if (messages.length > MAX_MESSAGE_COUNT || messages.some((message) => message.type === "text"
    && (message.text as string).length > LINE_TEXT_LIMIT)) {
    throw new NotificationError("article_too_large");
  }
  return messages;
}

/** RFC 4122 name-based UUID; its namespace is the durable, database-owned outbox UUID. */
export async function notificationRetryKey(claimId: string, batchIndex: number): Promise<string> {
  if (!UUID.test(claimId) || !Number.isSafeInteger(batchIndex) || batchIndex < 0) {
    throw new NotificationError("invalid_retry_key");
  }
  if (batchIndex === 0) return claimId.toLowerCase();
  const hex = claimId.replaceAll("-", "");
  const namespace = new Uint8Array(16);
  for (let i = 0; i < namespace.length; i++) namespace[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const name = new TextEncoder().encode(`right-blog-line-batch:${batchIndex}`);
  const input = new Uint8Array(namespace.length + name.length);
  input.set(namespace); input.set(name, namespace.length);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-1", input)).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const output = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${output.slice(0, 8)}-${output.slice(8, 12)}-${output.slice(12, 16)}-${output.slice(16, 20)}-${output.slice(20)}`;
}

export async function sendClaimedNotification(
  rawClaim: unknown,
  options: {
    accessToken: string;
    approvalSecret: string;
    signer: ApprovalSigner;
    siteUrl?: string;
    reviewUrl?: string;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<{ messageCount: number; acceptedBatches: number; alreadyAcceptedBatches: number }> {
  const claim = validateNotificationClaim(rawClaim);
  if (!options.accessToken) throw new NotificationError("line_access_token_not_configured");
  const messages = await buildReviewMessages(claim.draft, options.approvalSecret, options.signer, options.siteUrl, options.reviewUrl);
  const fetcher = options.fetcher ?? fetch;
  let acceptedBatches = 0;
  let alreadyAcceptedBatches = 0;
  for (let offset = 0; offset < messages.length; offset += 5) {
    const retryKey = await notificationRetryKey(claim.claimId, offset / 5);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
    let response: Response;
    try {
      response = await fetcher(LINE_PUSH_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${options.accessToken}`,
          "X-Line-Retry-Key": retryKey,
        },
        body: JSON.stringify({ to: claim.ownerUserId, messages: messages.slice(offset, offset + 5) }),
        signal: controller.signal,
      });
    } catch {
      throw new NotificationError(controller.signal.aborted ? "line_timeout" : "line_network_error", true);
    } finally { clearTimeout(timeout); }
    if (response.ok) acceptedBatches++;
    else if (response.status === 409 && response.headers.get("x-line-accepted-request-id")) alreadyAcceptedBatches++;
    else throw new NotificationError(`line_http_${response.status}`, response.status === 408 || response.status === 429 || response.status >= 500);
    // Do not log or expose LINE response bodies. A 200 is API acceptance, not a delivery/read receipt.
    try { await response.body?.cancel(); } catch { /* No response body is needed. */ }
  }
  return { messageCount: messages.length, acceptedBatches, alreadyAcceptedBatches };
}
