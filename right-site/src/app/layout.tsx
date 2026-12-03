// src/app/layout.tsx
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Noto_Sans_JP, Shippori_Mincho } from "next/font/google";
import "./globals.css";
import "./american.css";
import {
  ADDRESS,
  COMPANY_NAME,
  PHONE_NUMBER_DISPLAY,
  SITE_URL,
} from "@/lib/constants";
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE } from "@/lib/metadata";

const notoSansJP = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-sans-jp",
  display: "swap",
});

const shipporiMincho = Shippori_Mincho({
  subsets: ["latin"],
  weight: ["500"],
  variable: "--font-serif-jp",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: `%s｜${COMPANY_NAME}`,
  },
  description: DEFAULT_DESCRIPTION,
};

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: COMPANY_NAME,
  url: SITE_URL,
  telephone: PHONE_NUMBER_DISPLAY,
  address: {
    "@type": "PostalAddress",
    postalCode: ADDRESS.postalCode.replace("〒", ""),
    addressRegion: ADDRESS.prefecture,
    addressLocality: "名古屋市西区",
    streetAddress: `${ADDRESS.line1.replace("名古屋市西区", "")} ${ADDRESS.line2}`,
    addressCountry: "JP",
  },
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang="ja" className={`${notoSansJP.variable} ${shipporiMincho.variable}`}>
      <body className="bg-[#F9F8F6] text-[#252421] antialiased">
        <script
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
