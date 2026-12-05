"use client";

import { useEffect, useRef, useState } from "react";
import { BlogStorageError, callBlogRpc } from "@/lib/blog";
import { BlogAuthError, completeGoogleBlogLogin, storeBlogSession } from "@/lib/blog/auth";

export function GoogleBlogCallback() {
  const started = useRef(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const { session, destination } = await completeGoogleBlogLogin();
        // The contact inbox checks its own independent staff allowlist on every read.
        if (!destination.startsWith("/admin/inquiries")) {
          await callBlogRpc("get_blog_line_status", {}, session.accessToken);
        }
        if (!storeBlogSession(session)) {
          throw new BlogAuthError("このブラウザーではログイン情報を保存できません。SafariまたはChromeで確認リンクを開き直してください。");
        }
        window.location.replace(destination);
      } catch (failure) {
        setError(failure instanceof BlogAuthError ? failure.message
          : failure instanceof BlogStorageError && failure.status === 403
            ? "このGoogleアカウントにはブログ管理権限がありません。登録済みのアカウントを選んでください。"
            : "Googleログインを完了できませんでした。元の管理画面からやり直してください。");
      }
    })();
  }, []);
  return error
    ? <p role="alert" className="mt-5 text-sm leading-relaxed text-red-900">{error}</p>
    : <p role="status" className="mt-5 text-sm">ログインを確認しています。</p>;
}
