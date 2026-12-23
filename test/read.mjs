// The read label and marking pages read, in the installed Google Chrome, with a throwaway profile.
import http from "node:http";
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const EXT = new URL("../extension", import.meta.url).pathname;
const SHOTS = process.env.SHOTS;
const text = (n) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i} ${"measures how thick the ice was that year ".repeat(10)}</p>`).join("");
const pages = {
  "/long": `<nav>Menu</nav><article><h1>Long study</h1>${text(30)}</article>`,
  "/unsaved": `<article><h1>Unsaved study</h1>${text(12)}</article>`,
};
const pdf = Buffer.from("%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
  "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>endobj\ntrailer<</Root 1 0 R>>\n");
const server = http.createServer((req, res) => {
  const p = req.url.split("?")[0];
  if (p === "/paper.pdf") { res.writeHead(200, { "content-type": "application/pdf" }); res.end(pdf); return; }
  res.writeHead(pages[p] ? 200 : 404, { "content-type": "text/html" });
  res.end(`<!doctype html><title>${p}</title>${pages[p] || ""}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const site = `http://127.0.0.1:${server.address().port}`;
const keyOf = (p) => site.slice(7) + p;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each part has its own browser and profile, so they can run side by side.
async function run(part) {
const browser = await puppeteer.launch({
  channel: "chrome", headless: !process.env.HEADED, pipe: true, enableExtensions: [EXT],
  protocolTimeout: 20000, defaultViewport: { width: 1280, height: 860 }
});
try {
  const target = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("background.js"));
  const sw = await target.worker();
  const get = (name) => sw.evaluate(async (n) => (await chrome.storage.local.get(n))[n] || {}, name);
  const until = async (what, fn) => {
    for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await sleep(100); }
    throw new Error(`Timed out: ${what}\n${JSON.stringify(Object.values((await get("db")).articles).filter((a) => a.url.startsWith(site)))}`);
  };
  const errors = [];
  const open = async (url) => {
    const p = await browser.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url.startsWith("/") ? site + url : url);
    return p;
  };
  const tick = () => sw.evaluate(() => chrome.alarms.onAlarm.dispatch({ name: "tick" }));
  const marker = (p) => p.evaluate(() => document.querySelector("study-tracker-marker")?.shadowRoot.textContent || "");
  const badge = (path) => sw.evaluate(async (u) => {
    const t = (await chrome.tabs.query({})).find((x) => x.url === u);
    return chrome.action.getBadgeText({ tabId: t.id });
  }, site + path);
  // Writes storage behind the worker's back, so repeat it if the worker saved at the same moment.
  const spend = async (path, secs) => {
    const total = async () => (await get("db")).articles[keyOf(path)].dwellSec;
    do {
      await sw.evaluate(async (k, s) => {
        const { db } = await chrome.storage.local.get("db");
        db.articles[k].dwellSec += s;
        await chrome.storage.local.set({ db });
      }, keyOf(path), secs);
      await sleep(500);
    } while (await total() < secs);
  };

  await until("seed", async () => Object.keys((await get("db")).articles || {}).length === 53);
  await sw.evaluate(() => { chrome.idle.queryState = async () => "active"; });
  const lib = await open(`chrome-extension://${await sw.evaluate(() => chrome.runtime.id)}/library.html`);
  const send = (type, payload) => lib.evaluate((m) => chrome.runtime.sendMessage(m), { type, ...payload });
  await part({ sw, lib, get, until, open, tick, marker, badge, spend, send });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
}

const step = (s) => console.log("✔ " + s);

async function saved({ get, until, open, tick, marker, badge, spend, send }) {
  await send("import", { data: { articles: { a: { url: site + "/long", title: "Long study", topics: ["T"], status: "inbox" } } } });
  const long = await open("/long");
  await until("label", async () => /○ Not read yet/.test(await marker(long)));
  await spend("/long", 9000);
  await long.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await sleep(1500);
  await tick();
  await until("time counted", async () => (await get("db")).articles[keyOf("/long")].dwellSec > 9000);
  assert.equal((await get("db")).articles[keyOf("/long")].status, "inbox");
  assert.match(await marker(long), /○ Not read yet/);
  if (SHOTS) await long.screenshot({ path: SHOTS + "/unread.png" });
  step("reading time and scrolling never mark an article read");

  await long.evaluate(() => document.querySelector("study-tracker-marker").shadowRoot.querySelector("button").click());
  await until("marked read", async () => (await get("db")).articles[keyOf("/long")].status === "read");
  await until("marker", async () => /✓ Read on /.test(await marker(long)));
  assert.equal(await until("badge", () => badge("/long")), "✓");
  if (SHOTS) await long.screenshot({ path: SHOTS + "/marker.png" });
  step("the label's button marks the article read");

  await long.reload();
  await until("marker after reload", async () => /✓ Read on /.test(await marker(long)));
  await long.evaluate(() => document.querySelector("study-tracker-marker").shadowRoot.querySelector("button").click());
  await until("not read", async () => (await get("db")).articles[keyOf("/long")].status === "later");
  await until("marker says not read", async () => /○ Not read yet/.test(await marker(long)));
  const press = (n) => long.evaluate((n) => document.querySelector("study-tracker-marker").shadowRoot.querySelectorAll("button")[n].click(), n);
  await press(1); // ×
  assert.equal(await marker(long), "");
  await send("setNotes", { key: keyOf("/long"), notes: "x" }); // any change to the library refreshes the label
  await sleep(700);
  assert.equal(await marker(long), "", "a hidden label stays hidden");
  await long.reload();
  await until("unread after reload", async () => /○ Not read yet/.test(await marker(long)));
  await press(0);
  await until("marked by hand", async () => (await get("db")).articles[keyOf("/long")].status === "read");
  await until("read label", async () => /✓ Read on /.test(await marker(long)));
  step("the marker returns on the next visit, and Not read undoes it");
}

