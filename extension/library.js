import {
  OPEN_CONFIRM_THRESHOLD, STAGES, STAGE_LABELS, fmtDate, fmtDuration, loadDb, openUrl, paramsToView, toCsv, viewToParams
} from "./common.js";
import { STAGE_KEYS, el, isTyping, notesBox, send, stageButtons, toast, undoLast } from "./ui.js";

const $ = (id) => document.getElementById(id);
const PAGE = 200;

let db;
const pendingRenames = new Map();
let visible = [];      // articles currently listed, in order
let limit = PAGE;
let selected = null;   // key of the highlighted article
let editing = null;    // key of the article whose notes are open
let bulkTarget = "read";
const view = { stage: "later", topic: null, search: "", site: "", withNotes: false, sort: "added" };

const siteOf = (a) => new URL(a.url).hostname.replace(/^www\./, "");

// ---------- filtering ----------
function matches(a, { ignoreStage = false } = {}) {
  if (!ignoreStage && view.stage !== "all" && a.status !== view.stage) return false;
  if (view.topic && !a.topics.includes(view.topic)) return false;
  if (view.site && siteOf(a) !== view.site) return false;
  if (view.withNotes && !a.notes) return false;
  if (!view.search) return true;
  const text = [a.title, a.url, a.notes, a.summary, ...a.topics].join("\n").toLowerCase();
  return view.search.toLowerCase().split(/\s+/).every((w) => text.includes(w));
}

const SORTS = {
  "added": (a, b) => b.addedAt - a.addedAt,
  "added-asc": (a, b) => a.addedAt - b.addedAt,
  "read": (a, b) => (b.readAt || 0) - (a.readAt || 0) || b.addedAt - a.addedAt,
  "time": (a, b) => b.dwellSec - a.dwellSec,
  "title": (a, b) => a.title.localeCompare(b.title)
};

function syncUrl() {
  const q = viewToParams(view, selected).toString();
  const next = "library.html" + (q ? "?" + q : "");
  const cur = location.pathname.split("/").pop() + location.search;
  if (next !== cur) history.replaceState(null, "", next);
}

// ---------- rendering ----------
function render() {
  const all = Object.values(db.articles);
  if (view.topic && !Object.hasOwn(db.topics, view.topic)) {
    const renamed = pendingRenames.get(view.topic);
    view.topic = renamed && Object.hasOwn(db.topics, renamed) ? renamed : null;
  }
  renderSites(all);
  visible = all.filter((a) => matches(a)).sort(SORTS[view.sort]);
  if (!visible.some((a) => a.key === selected)) selected = null;
  if (selected) {
    const idx = visible.findIndex((a) => a.key === selected);
    if (idx >= limit) limit = Math.ceil((idx + 1) / PAGE) * PAGE;
  }
  renderSidebar(all);
  renderHeading(all);
  $("list").replaceChildren(
    ...visible.slice(0, limit).map(row),
    ...(visible.length > limit ? [el("button", { className: "more", onclick: () => { limit += PAGE; render(); } }, `Show more (${visible.length - limit} left)`)] : []),
    ...(visible.length ? [] : [emptyState(all)])
  );
  syncUrl();
}

function emptyState(all) {
  if ((view.search || view.site || view.withNotes) && view.stage !== "all") {
    const other = all.filter((a) => matches(a, { ignoreStage: true }));
    if (other.length) {
      const n = other.length;
      return el("div", { className: "empty" },
        el("p", {}, `Nothing in ${STAGE_LABELS[view.stage]} — ${n} ${n === 1 ? "match" : "matches"} in other stages.`),
        el("button", { onclick: () => go({ stage: "all" }) }, n === 1 ? "Show match" : `Show all ${n}`));
    }
  }
  return el("p", { className: "empty" }, emptyText(all));
}

function emptyText(all) {
  if (view.search || view.site || view.withNotes) return "Nothing matches these filters.";
  if (!all.length || (view.stage === "inbox" && !view.topic)) return "Your inbox is empty. Open a page and click the Study Tracker icon to save it.";
  return "Nothing here.";
}

