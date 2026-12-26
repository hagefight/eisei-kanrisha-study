// 画面の土台（ルーター）と学習画面 home / units / card / quiz / guide。
// 文字はすべて textContent と DOM API で出す。時刻・乱数・記録は ctx から受ける。
import {
  areaStats,
  judgePass,
  pickToday,
  pickReview,
  presentQuestion,
  applyAnswers,
  setUnsure,
} from "./study-engine.js";
import { buildWelcomeCard } from "./ui-help.js";
import { RELEASE } from "./version.js";

const MENU_ITEMS = [
  { screen: "home", menu: null, label: "ホーム" },
  { screen: "units", menu: "learn", label: "学ぶ" },
  { screen: "drills", menu: "drill", label: "ドリル" },
  { screen: "exams", menu: "exam", label: "模試" },
  { screen: "record", menu: "record", label: "記録" },
];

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

/* ---------- ルーター ---------- */

export function createRouter({ root, ctx, help }) {
  const screens = new Map();
  let cleanup = null;
  let generation = 0;

  const title = el("h1", "app-title");
  const noticeText = el("p", "notice-text");
  const notice = el("div", "notice", null, [noticeText]);
  notice.hidden = true;
  const main = el("main", "app-main");
  const navButtons = MENU_ITEMS.map((item) => {
    // 下のメニューで移る時だけ知らせを消す（画面内の移動では残し、「未保存」を見落とさない）。
    const node = button(ctx, item.label, "nav-button", () => {
      hideNotice();
      go(item.screen);
    });
    return { item, node };
  });
  const nav = el("nav", "app-nav", null, navButtons.map(({ node }) => node));
  notice.append(button(ctx, "閉じる", "notice-close", hideNotice));
  const header = el("header", "app-header", null, [title, help?.button]);
  const shell = el("div", "app", null, [header, notice, main, nav, help?.overlay]);

  function hideNotice() {
    notice.hidden = true;
    noticeText.textContent = "";
  }

  function notify(message, kind = "info") {
    notice.className = `notice notice-${kind}`;
    notice.setAttribute("role", kind === "error" ? "alert" : "status");
    noticeText.textContent = String(message);
    notice.hidden = false;
  }

  function runCleanup() {
    const fn = cleanup;
    cleanup = null;
    if (!fn) return true;
    try {
      if (fn() === false) {
        cleanup = fn;
        return false;
      }
    } catch (error) {
      notify(`前の画面の後片付けに失敗しました：${error.message}`, "error");
    }
    return true;
  }

  function markNav(name, screen) {
    for (const { item, node } of navButtons) {
      const active = name === item.screen || (name !== "home" && item.menu !== null && screen?.menu === item.menu);
      node.classList.toggle("is-active", active);
      if (active) node.setAttribute("aria-current", "page");
      else node.removeAttribute("aria-current");
    }
  }

  function go(name, params = {}) {
    if (!runCleanup()) return;
    const found = screens.has(name) ? name : "home";
    const screen = screens.get(found);
    const current = ++generation;
    const screenParams = found === name ? (params ?? {}) : {};
    // ガイドは移った先の画面の説明に切り替え、開いていたら閉じる。
    help?.close();
    help?.setScreen(found, screenParams);
    const container = el("div", `screen screen-${found}`);
    main.replaceChildren(container);
    title.textContent = screen?.title ?? "";
    markNav(found, screen);
    globalThis.scrollTo?.(0, 0);
    try {
      if (!screen) throw new Error("ホーム画面が登録されていません");
      const result = screen.render(container, screenParams, ctx);
      if (typeof result === "function") {
        // render の中で別の画面へ移った時は、この画面の後片付けをすぐ行う。
        if (current === generation) cleanup = result;
        else result();
      }
    } catch (error) {
      notify(`画面を表示できませんでした：${error.message}`, "error");
      container.replaceChildren(
        el("p", "error-text", "画面を表示できませんでした。"),
        actions(goButton(ctx, "ホームへ", "home"), goButton(ctx, "記録画面へ", "record")),
      );
    }
  }

  ctx.go = go;
  ctx.notify = notify;
  if (help) ctx.openHelp = (tab) => help.open(tab);

  return {
    registerScreen(name, { title: screenTitle, menu = null, render }) {
      if (screens.has(name)) throw new Error(`画面が二重登録されています: ${name}`);
      screens.set(name, { title: screenTitle, menu, render });
    },
    go,
    start() {
      root.replaceChildren(shell);
      go("home");
    },
  };
}

