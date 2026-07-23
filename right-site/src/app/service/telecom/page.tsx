// src/app/service/telecom/page.tsx
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { PageCta } from "@/components/shared/PageCta";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";

export const metadata = generatePageMetadata({
  title: "通信事業",
  description:
    "法人向けのインターネット回線提案、OA・通信機器提案、通信コスト削減、オフィス通信環境の最適化まで。株式会社RiGhtの通信事業のご案内です。",
  path: "/service/telecom",
});

const SERVICES = [
  {
    title: "インターネット回線の提案",
    body: "オフィスの規模や用途に合わせた回線プランをご提案します。",
  },
  {
    title: "OA機器・通信機器の提案",
    body: "複合機・電話機など、業務に必要な機器選定をサポートします。",
  },
  {
    title: "通信コスト削減",
    body: "現在ご利用中の通信費用を見直し、無駄なコストを整理します。",
  },
  {
    title: "オフィス通信環境の最適化",
    body: "働き方や拠点構成に合わせて、通信環境全体を最適化します。",
  },
  {
    title: "通信インフラ導入支援",
    body: "新規オフィス開設・移転時の通信インフラ導入をサポートします。",
  },
];

export default function TelecomServicePage() {
  return (
    <PageShell>
      <PageIntro
        title="通信事業"
        lead="法人向けのインターネット回線・OA機器・通信コストの見直しを支援します。"
      />

      <section className="pb-20 md:pb-28">
        <Container>
          <ul className="flex max-w-2xl flex-col divide-y divide-[#25242114] border-y border-[#25242114]">
            {SERVICES.map((service) => (
              <li key={service.title} className="py-6">
                <h2 className="text-base text-[#252421] md:text-lg">
                  {service.title}
                </h2>
                <p className="mt-2 text-sm leading-[1.9] text-[#68645D]">
                  {service.body}
                </p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <PageCta title="通信コストの見直しも、無料でご相談いただけます。" />
    </PageShell>
  );
}
