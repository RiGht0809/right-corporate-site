"use client";

import { useEffect } from "react";
import { homeLaunchTime } from "@/lib/home-launch";

export function NewYearHomeRefresh() {
  useEffect(() => {
    let closed = false;
    let timer: number;
    let checking = false;
    const schedule = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(check, delay);
    };
    async function check() {
      if (closed || checking || document.hidden) return;
      const remaining = homeLaunchTime - Date.now();
      if (remaining > 0) {
        schedule(Math.min(remaining, 86_400_000));
        return;
      }
      checking = true;
      try {
        const reply = await fetch("/", { method: "HEAD", cache: "no-store" });
        if (!closed && reply.ok && reply.headers.get("x-right-home") === "2027") {
          window.location.reload();
          return;
        }
      } catch {
        // Retry when connectivity returns or the tab becomes visible again.
      } finally {
        checking = false;
      }
      if (!closed) schedule(15_000);
    }
    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      closed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return null;
}
