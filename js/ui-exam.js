// 模試の画面 exams（入口・上書き確認・履歴）/ exam（実施・破棄と採点の確認）/ exam-result（結果）。
// 戻せない操作の順は bin3-irreversible.md。記録の読み書きは ctx.storage だけを通し、途中で待ちを入れない。
// 文字はすべて textContent と DOM API で出す。時刻・乱数・記録は ctx から受ける。
import { buildChoices, loadRecord, save, sourceLine } from "./ui-core.js";
import { judgePass } from "./study-engine.js";
import {
  recordSnapshot,
  draftSnapshot,
  createDraft,
  checkDraft,
  startDraft,
  saveDraft,
  discardDraft,
  finishExam,
} from "./exam-engine.js";

const MODES = [["mini", "ミニ模試"], ["full", "本番模試"]];
const LEVELS = [["all", "全レベル"], ["applied", "応用のみ"]];
// 入口の表示用。exam-engine.js の createDraft と同じ決め方にする。
const LIMIT_SEC = { mini: 45 * 60, full: 3 * 60 * 60 };
const MINI_COUNTS = { "law-h": 2, "hyg-h": 2, "law-g": 2, "hyg-g": 2, phys: 3 };
const EXAM_TYPES = ["choice4", "choice5"];
const SEEN = "書き出したファイル（か貼り付けたメモ）があるのを見てから進む（控えを見た）";
const NO_PREV = "※『1つ前へ戻す』では戻せません";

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

function card(title, ...children) {
  return el("section", "card", null, [el("h2", "section-title", title), ...children]);
}

/* ---------- 表示の整形 ---------- */

const pad = (n) => String(n).padStart(2, "0");
const nameOf = (pairs, id) => pairs.find(([key]) => key === id)?.[1] ?? "不明";
const kindLabel = (exam) => `${nameOf(MODES, exam?.mode)}・${nameOf(LEVELS, exam?.level)}`;
const limitLabel = (sec) => (sec % 3600 === 0 ? `${sec / 3600}時間` : `${Math.round(sec / 60)}分`);

