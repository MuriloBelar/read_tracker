import {
  DEFAULT_SETTINGS, SINGLE_TOPIC, STAGE_LABELS, STAGES, addTab, applyAutoRead, chooseTopic, creditTime, doiKey, ensureTopic,
  fmtDate, fmtDuration, importDb, loadDb, mergeProgress, mergeTabs, newArticle, normalizeUrl, pruneTopics,
  renameTopic, resolveKey, saveDb, setStage
} from "./common.js";
import { SEED_TOPIC, SEED_ARTICLES } from "./seed.js";

const LIBRARY_URL = chrome.runtime.getURL("library.html");
const READER_URL = chrome.runtime.getURL("reader.html");
const DEFAULT_TITLE = "Study Tracker: click to save this page";
const IDLE_SEC = 60;
const MAX_CHUNK_SEC = 90; // time is credited every 30 s; anything much longer means the computer slept

// This worker is the only writer of the database. Every handler runs through this queue,
// so two events arriving together can't overwrite each other's changes.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn);
  queue = run.catch((e) => console.error(e));
  return run;
}
const on = (event, fn) => event.addListener((...args) => { serial(() => fn(...args)).catch(() => {}); });

const tabUrl = (tab) => tab?.url || tab?.pendingUrl || "";
const isOwnPage = (url) => url.startsWith(LIBRARY_URL) || url.startsWith(READER_URL);

// The article a tab shows; the reading view counts as the article it displays.
function keyForUrl(db, url) {
  if (url.startsWith(READER_URL)) {
    const key = new URL(url).searchParams.get("key");
    return Object.hasOwn(db.articles, key) ? key : null;
  }
  return resolveKey(db, url);
}
function articleForUrl(db, url) {
  const key = keyForUrl(db, url);
  return key && Object.hasOwn(db.articles, key) ? db.articles[key] : null;
}

// ---------- startup ----------
chrome.idle.setDetectionInterval(IDLE_SEC);
chrome.alarms.get("tick").then((a) => a || chrome.alarms.create("tick", { periodInMinutes: 0.5 }));

on(chrome.runtime.onInstalled, async (details) => {
  await chrome.contextMenus.removeAll();
  const item = (id, title) => chrome.contextMenus.create({ id, title, contexts: ["action"] });
  item("save-one", "Save this page");
  item("mark-read", "Mark this page as read");
  item("mark-later", "Read this page later");
  item("open-library", "Open library");
  await chrome.storage.local.remove("dwell"); // older versions also kept time spent on pages that weren't saved
  // Chrome adds content.js only to pages opened from now on; add it to the ones already open.
  for (const t of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] })) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] }).catch(() => {});
  }
  if (details.reason !== "install") return;
  const db = await loadDb();
  const now = Date.now();
  ensureTopic(db, SEED_TOPIC, now);
  SEED_ARTICLES.forEach((a, i) => {
    const key = normalizeUrl(a.url);
    // one millisecond apart, so sorting by date keeps the list's original order
    if (!Object.hasOwn(db.articles, key)) db.articles[key] = newArticle(key, { ...a, topic: SEED_TOPIC, stage: "later" }, now - i);
  });
  await saveDb(db);
});

// ---------- reading progress (which parts of the text were on screen, see content.js) ----------
const PROGRESS_MAX_AGE = 180 * 24 * 3600 * 1000;
const getLocal = async (name) => (await chrome.storage.local.get(name))[name] || {};

// Only saved articles are followed. Everything about other pages is ignored.
async function recordProgress(msg) {
  const db = await loadDb();
  const a = articleForUrl(db, msg.url);
  if (!a || a.status === "read" || a.status === "skipped") return;
  const progress = await getLocal("progress");
  const now = Date.now();
  const p = progress[a.key] = mergeProgress(progress[a.key], msg, now);
  const read = applyAutoRead(a, db.settings, now, p);
  if (read) delete progress[a.key];
  for (const [k, v] of Object.entries(progress)) {
    if (now - v.at > PROGRESS_MAX_AGE || !Object.hasOwn(db.articles, k)) delete progress[k];
  }
  await chrome.storage.local.set({ progress });
  if (read) await saveDb(db);
}

async function markPage({ url }, stage) {
  const db = await loadDb();
  const a = articleForUrl(db, url);
  if (!a) return;
  const progress = await getLocal("progress");
  delete progress[a.key];
  await chrome.storage.local.set({ progress });
  setStage(a, stage, Date.now());
  await saveDb(db);
}

