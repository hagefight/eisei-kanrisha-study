// 教材読込・出題・採点・復習間隔・集計・弱点レシピ。
// 時刻と乱数は引数で受ける（直接呼ぶのは app.js だけ）。

const KINDS = ["topics", "questions", "contrasts", "traps", "substances", "duties", "calcs", "figures"];
const INTERVALS = [1, 3, 7, 14, 30];
const SET_SIZE = 10;
const RECIPE_MAX = 20;

// ---- 教材読込 ----

function validRules({ areas, pass }) {
  return Array.isArray(areas) && areas.length > 0
    && areas.every((a) => typeof a?.id === "string" && Number.isInteger(a.points) && a.points > 0)
    && Number.isInteger(pass?.areaPercent) && Number.isInteger(pass?.totalPercent);
}

export async function loadData(readJson) {
  let file = "index.json";
  const fail = (message) => ({ ok: false, file, message });
  try {
    const index = await readJson(file);
    if (index?.format !== 1 || !Array.isArray(index.files)) return fail("format が 1 でないか、files がありません");
    const byKind = Object.fromEntries(KINDS.map((kind) => [kind, []]));
    const byId = {};
    const fileOf = {};
    let areas;
    let pass;
    for (const name of index.files) {
      file = name;
      const doc = await readJson(name);
      if (doc?.format !== 1) return fail("format が 1 ではありません");
      if (typeof doc.kind !== "string" || !Array.isArray(doc.items)) return fail("kind か items がありません");
      if (doc.kind === "topics") {
        if (!validRules(doc)) return fail("areas か pass の形が違います");
        ({ areas, pass } = doc);
      }
      if (!Object.hasOwn(byKind, doc.kind)) byKind[doc.kind] = [];
      for (const item of doc.items) {
        if (typeof item?.id !== "string" || !item.id) return fail("id の無い項目があります");
        if (Object.hasOwn(byId, item.id)) return fail(`ID が重複しています: ${item.id}`);
        byId[item.id] = item;
        fileOf[item.id] = name;
        if (!item.retired) byKind[doc.kind].push(item);
      }
    }
    if (!areas) {
      file = "index.json";
      return fail("単元の定義（kind: topics）がありません");
    }
    const activeTopics = new Map(byKind.topics.map((t) => [t.id, t]));
    for (const question of byKind.questions) {
      const area = activeTopics.get(question.topicId)?.area;
      if (!areas.some((a) => a.id === area)) {
        file = fileOf[question.id];
        return fail(`${question.id}: 有効な topicId から範囲が引けません`);
      }
    }
    return { ok: true, areas, pass, byKind, byId };
  } catch (error) {
    return fail(`読み込めません: ${error?.message ?? error}`);
  }
}

// ---- 出題 ----

export function presentQuestion(question, random) {
  if (question.type === "ox") {
    return { ...question, choices: [{ id: "o", text: "○" }, { id: "x", text: "×" }] };
  }
  const choices = question.choices.map((choice) => ({ ...choice }));
  if (!question.fixedOrder) {
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
  }
  return { ...question, choices };
}

// ---- 採点と復習間隔 ----

