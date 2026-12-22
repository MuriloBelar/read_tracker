// Small helpers shared by the library and the reading view.
import { STAGES, STAGE_LABELS } from "./common.js";

export async function send(type, payload = {}) {
  const { result, error } = await chrome.runtime.sendMessage({ type, ...payload });
  if (error) throw new Error(error);
  return result;
}

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== "list") node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export function stageButtons(article, onPick) {
  return el("div", { className: "stages", role: "group", ariaLabel: "Stage" }, STAGES.map((s) =>
    el("button", {
      className: "stage" + (article.status === s ? " on" : ""), ariaPressed: String(article.status === s),
      title: `${STAGE_LABELS[s]} (${s === "skipped" ? "X" : STAGE_LABELS[s][0]})`, onclick: () => onPick(s)
    }, STAGE_LABELS[s])));
}

// Saves while typing (debounced) and immediately on blur or when the page goes away.
export function notesBox(article, onDone) {
  let timer, saved = article.notes;
  const box = el("textarea", { className: "notes-edit", value: article.notes, placeholder: "Notes…", ariaLabel: "Notes" });
  const fit = () => { box.style.height = "auto"; box.style.height = box.scrollHeight + 2 + "px"; };
  const flush = () => {
    clearTimeout(timer);
    if (box.value === saved) return;
    saved = article.notes = box.value;
    return send("setNotes", { key: article.key, notes: saved });
  };
  box.addEventListener("input", () => { fit(); clearTimeout(timer); timer = setTimeout(flush, 600); });
  box.addEventListener("focus", () => addEventListener("pagehide", flush));
  box.addEventListener("blur", async () => {
    removeEventListener("pagehide", flush);
    await flush();
    onDone?.();
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Escape") box.blur(); });
  requestAnimationFrame(fit);
  return box;
}

let toastTimer;
export function toast(text, action, { label = "Undo (Z)", isUndo = true } = {}) {
  const node = document.getElementById("toast");
  clearTimeout(toastTimer);
  const hide = () => { node.hidden = true; undoLast = null; };
  const run = action ? async () => { hide(); await action(); } : null;
  undoLast = isUndo ? run : null;
  node.replaceChildren(el("span", {}, text), ...(run ? [el("button", { onclick: run }, label)] : []));
  node.hidden = false;
  toastTimer = setTimeout(hide, 7000);
}
export let undoLast = null;

export const STAGE_KEYS = { i: "inbox", l: "later", r: "read", x: "skipped" };

export function isTyping(e) {
  return e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
}
