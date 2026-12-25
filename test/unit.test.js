import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS, OPEN_CONFIRM_THRESHOLD, chooseTopic, createTopic, deleteTopic, emptyDb, importDb,
  inferTopicName, mergeTabs, normalizeUrl, openUrl, paramsToView, pruneTopics, renameTopic, resolveKey,
  setStage, toCsv, viewToParams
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

test("arXiv papers open as PDF, other articles at their own address", () => {
  const open = (url) => openUrl({ key: normalizeUrl(url), url });
  assert.equal(open("https://arxiv.org/abs/2604.20779"), "https://arxiv.org/pdf/2604.20779");
  assert.equal(open("https://arxiv.org/abs/2604.20779v2?context=cs"), "https://arxiv.org/pdf/2604.20779v2");
  assert.equal(open("https://arxiv.org/pdf/2604.20779v3.pdf"), "https://arxiv.org/pdf/2604.20779v3");
  assert.equal(open("https://arxiv.org/html/2604.20779v1#S3"), "https://arxiv.org/pdf/2604.20779v1");
  assert.equal(open("https://doi.org/10.48550/arXiv.2604.20779"), "https://arxiv.org/pdf/2604.20779");
  assert.equal(open("https://arxiv.org/abs/cs/0112017"), "https://arxiv.org/pdf/cs/0112017");
  assert.equal(open("https://example.com/a?x=1"), "https://example.com/a?x=1");
});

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
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], "First", NOW);
  setStage(db.articles["a.com/1"], "read", NOW);
  db.articles["a.com/1"].notes = "keep";
  const res = mergeTabs(db, [tab("https://a.com/1?utm_source=x"), tab("https://a.com/3"), tab("https://a.com/3#x"), tab("chrome://settings")], "Second", NOW + 1);
  assert.deepEqual(res, { added: 1, alreadyKnown: 1, alreadyRead: 1, topic: "Second" });
  const a = db.articles["a.com/1"];
  assert.deepEqual([a.status, a.notes, a.topics, a.addedAt], ["read", "keep", ["First", "Second"], NOW]);
  assert.equal(db.articles["a.com/3"].status, "inbox");
  assert.equal(Object.keys(db.articles).length, 3);
});

test("a newly saved page starts unread with no reading time", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1")], "T", NOW);
  const a = db.articles["a.com/1"];
  assert.deepEqual([a.status, a.dwellSec, a.readAt], ["inbox", 0, null]);
});

test("only setStage marks an article read, and moving it back clears the date", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1")], "T", NOW);
  const a = db.articles["a.com/1"];
  setStage(a, "read", NOW + 5);
  assert.deepEqual([a.status, a.readAt], ["read", NOW + 5]);
  setStage(a, "later", NOW + 6);
  assert.deepEqual([a.status, a.readAt], ["later", null]);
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
  mergeTabs(db, tabs, "Coral reefs", NOW);
  renameTopic(db, "Coral reefs", "Reefs", NOW);
  assert.equal(chooseTopic(db, [...tabs, tab("https://a.com/3", "Other")]), "Reefs");
  renameTopic(db, "Reefs", "Coral reefs", NOW);
  const other = [tab("https://b.com/1", "Coral reefs A1"), tab("https://b.com/2", "Coral reefs B2")];
  assert.equal(chooseTopic(db, other, new Date(2026, 11, 22)), "Coral reefs (Dec 22)");
});

test("renaming onto an existing topic merges them", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1")], "A", NOW);
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], "B", NOW);
  renameTopic(db, "A", "B", NOW);
  assert.deepEqual(Object.keys(db.topics), ["B"]);
  assert.deepEqual(db.articles["a.com/1"].topics, ["B"]);
});