/* ---------- 共通の部品 ---------- */

// 読めた時は record、読めない時は null（知らせと記録画面への入口を container に足す）。
export function loadRecord(container, ctx) {
  const result = ctx.storage.load();
  if (result.ok) return result.record;
  ctx.notify(result.message, "error");
  container.append(
    el("div", "load-error", null, [
      el("p", "error-text", `記録を読めません：${result.message}`),
      actions(goButton(ctx, "記録画面へ", "record", undefined, "button button-primary")),
    ]),
  );
  return null;
}

// 回答・読了などの保存。失敗・例外は「未保存」と知らせて false。
export function save(ctx, change) {
  let result;
  try {
    result = ctx.storage.update(change);
  } catch (error) {
    result = { ok: false, message: error.message };
  }
  if (!result.ok) ctx.notify(`未保存：${result.message}`, "error");
  return result.ok;
}

function findTopic(data, topicId) {
  return data.byKind.topics.find((topic) => topic.id === topicId);
}

function areaName(data, areaId) {
  return data.areas.find((area) => area.id === areaId)?.name ?? areaId;
}

// record が null の時は学習状態を出さない。
function topicTags(data, record, topicId) {
  const tags = el("span", "tags");
  if (record) {
    const read = Boolean(record.topics[topicId]?.readAt);
    tags.append(el("span", read ? "tag tag-read" : "tag tag-unread", read ? "学習済" : "未学習"));
  }
  if (!data.byKind.questions.some((q) => q.topicId === topicId && q.level === "applied")) {
    tags.append(el("span", "tag tag-preparing", "基礎問題のみ"));
  }
  return tags;
}

export function sourceLine(item) {
  return el("p", "source", `根拠：${item.basis} ／ 確認日：${item.checkedOn}`);
}

/* ---------- ホーム ---------- */

function judgeClass(entry) {
  if (entry.unattempted) return "is-unattempted";
  return entry.pass ? "is-pass" : "is-fail";
}

function buildMeter(area, stat, judged, areaPercent) {
  const value = judged.unattempted
    ? "未演習"
    : `${judged.percent}%${judged.pass ? "" : "（足切り未満）"}`;
  const fill = el("div", "meter-fill");
  fill.style.width = `${judged.unattempted ? 0 : judged.percent}%`;
  const line = el("div", "meter-line");
  line.style.left = `${areaPercent}%`;
  return el("li", `meter ${judgeClass(judged)}`, null, [
    el("div", "meter-head", null, [el("span", "meter-name", area.name), el("span", "meter-value", value)]),
    el("div", "meter-bar", null, [fill, line]),
    el("div", "meter-count", `解いた ${stat.n}／全 ${stat.total}`),
  ]);
}

function buildMeters(data, record) {
  const stats = areaStats(record, data);
  const judged = judgePass(stats, data);
  const list = el("ul", "meter-list");
  for (const area of data.areas) {
    list.append(buildMeter(area, stats[area.id], judged.areas[area.id], data.pass.areaPercent));
  }
  const maxPoints = data.areas.reduce((sum, area) => sum + area.points, 0);
  const unjudged = judged.pass === null;
  const totalText = unjudged
    ? "全体判定：なし（未演習の範囲があります）"
    : `全体 ${judged.totalPoints}／${maxPoints}点（${judged.totalPercent}%）：` +
      (judged.pass ? "合格の基準を満たしています" : "合格の基準に届いていません");
  const totalClass = unjudged ? "is-unattempted" : judged.pass ? "is-pass" : "is-fail";
  return el("section", "meters", null, [
    el("h2", "section-title", "足切りメーター"),
    el("p", "meter-note", `線は各範囲の足切り ${data.pass.areaPercent}%（全体は ${data.pass.totalPercent}% 以上）`),
    list,
    el("p", `total-judge ${totalClass}`, totalText),
  ]);
}

