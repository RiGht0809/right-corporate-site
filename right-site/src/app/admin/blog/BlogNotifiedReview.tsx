"use client";

import { useState } from "react";
import Link from "next/link";
import { BlogArticleBody } from "@/components/blog/BlogArticleBody";
import { BlogStorageError, callBlogRpc, isSafeBlogSourceUrl } from "@/lib/blog";
import type { BlogDraft, BlogReviewResult, BlogReviewTarget } from "@/lib/blog/types";

const button = "min-h-11 rounded-sm border border-[#25242130] bg-white px-4 py-2.5 text-sm text-[#4F4B45] disabled:opacity-45";
const primary = "min-h-11 rounded-sm bg-[#765F43] px-4 py-2.5 text-sm text-white disabled:opacity-45";

const reviewMessages = {
  approve: "承認した版を公開しました。",
  revise: "修正依頼を記録しました。",
  reject: "公開を見送りました。",
};
type ReviewAction = keyof typeof reviewMessages;

type Props = {
  draft: BlogDraft | null;
  target: BlogReviewTarget;
  runAuthenticated<T>(operation: (token: string) => Promise<T>): Promise<T>;
  reload(): void;
  busy: string;
  setBusy(value: string): void;
};

export function BlogNotifiedReview({ draft, target, runAuthenticated, reload, busy, setBusy }: Props) {
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<ReviewAction | null>(null);

  if (!draft || draft.id !== target.draftId || draft.revision !== target.revision || draft.contentHash !== target.hash) {
    return <p role="status" className="mt-6 text-sm leading-[1.9]">この確認リンクの版は現在使えません。LINEに届いた最新版の確認リンクを開いてください。</p>;
  }

  const notified = draft.notifiedAt && draft.notifiedRevision === target.revision && draft.notifiedContentHash === target.hash;
  const closed = draft.status !== "pending_review" || Boolean(draft.revisionRequestedAt);
  const mayReview = notified && !closed && !completed;
  const title = draft.title;

  async function review(action: ReviewAction) {
    if (busy || !mayReview) return;
    if (action === "approve" && !window.confirm(`「${title}」の第${target.revision}版を、RiGhtのホームページに公開しますか？`)) return;
    setError("");
    setBusy("decide");
    try {
      const result = await runAuthenticated((token) => callBlogRpc<BlogReviewResult>("review_my_notified_blog_draft", {
        p_draft_id: target.draftId, p_revision: target.revision, p_content_hash: target.hash,
        p_action: action, p_feedback: action === "revise" ? feedback.trim() : "",
      }, token));
      const expectedOutcome = { approve: "approved", revise: "revision_requested", reject: "rejected" }[action];
      const expectedStatus = { approve: "published", revise: "pending_review", reject: "rejected" }[action];
      if (result.draftId !== target.draftId || result.revision !== target.revision
        || result.status !== expectedStatus || (result.outcome !== expectedOutcome && result.outcome !== "duplicate")) throw new Error();
      setCompleted(action);
    } catch (failure) {
      setError(failure instanceof BlogStorageError && failure.status === 409
        ? "操作できませんでした。原稿の版や承認状況が変わっている可能性があります。再読み込みして確認してください。"
        : "操作の結果を確認できませんでした。再読み込みして現在の状況を確認してください。");
    } finally { setBusy(""); }
  }

  return (
    <article className="max-w-3xl py-8">
      <p className="text-xs text-[#765F43]">{draft.category}・第{target.revision}版</p>
      <h2 className="mt-4 break-words font-display text-2xl leading-[1.7]">{draft.title}</h2>
      <p className="mt-4 break-words text-sm leading-[1.9] text-[#68645D]">{draft.excerpt}</p>
      <div className="mt-7 border-t border-[#25242120] pt-7"><BlogArticleBody content={draft.content} /></div>
      {draft.sources.length > 0 && <section className="mt-7 border-t border-[#25242120] pt-6">
        <h3 className="text-sm font-semibold">参考資料・出典</h3>
        <ul className="mt-3 space-y-3 text-sm leading-[1.8] text-[#68645D]">
          {draft.sources.map((source, index) => <li key={index} className="break-words">
            {isSafeBlogSourceUrl(source.url) ? <a className="underline" href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a> : source.title}
            <span className="block text-xs">確認日 {source.checkedAt.slice(0, 10)}</span>
          </li>)}
        </ul>
      </section>}
      <section aria-label="公開の確認" className="mt-7 border-t border-[#25242120] pt-6">
        {error && <p role="alert" className="mb-4 text-sm text-[#8B362F]">{error}</p>}
        {completed && <p role="status" className="text-sm">{reviewMessages[completed]}</p>}
        {!completed && closed && <p role="status" className="text-sm">この版は回答済みです。</p>}
        {!completed && !closed && !notified && <p role="status" className="text-sm">この版のLINE送信を確認できていません。時間をおいて再読み込みしてください。</p>}
        {(completed === "approve" || draft.status === "published") && <Link className="mt-3 inline-block text-sm underline" href={`/blog/${encodeURIComponent(draft.slug)}`}>公開ページを開く</Link>}
        {mayReview && <>
          <div className="flex flex-wrap gap-3">
            <button className={primary} type="button" disabled={Boolean(busy)} onClick={() => void review("approve")}>この版を公開する</button>
            <button className={button} type="button" disabled={Boolean(busy)} onClick={() => void review("reject")}>今回は公開しない</button>
          </div>
          <label className="mt-6 block text-sm" htmlFor="blog-review-feedback">修正してほしい点
            <textarea id="blog-review-feedback" className="mt-2 block w-full rounded-sm border border-[#25242130] p-3" rows={3} maxLength={8_000} value={feedback} disabled={Boolean(busy)} onChange={(event) => setFeedback(event.target.value)} />
          </label>
          <button className={`${button} mt-3`} type="button" disabled={Boolean(busy) || !feedback.trim()} onClick={() => void review("revise")}>修正を依頼する</button>
        </>}
        {!completed && (error || (!closed && !notified)) && <button type="button" className={`${button} mt-4 block`} disabled={Boolean(busy)} onClick={reload}>再読み込み</button>}
      </section>
    </article>
  );
}
