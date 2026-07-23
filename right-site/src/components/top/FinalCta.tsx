// src/components/top/FinalCta.tsx
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import {
  BUSINESS_HOURS,
  CLOSED_DAY,
  CONTACT_HREF,
  PHONE_NUMBER_DISPLAY,
  PHONE_NUMBER_TEL,
} from "@/lib/constants";

export function FinalCta() {
  return (
    <section aria-label="お問い合わせ" className="bg-[#F1EEE7] py-20 md:py-28">
      <Container>
        <div className="mx-auto max-w-xl text-center">
          <h2 className="font-display text-xl leading-[1.7] text-[#252421] md:text-2xl">
            まだ、売るか買うか
            <br />
            決まっていなくても大丈夫です。
          </h2>
          <p className="mt-6 text-sm leading-[1.9] text-[#68645D] md:text-base">
            まずは現在の状況やお悩みをお聞かせください。
            <br />
            無理な営業はせず、必要な選択肢を整理してお伝えします。
          </p>

          <div className="mt-10">
            <Button href={CONTACT_HREF} ariaLabel="無料相談・査定を申し込む">
              無料相談・査定を申し込む
            </Button>
          </div>

          <div className="mt-10 border-t border-[#25242133] pt-8 text-sm text-[#68645D]">
            <a
              href={`tel:${PHONE_NUMBER_TEL}`}
              className="text-base text-[#252421] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
            >
              {PHONE_NUMBER_DISPLAY}
            </a>
            <p className="mt-2">
              営業時間 {BUSINESS_HOURS}(定休日:{CLOSED_DAY})
            </p>
          </div>
        </div>
      </Container>
    </section>
  );
}
