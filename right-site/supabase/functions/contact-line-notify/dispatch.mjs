const receiptFormat = /^RGT-[A-F0-9]{16}$/;
const uuidFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const groupFormat = /^C[0-9a-f]{32}$/i;
const base = "https://api.line.me/v2/bot";

function validClaim(claim) {
  return claim && receiptFormat.test(claim.receipt) && groupFormat.test(claim.group)
    && uuidFormat.test(claim.retryKey) && uuidFormat.test(claim.lease);
}

async function pushNotice(claim, token, fetcher) {
  const receipt = claim.receipt;
  const url = "https://right-corporate-site.vercel.app/admin/inquiries?receipt=" + receipt;
  const text = "HPに新しいご相談が届きました。\n受付番号 " + receipt
    + "\n\n相談内容とご希望の連絡方法はこちらでご確認ください。連絡方法は受付後に登録されます。\n" + url;
  try {
    const res = await fetcher(base + "/message/push", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(9000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "X-Line-Retry-Key": claim.retryKey },
      body: JSON.stringify({ to: claim.group, messages: [{ type: "text", text }] }),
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
export function createHandler({ rpc, getToken, fetcher = fetch }) {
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
      return new Response(null, { status: 204 });
    } catch { return new Response(null, { status: 503 }); }
  };
}