function navItem(label, count, active, onclick) {
  return el("button", { className: "nav" + (active ? " on" : ""), ariaCurrent: active ? "true" : undefined, title: label, onclick },
    el("span", { className: "label" }, label), el("span", { className: "count" }, String(count)));
}

function go(change) {
  Object.assign(view, change);
  limit = PAGE;
  render();
  scrollTo(0, 0);
}

function renderSidebar(all) {
  const inTopic = all.filter((a) => !view.topic || a.topics.includes(view.topic));
  $("stages").replaceChildren(
    ...STAGES.map((s) => navItem(STAGE_LABELS[s], inTopic.filter((a) => a.status === s).length, view.stage === s, () => go({ stage: s }))),
    navItem("All", inTopic.length, view.stage === "all", () => go({ stage: "all" })));

  const counts = {};
  for (const a of all) for (const t of a.topics) counts[t] = (counts[t] || 0) + 1;
  const names = Object.keys(db.topics).sort((a, b) => db.topics[b].createdAt - db.topics[a].createdAt || a.localeCompare(b));
  $("topics").replaceChildren(
    navItem("All topics", all.length, !view.topic, () => go({ topic: null })),
    ...names.map((t) => navItem(t, counts[t] || 0, view.topic === t, () => go({ topic: t, stage: "all" }))));
  $("topic-names").replaceChildren(...names.map((t) => el("option", { value: t })));
}

function renderSites(all) {
  const counts = {};
  for (const a of all) counts[siteOf(a)] = (counts[siteOf(a)] || 0) + 1;
  if (!counts[view.site]) view.site = "";
  $("site").replaceChildren(el("option", { value: "" }, "All sites"),
    ...Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([s, n]) => el("option", { value: s }, `${s} (${n})`)));
  $("site").value = view.site;
}

function confirmDialog({ title, body, okLabel, onConfirm }) {
  const dlg = $("confirm");
  $("confirm-title").textContent = title;
  $("confirm-body").textContent = body;
  $("confirm-ok").textContent = okLabel;
  dlg.returnValue = "";
  dlg.addEventListener("close", () => { if (dlg.returnValue === "ok") onConfirm(); }, { once: true });
  dlg.showModal();
}

function openList(list) {
  const run = () => send("open", { keys: list.map((a) => a.key), newWindow: true });
  if (list.length <= OPEN_CONFIRM_THRESHOLD) { run(); return; }
  confirmDialog({
    title: `Open ${list.length} tabs?`,
    body: `This will open ${list.length} articles in a new window.`,
    okLabel: `Open ${list.length} tabs`,
    onConfirm: run
  });
}

function bulkDeleteControl() {
  if (!visible.length) return null;
  const n = visible.length;
  return el("button", {
    id: "bulk-delete",
    onclick: () => {
      const keys = visible.map((a) => a.key);
      const count = keys.length;
      if (!count) return;
      const wholeLibrary = view.stage === "all" && !view.topic && !view.search && !view.site && !view.withNotes;
      const noun = count === 1 ? "article" : "articles";
      confirmDialog({
        title: wholeLibrary ? `Delete all ${count} ${noun} in your library?` : `Delete ${count} ${noun}?`,
        body: wholeLibrary
          ? `This will delete your entire library (${count} ${noun}). You can undo this right afterward.`
          : `This will delete ${count} ${noun} matching the current view. You can undo this right afterward.`,
        okLabel: wholeLibrary ? `Delete all ${count}` : `Delete ${count}`,
        onConfirm: async () => {
          const articles = await send("remove", { keys });
          await reload();
          toast(`Deleted ${articles.length}`, () => edit("restore", { articles }));
        }
      });
    }
  }, `Delete ${n}`);
}