test("export and import round-trip; import merges and rejects bad data", () => {
  const db = emptyDb();
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], "A", NOW);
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
  mergeTabs(db, [tab("https://a.com/1", '=HYPERLINK("x"), hi')], "A", NOW);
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
  assert.deepEqual(parsed, { view: state, selected: "openai.com/index/codex" });

  const defaults = paramsToView(new URLSearchParams());
  assert.deepEqual(defaults, {
    view: { stage: "later", topic: null, search: "", site: "", withNotes: false, sort: "added" },
    selected: null
  });

  const topicOnly = paramsToView(new URLSearchParams("topic=AI&added=3&reopen=123"));
  assert.deepEqual(topicOnly, {
    view: { stage: "all", topic: "AI", search: "", site: "", withNotes: false, sort: "added" },
    selected: null
  });

  const invalid = paramsToView(new URLSearchParams("stage=bogus&sort=bogus&notes=0"));
  assert.equal(invalid.view.stage, "later");
  assert.equal(invalid.view.sort, "added");
  assert.equal(invalid.view.withNotes, false);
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

test("createTopic creates a persistent collection that survives pruneTopics", () => {
  const db = emptyDb();
  assert.equal(createTopic(db, "   ", NOW), null);
  assert.equal(createTopic(db, "  Reading List  ", NOW), "Reading List");
  assert.equal(db.topics["Reading List"].persistent, true);
  assert.equal(db.topics["Reading List"].createdAt, NOW);

  mergeTabs(db, [tab("https://a.com/1")], "Temp", NOW + 1);
  delete db.articles["a.com/1"];
  pruneTopics(db);
  assert.equal("Temp" in db.topics, false);
  assert.equal("Reading List" in db.topics, true);
});

test("renameTopic preserves persistent flag on rename and merge", () => {
  const db = emptyDb();
  createTopic(db, "ColA", NOW);
  renameTopic(db, "ColA", "ColB", NOW + 1);
  assert.equal("ColA" in db.topics, false);
  assert.equal(db.topics.ColB.persistent, true);

  mergeTabs(db, [tab("https://a.com/1")], "Existing", NOW + 2);
  assert.equal(db.topics.Existing.persistent, undefined);
  renameTopic(db, "ColB", "Existing", NOW + 3);
  assert.equal("ColB" in db.topics, false);
  assert.equal(db.topics.Existing.persistent, true);
});

test("deleteTopic removes topic from db.topics and articles and returns undo info", () => {
  const db = emptyDb();
  assert.equal(deleteTopic(db, "Missing", NOW), null);
  createTopic(db, "Col", NOW);
  mergeTabs(db, [tab("https://a.com/1"), tab("https://a.com/2")], "Col", NOW + 1);
  mergeTabs(db, [tab("https://a.com/1")], "Other", NOW + 2);

  const deleted = deleteTopic(db, "Col", NOW + 10);
  assert.deepEqual(deleted, {
    topic: { name: "Col", createdAt: NOW, persistent: true },
    keys: ["a.com/1", "a.com/2"]
  });
  assert.equal("Col" in db.topics, false);
  assert.deepEqual(db.articles["a.com/1"].topics, ["Other"]);
  assert.deepEqual(db.articles["a.com/2"].topics, []);
  assert.equal(db.articles["a.com/1"].updatedAt, NOW + 10);
  assert.equal(db.articles["a.com/2"].updatedAt, NOW + 10);
});

test("importDb round-trips empty persistent collections", () => {
  const db = emptyDb();
  createTopic(db, "Empty Collection", NOW);
  mergeTabs(db, [tab("https://a.com/1")], "AI", NOW + 1);
  const exported = JSON.parse(JSON.stringify(db));
  exported.topics.Transient = { name: "Transient", createdAt: NOW + 2 };

  const fresh = emptyDb();
  assert.deepEqual(importDb(fresh, exported, NOW + 10), { added: 1, updated: 0, invalid: 0 });
  assert.deepEqual(fresh.topics["Empty Collection"], { name: "Empty Collection", createdAt: NOW, persistent: true });
  assert.equal("Transient" in fresh.topics, false);
  pruneTopics(fresh);
  assert.equal("Empty Collection" in fresh.topics, true);
});
