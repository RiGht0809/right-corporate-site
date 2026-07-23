// src/components/top/Hero.tsx
import Image from "next/image";
import Link from "next/link";
import { Container } from "@/components/ui/Container";
import { COMPANY_NAME, CONTACT_HREF } from "@/lib/constants";

// Hero専用CTA。共通Buttonより横幅を15〜20%程度狭めた専用スタイル(高さはButtonと同じpy-4を維持)。
const heroCtaClass =
  "inline-flex items-center justify-center rounded-sm bg-[#765F43] px-4 py-4 text-sm tracking-wide text-[#F9F8F6] transition-colors duration-200 hover:bg-[#5F4B35] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F9F8F6]";

export function Hero() {
  return (
    <section aria-label="RiGhtからのメッセージ" className="relative">
      <div className="relative h-[85vh] min-h-[560px] w-full overflow-hidden md:h-screen md:min-h-[680px]">
        {/* スマホ用写真:夫婦が中心に収まるクロップ */}
        <Image
          src="/images/hero-mobile.jpg"
          alt="木の温もりを感じるリビングで、ご夫婦が穏やかに会話している様子"
          fill
          priority
          sizes="100vw"
          className="object-cover md:hidden"
        />
        {/* PC用写真:左に余白の壁面、右に人物という構図を活かしたクロップ(担当者側を少し多く見せる) */}
        <Image
          src="/images/hero-desktop.jpg"
          alt="木の温もりを感じるリビングで、ご夫婦がRiGhtの担当者と穏やかに相談している様子"
          fill
          priority
          sizes="100vw"
          className="hidden object-cover object-[60%_center] md:block"
        />

        {/* スマホ:白文字の可読性を保つための下からの黒グラデーション(維持) */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent md:hidden"
        />

        {/* スマホ:下部に配置(人物と重ならない) */}
        <div className="absolute inset-0 flex items-end pb-14 md:hidden">
          <Container>
            <div className="hero-fade-in max-w-md">
              <h1 className="font-display text-[24px] leading-[1.6] text-white">
                正しい選択は、
                <br />
                正しいパートナーから。
              </h1>
              <p className="mt-4 text-sm tracking-wide text-white/90">
                {COMPANY_NAME}
              </p>
              <div className="mt-7">
                <Link href={CONTACT_HREF} className={heroCtaClass} aria-label="無料相談・お問い合わせに進む">
                  無料相談・お問い合わせ
                </Link>
              </div>
            </div>
          </Container>
        </div>

        {/*
          PC:壁面の余白内にコピーを収める。オーバーレイ・背景ボックス・テキストシャドウは使わず、
          チャコールブラック(#24211D)の文字を写真へ直接重ねる。
          コンテナ幅にゆとりを持たせ、「正しいパートナーから。」が2行目で確実に収まるようにする。
        */}
        <div className="absolute inset-0 hidden items-center md:flex">
          <div className="w-full pl-16 lg:pl-24">
            <div className="hero-fade-in max-w-lg">
              <h1 className="font-display whitespace-nowrap text-[37px] leading-[1.6] text-[#24211D]">
                正しい選択は、
                <br />
                正しいパートナーから。
              </h1>
              <p className="mt-5 text-base tracking-wide text-[#24211D]">
                {COMPANY_NAME}
              </p>
              <div className="mt-10">
                <Link href={CONTACT_HREF} className={heroCtaClass} aria-label="無料相談・お問い合わせに進む">
                  無料相談・お問い合わせ
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
