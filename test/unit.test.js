import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS, OPEN_CONFIRM_THRESHOLD, applyAutoRead, applyUnsavedRead, chooseTopic, creditTime, emptyDb, importDb, inferTopicName, looksRead, mergeProgress, mergeTabs,
  normalizeUrl, paramsToView, pruneDwell, renameTopic, resolveKey, setStage, toCsv, viewToParams
} from "../extension/common.js";
import { SEED_ARTICLES } from "../extension/seed.js";

const NOW = 1_800_000_000_000;
const tab = (url, title = "T") => ({ url, title });
const same = (...urls) => {
  const keys = urls.map(normalizeUrl);
  assert.ok(keys[0]);
  for (const k of keys) assert.equal(k, keys[0]);
  return keys[0];
};

test("arXiv variants are one paper", () => {
  assert.equal(same(
    "https://arxiv.org/abs/2604.20779", "http://www.arxiv.org/abs/2604.20779v2", "https://arxiv.org/pdf/2604.20779",
    "https://arxiv.org/pdf/2604.20779v3.pdf", "https://arxiv.org/html/2604.20779v1#S3", "https://export.arxiv.org/abs/2604.20779?context=cs",
    "https://doi.org/10.48550/arXiv.2604.20779", "https://ar5iv.labs.arxiv.org/html/2604.20779"), "arxiv:2604.20779");
  same("https://arxiv.org/abs/cs/0112017", "https://arxiv.org/pdf/cs/0112017v1");
  assert.notEqual(normalizeUrl("https://notarxiv.org/abs/2604.20779"), "arxiv:2604.20779");
});

test("DOI links and publisher pages are one article", () => {
  same("https://doi.org/10.1145/3359174", "https://dx.doi.org/10.1145/3359174", "https://dl.acm.org/doi/10.1145/3359174",
    "https://dl.acm.org/doi/pdf/10.1145/3359174", "https://dl.acm.org/doi/abs/10.1145/3359174?download=true", "https://dl.acm.org/doi/fullHtml/10.1145/3359174/");
  same("https://doi.org/10.1007/s10664-020-09820-z", "https://link.springer.com/article/10.1007/s10664-020-09820-z#Sec2",
    "https://link.springer.com/content/pdf/10.1007/s10664-020-09820-z.pdf");
  same("https://doi.org/10.1038/s41586-024-07487-w", "https://www.nature.com/articles/s41586-024-07487-w", "https://www.nature.com/articles/s41586-024-07487-w.pdf");
  same("https://doi.org/10.1002%2Fsmr.2401", "https://onlinelibrary.wiley.com/doi/full/10.1002/smr.2401");
});

test("tracking parameters, slashes, fragments and Medium prefixes don't matter", () => {
  same("https://example.com/post", "http://www.example.com/post/?utm_source=x&fbclid=1#top", "https://example.com/post/index.html");
  same("https://example.com/p?b=2&a=1", "https://example.com/p?a=1&b=2&gclid=z");
  same("https://medium.com/@jo/my-story-0123456789ab", "https://jo.medium.com/my-story-0123456789ab?source=rss----1", "https://medium.com/p/0123456789ab");
});

test("different articles stay different", () => {
  const keys = ["https://example.com/a", "https://example.com/b", "https://example.com/?id=1", "https://example.com/?id=2",
    "http://localhost:3000/a", "http://localhost:4000/a", "https://app.example.com/#/one", "https://app.example.com/#/two"].map(normalizeUrl);
  assert.equal(new Set(keys).size, keys.length);
  for (const u of ["chrome://newtab/", "file:///tmp/a.pdf", "javascript:alert(1)", "", undefined]) assert.equal(normalizeUrl(u), null);
  assert.ok(normalizeUrl("https://doi.org/10.1/%E0%A4%A"));
});

test("the 53 preloaded articles are all distinct", () => {
  assert.equal(new Set(SEED_ARTICLES.map((a) => normalizeUrl(a.url))).size, 53);
});

test("learned aliases resolve, unless the page itself is saved", () => {
  const db = emptyDb();
  db.aliases["ieeexplore.ieee.org/document/1"] = "doi:10.1109/x.1";
  assert.equal(resolveKey(db, "https://ieeexplore.ieee.org/document/1/"), "doi:10.1109/x.1");
  assert.equal(resolveKey(db, "https://example.com/constructor"), "example.com/constructor");
});

test("save-all merges new, known and duplicate tabs", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], {}, "First", NOW);
  setStage(db.articles["a.com/1"], "read", NOW);
  db.articles["a.com/1"].notes = "keep";
  const res = mergeTabs(db, [tab("https://a.com/1?utm_source=x"), tab("https://a.com/3"), tab("https://a.com/3#x"), tab("chrome://settings")], {}, "Second", NOW + 1);
  assert.deepEqual(res, { added: 1, alreadyKnown: 1, alreadyRead: 1, topic: "Second" });
  const a = db.articles["a.com/1"];
  assert.deepEqual([a.status, a.notes, a.topics, a.addedAt], ["read", "keep", ["First", "Second"], NOW]);
  assert.equal(db.articles["a.com/3"].status, "inbox");
  assert.equal(Object.keys(db.articles).length, 3);
});

