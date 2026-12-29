// Linden: finding the figures and tables on a page, for the reader's select tool.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/figures.js'] = '2026-12-29.04';
/* -------------------------------------------- finding a page's figures */
// For the select tool: a figure or table tapped is boxed, and a rough box
// round one fits to it. PDFs don't say where their figures are, so the page
// is drawn small, its running text taken out, and what's left (pictures,
// lines, rules) gathered into boxes, with the labels beside them. A caption
// ("Figure 2", "Table 1") is found from the page's text. A page that's all
// one picture (a scan with no text) has none.
// Each: {box, cap}: [left, top, right, bottom] as parts of the page, cap
// its caption's (null: none found).
const FIG_CAPTION = /^(fig(ure|s|\.)?|table|tab\.|plate|box|chart|scheme|diagram|illustration|map|panel)\s*\.?\s*([A-Z]{0,2}\.?-?\d|[IVX]+\b)/i;
// (Running text that starts a paragraph so: "Figure 10 depicts ...".)
const FIG_SAID = /^\S+\s+\S*\d\S*\s+(and\s|[a-z]+s\s|[a-z]+ed\s|in\s)/;
const FIG_CACHE = { doc: null, pages: new Map() };
function pageFigures(n) {
  const pv = V.viewer && V.viewer.getPageView(n - 1);
  if (!V.doc || !pv) return Promise.resolve([]);
  if (FIG_CACHE.doc !== V.doc) { FIG_CACHE.doc = V.doc; FIG_CACHE.pages = new Map(); }
  const turn = pv.viewport.rotation, key = n + ':' + turn;
  if (!FIG_CACHE.pages.has(key)) FIG_CACHE.pages.set(key, findFigures(V.doc, n, turn).catch(() => { FIG_CACHE.pages.delete(key); return []; }));
  return FIG_CACHE.pages.get(key);
}
const figHit = (a, b, m = 0) => a[0] - m <= b[2] && a[2] + m >= b[0] && a[1] - m <= b[3] && a[3] + m >= b[1];
const figUnion = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const figAlong = (a, b, i) => Math.min(a[i + 2], b[i + 2]) - Math.max(a[i], b[i]);
// The page's text in runs (words along one line, no wide gap), each with
// its box and size.
function figRuns(items, vp, lib) {
  const runs = [];
  let last = null;
  for (const it of items) {
    if (!it.str || !it.str.trim() || !it.width) continue;
    const m = lib.Util.transform(vp.transform, it.transform), h = Math.hypot(m[2], m[3]), l = Math.hypot(m[0], m[1]) || 1;
    if (!h) continue;
    const w = it.width * vp.scale, u = [m[0] / l * w, m[1] / l * w], up = [m[2], m[3]];
    const xs = [], ys = [];
    for (const [a, b] of [[0, -0.25], [1, -0.25], [0, 0.85], [1, 0.85]]) { xs.push(m[4] + u[0] * a + up[0] * b); ys.push(m[5] + u[1] * a + up[1] * b); }
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], flat = Math.abs(m[1]) < l * 0.05 && m[0] > 0;
    if (flat && last && last.flat && Math.abs(last.y - m[5]) < h * 0.4 && box[0] - last.box[2] < Math.max(h, last.h) * 1.1 && box[0] > last.box[2] - h) {
      last.text += (box[0] - last.box[2] > h * 0.15 ? ' ' : '') + it.str;
      last.box = figUnion(last.box, box);
      if (h > last.h) { last.h = h; last.y = m[5]; }
      continue;
    }
    last = { text: it.str.trim(), box, h, y: m[5], flat };
    runs.push(last);
  }
  return runs;
}
async function findFigures(doc, n, turn) {
  const page = await doc.getPage(n), lib = V.lib, one = page.getViewport({ scale: 1, rotation: turn });
  const vp = page.getViewport({ scale: 960 / Math.max(one.width, one.height), rotation: turn });
  const W = Math.round(vp.width), H = Math.round(vp.height);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const [content] = await Promise.all([page.getTextContent(),
    page.render({ canvasContext: g, viewport: vp, annotationMode: lib.AnnotationMode.DISABLE }).promise]);
  const px = g.getImageData(0, 0, W, H).data;
  cv.width = cv.height = 0;
  const runs = figRuns(content.items, vp, lib);

  // Captions: a line that starts as one, with no line of the same text just
  // above it, and the lines under it.
  const under = (a, b) => a.flat && b.flat && b.y > a.y + a.h * 0.6 && b.y - a.y < Math.max(a.h, b.h) * 1.75 && Math.abs(a.h - b.h) < Math.max(a.h, b.h) * 0.13 && figAlong(a.box, b.box, 0) > 0;
  const caps = [];
  for (const r of runs) {
    // (Letters set apart too: "F I G U R E 1".)
    const said = r.text.trim().replace(/\b([A-Z]) (?=[A-Z]( |$))/g, '$1');
    if (!r.flat || r.cap || !FIG_CAPTION.test(said) || FIG_SAID.test(said)) continue;
    if (runs.some(q => q !== r && under(q, r) && q.text.length > 12 && Math.abs(q.box[0] - r.box[0]) < r.h * 3)) continue;
    const c = { box: r.box.slice(), table: /^tab/i.test(said) };
    r.cap = c;
    for (let grew = true; grew;) {
      grew = false;
      for (const q of runs) if (!q.cap && runs.some(p => p.cap === c && (under(p, q) || (Math.abs(p.y - q.y) < p.h * 0.4 && figAlong(p.box, q.box, 0) > -p.h * 1.6)))) { q.cap = c; c.box = figUnion(c.box, q.box); grew = true; }
    }
    caps.push(c);
  }
  // Running text: long lines, one under another; then the short lines that
  // end its paragraphs.
  const long = runs.filter(r => r.flat && !r.cap && r.text.length >= 24 && r.box[2] - r.box[0] > r.h * 10);
  for (const r of long) if (long.some(q => q !== r && (under(q, r) || under(r, q)) && figAlong(q.box, r.box, 0) > 0.55 * Math.min(q.box[2] - q.box[0], r.box[2] - r.box[0]))) r.prose = true;
  const prose = runs.filter(r => r.prose);
  for (const r of runs) if (!r.prose && !r.cap && r.flat && prose.some(q => (under(q, r) || under(r, q)) && Math.abs(q.box[0] - r.box[0]) < r.h * 2)) r.prose = true;
  const solid = runs.filter(r => r.prose || r.cap), labels = runs.filter(r => !r.prose && !r.cap);

  // What's drawn, without the words: in squares of 4 pixels.
  const count = new Map();
  for (let i = 0; i < px.length; i += 4 * 97) { const k = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4; count.set(k, (count.get(k) || 0) + 1); }
  let paper = 0xfff, most = 0;
  count.forEach((c, k) => { if (c > most) { most = c; paper = k; } });
  const bg = [(paper >> 8 & 15) * 17, (paper >> 4 & 15) * 17, (paper & 15) * 17];
  const words = new Uint8Array(W * H);
  for (const r of runs) {
    // (Running text with room round it: a scan's isn't quite where its words are.)
    const mx = r.prose || r.cap ? r.h * 0.6 : 2, my = r.prose || r.cap ? r.h * 0.3 : 1;
    const x0 = Math.max(0, Math.floor(r.box[0] - mx)), x1 = Math.min(W, Math.ceil(r.box[2] + mx));
    for (let y = Math.max(0, Math.floor(r.box[1] - my)), y1 = Math.min(H, Math.ceil(r.box[3] + my)); y < y1; y++) words.fill(1, y * W + x0, Math.max(y * W + x0, y * W + x1));
  }
  const C = 4, cw = Math.ceil(W / C), ch = Math.ceil(H / C), ink = new Uint8Array(cw * ch), edge = 5;
  for (let y = edge; y < H - edge; y++) for (let x = edge; x < W - edge; x++) {
    const p = y * W + x;
    if (words[p]) continue;
    const i = p * 4;
    if (Math.abs(px[i] - bg[0]) > 34 || Math.abs(px[i + 1] - bg[1]) > 34 || Math.abs(px[i + 2] - bg[2]) > 34) { const c = (y / C | 0) * cw + (x / C | 0); if (ink[c] < 255) ink[c]++; }
  }
  // Joined up, over gaps of a few pixels.
  const parts = [], specks = [], seen = new Uint8Array(cw * ch), stack = [];
  for (let s = 0; s < ink.length; s++) {
    if (seen[s] || ink[s] < 2) continue;
    let x0 = cw, y0 = ch, x1 = 0, y1 = 0;
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const c = stack.pop(), cx = c % cw, cy = c / cw | 0;
      if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
      for (let yy = Math.max(0, cy - 2); yy <= Math.min(ch - 1, cy + 2); yy++) for (let xx = Math.max(0, cx - 2); xx <= Math.min(cw - 1, cx + 2); xx++) {
        const d = yy * cw + xx;
        if (!seen[d] && ink[d] >= 2) { seen[d] = 1; stack.push(d); }
      }
    }
    const box = [x0 * C, y0 * C, Math.min(W, (x1 + 1) * C), Math.min(H, (y1 + 1) * C)];
    if (box[2] - box[0] >= 16 || box[3] - box[1] >= 16) parts.push({ box, art: box.slice() }); else specks.push(box);
  }
  // A table's rules, the same length one above another, with its caption
  // by them: one box, whatever's between (its cells can read as text).
  const wide = b => b[2] - b[0] > W * 0.2 && b[3] - b[1] <= 12;
  for (const c of caps.filter(x => x.table)) {
    const set = parts.filter(p => wide(p.box) && figAlong(p.box, c.box, 0) > 0).sort((a, b) => a.box[1] - b.box[1]);
    const after = set.filter(p => p.box[1] >= c.box[3] - 6), before = set.filter(p => p.box[3] <= c.box[1] + 6).reverse();
    const list = after.length && after[0].box[1] - c.box[3] < 40 ? after : before.length && c.box[1] - before[0].box[3] < 40 ? before : null;
    if (!list) continue;
    const a = list[0].box, same = [];
    let end = list === after ? a[1] : a[3];
    for (const p of list) {
      if (Math.abs(p.box[0] - a[0]) > 10 || Math.abs(p.box[2] - a[2]) > 10) continue;
      const to = list === after ? p.box[1] : p.box[3];
      if (Math.abs(to - end) > H * 0.45 || caps.some(o => o !== c && o.box[1] > Math.min(a[1], to) && o.box[3] < Math.max(a[3], to) && figAlong(o.box, a, 0) > 0)) break;
      same.push(p); end = to;
    }
    if (same.length < 2) continue;
    const t = { box: same.map(p => p.box).reduce(figUnion), table: true };
    t.art = t.box.slice();
    parts.filter(p => figHit(p.box, t.box)).forEach(p => parts.splice(parts.indexOf(p), 1));
    parts.push(t);
  }
  // Each part grown to its labels, and parts near one another joined, never
  // over running text or a caption.
  const inside = (r, b) => figAlong(r.box, b, 0) > (r.box[2] - r.box[0]) * 0.3 && figAlong(r.box, b, 1) > (r.box[3] - r.box[1]) * 0.4;
  const blocked = (b, a, c) => solid.some(r => inside(r, b) && !(a && inside(r, a)) && !(c && inside(r, c)));
  const grow = p => {
    for (let go = true; go;) {
      go = false;
      for (const b of [...labels.map(r => r.box), ...specks]) {
        if (!figHit(p.box, b, 9) || (b[0] >= p.box[0] && b[1] >= p.box[1] && b[2] <= p.box[2] && b[3] <= p.box[3])) continue;
        const u = figUnion(p.box, b);
        if (!blocked(u, p.box)) { p.box = u; go = true; }
      }
    }
  };
  for (let round = 0, go = true; go && round < 8; round++) {
    go = false;
    parts.forEach(grow);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j], ox = figAlong(a.box, b.box, 0), oy = figAlong(a.box, b.box, 1);
      const near = (ox > 0 && oy > 0) || (ox > 0 && oy > -26) || (oy > 0 && ox > -26);
      if (!near) continue;
      const u = figUnion(a.box, b.box);
      if (!(ox > 0 && oy > 0) && blocked(u, a.box, b.box)) continue;
      parts[i] = { box: u, art: figUnion(a.art, b.art), table: a.table || b.table };
      parts.splice(j, 1); j = i; go = true;
    }
  }
  // Panels over one caption, further apart, with nothing but white between:
  // one figure.
  for (const c of caps.filter(x => !x.table)) {
    let sum = null;
    for (let go = true; go;) {
      go = false;
      const next = parts.filter(p => p !== sum && !p.table && p.box[1] < c.box[1] && p.box[3] <= c.box[3] && figAlong(p.box, c.box, 0) > 0.5 * Math.min(p.box[2] - p.box[0], c.box[2] - c.box[0]))
        .sort((a, b) => b.box[3] - a.box[3]);
      for (const p of next) {
        if (!sum) { if (c.box[1] - p.box[3] > 60) break; sum = p; go = true; break; }
        const u = figUnion(sum.box, p.box);
        if (-figAlong(sum.box, p.box, 1) > 80 || -figAlong(sum.box, p.box, 0) > 160 || blocked(u, sum.box, p.box)) continue;
        parts.splice(parts.indexOf(p), 1);
        sum.box = u; sum.art = figUnion(sum.art, p.art); go = true;
        break;
      }
    }
    if (sum) grow(sum);
  }
  const out = [];
  for (const p of parts) {
    const w = p.art[2] - p.art[0], h = p.art[3] - p.art[1];
    if (w < 44 || h < 32 || (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]) > W * H * (runs.length ? 0.8 : 0.5)) continue;
    // Its caption: the nearest, under it, over it or beside it.
    let cap = null, best = 60;
    for (const c of caps) {
      const ox = figAlong(p.box, c.box, 0), oy = figAlong(p.box, c.box, 1);
      const d = ox > 0 ? Math.max(0, -oy) : oy > 0 ? Math.max(0, -ox) + 10 : 1e9;
      if (d < best) { best = d; cap = c; }
    }
    // Mostly running text, and little drawn (a scan's stray ink): no figure.
    if (!p.table && !cap) {
      const b = p.box, area = (b[2] - b[0]) * (b[3] - b[1]);
      const text = runs.reduce((s, r) => s + Math.max(0, figAlong(r.box, b, 0)) * Math.max(0, figAlong(r.box, b, 1)), 0);
      let drawn = 0;
      for (let y = b[1] / C | 0; y < b[3] / C && y < ch; y++) for (let x = b[0] / C | 0; x < b[2] / C && x < cw; x++) if (ink[y * cw + x] >= 2) drawn += C * C;
      if (text > area * 0.3 && drawn < area * 0.7) continue;
    }
    // (Not over its caption.)
    if (cap && figAlong(p.box, cap.box, 0) > 0 && figAlong(p.box, cap.box, 1) > 0) {
      if (p.box[1] < cap.box[1]) p.box[3] = Math.min(p.box[3], cap.box[1] - 1); else p.box[1] = Math.max(p.box[1], cap.box[3] + 1);
    }
    const part = b => [b[0] / W, b[1] / H, b[2] / W, b[3] / H];
    out.push({ box: part(p.box), cap: cap ? part(cap.box) : null });
  }
  return out;
}