function bulkMoveControl() {
  if (!visible.length) return null;
  const candidates = STAGES.filter((s) => visible.some((a) => a.status !== s));
  if (!candidates.length) return null;
  if (!candidates.includes(bulkTarget)) bulkTarget = candidates.includes("read") ? "read" : candidates[0];
  const countFor = (s) => visible.filter((a) => a.status !== s).length;
  const btn = el("button", {
    id: "bulk-move",
    onclick: async () => {
      const stage = sel.value;
      const toMove = visible.filter((a) => a.status !== stage);
      if (!toMove.length) return;
      const articles = await send("setStage", { keys: toMove.map((a) => a.key), stage });
      await reload();
      toast(`Moved ${toMove.length} to ${STAGE_LABELS[stage]}`, () => edit("restoreStage", { articles }));
    }
  }, `Move ${countFor(bulkTarget)} to ${STAGE_LABELS[bulkTarget]}`);
  const sel = el("select", {
    id: "bulk-stage",
    ariaLabel: "Target stage for bulk move",
    onchange: () => {
      bulkTarget = sel.value;
      btn.textContent = `Move ${countFor(bulkTarget)} to ${STAGE_LABELS[bulkTarget]}`;
    }
  }, ...candidates.map((s) => el("option", { value: s }, STAGE_LABELS[s])));
  sel.value = bulkTarget;
  return el("div", { className: "bulk-move" }, sel, btn);
}

function renderHeading(all) {
  const stage = view.stage === "all" ? "All articles" : STAGE_LABELS[view.stage];
  const bulk = bulkMoveControl();
  const del = bulkDeleteControl();
  if (!view.topic) {
    $("heading").replaceChildren(el("h1", {}, stage), (bulk || del) && el("div", { className: "buttons" }, bulk, del));
    return;
  }
  const topic = view.topic;
  const items = all.filter((a) => a.topics.includes(topic));
  const readCount = items.filter((a) => a.status === "read").length;
  const unread = items.filter((a) => a.status === "inbox" || a.status === "later");
  const name = el("input", {
    className: "topic-name", value: topic, ariaLabel: "Topic name", title: "Click to rename",
    onkeydown: (e) => { if (e.key === "Enter") name.blur(); if (e.key === "Escape") { name.value = topic; name.blur(); } },
    onblur: async () => {
      const to = name.value.trim();
      if (!to || to === topic) { name.value = topic; return; }
      // Storage may refresh the view before the rename request returns.
      pendingRenames.set(topic, to);
      try {
        await send("renameTopic", { from: topic, to });
        await reload();
        if (view.topic === topic) { view.topic = to; syncUrl(); }
      } finally {
        pendingRenames.delete(topic);
      }
    }
  });
  const deleteCol = el("button", {
    id: "delete-collection",
    onclick: async () => {
      const prev = await send("deleteTopic", { topic });
      view.topic = null;
      await reload();
      if (prev) toast(`Deleted "${topic}"`, () => edit("restoreTopic", prev));
    }
  }, "Delete collection");
  $("heading").replaceChildren(
    name,
    el("span", { className: "progress" }, `${readCount} of ${items.length} read`),
    el("div", { className: "buttons" },
      items.length > 0 && el("button", { onclick: () => openList(items) }, `Open all ${items.length}`),
      unread.length > 0 && unread.length < items.length && el("button", { onclick: () => openList(unread) }, `Open ${unread.length} unread`),
      bulk,
      del,
      deleteCol));
}

function row(a) {
  const openIt = (e) => { e.preventDefault(); openArticle(a, !(e.metaKey || e.ctrlKey || e.button === 1)); };
  const meta = [siteOf(a), "Added " + fmtDate(a.addedAt)];
  if (a.readAt) meta.push((a.autoRead ? "Auto-read " : "Read ") + fmtDate(a.readAt));
  if (a.dwellSec >= 1) meta.push(fmtDuration(a.dwellSec) + " reading");
  return el("article", { className: "row" + (a.key === selected ? " selected" : ""), "data-key": a.key, onclick: () => select(a.key) },
    el("div", { className: "top" },
      el("a", { className: "title", href: openUrl(a), onclick: openIt, onauxclick: (e) => { if (e.button === 1) openIt(e); } }, a.title),
      stageButtons(a, (s) => move(a, s))),
    el("div", { className: "meta" }, meta.join(" · ")),
    a.summary && el("p", { className: "summary", title: a.summary }, a.summary),
    a.key === editing
      ? notesBox(a, () => { if (editing === a.key) editing = null; reload(); })
      : a.notes && el("p", { className: "notes", title: "Click to edit", onclick: () => editNotes(a.key) }, a.notes),
    el("div", { className: "actions" },
      a.topics.map((t) => el("span", { className: "chip" },
        el("button", { className: "chip-name", onclick: () => go({ topic: t, stage: "all" }) }, t),
        el("button", { className: "chip-x", ariaLabel: `Remove from ${t}`, title: "Remove from topic", onclick: () => edit("removeTopic", { key: a.key, topic: t }) }, "×"))),
      topicInput(a),
      el("span", { className: "spacer" }),
      !a.notes && a.key !== editing && el("button", { className: "link", onclick: () => editNotes(a.key) }, "Add note"),
      el("a", { className: "link", href: readerUrl(a) }, "Reading view"),
      el("button", { className: "link", onclick: () => remove(a) }, "Delete")));
}

