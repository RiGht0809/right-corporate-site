import { PageShell } from "@/components/shared/PageShell";
import { Container } from "@/components/ui/Container";
import { generatePageMetadata } from "@/lib/metadata";
import type { BlogReviewTarget } from "@/lib/blog/types";
import { BlogAdminClient } from "./BlogAdminClient";

export const metadata = generatePageMetadata({
  title: "ブログ管理",
  description: "株式会社RiGht ブログ管理画面",
  path: "/admin/blog",
  noIndex: true,
});

type SearchParams = { draftId?: string | string[]; revision?: string | string[]; hash?: string | string[] };

function parseReviewTarget({ draftId, revision, hash }: SearchParams): BlogReviewTarget | null {
  if (typeof draftId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(draftId)
    || typeof revision !== "string" || !/^[1-9]\d{0,9}$/.test(revision) || Number(revision) > 2_147_483_647
    || typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) return null;
  return { draftId, revision: Number(revision), hash };
}

export default async function BlogAdminPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const reviewTarget = parseReviewTarget(params);
  const invalidLink = !reviewTarget && [params.draftId, params.revision, params.hash].some((value) => value !== undefined);
  return (
    <PageShell>
      <section className="py-10 md:py-16">
        <Container>
          <h1 className="font-display text-2xl text-[#252421]">{reviewTarget || invalidLink ? "ブログ原稿の確認" : "ブログ管理"}</h1>
          <p className="mt-4 text-sm leading-[1.9] text-[#68645D]">
            {invalidLink ? "確認用リンクを読み取れませんでした。LINEで届いたリンクを開き直してください。"
              : reviewTarget ? "LINEで届いた原稿を確認し、この版を公開するか選んでください。"
              : "下書きを作成・編集できます。保存した原稿は確認を依頼し、承認した版が公開されます。"}
          </p>
          {!invalidLink && <BlogAdminClient key={reviewTarget ? `${reviewTarget.draftId}:${reviewTarget.revision}:${reviewTarget.hash}` : "cms"} reviewTarget={reviewTarget} />}
        </Container>
      </section>
    </PageShell>
  );
}
