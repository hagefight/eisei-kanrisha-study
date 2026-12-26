// 模試の作成・照合・採点確定、直前まとめ・成長の集計、計算の採点、SVG の検査（純粋ロジックのみ）。
// Node の検査ツール（tools/validate-data.mjs）からも読まれるため、ブラウザの API を置かない。
// 時刻と乱数は引数で受け、保存はしない（書くのは storage.js だけ）。
// record を書き換える関数は storage.update の change の中で呼ぶ。例外を出した時は何も書かれない。

import { presentQuestion, applyAnswers, judgePass, pickReview } from "./study-engine.js";

const LIMIT_SEC = { mini: 45 * 60, full: 3 * 60 * 60 };
const MINI_COUNTS = { "law-h": 2, "hyg-h": 2, "law-g": 2, "hyg-g": 2, phys: 3 };
const LEVELS = ["all", "applied"];
const EXAM_TYPES = ["choice4", "choice5"];
const DRAFT_ID_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z-[a-z0-9]{6}$/;
const ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";
const NO_DRAFT = "<none>";

const SHEET_QUESTIONS = 20;
const SHEET_TOPICS = 8;
const GROWTH_DAYS = 14;
const GROWTH_WEEKS = 8;

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);
// 配列などが文字列に変わって通らないよう、型も見る。
const isMode = (value) => typeof value === "string" && Object.hasOwn(LIMIT_SEC, value);

// ---- 模試の作成と検査 ----

const areaOf = (question, data) => own(data.byId, question.topicId)?.area;
const wantedOf = (mode, area) => (mode === "mini" ? own(MINI_COUNTS, area.id) ?? 0 : area.questions);

export function createDraft(data, { mode, level }, now, random) {
  if (!isMode(mode) || !LEVELS.includes(level)) {
    throw new Error("模試の種類が正しくありません。");
  }
  const questions = data.areas.flatMap((area) => {
    const pool = data.byKind.questions.filter((q) =>
      q.id.startsWith("q-") && !q.retired && EXAM_TYPES.includes(q.type) && areaOf(q, data) === area.id
      && (level === "all" || q.level === level));
    const wanted = wantedOf(mode, area);
    // 応用のみで足りない範囲は、ある分だけ出す（採点は範囲の正答率で換算する）。
    const count = Math.min(wanted, pool.length);
    if (!(count > 0)) throw new Error(`「${area.name}」に出せる問題がないため、模試を作れません。`);
    // 全レベルの問数不足は checkDraft が拒むので、採点できない模試を始めさせない。
    if (level === "all" && count !== wanted) {
      throw new Error(`「${area.name}」の問題が足りないため、模試を作れません（${wanted}問必要、${count}問）。`);
    }
    return Array.from({ length: count }, () => {
      const [question] = pool.splice(Math.floor(random() * pool.length), 1);
      return { id: question.id, order: presentQuestion(question, random).choices.map((c) => c.id) };
    });
  });
  const suffix = Array.from({ length: 6 }, () => ID_CHARS[Math.floor(random() * ID_CHARS.length)]).join("");
  return {
    id: `${now.toISOString()}-${suffix}`,
    mode,
    level,
    limitSec: LIMIT_SEC[mode],
    remainingSec: LIMIT_SEC[mode],
    index: 0,
    questions,
    answers: {},
    flags: [],
  };
}

function sameMembers(list, expected) {
  return Array.isArray(list) && list.length === expected.length
    && new Set(list).size === list.length && expected.every((value) => list.includes(value));
}

// 先頭の時刻は実在するものだけ。2月30日や24時は、繰り上がるので元の文字列と合わない。
function isDraftId(id) {
  if (typeof id !== "string" || !DRAFT_ID_RE.test(id)) return false;
  const iso = id.slice(0, -7);
  const date = new Date(iso);
  return !Number.isNaN(date.getTime()) && date.toISOString() === iso;
}

