// Shared logic. Everything except loadDb/saveDb is free of chrome.* calls so it can be unit-tested.

export const STAGES = ["inbox", "later", "read", "skipped"];
export const STAGE_LABELS = { inbox: "Inbox", later: "Later", read: "Read", skipped: "Skipped" };
export const SINGLE_TOPIC = "Single saves";
export const SORTS_LIST = ["added", "added-asc", "read", "time", "title"];
export const OPEN_CONFIRM_THRESHOLD = 10;

export const DEFAULT_SETTINGS = {
  autoReadMinutes: 2,        // reading time after which a page whose text can't be followed counts as read (0 = never mark anything)
  showMarker: true,          // show "Read on ..." or "Not read yet" on articles
  notifyRevisit: true        // show a notification when you reopen a page you already saved or read
};

// ---------- URL normalisation ----------

const TRACKING_PARAMS = /^(utm_.*|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|twclid|mc_cid|mc_eid|mkt_tok|_hsenc|_hsmi|_ga|_gl|ref|ref_src|igshid|si)$/i;
const MEDIUM_SOURCE = /^(-{2,}|rss|email|user_profile|post_page|friends_link|social|collection)/;

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

// Key for a DOI, or null. arXiv's own DOIs map to the arXiv key.
export function doiKey(raw) {
  const m = safeDecode(String(raw || "")).trim().toLowerCase().match(/10\.\d{4,9}\/\S+/);
  if (!m) return null;
  const doi = m[0].replace(/\/+$/, "").replace(/\/(full|abstract|pdf|epdf)$/, "").replace(/\.pdf$/, "");
  const arxiv = doi.match(/^10\.48550\/arxiv\.(.+?)(v\d+)?$/);
  return arxiv ? "arxiv:" + arxiv[1] : "doi:" + doi;
}

