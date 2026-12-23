/* global Readability */
import { STAGE_LABELS, loadDb, openUrl } from "./common.js";
import { STAGE_KEYS, el, isTyping, notesBox, send, stageButtons, toast, undoLast } from "./ui.js";
import { sanitize } from "./sanitize.js";

const $ = (id) => document.getElementById(id);
const key = new URLSearchParams(location.search).get("key");
let article;

async function refresh() {
  article = (await loadDb()).articles[key];
  if (article) $("stage").replaceChildren(stageButtons(article, move));
}

async function move(stage) {
  if (!article || article.status === stage) return;
  const articles = await send("setStage", { keys: [key], stage });
  await refresh();
  toast(`Moved to ${STAGE_LABELS[stage]}`, async () => { await send("restoreStage", { articles }); await refresh(); });
}

async function fetchPage(url) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`The site answered with an error (${res.status}).`);
  const type = res.headers.get("content-type") || "";
  if (/pdf/i.test(type)) throw new Error("This is a PDF, which the reading view can't show.");
  if (!/html/i.test(type)) throw new Error("This page isn't an article.");
  const bytes = await res.arrayBuffer();
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 2048));
  const charset = (type.match(/charset=["']?([\w-]+)/i) || head.match(/<meta[^>]+charset=["']?([\w-]+)/i))?.[1];
  let decoder;
  try { decoder = new TextDecoder(charset || "utf-8"); } catch { decoder = new TextDecoder(); }
  return { html: decoder.decode(bytes), url: res.url };
}

// arXiv links usually point at the abstract or PDF; the full text lives at /html/<id> for most papers.
async function fetchArticle(a) {
  if (a.key.startsWith("arxiv:")) {
    try { return await fetchPage("https://arxiv.org/html/" + a.key.slice(6)); } catch { /* no HTML version */ }
    return fetchPage("https://arxiv.org/abs/" + a.key.slice(6));
  }
  return fetchPage(a.url);
}

async function show(a) {
  try {
    const page = await fetchArticle(a);
    const doc = new DOMParser().parseFromString(page.html, "text/html");
    doc.querySelectorAll("base").forEach((b) => b.remove());
    const base = doc.createElement("base");
    base.href = page.url;
    doc.head.prepend(base);
    const parsed = new Readability(doc, { serializer: (node) => node }).parse();
    if (!parsed?.textContent?.trim()) throw new Error("No article text was found on this page.");
    $("byline").textContent = [parsed.byline, parsed.siteName, `${Math.max(1, Math.round(parsed.textContent.split(/\s+/).length / 230))} min read`]
      .filter(Boolean).join(" · ");
    $("content").replaceChildren(sanitize(parsed.content, page.url));
  } catch (e) {
    const reason = e instanceof TypeError ? "The page couldn't be loaded." : e.message;
    $("content").replaceChildren(el("p", {}, reason + " "), el("p", {}, el("a", { href: openUrl(a) }, "Open the original")));
  }
}

document.addEventListener("keydown", (e) => {
  if (isTyping(e)) return;
  const k = e.key.toLowerCase();
  if (STAGE_KEYS[k]) move(STAGE_KEYS[k]);
  else if (k === "z") undoLast?.();
  else if (k === "n") { e.preventDefault(); $("notes").querySelector("textarea")?.focus(); }
});
const libraryUrl = chrome.runtime.getURL("library.html");
const backUrl = document.referrer.startsWith(libraryUrl) ? document.referrer : null;
if (backUrl) $("back").href = backUrl;
$("back").addEventListener("click", (e) => {
  if (history.length > 1 && !location.hash) { e.preventDefault(); history.back(); }
});
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes.db) refresh(); });

await refresh();
if (article) {
  document.title = article.title;
  $("title").textContent = article.title;
  $("original").href = openUrl(article);
  $("notes").append(notesBox(article));
  await show(article);
} else {
  $("content").textContent = "This article is no longer in your library.";
  $("notes").hidden = true;
  $("original").hidden = true;
}