// Tells content.js whether to follow the page, and which label to show on it.
function pageState(db, url) {
  const a = articleForUrl(db, url);
  if (!a) return { tracked: false, mark: null };
  const read = a.status === "read";
  const text = !read ? "Not read yet" : a.readAt ? `Read on ${fmtDate(a.readAt)}` : "Already read";
  return { tracked: true, mark: db.settings.showMarker ? { read, text } : null };
}

// ---------- reading time (tab visible, window focused, not idle) ----------
async function getActive() {
  return (await chrome.storage.session.get("active")).active || null;
}

async function flushActive() {
  const active = await getActive();
  if (!active) return;
  await chrome.storage.session.set({ active: null });
  const secs = Math.min((Date.now() - active.since) / 1000, MAX_CHUNK_SEC);
  if (secs <= 0) return;
  const db = await loadDb();
  const a = articleForUrl(db, active.url);
  if (!a) return;
  const progress = await getLocal("progress");
  if (creditTime(db, a.key, secs, Date.now(), progress[a.key])) {
    delete progress[a.key];
    await chrome.storage.local.set({ progress });
  }
  await saveDb(db);
}

// Credit the time so far, then keep counting on whatever page is in front of the user now.
async function track() {
  await flushActive();
  if (await chrome.idle.queryState(IDLE_SEC) !== "active") return;
  const win = await chrome.windows.getLastFocused({ populate: true }).catch(() => null);
  if (!win?.focused) return;
  const tab = win.tabs.find((t) => t.active);
  const url = tabUrl(tab);
  if (normalizeUrl(url) || url.startsWith(READER_URL)) {
    await chrome.storage.session.set({ active: { url, tabId: tab.id, since: Date.now() } });
  }
}

on(chrome.runtime.onStartup, track);
on(chrome.alarms.onAlarm, track);
on(chrome.windows.onFocusChanged, track);
on(chrome.idle.onStateChanged, track);
on(chrome.tabs.onActivated, async ({ tabId }) => {
  await track();
  await refreshTab(await chrome.tabs.get(tabId).catch(() => null), await loadDb());
});
on(chrome.tabs.onRemoved, async (tabId) => {
  if ((await getActive())?.tabId === tabId) await track();
  await setNotified({ [tabId]: null });
});
on(chrome.tabs.onUpdated, async (tabId, info, tab) => {
  if (info.url && tab.active) await track();
  if (info.status || info.url) {
    const db = await loadDb();
    await refreshTab(tab, db);
    await maybeNotifyRevisit(tab, db);
  }
});

// Publisher pages often have no DOI in their address but declare it in a meta tag.
// Remember the pairing, so a doi.org link and the page it leads to count as one article.
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === "complete") learnDoi(tab).catch(console.error);
});

function known(db, key) {
  return !key || /^(doi|arxiv):/.test(key) || Object.hasOwn(db.articles, key) || Object.hasOwn(db.aliases, key);
}

async function learnDoi(tab) {
  const key = normalizeUrl(tabUrl(tab));
  if (known(await loadDb(), key)) return;
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({
      url: location.href,
      doi: document.querySelector('meta[name="citation_doi" i], meta[name="prism.doi" i], meta[name="dc.identifier" i][content*="10."]')?.content
    })
  }).catch(() => []);
  const canonical = doiKey(res?.result?.doi);
  if (!canonical || normalizeUrl(res.result.url) !== key) return;
  // Only queue the write once the renderer has responded.
  return serial(() => saveAlias(tab.id, key, canonical));
}

async function saveAlias(tabId, key, canonical) {
  const db = await loadDb();
  if (known(db, key)) return;
  db.aliases[key] = canonical;
  await saveDb(db);
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab && normalizeUrl(tabUrl(tab)) === key) await maybeNotifyRevisit(tab, db);
}

// ---------- badge ----------
const BADGES = { read: ["✓", "#2e7d32"], skipped: ["–", "#757575"], inbox: ["•", "#1565c0"], later: ["•", "#1565c0"] };