function topicInput(a) {
  const input = el("input", {
    className: "add-topic", placeholder: "+ topic", list: "topic-names", ariaLabel: "Add topic",
    onkeydown: (e) => { if (e.key === "Enter" || e.key === "Escape") { if (e.key === "Escape") input.value = ""; input.blur(); } },
    onblur: () => { if (input.value.trim()) edit("addTopic", { key: a.key, topic: input.value }); }
  });
  return input;
}

// ---------- actions ----------
const readerUrl = (a) => "reader.html?key=" + encodeURIComponent(a.key);
const openArticle = (a, active = true) => send("open", { keys: [a.key], active });

// Redrawing replaces every element, so wait while a field is being edited or a mouse button is
// down; otherwise the click that leaves a field would land on a button that no longer exists.
let pointerDown = false, redrawPending = false;
function redraw() {
  redrawPending = pointerDown || !!document.activeElement?.matches("#list input, #list textarea, #heading input, #new-collection-form input");
  if (!redrawPending) render();
}
const settle = () => setTimeout(() => { if (redrawPending) redraw(); });
addEventListener("pointerdown", () => { pointerDown = true; }, true);
for (const type of ["pointerup", "pointercancel", "dragend", "blur"]) {
  addEventListener(type, () => { pointerDown = false; settle(); });
}
addEventListener("focusout", settle);

async function reload() {
  db = await loadDb();
  redraw();
}

async function edit(type, payload) {
  await send(type, payload);
  await reload();
}

// Keep the keyboard position when the current article leaves the list.
function selectNeighbour(key) {
  const i = visible.findIndex((a) => a.key === key);
  if (key === selected) selected = (visible[i + 1] || visible[i - 1])?.key || null;
}

async function move(a, stage) {
  if (a.status === stage) return;
  if (view.stage !== "all") selectNeighbour(a.key);
  const articles = await send("setStage", { keys: [a.key], stage });
  await reload();
  toast(`Moved to ${STAGE_LABELS[stage]}`, () => edit("restoreStage", { articles }));
}

async function remove(a) {
  selectNeighbour(a.key);
  const articles = await send("remove", { keys: [a.key] });
  await reload();
  toast("Deleted", () => edit("restore", { articles }));
}

function rowOf(key) {
  return document.querySelector(`.row[data-key="${CSS.escape(key)}"]`);
}

function select(key) {
  selected = key;
  document.querySelector(".row.selected")?.classList.remove("selected");
  rowOf(key)?.classList.add("selected");
  syncUrl();
}

function editNotes(key) {
  editing = key;
  selected = key;
  render();
  rowOf(key)?.querySelector("textarea")?.focus();
}

document.addEventListener("keydown", (e) => {
  if (isTyping(e)) return;
  if (e.key === "?" && !document.querySelector("dialog[open]:not(#shortcuts)")) {
    e.preventDefault();
    if ($("shortcuts").open) $("shortcuts").close();
    else $("shortcuts").showModal();
    return;
  }
  if (document.querySelector("dialog[open]")) return;
  const k = e.key.toLowerCase();
  const a = visible.find((x) => x.key === selected);
  if (k === "/") { e.preventDefault(); $("search").focus(); return; }
  if (k === "z") { undoLast?.(); return; }
  if (k === "j" || k === "k") {
    const i = visible.indexOf(a) + (k === "j" ? 1 : -1);
    const next = visible[Math.max(0, Math.min(i, Math.min(visible.length, limit) - 1))];
    if (next) { select(next.key); rowOf(next.key)?.scrollIntoView({ block: "nearest" }); }
    return;
  }
  if (!a) return;
  if (STAGE_KEYS[k]) move(a, STAGE_KEYS[k]);
  else if (k === "o") openArticle(a);
  else if (k === "v") location.href = readerUrl(a);
  else if (k === "n") { e.preventDefault(); editNotes(a.key); }
});

