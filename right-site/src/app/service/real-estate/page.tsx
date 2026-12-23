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
    topic: "売却",
    body: "まずは住所と、いつ頃までに売りたいかをお聞かせください。査定の目安をお伝えし、手元に残る金額と売り出す時期を一緒に考えます。",
  },
  {
    title: "不動産購入相談",
    topic: "購入",
    body: "希望エリアと毎月の支払額から条件を整理し、内見へ進みます。気になる物件があれば、掲載ページだけでもご相談いただけます。",
  },
  {
    title: "相続不動産の売却・活用相談",
    topic: "相続",
    body: "所在地と現在の使い方を伺い、売却・賃貸・保有を比較します。資料がそろう前でも、分かっている範囲からご相談いただけます。",
  },
  {
    title: "住み替えサポート",
    topic: "住み替え",
    body: "引っ越しの希望時期と現在のお住まいのローン残高をもとに、先に売る場合・先に買う場合の資金と日程を整理します。",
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
                {service.topic && <a className="text-link" href={`/contact?topic=${service.topic}#form`}>{service.topic}について相談する</a>}
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <PageCta title="どの相談から始めればよいか分からない、という方も大丈夫です。" />
    </PageShell>
  );
}
