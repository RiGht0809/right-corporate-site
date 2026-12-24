"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BlogStorageError } from "@/lib/blog";
import {
  decideContactReply, getContactReply, type ContactReply, type InquiryDetail, type ReplyDecision,
} from "@/lib/contact-inbox";

const button = "min-h-11 rounded-sm border border-[#25242150] bg-white px-4 py-2 text-sm disabled:opacity-50";
const primary = "min-h-11 rounded-sm bg-[#225247] px-4 py-2 font-semibold text-white disabled:opacity-50";
const statusText = {
  waiting: "返信案の準備と、お客様のLINEの照合を待っています。",
  review: "返信案を確認してください。",
  queued: "承認済みです。送信を待っています。",
  sending: "お客様のLINEに送信しています。",
  accepted: "LINEが送信を受け付けました。お客様の既読状況はトークでご確認ください。",
  failed: "送信できませんでした。トークと受付番号を確認してください。",
  dismissed: "今回は返信を見送りました。",
  expired: "承認期限が過ぎました。この案は送信できません。",
  uncertain: "送信結果を確認できません。二重送信を防ぐため、先にトークの履歴を確認してください。",
};

function warning(body: string) {
  if (!body.trim() || Array.from(body).length > 800) return "本文は1〜800文字で入力してください。";
  const normalized = body.normalize("NFKC");
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(normalized)
      || /@|:\/\/|www\.|[a-z0-9-]+\.[a-z]{2,}\b|(?:[0-9][\s()‐‑‒–—−ー-]*){7}/i.test(normalized)) {
    return "URL、電話番号、メールアドレス、特殊な制御文字は使えません。";
  }
  return "";
}

function failureMessage(e: unknown, decision: boolean) {
  const code = e instanceof BlogStorageError ? e.status : 0;
  if (code === 401) return "ログイン期限が切れました。ページを再読み込みしてください。";
  if (code === 403) return "返信案を確認・承認できるのは登録された本人のみです。";
  if (code === 409 || code === 410) return "版や受付状況が変わりました。最新の状態を確認してください。";
  if (code === 400) return "返信案の内容をご確認ください。個人情報や連絡先は記載できません。";
  return decision ? "操作結果を確認できません。再操作の前に最新の状態を確認してください。" : "返信案を読み込めませんでした。";
}

