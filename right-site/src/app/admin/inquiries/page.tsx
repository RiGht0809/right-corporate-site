import type { Metadata } from "next";
import { receiptPattern } from "@/lib/contact-inbox";
import { StaffInbox } from "./StaffInbox";

export const metadata: Metadata = {
  title: "お問い合わせ管理 | RiGht",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

export default async function InquiryAdminPage({ searchParams }: {
  searchParams: Promise<{ receipt?: string | string[]; offset?: string | string[] }>;
}) {
  const { receipt, offset } = await searchParams;
  const normalized = typeof receipt === "string" ? receipt.toUpperCase() : null;
  const validReceipt = normalized !== null && receiptPattern.test(normalized);
  const pageOffset = typeof offset === "string" && /^\d{1,8}$/.test(offset) ? Number(offset) : 0;
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-5 py-10 text-[#252421] sm:px-8 sm:py-16">
      <h1 className="text-2xl font-semibold">お問い合わせ管理</h1>
      {receipt !== undefined && !validReceipt
        ? <p className="mt-5">受付番号の形式を確認してください。 <a href="/admin/inquiries" className="underline">一覧へ戻る</a></p>
        : <StaffInbox key={normalized || pageOffset} receipt={normalized} offset={pageOffset} />}
    </main>
  );
}
