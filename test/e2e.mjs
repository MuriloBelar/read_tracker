// Drives the extension in the installed Google Chrome with a throwaway profile.
import http from "node:http";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";

const EXT = new URL("../extension", import.meta.url).pathname;
const SHOTS = process.env.SHOTS;
const body = "<p>" + "Glacier melt is studied by measuring ice thickness, and this sentence pads the article. ".repeat(12) + "</p>";
const pages = {
  "/a": ["Glacier melt rates in the Alps", `<article><h2 id=s1>One</h2>${body}<a href="#s1">jump</a><a href="javascript:alert(1)">bad</a><img src=x onerror="window.pwned=1"><script>window.pwned=1</script>${body}</article>`],
  "/b": ["Glacier melt and sea level", body],
  "/c": ["Measuring glacier melt from space", body],
  "/d": ["Unrelated page", body],
  "/doi": ["Landing page", body, '<meta name="citation_doi" content="10.1234/landing.1">']
};
const server = http.createServer((req, res) => {
  const p = pages[req.url.split("?")[0]];
  res.writeHead(p ? 200 : 404, { "content-type": "text/html" });
  res.end(p ? `<!doctype html><title>${p[0]}</title>${p[2] || ""}<h1>${p[0]}</h1>${p[1]}` : "");
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const site = `http://127.0.0.1:${server.address().port}`;
const keyOf = (p) => site.slice(7) + p;

const browser = await puppeteer.launch({
  channel: "chrome", headless: !process.env.HEADED, pipe: true, enableExtensions: [EXT],
  defaultViewport: { width: 1280, height: 860 }
});
const errors = [];
try {
  const target = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("background.js"));
  const sw = await target.worker();
  const db = () => sw.evaluate(async () => (await chrome.storage.local.get("db")).db);
  const until = async (what, fn) => {
    for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
    throw new Error("Timed out: " + what);
  };
  const step = (s) => console.log("✔ " + s);
  const badge = (path) => sw.evaluate(async (u) => {
    const t = (await chrome.tabs.query({})).find((x) => x.url === u);
    return t && chrome.action.getBadgeText({ tabId: t.id });
  }, site + path);
  const open = async (path) => {
    const p = await browser.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(path.startsWith("chrome") ? path : site + path);
    return p;
  };
  const extId = await sw.evaluate(() => chrome.runtime.id);
  const tabInfo = (urlMatch) => sw.evaluate(async (u) => {
    const t = (await chrome.tabs.query({})).find((x) => (x.url || x.pendingUrl || "").startsWith(u));
    return t ? { id: t.id, windowId: t.windowId, url: t.url } : null;
  }, urlMatch);
  const openPopupFor = async (urlMatch) => {
    const t = await until("tab for popup " + urlMatch, () => tabInfo(urlMatch));
    const p = await browser.newPage();
    await p.setViewport({ width: 400, height: 600 });
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(`chrome-extension://${extId}/popup.html?tabId=${t.id}&windowId=${t.windowId}`);
    await p.waitForFunction(() => document.getElementById("app").getAttribute("aria-busy") === "false");
    return p;
  };
  const popupLayout = async (page, selectors) => {
    const layout = await page.evaluate((selectors) => {
      const visible = (selector) => {
        const node = document.querySelector(selector);
        const r = node.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight &&
          r.left >= 0 && r.right <= innerWidth && (hit === node || node.contains(hit));
      };
      return {
        actions: selectors.map(visible),
        overflow: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight
      };
    }, selectors);
    assert.deepEqual(layout, { actions: selectors.map(() => true), overflow: false }, `popup actions visible: ${selectors}`);
  };
  const popupThemes = async (page, selectors, name) => {
    for (const theme of ["light", "dark"]) {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: theme }]);
      await popupLayout(page, selectors);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/popup-${name}-${theme}.png` });
    }
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  };
  const nativePopup = async (page, expectedStatus, selectors, name, { undoSave = false } = {}) => {
    await page.bringToFront();
    await sw.evaluate(() => chrome.action.openPopup());
    const target = await browser.waitForTarget((t) => t.type() === "page" && t.url() === `chrome-extension://${extId}/popup.html`);
    // Use CDP directly: target.page() would apply the test browser's 1280px
    // viewport and conceal problems with Chrome's real automatic popup sizing.
    const session = await target.createCDPSession();
    const evaluate = async (expression) => (await session.send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
    await until("native popup ready", () => evaluate('document.getElementById("app")?.getAttribute("aria-busy") === "false"'));
    assert.match(await evaluate('document.querySelector(".status").textContent'), expectedStatus);
    for (const theme of ["light", "dark"]) {
      await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      const layout = await evaluate(`(() => {
        const selectors = ${JSON.stringify(selectors)};
        return { width: innerWidth, visible: selectors.map(selector => {
          const node = document.querySelector(selector);
          const r = node.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth &&
            r.top >= 0 && r.bottom <= innerHeight + 1 && (hit === node || node.contains(hit));
        }) };
      })()`);
      assert.ok(layout.width >= 320 && layout.width <= 400);
      assert.deepEqual(layout.visible, selectors.map(() => true), `native ${name} popup actions visible in ${theme}`);
      if (SHOTS) {
        const { data } = await session.send("Page.captureScreenshot");
        await writeFile(`${SHOTS}/native-${name}-${theme}.png`, Buffer.from(data, "base64"));
      }
    }
    if (undoSave) {
      await evaluate('document.getElementById("remove-btn").click()');
      await until("native save undone", () => evaluate('document.querySelector(".status").textContent === "Removed from library"'));
    }
    await session.send("Page.close");
    await until("native popup closed", () => !browser.targets().includes(target));
  };
  const pickAndSave = async (urlMatch, urlsToTick, { close }) => {
    const pop = await openPopupFor(urlMatch);
    await pop.click("#choose-tabs");
    await pop.waitForSelector(".tab-check");
    const checks = await pop.$$eval(".tab-check", (els) => els.map((c) => ({ checked: c.checked, url: c.closest("label").title })));
    assert.ok(checks.every((c) => !c.checked), "all tab checkboxes must start unticked");
    assert.equal(await pop.$eval("#save-selected", (b) => b.disabled), true);
    assert.equal(await pop.$eval("#save-close-selected", (b) => b.disabled), true);
    await popupThemes(pop, ["#open-library", "#save-selected", "#save-close-selected"], "picker");
    await pop.evaluate((wanted) => {
      for (const cb of document.querySelectorAll(".tab-check")) {
        if (wanted.includes(cb.closest("label").title)) cb.click();
      }
    }, urlsToTick);
    const n = urlsToTick.length;
    const [saveText, saveDis, closeText, closeDis] = await pop.evaluate(() => [
      document.getElementById("save-selected").textContent,
      document.getElementById("save-selected").disabled,
      document.getElementById("save-close-selected").textContent,
      document.getElementById("save-close-selected").disabled
    ]);
    assert.deepEqual([saveText, saveDis, closeText, closeDis], [`Save ${n}`, false, `Save ${n} and close tabs`, false]);
    await pop.click(close ? "#save-close-selected" : "#save-selected");
    await until("popup closed", () => pop.isClosed());
  };

  await until("seed", async () => Object.keys((await db())?.articles || {}).length === 53);
  assert.ok(Object.values((await db()).articles).every((a) => a.status === "later"));
  assert.equal(await sw.evaluate(() => chrome.action.onClicked.hasListeners()), false);
  step("53 articles preloaded in Later and old click-to-save-all listener is gone");

  await sw.evaluate(() => {
    globalThis.sent = [];
    chrome.idle.queryState = async () => "active"; // whoever runs this may be away from the keyboard
    const real = chrome.notifications.create.bind(chrome.notifications);
    chrome.notifications.create = (o) => { sent.push(o); return real(o); };
  });

  // 1. Clicking icon (popup) saves ONLY current page, leaves all tabs open, allows topic edit + Remove, and quick close saves once
  const tabA = await open("/a");
  const tabB = await open("/b?utm_source=x");
  const tabC = await open("/c");
  const tabD = await open("/d");
  const tabsBeforePopup = (await browser.pages()).length;
  const popD = await openPopupFor(site + "/d");
  assert.equal(Object.keys((await db()).articles).length, 54);
  assert.ok((await db()).articles[keyOf("/d")]);
  assert.equal((await db()).articles[keyOf("/a")], undefined);
  assert.equal((await db()).articles[keyOf("/b")], undefined);
  assert.equal((await db()).articles[keyOf("/c")], undefined);
  assert.equal((await browser.pages()).length, tabsBeforePopup + 1); // no tabs closed (only popup added)
  assert.equal(await popD.$eval(".page-title", (el) => el.textContent), "Unrelated page");
  assert.match(await popD.$eval(".status", (el) => el.textContent), /Saved to Inbox/);
  assert.match(await popD.$eval("#read-marker", (el) => el.textContent), /Not read yet/);
  await popupThemes(popD, ["#open-library", "#choose-tabs", "#remove-btn", "#topic-input"], "saved");
  await popD.setViewport({ width: 320, height: 480 });
  await popupLayout(popD, ["#open-library", "#choose-tabs", "#remove-btn", "#topic-input"]);
  await popD.setViewport({ width: 400, height: 600 });
  assert.equal(await popD.$eval("#topic-input", (el) => el.value), "Single saves");
  assert.ok(await popD.$$eval("#topic-names option", (opts) => opts.some((o) => /Agentic/.test(o.value))));
  step("saved popup actions fit light, dark and narrow layouts");

  // A long tab list scrolls independently; actions stay visible. Pinned tabs and
  // tabs in another window cannot be saved or closed through this picker.
  const cInfo = await tabInfo(site + "/c");
  await sw.evaluate((id) => chrome.tabs.update(id, { pinned: true }), cInfo.id);
  const extraTabs = [];
  for (let i = 0; i < 8; i++) {
    const page = await open(`/a?layout=${i}`);
    await page.evaluate(() => { document.title = "A long article title about choosing what to read, with enough detail to wrap onto several lines"; });
    extraTabs.push(page);
  }
  const otherWindow = await sw.evaluate((url) => chrome.windows.create({ url, focused: false }), site + "/a?outside=1");
  await popD.bringToFront();
  await popD.click("#choose-tabs");
  await popD.waitForSelector("#select-all");
  const pickerUrls = await popD.$$eval(".tab-item", (rows) => rows.map((row) => row.title));
  assert.ok(!pickerUrls.includes(site + "/c"));
  assert.ok(!pickerUrls.includes(site + "/a?outside=1"));
  await popupThemes(popD, ["#open-library", "#save-selected", "#save-close-selected"], "long-picker");
  await popD.setViewport({ width: 320, height: 480 });
  await popupLayout(popD, ["#open-library", "#save-selected", "#save-close-selected"]);
  await popD.focus("#select-all");
  await popD.keyboard.press("Space");
  assert.ok(await popD.$$eval(".tab-check", (checks) => checks.every((check) => check.checked)));
  await popD.click(".tab-check");
  assert.equal(await popD.$eval("#select-all", (check) => check.indeterminate), true);
  const noSelectionBefore = await db();
  const dWindow = (await tabInfo(site + "/d")).windowId;
  const ignoredSelection = await popD.evaluate(async ({ windowId, excluded }) => {
    const noIds = await chrome.runtime.sendMessage({ type: "saveSelectedTabs", windowId, close: true });
    const invalidIds = await chrome.runtime.sendMessage({ type: "saveSelectedTabs", windowId, tabIds: excluded, close: true });
    const removedApi = await chrome.runtime.sendMessage({ type: "saveWindow", windowId, close: true });
    return { noIds, invalidIds, removedApi };
  }, { windowId: dWindow, excluded: [cInfo.id, otherWindow.tabs[0].id] });
  assert.equal(ignoredSelection.noIds.result.added, 0);
  assert.equal(ignoredSelection.invalidIds.result.added, 0);
  assert.match(ignoredSelection.removedApi.error, /Unknown request/);
  assert.deepEqual((await db()).articles, noSelectionBefore.articles);
  assert.ok(await tabInfo(site + "/c"));
  assert.ok(await tabInfo(site + "/a?outside=1"));
  await sw.evaluate((id) => chrome.windows.remove(id), otherWindow.id);
  for (const page of extraTabs) await page.close();
  await sw.evaluate((id) => chrome.tabs.update(id, { pinned: false }), cInfo.id);
  await popD.click("#picker-back");
  assert.equal(await popD.$eval("#choose-tabs", (node) => node === document.activeElement), true);
  await popD.setViewport({ width: 400, height: 600 });
  step("long picker keeps actions visible and ignores pinned, other-window and unselected tabs");
  await popD.evaluate(() => {
    const i = document.getElementById("topic-input");
    i.value = "Quick topic";
    i.dispatchEvent(new Event("change"));
  });
  await until("popup topic edited", async () => (await db()).articles[keyOf("/d")]?.topics.includes("Quick topic"));
  assert.equal((await db()).topics["Single saves"], undefined);
  await popD.click("#remove-btn");
  await until("popup removed", async () => !(await db()).articles[keyOf("/d")]);
  assert.equal(await popD.$("#remove-btn"), null);
  await popD.close();

  // Quick close: opening and closing popup immediately still saves exactly once
  const dInfo = await tabInfo(site + "/d");
  await nativePopup(tabD, /Saved to Inbox/, ["#open-library", "#choose-tabs", "#remove-btn", "#topic-input"], "saved", { undoSave: true });
  assert.equal(Object.keys((await db()).articles).length, 53);
  const quickPop = await browser.newPage();
  quickPop.on("pageerror", (e) => errors.push(e.message));
  await quickPop.goto(`chrome-extension://${extId}/popup.html?tabId=${dInfo.id}&windowId=${dInfo.windowId}`, { waitUntil: "domcontentloaded" });
  await quickPop.close();
  await until("quick close saved", async () => Boolean((await db()).articles[keyOf("/d")]));
  assert.equal(Object.keys((await db()).articles).length, 54);
  assert.equal((await browser.pages()).length, tabsBeforePopup);
  await sw.evaluate(async (k) => {
    const { db: d } = await chrome.storage.local.get("db");
    delete d.articles[k];
    delete d.topics["Single saves"];
    await chrome.storage.local.set({ db: d });
  }, keyOf("/d"));
  step("popup saves only current page, closes nothing, edits topic, removes, and quick close saves once");

  // Unsaveable pages: chrome:// and extension's own pages
  const chromePage = await open("chrome://version");
  const popChrome = await openPopupFor("chrome://version");
  assert.match(await popChrome.$eval(".status", (el) => el.textContent), /can’t be saved/i);
  assert.equal(await popChrome.$("#remove-btn"), null);
  await popupThemes(popChrome, ["#open-library", "#choose-tabs"], "unsaveable");
  await popChrome.close();
  await nativePopup(chromePage, /can’t be saved/, ["#open-library", "#choose-tabs"], "unsaveable");
  await chromePage.close();

  const ownLib = await open(`chrome-extension://${extId}/library.html`);
  const popOwn = await openPopupFor(`chrome-extension://${extId}/library.html`);
  assert.match(await popOwn.$eval(".status", (el) => el.textContent), /can’t be saved/i);
  assert.equal(await popOwn.$("#remove-btn"), null);
  await popOwn.close();
  await ownLib.close();
  assert.equal(Object.keys((await db()).articles).length, 53);
  step("unsaveable chrome:// and extension pages are rejected plainly");

  // 2. Explicit multi-tab selection: "Save N" leaves tabs open; "Save N and close tabs" closes only ticked tabs; unticked tab /d untouched
  await pickAndSave(site + "/a", [site + "/a", site + "/b?utm_source=x", site + "/c"], { close: false });
  const lib = await (await browser.waitForTarget((t) => t.url().includes("library.html"))).page();
  lib.on("pageerror", (e) => errors.push(e.message));
  await lib.waitForSelector(".row");
  assert.equal(await lib.$$eval(".row", (r) => r.length), 3);
  assert.equal(await lib.$eval(".topic-name", (i) => i.value), "Glacier melt");
  assert.equal((await db()).articles[keyOf("/b")].status, "inbox");
  assert.equal((await db()).articles[keyOf("/d")], undefined); // unticked tab was NOT saved
  assert.equal((await browser.pages()).filter((p) => p.url().startsWith(site)).length, 4); // all 4 tabs stayed open
  assert.equal(await lib.$("#toast button"), null); // no Reopen tabs button when tabs were not closed

  const unreadBefore = (await db()).articles[keyOf("/b")];
  const popUnread = await openPopupFor(site + "/b");
  assert.match(await popUnread.$eval("#read-marker", (node) => node.textContent), /Not read yet/);
  assert.equal(await popUnread.$eval("#existing-stage", (node) => node.textContent), "Inbox");
  assert.equal(await popUnread.$("#remove-btn"), null);
  assert.deepEqual({ ...(await db()).articles[keyOf("/b")], dwellSec: unreadBefore.dwellSec }, unreadBefore);
  await popUnread.close();

  await pickAndSave(site + "/a", [site + "/a", site + "/b?utm_source=x", site + "/c"], { close: true });
  await until("only ticked tabs closed", async () => (await browser.pages()).filter((p) => p.url().startsWith(site)).length === 1);
  assert.equal((await browser.pages()).find((p) => p.url().startsWith(site)).url(), site + "/d"); // unticked /d stayed open
  assert.equal((await db()).articles[keyOf("/d")], undefined); // unticked /d still not saved
  await lib.bringToFront();
  await lib.waitForFunction(() => document.querySelector("#toast button")?.textContent === "Reopen tabs");
  await tabD.close();
  // Keep clean state for subsequent tests (remove Single saves topic created when popup first opened /a)
  await sw.evaluate(async (k) => {
    const { db: d } = await chrome.storage.local.get("db");
    d.articles[k].topics = d.articles[k].topics.filter((t) => t !== "Single saves");
    delete d.topics["Single saves"];
    await chrome.storage.local.set({ db: d });
  }, keyOf("/a"));
  step("Choose tabs to save leaves unticked tabs alone; Save N keeps open; Save N and close tabs closes only ticked tabs");
  if (SHOTS) await lib.screenshot({ path: SHOTS + "/topic.png" });

  // reading time -> auto-read
  await sw.evaluate(() => chrome.runtime.id);
  const libEval = (type, payload) => lib.evaluate((m) => chrome.runtime.sendMessage(m), { type, ...payload });
  await libEval("setSettings", { settings: { autoReadMinutes: 0.05 } });
  // most of the usual reading time was already spent on an earlier visit
  await sw.evaluate(async (k) => {
    const { db: d } = await chrome.storage.local.get("db");
    d.articles[k].dwellSec = 80;
    await chrome.storage.local.set({ db: d });
  }, keyOf("/a"));
  const a = await open("/a");
  assert.equal(await until("saved badge", () => badge("/a")), "•");
  await new Promise((r) => setTimeout(r, 3500));
  await sw.evaluate(() => chrome.alarms.onAlarm.dispatch({ name: "tick" }));
  await until("auto-read", async () => (await db()).articles[keyOf("/a")].status === "read");
  assert.equal((await db()).articles[keyOf("/a")].autoRead, true);
  await until("read badge", async () => await badge("/a") === "✓");
  assert.equal((await db()).articles[keyOf("/b")].status, "inbox");
  step("reading past the threshold marks the page read and shows ✓");
  await a.close();
  await libEval("setSettings", { settings: { autoReadMinutes: 2 } });

  const session = await lib.createCDPSession();
  const pagehideCount = async () => (await session.send("Runtime.evaluate", {
    expression: "getEventListeners(window).pagehide?.length || 0", includeCommandLineAPI: true
  })).result.value;
  const baseline = await pagehideCount();

  // notes from the library
  await lib.bringToFront();
  await lib.click(`.row[data-key="${keyOf("/a")}"] .actions button.link`);
  await lib.type("textarea.notes-edit", "ice gets thin");
  assert.equal(await pagehideCount(), baseline + 1);
  await lib.$eval("textarea.notes-edit", (t) => t.blur());
  await until("note", async () => (await db()).articles[keyOf("/a")].notes === "ice gets thin");
  assert.equal(await pagehideCount(), baseline);
  await session.detach();
  step("notes save and release the pagehide listener on blur");

  // leaving a field by clicking a button must not lose that click
  await lib.waitForFunction(() => !document.querySelector("textarea.notes-edit"));
  const rowC = `.row[data-key="${keyOf("/c")}"]`;
  await lib.evaluate((s) => [...document.querySelectorAll(s + " .link")].find((b) => b.textContent === "Add note").click(), rowC);
  await lib.type("textarea.notes-edit", "from orbit");
  await lib.click(rowC + " .stage:nth-child(2)", { delay: 150 });
  await until("note and click", async () => {
    const c = (await db()).articles[keyOf("/c")];
    return c.notes === "from orbit" && c.status === "later";
  });
  await lib.waitForFunction((s) => document.querySelector(s + " .notes")?.textContent === "from orbit", {}, rowC);
  step("typing a note, then clicking a stage, keeps both");

  // revisit
  await sw.evaluate(() => { sent.length = 0; });
  const again = await open("/a?utm_campaign=z");
  const n = await until("notification", () => sw.evaluate(() => sent[0]));
  assert.match(n.title, /^You already read this on /);
  assert.match(n.message, /Glacier melt rates in the Alps · Glacier melt · ice gets thin/);
  await again.reload();
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await sw.evaluate(() => sent.length), 1);
  await again.close();
  step("reopening a read page (URL variant) notifies once, with topic and notes");

  // Popup on already-saved read article shows read marker, stage, topics, notes, changes nothing, and has no Remove button
  const readBefore = (await db()).articles[keyOf("/a")];
  const savedTab = await open("/a");
  const popExisting = await openPopupFor(site + "/a");
  assert.match(await popExisting.$eval(".status", (el) => el.textContent), /Already in your library/);
  assert.match(await popExisting.$eval("#read-marker", (el) => el.textContent), /✓ Already read/);
  assert.equal(await popExisting.$eval("#existing-stage", (el) => el.textContent), "Read");
  assert.equal(await popExisting.$eval("#existing-topics", (el) => el.textContent), "Glacier melt");
  assert.equal(await popExisting.$eval("#existing-notes", (el) => el.textContent), "ice gets thin");
  assert.equal(await popExisting.$("#remove-btn"), null);
  await popupThemes(popExisting, ["#open-library", "#choose-tabs"], "existing");
  assert.deepEqual({ ...(await db()).articles[keyOf("/a")], dwellSec: readBefore.dwellSec }, readBefore);
  await popExisting.click("#open-library");
  await until("Open library closes popup", () => popExisting.isClosed());
  assert.ok(await sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].url.includes("library.html")));
  await savedTab.close();
  step("popup on already-saved page shows read marker, stage, topics, notes, changes nothing, and hides Remove");

  // stages by click, by key, undo
  await lib.bringToFront();
  const status = async (p) => (await db()).articles[keyOf(p)].status;
  await lib.evaluate((k) => [...document.querySelectorAll(`.row[data-key="${k}"] .stage`)].find((b) => b.textContent === "Later").click(), keyOf("/b"));
  await until("later", async () => await status("/b") === "later");
  await lib.click(`.row[data-key="${keyOf("/b")}"] .meta`);
  await lib.keyboard.press("x");
  await until("skipped", async () => await status("/b") === "skipped");
  await lib.waitForFunction(() => /Skipped/.test(document.getElementById("toast").textContent));
  await libEval("setNotes", { key: keyOf("/b"), notes: "after move" });
  const editedAt = (await db()).articles[keyOf("/b")].updatedAt;
  await lib.keyboard.press("z");
  await until("undo", async () => await status("/b") === "later");
  assert.equal((await db()).articles[keyOf("/b")].notes, "after move");
  assert.equal((await db()).articles[keyOf("/b")].updatedAt, editedAt);
  step("undo restores the stage and keeps later edits");

  // rename, add topic, delete + undo
  await lib.evaluate(() => { const i = document.querySelector(".topic-name"); i.focus(); i.value = "Ice"; i.blur(); });
  await until("rename", async () => (await db()).topics.Ice && !(await db()).topics["Glacier melt"]);
  await lib.waitForFunction(() => document.querySelector(".topic-name")?.value === "Ice" && document.querySelectorAll(".row").length === 3);
  await lib.type(`.row[data-key="${keyOf("/c")}"] .add-topic`, "Space\n");
  await until("topic added", async () => (await db()).articles[keyOf("/c")].topics.includes("Space"));
  await lib.waitForFunction(() => [...document.querySelectorAll(".chip-name")].some((c) => c.textContent === "Space"));
  await lib.evaluate((k) => [...document.querySelectorAll(`.row[data-key="${k}"] .link`)].find((b) => b.textContent === "Delete").click(), keyOf("/c"));
  await until("deleted", async () => !(await db()).articles[keyOf("/c")] && !(await db()).topics.Space);
  await lib.waitForFunction(() => /Deleted/.test(document.getElementById("toast").textContent));
  await lib.click("#toast button");
  await until("restored", async () => (await db()).articles[keyOf("/c")] && (await db()).topics.Space);
  step("topics can be renamed, added and pruned; delete can be undone");

  // DOI alias
  await sw.evaluate(() => {
    const execute = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = async (options) => {
      chrome.scripting.executeScript = execute;
      await new Promise((resolve) => { globalThis.releaseLookup = resolve; });
      return execute(options);
    };
  });
  const landing = await open("/doi");
  await until("pending lookup", () => sw.evaluate(() => !!globalThis.releaseLookup));
  try {
    const edit = libEval("setNotes", { key: keyOf("/b"), notes: "during lookup" });
    await until("edit during lookup", async () => (await db()).articles[keyOf("/b")].notes === "during lookup");
    await edit;
  } finally {
    await sw.evaluate(() => globalThis.releaseLookup());
  }
  await until("alias", async () => (await db()).aliases[keyOf("/doi")] === "doi:10.1234/landing.1");
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.commands.onCommand.dispatch("save-page", t);
  });
  await until("saved by doi", async () => (await db()).articles["doi:10.1234/landing.1"]);
  assert.equal(await until("doi badge", () => badge("/doi")), "•");
  await landing.close();
  step("a page declaring a DOI is saved under it; single-page save works");

  // reading view
  const reader = await open(`chrome-extension://${new URL(lib.url()).host}/reader.html?key=${encodeURIComponent(keyOf("/a"))}`);
  await reader.waitForFunction(() => document.querySelector("#content p"));
  const r = await reader.evaluate(() => ({
    text: document.querySelector("#content").textContent.length, scripts: document.querySelectorAll("#content script, #content [onerror], #content a[href^=javascript]").length,
    pwned: window.pwned, jump: document.querySelector("#content a")?.getAttribute("href")
  }));
  assert.ok(r.text > 500);
  assert.deepEqual([r.scripts, r.pwned, r.jump], [0, undefined, "#article-s1"]);
  if (SHOTS) await reader.screenshot({ path: SHOTS + "/reader.png" });
  await reader.close();
  step("reading view shows clean, sanitised text");

  // reopen topic, save it again via Choose tabs to save
  await lib.bringToFront();
  await lib.evaluate(() => [...document.querySelectorAll("#heading button")].find((b) => b.textContent === "Open all 3").click());
  await until("reopened", async () => (await browser.pages()).filter((p) => p.url().startsWith(site)).length === 3);
  const popReopen = await openPopupFor(site + "/a");
  await popReopen.click("#choose-tabs");
  await popReopen.waitForSelector("#select-all");
  await popReopen.click("#select-all");
  await popReopen.click("#save-close-selected");
  await until("popup closed after reopen", () => popReopen.isClosed());
  await until("closed again", async () => !(await browser.pages()).some((p) => p.url().startsWith(site)));
  assert.deepEqual(Object.keys((await db()).topics).filter((t) => !/^Agentic/.test(t)).sort(), ["Ice", "Single saves", "Space"]);
  step("a topic reopens in one click, and saving it again continues the same topic");

  // search and overview
  await lib.goto(lib.url().split("?")[0]);
  await lib.waitForSelector(".row");
  if (SHOTS) {
    await lib.evaluate(() => [...document.querySelectorAll("#stages .nav")][1].click());
    await lib.screenshot({ path: SHOTS + "/later.png" });
    await lib.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
    await lib.click(".row .meta");
    await lib.screenshot({ path: SHOTS + "/dark.png" });
    await lib.click("#open-settings");
    await lib.screenshot({ path: SHOTS + "/settings.png" });
    await lib.keyboard.press("Escape");
  }
  await lib.evaluate(() => [...document.querySelectorAll("#stages .nav")].at(-1).click());
  await lib.type("#search", "ice gets");
  await lib.waitForFunction(() => document.querySelectorAll(".row").length === 1);
  step("search finds notes");

  await lib.evaluate(() => {
    const search = document.querySelector("#search");
    search.value = "";
    search.dispatchEvent(new Event("input"));
    document.querySelector('#topics [title="Space"]').click();
    const name = document.querySelector(".topic-name");
    name.focus();
    name.value = "Orbit";
    name.blur();
    document.querySelector('#topics [title="Ice"]').click();
  });
  await lib.waitForSelector('#topics [title="Orbit"]');
  assert.equal(await lib.$eval(".topic-name", (i) => i.value), "Ice");
  await lib.click('#topics [title="Orbit"]');
  await lib.click('.chip-x[aria-label="Remove from Orbit"]');
  await lib.waitForSelector('#topics [title="All topics"].on');
  assert.equal(await lib.$$eval(".row", (rows) => rows.length), 57);
  assert.equal(await lib.$eval("#stages .on .count", (n) => n.textContent), "57");
  step("renaming respects navigation and pruning a topic restores the list and counts");

  await lib.select("#site", "127.0.0.1");
  await libEval("remove", { keys: [keyOf("/a"), keyOf("/b"), keyOf("/c"), "doi:10.1234/landing.1"] });
  await lib.waitForFunction(() => document.querySelector("#site").value === "");
  assert.equal(await lib.$$eval(".row", (rows) => rows.length), 53);
  step("pruning the selected site restores all remaining articles");

  // Item 6: keyboard shortcuts reachable without scrolling and via '?'
  for (const p of await browser.pages()) if (p !== lib) await p.close();
  await lib.bringToFront();
  const seedTopic = await lib.$eval("#topics .nav:nth-child(2)", (b) => b.title);
  await lib.click(`#topics [title="${seedTopic}"]`);
  await lib.waitForSelector(".progress");
  for (const width of [1280, 600]) {
    await lib.setViewport({ width, height: 860 });
    await lib.evaluate(() => window.scrollTo(0, 0));
    const layout = await lib.evaluate(() => {
      const btn = document.getElementById("open-shortcuts").getBoundingClientRect();
      const list = document.getElementById("list").getBoundingClientRect();
      const overlaps = btn.left < list.right && btn.right > list.left && btn.top < list.bottom && btn.bottom > list.top;
      return { visible: btn.top >= 0 && btn.bottom <= window.innerHeight && btn.width > 0, overlaps };
    });
    assert.equal(layout.visible, true, `shortcuts button visible without scrolling at ${width}px`);
    assert.equal(layout.overlaps, false, `shortcuts button does not cover list at ${width}px`);
  }
  await lib.setViewport({ width: 1280, height: 860 });
  await lib.keyboard.press("?");
  await lib.waitForFunction(() => document.getElementById("shortcuts").open);
  assert.match(await lib.$eval("#shortcuts", (d) => d.textContent), /Move selection/);
  await lib.keyboard.press("?");
  await lib.waitForFunction(() => !document.getElementById("shortcuts").open);
  await lib.click("#open-shortcuts");
  await lib.waitForFunction(() => document.getElementById("shortcuts").open);
  await lib.keyboard.press("Escape");
  await lib.waitForFunction(() => !document.getElementById("shortcuts").open);
  step("shortcuts are reachable without scrolling and toggle with ?");

  // Item 2: cross-stage search empty state
  await lib.click('#topics [title="All topics"]');
  await lib.evaluate(() => document.querySelectorAll("#stages .nav")[0].click()); // Inbox (empty)
  await lib.type("#search", "Codex");
  await lib.waitForSelector(".empty button");
  assert.match(await lib.$eval(".empty", (e) => e.textContent), /1 match in other stages/);
  await lib.click(".empty button");
  await lib.waitForFunction(() => document.querySelectorAll(".row").length >= 1);
  assert.equal(await lib.$eval("#stages .nav:last-child", (b) => b.classList.contains("on")), true);
  await lib.evaluate(() => { const s = document.getElementById("search"); s.value = ""; s.dispatchEvent(new Event("input")); });
  step("search empty state reports matches in other stages and can show them");

  // Item 3: confirm opening more than 10 articles (Open all N & Open N unread)
  const pagesBefore = (await browser.pages()).length;
  await lib.click(`#topics [title="${seedTopic}"]`);
  await lib.waitForSelector(".progress");
  await lib.evaluate(() => [...document.querySelectorAll("#heading button")].find((b) => b.textContent === "Open all 53").click());
  await lib.waitForFunction(() => document.getElementById("confirm").open);
  assert.match(await lib.$eval("#confirm", (d) => d.textContent), /53/);
  await lib.click('#confirm button[value="cancel"]');
  await lib.waitForFunction(() => !document.getElementById("confirm").open);
  assert.equal((await browser.pages()).length, pagesBefore);

  // Mark 1 read to test "Open 52 unread"
  await lib.click(".row .stage:nth-child(3)");
  await lib.waitForFunction(() => document.querySelector(".progress")?.textContent === "1 of 53 read");
  await lib.evaluate(() => [...document.querySelectorAll("#heading button")].find((b) => b.textContent === "Open 52 unread").click());
  await lib.waitForFunction(() => document.getElementById("confirm").open);
  assert.match(await lib.$eval("#confirm", (d) => d.textContent), /52/);
  await lib.click('#confirm button[value="cancel"]');
  await lib.waitForFunction(() => !document.getElementById("confirm").open);
  assert.equal((await browser.pages()).length, pagesBefore);
  await lib.keyboard.press("z");
  await lib.waitForFunction(() => document.querySelector(".progress")?.textContent === "0 of 53 read");

  // Confirm opening 11 local articles opens them
  const eleven = {};
  for (let i = 1; i <= 11; i++) {
    const url = `${site}/a?n=${i}`;
    eleven[`k${i}`] = { url, title: `Local ${i}`, topics: ["Eleven"], status: "later" };
  }
  await libEval("import", { data: { articles: eleven } });
  await lib.waitForSelector('#topics [title="Eleven"]');
  await lib.click('#topics [title="Eleven"]');
  await lib.evaluate(() => [...document.querySelectorAll("#heading button")].find((b) => b.textContent === "Open all 11").click());
  await lib.waitForFunction(() => document.getElementById("confirm").open);
  await lib.click("#confirm-ok");
  await until("11 opened", async () => (await browser.pages()).filter((p) => p.url().startsWith(site)).length === 11);
  for (const p of await browser.pages()) if (p.url().startsWith(site)) await p.close();
  await libEval("remove", { keys: Array.from({ length: 11 }, (_, i) => keyOf(`/a?n=${i + 1}`)) });
  await lib.bringToFront();
  step("opening >10 articles asks for confirmation (both Open all and Open unread); cancel opens nothing");

  // Item 4: reopen closed tabs without revisit notifications after "Save N and close tabs", and no button after "Save N"
  await libEval("import", {
    data: {
      articles: {
        a: { url: site + "/a", title: "Glacier melt rates in the Alps", topics: ["ReopenTopic"], status: "read" },
        b: { url: site + "/b", title: "Glacier melt and sea level", topics: ["ReopenTopic"], status: "inbox" }
      }
    }
  });
  for (const p of ["/a", "/b?utm_source=x", "/d"]) await open(p);
  await pickAndSave(site + "/a", [site + "/a", site + "/b?utm_source=x", site + "/d"], { close: true });
  await until("3 tabs closed", async () => !(await browser.pages()).some((p) => p.url().startsWith(site)));
  await lib.bringToFront();
  await lib.waitForFunction(() => document.querySelector("#toast button")?.textContent === "Reopen tabs");
  await sw.evaluate(() => { sent.length = 0; });
  await lib.click("#toast button");
  await until("3 tabs reopened", async () => (await browser.pages()).filter((p) => p.url().startsWith(site)).length === 3);
  const reopenedUrls = (await browser.pages()).map((p) => p.url()).filter((u) => u.startsWith(site)).sort();
  assert.deepEqual(reopenedUrls, [site + "/a", site + "/b?utm_source=x", site + "/d"]);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await sw.evaluate(() => sent.length), 0);
  assert.equal((await db()).articles[keyOf("/a")].status, "read");
  assert.ok((await db()).articles[keyOf("/d")]);

  // Reloading library must not re-show save toast
  await lib.bringToFront();
  await lib.reload();
  await lib.waitForSelector(".row");
  assert.equal(await lib.$eval("#toast", (t) => t.hidden), true);

  // "Save N" (without closing) shows no Reopen tabs button and leaves tabs open
  await pickAndSave(site + "/a", [site + "/a", site + "/b?utm_source=x", site + "/d"], { close: false });
  await lib.bringToFront();
  await lib.waitForFunction(() => !document.getElementById("toast").hidden && /Saved/.test(document.getElementById("toast").textContent));
  assert.equal(await lib.$("#toast button"), null);
  assert.equal((await browser.pages()).filter((p) => p.url().startsWith(site)).length, 3);
  for (const p of await browser.pages()) if (p.url().startsWith(site)) await p.close();
  await libEval("remove", { keys: [keyOf("/b"), keyOf("/d")] });
  await lib.bringToFront();
  step("Reopen tabs restores closed tabs silently after save-and-close and is absent after Save N");

  // Item 1: going back from reading view & reload keep full view and selected article visible
  await lib.click(`#topics [title="${seedTopic}"]`);
  await lib.waitForFunction(() => document.querySelectorAll(".row").length === 53);
  const row40Key = await lib.$$eval(".row", (rows) => rows[39].dataset.key);
  await lib.evaluate((k) => {
    const r = document.querySelector(`.row[data-key="${CSS.escape(k)}"]`);
    r.scrollIntoView();
    [...r.querySelectorAll("a.link")].find((a) => a.textContent === "Reading view").click();
  }, row40Key);
  await lib.waitForFunction(() => location.pathname.endsWith("/reader.html"));
  await lib.click("#back");
  await lib.waitForFunction(() => location.pathname.endsWith("/library.html") && document.querySelector(".row.selected"));
  assert.equal(await lib.$eval(".topic-name", (i) => i.value), seedTopic);
  assert.equal(await lib.$eval(".row.selected", (r) => r.dataset.key), row40Key);
  const row40Visible = await lib.$eval(".row.selected", (r) => {
    const rect = r.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= window.innerHeight;
  });
  assert.equal(row40Visible, true);

  // Full filter state (stage, topic, search, site, withNotes, sort, selected) across back & reload
  await libEval("setNotes", { key: keyOf("/a"), notes: "keep place note" });
  await lib.locator('#topics [title="ReopenTopic"]').click();
  await lib.evaluate(() => document.querySelectorAll("#stages .nav")[2].click()); // Read
  await lib.type("#search", "Glacier");
  await lib.select("#site", "127.0.0.1");
  await lib.click("#with-notes");
  await lib.select("#sort", "title");
  await lib.waitForSelector(`.row[data-key="${keyOf("/a")}"]`);
  await lib.evaluate((k) => {
    const r = document.querySelector(`.row[data-key="${CSS.escape(k)}"]`);
    [...r.querySelectorAll("a.link")].find((a) => a.textContent === "Reading view").click();
  }, keyOf("/a"));
  await lib.waitForFunction(() => location.pathname.endsWith("/reader.html"));
  await lib.click("#back");
  await lib.waitForFunction(() => location.pathname.endsWith("/library.html") && document.querySelector(".row.selected"));
  const checkView = async () => {
    assert.equal(await lib.$eval(".topic-name", (i) => i.value), "ReopenTopic");
    assert.equal(await lib.$eval("#stages .nav:nth-child(3)", (b) => b.classList.contains("on")), true);
    assert.equal(await lib.$eval("#search", (i) => i.value), "Glacier");
    assert.equal(await lib.$eval("#site", (s) => s.value), "127.0.0.1");
    assert.equal(await lib.$eval("#with-notes", (c) => c.checked), true);
    assert.equal(await lib.$eval("#sort", (s) => s.value), "title");
    assert.equal(await lib.$eval(".row.selected", (r) => r.dataset.key), keyOf("/a"));
    assert.equal(await lib.$eval("#toast", (t) => t.hidden), true);
  };
  await checkView();
  await lib.reload();
  await lib.waitForSelector(".row.selected");
  await checkView();

  // Deleted topic fallback
  await lib.goto(lib.url().split("?")[0] + "?topic=DoesNotExist&stage=all");
  await lib.waitForSelector('#topics [title="All topics"].on');
  await libEval("remove", { keys: [keyOf("/a")] });
  step("returning from reading view and reloading preserve full view, selection, and fallback on missing topic");

  // Item 5: topic progress & bulk move beyond Show more limit with single Undo
  const bulkData = {};
  for (let i = 1; i <= 210; i++) {
    bulkData[`b${i}`] = {
      url: `https://bulk.example.com/p/${i}`,
      title: `Bulk article ${i}`,
      topics: ["BulkTest"],
      status: i <= 105 ? "inbox" : "later"
    };
  }
  await libEval("import", { data: { articles: bulkData } });
  await lib.waitForSelector('#topics [title="BulkTest"]');
  await lib.click('#topics [title="BulkTest"]');
  await lib.waitForSelector("button.more");
  assert.equal(await lib.$eval(".progress", (p) => p.textContent), "0 of 210 read");
  assert.equal(await lib.$eval("#bulk-move", (b) => b.textContent), "Move 210 to Read");
  await lib.click("#bulk-move");
  await until("all 210 read", async () => {
    const items = Object.values((await db()).articles).filter((a) => a.topics.includes("BulkTest"));
    return items.length === 210 && items.every((a) => a.status === "read");
  });
  await lib.waitForFunction(() => document.querySelector(".progress")?.textContent === "210 of 210 read");
  await lib.keyboard.press("z");
  await until("all 210 restored", async () => {
    const items = Object.values((await db()).articles).filter((a) => a.topics.includes("BulkTest"));
    return items.filter((a) => a.status === "inbox").length === 105 && items.filter((a) => a.status === "later").length === 105;
  });
  await lib.waitForFunction(() => document.querySelector(".progress")?.textContent === "0 of 210 read");
  await lib.locator("#bulk-delete").click();
  await lib.waitForFunction(() => document.getElementById("confirm").open);
  assert.match(await lib.$eval("#confirm", (dialog) => dialog.textContent), /Delete 210 articles/);
  await lib.click("#confirm-ok");
  await until("210 deleted beyond Show more", async () => !Object.values((await db()).articles).some((article) => article.topics.includes("BulkTest")));
  await lib.waitForFunction(() => document.getElementById("toast").textContent.includes("Deleted 210"));
  await lib.click("#toast button");
  await until("210 restored in one Undo", async () => Object.values((await db()).articles).filter((article) => article.topics.includes("BulkTest")).length === 210);
  await libEval("remove", { keys: Array.from({ length: 210 }, (_, i) => `bulk.example.com/p/${i + 1}`) });
  step("bulk move and confirmed Delete N act beyond Show more and offer one Undo");

  // Settings has no closeAfterSave checkbox, and old stored data with closeAfterSave still loads
  await sw.evaluate(async () => {
    const { db: d } = await chrome.storage.local.get("db");
    d.settings.closeAfterSave = true;
    await chrome.storage.local.set({ db: d });
  });
  await lib.reload();
  await lib.waitForSelector("#open-settings");
  await lib.click("#open-settings");
  await lib.waitForFunction(() => document.getElementById("settings").open);
  assert.equal(await lib.$("#set-close"), null);
  await lib.keyboard.press("Escape");

  // Bulk delete: confirms with number, respects filters, warns for whole library, and undoes cleanly
  await libEval("import", {
    data: {
      articles: {
        d1: { url: "https://delete-me.example.com/1", title: "Junk 1", topics: ["Junk"], status: "inbox" },
        d2: { url: "https://delete-me.example.com/2", title: "Junk 2", topics: ["Junk"], status: "later" },
        d3: { url: "https://delete-me.example.com/3", title: "Junk 3", topics: ["Junk"], status: "read" }
      }
    }
  });
  await lib.locator('#topics [title="All topics"]').click(); // retries if the list is redrawn meanwhile
  await lib.evaluate(() => document.querySelectorAll("#stages .nav")[4].click()); // All
  await lib.select("#site", "delete-me.example.com");
  await lib.waitForFunction(() => document.getElementById("bulk-delete")?.textContent === "Delete 3");
  await lib.click("#bulk-delete");
  await lib.waitForFunction(() => document.getElementById("confirm").open);
  assert.match(await lib.$eval("#confirm", (d) => d.textContent), /3/);
  await lib.click('#confirm button[value="cancel"]');
  await lib.waitForFunction(() => !document.getElementById("confirm").open);
  assert.equal(Object.keys((await db()).articles).length, 56);
  await lib.click("#bulk-delete");
  await lib.waitForFunction(() => document.getElementById("confirm").open);
  await lib.click("#confirm-ok");
  await until("3 filtered deleted", async () => Object.keys((await db()).articles).length === 53);
  await lib.keyboard.press("z");
  await until("3 filtered restored", async () => Object.keys((await db()).articles).length === 56);
  await libEval("remove", { keys: ["delete-me.example.com/1", "delete-me.example.com/2", "delete-me.example.com/3"] });

  // Whole-library bulk delete warning + Undo
  await lib.click('#topics [title="All topics"]');
  await lib.evaluate(() => document.querySelectorAll("#stages .nav")[4].click()); // All
  await lib.waitForFunction(() => document.getElementById("bulk-delete")?.textContent === "Delete 53");
  await lib.click("#bulk-delete");
  await lib.waitForFunction(() => document.getElementById("confirm").open);
  assert.match(await lib.$eval("#confirm", (d) => d.textContent), /53/);
  assert.match(await lib.$eval("#confirm", (d) => d.textContent), /entire library/i);
  await lib.click("#confirm-ok");
  await until("whole library deleted", async () => Object.keys((await db()).articles).length === 0);
  await lib.click("#toast button");
  await until("whole library restored", async () => Object.keys((await db()).articles).length === 53);
  step("bulk delete confirms with count, respects filters, warns for whole library, and restores on Undo");

  if (process.env.SLOW) {
    const d = await open("/d");
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      chrome.commands.onCommand.dispatch("save-page", t);
    });
    const start = Date.now();
    while ((await db()).articles[keyOf("/d")]?.status !== "read") {
      assert.ok(Date.now() - start < 170000, "not auto-read in time");
      await new Promise((r) => setTimeout(r, 1000));
    }
    step(`default 2-minute threshold: marked read after ${Math.round((Date.now() - start) / 1000)} s`);
    await d.close();
  }
  assert.deepEqual(errors, []);
  console.log("All browser checks passed");
} finally {
  await browser.close();
  server.close();
}
