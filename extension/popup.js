import { SINGLE_TOPIC, STAGE_LABELS, fmtDate } from "./common.js";
import { el, send } from "./ui.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let windowId = params.has("windowId") ? Number(params.get("windowId")) : undefined;
if (!Number.isInteger(windowId)) windowId = undefined;
const inWindow = () => windowId === undefined ? {} : { windowId };
let currentResult;
let flushTopic;
let leaveTopic;
let busy = false;

function showError(error) {
  $("popup-error")?.remove();
  const message = el("p", { id: "popup-error", className: "error", role: "alert" }, error.message);
  $("app").append(message);
}

// A single guard prevents double submissions and keeps failures in the popup.
async function perform(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (error) { showError(error); }
  finally { busy = false; }
}

$("open-library").addEventListener("click", (event) => {
  event.preventDefault();
  perform(async () => {
    await flushTopic?.();
    await send("openLibrary", inWindow());
    window.close();
  });
});

function setView(body, actions) {
  // Topic listeners belong only to the currently mounted editor.
  leaveTopic?.();
  leaveTopic = null;
  flushTopic = null;
  $("app").replaceChildren(
    el("div", { className: "view-body" }, ...body),
    el("div", { className: "view-actions" }, ...actions)
  );
  $("app").setAttribute("aria-busy", "false");
}

function chooseTabsButton() {
  return el("button", {
    id: "choose-tabs",
    onclick: () => perform(async () => { await flushTopic?.(); await renderPicker(); })
  }, "Choose tabs to save…");
}

function site(url) {
  try { return new URL(url).hostname; } catch { return ""; }
}

function articleCard(article, { existing = false } = {}) {
  const read = article.status === "read";
  return el("section", { className: "article-card", ariaLabel: "Current page" },
    el("h1", { className: "page-title" }, article.title),
    el("p", { className: "page-site" }, site(article.url)),
    el("p", { id: "read-marker", className: "read-marker " + (read ? "is-read" : "is-unread") },
      read ? `✓ Already read${article.readAt ? " on " + fmtDate(article.readAt) : ""}` : "○ Not read yet"),
    existing && el("dl", { className: "details" },
      el("div", {}, el("dt", {}, "Stage"), el("dd", { id: "existing-stage" }, STAGE_LABELS[article.status])),
      el("div", {}, el("dt", {}, "Topics"), el("dd", { id: "existing-topics" }, article.topics.join(", ") || "None")),
      el("div", {}, el("dt", {}, "Notes"), el("dd", { id: "existing-notes" }, article.notes || "No notes"))
    )
  );
}

function renderMain(result, { focus = false } = {}) {
  const { status, article } = result;
  if (result.topics) $("topic-names").replaceChildren(...result.topics.map((value) => el("option", { value })));
  const actions = [chooseTabsButton()];
  if (status === "unsaveable") {
    setView([
      el("p", { className: "eyebrow" }, "Current page"),
      el("h1", { className: "status muted", role: "status" }, "This page can’t be saved"),
      el("p", { className: "plain" }, "Chrome pages, new tabs, and extension pages can’t be added to your library. Open a website to save it.")
    ], actions);
  } else if (status === "existing") {
    setView([
      el("p", { className: "status muted", role: "status" }, "Already in your library"),
      articleCard(article, { existing: true }),
      el("p", { className: "plain" }, "Your saved details are unchanged.")
    ], actions);
  } else if (status === "removed") {
    setView([
      el("p", { className: "status muted", role: "status" }, "Removed from library"),
      el("h1", { className: "page-title" }, article.title),
      el("p", { className: "plain" }, "This save was undone. Your tab is still open.")
    ], actions);
  } else if (status === "error") {
    setView([
      el("h1", { className: "status muted", role: "status" }, "Could not save this page"),
      el("p", { className: "plain" }, result.message)
    ], actions);
  } else {
    const topicInput = el("input", {
      id: "topic-input", value: article.topics[0] || SINGLE_TOPIC,
      list: "topic-names", autocomplete: "off", ariaDescribedBy: "topic-hint"
    });
    const removeButton = el("button", {
      id: "remove-btn", className: "danger",
      onclick: () => perform(async () => {
        await flushTopic?.();
        await send("remove", { keys: [article.key] });
        currentResult = { ...result, status: "removed" };
        renderMain(currentResult, { focus: true });
      })
    }, "Remove");
    setView([
      el("p", { className: "status", role: "status" }, `Saved to ${STAGE_LABELS[article.status]}`),
      articleCard(article),
      el("div", { className: "field" },
        el("label", { htmlFor: "topic-input" }, "Topic"), topicInput,
        el("p", { id: "topic-hint", className: "hint" }, "Choose an existing topic or type a new one.")),
      el("p", { className: "plain" }, "Only this page saved. Tab kept open.")
    ], [el("div", { className: "main-actions" }, removeButton, ...actions)]);
    connectTopicEditor(topicInput, article);
  }
  if (focus) $("choose-tabs").focus();
}