test("time read before saving counts", () => {
  const db = emptyDb(), dwell = {};
  creditTime(db, dwell, "a.com/1", 70, NOW);
  creditTime(db, dwell, "a.com/1", 60, NOW);
  creditTime(db, dwell, "a.com/2", 60, NOW);
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], dwell, "T", NOW);
  assert.equal(db.articles["a.com/1"].status, "read");
  assert.equal(db.articles["a.com/1"].autoRead, true);
  assert.equal(db.articles["a.com/2"].status, "inbox");
  assert.equal(db.articles["a.com/2"].dwellSec, 60);
  assert.deepEqual(dwell, {});
});

test("auto-read at the threshold, from Inbox and Later only", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1")], {}, "T", NOW);
  const a = db.articles["a.com/1"];
  setStage(a, "later", NOW);
  assert.equal(creditTime(db, {}, a.key, 119, NOW), false);
  assert.equal(creditTime(db, {}, a.key, 1, NOW + 5), true);
  assert.deepEqual([a.status, a.readAt, a.autoRead], ["read", NOW + 5, true]);

  // sent back by hand: needs another full threshold
  setStage(a, "later", NOW + 6);
  assert.equal(a.readAt, null);
  assert.equal(creditTime(db, {}, a.key, 100, NOW), false);
  assert.equal(creditTime(db, {}, a.key, 20, NOW), true);

  setStage(a, "skipped", NOW);
  assert.equal(creditTime(db, {}, a.key, 999, NOW), false);
  setStage(a, "inbox", NOW);
  a.dwellSec += 999;
  assert.equal(applyAutoRead(a, { autoReadMinutes: 0 }, NOW), false);
});

test("an article counts as read by coverage and pace, not by time alone", () => {
  const s = DEFAULT_SETTINGS;
  const p = (seen, words = 2300) => ({ words, seen: "1".repeat(seen) + "0".repeat(40 - seen) }); // 10 minutes
  assert.equal(looksRead(300, s, p(20)), false); // half the text
  assert.equal(looksRead(100, s, p(40)), false); // skimmed too fast
  assert.equal(looksRead(200, s, p(32)), true);
  assert.equal(looksRead(600, s, p(0)), true);   // full reading time, e.g. in the PDF
  assert.equal(looksRead(60, s, p(40, 100)), false); // too short to judge: minutes setting
  assert.equal(looksRead(120, s, p(0, 100)), true);
  assert.equal(looksRead(9999, { autoReadMinutes: 0 }, p(40)), false);
});

test("progress adds up over visits", () => {
  const first = mergeProgress(undefined, { words: 900, seen: "1100", isArticle: true }, NOW);
  assert.deepEqual(mergeProgress(first, { words: 800, seen: "0010" }, NOW + 1),
    { words: 900, seen: "1110", isArticle: true, at: NOW + 1 });
  assert.equal(mergeProgress(first, { words: 900, seen: "00001" }, NOW).seen, "00001");
  assert.throws(() => mergeProgress(undefined, { words: 1, seen: "x" }, NOW));
});

test("unsaved articles are remembered as read and keep that when saved", () => {
  const db = emptyDb(), dwell = {}, p = { words: 460, seen: "1111", isArticle: true };
  assert.equal(creditTime(db, dwell, "a.com/1", 50, NOW, p), true);
  assert.equal(creditTime(db, dwell, "a.com/2", 999, NOW, { ...p, isArticle: false }), false);
  assert.equal(applyUnsavedRead(dwell["a.com/1"], db.settings, NOW + 9, p), false);
  pruneDwell(dwell, NOW + 30 * 864e5);
  assert.deepEqual(Object.keys(dwell), ["a.com/1"]);
  mergeTabs(db, [tab("https://a.com/1")], dwell, "T", NOW + 99);
  const a = db.articles["a.com/1"];
  assert.deepEqual([a.status, a.readAt, a.autoRead], ["read", NOW, true]);
});

test("old unsaved reading time is forgotten", () => {
  const dwell = { old: { secs: 5, at: NOW - 8 * 864e5 }, recent: { secs: 5, at: NOW - 864e5 } };
  pruneDwell(dwell, NOW);
  assert.deepEqual(Object.keys(dwell), ["recent"]);
});

test("topic names come from what the titles share", () => {
  assert.equal(inferTopicName([
    "[2501.00001] Retrieval Augmented Generation for Code", "A Survey of Retrieval-Augmented Generation | Medium",
    "Why retrieval augmented generation fails - Some Blog", "Vector databases explained"]), "Retrieval Augmented Generation");
  assert.equal(inferTopicName(["Sourdough basics", "Rust lifetimes", "Tax deadlines"]), null);
  assert.equal(inferTopicName(["(2) One good article title - Medium"]), "One good article title");
});

