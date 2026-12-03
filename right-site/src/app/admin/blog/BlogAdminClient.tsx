"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { BlogArticleBody } from "@/components/blog/BlogArticleBody";
import {
  BLOG_CATEGORIES, BlogStorageError, callBlogRpc, getBlogPublicConfig,
  getDraft, isSafeBlogSourceUrl, listDrafts, saveDraft,
  type BlogCategory, type BlogDraft, type BlogDraftInput,
} from "@/lib/blog";
import {
  BlogAuthError, clearBlogSession, readBlogSession, refreshBlogSession,
  signInBlog, signOutBlog, startGoogleBlogLogin, storeBlogSession, type BlogAuthSession,
} from "@/lib/blog/auth";
import type { BlogReviewTarget } from "@/lib/blog/types";
import { BlogNotifiedReview } from "./BlogNotifiedReview";

type EditableSource = { title: string; url: string; checkedAt: string; originalCheckedAt?: string };
type DraftForm = { title: string; slug: string; excerpt: string; category: BlogCategory; content: string; sources: EditableSource[] };
type LineStatus = { paired: boolean; pairedAt: string | null; ownerUserIdMasked: string | null };
type PairingCode = { registrationCode: string; expiresAt: string };
const inputClass = "mt-2 block w-full rounded-sm border border-[#25242130] bg-white px-3 py-2.5 text-sm text-[#252421] placeholder:text-[#989188] disabled:bg-[#F1EEE7]";
const buttonClass = "inline-flex min-h-11 items-center justify-center rounded-sm bg-[#765F43] px-5 py-2.5 text-sm text-white transition hover:bg-[#5F4B35] disabled:cursor-not-allowed disabled:opacity-45";
const secondaryClass = "inline-flex min-h-11 items-center justify-center rounded-sm border border-[#25242130] bg-white px-4 py-2.5 text-sm text-[#4F4B45] hover:border-[#765F43] disabled:cursor-not-allowed disabled:opacity-45";

function emptyForm(): DraftForm {
  return { title: "", slug: "", excerpt: "", category: BLOG_CATEGORIES[0], content: "", sources: [] };
}

function dateLabel(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value));
}

function inputDate(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)?.value ?? "").join("-");
}

function draftForm(draft: BlogDraft): DraftForm {
  return {
    title: draft.title, slug: draft.slug, excerpt: draft.excerpt,
    category: BLOG_CATEGORIES.find((category) => category === draft.category) ?? BLOG_CATEGORIES[0],
    content: draft.content,
    sources: draft.sources.map((source) => ({ ...source, originalCheckedAt: source.checkedAt, checkedAt: inputDate(source.checkedAt) })),
  };
}

function statusLabel(draft: BlogDraft) {
  if (draft.status === "published") return "公開済み";
  if (draft.status === "rejected") return "差戻し";
  return draft.notifiedRevision === draft.revision && draft.notifiedContentHash === draft.contentHash && draft.notifiedAt
    ? "LINE確認待ち" : "下書き";
}

