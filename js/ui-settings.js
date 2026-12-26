// 記録画面（控え・確認付きの復元／初期化／1つ前へ戻す）と弱点レシピ画面。
// 記録の読み書きは ctx.storage だけを通す。文字は textContent と DOM API で出す。
import { buildRecipe } from "./study-engine.js";

const CAUTION = "アイコン削除・開くURLの変更・Safari データ消去の前、および週1回は控えを書き出してください。";
const SEEN = "書き出したファイル（か貼り付けたメモ）があるのを見てから進む（控えを見た）";
const ACTIONS = {
  restore: { title: "控えから復元", run: "この内容で復元する" },
  reset: { title: "記録の初期化", run: "初期化する" },
  prev: { title: "1つ前へ戻す", run: "1つ前へ戻す" },
};

export function registerSettings(router) {
  router.registerScreen("record", { title: "記録", menu: "record", render: renderRecord });
  router.registerScreen("recipe", { title: "弱点レシピ", menu: "record", render: renderRecipe });
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter(Boolean));
  return node;
}
// クリック処理の例外は知らせて止める。
const button = (notify, textContent, action, extra = "") => {
  const onclick = () => {
    try {
      action();
    } catch (error) {
      notify(`画面の操作に失敗しました：${error?.message}`, "error");
    }
  };
  return el("button", { type: "button", className: `button ${extra}`.trim(), textContent, onclick });
};
const para = (textContent, className = "") => el("p", { className, textContent });
// .notice は ui-core のお知らせ欄の class なので、画面内の注意文は .note にする。
const note = (textContent, kind) => para(textContent, `note note-${kind}`);
const section = (title, ...children) =>
  el("section", { className: "card" }, el("h2", { className: "section-title", textContent: title }), ...children);
const paint = (root, ...children) =>
  root.replaceChildren(el("div", { className: "settings" }, ...children.filter(Boolean)));

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d) => `${ymd(d)}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

function formatTime(iso) {
  if (typeof iso !== "string") return "不明";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "不明";
  return `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// 中身があるかは鍵の数だけで見る。
const count = (value) => (value && typeof value === "object" ? Object.keys(value).length : 0);

function isBlank(record) {
  return Object.entries(record ?? {}).every(([key, value]) => {
    if (key === "app" || key === "schemaVersion" || key === "updatedAt") return true;
    return (key === "topics" || key === "items" || key === "days") && count(value) === 0;
  });
}

function summarize(storage, text) {
  if (text === null) return null;
  try {
    const result = storage.inspect(text);
    return result.ok ? result.summary ?? null : null;
  } catch {
    return null;
  }
}

function describe(summary) {
  const n = (value) => (Number.isFinite(value) ? `${value}件` : "不明");
  const extra = [["ドリル", summary?.drills], ["模試", summary?.exams]]
    .filter(([, value]) => value > 0)
    .map(([label, value]) => `・${label} ${value}件`)
    .join("");
  return `解いた問題 ${n(summary?.items)}・読んだ単元 ${n(summary?.topics)}${extra}／更新 ${formatTime(summary?.updatedAt)}`;
}

// load() と exportText() の間で本体が変わっていないか。
function agrees(loaded, text, inspected) {
  if (text === null) return loaded.ok && loaded.isNew;
  if (loaded.ok) {
    return !loaded.isNew && inspected.ok && JSON.stringify(loaded.record) === JSON.stringify(JSON.parse(text));
  }
  // inspect は前後の空白と BOM を削るので、それがある本体は load の判定を使う。
  if (text !== text.trim()) return true;
  return !inspected.ok && (inspected.code === "newer") === (loaded.code === "newer");
}

