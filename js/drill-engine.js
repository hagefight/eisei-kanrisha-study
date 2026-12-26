// ドリル出題・範囲絞り込み（純粋関数のみ。乱数は引数で受ける）。

const DRILL_SIZE = 10;

const SORT_CHOICES = {
  obligation: [
    { id: "must", text: "義務" },
    { id: "effort", text: "努力義務" },
  ],
  filing: [
    { id: "required", text: "届出あり" },
    { id: "none", text: "届出なし" },
  ],
};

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
    if (!item?.id || item.retired || seen.has(item.id)) continue;
    seen.add(item.id);
    live.push(item);
  }
  return live;
}

// 弱点（直近誤り）→ 未回答 → 正解済み。同順位内は random でシャッフル。
function prioritize(liveItems, record, random) {
  const records = record?.items ?? {};
  const weak = [];
  const unanswered = [];
  const passed = [];
  for (const item of liveItems) {
    const entry = records[item.id];
    if (!(entry?.n > 0)) unanswered.push(item);
    else if (entry.lastOk === false) weak.push(item);
    else passed.push(item);
  }
  return [...shuffle(weak, random), ...shuffle(unanswered, random), ...shuffle(passed, random)];
}

function nonEmptyStrings(list) {
  return Array.isArray(list) ? list.filter((v) => typeof v === "string" && v.length > 0) : [];
}

function collectDistractors(substances, currentId, forbidden, mode) {
  const seen = new Set(forbidden);
  const pool = [];
  for (const other of substances) {
    if (other.id === currentId) continue;
    const values = mode === "metabolite"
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

export function filterExtras(items, data, areaId) {
  const live = (items ?? []).filter((item) => item && !item.retired);
  if (areaId == null || areaId === "") return live;
  const byId = data?.byId ?? {};
  return live.filter((item) =>
    Array.isArray(item.topicIds) && item.topicIds.some((id) => byId[id]?.area === areaId));
}

export function buildPairDrill(record, data, random) {
  const substances = uniqueLive(data?.byKind?.substances);
  if (substances.length === 0) return [];
  const ordered = prioritize(substances, record, random);
  const drill = [];

  for (const sub of ordered) {
    const metabolites = nonEmptyStrings(sub.metabolites);
    const effects = nonEmptyStrings(sub.effects);
    const mode = metabolites.length > 0 && random() < 0.5 ? "metabolite" : "effect";

    let answer;
    let stem;
    if (mode === "metabolite") {
      answer = metabolites.length === 1
        ? metabolites[0]
        : metabolites[Math.floor(random() * metabolites.length)];
      stem = `${sub.title}の主な尿中代謝物はどれか。`;
    } else {
      answer = effects[0];
      stem = `${sub.title}による主な健康障害はどれか。`;
    }
    if (!answer) continue;

    const forbidden = new Set([...metabolites, ...effects]);
    const pool = collectDistractors(substances, sub.id, forbidden, mode);
    if (pool.length < 3) continue;

    const distractors = shuffle(pool, random).slice(0, 3);
    const choices = shuffle([answer, ...distractors], random).map((text) => ({ id: text, text }));
    drill.push({
      id: sub.id,
      stem,
      choices,
      answer,
      note: typeof sub.note === "string" ? sub.note : "",
    });
    if (drill.length >= DRILL_SIZE) break;
  }
  return drill;
}

export function buildSortDrill(record, data, axis, random) {
  const baseChoices = Object.hasOwn(SORT_CHOICES, axis) ? SORT_CHOICES[axis] : null;
  if (!baseChoices) return [];
  const validAnswers = new Set(baseChoices.map((choice) => choice.id));
  const duties = uniqueLive((data?.byKind?.duties ?? []).filter((duty) => duty && duty.axis === axis));
  for (const duty of duties) {
    if (typeof duty.title !== "string" || duty.title.length === 0) {
      throw new Error(`${duty.id} の問題文が欠けています。`);
    }
    if (!validAnswers.has(duty.answer)) {
      throw new Error(`${duty.id} の正解が軸と一致しません：${duty.answer}`);
    }
  }
  const ordered = prioritize(duties, record, random).slice(0, DRILL_SIZE);
  return ordered.map((duty) => ({
    id: duty.id,
    stem: duty.title,
    choices: baseChoices.map((choice) => ({ ...choice })),
    answer: duty.answer,
    note: typeof duty.note === "string" ? duty.note : "",
  }));
}
