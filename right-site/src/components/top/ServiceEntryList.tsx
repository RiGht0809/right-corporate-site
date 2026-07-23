// src/components/top/ServiceEntryList.tsx
import { Container } from "@/components/ui/Container";
import { ServiceEntry } from "./ServiceEntry";

/**
 * 通信事業の紹介セクション。
 * 不動産事業(RealEstateShowcase)はブランドの中心となるため、page.tsx側で
 * Hero直後に単独配置している。こちらはこれまで通りのServiceEntryを使用(変更なし)。
 */
export function ServiceEntryList() {
  return (
    <section aria-label="通信事業" className="pb-20 md:pb-28">
      <Container>
        <ServiceEntry
          size="default"
          title="通信事業"
          description="法人向けのインターネット回線・OA機器・通信コストの見直しを支援します。"
          href="/service/telecom"
          imageAlt="オフィスの通信環境"
        />
      </Container>
    </section>
  );
}
