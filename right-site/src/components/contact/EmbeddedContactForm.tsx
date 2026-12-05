"use client";

import { useEffect, useRef } from "react";
import { ContactForm } from "./ContactForm";
import styles from "./ContactForm.module.css";

const demoOrigin = "https://right-city-poster-demo.ito-n0210unaf.chatgpt.site";

export function EmbeddedContactForm() {
  const wrapper = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = wrapper.current;
    if (!element || window.parent === window) return;
    const report = () => window.parent.postMessage({
      type: "right-contact-height", height: Math.ceil(element.getBoundingClientRect().height),
    }, demoOrigin);
    const observer = new ResizeObserver(report);
    observer.observe(element);
    report();
    return () => observer.disconnect();
  }, []);
  return (
    <main ref={wrapper} className={styles.embedded} aria-label="RiGhtの相談フォーム">
      <ContactForm />
    </main>
  );
}
