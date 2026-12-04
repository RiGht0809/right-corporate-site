import { CityCta, CityHero, CityShell, cityPagesLaunched } from "@/components/city/CityPages";
// src/app/about/page.tsx
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { PageCta } from "@/components/shared/PageCta";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";

export const dynamic = "force-dynamic";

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
  if (cityPagesLaunched()) {
    return (
      <CityShell page="about">
        <CityHero
          label="RiGhtについて"
          title={<>お客様の右腕になり、<br />権利を正しく守る。</>}
          lead="RiGht（ライト）は、あま市・名古屋市で家や土地の売買をお手伝いする不動産仲介会社です。社名には「右」「権利」「正しい」という三つの意味を重ねました。"
          illustration="consultation"
        />
        <section className="city-content city-split" aria-labelledby="city-about-approach">
          <h2 className="city-subtitle" id="city-about-approach">不動産の相談で、<br />私たちが大切にすること。</h2>
          <div className="city-prose">
            <p>「実家を売ったら、いくらになりますか」。そう聞かれたときには、査定額とあわせて、費用を引くと手元にいくら残りそうかをお伝えします。手放すか迷っている方とは、家を残す場合の手入れや費用も一緒に考えます。</p>
            <p>家を買うときも、日当たりや間取りの良さと同じように、先々の修繕や契約で気をつけたい点まで率直にお話しします。お客様が「うちはこうしよう」と納得して決められることを大切にしています。</p>
          </div>
        </section>
        <section className="city-band" aria-labelledby="city-about-values">
          <div className="city-content city-split">
            <h2 className="city-subtitle" id="city-about-values">RiGhtの仲介方針</h2>
            <ul className="city-values">
              {VALUES.map((value) => (
                <li key={value.title}><h3>{value.title}</h3><p className="city-prose">{value.body}</p></li>
              ))}
            </ul>
          </div>
        </section>
        <section className="city-content city-split" aria-labelledby="city-about-rds">
          <h2 className="city-subtitle" id="city-about-rds">意思決定を支える取り組み</h2>
          <div className="city-prose">
            <p>現在RiGhtでは、AIと行動経済学を活用した意思決定支援サービス「RDS（RiGht Decision Scan）」を開発しています。テクノロジーと人の力を組み合わせ、より多くの方が納得して判断できる社会を目指しています。</p>
            <a className="city-inline-link" href="/company">会社概要・所在地を見る <span aria-hidden="true">↗</span></a>
          </div>
        </section>
        <CityCta />
      </CityShell>
    );
  }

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
