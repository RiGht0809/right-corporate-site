"use client";

import Image from "next/image";
import qrcode from "qrcode-generator";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { PHONE_NUMBER_DISPLAY, PHONE_NUMBER_TEL } from "@/lib/constants";
import styles from "./ContactForm.module.css";
import { takeJikkaMemo } from "./jikka-memo";
import { useJikkaReview } from "./JikkaReview";

const replyMethods = { line: "LINE", phone: "電話", email: "メール" } as const;
type ReplyMethod = keyof typeof replyMethods;
type Confirmation = { receipt: string; method: ReplyMethod; lineCode?: string; lineCodeUntil?: number };

const topics = ["売却", "購入", "相続", "住み替え", "賃貸", "通信", "その他"];
const officialChat = "https://line.me/R/oaMessage/%40443egfrd";

function FieldLabel({ text, optional = false }: { text: string; optional?: boolean }) {
  return <span className={styles.label}>{text}<small>{optional ? "任意" : "必須"}</small></span>;
}

function ContactDetails() {
  return (
    <div className={styles.details}>
      <label>
        <FieldLabel text="電話番号" />
        <input name="phone" type="tel" autoComplete="tel" maxLength={30} required placeholder="例）090-1234-5678" />
      </label>
      <label>
        <FieldLabel text="メールアドレス" />
        <input name="email" type="email" autoComplete="email" maxLength={254} required placeholder="例）name@example.com" />
      </label>
    </div>
  );
}

type Intake = { receipt: string; contactToken: string; createdAt: number };
type Stage = { phase: "intake" } | { phase: "preference"; intake: Intake } | { phase: "complete"; result: Confirmation };
const sessionKey = "right-inquiry-progress-v1";
const receiptFormat = /^RGT-[A-F0-9]{16}$/;
const tokenFormat = /^[a-f0-9]{64}$/;
const lineCodeFormat = /^[A-F0-9]{24}$/;
const day = 24 * 60 * 60 * 1000;
const week = 7 * 24 * 60 * 60 * 1000;

function restoreStage(): Stage {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(sessionKey) || "null");
    if (value?.phase === "preference" && receiptFormat.test(value.intake?.receipt) &&
        tokenFormat.test(value.intake?.contactToken) && Number.isFinite(value.intake?.createdAt) &&
        Date.now() < value.intake.createdAt + week) return value;
    if (value?.phase === "complete" && typeof value.result?.receipt === "string" && receiptFormat.test(value.result.receipt) &&
        typeof value.result.method === "string" && Object.prototype.hasOwnProperty.call(replyMethods, value.result.method)) {
      const { receipt, method, lineCode, lineCodeUntil } = value.result;
      if (method === "line" && typeof lineCode === "string" && lineCodeFormat.test(lineCode) &&
          Number.isFinite(lineCodeUntil) && lineCodeUntil > Date.now() && lineCodeUntil <= Date.now() + day) {
        return { phase: "complete", result: { receipt, method, lineCode, lineCodeUntil } };
      }
      const completed: Stage = { phase: "complete", result: { receipt, method } };
      if (lineCode !== undefined) window.sessionStorage.setItem(sessionKey, JSON.stringify(completed));
      return completed;
    }
    window.sessionStorage.removeItem(sessionKey);
  } catch { /* Forms still work when the browser blocks storage. */ }
  return { phase: "intake" };
}

function freshToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

class ResponseError extends Error {
  constructor(readonly status: number) { super("Contact request failed"); }
}

async function post(path: string, payload: object): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(path, {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: controller.signal,
    });
    if (!res.ok) throw new ResponseError(res.status);
    const result = await res.json();
    if (!result || typeof result !== "object") throw new Error("Invalid response");
    return result;
  } finally {
    window.clearTimeout(timeout);
  }
}

function errorMessage(error: unknown): string {
  const status = error instanceof ResponseError ? error.status : 0;
  if (status === 429) return "短時間に複数の送信がありました。少し時間を置いてからもう一度お試しください。";
  if (status === 400 || status === 422) return "入力内容をご確認のうえ、もう一度送信してください。";
  return "送信結果を確認できませんでした。通信環境を確認し、入力を変えずにもう一度送信してください。";
}

