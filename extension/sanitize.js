// Rebuild untrusted article HTML from an allowlist. Unknown elements are replaced by their
// contents, dangerous ones are dropped whole. (The extension's CSP also blocks page scripts.)
const DROP = new Set(["script", "style", "noscript", "template", "iframe", "frame", "object", "embed", "form", "input", "button",
  "select", "textarea", "link", "meta", "base", "svg", "annotation", "annotation-xml", "dialog"]);
const KEEP = new Set(("a abbr b blockquote br caption cite code col colgroup dd del dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i " +
  "img ins kbd li mark ol p picture pre q s samp section small span strong sub sup table tbody td tfoot th thead tr u ul var " +
  "math semantics mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot mover munder munderover mtable mtr mtd mstyle mpadded mphantom menclose mmultiscripts mprescripts none").split(" "));
const ATTRS = new Set(["alt", "title", "colspan", "rowspan", "width", "height", "start", "display", "mathvariant", "stretchy", "fence",
  "separator", "accent", "accentunder", "columnalign", "rowspacing", "columnspacing", "linethickness", "scriptlevel", "displaystyle"]);
const ID_PREFIX = "article-"; // keeps article ids from clashing with the reader's own

export function sanitize(root, pageUrl) {
  const page = new URL(pageUrl);
  const out = document.createDocumentFragment();
  copyChildren(root, out);
  return out;

  function copyChildren(from, to) {
    for (const child of from.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) { to.append(child.data); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.localName;
      if (DROP.has(tag)) continue;
      if (!KEEP.has(tag)) { copyChildren(child, to); continue; }
      const copy = child.namespaceURI === "http://www.w3.org/1998/Math/MathML"
        ? document.createElementNS(child.namespaceURI, tag) : document.createElement(tag);
      for (const { name, value } of child.attributes) if (ATTRS.has(name)) copy.setAttribute(name, value);
      if (child.id) copy.id = ID_PREFIX + child.id;
      if (tag === "a") setLink(copy, child.getAttribute("href"));
      if (tag === "img") {
        const src = resolve(child.getAttribute("src"));
        if (!src || !/^(https?:|data:image\/)/.test(src.href)) continue;
        copy.src = src.href;
        copy.loading = "lazy";
      }
      copyChildren(child, copy);
      to.append(copy);
    }
  }

  function resolve(href) {
    if (!href) return null;
    try { return new URL(href, page); } catch { return null; }
  }

  function setLink(a, href) {
    const u = resolve(href);
    if (!u || !/^(https?|mailto):$/.test(u.protocol)) return;
    if (u.hash && u.origin + u.pathname + u.search === page.origin + page.pathname + page.search) {
      let id = u.hash.slice(1);
      try { id = decodeURIComponent(id); } catch { /* keep as is */ }
      a.href = "#" + ID_PREFIX + id;
    } else {
      a.href = u.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  }
}
