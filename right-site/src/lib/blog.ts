import { BLOG_PUBLIC_CONFIG } from "./blog/public-config";
import type { BlogDraft, BlogDraftInput, BlogPost, BlogSource } from "./blog/types";
export { BLOG_CATEGORIES } from "./blog/types";
export type { BlogCategory, BlogDraft, BlogDraftInput, BlogNotificationClaim, BlogPost, BlogReviewResult, BlogSource } from "./blog/types";

export class BlogStorageError extends Error {
  constructor(message: string, public readonly status = 500, public readonly code?: string) {
    super(message);
    this.name = "BlogStorageError";
  }
}

export function getBlogPublicConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || BLOG_PUBLIC_CONFIG.supabaseUrl;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || BLOG_PUBLIC_CONFIG.supabaseAnonKey;
  return resolveBlogPublicConfig(url, key);
}

export function resolveBlogPublicConfig(url: string | undefined, key: string | undefined): { url: string; key: string } | null {
  if (!url && !key) return null;
  if (!url || !key) throw new BlogStorageError("記事保存先の設定が不足しています。", 503, "blog_configuration_incomplete");
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new BlogStorageError("記事保存先のURLが正しくありません。", 503); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new BlogStorageError("記事保存先にはHTTPSのSupabase URLを指定してください。", 503);
  }
  return { url: parsed.origin, key };
}

export function isBlogConfigured(): boolean { return getBlogPublicConfig() !== null; }

function requestHeaders(key: string, accessToken?: string): HeadersInit {
  return {
    apikey: key,
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` }
      : key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
    "Content-Type": "application/json",
  };
}

async function storageRequest(path: string, init: RequestInit = {}, accessToken?: string): Promise<unknown> {
  const config = getBlogPublicConfig();
  if (!config) throw new BlogStorageError("記事保存先がまだ設定されていません。", 503, "blog_not_configured");
  let response: Response;
  try {
    response = await fetch(`${config.url}/rest/v1/${path}`, {
      ...init, headers: { ...requestHeaders(config.key, accessToken), ...init.headers },
      cache: "no-store", signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new BlogStorageError("記事保存先に接続できませんでした。", 503, "blog_storage_unavailable");
  }
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new BlogStorageError("記事保存先から正しい応答を取得できませんでした。", 502); }
  if (!response.ok) {
    const value = payload as { code?: unknown; message?: unknown } | null;
    const code = typeof value?.code === "string" ? value.code : undefined;
    // A failed database read must not turn into a healthy-looking empty blog.
    throw new BlogStorageError("記事データを取得・保存できませんでした。", response.status, code);
  }
  return payload;
}

function requiredString(value: unknown, key: string): string {
  if (typeof value !== "string" || !value) throw new BlogStorageError(`記事データの形式が正しくありません（${key}）。`, 502);
  return value;
}

/** Accept only navigation URLs. These URLs are never fetched by the application. */
export function isSafeBlogSourceUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2_048 || /[\u0000-\u0020\u007f]/.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443")
      && !host.includes(":") && !/^\d+(?:\.\d+){3}$/.test(host)
      && host.includes(".") && !host.endsWith(".")
      && !["localhost", "local", "internal", "invalid", "test", "lan", "onion", "example"].some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch { return false; }
}

export function parsePublishedPost(input: unknown): BlogPost {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new BlogStorageError("記事データの形式が正しくありません。", 502);
  const row = input as Record<string, unknown>;
  const sources = row.sources;
  if (!Array.isArray(sources) || sources.length > 10) throw new BlogStorageError("記事の出典情報が正しくありません。", 502);
  const safeSources: BlogSource[] = sources.map((source: unknown) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) throw new BlogStorageError("記事の出典情報が正しくありません。", 502);
    const item = source as Record<string, unknown>;
    if (Object.keys(item).length !== 3 || Object.keys(item).some((key) => !["title", "url", "checkedAt"].includes(key))) {
      throw new BlogStorageError("記事の出典情報に許可されていない項目があります。", 502);
    }
    if (!isSafeBlogSourceUrl(item.url)) throw new BlogStorageError("記事の出典URLが正しくありません。", 502);
    const checkedAt = requiredString(item.checkedAt, "source.checkedAt");
    if (!Number.isFinite(Date.parse(checkedAt))) throw new BlogStorageError("記事の出典確認日が正しくありません。", 502);
    return { title: requiredString(item.title, "source.title"), url: item.url, checkedAt };
  });
  const date = (camel: string, snake: string) => {
    const value = requiredString(row[camel] ?? row[snake], camel);
    if (!Number.isFinite(Date.parse(value))) throw new BlogStorageError("記事の日付が正しくありません。", 502);
    return value;
  };
  return {
    id: requiredString(row.id ?? row.draft_id, "id"), slug: requiredString(row.slug, "slug"),
    title: requiredString(row.title, "title"), excerpt: requiredString(row.excerpt, "excerpt"),
    category: requiredString(row.category, "category"), content: requiredString(row.content, "content"),
    createdAt: date("createdAt", "created_at"), updatedAt: date("updatedAt", "updated_at"),
    publishedAt: date("publishedAt", "published_at"), sources: safeSources,
  };
}

const PUBLIC_COLUMNS = "id,slug,title,excerpt,category,content,created_at,updated_at,published_at,sources";

export async function getPublishedPosts(): Promise<BlogPost[]> {
  if (!getBlogPublicConfig()) return [];
  const rows = await storageRequest(`blog_published_posts?select=${PUBLIC_COLUMNS}&order=published_at.desc&limit=1000`);
  if (!Array.isArray(rows)) throw new BlogStorageError("記事一覧の形式が正しくありません。", 502);
  return rows.map(parsePublishedPost);
}

export async function getPublishedPost(slug: string): Promise<BlogPost | null> {
  if (!getBlogPublicConfig()) return null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 160) return null;
  const query = new URLSearchParams({ select: PUBLIC_COLUMNS, slug: `eq.${slug}`, limit: "2" });
  const rows = await storageRequest(`blog_published_posts?${query}`);
  if (!Array.isArray(rows) || rows.length > 1) throw new BlogStorageError("記事データの整合性を確認できませんでした。", 502);
  return rows.length ? parsePublishedPost(rows[0]) : null;
}

/** CMS calls use the signed-in user's JWT. No service-role key is needed in Next.js. */
export async function callBlogRpc<T>(name: string, args: Record<string, unknown>, accessToken: string): Promise<T> {
  if (!accessToken) throw new BlogStorageError("ログインが必要です。", 401);
  if (!["save_blog_draft", "list_blog_drafts", "get_blog_draft", "request_blog_review", "create_blog_pairing_code", "get_blog_line_status", "review_my_notified_blog_draft"].includes(name)) {
    throw new BlogStorageError("許可されていない記事操作です。", 400);
  }
  return await storageRequest(`rpc/${name}`, { method: "POST", body: JSON.stringify(args) }, accessToken) as T;
}

export function listDrafts(accessToken: string): Promise<BlogDraft[]> { return callBlogRpc("list_blog_drafts", {}, accessToken); }
export function getDraft(id: string, accessToken: string): Promise<BlogDraft | null> { return callBlogRpc("get_blog_draft", { p_draft_id: id }, accessToken); }
export function saveDraft(input: BlogDraftInput, accessToken: string): Promise<BlogDraft> {
  return callBlogRpc("save_blog_draft", { p_input: input, p_expected_revision: input.expectedRevision ?? null }, accessToken);
}