function ReceiptNumber({ receipt }: { receipt: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(receipt);
      setStatus("受付番号をコピーしました。");
    } catch {
      setStatus("受付番号を長押し、または選択してコピーしてください。");
    }
  }
  return (
    <>
      <div className={styles.ticket}>
        <div><span>受付番号</span><strong>{receipt}</strong></div>
        <button type="button" onClick={copy}>番号をコピー</button>
      </div>
      <p role="status" className={styles.copyStatus}>{status}</p>
    </>
  );
}

function LineHandoff({ receipt, lineCode, lineCodeUntil }: Confirmation) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!lineCodeUntil) return;
    const expire = window.setTimeout(() => setNow(Date.now()), Math.max(0, lineCodeUntil - Date.now()) + 1);
    const refresh = () => setNow(Date.now());
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(expire);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [lineCodeUntil]);
  const linkedText = lineCode && lineCodeFormat.test(lineCode) && lineCodeUntil && lineCodeUntil > now
    ? `${receipt} ${lineCode}` : null;
  const chatUrl = officialChat + "/?" + encodeURIComponent(linkedText ?? receipt);
  const qr = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(chatUrl, "Byte");
    code.make();
    return { src: code.createDataURL(4, 16), size: (code.getModuleCount() + 8) * 4 };
  }, [chatUrl]);
  return (
    <>
      <h3>LINEで返信を受け取るには</h3>
      {linkedText ? <>
        <p>ご本人のLINEで下のボタンを開き、受付番号と確認コードをそのまま送信してください。このトークがご相談への返信先になります。</p>
        <p className={styles.hint}>確認コードは発行から24時間、1回限り有効です。リンクやQRコードを他の方に共有しないでください。期限が切れた場合は受付番号を添えてご連絡ください。</p>
      </> : <p>下のボタンからRiGht公式LINEを開き、受付番号をそのまま送信してください。担当者が受付内容と返信先を確認します。</p>}
      <a className={styles.action} href={chatUrl} target="_blank" rel="noopener noreferrer">RiGht公式LINEを開く</a>
      <details className={styles.qr}>
        <summary>パソコンで入力した方はこちら</summary>
        <div>
          <Image src={qr.src} alt="RiGht公式LINEのトークを開くQRコード" width={qr.size} height={qr.size} unoptimized />
          <p>ご本人のスマートフォンでQRコードを読み取り、トークに表示される内容をそのまま送信してください。公式LINEのIDは <strong>@443egfrd</strong> です。</p>
        </div>
      </details>
    </>
  );
}

