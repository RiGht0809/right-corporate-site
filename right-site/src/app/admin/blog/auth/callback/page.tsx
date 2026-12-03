import type { Metadata } from "next";
import { GoogleBlogCallback } from "./GoogleBlogCallback";

export const metadata: Metadata = {
  title: "Googleログイン | RiGht",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function BlogGoogleCallbackPage() {
  return <main className="mx-auto max-w-lg px-6 py-16">
    <h1 className="text-xl font-semibold">Googleログイン</h1>
    <GoogleBlogCallback />
  </main>;
}
