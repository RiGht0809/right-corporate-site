// src/components/top/RealEstateShowcase.tsx
import Image from "next/image";
import Link from "next/link";
import { CONTACT_HREF } from "@/lib/constants";

/**
 * TOPページの「不動産事業」セクション。
 * 物件紹介ではなく、RiGhtが提案する暮らし・街・住まい選びの世界観を伝えることを目的とした、
 * 写真を主役にしたブランド表現のセクション。Heroと同じ「左に言葉、右(または下)に写真」の
 * 呼吸を引き継ぎ、ストーリーとしての連続性を持たせている。
 * 通信事業(ServiceEntry)とは意図的に扱いを変えている。
 */
export function RealEstateShowcase() {
  return (
    <section aria-label="不動産事業" className="py-24 md:py-0">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col md:min-h-[92vh] md:flex-row md:items-stretch">
        {/* 写真:暮らしと街の両方を写した1枚を、大きく・トリミング最小限で見せる */}
        <div className="relative aspect-[1024/572] w-full md:aspect-auto md:w-[62%]">
          <Image
            src="/images/service-real-estate.png"
            alt="緑豊かな街並みを望む、木の温もりを感じるリビング。窓辺に置かれた本とコーヒーカップが穏やかな暮らしを表している"
            fill
            sizes="(min-width: 768px) 62vw, 100vw"
            className="object-cover"
          />
        </div>

        {/* テキスト:Heroと同じ左寄せの呼吸で、余白を大きく取って言葉を置く */}
        <div className="flex w-full items-center px-6 py-14 md:w-[38%] md:px-16 md:py-0 lg:px-20">
          <div className="max-w-sm">
            <h2 className="font-display text-2xl leading-[1.6] text-[#252421] md:text-3xl">
              不動産事業
            </h2>
            <p className="mt-6 text-sm leading-[1.9] text-[#68645D] md:text-base">
              売却・購入・相続・住み替え・収益不動産まで。
              <br />
              RiGhtは物件だけではなく、
              <br />
              街や暮らしを含めて最適な選択をご提案します。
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