async function unsavedPages({ sw, get, until, open, marker, badge, send }) {
  const unsaved = await open("/unsaved");
  await sleep(1500);
  assert.equal(await marker(unsaved), "");
  assert.equal(await badge("/unsaved"), "");
  assert.equal((await get("db")).articles[keyOf("/unsaved")], undefined);
  step("a page that isn't saved is not saved or labelled, even when it looks like an article");

  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.commands.onCommand.dispatch("save-page", t);
  });
  await until("label after saving", async () => /○ Not read yet/.test(await marker(unsaved)));
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.commands.onCommand.dispatch("mark-read", t);
  });
  await until("read by shortcut", async () => (await get("db")).articles[keyOf("/unsaved")].status === "read");
  await until("read marker", async () => /✓ Read on /.test(await marker(unsaved)));
  assert.equal(await badge("/unsaved"), "✓");
  const box = () => unsaved.evaluate(() => {
    const r = document.querySelector("study-tracker-marker").getBoundingClientRect();
    return { x: r.left, y: r.top, right: r.right, bottom: r.bottom };
  });
  const from = await box();
  if (SHOTS) await unsaved.screenshot({ path: SHOTS + "/default.png" });
  await unsaved.mouse.move(from.x + 8, from.y + 8);
  await unsaved.mouse.down();
  await unsaved.mouse.move(608, 308, { steps: 5 });
  await unsaved.mouse.up();
  const near = (b) => Math.abs(b.x - 600) < 3 && Math.abs(b.y - 300) < 3;
  assert.ok(near(await box()), JSON.stringify(await box()));
  await until("place saved", async () => (await get("markerPlace")).x);
  await unsaved.reload();
  await until("label back", async () => await marker(unsaved));
  await until("place kept after reload", async () => near(await box()));
  await unsaved.setViewport({ width: 500, height: 400 });
  const small = await box();
  assert.ok(small.x >= 0 && small.y >= 0 && small.right <= 500 && small.bottom <= 400, JSON.stringify(small));
  await unsaved.setViewport({ width: 1280, height: 860 });
  step("the label can be dragged, stays there after a reload, and always fits the window");
  await send("setSettings", { settings: { showMarker: false } });
  await until("marker off", async () => await marker(unsaved) === "");
  await send("setSettings", { settings: { showMarker: true } });
  await until("marker on", async () => await marker(unsaved));
  await send("remove", { keys: [keyOf("/unsaved")] });
  await until("label gone once removed", async () => await marker(unsaved) === "");
  await unsaved.close();
  step("saving shows the label at once, the shortcut marks it read, removing hides it; the marker can be turned off");

}

async function otherPages({ get, until, open, marker, send }) {
  await send("import", { data: { articles: { s: { url: site + "/spa", title: "App", status: "inbox" } } } });
  const spa = await open("/spa");
  await until("label", async () => /○ Not read yet/.test(await marker(spa)));
  await spa.evaluate(() => history.pushState(null, "", "/other"));
  await until("no label on another page of the app", async () => await marker(spa) === "");
  await spa.evaluate(() => history.pushState(null, "", "/spa"));
  await until("label again", async () => /○ Not read yet/.test(await marker(spa)));
  step("the label follows navigation inside a single-page app");
}

async function pdfAndReader({ lib, get, until, open, tick, spend, send }) {
  await send("import", { data: { articles: { a: { url: site + "/paper.pdf", title: "Paper", topics: ["T"], status: "inbox" } } } });
  const paper = await open("/paper.pdf");
  await spend("/paper.pdf", 9000);
  await sleep(1500);
  await tick();
  await until("time counted", async () => (await get("db")).articles[keyOf("/paper.pdf")].dwellSec > 9000);
  assert.equal((await get("db")).articles[keyOf("/paper.pdf")].status, "inbox");
  step("a PDF stays unread however long it is open");
  await paper.close();

  await send("import", { data: { articles: { a: { url: site + "/long", title: "Long study", topics: ["T"], status: "inbox" } } } });
  const reader = await open(`${lib.url().split("library")[0]}reader.html?key=${encodeURIComponent(keyOf("/long"))}`);
  await reader.waitForFunction(() => document.querySelector("#content p"));
  await reader.keyboard.press("r");
  await until("read in the reading view", async () => (await get("db")).articles[keyOf("/long")].status === "read");
  step("the reading view marks its article read by hand");
}

try {
  await Promise.all([saved, unsavedPages, otherPages, pdfAndReader].map(run));
} finally {
  server.close();
}