function renderHome(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (record) {
    const today = pickToday(record, ctx.data, ctx.now());
    const review = pickReview(record, ctx.data);
    // 記録がまだ無い人にだけ、ボタンの並びの前に案内を出す。
    const welcome = ctx.openHelp ? buildWelcomeCard(record, ctx.openHelp) : null;
    if (welcome) container.append(welcome);
    container.append(
      el("div", "home-actions", null, [
        goButton(ctx, "サクッと1問1答 ∞", "endless", undefined, "button button-primary"),
        goButton(ctx, `今日の1セット（${today.length}問）`, "quiz", { key: "today" }, "button button-primary"),
        goButton(ctx, `間違い・迷いを復習（${review.length}問）`, "quiz", { key: "review" }),
        // 途中の模試がある時だけ。
        Object.hasOwn(record, "examDraft") ? goButton(ctx, "模試の続き", "exam") : null,
      ]),
      buildMeters(ctx.data, record),
    );
  }
  // まとめ・成長は記録が読めない時の案内も各画面が受け持つので、いつも出す。
  container.append(
    actions(
      goButton(ctx, "直前まとめ", "sheet"),
      goButton(ctx, "成長の振り返り", "growth"),
      goButton(ctx, "試験ガイド", "guide"),
    ),
    el("p", "version", `版 ${RELEASE}`),
  );
}

/* ---------- 全体マップ（単元一覧） ---------- */

function renderUnits(container, params, ctx) {
  const record = loadRecord(container, ctx);
  const data = ctx.data;
  for (const area of data.areas) {
    const list = el("ul", "topic-list");
    const topics = data.byKind.topics.filter((t) => t.area === area.id).sort((a, b) => a.order - b.order);
    for (const topic of topics) {
      const read = Boolean(record?.topics[topic.id]?.readAt);
      const node = button(ctx, "", read ? "topic-button is-read" : "topic-button", () =>
        ctx.go("card", { key: topic.id }),
      );
      node.append(el("span", "topic-name", topic.title), topicTags(data, record, topic.id));
      list.append(el("li", "topic-item", null, [node]));
    }
    container.append(el("section", "area-group", null, [el("h2", "section-title", area.name), list]));
  }
}

/* ---------- 要点カード ---------- */

function renderCard(container, params, ctx) {
  const data = ctx.data;
  const topic = findTopic(data, params.key);
  if (!topic) {
    container.append(el("p", "empty", "単元が見つかりません。"), actions(goButton(ctx, "単元一覧へ", "units")));
    return;
  }
  const record = loadRecord(container, ctx);
  const start = button(ctx, "確認問題へ", "button button-primary", () => {
    // readAt は「確認問題へ」を押した時だけ。保存できなくても問題へは進み、知らせは残る。
    save(ctx, (draft) => {
      draft.topics[topic.id] = { ...draft.topics[topic.id], readAt: ctx.now().toISOString() };
    });
    ctx.go("quiz", { key: `topic:${topic.id}` });
  });
  container.append(
    el("p", "topic-area", areaName(data, topic.area)),
    el("h2", "topic-title", topic.title),
    topicTags(data, record, topic.id),
    el("ul", "card-lines", null, topic.card.map((line) => el("li", "card-line", line))),
    sourceLine(topic),
    actions(start, goButton(ctx, "単元一覧へ", "units")),
  );
}

/* ---------- 確認問題 ---------- */

