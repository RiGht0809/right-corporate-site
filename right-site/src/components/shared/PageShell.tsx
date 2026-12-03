"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ADDRESS, COMPANY_NAME, PHONE_NUMBER_DISPLAY, PHONE_NUMBER_TEL, REAL_ESTATE_LICENSE } from "@/lib/constants";

const navItems = [
  { href: "/#services", label: "できること" },
  { href: "/about", label: "RiGhtについて" },
  { href: "/blog", label: "不動産コラム" },
];

export function PageShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setMenuOpen(false); menuButton.current?.focus(); }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [menuOpen]);

  return (
    <div className="right-american">
      <a href="#main-content" className="skip-link">本文へ移動</a>
      <header className="site-header">
        <div className="container header-inner">
          <Link href="/" className="brand-link" aria-label="株式会社RiGht ホーム">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/logo-header.png" alt="株式会社RiGht" width="2092" height="476" />
          </Link>
          <nav aria-label="メインナビゲーション" className="desktop-nav">
            {navItems.map((item) => <Link key={item.href} href={item.href}>{item.label}</Link>)}
            <Link href="/contact" className="nav-contact">お問い合わせ</Link>
          </nav>
          <button ref={menuButton} type="button" aria-expanded={menuOpen} aria-controls="mobile-navigation" aria-label={menuOpen ? "メニューを閉じる" : "メニューを開く"} className="menu-toggle" onClick={() => setMenuOpen((open) => !open)}>
            {menuOpen ? "CLOSE" : "MENU"}<span aria-hidden="true" className="menu-icon"><i /><i /></span>
          </button>
        </div>
        {menuOpen && <nav id="mobile-navigation" aria-label="モバイルナビゲーション" className="mobile-nav">
          {navItems.map((item) => <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>{item.label}</Link>)}
          <Link href="/contact" onClick={() => setMenuOpen(false)}>お問い合わせ</Link>
        </nav>}
      </header>
      <main id="main-content" tabIndex={-1}>{children}</main>
      <footer className="site-footer" id="company"><div className="container">
        <div className="footer-top">
          <div>
            <Link href="/" className="footer-brand" aria-label="株式会社RiGht ホーム">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/logo-header.png" alt="RiGht" width="2092" height="476" loading="lazy" />
            </Link>
            <p className="footer-tagline">不動産の、その先まで。</p>
            <p className="footer-description">暮らしのことも、大切な資産のことも。<br />お客様の右腕として、一緒に考えます。</p>
          </div>
          <div className="footer-company">
            <h2>{COMPANY_NAME}</h2>
            <address>{ADDRESS.postalCode}<br />{ADDRESS.line1}<br />{ADDRESS.line2}</address>
            <a href={`tel:${PHONE_NUMBER_TEL}`} className="footer-phone">{PHONE_NUMBER_DISPLAY}</a>
            <p className="footer-hours">受付 9:00–18:00 ／ 水曜定休</p>
            <p className="footer-license">宅地建物取引業免許 {REAL_ESTATE_LICENSE}</p>
          </div>
        </div>
        <div className="footer-bottom">
          <nav aria-label="フッターナビゲーション" className="footer-links">
            <Link href="/#services">事業のご案内</Link><Link href="/company">会社概要</Link><Link href="/service/real-estate">不動産事業</Link><Link href="/service/telecom">通信事業</Link><Link href="/blog">不動産コラム</Link><Link href="/contact">お問い合わせ</Link><Link href="/privacy">個人情報の取扱い</Link>
          </nav>
          <small className="copyright">© 2026 RiGht Inc. All Rights Reserved.</small>
        </div>
      </div></footer>
    </div>
  );
}
