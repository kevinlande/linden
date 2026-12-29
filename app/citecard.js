// Linden: a citation's card, in the reader: the pointer rested on a citation (or on an entry in the reference list), or a tap on one, shows the work cited, from your library or found online.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/citecard.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ a citation's card */
// Rest the pointer on a citation in the text, "Siegel (2010)" or "(Burge,
// 2010; Siegel, 2010)" (each name and year its own), on a link to the
// reference list ("[12]"), or on an entry in the list itself, for about
// half a second: a card shows the work: in your library (your rating,
// whether you've read it), or not, and where it was found; its title,
// authors, journal and year, and its abstract to open or close. On a
// touch screen a tap shows it; a link to the reference list, tapped or
// clicked, shows it too, with the link's own choices in it (Go to the
// page, Show in split screen), so there's one thing to read, not a card and a
// menu. Found from your library, the paper's own reference list (OpenAlex's,
// as Related has it), or the text of its entry looked up as Related's Add
// to library does; nothing asked online until a card is wanted, and each
// answer kept while Linden's open.
//
// A note's number (raised in the text, or a link to the note) shows the
// note itself first: its number, where it is, its words (six lines, then
// Show all), Go to note and Show in split screen; the cards of the works
// it cites, if any, below it, the part citing each underlined. A link to
// the reference list shows the entry as printed above its work's card.
//
// The card stays while the pointer is on the citation or the card, and a
// moment after it leaves one for the other (heading for the card, other
// citations crossed on the way don't count); used (the abstract opened,
// say), it stays until Esc, a tap elsewhere, or the page scrolled.
const CC = { el: null, key: '', want: null, pinned: false, inCard: false, showT: 0, hideT: 0, raf: 0, px: 0, py: 0, leave: null,
  list: [], at: 0, t: null, seq: 0, lit: [], found: new Map(), nodes: new WeakMap(), lines: new WeakMap(), absOpen: store.get('ccAbs', false) };
// (Settings: true, on hover or a click; 'click', only a click or a tap; false, never.)
const ccOn = () => store.get('citeCards', true) !== false;
const ccHoverOn = () => store.get('citeCards', true) === true;
const ccToolOk = () => (V.tool === 'read' || V.tool === 'select') && !V.selected;
const ccSleep = ms => new Promise(r => setTimeout(r, ms));
// A name's family name, as compared: lower case, without accents, the last word.
const ccFam = s => relFam(s).split(' ').pop();

/* ---- what's under the pointer */
// The text layer's run of text under a point, and the character in it (by
// halves, measuring the run up to each).
function ccSpanAt(x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest('.cc-card')) return null;
    if (el.tagName !== 'SPAN' || !el.closest('#vPages .textLayer, #vPeekPages .textLayer')) continue;
    const n = el.firstChild;
    if (!n || n.nodeType !== 3 || !n.data.trim() || el.childElementCount) continue;
    const r = document.createRange();
    let lo = 0, hi = n.data.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      r.setStart(n, 0); r.setEnd(n, mid + 1);
      if (r.getBoundingClientRect().right < x) lo = mid + 1; else hi = mid;
    }
    return { span: el, node: n, off: lo, layer: el.closest('.textLayer') };
  }
  return null;
}
// The layer's runs of text, in order (kept until it's drawn again).
function ccNodes(layer) {
  const k = layer.childElementCount, got = CC.nodes.get(layer);
  if (got && got.k === k && got.nodes.length && got.nodes[0].isConnected && got.nodes[got.nodes.length - 1].isConnected) return got.nodes;
  const nodes = [], w = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) if (n.data) nodes.push(n);
  CC.nodes.set(layer, { k, nodes });
  return nodes;
}
// Two lines in one column: across, they overlap for most of the shorter.
const ccSameCol = (L, M) => Math.min(L.r, M.r) - Math.max(L.l, M.l) > 0.5 * Math.min(L.r - L.l, M.r - M.l);
// Lines' runs joined as they read (a space between runs, but not after a
// hyphen), with where each run starts in them.
function ccJoin(lines) {
  const segs = [];
  let text = '';
  for (const L of lines) for (const u of L.runs) {
    const d = u.node.data;
    if (text && !/[\s\-\u2010\u2011]$/.test(text) && !/^\s/.test(d)) text += ' ';
    segs.push({ node: u.node, at: text.length });
    text += d;
  }
  return { text, segs };
}
// The words around the pointer: its line and two either side, of its own
// column and type size (in two columns, never the other column's words,
// as the runs' order on the page could give), joined as they read.
function ccWindow(hit) {
  const lines = ccLines(hit.layer), me = lines.find(L => L.runs.some(u => u.node === hit.node));
  if (!me) return ccWindowRuns(hit);
  const h = me.b - me.t;
  const col = lines.filter(L => L === me || (ccSameCol(L, me) && Math.abs(L.b - L.t - h) < h * 0.45)).sort((a, b) => a.t - b.t);
  const i = col.indexOf(me);
  let a = i, b = i;
  while (a > 0 && i - a < 2 && col[a].t - col[a - 1].b < h * 0.9) a--;
  while (b + 1 < col.length && b - i < 2 && col[b + 1].t - col[b].b < h * 0.9) b++;
  const w = ccJoin(col.slice(a, b + 1)), seg = w.segs.find(x => x.node === hit.node);
  return seg ? { text: w.text, segs: w.segs, pos: seg.at + hit.off } : ccWindowRuns(hit);
}
// (Where the lines can't be told: a few runs either side, in the page's order.)
function ccWindowRuns(hit) {
  let nodes = ccNodes(hit.layer), i = nodes.indexOf(hit.node);
  if (i < 0) { CC.nodes.delete(hit.layer); nodes = ccNodes(hit.layer); i = nodes.indexOf(hit.node); }
  if (i < 0) return null;
  const segs = [];
  let text = '';
  for (let j = Math.max(0, i - 8); j < Math.min(nodes.length, i + 9); j++) {
    const d = nodes[j].data;
    if (text && !/[\s\-\u2010\u2011]$/.test(text) && !/^\s/.test(d)) text += ' ';
    segs.push({ node: nodes[j], at: text.length });
    text += d;
  }
  const me = segs.find(x => x.node === hit.node);
  return { text, segs, pos: me.at + hit.off };
}
// The rectangles of a stretch of the window's text, on screen.
function ccRects(win, a, b) {
  const out = [];
  for (const s of win.segs) {
    const from = Math.max(a, s.at), to = Math.min(b, s.at + s.node.data.length);
    if (from >= to) continue;
    const r = document.createRange();
    r.setStart(s.node, from - s.at); r.setEnd(s.node, to - s.at);
    for (const q of r.getClientRects()) if (q.width && q.height) out.push(q);
  }
  return out;
}
// A citation "Name (Year)", "Name, Year", "Name and Name Year", "Name et
// al. (Year)", "van Name Year", and a second year after a first ("Siegel
// 2010, 2012"): the one around the pointer, if any.
const CC_NAME = "(?:(?:van|von|de|der|den|del|della|da|di|du|la|le|St\\.)\\s+)*\\p{Lu}[\\p{L}'\\u2019\\-]+";
const CC_WHO = new RegExp(`(${CC_NAME}(?:(?:,\\s*|\\s+)(?:and|&)\\s+${CC_NAME}|,\\s*${CC_NAME})*(?:,?\\s+et\\s+al\\.?)?)(?:'s|\\u2019s)?[\\s,]*\\(?\\s*$`, 'u');
const CC_YEAR = /(^|[^\d\p{L}])((?:1[5-9]|20)\d\d)([a-z])?(?![\d\p{L}])/gu;
const CC_STOP = new Set(('in see cf the a an as but and also following according since after before by from on at for if thus so yet when while unlike like ' +
  'contra pace compare contrast here this that these those it we i he she they our figure fig table section chapter vol no page pp ed eds trans ' +
  'january february march april may june july august september october november december spring summer autumn fall winter appendix part note ' +
  'however similarly moreover indeed still finally first second third notably likewise recently earlier later instead rather again then now ' +
  'nonetheless nevertheless conversely alternatively specifically importantly crucially therefore hence accordingly consequently meanwhile ' +
  'further furthermore additionally famously recall eg ie copyright act volume issue number vols').split(' '));
