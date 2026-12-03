import { getBlogPublicConfig } from "@/lib/blog";

const SESSION_KEY = "right.blog.session.v1";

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
