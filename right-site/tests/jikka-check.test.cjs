// Run with node --test tests/jikka-check.test.cjs from right-site.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const read = (name) => fs.readFileSync(path.resolve(__dirname, "..", name), "utf8");
const html = read("public/jikka-check.html");
const script = html.split("<script>")[1].split("</script>")[0];
const consumer = ts.transpileModule(read("src/components/contact/jikka-memo.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function context() {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const window = { sessionStorage: storage, location: { pathname: "/contact", search: "?from=jikka" } };
  const sandbox = vm.createContext({ window, exports: {}, URLSearchParams });
  // Only evaluate the pure questionnaire and handoff helpers, without any DOM.
  const declarations = script.slice(script.indexOf("const questions"), script.indexOf("const el="));
  const producer = script.slice(script.indexOf("const memoKey"), script.indexOf("let page="));
  const plan = script.slice(script.indexOf("function plan("), script.indexOf("function result("));
  vm.runInContext(declarations + producer + plan, sandbox);
  vm.runInContext(consumer, sandbox);
  return { data, window, storage, take: sandbox.exports.takeJikkaMemo, put: sandbox.stageMemo, plan: sandbox.plan };
}

test("all 6,400 answer combinations produce one priority, four unique tasks and an editable memo", () => {
  const { plan } = context();
  let tested = 0;
  for (let h = 0; h < 4; h++) for (let o = 0; o < 5; o++)
    for (let f = 0; f < 5; f++) for (let g = 0; g < 4; g++) for (let m = 0; m < 16; m++) {
      const docs = m === 0 ? [4] : [0, 1, 2, 3].filter(i => (m >> i) & 1);
      const result = plan([h, o, f, g, docs]);
      const text = JSON.stringify(result);
      assert.equal(result.items.length, 4);
      assert.equal(new Set([result.first, ...result.items].map(x => x[0])).size, 5);
      assert.ok(result.note.length <= 1500 && result.note.includes(result.first[0]));
      assert.doesNotMatch(text, /undefined|万円/);
      if (f === 2) assert.match(result.first[1], /弁護士/);
      if (f === 3) assert.match(result.first[1], /契約を進めず/);
      if (o === 2) assert.match(text, /相続人申告登記だけでは/);
      if (o === 4) assert.match(text, /法務局/);
      if (h === 2) assert.match(text, /退去を前提にせず/);
      if (g === 2) assert.match(text, /期限/);
      if (m === 0) assert.match(text, /資料がなくても相談/);
      tested++;
    }
  assert.equal(tested, 6400);
});

test("only a check-originated visit imports the text once and preserves prior inquiry state", () => {
  const { data, storage, window, take, put } = context();
  data.set("right-inquiry-progress-v1", "earlier receipt");
  const text = "家族で相談中です。\n<見本>";
  assert.equal(put(storage, text), true);
  window.location.search = "";
  assert.equal(take(), "");
  window.location.search = "?from=jikka";
  window.location.pathname = "/contact/form";
  assert.equal(take(), "");
  window.location.pathname = "/contact";
  assert.equal(take(), text);
  assert.equal(take(), "");
  assert.equal(data.size, 1);
  assert.equal(data.get("right-inquiry-progress-v1"), "earlier receipt");
});

test("storage disabled, expired, malformed, empty and oversized drafts are safe", () => {
  const { storage, window, take, put } = context();
  const now = Date.now();
  for (const draft of ["{", null, {}, { text: {}, createdAt: now }, { text: "x", createdAt: now - 310000 },
    { text: "x", createdAt: now + 60000 }, { text: "x".repeat(1501), createdAt: now }]) {
    storage.setItem("right-jikka-memo-v1", typeof draft === "string" ? draft : JSON.stringify(draft));
    assert.equal(take(), "");
    assert.equal(storage.getItem("right-jikka-memo-v1"), null);
  }
  assert.equal(put(storage, " "), false);
  assert.equal(put(storage, "x".repeat(1501)), false);
  Object.defineProperty(window, "sessionStorage", { get() { throw Error("disabled"); } });
  assert.equal(take(), "");
});

test("three entry points, no questionnaire API, demo data, tracking, or free-text URL", () => {
  new vm.Script(script);
  for (const page of ["src/app/page.tsx", "public/city-2027/index.html", "src/app/service/real-estate/page.tsx"]) {
    assert.equal(read(page).split('src="/jikka-check.html"').length, 2);
    assert.match(read(page), /id="check"/);
  }
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.match(script, /dest='\/contact\?from=jikka#form'/);
  assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|WebSocket|document\.cookie|demoJikkaMemo|vercel\.app|<form/);
  assert.doesNotMatch(script, /encodeURIComponent|postMessage/);
});

test("the check review in a branch preview cannot send an inquiry", () => {
  const form = read("src/components/contact/ContactForm.tsx");
  const review = read("src/components/contact/JikkaReview.tsx");
  assert.match(review, /disabled=\{isPreview\}/);
  assert.match(form, /if \(fromCheck && \(!confirmBeforeSubmit\(event\) \|\| isPreview\)\) return;/);
  assert.equal(form.indexOf("!confirmBeforeSubmit(event)") < form.indexOf('await post("/api/contact",'), true);
  assert.match(form, /NEXT_PUBLIC_VERCEL_ENV === "preview"/);
});
