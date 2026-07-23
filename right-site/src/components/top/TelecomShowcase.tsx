// src/components/top/TelecomShowcase.tsx
import Image from "next/image";
import Link from "next/link";
import { CONTACT_HREF } from "@/lib/constants";

/**
 * TOPページの「通信事業」セクション。
 * RealEstateShowcaseと同じ設計思想(写真60〜65%・テキスト35〜40%の非対称レイアウト、
 * 左寄せの余白の呼吸)を踏襲し、サイト全体のトーンを統一している。
 * 写真は通信機器そのものではなく、「仕事が止まらない環境」を光の演出で抽象的に表現したもの。
 */
export function TelecomShowcase() {
  return (
    <section aria-label="通信事業" className="py-24 md:py-0">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col md:min-h-[92vh] md:flex-row md:items-stretch">
        {/* 写真:オフィス全体を包む光の演出をそのまま採用。トリミングは行わない */}
        <div className="relative aspect-[1536/1024] w-full md:aspect-auto md:w-[62%]">
          <Image
            src="/images/service-telecom.png"
            alt="柔らかな光のラインがオフィス全体を包み、通信・ネットワークのつながりが仕事を止まらない環境を支えていることを表現している"
            fill
            sizes="(min-width: 768px) 62vw, 100vw"
            className="object-cover"
          />
        </div>

        {/* テキスト:不動産事業セクションと同じ余白・書式で統一 */}
        <div className="flex w-full items-center px-6 py-14 md:w-[38%] md:px-16 md:py-0 lg:px-20">
          <div className="max-w-sm">
            <h2 className="font-display text-2xl leading-[1.6] text-[#252421] md:text-3xl">
              お客様の暮らしを守るために。
            </h2>
            <p className="mt-6 text-sm leading-[1.9] text-[#68645D] md:text-base">
              不動産と通信、二つの事業で支え続けます。
            </p>
            <div className="mt-8">
              <Link
                href={CONTACT_HREF}
                className="text-sm text-[#765F43] underline underline-offset-4 decoration-[#A68A64] transition-colors hover:text-[#5F4B35] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
              >
                無料相談はこちら
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
