const receiptFormat = /^RGT-[A-F0-9]{16}$/;
const uuidFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const groupFormat = /^C[0-9a-f]{32}$/i;
const base = "https://api.line.me/v2/bot";

function validClaim(claim) {
  return claim && typeof claim.receipt === "string" && receiptFormat.test(claim.receipt) && groupFormat.test(claim.group)
    && uuidFormat.test(claim.retryKey) && uuidFormat.test(claim.lease);
}

// Only exact, fixed choices from the published check can reach the staff chat.
// Keep this independent of the SQL allowlist. Never include a free-form field.
const allowed = {
  topic: ["売却", "購入", "相続", "住み替え", "賃貸", "通信", "その他"],
  home: ["空き家になっている", "自分や家族が住んでいる", "人に貸している", "その他・よくわからない"],
  owner: ["自分だけ", "親や親族の一人", "亡くなった方の名義が残っている", "共有名義・土地と建物で名義が違う", "よくわからない"],
  family: ["方向性を確認できている", "まだ話していない・相談中", "意見が分かれている・連絡がつかない", "所有者ご本人の意思を確認しにくい", "自分だけで考えている・よくわからない"],
  goal: ["売るか、残すかを考えたい", "売却へ向けて順番を知りたい", "期限があるので急いで相談したい", "まだ何も決めていない"],
  docs: ["固定資産税の納税通知書・課税明細", "土地・建物の登記事項証明書", "間取り図・測量図など", "購入時の契約書やリフォーム記録", "手元にない・不明"],
  question: ["「残す場合と売る場合を比べる」について、進め方を教えてください。",
    "「売却を考える理由と希望時期を整理」について、進め方を教えてください。",
    "「期限と理由を先に伝える」について、進め方を教えてください。",
    "「気になることを一つ決める」について、進め方を教えてください。",
    "「家族で話す日を決める」について、進め方を教えてください。",
    "「意見の違いと連絡状況を整理する」について、進め方を教えてください。",
    "「所有者の意思を確認できる方法を相談」について、進め方を教えてください。",
    "「所有者ご本人の希望を確認」について、進め方を教えてください。",
    "「相続の手続き状況を整理する」について、進め方を教えてください。",
    "「土地と建物それぞれの所有者を確認」について、進め方を教えてください。",
    "「まずは土地と建物の名義を確かめる」について、進め方を教えてください。",
    "「賃貸借契約の内容を確認」について、進め方を教えてください。"],
};

function choice(key, input) {
  return allowed[key].find(value => value === input);
}

function materials(list) {
  if (!Array.isArray(list) || list.length === 0 || list.length > 4 ||
      new Set(list).size !== list.length || (list.length > 1 && list.includes("手元にない・不明"))) return;
  const values = list.map(item => choice("docs", item));
  if (values.every(Boolean)) return values.join("、");
}

export function formatNotice({ receipt, summary }) {
  if (typeof receipt !== "string" || !receiptFormat.test(receipt)) throw Error("Invalid receipt");
  const url = "https://right-corporate-site.vercel.app/admin/inquiries?receipt=" + receipt;
  const fallback = "HPに新しいご相談が届きました。\n受付番号 " + receipt
    + "\n\n相談内容とご希望の連絡方法はこちらでご確認ください。連絡方法は受付後に登録されます。\n" + url;
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return fallback;

  const topic = choice("topic", summary.topic);
  const fields = [
    ["利用状況", choice("home", summary.home)],
    ["名義", choice("owner", summary.owner)],
    ["ご家族の状況", choice("family", summary.family)],
    ["ご希望", choice("goal", summary.goal)],
    ["資料", materials(summary.docs)],
  ];
  const question = choice("question", summary.question);
  if (!question && !fields.some(([, value]) => value)) return fallback;
  const changed = !question || !topic || summary.extra !== false || fields.some(([, value]) => !value);
  const lines = [
    "🏠 新規お問い合わせ" + (topic ? "｜" + topic : ""),
    "【実家の売却準備チェック経由】",
    "",
    ...fields.map(([label, value]) => "■ " + label + "　" + (value || "詳細画面で確認")),
    "",
    "【相談内容】",
    question || "相談文は詳細画面でご確認ください。",
  ];
  if (changed) lines.push("※ 追記・変更があります。全文は詳細画面でご確認ください。");
  lines.push("", "受付番号 " + receipt, "🔗 詳細・連絡先を確認する", url);
  return lines.join("\n");
}

async function pushNotice(claim, token, fetcher) {
  return pushMessages(claim.group, [{ type: "text", text: formatNotice(claim) }], claim.retryKey, token, fetcher);
}

async function pushMessages(to, messages, retryKey, token, fetcher) {
  try {
    const res = await fetcher(base + "/message/push", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(9000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "X-Line-Retry-Key": retryKey },
      body: JSON.stringify({ to, messages }),
    });
    if (res.ok) return "accepted";
    if (res.status === 409) return res.headers.get("x-line-accepted-request-id")?.trim() ? "already_accepted" : "unknown_conflict";
    if (res.status === 429) return "quota";
    if (res.status === 401 || res.status === 403) return "credentials";
    if (res.status >= 500 || res.status === 408) return "unavailable";
    return "rejected";
  } catch { return "unavailable"; }
}

// All routing and message content come from the protected queue and fixed
// application settings. The wake request contributes no message fields.
export function createHandler({ rpc, getToken, fetcher = fetch, runReplies }) {
  return async (request) => {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const proof = request.headers.get("x-right-contact-wake") || "";
    if (!/^[0-9a-f]{64}$/.test(proof)) return new Response(null, { status: 403 });
    try {
      const mode = await rpc("begin_contact_line_dispatch", { p_proof: proof });
      if (mode !== "dispatch" && mode !== "probe") return new Response(null, { status: 403 });
      const token = getToken();
      let identity = "no_credentials";
      if (token) {
        identity = "provider_unavailable";
        try {
          const info = await fetcher(base + "/info", {
            headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(5000),
          });
          if (info.ok) {
            const account = await info.json();
            identity = [account.basicId, account.premiumId].includes("@443egfrd") ? "verified" : "mismatched";
          }
        } catch { /* Record availability only. */ }
      }
      await rpc("record_contact_line_identity", { p_status: identity });
      if (identity !== "verified") return new Response(null, { status: 503 });
      if (mode === "probe") return new Response(null, { status: 204 });

      for (let i = 0; i < 5; i++) {
        const claim = await rpc("claim_contact_line_notice", {});
        if (claim === null) break;
        if (!validClaim(claim)) return new Response(null, { status: 503 });
        const outcome = await pushNotice(claim, token, fetcher);
        const finished = await rpc("finish_contact_line_notice", {
          p_receipt: claim.receipt, p_lease: claim.lease, p_result: outcome,
        });
        if (finished !== true || outcome === "quota" || outcome === "credentials" || outcome === "unavailable") break;
      }
      if (runReplies) {
        await runReplies(rpc, (to, messages, retryKey) => pushMessages(to, messages, retryKey, token, fetcher));
      }
      return new Response(null, { status: 204 });
    } catch { return new Response(null, { status: 503 }); }
  };
}
