// src/components/top/BrandMessage.tsx
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";

export function BrandMessage() {
  return (
    <section aria-label="RiGhtという名前に込めた想い" className="py-[75px] md:py-32">
      <Container>
        {/* ブランドステートメント:装飾を排し、余白と行間だけで「読ませる」構成にする */}
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm tracking-[0.2em] text-[#68645D]">RiGht</p>

          <p className="font-display mt-10 text-[22px] leading-[2.1] text-[#252421] md:text-[28px] md:leading-[2.15]">
            RiGhtという名前には、
            <br />
            3つの想いがあります。
          </p>

          <p className="font-display mt-14 text-[19px] leading-[2.3] text-[#252421] md:mt-16 md:text-[23px] md:leading-[2.3]">
            「正しいこと。」
            <br />
            「権利を守ること。」
            <br />
            そして、
            <br />
            「お客様の右腕であり続けること。」
          </p>

          <p className="font-display mt-14 text-[19px] leading-[2.3] text-[#252421] md:mt-16 md:text-[23px] md:leading-[2.3]">
            私たちは、その想いを
            <br />
            一つひとつの仕事で
            <br />
            形にしていきます。
          </p>
        </div>

        {/* トップページではRDSの記載は行わず、ブランドステートメントの余韻を優先。RDSは/aboutページに記載済み */}
        <div className="mx-auto mt-24 max-w-md text-center md:mt-28">
          <Button href="/about" variant="text" ariaLabel="RiGhtについて詳しく見る">
            RiGhtについて詳しく見る
          </Button>
        </div>
      </Container>
    </section>
  );
}
