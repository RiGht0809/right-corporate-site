"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BlogStorageError } from "@/lib/blog";
import {
  clearBlogSession, readBlogSession, refreshBlogSession, signOutBlog,
  startGoogleBlogLogin, storeBlogSession,
} from "@/lib/blog/auth";
import {
  getInquiry, inquiryPageSize, listInquiries, methodLabels, type InquiryDetail, type InquirySummary,
} from "@/lib/contact-inbox";

import { GroupBindingPanel } from "./GroupBindingPanel";

const button = "inline-flex min-h-11 items-center justify-center rounded-sm border border-[#25242150] bg-white px-4 py-2 text-sm font-medium";
const dateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short",
});

type Result =
  | { kind: "loading" | "login" }
  | { kind: "error"; text: string }
  | { kind: "list"; items: InquirySummary[]; accessToken: string }
  | { kind: "detail"; item: InquiryDetail | null; accessToken: string };

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-1 border-t border-[#25242122] py-3 sm:grid-cols-[9rem_1fr] sm:gap-5">
    <dt className="text-sm font-medium text-[#625c52]">{label}</dt>
    <dd className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{children}</dd>
  </div>;
}

function Detail({ item }: { item: InquiryDetail }) {
  return <>
    <h2 className="mt-6 text-xl font-semibold">{item.name} 様</h2>
    <p className="my-2 break-all text-sm">{item.receipt}</p>
    <dl className="mt-5">
      <Field label="受付日時">{dateFormat.format(new Date(item.createdAt))}</Field>
      <Field label="ご相談の種類">{item.topic}</Field>
      <Field label="希望の連絡方法">{item.method ? methodLabels[item.method] : "連絡方法の入力待ち"}</Field>
      {item.phone && <Field label="電話番号"><a className="underline" href={`tel:${item.phone.normalize("NFKC").replace(/[^+\d]/g, "")}`}>{item.phone}</a></Field>}
      {item.email && <Field label="メールアドレス"><a className="underline" href={`mailto:${encodeURIComponent(item.email)}`}>{item.email}</a></Field>}
      <Field label="ご住所">{item.address || "指定なし"}</Field>
      <Field label="相談希望時間">{item.preferredTime || "指定なし"}</Field>
      <Field label="ご相談内容">{item.message}</Field>
    </dl>
    {item.method === "line" && <div className="mt-5 rounded-sm bg-[#f4f0e8] p-4 text-sm leading-relaxed">
      <p>RiGht（@443egfrd）のチャットで、お客様から届いた受付番号と照合して返信します。</p>
      <a className="mt-2 inline-block underline" href="https://manager.line.biz/" target="_blank" rel="noopener noreferrer">LINE公式アカウント管理画面を開く</a>
    </div>}
  </>;
}