// kind: none（未保存）/ empty（中身なし）/ content / unreadable（壊れ・新版）
// 読めない時と読み取りが食い違う時は { blocked: 理由 } を返し、操作させない。
function readState(storage) {
  const unavailable = (detail = "") => ({ blocked: `保存領域を読めないため、記録の操作を止めています。${detail}` });
  const unsure = { blocked: "記録の読み取りが食い違うか失敗したため、操作を止めています。下の「記録」を押して読み直してください。" };
  try {
    const loaded = storage.load();
    if (!loaded.ok && loaded.code === "unavailable") return unavailable(loaded.message);
    const text = storage.exportText();
    const unread = storage.exportUnreadText();
    const prev = storage.prevSummary();
    if (prev.code === "unavailable") return unavailable();
    const inspected = text === null ? null : storage.inspect(text);
    if (!agrees(loaded, text, inspected)) return unsure;
    const state = { text, unread, prev };
    if (!loaded.ok) return { ...state, kind: "unreadable", code: loaded.code };
    if (text === null) return { ...state, kind: "none" };
    return { ...state, kind: isBlank(loaded.record) ? "empty" : "content", summary: inspected.summary };
  } catch {
    return unsure;
  }
}

const reasonLabel = (code) => (code === "newer" ? "新しい版の記録" : "壊れているか別の記録");

function bodyLabel(state) {
  if (state.kind === "none") return "記録なし（未保存）";
  if (state.kind === "unreadable") return `読めない記録（${reasonLabel(state.code)}）／更新 不明`;
  return describe(state.summary);
}

function prevLabel(prev) {
  if (!prev.exists) return "なし";
  return prev.ok ? describe(prev.summary) : `あり・読めない（${reasonLabel(prev.code)}）／更新 不明`;
}

function unreadLabel(storage, unread) {
  if (unread === null) return "なし";
  const summary = summarize(storage, unread);
  return summary ? `あり・${describe(summary)}` : "あり（中身は読めません）／件数・更新 不明";
}

function rows(pairs) {
  return el("dl", { className: "summary" },
    ...pairs.flatMap(([label, value]) => [el("dt", { textContent: label }), el("dd", { textContent: value })]));
}

const stateRows = (storage, state) => [
  ["今の記録（本体）", bodyLabel(state)],
  ["1つ前の記録", prevLabel(state.prev)],
  ["読めない記録の退避", unreadLabel(storage, state.unread)],
];

function overwriteNote(action, { kind, text, prev, unread }) {
  // storage は空文字の本体を退避しない。
  if (text === "") {
    return "今の記録は空の壊れたデータのため退避せず、「読めない記録の退避」も「1つ前の記録」も上書きしません。";
  }
  if (kind === "unreadable") {
    return "今の読めない記録を「読めない記録の退避」へ移します。" +
      (unread !== null ? "今ある退避は上書きされて消えます。先に書き出してください。" : "");
  }
  if (kind !== "content") return "今の記録は空なので退避せず、「1つ前の記録」は書き換えません。";
  if (action === "prev") return "今の記録が新しい「1つ前の記録」になります（今の「1つ前」は本体へ移ります）。";
  return "「1つ前の記録」を今の記録で上書きします。" +
    (prev.exists ? `今ある「1つ前」${prev.ok ? "" : "（読めない状態）"}は消えます。` : "");
}

async function copyText(area, notify) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(area.value);
      notify("コピーしました。", "ok");
      return;
    }
  } catch {
    // 下の方法を試す
  }
  let copied = false;
  try {
    area.focus();
    area.setSelectionRange(0, area.value.length);
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  if (copied) notify("コピーしました。", "ok");
  else notify("自動でコピーできません。欄を長押しして「すべてを選択」→「コピー」してください。", "error");
}

function copyBox(text, notify) {
  const area = el("textarea", { className: "copy-text", readOnly: true, rows: 6, value: text });
  return [area, button(notify, "コピー", () => copyText(area, notify))];
}