const ccStopName = s => CC_STOP.has(norm(String(s).split(/\s+/)[0]).replace(/\W/g, '')) || CC_STOP.has(ccFam(s));
// The initials before a name cited ("K. Li", "Z. Z. Li"), given where a
// paper cites two people of one name; or a given name's ("Kenneth J.").
const CC_INI = /(?:^|[\s(\[;,])((?:\p{Lu}\.[\s-]*){1,3})$/u;
const ccInitials = s => String(s || '').split(/[\s.\-\u2010\u2011]+/).filter(w => /^\p{Lu}/u.test(w)).map(w => srchFold(w[0])).join('');
// (How well they fit someone's: 2 the same, 1 as far as they go, 0 not.)
const ccIniFit = (ini, given) => { const g = ccInitials(given); return !ini || !g ? 1 : g === ini ? 2 : g.startsWith(ini) || ini.startsWith(g) ? 1 : 0; };
// Those that fit best, of works whose first author has the name.
function ccByIni(list, ini, given) {
  if (!ini) return list;
  const fit = list.map(x => ccIniFit(ini, given(x))), most = Math.max(0, ...fit);
  return most ? list.filter((x, i) => fit[i] === most) : [];
}
function ccCiteAt(win) {
  const c = ccCiteList(win.text).find(c => win.pos >= c.start && win.pos < c.end) || null;
  // (A name broken at a line's end, "McClel-land", whole again; not
  // "Johnson-Laird".)
  if (c) for (const { at } of win.segs || []) {
    if (win.text[at - 1] !== '-') continue;
    const a = /[\p{L}'\u2019]+$/u.exec(win.text.slice(0, at - 1)), b = /^\p{Ll}[\p{L}'\u2019]*/u.exec(win.text.slice(at));
    if (!a || !b || !c.who.includes(a[0] + '-' + b[0])) continue;
    c.who = c.who.replace(a[0] + '-' + b[0], a[0] + b[0]);
    c.fam = ccFam(([...c.who.matchAll(new RegExp(CC_NAME, 'gu'))].map(x => x[0])[0] || c.fam).replace(/['\u2019]s$/, ''));
  }
  return c;
}
// Every author-year citation in a text, in order.
function ccCiteList(text) {
  const win = { text }, out = [];
  let prev = null;
  for (const m of win.text.matchAll(CC_YEAR)) {
    const yAt = m.index + m[1].length, yEnd = m.index + m[0].length, before = win.text.slice(Math.max(0, yAt - 90), yAt), base = yAt - before.length;
    let cite = null;
    const w = CC_WHO.exec(before);
    // (Its names, less words before them that aren't ("However, Smith"),
    // and not part of a longer word.)
    const names = w && !(w.index > 0 && /\p{L}/u.test(before[w.index - 1])) ? [...w[1].matchAll(new RegExp(CC_NAME, 'gu'))] : [];
    while (names.length > 1 && ccStopName(names[0][0])) names.shift();
    if (names.length && !ccStopName(names[0][0])) {
      const at = w.index + names[0].index;
      // (Not a running head's journal and volume, "Synthese (2015) 192:", or a notice, "\u00a9 Springer 2015".)
      const after = win.text.slice(yEnd, yEnd + 12), lead = win.text.slice(Math.max(0, base + at - 3), base + at);
      if (!/^\)?\s*\d+\s*[:(]/.test(after) && !/\u00a9|\(c\)/i.test(lead)) {
        const ini = CC_INI.exec(before.slice(0, at)), from = ini ? at - ini[1].length : at;
        cite = { who: before.slice(from, w.index + w[1].length).replace(/\s+/g, ' '), fam: ccFam(names[0][0].replace(/['\u2019]s$/, '')), ini: ini ? ccInitials(ini[1]) : '', start: base + from };
      }
    } else if (!w && prev && /^\s*[a-z]?\s*[,;]\s*$/.test(win.text.slice(prev.end, yAt))) cite = { who: prev.who, fam: prev.fam, ini: prev.ini, start: yAt };
    if (!cite) { prev = null; continue; }
    Object.assign(cite, { year: m[2], letter: m[3] || '', end: yEnd + (win.text[yEnd] === ')' ? 1 : 0) });
    out.push(cite);
    prev = { who: cite.who, fam: cite.fam, ini: cite.ini, end: yEnd };
  }
  return out;
}
// A note's author-year citations ("see Futrell and Mahowald (2025)"), when
// it has no works cited in full or short: each once, as the note has it.
function ccNoteCites(text, works) {
  if (works && works.length) return [];
  const seen = new Set();
  return ccCiteList(text).filter(c => { const k = (c.ini || '') + '|' + c.who + '|' + c.year + c.letter; if (seen.has(k)) return false; seen.add(k); return true; })
    .map(c => ({ who: c.who, fam: c.fam, ini: c.ini, year: c.year, letter: c.letter, as: text.slice(c.start, c.end) }));
}
// The page a layer is on.
const ccPageOf = el => { const p = el.closest('.page'); return p ? +p.dataset.pageNumber : 0; };
// The reference list's lines on a page: its runs of text, grouped into
// lines (by height, and split where a gap shows two columns), each with
// its place on the page.
function ccLines(layer) {
  const pr = layer.getBoundingClientRect(), nodes = ccNodes(layer), k = Math.round(pr.width), got = CC.lines.get(layer);
  if (got && got.k === k && got.nodes === nodes) return got.lines;
  const runs = [], rg = document.createRange();
  nodes.forEach(n => {
    if (!n.data.trim() || !n.isConnected) return;
    rg.selectNodeContents(n);
    const r = rg.getBoundingClientRect();
    // (Not text set sideways, as a publisher's notice down the margin.)
    if (!r.width || !r.height || (r.height > r.width * 1.5 && n.data.trim().length > 2)) return;
    runs.push({ node: n, l: r.left - pr.left, r: r.right - pr.left, t: r.top - pr.top, b: r.bottom - pr.top });
  });
  runs.sort((a, b) => (a.t + a.b) - (b.t + b.b) || a.l - b.l);
  // (Two columns: the gutter, an upright strip in the middle of the page
  // that the runs on both sides of it keep clear of. Runs are never joined
  // across it, however narrow it is.)
  let gut = null;
  if (runs.length > 20) {
    let best = null;
    for (let x = pr.width * 0.3; x <= pr.width * 0.7; x += 2) {
      let cross = 0, left = 0, right = 0;
      for (const u of runs) { if (u.l < x - 1 && u.r > x + 1) cross++; else if (u.r <= x + 1) left++; else right++; }
      if (left >= 6 && right >= 6 && (!best || cross < best.cross)) best = { x, cross, n: Math.min(left, right) };
    }
    if (best && best.cross <= best.n * 0.15) gut = best.x;
  }
  const side = u => (gut == null ? 0 : u.r <= gut + 1 ? -1 : u.l >= gut - 1 ? 1 : 0);
  const lines = [];
  for (const u of runs) {
    const h = u.b - u.t, mid = (u.t + u.b) / 2;
    // (After the line's end, or before its start: a scan's note number,
    // set a little low, comes after the words beside it.)
    const g = Math.max(18, h * 1.8);
    // (A scan's boxes may overlap a little.)
    const near = L => { const gap = Math.max(u.l - L.r, L.l - u.r), w = Math.min(u.r - u.l, L.r - L.l); return gap < g && gap > -Math.max(2, w * 0.35); };
    const line = lines.find(L => Math.abs((L.t + L.b) / 2 - mid) < h / 2 && near(L) && side(u) * side(L) >= 0);
    if (line) { line.runs.push(u); line.l = Math.min(line.l, u.l); line.r = Math.max(line.r, u.r); line.t = Math.min(line.t, u.t); line.b = Math.max(line.b, u.b); }
    else lines.push({ runs: [u], l: u.l, r: u.r, t: u.t, b: u.b });
  }
  lines.forEach(L => L.runs.sort((p, q) => p.l - q.l));
  lines.forEach(L => { L.text = L.runs.map(u => u.node.data).join(' ').replace(/\s+/g, ' ').trim(); });
  CC.lines.set(layer, { k, nodes, lines });
  return lines;
}
// The reference list's heading on the page where it starts, if any.
const CC_HEAD = /^\s*(?:\d+\.?\s*)?(?:references(?: cited)?|bibliography|works cited|literature cited|reference list|literature)\s*$/i;
function ccListHead(layer) {
  const got = CC.heads && CC.heads.get(layer), lines = ccLines(layer);
  if (got && got.lines === lines) return got.head;
  const head = lines.find(L => CC_HEAD.test(L.text)) || null;
  (CC.heads = CC.heads || new WeakMap()).set(layer, { lines, head });
  return head;
}
// A line in the list: on a page after the one it starts on; on that one,
// below its heading in its column, or in a column to its right.
function ccInList(layer, L) {
  const page = ccPageOf(layer);
  if (!V.endPage || page < V.endPage) return false;
  if (page > V.endPage) return true;
  const h = ccListHead(layer);
  if (!h || !L) return true;
  return (ccSameCol(L, h) && L.t >= h.t) || L.l > h.l + 30 && !ccSameCol(L, h) && L.l > h.r;
}
// The entry in the reference list under a point: its line, then up to
// where the entry starts and down to where the next does (by the hanging
// indent; with none, by "[12]" or "Name, I." starting a line after one
// ending in a full stop).
function ccEntryAt(hit, x, y) {
  const page = ccPageOf(hit.layer);
  if (!V.endPage || page < V.endPage) return null;
  const pr = hit.layer.getBoundingClientRect(), lines = ccLines(hit.layer), px = x - pr.left, py = y - pr.top;
  const me = lines.find(L => py >= L.t - 1 && py <= L.b + 1 && px >= L.l - 2 && px <= L.r + 2);
  if (!me || !ccInList(hit.layer, me)) return null;
  // (Its column: the lines mostly over and under it, not the other
  // column's, nor a line across both.)
  const col = lines.filter(L => L === me || (ccSameCol(L, me) && L.r - L.l < (me.r - me.l) * 1.6 + 40 && ccInList(hit.layer, L) && !CC_HEAD.test(L.text))).sort((a, b) => a.t - b.t);
  // (A hanging indent: a fair share of the lines set in, not one stray
  // line. Without one, a space above a line wider than the lines' own
  // spacing also starts an entry.)
  const minL = Math.min(...col.map(L => L.l)), inset = col.filter(L => L.l > minL + 6 && L.l < minL + 60).length;
  const hanging = inset >= Math.max(2, col.length * 0.2);
  const gaps = col.slice(1).map((L, j) => L.t - col[j].b).filter(g => g > -2).sort((p, q) => p - q), g0 = gaps.length ? gaps[gaps.length >> 2] : 0;
  const startsAt = j => {
    const L = col[j];
    if (hanging) return L.l <= minL + 3;
    return /^\s*(\[\d+\]|\d+\.)\s/.test(L.text) || (j > 0 && /\.\s*$/.test(col[j - 1].text) && CC_ENTRY_START.test(L.text)) ||
      (j > 0 && L.t - col[j - 1].b > g0 + (L.b - L.t) * 0.3);
  };
  let a = col.indexOf(me), b = a;
  const near = j => col[j].t - col[j - 1].b < (col[j].b - col[j].t) * 1.5;
  while (a > 0 && !startsAt(a) && near(a) && b - a < 8) a--;
  while (b + 1 < col.length && !startsAt(b + 1) && b - a < 8 && near(b + 1)) b++;
  const part = col.slice(a, b + 1);
  const text = part.map(L => L.text).join(' ').replace(/-\s+(?=\p{Ll})/gu, '').replace(/\s+/g, ' ').trim();
  if (!refLike(text, page)) return null;
  return { kind: 'entry', key: 'E:' + page + ':' + Math.round(part[0].t), text, page,
    rects: part.map(L => new DOMRect(pr.left + L.l, pr.top + L.t, L.r - L.l, L.b - L.t)) };
}
// A citation in a footnote, in full ("Descartes, Philosophical Works, ed.
// Haldane and Ross (New York: Dover, 1955), vol. 1, p. 8"): the footnote
// under the pointer (its lines smaller than the page's, in its lower half,
// from where it starts, with its number, to where the next does), and of it
// the part between semicolons the pointer's in, if that reads as a
// reference. Its card as an entry's in a reference list.
function ccNoteAt(hit, x, y) {
  const pr = hit.layer.getBoundingClientRect(), lines = ccLines(hit.layer), px = x - pr.left, py = y - pr.top;
  const me = lines.find(L => py >= L.t - 1 && py <= L.b + 1 && px >= L.l - 2 && px <= L.r + 2);
  if (!me) return null;
  // (In the page's lower part; the notes below a gap wider than the lines'
  // own spacing: the footnote rule. Where the notes' type is smaller than
  // the page's (most papers), only lines as small are the notes, so body
  // text after a gap -- a heading, a figure -- never is. A scan's text,
  // read by OCR, may not be smaller, so there it's where the lines are.)
  const H = pr.height;
  if (me.t < H * 0.45) return null;
  const lh = me.b - me.t, hs = lines.map(L => L.b - L.t).sort((p, q) => p - q), body = hs[hs.length >> 1] || lh;
  const small = lh < body * 0.93;
  const col = lines.filter(L => L === me || (ccSameCol(L, me) && L.t > H * 0.3 && (!small || L.b - L.t < body * 0.93))).sort((a, b) => a.t - b.t);
  const minL = Math.min(...col.map(L => L.l));
  const gapAbove = j => j > 0 && col[j].t - col[j - 1].b > lh * 0.9;
  // (A note's number, or a scan's misreading of it -- a stray mark -- after
  // a line ending a sentence.)
  // (Or indented, a number the paper's notes have on this page.)
  const ni = ccNotes(), pgN = ccPageOf(hit.layer);
  const known = j => { const m = /^\s*(\d{1,3})(?!\d)/.exec(col[j].text); return !!(m && ni && ni.notes.some(q => q.page === pgN && q.n === +m[1])); };
  const startsAt = j => (/^\s*[\d*\u2020\u2021\u00a7]{1,3}(?!\d)/.test(col[j].text) && col[j].l <= minL + 14) || gapAbove(j) || known(j) ||
    (j > 0 && /[.?!]["\u201d)]?\s*$/.test(col[j - 1].text) && /^\s*[^\p{L}\d\s(\u201c"\[]/u.test(col[j].text));
  let a = col.indexOf(me), b = a;
  while (a > 0 && !startsAt(a) && b - a < 10) a--;
  while (b + 1 < col.length && !startsAt(b + 1) && b - a < 10) b++;
  // (Below the body text: a gap above where it starts, or above the
  // small lines (which may be the page's first).)
  if (small) { if (a === 0 && lines.some(L => L.b <= col[0].t && ccSameCol(L, me) && col[0].t - L.b < lh * 0.5)) return null; }
  else if (!gapAbove(a) && !col.slice(0, a).some((L, j) => gapAbove(j + 1) && j + 1 <= a)) return null;
  const part = col.slice(a, b + 1), w = ccJoin(part);
  const hs2 = w.segs.find(q => q.node === hit.node);
  if (!hs2) return null;
  const pos = hs2.at + hit.off, text = w.text;
  // (Its parts (see ccCuts); the one the pointer's in.)
  const cuts = ccCuts(text);
  let k = 0;
  while (k + 1 < cuts.length - 1 && pos >= cuts[k + 1]) k++;
  const from = cuts[k], raw = text.slice(from, cuts[k + 1]).replace(/[;\s]+$/, '');
  const lead = raw.match(/^\s*(?:[\d*\u2020\u2021\u00a7]{1,3}\s*)?(?:(?:see(?: also)?|cf\.|e\.g\.,?|for (?:example|instance),?|compare)\s+)?/i)[0];
  let clean = raw.slice(lead.length).replace(/-\s+(?=\p{Ll})/gu, '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  let short = null;
  if ((!refLike(clean, ccPageOf(hit.layer)) || ccShortOnly(clean)) && !ccFullLike(clean)) {
    // (A short note, "Grice, 'Causal Theory', 142", or "Ibid., 10": the
    // work an earlier note cites in full.)
    const num = +((/^\s*(\d{1,3})/.exec(part[0].text) || [])[1] || 0);
    const w = ccNoteWork(clean, ccPageOf(hit.layer), num);
    if (!w) return null;
    short = clean; clean = w.text;
  }
  // (Lit: just its words.)
  const rects = ccRects(w, from + lead.length, from + raw.length);
  return { kind: 'entry', note: true, short, key: 'N:' + ccPageOf(hit.layer) + ':' + Math.round(part[0].t) + ':' + from, text: clean, page: ccPageOf(hit.layer), rects };
}

/* ---- the paper's notes */
// Footnotes (or endnotes, after a "Notes" heading) read from every page's
// text once a paper, each with its number, its page and the works it
// cites: in full, or a short note or "Ibid." taken back to an earlier
// note's full citation. For a short note's card, and a note's number in
// the text. (Built in the background; used once it's there.)
const CC_FOOT_JUNK = /^(this content downloaded|all use subject|downloaded from|copyright|\u00a9)/i;
// (What comes after a paper's endnotes.)
const CC_NOTES_END = /^\s*(?:references(?: cited)?|bibliography|works cited|literature cited|appendix(?:\s+[\dA-Z])?|acknowledge?ments?|open peer commentary|authors?['\u2019]?s? response)\s*:?\s*$/i;
// The gap between a page's two columns: an upright strip near its middle
// that what's on both sides keeps clear of (0: one column).
function ccGutter(items, Wd) {
  const runs = items.filter(it => it.str && it.str.trim()).map(it => ({ l: it.transform[4], r: it.transform[4] + (it.width || 0) }));
  if (runs.length <= 20) return 0;
  let best = null;
  for (let x = Wd * 0.35; x <= Wd * 0.65; x += 2) {
    let cross = 0, left = 0, right = 0;
    for (const u of runs) { if (u.l < x - 1 && u.r > x + 1) cross++; else if (u.r <= x + 1) left++; else right++; }
    if (left >= 6 && right >= 6 && (!best || cross < best.cross)) best = { x, cross, n: Math.min(left, right) };
  }
  return best && best.cross <= best.n * 0.15 ? best.x : 0;
}
function ccNotes() {
  const doc = V.doc;
  if (!doc) return null;
  if (CC.ni && CC.ni.doc === doc) return CC.ni.ready ? CC.ni : null;
  const ni = CC.ni = { doc, ready: false, notes: [], works: [] };
  (async () => {
    let last = 0, inEnd = false;
    const pages = [], sizes = new Map();
    for (let n = 1; n <= doc.numPages && CC.ni === ni; n++) {
      let tc, view;
      try { const pg = await doc.getPage(n); tc = await pg.getTextContent(); view = pg.view; } catch (err) { continue; }
      const H = view ? view[3] - view[1] : 792, Wd = view ? view[2] - view[0] : 612;
      const rows = [], gut = ccGutter(tc.items, Wd);
      tc.items.forEach(it => {
        if (!it.str || !it.str.trim()) return;
        const y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || 0, row = rows.find(r => Math.abs(r.y - y) < Math.max(1.5, h * 0.3));
        if (row) { row.items.push(it); row.h = Math.max(row.h, h); } else rows.push({ y, h, items: [it] });
      });
      // (A row's pieces: split where a gap shows another column; joined
      // with no space where they touch, as a raised note number does.)
      let cells = [];
      rows.forEach(r => {
        r.items.sort((a, b) => a.transform[4] - b.transform[4]);
        let c = null;
        r.items.forEach(it => {
          const x = it.transform[4], h = Math.abs(it.transform[3]) || r.h;
          // (Never across the gap between two columns, however narrow.)
          if (c && (x - c.r > Math.max(14, h * 2) || (gut && c.r <= gut + 2 && x >= gut - 2))) c = null;
          if (!c) { c = { y: r.y, h: 0, x, r: x, text: '' }; cells.push(c); }
          else if (x - c.r > h * 0.15 && !/\s$/.test(c.text) && !/^\s/.test(it.str)) c.text += ' ';
          c.text += it.str; c.r = x + (it.width || 0); c.h = Math.max(c.h, h);
        });
      });
      cells.forEach(c => { c.text = c.text.replace(/\s+/g, ' ').trim(); });
      // (Not a page's number, at its top or foot.)
      cells = cells.filter(c => c.text && !(/^[\divxlc]{1,4}$/i.test(c.text) && (c.y < H * 0.07 || c.y > H * 0.93) && !cells.some(d => d !== c && Math.abs(d.y - c.y) < 2)));
      // (Two columns: down the left, then the right.)
      const two = gut || (cells.filter(c => c.x > Wd * 0.45).length >= 6 && cells.filter(c => c.r < Wd * 0.55).length >= 6);
      const colOf = c => (two && c.x > (gut ? gut - 2 : Wd * 0.45) ? 1 : 0);
      cells.sort((a, b) => colOf(a) - colOf(b) || b.y - a.y || a.x - b.x);
      // (A note's number raised on its own: put on the line below it.)
      for (let i = 0; i + 1 < cells.length; i++) {
        const c = cells[i], d = cells[i + 1];
        if (/^\d{1,3}$/.test(c.text) && !/^\s*[.\u00b7]?\s*\d/.test(d.text) && colOf(c) === colOf(d) && c.y - d.y < Math.max(c.h, d.h) * 1.3 && c.y - d.y >= 0 && Math.abs(c.x - d.x) < 30) { d.text = c.text + ' ' + d.text; d.x = Math.min(c.x, d.x); c.text = ''; }
      }
      const rowsC = cells.filter(c => c.text);
      rowsC.forEach(r => { const k = Math.round(r.h * 2) / 2; sizes.set(k, (sizes.get(k) || 0) + r.text.length); });
      pages.push({ n, H, rowsC, colOf });
    }
    // (The paper's own type size: the size most of its words are in, over
    // all its pages; a page mostly of notes has the notes' size most.)
    const body = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0];
    const bodyH = body ? body[0] : 10;
    // (Running heads and feet, the same on several pages but for the
    // page's number: no part of a note.)
    const edge = (r, H) => (r.y > H * 0.9 || r.y < H * 0.1 ? r.text.replace(/[\d\s]+/g, '') : ''), runs = new Map();
    for (const p of pages) new Set(p.rowsC.map(r => edge(r, p.H)).filter(k => k.length > 3)).forEach(k => runs.set(k, (runs.get(k) || 0) + 1));
    for (const p of pages) {
      const head = r => { const k = edge(r, p.H); return !!k && runs.get(k) >= 3; }, ys = p.rowsC.filter(head).map(r => r.y);
      // (And the page's number beside one.)
      p.rowsC = p.rowsC.filter(r => !head(r) && !(/^[\divxlc]{1,4}$/i.test(r.text) && ys.some(y => Math.abs(y - r.y) < 3)));
    }
    // (A "Notes" heading; or "Note", with one below it.)
    const isHead = (rows, i) => /^\s*(?:end)?notes\s*$/i.test(rows[i].text) || (/^\s*note\s*$/i.test(rows[i].text) && !!rows[i + 1] && /^\s*1\b/.test(rows[i + 1].text));
    let noteH = 0, off = false, held = null;
    for (const { n, H, rowsC, colOf } of pages) {
      // (The notes: smaller lines in the lower part; or, from a "Notes"
      // heading on, every line.)
      let cur = inEnd && !off ? ni.notes[ni.notes.length - 1] || null : null;
      // (Below the column's last line of body text: not a quotation set
      // small within it.)
      const lastBody = [0, 1].map(k => { let j = -1; rowsC.forEach((r, i) => { if (colOf(r) === k && r.h >= bodyH * 0.97 && r.text.length >= 40 && r.y > H * 0.07 && !CC_FOOT_JUNK.test(r.text)) j = i; }); return j; });
      rowsC.forEach((r, i) => {
        if (isHead(rowsC, i)) { inEnd = true; off = false; held = null; cur = null; noteH = 0; last = 0; return; }
        // (The gap was above the column's foot: they go on in the next.)
        if (inEnd && off && (!i || colOf(rowsC[i - 1]) !== colOf(r))) { off = false; cur = held; }
        // (Endnotes end at the next heading, or where larger type goes on;
        // past a wide gap, only the next note's number goes on with them.)
        if (inEnd && ni.notes.length && noteH) {
          const larger = x => !x || x.h > noteH * 1.1, nx = rowsC[i + 1], up = rowsC[i - 1];
          if (CC_NOTES_END.test(r.text) || (r.h > noteH * 1.3 && r.text.length > 3) || (larger(r) && larger(nx) && larger(rowsC[i + 2]) && r.text.length > 20)) { inEnd = false; cur = null; }
          else if (up && colOf(up) === colOf(r) && up.y - r.y > noteH * 3.2) { if (!off) held = cur; off = true; cur = null; }
        }
        const foot = inEnd ? true : r.h < bodyH * 0.93 && r.y < H * 0.55 && i > lastBody[colOf(r)];
        if (!foot || CC_FOOT_JUNK.test(r.text)) return;
        const m = /^\s*[.\u00b7]?\s*(\d{1,3})(?![\d,.]\d)\.?\s*(?=\S)/.exec(r.text), num = m ? +m[1] : 0;
        // (Numbered on from the last, through the paper or a chapter: a
        // jump only to a page's first footnote, a note or two missed by
        // a scan otherwise.)
        const firstHere = !ni.notes.length || ni.notes[ni.notes.length - 1].page !== n;
        if (m && ((num === 1 && (firstHere || !last)) || (num > last && num <= last + (off ? 1 : firstHere && !inEnd ? 20 : 2)))) {
          last = num; off = false;
          if (inEnd) noteH = noteH || r.h;
          cur = { n: num, page: n, end: inEnd, text: r.text.slice(m[0].length) };
          ni.notes.push(cur);
        } else if (cur && (cur.page === n || cur.end)) cur.text += ' ' + r.text;
      });
    }
    // (With endnotes, a small line or two elsewhere that begins with a
    // number, as a figure's or a section's: not footnotes.)
    if (ni.notes.filter(x => x.end).length >= 3) {
      const run = ni.notes.map((x, i) => !x.end && [ni.notes[i - 1], ni.notes[i + 1]].some(y => y && !y.end && Math.abs(y.n - x.n) === 1));
      ni.notes = ni.notes.filter((x, i) => x.end || run[i]);
    }
    // (Each note's works, in order: what a short note or Ibid. points back to.)
    ni.notes.forEach((note, i) => {
      note.text = note.text.replace(/-\s+(?=\p{Ll})/gu, '');
      note.order = i;
      note.works = [];
      const cuts = ccCuts(note.text);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const raw = note.text.slice(cuts[k], cuts[k + 1]).replace(/[;\s]+$/, '');
        const lead = raw.match(/^\s*(?:(?:see(?: also)?|cf\.|e\.g\.,?|for (?:example|instance),?|compare)\s+)?/i)[0];
        const part = raw.slice(lead.length).trim();
        if (!part) continue;
        const w = ccNoteWorkIn(ni, part, i);
        if (w) note.works.push(w);
      }
    });
    ni.ready = true;
  })().catch(err => console.warn('The paper\u2019s notes:', err));
  return null;
}
// A work as a note cites it in full: its words, and its first author's
// family name ("P. F. Strawson, Individuals ..." -> strawson).
function ccFullWork(part, order) {
  // (After words of the note's own: "For a discussion, see Richard
  // Wollheim, Painting as an Art ...".)
  const see = /\b(?:see(?: also)?|cf\.|in|of|from|by)\s+(?=(?:\p{Lu}[\p{L}.'\u2019-]*\s+){1,3}\p{Lu}[\p{L}'\u2019-]+,)/u.exec(part);
  if (see && !/^(?:\p{Lu}[\p{L}.'\u2019-]*\s+){0,3}\p{Lu}[\p{L}'\u2019-]+,/u.test(part)) part = part.slice(see.index + see[0].length);
  const who = /^((?:\p{Lu}\.\s*)*(?:\p{Lu}[\p{L}'\u2019-]+\s+){0,3}?\p{Lu}[\p{L}'\u2019-]+)(?:,|\s+and\s|\s+&\s)/u.exec(part);
  return { text: part, fam: who ? ccFam(who[1]) : '', order };
}
// A note's part: a full citation, or Ibid., or a short one ("Grice,
// 'Causal Theory', 142"; "Strawson, Individuals, 9"), taken back to the
// latest earlier work it fits (by name, and the short title's words).
// (A full citation in a note: a reference, "(City: Publisher, Year)", or
// a title in quotation marks with a year.)
const ccFullLike = part => (refLike(part, 0) || /\([^()]{2,80}:\s*[^()]{2,120}?(?:1[5-9]|20)\d\d[a-z]?[^()]{0,80}\)/.test(part) ||
  (/[\u2018\u201c"'][^\u2019\u201d"']{6,}[\u2019\u201d"']/.test(part) && /\b(?:1[5-9]|20)\d\d\b/.test(part))) && !ccShortOnly(part) && !/\bop\.\s*cit\b/i.test(part);
function ccNoteWorkIn(ni, part, order) {
  if (ccFullLike(part)) { const w = ccFullWork(part, order); ni.works.push(w); return w; }
  const before = ni.works.filter(w => w.order <= order);
  // (Ibid.: the last work cited before it.)
  if (/^ibid\b/i.test(part)) return before.length ? before[before.length - 1] : null;
  const m = /^((?:\p{Lu}[\p{L}.'\u2019-]*\s+){0,3}\p{Lu}[\p{L}'\u2019-]+(?:\s+(?:and|&)\s+(?:\p{Lu}[\p{L}.'\u2019-]*\s+){0,3}\p{Lu}[\p{L}'\u2019-]+)?),\s*(.*)$/u.exec(part);
  if (!m) return null;
  const fam = ccFam(m[1].split(/\s+(?:and|&)\s+/)[0]);
  const title = m[2].replace(/,?\s*(?:pp?\.\s*)?[\divxlc\u2013\u2014\-,\s]+\.?$/i, '').replace(/,?\s*op\.\s*cit\.?/i, '').replace(/[\u201c\u201d"'\u2018\u2019]/g, '');
  const words = srchFold(title).split(/[^a-z0-9]+/).filter(x => x.length > 3);
  for (let i = before.length - 1; i >= 0; i--) {
    const w = before[i];
    if (w.fam !== fam) continue;
    const f = srchFold(w.text);
    if (!words.length || words.filter(x => f.includes(x)).length >= Math.ceil(words.length * 0.6)) return w;
  }
  // (Nothing before it: "Fodor, LOT 2, op. cit., 173" with its title is
  // enough to look up.)
  if (words.length >= 2 && ni.works) { const w = ccFullWork(part.replace(/,?\s*op\.\s*cit\.?/i, ''), order); w.fam = w.fam || fam; ni.works.push(w); return w; }
  return null;
}
// The work a short note or Ibid. under the pointer means (see ccNoteAt).
function ccNoteWork(part, page, num) {
  const ni = ccNotes();
  if (!ni) return null;
  const note = ni.notes.find(x => x.page === page && x.n === num) || ni.notes.find(x => x.page === page && srchFold(x.text).includes(srchFold(part).slice(0, 30)));
  if (!note) return null;
  // (Its part that this is: the first that begins as it does.)
  const head = srchFold(part).slice(0, 20);
  const cuts = ccCuts(note.text);
  let k = 0;
  for (let j = 0; j + 1 < cuts.length; j++) if (srchFold(note.text.slice(cuts[j], cuts[j + 1])).includes(head)) { k = j; break; }
  const w = ccNoteWorkIn({ notes: ni.notes, works: ni.works.slice() }, part, note.order);
  return w || note.works[Math.min(k, note.works.length - 1)] || null;
}
// A note's number in the text, under the pointer: digits set small or
// raised, or against the word before ("represents.5"), that are a note on
// this page (or an endnote). Its card has the works the note cites.
function ccNoteNumAt(hit) {
  const ni = ccNotes();
  if (!ni || !ni.notes.length) return null;
  const d = hit.node.data, o = hit.off;
  if (!/\d/.test(d[o] || '')) return null;
  let a = o, b = o + 1;
  while (a > 0 && /\d/.test(d[a - 1])) a--;
  while (b < d.length && /\d/.test(d[b])) b++;
  if (b - a > 3) return null;
  const num = +d.slice(a, b), page = ccPageOf(hit.layer);
  // (Raised: a run of its own, smaller than the line's; or glued on.)
  const r = document.createRange();
  r.setStart(hit.node, a); r.setEnd(hit.node, b);
  const box = r.getBoundingClientRect(), line = ccLines(hit.layer).find(L => L.runs.some(u => u.node === hit.node));
  // (Not the page's own number, in its head or foot.)
  const lr = hit.layer.getBoundingClientRect();
  if (box.bottom < lr.top + lr.height * 0.055 || box.top > lr.bottom - lr.height * 0.055) return null;
  const lh = line ? line.b - line.t : box.height;
  const alone = !d.slice(0, a).trim() && !d.slice(b).trim();
  // (Nor digits as large as the word they touch, and level with it: part
  // of a name in small capitals.)
  const lb = hit.layer.getBoundingClientRect().left, ri = alone && line ? line.runs.findIndex(u => u.node === hit.node) : -1, pv = ri > 0 ? line.runs[ri - 1] : null, me = line && line.runs[ri];
  if (pv && /\p{L}\s*$/u.test(pv.node.data) && box.left - lb - pv.r < 1.5 && Math.abs((pv.b - pv.t) - (me.b - me.t)) < 1 && Math.abs(pv.b - me.b) < 1) return null;
  const glued = a > 0 && /[\p{L}.,;:!?)\u201d\u2019'"]/u.test(d[a - 1]) && !/\d/.test(d[b] || '');
  const lettered = glued && /\p{L}/u.test(d[a - 1]) && box.height >= lh * 0.85;
  if (!(alone && box.height < lh * 0.85) && !glued && !(alone && line && box.bottom < line.b - lh * 0.15)) return null;
  // (A footnote on this page, or an endnote further on.)
  // (Endnotes: after a "Notes" heading, or a later page of notes with none
  // on this one.)
  const endish = x => x.end || (x.page > page && !ni.notes.some(y => y.page === page) && ni.notes.filter(y => y.page === x.page).length >= 3);
  const note = ni.notes.find(x => x.n === num && x.page === page && !x.end) || ni.notes.find(x => x.n === num && x.page >= page && endish(x));
  if (!note) return null;
  if (lettered && !ccNoteCount(ccNoteOf(note))) return null;
  const works = note.works.map(w => w.text);
  return { kind: 'note', n: num, notePage: note.page, works, text: works[0] || '', key: 'F:' + page + ':' + num, page, rects: [box], note: ccNoteOf(note) };
}
// A note as its preview has it.
const ccNoteOf = note => ({ n: note.n, page: note.page, end: !!note.end, text: note.text, works: note.works.map(w => w.text), cites: ccNoteCites(note.text, note.works) });
// (How many works a note cites, either way.)
const ccNoteCount = note => note.works.length + (note.cites ? note.cites.length : 0);
// A link that's a note's number ("7", raised, as a publisher's PDF links
// its notes): the number, or 0. (Its words only the number: not "Fig. 3".)
function ccLinkNum(t) {
  const r = t.rects && t.rects[0];
  if (!r || r.width > 40) return 0;
  const hit = ccSpanAt(r.left + r.width / 2, r.top + r.height / 2);
  if (!hit) return 0;
  const d = hit.node.data;
  let o = hit.off;
  if (!/\d/.test(d[o] || '')) { if (/\d/.test(d[o - 1] || '')) o--; else if (/\d/.test(d[o + 1] || '')) o++; else return 0; }
  let a = o, b = o + 1;
  while (a > 0 && /\d/.test(d[a - 1])) a--;
  while (b < d.length && /\d/.test(d[b])) b++;
  if (b - a > 3) return 0;
  // (Not "Figure 3", "Section 4", "eq. (5)", "p. 12", nor an index's
  // "perception, 45".)
  let before = d.slice(0, a);
  if (!before.trim()) { const sp = hit.node.parentNode && hit.node.parentNode.previousElementSibling; before = sp ? sp.textContent : ''; }
  if (/(?:^|[^\p{L}])(fig(ure)?s?|tab(le)?s?|sec(tion)?s?|eqs?|equations?|ch(ap(ter)?)?s?|pp?|pages?|parts?|vols?|nos?|appendix|theorem|lemma|def(inition)?|prop(osition)?|examples?|ex)\.?\s*\(?\s*$/iu.test(before) || /\u00a7\s*$|,\s+$|[\u2013\u2014-]\s*$/.test(before)) return 0;
  const rg = document.createRange();
  rg.setStart(hit.node, a); rg.setEnd(hit.node, b);
  const w = rg.getBoundingClientRect().width;
  return w && r.width <= w * 1.8 + 8 ? +d.slice(a, b) : 0;
}
// The note a numbered link goes to: from the notes found in the paper (its
// number, on the page it goes to or one beside it), or else the words
// where it goes.
async function ccLinkNote(t) {
  const n = ccLinkNum(t), w = t.where;
  if (!n || !w) return null;
  const ni = ccNotes();
  const note = ni && (ni.notes.find(x => x.n === n && x.page === w.page) || ni.notes.find(x => x.n === n && Math.abs(x.page - w.page) <= 1));
  if (note) return ccNoteOf(note);
  let text = '';
  try { text = await ccDestText(t.dest, w); } catch (err) { text = ''; }
  // (Not found among the paper's notes: a note only if the words where
  // it goes start with its number.)
  const lead = new RegExp('^\\s*' + n + '(?!\\d)\\.?\\s*');
  if (!lead.test(text)) return null;
  text = text.replace(lead, '').trim();
  // (Up to the next note's number, after a sentence's end.)
  const next = new RegExp('[.!?\\u201d"\')\\]]\\s+' + (n + 1) + '\\.?\\s+(?=[\\p{Lu}\\u201c"(])', 'u').exec(text);
  if (next) text = text.slice(0, next.index + 1);
  return text ? { n, page: w.page, end: false, text, works: [], cites: ccNoteCites(text, []) } : null;
}
// A note's parts, where each starts: between semicolons, and after a full
// stop that ends a reference with its year ("... 1955), p. 8. See also
// Jones ...") or a short one ("Ibid., 10. Grice, ..."), not an initial's or
// an abbreviation's. (Its end last, past the text.)
function ccCuts(text) {
  const cuts = [0];
  for (const m of text.matchAll(/;\s+|\.\s+(?=[\p{Lu}\u201c"'(])/gu)) {
    const end = m.index + m[0].length, sofar = text.slice(cuts[cuts.length - 1], m.index);
    if (m[0][0] === '.') {
      const word = (sofar.match(/(\S+)$/) || ['', ''])[1].replace(/^\W+/, '');
      const done = /(?:1[5-9]|20)\d\d/.test(sofar) || /^\s*ibid\b/i.test(sofar) || /,\s*(?:pp?\.\s*)?\d[\d\u2013\u2014-]*$/.test(sofar);
      if (!done || /\s$/.test(sofar) || /^\p{Lu}$/u.test(word) || CC_ABBR.has(word.toLowerCase())) continue;
    }
    cuts.push(end);
  }
  cuts.push(text.length + 1);
  return cuts;
}
// (Words a full stop follows inside a reference.)
const CC_ABBR = new Set('ed eds vol vols pp p no nos trans tr cf al eg ie ch chap chs sec n nn repr rev esp fig ff f op cit ibid id jr sr st dr mr ms mrs univ dept proc j u ser suppl pt bk ms mss col cols orig edn introd'.split(' '));
function ccShortOnly(clean) {
  // (Its years all in short citations, "Klein (2009)", "Sarkar 2015a": a list of them, not a full one.
  // A book's "(Oxford: Clarendon Press, 2009)" kept out first: its year isn't one.)
  if (/\([^()]*:\s*\p{L}[^()]*(?:1[5-9]|20)\d\d[^()]*\)/u.test(clean)) return false;
  const rest = clean.replace(/\p{Lu}[\p{L}'\u2019\-]+(?:\s+(?:et al\.|and|&)\s*(?:\p{Lu}[\p{L}'\u2019\-]+)?)?,?\s*\(?\s*(?:1[5-9]|20)\d\d[a-z]?(?:\s*[,;]\s*(?:1[5-9]|20)\d\d[a-z]?)*\)?/gu, ' ');
  return !/(?:1[5-9]|20)\d\d/.test(rest);
}
// A link within the paper: its destination, from the link's address
// (PDF.js writes a named destination there, or the array as JSON).
function ccLinkDest(a) {
  const h = a.getAttribute('href') || '';
  if (!h.startsWith('#') || h.length < 2) return null;
  let s = h.slice(1);
  // (PDF.js writes it with escape(): %XX, and %uXXXX past Latin-1.)
  try { s = decodeURIComponent(s); } catch (err) { s = s.replace(/%u([0-9a-f]{4})|%([0-9a-f]{2})/gi, (m, u, h) => String.fromCharCode(parseInt(u || h, 16))); }
  if (/^(page|nameddest|zoom|search)=/.test(s)) return null;
  if (s.startsWith('[')) { try { const d = JSON.parse(s); return Array.isArray(d) ? d : null; } catch (err) { return null; } }
  return s;
}
// What's under the pointer: a link to the list, an entry in it, or a
// citation in the text.
function ccTargetAt(x, y) {
  const top = document.elementFromPoint(x, y);
  if (!top || !top.closest('#vPages, #vPeekPages')) return null;
  const a = top.closest('.annotationLayer a');
  if (a) {
    const dest = ccLinkDest(a);
    return dest ? { kind: 'link', key: 'L:' + a.getAttribute('href') + ':' + ccPageOf(a), dest, a, page: ccPageOf(a), rects: [...a.getClientRects()] } : null;
  }
  const hit = ccSpanAt(x, y);
  if (!hit) return null;
  const num = ccNoteNumAt(hit);
  if (num) return num;
  const entry = ccEntryAt(hit, x, y) || ccNoteAt(hit, x, y);
  if (entry) return entry;
  if (V.endPage && ccPageOf(hit.layer) >= V.endPage && ccInList(hit.layer, ccLines(hit.layer).find(L => L.runs.some(u => u.node === hit.node)))) return null;
  const win = ccWindow(hit), cite = win && ccCiteAt(win);
  if (!cite) return null;
  const rects = ccRects(win, cite.start, cite.end);
  // (Not a running head or a footer: "Analytic Philosophy, 2026".)
  const lr = hit.layer.getBoundingClientRect();
  if (rects.length && (rects[0].bottom < lr.top + lr.height * 0.055 || rects[0].top > lr.bottom - lr.height * 0.055)) return null;
  return { kind: 'cite', page: ccPageOf(hit.layer), key: 'C:' + ccPageOf(hit.layer) + ':' + cite.who + ':' + cite.year + cite.letter + ':' + Math.round(rects[0] ? rects[0].top : 0), who: cite.who, fam: cite.fam, ini: cite.ini, year: cite.year, letter: cite.letter, rects };
}

/* ---- the works it could be */
// The paper's reference list from OpenAlex (as Related has it): asked
// once, waited for a while.
async function ccRefs() {
  const e = infoEntry();
  if (!e) return null;
  const st = relState(e);
  if (!st.refs && !st.errs.refs && !isOffline()) {
    if (!st.busy) relFetch(e, st).catch(() => {});
    for (let i = 0; i < 60 && (st.busy || st.work === undefined) && !st.refs && !st.errs.work; i++) await ccSleep(250);
  }
  return st.refs || null;
}
// Your library's works by a name and a year.
const ccMine = (fam, year) => ENTRIES.filter(x => x.f.year === year && ((x.a && x.a[0] && ccFam(x.a[0][0]) === fam) || (!(x.a && x.a.length) && x.e && x.e[0] && ccFam(x.e[0][0]) === fam)));
// One from OpenAlex, or one of yours, as the card has it: yours if it's in
// the library.
const ccItem = c => c.e ? c : (tsHave(c) ? { e: tsHave(c), from: c } : c);
function ccDedupe(list) {
  const out = [], seen = new Set();
  list.map(ccItem).forEach(c => {
    const k = c.e ? 'e:' + c.e.k : 'c:' + (c.doi || plainTitle(c.title));
    if (!seen.has(k)) { seen.add(k); out.push(c); }
  });
  return out;
}
// Where a citation's entry is in the reference list (its page, and its
// words): the first place on the pages from where the list starts where
// the name comes before the year.
// (A line starting an entry: "Smith, J.", "Van der Waerden, B.", "de Vries, H.")
const CC_ENTRY_START = /^(?:(?:van|von|de|der|den|del|della|da|di|du|la|le)\s+)*\p{Lu}[\p{L}'\u2019-]+(?:\s+(?:van|von|de|der|den|del|da|di|du|la|le|Van|Von|De|Der|Den|Del|Da|Di|Du|La|Le)){0,3}(?:\s+\p{Lu}[\p{L}'\u2019-]+)?,\s*\p{Lu}/u;
const ccEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The reference list's pages' text (from where it starts to the end; or
// the last few), read once a paper.
function ccRefPages() {
  const doc = V.doc;
  if (!doc) return Promise.resolve([]);
  const from = V.endPage || Math.max(1, doc.numPages - 5);
  if (CC.rt && CC.rt.doc === doc && CC.rt.from === from) return CC.rt.loading;
  const loading = (async () => {
    const out = [];
    for (let n = from; n <= doc.numPages; n++) {
      if (SRCH.doc === doc && SRCH.pages) { out.push({ n, text: SRCH.pages[n - 1] || '' }); continue; }
      try { out.push({ n, text: (await (await doc.getPage(n)).getTextContent()).items.map(it => it.str + (it.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' ') }); }
      catch (err) { /* (a page that won't read) */ }
    }
    return out;
  })();
  CC.rt = { doc, from, loading };
  return loading;
}
// (Where the next entry starts: "Smith, J." after a full stop that isn't
// an initial's (". Smith" but not "J. P. Forgas, W."), or after a DOI or
// a page number.)
const CC_NEXT_ENTRY = /(?:(?<![\s.(]\p{Lu})\.|\d|\/\S*|\])\s+(?=(?:(?:van|von|de|der|den|del|da|di|du|la|le)\s+)*\p{Lu}[\p{L}'\u2019-]+(?:\s+(?:van|von|de|der|den|Van|Von|De|Der)){0,2}(?:\s+\p{Lu}[\p{L}'\u2019-]+)?,\s*\p{Lu}\.)/u;
// (Another work by the same people as the entry before it, their names left
// out, or a dash for them: "(1988) Cognitive penetration ...".)
const CC_SAME_WHO = /(?:[.\]]|\d|\/\S*)\s+(?:[\u2014\u2013_-]{2,}|\u2014)?[.,]?\s*\(?((?:1[5-9]|20)\d\d)([a-z])?(?:\/\d{4})?\)?[.,:]?\s+(?=[\p{Lu}\u201c\u2018"'])/gu;
// (What a list puts after an entry: "[aWJML]", who cites it there.)
const ccUntag = s => s.replace(/\s*\[[A-Za-z][A-Za-z, ]{0,80}\]\s*$/, '').trim();
// (With the initials cited, theirs, of two of one name; else the first.)
async function ccEntryFor(fam, year, near, ini, letter, who) {
  if (!V.doc) return null;
  const re = new RegExp('(^|[^a-z])' + ccEsc(fam) + '(?![a-z])', 'g');
  const tidyWords = s => {
    // (Up to who cites it, "[aWJML]", if the list says.)
    const tag = /[.\d]\s*\[[A-Za-z][A-Za-z, ]{0,80}\]/.exec(s);
    return ccUntag((tag ? s.slice(0, tag.index + 1) : s).trim().replace(/-\s+(?=\p{Ll})/gu, '').replace(/(10\.\d{4,9}\/(?:\S*[/.\-(])?)\s+(?=[\w(])/g, '$1'));
  };
  // (Every entry it could be, and the one that fits best: written as an
  // entry is, with the initials cited, and the co-authors.)
  const look = (n, text, strict, pageAt) => {
    const fold = srchFold(text);
    let best = null;
    const add = (f, names, starts) => {
      const given = (/^[^\s,]+\s*,?\s*([^,(&\d]{1,40})/.exec(names) || ['', ''])[1].replace(/\s+and\s.*$/, '');
      const fit = (starts ? 100 : 0) + (ini ? ccIniFit(ini, given) * 10 : 0) + ccWhoFit(who, names);
      if (!best || fit > best.fit) best = Object.assign(f, { fit });
    };
    for (const m of fold.matchAll(re)) {
      const at = m.index + m[1].length;
      // (Not a co-author's name: "Jones, A., & Smith, B.")
      if (/(&|\band|,)\s*$/.test(fold.slice(Math.max(0, at - 8), at))) continue;
      // (Off the list's pages: only as an entry starts, "Zizzo, D. J.",
      // not a citation in the text, "Zizzo, 2010".)
      if (strict && !/^,\s*(?:\p{Lu}\.|\p{Lu}\p{Ll}+\s+(?!&|and\b))/u.test(text.slice(at + fam.length - 1).replace(/^[^,\s]*/, ''))) continue;
      // (Its own year, or "(in press)": the first after the name, not the next entry's; its
      // words up to where the next entry starts.)
      const after = text.slice(at, at + 1000), fy = /(^|\D)((?:1[5-9]|20)\d\d)([a-z](?![a-z]))?(?!\d)|\((?:in press|in prep(?:aration|\.)?|submitted|forthcoming|to appear|under review|unpublished|n\.\s?d\.)[^()]{0,12}\)/i.exec(after);
      // (Many authors, as an entry starts: its year further on.)
      const starts = /^[^\s,]+,\s*\p{Lu}\./u.test(after);
      if (!fy || fy.index > (starts ? 400 : 120)) continue;
      const names = after.slice(0, fy.index).replace(/[\s(]+$/, ''), from = fy.index + fy[0].length;
      // (Not a citation in the text: "Levelt et al. (1991)".)
      if (/^\S+(?:\s+et\s+al\.?|\s+(?:&|and)\s+\S+)$/.test(names)) continue;
      if (fy[2] === year && !(letter && fy[3] && fy[3] !== letter)) {
        const nx = CC_NEXT_ENTRY.exec(after.slice(from));
        let len = nx ? from + nx.index + nx[0].length : Math.max(from + 200, 320);
        const sm = [...after.slice(from, len).matchAll(CC_SAME_WHO)].find(s => /\]|\(/.test(s[0]));
        if (sm) len = from + sm.index + 1;
        // (Words and DOIs broken at a line's end, joined.)
        add({ page: pageAt ? pageAt(at) : n, text: tidyWords(after.slice(0, len)) }, names, starts);
      } else if (!strict && starts) {
        // (Theirs, but of another year: one below it with no name of its own.)
        const rest = text.slice(at + from, at + from + 6000), nm = CC_NEXT_ENTRY.exec(rest), part = nm ? rest.slice(0, nm.index + nm[0].length) : rest;
        const same = [...part.matchAll(CC_SAME_WHO)], i = same.findIndex(s => s[1] === year && (!letter || !s[2] || s[2] === letter));
        if (i < 0) continue;
        const s = same[i], open = s.index + s[0].search(/\(?(?:1[5-9]|20)\d\d/), end = i + 1 < same.length ? same[i + 1].index + 1 : part.length;
        add({ page: pageAt ? pageAt(at + from + open) : n, text: tidyWords(names + ' ' + part.slice(open, Math.min(end, open + 400))), bare: part.slice(open, open + 24).trim() }, names, starts);
      }
    }
    return best;
  };
  const list = await ccRefPages();
  // (The list as one text: an entry, or the works of one name, can run
  // over a page's end.)
  let whole = '';
  const marks = list.map(({ n, text }) => { const at = whole.length; whole += text + ' '; return { n, at }; });
  const pageAt = i => { let n = marks.length ? marks[0].n : 0; for (const m of marks) if (m.at <= i) n = m.n; return n; };
  const hit = look(0, whole, false, pageAt);
  if (hit) return hit;
  // (A collection, each part with its own list, as commentaries are: the
  // citation's page and the next few.)
  if (near) {
    const seen = new Set(list.map(p => p.n));
    for (let n = near; n <= Math.min(V.doc.numPages, near + 3); n++) {
      if (seen.has(n)) continue;
      const text = await ccPageText(n);
      const f = text && look(n, text, true);
      if (f) return f;
    }
  }
  return null;
}
// How well an entry's authors fit those cited: "Meyer & Schriefers" with
// Schriefers second, "Meyer et al." with three or more, "Meyer" alone.
function ccWhoFit(who, names) {
  if (!who) return 0;
  const cited = [...String(who).replace(/['\u2019]s$/, '').matchAll(new RegExp(CC_NAME, 'gu'))].map(m => ccFam(m[0])).slice(1);
  const f = srchFold(names), more = (f.match(/,\s*(?:\p{Ll}\.[\s-]*)+|\s(?:&|and)\s/gu) || []).length;
  if (/\bet\s+al\b/.test(who)) return more > 2 || /\bet al\b/.test(f) ? 3 : more > 1 ? 1 : 0;
  if (cited.length) return cited.every(c => f.includes(c)) ? 3 : 0;
  return /\s(?:&|and)\s|\bet al\b/.test(f) ? 0 : 3;
}
// A page's text, read once.
async function ccPageText(n) {
  const doc = V.doc;
  if (!CC.pt || CC.pt.doc !== doc) CC.pt = { doc, m: new Map() };
  if (CC.pt.m.has(n)) return CC.pt.m.get(n);
  let text = '';
  if (SRCH.doc === doc && SRCH.pages && SRCH.pages[n - 1]) text = SRCH.pages[n - 1];
  else { try { text = (await (await doc.getPage(n)).getTextContent()).items.map(it => it.str + (it.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' '); } catch (err) { text = ''; } }
  CC.pt.m.set(n, text);
  return text;
}
// The works an entry's words could be: in the paper's list from OpenAlex,
// in your library, or (with neither) looked up online.
async function ccForText(text) {
  const q = refQuery(text);
  if (CC.found.has(q)) return CC.found.get(q);
  const words = new Set(tsWords(q)), mine = [];
  ENTRIES.forEach(x => {
    if (!x.f.year || !words.has(x.f.year)) return;
    const who = (x.a && x.a.length ? x.a : x.e || []).map(p => p[1] ? p[0] + ', ' + p[1] : p[0]);
    if (!who.length || !tsWords(tsFamily(who[0])).every(w => words.has(w))) return;
    const fit = refFit({ title: String(x.f.title || '').replace(/[{}]/g, ''), people: who, year: x.f.year }, q);
    if (fit > 0) mine.push({ e: x, fit });
  });
  // (Yours at once, if the paper's list isn't here yet.)
  const refs = ccRefsNow() || (mine.length ? null : await ccRefs());
  let list = (refs || []).map(c => Object.assign({}, c, { fit: refFit(c, q) })).filter(c => c.fit > 0).concat(mine);
  if (!list.length && !isOffline()) {
    try {
      const doi = npDoi((/\b(10\.\d{4,9}\/[^\s"<>]+)/.exec(q) || [])[1] || '').replace(/[.,;)\]]+$/, '');
      // (A DOI that finds nothing -- one cut off where its line breaks --
      // and the entry's words are looked up instead.)
      let found = doi ? await refByDoi(doi).then(c => ({ list: c ? [c] : [] })).catch(() => ({ list: [] })) : null;
      if (!found || !found.list.length) found = await tsFind(q);
      const fits = l => l.map(c => Object.assign(c, { fit: refFit(c, q) })).filter(c => c.fit > 0 || (c.doi && q.toLowerCase().includes(c.doi.toLowerCase())));
      list = fits(found.list);
      // (Nothing for the whole of it: its title alone.)
      const title = !list.length && refTitle(q);
      if (title) list = fits((await tsFind(title)).list);
    } catch (err) { list = null; }
  }
  if (list) {
    list = ccDedupe(list.sort((a, b) => (b.fit || 0) - (a.fit || 0))).slice(0, 4);
    if (list.length) CC.found.set(q, list);
  }
  return list || [];
}
// The works a citation in the text could be: those in the paper's list
// with that name and year; else yours; else its entry's words looked up.
// (Yours at once, if the list isn't here yet: not waited for.)
const ccRefsNow = () => { const e = infoEntry(); return e ? relState(e).refs || null : null; };
async function ccForCite(t) {
  const k = 'C|' + (infoEntry() ? infoEntry().k : '') + '|' + (t.ini || '') + '|' + (t.who || t.fam) + '|' + t.year + (t.letter || '');
  if (CC.found.has(k)) return CC.found.get(k);
  const byWho = (l, people) => { const fit = l.map(x => ccWhoFit(t.who, people(x).map((p, i) => (i ? ' & ' : '') + p).join(''))), most = Math.max(0, ...fit); return l.filter((x, i) => fit[i] === most); };
  const mine = byWho(ccByIni(ccMine(t.fam, t.year), t.ini, x => ((x.a && x.a[0]) || (x.e && x.e[0]) || [])[1]), x => (x.a && x.a.length ? x.a : x.e || []).map(p => p[0]));
  if (!ccRefsNow() && mine.length && !(t.letter && mine.length > 1)) return ccDedupe(mine.map(e => ({ e }))).slice(0, 4);
  const refs = await ccRefs();
  let list = byWho(ccByIni((refs || []).filter(c => c.year === t.year && c.people[0] && ccFam(tsFamily(c.people[0])) === t.fam), t.ini, c => c.people[0].split(',')[1]), c => c.people.map(p => tsFamily(p)));
  if (!list.length) list = mine.map(e => ({ e }));
  if (!list.length) {
    t.entry = t.entry || await ccEntryFor(t.fam, t.year, t.page, t.ini, t.letter, t.who);
    if (t.entry) list = await ccForText(t.entry.text);
  }
  // ("1997b", of several that year: the one its entry is.)
  if (t.letter && list.length > 1) {
    t.entry = t.entry || await ccEntryFor(t.fam, t.year, t.page, t.ini, t.letter, t.who);
    const q = t.entry && refQuery(t.entry.text), fit = q ? list.filter(c => refFit(c.e ? { title: String(c.e.f.title || '').replace(/[{}]/g, ''), people: (c.e.a || []).map(p => p[0]), year: c.e.f.year } : c, q) > 0) : [];
    if (fit.length) list = fit;
    else if (t.entry) { const l = await ccForText(t.entry.text); if (l.length) list = l; }
  }
  list = ccDedupe(list).slice(0, 4);
  // (Nothing found isn't kept: it may be found later, back online.)
  if (list.length) CC.found.set(k, list);
  return list;
}
// A link's destination's entry: the lines at that place on its page (from
// the destination's top down, in its column), to where the next starts.
async function ccDestText(dest, where, fam) {
  const page = await V.doc.getPage(where.page), tc = await page.getTextContent();
  let d = dest;
  if (typeof d === 'string') d = await V.doc.getDestination(d);
  const left = Array.isArray(d) && d[1] && d[1].name === 'XYZ' && typeof d[2] === 'number' ? d[2] : null;
  const top = where.top == null ? Infinity : where.top + 2;
  const items = tc.items.filter(it => it.str && it.str.trim() && it.transform[5] <= top && (left == null || it.transform[4] >= left - 6));
  let rows = [];
  items.sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]).forEach(it => {
    const y = it.transform[5], row = rows.find(r => Math.abs(r.y - y) < 2);
    if (row) row.items.push(it); else rows.push({ y, items: [it] });
  });
  // (Each row's runs: split where a gap shows another column.)
  rows.forEach(r => {
    r.segs = [];
    let run = [r.items[0]];
    const done = () => r.segs.push({ x: run[0].transform[4], text: run.map(it => it.str).join(' ').replace(/\s+/g, ' ').trim() });
    for (let i = 1; i < r.items.length; i++) {
      const p = run[run.length - 1], it = r.items[i];
      if (it.transform[4] - (p.transform[4] + (p.width || 0)) > 12) { done(); run = [it]; } else run.push(it);
    }
    done();
  });
  if (!rows.length) return '';
  // (Its column: where the name cited starts a line, near the top -- a
  // destination as wide as the page (Elsevier's) says only how high; else
  // the first.)
  let x0 = rows[0].segs[0].x;
  if (fam) {
    const f = srchFold(fam);
    const hit = rows.slice(0, 4).flatMap(r => r.segs).find(g => srchFold(g.text).slice(0, 60).includes(f));
    if (hit) x0 = hit.x;
  }
  rows = rows.map(r => { const g = r.segs.find(q => Math.abs(q.x - x0) <= 40); return g && { y: r.y, x: g.x, text: g.text }; }).filter(Boolean);
  // (From the line with the name, if it's a little below the top.)
  if (fam) { const f = srchFold(fam), i = rows.slice(0, 4).findIndex(r => srchFold(r.text).slice(0, 60).includes(f)); if (i > 0) rows = rows.slice(i); }
  if (!rows.length) return '';
  const out = [rows[0].text], xs = rows[0].x;
  for (let i = 1; i < rows.length && i < 7; i++) {
    const r = rows[i];
    if (rows[i - 1].y - r.y > 30) break;
    if (r.x <= xs + 1 && (/^\s*(\[\d+\]|\d+\.)\s/.test(r.text) || (/\.\s*$/.test(rows[i - 1].text) && CC_ENTRY_START.test(r.text)))) break;
    out.push(r.text);
  }
  return out.join(' ').replace(/-\s+(?=\p{Ll})/gu, '');
}
// The citation a link is on ("Pimenta & Tirapicos, 2015": its name and
// year), to check what the link leads to against; none for "[12]".
function ccLinkCite(t) {
  const r = t.rects && t.rects[0];
  if (!r) return null;
  const hit = ccSpanAt(r.left + Math.min(4, r.width / 2), r.top + r.height / 2), win = hit && ccWindow(hit);
  const c = win && ccCiteAt(win);
  if (c) return { fam: c.fam, ini: c.ini, year: c.year, letter: c.letter, who: c.who };
  const fam = ccLinkFam(t);
  return fam ? { fam, year: null } : null;
}
// (Its words: the name in them, and the year, both there.)
const ccHasCite = (text, c) => { const f = srchFold(String(text)); return f.includes(c.fam) && (!c.year || new RegExp('(^|\\D)' + c.year + '(\\D|$)').test(text)); };
// A work found for it: by that name (an author's, among the first few) and
// year, or a year either side (online first, then in print).
function ccFits(item, c) {
  const e = item.e, year = +(e ? e.f.year : item.year) || 0;
  if (c.year && Math.abs(year - +c.year) > 1) return false;
  const who = e ? (e.a && e.a.length ? e.a : e.e || []).map(p => p[0]) : (item.people || []).map(p => tsFamily(p));
  return who.slice(0, 6).some(n => ccFam(n) === c.fam || srchFold(String(n)).includes(c.fam));
}
// The name in a link's own words ("Pimenta & Tirapicos, 2015"): the first
// one that isn't a common word.
function ccLinkFam(t) {
  const r = t.rects && t.rects[0];
  if (!r) return '';
  const hit = ccSpanAt(r.left + Math.min(4, r.width / 2), r.top + r.height / 2);
  if (!hit) return '';
  const win = ccWindow(hit);
  if (!win) return '';
  const words = win.text.slice(Math.max(0, win.pos - 2), win.pos + 80);
  const m = [...words.matchAll(new RegExp(CC_NAME, 'gu'))].map(x => x[0]).find(w => !ccStopName(w));
  return m ? ccFam(m) : '';
}
const ccIsRef = where => !!(where && V.endPage && where.page >= V.endPage);

/* ---- the card */
function ccNames(c) {
  const who = c.e ? (c.e.a && c.e.a.length ? c.e.a : c.e.e || []).map(p => p[1] ? p[1] + ' ' + p[0] : p[0])
    : (c.people || []).map(p => { const [f, g] = String(p).split(/,\s*/); return g ? g + ' ' + f : f; });
  return who.length > 3 ? who[0] + ' et al.' : who.join(', ').replace(/, ([^,]*)$/, who.length > 2 ? ', and $1' : ' and $1');
}
// Its abstract: yours; or OpenAlex's (by its ID or DOI), or Semantic
// Scholar's; asked for once.
async function ccAbstract(c) {
  const own = c.e ? String(c.e.f.abstract || '').replace(/[{}]/g, '').trim() : '';
  if (own) return own;
  if (c.abs !== undefined) return c.abs;
  // (One in your library with none of its own: looked up by its DOI, as
  // a work found online is.)
  if (c.e) {
    const doi = String(c.e.f.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim();
    let text = '';
    if (doi && !isOffline()) { try { text = await npAbstract({ id: 'doi:' + doi, doi }); } catch (err) { text = ''; } }
    c.abs = String(text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').replace(/^abstract[:.\s]+/i, '').trim();
    return c.abs;
  }
  let text = '';
  try {
    const id = String(c.id || '').replace(/^https?:\/\/openalex\.org\//, '');
    if (/^W\d+$/.test(id)) {
      const r = await npFetch(NP_OA + '/works/' + id + '?select=abstract_inverted_index');
      if (r.ok) text = npUninvert((await r.json()).abstract_inverted_index);
    }
    if (!text && c.doi) text = await npAbstract({ id: 'doi:' + c.doi, doi: c.doi });
  } catch (err) { /* none, then */ }
  c.abs = String(text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').replace(/^abstract[:.\s]+/i, '').trim();
  return c.abs;
}
const CC_I = {
  read: '<path d="M2.5 6h6a3.5 3.5 0 0 1 3.5 3.5V20a2.5 2.5 0 0 0-2.5-2.5h-7zM21.5 6h-6A3.5 3.5 0 0 0 12 9.5V20a2.5 2.5 0 0 1 2.5-2.5h7z"/>',
  go: '<path d="M4 12h14"/><path d="M13 6l6 6-6 6"/>', peek: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 13.5h17"/>',
  inbox: '<path d="M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 13h4.5l1.5 2.5h4l1.5-2.5H20"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  down: '<path d="M6 9l6 6 6-6"/>', up: '<path d="M6 15l6-6 6 6"/>', l: '<path d="M15 6l-6 6 6 6"/>', r: '<path d="M9 6l6 6-6 6"/>' };
const ccIcon = k => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${CC_I[k]}</svg>`;
const ccBtn = (act, icon, label, primary) => `<button type="button" class="btn${primary ? ' primary' : ''}" data-cc="${act}">${ccIcon(icon)}<span>${label}</span></button>`;
// Where the work is cited from, as the card's buttons go there.
function ccGoButtons(t) {
  if (ccHeadText(t)) return '';
  if (t.kind === 'link' && t.where) return ccBtn('go', 'go', 'Go to reference') + (handheld() ? '' : ccBtn('peek', 'peek', 'Show in split screen'));
  if (t.kind === 'cite' && t.entry) return ccBtn('ref', 'go', 'Go to reference') + (handheld() ? '' : ccBtn('refpeek', 'peek', 'Show in split screen'));
  // (An endnote: on a later page.)
  if (t.kind === 'note' && t.notePage !== t.page) return ccBtn('note', 'go', 'Go to note');
  return '';
}
// The note (or the reference list's entry) shown above the work's card:
// its words, or none.
const ccHeadText = t => (t.note ? t.note.text : t.kind === 'link' && ccIsRef(t.where) && t.text ? t.text : '');
function ccHead(t, c) {
  const text = ccHeadText(t);
  if (!text) return '';
  const note = t.note, n = note ? note.n : ccLinkNum(t), page = note ? note.page : t.where.page;
  const label = note ? 'Note ' + n : 'Reference' + (n ? ' ' + n : '');
  const where = page === t.page ? 'this page' : (note && note.end ? 'Notes, page ' : 'page ') + page;
  // (The part citing the work shown below, underlined.)
  const at = note && c && c.citedAs ? text.indexOf(c.citedAs) : -1;
  const words = at < 0 ? esc(text) : esc(text.slice(0, at)) + '<mark>' + esc(c.citedAs) + '</mark>' + esc(text.slice(at + c.citedAs.length));
  const long = text.length > 300;
  const what = note ? 'note' : 'reference';
  return `<div class="cc-bd"><p class="cc-nh">${ccIcon(note ? 'note' : 'list')}<b>${esc(label)}</b> \u00b7 ${esc(where)}</p>` +
    `<p class="cc-nt${long ? (CC.noteOpen ? ' open' : ' clamp') : ''}">${note ? `<span class="cc-nn">${n}</span>` : ''}${words}</p>` +
    (long ? `<button type="button" class="cc-more" data-cc="nall" aria-expanded="${!!CC.noteOpen}">${CC.noteOpen ? 'Less' + ccIcon('up') : 'Show all' + ccIcon('down')}</button>` : '') + `</div>` +
    `<div class="cc-acts">${ccBtn('ngo', 'go', 'Go to ' + what)}${handheld() ? '' : ccBtn('npeek', 'peek', 'Show in split screen')}<span class="cc-sp"></span>` +
    `<button type="button" class="cc-ib" data-cc="ncopy" title="Copy the ${what}" aria-label="Copy the ${what}">${ICON.copy}</button></div>`;
}
function ccDraw() {
  const t = CC.t;
  if (!CC.el || !t) return;
  const c = CC.list[CC.at];
  const head = ccHead(t, c);
  CC.el.classList.toggle('cc-wide', !!head);
  CC.el.setAttribute('aria-label', t.note ? 'The note' : 'The work cited');
  let html;
  if (head && t.note && !ccNoteCount(t.note)) html = '';
  else if (head && CC.list.loading) html = `<div class="cc-bd"><p class="cc-wait"><span class="cc-spin"></span>Looking up the work${t.note && ccNoteCount(t.note) > 1 ? 's' : ''} cited\u2026</p></div>`;
  else if (CC.list.loading) {
    html = `<div class="cc-bd"><p class="cc-wait"><span class="cc-spin"></span>Looking up${t.fam ? ' ' + esc(t.who) + ' (' + esc(t.year) + ')' : ''}\u2026</p></div>`;
  } else if (!c) {
    const why = isOffline() ? 'Offline, and not in your library.' : t.kind === 'cite' ? (t.entry ? 'In the paper\u2019s reference list, but not found in your library or online.' : 'Not in your library or the paper\u2019s reference list.') : 'Not in your library or online.';
    const text = t.entry ? t.entry.text : t.text;
    html = `<div class="cc-bd"><p class="cc-kind">Not found</p><p class="cc-m">${why}</p></div>` +
      `<div class="cc-acts">${ccGoButtons(t)}${text ? ccBtn('search', 'search', 'Find\u2026') : ''}</div>`;
  } else {
    const e = c.e;
    const pager = CC.list.length > 1 ? `<span class="cc-pager"><button type="button" data-cc="prev" aria-label="Previous">${ccIcon('l')}</button>${CC.at + 1} of ${CC.list.length}<button type="button" data-cc="next" aria-label="Next">${ccIcon('r')}</button></span>` : '';
    const stars = e ? Math.max(0, Math.min(5, e.rating || 0)) : 0;
    const inIb = !e && ibHas(c), passed = !e && !inIb && ibPassed(c);
    const kind = e ? `<span class="cc-dot"></span>In your library${stars ? ` <span class="cc-stars" aria-label="${stars} stars">${'\u2605'.repeat(stars)}${'\u2606'.repeat(5 - stars)}</span>` : ''}${e.f.read === '1' ? ' \u00b7 Read' : ''}`
      : inIb ? `<span class="pill ib-pill">${ICON.inbox}Inbox</span> added ${esc(ago(Math.round(inIb.added / 1000)))}`
      : 'Not in your library' + (c.src ? ' \u00b7 found on ' + esc(c.src) : '') + (passed ? ` \u00b7 <span class="cc-passed">you passed on it, ${esc(ago(Math.round((passed.passedAt || passed.at) / 1000)))}</span>` : '');
    const title = e ? String(e.f.title || '').replace(/[{}]/g, '') : c.title;
    const venue = e ? e.venue : c.venue, year = e ? e.f.year : c.year;
    const meta = [esc(ccNames(c)), venue ? '<i>' + esc(String(venue).replace(/[{}]/g, '')) + '</i>' : '', esc(year || '')].filter(Boolean).join(' \u00b7 ');
    const abs = c.absText;
    const absHtml = abs === undefined ? `<p class="cc-abs cc-abs-wait">\u2026</p>` : abs ? `<p class="cc-abs${CC.absOpen ? ' open' : ''}">${esc(abs)}</p>` +
      `<button type="button" class="cc-more" data-cc="abs" aria-expanded="${CC.absOpen}">${CC.absOpen ? 'Less' + ccIcon('up') : 'Abstract' + ccIcon('down')}</button>` : '';
    let acts = '';
    if (e) {
      acts += readablePdfs(e).length ? ccBtn('open', 'read', 'Read', true) : ccBtn('show', 'read', 'Show in library', true);
      acts += ccGoButtons(t) + '<span class="cc-sp"></span>';
      if (!RL.has(e.k)) acts += `<button type="button" class="cc-ib" data-cc="rl" title="Add to reading list" aria-label="Add to reading list">${ICON.bookmarkAdd}</button>`;
      acts += `<button type="button" class="cc-ib" data-cc="copy" title="Copy the reference" aria-label="Copy the reference">${ICON.copy}</button>`;
    } else if (inIb) {
      acts += (inIb.pdf ? ccBtn('ibread', 'read', 'Read', true) : '') + ccBtn('ibshow', 'inbox', 'Show in Inbox', !inIb.pdf) + ccGoButtons(t);
    } else acts += ccBtn('add', 'plus', 'Add\u2026', true) + (gs ? ccBtn('ib', 'inbox', 'Add to Inbox') : '') + ccGoButtons(t);
    html = `<div class="cc-bd"><p class="cc-kind">${kind}${pager}</p><p class="cc-t">${esc(title)}</p><p class="cc-m">${meta}</p>${absHtml}</div><div class="cc-acts">${acts}</div>`;
  }
  if (head) html = head + (html ? `<div class="cc-work">${html}</div>` : '');
  CC.el.innerHTML = html;
  ccPlace();
  if (CC.focusNext && !CC.list.loading) {
    const b = CC.el.querySelector('.cc-acts button, button');
    if (b) { b.focus({ preventScroll: true }); CC.focusNext = false; }
  }
}
// Beside what it's about: under it, or over it if there's no room below,
// a few pixels away (close enough to move to without leaving).
function ccPlace() {
  const t = CC.t, el = CC.el;
  if (!t || !el || !t.rects.length) return;
  const top = Math.min(...t.rects.map(r => r.top)), bottom = Math.max(...t.rects.map(r => r.bottom));
  const left = t.kind === 'entry' ? Math.max(...t.rects.map(r => r.right)) + 10 : t.rects[t.rects.length - 1].left;
  const w = el.offsetWidth, h = el.offsetHeight;
  let x, y;
  if (t.kind === 'entry' && left + w < innerWidth - 8) { x = left; y = Math.max(8, Math.min(innerHeight - h - 8, top - 10)); }
  else {
    x = Math.max(8, Math.min(innerWidth - w - 8, t.kind === 'entry' ? t.rects[0].left : left - 12));
    y = bottom + 4 + h <= innerHeight - 8 ? bottom + 4 : Math.max(8, top - h - 4);
  }
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}
function ccLight(rects) {
  ccUnlight();
  rects.forEach(r => {
    const d = document.createElement('div');
    d.className = 'cc-lit';
    Object.assign(d.style, { left: r.left - 2 + 'px', top: r.top - 1 + 'px', width: r.width + 4 + 'px', height: r.height + 2 + 'px' });
    document.body.appendChild(d);
    CC.lit.push(d);
  });
}
function ccUnlight() { CC.lit.forEach(d => d.remove()); CC.lit = []; }
// Shown for a target: the card at once (Looking up... while it looks), then
// what's found.
async function ccShow(t, pinned) {
  const my = ++CC.seq;
  clearTimeout(CC.hideT); clearTimeout(CC.showT); clearTimeout(CC.awayT); CC.awayT = 0;
  // (A link: one to the reference list has a card, and one that's a
  // note's number its note.)
  if (t.kind === 'link') {
    if (!t.where) t.where = await destWhere(t.dest).catch(() => null);
    if (my !== CC.seq) return;
    if (!ccIsRef(t.where) && !t.note) {
      t.note = await ccLinkNote(t).catch(() => null);
      if (my !== CC.seq) return;
    }
    if (!ccIsRef(t.where) && !t.note) { if (CC.el) ccClose(); return; }
  }
  CC.t = t; CC.key = t.key; CC.pinned = !!pinned; CC.at = 0; CC.doc = V.doc; CC.noteOpen = false;
  // (Asked for, with a click or tap: its first button takes the focus, given
  // back on closing.)
  if (pinned) { CC.focusNext = true; CC.back = document.activeElement; }
  CC.st0 = $('#vScroll').scrollTop; CC.sl0 = $('#vScroll').scrollLeft;
  if (!CC.el) {
    CC.el = document.createElement('div');
    CC.el.className = 'cc-card';
    CC.el.setAttribute('role', 'dialog');
    CC.el.setAttribute('aria-label', 'The work cited');
    document.body.appendChild(CC.el);
    CC.el.addEventListener('pointerenter', () => { CC.inCard = true; clearTimeout(CC.hideT); clearTimeout(CC.awayT); CC.awayT = 0; });
    CC.el.addEventListener('pointerleave', () => { CC.inCard = false; if (!CC.pinned) ccHideSoon(); });
    CC.el.addEventListener('click', ccClick);
  }
  ccLight(t.rects);
  CC.list = []; CC.list.loading = true;
  ccDraw();
  let list = [];
  try {
    if (t.note) {
      for (const w of t.note.works.slice(0, 6)) {
        const l = await ccForText(w);
        if (my !== CC.seq) return;
        if (l[0]) list.push(Object.assign({}, l[0], { citedAs: w }));
      }
      for (const c of (t.note.cites || []).slice(0, 6)) {
        const l = await ccForCite({ fam: c.fam, ini: c.ini, year: c.year, letter: c.letter, who: c.who, page: t.note.page });
        if (my !== CC.seq) return;
        if (l[0]) list.push(Object.assign({}, l[0], { citedAs: c.as }));
      }
      list = ccDedupe(list);
    } else if (t.kind === 'link') {
      // (Checked against the citation's own name and year: an entry that
      // hasn't them is looked for in the list by them instead, and of the
      // works found, those that fit them, if any do.)
      const c = ccLinkCite(t);
      t.text = await ccDestText(t.dest, t.where, c && c.fam);
      if (c && c.year && !(t.text && ccHasCite(t.text, c))) { const en = await ccEntryFor(c.fam, c.year, t.a ? ccPageOf(t.a) : 0, c.ini, c.letter, c.who); if (en) t.text = en.text; }
      list = t.text ? await ccForText(t.text) : [];
      if (c && c.year) { const fit = list.filter(x => ccFits(x, c)); if (fit.length) list = fit; }
    } else if (t.kind === 'entry') list = await ccForText(t.text);
    else if (t.kind === 'note') {
      for (const w of t.works.slice(0, 6)) { const l = await ccForText(w); if (l[0]) list.push(l[0]); }
      list = ccDedupe(list);
    }
    else {
      list = await ccForCite(t);
      if (!t.entry) ccEntryFor(t.fam, t.year, t.page, t.ini, t.letter, t.who).then(en => { if (en && my === CC.seq && CC.t === t) { t.entry = en; ccDraw(); } }).catch(() => {});
    }
  } catch (err) { console.warn('A citation\u2019s card:', err); }
  if (my !== CC.seq || !CC.el) return;
  CC.list = list;
  await ccShowAt(0, my);
}
async function ccShowAt(i, my) {
  CC.at = i;
  const c = CC.list[i];
  // (Your entry's own abstract at once; one looked up after.)
  if (c && c.absText === undefined && c.e && c.e.f.abstract) c.absText = await ccAbstract(c);
  ccDraw();
  if (c && c.absText === undefined) {
    const text = await ccAbstract(c);
    if (my !== CC.seq || CC.list[CC.at] !== c) return;
    c.absText = text;
    ccDraw();
  }
}
function ccHideSoon() {
  clearTimeout(CC.hideT);
  CC.hideT = setTimeout(() => { if (!CC.inCard && !CC.pinned) ccClose(); }, 320);
}
function ccClose() {
  CC.seq++;
  const back = CC.back, had = CC.el && CC.el.contains(document.activeElement);
  CC.back = null; CC.focusNext = false;
  if (had && back && back.isConnected && back.focus) back.focus({ preventScroll: true });
  clearTimeout(CC.hideT); clearTimeout(CC.showT); clearTimeout(CC.awayT); CC.awayT = 0;
  CC.key = ''; CC.want = null; CC.t = null; CC.pinned = false; CC.inCard = false; CC.leave = null;
  ccUnlight();
  if (CC.el) { CC.el.remove(); CC.el = null; }
}
function ccClick(ev) {
  const b = ev.target.closest('[data-cc]');
  CC.pinned = true;
  if (!b) return;
  const act = b.dataset.cc, t = CC.t, c = CC.list[CC.at];
  CC.back = null;
  if (CC.doc !== V.doc || $('#viewer').hidden) { ccClose(); return; }
  if (act === 'abs') {
    CC.absOpen = !CC.absOpen; store.set('ccAbs', CC.absOpen); ccDraw();
    if (CC.absOpen) { const p = CC.el.querySelector('.cc-abs'); if (p) p.scrollTop = 0; }
    return;
  }
  if (act === 'nall') { CC.noteOpen = !CC.noteOpen; ccDraw(); return; }
  if (act === 'ncopy') { copy(ccHeadText(t), 'Copied the ' + (t.note ? 'note' : 'reference')); return; }
  if (act === 'prev' || act === 'next') { ccShowAt((CC.at + (act === 'next' ? 1 : -1) + CC.list.length) % CC.list.length, CC.seq); return; }
  ccClose();
  if (act === 'ngo' && t.dest) { closePeek(); pushBack(); V.link.goTo(t.dest); }
  else if (act === 'ngo' && t.note) { pushBack(); ccGoToNote(t.note); }
  else if (act === 'npeek' && t.dest) showPeek(t.dest, t.where);
  else if (act === 'npeek' && t.note) ccPeekNote(t.note);
  else if (act === 'go' && t.dest) { closePeek(); pushBack(); V.link.goTo(t.dest); }
  else if (act === 'peek' && t.dest) showPeek(t.dest, t.where);
  else if (act === 'ref' && t.entry) { pushBack(); ccGoToEntry(t); }
  else if (act === 'note' && t.notePage) { pushBack(); V.viewer.currentPageNumber = t.notePage; }
  else if (act === 'refpeek' && t.entry) ccPeekEntry(t);
  else if (act === 'open' && c && c.e) relOpen(c.e);
  else if (act === 'show' && c && c.e) relOpen(c.e);
  else if (act === 'rl' && c && c.e) rlAdd(c.e.k);
  else if (act === 'copy' && c && c.e) { const r = citeRef(c.e); copy(r.text, 'Copied the ' + citeShort() + ' reference', r.html); }
  else if (act === 'add' && c) relAddFrom(Object.assign({}, c.from || c, { absText: c.absText || (c.from || c).absText }));
  else if (act === 'ib' && c) ibAdd(Object.assign({}, c.from || c, { absText: c.absText || (c.from || c).absText }));
  else if (act === 'ibshow' && c) { const x = ibHas(c); if (x) ibShow(x.id); }
  else if (act === 'ibread' && c) { const x = ibHas(c), ie = x && ibByKey(IB_PRE + x.id); if (ie && ie.files) openPaper(ie, ie.files[0]); }
  else if (act === 'search') relAddFrom({ search: refQuery(t.entry ? t.entry.text : t.text || '') });
}
// To a citation's entry: its page, then the entry's first words there,
// once the page is drawn, scrolled to and lit for a moment.
async function ccGoToEntry(t, peek) {
  const first = new RegExp('^\\W*(?:\\[\\d+\\]\\s*|\\d+\\.\\s*)?' + ccEsc(srchFold(t.fam)) + '(?![a-z])'), any = new RegExp('(^|[^a-z])' + ccEsc(srchFold(t.fam)) + '(?![a-z])');
  const bare = t.entry.bare && t.entry.bare.replace(/\s+/g, ' ').slice(0, 14);
  const has = (lines, j, re) => re.test(srchFold(lines[j].text)) && (lines[j].text + ' ' + ((lines[j + 1] || {}).text || '')).includes(t.year);
  return ccToLine(t.entry.page, peek, lines => (bare && lines.find(L => L.text.replace(/\s+/g, ' ').startsWith(bare))) || lines.find((x, j) => has(lines, j, first)) || lines.find((x, j) => has(lines, j, any)));
}
// To a note: the line it starts on (its number, then its first words), lit.
function ccGoToNote(note, peek) {
  const num = new RegExp('^\\W{0,2}' + note.n + '(?!\\d)'), head = srchFold(note.text).replace(/\s+/g, ' ').slice(0, 18);
  const starts = (lines, j) => num.test(lines[j].text);
  const words = (lines, j) => srchFold(lines[j].text + ' ' + ((lines[j + 1] || {}).text || '')).replace(/\s+/g, ' ').includes(head);
  return ccToLine(note.page, peek, lines => lines.find((x, j) => starts(lines, j) && words(lines, j)) || lines.find((x, j) => starts(lines, j) && j > lines.length / 3) || lines.find((x, j) => words(lines, j)));
}
async function ccPeekNote(note) {
  if (!V.doc) return;
  await showPeek(null, { page: note.page, top: null });
  if (PEEK.viewer) ccGoToNote(note, true);
}
// Page n's line that pick finds, once the page is drawn: scrolled to and
// lit for a moment.
async function ccToLine(n, peek, pick) {
  const pages = peek ? '#vPeekPages' : '#vPages', sc = $(peek ? '#vPeekBody' : '#vScroll');
  (peek ? PEEK.viewer : V.viewer).scrollPageIntoView({ pageNumber: n });
  for (let i = 0; i < 30; i++) {
    const layer = document.querySelector(`${pages} .page[data-page-number="${n}"] .textLayer`);
    const lines = layer && layer.childElementCount ? ccLines(layer) : null;
    const L = lines && pick(lines);
    if (L) {
      const pr = layer.getBoundingClientRect(), box = sc.getBoundingClientRect();
      sc.scrollTop += pr.top + L.t - (box.top + box.height / 3);
      await ccSleep(60);
      const pr2 = layer.getBoundingClientRect(), d = document.createElement('div');
      d.className = 'cc-lit cc-flash';
      Object.assign(d.style, { left: pr2.left + L.l - 3 + 'px', top: pr2.top + L.t - 2 + 'px', width: L.r - L.l + 6 + 'px', height: L.b - L.t + 4 + 'px' });
      document.body.appendChild(d);
      const gone = () => { d.remove(); sc.removeEventListener('scroll', gone); };
      setTimeout(gone, 1600);
      sc.addEventListener('scroll', gone, { passive: true });
      return;
    }
    await ccSleep(150);
  }
}

// The entry in the split screen (opened at its page), lit there.
async function ccPeekEntry(t) {
  if (!V.doc) return;
  await showPeek(null, { page: t.entry.page, top: null });
  if (PEEK.viewer) ccGoToEntry(t, true);
}

/* ---- hovering, tapping, clicking */
const ccDist = (x, y) => { if (!CC.el) return Infinity; const r = CC.el.getBoundingClientRect(); return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); };
function ccMove() {
  CC.raf = 0;
  const x = CC.px, y = CC.py;
  // (Hovering shows it with a markup tool on too; a tap only with none.)
  if (!ccOn() || !V.doc || V.selected || !getSelection().isCollapsed || $('#viewer').hidden) { ccWant(null); return; }
  let t = null;
  if (ccHoverOn()) { try { t = ccTargetAt(x, y); } catch (err) { t = null; } }
  ccWant(t, x, y);
}
// (Within 40px of the citation, lit.)
const ccNearLit = (x, y) => CC.lit.some(d => { const r = d.getBoundingClientRect(); return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) < 40; });
function ccWant(t, x, y) {
  if (CC.pinned) {
    // (Kept: put away after the pointer rests elsewhere on the page a while.)
    if (CC.inCard || (t && t.key === CC.key) || ccDist(x, y) < 40 || ccNearLit(x, y)) { clearTimeout(CC.awayT); CC.awayT = 0; }
    else if (!CC.awayT) CC.awayT = setTimeout(() => { CC.awayT = 0; if (CC.pinned && !CC.inCard) ccClose(); }, 1500);
    return;
  }
  const showing = !!CC.el;
  if (t && t.key === CC.key) { clearTimeout(CC.hideT); CC.leave = null; return; }
  if (showing && !CC.leave) CC.leave = { t: Date.now(), d: ccDist(x, y) };
  // (On the way to the card: what's crossed doesn't count.)
  if (showing && CC.leave && Date.now() - CC.leave.t < 600) {
    const d = ccDist(x, y);
    if (d <= CC.leave.d + 2) { CC.leave.d = d; ccHideSoon(); return; }
  }
  if (!t) {
    clearTimeout(CC.showT); CC.want = null;
    if (showing) ccHideSoon();
    return;
  }
  if (CC.want && CC.want.key === t.key) return;
  clearTimeout(CC.showT);
  CC.want = t;
  CC.showT = setTimeout(() => { if (CC.want === t) { CC.leave = null; ccShow(t, false); } }, showing ? 220 : 480);
}
$('#vScroll').addEventListener('pointermove', ev => {
  if (ev.pointerType === 'touch' || ev.buttons) return;
  CC.px = ev.clientX; CC.py = ev.clientY;
  if (!CC.raf) CC.raf = requestAnimationFrame(ccMove);
}, { passive: true });
// The split screen: the same, hovered or tapped (any tool: nothing's
// marked there); scrolled, the card's put away.
$('#vPeekBody').addEventListener('pointermove', ev => {
  if (ev.pointerType === 'touch' || ev.buttons) return;
  CC.px = ev.clientX; CC.py = ev.clientY;
  if (!CC.raf) CC.raf = requestAnimationFrame(ccMove);
}, { passive: true });
$('#vPeekBody').addEventListener('scroll', () => { if (CC.el) ccClose(); }, { passive: true });
(() => {
  let down = null;
  $('#vPeekBody').addEventListener('pointerdown', ev => { down = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: Date.now() }; }, true);
  $('#vPeekBody').addEventListener('pointerup', ev => {
    const d = down;
    down = null;
    if (!d || ev.pointerId !== d.id || ev.button !== 0 || ev.ctrlKey || !ccOn() || !V.doc) return;
    if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8 || Date.now() - d.t > 400) return;
    if (ev.target.closest('a, button')) return;
    const x = ev.clientX, y = ev.clientY;
    setTimeout(() => {
      if (!getSelection().isCollapsed) return;
      let t = null;
      try { t = ccTargetAt(x, y); } catch (err) { t = null; }
      if (t && t.kind !== 'link') ccShow(t, true);
    }, 0);
  });
})();
$('#vScroll').addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch' && CC.pinned) { clearTimeout(CC.awayT); CC.awayT = 0; } if (ev.pointerType !== 'touch' && !CC.pinned) { clearTimeout(CC.showT); CC.want = null; if (CC.el) ccHideSoon(); } });
$('#vScroll').addEventListener('scroll', () => {
  if (!CC.el && !CC.want) return;
  const sc = $('#vScroll'), dy = sc.scrollTop - CC.st0, dx = sc.scrollLeft - CC.sl0;
  if (CC.el && CC.pinned && Math.abs(dy) < 30 && Math.abs(dx) < 30) {
    [CC.el, ...CC.lit].forEach(el => { el.style.translate = (-dx) + 'px ' + (-dy) + 'px'; });
    return;
  }
  ccClose();
}, { passive: true });
document.addEventListener('pointerdown', ev => { if (CC.el && !ev.target.closest('.cc-card')) ccClose(); }, true);
// (Esc puts the card away, and does nothing else: not the search, nor
// the paper.)
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && CC.el) { ev.stopPropagation(); ev.preventDefault(); ccClose(); } }, true);
// A tap on a citation (touch, with no tool on): its card, kept until a tap
// elsewhere. Said whether it was one (so the tap doesn't also show or hide
// the bars).
function ccTapTarget(x, y) {
  if (!ccOn() || !V.doc || !ccToolOk() || !getSelection().isCollapsed) return null;
  let t = null;
  try { t = ccTargetAt(x, y); } catch (err) { t = null; }
  return t && t.kind !== 'link' ? t : null;
}
function ccTapAt(x, y) {
  const t = ccTapTarget(x, y);
  if (!t) return false;
  ccShow(t, true);
  return true;
}
// A tap or click on a citation that the bars' tap (reader.js) doesn't see:
// with the Select tool on, or a mouse on a Mac. Its card, kept.
(() => {
  let down = null;
  $('#vScroll').addEventListener('pointerdown', ev => { down = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: Date.now() }; }, true);
  $('#vScroll').addEventListener('pointerup', ev => {
    const d = down;
    down = null;
    if (!d || ev.pointerId !== d.id || ev.button !== 0 || ev.ctrlKey || !ccToolOk() || (V.tool === 'read' && TOUCH_UI.matches)) return;
    // (A finger's, with the Pencil in use: the bars' tap has it.)
    if (V.pencil && ev.pointerType === 'touch' && TOUCH_UI.matches) return;
    if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 6 || Date.now() - d.t > 400) return;
    if (ev.target.closest('a, button, .annotationLayer section, .editToolbar')) return;
    const x = ev.clientX, y = ev.clientY;
    setTimeout(() => { if (getSelection().isCollapsed) ccTapAt(x, y); }, 0);
  });
})();
// A link to the reference list, clicked or tapped: its card, pinned, with
// the link's choices in it (see linkChoice).
// A note's number, the same: its note (else the menu, as for other links).
async function ccShowLink(dest, where, at) {
  if (!ccOn()) return false;
  const top = document.elementFromPoint(at.x, at.y), a = top && top.closest('.annotationLayer a');
  const rects = a ? [...a.getClientRects()] : [new DOMRect(at.x - 6, at.y - 8, 12, 16)];
  const t = { kind: 'link', key: 'L:' + (a ? a.getAttribute('href') : String(at.x)) + ':click', dest, where, a, page: a ? ccPageOf(a) : 0, rects };
  if (!ccIsRef(where)) {
    // (Slow to read -- the notes not found yet, a big scan: the card at
    // once, its number and page, then the note. None after all: the
    // link's menu, as for any other link.)
    const n = ccLinkNum(t), got = ccLinkNote(t).catch(() => null);
    let slow = null;
    const quick = await Promise.race([got, ccSleep(250).then(() => slow = true)]);
    if (!slow) t.note = quick;
    else if (n) {
      const my = CC.seq + 1;
      ccShow(Object.assign({}, t, { note: { n, page: where ? where.page : 0, end: false, text: '\u2026', works: [], cites: [] } }), true);
      t.note = await got;
      if (CC.seq !== my) return true;
      if (!t.note) { ccClose(); return false; }
    } else t.note = await got;
    if (!t.note) return false;
  }
  ccShow(t, true);
  return true;
}
// The setting (Settings, Appearance).
(() => {
  const seg = $('#citeCardsSeg');
  if (!seg) return;
  const show = () => { const v = !ccOn() ? 'off' : ccHoverOn() ? 'hover' : 'click'; seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.cards === v))); };
  seg.addEventListener('click', ev => {
    const b = ev.target.closest('[data-cards]');
    if (!b) return;
    store.set('citeCards', b.dataset.cards === 'hover' ? true : b.dataset.cards === 'click' ? 'click' : false);
    show(); ccClose(); ciCardClose();
  });
  show();
})();