// 単元クイズの順：未回答 → 弱点 → 正解済み（同順位は ID 順）。
function topicQuestions(data, record, topicId) {
  const rank = (question) => {
    const item = record.items[question.id];
    if (!(item?.n > 0)) return 0;
    return item.lastOk === false || item.unsure ? 1 : 2;
  };
  return data.byKind.questions
    .filter((q) => q.id.startsWith("q-") && !q.retired && q.topicId === topicId)
    .sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function quizSet(key, record, ctx) {
  if (key === "today") {
    return { label: "今日の1セット", empty: "今はありません。", questions: pickToday(record, ctx.data, ctx.now()) };
  }
  if (key === "review") {
    return { label: "間違い・迷いの復習", empty: "今はありません。", questions: pickReview(record, ctx.data) };
  }
  if (typeof key === "string" && key.startsWith("topic:")) {
    const topicId = key.slice("topic:".length);
    return {
      label: "単元の確認問題",
      empty: "この単元の問題はまだありません。",
      questions: topicQuestions(ctx.data, record, topicId),
    };
  }
  return { label: "確認問題", empty: "今はありません。", questions: [] };
}

function choiceText(choice) {
  return choice.text ?? (choice.id === "o" ? "○" : "×");
}

// 選択肢の一覧。押して選び直せる。select は onSelect を呼ばず選択表示だけ変える（保存済み回答の復元用）。
// reveal で確定後の正誤と一言を出す。
export function buildChoices(ctx, choices, onSelect) {
  let locked = false;
  const rows = choices.map((choice) => {
    const node = button(ctx, "", "choice", () => {
      if (locked) return;
      for (const row of rows) {
        const selected = row.choice === choice;
        row.node.classList.toggle("is-selected", selected);
        row.node.setAttribute("aria-pressed", String(selected));
      }
      onSelect(choice.id);
    });
    node.setAttribute("aria-pressed", "false");
    node.append(el("span", "choice-text", choiceText(choice)));
    return { choice, node };
  });
  return {
    element: el("div", "choice-list", null, rows.map((row) => row.node)),
    // 無い id と null は全解除。
    select(id) {
      for (const row of rows) {
        const selected = row.choice.id === id;
        row.node.classList.toggle("is-selected", selected);
        row.node.setAttribute("aria-pressed", String(selected));
      }
    },
    lock() {
      locked = true;
      for (const row of rows) row.node.disabled = true;
    },
    reveal(answerId, selectedId) {
      for (const { choice, node } of rows) {
        const marks = [];
        if (choice.id === answerId) {
          node.classList.add("is-correct");
          marks.push("正解");
        }
        if (choice.id === selectedId) {
          if (choice.id !== answerId) node.classList.add("is-wrong");
          marks.push("あなたの回答");
        }
        if (marks.length) node.append(el("span", "choice-mark", marks.join("・")));
        if (choice.why) node.append(el("span", "choice-why", choice.why));
      }
    },
  };
}

function answerText(question) {
  if (question.type === "ox") {
    if (question.answer === "o") return "○";
    if (question.answer === "x") return "×";
    return question.answer;
  }
  const choices = Array.isArray(question.choices) ? question.choices : [];
  const answer = choices.find((choice) => choice.id === question.answer);
  return answer ? choiceText(answer) : question.answer;
}

function validateReason(reason) {
  if (!reason || typeof reason !== "object") throw new Error("理由のデータが不正です。");
  if (typeof reason.stem !== "string" || reason.stem.length === 0) throw new Error("理由の問題文が欠けています。");
  if (!Array.isArray(reason.choices) || reason.choices.length < 2) throw new Error("理由の選択肢が足りません。");
  const ids = new Set();
  for (const choice of reason.choices) {
    if (!choice || typeof choice.id !== "string" || choice.id.length === 0 || ids.has(choice.id)) {
      throw new Error("理由の選択肢 ID が不正または重複しています。");
    }
    ids.add(choice.id);
  }
  if (typeof reason.answer !== "string" || !ids.has(reason.answer)) {
    throw new Error("理由の正解が選択肢にありません。");
  }
}

// 解説の描画。reason は二段階問題で理由まで答えた時だけ { presented, ok } を受ける。
function buildExplanation({ question, presented, ok, saved, reason }) {
  const mark = (value) => (value ? "正解" : "不正解");
  return el("div", `explanation ${ok && (reason?.ok ?? true) ? "is-correct" : "is-wrong"}`, null, [
    el("p", "result", reason ? `答え：${mark(ok)} ／ 理由：${mark(reason.ok)}` : mark(ok)),
    saved ? null : el("p", "unsaved", "未保存（保存を確かめられませんでした。記録画面で確認してください）"),
    el("p", "answer-line", `正しい答え：${answerText(presented)}`),
    reason ? el("p", "answer-line", `正しい理由：${answerText(reason.presented)}`) : null,
    el("p", "explanation-text", question.explanation),
    sourceLine(question),
  ]);
}

// 対比問題の「変えた条件」と元の問題。回答後だけ出す。出す物が無ければ null。
function buildVariantDiff(data, question) {
  if (!question.changed && !question.variantOf) return null;
  const found = data.byId[question.variantOf];
  const original = found?.stem ? found : null;
  if (!question.changed && !original) return null;
  return el("div", "variant-diff", null, [
    question.changed ? el("p", "explanation-text", `変えた条件：${question.changed}`) : null,
    original ? el("p", "explanation-text", `元の問題：${original.stem}`) : null,
    original ? el("p", "answer-line", `元の問題の正解：${answerText(original)}`) : null,
  ]);
}

// 正解を保存できた時だけ出す「迷った」の切り替え。
function buildUnsureControl(ctx, questionId) {
  let unsure = false;
  const node = button(ctx, "迷った", "button button-toggle", () => {
    const next = !unsure;
    if (!save(ctx, (draft) => { setUnsure(draft, questionId, next, ctx.now()); })) return;
    unsure = next;
    node.textContent = unsure ? "「迷った」を取り消す" : "迷った";
    node.setAttribute("aria-pressed", String(unsure));
  });
  node.setAttribute("aria-pressed", "false");
  return el("div", "unsure-area", null, [node]);
}

function renderQuiz(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (!record) return;
  const data = ctx.data;
  const set = quizSet(params.key, record, ctx);
  const total = set.questions.length;
  let index = 0;
  let correct = 0;
  let unsaved = 0;

  if (total === 0) {
    container.append(
      el("p", "empty", set.empty),
      actions(goButton(ctx, "ホームへ", "home"), goButton(ctx, "単元一覧へ", "units")),
    );
    return;
  }

  function showSummary() {
    container.replaceChildren(
      el("p", "quiz-context", set.label),
      el("p", "quiz-summary", `${total}問中 ${correct}問正解`),
    );
    if (unsaved > 0) container.append(el("p", "unsaved", `未保存の回答が ${unsaved}問あります。`));
    container.append(actions(goButton(ctx, "ホームへ", "home"), goButton(ctx, "単元一覧へ", "units")));
    globalThis.scrollTo?.(0, 0);
  }

  function showQuestion() {
    const question = set.questions[index];
    const topic = findTopic(data, question.topicId);
    const presented = presentQuestion(question, ctx.random);
    let selectedId = null;
    let answered = false;

    const choices = buildChoices(ctx, presented.choices, (id) => {
      selectedId = id;
      submit.disabled = false;
    });
    const result = el("div", "quiz-result");

    // 記録は1問につきここで1回だけ。reason は理由まで答えた時だけ渡る。
    function finish(ok, reason) {
      const entry = { id: question.id, ok, area: topic.area, unsure: reason ? !reason.ok : false };
      const saved = save(ctx, (draft) => { applyAnswers(draft, [entry], ctx.now()); });
      if (ok) correct += 1;
      if (!saved) unsaved += 1;
      choices.reveal(presented.answer, selectedId);
      reason?.choices.reveal(reason.presented.answer, reason.selectedId);
      submitArea.hidden = true;
      result.append(buildExplanation({ question, presented, ok, saved, reason }));
      const diff = buildVariantDiff(data, question);
      if (diff) result.append(diff);
      if (ok && saved) {
        result.append(
          reason && !reason.ok
            ? el("p", "answer-line", "理由が誤りのため復習に入ります")
            : buildUnsureControl(ctx, question.id),
        );
      }
      const last = index + 1 >= total;
      result.append(
        actions(
          button(ctx, last ? "結果を見る" : "次の問題", "button button-primary", () => {
            if (last) {
              showSummary();
              return;
            }
            index += 1;
            showQuestion();
          }),
        ),
      );
    }

    // 二段階問題で1段目が正解の時だけ。1段目の正誤は出さず、理由に答えるまで記録しない。
    function askReason() {
      submitArea.hidden = true;
      const shown = presentQuestion(question.reason, ctx.random);
      let reasonId = null;
      let done = false;
      const reasonChoices = buildChoices(ctx, shown.choices, (id) => {
        reasonId = id;
        reasonSubmit.disabled = false;
      });
      const reasonSubmit = button(ctx, "理由を回答する", "button button-primary", () => {
        if (done || reasonId === null) return;
        done = true;
        reasonSubmit.disabled = true;
        reasonChoices.lock();
        reasonArea.hidden = true;
        finish(true, { presented: shown, choices: reasonChoices, selectedId: reasonId, ok: reasonId === shown.answer });
      });
      reasonSubmit.disabled = true;
      const reasonArea = actions(reasonSubmit);
      result.append(
        el("div", "reason-block", null, [el("p", "quiz-stem", shown.stem), reasonChoices.element, reasonArea]),
      );
    }

    const submit = button(ctx, "回答する", "button button-primary", () => {
      if (answered || selectedId === null) return;
      const ok = selectedId === presented.answer;
      // 理由の教材が壊れていればロック・記録の前に止める。
      if (ok && question.reason) validateReason(question.reason);
      // 二度押しで二重に記録しないよう、書く前に閉じる。
      answered = true;
      submit.disabled = true;
      choices.lock();
      if (ok && question.reason) askReason();
      else finish(ok);
    });
    submit.disabled = true;
    const submitArea = actions(submit);

    container.replaceChildren(
      el("p", "quiz-context", `${set.label}　${areaName(data, topic.area)} ／ ${topic.title}`),
      el("p", "quiz-progress", `問題 ${index + 1}／${total}`),
      ...(question.changed ? [el("span", "tags", null, [el("span", "tag tag-changed", "条件1つ変え")])] : []),
      el("p", "quiz-stem", question.stem),
      choices.element,
      submitArea,
      result,
    );
    globalThis.scrollTo?.(0, 0);
  }

  showQuestion();
}

/* ---------- 試験ガイド ---------- */

function tableRow(cellTag, cells) {
  return el("tr", null, null, cells.map((text) => el(cellTag, null, text)));
}

function renderGuide(container, params, ctx) {
  const { areas, pass } = ctx.data;
  const questions = areas.reduce((sum, area) => sum + area.questions, 0);
  const points = areas.reduce((sum, area) => sum + area.points, 0);
  const table = el("table", "guide-table", null, [
    el("thead", null, null, [tableRow("th", ["範囲", "問数", "配点"])]),
    el("tbody", null, null, areas.map((a) => tableRow("td", [a.name, `${a.questions}問`, `${a.points}点`]))),
    el("tfoot", null, null, [tableRow("td", ["合計", `${questions}問`, `${points}点`])]),
  ]);
  const rules = [
    `各範囲で ${pass.areaPercent}% 以上`,
    `全体で ${pass.totalPercent}% 以上（${points}点中 ${Math.ceil((points * pass.totalPercent) / 100)}点以上）`,
  ];
  container.append(
    el("h2", "section-title", "出題範囲と配点"),
    table,
    el("h2", "section-title", "合格基準（両方を満たす）"),
    el("ul", "guide-rules", null, rules.map((text) => el("li", null, text))),
    actions(goButton(ctx, "全体マップへ", "units", undefined, "button button-primary")),
  );
}

/* ---------- 登録 ---------- */

export function registerCore(router) {
  router.registerScreen("home", { title: "第一種衛生管理者", menu: null, render: renderHome });
  router.registerScreen("units", { title: "全体マップ", menu: "learn", render: renderUnits });
  router.registerScreen("card", { title: "要点カード", menu: "learn", render: renderCard });
  router.registerScreen("quiz", { title: "確認問題", menu: "learn", render: renderQuiz });
  router.registerScreen("guide", { title: "試験ガイド", menu: "learn", render: renderGuide });
}
