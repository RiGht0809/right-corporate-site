import { getBlogPublicConfig } from "@/lib/blog";
import type { BlogReviewTarget } from "./types";

const SESSION_KEY = "right.blog.session.v1";
const GOOGLE_FLOW_KEY = "right.blog.google.v1";
const BLOG_ADMIN_PATH = "/admin/blog";
const INQUIRIES_PATH = "/admin/inquiries";
type AdminLoginTarget = BlogReviewTarget | { page: "inquiries"; receipt: string | null } | null;
const GOOGLE_CALLBACK_PATH = "/admin/blog/auth/callback";
const GOOGLE_FLOW_TTL = 15 * 60_000;

export type BlogAuthSession = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: { id: string; email: string };
};

export class BlogAuthError extends Error {
  constructor(message: string, public readonly status = 401) {
    super(message);
    this.name = "BlogAuthError";
  }
}

function parseSession(value: unknown): BlogAuthSession {
  if (!value || typeof value !== "object") throw new BlogAuthError("ログイン情報を取得できませんでした。");
  const payload = value as Record<string, unknown>;
  const user = payload.user as { id?: unknown; email?: unknown } | undefined;
  if (typeof payload.access_token !== "string" || !payload.access_token
    || typeof payload.refresh_token !== "string" || !payload.refresh_token
    || typeof user?.id !== "string") {
    throw new BlogAuthError("ログイン情報を取得できませんでした。");
  }
  const expiresAt = typeof payload.expires_at === "number" ? payload.expires_at * 1000
    : Date.now() + (typeof payload.expires_in === "number" ? payload.expires_in : 3600) * 1000;
  if (!Number.isFinite(expiresAt)) throw new BlogAuthError("ログイン期限を確認できませんでした。");
  return {
    accessToken: payload.access_token, refreshToken: payload.refresh_token, expiresAt,
    user: { id: user.id, email: typeof user.email === "string" ? user.email : "" },
  };
}

async function authRequest(path: string, body?: Record<string, unknown>, token?: string): Promise<unknown> {
  const config = getBlogPublicConfig();
  if (!config) throw new BlogAuthError("ブログの接続設定がまだ完了していません。", 503);
  let response: Response;
  try {
    response = await fetch(`${config.url}/auth/v1/${path}`, {
      method: "POST", credentials: "omit", cache: "no-store",
      headers: {
        apikey: config.key, "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new BlogAuthError("ログイン先に接続できませんでした。通信状況を確認してください。", 503);
  }
  if (!response.ok) {
    if (response.status === 429) throw new BlogAuthError("ログイン操作が続いています。時間をおいてお試しください。", 429);
    throw new BlogAuthError(
      path.startsWith("token?grant_type=password")
        ? "メールアドレスとパスワードを確認してください。"
        : "ログイン期限が切れました。もう一度ログインしてください。",
      response.status,
    );
  }
  if (response.status === 204) return null;
  try { return await response.json(); } catch {
    throw new BlogAuthError("ログイン先から正しい応答を取得できませんでした。", 502);
  }
}

/** Use the existing account. Passwords are never persisted or logged. */
export async function signInBlog(email: string, password: string): Promise<BlogAuthSession> {
  return parseSession(await authRequest("token?grant_type=password", { email: email.trim(), password }));
}

function adminDestination(target: AdminLoginTarget): string {
  if (!target) return BLOG_ADMIN_PATH;
  if ("page" in target) {
    return target.receipt && /^RGT-[A-F0-9]{16}$/.test(target.receipt)
      ? `${INQUIRIES_PATH}?receipt=${encodeURIComponent(target.receipt)}` : INQUIRIES_PATH;
  }
  const params = new URLSearchParams({
    draftId: target.draftId, revision: String(target.revision), hash: target.hash,
  });
  return `${BLOG_ADMIN_PATH}?${params}`;
}

/** Keep the review link and PKCE verifier in the initiating tab. */
export async function startGoogleBlogLogin(target: AdminLoginTarget): Promise<void> {
  const config = getBlogPublicConfig();
  if (!config) throw new BlogAuthError("ブログの接続設定がまだ完了していません。", 503);
  const verifier = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const authorize = new URL("/auth/v1/authorize", config.url);
  authorize.search = new URLSearchParams({
    provider: "google",
    redirect_to: new URL(GOOGLE_CALLBACK_PATH, window.location.origin).href,
    code_challenge: challenge,
    code_challenge_method: "s256",
    prompt: "select_account",
  }).toString();
  window.sessionStorage.setItem(GOOGLE_FLOW_KEY, JSON.stringify({ verifier, target, startedAt: Date.now() }));
  window.location.assign(authorize.href);
}

export async function completeGoogleBlogLogin(): Promise<{ session: BlogAuthSession; destination: string }> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  // Remove the short-lived code and any provider error details from the address bar.
  window.history.replaceState(null, "", GOOGLE_CALLBACK_PATH);
  const raw = window.sessionStorage.getItem(GOOGLE_FLOW_KEY);
  window.sessionStorage.removeItem(GOOGLE_FLOW_KEY);
  if (!code || params.getAll("code").length !== 1 || !raw || params.has("error")) {
    throw new BlogAuthError("Googleログインを完了できませんでした。同じブラウザーで管理画面を開き直してください。");
  }
  const flow = JSON.parse(raw) as { verifier?: string; target?: AdminLoginTarget; startedAt?: number };
  if (!flow.verifier || !/^[0-9a-f]{64}$/.test(flow.verifier) || typeof flow.startedAt !== "number"
    || !Number.isFinite(flow.startedAt) || flow.startedAt > Date.now() || Date.now() - flow.startedAt > GOOGLE_FLOW_TTL) {
    throw new BlogAuthError("Googleログインの有効期限が切れました。管理画面からやり直してください。");
  }
  const session = parseSession(await authRequest("token?grant_type=pkce", { auth_code: code, code_verifier: flow.verifier }));
  return { session, destination: adminDestination(flow.target ?? null) };
}

export async function refreshBlogSession(session: BlogAuthSession): Promise<BlogAuthSession> {
  const refreshed = parseSession(await authRequest("token?grant_type=refresh_token", { refresh_token: session.refreshToken }));
  if (refreshed.user.id !== session.user.id) throw new BlogAuthError("ログイン情報を確認できませんでした。もう一度ログインしてください。");
  return refreshed;
}

export function readBlogSession(): BlogAuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<BlogAuthSession>;
    if (typeof value.accessToken !== "string" || !value.accessToken
      || typeof value.refreshToken !== "string" || !value.refreshToken
      || typeof value.expiresAt !== "number" || !Number.isFinite(value.expiresAt)
      || typeof value.user?.id !== "string" || typeof value.user.email !== "string") {
      clearBlogSession(); return null;
    }
    return value as BlogAuthSession;
  } catch { clearBlogSession(); return null; }
}

/** Session storage is tab-scoped; there is no persistent-storage fallback. */
export function storeBlogSession(session: BlogAuthSession): boolean {
  if (typeof window === "undefined") return false;
  try { window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); return true; }
  catch { return false; }
}

export function clearBlogSession(): void {
  if (typeof window === "undefined") return;
  try { window.sessionStorage.removeItem(SESSION_KEY); } catch { /* No persistent fallback. */ }
}

export async function signOutBlog(session: BlogAuthSession): Promise<void> {
  try { await authRequest("logout?scope=local", undefined, session.accessToken); }
  finally { clearBlogSession(); }
}
