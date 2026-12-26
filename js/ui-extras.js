// ドリルの画面 drills / contrasts / traps / substances / pair / duties。
// 文字はすべて textContent と DOM API で出す。時刻・乱数・記録は ctx から受ける。
import { buildChoices, save, sourceLine, loadRecord } from "./ui-core.js";
import { applyAnswers } from "./study-engine.js";
import { filterExtras, buildPairDrill, buildSortDrill } from "./drill-engine.js";

const DRILL_MENU = [
  { screen: "contrasts", label: "紛らわしい物くらべ" },
  { screen: "traps", label: "ワナ図鑑" },
  { screen: "substances", label: "有害物質図鑑" },
  { screen: "pair", label: "有害物質ペア合わせ" },
  { screen: "duties", params: { key: "obligation" }, label: "義務・努力義務の仕分け" },
  { screen: "duties", params: { key: "filing" }, label: "届出あり・なしの仕分け" },
  { screen: "calcs", label: "計算の段階練習" },
  { screen: "figures", label: "図解で覚える" },
];

// 図鑑の見出し順と区分名。色は class（cat-<category>）で付け、区分名も必ず文字で出す。
const CATEGORIES = [
  { id: "solvent-1", label: "第1種有機溶剤" },
  { id: "solvent-2", label: "第2種有機溶剤" },
  { id: "solvent-3", label: "第3種有機溶剤" },
  { id: "special", label: "特定化学物質" },
  { id: "metal", label: "金属類" },
  { id: "other", label: "その他有害要因" },
];

const AXIS_TITLES = {
  obligation: "義務／努力義務の仕分け",
  filing: "届出あり／なしの仕分け",
};

/* ---------- DOM の小道具 ---------- */

function el(tag, className, text, children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (children) node.append(...children.filter(Boolean));
  return node;
}

