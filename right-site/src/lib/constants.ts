// src/lib/constants.ts

export const SITE_URL = "https://right.jpn.com";

export const COMPANY_NAME = "株式会社RiGht";
export const COMPANY_NAME_EN = "RiGht Inc.";

export const PHONE_NUMBER_DISPLAY = "052-888-6001";
export const PHONE_NUMBER_TEL = "0528886001";
export const FAX_NUMBER_DISPLAY = "052-888-6002";

export const BUSINESS_HOURS = "9:00〜18:00";
export const CLOSED_DAY = "水曜日";
export const CLOSED_DAY_NOTE = "定休日でもご相談は可能です。お気軽にお問い合わせください。";

export const ADDRESS = {
  postalCode: "〒451-0031",
  prefecture: "愛知県",
  line1: "名古屋市西区城西四丁目27-20",
  line2: "SKビル城西201号",
  full: "愛知県名古屋市西区城西四丁目27-20 SKビル城西201号",
};

export const REAL_ESTATE_LICENSE = "愛知県知事(1)第25738号";

export const NAV_LINKS: { label: string; href: string }[] = [
  { label: "RiGhtについて", href: "/about" },
  { label: "不動産事業", href: "/service/real-estate" },
  { label: "通信事業", href: "/service/telecom" },
  { label: "不動産豆知識", href: "/blog" },
  { label: "会社概要", href: "/company" },
];

export const FOOTER_LINKS: { label: string; href: string }[] = [
  { label: "会社概要", href: "/company" },
  { label: "不動産事業", href: "/service/real-estate" },
  { label: "通信事業", href: "/service/telecom" },
  { label: "不動産豆知識", href: "/blog" },
  { label: "お問い合わせ", href: "/contact" },
  { label: "プライバシーポリシー", href: "/privacy" },
];

export const CONTACT_HREF = "/contact";

/**
 * お問い合わせフォーム(Googleフォーム)の埋め込みURL。
 * Googleフォーム作成後、「送信」→「埋め込み(<>)」で取得したURLに差し替える。
 * 将来的にResend等を使った独自フォームへ移行する際は、
 * このURLは使わずに ContactFormEmbed.tsx 自体を差し替える想定。
 */
export const GOOGLE_FORM_EMBED_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLScO3uh3KwXjy_Kx9P-4S54d8rDnpoilUIBZIjaVATJBjng3Sw/viewform?embedded=true";

// デザイントークン(参照用。実装は Tailwind の arbitrary value で直接指定)
export const BRAND_COLORS = {
  background: "#F9F8F6",
  textPrimary: "#252421",
  textSecondary: "#68645D",
  accent: "#A68A64",
  cta: "#765F43",
} as const;
