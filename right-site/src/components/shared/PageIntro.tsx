// src/components/shared/PageIntro.tsx
import { Container } from "@/components/ui/Container";

type PageIntroProps = {
  title: string;
  lead?: string;
};

export function PageIntro({ title, lead }: PageIntroProps) {
  return (
    <section className="py-16 md:py-24">
      <Container>
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl leading-[1.6] text-[#252421] md:text-3xl">
            {title}
          </h1>
          {lead && (
            <p className="mt-6 text-sm leading-[1.9] text-[#68645D] md:text-base">
              {lead}
            </p>
          )}
        </div>
      </Container>
    </section>
  );
}
