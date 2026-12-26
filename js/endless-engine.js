// エンドレス1問1答の出題エンジン（純粋ロジックのみ。乱数は引数で受ける）。

const VALID_MODES = new Set(["basic", "mix", "two"]);
const RECENT_MAX = 30;
const OX_STEM_MAX = 45;
const OX_CHOICE_MAX = 20;
const NEGATIVE_RE = /誤って|誤り|ないもの|該当しない|含まれない|不適切|適切でない|正しくない|不要|できない|されない|てはならない|以外|除き|除く|除外/;
const SKIP_OX_RE = /次のうち|規模/;

const DUTY_CHOICES = {
  obligation: [{ id: "must", text: "義務" }, { id: "effort", text: "努力義務" }],
  filing: [{ id: "required", text: "届出あり" }, { id: "none", text: "届出なし" }],
};

const textOrEmpty = (v) => (typeof v === "string" ? v : "");
const nonEmptyStrings = (list) =>
  (Array.isArray(list) ? list.filter((v) => typeof v === "string" && v.length > 0) : []);

function shuffle(list, random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function uniqueLive(items) {
  const seen = new Set();
  const live = [];
  for (const item of items ?? []) {
    if (!item || typeof item.id !== "string" || !item.id || item.retired || seen.has(item.id)) continue;
    seen.add(item.id);
    live.push(item);
  }
  return live;
}

function draftQuestionIds(record) {
  const excluded = new Set();
  const list = record?.examDraft?.questions;
  if (!Array.isArray(list)) return excluded;
  for (const q of list) {
    if (typeof q?.id === "string") excluded.add(q.id);
  }
  return excluded;
}

function isBasicQuestion(q) {
  if (!q || typeof q.id !== "string" || !q.id.startsWith("q-") || q.retired
    || q.level !== "intro" || q.type !== "choice4"
    || typeof q.stem !== "string" || q.stem.trim().length === 0
    || !Array.isArray(q.choices) || q.choices.length < 2) return false;
  const ids = new Set();
  for (const c of q.choices) {
    if (typeof c?.id !== "string" || c.id.length === 0 || ids.has(c.id)) return false;
    if (typeof c?.text !== "string" || c.text.trim().length === 0) return false;
    ids.add(c.id);
  }
  return ids.has(q.answer);
}

function canBeOx(q, correctChoice) {
  return q.stem.length <= OX_STEM_MAX
    && q.choices.every((c) => c.text.length <= OX_CHOICE_MAX)
    && !NEGATIVE_RE.test(q.stem) && !SKIP_OX_RE.test(q.stem)
    && q.choices.some((c) => c.id !== q.answer && c.text !== correctChoice.text);
}

function shouldHideChoices(item, recall) {
  return recall === true && item.source === "questions" && item.form === "choice" && !NEGATIVE_RE.test(item.stem);
}

function buildQuestionItem(q, data, recall, random) {
  const area = data?.byId?.[q.topicId]?.area ?? null;
  const correctChoice = q.choices.find((c) => c.id === q.answer);
  const base = {
    source: "questions", id: q.id, area, stem: q.stem, correctText: correctChoice.text,
    explanation: textOrEmpty(q.explanation), basis: textOrEmpty(q.basis),
    checkedOn: textOrEmpty(q.checkedOn), hideChoices: false, revenge: false,
  };
  if (canBeOx(q, correctChoice)) {
    const wrongs = q.choices.filter((c) => c.id !== q.answer && c.text !== correctChoice.text);
    const showCorrect = random() < 0.5;
    const shown = showCorrect ? correctChoice : wrongs[Math.floor(random() * wrongs.length)];
    return {
      ...base, form: "ox", shownId: shown.id, shownText: shown.text,
      choices: [{ id: "o", text: "○" }, { id: "x", text: "×" }], answer: showCorrect ? "o" : "x",
    };
  }
  const rawChoices = q.choices.map((c) => ({ ...c }));
  const item = {
    ...base, form: "choice", shownId: null, shownText: null,
    choices: q.fixedOrder ? rawChoices : shuffle(rawChoices, random), answer: q.answer,
  };
  item.hideChoices = shouldHideChoices(item, recall);
  return item;
}

function validateDuties(duties) {
  for (const duty of duties) {
    if (typeof duty.title !== "string" || duty.title.trim().length === 0) {
      throw new Error(`${duty.id} の問題文が欠けています。`);
    }
    const base = typeof duty.axis === "string" && Object.hasOwn(DUTY_CHOICES, duty.axis)
      ? DUTY_CHOICES[duty.axis] : null;
    if (!base || !base.some((c) => c.id === duty.answer)) {
      throw new Error(`${duty.id} の正解が軸と一致しません：${duty.answer}`);
    }
  }
}

function buildDutyItem(duty) {
  const choices = DUTY_CHOICES[duty.axis].map((c) => ({ ...c }));
  const correctChoice = choices.find((c) => c.id === duty.answer);
  return {
    form: "choice", source: "duties", id: duty.id, area: null, shownId: null,
    stem: duty.title, shownText: null, choices, answer: duty.answer, correctText: correctChoice.text,
    explanation: textOrEmpty(duty.note), basis: textOrEmpty(duty.basis),
    checkedOn: textOrEmpty(duty.checkedOn), hideChoices: false, revenge: false,
  };
}

function collectSubstanceDistractors(substances, currentId, forbidden, kind) {
  const seen = new Set(forbidden);
  const pool = [];
  for (const other of substances) {
    if (other.id === currentId) continue;
    const values = kind === "metabolite"
      ? nonEmptyStrings(other.metabolites)
      : nonEmptyStrings(other.effects).slice(0, 1);
    for (const value of values) {
      if (seen.has(value)) continue;
      seen.add(value);
      pool.push(value);
    }
  }
  return pool;
}

function buildSubstanceItem(sub, substances, random) {
  if (typeof sub.title !== "string" || sub.title.length === 0) return null;
  const metabolites = nonEmptyStrings(sub.metabolites);
  const effects = nonEmptyStrings(sub.effects);
  const kind = metabolites.length > 0 && random() < 0.5 ? "metabolite" : "effect";
  const answer = kind === "metabolite"
    ? (metabolites.length === 1 ? metabolites[0] : metabolites[Math.floor(random() * metabolites.length)])
    : effects[0];
  if (!answer) return null;

  const stem = kind === "metabolite"
    ? `${sub.title}の主な尿中代謝物はどれか。`
    : `${sub.title}による主な健康障害はどれか。`;
  const pool = collectSubstanceDistractors(substances, sub.id, new Set([...metabolites, ...effects]), kind);
  if (pool.length < 3) return null;

  const distractors = shuffle(pool, random).slice(0, 3);
  const choices = shuffle([answer, ...distractors], random).map((text) => ({ id: text, text }));
  return {
    form: "choice", source: "substances", id: sub.id, area: null, shownId: null,
    stem, shownText: null, choices, answer, correctText: answer,
    explanation: textOrEmpty(sub.note), basis: textOrEmpty(sub.basis),
    checkedOn: textOrEmpty(sub.checkedOn), hideChoices: false, revenge: false,
  };
}

const cloneItem = (item) => ({
  ...item,
  choices: Array.isArray(item.choices) ? item.choices.map((c) => ({ ...c })) : [],
});

export function createSession({ data, random } = {}) {
  if (typeof random !== "function") throw new TypeError("random は関数である必要があります。");
  let count = 0;
  const recentIds = [];
  const revengeQueue = [];

  function remember(id) {
    recentIds.push(id);
    if (recentIds.length > RECENT_MAX) recentIds.shift();
  }

  function next({ record, mode, recall = false } = {}) {
    if (typeof mode !== "string" || !VALID_MODES.has(mode)) {
      throw new Error(`未知のモードです：${String(mode)}`);
    }
    const draftIds = draftQuestionIds(record);
    const liveDuties = mode === "two" || mode === "mix" ? uniqueLive(data?.byKind?.duties) : [];
    if (liveDuties.length > 0) validateDuties(liveDuties);

    for (let i = 0; i < revengeQueue.length; i++) {
      if (revengeQueue[i].due > count) continue;
      const queued = revengeQueue[i];
      if (draftIds.has(queued.item.id)) {
        revengeQueue.splice(i, 1);
        i -= 1;
        continue;
      }
      revengeQueue.splice(i, 1);
      const item = queued.item;
      item.hideChoices = shouldHideChoices(item, recall);
      item.revenge = true;
      remember(item.id);
      return item;
    }

    const candidates = [];
    if (mode === "basic" || mode === "mix") {
      for (const q of uniqueLive(data?.byKind?.questions)) {
        if (isBasicQuestion(q) && !draftIds.has(q.id)) candidates.push({ source: "questions", id: q.id, raw: q });
      }
    }
    if (mode === "two" || mode === "mix") {
      for (const duty of liveDuties) {
        if (!draftIds.has(duty.id)) candidates.push({ source: "duties", id: duty.id, raw: duty });
      }
    }
    const liveSubstances = mode === "mix" ? uniqueLive(data?.byKind?.substances) : [];
    if (mode === "mix") {
      for (const sub of liveSubstances) {
        if (!draftIds.has(sub.id)) candidates.push({ source: "substances", id: sub.id, raw: sub });
      }
    }
    if (candidates.length === 0) return null;

    const recentLimit = candidates.length < 60 ? Math.floor(candidates.length / 2) : RECENT_MAX;
    const recentSet = recentLimit > 0 ? new Set(recentIds.slice(-recentLimit)) : new Set();
    const freshPool = candidates.filter((c) => !recentSet.has(c.id));
    const fallbackPool = candidates.filter((c) => recentSet.has(c.id));

    const drawFrom = (pool) => {
      const remaining = [...pool];
      while (remaining.length > 0) {
        const [picked] = remaining.splice(Math.floor(random() * remaining.length), 1);
        if (picked.source === "questions") return buildQuestionItem(picked.raw, data, recall, random);
        if (picked.source === "duties") return buildDutyItem(picked.raw);
        const item = buildSubstanceItem(picked.raw, liveSubstances, random);
        if (item) return item;
      }
      return null;
    };

    const item = drawFrom(freshPool) ?? drawFrom(fallbackPool);
    if (!item) return null;
    remember(item.id);
    return item;
  }

  function answered(item, ok) {
    count += 1;
    if (!ok && item && !item.revenge) {
      const delay = 3 + Math.floor(random() * 3);
      revengeQueue.push({ due: count + delay, item: cloneItem(item) });
    }
  }

  function entry(item, ok) {
    if (typeof ok !== "boolean") throw new TypeError("ok は真偽値である必要があります。");
    if (item?.source === "questions") return { id: item.id, ok, area: item.area, unsure: false };
    if (item?.source === "duties" || item?.source === "substances") {
      return { id: item.id, ok, kind: item.source, unsure: false };
    }
    throw new Error(`未知の source です：${String(item?.source)}`);
  }

  return { next, answered, entry };
}
