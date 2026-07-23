// src/components/top/ServiceEntry.tsx
import Link from "next/link";

type ServiceEntryProps = {
  title: string;
  description: string;
  href: string;
  imageAlt: string;
  size?: "large" | "default";
};

/**
 * 事業紹介の入口バナー。
 * size="large" は不動産事業(メイン事業)用、size="default" は通信事業用に、
 * 同じコンポーネントを使い回しつつ視覚的な優先度を変える。
 */
export function ServiceEntry({
  title,
  description,
  href,
  imageAlt,
  size = "default",
}: ServiceEntryProps) {
  const heightClass = size === "large" ? "aspect-[4/3] md:aspect-[21/9]" : "aspect-[16/9]";

  return (
    <Link
      href={href}
      className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F9F8F6]"
    >
      {/*
        写真プレースホルダー。後日 next/image に差し替える。
        推奨: /public/images/service-real-estate.jpg, /public/images/service-telecom.jpg
        <Image src="..." alt={imageAlt} fill className="object-cover" />
      */}
      <div
        role="img"
        aria-label={imageAlt}
        className={`relative w-full bg-[#E9E4D8] transition-opacity duration-200 group-hover:opacity-90 ${heightClass}`}
      />
      <div className="mt-5">
        <h3
          className={`text-[#252421] ${
            size === "large" ? "font-display text-xl md:text-2xl" : "text-base md:text-lg"
          }`}
        >
          {title}
        </h3>
        <p className="mt-2 max-w-md text-sm leading-[1.8] text-[#68645D]">
          {description}
        </p>
      </div>
    </Link>
  );
}
