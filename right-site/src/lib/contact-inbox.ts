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

export async function staffRpc(name: "list_contact_inquiries" | "get_contact_inquiry" | "contact_line_group_status" | "issue_contact_line_group_code", args: object, token: string) {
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
