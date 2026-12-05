import type { Metadata } from "next";
import { EmbeddedContactForm } from "@/components/contact/EmbeddedContactForm";

export const metadata: Metadata = {
  title: "相談フォーム",
  robots: { index: false, follow: false },
};

export default function EmbeddedContactPage() {
  return <EmbeddedContactForm />;
}
