import type { ReactNode } from "react";
import { BlogArticleBody } from "@/components/blog/BlogArticleBody";
import { EditorialFigure } from "@/components/blog/EditorialFigure";
import { firstEditorialFigure, readMarkdownFence } from "@/lib/blog/editorial-figure";
import type { BlogPost } from "@/lib/blog/types";

type Topic = "kitchen" | "parcel" | "category";

function topicFor(post: BlogPost): Topic {
  if (/キッチン|流し台/.test(post.title) && /配管/.test(post.content) && /明細/.test(post.content)) return "kitchen";
  if (/住所/.test(post.title) && /地番/.test(post.title) && /登記/.test(post.content)) return "parcel";
  return "category";
}

function Drawing({ label, children, detail = false }: { label: string; children: ReactNode; detail?: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={detail ? "0 0 396 216" : "0 0 320 144"}
      role="img" aria-label={label} className="city-editorial-svg" fill="none" stroke="#17162d"
      strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const yellow = "#dfff35";
const paper = "#f4f0df";
const ink = "#17162d";

function KitchenThumbnail() {
  return (
    <Drawing label="キッチンの正面図。流し台の水栓に印が付いています。">
      <g strokeWidth="1" opacity=".5">
        <path d="M26 120h268M41 22v102m-4-102h8m-8 98h8M60 17h194m-194-3v6m194-6v6" strokeDasharray="3 4"/>
        <path d="M25 128h34m6 0h8m180 0h35"/>
      </g>
      <path d="M51 67h221v7H51zm5 7h210v42H56zm5 42h200v5H61z" fill={paper}/>
      <path d="M128 75v40m67-40v40m1-26h69m-69 13h69M77 82h11m49 0h11m63 0h24m-24 13h24m-24 13h24" strokeWidth="1.5"/>
      <path d="M70 63h78m-75 3h69m58-4h41m-34-2h8m13 0h7"/>
      <path d="M85 64V45c0-12 5-19 15-19s15 7 15 16v5h-6v-5c0-7-3-11-9-11s-9 5-9 14v19z" fill={paper}/>
      <path d="M90 55l15-5 2 4-16 6z" fill={yellow}/>
      <circle cx="99" cy="54" r="16" strokeDasharray="3 4" strokeWidth="1.15"/>
      <path d="M115 50l23-14h27" strokeWidth="1.15"/>
      <text x="171" y="39" stroke="none" fill={ink} fontSize="13" fontWeight="700">水栓</text>
      <path d="M257 37v18m-2-18h4m-4 18h4" strokeWidth="1" opacity=".5"/>
    </Drawing>
  );
}

function AddressThumbnail() {
  return (
    <Drawing label="玄関の門柱に付いた住居番号のプレート。">
      <g strokeWidth="1" opacity=".5">
        <path d="M24 123h266m-244 6h22m9 0h7m131 0h47M39 36v84m-4-84h8m-8 84h8" strokeDasharray="3 4"/>
      </g>
      <path d="M47 62l59-36 62 36-4 6-58-33-56 32z" fill={paper}/>
      <path d="M57 65v53h103V66M70 118V80h25v38m12-40h36v24h-36zm18 0v24m-18-12h36" />
      <path d="M89 96v5m-28 18h40v4H57" strokeWidth="1.4"/>
      <path d="M172 122V52h61v70m-64-70 4-7h61l3 7z" fill={paper}/>
      <g strokeWidth="1" opacity=".6"><path d="M174 88h56m-56 17h56m-42-17v17m25 0v16M235 84h40m-40 25h40m-34-24v23m10-23v23m10-23v23m10-23v23"/></g>
      <rect x="181" y="60" width="43" height="21" rx="2" fill={yellow}/>
      <g fill={ink} stroke="none"><circle cx="185" cy="64" r="1"/><circle cx="220" cy="77" r="1"/>
        <text x="202" y="76" textAnchor="middle" fontSize="16" fontFamily="monospace" fontWeight="700">2-3</text>
      </g>
      <path d="M224 65l20-17h24" strokeWidth="1.15"/>
    </Drawing>
  );
}

function KitchenDetail() {
  return (
    <Drawing detail label="流し台の断面と、排水口の下で排水管がつながる箇所の拡大図。">
      <g strokeWidth="1" opacity=".4"><path d="M14 185h184m-8-144v149M21 53v123m-4-123h8m-8 123h8" strokeDasharray="3 4"/></g>
      <path d="M31 66h152v7H31z" fill={paper}/>
      <path d="M43 73l8 30q1 6 7 6h33v3h14v-3h29q6 0 8-6l8-30"/>
      <path d="M48 74l8 27q1 3 5 3h70q4 0 5-3l8-27" strokeWidth="1.1"/>
      <path d="M150 66V47q0-13-12-13t-12 13v5h4v-5q0-9 8-9t8 9v19" fill={paper}/>
      <path d="M91 111v39a21 21 0 0 0 42 0v-7a5 5 0 0 1 5-5h33v-8h-33a13 13 0 0 0-13 13v7a13 13 0 0 1-26 0v-39" fill={paper}/>
      <path d="M87 126h16v10H87z" fill={yellow}/>
      <path d="M89 129h12m-12 4h12" strokeWidth=".9"/>
      <circle cx="95" cy="131" r="20" strokeWidth="1.25" strokeDasharray="3 4"/>
      <path d="M113 121l117-32m-113 48 112 16" strokeWidth="1.1" strokeDasharray="4 4"/>
      <circle cx="277" cy="119" r="52" fill={paper}/>
      <path d="M268 70v38m17-38v38m-17 20v39m17-39v39" strokeWidth="2.8"/>
      <path d="M262 106h29v23h-29z" fill={yellow}/>
      <path d="M266 109v17m5-17v17m6-17v17m6-17v17m5-17v17" strokeWidth="1.15"/>
      <path d="M291 114l37-25h44m-233 54 3 25h21" strokeWidth="1.3"/>
      <g fill={ink} stroke="none" fontWeight="700" fontSize="16">
        <text x="23" y="44">流し台</text><text x="337" y="81" textAnchor="middle">接続部</text>
        <text x="151" y="187">排水管</text>
      </g>
    </Drawing>
  );
}

function ParcelDetail() {
  return (
    <Drawing detail label="模式図。道路沿いの建物の住所は〇〇町2番3号、その敷地の地番は〇〇町108番2の例。">
      <path d="M19 32h178v123H19z" strokeWidth="1"/>
      <path d="M49 63h72v91H49z" fill={yellow}/>
      <g strokeWidth="1.4">
        <path d="M19 63h178m-148 0v92m27-123v31m45 0v92m30-123v31m0 0v30h46m-178 7h30"/>
        <path d="M19 176h178m-178-11h178" strokeDasharray="6 6" opacity=".55"/>
      </g>
      <path d="M61 80h45v46H94v9H61z" fill={paper}/>
      <path d="M65 84h37v38H90v9H65z" strokeWidth="1" strokeDasharray="2 3"/>
      <path d="M74 136v10h7v-11m-7 11v7" strokeWidth="1.2"/>
      <g strokeWidth="1.25">
        <path d="M89 102h51l32-47h42"/><circle cx="89" cy="102" r="3" fill={ink}/>
        <path d="M112 144h60l15-8h27"/><circle cx="112" cy="144" r="3" fill={ink}/>
      </g>
      <g stroke="none" fill={ink}>
        <text x="58" y="55" fontSize="14">周辺の土地</text>
        <text x="85" y="197" fontSize="15">道路</text>
        <text x="222" y="54" fontSize="16" fontWeight="700">住所の例</text>
        <text x="222" y="80" fontSize="18">〇〇町2番3号</text>
        <text x="222" y="136" fontSize="16" fontWeight="700">地番の例</text>
        <text x="222" y="162" fontSize="18">〇〇町108番2</text>
      </g>
    </Drawing>
  );
}

function CategoryDrawing({ category }: { category: string }) {
  const houses = <><path d="M-26 1 0-18 26 1l-3 4L0-11-23 5z" fill={paper}/><path d="M-20 3v42h40V3m-29 42V22H4v23m4-34h8v9H8z"/></>;
  let subject: ReactNode;
  switch (category) {
    case "売却":
      subject = <><g transform="translate(104 62)">{houses}</g><path d="M154 65h71l15 13-15 13h-71z" fill={yellow}/><circle cx="165" cy="78" r="3"/><path d="M128 76c10-10 24-13 37 2m12-2h34m-34 6h23" strokeWidth="1.4"/></>;
      break;
    case "購入":
      subject = <><g transform="translate(133 57)">{houses}</g><circle cx="148" cy="76" r="34" strokeWidth="3"/><path d="m173 99 25 22 6-7-25-21z" fill={yellow}/></>;
      break;
    case "相続":
      subject = <><path d="M93 50h87v56H93zm7-8h87v58m-78-66h86v59" fill={paper}/><path d="M110 68h50m-50 11h39m-39 10h29" strokeWidth="1.3"/><circle cx="190" cy="65" r="11" fill={yellow}/><path d="M184 74l-18 24 3 5 8-1 1-6 5-1 2-6 9-12"/></>;
      break;
    case "住み替え":
      subject = <><g transform="translate(96 67) scale(.8)">{houses}</g><g transform="translate(217 53)">{houses}</g><path d="M127 80h47v-6l12 9-12 9v-6h-47z" fill={yellow}/></>;
      break;
    case "名古屋・地域情報":
      subject = <><path d="m73 53 53-11 56 10 54-11v63l-54 12-56-10-53 11z" fill={paper}/><path d="M126 42v64m56-54v64m-108-33 50-12 54 12 55-14m-128-20 1 24-18 20m53-46-6 22 12 39m52-60v29l18 25" strokeWidth="1.3"/><circle cx="183" cy="76" r="7" fill={yellow}/></>;
      break;
    default:
      subject = <><path d="M78 44q40-11 76 6 33-17 78-11v62q-41-5-78 10-32-17-76-6z" fill={paper}/><path d="M154 50v61m-68-55q30-6 57 6m-57 5q30-6 57 6m22-10q24-9 50-9m-50 20q24-9 50-9" strokeWidth="1.3"/><path d="M197 40l12-1v26l-6-5-6 7z" fill={yellow}/></>;
  }
  return (
    <Drawing label={category ? `${category}の記事を表す挿絵` : "不動産コラムの資料をまとめた本"}>
      <g strokeWidth="1" opacity=".45"><path d="M49 119h222M61 31v83m-3-83h6m-6 83h6" strokeDasharray="3 4"/></g>
      {subject}
    </Drawing>
  );
}

export function ArticleHeadpiece({ post, showLegacy = true }: { post: BlogPost; showLegacy?: boolean }) {
  const figure = firstEditorialFigure(post.content);
  if (figure) {
    return <div className="city-article-headpiece"><EditorialFigure figure={figure} thumbnail thumbnailLabels={showLegacy} /></div>;
  }
  if (!showLegacy) return null;

  const topic = topicFor(post);
  return (
    <div className="city-article-headpiece" data-topic={topic}>
      {topic === "kitchen" ? <KitchenThumbnail/> : topic === "parcel" ? <AddressThumbnail/> : <CategoryDrawing category={post.category}/>}
    </div>
  );
}

export function CategoryIllustration({ category }: { category: string }) {
  return <div className="city-category-illustration"><CategoryDrawing category={category}/></div>;
}

// Keep the existing Markdown renderer authoritative for every text block. Split
// only at a real heading outside fenced code, never in a list, quote or paragraph.
function articleHeadings(content: string) {
  const headings: { text: string; start: number; after: number }[] = [];
  const lines = content.split("\n");
  let offset = 0;
  let nextTextLine = 0;
  for (const [index, line] of lines.entries()) {
    const start = offset;
    offset += line.length + 1;
    if (index < nextTextLine) continue;
    const fence = readMarkdownFence(lines, index);
    if (fence) {
      nextTextLine = fence.nextIndex;
      continue;
    }
    const match = /^#{1,6}\s+(.+)/.exec(line.trim());
    if (match) {
      const text = match[1].replace(/\s+#+$/, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|`/g, "");
      headings.push({ text, start, after: start + line.length });
    }
  }
  return headings;
}

function ReadingGuide({ title, items, category }: { title: string; items: string[]; category: string }) {
  return (
    <figure className="city-article-figure city-reading-guide" data-topic="reading-guide">
      <CategoryDrawing category={category}/>
      <figcaption>{title}</figcaption>
      <ol>{items.map((item, index) => <li key={index}>{item}</li>)}</ol>
    </figure>
  );
}

export function IllustratedArticleBody({ post }: { post: BlogPost }) {
  const content = post.content.replace(/\r\n?/g, "\n");
  if (firstEditorialFigure(content)) {
    return <div className="city-illustrated-body"><BlogArticleBody content={content} /></div>;
  }

  const headings = articleHeadings(content);
  const topic = topicFor(post);
  const target = topic === "kitchen"
    ? headings.find(({ text }) => /明細|配管/.test(text))
    : topic === "parcel" ? headings.find(({ text }) => /住所|地番/.test(text)) : undefined;
  let split: number;
  let figure: ReactNode;
  if (target) {
    split = target.after;
    figure = (
      <figure className="city-article-figure" data-topic={topic}>
        {topic === "kitchen" ? <KitchenDetail/> : <ParcelDetail/>}
        <figcaption>{topic === "kitchen"
          ? "流し台の下の排水管と接続部の例。工事の明細で、どの部分を交換したのか照らし合わせます。"
          : "住居表示のある地区の模式図。建物の住所と、黄色で示した一筆の土地の地番を見比べます。数字は説明用の例です。"}</figcaption>
      </figure>
    );
  } else {
    split = headings[0]?.start ?? 0;
    const sections = headings.map(({ text }) => text);
    const sources = post.sources.map(({ title }) => title);
    const guide = sections.length ? sections : sources;
    // Unstructured short articles can still identify the actual topic without
    // assigning a technical diagram that the author did not discuss.
    figure = guide.length
      ? <ReadingGuide title={sections.length ? "この記事で扱うこと" : "この記事の参考資料"} items={guide.slice(0, 3)} category={post.category}/>
      : <figure className="city-article-figure city-reading-guide" data-topic="category"><CategoryDrawing category={post.category}/><figcaption>{post.category}</figcaption></figure>;
  }
  return (
    <div className="city-illustrated-body">
      {split > 0 && <BlogArticleBody content={content.slice(0, split)}/>}
      {figure}
      <BlogArticleBody content={content.slice(split)}/>
    </div>
  );
}