// ---------- toolbar ----------
$("search").addEventListener("input", (e) => go({ search: e.target.value.trim() }));
$("search").addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "Enter") e.target.blur(); });
$("site").addEventListener("change", (e) => go({ site: e.target.value }));
$("sort").addEventListener("change", (e) => go({ sort: e.target.value }));
$("with-notes").addEventListener("change", (e) => go({ withNotes: e.target.checked }));

$("open-shortcuts").addEventListener("click", () => $("shortcuts").showModal());

// ---------- sidebar collection creation ----------
$("new-collection-btn").addEventListener("click", () => {
  const form = $("new-collection-form");
  form.hidden = !form.hidden;
  if (!form.hidden) $("new-collection-name").focus();
});
$("new-collection-name").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    $("new-collection-name").value = "";
    $("new-collection-form").hidden = true;
  }
});
$("new-collection-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("new-collection-name").value.trim();
  if (!name) return;
  const created = await send("createTopic", { topic: name });
  $("new-collection-name").value = "";
  $("new-collection-form").hidden = true;
  await reload();
  if (created) go({ topic: created, stage: "all" });
});

// ---------- settings, export, import ----------
$("open-settings").addEventListener("click", () => {
  $("set-marker").checked = db.settings.showMarker;
  $("set-notify").checked = db.settings.notifyRevisit;
  $("settings").showModal();
});
const setting = (id, read) => $(id).addEventListener("change", async (e) => {
  await send("setSettings", { settings: read(e.target) });
  db = await loadDb();
});
setting("set-marker", (i) => ({ showMarker: i.checked }));
setting("set-notify", (i) => ({ notifyRevisit: i.checked }));

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const today = () => new Date().toLocaleDateString("sv"); // yyyy-mm-dd, local time
$("export-json").addEventListener("click", async () =>
  download(`study-tracker-${today()}.json`, "application/json", JSON.stringify(await loadDb(), null, 2)));
$("export-csv").addEventListener("click", async () =>
  download(`study-tracker-${today()}.csv`, "text/csv", "\ufeff" + toCsv(Object.values((await loadDb()).articles).sort(SORTS.added))));
$("import").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", async (e) => {
  const [file] = e.target.files;
  e.target.value = "";
  if (!file) return;
  let message;
  try {
    const r = await send("import", { data: JSON.parse(await file.text()) });
    message = `Imported: ${r.added} new, ${r.updated} already here` + (r.invalid ? `, ${r.invalid} without a valid link` : "");
  } catch (err) {
    message = "Import failed: " + (err instanceof SyntaxError ? "the file is not valid JSON." : err.message);
  }
  $("settings").close();
  await reload();
  toast(message);
});

// ---------- start ----------
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !changes.db) return;
  await reload();
});

const params = new URLSearchParams(location.search);
const parsed = paramsToView(params);
Object.assign(view, parsed.view);
selected = parsed.selected;
if (params.has("added")) {
  const [added, known, read] = ["added", "known", "read"].map((k) => Number(params.get(k)));
  const msg = `Saved ${added} new` + (known ? ` · ${known} already in your library` + (read ? ` (${read} read)` : "") : "");
  const reopenId = params.get("reopen");
  if (reopenId) {
    toast(msg, () => send("reopenTabs", { id: reopenId }), { label: "Reopen tabs", isUndo: false });
  } else {
    toast(msg);
  }
}
$("search").value = view.search;
$("with-notes").checked = view.withNotes;
$("sort").value = view.sort;

db = await loadDb();
render();
if (selected) rowOf(selected)?.scrollIntoView({ block: "center" });
addEventListener("pageshow", (e) => { if (e.persisted) reload(); });
