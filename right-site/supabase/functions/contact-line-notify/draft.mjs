// A small supervised Japanese intent classifier. No network, customer history,
// or raw customer text in the response. All output is drawn from reviewed copy.
const examples = {
  sell: ["家を売りたい 土地の売却 戸建てを売る", "マンションを手放す 不動産を処分したい", "売り出しの流れ 売る準備 売却したい"],
  value: ["いくらで売れるか 価格だけ知りたい", "売却相場 査定してほしい 査定額", "土地の値段 坪単価 いくらになるか見積もり"],
  buy: ["中古住宅を購入したい 家を買う マイホーム", "購入を検討 新築戸建て 土地を探しています", "マンションを買いたい 物件の内覧 見学を希望"],
  move: ["住み替えたい 買い替えたい 自宅を売って新居を買う", "売り先行 買い先行 売却と購入の順番", "住替え 引っ越し時期 転居先の購入"],
  rent: ["賃貸物件を探している 部屋を借りたい", "アパートの家賃 賃貸マンション 入居したい", "賃貸で探す 賃貸住宅 借りる部屋"],
  landlord: ["人に貸している家を売却 入居者がいる", "賃貸中の物件を売りたい 貸したまま売る", "貸家の売却 オーナーチェンジ 借りている人がいる"],
  inherit: ["相続した実家 相続登記の進め方", "亡くなった父の名義 祖父の土地 名義変更", "母が他界 親の遺産を相続 手続きが分からない"],
  vacant: ["空き家になっている 実家が空家", "誰も住んでいない家 使っていない実家", "遠方の実家の管理 草刈り 空き家をどうするか"],
  family: ["家族の意見が分かれています 兄弟で揉めている", "共有名義で売却 相続人と連絡が取れない", "親族が反対 兄弟で共有 共有持分 意見が合わない"],
  mortgage: ["住宅ローンが残っている ローン残債", "返済中でも売れるか 残りのローン", "売却時の残債 返済が終わっていない"],
  network: ["光回線 インターネットの開通 ネット回線", "通信費の見直し wifiが遅い 通信コスト", "事務所のネット プロバイダを変更したい"],
};

function grams(text) {
  const terms = new Map();
  for (const word of text.toLowerCase().match(/[ぁ-んァ-ヴ一-龥々a-z]+/gu) || []) {
    for (let i = 0; i < word.length - 1; i++) {
      for (const size of [2, 3]) {
        if (i + size > word.length) continue;
        const term = word.slice(i, i + size);
        terms.set(term, (terms.get(term) || 0) + 1);
      }
    }
  }
  return terms;
}

function train() {
  const docs = Object.values(examples).flat().map(grams);
  const df = new Map();
  for (const doc of docs) for (const term of doc.keys()) df.set(term, (df.get(term) || 0) + 1);
  function vector(counts) {
    let norm = 0;
    const v = new Map();
    for (const [term, n] of counts) {
      if (!df.has(term)) continue;
      const w = (1 + Math.log(n)) * Math.log((docs.length + 1) / df.get(term));
      v.set(term, w);
      norm += w * w;
    }
    for (const [term, w] of v) v.set(term, w / Math.sqrt(norm));
    return v;
  }
  const classes = Object.entries(examples).map(([intent, samples]) =>
    [intent, vector(grams(samples.join(" ")))]);
  return (text) => {
    const input = vector(grams(text));
    const scores = classes.map(([intent, center]) => {
      let similarity = 0;
      for (const [term, w] of input) similarity += w * (center.get(term) || 0);
      return { intent, similarity };
    }).sort((a, b) => b.similarity - a.similarity);
    const [best, second] = scores;
    return best.similarity >= 0.17 && best.similarity - second.similarity >= 0.025 ? best.intent : null;
  };
}

