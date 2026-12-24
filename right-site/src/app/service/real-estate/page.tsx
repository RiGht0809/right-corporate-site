// src/app/service/real-estate/page.tsx
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { PageCta } from "@/components/shared/PageCta";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";

export const metadata = generatePageMetadata({
  title: "不動産事業",
  description:
    "戸建・土地・マンションの売買仲介から、収益不動産、相続、住み替え、投資用不動産のコンサルティングまで。株式会社RiGhtの不動産事業のご案内です。",
  path: "/service/real-estate",
});

const SERVICES = [
  {
    title: "不動産売買仲介",
    body: "戸建・土地・マンションの売買を、査定から契約・引き渡しまでサポートします。",
  },
  {
    title: "収益不動産売買仲介",
    body: "一棟マンション・一棟アパート・区分マンション・オーナーチェンジ物件の売買をサポートします。",
  },
  {
    title: "不動産売却相談・無料査定",
    body: "「今いくらで売れるか」の目安から、売却の進め方までご相談いただけます。",
  },
  {
    title: "不動産購入相談",
    body: "物件探しから資金計画まで、購入前の不安なポイントを一緒に整理します。",
  },
  {
    title: "相続不動産の売却・活用相談",
    body: "相続した不動産をどうするか、売却・賃貸・活用の選択肢をご提案します。",
  },
  {
    title: "住み替えサポート",
    body: "売却と購入のタイミング調整など、住み替え特有の課題をサポートします。",
  },
  {
    title: "投資用不動産コンサルティング",
    body: "収益性やリスクを含めて、投資判断に必要な情報を正直にお伝えします。",
  },
  {
    title: "不動産資産活用コンサルティング",
    body: "保有中の不動産を含めた資産全体の活用方法をご提案します。",
  },
];

export default function RealEstateServicePage() {
  return (
    <PageShell>
      <PageIntro
        title="不動産事業"
        lead="売却・購入・相続・住み替え・収益不動産まで。お客様の状況に合わせて、最適な方法を一緒に考えます。"
      />

      <section className="pb-20 md:pb-28">
        <Container>
          <ul className="grid max-w-3xl grid-cols-1 gap-x-12 gap-y-10 md:grid-cols-2">
            {SERVICES.map((service) => (
              <li key={service.title}>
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

      <PageCta title="どの相談から始めればよいか分からない、という方も大丈夫です。" />
    </PageShell>
  );
}
