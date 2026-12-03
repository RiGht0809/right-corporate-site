"use client";
export default function BlogError({ reset }: { reset: () => void }) {
  return <section className="mx-auto max-w-3xl px-6 py-24 text-[#252421]">
    <h1 className="text-2xl">記事を読み込めませんでした</h1>
    <p className="mt-5 leading-8">時間をおいて、もう一度お試しください。</p>
    <button onClick={reset} className="mt-8 min-h-11 rounded-sm bg-[#765F43] px-6 py-3 text-white">再読み込み</button>
  </section>;
}
