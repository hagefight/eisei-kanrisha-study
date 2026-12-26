// 「？ 使い方」の上重ねガイドと、初回のようこそカード。
// 画面は移らず、元の画面には触らない。記録の読み書きもしない。文字は textContent と DOM API で出す。
// 問数・配点・合格基準の数字は data/topics.json が持つので、ここには書かない。

const TABS = [
  { id: "screen", label: "この画面" },
  { id: "start", label: "はじめ方" },
  { id: "trouble", label: "困った時" },
];

const HEADINGS = ["① この画面でできること", "② ボタン・見方のポイント", "③ おすすめの使い方・コツ"];

/* ---------- 画面ごとの説明（できること・ポイント・コツ の順） ---------- */

const GUIDES = {
  home: ["ホーム",
    [
      "勉強の入口です。1問1答、今日の1セット、復習をここから始めます。",
      "足切りメーターで、範囲ごとの今の実力を確かめられます。",
    ],
    [
      "「今日の1セット」は最大10問です。間違い・迷いの問題、復習の日が来た問題、まだ解いていない問題の順に選びます。",
      "「間違い・迷いを復習」は、最後の回答が不正解だった問題と「迷った」を付けた問題を出します。",
      "メーターは、解いた問題のうち最後の回答が正解だった割合です。縦の線が足切りの目安です。",
      "下の5つのメニュー（ホーム・学ぶ・ドリル・模試・記録）でいつでも移れます。",
    ],
    [
      "毎日は「今日の1セット」、すきま時間は「サクッと1問1答」がおすすめです。",
      "メーターが低い範囲は「学ぶ」で要点カードから読み直しましょう。",
    ],
  ],
  units: ["全体マップ",
    [
      "試験の5つの範囲にある単元を一覧で見られます。",
      "単元を押すと、要点カードが開きます。",
    ],
    [
      "「未学習」「学習済」は、要点カードの「確認問題へ」を押したかどうかです。",
      "「基礎問題のみ」は、その単元に応用の問題がまだ無いという意味です。",
    ],
    [
      "はじめは上から順に「未学習」の単元を進めると迷いません。",
      "苦手な範囲があれば、その範囲の単元だけ先に読んでも大丈夫です。",
    ],
  ],
  card: ["要点カード",
    [
      "その単元で覚えたいことを短くまとめて読めます。",
      "読み終わったら、そのまま確認問題へ進めます。",
    ],
    [
      "「確認問題へ」を押すと、この単元が「学習済」になります。",
      "「根拠」と「確認日」は、内容の出どころと確かめた日です。",
    ],
    [
      "声に出すか頭の中で言い直してから問題へ進むと、覚えやすくなります。",
      "問題で間違えたら、もう一度このカードを読み返しましょう。",
    ],
  ],
  guide: ["試験ガイド",
    [
      "出題範囲ごとの問題数と配点、合格の基準を確認できます。",
    ],
    [
      "合格するには、表の下にある2つの基準を両方満たす必要があります。",
      "「全体マップへ」を押すと、単元の一覧に移ります。",
    ],
    [
      "合計点が足りていても、1つの範囲が足切りを下回ると不合格です。苦手な範囲を残さないようにしましょう。",
    ],
  ],
  endless: ["サクッと1問1答",
    [
      "短い時間で、1問ずつ好きなだけ続けて解けます。",
      "出題の種類によって、○×・4択・2択で出ます。",
    ],
    [
      "選択肢を押すと、すぐに回答になります（「回答する」ボタンはありません）。",
      "○×は、「答え候補」が正しければ○、違えば×です。",
      "上の「基礎のみ」「特化混ぜ」「義務・届出2択」で出題の種類を選びます。",
      "「選択肢を隠す」は次の問題から効き、先に答えを思い出す練習ができます。",
      "下の「次の1問」で先へ進みます。正解して「迷った」が出たら、自信が無い時に押してください。",
    ],
    [
      "分からない時は、当てずっぽうより「わからない（答えを見る）」を押しましょう。不正解と同じ扱いになります。",
      "間違えた問題は、少しあとで「さっき間違えた問題」としてもう一度出ます。",
    ],
  ],
  drills: ["ドリル",
    [
      "テーマを絞った練習を選べます。",
      "くらべる・図鑑・仕分け・計算・図解があります。",
    ],
    [
      "ボタンを押すと、それぞれの練習に移ります。下の「ドリル」でこの一覧に戻れます。",
      "ドリルの回答は、ホームの足切りメーターには入りません。",
    ],
    [
      "似た言葉で迷う時は「紛らわしい物くらべ」と「ワナ図鑑」がおすすめです。",
      "数字の問題が苦手なら「計算の段階練習」を1問ずつやってみましょう。",
    ],
  ],
  contrasts: ["紛らわしい物くらべ",
    [
      "混同しやすい2つを、左右に並べて比べられます。",
    ],
    [
      "上のボタンで範囲を絞れます。「全部」で元に戻ります。",
      "「要点カード：…」を押すと、関係する単元を読めます。",
    ],
    [
      "左右の違うところを1つだけ言えるようにすると、本番で迷いにくくなります。",
    ],
  ],
  traps: ["ワナ図鑑",
    [
      "引っかかりやすい考え方と、正しい内容をセットで確認できます。",
    ],
    [
      "「ワナ」が間違えやすい内容、「正しくは」が覚える内容です。",
      "上のボタンで範囲を絞れます。",
    ],
    [
      "試験の前にまとめて読み返すと効果的です。覚えるのは「正しくは」の方です。",
    ],
  ],
  substances: ["有害物質図鑑",
    [
      "有害な物質の区分、健康障害、尿中代謝物をまとめて確認できます。",
    ],
    [
      "色のついた札は区分（第1種有機溶剤など）です。区分ごとに並んでいます。",
      "尿中代謝物がある物質だけ、その欄が出ます。",
    ],
    [
      "読んだら「有害物質ペア合わせ」で覚えたかを確かめましょう。",
    ],
  ],
  pair: ["有害物質ペア合わせ",
    [
      "物質と、その健康障害や尿中代謝物の組み合わせを選ぶ練習です。",
    ],
    [
      "選択肢を選んでから「回答する」を押します。押すまでは選び直せます。",
      "1回は最大10問です。前に間違えた物質が先に出ます。",
    ],
    [
      "間違えたら「有害物質図鑑」で見直すと、まとめて覚えられます。",
    ],
  ],
  calcs: ["計算の段階練習の一覧",
    [
      "計算問題の一覧です。解きたい問題を押してください。",
    ],
    [
      "どの問題も、式を小さな段に分けて順に解きます。",
    ],
    [
      "紙とペン（またはメモ）を手元に置いて解くと、途中の数字を忘れません。",
    ],
  ],
  calc: ["計算の段階練習",
    [
      "計算を1段ずつ進めて、解き方の順番を身につけます。",
    ],
    [
      "各段で答えを選ぶか入力して「回答する」を押すと、正しい答えが出て次の段が開きます。",
      "数を入れる欄には数字を入力します（例：0.5）。",
      "記録されるのは、最後の段まで解いた時だけです。途中で画面を移ると記録されません。",
    ],
    [
      "間違えた計算は「直前まとめ」にも出るので、あとで解き直しましょう。",
    ],
  ],
  figures: ["図解の一覧",
    [
      "図で覚える教材の一覧です。見たい図を押してください。",
    ],
    [
      "図を開くと、部位ごとの名前と説明を確認できます。",
    ],
    [
      "文章だけでは覚えにくい仕組みは、図とセットで覚えましょう。",
    ],
  ],
  figure: ["図解で覚える",
    [
      "図の番号と、下の説明を対応させて覚えます。",
    ],
    [
      "図の部分か下の一覧を押すと、同じ所が目立ちます。",
      "「名前を隠す」を押すと名前が隠れ、押した1つだけが開きます。",
    ],
    [
      "一度読んだら名前を隠して、番号を見て言えるか試してみましょう。",
    ],
  ],
  exams: ["模試",
    [
      "本番に近い形で、時間を測って解けます。",
      "途中の模試の再開と、過去の結果の確認もここからできます。",
    ],
    [
      "「ミニ模試」は短い練習、「本番模試」は長い通しの練習です。問題数と時間はボタンに出ます。",
      "途中の模試は1つだけです。新しく始めると前の途中は消えるので、確認画面が出ます。",
      "「過去の模試」を押すと、結果と解説を見直せます。",
    ],
    [
      "はじめはミニ模試で操作に慣れましょう。",
      "本番模試は、まとまった時間が取れる日に挑戦してください。",
    ],
  ],
  exam: ["模試の実施",
    [
      "時間を測りながら模試を解きます。",
    ],
    [
      "選択肢を押すと回答が保存されます。押し直せば変えられます。",
      "下の番号は、緑が回答済み、黄色が見直し印、青い枠が今の問題です。",
      "アプリを閉じるか別の画面に移ると時計は止まり、「続きから」で再開できます。",
      "時間切れになると回答は締め切られます。自動では採点されないので「採点する」を押してください。",
    ],
    [
      "迷う問題は印を付けて先へ進み、最後に戻りましょう。",
      "空欄は不正解になるので、採点の前に番号一覧で回答漏れを確かめてください。",
    ],
  ],
  "exam-result": ["模試の結果",
    [
      "点数、範囲ごとの正答率、合否の目安と、問題ごとの解説を確認できます。",
    ],
    [
      "「誤答・未回答のみ」と「全問」で表示を切り替えられます。",
      "「足切り未満」と出た範囲は、合計点が高くても不合格になる原因です。",
    ],
    [
      "点数より、間違えた理由を解説で確かめることを大事にしましょう。",
      "間違えた問題は、ホームの「間違い・迷いを復習」で解き直せます。",
    ],
  ],
  sheet: ["直前まとめ",
    [
      "自分の弱点だけを1枚にまとめて読み返せます。",
    ],
    [
      "弱点の問題、単元の要点、間違えた計算、直近の模試が並びます。",
      "まだ間違いや迷いが無い欄は「今はありません。」と出ます。",
    ],
    [
      "試験の前日や当日の朝に読むのがおすすめです。",
    ],
  ],
  growth: ["成長の振り返り",
    [
      "これまでの勉強量と正答率の変化を確認できます。",
    ],
    [
      "「初見の正答率」は、その問題を初めて解いた時の結果です。",
      "日別は14日分、週別は8週分です。「—」はまだ記録が無いという意味です。",
    ],
    [
      "正答率が下がっても、新しい問題に進んだ時はよくあることです。復習を続けましょう。",
    ],
  ],
  record: ["記録",
    [
      "学習記録の控え（コピー）を作る、戻す、初期化する画面です。",
      "弱点レシピもここから開きます。",
    ],
    [
      "「控えを書き出す」を押すと、ダウンロードかコピーで保存できます。",
      "「控えから復元」「1つ前へ戻す」「初期化」は、確認画面を見てから実行します。",
      "記録はこの端末のブラウザの中だけに保存されます。ほかの端末には引き継がれません。",
    ],
    [
      "週に1回は控えを書き出しておきましょう。",
      "初期化は、勉強の記録を空にしたい時だけ使ってください。",
    ],
  ],
  recipe: ["弱点レシピ",
    [
      "間違えた問題と迷った問題から、AI に応用問題を頼む文章を作ります。",
    ],
    [
      "「コピー」を押して、自分が使う AI に貼り付けます。アプリが自動で送ることはありません。",
      "間違いや迷いが無い時は「まだありません」と出ます。",
    ],
    [
      "AI の返事は問題を追加する人向けの形式で、アプリには自動で入りません。",
      "AI の答えは間違うことがあるので、根拠を確かめて使ってください。",
    ],
  ],
};

