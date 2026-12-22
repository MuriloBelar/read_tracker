// Runs in web pages and in the reading view. It only measures which parts of the text have been
// on screen and shows the read / not read marker; background.js decides whether that counts as read.
(() => {
  globalThis.studyTrackerStop?.(); // a copy left over from before the extension was updated

  const BUCKETS = 40;        // the text is split into this many equal parts
  const LOOK_MS = 1000;      // a paragraph must stay on screen this long to count
  const LONG_BLOCK = 150;    // words; longer blocks may not fit the screen, so they are followed in parts
  const LONG_PARTS = 10;
  const REPORT_MS = 5000;
  const SKIP = 'nav, aside, footer, script, style, noscript, template, textarea, [role="doc-bibliography"], [role="doc-endnotes"], ' +
    '[class*="bibliograph" i], [class*="references" i], [id^="references" i], [id^="comments" i], [class*="comments" i]';
  const BLOCK = "p, li, pre, blockquote, dd, dt, td, th, figcaption, h1, h2, h3, h4, h5, h6, div, section, article, main, body";
  const inReader = location.protocol === "chrome-extension:";

  let page, blocks, words, seen, observer, onScreen, dirty, lastScan, lastReport, lastSent;

  // Links within a page change only the hash; single-page apps may route through it.
  const pageUrl = () => (/^#!?\//.test(location.hash) ? location.href : location.href.split("#")[0]);

  function countWords(text) {
    const cjk = text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length || 0; // written without spaces
    return cjk ? Math.ceil(cjk / 2) : text.split(/\s+/).filter(Boolean).length;
  }

  function root() {
    const size = (n) => n.textContent.length;
    const enough = size(document.body) * 0.3;
    const largest = (selector) => [...document.querySelectorAll(selector)].sort((a, b) => size(b) - size(a))[0];
    for (const selector of ['article, [itemprop="articleBody"]', 'main, [role="main"]']) {
      const found = largest(selector);
      if (found && size(found) >= enough) return found;
    }
    return document.body;
  }

  function scan() {
    dirty = false;
    lastScan = Date.now();
    const top = root();
    const found = new Map(); // block element -> its own text
    const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.data.trim();
      const parent = walker.currentNode.parentElement;
      if (!text || !parent) continue;
      const skipped = parent.closest(SKIP);
      if (skipped && skipped !== top && top.contains(skipped)) continue;
      const block = parent.closest(BLOCK);
      if (block) found.set(block, (found.get(block) || "") + " " + text);
    }
    observer.disconnect();
    onScreen.clear();
    blocks = new Map();
    words = 0;
    for (const [node, text] of found) {
      if (!node.checkVisibility({ visibilityProperty: true })) continue;
      const start = words;
      const size = countWords(text);
      words += size;
      const n = size > LONG_BLOCK ? LONG_PARTS : 1;
      const parts = Array.from({ length: n }, (_, i) =>
        ({ id: n > 1 ? `${i}/${text}` : text, start: start + size * i / n, end: start + size * (i + 1) / n, since: null }));
      blocks.set(node, parts);
      if (parts.some((p) => !seen.has(p.id))) observer.observe(node);
    }
  }

  function seenBuckets() {
    const out = Array(BUCKETS).fill("0");
    for (const { id, start, end } of [...blocks.values()].flat()) {
      if (!seen.has(id)) continue;
      for (let i = Math.floor(start / words * BUCKETS); i < BUCKETS; i++) {
        const middle = (i + 0.5) * words / BUCKETS;
        if (middle >= end) break;
        if (middle >= start) out[i] = "1";
      }
    }
    return out.join("");
  }

  // Used only for pages that aren't in the library: home pages and web apps are never marked read.
  function isArticle() {
    if (document.querySelector('meta[property="og:type"][content="article" i], meta[name^="citation_" i], [itemprop="articleBody"]')) return true;
    if (document.querySelectorAll("article").length === 1) return true;
    return [...document.querySelectorAll('script[type="application/ld+json"]')]
      .some((s) => /"@type"\s*:\s*\[?\s*"[^"]*(Article|BlogPosting)"/.test(s.textContent));
  }

  // An abstract is not the paper, and Chrome's PDF viewer hides its text: only time counts there.
  const measurable = () => /html/.test(document.contentType) &&
    !(/(^|\.)arxiv\.org$/.test(location.hostname) && location.pathname.startsWith("/abs/"));

  async function send(message) {
    try { return (await chrome.runtime.sendMessage(message))?.result; }
    catch { if (!chrome.runtime?.id) stop(); }
  }

  function report() {
    if (!words) return;
    const buckets = seenBuckets();
    const now = `${words} ${buckets}`;
    if (now === lastSent) return;
    lastSent = now;
    lastReport = Date.now();
    send({ type: "progress", url: page, words, seen: buckets, isArticle: isArticle() });
  }

  function start() {
    page = pageUrl();
    seen = new Set(); // texts rather than elements, so a page that redraws itself keeps its progress
    onScreen = new Map();
    blocks = new Map();
    words = lastReport = 0;
    lastSent = "";
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { onScreen.set(e.target, performance.now()); continue; }
        const parts = blocks.get(e.target) || [];
        // It may have been on screen long enough since the last tick.
        if (parts.length === 1 && performance.now() - onScreen.get(e.target) >= LOOK_MS) seen.add(parts[0].id);
        onScreen.delete(e.target);
        for (const p of parts) p.since = null;
      }
    });
    dismissed = shown = null;
    showMarker(null);
    send({ type: "pageMark", url: page }).then((mark) => showMarker(mark));
    if (measurable()) scan();
  }

  function tick() {
    if (!chrome.runtime?.id) return stop();
    if (pageUrl() !== page) { report(); start(); return; }
    if (document.visibilityState !== "visible" || !measurable()) return;
    if (dirty && Date.now() - lastScan > 3000) {
      scan();
      showMarker(currentMark); // the article may have loaded only now
    }
    const time = performance.now();
    for (const [node, since] of onScreen) {
      const parts = blocks.get(node) || [];
      if (parts.length === 1) {
        if (time - since >= LOOK_MS) seen.add(parts[0].id);
      } else {
        const { top, height } = node.getBoundingClientRect();
        parts.forEach((p, i) => {
          const visible = top + height * i / parts.length < innerHeight && top + height * (i + 1) / parts.length > 0;
          if (!visible) p.since = null;
          else if (p.since === null) p.since = time;
          else if (time - p.since >= LOOK_MS * 0.9) seen.add(p.id); // ticks are about a second apart
        });
      }
      if (parts.every((p) => seen.has(p.id))) { onScreen.delete(node); observer.unobserve(node); }
    }
    if (Date.now() - lastReport >= REPORT_MS) report();
  }

  // ---------- marker ----------
  let host, currentMark, shown, dismissed;
  // Where the user dragged the label, as shares of the free width and height, so it fits any window.
  let place = { x: 0.99, y: 0.02 };
  function applyPlace() {
    if (!host) return;
    const [x, y] = [place.x * 100, place.y * 100];
    host.style.left = `${x}%`;
    host.style.top = `${y}%`;
    host.style.transform = `translate(-${x}%, -${y}%)`;
  }
  function onStorage(changes, area) {
    if (area === "local" && changes.markerPlace?.newValue) { place = changes.markerPlace.newValue; applyPlace(); }
  }
  function makeDraggable(box) {
    let grab = null;
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      const r = host.getBoundingClientRect();
      grab = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
      box.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    box.addEventListener("pointermove", (e) => {
      if (!grab) return;
      const share = (at, free) => Math.min(1, Math.max(0, at / Math.max(1, free)));
      const { clientWidth, clientHeight } = document.documentElement;
      place = {
        x: share(e.clientX - grab.dx, clientWidth - grab.w),
        y: share(e.clientY - grab.dy, (document.compatMode === "CSS1Compat" ? clientHeight : innerHeight) - grab.h)
      };
      applyPlace();
    });
    const drop = () => {
      if (!grab) return;
      grab = null;
      chrome.storage.local.set({ markerPlace: place }).catch(() => {});
    };
    box.addEventListener("pointerup", drop);
    box.addEventListener("pointercancel", drop);
  }

  function showMarker(mark) {
    if (inReader) return; // the reading view already shows the stage
    currentMark = mark;
    if (mark && !mark.known && !isArticle()) mark = null; // unsaved home pages and web apps get no label
    const state = mark ? mark.text : null;
    if (state === dismissed) mark = null;
    if (mark && state === shown && host?.isConnected) return;
    host?.remove();
    host = null;
    shown = state;
    if (!mark) return;
    host = document.createElement("study-tracker-marker");
    const shadow = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { all: initial; position: fixed; z-index: 2147483647; }
      div { display: flex; align-items: center; gap: 14px; padding: 12px 18px; border-radius: 10px; background: #b3400a; color: #fff;
        font: 700 17px/1.4 system-ui, sans-serif; box-shadow: 0 3px 14px rgb(0 0 0 / .3); }
      div { cursor: grab; user-select: none; touch-action: none; white-space: nowrap; }
      div:active { cursor: grabbing; }
      div.read { background: #2e7d32; }
      button { all: unset; cursor: pointer; font-weight: 400; font-size: 14px; text-decoration: underline; }
      button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
      .close { text-decoration: none; font-size: 16px; line-height: 1; }
      @media print { :host { display: none; } }`);
    shadow.adoptedStyleSheets = [sheet];
    const button = (text, label, onclick) => Object.assign(document.createElement("button"), { textContent: text, ariaLabel: label, onclick });
    const box = document.createElement("div");
    box.className = mark.read ? "read" : "unread";
    box.setAttribute("role", "status");
    box.title = "Drag to move";
    makeDraggable(box);
    const close = button("×", "Hide", () => { dismissed = state; showMarker(currentMark); });
    close.className = "close";
    const change = mark.read
      ? button("Mark as not read", "Mark as not read", async () => {
        seen.clear();
        lastSent = "";
        if (measurable()) scan();
        await send({ type: "markUnread", url: page });
      })
      : button("Mark as read", "Mark as read", () => send({ type: "markRead", url: page }));
    box.append(`${mark.read ? "✓" : "○"} ${mark.text}`, change, close);
    shadow.append(box);
    applyPlace();
    document.documentElement.append(host);
  }

  function onMessage(msg) {
    if (msg.type === "mark" && msg.url.split("#")[0] === location.href.split("#")[0]) showMarker(msg.mark);
  }
  function onVisibility() {
    if (document.visibilityState === "hidden") { report(); return; }
    for (const node of onScreen.keys()) onScreen.set(node, performance.now());
  }

  const mutations = new MutationObserver(() => { dirty = true; });
  const timer = setInterval(tick, 1000);
  function stop() {
    clearInterval(timer);
    observer.disconnect();
    mutations.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    removeEventListener("pagehide", report);
    try { chrome.runtime.onMessage.removeListener(onMessage); chrome.storage.onChanged.removeListener(onStorage); } catch { /* the extension was reloaded */ }
    host?.remove();
  }
  globalThis.studyTrackerStop = stop;

  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("pagehide", report);
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorage);
  chrome.storage.local.get("markerPlace").then(({ markerPlace }) => { if (markerPlace) { place = markerPlace; applyPlace(); } }, () => {});
  start();
  mutations.observe(document.body, { childList: true, subtree: true, characterData: true });
})();
