// src/app/about/page.tsx
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { PageCta } from "@/components/shared/PageCta";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";

export const metadata = generatePageMetadata({
  title: "RiGhtについて",
  description:
    "株式会社RiGhtは「売ること」ではなく、お客様が正しい判断をできるようサポートすることを使命としています。私たちの考え方をご紹介します。",
  path: "/about",
});

const VALUES = [
  {
    title: "良いことだけでなく、リスクも正直に",
    body: "不動産の売却・購入は、メリットの裏にリスクや注意点が必ずあります。契約を急がせるのではなく、判断に必要な情報をすべてお伝えします。",
  },
  {
    title: "資産全体を見据えて考える",
    body: "売却・購入・収益不動産・相続・住み替えは、それぞれ独立した話ではありません。お客様の資産全体を見ながら、最適な選択肢をご提案します。",
  },
  {
    title: "契約後まで伴走する",
    body: "契約はゴールではなく、新しい暮らしや資産運用のスタートです。契約後の暮らしまで見据えたご提案を大切にしています。",
  },
];

export default function AboutPage() {
  return (
    <PageShell>
      <PageIntro
        title="RiGhtについて"
        lead="私たちの仕事は、不動産を売ることではありません。お客様が納得できる判断を、一緒に考えることです。"
      />

      <section className="pb-20 md:pb-28">
        <Container>
          <div className="mx-auto max-w-2xl">
            <ul className="flex flex-col divide-y divide-[#25242114] border-y border-[#25242114]">
              {VALUES.map((value) => (
                <li key={value.title} className="py-8">
                  <h2 className="font-display text-lg text-[#252421] md:text-xl">
                    {value.title}
                  </h2>
                  <p className="mt-3 text-sm leading-[1.9] text-[#68645D] md:text-base">
                    {value.body}
                  </p>
                </li>
              ))}
            </ul>

            <p className="mt-12 text-sm leading-[1.9] text-[#68645D]">
              現在RiGhtでは、AIと行動経済学を活用した意思決定支援サービス「RDS(RiGht
              Decision Scan)」を開発しています。テクノロジーと人の力を組み合わせ、
              より多くの方が納得できる判断をできる社会を目指しています。
            </p>
          </div>
        </Container>
      </section>

      <PageCta title="まずはお気軽にご相談ください。" />
    </PageShell>
  );
}