// 場面で中身が変わる画面。無い鍵は GUIDES の共通の説明を出す。
const QUIZ_COMMON = [
  "選択肢を選んでから「回答する」を押すと、正解と解説が出ます（二段階問題では理由も答えてから解説が出ます）。押すまでは選び直せます。",
  "正解でも自信が無い時は「迷った」を押すと、復習に入ります。",
  "理由まで聞かれる問題は、理由を間違えても復習に入ります。",
];

const QUIZ_GUIDES = {
  today: ["今日の1セット",
    ["今の自分に必要な問題を、最大10問まとめて解きます。"],
    QUIZ_COMMON,
    [
      "1日1セットを目安に続けましょう。",
      "回答は1問ずつ保存されるので、途中でやめても解いた分は残ります。",
    ],
  ],
  review: ["間違い・迷いの復習",
    ["最後の回答が不正解だった問題と、「迷った」を付けた問題を解き直します。"],
    QUIZ_COMMON,
    [
      "正解して「迷った」を付けなければ、復習の一覧から外れます。",
      "問題が多い日は、途中でやめて続きをあとで解いても大丈夫です。",
    ],
  ],
  topic: ["単元の確認問題",
    ["直前に読んだ単元の問題を解いて、覚えたかを確かめます。"],
    QUIZ_COMMON,
    [
      "まだ解いていない問題、間違い・迷いの問題、正解した問題の順に出ます。",
      "間違えたら解説を読み、要点カードをもう一度読みましょう。",
    ],
  ],
  other: ["確認問題",
    ["問題を1問ずつ解いて、解説で確かめます。"],
    QUIZ_COMMON,
    ["解説の「根拠」まで読むと、似た問題にも答えやすくなります。"],
  ],
};

