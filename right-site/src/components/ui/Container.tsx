// src/components/ui/Container.tsx
import type { ReactNode } from "react";

type ContainerProps = {
  children: ReactNode;
  className?: string;
};

/**
 * ページ全体の左右余白と最大幅を統一するラッパー。
 * スマホは読みやすさ優先で余白を抑え、PCでは余白を広く取る。
 */
export function Container({ children, className = "" }: ContainerProps) {
  return (
    <div className={`mx-auto w-full max-w-6xl px-6 md:px-12 lg:px-16 ${className}`}>
      {children}
    </div>
  );
}
