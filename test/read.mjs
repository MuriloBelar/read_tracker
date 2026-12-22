// Automatic read tracking in the installed Google Chrome, with a throwaway profile.
import http from "node:http";
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const EXT = new URL("../extension", import.meta.url).pathname;
const SHOTS = process.env.SHOTS;
const text = (n) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i} ${"measures how thick the ice was that year ".repeat(10)}</p>`).join("");
const refs = `<section class="references">${text(60)}</section>`;
const pages = {
  "/long": `<nav>Menu</nav><article><h1>Long study</h1>${text(30)}${refs}</article>`,
  "/unsaved": `<article><h1>Unsaved study</h1>${text(12)}</article>`,
  "/block": `<article><h1>One long block</h1><div>${"measured the ice again this year<br>".repeat(400)}</div></article>`,
  "/spa": `<div style="height:100vh;overflow:auto" id="scroller"><article><h1>Inner scroller</h1>${text(12)}</article></div>`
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
    throw new Error(`Timed out: ${what}\n${JSON.stringify({ dwell: await get("dwell"), progress: await get("progress") })}`);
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
  const read = async (p, selector) => { // a screen at a time
    for (let more = true; more;) {
      await sleep(2100);
      more = await p.evaluate((s) => {
        const n = s ? document.querySelector(s) : document.scrollingElement;
        const before = n.scrollTop;
        n.scrollBy(0, innerHeight * 0.9);
        return n.scrollTop > before && !(document.querySelector(".references")?.getBoundingClientRect().top < 0);
      }, selector);
    }
  };
  const seen = async (path) => (await get("progress"))[keyOf(path)]?.seen.split("1").length - 1 || 0;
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
  await part({ sw, lib, get, until, open, tick, marker, badge, read, seen, spend, send });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
}

const step = (s) => console.log("✔ " + s);

async function saved({ get, until, open, tick, marker, badge, read, seen, spend, send }) {
  await send("import", { data: { articles: { a: { url: site + "/long", title: "Long study", topics: ["T"], status: "inbox" } } } });

  const long = await open("/long");
  await until("words reported", async () => (await get("progress"))[keyOf("/long")]);
  await spend("/long", 300); // over the 2-minute setting and a third of the usual time
  await long.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await sleep(2500);
  await tick();
  await sleep(7000);
  assert.ok(await seen("/long") < 20, "jumping to the end is not reading");
  assert.equal((await get("db")).articles[keyOf("/long")].status, "inbox");
  assert.match(await marker(long), /○ Not read yet/);
  if (SHOTS) await long.screenshot({ path: SHOTS + "/unread.png" });
  step("time alone, or jumping to the end, doesn't mark a long article read");

  await long.evaluate(() => scrollTo(0, 0));
  await read(long);
  await until("long read", async () => (await get("db")).articles[keyOf("/long")].status === "read");
  await until("marker", async () => /✓ Read on /.test(await marker(long)));
  assert.equal(await until("badge", () => badge("/long")), "✓");
  if (SHOTS) await long.screenshot({ path: SHOTS + "/marker.png" });
  step("going through the text marks it read, without its reference list, and shows the marker");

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

async function unsavedPages({ sw, get, until, open, marker, badge, read, spend, send }) {
  const unsaved = await open("/unsaved");
  await read(unsaved);
  await sleep(5500);
  assert.equal(await marker(unsaved), "");
  assert.equal(await badge("/unsaved"), "");
  assert.deepEqual([await get("progress"), await get("dwell")], [{}, {}]);
  step("a page that isn't saved is not tracked or labelled, even when it looks like an article");

  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.commands.onCommand.dispatch("save-page", t);
  });
  await until("label after saving", async () => /○ Not read yet/.test(await marker(unsaved)));
  await unsaved.evaluate(() => scrollTo(0, 0));
  await spend("/unsaved", 100);
  await read(unsaved);
  await until("read after saving", async () => (await get("db")).articles[keyOf("/unsaved")].status === "read");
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
  step("saving starts tracking at once, removing stops it; the marker can be turned off");

}

async function otherPages({ get, until, open, read, seen, send }) {
  await send("import", { data: { articles: {
    s: { url: site + "/spa", title: "Inner scroller", status: "inbox" }, b: { url: site + "/block", title: "One block", status: "inbox" }
  } } });
  const spa = await open("/spa");
  await read(spa, "#scroller");
  await until("inner scroller", async () => await seen("/spa") >= 32);
  await spa.close();
  const block = await open("/block");
  await sleep(1500);
  await block.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await sleep(7500);
  const jumped = await seen("/block");
  assert.ok(jumped > 0 && jumped < 24, `jumping through one long block isn't reading it (${jumped})`);
  await block.evaluate(() => scrollTo(0, 0));
  await read(block);
  await until("long block", async () => await seen("/block") >= 32);
  await block.close();
  step("text in an inner scroller or in one long block is followed");

}

async function pdfAndReader({ lib, get, until, open, tick, seen, spend, send }) {
  await send("import", { data: { articles: { a: { url: site + "/paper.pdf", title: "Paper", topics: ["T"], status: "inbox" } } } });
  const paper = await open("/paper.pdf");
  await sleep(3000);
  await tick();
  assert.equal((await get("progress"))[keyOf("/paper.pdf")], undefined);
  assert.equal((await get("db")).articles[keyOf("/paper.pdf")].status, "inbox");
  await spend("/paper.pdf", 120);
  await tick();
  await until("pdf read", async () => (await get("db")).articles[keyOf("/paper.pdf")].status === "read");
  await paper.close();
  step("a PDF is judged by time only");

  await send("import", { data: { articles: { a: { url: site + "/long", title: "Long study", topics: ["T"], status: "inbox" } } } });
  const reader = await open(`${lib.url().split("library")[0]}reader.html?key=${encodeURIComponent(keyOf("/long"))}`);
  await reader.waitForFunction(() => document.querySelector("#content p"));
  await until("reading view reports", async () => await seen("/long") > 0);
  step("the reading view reports progress for its article");
}

try {
  await Promise.all([saved, unsavedPages, otherPages, pdfAndReader].map(run));
} finally {
  server.close();
}