function dutyGuide(filing) {
  const [first, second] = filing ? ["届出あり", "届出なし"] : ["義務", "努力義務"];
  return [filing ? "届出あり・なしの仕分け" : "義務・努力義務の仕分け",
    [`項目ごとに「${first}」か「${second}」かを選ぶ練習です。`],
    [
      "選んでから「回答する」を押すと、正解と補足が出ます。",
      "1回は最大10問です。前に間違えた項目が先に出ます。",
    ],
    [
      filing
        ? "「届出あり」になるものを先に覚えると、残りを「届出なし」と判断しやすくなります。"
        : "法令の書き方が「しなければならない」なら義務、「努めなければならない」なら努力義務です。",
    ],
  ];
}

const FALLBACK = ["このアプリ",
  ["第一種衛生管理者の勉強をするためのアプリです。"],
  ["下の5つのメニュー（ホーム・学ぶ・ドリル・模試・記録）で移れます。"],
  ["迷ったら下の「ホーム」に戻り、「今日の1セット」から始めましょう。"],
];

// 模試の実施中だけ、先頭に出す。
const EXAM_ALERT = "模試の実施中にこのガイドを開いている間は、残り時間の時計は止まりません。";
const EXAM_QUICK = [
  "選択肢を押すと回答が保存されます（押し直しで変更）。",
  "迷う問題は「見直し印を付ける」。番号を押すとその問題へ移れます。",
  "終わったら「採点する」。閉じるボタンで問題に戻れます。",
];

