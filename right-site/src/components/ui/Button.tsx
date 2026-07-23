// src/components/ui/Button.tsx
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

type ButtonProps = {
  href: string;
  children: ReactNode;
  variant?: "primary" | "text";
  className?: string;
  ariaLabel?: string;
  style?: CSSProperties;
};

/**
 * サイト全体で使う共通ボタン。
 * variant はあえて primary / text の2種類のみに制限し、CTAが増えすぎないようにする。
 */
export function Button({
  href,
  children,
  variant = "primary",
  className = "",
  ariaLabel,
  style,
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center rounded-sm px-8 py-4 text-sm tracking-wide transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F9F8F6]";

  const variants: Record<string, string> = {
    primary:
      "bg-[#765F43] text-[#F9F8F6] hover:bg-[#5F4B35]",
    text: "text-[#252421] underline underline-offset-4 decoration-[#A68A64] hover:text-[#765F43]",
  };

  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      style={style}
      className={`${base} ${variants[variant]} ${className}`}
    >
      {children}
    </Link>
  );
}
