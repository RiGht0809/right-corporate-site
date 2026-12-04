import { CityHero, CityShell, cityPagesLaunched } from "@/components/city/CityPages";
import "@/components/city/brokerage-inserts.css";
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { ContactFormEmbed } from "@/components/contact/ContactFormEmbed";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";
import {
  BUSINESS_HOURS,
  CLOSED_DAY,
  CLOSED_DAY_NOTE,
  GOOGLE_FORM_EMBED_URL,
  PHONE_NUMBER_DISPLAY,
  PHONE_NUMBER_TEL,
} from "@/lib/constants";

export const dynamic = "force-dynamic";

export const metadata = generatePageMetadata({
  title: "無料相談・査定のお問い合わせ",
  description:
    "不動産の売却・購入・相続・住み替え、収益不動産、通信コストのご相談まで。株式会社RiGhtへの無料相談・査定のお申し込みはこちらから。",
  path: "/contact",
});

export default function ContactPage() {
  if (cityPagesLaunched()) {
    return (
      <CityShell page="contact">
        <CityHero
          label="お問い合わせ・無料査定"
          title={<>まずは、<br />聞かせてください。</>}
          lead="まだ売るか決めていない。買いたい地域が決まっていない。そんな段階からご相談いただけます。不動産や通信にまつわるご質問を、フォームまたはお電話でお聞かせください。"
        />
        <div className="city-content">
          <section className="city-contact-details" aria-labelledby="city-contact-phone">
            <h2 className="city-subtitle" id="city-contact-phone">お電話でのご相談</h2>
            <div>
              <a href={`tel:${PHONE_NUMBER_TEL}`}>{PHONE_NUMBER_DISPLAY}</a>
              <p>受付 {BUSINESS_HOURS} ／ {CLOSED_DAY}定休<br />{CLOSED_DAY_NOTE}</p>
            </div>
          </section>
          <div className="city-door-divider" aria-hidden="true">
            <svg viewBox="0 0 78 62" width="78" height="62" fill="none" focusable="false">
              <g stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
                <path d="M0 58h11m56 0h11M10 55v6m58-6v6" />
                <path d="M12 58V4h2.5v54z" />
                <path d="M12 4a54 54 0 0 1 54 54" strokeWidth=".8" />
                <circle cx="12" cy="58" r="1.5" fill="currentColor" />
              </g>
            </svg>
          </div>
          <section className="city-form" id="form" aria-labelledby="city-contact-form">
            <h2 className="city-subtitle" id="city-contact-form">相談フォーム</h2>
            <a className="city-inline-link" href={GOOGLE_FORM_EMBED_URL.split("?")[0]} target="_blank" rel="noopener noreferrer">フォームを別のタブで開く <span aria-hidden="true">↗</span></a>
            <ContactFormEmbed />
          </section>
        </div>
      </CityShell>
    );
  }

  return (
    <PageShell>
      <PageIntro
        title="無料相談・査定"
        lead="不動産のこと、通信のこと、まだ漠然としたお悩みでも構いません。下記フォームより、現在の状況をお聞かせください。"
      />

      <section className="pb-20 md:pb-28">
        <Container>
          <div className="mx-auto max-w-2xl">
            <ContactFormEmbed />

            <div className="mt-12 border-t border-[#25242114] pt-8 text-sm leading-[1.9] text-[#68645D]">
              <p>お電話でのご相談も承っております。</p>
              <a
                href={`tel:${PHONE_NUMBER_TEL}`}
                className="mt-2 block text-lg text-[#252421] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
              >
                {PHONE_NUMBER_DISPLAY}
              </a>
              <p className="mt-2">
                営業時間 {BUSINESS_HOURS}(定休日:{CLOSED_DAY})
              </p>
              <p className="mt-1">{CLOSED_DAY_NOTE}</p>
            </div>
          </div>
        </Container>
      </section>
    </PageShell>
  );
}