function pickGuide(screen, params) {
  const key = params?.key;
  if (screen === "quiz") {
    if (key === "today" || key === "review") return QUIZ_GUIDES[key];
    return typeof key === "string" && key.startsWith("topic:") ? QUIZ_GUIDES.topic : QUIZ_GUIDES.other;
  }
  if (screen === "duties") return dutyGuide(key === "filing");
  return Object.hasOwn(GUIDES, screen) ? GUIDES[screen] : FALLBACK;
}

// { title, alert: 文字列|null, quick: 3行|null, sections: [{ heading, lines }] を3つ }
export function getScreenHelp(screen, params) {
  const [title, ...groups] = pickGuide(screen, params);
  const exam = screen === "exam";
  return {
    title,
    alert: exam ? EXAM_ALERT : null,
    quick: exam ? [...EXAM_QUICK] : null,
    sections: groups.map((lines, index) => ({ heading: HEADINGS[index], lines: [...lines] })),
  };
}

/* ---------- はじめ方・困った時 ---------- */

const START_SECTIONS = [
  { heading: "合格までの勉強の流れ", ordered: true, lines: [
    "「学ぶ」で単元を選び、要点カードを読んで確認問題を解きます。",
    "毎日「今日の1セット」か「サクッと1問1答」で続けます。",
    "「間違い・迷いを復習」で、苦手を残さないようにします。",
    "足切りメーターを見て、低い範囲を読み直します。",
    "ミニ模試で慣れてから、本番模試に挑戦します。",
  ] },
  { heading: "iPhone のホーム画面に追加する", ordered: true, lines: [
    "Safari でこのアプリを開きます。",
    "共有ボタン（四角から上向き矢印）を押します。",
    "「ホーム画面に追加」→「追加」を押します。",
    "以後は、追加したアイコンから開きます。",
  ] },
  { heading: "Android などのスマホの場合", lines: [
    "ブラウザ（Chrome など）のメニューから「ホーム画面に追加」を選びます。名前はブラウザによって違います。",
  ] },
  { heading: "記録の保存場所の注意", lines: [
    "iPhone では、Safari のタブとホーム画面のアイコンで、記録の保存場所が別になります。",
    "タブで勉強した記録を移す時は、タブ側の「記録」で控えを書き出し、アイコン側で「控えから復元」します。",
  ] },
  { heading: "記録の控えの取り方", ordered: true, lines: [
    "下の「記録」を押します。",
    "「控えを書き出す」を押します。",
    "「ダウンロード」で保存するか、「コピー」してメモなどに貼り付けます。",
    "週1回と、アイコンの削除・ブラウザのデータ消去・開くURLの変更の前に行います。",
  ] },
];