function renderRecord(root, params, ctx) {
  const { storage, notify } = ctx;
  const urls = [];
  let alive = true;

  function exportControls(label, prefix, read) {
    const box = el("div", { className: "export-box" });
    const open = button(notify, label, () => {
      let text = null;
      try {
        text = read();
      } catch {
        // 下で知らせる
      }
      if (text === null) return notify("書き出せる記録を読めませんでした。", "error");
      const name = `${prefix}-${stamp(ctx.now())}.json`;
      const copy = copyBox(text, notify);
      let link = null;
      try {
        const href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        urls.push(href);
        link = el("a", { className: "button download-link", href, download: name, textContent: `ダウンロード：${name}` });
      } catch {
        notify("ダウンロード用のリンクを作れませんでした。下の全文をコピーして控えてください。", "error");
      }
      box.replaceChildren(...[link, ...copy].filter(Boolean));
    });
    return el("div", { className: "export" }, open, box);
  }

  function showBlocked(message) {
    notify(message, "error");
    paint(root, note(CAUTION, "warn"), note(message, "error"));
  }

  function showMain() {
    const state = readState(storage);
    if (state.blocked) return showBlocked(state.blocked);
    const caution = note(CAUTION, "warn");
    const blank = state.kind === "none" || state.kind === "empty";
    const reason = para("", "error-text");

    function checkInput(raw) {
      const text = String(raw).trim();
      let result;
      try {
        result = text ? storage.inspect(text) : { ok: false, message: "内容が空です。" };
      } catch (error) {
        result = { ok: false, message: `中身を調べられませんでした（${error?.message}）。` };
      }
      if (result.ok) return showConfirm("restore", text);
      reason.textContent = `この控えは使えません（何も書いていません）：${result.message || result.code}`;
      notify(reason.textContent, "error");
    }

    const fileInput = el("input", { type: "file", className: "file-input" });
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const raw = await file.text();
        fileInput.value = "";
        if (alive && fileInput.isConnected) checkInput(raw);
      } catch {
        notify("ファイルを読めませんでした。中身をコピーして下の欄に貼ってください。", "error");
      }
    };
    const paste = el("textarea", { className: "paste-text", rows: 4, placeholder: "控えの全文をここに貼り付け" });
    const prevButton = button(notify, "1つ前へ戻す", () => showConfirm("prev"));
    prevButton.disabled = !(state.prev.exists && state.prev.ok);

    paint(root,
      caution,
      state.kind === "unreadable" &&
        note("本体の記録が読めません。先に書き出してから、「1つ前へ戻す」か「控えから復元」を使ってください。", "error"),
      blank && (state.prev.exists || state.unread !== null) &&
        note("本体の記録が空ですが、「1つ前の記録」か「読めない記録の退避」が残っています。", "error"),
      section("今の記録", rows([["今の記録（本体）", bodyLabel(state)]])),
      section("控えを書き出す",
        state.text === null
          ? para("まだ保存した記録はありません。", "muted")
          : exportControls("控えを書き出す", "eisei1", () => storage.exportText()),
        state.unread !== null &&
          exportControls("読めない記録の退避を書き出す", "eisei1-unread", () => storage.exportUnreadText())),
      section("控えから復元",
        el("label", { className: "file-field" }, el("span", { textContent: "控えファイルを選ぶ" }), fileInput),
        paste,
        button(notify, "貼り付けた内容を調べる", () => checkInput(paste.value)),
        reason),
      section("1つ前へ戻す", rows([["1つ前の記録", prevLabel(state.prev)]]), prevButton),
      section("初期化", button(notify, "記録を初期化する", () => showConfirm("reset"), "button-danger")),
      section("弱点レシピ",
        para("間違えた問題・迷った問題から、AI に応用問題を頼む文章を作ります。", "muted"),
        button(notify, "弱点レシピを作る", () => ctx.go("recipe"))),
    );
  }

  function showConfirm(action, input, message) {
    const state = readState(storage);
    if (state.blocked) return showBlocked(`何も書かずに止めました。${state.blocked}`);
    const stop = (text) => {
      notify(text, "error");
      showMain();
    };
    let writing = "空の記録（解いた問題 0件・読んだ単元 0件）";
    if (action !== "reset") {
      let summary = null;
      if (action === "restore") summary = summarize(storage, input);
      else if (state.prev.exists && state.prev.ok) summary = state.prev.summary;
      if (!summary) return stop("書き込む内容がないか読めないため、何も書かずに止めました。");
      writing = describe(summary);
    }

    const needsBackup = state.kind === "content" || state.kind === "unreadable";
    const run = button(notify, ACTIONS[action].run, execute, "button-danger");
    const cancel = button(notify, "やめる", showMain);
    let check = null;
    if (needsBackup) {
      run.disabled = true;
      check = el("input", { type: "checkbox", onchange: () => { run.disabled = !check.checked; } });
    }

    function execute() {
      if (run.disabled || (check && !check.checked)) return;
      run.disabled = true;
      cancel.disabled = true;
      const latest = readState(storage);
      if (latest.blocked) return showBlocked(`何も書かずに止めました。${latest.blocked}`);
      if (latest.text !== state.text || latest.unread !== state.unread ||
          JSON.stringify(latest.prev) !== JSON.stringify(state.prev)) {
        const changed = "確認画面を出した後に記録が変わったため、何も書かずに止めました。もう一度確かめてください。";
        notify(changed, "error");
        return showConfirm(action, input, changed);
      }
      let result;
      try {
        if (action === "restore") result = storage.restore(input);
        else if (action === "reset") result = storage.reset();
        else result = storage.restorePrev();
      } catch (error) {
        result = { ok: false, code: "write-failed", message: `途中でエラーが起きました（${error?.message}）。` };
      }
      showResult(action, result);
    }

    paint(root,
      message && note(message, "error"),
      section(`${ACTIONS[action].title}の確認`,
        rows([...stateRows(storage, state), ["書き込む内容", writing]]),
        note(overwriteNote(action, state), "warn"),
        needsBackup && exportControls("今の記録の控えを書き出す", "eisei1", () => state.text),
        state.kind === "unreadable" && state.unread !== null &&
          exportControls("読めない記録の退避を書き出す", "eisei1-unread", () => state.unread),
        check && el("label", { className: "check-row" }, check, el("span", { textContent: SEEN })),
        el("div", { className: "actions" }, run, cancel)),
    );
  }

  function showResult(action, result) {
    const { title } = ACTIONS[action];
    let done = `${title}が完了しました。`;
    if (result.code === "write-failed") {
      done = `${title}の保存を確かめられませんでした（記録画面で今の記録を確認してください）。${result.message}`;
    } else if (!result.ok) {
      done = `${title}は完了していません：${result.message || result.code || "理由不明"}`;
    }
    const warning = result.warning;
    notify(done, result.ok ? "ok" : "error");
    if (warning) notify(warning, "error");
    const state = readState(storage);
    if (state.blocked) notify(`${done}${state.blocked}`, "error");
    paint(root,
      note(done, result.ok ? "ok" : "error"),
      warning && note(warning, "error"),
      section("読み直した記録",
        state.blocked
          ? note(state.blocked, "error")
          : rows(stateRows(storage, state))),
      button(notify, "記録画面に戻る", showMain),
    );
  }

  showMain();
  return () => {
    alive = false;
    for (const url of urls) URL.revokeObjectURL(url);
  };
}

function renderRecipe(root, params, ctx) {
  const { storage, data, now, notify } = ctx;
  const back = button(notify, "記録画面に戻る", () => ctx.go("record"));
  const stop = (text, kind) => paint(root, note(text, kind), back);

  const loaded = storage.load();
  if (!loaded.ok) {
    notify("記録が読めないため、弱点レシピを作れません。", "error");
    return stop("記録が読めないため、弱点レシピを作れません。記録画面で確かめてください。", "error");
  }
  let text;
  try {
    text = buildRecipe(loaded.record, data, now());
  } catch (error) {
    notify("弱点レシピを作れませんでした。", "error");
    return stop(`弱点レシピを作れませんでした（${error?.message}）。`, "error");
  }
  if (text === "まだありません") return stop(text, "info");
  paint(root,
    section("AI に頼む文章", para("全文をコピーして AI に貼り付けてください。", "muted"), ...copyBox(text, notify)),
    back,
  );
}