export function StaffInbox({ receipt, offset }: { receipt: string | null; offset: number }) {
  const [result, setResult] = useState<Result>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState("");
  const generation = useRef(0);

  useEffect(() => {
    const run = ++generation.current;
    const current = () => generation.current === run;
    setResult({ kind: "loading" });
    async function load() {
      await Promise.resolve();
      if (!current()) return;
      let session = readBlogSession();
      if (!session) { setResult({ kind: "login" }); return; }
      try {
        if (session.expiresAt < Date.now() + 60_000) {
          try { session = await refreshBlogSession(session); }
          catch { if (current()) { clearBlogSession(); setResult({ kind: "login" }); } return; }
          if (!current()) return;
          storeBlogSession(session);
        }
        const data: Result = receipt
          ? { kind: "detail", item: await getInquiry(receipt, session.accessToken), accessToken: session.accessToken }
          : { kind: "list", items: await listInquiries(offset, session.accessToken), accessToken: session.accessToken };
        if (current()) setResult(data);
      } catch (e) {
        if (!current()) return;
        if (e instanceof BlogStorageError && e.status === 401) {
          clearBlogSession();
          setResult({ kind: "login" });
        } else {
          setResult({ kind: "error", text: e instanceof BlogStorageError && e.status === 403
            ? "このアカウントにはお問い合わせの閲覧権限がありません。"
            : "お問い合わせを取得できませんでした。通信状況を確認して再読み込みしてください。" });
        }
      }
    }
    void load();
    return () => { generation.current++; };
  }, [receipt, offset, version]);

  async function login() {
    setBusy(true); setLoginError("");
    try { await startGoogleBlogLogin({ page: "inquiries", receipt }); }
    catch { setBusy(false); setLoginError("ログインを開始できませんでした。ブラウザーで開き直してください。"); }
  }

  async function logout() {
    generation.current++;
    const previous = readBlogSession();
    clearBlogSession();
    setResult({ kind: "login" }); setBusy(true); setLoginError("");
    try { if (previous) await signOutBlog(previous); }
    catch { /* The local session is already cleared. */ }
    finally { setBusy(false); }
  }

  if (result.kind === "loading") return <p className="mt-6" role="status">読み込んでいます。</p>;
  if (result.kind === "login") return <section className="mt-6">
    <p>登録済みの担当者アカウントでログインしてください。</p>
    <button type="button" className={`mt-4 ${button}`} onClick={login} disabled={busy}>Googleでログイン</button>
    {loginError && <p role="alert" className="mt-4">{loginError}</p>}
  </section>;

  return <section className="mt-5">
    <nav className="mb-5 flex flex-wrap items-center gap-4 text-sm" aria-label="受付管理">
      {(receipt || offset > 0) && <a className="underline" href="/admin/inquiries">最新の受付一覧</a>}
      <button className="underline" type="button" onClick={() => setVersion(v => v + 1)}>再読み込み</button>
      <button className="underline" type="button" onClick={logout}>ログアウト</button>
    </nav>
    {result.kind === "error" && <p role="alert">{result.text}</p>}
    {result.kind === "detail" && (result.item
      ? <Detail item={result.item} />
      : <p>該当する受付はありません。受付番号を確認してください。</p>)}
    {result.kind === "list" && <>
      <form action="/admin/inquiries" method="get" className="my-6">
        <label htmlFor="inquiry-receipt" className="text-sm font-medium">受付番号で検索</label>
        <div className="mt-1 flex flex-wrap gap-2">
          <input id="inquiry-receipt" name="receipt" className="min-w-0 flex-1 rounded-sm border border-[#25242160] p-2" placeholder="RGT-…" required autoComplete="off"
            pattern="RGT-[a-fA-F0-9]{16}" title="RGT- に続く16桁の受付番号を入力してください。" maxLength={20} />
          <button className={button}>検索</button>
        </div>
      </form>
      {result.items.length === 0 && <p>{offset ? "このページに受付はありません。" : "まだ受付はありません。"}</p>}
      <ul>{result.items.map(item =>
        <li key={item.receipt} className="border-t border-[#25242122]">
          <a className="block py-4 hover:underline" href={`/admin/inquiries?receipt=${encodeURIComponent(item.receipt)}`}>
            <span className="block text-sm text-[#625c52]">{dateFormat.format(new Date(item.createdAt))} ・ {item.method ? `${methodLabels[item.method]}希望` : "連絡方法の入力待ち"}</span>
            <span className="my-1 block font-semibold">{item.topic}</span>
            <span className="text-sm">{item.receipt}</span>
          </a>
        </li>)}</ul>
      <nav className="mt-6 flex flex-wrap gap-4 text-sm underline" aria-label="ページ切り替え">
        {offset > 0 && <a href={`?offset=${Math.max(0, offset - inquiryPageSize)}`}>前の25件</a>}
        {result.items.length === inquiryPageSize && <a href={`?offset=${offset + inquiryPageSize}`}>次の25件</a>}
      </nav>
    </>}
    {(result.kind === "list" || result.kind === "detail") && <GroupBindingPanel accessToken={result.accessToken} />}
  </section>;
}