const QUESTIONS = [
  ["同じ問題が何度も出ます。",
    "間違えた問題や迷った問題を先に出すためです。1問1答では、間違えた問題を少しあとでもう一度出します。"],
  ["正解したのに復習に入っています。",
    "「迷った」を押したか、理由を聞く問題で理由を間違えた時です。もう一度正解して「迷った」を押さなければ外れます。"],
  ["要点カードを読んだのに「未学習」のままです。",
    "「学習済」になるのは、要点カードの「確認問題へ」を押した時です。"],
  ["「選択肢を隠す」を押しても隠れません。",
    "次の問題から効きます。○×の問題、「誤っているもの」などを選ぶ問題、仕分けや物質の問題は隠れません。"],
  ["ドリルをやってもメーターが動きません。",
    "足切りメーターは単元の問題だけで計算します。ドリル・計算・仕分けや物質の問題の回答は入りません。"],
  ["模試を途中でやめられますか。",
    "やめられます。別の画面に移るかアプリを閉じると時計が止まり、ホームの「模試の続き」で再開できます。強制終了した時は、直前に保存した時点の残り時間に戻ります。"],
  ["記録が空に見えます。",
    "いつもと違う開き方（タブとアイコン、別のブラウザ、別のURL、別の端末、プライベートブラウズ）かもしれません。そのまま勉強を始めず、いつもの開き方に戻してください。控えがあれば「記録」から復元できます。"],
  ["「未保存」や保存の失敗が出ました。",
    "スマホの空き容量と、プライベートブラウズでないかを確かめて開き直してください。開き直したら「記録」で内容を確かめ、控えを書き出しておきましょう。"],
  ["弱点レシピとは何ですか。",
    "間違えた問題と迷った問題から、AI に応用問題を頼む文章を作る機能です。「記録」の画面にあります。"],
  ["アプリが開けません。",
    "電波や通信状態を確かめて開き直してください。直らない時は、アプリを共有してくれた人へ伝えてください。"],
];

const WORDS = [
  ["単元", "勉強する内容のひとまとまりです。"],
  ["要点カード", "単元の大事な点を短くまとめたものです。"],
  ["足切り", "1つの範囲でも点が基準より低いと、合計点が高くても不合格になる決まりです。"],
  ["迷った", "正解しても自信が無い時の印です。復習に入ります。"],
  ["ドリル", "テーマを絞った練習です。"],
  ["模試", "時間を測って解く、本番に近い練習です。"],
  ["見直し印", "模試で、あとで戻りたい問題に付ける印です。"],
  ["控え", "学習記録のコピーです。記録が消えた時に戻すために取っておきます。"],
  ["復元", "控えを読み込んで、記録を戻すことです。"],
  ["基礎問題のみ", "その単元に、応用の問題がまだ無いという意味です。"],
];

/* ---------- DOM の小道具 ---------- */

function el(tag, className, text, children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (children) node.append(...children.filter(Boolean));
  return node;
}

function list(tag, lines) {
  return el(tag, "help-list", null, lines.map((line) => el("li", null, line)));
}

function section(heading, ...children) {
  return el("section", "help-section", null, [el("h3", "help-heading", heading), ...children]);
}

function screenContent({ alert, quick, sections }) {
  return [
    alert ? el("p", "help-alert", alert) : null,
    quick ? section("まず3行", list("ul", quick)) : null,
    ...sections.map(({ heading, lines }) => section(heading, list("ul", lines))),
  ].filter(Boolean);
}

function startContent() {
  return START_SECTIONS.map(({ heading, lines, ordered }) => section(heading, list(ordered ? "ol" : "ul", lines)));
}