export function ReplyReview({ item, accessToken }: { item: InquiryDetail; accessToken: string }) {
  const [reply, setReply] = useState<ContactReply | null>();
  const [draft, setDraft] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidEdit, setInvalidEdit] = useState("");
  const [now, setNow] = useState(Date.now);
  const modal = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const lock = useRef(false);
  const polls = useRef(0);

  const refresh = useCallback(async () => {
    if (lock.current) return;
    const current = ++generation.current;
    setBusy(true);
    try {
      const next = await getContactReply(item.receipt, accessToken);
      if (generation.current !== current) return;
      setChecked(false);
      setReply(next);
      setDraft(next?.body || "");
      setError("");
      setInvalidEdit("");
      setNow(Date.now());
    } catch (e) {
      if (generation.current === current) setError(failureMessage(e, false));
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }, [item.receipt, accessToken]);

  useEffect(() => {
    void refresh();
    return () => { generation.current++; };
  }, [refresh]);

  // Only poll read-only states. Never retry a decision after a network failure.
  const polling = reply && (["waiting", "queued", "sending"].includes(reply.status) ||
    (reply.status === "review" && !reply.test && !reply.notified));
  useEffect(() => {
    if (!polling || busy || error || polls.current >= 8) return;
    const timer = window.setTimeout(() => { polls.current++; void refresh(); }, 5000);
    return () => window.clearTimeout(timer);
  }, [polling, busy, error, refresh]);

  const deadline = reply?.expiresAt ? Date.parse(reply.expiresAt) : 0;
  useEffect(() => {
    if (!deadline || deadline <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(86_400_000, Math.max(0, deadline - Date.now()) + 1));
    return () => window.clearTimeout(timer);
  }, [deadline, now]);

  const underReview = reply?.status === "review" && deadline > now;
  const canEdit = underReview && !reply.test && reply.linked && reply.notified && !error;
  const changed = draft !== reply?.body;
  const validation = warning(draft) || invalidEdit;
  const canApprove = canEdit && (!reply.manual || checked) && !changed && !validation && !busy && !error;

  async function decide(action: ReplyDecision) {
    if (!reply || !reply.notified || busy || error || lock.current || !underReview || item.method !== "line") return;
    if (deadline <= Date.now()) { setNow(Date.now()); modal.current?.close(); return; }
    if (action === "approve" && (!canApprove || !modal.current?.open)) return;
    if (action === "save" && (!canEdit || !changed || validation || draft.trim() === reply.body)) return;
    if (action === "dismiss" && !window.confirm("この返信案を見送りますか？ お客様への送信はありません。")) return;
    lock.current = true;
    const current = ++generation.current;
    setBusy(true);
    try {
      const next = await decideContactReply(reply, action, draft, accessToken);
      if (generation.current !== current) return;
      modal.current?.close();
      setChecked(false);
      setReply(next);
      setDraft(next.body);
      polls.current = 0;
      setNow(Date.now());
    } catch (e) {
      if (generation.current !== current) return;
      if (action === "save" && e instanceof BlogStorageError && e.status === 400) setInvalidEdit(failureMessage(e, true));
      else setError(failureMessage(e, true));
    } finally {
      lock.current = false;
      if (generation.current === current) setBusy(false);
    }
  }

  if (reply === null && !error) return <p className="mt-5 text-sm">
    返信案のない受付です。公式LINEのトークで受付番号を照合してからご対応ください。
    <a className="ml-2 underline" href="https://manager.line.biz/" target="_blank" rel="noopener noreferrer">公式LINEを開く</a>
  </p>;

  const expired = reply?.status === "review" && !underReview;
  return <section className="mt-6 rounded-md border border-[#22524740] bg-[#f7f8f4] p-4 sm:p-6" aria-labelledby="reply-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="reply-title" className="text-lg font-semibold">LINE返信案{reply && <span className="ml-3 text-sm">第{reply.version}版</span>}</h2>
      <button type="button" className="min-h-11 text-sm underline" disabled={busy} onClick={() => {
        if (changed && reply && !window.confirm("未保存の編集内容を破棄し、最新の状態に更新しますか？")) return;
        polls.current = 0;
        void refresh();
      }}>状態を更新</button>
    </div>
    {error && <p role="alert" className="text-sm text-red-900">{error}</p>}
    {!error && !reply && <p role="status">返信案を確認しています。</p>}
    {reply && <>
      {!error && <p role="status" className="mt-2 text-sm leading-relaxed">
        {expired ? statusText.expired : statusText[reply.status]}
        {reply.test && " テスト受付のため、お客様には送信できません。"}
        {underReview && !reply.linked && " お客様のLINEを照合できていません。"}
        {underReview && !reply.notified && !reply.test && " 承認依頼の通知を確認中です。"}
      </p>}
      {underReview && !error && <p className="my-2 text-sm">承認期限　{new Date(deadline).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}（日本時間）</p>}
      {canEdit ? <div className="mt-4">
        <label className="block font-medium" htmlFor="reply-draft">お客様へ送る本文</label>
        <p className="mt-1 text-sm">個人情報は含めず、事実関係とご案内内容を確認してください。</p>
        <textarea id="reply-draft" rows={7} className="mt-2 block w-full resize-y rounded-sm border border-[#25242150] bg-white p-3 text-base leading-relaxed"
          value={draft} disabled={busy} autoComplete="off" onChange={event => { setDraft(event.target.value); setInvalidEdit(""); }} />
        <p className="mt-1 text-right text-sm">{Array.from(draft).length} / 800文字</p>
        {validation && <p role="alert" className="text-sm text-red-900">{validation}</p>}
        {changed && <p className="mt-2 text-sm">修正を保存すると、本人のLINEへ新しい確認依頼が届きます。保存だけでお客様には送信されません。</p>}
      </div> : draft && <p className="my-4 whitespace-pre-wrap rounded-sm bg-white p-3 [overflow-wrap:anywhere]">{draft}</p>}
      {canEdit && reply.manual && <div className="my-3 rounded border border-amber-600 bg-amber-50 p-3 text-sm">
        <p className="font-semibold">連絡不要の記載や不審な文面の可能性があります。返信を望まない場合は見送ってください。</p>
        <label className="mt-2 flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} disabled={busy || changed} />
          相談の原文を確認し、返信してよいことを確認しました
        </label>
      </div>}
      {underReview && !error && <div className="mt-4 flex flex-wrap gap-3">
        {canEdit && (changed ? <>
          <button type="button" className={primary} disabled={busy || Boolean(validation) || draft.trim() === reply.body} onClick={() => void decide("save")}>修正を保存して再確認</button>
          <button type="button" className={button} disabled={busy} onClick={() => { setDraft(reply.body); setInvalidEdit(""); }}>編集を戻す</button>
        </> : <button type="button" className={primary} disabled={!canApprove} onClick={() => modal.current?.showModal()}>送信内容を確認</button>)}
        <button type="button" className={button} disabled={busy || !reply.notified} onClick={() => void decide("dismiss")}>返信を見送る</button>
      </div>}
      <dialog ref={modal} aria-labelledby="reply-confirm-title" className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-md bg-white p-5 text-[#252421] backdrop:bg-black/50">
        <h3 id="reply-confirm-title" className="text-lg font-semibold">第{reply.version}版をお客様へ送りますか？</h3>
        {reply.manual && <p className="mt-3 text-sm font-semibold text-amber-900">要確認の相談です。お客様の連絡希望をもう一度ご確認ください。</p>}
        <p className="mt-3 text-sm">受付番号　{reply.receipt}</p>
        <p className="mt-1 text-sm [overflow-wrap:anywhere]">申込名　{item.name} 様</p>
        <p className="mt-1 text-sm">送信先　この受付と照合済みのお客様の個別LINEトーク</p>
        <p className="my-4 whitespace-pre-wrap rounded-sm bg-[#f7f8f4] p-3 leading-relaxed [overflow-wrap:anywhere]">{reply.body}</p>
        {error ? <p role="alert" className="mb-3 text-red-900">{error}</p>
          : <p className="mb-3 font-medium">{busy ? "承認結果を確認しています。" : expired ? statusText.expired : "承認すると、RiGht公式LINEから上記の本文を送信します。"}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" className={button} onClick={() => modal.current?.close()}>戻る</button>
          <button type="button" className={primary} disabled={!canApprove} onClick={() => void decide("approve")}>承認してLINEで送信</button>
        </div>
      </dialog>
    </>}
  </section>;
}
