// 学習記録の読み書き・控え・復元・初期化・1つ前へ戻す。
// 約束は shared-contract.md 6〜8章、戻せない操作の順は bin1-irreversible.md。
// 途中で待ち（await）を入れない。失敗しても自動でやり直さず、code で知らせる。

const APP_ID = "eisei1";
const SCHEMA_VERSION = 1;
const KEYS = { record: "eisei1.record", prev: "eisei1.prev", unread: "eisei1.unread" };
const LABELS = { prev: "1つ前の記録", unread: "読めない記録の退避" };
const SECTIONS = ["topics", "items", "days"];

const MESSAGES = {
  unavailable: "保存領域を使えません。プライベートブラウズや空き容量を確かめて開き直してください。",
  broken: "記録が読めません。記録画面で書き出してから、控えを復元してください。",
  newer: "記録がこのアプリより新しい版で作られています。書き出してから、新しい版のアプリで開いてください。",
};

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const fail = (code, message = MESSAGES[code]) => ({ ok: false, code, message });

const failOperation = (code, message) => ({ ...fail(code, message), warning: null, summary: null });

function emptyRecord(updatedAt) {
  return { app: APP_ID, schemaVersion: SCHEMA_VERSION, updatedAt, topics: {}, items: {}, days: {} };
}

function checkSectionValues(record) {
  const wrong = SECTIONS.find((name) => !isPlainObject(record[name]));
  if (wrong) return `${wrong} の形が正しくありません`;
  for (const [id, val] of Object.entries(record.topics)) {
    if (!isPlainObject(val)) return `topics.${id} の形が正しくありません`;
  }
  for (const [id, val] of Object.entries(record.items)) {
    if (!isPlainObject(val)) return `items.${id} の形が正しくありません`;
    for (const k of ["n", "okN", "streak"]) {
      if (val[k] !== undefined && (!Number.isInteger(val[k]) || val[k] < 0)) return `items.${id}.${k} が不正です`;
    }
    for (const k of ["unsure", "firstOk", "lastOk"]) {
      if (val[k] !== undefined && typeof val[k] !== "boolean") return `items.${id}.${k} が不正です`;
    }
  }
  for (const [day, val] of Object.entries(record.days)) {
    if (!isPlainObject(val)) return `days.${day} の形が正しくありません`;
    for (const groupName of ["questions", "drills"]) {
      if (val[groupName] === undefined) continue;
      if (!isPlainObject(val[groupName])) return `days.${day}.${groupName} の形が正しくありません`;
      for (const [sub, cnt] of Object.entries(val[groupName])) {
        if (!isPlainObject(cnt) || !Number.isInteger(cnt.n) || cnt.n < 0 || !Number.isInteger(cnt.ok) || cnt.ok < 0) {
          return `days.${day}.${groupName}.${sub} の形が正しくありません`;
        }
      }
    }
  }
  return null;
}

// 記録の文字列を調べる。{ ok:true, record } | { ok:false, code:"broken"|"newer", reason }
function parseRecord(text) {
  const broken = (reason) => ({ ok: false, code: "broken", reason });
  if (typeof text !== "string") return broken("文字列ではありません");
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return broken("JSON として読めません");
  }
  if (!isPlainObject(record) || record.app !== APP_ID) return broken("このアプリの記録ではありません");
  if (!Number.isInteger(record.schemaVersion) || record.schemaVersion < 1) {
    return broken("schemaVersion が正しくありません");
  }
  // 新しい版は中身の形が違うかもしれないので、形より先に版で止める。
  if (record.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, code: "newer", reason: MESSAGES.newer };
  }
  const wrong = checkSectionValues(record);
  return wrong ? broken(wrong) : { ok: true, record };
}

function summarize(record) {
  const ids = Object.keys(record.items);
  const items = ids.filter((id) => id.startsWith("q-")).length;
  const exams = record.exams !== null && typeof record.exams === "object" ? Object.keys(record.exams).length : 0;
  return {
    items,
    topics: Object.keys(record.topics).length,
    drills: ids.length - items,
    exams,
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : null,
  };
}

// app・schemaVersion・updatedAt のほかに中身が無い記録か。未知の項目があれば中身ありとみなす。
function isEmptyRecord(record) {
  return Object.keys(record).every((key) => {
    if (SECTIONS.includes(key)) return Object.keys(record[key]).length === 0;
    return ["app", "schemaVersion", "updatedAt"].includes(key);
  });
}

// 外から来た控えの文字列を調べる。trim() は先頭の BOM も取り除く。
function parseInput(text) {
  const normalized = typeof text === "string" ? text.trim() : text;
  const parsed = parseRecord(normalized);
  if (parsed.ok) return { ok: true, text: normalized, record: parsed.record };
  if (parsed.code === "newer") return { ok: false, code: "newer", message: "控えがこのアプリより新しい版で作られています。" };
  return { ok: false, code: "invalid-input", message: `控えとして使えません（${parsed.reason}）。` };
}

