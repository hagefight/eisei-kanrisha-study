// 計算の段階練習・図解・直前まとめ・成長の振り返りの画面 calcs / calc / figures / figure / sheet / growth。
// 文字はすべて textContent と DOM API で出す。時刻・乱数・記録・教材の文字は ctx から受ける。
import { buildChoices, save, sourceLine, loadRecord } from "./ui-core.js";
import { applyAnswers, judgePass } from "./study-engine.js";
import { gradeStep, checkSvg, summarySheet, growth } from "./exam-engine.js";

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

function requireStr(value, label) {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label}が欠けています。`);
  return value;
}

// 教材の末尾：根拠と、関係する単元の要点カードへの入口。
function itemFooter(ctx, item) {
  requireStr(item.basis, `${item.id} の根拠`);
  requireStr(item.checkedOn, `${item.id} の確認日`);
  const links = [];
  for (const topicId of new Set(item.topicIds ?? [])) {
    const topic = ctx.data.byKind.topics.find((entry) => entry.id === topicId);
    if (topic) links.push(goButton(ctx, `要点カード：${topic.title}`, "card", { key: topicId }));
  }
  return links.length ? [sourceLine(item), actions(...links)] : [sourceLine(item)];
}

// 計算・図の一覧。
function renderItemList(container, ctx, { items, screen }) {
  if (items.length === 0) {
    container.append(el("p", "empty", "今はありません。"), actions(goButton(ctx, "ドリルへ戻る", "drills")));
    return;
  }
  const buttons = items.map((item) =>
    goButton(ctx, requireStr(item.title, `${item.id} の題名`), screen, { key: item.id }),
  );
  container.append(el("div", "drill-menu", null, buttons), actions(goButton(ctx, "ドリルへ戻る", "drills")));
}

/* ---------- 計算の段階練習 ---------- */

function renderCalcs(container, params, ctx) {
  renderItemList(container, ctx, { items: ctx.data.byKind.calcs, screen: "calc" });
}

// 壊れた教材は、解き始める前に止める（途中で止まると記録できないため）。
function validateCalc(item) {
  requireStr(item.title, `${item.id} の題名`);
  requireStr(item.stem, `${item.id} の問題文`);
  requireStr(item.explanation, `${item.id} の解説`);
  requireStr(item.basis, `${item.id} の根拠`);
  requireStr(item.checkedOn, `${item.id} の確認日`);
  if (!Array.isArray(item.steps) || item.steps.length === 0) throw new Error(`${item.id} の段がありません。`);
  for (const step of item.steps) {
    requireStr(step?.prompt, `${item.id} の段の問い`);
    if (step.type === "choice") {
      if (!Array.isArray(step.choices) || step.choices.length < 2) throw new Error(`${item.id} の選択肢が足りません。`);
      const ids = new Set();
      for (const choice of step.choices) {
        if (!choice || typeof choice.id !== "string" || choice.id.length === 0 || ids.has(choice.id)) {
          throw new Error(`${item.id} の選択肢 ID が不正または重複しています。`);
        }
        requireStr(choice.text, `${item.id} の選択肢の文`);
        ids.add(choice.id);
      }
      if (typeof step.answer !== "string" || !ids.has(step.answer)) throw new Error(`${item.id} の正解が選択肢にありません。`);
    } else if (step.type === "number") {
      if (!Number.isFinite(step.answer) || !Number.isFinite(step.tolerance) || step.tolerance < 0) {
        throw new Error(`${item.id} の数値設定が不正です。`);
      }
    } else {
      throw new Error(`${item.id} の段の形が違います。`);
    }
  }
}

function stepAnswerText(step) {
  if (step.type === "choice") return step.choices.find((choice) => choice.id === step.answer).text;
  const unit = step.unit ? ` ${step.unit}` : "";
  const range = step.tolerance > 0 ? `（±${step.tolerance} まで正解）` : "";
  return `${step.answer}${unit}${range}`;
}

// 1段ぶん。確定は1回だけで、正答を出してから onDone(ok) を呼ぶ。
function buildStep(ctx, step, label, onDone) {
  const block = el("div", "step-block", null, [el("p", "quiz-progress", label), el("p", "quiz-stem", step.prompt)]);
  let answered = false;

  function finish(ok, submitArea) {
    answered = true;
    submitArea.hidden = true;
    block.classList.add(ok ? "is-correct" : "is-wrong");
    block.append(el("p", "result", ok ? "正解" : "不正解"), el("p", "answer-line", `正しい答え：${stepAnswerText(step)}`));
    onDone(ok);
  }

  if (step.type === "choice") {
    let selectedId = null;
    const choices = buildChoices(ctx, step.choices, (id) => {
      selectedId = id;
      submit.disabled = false;
    });
    const submit = button(ctx, "回答する", "button button-primary", () => {
      if (answered || selectedId === null) return;
      choices.lock();
      choices.reveal(step.answer, selectedId);
      finish(selectedId === step.answer, submitArea);
    });
    submit.disabled = true;
    const submitArea = actions(submit);
    block.append(choices.element, submitArea);
    return block;
  }

  const input = el("input");
  input.type = "text";
  input.inputMode = "decimal";
  input.autocomplete = "off";
  input.setAttribute("aria-label", step.prompt);
  const invalid = el("p", "error-text");
  const submit = button(ctx, "回答する", "button button-primary", () => {
    if (answered) return;
    const graded = gradeStep(step, input.value);
    // 数値と読めない入力は聞き直す（段は進めず、記録もしない）。
    if (!graded.valid) {
      invalid.textContent = "数値で入力してください（例：0.5）。";
      return;
    }
    invalid.textContent = "";
    input.disabled = true;
    finish(graded.ok, submitArea);
  });
  const submitArea = actions(submit);
  const field = el("div", "step-input", null, [input, step.unit ? el("span", "step-unit", step.unit) : null]);
  block.append(field, invalid, submitArea);
  return block;
}

function renderCalc(container, params, ctx) {
  const item = ctx.data.byKind.calcs.find((entry) => entry.id === params.key);
  if (!item) {
    container.append(el("p", "empty", "計算問題が見つかりません。"), actions(goButton(ctx, "計算の一覧へ", "calcs")));
    return;
  }
  validateCalc(item);
  if (!loadRecord(container, ctx)) return;

  const total = item.steps.length;
  const results = [];
  const stage = el("div", "area-group");
  container.append(el("h2", "section-title", item.title), el("p", "quiz-stem", item.stem), stage);

  // 記録は全段が終わった時の1回だけ（途中で離れた分は残さない）。
  function showSummary() {
    const ok = results.every(Boolean);
    const entry = { id: item.id, ok, kind: "calcs", unsure: false };
    const saved = save(ctx, (draft) => { applyAnswers(draft, [entry], ctx.now()); });
    stage.append(
      el("div", `explanation ${ok ? "is-correct" : "is-wrong"}`, null, [
        el("p", "result", ok ? "全段正解" : `${total}段中 ${results.filter(Boolean).length}段正解`),
        saved ? null : el("p", "unsaved", "未保存（保存を確かめられませんでした。記録画面で確認してください）"),
        el("p", "explanation-text", item.explanation),
      ]),
      ...itemFooter(ctx, item),
      actions(goButton(ctx, "計算の一覧へ", "calcs"), goButton(ctx, "ドリルへ戻る", "drills")),
    );
  }

  function showStep(index) {
    stage.append(
      buildStep(ctx, item.steps[index], `段 ${index + 1}／${total}`, (ok) => {
        results.push(ok);
        if (index + 1 < total) showStep(index + 1);
        else showSummary();
      }),
    );
  }

  showStep(0);
}

/* ---------- 図解 ---------- */

function renderFigures(container, params, ctx) {
  renderItemList(container, ctx, { items: ctx.data.byKind.figures, screen: "figure" });
}

// 図の部位と下の一覧は同じ key で連動する。戻り値は後片付け（読込の結果を捨てる）。
function renderFigure(container, params, ctx) {
  const item = ctx.data.byKind.figures.find((entry) => entry.id === params.key);
  if (!item) {
    container.append(el("p", "empty", "図が見つかりません。"), actions(goButton(ctx, "図の一覧へ", "figures")));
    return;
  }
  requireStr(item.title, `${item.id} の題名`);
  if (!Array.isArray(item.parts) || item.parts.length === 0) throw new Error(`${item.id} の部位がありません。`);
  const partKeys = new Set();
  for (const part of item.parts) {
    const key = requireStr(part?.key, `${item.id} の部位キー`);
    if (partKeys.has(key)) throw new Error(`${item.id} の部位キーが重複しています：${key}`);
    partKeys.add(key);
    requireStr(part?.label, `${item.id} の部位名`);
    requireStr(part?.desc, `${item.id} の部位の説明`);
  }

  let alive = true;
  let hidden = false;
  let activeKey = null;
  let shapes = [];

  const rows = item.parts.map((part) => {
    const name = el("span", "choice-text");
    const desc = el("span", "choice-why");
    const node = button(ctx, "", "", () => select(part.key));
    node.append(name, desc);
    return { part, node, name, desc };
  });

  // 隠すモードでは、押した1つだけ名前と説明を開く。
  function refresh() {
    rows.forEach(({ part, node, name, desc }, index) => {
      const active = part.key === activeKey;
      const open = !hidden || active;
      node.classList.toggle("is-active", active);
      node.setAttribute("aria-pressed", String(active));
      name.textContent = `${index + 1}. ${open ? part.label : "？（押して確認）"}`;
      desc.textContent = open ? part.desc : "";
      desc.hidden = !open;
    });
    for (const shape of shapes) shape.classList.toggle("is-active", shape.getAttribute("data-part") === activeKey);
  }

  function select(key) {
    activeKey = key;
    refresh();
  }

  const toggle = button(ctx, "名前を隠す", "button button-toggle", () => {
    hidden = !hidden;
    activeKey = null;
    toggle.textContent = hidden ? "名前を表示する" : "名前を隠す";
    toggle.setAttribute("aria-pressed", String(hidden));
    refresh();
  });
  toggle.setAttribute("aria-pressed", "false");

  const box = el("div", "figure-box", null, [el("p", "muted", "図を読み込んでいます。")]);
  container.append(
    el("h2", "section-title", item.title),
    toggle,
    box,
    el("div", "figure-list", null, rows.map((row) => row.node)),
    ...itemFooter(ctx, item),
    actions(goButton(ctx, "図の一覧へ", "figures")),
  );
  refresh();

  async function loadSvg() {
    const text = await ctx.readText(`figures/${item.id}.svg`);
    if (!alive) return;
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const reason = checkSvg(doc.documentElement);
    if (reason) throw new Error(reason);
    const svg = document.importNode(doc.documentElement, true);
    shapes = [...svg.querySelectorAll("[data-part]")];
    const svgKeys = new Set(shapes.map((shape) => shape.getAttribute("data-part")).filter(Boolean));
    for (const key of partKeys) {
      if (!svgKeys.has(key)) throw new Error(`図に部位 ${key} がありません。`);
    }
    for (const key of svgKeys) {
      if (!partKeys.has(key)) throw new Error(`一覧に無い部位 ${key} が図にあります。`);
    }
    for (const shape of shapes) {
      const key = shape.getAttribute("data-part");
      shape.addEventListener("click", (event) => {
        event.stopPropagation();
        select(key);
      });
    }
    box.replaceChildren(svg);
    refresh();
  }

  loadSvg().catch((error) => {
    if (!alive) return;
    box.replaceChildren(el("p", "error-text", `図を表示できません：${error.message}`));
    ctx.notify(`図を表示できません（${item.id}）：${error.message}`, "error");
  });

  return () => {
    alive = false;
  };
}

/* ---------- まとめ・成長の共通部品 ---------- */

function block(title, ...children) {
  return el("section", "sheet-block", null, [el("h2", "section-title", title), ...children]);
}

function none(text = "今はありません。") {
  return el("p", "empty", text);
}

// percent が null の時は棒を出さず、値の文字（—）だけを見せる。
function barRow(label, percent, value, state = "") {
  const fill = el("div", "bar-fill");
  fill.style.width = `${percent ?? 0}%`;
  return el("div", state ? `bar-row ${state}` : "bar-row", null, [
    el("span", null, label),
    el("div", "bar-track", null, [fill]),
    el("span", null, value),
  ]);
}

function examDay(exam) {
  const date = new Date(exam.finishedAt);
  return Number.isNaN(date.getTime()) ? "—" : `${date.getMonth() + 1}/${date.getDate()}`;
}

function examTitle(exam) {
  const mode = exam?.mode === "full" ? "本番" : exam?.mode === "mini" ? "ミニ" : "不明";
  const level = exam?.level === "applied" ? "応用のみ" : exam?.level === "all" ? "全レベル" : "不明";
  return `${mode}・${level}`;
}

function examScore(exam) {
  const pct = Number.isFinite(exam?.totalPercent) ? `${exam.totalPercent}%` : "不明";
  const pts = Number.isFinite(exam?.totalPoints) ? `${exam.totalPoints}点` : "不明";
  const judge = typeof exam?.pass === "boolean" ? (exam.pass ? "合格" : "不合格") : "判定なし";
  return `${pct}（${pts}）${judge}`;
}

/* ---------- 直前まとめ ---------- */

function answerText(question) {
  if (question.type === "ox") return question.answer === "o" ? "○" : "×";
  return question.choices.find((choice) => choice.id === question.answer)?.text ?? question.answer;
}

function weakQuestion(question) {
  return el("li", null, null, [
    el("p", "quiz-stem", question.stem),
    el("p", "answer-line", `正しい答え：${answerText(question)}`),
    el("p", "explanation-text", question.explanation),
  ]);
}

function weakTopic(ctx, { topic, count }) {
  return el("li", null, null, [
    el("h3", "section-title", `${topic.title}（弱点 ${count}問）`),
    el("ul", "card-lines", null, topic.card.map((line) => el("li", "card-line", line))),
    actions(goButton(ctx, `要点カード：${topic.title}`, "card", { key: topic.id })),
  ]);
}

function lastExam(ctx, exam) {
  if (!exam) return [none("まだ模試の記録はありません。")];
  if (!exam.areas || typeof exam.areas !== "object" || Array.isArray(exam.areas)) {
    return [el("p", "error-text", "直近の模試の記録が読めません。")];
  }
  const judged = judgePass(exam.areas, ctx.data);
  const rows = ctx.data.areas.map((area) => {
    const { n, ok, percent, pass, unattempted } = judged.areas[area.id];
    if (unattempted) return barRow(area.name, null, "—");
    return barRow(area.name, percent, `${percent}%（${ok}/${n}）`, pass ? "is-pass" : "is-fail");
  });
  return [el("p", "answer-line", `${examDay(exam)} ${examTitle(exam)}：${examScore(exam)}`), ...rows];
}

// 模試の履歴が壊れている時は summarySheet・growth が例外を出し、ルーターが知らせて止める。
function renderSheet(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (!record) return;
  const sheet = summarySheet(record, ctx.data);
  container.append(
    block(
      `弱点の問題（${sheet.questions.length}問）`,
      sheet.questions.length ? el("ol", null, null, sheet.questions.map(weakQuestion)) : none(),
    ),
    block(
      "弱点の単元の要点",
      sheet.topics.length ? el("ul", null, null, sheet.topics.map((entry) => weakTopic(ctx, entry))) : none(),
    ),
    block(
      "間違えた計算",
      sheet.calcs.length
        ? el("div", "actions", null, sheet.calcs.map((calc) => goButton(ctx, calc.title, "calc", { key: calc.id })))
        : none(),
    ),
    block("直近の模試（範囲別）", ...lastExam(ctx, sheet.exam)),
  );
}

/* ---------- 成長の振り返り ---------- */

function firstRow(label, { n, ok, percent }) {
  return barRow(label, percent, n ? `${percent}%（${ok}/${n}）` : "—");
}

// 学習量（問題＋ドリル）と正答率（問題のみ）の2つの箱。
function periodBlocks(title, periods, label) {
  const max = Math.max(1, ...periods.map((period) => period.total));
  return [
    block(
      `${title}の学習量`,
      ...periods.map((period) => barRow(label(period), (period.total * 100) / max, `${period.total}問`)),
    ),
    block(
      `${title}の正答率（問題のみ）`,
      ...periods.map((period) => barRow(label(period), period.percent, period.n ? `${period.percent}%` : "—")),
    ),
  ];
}

function examBlock(title, exams) {
  const rows = exams.map((exam) => {
    const label = exam?.level === "applied" ? `${examDay(exam)} 応用` : examDay(exam);
    const pct = Number.isFinite(exam?.totalPercent) ? exam.totalPercent : null;
    const state = typeof exam?.pass === "boolean" ? (exam.pass ? "is-pass" : "is-fail") : "";
    return barRow(label, pct, examScore(exam), state);
  });
  return block(title, ...(rows.length ? rows : [none("まだありません。")]));
}

function areaFirstStats(record, data, areaId) {
  let n = 0;
  let ok = 0;
  const items = record?.items ?? {};
  for (const q of data.byKind.questions) {
    if (!q.id.startsWith("q-") || q.retired || data.byId[q.topicId]?.area !== areaId) continue;
    const item = items[q.id];
    if (typeof item?.firstOk !== "boolean") continue;
    n += 1;
    if (item.firstOk) ok += 1;
  }
  return { n, ok, percent: n ? Math.floor((ok * 100) / n) : null };
}

function renderGrowth(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (!record) return;
  const data = ctx.data;
  const now = ctx.now();
  const total = growth(record, data, now);
  const areaRows = data.areas.map((area) => firstRow(area.name, areaFirstStats(record, data, area.id)));
  const shortDay = (key) => key.slice(5).replace("-", "/");
  container.append(
    block("初見の正答率", firstRow("全体", total.first), ...areaRows),
    block("克服した問題", el("p", "answer-line", `${total.overcome}問（間違えた後、正解できた問題）`)),
    ...periodBlocks("日別（14日）", total.daily, (day) => shortDay(day.date)),
    ...periodBlocks("週別（8週）", total.weekly, (week) => `${shortDay(week.from)}〜`),
    examBlock("ミニ模試の点の移り変わり", total.exams.mini),
    examBlock("本番模試の点の移り変わり", total.exams.full),
  );
}

/* ---------- 登録 ---------- */

export function registerTools(router) {
  const screens = [
    ["calcs", "計算の段階練習", "drill", renderCalcs],
    ["calc", "計算の段階練習", "drill", renderCalc],
    ["figures", "図解で覚える", "drill", renderFigures],
    ["figure", "図解で覚える", "drill", renderFigure],
    ["sheet", "直前まとめシート", "exam", renderSheet],
    ["growth", "成長の振り返り", "exam", renderGrowth],
  ];
  for (const [name, title, menu, render] of screens) {
    router.registerScreen(name, { title, menu, render });
  }
}