async function refreshTab(tab, db) {
  if (tab?.id === undefined) return;
  const url = tabUrl(tab);
  const a = articleForUrl(db, url);
  const [text, color] = a ? BADGES[a.status] : [""];
  // A page that is still loading has no content script yet; it asks for its mark once it has.
  if (normalizeUrl(url)) chrome.tabs.sendMessage(tab.id, { type: "mark", url, ...pageState(db, url) }).catch(() => {});
  const title = !a ? DEFAULT_TITLE : [
    `${STAGE_LABELS[a.status]}${a.readAt ? " on " + fmtDate(a.readAt) : ""}`,
    `Topic: ${a.topics.join(", ") || "none"}`,
    `Reading time: ${fmtDuration(a.dwellSec)}`,
    ...(a.notes ? [`Notes: ${a.notes.slice(0, 300)}`] : []),
    "", "Click to see details or choose tabs to save"
  ].join("\n");
  try {
    await chrome.action.setBadgeText({ tabId: tab.id, text });
    if (color) {
      await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color });
      await chrome.action.setBadgeTextColor({ tabId: tab.id, color: "#ffffff" });
    }
    await chrome.action.setTitle({ tabId: tab.id, title });
  } catch { /* tab closed meanwhile */ }
}

async function refreshAll(db) {
  await Promise.all((await chrome.tabs.query({})).map((t) => refreshTab(t, db)));
}
on(chrome.storage.onChanged, async (changes, area) => {
  if (area === "local" && changes.db) await refreshAll(await loadDb());
});

// ---------- "you already read this" ----------
// `notified` maps tab id -> article already announced (or saved/opened from here) in that tab.
async function setNotified(entries) {
  const { notified = {} } = await chrome.storage.session.get("notified");
  for (const [id, key] of Object.entries(entries)) {
    if (key) notified[id] = key; else delete notified[id];
  }
  await chrome.storage.session.set({ notified });
}

async function maybeNotifyRevisit(tab, db) {
  const url = tabUrl(tab);
  if (isOwnPage(url)) return;
  const a = articleForUrl(db, url);
  const { notified = {} } = await chrome.storage.session.get("notified");
  if ((notified[tab.id] || null) === (a?.key || null)) return;
  await setNotified({ [tab.id]: a?.key });
  if (!a || !db.settings.notifyRevisit) return;
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: a.status === "read" ? `You already read this${a.readAt ? " on " + fmtDate(a.readAt) : ""}`
      : a.status === "skipped" ? "You skipped this one"
      : `Already saved in ${STAGE_LABELS[a.status]}`,
    message: [a.title, a.topics.join(", "), a.notes.slice(0, 150)].filter(Boolean).join(" · ")
  });
}

// ---------- saving and library navigation ----------
function sortedTopicNames(db) {
  return Object.keys(db.topics).sort((a, b) => db.topics[b].createdAt - db.topics[a].createdAt || a.localeCompare(b));
}

async function openLibrary(windowId, params = {}) {
  const q = new URLSearchParams(params).toString();
  const url = LIBRARY_URL + (q ? "?" + q : "");
  const open = (await chrome.tabs.query({ windowId })).find((t) => tabUrl(t).startsWith(LIBRARY_URL));
  if (open) return chrome.tabs.update(open.id, q ? { active: true, url } : { active: true });
  return chrome.tabs.create({ windowId, url, active: true });
}

async function saveCurrentTab(tab) {
  if (!tab) return { status: "unsaveable", url: "", title: "" };
  const url = tabUrl(tab);
  const db = await loadDb();
  const key = isOwnPage(url) ? null : resolveKey(db, url);
  if (!key) return { status: "unsaveable", url, title: tab.title || "", windowId: tab.windowId };
  if (Object.hasOwn(db.articles, key)) {
    return { status: "existing", article: db.articles[key], topics: sortedTopicNames(db), windowId: tab.windowId };
  }
  await flushActive();
  const freshDb = await loadDb();
  if (Object.hasOwn(freshDb.articles, key)) {
    return { status: "existing", article: freshDb.articles[key], topics: sortedTopicNames(freshDb), windowId: tab.windowId };
  }
  const now = Date.now();
  ensureTopic(freshDb, SINGLE_TOPIC, now);
  const article = addTab(freshDb, key, { url, title: tab.title }, SINGLE_TOPIC, now);
  await saveDb(freshDb);
  await setNotified({ [tab.id]: key });
  await track();
  return { status: "saved", article, topics: sortedTopicNames(freshDb), windowId: tab.windowId };
}

async function listWindowTabs({ windowId } = {}, sender) {
  const targetWindowId = Number.isInteger(windowId) ? windowId : sender.tab?.windowId;
  const raw = await chrome.tabs.query(targetWindowId !== undefined ? { windowId: targetWindowId } : { lastFocusedWindow: true });
  const db = await loadDb();
  return raw
    .filter((t) => !t.pinned && !isOwnPage(tabUrl(t)) && normalizeUrl(tabUrl(t)))
    .map((t) => {
      const url = tabUrl(t);
      const key = resolveKey(db, url);
      const existing = key && Object.hasOwn(db.articles, key) ? db.articles[key] : null;
      return { id: t.id, url, title: t.title || url, saved: Boolean(existing), stage: existing?.status || null };
    });
}

