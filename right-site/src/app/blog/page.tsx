import Link from "next/link";
import { CityCta, CityHero, CityShell, cityPagesLaunched } from "@/components/city/CityPages";
import { ArticleHeadpiece, CategoryIllustration } from "@/components/city/ArticleIllustration";
import "@/components/city/blog.css";
import { PageShell } from "@/components/shared/PageShell";
import { PageIntro } from "@/components/shared/PageIntro";
import { PageCta } from "@/components/shared/PageCta";
import { Container } from "@/components/ui/Container";
import { BLOG_CATEGORIES, getPublishedPosts } from "@/lib/blog";
import { generatePageMetadata } from "@/lib/metadata";

export const dynamic = "force-dynamic";

export const metadata = generatePageMetadata({
  title: "不動産コラム",
  description: "不動産の売却・購入・相続・住み替えで知っておきたいことを、名古屋の株式会社RiGhtが実務の視点からお届けします。",
  path: "/blog",
});

type BlogPageProps = { searchParams?: Promise<{ category?: string | string[] }> };

function dateLabel(date: string) {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? "" : new Intl.DateTimeFormat("ja-JP", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tokyo",
  }).format(value);
}

export default async function BlogPage({ searchParams }: BlogPageProps) {
  const filters = await searchParams;
  const requested = Array.isArray(filters?.category) ? filters.category[0] : filters?.category;
  const selected = BLOG_CATEGORIES.find((category) => category === requested) ?? "";
  const posts = (await getPublishedPosts()).slice().sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const visiblePosts = selected ? posts.filter((post) => post.category === selected) : posts;

  const city = cityPagesLaunched();
  const lead = "売る前、買う前に、知っておきたいこと。売却や購入、相続の迷いを整理するための情報を、RiGhtの実務の視点からお届けします。";
  const cta = "ご自身の場合はどうか、気になったらご相談ください。";
  const listing = (
    <section aria-label="コラム一覧" className={city ? "city-blog-index" : "pb-20 md:pb-28"}>
      <Container>
        <nav aria-label="記事のカテゴリ" className="city-blog-filters flex flex-wrap gap-2 border-b border-[#25242114] pb-8">
          {["", ...BLOG_CATEGORIES].map((category) => (
            <Link
              key={category || "all"}
              href={category ? `/blog?category=${encodeURIComponent(category)}` : "/blog"}
              aria-current={selected === category ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 py-2.5 text-xs transition-colors md:text-sm ${
                selected === category
                  ? "border-[#765F43] bg-[#765F43] text-white"
                  : "border-[#25242120] bg-transparent text-[#68645D] hover:border-[#A68A64] hover:text-[#765F43]"
              }`}
            >
              {category || "すべて"}
            </Link>
          ))}
        </nav>

        {visiblePosts.length > 0 ? (
          <ul className="city-blog-grid mt-2 grid gap-x-10 md:grid-cols-2">
            {visiblePosts.map((post) => (
              <li key={post.id} className="border-b border-[#25242114]">
                <Link href={`/blog/${encodeURIComponent(post.slug)}`} className="group block py-8 md:py-10">
                  <ArticleHeadpiece post={post} showLegacy={city} />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#68645D]">
                    <time dateTime={post.publishedAt}>{dateLabel(post.publishedAt)}</time>
                    <span className="text-[#765F43]">{post.category}</span>
                  </div>
                  <h2 className="mt-4 text-lg leading-[1.8] text-[#252421] group-hover:text-[#765F43] md:text-xl">
                    {post.title}
                  </h2>
                  <p className="mt-4 line-clamp-3 text-sm leading-[1.9] text-[#68645D]">{post.excerpt}</p>
                  <span className="mt-5 inline-flex items-center gap-4 text-xs text-[#765F43]">続きを読む</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="city-blog-empty mx-auto max-w-2xl py-16 text-center md:py-24">
            {city && <CategoryIllustration category={selected} />}
            <h2 className="font-display text-lg leading-[1.8] text-[#252421]">
              {selected ? `${selected}の公開記事はありません。` : "公開中の記事はありません。"}
            </h2>
            <p className="mt-4 text-sm leading-[1.9] text-[#68645D]">
              ご自身の不動産について、知りたいことや迷っていることがあれば、RiGhtへお気軽にご相談ください。
            </p>
            {selected && (
              <Link href="/blog" className="mt-7 inline-block py-2 text-sm text-[#765F43] underline underline-offset-4">すべての記事を見る</Link>
            )}
          </div>
        )}
      </Container>
    </section>
  );

  if (city) {
    return (
      <CityShell page="blog">
        <CityHero art="journal" label="不動産コラム" title={<>家のこと、<br />街のこと。</>} lead={lead} />
        {listing}
        <CityCta text={cta} />
      </CityShell>
    );
  }

  return (
    <PageShell>
      <PageIntro title="不動産コラム" lead={lead} />
      {listing}
      <PageCta title={cta} />
    </PageShell>
  );
}