function Finished({ result, restart }: { result: Confirmation; restart: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  return (
    <section className={styles.confirmation} aria-labelledby="contact-finished">
      <h2 id="contact-finished" ref={title} tabIndex={-1}>連絡方法を登録しました。</h2>
      <ReceiptNumber receipt={result.receipt} />
      {result.method === "line" ? <LineHandoff {...result} /> : (
        <p>{result.method === "email" ? "担当者がご相談内容を確認し、ご登録のメールアドレスにお返事します。" : "担当者がご相談内容を確認し、ご登録の番号に電話でご連絡します。"}</p>
      )}
      <button type="button" onClick={restart} className={styles.restart}>別の相談をする</button>
    </section>
  );
}

function PreferenceForm({ intake, finish }: { intake: Intake; finish: (result: Confirmation) => void }) {
  const [method, setMethod] = useState<ReplyMethod>("line");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const active = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const phone = String(data.get("phone") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    if (!/^\+?[0-9]{7,15}$/.test(phone.normalize("NFKC").replace(/[\s()‐‑‒–—−ー-]/g, ""))) {
      setError("電話番号は市外局番または携帯番号の先頭から、7〜15桁の数字でご入力ください。");
      form.querySelector<HTMLInputElement>('[name="phone"]')?.focus();
      return;
    }
    active.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await post("/api/contact/preference", {
        receipt: intake.receipt, contactToken: intake.contactToken, method, phone, email,
      });
      if (result.receipt !== intake.receipt || result.method !== method) throw new Error("Invalid confirmation");
      const lineCode = method === "line" && typeof result.lineCode === "string" && lineCodeFormat.test(result.lineCode)
        ? result.lineCode : undefined;
      finish({ receipt: intake.receipt, method, lineCode, lineCodeUntil: lineCode ? Date.now() + day : undefined });
    } catch (caught) {
      if (caught instanceof ResponseError && [403, 404, 409, 410].includes(caught.status)) {
        setUnavailable(true);
        setError(caught.status === 409 ? "この受付番号にはすでに連絡方法が登録されています。変更をご希望の場合は、受付番号を添えてご連絡ください。" : "この画面からの登録を続けられません。受付番号を添えて、お電話または公式LINEでご連絡ください。");
      } else setError(errorMessage(caught));
    } finally {
      active.current = false;
      setSaving(false);
    }
  }

  return (
    <section className={styles.confirmation} aria-labelledby="contact-received">
      <h2 id="contact-received" tabIndex={-1} ref={title}>ご相談を受け付けました。</h2>
      <ReceiptNumber receipt={intake.receipt} />
      <p>ご希望の連絡方法を選び、電話番号とメールアドレスの両方をご入力ください。</p>
      <form onSubmit={save} action="/api/contact/preference" method="post">
        <fieldset disabled={saving || unavailable} className={styles.fields}>
          <legend className={styles.heading}>ご希望の連絡方法</legend>
          <div className={styles.choices}>
            {(Object.keys(replyMethods) as ReplyMethod[]).map((choice) => (
              <label key={choice} className={method === choice ? styles.selected : undefined}>
                <input type="radio" name="method" value={choice} checked={method === choice} onChange={() => setMethod(choice)} />
                {replyMethods[choice]}
              </label>
            ))}
          </div>
          {method === "line" && <p className={styles.hint}>登録後、次の画面からRiGht公式LINEを開き、入力済みの内容をそのまま送信してください。</p>}
          <ContactDetails />
        </fieldset>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {unavailable ? <p><a className={styles.restart} href={`tel:${PHONE_NUMBER_TEL}`}>{PHONE_NUMBER_DISPLAY}</a>　<a className={styles.restart} href={officialChat + "/?" + encodeURIComponent("相談受付 " + intake.receipt)} target="_blank" rel="noopener noreferrer">RiGht公式LINE</a></p> :
          <button className={styles.action} type="submit" disabled={saving}>{saving ? "登録中…" : "この連絡方法を登録する"}</button>}
      </form>
    </section>
  );
}