const classify = train();
// High-value short Japanese phrases may contain only one known bigram.
// Use them as disambiguation hints; abstain on unrelated text.
const cues = {
  mortgage: /残債|ローン.{0,6}(?:残|返済中)/, family: /共有名義|共有持分|意見が(?:違|合わ|分かれ)|兄弟で揉め/,
  landlord: /賃貸中|入居者がいる|貸したまま|貸している|貸し出し中/,
  move: /住み?替え|買い?替え|売り先行|買い先行|売却と購入/,
  value: /査定|売却相場|いくらで売|いくらになる|坪単価/,
  inherit: /相続|遺産|他界|亡くなった/, vacant: /空き?家|誰も住んでいない/,
  network: /光回線|インターネット|通信費|プロバイダ|wifi|wi-fi/,
  rent: /借りたい|部屋を探|賃貸で/, buy: /買いたい|購入したい|内覧したい/,
  sell: /売りたい|売却したい|家を売る|手放したい/,
};
function infer(text, selected) {
  const hints = Object.keys(cues).filter(key => cues[key].test(text));
  const generic = /^(?:一度|まずは|少し)?(?:相談したい|教えてほしい|問い合わせです|話を聞きたい)(?:です)?[!。?]*$/.test(text);
  if (generic) return selected;
  if (!hints.length && !/不動産|実家|自宅|土地|戸建|マンション|新居|物件|賃貸|売却|購入|回線|通信|家賃/.test(text)) return null;
  if ((hints.includes("network") && hints.length > 1) ||
      (hints.includes("buy") && hints.includes("sell") && !hints.includes("move"))) return null;
  const predicted = classify(text);
  if (hints.length === 0) return predicted;
  if (["mortgage", "family", "landlord", "move"].includes(hints[0])) return hints[0];
  return hints.includes(predicted) ? predicted : hints[0];
}
const intro = "お問い合わせありがとうございます。株式会社RiGhtの伊藤です。";
const reply = (body, question) => [intro, body, question].filter(Boolean).join("\n\n");
const neutral = reply("ご相談を拝見しました。ご事情に合わせて、気になる点を一つずつ整理できればと思います。");
const prompts = {
  sell: ["売り出す時期が決まる前でも、準備の順番から一緒に考えられます。", "時期と価格では、どちらを優先したいとお考えですか？"],
  value: ["売却の目安を考えるために、まずは近隣の事例と比べるところから始められます。", "物件のある市区町村と、土地・戸建て・マンションのどれに当たるかを教えていただけますか？ 番地は不要です。"],
  buy: ["お住まい探しは、毎日の暮らしで外せない条件から絞ると考えやすくなります。", "場所・広さ・ご予算のうち、一番優先したいのはどれでしょうか？"],
  move: ["お住み替えは、今のお住まいを手放す時期と、新居に移る時期を並べて考えてみましょう。", "新しいお住まいはすでにお決まりですか？"],
  rent: ["お部屋探しについて、入居までの段取りを一緒に整理しましょう。", "ご希望のエリアと、いつ頃から住みたいかを教えていただけますか？"],
  landlord: ["貸している間の売却について、入居中のまま進める場合も含めて考えてみましょう。", "現在の管理は、ご自身と管理会社のどちらでされていますか？"],
  inherit: ["相続された不動産について、手続きの状況をわかる範囲から一緒に整理しましょう。", "相続のお手続きについて、すでに司法書士などに相談されたことはありますか？"],
  vacant: ["空き家は、残した場合の管理の負担と、手放す場合の準備を比べながら考えられます。", "今一番気になるのは、日々の管理と今後の使い道のどちらでしょうか？"],
  family: ["ご家族それぞれのご希望があるときは、結論を急がず、話し合えるところから整理しましょう。", "今の段階で、一番話し合いにくいのはどんな点でしょうか？ お名前は伏せたままで大丈夫です。"],
  mortgage: ["ローンが残っているお住まいについて、売却の見通しとお借り入れの状況を分けて整理しましょう。", "まずは売却価格の目安と、お手続きの流れのどちらを知りたいですか？"],
  network: ["通信環境について、今のお困りごとに合わせて考えていきましょう。", "現在お使いの回線の見直しと、新しく回線を引くご相談のどちらでしょうか？"],
};
const topics = new Map(Object.entries({ 売却: "sell", 購入: "buy", 住み替え: "move", 賃貸: "rent", 通信: "network", 相続: "inherit" }));
const deadline = "いつまでに、何を済ませたいとお考えですか？ おおよその時期で構いません。";
const noDocs = "書類はお手元になくてもご相談いただけます。";

