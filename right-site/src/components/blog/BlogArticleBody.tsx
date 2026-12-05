import type { ReactNode } from "react";
import { EditorialFigure } from "@/components/blog/EditorialFigure";
import { isMarkdownFenceOpening, parseEditorialFigure, readMarkdownFence } from "@/lib/blog/editorial-figure";

type BlogArticleBodyProps = { content: string };

/** Markdown links are data. Never allow a script or an unsafe URL scheme. */
function safeLink(value: string): string | null {
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  if (value.startsWith("#")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function inline(text: string): ReactNode[] {
  const pattern = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  const result: ReactNode[] = [];
  let offset = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > offset) result.push(text.slice(offset, match.index));
    const key = `${match.index}-${result.length}`;
    if (match[1] !== undefined) {
      result.push(
        <strong key={key} className="font-semibold text-[#252421]">
          {match[1]}
        </strong>,
      );
    } else if (match[2] !== undefined) {
      result.push(
        <code key={key} className="rounded bg-[#F1EEE7] px-1.5 py-0.5 text-[0.9em]">
          {match[2]}
        </code>,
      );
    } else {
      const href = safeLink(match[4]);
      result.push(
        href ? (
          <a
            key={key}
            href={href}
            className="break-words text-[#765F43] underline decoration-[#A68A6480] underline-offset-4 hover:decoration-[#765F43]"
          >
            {match[3]}
          </a>
        ) : (
          <span key={key}>{match[3]}</span>
        ),
      );
    }
    offset = pattern.lastIndex;
  }
  if (offset < text.length) result.push(text.slice(offset));
  return result;
}

/**
 * A small, deliberately HTML-free Markdown renderer for editorial articles.
 * React escapes text, including any HTML found in imported or generated copy.
 */
export function BlogArticleBody({ content }: BlogArticleBodyProps) {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  const isSpecial = (at: number) =>
    /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|(?:---+|\*\*\*+)\s*$)/.test(lines[at].trim())
    || isMarkdownFenceOpening(lines[at]);

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }
    const key = `block-${index}`;
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const text = heading[2].replace(/\s+#+$/, "");
      blocks.push(
        heading[1].length <= 2 ? (
          <h2
            key={key}
            className="!mb-5 !mt-12 font-display text-xl leading-[1.7] text-[#252421] md:text-2xl"
          >
            {inline(text)}
          </h2>
        ) : (
          <h3
            key={key}
            className="!mb-4 !mt-9 text-lg font-semibold leading-[1.8] text-[#252421]"
          >
            {inline(text)}
          </h3>
        ),
      );
      index += 1;
      continue;
    }

    const fence = readMarkdownFence(lines, index);
    if (fence) {
      index = fence.nextIndex;
      if (fence.isEditorialFigure) {
        const figure = fence.closed ? parseEditorialFigure(fence.body) : null;
        blocks.push(figure ? (
          <EditorialFigure key={key} figure={figure} />
        ) : (
          <p key={key} className="text-sm">この図解は現在表示できません。</p>
        ));
      } else {
        blocks.push(
          <pre key={key} className="overflow-x-auto rounded-sm bg-[#F1EEE7] p-5 text-sm leading-[1.8]">
            <code>{fence.body}</code>
          </pre>,
        );
      }
      continue;
    }

    if (/^(?:---+|\*\*\*+)\s*$/.test(line)) {
      blocks.push(<hr key={key} className="!my-10 border-[#25242114]" />);
      index += 1;
      continue;
    }

    const unordered = /^[-*+]\s+/.test(line);
    const ordered = /^(\d+)[.)]\s+/.exec(line);
    if (unordered || ordered) {
      const items: string[] = [];
      const itemPattern = unordered ? /^[-*+]\s+(.+)$/ : /^\d+[.)]\s+(.+)$/;
      while (index < lines.length) {
        const item = itemPattern.exec(lines[index].trim());
        if (!item) break;
        items.push(item[1]);
        index += 1;
      }
      const children = items.map((item, itemIndex) => (
        <li key={itemIndex} className="pl-1 marker:text-[#765F43]">
          {inline(item)}
        </li>
      ));
      blocks.push(
        unordered ? (
          <ul key={key} className="list-disc space-y-2 pl-6">{children}</ul>
        ) : (
          <ol key={key} start={Number(ordered![1])} className="list-decimal space-y-2 pl-6">
            {children}
          </ol>
        ),
      );
      continue;
    }

    if (/^>/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>/.test(lines[index].trim())) {
        quote.push(lines[index++].trim().replace(/^>\s?/, ""));
      }
      blocks.push(
        <blockquote key={key} className="border-l-2 border-[#A68A64] pl-5 text-[#68645D]">
          <p>{inline(quote.join(" "))}</p>
        </blockquote>,
      );
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length && lines[index].trim() && !isSpecial(index)) {
      paragraph.push(lines[index++].trim());
    }
    blocks.push(<p key={key}>{inline(paragraph.join(" "))}</p>);
  }

  return (
    <div className="space-y-6 break-words text-base leading-[2.05] text-[#4F4B45] md:text-base">
      {blocks}
    </div>
  );
}