test("a reopened topic is continued; otherwise names stay unique", () => {
  const db = emptyDb();
  const tabs = [tab("https://a.com/1", "Coral reefs bleaching"), tab("https://a.com/2", "Coral reefs recovery")];
  assert.equal(chooseTopic(db, tabs), "Coral reefs");
  mergeTabs(db, tabs, {}, "Coral reefs", NOW);
  renameTopic(db, "Coral reefs", "Reefs", NOW);
  assert.equal(chooseTopic(db, [...tabs, tab("https://a.com/3", "Other")]), "Reefs");
  renameTopic(db, "Reefs", "Coral reefs", NOW);
  const other = [tab("https://b.com/1", "Coral reefs A1"), tab("https://b.com/2", "Coral reefs B2")];
  assert.equal(chooseTopic(db, other, new Date(2026, 11, 22)), "Coral reefs (Dec 22)");
});

test("renaming onto an existing topic merges them", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1")], {}, "A", NOW);
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], {}, "B", NOW);
  renameTopic(db, "A", "B", NOW);
  assert.deepEqual(Object.keys(db.topics), ["B"]);
  assert.deepEqual(db.articles["a.com/1"].topics, ["B"]);
});

test("export and import round-trip; import merges and rejects bad data", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], {}, "A", NOW);
  setStage(db.articles["a.com/1"], "read", NOW);
  db.aliases["x.com/1"] = "doi:10.1000/1";
  const copy = JSON.parse(JSON.stringify(db));
  const fresh = emptyDb();
  assert.deepEqual(importDb(fresh, copy, NOW), { added: 2, updated: 0, invalid: 0 });
  assert.deepEqual(fresh, db);

  copy.articles["a.com/1"].updatedAt = NOW - 5;
  copy.articles["a.com/1"].status = "later";
  copy.articles["a.com/1"].notes = "from file";
  copy.articles.evil = { url: "javascript:alert(1)", title: "x" };
  assert.deepEqual(importDb(db, copy, NOW), { added: 0, updated: 2, invalid: 1 });
  assert.equal(db.articles["a.com/1"].status, "read");
  assert.equal(db.articles["a.com/1"].notes, "from file");
  assert.throws(() => importDb(db, [1]));
});

test("CSV quotes cells and defuses formulas", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1", '=HYPERLINK("x"), hi')], {}, "A", NOW);
  assert.match(toCsv(Object.values(db.articles)), /\r\n"'=HYPERLINK\(""x""\), hi",https:\/\/a\.com\/1,Inbox,A,/);
});

test("DOI suffixes normalize even before trailing slashes", () => {
  for (const suffix of ["/full/", "/abstract/", "/pdf/", "/epdf//", ".pdf/"]) {
    same("https://doi.org/10.1002/smr.2401", "https://onlinelibrary.wiley.com/doi/10.1002/smr.2401" + suffix);
  }
});

test("publisher paths with invalid DOIs still produce ordinary URL keys", () => {
  for (const path of ["example.com/doi/10.1/foo", "link.springer.com/article/10.123/foo"]) {
    assert.equal(normalizeUrl("https://" + path + "/?utm_source=x"), path);
  }
});

test("viewToParams and paramsToView round-trip full library state and validate values", () => {
  const state = { stage: "later", topic: "Agentic Coding", search: "codex", site: "openai.com", withNotes: true, sort: "title" };
  const params = viewToParams(state, "openai.com/index/codex");
  const parsed = paramsToView(params);
  assert.deepEqual(parsed, { view: state, selected: "openai.com/index/codex", hasExplicitStage: true });

  const defaults = paramsToView(new URLSearchParams());
  assert.deepEqual(defaults, {
    view: { stage: "inbox", topic: null, search: "", site: "", withNotes: false, sort: "added" },
    selected: null,
    hasExplicitStage: false
  });

  const topicOnly = paramsToView(new URLSearchParams("topic=AI&added=3&reopen=123"));
  assert.deepEqual(topicOnly, {
    view: { stage: "all", topic: "AI", search: "", site: "", withNotes: false, sort: "added" },
    selected: null,
    hasExplicitStage: false
  });

  const invalid = paramsToView(new URLSearchParams("stage=bogus&sort=bogus&notes=0"));
  assert.equal(invalid.view.stage, "inbox");
  assert.equal(invalid.view.sort, "added");
  assert.equal(invalid.view.withNotes, false);
  assert.equal(invalid.hasExplicitStage, false);
  assert.equal(OPEN_CONFIRM_THRESHOLD, 10);
});

test("closeAfterSave is removed from defaults, and old exports with it still import", () => {
  assert.equal("closeAfterSave" in DEFAULT_SETTINGS, false);
  const db = emptyDb();
  const oldExport = {
    articles: { "a.com/1": { url: "https://a.com/1", title: "Old", topics: ["Legacy"], status: "later" } },
    topics: { Legacy: { name: "Legacy", createdAt: NOW } },
    settings: { closeAfterSave: true, autoReadMinutes: 5, notifyRevisit: false }
  };
  assert.deepEqual(importDb(db, oldExport, NOW), { added: 1, updated: 0, invalid: 0 });
  assert.equal(db.articles["a.com/1"].title, "Old");
});