// 端末ローカルの日付（days 日後）
function localDate(date, days = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// streak 0（誤答直後）は翌日
function intervalDate(now, streak) {
  return localDate(now, streak > 0 ? INTERVALS[Math.min(streak, INTERVALS.length) - 1] : 1);
}

export function applyAnswers(record, entries, now) {
  const today = localDate(now);
  const at = now.toISOString();
  // 1件でも形が違えば、何も変えずに例外（storage.update は書かない）
  if (!entries.every((e) => e?.id && typeof e.ok === "boolean" && (e.area || e.kind))) {
    throw new TypeError("applyAnswers: entries の形が違います");
  }
  for (const { id, ok, area, kind, unsure } of entries) {
    const item = record.items[id] ?? {};
    const answered = item.n > 0;
    let streak = 0;
    if (ok) {
      if (!answered || !item.streak || item.unsure) streak = 1;
      else streak = localDate(new Date(item.lastAt)) === today ? item.streak : item.streak + 1;
    }
    if (!answered) Object.assign(item, { firstAt: at, firstOk: ok });
    Object.assign(item, {
      n: (item.n ?? 0) + 1,
      okN: (item.okN ?? 0) + (ok ? 1 : 0),
      unsure: Boolean(unsure),
      streak,
      dueOn: unsure ? localDate(now, 1) : intervalDate(now, streak),
      lastAt: at,
      lastOk: ok,
    });
    record.items[id] = item;

    const day = (record.days[today] ??= {});
    const group = (day[area ? "questions" : "drills"] ??= {});
    const count = (group[area || kind] ??= { n: 0, ok: 0 });
    count.n += 1;
    if (ok) count.ok += 1;
  }
}

export function setUnsure(record, id, unsure, now) {
  const item = record.items[id];
  if (!(item?.n > 0)) return;
  item.unsure = Boolean(unsure);
  item.dueOn = item.unsure ? localDate(now, 1) : intervalDate(now, item.streak);
}

// ---- 集計 ----

const liveQuestions = (data) => data.byKind.questions.filter((q) => q.id.startsWith("q-") && !q.retired);
const answeredItem = (record, id) => (record.items[id]?.n > 0 ? record.items[id] : null);
const isWeak = (item) => item.lastOk === false || item.unsure === true;
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function areaStats(record, data) {
  const stats = Object.fromEntries(data.areas.map((a) => [a.id, { n: 0, ok: 0, total: 0 }]));
  for (const question of liveQuestions(data)) {
    const stat = stats[data.byId[question.topicId].area];
    const item = answeredItem(record, question.id);
    stat.total += 1;
    if (item) stat.n += 1;
    if (item?.lastOk) stat.ok += 1;
  }
  return stats;
}

export function judgePass(byArea, data) {
  const areas = {};
  let num = 0n; // 合計点 = num / den（通分して整数のまま比べる）
  let den = 1n;
  let max = 0n;
  let allTried = true;
  let allPass = true;
  for (const { id, points } of data.areas) {
    const { n = 0, ok = 0 } = byArea[id] ?? {};
    max += BigInt(points);
    if (!n) {
      areas[id] = { n: 0, ok: 0, percent: null, pass: null, unattempted: true };
      allTried = false;
      continue;
    }
    const pass = ok * 100 >= n * data.pass.areaPercent;
    areas[id] = { n, ok, percent: Math.floor((ok * 100) / n), pass, unattempted: false };
    allPass &&= pass;
    num = num * BigInt(n) + BigInt(points) * BigInt(ok) * den;
    den *= BigInt(n);
  }
  if (!allTried || max === 0n) return { areas, totalPoints: null, totalPercent: null, pass: null };
  return {
    areas,
    totalPoints: Number(num / den),
    totalPercent: Number((num * 100n) / (den * max)),
    pass: allPass && num * 100n >= den * max * BigInt(data.pass.totalPercent),
  };
}

// ---- 今日の1セット・復習 ----

// 単元の order → ID
const byOrder = (data) => (a, b) =>
  data.byId[a.topicId].order - data.byId[b.topicId].order || compare(a.id, b.id);

// dueOn の古い順（同じ日は order → ID）
const byDue = (record, data) => (a, b) =>
  compare(record.items[a.id].dueOn ?? "", record.items[b.id].dueOn ?? "") || byOrder(data)(a, b);

export function pickToday(record, data, now) {
  const today = localDate(now);
  const weak = [];
  const due = [];
  const fresh = [];
  const later = [];
  for (const question of liveQuestions(data)) {
    const item = answeredItem(record, question.id);
    if (!item) fresh.push(question);
    else if (isWeak(item)) weak.push(question);
    else if ((item.dueOn ?? "") <= today) due.push(question);
    else later.push(question);
  }
  const older = byDue(record, data);
  return [...weak.sort(older), ...due.sort(older), ...fresh.sort(byOrder(data)), ...later.sort(older)]
    .slice(0, SET_SIZE);
}

export function pickReview(record, data) {
  return liveQuestions(data)
    .filter((q) => {
      const item = answeredItem(record, q.id);
      return item && isWeak(item);
    })
    .sort(byDue(record, data));
}

// ---- 弱点レシピ ----

const EXAMPLE = {
  format: 1,
  kind: "questions",
  items: [{
    id: "q-law-g-001", topicId: "t-law-g-01", level: "applied", type: "choice4",
    stem: "常時300人の事業場で選任する衛生管理者は最低何人か。",
    choices: [
      { id: "a", text: "1人", why: "200人以下。" },
      { id: "b", text: "2人" }, { id: "c", text: "3人" }, { id: "d", text: "4人" },
    ],
    answer: "b", explanation: "200人超〜500人以下は2人以上。",
    basis: "労働安全衛生規則 第7条", checkedOn: "2026-12-26",
  }],
};

// 範囲の q- ID（retired も含む）の最大値 + 1（3桁上限999超過時は採番不可を案内）
function nextId(data, areaId) {
  const prefix = `q-${areaId}-`;
  const numbers = Object.keys(data.byId)
    .filter((id) => id.startsWith(prefix))
    .map((id) => Number(id.slice(prefix.length)))
    .filter(Number.isInteger);
  const next = Math.max(0, ...numbers) + 1;
  if (next > 999) return `${prefix}999 まで使用済み（3桁上限のため新規採番不可）`;
  return prefix + String(next).padStart(3, "0");
}

function answerText(question) {
  if (question.type === "ox") return question.answer === "o" ? "○" : "×";
  return question.choices.find((c) => c.id === question.answer)?.text ?? question.answer;
}

export function buildRecipe(record, data, now) {
  const weak = pickReview(record, data);
  if (weak.length === 0) return "まだありません";

  const topics = [...new Set(weak.map((q) => data.byId[q.topicId]))].sort((a, b) => a.order - b.order);
  const areas = data.areas.filter((a) => topics.some((t) => t.area === a.id));
  const shown = weak.slice(0, RECIPE_MAX);

  return [
    "第一種衛生管理者の勉強をしています。次の弱点に合わせた応用問題を作ってください。",
    `作成日: ${localDate(now)}`,
    "",
    "■ 弱点の範囲・単元",
    ...areas.flatMap((area) => [
      `- ${area.name}（${area.id}）`,
      ...topics.filter((t) => t.area === area.id).map((t) => `  - ${t.id} ${t.title}`),
    ]),
    "",
    `■ 弱点の問題（全${weak.length}問のうち${shown.length}問）`,
    ...shown.flatMap((q, i) => [
      `${i + 1}. [${q.topicId}] ${q.stem}`,
      `   正解: ${answerText(q)}`,
      `   解説: ${q.explanation}`,
    ]),
    "",
    "■ 依頼",
    "- level は \"applied\"。",
    "- type は標準の \"choice4\"。本試験の形式にする時は \"choice5\"（選択肢 a〜e）。",
    "- 使える topicId は、上の「弱点の範囲・単元」に書いた ID だけ。",
    "- id は範囲ごとに次の番号から連番にする。",
    ...areas.map((area) => `  - ${area.id}: ${nextId(data, area.id)}`),
    "- 正解は選択肢の id で指定し、解説に「1番目」などの順番の表現を書かない。",
    "- basis は実際に公的資料で確かめた条文・資料名、checkedOn は確かめた日だけを書く。確かめられない問題は入れない。",
    "- 次の JSON の形で返す（why は任意）。",
    "",
    JSON.stringify(EXAMPLE, null, 2),
  ].join("\n");
}
