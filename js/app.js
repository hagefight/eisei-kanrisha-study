// アプリの入口配線。localStorage / fetch / Date / Math.random の直接呼び出しはこのファイルだけ。
import { createStorage } from "./storage.js";
import { loadData } from "./study-engine.js";
import { createRouter, registerCore } from "./ui-core.js";
import { registerSettings } from "./ui-settings.js";
import { registerExtras } from "./ui-extras.js";
import { registerExam } from "./ui-exam.js";
import { registerTools } from "./ui-tools.js";
import { registerEndless } from "./ui-endless.js";
import { createHelp } from "./ui-help.js";

function getLocalStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

async function readJson(relPath) {
  const response = await fetch(`./data/${relPath}`, { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

async function readText(relPath) {
  const response = await fetch(`./data/${relPath}`, { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.text();
}

function showBootFailure(root, titleText, detailText, hintText) {
  const box = document.createElement("div");
  box.className = "boot-error";
  const h1 = document.createElement("h1");
  h1.textContent = titleText;
  const p1 = document.createElement("p");
  p1.textContent = detailText;
  const p2 = document.createElement("p");
  p2.textContent = hintText;
  box.append(h1, p1, p2);
  root.replaceChildren(box);
}

async function boot() {
  const root = document.getElementById("app");
  if (!root) return;

  const now = () => new Date();
  const random = () => Math.random();
  const storage = createStorage({ backend: getLocalStorage(), now });

  const loaded = await loadData(readJson);
  if (!loaded.ok) {
    const fileLabel = loaded.file ? `（${loaded.file}）` : "";
    showBootFailure(
      root,
      "教材を読み込めませんでした",
      `${loaded.message}${fileLabel}`,
      "電波や通信状態を確かめて開き直してください。直らない時は、この画面の内容をアプリを共有してくれた人へ伝えてください。学習記録には触れていません。"
    );
    return;
  }

  const ctx = { storage, data: loaded, now, random, readText };
  const help = createHelp({ ctx });
  const router = createRouter({ root, ctx, help });
  registerCore(router);
  registerSettings(router);
  registerExtras(router);
  registerExam(router);
  registerTools(router);
  registerEndless(router);
  router.start();
}

boot().catch((error) => {
  const root = document.getElementById("app");
  if (!root) return;
  showBootFailure(
    root,
    "アプリを起動できませんでした",
    error?.message || String(error),
    "電波や通信状態を確かめて開き直してください。直らない時は、アプリを共有してくれた人へ伝えてください。"
  );
});
