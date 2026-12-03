// src/components/top/Header.tsx
"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { NAV_LINKS, CONTACT_HREF } from "@/lib/constants";

export function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  // メニューを開いている間はEscキーで閉じられるようにする
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // メニューを開いている間は背景スクロールを止める
  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMenuOpen]);

  return (
    <header className="sticky top-0 z-50 border-b border-[#25242114] bg-[#F9F8F6]/95 backdrop-blur">
      <Container className="flex h-16 items-center justify-between md:h-20">
        <Link
          href="/"
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F9F8F6]"
          aria-label="RiGht トップページへ"
        >
          <Image
            src="/images/logo-header.png"
            alt="株式会社RiGht"
            width={176}
            height={40}
            priority
            className="h-7 w-auto md:h-8"
          />
        </Link>

        {/* PC用ナビゲーション */}
        <nav
          aria-label="メインメニュー"
          className="hidden items-center gap-5 lg:gap-8 md:flex"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm text-[#68645D] transition-colors hover:text-[#252421] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F9F8F6]"
            >
              {link.label}
            </Link>
          ))}
          <Link
            href={CONTACT_HREF}
            className="inline-flex items-center justify-center rounded-sm bg-[#765F43] px-6 py-3 text-xs text-white transition-colors hover:bg-[#5F4B35] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F9F8F6]"
            aria-label="無料相談・査定に進む"
          >
            無料相談・査定
          </Link>
        </nav>

        {/* スマホ用ハンバーガーボタン */}
        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F9F8F6]"
          aria-label={isMenuOpen ? "メニューを閉じる" : "メニューを開く"}
          aria-expanded={isMenuOpen}
          aria-controls="mobile-menu"
          onClick={() => setIsMenuOpen((prev) => !prev)}
        >
          <svg
            width="22"
            height="16"
            viewBox="0 0 22 16"
            fill="none"
            aria-hidden="true"
          >
            {isMenuOpen ? (
              <>
                <line x1="1" y1="1" x2="21" y2="15" stroke="#252421" strokeWidth="1.5" />
                <line x1="1" y1="15" x2="21" y2="1" stroke="#252421" strokeWidth="1.5" />
              </>
            ) : (
              <>
                <line x1="0" y1="1" x2="22" y2="1" stroke="#252421" strokeWidth="1.5" />
                <line x1="0" y1="8" x2="22" y2="8" stroke="#252421" strokeWidth="1.5" />
                <line x1="0" y1="15" x2="22" y2="15" stroke="#252421" strokeWidth="1.5" />
              </>
            )}
          </svg>
        </button>
      </Container>

      {/* スマホ用メニュー */}
      {isMenuOpen && (
        <nav
          id="mobile-menu"
          aria-label="モバイルメニュー"
          className="border-t border-[#25242114] bg-[#F9F8F6] md:hidden"
        >
          <Container className="flex flex-col gap-6 py-8">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setIsMenuOpen(false)}
                className="text-base text-[#252421] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
              >
                {link.label}
              </Link>
            ))}
            <Button
              href={CONTACT_HREF}
              className="mt-2 w-full"
              ariaLabel="無料相談・査定に進む"
            >
              無料相談・査定
            </Button>
          </Container>
        </nav>
      )}
    </header>
  );
}
