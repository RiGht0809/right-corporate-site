import type { ReactNode } from "react";
import {
  ADDRESS, BUSINESS_HOURS, CLOSED_DAY, COMPANY_NAME,
  PHONE_NUMBER_DISPLAY, PHONE_NUMBER_TEL, REAL_ESTATE_LICENSE,
} from "@/lib/constants";
import { homeLaunchTime } from "@/lib/home-launch";
import { CityMenu } from "./CityMenu";
import "./city-pages.css";

export function cityPagesLaunched() {
  return Date.now() >= homeLaunchTime;
}

type CityPage = "about" | "company" | "blog" | "contact";

const links = [
  { href: "/about", text: "RiGhtについて" },
  { href: "/company", text: "会社概要" },
  { href: "/service/real-estate", text: "不動産事業" },
  { href: "/service/telecom", text: "通信事業" },
  { href: "/blog", text: "不動産コラム" },
  { href: "/contact", text: "お問い合わせ" },
  { href: "/privacy", text: "個人情報の取扱い" },
];

function Brand() {
  return <a className="city-brand" href="/" aria-label="RiGht ホーム"><span aria-hidden="true" /></a>;
}

export function CityShell({ page, children }: { page: CityPage; children: ReactNode }) {
  const navigation = (
    <>
      <a href="/#guide">相談テーマ</a>
      <a href="/about" aria-current={page === "company" ? "location" : page === "about" ? "page" : undefined}>会社紹介</a>
      <a href="/blog" aria-current={page === "blog" ? "location" : undefined}>コラム</a>
    </>
  );
  const contact = <a className="city-contact-link" href="/contact" aria-current={page === "contact" ? "page" : undefined}>お問い合わせ <span aria-hidden="true">↗</span></a>;
  return (
    <div id="top" className="city-page" data-page={page}>
      <a className="city-skip" href="#main-content">本文へ</a>
      <header className="city-mast">
        <Brand />
        <span className="city-location">不動産仲介 ／ あま市・名古屋市</span>
        <nav aria-label="メインナビゲーション" className="city-desktop-nav">{navigation}</nav>
        {contact}
        <CityMenu>
          <nav aria-label="メインナビゲーション">{navigation}{contact}</nav>
        </CityMenu>
      </header>
      <main id="main-content" tabIndex={-1}>{children}</main>
      <footer className="city-footer">
        <div className="city-footer-main">
          <Brand />
          <div>
            <strong>{COMPANY_NAME}</strong>
            <address>{ADDRESS.prefecture}{ADDRESS.line1} {ADDRESS.line2}</address>
            <a href={`tel:${PHONE_NUMBER_TEL}`}>{PHONE_NUMBER_DISPLAY}</a>　{BUSINESS_HOURS} ／ {CLOSED_DAY}定休<br />
            宅地建物取引業免許　{REAL_ESTATE_LICENSE}
          </div>
          <a href="#top" className="city-to-top">ページの先頭 ↑</a>
        </div>
        <nav aria-label="会社・サービスのご案内">
          {links.map(({ href, text }) => <a key={href} href={href}>{text}</a>)}
        </nav>
      </footer>
    </div>
  );
}

export function CityHero({ label, title, lead, art, compact = false }: {
  label: string;
  title: ReactNode;
  lead?: ReactNode;
  compact?: boolean;
  art?: "journal" | "postbox";
}) {
  return (
    <header className={`city-hero city-hero-text${art ? " city-with-art" : ""}${compact ? " city-hero-compact" : ""}`}>
      <div className="city-hero-inner">
        <p className="city-section-label">{label}</p>
        <h1>{title}</h1>
        {art && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img alt="" className="city-hero-art" src={`/city-2027/media/${art}.svg`} width={300} height={190} />
        )}
        {lead && <div className="city-hero-lead">{lead}</div>}
      </div>
    </header>
  );
}

export function CityCta({ text = "住まいのこと、聞かせてください。" }: { text?: string }) {
  return (
    <section className="city-cta" aria-label="お問い合わせ">
      <div className="city-cta-inner">
        <p>{text}</p>
        <a className="city-action" href="/contact">相談フォームへ <span aria-hidden="true">↗</span></a>
      </div>
    </section>
  );
}