function troubleContent() {
  const answers = QUESTIONS.map(([question, answer]) =>
    el("div", "help-qa", null, [el("p", "help-question", question), el("p", null, answer)]),
  );
  const words = WORDS.flatMap(([word, meaning]) => [el("dt", null, word), el("dd", null, meaning)]);
  return [section("よくある疑問", ...answers), section("やさしい用語集", el("dl", "help-words", null, words))];
}

/* ---------- 上重ねのガイド ---------- */

export function createHelp({ ctx }) {
  let current = { screen: "home", params: {} };

  function control(label, className, onClick) {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", () => {
      try {
        onClick();
      } catch (error) {
        ctx.notify(`画面の操作に失敗しました：${error.message}`, "error");
      }
    });
    return node;
  }

  const trigger = control("？ 使い方", "help-trigger", () => open("screen"));
  trigger.setAttribute("aria-haspopup", "dialog");
  const title = el("h2", "help-title");
  const closeButton = control("閉じる", "help-close", close);
  const tabs = TABS.map(({ id, label }) => ({ id, node: control(label, "help-tab", () => show(id)) }));
  const body = el("div", "help-body");
  const sheet = el("div", "help-sheet", null, [
    el("div", "help-head", null, [title, closeButton]),
    el("div", "help-tabs", null, tabs.map((tab) => tab.node)),
    body,
  ]);
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "使い方");
  const overlay = el("div", "help-backdrop", null, [sheet]);
  overlay.hidden = true;

  // 背景（シートの外）を押した時だけ閉じる。
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });

  function show(tabId) {
    const help = getScreenHelp(current.screen, current.params);
    title.textContent = `使い方：${help.title}`;
    for (const { id, node } of tabs) node.setAttribute("aria-pressed", String(id === tabId));
    if (tabId === "start") body.replaceChildren(...startContent());
    else if (tabId === "trouble") body.replaceChildren(...troubleContent());
    else body.replaceChildren(...screenContent(help));
    body.scrollTop = 0;
  }

  function open(tabId = "screen") {
    try {
      show(TABS.some((tab) => tab.id === tabId) ? tabId : "screen");
      overlay.hidden = false;
      // 下の画面のボタンがキー操作で押されないよう、ガイド内へ移す。
      closeButton.focus?.({ preventScroll: true });
    } catch (error) {
      ctx.notify(`画面の操作に失敗しました：${error.message}`, "error");
    }
  }

  function close() {
    if (overlay.hidden) return;
    try {
      overlay.hidden = true;
      body.replaceChildren();
      trigger.focus?.({ preventScroll: true });
    } catch (error) {
      overlay.hidden = true;
      ctx.notify(`画面の操作に失敗しました：${error.message}`, "error");
    }
  }

  function setScreen(screen, params = {}) {
    current = { screen, params };
  }

  return { button: trigger, overlay, setScreen, open, close };
}

/* ---------- 初回のようこそカード ---------- */

// 問題も単元も模試履歴もまだ0件で、途中の模試も無い間だけカードを返す。それ以外は null。
export function buildWelcomeCard(record, onOpenHelp) {
  const blank = (value) => Object.keys(value ?? {}).length === 0;
  const hasExams = Array.isArray(record?.exams) && record.exams.length > 0;
  if (!record || !blank(record.items) || !blank(record.topics) || Object.hasOwn(record, "examDraft") || hasExams) {
    return null;
  }
  const more = el("button", "button", "はじめ方を詳しく見る");
  more.type = "button";
  more.addEventListener("click", () => onOpenHelp("start"));
  return el("section", "card welcome-card", null, [
    el("h2", "section-title", "はじめての方へ"),
    el("p", "note note-warn",
      "先にこのページをスマホの「ホーム画面に追加」して、追加したアイコンから使ってください（iPhone はタブとアイコンで記録が別になります）。"),
    list("ol", [
      "下の「学ぶ」で単元を1つ選び、要点カードを読む",
      "「確認問題へ」を押して解いてみる",
      "慣れたら「今日の1セット」や「サクッと1問1答」で毎日続ける",
    ]),
    el("p", null, "迷った時は、右上の「？ 使い方」を押すと、どの画面でも説明を読めます。"),
    more,
  ]);
}
