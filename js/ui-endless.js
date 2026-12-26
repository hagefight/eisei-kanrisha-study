// エンドレス1問1答の画面 endless。
// 文字はすべて textContent と DOM API で出す。時刻・乱数・記録は ctx から受ける。
import { buildChoices, save, loadRecord, sourceLine } from "./ui-core.js";
import { applyAnswers, setUnsure } from "./study-engine.js";
import { createSession } from "./endless-engine.js";

const MODES = [
  { id: "basic", label: "基礎のみ" },
  { id: "mix", label: "特化混ぜ" },
  { id: "two", label: "義務・届出2択" },
];

// 回答確定の直後、固定バーを押せない時間（ミリ秒）。
const GUARD_MS = 300;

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

function actions(...buttons) {
  return el("div", "actions", null, buttons);
}

function setPressed(node, on) {
  node.className = on ? "button button-primary" : "button";
  node.setAttribute("aria-pressed", String(on));
}

/* ---------- 画面 ---------- */

function renderEndless(container, params, ctx) {
  // 開くたびに「基礎のみ・隠さない」から。
  let mode = "basic";
  let recall = false;
  let session = createSession({ data: ctx.data, random: ctx.random });
  let guardTimer = null;

  function clearGuardTimer() {
    if (guardTimer === null) return;
    clearTimeout(guardTimer);
    guardTimer = null;
  }

  // 今の問題は記録せずに捨てる。出題で例外が出た時は前の画面とモードを保って知らせる。
  function switchMode(nextMode) {
    if (nextMode === mode) return;
    const loaded = ctx.storage.load();
    if (!loaded.ok) {
      showQuestion();
      return;
    }
    const nextSession = createSession({ data: ctx.data, random: ctx.random });
    const nextItem = nextSession.next({ record: loaded.record, mode: nextMode, recall });
    mode = nextMode;
    session = nextSession;
    showQuestion(nextItem);
  }

  function buildModeRow() {
    const modes = MODES.map(({ id, label }) => {
      const node = button(ctx, label, "", () => switchMode(id));
      setPressed(node, id === mode);
      return node;
    });
    // 隠す切り替えは次の問題から効く（今の問題は描き直さない）。
    const hide = button(ctx, "選択肢を隠す", "", () => {
      recall = !recall;
      setPressed(hide, recall);
    });
    setPressed(hide, recall);
    return el("div", "area-filter", null, [...modes, hide]);
  }

  // 正解を保存できた問題だけに出す「迷った」。
  function buildUnsureButton(questionId) {
    let unsure = false;
    const node = button(ctx, "迷った", "button button-toggle", () => {
      const next = !unsure;
      if (!save(ctx, (draft) => { setUnsure(draft, questionId, next, ctx.now()); })) return;
      unsure = next;
      node.textContent = unsure ? "「迷った」を取り消す" : "迷った";
      node.setAttribute("aria-pressed", String(unsure));
    });
    node.setAttribute("aria-pressed", "false");
    return node;
  }

  function showQuestion(preloadedItem) {
    clearGuardTimer();
    let item;
    if (arguments.length > 0) {
      item = preloadedItem;
      container.replaceChildren();
    } else {
      container.replaceChildren();
      const record = loadRecord(container, ctx);
      if (!record) return;
      item = session.next({ record, mode, recall });
    }
    container.append(buildModeRow());
    if (!item) {
      container.append(el("p", "empty", "今はありません。"));
      return;
    }

    let answered = false;
    let choices = null;
    let choiceList = null;
    const answerArea = el("div", "actions");
    const result = el("div", "quiz-result");
    const slot = el("div", "endless-bar-slot");
    const nextButton = button(ctx, "次の1問", "button button-primary endless-next", () => showQuestion());
    nextButton.disabled = true;

    function answerLines() {
      const correct = item.correctText
        ?? item.choices.find((choice) => choice.id === item.answer)?.text
        ?? item.answer;
      return [
        el("p", "answer-line", `正しい答え：${correct}`),
        item.explanation ? el("p", "explanation-text", item.explanation) : null,
        sourceLine(item),
      ].filter(Boolean);
    }

    // 記録は1問につきここで1回だけ。
    function finish(ok, selectedId) {
      if (answered) return;
      clearGuardTimer();
      // 二度押しで二重に記録しないよう、書く前に閉じる。
      answered = true;
      choices?.lock();
      choices?.reveal(item.answer, selectedId);
      // 「わからない」や暗記カードのボタンを外し、選択肢だけ残す（暗記カード直接申告時は空枠を隠す）。
      answerArea.replaceChildren(...(choiceList ? [choiceList] : []));
      answerArea.hidden = !choiceList;
      const saved = save(ctx, (draft) => { applyAnswers(draft, [session.entry(item, ok)], ctx.now()); });
      // 保存できなくても数える（やり直しはしない）。
      session.answered(item, ok);
      result.append(
        el("div", `explanation ${ok ? "is-correct" : "is-wrong"}`, null, [
          el("p", "result", ok ? "正解" : "不正解"),
          saved ? null : el("p", "unsaved", "未保存（保存を確かめられませんでした。記録画面で確認してください）"),
          ...answerLines(),
        ]),
      );
      let unsureButton = null;
      if (ok && saved && item.source === "questions") {
        unsureButton = buildUnsureButton(item.id);
        unsureButton.disabled = true;
        slot.replaceChildren(unsureButton);
      }
      guardTimer = setTimeout(() => {
        guardTimer = null;
        nextButton.disabled = false;
        if (unsureButton) unsureButton.disabled = false;
      }, GUARD_MS);
    }

    function showChoices(guard = false) {
      choices = buildChoices(ctx, item.choices, (id) => finish(id === item.answer, id));
      choiceList = item.form === "ox" ? el("div", "endless-ox", null, [choices.element]) : choices.element;
      const unknown = button(ctx, "わからない（答えを見る）", "button", () => finish(false, null));
      answerArea.replaceChildren(choiceList, actions(unknown));
      if (guard) {
        const targets = [...Array.from(choices.element.children), unknown];
        for (const node of targets) node.disabled = true;
        clearGuardTimer();
        guardTimer = setTimeout(() => {
          guardTimer = null;
          if (answered) return;
          for (const node of targets) node.disabled = false;
        }, GUARD_MS);
      }
    }

    // 暗記カード：選択肢を開くか、答えを見て自己申告する。
    function showRecall() {
      const card = el("div", "endless-recall");
      const open = button(ctx, "選択肢を開く", "button button-primary", () => showChoices(true));
      const peek = button(ctx, "答えを見る", "button", () => {
        card.replaceChildren(
          ...answerLines(),
          actions(
            button(ctx, "わかった（正解）", "button button-primary", () => finish(true, null)),
            button(ctx, "わからなかった（不正解・復習へ）", "button", () => finish(false, null)),
          ),
        );
      });
      card.append(actions(open, peek));
      answerArea.replaceChildren(card);
    }

    if (item.hideChoices) showRecall();
    else showChoices();

    container.append(
      ...[
        item.revenge ? el("p", "endless-revenge", "さっき間違えた問題") : null,
        el("p", "quiz-stem", item.stem),
        item.form === "ox" ? el("p", "endless-ox-claim", `答え候補：${item.shownText}`) : null,
        answerArea,
        result,
        el("div", "endless-bar", null, [slot, nextButton]),
      ].filter(Boolean),
    );
    globalThis.scrollTo?.(0, 0);
  }

  showQuestion();
  return clearGuardTimer;
}

/* ---------- 登録 ---------- */

export function registerEndless(router) {
  router.registerScreen("endless", { title: "サクッと1問1答", menu: null, render: renderEndless });
}
