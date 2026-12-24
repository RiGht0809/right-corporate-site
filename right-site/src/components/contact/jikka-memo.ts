// The widget writes only after the visitor chooses to continue in the same tab.
const key = "right-jikka-memo-v1";
const lifetimeMs = 5 * 60 * 1000;

export function takeJikkaMemo(): string {
  if (window.location.pathname !== "/contact" ||
      new URLSearchParams(window.location.search).get("from") !== "jikka") return "";
  try {
    const storage = window.sessionStorage;
    const raw = storage.getItem(key);
    if (!raw) return "";
    storage.removeItem(key);
    const draft = JSON.parse(raw);
    if (!draft || typeof draft.text !== "string" || draft.text.length > 1500 ||
        !Number.isFinite(draft.createdAt)) return "";
    const age = Date.now() - draft.createdAt;
    return age >= 0 && age < lifetimeMs ? draft.text.trim() : "";
  } catch {
    return "";
  }
}
