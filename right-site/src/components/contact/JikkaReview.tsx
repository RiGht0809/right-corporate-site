"use client";

import { useRef, useState, type FormEvent } from "react";
import styles from "./ContactForm.module.css";

const labels = [
  ["name", "お名前"], ["topic", "相談の種類"], ["address", "住所・ご相談の地域"],
  ["message", "相談内容"], ["preferredTime", "相談しやすい曜日・時間帯"],
  ["method", "希望する連絡方法"], ["phone", "電話番号"], ["email", "メールアドレス"],
] as const;

export function useJikkaReview(isPreview: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  const approved = useRef<string | null>(null);
  const [fields, setFields] = useState<Array<[string, string]>>([]);
  const form = useRef<HTMLFormElement | null>(null);

  function confirmBeforeSubmit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const entries: Array<[string, string]> = [];
    for (const [name, label] of labels) {
      if (data.has(name)) {
        const value = String(data.get(name) ?? "").trim();
        const display = name === "method"
          ? ({ line: "LINE", phone: "電話", email: "メール" } as Record<string, string>)[value]
          : value;
        entries.push([label, display || "未入力"]);
      }
    }
    const snapshot = JSON.stringify(entries);
    if (approved.current === snapshot) {
      approved.current = null;
      return true;
    }
    approved.current = null;
    form.current = event.currentTarget;
    setFields(entries);
    dialog.current?.showModal();
    return false;
  }

  function send() {
    dialog.current?.close();
    approved.current = JSON.stringify(fields);
    try {
      form.current?.requestSubmit();
    } finally {
      approved.current = null;
    }
  }

  const review = (
    <dialog ref={dialog} aria-labelledby="jikka-review-title" className={styles.review}>
      <h2 id="jikka-review-title">相談内容の確認</h2>
      <p>{isPreview ? "プレビューのため、送信はできません。" : "送信前に、ご相談内容とお名前をご確認ください。"}</p>
      <dl>{fields.map(([name, value]) => (
        <div key={name}><dt>{name}</dt><dd>{value}</dd></div>
      ))}</dl>
      <div className={styles.reviewActions}>
        <button type="button" className={styles.restart} onClick={() => dialog.current?.close()}>入力内容を修正する</button>
        <button type="button" className={styles.action} disabled={isPreview} onClick={send}>{isPreview ? "送信なし（確認用）" : "相談内容を送信する"}</button>
      </div>
    </dialog>
  );
  return { confirmBeforeSubmit, review };
}
