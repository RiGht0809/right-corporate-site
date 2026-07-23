// src/lib/metadata.ts
import type { Metadata } from "next";
import { COMPANY_NAME, SITE_URL } from "./constants";

type GenerateMetadataParams = {
  title: string;
  description: string;
  path?: string;
  noIndex?: boolean;
};

/**
 * 各ページで呼び出す共通メタデータ生成関数。
 * 例: export const metadata = generatePageMetadata({ title: "...", description: "..." });
 */
export function generatePageMetadata({
  title,
  description,
  path = "/",
  noIndex = false,
}: GenerateMetadataParams): Metadata {
  const url = `${SITE_URL}${path}`;

  return {
    title,
    description,
    alternates: {
      canonical: url,
    },
    robots: noIndex
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      title,
      description,
      url,
      siteName: COMPANY_NAME,
      locale: "ja_JP",
      type: "website",
      images: [
        {
          url: `${SITE_URL}/images/ogp.jpg`,
          width: 1200,
          height: 630,
          alt: COMPANY_NAME,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${SITE_URL}/images/ogp.jpg`],
    },
  };
}

export const DEFAULT_TITLE =
  "株式会社RiGht｜名古屋の不動産売却・購入・収益不動産相談";
export const DEFAULT_DESCRIPTION =
  "名古屋市・愛知県の不動産売却、購入、相続、住み替え、収益不動産のご相談は株式会社RiGhtへ。良いことだけでなくリスクも正直に伝え、納得できる不動産取引をサポートします。";