// 途中の模試の誤りを1つ返す。無ければ null。
function draftProblem(draft, data) {
  if (!isPlainObject(draft)) return "中身を読めません";
  const { id, mode, level, limitSec, remainingSec, index, questions, answers, flags } = draft;
  if (!isDraftId(id)) return "id が正しくありません";
  if (!isMode(mode)) return "mode が正しくありません";
  if (!LEVELS.includes(level)) return "level が正しくありません";
  if (limitSec !== LIMIT_SEC[mode]) return "limitSec が正しくありません";
  // 0 以下は時間切れとして採点できるよう通す。
  if (!Number.isFinite(remainingSec) || remainingSec > limitSec) return "remainingSec が正しくありません";
  if (!Array.isArray(questions) || questions.length === 0) return "questions が正しくありません";
  if (!Number.isInteger(index) || index < 0 || index >= questions.length) return "index が正しくありません";

  const orders = new Map();
  const counts = new Map();
  for (const entry of questions) {
    if (typeof entry?.id !== "string") return "questions に id の無い問題があります";
    if (orders.has(entry.id)) return `問題が重複しています: ${entry.id}`;
    const question = own(data.byId, entry.id);
    if (!question || !entry.id.startsWith("q-") || !EXAM_TYPES.includes(question.type)) {
      return `教材に無い問題があります: ${entry.id}`;
    }
    if (question.retired) return `使わなくなった問題があります: ${entry.id}`;
    if (level === "applied" && question.level !== "applied") return `応用でない問題があります: ${entry.id}`;
    const area = areaOf(question, data);
    if (!data.areas.some((a) => a.id === area)) return `範囲が分からない問題があります: ${entry.id}`;
    const choiceIds = Array.isArray(question.choices) ? question.choices.map((c) => c?.id) : [];
    if (!choiceIds.every((c) => typeof c === "string" && c !== "") || new Set(choiceIds).size !== choiceIds.length
      || !choiceIds.includes(question.answer)) {
      return `教材の選択肢か正解が正しくありません: ${entry.id}`;
    }
    if (!sameMembers(entry.order, choiceIds)) {
      return `選択肢が教材と合いません: ${entry.id}`;
    }
    orders.set(entry.id, entry.order);
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  for (const area of data.areas) {
    const count = counts.get(area.id) ?? 0;
    const wanted = wantedOf(mode, area);
    if (count === 0) return `「${area.name}」の問題がありません`;
    // 応用のみは、作った時の問題数が足りなければ規定より少なくてよい。
    if (!(count <= wanted) || (level === "all" && count !== wanted)) {
      return `「${area.name}」の問数が正しくありません（規定${wanted}問、${count}問）`;
    }
  }

  if (!isPlainObject(answers)) return "answers が正しくありません";
  for (const [key, picked] of Object.entries(answers)) {
    if (!orders.get(key)?.includes(picked)) return `回答が問題と合いません: ${key}`;
  }
  if (!Array.isArray(flags) || new Set(flags).size !== flags.length || !flags.every((key) => orders.has(key))) {
    return "flags が正しくありません";
  }
  return null;
}

export function checkDraft(draft, data) {
  let problem;
  try {
    problem = draftProblem(draft, data);
  } catch {
    // 思わぬ壊れ方でも、画面から破棄や書き出しができるよう例外にしない。
    problem = "中身を読めません";
  }
  return { ok: problem === null, message: problem === null ? "" : `途中の模試を使えません（${problem}）。` };
}

// ---- 途中の保存・開始・破棄・採点（順序は bin3-irreversible.md） ----

export const recordSnapshot = (record) => JSON.stringify(record);

export const draftSnapshot = (record) =>
  (record.examDraft === undefined ? NO_DRAFT : JSON.stringify(record.examDraft));

function requireSameRecord(record, expectedRecordJson) {
  if (recordSnapshot(record) !== expectedRecordJson) {
    throw new Error("確認した後に記録が変わったため、止めました。画面を開き直して確かめてください。");
  }
}

// 模試の履歴。形が違う時は、消したり上書きしたりしないよう例外で止める。
function examsOf(record) {
  if (record.exams === undefined) return [];
  if (!Array.isArray(record.exams)) {
    throw new Error("模試の履歴を読めないため、止めました。控えから復元してください。");
  }
  return record.exams;
}

function requireNewExamId(record, id) {
  if (examsOf(record).some((exam) => exam?.id === id)) {
    throw new Error("この模試は、もう採点されて履歴にあります。");
  }
}

export function startDraft(record, draft, expectedRecordJson) {
  if (typeof draft?.id !== "string" || draft.id.length === 0) throw new Error("始める模試に id がありません。");
  requireSameRecord(record, expectedRecordJson);
  requireNewExamId(record, draft.id);
  record.examDraft = draft;
}

export function saveDraft(record, draft, expectedDraftJson) {
  if (draftSnapshot(record) !== expectedDraftJson) {
    throw new Error("途中の模試がほかの画面で変わったため、保存しませんでした。開き直してください。");
  }
  // 途中が無い所へ書くのは startDraft だけ。
  if (expectedDraftJson === NO_DRAFT) throw new Error("途中の模試がないため、保存しませんでした。");
  record.examDraft = draft;
}

export function discardDraft(record, expectedRecordJson) {
  requireSameRecord(record, expectedRecordJson);
  if (record.examDraft === undefined) throw new Error("途中の模試がありません。");
  delete record.examDraft;
}

export function finishExam(record, data, expectedRecordJson, now) {
  requireSameRecord(record, expectedRecordJson);
  const draft = record.examDraft;
  if (draft === undefined) throw new Error("途中の模試がありません。");
  const checked = checkDraft(draft, data);
  if (!checked.ok) throw new Error(checked.message);
  requireNewExamId(record, draft.id);

  const areas = Object.fromEntries(data.areas.map((a) => [a.id, { n: 0, ok: 0 }]));
  const entries = [];
  const answers = draft.questions.map(({ id }) => {
    const question = data.byId[id];
    const area = areaOf(question, data);
    const picked = own(draft.answers, id) ?? null;
    const ok = picked === question.answer;
    areas[area].n += 1;
    if (ok) areas[area].ok += 1;
    if (picked !== null) {
      // 理由は模試で聞かないので、理由を誤ったままの弱点を1段目の正解だけで消さない。
      const unsure = Boolean(question.reason) && ok && record.items[id]?.unsure === true;
      entries.push({ id, ok, area, unsure });
    }
    return { id, picked, ok };
  });
  const { totalPoints, totalPercent, pass } = judgePass(areas, data);

  applyAnswers(record, entries, now);
  (record.exams ??= []).push({
    id: draft.id,
    mode: draft.mode,
    level: draft.level,
    finishedAt: now.toISOString(),
    usedSec: Math.max(0, Math.round(draft.limitSec - Math.max(0, draft.remainingSec))),
    areas,
    totalPoints,
    totalPercent,
    pass,
    answers,
  });
  delete record.examDraft;
}

// ---- 直前まとめ ----

// { questions: 弱点問題（最大20）, topics: [{ topic, count }]（最大8）, calcs: 誤答計算, exam: 直近の模試 | null }
export function summarySheet(record, data) {
  const weak = pickReview(record, data);
  const counts = new Map();
  for (const { topicId } of weak) counts.set(topicId, (counts.get(topicId) ?? 0) + 1);
  const topics = [...counts]
    .map(([id, count]) => ({ topic: data.byId[id], count }))
    .sort((a, b) => b.count - a.count || a.topic.order - b.topic.order);
  return {
    questions: weak.slice(0, SHEET_QUESTIONS),
    topics: topics.slice(0, SHEET_TOPICS),
    calcs: data.byKind.calcs.filter((calc) => !calc.retired && record.items[calc.id]?.lastOk === false),
    exam: examsOf(record).at(-1) ?? null,
  };
}

// ---- 成長 ----

const percentOf = (ok, n) => (n === 0 ? null : Math.floor((ok * 100) / n));

// 端末ローカルの日付（offset 日ずらす）。24時間の足し算はしない（夏時間でずれるため）。
function dayKey(date, offset) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// 日付の並びを合計する。total は問題＋ドリルの量、n・ok・percent は問題だけ。
function sumDays(record, keys) {
  const sum = { total: 0, n: 0, ok: 0 };
  for (const key of keys) {
    const day = own(record.days, key) ?? {};
    for (const count of Object.values(day.questions ?? {})) {
      sum.total += count.n;
      sum.n += count.n;
      sum.ok += count.ok;
    }
    for (const count of Object.values(day.drills ?? {})) sum.total += count.n;
  }
  return { ...sum, percent: percentOf(sum.ok, sum.n) };
}

// { first: { n, ok, percent }, overcome: 克服した問題数,
//   daily: [{ date, total, n, ok, percent }]（古い順14日）,
//   weekly: [{ from, to, total, n, ok, percent }]（古い順8週・月曜始まり）,
//   exams: { mini: 履歴, full: 履歴 }（採点した順） }
export function growth(record, data, now) {
  const items = data.byKind.questions
    .filter((q) => q.id.startsWith("q-") && !q.retired && Object.hasOwn(record.items, q.id))
    .map((q) => record.items[q.id]);
  const first = items.filter((item) => typeof item.firstOk === "boolean");
  const firstOk = first.filter((item) => item.firstOk).length;

  const daily = Array.from({ length: GROWTH_DAYS }, (_, i) => {
    const date = dayKey(now, i - GROWTH_DAYS + 1);
    return { date, ...sumDays(record, [date]) };
  });
  const thisMonday = -((now.getDay() + 6) % 7);
  const weekly = Array.from({ length: GROWTH_WEEKS }, (_, i) => {
    const monday = thisMonday + 7 * (i - GROWTH_WEEKS + 1);
    const keys = Array.from({ length: 7 }, (_, d) => dayKey(now, monday + d));
    return { from: keys[0], to: keys[6], ...sumDays(record, keys) };
  });

  const exams = examsOf(record);
  return {
    first: { n: first.length, ok: firstOk, percent: percentOf(firstOk, first.length) },
    overcome: items.filter((item) => item.okN < item.n && item.lastOk === true && !item.unsure).length,
    daily,
    weekly,
    exams: {
      mini: exams.filter((exam) => exam?.mode === "mini"),
      full: exams.filter((exam) => exam?.mode === "full"),
    },
  };
}

// ---- 計算の採点 ----

const DECIMAL_RE = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

// 入力を十進数として読む。読めなければ null。
function parseDecimal(text) {
  const half = text.trim()
    .replace(/[０-９．，－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u2212/g, "-");
  if (!DECIMAL_RE.test(half)) return null;
  const value = Number(half.replaceAll(",", ""));
  return Number.isFinite(value) ? value : null;
}

// valid:false は数値や選択肢として読めない入力（誤答にせず聞き直す）。
export function gradeStep(step, text) {
  const invalid = { valid: false, ok: false };
  if (typeof text !== "string") return invalid;
  if (step.type === "choice") {
    return step.choices.some((c) => c.id === text) ? { valid: true, ok: text === step.answer } : invalid;
  }
  if (step.type !== "number") return invalid;
  const value = parseDecimal(text);
  if (value === null) return invalid;
  const diff = Math.abs(value - step.answer);
  if (!Number.isFinite(diff)) return { valid: true, ok: false };
  // 1.1 − 1 が 0.1 をわずかに超えるような、小数の丸め誤差の分だけ広げる。許容差0は完全一致だけ。
  // 先に足すと最大値付近で無限大になり何でも正解になるため、1つずつ掛けてから足す。
  const rounding = step.tolerance > 0
    ? Number.EPSILON * Math.abs(value) + Number.EPSILON * Math.abs(step.answer) + Number.EPSILON * step.tolerance
    : 0;
  return { valid: true, ok: diff <= step.tolerance + rounding };
}

// ---- SVG の検査 ----

const SVG_NS = "http://www.w3.org/2000/svg";

export const SVG_TAGS = new Set([
  "svg", "g", "title", "desc", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text", "tspan",
]);

export const SVG_ATTRS = new Set([
  "viewBox", "xmlns", "class", "role", "aria-label", "data-part",
  "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "d", "points", "dx", "dy",
  "fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
  "font-size", "font-weight", "text-anchor", "dominant-baseline", "opacity", "transform",
]);

const NUM = "\\s*(?:\\d+(?:\\.\\d+)?|\\.\\d+)\\s*";
const PAINT_RE = new RegExp(
  `^(?:[a-zA-Z]+|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|rgb\\(${NUM},${NUM},${NUM}\\)|rgba\\(${NUM},${NUM},${NUM},${NUM}\\))$`,
);

// fill・stroke に書いてよい色か。none・transparent・currentColor は英字だけの名前として通る。
// 検査ツール（tools/validate-data.mjs）も、ここを読んで使う。
export function isSafeSvgPaint(value) {
  return typeof value === "string" && PAINT_RE.test(value);
}

// 読み込んだ SVG の根の要素を調べる。表示してよければ null、だめなら理由。
export function checkSvg(rootElement) {
  if (rootElement?.localName !== "svg") return "SVG として読めません";
  // 画面は根の中だけから data-part を探すため、根に付けた印は押せない。
  if ([...rootElement.attributes].some((attr) => attr.name === "data-part")) return "根の svg に data-part は使えません";
  const queue = [rootElement];
  for (const element of queue) {
    const name = element.localName;
    if (!SVG_TAGS.has(name)) return `許可していない要素: ${name}`;
    if (element.namespaceURI !== SVG_NS) return `SVG の名前空間ではない要素: ${name}`;
    for (const attr of element.attributes) {
      if (attr.name.startsWith("xmlns:")) return `名前空間の追加は使えません: ${attr.name}`;
      if (!SVG_ATTRS.has(attr.name)) return `許可していない属性: ${attr.name}`;
      // CSS では \75rl(…) が url(…) と同じ意味になる。
      if (attr.value.includes("\\")) return `\\ は使えません: ${attr.name}`;
      if (/url\s*\(/i.test(attr.value)) return `外部参照は使えません: ${attr.name}`;
      if ((attr.name === "fill" || attr.name === "stroke") && !isSafeSvgPaint(attr.value)) {
        return `使えない色の指定: ${attr.name}`;
      }
    }
    queue.push(...element.children);
  }
  return null;
}
