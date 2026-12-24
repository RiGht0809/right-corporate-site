import { buildDraft } from "./draft.mjs";

const receipt = /^RGT-[0-9A-F]{16}$/;
const user = /^U[0-9a-f]{32}$/i;
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function safeBody(value) {
  if (typeof value !== "string" || !value.trim() || [...value].length > 800) return false;
  return !/[\x00-\x09\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]|@|https?[:/]|www\.|[a-z0-9-]+\.[a-z]{2,}\b|(?:[0-9][\s()‐‑‒–—−ー-]*){7}/i.test(value.normalize("NFKC"));
}

// Never concatenate untrusted customer text into a postback instruction, URL,
// or destination. A revised draft gets a fresh version, nonce and retry key.
export function reviewMessages(job) {
  if (!receipt.test(job.receipt) || !Number.isSafeInteger(job.version) || job.version < 1 ||
      !safeBody(job.text) || !/^[0-9a-f]{32}$/.test(job.nonce) || !/^\d\d\/\d\d \d\d:\d\d$/.test(job.expires) ||
      typeof job.test !== "boolean" || typeof job.manual !== "boolean" || job.linked !== !job.test) return null;
  const ref = job.receipt + "  第" + job.version + "版";
  const data = ["reply1", job.receipt, job.version, job.nonce].join("|");
  const actions = [];
  if (!job.test && !job.manual) {
    actions.push({ type:"postback", label:"承認して送信", data:data + "|approve" });
  }
  actions.push({type:"uri",label:job.test ? "テストの詳細" : "相談内容・修正",
    uri:"https://right-corporate-site.vercel.app/admin/inquiries?receipt=" + job.receipt});
  actions.push({type:"postback",label:job.test ? "テストを終了" : "見送り",data:data+"|dismiss"});
  const heading = job.test ? "【テスト・顧客送信なし】" : "【承認待ち・未送信】";
  const info = job.test ? "テストのため、お客様への送信はできません。" : job.manual ?
    "連絡不要の記載や不審な文面の可能性があります。原文を確認してください。" :
    "承認すると、この受付に紐づくお客様のLINEに上の本文を送ります。";
  return [
    {type:"text",text:heading + (job.version === 1 ? "AI返信案の承認依頼" : "修正した返信案の承認依頼") + "\n" + ref + "\n\n" + job.text},
    {type:"template",altText:heading + "返信案の承認依頼 " + ref,
      template:{type:"buttons",text:ref+"\n"+info+"\n確認期限 "+job.expires+"（日本時間）",actions}},
  ];
}

// Acknowledgement means LINE API acceptance only. Retries always use exactly
// the original target, text, message layout and key, never a new submission.
export async function runReplies(rpc, push) {
  for (let i=0; i<4; i++) {
    const j=await rpc("claim_contact_reply",{});
    if (j===null) break;
    if (!j || !receipt.test(j.receipt) || !uuid.test(j.lease)) throw Error("Unexpected reply claim");
    let outcome="invalid", draft=null;
    if (j.kind==="draft" && typeof j.message==="string" && typeof j.topic==="string") {
      const candidate = buildDraft({ topic:j.topic, message:j.message });
      if (safeBody(candidate)) { outcome="drafted"; draft=candidate; }
    } else if (typeof j.to==="string" && user.test(j.to) && uuid.test(j.retryKey) && safeBody(j.text)) {
      if (j.kind==="review") {
        const messages=reviewMessages(j);
        if (messages) outcome=await push(j.to,messages,j.retryKey);
      } else if (j.kind==="send" && j.approved===true && j.linked===true && j.test===false) {
        outcome=await push(j.to,[{type:"text",text:j.text}],j.retryKey);
      }
    }
    const finished=await rpc("finish_contact_reply",{p_receipt:j.receipt,p_lease:j.lease,p_result:outcome,p_text:draft});
    if (finished!==true || ["quota","credentials","unavailable"].includes(outcome)) break;
  }
}
