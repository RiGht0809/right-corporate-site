// src/components/shared/PageCta.tsx
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { CONTACT_HREF } from "@/lib/constants";

type PageCtaProps = {
  title?: string;
};

export function PageCta({
  title = "まずは無料相談から始めませんか。",
}: PageCtaProps) {
  return (
    <section aria-label="お問い合わせ導線" className="bg-[#F1EEE7] py-16 md:py-20">
      <Container>
        <div className="mx-auto max-w-xl text-center">
          <p className="font-display text-lg leading-[1.7] text-[#252421] md:text-xl">
            {title}
          </p>
          <div className="mt-8">
            <Button href={CONTACT_HREF} ariaLabel="無料相談・査定に進む">
              無料相談・査定
            </Button>
          </div>
        </div>
      </Container>
    </section>
  );
}
