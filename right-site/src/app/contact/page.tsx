// src/app/contact/page.tsx
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { ContactFormEmbed } from "@/components/contact/ContactFormEmbed";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";
import {
  BUSINESS_HOURS,
  CLOSED_DAY,
  CLOSED_DAY_NOTE,
  PHONE_NUMBER_DISPLAY,
  PHONE_NUMBER_TEL,
} from "@/lib/constants";

export const metadata = generatePageMetadata({
  title: "無料相談・査定のお問い合わせ",
  description:
    "不動産の売却・購入・相続・住み替え、収益不動産、通信コストのご相談まで。株式会社RiGhtへの無料相談・査定のお申し込みはこちらから。",
  path: "/contact",
});

export default function ContactPage() {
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