function connectTopicEditor(input, article) {
  let saved = input.value;
  let pending = Promise.resolve();
  let timer;
  const commit = () => {
    clearTimeout(timer);
    const next = input.value.trim();
    if (!next || next === saved) return pending;
    const from = saved;
    saved = next;
    // Deliver immediately, including during pagehide. Background serializes edits.
    const request = send("setTopic", { key: article.key, from, to: next });
    pending = request.then(() => {
      article.topics = article.topics.map((topic) => topic === from ? next : topic);
    }).catch((error) => { saved = from; throw error; });
    return pending;
  };
  const save = () => { commit().catch(showError); };
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(save, 300); });
  input.addEventListener("change", save);
  input.addEventListener("blur", () => {
    if (!input.value.trim()) input.value = saved;
    save();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); input.blur(); }
    if (event.key === "Escape") { event.preventDefault(); input.value = saved; input.blur(); }
  });
  addEventListener("pagehide", save);
  flushTopic = commit;
  leaveTopic = () => { clearTimeout(timer); removeEventListener("pagehide", save); };
}

async function renderPicker() {
  const tabs = await send("listWindowTabs", inWindow());
  const checks = [];
  const selectAll = el("input", { id: "select-all", type: "checkbox" });
  const count = el("span", { className: "selection-count", role: "status" }, "0 selected");
  const saveButton = el("button", { id: "save-selected", className: "primary", disabled: true }, "Save 0");
  const closeButton = el("button", { id: "save-close-selected", disabled: true }, "Save 0 and close tabs");
  let submitting = false;
  const sync = () => {
    const n = checks.filter((check) => check.checked).length;
    count.textContent = `${n} selected`;
    saveButton.textContent = `Save ${n}`;
    closeButton.textContent = `Save ${n} and close tabs`;
    saveButton.disabled = closeButton.disabled = submitting || n === 0;
    selectAll.checked = checks.length > 0 && n === checks.length;
    selectAll.indeterminate = n > 0 && n < checks.length;
  };
  selectAll.addEventListener("change", () => {
    for (const check of checks) check.checked = selectAll.checked;
    sync();
  });
  const submit = (close) => perform(async () => {
    const tabIds = checks.filter((check) => check.checked).map((check) => Number(check.value));
    if (!tabIds.length) return;
    submitting = true;
    sync();
    try {
      await send("saveSelectedTabs", { tabIds, close, ...inWindow() });
      window.close();
    } finally { submitting = false; sync(); }
  });
  saveButton.addEventListener("click", () => submit(false));
  closeButton.addEventListener("click", () => submit(true));
  const list = tabs.length ? el("div", { className: "tab-list" }, tabs.map((tab) => {
    const check = el("input", { className: "tab-check", type: "checkbox", value: String(tab.id), onchange: sync });
    checks.push(check);
    return el("label", { className: "tab-item", title: tab.url }, check,
      el("span", { className: "tab-meta" },
        el("span", { className: "tab-title" }, tab.title),
        el("span", { className: "tab-site" }, site(tab.url)),
        tab.saved && el("span", { className: "tab-saved" + (tab.stage === "read" ? " is-read" : "") },
          tab.stage === "read" ? "✓ Already read" : `Already saved · Not read (${STAGE_LABELS[tab.stage]})`)));
  })) : el("p", { className: "plain" }, "No saveable, unpinned tabs in this window.");
  setView([
    el("div", { className: "picker-head" }, el("h1", { id: "picker-title", tabIndex: -1 }, "Choose tabs to save"),
      el("button", { id: "picker-back", onclick: () => renderMain(currentResult, { focus: true }) }, "Back")),
    el("p", { className: "hint" }, "Only checked tabs will be saved or closed. Pinned tabs aren’t listed."),
    tabs.length > 0 && el("div", { className: "picker-controls" }, el("label", { className: "check" }, selectAll, "Select all"), count),
    list
  ], [el("div", { className: "picker-actions" },
    saveButton, el("p", { className: "hint" }, "Keeps your tabs open.")), closeButton]);
  $("picker-title").focus();
  sync();
}

try {
  const { result, error } = await window.popupSaveRequest;
  if (error) throw new Error(error);
  currentResult = result;
  windowId ??= result.windowId;
  renderMain(result);
} catch (error) {
  currentResult = { status: "error", message: error.message };
  renderMain(currentResult);
}