async function saveSelectedTabs({ tabIds, close = false, windowId } = {}, sender) {
  const wanted = new Set(Array.isArray(tabIds) ? tabIds : []);
  if (!wanted.size) return { added: 0, alreadyKnown: 0, alreadyRead: 0 };
  await flushActive();
  const targetWindowId = Number.isInteger(windowId) ? windowId : sender.tab?.windowId;
  const all = await chrome.tabs.query(targetWindowId !== undefined ? { windowId: targetWindowId } : { lastFocusedWindow: true });
  const picked = all.filter((t) => wanted.has(t.id) && !t.pinned && !isOwnPage(tabUrl(t)) && normalizeUrl(tabUrl(t)));
  const tabs = picked.map((t) => ({ id: t.id, url: tabUrl(t), title: t.title }));
  if (!tabs.length) return { added: 0, alreadyKnown: 0, alreadyRead: 0 };

  const effectiveWindowId = targetWindowId ?? picked[0].windowId;
  const db = await loadDb();
  const topic = chooseTopic(db, tabs);
  const res = mergeTabs(db, tabs, topic);
  await saveDb(db); // must succeed before any tab is closed
  await setNotified(Object.fromEntries(tabs.map((t) => [t.id, resolveKey(db, t.url)])));

  let reopen;
  if (close) {
    reopen = String(Date.now());
    await chrome.storage.session.set({ lastClosed: { id: reopen, urls: tabs.map((t) => t.url) } });
  }
  await openLibrary(effectiveWindowId, {
    topic, added: res.added, known: res.alreadyKnown, read: res.alreadyRead,
    ...(reopen ? { reopen } : {})
  });
  if (close) await chrome.tabs.remove(tabs.map((t) => t.id));
  return res;
}

// ---------- single page: right-click menu and shortcuts ----------
async function savePage(tab, stage) {
  await flushActive();
  const db = await loadDb();
  const url = tabUrl(tab);
  const key = keyForUrl(db, url);
  if (key) {
    const now = Date.now();
    if (!Object.hasOwn(db.articles, key)) {
      ensureTopic(db, SINGLE_TOPIC, now);
      addTab(db, key, { url, title: tab.title }, SINGLE_TOPIC, now);
    }
    if (stage) setStage(db.articles[key], stage, now);
    await saveDb(db);
    await setNotified({ [tab.id]: key });
  }
  await track();
}

const COMMANDS = {
  "save-one": (tab) => savePage(tab),
  "save-page": (tab) => savePage(tab),
  "mark-read": (tab) => savePage(tab, "read"),
  "mark-later": (tab) => savePage(tab, "later"),
  "open-library": (tab) => openLibrary(tab?.windowId)
};
on(chrome.contextMenus.onClicked, (info, tab) => COMMANDS[info.menuItemId]?.(tab));
on(chrome.commands.onCommand, async (command, tab) => {
  tab ||= (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (tab) await COMMANDS[command]?.(tab);
});

// ---------- requests from the library and reading view ----------
const pick = (db, keys) => keys.filter((k) => Object.hasOwn(db.articles, k)).map((k) => db.articles[k]);

const EDITS = {
  // Returns the previous versions, so the caller can offer Undo.
  setStage(db, { keys, stage }) {
    const items = pick(db, keys);
    const movedAt = Date.now();
    const before = items.map(({ key, status, readAt, autoRead, dwellBase, updatedAt }) =>
      ({ key, status, readAt, autoRead, dwellBase, updatedAt, movedAt }));
    for (const a of items) setStage(a, stage, movedAt);
    return before;
  },
  restoreStage(db, { articles }) {
    for (const { key, status, readAt, autoRead, dwellBase, updatedAt, movedAt } of articles) {
      if (!Object.hasOwn(db.articles, key)) continue;
      const article = db.articles[key];
      Object.assign(article, { status, readAt, autoRead, dwellBase });
      if (article.updatedAt === movedAt) article.updatedAt = updatedAt;
    }
  },
  setNotes(db, { key, notes }) {
    for (const a of pick(db, [key])) { a.notes = notes; a.updatedAt = Date.now(); }
  },
  addTopic(db, { key, topic }) {
    topic = topic.trim();
    if (!topic) return;
    for (const a of pick(db, [key])) {
      if (a.topics.includes(topic)) continue;
      ensureTopic(db, topic, Date.now());
      a.topics.push(topic);
      a.updatedAt = Date.now();
    }
  },
  setTopic(db, { key, from, to }) {
    to = String(to || "").trim();
    if (!to || to === from) return;
    const now = Date.now();
    for (const a of pick(db, [key])) {
      a.topics = a.topics.filter((t) => t !== from);
      if (!a.topics.includes(to)) a.topics.push(to);
      ensureTopic(db, to, now);
      a.updatedAt = now;
    }
    pruneTopics(db);
  },
  removeTopic(db, { key, topic }) {
    for (const a of pick(db, [key])) { a.topics = a.topics.filter((t) => t !== topic); a.updatedAt = Date.now(); }
    pruneTopics(db);
  },
  renameTopic(db, { from, to }) { renameTopic(db, from, to, Date.now()); },
  remove(db, { keys }) {
    const before = pick(db, keys);
    for (const a of before) delete db.articles[a.key];
    pruneTopics(db);
    return before;
  },
  restore(db, { articles }) {
    for (const a of articles) {
      db.articles[a.key] = a;
      for (const t of a.topics) ensureTopic(db, t, Date.now());
    }
  },
  setSettings(db, { settings }) {
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in settings) db.settings[k] = settings[k];
  },
  import(db, { data }) { return importDb(db, data); }
};

