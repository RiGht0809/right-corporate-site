// src/components/shared/PageShell.tsx
import type { ReactNode } from "react";
import { Header } from "@/components/top/Header";
import { Footer } from "@/components/top/Footer";

/**
 * トップページ以外の全ページで共通利用するシェル。
 * Header/Footerの重複実装を避け、下層ページはこの中にコンテンツを渡すだけにする。
 */
export function PageShell({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main>{children}</main>
      <Footer />
    </>
  );
}
