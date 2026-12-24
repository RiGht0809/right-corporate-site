import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { getBlogPublicConfig } from "@/lib/blog";

const BODY_LIMIT = 24 * 1024;
const bucketKey = process.env.CONTACT_RATE_SALT || randomBytes(32);
const noStore = { "Cache-Control": "no-store" };

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: noStore });
}

async function readInput(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > BODY_LIMIT) {
        await reader.cancel();
        throw new RangeError();
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

// The database-wide ceiling also covers direct REST requests. The extra
// per-source budget is used when the hosting proxy provides a valid address.
function sourceBucket(request: Request): string | null {
  const ip = (request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-real-ip") || "")
    .split(",")[0].trim();
  if (!isIP(ip)) return null;
  return createHmac("sha256", bucketKey).update(new Date().toISOString().slice(0, 10)).update("|").update(ip).digest("hex");
}

function isSameSiteOrigin(request: Request): boolean {
  const raw = request.headers.get("origin");
  if (!raw) return false;
  try {
    const origin = new URL(raw);
    if (origin.origin !== raw) return false;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
    if (origin.protocol !== "https:" && !(local && origin.protocol === "http:")) return false;
    // Next may construct Request.url with its internal server hostname.
    // The HTTP Host field retains the public authority used by the browser.
    const host = request.headers.get("host")?.trim().toLowerCase();
    return host ? origin.host === host : origin.origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function handleContactRequest(request: Request, operation: "submit_contact_inquiry" | "set_contact_preference") {
  if (!isSameSiteOrigin(request)) {
    return error(403, "サイトのお問い合わせページから送信してください。");
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return error(415, "入力形式を確認してください。");
  }
  if (Number(request.headers.get("content-length")) > BODY_LIMIT) {
    return error(413, "入力内容が長すぎます。");
  }
  let decoded: unknown;
  try {
    decoded = await readInput(request);
  } catch (cause) {
    return cause instanceof RangeError ? error(413, "入力内容が長すぎます。") : error(400, "入力内容を確認してください。");
  }
  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) return error(400, "入力内容を確認してください。");
  const input = decoded as Record<string, unknown>;
  try {
    const config = getBlogPublicConfig();
    if (!config) throw new Error();
    const response = await fetch(config.url + "/rest/v1/rpc/" + operation, {
      method: "POST",
      headers: {
        apikey: config.key, "Content-Type": "application/json",
        ...(config.key.startsWith("eyJ") ? { Authorization: "Bearer " + config.key } : {}),
      },
      body: JSON.stringify(operation === "submit_contact_inquiry"
        ? { p_input: input, p_source: sourceBucket(request) } : { p_input: input }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json();
    if (!response.ok) {
      if (result?.code === "22023" || result?.code === "22P02") return error(400, "氏名・返信先・相談内容など、入力内容を確認してください。");
      if (result?.code === "PT404") return error(404, "受付情報を確認できませんでした。");
      if (result?.code === "PT410") return error(410, "返信方法の登録期限を過ぎています。お電話で受付番号をお伝えください。");
      if (result?.code === "PT409") return error(409, "この受付はすでに別の内容で保存されています。");
      if (response.status === 429) return error(429, "受付が集中しています。時間をおいて再度お試しください。");
      throw new Error();
    }
    if (typeof result?.receipt !== "string" || !/^RGT-[0-9A-F]{16}$/.test(result.receipt)) throw new Error();
    if (operation === "submit_contact_inquiry") {
      if (typeof input.contactToken !== "string" || !/^[a-f0-9]{64}$/.test(input.contactToken)) throw new Error();
      return Response.json({ receipt: result.receipt, contactToken: input.contactToken }, { status: 200, headers: noStore });
    }
    if (result.receipt !== input.receipt || result.method !== input.method || !["line", "phone", "email"].includes(result.method)) throw new Error();
    // A one-time LINE linking code is separate from the intake credential.
    // A completed legacy preference may only have a receipt.
    const lineCode = result.method === "line" && typeof result.lineCode === "string" &&
      /^[A-F0-9]{24}$/.test(result.lineCode) ? result.lineCode : undefined;
    return Response.json({ receipt: result.receipt, method: result.method, lineCode }, { status: 200, headers: noStore });
  } catch {
    return error(503, "受付結果を確認できませんでした。同じ内容でもう一度送信してください。");
  }
}
