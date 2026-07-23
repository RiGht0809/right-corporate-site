// src/app/not-found.tsx
import Link from "next/link";
import { Header } from "@/components/top/Header";
import { Footer } from "@/components/top/Footer";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <>
      <Header />
      <main>
        <section className="py-24 md:py-32">
          <Container>
            <div className="mx-auto max-w-xl text-center">
              <p className="text-sm text-[#68645D]">404</p>
              <h1 className="font-display mt-4 text-2xl text-[#252421] md:text-3xl">
                ページが見つかりませんでした
              </h1>
              <p className="mt-6 text-sm leading-[1.9] text-[#68645D] md:text-base">
                お探しのページは移動または削除された可能性があります。
                お手数ですが、トップページからあらためてお探しください。
              </p>
              <div className="mt-10">
                <Button href="/" ariaLabel="トップページへ戻る">
                  トップページへ戻る
                </Button>
              </div>
              <p className="mt-6 text-sm">
                <Link
                  href="/contact"
                  className="text-[#68645D] underline underline-offset-4 decoration-[#A68A64] hover:text-[#252421] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
                >
                  お問い合わせはこちら
                </Link>
              </p>
            </div>
          </Container>
        </section>
      </main>
      <Footer />
    </>
  );
}