// Turn a URL into a stable key so the same article is recognised
// even when opened through a different variant of its link.
export function normalizeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.host.toLowerCase().replace(/^www\./, "").replace(/^([a-z-]+)\.m\.wikipedia\.org$/, "$1.wikipedia.org");
  const isHost = (h) => host === h || host.endsWith("." + h);

  // arXiv: abs / pdf / html and any version -> same paper
  if (isHost("arxiv.org") || isHost("ar5iv.org")) {
    const m = u.pathname.match(/^\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?/i);
    if (m) return "arxiv:" + m[1].toLowerCase();
  }
  // DOIs: resolver links and publisher pages that carry the DOI in their path
  if (host === "doi.org" || host === "dx.doi.org" ||
      /^\/doi\/(?:[a-z]+\/)?10\.\d+\//i.test(u.pathname) ||
      (host === "link.springer.com" && /^\/(article|chapter|book|content\/pdf)\/10\.\d+\//.test(u.pathname))) {
    const k = doiKey(u.pathname.slice(1));
    if (k) return k;
  }
  if (host === "nature.com") {
    const m = u.pathname.match(/^\/articles\/([a-z0-9-]+?)(?:\.pdf|_reference\.pdf)?\/?$/i);
    if (m) return "doi:10.1038/" + m[1].toLowerCase();
  }
  if (host === "openreview.net" && /^\/(forum|pdf)$/.test(u.pathname) && u.searchParams.get("id")) {
    return "openreview:" + u.searchParams.get("id");
  }
  if (host === "aclanthology.org") return host + u.pathname.replace(/\/+$/, "").replace(/(v\d+)?\.pdf$/, "");
  // Medium: every story ends in a unique hex id, whatever the author/publication prefix
  if (isHost("medium.com")) {
    const m = u.pathname.match(/(?:-|\/p\/)([0-9a-f]{8,12})\/?$/);
    if (m) return "medium:" + m[1];
  }

  for (const k of [...u.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
  }
  if (MEDIUM_SOURCE.test(u.searchParams.get("source") || "")) u.searchParams.delete("source");
  u.searchParams.sort();
  const path = u.pathname.replace(/\/index\.html?$/i, "").replace(/\/+$/, "");
  const q = u.searchParams.toString();
  const route = /^#!?\//.test(u.hash) ? u.hash : ""; // single-page apps route through the hash
  return host + path + (q ? "?" + q : "") + route;
}

// Key of the article a URL points to, following aliases learned from pages that declare their DOI.
export function resolveKey(db, url) {
  const key = normalizeUrl(url);
  if (!key || Object.hasOwn(db.articles, key)) return key;
  return Object.hasOwn(db.aliases, key) ? db.aliases[key] : key;
}

// ---------- storage ----------

export function emptyDb() {
  return { articles: {}, topics: {}, aliases: {}, settings: { ...DEFAULT_SETTINGS } };
}

export async function loadDb() {
  const { db } = await chrome.storage.local.get("db");
  const d = { ...emptyDb(), ...(db || {}) };
  d.settings = { ...DEFAULT_SETTINGS, ...d.settings };
  return d;
}

export async function saveDb(db) {
  await chrome.storage.local.set({ db });
}

// ---------- articles ----------

export function newArticle(key, { url, title, topic, stage = "inbox", summary = "" }, now) {
  return {
    key, url, title: title || url, topics: topic ? [topic] : [], status: stage,
    notes: "", summary, addedAt: now, updatedAt: now,
    readAt: stage === "read" ? now : null, autoRead: false,
    dwellSec: 0,
    dwellBase: 0 // reading time already spent when the stage was last set by hand
  };
}

export function ensureTopic(db, name, now) {
  if (!Object.hasOwn(db.topics, name)) db.topics[name] = { name, createdAt: now };
}

// Topics exist only while something is in them.
export function pruneTopics(db) {
  const used = new Set(Object.values(db.articles).flatMap((a) => a.topics));
  for (const name of Object.keys(db.topics)) if (!used.has(name)) delete db.topics[name];
}

export function setStage(a, stage, now) {
  if (!STAGES.includes(stage)) throw new Error("Unknown stage: " + stage);
  if (a.status === stage) return;
  a.status = stage;
  a.readAt = stage === "read" ? now : null;
  a.autoRead = false;
  a.dwellBase = a.dwellSec; // otherwise "back to Later" would be auto-read again at once
  a.updatedAt = now;
}

const WORDS_PER_MIN = 230;
const MIN_WORDS = 300;     // less text than this is an abstract, a video page or an app: only time counts
const MIN_COVERAGE = 0.8;  // share of the text that must have been on screen
const MIN_PACE = 1 / 3;    // share of the usual reading time that must have been spent

// `progress` is what content.js measured: {words, seen}, where `seen` has one 0/1 per equal part of the text.
export function looksRead(secs, settings, progress) {
  const threshold = (settings.autoReadMinutes || 0) * 60;
  if (threshold <= 0) return false;
  if (!progress || progress.words < MIN_WORDS) return secs >= threshold;
  const usual = progress.words / WORDS_PER_MIN * 60;
  const coverage = progress.seen.split("1").length - 1;
  if (coverage >= progress.seen.length * MIN_COVERAGE && secs >= usual * MIN_PACE) return true;
  return secs >= Math.max(threshold, usual); // e.g. looked at the web version, then read the PDF
}

// Combine with what was seen on earlier visits, so an article can be read in several sittings.
export function mergeProgress(prev, { words, seen, isArticle }, now) {
  if (!Number.isFinite(words) || !/^[01]{1,100}$/.test(seen)) throw new Error("Invalid progress");
  const old = prev?.seen.length === seen.length ? prev.seen : "";
  return {
    words: Math.max(words, prev?.words || 0), isArticle: Boolean(isArticle || prev?.isArticle), at: now,
    seen: [...seen].map((c, i) => (c === "1" || old[i] === "1" ? "1" : "0")).join("")
  };
}

export function applyAutoRead(a, settings, now, progress) {
  if (a.status !== "inbox" && a.status !== "later") return false;
  if (!looksRead(a.dwellSec - (a.dwellBase || 0), settings, progress)) return false;
  a.status = "read"; a.readAt = now; a.autoRead = true; a.updatedAt = now;
  return true;
}

// Articles read without being saved are remembered in `dwell` with a `readAt` date.
export function applyUnsavedRead(entry, settings, now, progress) {
  if (!entry || entry.readAt || !progress?.isArticle || progress.words < MIN_WORDS) return false;
  if (!looksRead(entry.secs, settings, progress)) return false;
  entry.readAt = now;
  return true;
}

// Credit reading time. Saved articles carry their own total; pages not saved yet are
// counted in `dwell` so the time isn't lost if they are saved later.
export function creditTime(db, dwell, key, secs, now, progress) {
  const a = Object.hasOwn(db.articles, key) ? db.articles[key] : null;
  if (!a) {
    const prev = Object.hasOwn(dwell, key) ? dwell[key] : { secs: 0 };
    dwell[key] = { ...prev, secs: prev.secs + secs, at: now };
    return applyUnsavedRead(dwell[key], db.settings, now, progress);
  }
  a.dwellSec += secs;
  return applyAutoRead(a, db.settings, now, progress);
}

export function pruneDwell(dwell, now, maxAgeMs = 7 * 24 * 3600 * 1000) {
  for (const [k, v] of Object.entries(dwell)) if (!v.readAt && now - v.at > maxAgeMs) delete dwell[k];
}

export function addTab(db, dwell, key, tab, topic, now, progress = {}) {
  const a = db.articles[key] = newArticle(key, { url: tab.url, title: tab.title, topic }, now);
  if (Object.hasOwn(dwell, key)) {
    const { secs, readAt } = dwell[key];
    a.dwellSec = secs;
    delete dwell[key];
    if (readAt) Object.assign(a, { status: "read", readAt, autoRead: true });
    else applyAutoRead(a, db.settings, now, progress[key]);
  }
  return a;
}

// Merge a set of tabs into the db as one topic.
export function mergeTabs(db, tabs, dwell, topic, now = Date.now(), progress = {}) {
  let added = 0, alreadyKnown = 0, alreadyRead = 0;
  const seen = new Set();
  for (const t of tabs) {
    const key = resolveKey(db, t.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    ensureTopic(db, topic, now);
    const existing = Object.hasOwn(db.articles, key) ? db.articles[key] : null;
    if (existing) {
      alreadyKnown++;
      if (existing.status === "read") alreadyRead++;
      if (!existing.topics.includes(topic)) { existing.topics.push(topic); existing.updatedAt = now; }
    } else {
      added++;
      addTab(db, dwell, key, t, topic, now, progress);
    }
  }
  return { added, alreadyKnown, alreadyRead, topic };
}

export function renameTopic(db, from, to, now) {
  to = to.trim();
  if (!to || to === from || !Object.hasOwn(db.topics, from)) return;
  if (!Object.hasOwn(db.topics, to)) db.topics[to] = { ...db.topics[from], name: to };
  delete db.topics[from];
  for (const a of Object.values(db.articles)) {
    if (!a.topics.includes(from)) continue;
    a.topics = [...new Set(a.topics.map((t) => (t === from ? to : t)))];
    a.updatedAt = now;
  }
}

// ---------- topic naming ----------

const STOP = new Set(("a an and are as at be been but by can could did do does for from get had has have how i if in into is it its " +
  "just like may me more most my new no not now of on one or our out over should so some than that the their them then there these they this " +
  "to too under up us using use used via was we were what when where which who why will with without would you your vs " +
  "pdf arxiv html abs paper papers article articles blog post posts medium guide introduction intro part home page study " +
  "approach towards toward based survey review analysis evidence acm ieee digital library proceedings journal " +
  "com org www http https untitled google search").split(" "));

export function cleanTitle(title) {
  let t = (title || "").replace(/^\(\d+\+?\)\s*/, "").replace(/^\[[^\]]*\d[^\]]*\]\s*/, "").trim();
  // drop trailing " | Site name" parts as long as a meaningful title remains
  for (;;) {
    const m = t.match(/^(.{10,})\s[|·•–—-]\s[^|·•–—]{1,50}$/);
    if (!m) return t;
    t = m[1].trim();
  }
}

