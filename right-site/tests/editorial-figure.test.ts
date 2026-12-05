import test from "node:test";
import assert from "node:assert/strict";
import { firstEditorialFigure, isMarkdownFenceOpening, parseEditorialFigure, readMarkdownFence } from "../src/lib/blog/editorial-figure";

const figure = {
  alt: "道路と敷地の境界を示す平面図",
  caption: "黄色の部分が確認する土地。",
  paths: [
    { d: "M20 18 H150 V90 H20 Z", fill: "focus" },
    { d: "M20 100 L290 100", dashed: true },
  ],
  labels: [{ x: 25, y: 45, text: "敷地" }],
};
const json = JSON.stringify(figure);
const fence = ["```right-figure", json, "```"].join("\n");

test("editorial figures accept bounded absolute SVG geometry and plain text only", () => {
  assert.deepEqual(parseEditorialFigure(json), figure);
  const d = "M.5 0 Q6.8 7 10 5 C10 12 21.5 17 22 16 A4 9 -15 1 0 65 16 Z";
  assert.equal(parseEditorialFigure(JSON.stringify({ ...figure, paths: [{ d }, ...figure.paths] }))?.paths[0].d, d);
  for (const invalid of [
    { ...figure, extra: true },
    { ...figure, alt: "<img>" },
    { ...figure, caption: "x".repeat(181) },
    { ...figure, labels: [{ x: 321, y: 9, text: "外" }] },
    { ...figure, labels: [{ x: 9, y: "10", text: "型" }] },
    { ...figure, labels: [{ x: 9, y: 10, text: "x".repeat(19) }] },
    { ...figure, paths: Array(41).fill(figure.paths[0]) },
    { ...figure, paths: [figure.paths[0]] },
    { ...figure, paths: [{ d, fill: "url(https://example.invalid/)" }, ...figure.paths] },
    { ...figure, paths: [{ d, onclick: "text" }, ...figure.paths] },
    { ...figure, paths: [{ d, dashed: "yes" }, ...figure.paths] },
  ]) assert.equal(parseEditorialFigure(JSON.stringify(invalid)), null);
  assert.equal(parseEditorialFigure(" ".repeat(24_001)), null);
});

test("malformed, degenerate or oversized paths are rejected", () => {
  for (const d of [
    "", "M12 7", "M12 7 Z", "M12 7 L12 7", "M10 10 L500 80", "M22 20 C0 -4 1 0 3 5",
    "M1 1 A7 8 0 2 0 18 20", "M1 1 A7 8 0 00 1 18 20", "M1 1 A7 8 999 0 1 18 20",
    "m12 7l8 4", "L7 0", "M7 6 L5", "M7 6 L7 8 Z4", "M7 6 L8..2 9", "M0 0 L1,,2",
    "M0 0 H1e99", "M0 0 10 6<script>", "M10 10 " + "L1 2 ".repeat(250),
  ]) assert.equal(parseEditorialFigure(JSON.stringify({ ...figure, paths: [{ d }, ...figure.paths] })), null, d);
});

test("figure extraction skips examples inside either fence, indented code, and malformed diagrams", () => {
  for (const nested of [
    ["````markdown", fence, "````"].join("\n"),
    ["~~~markdown", fence, "~~~"].join("\n"),
    ["    ```right-figure", "    " + json, "    ```"].join("\n"),
    ["> ```right-figure", "> " + json, "> ```"].join("\n"),
    ["```js", "const sample = 1;", fence].join("\n"),
    ["~~~right-figure", json, "~~~"].join("\n"),
    ["```right-figure", json].join("\n"),
    ["````right-figure", json, "```"].join("\n"),
  ]) assert.equal(firstEditorialFigure(nested), null, nested);

  const withExample = ["~~~", fence, "~~~", "", "```right-figure", "{}", "```", "", fence].join("\r\n");
  assert.deepEqual(firstEditorialFigure(withExample), figure);
  assert.deepEqual(firstEditorialFigure("本文\n    \n" + fence), figure);
  assert.equal(firstEditorialFigure("図解のない記事"), null);
});

test("article rendering and listing share the same Markdown fence boundaries", () => {
  assert.equal(isMarkdownFenceOpening("  ```right-figure"), true);
  assert.equal(isMarkdownFenceOpening("    ```right-figure"), false);
  assert.equal(isMarkdownFenceOpening("```info`invalid"), false);
  const lines = ["本文", "   ````right-figure", json, "```", "  `````", "次の節"];
  assert.deepEqual(readMarkdownFence(lines, 1), {
    info: "right-figure", body: json + "\n```", closed: true, isEditorialFigure: true, nextIndex: 5,
  });
  const open = readMarkdownFence(["```right-figure", json], 0);
  assert.ok(open?.isEditorialFigure);
  assert.equal(open?.closed, false);
  const missingClose = ["```right-figure", json, "## 次の見出し", "記事本文"];
  assert.equal(readMarkdownFence(missingClose, 0)?.nextIndex, 2);
  assert.deepEqual(firstEditorialFigure(["```right-figure", "{", fence].join("\n")), figure);
});