async function openArticles({ keys, newWindow, active = true }, sender) {
  const items = pick(await loadDb(), keys);
  if (!items.length) return;
  if (newWindow) {
    const win = await chrome.windows.create({ url: items.map((a) => a.url), focused: true });
    await setNotified(Object.fromEntries(win.tabs.map((t, i) => [t.id, items[i]?.key])));
    return;
  }
  const [a] = items;
  const tab = await chrome.tabs.create({ url: a.url, active, windowId: sender.tab?.windowId, openerTabId: sender.tab?.id });
  // Opening a saved article from the list needs no "already saved" message; a read one still warns.
  if (a.status !== "read") await setNotified({ [tab.id]: a.key });
}

async function reopenTabs({ id }, sender) {
  const { lastClosed } = await chrome.storage.session.get("lastClosed");
  if (!lastClosed?.urls?.length || (id && lastClosed.id !== id)) return 0;
  await chrome.storage.session.remove("lastClosed");
  const db = await loadDb();
  const entries = {};
  for (const url of lastClosed.urls) {
    const tab = await chrome.tabs.create({ url, active: false, windowId: sender.tab?.windowId });
    const key = resolveKey(db, url);
    if (key) entries[tab.id] = key;
  }
  await setNotified(entries);
  return lastClosed.urls.length;
}

async function handle(msg, sender, currentTab) {
  if (msg.type === "progress") return recordProgress(msg);
  if (msg.type === "pageMark") return pageState(await loadDb(), msg.url);
  if (msg.type === "markRead") return markPage(msg, "read");
  if (msg.type === "markUnread") return markPage(msg, "later");
  if (msg.type === "open") return openArticles(msg, sender);
  if (msg.type === "reopenTabs") return reopenTabs(msg, sender);
  if (msg.type === "saveCurrentTab") return saveCurrentTab(currentTab);
  if (msg.type === "listWindowTabs") return listWindowTabs(msg, sender);
  if (msg.type === "saveSelectedTabs") return saveSelectedTabs(msg, sender);
  if (msg.type === "openLibrary") {
    const winId = Number.isInteger(msg.windowId) ? msg.windowId : (sender.tab?.windowId ?? (await chrome.windows.getLastFocused()).id);
    await openLibrary(winId);
    return true;
  }
  if (!Object.hasOwn(EDITS, msg.type)) throw new Error("Unknown request: " + msg.type);
  if (msg.stage && !STAGES.includes(msg.stage)) throw new Error("Unknown stage: " + msg.stage);
  const db = await loadDb();
  const result = EDITS[msg.type](db, msg);
  await saveDb(db);
  return result;
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  // Capture the page when the request arrives, before waiting for database work.
  // Closing the popup and switching tabs must not change which page gets saved.
  const currentTab = msg.type === "saveCurrentTab"
    ? (Number.isInteger(msg.tabId)
      ? chrome.tabs.get(msg.tabId).catch(() => null)
      : chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => tab))
    : null;
  serial(async () => handle(msg, sender, await currentTab))
    .then((result) => respond({ result }), (e) => respond({ error: e.message }));
  return true;
});