export function topicNameForNow(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `Study ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Name a set of tabs after the phrase their titles share; null when they share nothing.
export function inferTopicName(titles) {
  const clean = titles.map(cleanTitle).filter(Boolean);
  if (clean.length === 1) return clean[0].slice(0, 60);
  const stats = new Map(); // stem -> {df, len, text}
  for (const title of clean) {
    const mine = new Map();
    for (const segment of title.split(/[^\p{L}\p{N}\s'’-]+/u)) {
      let run = [];
      for (const word of [...segment.split(/\s+/), ""]) {
        const w = word.replace(/^['’-]+|['’-]+$|['’]s$/g, "");
        const low = w.toLowerCase();
        if (low.length < 2 || STOP.has(low) || /^[\d-]+$/.test(low)) { run = []; continue; }
        run.push(w);
        for (let n = 1; n <= Math.min(3, run.length); n++) {
          const words = run.slice(-n);
          const stem = words.map((x) => x.toLowerCase().replace(/(?<=\w{3})(?<!s)s$/, "")).join(" ");
          if (!mine.has(stem)) mine.set(stem, { len: n, text: words.join(" ") });
        }
      }
    }
    for (const [stem, v] of mine) {
      const s = stats.get(stem) || { df: 0, ...v };
      s.df++;
      stats.set(stem, s);
    }
  }
  const minDf = Math.max(2, Math.ceil(clean.length * 0.3));
  const score = ([, s]) => s.df * [0, 1, 1.8, 2.4][s.len];
  const ranked = [...stats].filter(([, s]) => s.df >= minDf).sort((a, b) => score(b) - score(a));
  if (!ranked.length) return null;
  const [stem, best] = ranked[0];
  let name = best.text;
  if (best.len === 1) {
    const second = ranked.find(([k, s]) => k !== stem && s.len === 1);
    if (second) name += " " + second[1].text;
  }
  return name[0].toUpperCase() + name.slice(1);
}

// Topic for a one-click save: continue an existing topic when most of the tabs already
// belong to it (e.g. a reopened topic), otherwise a fresh, unique name.
export function chooseTopic(db, tabs, date = new Date()) {
  const keys = [...new Set(tabs.map((t) => resolveKey(db, t.url)).filter(Boolean))];
  const counts = {};
  for (const k of keys) {
    if (!Object.hasOwn(db.articles, k)) continue;
    for (const t of db.articles[k].topics) if (t !== SINGLE_TOPIC) counts[t] = (counts[t] || 0) + 1;
  }
  const [top] = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (top && top[1] > keys.length / 2) return top[0];

  const base = inferTopicName(tabs.map((t) => t.title)) || topicNameForNow(date);
  if (!Object.hasOwn(db.topics, base)) return base;
  const dated = `${base} (${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })})`;
  let name = dated;
  for (let i = 2; Object.hasOwn(db.topics, name); i++) name = `${dated} ${i}`;
  return name;
}

// ---------- export / import ----------

export function toCsv(articles) {
  const cell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // titles come from the web: don't let a spreadsheet run them
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const iso = (ms) => (ms ? new Date(ms).toISOString() : "");
  const rows = articles.map((a) => [a.title, a.url, STAGE_LABELS[a.status], a.topics.join("; "), a.notes,
    iso(a.addedAt), iso(a.readAt), Math.round(a.dwellSec / 60 * 10) / 10, a.summary]);
  return [["Title", "URL", "Stage", "Topics", "Notes", "Added", "Read", "Minutes read", "Summary"], ...rows]
    .map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// Merge an exported JSON file. For articles on both sides the most recently edited version wins,
// topics are combined and notes are never dropped.
export function importDb(db, data, now = Date.now()) {
  if (!data || typeof data.articles !== "object" || !data.articles) throw new Error("This is not a Study Tracker export.");
  const str = (v) => (typeof v === "string" ? v : "");
  const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  for (const [from, to] of Object.entries(data.aliases || {})) {
    if (/^(doi|arxiv):/.test(to) && !Object.hasOwn(db.aliases, from)) db.aliases[from] = to;
  }
  let added = 0, updated = 0, invalid = 0;
  for (const raw of Object.values(data.articles)) {
    const key = resolveKey(db, raw?.url);
    if (!key) { invalid++; continue; }
    const status = STAGES.includes(raw.status) ? raw.status : "inbox";
    const inc = {
      ...newArticle(key, { url: raw.url, title: str(raw.title), stage: status, summary: str(raw.summary) }, now),
      topics: [...new Set((Array.isArray(raw.topics) ? raw.topics : []).filter((t) => typeof t === "string" && t.trim()))],
      notes: str(raw.notes), addedAt: num(raw.addedAt) || now, updatedAt: num(raw.updatedAt) || now,
      readAt: status === "read" ? num(raw.readAt) || null : null, autoRead: raw.autoRead === true,
      dwellSec: num(raw.dwellSec), dwellBase: num(raw.dwellBase)
    };
    for (const t of inc.topics) ensureTopic(db, t, num(data.topics?.[t]?.createdAt) || now);
    const cur = Object.hasOwn(db.articles, key) ? db.articles[key] : null;
    if (!cur) { db.articles[key] = inc; added++; continue; }
    const [win, lose] = inc.updatedAt > cur.updatedAt ? [inc, cur] : [cur, inc];
    db.articles[key] = {
      ...win, topics: [...new Set([...cur.topics, ...inc.topics])],
      notes: win.notes || lose.notes, addedAt: Math.min(cur.addedAt, inc.addedAt)
    };
    updated++;
  }
  return { added, updated, invalid };
}

// ---------- formatting ----------

export function fmtDuration(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return sec + "s";
  const m = Math.floor(sec / 60);
  if (m < 60) return m + "m";
  return Math.floor(m / 60) + "h " + (m % 60) + "m";
}

export function fmtDate(ms) {
  return new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// ---------- library view URL state ----------

export function viewToParams(view, selected = null) {
  const p = new URLSearchParams();
  if (view.stage) p.set("stage", view.stage);
  if (view.topic) p.set("topic", view.topic);
  if (view.search) p.set("q", view.search);
  if (view.site) p.set("site", view.site);
  if (view.withNotes) p.set("notes", "1");
  if (view.sort && view.sort !== "added") p.set("sort", view.sort);
  if (selected) p.set("sel", selected);
  return p;
}

export function paramsToView(params) {
  const topic = params.get("topic") || null;
  const rawStage = params.get("stage");
  const validStage = rawStage === "all" || STAGES.includes(rawStage);
  const stage = validStage ? rawStage : (topic ? "all" : "inbox");
  const rawSort = params.get("sort");
  const sort = SORTS_LIST.includes(rawSort) ? rawSort : "added";
  return {
    view: {
      stage,
      topic,
      search: (params.get("q") || "").trim(),
      site: params.get("site") || "",
      withNotes: params.get("notes") === "1",
      sort
    },
    selected: params.get("sel") || null,
    hasExplicitStage: validStage
  };
}