function messageFor(error: unknown): string {
  if (error instanceof BlogAuthError) return error.message;
  if (error instanceof BlogStorageError) {
    if (error.status === 401) return "ログイン期限が切れました。もう一度ログインしてください。";
    if (error.status === 403 || error.code === "42501") return "このアカウントにはブログ管理権限がありません。管理者に確認してください。";
    if (["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? "")) return "ブログ管理に必要な機能の設定が完了していません。設定担当者に確認してください。";
    if (error.code === "23505") return "この記事URLはすでに使われています。別の記事URLに変更してください。";
    if (error.code === "40001" || error.code === "blog_revision_conflict" || error.status === 409) {
      return "別の操作で記事が更新されています。入力内容は保持しています。最新版を読み直してから編集してください。";
    }
    if (error.status >= 500) return "保存先に接続できないか、必要な設定が完了していません。時間をおいて再度お試しください。";
    return "操作を完了できませんでした。入力内容・LINE連携状態を確認し、再度お試しください。";
  }
  return "操作を完了できませんでした。通信状況を確認し、再度お試しください。";
}

function isConflict(error: unknown) {
  return error instanceof BlogStorageError
    && (error.status === 409 || error.code === "40001" || error.code === "blog_revision_conflict");
}

export function BlogAdminClient({ reviewTarget }: { reviewTarget: BlogReviewTarget | null }) {
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [configError, setConfigError] = useState("");
  const [session, setSession] = useState<BlogAuthSession | null>(null);
  const sessionRef = useRef<BlogAuthSession | null>(null);
  const refreshRef = useRef<Promise<BlogAuthSession> | null>(null);
  const authVersionRef = useRef(0);
  const previousUserRef = useRef<string | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drafts, setDrafts] = useState<BlogDraft[]>([]);
  const [filter, setFilter] = useState("all");
  const [current, setCurrent] = useState<BlogDraft | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<DraftForm>(emptyForm);
  const [baseline, setBaseline] = useState(() => JSON.stringify(emptyForm()));
  const [preview, setPreview] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [lineStatus, setLineStatus] = useState<LineStatus | null>(null);
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const dirty = editing && JSON.stringify(form) !== baseline;

  function keepSession(value: BlogAuthSession) {
    sessionRef.current = value; previousUserRef.current = value.user.id; setSession(value);
    if (!storeBlogSession(value)) setNotice("このブラウザーではログインの一時保存ができません。画面を閉じると再ログインが必要です。");
  }

  function resetEditor() {
    const blank = emptyForm(); setCurrent(null); setForm(blank); setBaseline(JSON.stringify(blank));
    setEditing(false); setConflict(false); setPreview(false);
  }

  function clearAuthentication(preserveInput = true) {
    authVersionRef.current += 1; refreshRef.current = null;
    clearBlogSession(); sessionRef.current = null; setSession(null); setAuthorized(false);
    setDrafts([]); setLineStatus(null); setPairing(null);
    if (!preserveInput) resetEditor();
  }

  async function validSession(forceRefresh = false): Promise<BlogAuthSession> {
    const value = sessionRef.current;
    if (!value) throw new BlogAuthError("ログインしてください。");
    if (!forceRefresh && value.expiresAt > Date.now() + 60_000) return value;
    if (!refreshRef.current) {
      const version = authVersionRef.current;
      const task: Promise<BlogAuthSession> = refreshBlogSession(value)
        .then((next) => {
          if (version !== authVersionRef.current) throw new BlogAuthError("ログアウトしました。必要な場合は再度ログインしてください。");
          keepSession(next); return next;
        })
        .catch((failure: unknown) => { if (version === authVersionRef.current) clearAuthentication(); throw failure; })
        .finally(() => { if (refreshRef.current === task) refreshRef.current = null; });
      refreshRef.current = task;
    }
    return refreshRef.current;
  }

  async function authenticated<T>(operation: (token: string) => Promise<T>): Promise<T> {
    const version = authVersionRef.current;
    const value = await validSession();
    const currentResult = (result: T) => {
      if (version !== authVersionRef.current || sessionRef.current?.user.id !== value.user.id) throw new BlogAuthError("ログアウトしました。必要な場合は再度ログインしてください。");
      return result;
    };
    try { return currentResult(await operation(value.accessToken)); }
    catch (failure) {
      if (version !== authVersionRef.current) throw failure;
      if (!(failure instanceof BlogStorageError) || failure.status !== 401) throw failure;
      const refreshed = await validSession(true);
      try { return currentResult(await operation(refreshed.accessToken)); }
      catch (retryFailure) {
        if (retryFailure instanceof BlogStorageError && retryFailure.status === 401) clearAuthentication();
        throw retryFailure;
      }
    }
  }

  async function refreshLineStatus() {
    const value = await authenticated((token) => callBlogRpc<LineStatus>("get_blog_line_status", {}, token));
    setLineStatus(value);
    if (value.paired) setPairing(null);
    return value;
  }

  async function loadList() {
    setLoading(true);
    try {
      if (reviewTarget) {
        const draft = await authenticated((token) => getDraft(reviewTarget.draftId, token));
        setCurrent(draft);
        setAuthorized(true);
        return;
      }
      const rows = await authenticated(listDrafts);
      if (!Array.isArray(rows)) throw new Error("Invalid response");
      setDrafts(rows); setAuthorized(true);
      try { await refreshLineStatus(); } catch (failure) { setLineStatus(null); setError(`LINE連携状態を確認できませんでした。${messageFor(failure)}`); }
    } finally { setLoading(false); }
  }

  useEffect(() => {
    try {
      const config = getBlogPublicConfig();
      setConfigured(Boolean(config));
      if (!config) setConfigError("ブログ管理の接続設定がまだ完了していません。設定完了後にログインできます。");
      if (config) {
        const stored = readBlogSession();
        if (stored) {
          keepSession(stored);
          void loadList().catch((failure: unknown) => setError(messageFor(failure)));
        }
      }
    } catch (failure) { setConfigError(messageFor(failure)); }
    setReady(true);
    // Restore once. All subsequent requests read the current session from sessionRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function acceptDraft(value: BlogDraft) {
    const next = draftForm(value); setCurrent(value); setForm(next); setBaseline(JSON.stringify(next));
    setEditing(true); setPreview(false); setConflict(false);
    setDrafts((rows) => [value, ...rows.filter((row) => row.id !== value.id)].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));
  }

  function mayLeaveEditor() {
    return !dirty || window.confirm("保存していない変更があります。変更を破棄して移動しますか？");
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy("login"); setError(""); setNotice("");
    authVersionRef.current += 1; refreshRef.current = null;
    try {
      const value = await signInBlog(email, password);
      if (previousUserRef.current && previousUserRef.current !== value.user.id) resetEditor();
      keepSession(value); setPassword(""); await loadList();
    } catch (failure) { setError(messageFor(failure)); }
    finally { setPassword(""); setBusy(""); }
  }

  async function logout() {
    if (!mayLeaveEditor()) return;
    setBusy("logout"); setError("");
    const previousSession = sessionRef.current;
    clearAuthentication(false);
    try { if (previousSession) await signOutBlog(previousSession); }
    catch { /* Local session is still removed, including when the server is offline. */ }
    finally { setPassword(""); setBusy(""); setNotice("ログアウトしました。"); }
  }

  async function loginWithGoogle() {
    setBusy("google"); setError(""); setNotice("");
    try { await startGoogleBlogLogin(reviewTarget); }
    catch { setError("Googleログインを開始できませんでした。SafariまたはChromeで確認リンクを開き直してください。"); setBusy(""); }
  }

  async function openDraft(id: string, discard = false) {
    if (!discard && !mayLeaveEditor()) return;
    if (discard && dirty && !window.confirm("入力中の変更を破棄し、保存先の最新版を読み直しますか？")) return;
    setBusy("open"); setError(""); setNotice("");
    try {
      const value = await authenticated((token) => getDraft(id, token));
      if (!value) { setError("この記事を取得できませんでした。一覧を更新してください。"); return; }
      acceptDraft(value);
    } catch (failure) { setError(messageFor(failure)); }
    finally { setBusy(""); }
  }

  function validateForm(): string | null {
    if (!form.title.trim()) return "記事タイトルを入力してください。";
    if (form.title.trim().length > 160) return "記事タイトルは160文字以内にしてください。";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug) || form.slug.length > 160) return "記事URLは半角小文字の英数字とハイフンで、160文字以内にしてください。";
    if (!form.excerpt.trim()) return "記事の紹介文を入力してください。";
    if (form.excerpt.trim().length > 600) return "記事の紹介文は600文字以内にしてください。";
    if (!form.content.trim()) return "本文を入力してください。";
    if (form.content.trim().length > 20_000) return "本文は20,000文字以内にしてください。";
    if (form.sources.length > 10) return "出典は10件以内にしてください。";
    for (let index = 0; index < form.sources.length; index += 1) {
      const source = form.sources[index];
      if (!source.title.trim()) return `出典${index + 1}の資料名を入力してください。`;
      if (!isSafeBlogSourceUrl(source.url.trim())) return `出典${index + 1}のURLを確認してください。公開されたHTTPSの資料URLを入力してください。`;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(source.checkedAt) || !Number.isFinite(Date.parse(source.checkedAt))) return `出典${index + 1}の確認日を入力してください。`;
    }
    return null;
  }

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault(); const invalid = validateForm();
    if (invalid) { setError(invalid); setPreview(false); return; }
    setBusy("save"); setError(""); setNotice("");
    const input: BlogDraftInput = {
      ...(current ? { id: current.id, expectedRevision: current.revision } : {}),
      title: form.title.trim(), slug: form.slug, excerpt: form.excerpt.trim(), category: form.category,
      content: form.content.trim(),
      sources: form.sources.map((source) => ({
        title: source.title.trim(), url: source.url.trim(),
        checkedAt: source.originalCheckedAt && inputDate(source.originalCheckedAt) === source.checkedAt
          ? source.originalCheckedAt : `${source.checkedAt}T00:00:00+09:00`,
      })),
    };
    try {
      const value = await authenticated((token) => saveDraft(input, token));
      acceptDraft(value); setNotice("下書きを保存しました。この内容はまだ公開されません。確認できたらLINEへ確認依頼を送ってください。");
    } catch (failure) { if (isConflict(failure)) setConflict(true); setError(messageFor(failure)); }
    finally { setBusy(""); }
  }

  async function requestReview() {
    if (!current || dirty || conflict || !lineStatus?.paired) return;
    setBusy("review"); setError(""); setNotice("");
    try {
      const value = await authenticated((token) => callBlogRpc<BlogDraft>("request_blog_review", { p_draft_id: current.id, p_expected_revision: current.revision }, token));
      acceptDraft(value); setNotice("LINEへの確認依頼を受け付けました。届いた案内から、内容を確認して承認・修正依頼を行ってください。");
    } catch (failure) { if (isConflict(failure)) setConflict(true); setError(messageFor(failure)); }
    finally { setBusy(""); }
  }

  async function createPairingCode() {
    setBusy("pairing"); setError(""); setNotice("");
    try {
      const value = await authenticated((token) => callBlogRpc<PairingCode>("create_blog_pairing_code", {}, token));
      setPairing(value); setNotice("LINEのトークに登録コードを送信してください。送信後に連携状態を確認します。");
    } catch (failure) { setError(messageFor(failure)); }
    finally { setBusy(""); }
  }

  async function checkLine() {
    setBusy("line-status"); setError("");
    try { const value = await refreshLineStatus(); setNotice(value.paired ? "LINE連携を確認しました。" : "LINEはまだ連携されていません。登録コードをLINEで送信してください。"); }
    catch (failure) { setError(messageFor(failure)); }
    finally { setBusy(""); }
  }

  function updateSource(index: number, key: keyof EditableSource, value: string) {
    setForm((previous) => ({ ...previous, sources: previous.sources.map((source, sourceIndex) => sourceIndex === index ? { ...source, [key]: value } : source) }));
  }

  async function copyCurrentEdits() {
    try { await navigator.clipboard.writeText(JSON.stringify(form, null, 2)); setNotice("編集中の内容をコピーしました。必要な場所に控えてから最新版を読み直してください。"); }
    catch { setError("コピーできませんでした。各入力欄から、変更内容を控えてください。"); }
  }

  const filteredDrafts = drafts.filter((draft) => filter === "all" || (filter === "pending" ? draft.status === "pending_review" : draft.status === filter));
  const reviewAlreadySent = Boolean(current?.notifiedAt && current.notifiedRevision === current.revision && current.notifiedContentHash === current.contentHash);

  if (!ready) return <p role="status" className="mt-10 text-sm text-[#68645D]">接続設定を確認しています。</p>;

  return (
    <div className="mt-8 text-[#252421]">
      {error && <p role="alert" className="mb-5 border-l-2 border-[#AD4840] bg-[#FBF2F0] px-4 py-3 text-sm leading-[1.8] text-[#8B362F]">{error}</p>}
      {notice && <p role="status" className="mb-5 border-l-2 border-[#A68A64] bg-[#F1EEE7] px-4 py-3 text-sm leading-[1.8] text-[#4F4B45]">{notice}</p>}

      {!configured ? (
        <div className="max-w-2xl border-y border-[#25242120] py-8"><h2 className="font-display text-lg">接続設定が必要です</h2><p className="mt-4 text-sm leading-[1.9] text-[#68645D]">{configError}</p></div>
      ) : !session ? (
        <form onSubmit={login} className="max-w-md border-t border-[#25242120] pt-7">
          <h2 className="font-display text-lg">管理画面へログイン</h2>
          <p className="mt-3 text-sm leading-[1.9] text-[#68645D]">ブログ管理に登録したGoogleアカウントを選んでください。</p>
          <button type="button" disabled={Boolean(busy)} className={`${buttonClass} mt-5`} onClick={() => void loginWithGoogle()}>
            {busy === "google" ? "Googleへ移動しています…" : "Googleでログイン"}
          </button>
          <p className="mt-3 text-xs leading-[1.8] text-[#68645D]">LINE内でGoogleログインが開けない場合は、確認リンクをSafariまたはChromeで開いてください。</p>
          <p className="mt-7 border-t border-[#25242120] pt-5 text-sm text-[#68645D]">メールアドレスとパスワードでもログインできます。</p>
          <label className="mt-6 block text-sm" htmlFor="blog-email">メールアドレス<input id="blog-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} disabled={Boolean(busy)} /></label>
          <label className="mt-5 block text-sm" htmlFor="blog-password">パスワード<input id="blog-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} disabled={Boolean(busy)} /></label>
          <button type="submit" disabled={Boolean(busy)} className={`${buttonClass} mt-7`}>{busy === "login" ? "ログインしています…" : "ログイン"}</button>
          <p className="mt-4 text-xs leading-[1.8] text-[#68645D]">ブログ管理を許可されたアカウントのみ利用できます。</p>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 border-y border-[#25242120] py-4">
            <p className="break-all text-xs text-[#68645D]">{session.user.email}</p>
            <button type="button" onClick={() => void logout()} disabled={Boolean(busy)} className={secondaryClass}>ログアウト</button>
          </div>

          {loading && <p role="status" className="mt-6 text-sm text-[#68645D]">記事を読み込んでいます。</p>}

          {!loading && !authorized && (
            <div className="py-8"><p className="text-sm leading-[1.9] text-[#68645D]">{reviewTarget ? "原稿" : "記事一覧"}を表示できませんでした。管理権限と接続状態を確認してください。</p><button type="button" disabled={Boolean(busy)} className={`${secondaryClass} mt-4`} onClick={() => { setError(""); void loadList().catch((failure: unknown) => setError(messageFor(failure))); }}>再読み込み</button></div>
          )}

          {authorized && reviewTarget && (
            <BlogNotifiedReview draft={current} target={reviewTarget} runAuthenticated={authenticated}
              reload={() => {
                setError("");
                void loadList().catch((failure: unknown) => setError(messageFor(failure)));
              }}
              busy={busy} setBusy={setBusy} />
          )}

          {authorized && !reviewTarget && (
            <>
              <section aria-labelledby="line-connection-title" className="border-b border-[#25242120] py-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div><h2 id="line-connection-title" className="text-sm font-semibold">LINEでの公開確認</h2><p className="mt-2 text-xs leading-[1.8] text-[#68645D]">{lineStatus?.paired ? `連携済み${lineStatus.ownerUserIdMasked ? `（${lineStatus.ownerUserIdMasked}）` : ""}` : lineStatus ? "未連携です。登録後に記事の確認依頼を送れます。" : "連携状態を確認できていません。"}</p></div>
                  <div className="flex flex-wrap gap-2">
                    {!lineStatus?.paired && <button type="button" disabled={Boolean(busy)} onClick={() => void createPairingCode()} className={secondaryClass}>登録コードを発行</button>}
                    <button type="button" disabled={Boolean(busy)} onClick={() => void checkLine()} className={secondaryClass}>連携状態を確認</button>
                  </div>
                </div>
                {pairing && <div className="mt-5 max-w-xl text-sm leading-[1.9]"><p>連携するLINE公式アカウントのトークに、次の1行を送信してください。</p><p className="mt-3 select-all rounded-sm border border-[#25242120] bg-white px-4 py-3 font-mono tracking-wider">登録 {pairing.registrationCode}</p><p className="mt-2 text-xs text-[#68645D]">有効期限：{dateLabel(pairing.expiresAt)}（日本時間）。登録コードは第三者に共有しないでください。</p></div>}
              </section>

              <div className="mt-8 grid gap-10 lg:grid-cols-[260px_minmax(0,1fr)]">
                <aside aria-label="記事一覧">
                  <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">記事一覧</h2><button type="button" disabled={Boolean(busy)} className={secondaryClass} onClick={() => { if (!mayLeaveEditor()) return; resetEditor(); setEditing(true); setError(""); setNotice(""); }}>新規作成</button></div>
                  <label htmlFor="draft-filter" className="mt-5 block text-xs text-[#68645D]">表示する状態<select id="draft-filter" value={filter} onChange={(event) => setFilter(event.target.value)} className={inputClass}><option value="all">すべて</option><option value="pending">下書き・LINE確認待ち</option><option value="rejected">差戻し</option><option value="published">公開済み</option></select></label>
                  <button type="button" disabled={Boolean(busy) || loading} onClick={() => { setError(""); void loadList().catch((failure: unknown) => setError(messageFor(failure))); }} className="mt-3 min-h-11 text-xs text-[#765F43] underline underline-offset-4">一覧を更新</button>
                  {filteredDrafts.length ? <ul className="mt-3 divide-y divide-[#25242114] border-y border-[#25242114]">{filteredDrafts.map((draft) => <li key={draft.id}><button type="button" disabled={Boolean(busy)} aria-current={current?.id === draft.id ? "true" : undefined} onClick={() => void openDraft(draft.id)} className={`w-full px-3 py-5 text-left ${current?.id === draft.id ? "bg-[#F1EEE7]" : "hover:bg-[#F9F8F6]"}`}><span className="block text-xs text-[#765F43]">{statusLabel(draft)}<span className="ml-3 text-[#68645D]">第{draft.revision}版</span></span><span className="mt-2 block break-words text-sm leading-[1.8]">{draft.title}</span><span className="mt-2 block text-[11px] text-[#68645D]">更新 {dateLabel(draft.updatedAt)}</span></button></li>)}</ul> : <p className="py-8 text-sm leading-[1.9] text-[#68645D]">該当する記事はありません。「新規作成」から下書きを作れます。</p>}
                </aside>

                <div className="min-w-0">
                  {!editing ? <div className="border-t border-[#25242120] py-10"><h2 className="font-display text-lg">確認する記事を選んでください</h2><p className="mt-4 text-sm leading-[1.9] text-[#68645D]">日々作成された下書きの確認や、手動での記事作成を行えます。</p></div> : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-lg">{current ? "記事を編集" : "新しい下書き"}</h2><span className="text-xs text-[#765F43]">{dirty ? "未保存の変更があります" : current ? `${statusLabel(current)}・第${current.revision}版` : "未保存"}</span></div>
                      {current?.reviewFeedback && <div className="mt-5 border-l-2 border-[#A68A64] pl-4"><h3 className="text-sm font-semibold">LINEからの修正依頼</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-[1.9] text-[#68645D]">{current.reviewFeedback}</p></div>}
                      {current?.publishedAt && <p className="mt-4 text-xs leading-[1.9] text-[#68645D]">公開中の記事があります。編集した下書きは、LINEで承認するまで公開内容に反映されません。</p>}
                      {conflict && current && <div className="mt-5 flex flex-wrap gap-2"><button type="button" className={secondaryClass} onClick={() => void copyCurrentEdits()}>編集内容をコピー</button><button type="button" disabled={Boolean(busy)} className={secondaryClass} onClick={() => void openDraft(current.id, true)}>最新版を読み直す</button></div>}
                      <div className="mt-6 flex gap-2 border-b border-[#25242120] pb-3"><button type="button" aria-pressed={!preview} onClick={() => setPreview(false)} className={preview ? secondaryClass : buttonClass}>編集</button><button type="button" aria-pressed={preview} onClick={() => setPreview(true)} className={preview ? buttonClass : secondaryClass}>表示確認</button></div>

                      {preview ? <article className="bg-white py-8"><p className="text-xs text-[#765F43]">{form.category}</p><h3 className="mt-4 break-words font-display text-2xl leading-[1.7]">{form.title || "記事タイトル"}</h3><p className="mt-5 break-words text-sm leading-[1.9] text-[#68645D]">{form.excerpt}</p><div className="mt-9 border-t border-[#25242114] pt-8">{form.content ? <BlogArticleBody content={form.content} /> : <p className="text-sm text-[#68645D]">本文を入力すると表示を確認できます。</p>}</div>{form.sources.length > 0 && <section className="mt-10 border-t border-[#25242114] pt-6"><h4 className="text-sm font-semibold">参考資料・出典</h4><ul className="mt-3 space-y-4 text-xs leading-[1.9] text-[#68645D]">{form.sources.map((source, index) => <li key={index} className="break-words">{source.title || "資料名未入力"}<br />{isSafeBlogSourceUrl(source.url) ? <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-[#765F43] underline underline-offset-4">{source.url}<span className="sr-only">（別のタブで開きます）</span></a> : source.url}<br />確認日：{source.checkedAt || "未入力"}</li>)}</ul></section>}</article> : (
                        <form id="blog-edit-form" onSubmit={save}>
                          <fieldset disabled={Boolean(busy)} className="space-y-6 py-7">
                            <label className="block text-sm" htmlFor="draft-title">記事タイトル<input id="draft-title" required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className={inputClass} /></label>
                            <label className="block text-sm" htmlFor="draft-slug">記事URL<input id="draft-slug" required readOnly={Boolean(current?.publishedAt)} value={form.slug} maxLength={160} onChange={(event) => setForm({ ...form, slug: event.target.value })} spellCheck={false} autoCapitalize="none" className={inputClass} aria-describedby="draft-slug-help" /><span id="draft-slug-help" className="mt-2 block break-all text-xs leading-[1.8] text-[#68645D]">{current?.publishedAt ? "公開済み記事のURLは変更できません。" : "半角小文字の英数字とハイフン。"}公開URL：/blog/{form.slug || "記事URL"}</span></label>
                            <label className="block text-sm" htmlFor="draft-category">カテゴリ<select id="draft-category" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value as BlogCategory })} className={inputClass}>{BLOG_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
                            <label className="block text-sm" htmlFor="draft-excerpt">記事の紹介文<textarea id="draft-excerpt" required rows={3} maxLength={600} value={form.excerpt} onChange={(event) => setForm({ ...form, excerpt: event.target.value })} className={inputClass} /></label>
                            <label className="block text-sm" htmlFor="draft-content">本文<textarea id="draft-content" required rows={18} maxLength={20_000} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} className={`${inputClass} leading-[1.9]`} aria-describedby="draft-content-help" /><span id="draft-content-help" className="mt-2 block text-xs leading-[1.8] text-[#68645D]">「## 見出し」「- 箇条書き」「**強調**」「[資料名](URL)」が使えます。「表示確認」で読みやすさを確認してください。本文は20,000文字以内です。</span></label>
                            <section aria-labelledby="draft-sources-title"><div className="flex flex-wrap items-center justify-between gap-3"><h3 id="draft-sources-title" className="text-sm font-semibold">参考資料・出典</h3><button type="button" disabled={form.sources.length >= 10} className={secondaryClass} onClick={() => setForm({ ...form, sources: [...form.sources, { title: "", url: "", checkedAt: "" }] })}>出典を追加（10件まで）</button></div><p className="mt-2 text-xs leading-[1.8] text-[#68645D]">制度・税金・金額などの根拠となる資料と、実際に確認した日を記録します。</p><div className="mt-4 space-y-5">{form.sources.map((source, index) => <div key={index} className="border-t border-[#25242114] pt-4"><div className="flex items-center justify-between"><p className="text-xs text-[#68645D]">出典 {index + 1}</p><button type="button" className="min-h-11 px-3 text-xs text-[#8B362F] underline underline-offset-4" onClick={() => setForm({ ...form, sources: form.sources.filter((_, sourceIndex) => sourceIndex !== index) })}>この出典を削除</button></div><label className="block text-xs" htmlFor={`source-title-${index}`}>資料名<input id={`source-title-${index}`} required value={source.title} onChange={(event) => updateSource(index, "title", event.target.value)} className={inputClass} /></label><label className="mt-3 block text-xs" htmlFor={`source-url-${index}`}>資料URL<input id={`source-url-${index}`} type="url" required value={source.url} onChange={(event) => updateSource(index, "url", event.target.value)} className={inputClass} /></label><label className="mt-3 block max-w-xs text-xs" htmlFor={`source-date-${index}`}>確認日<input id={`source-date-${index}`} type="date" required value={source.checkedAt} onChange={(event) => updateSource(index, "checkedAt", event.target.value)} className={inputClass} /></label></div>)}</div></section>
                          </fieldset>
                        </form>
                      )}

                      <div className="mt-7 border-t border-[#25242120] pt-6">
                        <div className="flex flex-wrap gap-3">
                          <button type="button" onClick={() => void save()} disabled={Boolean(busy) || conflict || (!dirty && Boolean(current))} className={buttonClass}>{busy === "save" ? "保存しています…" : "下書きを保存"}</button>
                          <button type="button" onClick={() => void requestReview()} disabled={Boolean(busy) || !current || dirty || conflict || !lineStatus?.paired || current.status === "published" || reviewAlreadySent} className={secondaryClass}>{busy === "review" ? "依頼しています…" : reviewAlreadySent ? "この版は確認依頼済み" : "LINEへ確認依頼"}</button>
                          {current?.publishedAt && <Link href={`/blog/${encodeURIComponent(current.slug)}`} target="_blank" rel="noopener noreferrer" className={secondaryClass}>公開中の内容を見る<span className="sr-only">（別のタブで開きます）</span></Link>}
                        </div>
                        <p className="mt-4 text-xs leading-[1.9] text-[#68645D]">{dirty ? "確認依頼の前に、変更した下書きを保存してください。" : !lineStatus?.paired ? "LINE連携を完了すると、保存した下書きの確認依頼を送れます。" : "保存した同じ版をLINEへ送ります。公開はLINEでの承認後に行われます。"}</p>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
