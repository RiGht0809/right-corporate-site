// src/app/privacy/page.tsx
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";
import { COMPANY_NAME, PHONE_NUMBER_DISPLAY } from "@/lib/constants";

export const metadata = generatePageMetadata({
  title: "プライバシーポリシー",
  description: "株式会社RiGhtの個人情報の取り扱いについてのページです。",
  path: "/privacy",
  noIndex: true,
});

const SECTIONS = [
  {
    title: "個人情報の取得",
    body: `${COMPANY_NAME}(以下「当社」といいます)は、お問い合わせフォームやお電話等を通じて、お名前、ご連絡先、ご相談内容などの個人情報を、適法かつ公正な手段によって取得します。`,
  },
  {
    title: "個人情報の利用目的",
    body: "取得した個人情報は、お問い合わせへの回答、無料相談・査定のご案内、不動産取引および通信コンサルティングに関するご提案・ご連絡のために利用します。",
  },
  {
    title: "個人情報の第三者提供",
    body: "当社は、法令に基づく場合を除き、ご本人の同意なく個人情報を第三者に提供することはありません。",
  },
  {
    title: "個人情報の管理",
    body: "当社は、個人情報の漏えい、滅失またはき損の防止その他の個人情報の安全管理のために必要かつ適切な措置を講じます。",
  },
  {
    title: "開示・訂正・削除等のご請求",
    body: "ご本人からの個人情報の開示、訂正、利用停止等のご請求については、下記お問い合わせ先にて対応いたします。",
  },
  {
    title: "お問い合わせ窓口",
    body: `${COMPANY_NAME}\n電話番号:${PHONE_NUMBER_DISPLAY}`,
  },
];

export default function PrivacyPage() {
  return (
    <PageShell>
      <PageIntro title="プライバシーポリシー" />

      <section className="pb-20 md:pb-28">
        <Container>
          <div className="mx-auto flex max-w-2xl flex-col gap-10">
            {SECTIONS.map((section) => (
              <div key={section.title}>
                <h2 className="text-base text-[#252421] md:text-lg">
                  {section.title}
                </h2>
                <p className="mt-3 whitespace-pre-line text-sm leading-[1.9] text-[#68645D]">
                  {section.body}
                </p>
              </div>
            ))}
          </div>
        </Container>
      </section>
    </PageShell>
  );
}
