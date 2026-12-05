type FigureFill = "ink" | "paper" | "focus" | "none";

export type EditorialFigureSpec = {
  alt: string;
  caption: string;
  paths: { d: string; fill?: FigureFill; dashed?: boolean }[];
  labels: { x: number; y: number; text: string }[];
};

function record(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.keys(value).every((field) => fields.includes(field));
}

function plainText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || Array.from(text).length > max || /[<>\u0000-\u001f\u007f]/.test(text)) return null;
  return text;
}

function bounded(value: unknown, max: number, min = 0): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

const groupLengths = new Map([
  ["M", 2], ["L", 2], ["H", 1], ["V", 1], ["C", 6], ["Q", 4], ["A", 7], ["Z", 0],
]);

// Absolute coordinates keep both endpoints and Bézier control points within
// the editorial canvas. Each subpath begins with M; arcs have explicit flags.
function pathData(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1024) return null;
  const d = value.trim();
  if (d[0] !== "M") return null;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let drawn = false;
  for (const match of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const [, command, args] = match;
    const size = groupLengths.get(command);
    if (size === undefined) return null;
    if (command === "Z") {
      if (args.trim()) return null;
      x = startX;
      y = startY;
      continue;
    }
    const input = args.trim();
    if (!input || /,\s*,/.test(input)) return null;
    const tokens = input.split(/[\s,]+/);
    if (tokens.length % size || tokens.some((token) => !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token))) return null;
    const numbers = tokens.map(Number);
    for (let i = 0; i < numbers.length; i += size) {
      const group = numbers.slice(i, i + size);
      let endX: number;
      let endY: number;
      if (command === "A") {
        const [rx, ry, rotation, , , ax, ay] = group;
        if (!bounded(rx, 320) || !bounded(ry, 180) || !bounded(rotation, 360, -360)
          || !/^[01]$/.test(tokens[i + 3]) || !/^[01]$/.test(tokens[i + 4])
          || !bounded(ax, 320) || !bounded(ay, 180)) return null;
        endX = ax;
        endY = ay;
      } else if (command === "H" || command === "V") {
        const horizontal = command === "H";
        if (!bounded(group[0], horizontal ? 320 : 180)) return null;
        endX = horizontal ? group[0] : x;
        endY = horizontal ? y : group[0];
      } else {
        if (!group.every((coordinate, index) => bounded(coordinate, index % 2 === 0 ? 320 : 180))) return null;
        endX = group[size - 2];
        endY = group[size - 1];
      }
      if (command === "M" && i === 0) {
        startX = endX;
        startY = endY;
      } else if (endX !== x || endY !== y ||
        ((command === "C" || command === "Q") && group.some((v, j) => v !== (j % 2 === 0 ? x : y)))) {
        drawn = true;
      }
      x = endX;
      y = endY;
    }
  }
  return drawn ? d : null;
}

export function parseEditorialFigure(json: string): EditorialFigureSpec | null {
  if (json.length > 24_000) return null;
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (!record(data, ["alt", "caption", "paths", "labels"])) return null;
  const alt = plainText(data.alt, 140);
  const caption = plainText(data.caption, 180);
  if (!alt || !caption || !Array.isArray(data.paths) || data.paths.length < 2 || data.paths.length > 40
    || !Array.isArray(data.labels) || data.labels.length > 8) return null;

  const paths: EditorialFigureSpec["paths"] = [];
  for (const path of data.paths) {
    if (!record(path, ["d", "fill", "dashed"])) return null;
    const d = pathData(path.d);
    const { fill, dashed } = path;
    if (!d || (fill !== undefined && fill !== "none" && fill !== "paper" && fill !== "ink" && fill !== "focus")
      || (dashed !== undefined && typeof dashed !== "boolean")) return null;
    paths.push({ d, ...(fill !== undefined && { fill }), ...(dashed !== undefined && { dashed }) });
  }
  const labels: EditorialFigureSpec["labels"] = [];
  for (const label of data.labels) {
    if (!record(label, ["x", "y", "text"]) || !bounded(label.x, 320) || !bounded(label.y, 180)) return null;
    const text = plainText(label.text, 18);
    if (!text) return null;
    labels.push({ x: label.x, y: label.y, text });
  }
  return { alt, caption, paths, labels };
}

function openFence(line: string) {
  const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(line);
  if (!match || (match[1][0] === "`" && match[2].includes("`"))) return null;
  return { marker: match[1], info: match[2].trim() };
}

export function isMarkdownFenceOpening(line: string): boolean {
  return openFence(line) !== null;
}

export function readMarkdownFence(lines: string[], index: number) {
  const fence = openFence(lines[index]);
  if (!fence) return null;
  const isEditorialFigure = fence.marker[0] === "`" && fence.info === "right-figure";
  let end = index + 1;
  let closed = false;
  while (end < lines.length) {
    const line = lines[end];
    const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
    if (close && close[1][0] === fence.marker[0] && close[1].length >= fence.marker.length) {
      closed = true;
      break;
    }
    // Neither an ATX heading nor a fresh diagram opener is valid inside JSON.
    // Recover there when an editor left off the closing fence.
    if (isEditorialFigure && /^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3,}[ \t]*right-figure[ \t]*$)/.test(line)) break;
    end += 1;
  }
  return {
    info: fence.info,
    body: lines.slice(index + 1, end).join("\n"),
    closed,
    nextIndex: closed ? end + 1 : end,
    isEditorialFigure,
  };
}

export function firstEditorialFigure(content: string): EditorialFigureSpec | null {
  if (!content.includes("right-figure")) return null;
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  let index = 0;
  while (index < lines.length) {
    const fence = readMarkdownFence(lines, index);
    if (!fence) {
      index += 1;
      continue;
    }
    if (fence.closed && fence.isEditorialFigure) {
      const figure = parseEditorialFigure(fence.body);
      if (figure) return figure;
    }
    index = fence.nextIndex;
  }
  return null;
}