function formatTime(iso) {
  if (typeof iso !== "string") return "日時不明";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "日時不明";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function clock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/* ---------- 記録の見方 ---------- */

// null や壊れた途中も「ある」と数える（破棄・上書きできるようにする）。
const hasDraft = (record) => Object.hasOwn(record, "examDraft");
const badHistory = (record) => record.exams !== undefined && !Array.isArray(record.exams);
const historyOf = (record) => (Array.isArray(record.exams) ? record.exams : []);
const countInHistory = (record, id) => historyOf(record).filter((exam) => exam?.id === id).length;

// 確認画面と入口に出す途中の中身。読めない途中は null。
function draftCounts(record, data) {
  const draft = record.examDraft;
  if (!checkDraft(draft, data).ok) return null;
  const answered = Object.keys(draft.answers).length;
  return { draft, answered, unanswered: draft.questions.length - answered, flagged: draft.flags.length };
}

function draftLines(counts) {
  if (!counts) return [el("p", "error-text", "中身を読めない途中の模試")];
  const { draft, answered, unanswered, flagged } = counts;
  const started = formatTime(draft.id.slice(0, draft.id.lastIndexOf("-")));
  return [
    el("p", "answer-line", `${kindLabel(draft)}（開始 ${started}）`),
    el("p", "muted", `回答 ${answered}問・未回答 ${unanswered}問・見直し ${flagged}問・残り ${clock(draft.remainingSec)}`),
  ];
}

// 再開も採点もできない理由。問題なければ null。
function draftProblem(record, data) {
  const checked = checkDraft(record.examDraft, data);
  if (!checked.ok) return checked.message;
  if (badHistory(record)) return "模試の履歴の形が違うため、採点できません。";
  if (countInHistory(record, record.examDraft.id) > 0) return "同じ模試がすでに履歴にあります。";
  return null;
}

// 出題せずに問数だけ数える。出せない範囲があれば reason。
function examSize(data, mode, level) {
  let count = 0;
  for (const area of data.areas) {
    const pool = data.byKind.questions.filter(
      (q) =>
        q.id.startsWith("q-") && !q.retired && EXAM_TYPES.includes(q.type) &&
        data.byId[q.topicId]?.area === area.id && (level === "all" || q.level === level),
    );
    const wanted = mode === "mini" ? MINI_COUNTS[area.id] ?? 0 : area.questions;
    const n = Math.min(wanted, pool.length);
    if (!(n > 0)) return { reason: `「${area.name}」に出せる問題がないため、模試を作れません。` };
    // 全レベルは問数が足りないと出題側が作らない。
    if (level === "all" && n !== wanted) {
      return { reason: `「${area.name}」の問題が足りないため、模試を作れません（${wanted}問必要、${n}問）。` };
    }
    count += n;
  }
  return { count, reason: "" };
}

/* ---------- 戻せない操作の確認と、失敗の後 ---------- */

// needSeen の時は「控えを見た」の印が付くまで実行できない。
function confirmView(ctx, { title, lines, warnings, needSeen, runLabel, onRun, onCancel }) {
  let check = null;
  const cancel = button(ctx, "やめる", "button", onCancel);
  const run = button(ctx, runLabel, "button button-danger", () => {
    if (run.disabled || (check && !check.checked)) return;
    // 二度押しを止めてから、1回だけ書く。
    run.disabled = true;
    cancel.disabled = true;
    try {
      onRun();
    } catch (error) {
      cancel.disabled = false;
      throw error;
    }
  });
  let seen = null;
  if (needSeen) {
    run.disabled = true;
    check = el("input");
    check.type = "checkbox";
    check.addEventListener("change", () => {
      run.disabled = !check.checked;
    });
    seen = el("label", "check-row", null, [check, el("span", null, SEEN)]);
  }
  const backup = button(ctx, "記録画面で控えを書き出す", "button", () => {
    // 知らせは移動の前（移動先のエラー通知を消さない）。
    ctx.notify("控えを取ったら下の『模試』からやり直してください");
    ctx.go("record");
  });
  return card(
    title,
    ...lines,
    ...warnings.map((text) => el("p", "note note-warn", text)),
    backup,
    seen,
    actions(run, cancel),
  );
}

// bin3-irreversible.md 0章：読み直して見分けるだけで、自動でやり直さない。
// done・kept は [ボタン名, 画面, params]。changed は照合不一致（何も書いていない）。
function afterFailure(ctx, container, { changed, isDone, isKept, done, kept, keptText }) {
  const loaded = ctx.storage.load();
  let kind = "error";
  let text =
    "記録が読めないか、操作前でも完了後でもない状態です。何も書かずに止めました。" +
    "記録画面で確かめ、必要なら「控えから復元」で操作前の控えを戻してください。";
  let next = ["記録画面へ", "record"];
  if (changed) {
    text = "確認後に別画面などで記録が変わったため、何も書かずに止めました。画面を開き直して確認してください。";
    next = ["模試の入口へ戻る", "exams"];
    ctx.notify(text, "error");
  } else if (loaded.ok && isDone(loaded.record)) {
    kind = "info";
    text = "操作は完了しています。もう一度実行しないでください。";
    next = done;
    ctx.notify(text, "info");
  } else if (loaded.ok && isKept(loaded.record)) {
    text = keptText ?? "未保存：途中の模試は操作前のままです。原因を確かめてから、確認の画面からやり直してください。";
    next = kept;
  }
  const [label, screen, params] = next;
  container.replaceChildren(
    el("p", `note note-${kind}`, text),
    actions(goButton(ctx, label, screen, params, "button button-primary")),
  );
}

/* ---------- 入口（途中・開始・履歴） ---------- */

function historyItem(ctx, exam) {
  const percent = Number.isFinite(exam?.totalPercent) ? `${exam.totalPercent}%` : "点数なし";
  const verdict = exam?.pass === true ? "合格" : exam?.pass === false ? "不合格" : "判定なし";
  const node = button(ctx, "", "topic-button", () => ctx.go("exam-result", { key: exam?.id }));
  node.append(
    el("span", "topic-name", `${formatTime(exam?.finishedAt)}　${kindLabel(exam)}`),
    el("span", "muted", `${percent}・${verdict}`),
  );
  return el("li", "topic-item", null, [node]);
}

function renderExams(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (!record) return;
  const data = ctx.data;

  // before は確認した時の記録。createDraft を先に終え、照合つきの書き込み1回で置き換える。
  function start(mode, level, before, expected) {
    const draft = createDraft(data, { mode, level }, ctx.now(), ctx.random);
    let changed = false;
    const ok = save(ctx, (next) => {
      changed = recordSnapshot(next) !== expected;
      startDraft(next, draft, expected);
    });
    if (ok) {
      ctx.go("exam");
      return;
    }
    const original = draftSnapshot(before);
    const created = draftSnapshot({ examDraft: draft });
    afterFailure(ctx, container, {
      changed,
      isDone: (now) => draftSnapshot(now) === created,
      isKept: (now) => draftSnapshot(now) === original,
      done: ["続きから", "exam"],
      kept: ["模試の入口へ戻る", "exams"],
      keptText: hasDraft(before) ? undefined : "未保存：記録は操作前のままです。原因を確かめてからやり直してください。",
    });
  }

  function requestStart(mode, level) {
    const loaded = ctx.storage.load();
    if (!loaded.ok) {
      ctx.notify(loaded.message, "error");
      return;
    }
    const before = loaded.record;
    const expected = recordSnapshot(before);
    if (!hasDraft(before)) {
      start(mode, level, before, expected);
      return;
    }
    const counts = draftCounts(before, data);
    container.replaceChildren(
      confirmView(ctx, {
        title: "上書き開始の確認",
        lines: [
          el("p", "muted", "次の途中の模試は消えます。"),
          ...draftLines(counts),
          el("p", "answer-line", `新しく始める模試：${kindLabel({ mode, level })}`),
        ],
        warnings: [NO_PREV],
        needSeen: counts?.answered !== 0,
        runLabel: "途中を消して始める",
        onRun: () => start(mode, level, before, expected),
        onCancel: () => ctx.go("exams"),
      }),
    );
    globalThis.scrollTo?.(0, 0);
  }

  function startOptions() {
    const fullCount = data.areas.reduce((sum, area) => sum + area.questions, 0);
    const nodes = [];
    for (const [mode, modeName] of MODES) {
      for (const [level, levelName] of LEVELS) {
        const { count, reason } = examSize(data, mode, level);
        const size = reason ? "出題できません" : `${count}問・${limitLabel(LIMIT_SEC[mode])}`;
        const node = button(ctx, `${modeName}・${levelName}（${size}）`, "button", () => requestStart(mode, level));
        node.disabled = Boolean(reason);
        nodes.push(node);
        if (reason) nodes.push(el("p", "muted", reason));
        if (mode === "full" && !reason && count < fullCount) {
          const text = `今ある${count}問で出し、範囲ごとの正答率から点数に換算します（本番は${fullCount}問）。`;
          nodes.push(el("p", "muted", text));
        }
      }
    }
    return nodes;
  }

  if (hasDraft(record)) {
    const counts = draftCounts(record, data);
    container.append(
      card(
        "途中の模試",
        ...draftLines(counts),
        actions(goButton(
          ctx,
          counts && !draftProblem(record, data) ? "続きから" : "途中を確かめる（破棄できます）",
          "exam",
          undefined,
          "button button-primary",
        )),
      ),
    );
  }

  if (badHistory(record)) {
    const text = "模試の履歴の形が違うため、開始と採点を止めています。記録画面で控えから復元してください。";
    ctx.notify(text, "error");
    container.append(el("p", "note note-error", text), actions(goButton(ctx, "記録画面へ", "record")));
  } else {
    const past = [...historyOf(record)].reverse();
    container.append(
      card("模試を始める", actions(...startOptions())),
      card(
        "過去の模試",
        past.length
          ? el("ul", "topic-list", null, past.map((exam) => historyItem(ctx, exam)))
          : el("p", "empty", "まだありません。"),
      ),
    );
  }

  container.append(actions(goButton(ctx, "直前まとめ", "sheet"), goButton(ctx, "成長の振り返り", "growth")));
}

/* ---------- 実施・破棄と採点の確認 ---------- */

function renderExam(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (!record) return;
  const data = ctx.data;

  if (!hasDraft(record)) {
    container.append(
      el("p", "empty", "途中の模試はありません。"),
      actions(goButton(ctx, "模試の入口へ", "exams", undefined, "button button-primary")),
    );
    return;
  }

  const draft = record.examDraft;
  const problem = draftProblem(record, data);
  // taking の間だけ途中を保存する（timeup・confirm・stopped・broken では書かない）。
  let state = problem ? "broken" : "taking";
  let expected = draftSnapshot(record);
  let remainingMs = problem ? 0 : draft.remainingSec * 1000;
  let lastTick = null;
  let timer = null;
  let timerNode = null;

  function stopTimer() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  // 表示していた時間だけを残り時間から引く。
  function settle() {
    if (lastTick !== null) {
      const now = ctx.now().getTime();
      remainingMs = Math.max(0, remainingMs - Math.max(0, now - lastTick));
      lastTick = now;
    }
    draft.remainingSec = Math.ceil(remainingMs / 1000);
  }

  function stop() {
    state = "stopped";
    stopTimer();
    const text = "途中の記録が別の内容に変わったか読めないため、回答を止めました。開き直して模試の「続きから」で確かめてください。";
    ctx.notify(`未保存：${text}`, "error");
    container.replaceChildren(
      el("p", "note note-error", text),
      actions(goButton(ctx, "記録画面へ", "record"), goButton(ctx, "模試の入口へ", "exams")),
    );
  }

  // 途中の保存。失敗しても記録が前のままなら次の操作でまた書き、違っていれば回答を止める。
  function persist() {
    settle();
    let written = null;
    const ok = save(ctx, (next) => {
      saveDraft(next, draft, expected);
      written = draftSnapshot(next);
    });
    if (ok) {
      expected = written;
      // 時間切れの画面（タイマー停止後）で保存できたら、もう書かない。
      if (timer === null && remainingMs <= 0) state = "timeup";
      return true;
    }
    const loaded = ctx.storage.load();
    if (!loaded.ok || draftSnapshot(loaded.record) !== expected) stop();
    return false;
  }

  // 時間切れなら締め切って1回保存し、true。保存できなければ taking のまま（離脱時などに書き直す）。
  function expired() {
    settle();
    if (remainingMs > 0) return false;
    showTimeUp();
    persist();
    return true;
  }

  function answer(questionId, choiceId) {
    if (draft.answers[questionId] === choiceId || expired()) return;
    draft.answers[questionId] = choiceId;
    persist();
    if (state === "taking") showTaking();
  }

  function toggleFlag(questionId) {
    if (expired()) return;
    draft.flags = draft.flags.includes(questionId)
      ? draft.flags.filter((id) => id !== questionId)
      : [...draft.flags, questionId];
    persist();
    if (state === "taking") showTaking();
  }

  // 問題の移動だけでは保存しない。
  function move(index) {
    if (expired()) return;
    draft.index = index;
    showTaking();
    globalThis.scrollTo?.(0, 0);
  }

  function jumpCell(entry, index) {
    const answered = draft.answers[entry.id] !== undefined;
    const flagged = draft.flags.includes(entry.id);
    const current = index === draft.index;
    const className = ["jump-cell", answered && "is-answered", flagged && "is-flagged", current && "is-current"]
      .filter(Boolean)
      .join(" ");
    const node = button(ctx, String(index + 1), className, () => move(index));
    node.setAttribute("aria-label", `問題${index + 1} ${answered ? "回答済" : "未回答"}${flagged ? " 見直し" : ""}`);
    if (current) node.setAttribute("aria-current", "step");
    return node;
  }

  function showTaking() {
    const entry = draft.questions[draft.index];
    const question = data.byId[entry.id];
    const shown = entry.order.map((id) => question.choices.find((choice) => choice.id === id));
    const choices = buildChoices(ctx, shown, (id) => answer(entry.id, id));
    if (draft.answers[entry.id] !== undefined) choices.select(draft.answers[entry.id]);

    const flagged = draft.flags.includes(entry.id);
    const flag = button(ctx, flagged ? "見直し印を外す" : "見直し印を付ける", "button button-toggle", () => toggleFlag(entry.id));
    flag.setAttribute("aria-pressed", String(flagged));
    const prev = button(ctx, "前の問題", "button", () => move(draft.index - 1));
    prev.disabled = draft.index === 0;
    const next = button(ctx, "次の問題", "button", () => move(draft.index + 1));
    next.disabled = draft.index + 1 >= draft.questions.length;
    timerNode = el("p", "exam-timer", `残り ${clock(remainingMs / 1000)}`);
    const area = data.areas.find((a) => a.id === data.byId[question.topicId]?.area);

    container.replaceChildren(
      timerNode,
      el("p", "quiz-context", [kindLabel(draft), area?.name].filter(Boolean).join("　")),
      el("p", "quiz-progress", `問題 ${draft.index + 1}／${draft.questions.length}`),
      el("p", "quiz-stem", question.stem),
      choices.element,
      actions(flag),
      actions(prev, next),
      el("div", "exam-jump", null, draft.questions.map(jumpCell)),
      actions(
        button(ctx, "採点する", "button button-primary", () => openConfirm("finish")),
        button(ctx, "途中を破棄する", "button", () => openConfirm("discard")),
      ),
    );
  }

  // 時間切れは回答を締め切るだけ。自動では採点しない。
  function showTimeUp() {
    stopTimer();
    remainingMs = 0;
    draft.remainingSec = 0;
    const answered = Object.keys(draft.answers).length;
    container.replaceChildren(
      el("p", "exam-timer", `残り ${clock(0)}`),
      el("p", "note note-warn", "時間切れです。回答は締め切りました。「採点する」を押してください。"),
      el("p", "muted", `回答 ${answered}問・未回答 ${draft.questions.length - answered}問`),
      actions(button(ctx, "採点する", "button button-primary", () => openConfirm("finish"))),
    );
  }

  function execute(kind, before, expectedRecord) {
    const original = draftSnapshot(before);
    const id = before.examDraft?.id;
    const at = ctx.now();
    let changed = false;
    const ok = save(ctx, (next) => {
      changed = recordSnapshot(next) !== expectedRecord;
      if (kind === "finish") finishExam(next, data, expectedRecord, at);
      else discardDraft(next, expectedRecord);
    });
    if (kind === "finish") {
      if (ok) {
        ctx.go("exam-result", { key: id });
        return;
      }
      afterFailure(ctx, container, {
        changed,
        isDone: (now) => !hasDraft(now) && countInHistory(now, id) === 1,
        isKept: (now) => draftSnapshot(now) === original && !badHistory(now) && countInHistory(now, id) === 0,
        done: ["結果を見る", "exam-result", { key: id }],
        kept: ["模試の画面へ戻る", "exam"],
      });
      return;
    }
    if (ok) {
      ctx.notify("途中の模試を破棄しました。", "ok");
      ctx.go("exams");
      return;
    }
    afterFailure(ctx, container, {
      changed,
      // 別の画面で採点済み（履歴が増えた）なら「破棄できた」にしない。
      isDone: (now) =>
        !hasDraft(now) && !badHistory(now) &&
        (id === undefined || countInHistory(now, id) === countInHistory(before, id)),
      isKept: (now) => draftSnapshot(now) === original && !badHistory(now),
      done: ["模試の入口へ", "exams"],
      kept: ["模試の画面へ戻る", "exam"],
    });
  }

  function openConfirm(kind) {
    // 模試中は先に保存し、失敗したら確認へ進まない（最後の回答が漏れる）。
    if (state === "taking" && !persist()) return;
    const loaded = ctx.storage.load();
    if (!loaded.ok) {
      ctx.notify(loaded.message, "error");
      return;
    }
    state = "confirm";
    stopTimer();
    const before = loaded.record;
    if (!hasDraft(before)) {
      ctx.go("exam");
      return;
    }
    const counts = draftCounts(before, data);
    const expectedRecord = recordSnapshot(before);
    const finishing = kind === "finish";
    container.replaceChildren(
      confirmView(ctx, {
        title: finishing ? "採点の確認" : "途中の模試を破棄する確認",
        lines: draftLines(counts),
        warnings: finishing
          ? ["未回答は不正解として数えます。控えが無いと採点前に戻せません。", NO_PREV]
          : ["この途中の模試は消えます。", NO_PREV],
        needSeen: !finishing && counts?.answered !== 0,
        runLabel: finishing ? "採点を確定する" : "破棄する",
        onRun: () => execute(kind, before, expectedRecord),
        onCancel: () => ctx.go("exam"),
      }),
    );
    globalThis.scrollTo?.(0, 0);
  }

  if (problem) {
    container.append(
      el("p", "note note-error", `再開できません。${problem}`),
      ...draftLines(draftCounts(record, data)),
      actions(
        button(ctx, "途中を破棄する", "button button-danger", () => openConfirm("discard")),
        goButton(ctx, "模試の入口へ", "exams"),
      ),
    );
    return;
  }

  function onVisibility() {
    if (state !== "taking") return;
    if (document.hidden) {
      settle();
      lastTick = null;
      persist();
    } else {
      lastTick = ctx.now().getTime();
    }
  }

  function tick() {
    if (state !== "taking" || document.hidden) return;
    if (lastTick === null) {
      lastTick = ctx.now().getTime();
      return;
    }
    if (!expired()) timerNode.textContent = `残り ${clock(remainingMs / 1000)}`;
  }

  if (remainingMs > 0) {
    showTaking();
    lastTick = document.hidden ? null : ctx.now().getTime();
    timer = setInterval(tick, 1000);
  } else {
    state = "timeup";
    showTimeUp();
  }
  document.addEventListener("visibilitychange", onVisibility);

  // false を返すとルーターは画面を移らない。persist が回答を止めた（stopped）時は、もう書けないので移る。
  return () => {
    if (state === "taking" && !persist() && state === "taking") {
      ctx.notify("未保存のため移動を止めました。空き容量などを確認してから、もう一度操作してください。", "error");
      return false;
    }
    stopTimer();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

/* ---------- 結果 ---------- */

function areaRow(area, judged) {
  const value = judged.unattempted
    ? "出題なし"
    : `${judged.ok}／${judged.n}問（${judged.percent}%）${judged.pass ? "" : "（足切り未満）"}`;
  const status = judged.unattempted ? "is-unattempted" : judged.pass ? "is-pass" : "is-fail";
  return el("li", `meter ${status}`, null, [
    el("div", "meter-head", null, [el("span", "meter-name", area.name), el("span", "meter-value", value)]),
  ]);
}

function summaryBlock(ctx, exam) {
  const { areas, pass } = ctx.data;
  const judged = judgePass(exam.areas ?? {}, ctx.data);
  const maxPoints = areas.reduce((sum, area) => sum + area.points, 0);
  const totalClass = exam.pass === true ? "is-pass" : exam.pass === false ? "is-fail" : "is-unattempted";
  const totalText =
    typeof exam.pass === "boolean"
      ? `全体 ${exam.totalPoints}／${maxPoints}点（${exam.totalPercent}%）：${exam.pass ? "合格" : "不合格"}`
      : "全体判定：なし";
  const used = Number.isFinite(exam.usedSec) ? clock(exam.usedSec) : "不明";
  return el("section", "meters", null, [
    el("h2", "section-title", kindLabel(exam)),
    el("p", "muted", `${formatTime(exam.finishedAt)}・使った時間 ${used}`),
    el("p", "meter-note", `各範囲 ${pass.areaPercent}% 以上、全体 ${pass.totalPercent}% 以上で合格`),
    el("ul", "meter-list", null, areas.map((area) => areaRow(area, judged.areas[area.id]))),
    el("p", `total-judge ${totalClass}`, totalText),
  ]);
}

function answerCard(ctx, entry, index) {
  const unanswered = entry.picked === null || entry.picked === undefined;
  const mark = entry.ok ? "正解" : unanswered ? "不正解（未回答）" : "不正解";
  const head = el("p", "result", `問題${index + 1}：${mark}`);
  const className = `explanation ${entry.ok ? "is-correct" : "is-wrong"}`;
  const question = ctx.data.byId[entry.id];
  if (!question?.stem || !Array.isArray(question.choices)) {
    return el("article", className, null, [head, el("p", "muted", `教材にありません（${entry.id}）`)]);
  }
  const choices = buildChoices(ctx, question.choices, () => {});
  choices.lock();
  choices.reveal(question.answer, entry.picked);
  return el("article", className, null, [
    head,
    el("p", "quiz-stem", question.stem),
    choices.element,
    el("p", "explanation-text", question.explanation),
    sourceLine(question),
  ]);
}

function renderResult(container, params, ctx) {
  const record = loadRecord(container, ctx);
  if (!record) return;
  const back = actions(goButton(ctx, "模試の入口へ", "exams", undefined, "button button-primary"));
  if (badHistory(record)) {
    const text = "模試の履歴の形が違うため、結果を出せません。記録画面で控えから復元してください。";
    ctx.notify(text, "error");
    container.append(el("p", "note note-error", text), back);
    return;
  }
  const found = params.key ? historyOf(record).filter((item) => item?.id === params.key) : [];
  if (!found.length) {
    container.append(el("p", "empty", "結果が見つかりません"), back);
    return;
  }
  const exam = found[0];
  const broken =
    found.length > 1
      ? "同じ ID の模試履歴が重複しているため表示を止めました"
      : !Array.isArray(exam.answers)
        ? "回答履歴のデータが壊れているため表示できません"
        : "";
  if (broken) {
    ctx.notify(broken, "error");
    container.append(el("p", "note note-error", broken), back);
    return;
  }

  const answers = exam.answers;
  const filter = el("div", "actions");
  const list = el("div", "area-group");
  let onlyWrong = true;

  function paint() {
    filter.replaceChildren(
      ...[[true, "誤答・未回答のみ"], [false, "全問"]].map(([value, label]) => {
        const active = value === onlyWrong;
        const node = button(ctx, label, active ? "button button-primary" : "button", () => {
          onlyWrong = value;
          paint();
        });
        node.setAttribute("aria-pressed", String(active));
        return node;
      }),
    );
    const cards = answers.flatMap((entry, index) =>
      onlyWrong && entry.ok ? [] : [answerCard(ctx, entry, index)],
    );
    list.replaceChildren(...(cards.length ? cards : [el("p", "empty", "誤答・未回答はありません。")]));
  }

  paint();
  container.append(summaryBlock(ctx, exam), filter, list, back);
}

/* ---------- 登録 ---------- */

export function registerExam(router) {
  router.registerScreen("exams", { title: "模試", menu: "exam", render: renderExams });
  router.registerScreen("exam", { title: "模試の実施", menu: "exam", render: renderExam });
  router.registerScreen("exam-result", { title: "模試の結果", menu: "exam", render: renderResult });
}