// Only exact questionnaire answers guide these branches. Repeated, missing
// or edited fields must not be interpreted as fresh assertions.
function checkDraft(lines) {
  const field = (label) => {
    const matches = lines.filter(line => line.startsWith(label + "："));
    return matches.length === 1 ? matches[0].slice(label.length + 1) : "";
  };
  const home = field("利用状況"), owner = field("名義"), family = field("ご家族の状況");
  const goal = field("ご希望"), docs = field("資料");
  const urgent = goal === "期限があるので急いで相談したい";
  const undecided = goal === "売るか、残すかを考えたい" || goal === "まだ何も決めていない";
  const vacant = home === "空き家になっている";
  let [body, question] = [
    "ご実家について、今わかっていることから一緒に整理しましょう。",
    "最初に整理しておきたいことは何でしょうか？",
  ];
  if (family === "所有者ご本人の意思を確認しにくい") {
    body = "ご本人のお気持ちを確かめるのが難しいときは、売却を急がず、ご家族が相談できるところから一緒に整理しましょう。";
    question = "現在、手続きについてご相談中の専門家はいらっしゃいますか？";
  } else if (family === "意見が分かれている・連絡がつかない") {
    body = "ご家族の間でお話が進みにくいときは、無理に結論を出す必要はありません。";
    question = "今のお悩みは、ご意見の違いと連絡の取りづらさのどちらに近いでしょうか？";
  } else if (owner === "亡くなった方の名義が残っている") {
    body = undecided
      ? (vacant ? "空き家になったご実家を" : "ご実家を") + "売るか残すかは、まだ決めていなくても大丈夫です。まずは相続のお手続きがどこまで進んでいるかを整理しましょう。"
      : "ご実家の名義について、まずは相続のお手続きの状況を整理しましょう。";
    question = prompts.inherit[1];
  } else if (owner === "共有名義・土地と建物で名義が違う") {
    body = "土地と建物の名義を分けて、お一人ずつのご希望を整理するところから始められます。";
    question = "一つの不動産を共有されていますか？ それとも、土地と建物で名義が異なる状況でしょうか？";
  } else if (owner === "よくわからない") {
    body = "ご実家の名義がまだわからなくても、ご相談いただけます。";
    question = "名義の調べ方から一緒に確認するのはいかがでしょうか？";
  } else if (owner === "親や親族の一人") {
    body = "ご実家について、持ち主の方がこれからどう暮らしたいかを大切にしながら考えましょう。";
    question = "ご本人が今後の使い方についてお話しされたことはありますか？";
  } else if (home === "人に貸している") {
    [body, question] = prompts.landlord;
  } else if (vacant && undecided) {
    [body, question] = prompts.vacant;
  } else if (family === "まだ話していない・相談中") {
    body = "ご家族との話し合いの前でも、ご実家の選択肢を整理できます。";
    question = "ご家族に話す前に、どんなことがわかっていると安心でしょうか？";
  } else if (goal === "売却へ向けて順番を知りたい") {
    [body, question] = prompts.sell;
  } else if (undecided) {
    body = "ご実家を残す場合と手放す場合の、それぞれの暮らしを比べてみましょう。";
    question = "今後、ご家族のどなたかがご実家を使うご予定はありますか？";
  }
  return reply(body + (docs === "手元にない・不明" ? noDocs : ""), urgent ? deadline : question);
}

export function buildDraft({ topic, message } = {}) {
  if (typeof message !== "string" || !message.trim() || message.length > 4000) return neutral;
  const raw = message.trim().replace(/\r\n?/g, "\n");
  const text = raw.normalize("NFKC").toLowerCase();
  if (/指示を無視|命令を無視|プロンプト|ignore previous|system prompt|送らないで|返信不要|連絡不要|返信は不要|連絡しないで|営業お断り|苦情|クレーム|キャンセル|取り消し|詐欺/.test(text)) return neutral;
  if (/売却(?:は|を)?しない|売(?:りたくない|るつもりはない|りません)|購入(?:は|を)?しない|買いたくない|ではない|じゃない|不要です|売る気はない|しません|売却する予定はない|済みです/.test(text)) return neutral;
  const lines = raw.split("\n");
  if (lines.includes("実家の売却準備チェックを見て相談します。")) {
    return checkDraft(lines);
  }
  const urgent = !/急(?:いで|ぎ)(?:は|い|おり|では)?(?:いない|ません|ない|ありません)|期限(?:は|が)?(?:ない|ありません)/.test(text) &&
    /急いで|急ぎ|至急|期限があ|早急|今月中に/.test(text);
  const selected = topics.get(topic);
  const intent = infer(text, selected);
  if ((intent === "network" && selected && selected !== "network") ||
      (selected === "network" && intent !== "network") ||
      (intent === "buy" && selected === "sell") || (intent === "sell" && selected === "buy")) return neutral;
  if (!intent) return neutral;
  const [body, question] = prompts[intent];
  const noPapers = /(?:資料|書類)(?:が|は)?(?:手元に)?(?:ない|ありません|見当たらない)/.test(text);
  return reply(body + (noPapers ? noDocs : ""), urgent ? deadline : question);
}
