import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { formatNotice } from "../supabase/functions/contact-line-notify/dispatch.mjs";

const receipt = "RGT-0123456789ABCDEF";
const link = "https://right-corporate-site.vercel.app/admin/inquiries?receipt=" + receipt;
const html = readFileSync(new URL("../public/jikka-check.html", import.meta.url), "utf8");
const source = html.split("<script>")[1].split("</script>")[0];
// Run only the trusted widget's pure questionnaire helpers. No DOM or network.
const plan = runInNewContext(
  source.slice(source.indexOf("const questions"), source.indexOf("const el=")) +
  source.slice(source.indexOf("function plan("), source.indexOf("function result(")) +
  "\nplan"
);

function fromWidget(answers) {
  const lines = plan(answers).note.split("\n");
  assert.equal(lines.length, 7);
  const [home, owner, family, goal, materials] = lines.slice(1, 6).map(line => line.split("：")[1]);
  return { topic: "相続", home, owner, family, goal, docs: materials.split("、"), question: lines[6], extra: false };
}

const example = fromWidget([0, 2, 1, 0, [4]]);
const privateFields = {
  name: "非公開テスト氏名",
  address: "非公開テスト住所",
  phone: "000-0000-0000",
  email: "private@example.invalid",
  message: "非公開テストの自由記述",
  preferredTime: "非公開の希望時間",
  url: "https://example.invalid/",
};

function notice(claim) {
  const text = formatNotice({ receipt, ...claim });
  assert.equal(typeof text, "string");
  assert.deepEqual(text.match(/https?:\/\/\S+/g), [link]);
  assert.ok(text.replace(link, "").includes(receipt));
  assert.doesNotMatch(text, /undefined|null|\[object Object\]/);
  for (const value of Object.values(privateFields)) assert.ok(!text.includes(value));
  return text;
}

test("all 6,400 widget memos preserve the five answers and the exact consultation question", () => {
  let count = 0;
  for (let h = 0; h < 4; h++) for (let o = 0; o < 5; o++)
    for (let f = 0; f < 5; f++) for (let g = 0; g < 4; g++) for (let mask = 0; mask < 16; mask++) {
      const docs = mask ? [0, 1, 2, 3].filter(i => (mask >> i) & 1) : [4];
      const summary = fromWidget([h, o, f, g, docs]);
      const text = notice({ summary });
      for (const label of [summary.topic, summary.home, summary.owner, summary.family,
        summary.goal, ...summary.docs, summary.question]) {
        assert.ok(text.includes(label), "Missing in LINE notification: " + label);
      }
      count++;
    }
  assert.equal(count, 6400);
});

test("legacy notices retain the receipt and fixed link without copying personal data", () => {
  for (const summary of [undefined, null, {}, { topic: "相続" }]) {
    notice({ ...privateFields, details: privateFields, summary });
  }
});

test("extra fields and raw messages cannot change the notification or its link", () => {
  const summary = { ...example, extra: true };
  const expected = notice({ summary });
  const actual = notice({ ...privateFields, details: privateFields, summary: { ...summary, ...privateFields } });
  assert.equal(actual, expected);
});

test("edited fields, malformed arrays, unrecognized topics and pasted links never leak", () => {
  for (const key of Object.keys(example)) {
    notice({ summary: { ...example, [key]: null } });
    for (const input of Object.values(privateFields)) {
      const untrusted = key === "docs" ? [example.docs[0], input] : input;
      notice({ summary: { ...example, [key]: untrusted } });
      notice({ summary: { ...example, [key]: String(example[key]) + "\n" + input } });
    }
  }
  for (const docs of [[privateFields], [null], [example.docs, privateFields.url], privateFields]) {
    notice({ summary: { ...example, docs } });
  }
});