// クリック処理の例外は知らせて止める（画面はそのまま残す）。
function button(ctx, label, className, onClick) {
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

function goButton(ctx, label, screen, params, className = "button") {
  return button(ctx, label, className, () => ctx.go(screen, params));
}

function actions(...buttons) {
  return el("div", "actions", null, buttons);
}

function bulletList(lines) {
  return el("ul", "card-lines", null, lines.map((line) => el("li", "card-line", line)));
}

function emptyBlock(ctx) {
  return [el("p", "empty", "今はありません。"), actions(goButton(ctx, "ドリルへ戻る", "drills"))];
}

/* ---------- ドリル一覧 ---------- */

function renderDrills(container, params, ctx) {
  const buttons = DRILL_MENU.map((item) => goButton(ctx, item.label, item.screen, item.params));
  container.append(el("div", "drill-menu", null, buttons));
}

/* ---------- カードの共通部品 ---------- */

function requireStr(value, label) {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label}が欠けています。`);
  return value;
}

// カードの末尾：根拠と、関係する単元の要点カードへの入口。
function cardFooter(ctx, item) {
  requireStr(item.basis, `${item.id ?? "教材"} の根拠`);
  requireStr(item.checkedOn, `${item.id ?? "教材"} の確認日`);
  const seen = new Set();
  const links = [];
  for (const topicId of item.topicIds ?? []) {
    if (seen.has(topicId)) continue;
    seen.add(topicId);
    const topic = ctx.data.byKind.topics.find((entry) => entry.id === topicId);
    if (topic) links.push(goButton(ctx, `要点カード：${topic.title}`, "card", { key: topicId }));
  }
  return links.length ? [sourceLine(item), actions(...links)] : [sourceLine(item)];
}

function areaFilter(ctx, screen, current) {
  const options = [{ id: null, name: "全部" }, ...ctx.data.areas];
  const buttons = options.map((area) => {
    const active = area.id === current;
    const params = area.id === null ? {} : { key: area.id };
    const node = goButton(ctx, area.name, screen, params, active ? "button button-primary" : "button");
    node.setAttribute("aria-pressed", String(active));
    return node;
  });
  return el("div", "area-filter", null, buttons);
}

// 範囲で絞れるカード一覧。0件でも絞り込みの列は残す。
function renderFiltered(container, params, ctx, { screen, kind, buildCard }) {
  const areaId = params.key || null;
  const items = ctx.data.byKind[kind];
  container.append(areaFilter(ctx, screen, areaId));
  if (items.length === 0) {
    container.append(...emptyBlock(ctx));
    return;
  }
  const shown = filterExtras(items, ctx.data, areaId);
  if (shown.length === 0) {
    container.append(el("p", "empty", "この範囲にはまだありません"));
    return;
  }
  container.append(...shown.map((item) => buildCard(ctx, item)));
}

/* ---------- 対比カード・ワナ図鑑 ---------- */

function contrastSide(side, label) {
  if (!side || !Array.isArray(side.points) || side.points.length === 0) throw new Error(`${label}が欠けています。`);
  return el("div", "contrast-side", null, [el("h4", "section-title", requireStr(side.name, label)), bulletList(side.points)]);
}

function contrastCard(ctx, item) {
  return el("article", "card contrast-card", null, [
    el("h3", "section-title", requireStr(item.title, `${item.id ?? "対比"} の題名`)),
    contrastSide(item.left, `${item.id ?? "対比"} の左側`),
    contrastSide(item.right, `${item.id ?? "対比"} の右側`),
    item.tip ? el("p", "note note-info", `覚え方：${item.tip}`) : null,
    ...cardFooter(ctx, item),
  ]);
}

function trapCard(ctx, item) {
  return el("article", "card trap-card", null, [
    el("h3", "section-title", requireStr(item.title, `${item.id ?? "ワナ"} の題名`)),
    el("p", "note note-warn", `ワナ：${requireStr(item.trap, `${item.id ?? "ワナ"} のワナ`)}`),
    el("p", "note note-ok", `正しくは：${requireStr(item.truth, `${item.id ?? "ワナ"} の正答`)}`),
    item.tip ? el("p", "note note-info", `覚え方：${item.tip}`) : null,
    ...cardFooter(ctx, item),
  ]);
}

function renderContrasts(container, params, ctx) {
  renderFiltered(container, params, ctx, { screen: "contrasts", kind: "contrasts", buildCard: contrastCard });
}

function renderTraps(container, params, ctx) {
  renderFiltered(container, params, ctx, { screen: "traps", kind: "traps", buildCard: trapCard });
}

/* ---------- 有害物質図鑑 ---------- */

function categoryTag(category) {
  return el("span", `cat-tag cat-${category.id}`, category.label);
}

function substanceCard(ctx, item, category) {
  if (!Array.isArray(item.metabolites) || !Array.isArray(item.effects) || item.effects.length === 0) {
    throw new Error(`${item.id ?? "物質"} の項目が欠けています。`);
  }
  const metabolites = item.metabolites.length
    ? el("p", "answer-line", `尿中代謝物：${item.metabolites.join("、")}`)
    : null;
  return el("article", "card substance-card", null, [
    el("h3", "section-title", requireStr(item.title, `${item.id ?? "物質"} の物質名`)),
    el("div", "tags", null, [categoryTag(category)]),
    metabolites,
    el("p", "muted", "健康障害"),
    bulletList(item.effects),
    item.note ? el("p", "note note-info", item.note) : null,
    ...cardFooter(ctx, item),
  ]);
}

function renderSubstances(container, params, ctx) {
  const items = ctx.data.byKind.substances;
  if (items.length === 0) {
    container.append(...emptyBlock(ctx));
    return;
  }
  // 知らない区分は黙って落とさず、画面を止めて知らせる。
  const unknown = items.find((item) => !CATEGORIES.some((category) => category.id === item.category));
  if (unknown) throw new Error(`${unknown.id} の区分が分かりません：${unknown.category}`);
  for (const category of CATEGORIES) {
    const group = items.filter((item) => item.category === category.id);
    if (group.length === 0) continue;
    container.append(
      el("section", "area-group", null, [
        el("h2", "section-title", null, [categoryTag(category)]),
        ...group.map((item) => substanceCard(ctx, item, category)),
      ]),
    );
  }
}

/* ---------- ペア合わせ・仕分けの演習 ---------- */

// questions は drill-engine が並べた順のまま出す（choices も並べ替えない）。
function runDrill(container, ctx, { label, kind, questions, showContext = true }) {
  const stage = el("div", "area-group");
  container.append(stage);
  const total = questions.length;
  let index = 0;
  let correct = 0;
  let unsaved = 0;

  if (total === 0) {
    stage.append(...emptyBlock(ctx));
    return;
  }

  function showSummary() {
    stage.replaceChildren(
      ...(showContext ? [el("p", "quiz-context", label)] : []),
      el("p", "quiz-summary", `${total}問中 ${correct}問正解`),
    );
    if (unsaved > 0) stage.append(el("p", "unsaved", `未保存の回答が ${unsaved}問あります。`));
    stage.append(actions(goButton(ctx, "ドリルへ戻る", "drills"), goButton(ctx, "ホームへ", "home")));
    globalThis.scrollTo?.(0, 0);
  }

  function showQuestion() {
    const question = questions[index];
    requireStr(question?.stem, `${question?.id ?? "ドリル"} の問題文`);
    if (!Array.isArray(question.choices) || !question.choices.some((choice) => choice?.id === question.answer)) {
      throw new Error(`${question?.id ?? "ドリル"} の選択肢または正解が不正です。`);
    }
    let selectedId = null;
    let answered = false;

    const choices = buildChoices(ctx, question.choices, (id) => {
      selectedId = id;
      submit.disabled = false;
    });
    const result = el("div", "quiz-result");
    const submit = button(ctx, "回答する", "button button-primary", () => {
      if (answered || selectedId === null) return;
      // 二度押しで二重に記録しないよう、書く前に閉じる。
      answered = true;
      submit.disabled = true;
      choices.lock();
      const ok = selectedId === question.answer;
      const entry = { id: question.id, ok, kind, unsure: false };
      const saved = save(ctx, (draft) => { applyAnswers(draft, [entry], ctx.now()); });
      if (ok) correct += 1;
      if (!saved) unsaved += 1;
      choices.reveal(question.answer, selectedId);
      submitArea.hidden = true;
      result.append(buildExplanation(question, ok, saved), nextButton());
    });
    submit.disabled = true;
    const submitArea = actions(submit);

    stage.replaceChildren(
      ...(showContext ? [el("p", "quiz-context", label)] : []),
      el("p", "quiz-progress", `問題 ${index + 1}／${total}`),
      el("p", "quiz-stem", question.stem),
      choices.element,
      submitArea,
      result,
    );
    globalThis.scrollTo?.(0, 0);
  }

  function buildExplanation(question, ok, saved) {
    const answer = question.choices.find((choice) => choice.id === question.answer);
    return el("div", `explanation ${ok ? "is-correct" : "is-wrong"}`, null, [
      el("p", "result", ok ? "正解" : "不正解"),
      saved ? null : el("p", "unsaved", "未保存（保存を確かめられませんでした。記録画面で確認してください）"),
      el("p", "answer-line", `正しい答え：${answer ? answer.text : question.answer}`),
      question.note ? el("p", "explanation-text", question.note) : null,
      sourceLine(ctx.data.byId[question.id]),
    ]);
  }

  function nextButton() {
    const last = index + 1 >= total;
    return actions(
      button(ctx, last ? "結果を見る" : "次の問題", "button button-primary", () => {
        if (last) {
          showSummary();
          return;
        }
        index += 1;
        showQuestion();
      }),
    );
  }

  showQuestion();
}

function renderPair(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (!record) return;
  runDrill(container, ctx, {
    label: "有害物質ペア合わせ",
    kind: "substances",
    questions: buildPairDrill(record, ctx.data, ctx.random),
  });
}

function renderDuties(container, params, ctx) {
  const axis = params.key === "filing" ? "filing" : "obligation";
  container.append(el("h2", "section-title", AXIS_TITLES[axis]));
  const record = loadRecord(container, ctx);
  if (!record) return;
  runDrill(container, ctx, {
    label: AXIS_TITLES[axis],
    kind: "duties",
    questions: buildSortDrill(record, ctx.data, axis, ctx.random),
    showContext: false,
  });
}

/* ---------- 登録 ---------- */

export function registerExtras(router) {
  const screens = [
    ["drills", "ドリル", renderDrills],
    ["contrasts", "紛らわしい物くらべ", renderContrasts],
    ["traps", "ワナ図鑑", renderTraps],
    ["substances", "有害物質図鑑", renderSubstances],
    ["pair", "有害物質ペア合わせ", renderPair],
    ["duties", "義務・届出の仕分け", renderDuties],
  ];
  for (const [name, title, render] of screens) {
    router.registerScreen(name, { title, menu: "drill", render });
  }
}
