import { BlogStorageError, getBlogPublicConfig } from "@/lib/blog";

export const receiptPattern = /^RGT-[A-F0-9]{16}$/;
export const inquiryPageSize = 25;
export const methodLabels = { line: "LINE", phone: "電話", email: "メール" } as const;

export type InquirySummary = {
  receipt: string;
  createdAt: string;
  topic: string;
  method: keyof typeof methodLabels | null;
};
export type InquiryDetail = InquirySummary & {
  name: string;
  address: string | null;
  preferredTime: string | null;
  phone: string | null;
  email: string | null;
  message: string;
};

type StaffOperation =
  | "list_contact_inquiries" | "get_contact_inquiry" | "contact_line_group_status" | "issue_contact_line_group_code"
  | "get_contact_reply" | "decide_contact_reply";

export async function staffRpc(name: StaffOperation, args: object, token: string) {
  const config = getBlogPublicConfig();
  if (!config || !token) throw new BlogStorageError("管理画面に接続できません。", 401);
  const response = await fetch(`${config.url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: config.key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
    signal: AbortSignal.timeout(12_000), body: JSON.stringify(args),
  });
  if (!response.ok) throw new BlogStorageError("問い合わせを取得できませんでした。", response.status);
  return response.json() as Promise<unknown>;
}

const replyStates = [
  "waiting", "review", "queued", "sending", "accepted", "failed", "dismissed", "expired", "uncertain",
] as const;
export type ContactReply = {
  receipt: string;
  status: typeof replyStates[number];
  version: number;
  body: string;
  linked: boolean;
  test: boolean;
  manual: boolean;
  expiresAt: string | null;
  notified: boolean;
};
export type ReplyDecision = "approve" | "dismiss" | "save";

function parseReply(value: unknown, receipt: string): ContactReply {
  const r = value as Partial<ContactReply> | null;
  if (!r || !receiptPattern.test(receipt) || r.receipt !== receipt || !r.status || !replyStates.includes(r.status)
      || typeof r.version !== "number" || !Number.isSafeInteger(r.version) || r.version < 1
      || typeof r.body !== "string" || typeof r.linked !== "boolean" || typeof r.test !== "boolean"
      || typeof r.manual !== "boolean" || typeof r.notified !== "boolean" || !(r.expiresAt === null ||
        (typeof r.expiresAt === "string" && Number.isFinite(Date.parse(r.expiresAt))))) {
    throw new Error("Unexpected reply state");
  }
  return r as ContactReply;
}

export async function getContactReply(receipt: string, token: string) {
  const data = await staffRpc("get_contact_reply", { p_receipt: receipt }, token);
  return data === null ? null : parseReply(data, receipt);
}

export async function decideContactReply(reply: ContactReply, action: ReplyDecision, edit: string, token: string) {
  // The browser never supplies a destination or an alternative body for approval.
  const data = await staffRpc("decide_contact_reply", {
    p_receipt: reply.receipt, p_version: reply.version,
    p_action: action === "approve" && reply.manual ? "approve_checked" : action,
    p_body: action === "save" ? edit.trim() : action === "approve" ? reply.body : "",
  }, token);
  const next = parseReply(data, reply.receipt);
  if (action === "save" ? next.version <= reply.version :
      action === "dismiss" ? next.status !== "dismissed" :
      next.version !== reply.version || next.body !== reply.body || !["queued", "sending", "accepted", "failed", "uncertain"].includes(next.status)) {
    throw new Error("Unexpected reply decision");
  }
  return next;
}

function isSummary(row: unknown): row is InquirySummary {
  if (!row || typeof row !== "object") return false;
  const data = row as Partial<InquirySummary>;
  return typeof data.receipt === "string" && receiptPattern.test(data.receipt)
    && typeof data.createdAt === "string" && Number.isFinite(Date.parse(data.createdAt))
    && typeof data.topic === "string" && (data.method === null || data.method === "line" || data.method === "phone" || data.method === "email");
}

export async function listInquiries(offset: number, token: string): Promise<InquirySummary[]> {
  const data = await staffRpc("list_contact_inquiries", { p_offset: offset }, token);
  if (!Array.isArray(data) || !data.every(isSummary)) throw new Error("Unexpected inquiry list");
  return data;
}

export async function getInquiry(receipt: string, token: string): Promise<InquiryDetail | null> {
  const data = await staffRpc("get_contact_inquiry", { p_receipt: receipt }, token);
  if (data === null) return null;
  if (!isSummary(data) || data.receipt !== receipt) throw new Error("Unexpected inquiry");
  const record = data as Partial<InquiryDetail>;
  if (typeof record.name !== "string" || typeof record.message !== "string"
    || ![record.address, record.preferredTime, record.phone, record.email].every(value => value === null || typeof value === "string")) {
    throw new Error("Unexpected inquiry detail");
  }
  return data as InquiryDetail;
}
