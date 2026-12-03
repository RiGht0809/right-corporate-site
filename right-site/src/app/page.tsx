// src/app/page.tsx
import { Header } from "@/components/top/Header";
import { Hero } from "@/components/top/Hero";
import { RealEstateShowcase } from "@/components/top/RealEstateShowcase";
import { BrandMessage } from "@/components/top/BrandMessage";
import { TelecomShowcase } from "@/components/top/TelecomShowcase";
import { FinalCta } from "@/components/top/FinalCta";
import { BlogTeaser } from "@/components/blog/BlogTeaser";
import { Footer } from "@/components/top/Footer";
import { generatePageMetadata, DEFAULT_DESCRIPTION, DEFAULT_TITLE } from "@/lib/metadata";
import {
  ADDRESS,
  COMPANY_NAME,
  PHONE_NUMBER_DISPLAY,
  REAL_ESTATE_LICENSE,
  SITE_URL,
} from "@/lib/constants";

export const metadata = generatePageMetadata({
  title: DEFAULT_TITLE,
  description: DEFAULT_DESCRIPTION,
  path: "/",
});

const realEstateAgentJsonLd = {
  "@context": "https://schema.org",
  "@type": "RealEstateAgent",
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
  areaServed: {
    "@type": "City",
    name: "名古屋市",
  },
  identifier: REAL_ESTATE_LICENSE,
};

export default function TopPage() {
  return (
    <>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(realEstateAgentJsonLd) }}
      />
      <Header />
      <main>
        <Hero />
        <RealEstateShowcase />
        <BrandMessage />
        <TelecomShowcase />
        <BlogTeaser />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