export function ContactForm() {
  const [stage, setStage] = useState<Stage>({ phase: "intake" });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const lastAttempt = useRef<{ contents: string; id: string; token: string } | null>(null);
  useEffect(() => { setStage(restoreStage()); }, []);

  const [fromCheck, setFromCheck] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const { confirmBeforeSubmit, review } = useJikkaReview(isPreview);
  const [checkMemo, setCheckMemo] = useState("");
  const [memoInserted, setMemoInserted] = useState(false);
  const messageField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Keep the memo separate from the progress of an earlier inquiry.
    if (window.location.pathname !== "/contact" ||
        new URLSearchParams(window.location.search).get("from") !== "jikka") return;
    setFromCheck(true);
    setIsPreview(process.env.NEXT_PUBLIC_VERCEL_ENV === "preview" ||
      /^right-corporate-site-git-[a-z0-9-]+\.vercel\.app$/.test(window.location.hostname));
    const memo = takeJikkaMemo();
    if (memo) setCheckMemo(memo);
  }, []);

  useEffect(() => {
    const field = messageField.current;
    if (stage.phase !== "intake" || !field || !checkMemo || field.value) return;
    field.value = checkMemo;
    setMemoInserted(true);
  }, [checkMemo, stage.phase]);

  function go(next: Stage) {
    // Only a successful NEW inquiry consumes the draft. Resume older receipts first.
    if (stage.phase === "intake" && next.phase !== "intake") {
      setFromCheck(false);
      setCheckMemo("");
      setMemoInserted(false);
    }
    setStage(next);
    try {
      if (next.phase === "intake") window.sessionStorage.removeItem(sessionKey);
      else window.sessionStorage.setItem(sessionKey, JSON.stringify(next));
    } catch { /* Browsers may disable third-party storage in the embedded form. */ }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const payload = {
      name: value("name"), address: value("address"), topic: value("topic"), message: value("message"),
      preferredTime: value("preferredTime"), consent: data.get("consent") === "on", website: value("website"),
    };
    if (!payload.name || !payload.message) {
      setError("お名前と相談内容を入力してください。");
      return;
    }
    if (fromCheck && (!confirmBeforeSubmit(event) || isPreview)) return;
    active.current = true;
    setSending(true);
    setError("");
    try {
      const contents = JSON.stringify(payload);
      if (lastAttempt.current?.contents !== contents) {
        lastAttempt.current = { contents, id: crypto.randomUUID(), token: freshToken() };
      }
      const { id, token } = lastAttempt.current;
      const result = await post("/api/contact", { ...payload, requestId: id, contactToken: token });
      if (typeof result.receipt !== "string" || !receiptFormat.test(result.receipt) || result.contactToken !== token) throw new Error("Invalid receipt");
      lastAttempt.current = null;
      go({ phase: "preference", intake: { receipt: result.receipt, contactToken: token, createdAt: Date.now() } });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      active.current = false;
      setSending(false);
    }
  }

  const waiting = checkMemo && (
    <p className={styles.hint} role="status">
      以前の受付を表示しています。準備チェックのメモはまだ送信されていません。
      連絡方法の登録後に「別の相談をする」を押すと、新しい相談に引き継ぎます。
    </p>
  );

  if (stage.phase === "preference") return <div className={styles.panel}>{waiting}<PreferenceForm intake={stage.intake} finish={(result) => go({ phase: "complete", result })} /></div>;
  if (stage.phase === "complete") return <div className={styles.panel}>{waiting}<Finished result={stage.result} restart={() => go({ phase: "intake" })} /></div>;

  return (
    <form onSubmit={submit} method="post" action="/api/contact" className={styles.panel}>
      <noscript>フォームを送信するにはJavaScriptを有効にしてください。お電話（<a href={`tel:${PHONE_NUMBER_TEL}`}>{PHONE_NUMBER_DISPLAY}</a>）でもご相談いただけます。</noscript>
      <p className={styles.flowNote}>ご相談を送ると受付番号が表示されます。次の画面で、LINE・電話・メールからご希望の連絡方法をお選びください。</p>
      <fieldset disabled={sending} className={styles.fields}>
        <legend className={styles.heading}>ご相談について</legend>
        {isPreview && fromCheck && <p className={styles.hint} role="status">プレビュー専用です。架空の情報でお試しください。相談は送信されません。</p>}
        <label>
          <FieldLabel text="お名前" />
          <input name="name" type="text" autoComplete="name" maxLength={100} required placeholder="例）山田 太郎" />
        </label>
        <label>
          <FieldLabel text="相談の種類" />
          <select name="topic" defaultValue="" required>
            <option value="" disabled>お選びください</option>
            {topics.map((topic) => <option key={topic}>{topic}</option>)}
          </select>
        </label>
        <label>
          <FieldLabel text="住所・ご相談の地域" optional />
          <input name="address" type="text" maxLength={250} placeholder="例）名古屋市西区、あま市周辺" />
        </label>
        <label>
          <FieldLabel text="相談内容" />
          {memoInserted && (
            <span className={styles.memoNotice} role="status">実家の売却準備チェックからメモを引き継ぎました。内容を確認・編集してから送信してください。</span>
          )}
          <textarea ref={messageField} name="message" rows={memoInserted ? 8 : 4} maxLength={2000} required placeholder="今気になっていることや、ご相談のきっかけをお聞かせください。" />
        </label>
        {checkMemo && !memoInserted && (
          <details className={styles.hint}>
            <summary>入力済みの相談内容を残しました。準備チェックのメモを見る</summary>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{checkMemo}</p>
          </details>
        )}
        <label>
          <FieldLabel text="相談しやすい曜日・時間帯" optional />
          <input name="preferredTime" type="text" maxLength={160} placeholder="例）平日の18時以降、土曜の午前中" />
        </label>
      </fieldset>
      <div className={styles.trap} aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <div className={styles.submit}>
        <label className={styles.consent}>
          <input name="consent" type="checkbox" required disabled={sending} />
          <span><a href="/privacy" target="_blank" rel="noopener noreferrer">個人情報の取扱い</a>を確認し、相談のための利用に同意します。</span>
        </label>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <button className={styles.action} type="submit" disabled={sending}>{sending ? "送信中…" : fromCheck ? "入力内容を確認する" : "相談内容を送信する"}</button>
        {fromCheck && review}
      </div>
    </form>
  );
}
