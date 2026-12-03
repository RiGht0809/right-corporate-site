import Link from "next/link";
import { Container } from "@/components/ui/Container";
import type { BlogPost } from "@/lib/blog";
import { getPublishedPosts } from "@/lib/blog";

type BlogTeaserProps = { limit?: number };

function dateLabel(date: string) {
  const value = new Date(date);
  return Number.isNaN(value.getTime())
    ? ""
    : new Intl.DateTimeFormat("ja-JP", {
        year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tokyo",
      }).format(value);
}

export async function BlogTeaser({ limit = 3 }: BlogTeaserProps) {
  let available: BlogPost[] = [];
  let unavailable = false;
  try { available = await getPublishedPosts(); } catch { unavailable = true; }
  const posts = available
    .slice()
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, Math.max(1, Math.min(6, limit)));

  return (
    <section aria-labelledby="blog-teaser-title" className="bg-[#F9F8F6] py-16 md:py-24">
      <Container>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs tracking-[0.15em] text-[#765F43]">不動産コラム</p>
            <h2 id="blog-teaser-title" className="mt-4 font-display text-xl leading-[1.7] text-[#252421] md:text-2xl">
              売る前、買う前に、<br className="sm:hidden" />知っておきたいこと。
            </h2>
          </div>
          <Link href="/blog" className="inline-flex w-fit items-center gap-5 py-2 text-sm text-[#765F43] underline-offset-4 hover:underline">
            コラムを読む
          </Link>
        </div>

        {posts.length > 0 ? (
          <ul className="mt-10 grid gap-x-9 md:grid-cols-3">
            {posts.map((post) => (
              <li key={post.id} className="border-t border-[#25242120]">
                <Link href={`/blog/${encodeURIComponent(post.slug)}`} className="group block py-7">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#68645D]">
                    <time dateTime={post.publishedAt}>{dateLabel(post.publishedAt)}</time>
                    <span className="text-[#765F43]">{post.category}</span>
                  </div>
                  <h3 className="mt-4 text-base leading-[1.8] text-[#252421] group-hover:text-[#765F43] md:text-lg">
                    {post.title}
                  </h3>
                  <p className="mt-3 line-clamp-3 text-sm leading-[1.9] text-[#68645D]">{post.excerpt}</p>
                  <span className="mt-5 inline-block text-xs text-[#765F43]">続きを読む </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-10 border-t border-[#25242120] pt-7">
            <p className="text-sm leading-[1.9] text-[#68645D]">
              {unavailable ? "記事を取得できませんでした。時間をおいて再度ご確認ください。" : "公開中の記事はありません。不動産について気になることは、お気軽にご相談ください。"}
            </p>
          </div>
        )}
      </Container>
    </section>
  );
}
