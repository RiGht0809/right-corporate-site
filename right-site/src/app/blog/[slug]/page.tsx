import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/shared/PageShell";
import { PageCta } from "@/components/shared/PageCta";
import { Container } from "@/components/ui/Container";
import { BlogArticleBody } from "@/components/blog/BlogArticleBody";
import { getPublishedPost } from "@/lib/blog";
import { generatePageMetadata } from "@/lib/metadata";

export const dynamic = "force-dynamic";

type BlogPostPageProps = { params: Promise<{ slug: string }> };

function dateLabel(date: string) {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? "" : new Intl.DateTimeFormat("ja-JP", {
    year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Tokyo",
  }).format(value);
}

function safeSourceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: BlogPostPageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) notFound();
  const base = generatePageMetadata({ title: post.title, description: post.excerpt, path: `/blog/${encodeURIComponent(post.slug)}` });
  return {
    ...base,
    openGraph: {
      ...base.openGraph,
      type: "article",
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      section: post.category,
    },
  };
}

export default async function BlogPostPage({ params }: BlogPostPageProps) {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) notFound();
  const isUpdated = dateLabel(post.updatedAt) !== dateLabel(post.publishedAt)
    && Date.parse(post.updatedAt) > Date.parse(post.publishedAt);

  return (
    <PageShell>
      <section className="pb-20 pt-9 md:pb-28 md:pt-12">
        <Container>
          <div className="mx-auto max-w-3xl">
            <nav aria-label="パンくずリスト" className="mb-12 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#68645D] md:mb-16">
              <Link href="/" className="py-1 hover:text-[#765F43]">ホーム</Link>
              <span aria-hidden="true">/</span>
              <Link href="/blog" className="py-1 hover:text-[#765F43]">不動産コラム</Link>
            </nav>

            <article>
              <header className="mb-10 border-b border-[#25242114] pb-9 md:mb-12 md:pb-10">
                <Link href={`/blog?category=${encodeURIComponent(post.category)}`} className="inline-block py-1 text-xs text-[#765F43] underline-offset-4 hover:underline">
                  {post.category}
                </Link>
                <h1 className="mt-5 break-words font-display text-2xl leading-[1.65] text-[#252421] md:text-4xl md:leading-[1.6]">
                  {post.title}
                </h1>
                <p className="mt-6 text-sm leading-[1.9] text-[#68645D] md:text-base">{post.excerpt}</p>
                <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs leading-[1.8] text-[#68645D]">
                  <span>公開 <time dateTime={post.publishedAt}>{dateLabel(post.publishedAt)}</time></span>
                  {isUpdated && <span>更新 <time dateTime={post.updatedAt}>{dateLabel(post.updatedAt)}</time></span>}
                  <span>株式会社RiGht</span>
                </div>
              </header>

              <BlogArticleBody content={post.content} />

              {post.sources.length > 0 && (
                <section aria-labelledby="article-sources" className="mt-12 border-t border-[#25242114] pt-8 md:mt-16">
                  <h2 id="article-sources" className="text-sm font-medium text-[#252421]">参考資料・出典</h2>
                  <ul className="mt-4 space-y-4 text-xs leading-[1.9] text-[#68645D]">
                    {post.sources.map((source, index) => {
                      const href = safeSourceUrl(source.url);
                      return (
                        <li key={`${source.url}-${index}`} className="break-words">
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#765F43] underline underline-offset-4 hover:decoration-[#765F43]">
                              {source.title}<span className="sr-only">（別のタブで開きます）</span>
                            </a>
                          ) : source.title}
                          {dateLabel(source.checkedAt) && <span className="mt-1 block">確認日：{dateLabel(source.checkedAt)}</span>}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </article>

            <div className="mt-12 border-t border-[#25242114] pt-8 md:mt-16">
              <Link href="/blog" className="inline-flex items-center gap-4 py-2 text-sm text-[#765F43] underline-offset-4 hover:underline">
                コラム一覧へ戻る
              </Link>
            </div>
          </div>
        </Container>
      </section>
      <PageCta title="ご自身の場合はどうか、気になったらご相談ください。" />
    </PageShell>
  );
}
