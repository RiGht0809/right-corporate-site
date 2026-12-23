import { CityCta, CityHero, CityShell, cityPagesLaunched } from "@/components/city/CityPages";
// src/app/company/page.tsx
import type { ReactNode } from "react";
import { CompanyAreaMap } from "./CompanyAreaMap";
import styles from "./company-map.module.css";
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";
import {
  ADDRESS,
  BUSINESS_HOURS,
  CLOSED_DAY,
  COMPANY_NAME,
  FAX_NUMBER_DISPLAY,
  PHONE_NUMBER_DISPLAY,
  PHONE_NUMBER_TEL,
  REAL_ESTATE_LICENSE,
} from "@/lib/constants";

export const dynamic = "force-dynamic";

export const metadata = generatePageMetadata({
  title: "会社概要",
  description:
    "株式会社RiGhtの会社概要です。所在地、連絡先、宅地建物取引業免許番号などを掲載しています。",
  path: "/company",
});

const ROWS: { label: string; value: ReactNode }[] = [
  { label: "商号", value: COMPANY_NAME },
  {
    label: "所在地",
    value: (
      <>
        {ADDRESS.postalCode}
        <br />
        {ADDRESS.prefecture}
        {ADDRESS.line1}
        <br />
        {ADDRESS.line2}
      </>
    ),
  },
  {
    label: "電話番号",
    value: (
      <a
        href={`tel:${PHONE_NUMBER_TEL}`}
        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
      >
        {PHONE_NUMBER_DISPLAY}
      </a>
    ),
  },
  { label: "不動産のご相談担当", value: "伊藤 典宏（専務取締役・営業部長）" },
  { label: "FAX番号", value: FAX_NUMBER_DISPLAY },
  { label: "営業時間", value: BUSINESS_HOURS },
  { label: "定休日", value: `${CLOSED_DAY}(要相談で対応可)` },
  { label: "事業内容", value: "不動産事業、通信事業" },
  { label: "宅地建物取引業免許番号", value: REAL_ESTATE_LICENSE },
];

export default function CompanyPage() {
  if (cityPagesLaunched()) {
    return (
      <CityShell page="company">
        <CityHero
          label="株式会社RiGht"
          title="会社概要"
          lead="名古屋市西区に事務所を構え、あま市・名古屋市を中心に住まいと土地のご相談を承っています。12月12日に第5期を迎えました。地域の皆さまのご支援に心より感謝申し上げます。"
        />
        <section className="city-content" aria-labelledby="city-company-details">
          <div className={styles.heading}>
            <h2 className="city-subtitle" id="city-company-details">会社情報</h2>
            <a className="city-inline-link" href="/about">RiGhtの仲介方針を見る <span aria-hidden="true">↗</span></a>
          </div>
          <dl className={`city-company-table ${styles.table}`}>
            {ROWS.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                {row.label === "所在地" ? (
                  <dd className={styles.office}>
                    <div>{row.value}</div>
                    <CompanyAreaMap />
                  </dd>
                ) : (
                  <dd>{row.value}</dd>
                )}
              </div>
            ))}
          </dl>
        </section>
        <CityCta />
      </CityShell>
    );
  }

  return (
    <PageShell>
      <PageIntro title="会社概要" lead="おかげさまで、12月12日に第5期を迎えました。ご相談くださった皆さま、地域の皆さまに心より感謝申し上げます。" />

      <section className="pb-20 md:pb-28">
        <Container>
          <div className="mx-auto max-w-2xl">
            <dl className="divide-y divide-[#25242114] border-y border-[#25242114]">
              {ROWS.map((row) => (
                <div
                  key={row.label}
                  className="grid grid-cols-1 gap-2 py-6 text-sm md:grid-cols-[10rem_1fr] md:gap-6 md:text-base"
                >
                  <dt className="text-[#68645D]">{row.label}</dt>
                  <dd className="leading-[1.9] text-[#252421]">{row.value}{row.label === "所在地" && <CompanyAreaMap />}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Container>
      </section>
    </PageShell>
  );
}
