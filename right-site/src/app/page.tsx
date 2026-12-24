import { NewYearHomeRefresh } from "@/components/top/NewYearHomeRefresh";
import Link from "next/link";
import Image from "next/image";
import { PageShell } from "@/components/shared/PageShell";
import { BlogTeaser } from "@/components/blog/BlogTeaser";
import { generatePageMetadata, DEFAULT_DESCRIPTION, DEFAULT_TITLE } from "@/lib/metadata";
import { ADDRESS, COMPANY_NAME, PHONE_NUMBER_DISPLAY, REAL_ESTATE_LICENSE, SITE_URL } from "@/lib/constants";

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

const services = [
  { title: "売りたい。", lead: "売るかどうか、まだ決まっていなくても。", body: "価格の目安、売却の時期、手元に残るお金まで。今の状況を整理し、納得して進められる道筋を一緒に考えます。", action: "売却について相談する" },
  { title: "買いたい。", lead: "気に入った家を、納得できる選択に。", body: "土地や建物の価格だけでなく、資金計画や購入後の暮らしも。気になる点を一つずつ確かめ、住まい探しに伴走します。", action: "購入について相談する" },
  { title: "受け継ぐ。住み替える。", lead: "家族のこれからも、一緒に考える。", body: "相続した不動産の売却・活用や、住み替えの段取り。結論を急がず、ご家族の想いや事情を大切にしながら選択肢を整理します。", action: "相続・住み替えを相談する" },
];

export default function HomePage() {
  return <PageShell>
    <NewYearHomeRefresh />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(realEstateAgentJsonLd) }} />
    <section className="home-hero" aria-labelledby="home-title"><div className="container hero-grid">
      <div>
      <div className="hero-copy">
        <p className="eyebrow">NAGOYA / REAL ESTATE & LIFE</p>
        <div className="hero-word" aria-hidden="true">GOOD<br /><span>MOVES.</span></div>
        <h1 id="home-title">不動産のこと、<br />気軽に。まっすぐに。</h1>
        <p className="hero-lead">売りたい、買いたい、受け継ぎたい。<br />まだ答えが出ていなくても、大丈夫。<br />「何から始めよう」から、お付き合いします。</p>
        <div className="hero-actions"><Link href="/contact" className="button">まずは相談してみる</Link><span className="hero-note">名古屋・愛知の不動産相談<br />株式会社RiGht</span></div>
      </div>
        <div className="jikka-action">
          <a href="#check">実家の売却準備チェック</a>
          <span>無料・全5問</span>
        </div>
      </div>
      <figure className="hero-photo">
        <Image src="/images/service-real-estate.png" alt="木のぬくもりを感じる室内と、窓の外に広がる街並みのイメージ" width={1024} height={572} priority sizes="(max-width: 760px) 100vw, 55vw" />

        <figcaption>住まいのイメージ</figcaption>
      </figure>
    </div></section>
    <div className="heritage-rule" aria-hidden="true" />
    <section className="home-services" id="services" aria-labelledby="services-title"><div className="container">
      <div className="section-topline"><div><p className="eyebrow">WHAT WE DO</p><h2 id="services-title">大きな決断に、<br />小さな相談から。</h2></div><p className="section-description">家や土地の話は、人生の話につながっている。<br />だから私たちは、物件だけでなく、<br />その先にある暮らしまで考えます。</p></div>
      <div className="service-list">{services.map((service) => <article className="service-row" key={service.title}>

        <div className="service-heading"><h3>{service.title}</h3></div>
        <div className="service-text"><h4>{service.lead}</h4><p>{service.body}</p><Link href="/contact" className="text-link">{service.action}</Link></div>
      </article>)}</div>
    </div></section>
    <iframe
      id="check"
      title="実家の売却準備チェック"
      src="/jikka-check.html"
      loading="lazy"
      referrerPolicy="no-referrer"
      width="100%"
      height="850"
      style={{ display: "block", width: "100%", border: 0, scrollMarginTop: 100 }}
    />
    <section className="home-about" id="about" aria-labelledby="about-title"><div className="container">
      <div className="about-grid">
        <figure className="about-photo">
          <Image src="/images/hero-desktop.jpg" alt="落ち着いた室内で、住まいについて話をするイメージ" width={1376} height={580} sizes="(max-width: 760px) 100vw, 50vw" loading="lazy" />

        </figure>
        <div className="about-copy"><p className="eyebrow">THE RiGht WAY</p><h2 id="about-title">いい話も。<br />気になる話も。<br />まっすぐに。</h2><p>不動産は、暮らしの話であり、大切な資産の話。だからこそ、良いことだけでなく、リスクや迷いも正直にお伝えします。お客様の右腕になり、権利を正しく守る。それがRiGhtの変わらない姿勢です。</p><span className="about-signature">On your side. Always.</span></div>
      </div>
      <ul className="about-principles"><li><h3>決断を、急がせない。</h3><p>選ぶために必要な情報を整理し、ご自身が納得できる判断を大切にします。</p></li><li><h3>資産全体から、考える。</h3><p>目の前の売買だけでなく、ご家族やこれからの計画を含めて考えます。</p></li><li><h3>その後も、相談できる。</h3><p>契約が終わった後も、暮らしや不動産の身近な相談先であり続けます。</p></li></ul>
    </div></section>
    <section className="home-journal" aria-labelledby="journal-heading"><div className="container journal-grid">
      <div className="journal-title" aria-hidden="true">THE<span>JOURNAL.</span></div>
      <div className="journal-copy"><p className="eyebrow">不動産コラム</p><h2 id="journal-heading">知っておくと、<br />判断は少し楽になる。</h2><p>売る前に確かめたいこと。買う前に知っておきたいこと。不動産の「よく分からない」をほどくヒントを、実務の視点からお届けします。</p><Link href="/blog" className="text-link">不動産コラムを読む</Link><ul className="journal-topics" aria-label="コラムのテーマ"><li>売却の進め方</li><li>購入と資金計画</li><li>相続・住み替え</li></ul></div>
    </div></section>
    <BlogTeaser />
    <section className="telecom-section" aria-labelledby="telecom-heading"><div className="container telecom-panel">
      <Image src="/images/service-telecom.png" alt="住まいのインターネット利用のイメージ" width={1536} height={1024} sizes="(max-width: 760px) 100vw, 180px" loading="lazy" />
      <div><p className="eyebrow">ALSO, YOUR CONNECTED LIFE.</p><h2 id="telecom-heading">新生活の、つながる準備も。</h2><p>インターネットなどの通信サービスもご相談いただけます。不動産のご相談とあわせて、お気軽にどうぞ。</p></div><Link href="/service/telecom" className="text-link">通信サービスを見る</Link>
    </div></section>
    <section className="contact-band" aria-labelledby="contact-band-title"><div className="container"><div><p className="eyebrow">LET’S TALK.</p><h2 id="contact-band-title">話すことから、<br />次の一歩を。</h2><p>まだ具体的でなくても、お気軽に。<br />今のお気持ちからお聞かせください。</p></div><Link href="/contact" className="button">お問い合わせ</Link></div></section>
  </PageShell>;
}
