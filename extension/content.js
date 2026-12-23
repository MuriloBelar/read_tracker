// Shows the read / not read label on saved pages. Does nothing on pages that aren't saved.
(() => {
  globalThis.studyTrackerStop?.(); // a copy left over from before the extension was updated

  let page;

  // Links within a page change only the hash; single-page apps may route through it.
  const pageUrl = () => (/^#!?\//.test(location.hash) ? location.href : location.href.split("#")[0]);

  async function send(message) {
    try { return (await chrome.runtime.sendMessage(message))?.result; }
    catch { if (!chrome.runtime?.id) stop(); }
  }

  function start() {
    page = pageUrl();
    dismissed = shown = null;
    showMarker(null);
    const asked = page;
    send({ type: "pageMark", url: page }).then((state) => { if (state && asked === page) showMarker(state.mark); });
  }

  function tick() {
    if (!chrome.runtime?.id) return stop();
    if (pageUrl() !== page) start();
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
    currentMark = mark;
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
      ? button("Mark as not read", "Mark as not read", () => send({ type: "markUnread", url: page }))
      : button("Mark as read", "Mark as read", () => send({ type: "markRead", url: page }));
    box.append(`${mark.read ? "✓" : "○"} ${mark.text}`, change, close);
    shadow.append(box);
    applyPlace();
    document.documentElement.append(host);
  }

  function onMessage(msg) {
    if (msg.type === "mark" && msg.url.split("#")[0] === location.href.split("#")[0]) showMarker(msg.mark);
  }

  const timer = setInterval(tick, 1000);
  function stop() {
    clearInterval(timer);
    try { chrome.runtime.onMessage.removeListener(onMessage); chrome.storage.onChanged.removeListener(onStorage); } catch { /* the extension was reloaded */ }
    host?.remove();
  }
  globalThis.studyTrackerStop = stop;

  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorage);
  chrome.storage.local.get("markerPlace").then(({ markerPlace }) => { if (markerPlace) { place = markerPlace; applyPlace(); } }, () => {});
  start();
})();