export function createStorage({ backend, now }) {
  const read = (name) => backend.getItem(KEYS[name]) ?? null;

  // 3つのキーを読む。保存領域を使えなければ null。
  function readAll() {
    try {
      return { record: read("record"), prev: read("prev"), unread: read("unread") };
    } catch {
      return null;
    }
  }

  // 今の値が expected と同じと確かめられた時だけ true。
  function holds(name, expected) {
    try {
      return read(name) === expected;
    } catch {
      return false;
    }
  }

  // 1回だけ書き、読み返して一致を確かめる。
  function writeChecked(name, text) {
    try {
      backend.setItem(KEYS[name], text);
    } catch {
      return false;
    }
    return holds(name, text);
  }

  // 退避先を操作前へ1回だけ戻す。戻ったと確かめられた時だけ true。
  function revert(name, text) {
    if (holds(name, text)) return true;
    try {
      if (text === null) backend.removeItem(KEYS[name]);
      else backend.setItem(KEYS[name], text);
    } catch {
      // 書けなくても元の値のままのことがあるので、下の読み返しで決める。
    }
    return holds(name, text);
  }

  // 本体の退避先。退避しない時（無い・空）は null。
  function backupTarget(body) {
    if (!body) return null;
    const parsed = parseRecord(body);
    if (!parsed.ok) return "unread";
    return isEmptyRecord(parsed.record) ? null : "prev";
  }

  // 退避→本体の順に書く。失敗したら、本体が操作前のままの時だけ退避先を戻す。
  function replaceBody(before, text, target) {
    const backedUp = target !== null && writeChecked(target, before.record);
    if ((target === null || backedUp) && writeChecked("record", text)) {
      return { ok: true, code: null, message: "", warning: null, summary: summarize(JSON.parse(text)) };
    }
    if (!holds("record", before.record)) {
      const where = backedUp
        ? `操作前の記録は「${LABELS[target]}」に残っています。`
        : "操作前の記録が要る時は、書き出した控えファイルから復元してください。";
      return failOperation("write-failed", `書き込みに失敗し、今の記録が操作前と違うか、読めません。${where}`);
    }
    if (target !== null && !revert(target, before[target])) {
      return failOperation(
        "write-failed",
        `書き込みに失敗しました。今の記録は操作前のままですが、「${LABELS[target]}」を元に戻せませんでした。`,
      );
    }
    return failOperation("write-failed", "書き込みに失敗しました。記録は操作前のままです。");
  }

  function load() {
    const before = readAll();
    if (!before) return fail("unavailable");
    if (before.record === null) return { ok: true, record: emptyRecord(null), isNew: true };
    const parsed = parseRecord(before.record);
    return parsed.ok ? { ok: true, record: parsed.record, isNew: false } : fail(parsed.code);
  }

  function update(change) {
    const before = readAll();
    if (!before) return fail("unavailable");
    const parsed = before.record === null ? { ok: true, record: emptyRecord(null) } : parseRecord(before.record);
    if (!parsed.ok) return fail(parsed.code);
    change(parsed.record);
    parsed.record.updatedAt = now().toISOString();
    const text = JSON.stringify(parsed.record);
    // 変更関数が形を壊した記録を書くと、次から読めなくなるので書かずに止める。
    const checked = parseRecord(text);
    if (!checked.ok) return fail("invalid-input", `記録の形が崩れるため保存しませんでした（${checked.reason}）。`);
    if (writeChecked("record", text)) return { ok: true, code: null, message: "" };
    return holds("record", before.record)
      ? fail("write-failed", "保存できませんでした。記録は前のままです。空き容量を確かめて開き直してください。")
      : fail("write-failed", "保存を確かめられませんでした。記録画面で今の記録を確かめてください。");
  }

  function inspect(text) {
    const input = parseInput(text);
    if (!input.ok) return { ...input, summary: null };
    return { ok: true, code: null, message: "", summary: summarize(input.record) };
  }

  function prevSummary() {
    const before = readAll();
    if (!before) return { exists: true, ok: false, code: "unavailable" };
    if (before.prev === null) return { exists: false };
    const parsed = parseRecord(before.prev);
    return parsed.ok
      ? { exists: true, ok: true, summary: summarize(parsed.record) }
      : { exists: true, ok: false, code: parsed.code };
  }

  function restore(text) {
    const before = readAll();
    if (!before) return failOperation("unavailable");
    const input = parseInput(text);
    if (!input.ok) return failOperation(input.code, input.message);
    const sameBody = before.record !== null
      && input.text.replace(/\r\n/g, "\n") === before.record.replace(/\r\n/g, "\n");
    if (sameBody) {
      return failOperation("invalid-input", "控えは今の記録と同じです。何も変えていません。");
    }
    return replaceBody(before, input.text, backupTarget(before.record));
  }

  function reset() {
    const before = readAll();
    if (!before) return failOperation("unavailable");
    const text = JSON.stringify(emptyRecord(now().toISOString()));
    return replaceBody(before, text, backupTarget(before.record));
  }

  function restorePrev() {
    const before = readAll();
    if (!before) return failOperation("unavailable");
    if (before.prev === null) return failOperation("invalid-input", "1つ前の記録がありません。");
    const prev = parseRecord(before.prev);
    if (!prev.ok) return failOperation(prev.code, `1つ前の記録を使えません（${prev.reason}）。何も変えていません。`);

    const target = backupTarget(before.record);
    // 読めない本体は、先に unread へ退避してから prev を書く（prev は残る）。
    if (target !== "prev") return replaceBody(before, before.prev, target);

    // 読める本体は、先に本体へ prev を書き、確かめてから prev へ旧本体を書く。
    const result = replaceBody(before, before.prev, null);
    if (result.ok && !writeChecked("prev", before.record)) {
      result.warning =
        "1つ前へ戻しましたが、操作前の記録を端末に残せませんでした。操作前の記録は、書き出した控えファイルにあります。";
    }
    return result;
  }

  return {
    load,
    update,
    // 保存領域を使えない時は、未保存（null）と取り違えないよう例外のまま上げる。
    exportText: () => read("record"),
    exportUnreadText: () => read("unread"),
    inspect,
    prevSummary,
    restore,
    reset,
    restorePrev,
  };
}
