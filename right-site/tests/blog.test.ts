import test from "node:test";
import assert from "node:assert/strict";
import { BlogStorageError, callBlogRpc, getPublishedPost, getPublishedPosts, isSafeBlogSourceUrl, parsePublishedPost, resolveBlogPublicConfig, saveDraft } from "../src/lib/blog";

const row = {
  id: "00000000-0000-4000-8000-000000000001", slug: "sample-column", title: "売却前の確認",
  excerpt: "準備すること。", category: "売却", content: "## 確認事項\n内容。",
  created_at: "2026-11-27T00:00:00Z", updated_at: "2026-11-27T00:00:00Z", published_at: "2026-11-27T01:00:00Z",
  sources: [{ title: "国土交通省", url: "https://www.mlit.go.jp/", checkedAt: "2026-11-27" }],
};

test("empty configuration is deliberately unavailable; partial or unsafe configuration throws", () => {
  assert.equal(resolveBlogPublicConfig("", ""), null);
  assert.throws(() => resolveBlogPublicConfig("https://project.supabase.co", ""), BlogStorageError);
  assert.throws(() => resolveBlogPublicConfig("http://project.supabase.co", "public"), BlogStorageError);
  assert.throws(() => resolveBlogPublicConfig("https://user:password@project.supabase.co", "public"), BlogStorageError);
  assert.deepEqual(resolveBlogPublicConfig("https://project.supabase.co/", "public"), { url: "https://project.supabase.co", key: "public" });
});

test("source navigation URLs reject executable schemes, credentials, private literals and unusual ports", () => {
  assert.equal(isSafeBlogSourceUrl("https://www.nta.go.jp/taxes/"), true);
  for (const value of ["javascript:alert(1)", "data:text/html,x", "http://www.mlit.go.jp/", "https://user:pw@www.mlit.go.jp/", "https://127.0.0.1/", "https://2130706433/", "https://[::1]/", "https://localhost/", "https://app.local/", "https://example.com:444/", "https://example.com/\n"]) {
    assert.equal(isSafeBlogSourceUrl(value), false, value);
  }
});

test("published rows are parsed without treating HTML as executable content; malformed sources fail", () => {
  assert.equal(parsePublishedPost(row).publishedAt, row.published_at);
  assert.equal(parsePublishedPost({ ...row, content: "<script>alert(1)</script>" }).content, "<script>alert(1)</script>");
  assert.throws(() => parsePublishedPost({ ...row, sources: [{ ...row.sources[0], url: "javascript:alert(1)" }] }), BlogStorageError);
  assert.throws(() => parsePublishedPost({ ...row, published_at: "unknown" }), BlogStorageError);
});

test("source records reject hidden extra fields and require exactly the three public string values", () => {
  assert.throws(() => parsePublishedPost({ ...row, sources: [{ ...row.sources[0], privateNotes: "never public" }] }), BlogStorageError);
  for (const key of ["title", "url", "checkedAt"]) {
    for (const value of [123, null, {}]) {
      assert.throws(() => parsePublishedPost({ ...row, sources: [{ ...row.sources[0], [key]: value }] }), BlogStorageError);
    }
  }
  assert.throws(() => parsePublishedPost({ ...row, sources: [{ title: "Source", url: "https://www.mlit.go.jp/", checked_at: "2026-11-27" }] }), BlogStorageError);
});

test("public reads use only the published snapshot view and propagate real storage failures", async () => {
  const originalFetch = globalThis.fetch;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test-project.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_test_only";
  try {
    const requests: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (input, init) => { requests.push({ url: String(input), init }); return Response.json([row]); }) as typeof fetch;
    assert.equal((await getPublishedPosts()).length, 1);
    assert.match(requests[0].url, /\/blog_published_posts\?/);
    assert.doesNotMatch(requests[0].url, /blog_drafts/);
    assert.equal(requests[0].init?.cache, "no-store");
    assert.equal(new Headers(requests[0].init?.headers).get("authorization"), null, "publishable keys are not Bearer JWTs");
    assert.equal((await getPublishedPost("sample-column"))?.slug, "sample-column");
    assert.equal(await getPublishedPost("a&select=private"), null);
    globalThis.fetch = (async () => Response.json({ code: "42P01" }, { status: 503 })) as typeof fetch;
    await assert.rejects(getPublishedPosts(), (error: unknown) => error instanceof BlogStorageError && error.status === 503);
    globalThis.fetch = (async () => { throw new Error("network failure"); }) as typeof fetch;
    await assert.rejects(getPublishedPosts(), (error: unknown) => error instanceof BlogStorageError && error.code === "blog_storage_unavailable");
  } finally {
    globalThis.fetch = originalFetch;
    if (url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    if (key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = key;
  }
});

test("CMS can save optimistic revisions but cannot call publication RPC through the browser facade", async () => {
  await assert.rejects(callBlogRpc("review_blog_draft", {}, "signed-in-jwt"), (error: unknown) => error instanceof BlogStorageError && error.status === 400);
  const originalFetch = globalThis.fetch;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test-project.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_test_only";
  try {
    let request: RequestInit | undefined;
    globalThis.fetch = (async (_, init) => { request = init; return Response.json({ code: "PT409" }, { status: 409 }); }) as typeof fetch;
    await assert.rejects(saveDraft({ id: row.id, slug: row.slug, title: row.title, excerpt: row.excerpt, category: "売却", content: row.content, sources: row.sources, expectedRevision: 2 }, "signed-in-jwt"),
      (error: unknown) => error instanceof BlogStorageError && error.status === 409 && error.code === "PT409");
    const body = JSON.parse(String(request?.body));
    assert.equal(body.p_expected_revision, 2);
    assert.equal(new Headers(request?.headers).get("authorization"), "Bearer signed-in-jwt");
  } finally {
    globalThis.fetch = originalFetch;
    if (url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    if (key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = key;
  }
});
