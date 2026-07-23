// src/components/contact/ContactFormEmbed.tsx
import { GOOGLE_FORM_EMBED_URL } from "@/lib/constants";

/**
 * お問い合わせフォーム本体。
 * 現在はGoogleフォームの埋め込みだが、将来Resend等を使った独自フォームに
 * 差し替える際は、このコンポーネントの中身だけを入れ替えれば良い設計にしている
 * (呼び出し側の src/app/contact/page.tsx は変更不要)。
 */
export function ContactFormEmbed() {
  return (
    <div className="overflow-hidden rounded-sm border border-[#25242114] bg-white">
      <iframe
        src={GOOGLE_FORM_EMBED_URL}
        title="お問い合わせ・無料相談フォーム"
        className="block w-full"
        style={{ height: "1750px", border: 0 }}
        loading="lazy"
        aria-label="お問い合わせ・無料相談フォーム"
      >
        フォームを読み込んでいます…
      </iframe>
    </div>
  );
}
