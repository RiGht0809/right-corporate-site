"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function CityMenu({ children }: { children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const button = trigger.current;
    const dialog = panel.current;
    if (!button || !dialog || typeof dialog.showModal !== "function") return;
    return connectMenu(button, dialog);
  }, []);

  return (
    <>
      <button ref={trigger} type="button" className="city-menu-toggle" hidden
        aria-label="メニューを開く" aria-controls="city-drawer" aria-expanded="false" aria-haspopup="dialog">
        <span aria-hidden="true" />
      </button>
      <dialog ref={panel} id="city-drawer" aria-label="メニュー" className="city-drawer">
        <div className="city-menu-panel">
          <button type="button" className="city-menu-close" aria-label="メニューを閉じる">閉じる <span aria-hidden="true">×</span></button>
          {children}
        </div>
      </dialog>
    </>
  );
}

function connectMenu(button: HTMLButtonElement, dialog: HTMLDialogElement) {
  const desktop = window.matchMedia("(min-width: 801px)");
  const mast = button.closest("header");
  const show = () => {
    if (dialog.open || desktop.matches) return;
    dialog.showModal();
    button.setAttribute("aria-expanded", "true");
    dialog.querySelector("button")?.focus({ preventScroll: true });
  };
  const reset = () => button.setAttribute("aria-expanded", "false");
  const dismiss = (event: MouseEvent) => {
    const item = event.target;
    if (item === dialog || (item instanceof Element && item.closest("a,button"))) dialog.close();
  };
  const resize = () => {
    if (desktop.matches && dialog.open) {
      dialog.close();
      mast?.querySelector<HTMLAnchorElement>(".city-desktop-nav a")?.focus({ preventScroll: true });
    }
  };
  button.addEventListener("click", show);
  dialog.addEventListener("close", reset);
  dialog.addEventListener("click", dismiss);
  desktop.addEventListener("change", resize);
  mast?.classList.add("city-has-menu");
  button.hidden = false;
  return () => {
    button.removeEventListener("click", show);
    dialog.removeEventListener("close", reset);
    dialog.removeEventListener("click", dismiss);
    desktop.removeEventListener("change", resize);
    mast?.classList.remove("city-has-menu");
    button.hidden = true;
  };
}
