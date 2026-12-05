"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { staffRpc } from "@/lib/contact-inbox";

type GroupStatus = { paired: boolean; pending: number };
type PairingCode = { code: string; expiresAt: string };
const button = "min-h-11 rounded-sm border border-[#25242150] bg-white px-4 py-2 text-sm";

export function GroupBindingPanel({ accessToken }: { accessToken: string }) {
  const [status, setStatus] = useState<GroupStatus | null>(null);
  const [code, setCode] = useState<PairingCode | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const data = await staffRpc("contact_line_group_status", {}, accessToken) as GroupStatus;
      if (typeof data?.paired !== "boolean" || !Number.isInteger(data.pending)) throw new Error();
      if (request === generation.current) {
        setStatus(data);
        if (data.paired) { setCode(null); setMessage(""); }
      }
    } catch {
      if (request === generation.current) setMessage("通知先の設定を確認できませんでした。ページを更新してください。");
    }
  }, [accessToken]);
  useEffect(() => {
    void refresh();
    return () => { generation.current++; };
  }, [refresh]);
  useEffect(() => {
    if (!code) return;
    const timer = window.setInterval(() => {
      if (Date.now() >= Date.parse(code.expiresAt)) {
        setCode(null);
        setMessage("登録コードの期限が切れました。新しいコードを発行してください。");
      }
      void refresh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [code, refresh]);

  async function issue() {
    setBusy(true);
    setMessage("");
    try {
      const data = await staffRpc("issue_contact_line_group_code", {}, accessToken) as PairingCode;
      if (!data || typeof data.code !== "string" || !Number.isFinite(Date.parse(data.expiresAt))) throw new Error();
      setCode(data);
    } catch {
      setMessage("コードを発行できませんでした。設定を再確認してください。");
      await refresh();
    } finally { setBusy(false); }
  }

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText("問い合わせ通知 " + code.code);
      setMessage("登録メッセージをコピーしました。");
    } catch { setMessage("下の登録メッセージを選択してコピーしてください。"); }
  }

  return (
    <section aria-label="公式LINEの新着通知" className="mt-8 border-t border-[#25242130] pt-5">
      <h2 className="text-lg font-semibold">公式LINEの新着通知</h2>
      {status && <p className="mt-2 text-sm" aria-live="polite">
        {status.paired ? "社内グループと連携済み" : "通知先の社内グループは未登録です。"}
        {status.pending > 0 && <span>　送信待ち {status.pending}件</span>}
      </p>}
      {status && !status.paired && <div className="mt-3 text-sm leading-7">
        <ol className="ml-5 list-decimal">
          <li>スマートフォンのLINEで社内専用グループを作り、<a className="underline" href="https://lin.ee/tLl5cyd" target="_blank" rel="noopener noreferrer">RiGht公式アカウント（@443egfrd）</a>を招待してください。</li>
          <li>ここでコードを発行し、伊藤さんのLINEからそのグループに登録メッセージを送ってください。</li>
        </ol>
        <details className="my-2"><summary className="cursor-pointer">公式アカウントを招待できないとき</summary><p>LINE Developersの対象チャネルで「Messaging API設定」を開き、「グループトーク・複数人トークへの参加を許可する」をオンにしてください。 <a className="underline" href="https://developers.line.biz/console/" target="_blank" rel="noopener noreferrer">LINE Developersを開く</a></p></details>
        {!code ? <button type="button" className={button + " mt-3"} disabled={busy} onClick={issue}>
          {busy ? "発行中…" : "登録コードを発行"}
        </button> : <div className="mt-3">
          <p><strong className="select-all">問い合わせ通知 {code.code}</strong></p>
          <p>有効期限 {new Date(code.expiresAt).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" })}</p>
          <button type="button" className={button} onClick={copy}>登録メッセージをコピー</button>
        </div>}
      </div>}
      {message && <p className="mt-2 text-sm" role="status">{message}</p>}
    </section>
  );
}
