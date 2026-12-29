// Linden: an outline made from the printed Contents of a scanned or unmarked book.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/contents.js'] = '2026-12-29.04';
/* ---- an outline from the printed Contents */
// For a PDF with no outline of its own: its Contents page (in the first 25
// pages, perhaps running over several) read line by line: each entry, its
// page number at the end (roman for the front matter); lines without one,
// such as "CHAPTER 2. DEFINITION OF OBSERVER", heading what follows. The
// printed pages are found in the PDF by its page labels, if it has them,
// or else by the page numbers printed at the top or foot of its pages, near
// each entry's own (or failing that, by finding the first entry's title).
// Kept on this device.
const TOC_CACHE = store.get('tocMade', {});
// A page's text as lines, top to bottom (down the left column, then the
// right, when there are two), each with where it starts, from its
// column's left edge too (rx).
async function pageLines(doc, n) {
  let rows = (await pageRows(await doc.getPage(n))).sort((a, b) => a.col - b.col || b.y - a.y);
  if (rows.some(r => r.col === 1) && !tocTwoCols(rows)) rows = tocOneCol(rows);
  const left = [Infinity, Infinity];
  rows.forEach(r => { left[r.col] = Math.min(left[r.col], r.x); });
  return rows.map(r => ({ x: r.x, rx: r.x - left[r.col], col: r.col, text: r.text }));
}
// Two columns, or titles with their page numbers lined up at the right
// edge? The gap before those looks like a gutter; but in a Contents in two
// columns, each has entries of its own, with their numbers.
function tocTwoCols(rows) {
  const own = c => rows.filter(r => r.col === c && /[A-Za-z]{3}.*\s[\dIl]{1,3}$/.test(r.text)).length;
  return own(0) >= 3 && own(1) >= 3 && own(0) >= rows.filter(r => r.col === 0).length * 0.3;
}
// The halves of each line put together again; and a number by itself (a
// scan slightly askew) with the nearest line, if that has none.
function tocOneCol(rows) {
  const whole = [], out = [];
  for (const r of rows.slice().sort((a, b) => b.y - a.y || a.x - b.x)) {
    const q = whole[whole.length - 1];
    if (q && q.y === r.y) q.text += ' ' + r.text; else whole.push(Object.assign({}, r, { col: 0 }));
  }
  const wants = r => r && /[A-Za-z]{3}/.test(r.text) && !/\d$/.test(r.text);
  whole.forEach((r, i) => {
    if (/\d/.test(r.text) && /^[\dIlJ|\]\u00b0\s]{1,5}$/.test(r.text)) {
      const up = out[out.length - 1], down = whole[i + 1], near = (r.size || 10) * 0.7;
      const du = wants(up) ? up.y - r.y : Infinity, dd = wants(down) ? r.y - down.y : Infinity;
      if (Math.min(du, dd) < near) { const to = du <= dd ? up : down; to.text += ' ' + r.text; return; }
    }
    out.push(r);
  });
  return out;
}
const romanValue = s => { const v = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }; let n = 0; for (let i = 0; i < s.length; i++) { const a = v[s[i]], b = v[s[i + 1]] || 0; n += a < b ? -a : a; } return n; };
const TOC_HEAD = /^(table ?of ?)?contents$/i;
// (Spaces taken out: "C O N T E N T S" too.)
const tocIsHead = t => TOC_HEAD.test(t.replace(/\s+/g, ''));
const ROMAN = /^(?=.)(xl|l?x{0,3})(ix|iv|v?i{0,3})$/i;
// "2.3 Title": a section numbered within a chapter (depth 1).
const TOC_NUMBERED = /^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+\S/;
// An entry that starts with a number of its own, so not the rest of another.
const TOC_OWN = /^(?:\d{1,2}(?:\.\d{1,2}){0,3}[.:)]?\s+\S|\u00a7\s?\d|(?:chapter|part|appendix)\s+[\dA-Z]|[IVX]{1,5}[.:]\s)/i;
// (A line starting "Chapter", "Part", "Appendix"... is a heading if it's
// short: a long one is an entry's title running over two lines.)
const tocHeading = t => (/^(chapter|part|book|section|appendix|appendices)\b/i.test(t) && t.split(/\s+/).length <= 6) || ((l => l.length >= 4 && l.replace(/[^A-Z]/g, '').length / l.length > 0.7)(t.replace(/[^A-Za-z]/g, '')));
// OCR's specks and misreadings tidied in a title: a stray mark or letter
// read from the margin before it ("f Introduction", ") Notes"), and a
// section's roman numeral read as look-alikes ("Section]", "Section Il").
const TOC_SPECK = /^(?:[^\w\s"'\u201c\u2018(\u00a7]+|[a-z])\s+(?=[A-Z0-9"\u201c\u2018\u00a7])/;
const tocClean = t => t
  .replace(TOC_SPECK, '')
  .replace(/\b(section|chapter|part|book|lecture|essay)\s*([IVXl1|\]\[!]{1,6})(?=[\s.:]|$)/gi, (m, w, n) => /^\d+$/.test(n) ? m : w + ' ' + n.replace(/[l1|\]\[!]/g, 'I'))
  .trim();
// What the page number at a line's end could be: [{title, num, v, cost}],
// v rising through the book, the front matter's (roman) before 1. In
// figures; or in OCR's misreadings of them, letters often read for a figure
// ("a7" for 47, "J39" for 139) or a number set apart ("2 1 5" for 215); or
// in roman numerals. The likelier, the less the cost: which one it is, the
// entries around it say (tocPick).
const TOC_DIGIT = { a: 4, A: 4, s: 5, S: 5, o: 0, O: 0, Q: 0, '\u00b0': 0, b: 6, B: 8, g: 9, q: 9, z: 2, Z: 2, l: 1, I: 1, i: 1, J: 1, j: 1, '|': 1, ']': 1, '[': 1, '!': 1, t: 7, T: 7 };
function tocReadings(text, N) {
  const t = text.replace(/[\s,.;:]+$/, ''), words = [...t.matchAll(/\S+/g)], out = [];
  for (let k = 1; k <= Math.min(4, words.length); k++) {
    const part = words.slice(-k), first = part[0][0];
    // (Without the dots that lead to it, "Introduction....7".)
    const s = part.map(m => m[0]).join('').replace(/^.*[.\u00b7\u2026_]{2,}/, '').replace(/^[.\u00b7\u2026_,~*\u2022-]+/, '');
    if (!s || (k > 1 && (s.length > 4 || part.some(m => m[0].length > 3)))) break;
    const title = (t.slice(0, part[0].index) + (k === 1 ? first.slice(0, -s.length) : '')).replace(/[\s.\u00b7\u2026_,~*\u2022-]+$/, '');
    // (A figure left at the end of the title: likelier part of the number.)
    const left = /[a-z?!'"\u2019\u201d)] \d$/i.test(title) && !/^(part|chapter|section|appendix)\s\d$/i.test(title) ? 0.2 : 0;
    const add = (num, v, cost) => { if (/[A-Za-z]{2}|\d/.test(title)) out.push({ title, num: String(num), v, cost: cost + left }); };
    if (k === 1 && ROMAN.test(s) && !/\b(part|chapter|book|volume|section|appendix)$/i.test(title)) add(s.toLowerCase(), romanValue(s.toLowerCase()) - 1000, /^[A-Z]/.test(s) ? 0.3 : 0.1);
    if (/^\d{1,4}$/.test(s)) { if (+s && +s <= N + 400) add(+s, +s, (k - 1) * 0.12); }
    else if (s.length <= 4 && [...s].every(c => /\d/.test(c) || c in TOC_DIGIT) && (/\d/.test(s) || /^[Il|]{1,3}$/.test(s))) {
      const v = +[...s].map(c => (c in TOC_DIGIT ? TOC_DIGIT[c] : c)).join('');
      if (v && v <= N + 400) add(v, v, 0.15 + 0.12 * s.replace(/\d/g, '').length + (k - 1) * 0.12);
    }
    if (![...first].every(c => /[\d.,]/.test(c) || c in TOC_DIGIT)) break;
  }
  // (Not "Volume 2" at the head of the page, or "Chapter 3" by itself.)
  return out.filter(r => !/\b(volume|vol)$/i.test(r.title) && !/^(part|chapter|section|appendix|figure|table|lecture|essay)$/i.test(r.title));
}
const tocIsEntry = (text, N) => tocReadings(text, N).some(r => r.title.replace(/[^A-Za-z]/g, '').length >= 3);
// Of each entry's readings (its can), the ones that make the longest list
// of pages that only go up: a Contents does. Those that fit nowhere in it
// have none.
function tocPick(raw) {
  const st = [];
  raw.forEach((r, i) => (r.can || []).forEach(c => st.push({ i, c, w: 1 - c.cost, best: 1 - c.cost, from: null })));
  let end = null;
  st.forEach((s, k) => {
    for (let q = 0; q < k; q++) {
      const p = st[q];
      if (p.i >= s.i || p.c.v > s.c.v) continue;
      // (A long way at once: likelier a misreading.)
      const got = p.best + s.w - (s.c.v - p.c.v > 150 && p.c.v > 0 ? 0.4 : 0);
      if (got > s.best) { s.best = got; s.from = p; }
    }
    if (!end || s.best > end.best) end = s;
  });
  for (; end; end = end.from) raw[end.i].pick = end.c;
}
// (at: the Contents start on that page, said so, rather than found.)
async function printedContents(doc, fileId, at) {
  if (at) fileId = null;
  // (v7: read again since page numbers at the right edge were taken for a
  // column, and since each title has been looked for on its page.)
  const ck = 'v7:' + (fileId || '') + ':' + doc.numPages;
  if (fileId && TOC_CACHE[ck]) return TOC_CACHE[ck];
  const N = doc.numPages, lines = {};
  const read = async n => (lines[n] = lines[n] || await pageLines(doc, n));
  // The Contents page, and the pages of it that follow.
  let from = at || 0;
  for (let n = 1; n <= Math.min(25, N) && !from; n++) if ((await read(n)).some(l => tocIsHead(l.text))) from = n;
  if (!from) return null;
  let to = from;
  for (let n = from + 1; n <= Math.min(from + 8, N); n++) {
    const ls = await read(n), k = ls.filter(l => tocIsEntry(l.text, N)).length;
    // (Not a list of figures after it, with pages of its own.)
    if (k < 3 || k < ls.length * 0.12 || ls.slice(0, 4).some(l => /^(list of )?(figures|tables|illustrations|plates|maps)\b/i.test(l.text) && !/\d$/.test(l.text))) break;
    to = n;
  }
  // Lines on every page, as a running head or a scan's "Copyrighted
  // Material": on two or more of the pages around the Contents, or twice on
  // one page (at its top and foot).
  const others = [from - 2, from - 1, to + 1, to + 2, to + 3].filter(n => n >= 1 && n <= N && (n < from || n > to));
  const seen = new Map(), twice = new Set();
  for (const n of others) for (const t of new Set((await read(n)).map(l => l.text.trim().toLowerCase()))) seen.set(t, (seen.get(t) || 0) + 1);
  for (let n = from; n <= to; n++) {
    const on = new Map();
    for (const l of await read(n)) { const t = l.text.trim().toLowerCase(); on.set(t, (on.get(t) || 0) + 1); }
    on.forEach((k, t) => { if (k >= 2 && !tocIsEntry(t, N)) twice.add(t); });
  }
  const repeated = l => { const t = l.text.trim().toLowerCase(); return (seen.get(t) || 0) >= 2 || twice.has(t); };
  // The entries.
  const raw = [];
  for (let n = from; n <= to; n++) {
    // (Not the heading, page numbers, or running heads such as "viii CONTENTS".)
    const ls = (await read(n)).filter(l => !TOC_HEAD.test(l.text.replace(/^(\d{1,4}|[ivxlc]{1,7})\s+|\s+(\d{1,4}|[ivxlc]{1,7})$/gi, '').replace(/\s+/g, '')) && !/^\d{1,4}$|^[ivxlc]{1,6}$/i.test(l.text) && !repeated(l)
      // (Nor a speck read as a letter or mark on a line of its own; nor
      // which volume it is.)
      && /\w\W*\w/.test(l.text) && !/^vol(ume|\.)?\s*\S{1,4}$/i.test(l.text));
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i], can = tocReadings(l.text, N), at = { x: l.x, rx: l.rx, col: l.col, line: l.text, at: i, speck: TOC_SPECK.test(l.text) };
      if (can.length) { raw.push(Object.assign(at, { can })); continue; }
      const next = ls[i + 1];
      // (A heading over two lines, "Part III Reference" and "and Thought 201".)
      if (tocHeading(l.text) && !(next && /^[a-z]{2}/.test(next.text) && tocReadings(next.text, N).length)) { raw.push(Object.assign(at, { head: true })); continue; }
      const prev = raw[raw.length - 1], after = prev && prev.can && prev.at === i - 1;
      // (The rest of the title above, its page number on that line: further
      // in than it, with the next entry back where it was.)
      if (after && next && l.x > prev.x + 3 && l.x > next.x + 3 && !TOC_OWN.test(l.text)) { prev.can.forEach(c => { c.title += ' ' + l.text; }); prev.at = i; continue; }
      // (A title over two lines, its page number on the second. Not when
      // that's an entry of its own, "2 Vision" before "2.1 Edges 14"; and
      // the line above one is a heading if it's numbered too, else a
      // chapter's author, left out.)
      const more = next && !tocHeading(next.text) ? tocReadings(next.text, N) : [];
      if (!more.length) continue;
      if (TOC_OWN.test(next.text)) { if (TOC_OWN.test(l.text)) raw.push(Object.assign(at, { head: true })); continue; }
      raw.push(Object.assign(at, { can: more.map(c => Object.assign({}, c, { title: tocClean(l.text) + ' ' + c.title })) }));
      i++;
    }
  }
  tocPick(raw);
  // (Asked for on a page without the heading: only if most of it reads as
  // a Contents, not a page of text or an index.)
  if (at && !(await read(at)).some(l => tocIsHead(l.text))) {
    let k = 0;
    for (let n = from; n <= to; n++) k += (await read(n)).length;
    if (raw.filter(r => r.pick).length < Math.max(4, k * 0.3)) return null;
  }
  raw.forEach(r => {
    r.title = tocClean(r.pick ? r.pick.title : r.can ? r.can[0].title : r.line);
    r.num = r.pick ? r.pick.num : null;
    if (r.can && !r.pick) r.head = tocHeading(r.line);
  });
  if (raw.filter(r => r.num).length < 3) return null;
  // (A line that started with a speck in the margin starts, in fact, where
  // most lines without one do: its indent isn't the speck's.)
  const commonest = list => { const k = new Map(); list.forEach(v => { const b = Math.round(v / 4) * 4; k.set(b, (k.get(b) || 0) + 1); }); const best = [...k].sort((a, b) => b[1] - a[1])[0]; return best ? best[0] : null; };
  const clean = raw.filter(r => !r.speck), cx = commonest(clean.map(r => r.x)), crx = commonest(clean.map(r => r.rx || 0));
  if (clean.length && cx != null) raw.forEach(r => { if (r.speck) { r.x = cx; r.rx = crx; } });
  // Printed page to PDF page.
  const tocEnd = to, pdfOf = await pageMapper(doc, raw, from, tocEnd, read);
  raw.forEach(r => { r.page = r.num ? pdfOf(r.num) : 0; });
  await tocNearPages(raw, N, from, tocEnd, read);
  const found = await tocCheck(raw, N, from, tocEnd, read);
  // Headings go to their first entry's page; levels from headings, or else
  // from how far in each line starts.
  for (let i = 0; i < raw.length; i++) if (!raw[i].page) { const nx = raw.slice(i + 1).find(r => r.page); raw[i].page = nx ? nx.page : 0; }
  const entry = r => Object.assign({ title: r.title, page: r.page, items: [] }, r.check && r.page ? { check: true } : null);
  const out = [], heads = raw.some(r => r.head), minX = Math.min(...raw.map(r => r.x));
  // (How far in: from the page's left edge, or in two columns, from the
  // column's.)
  const twoCols = raw.some(r => r.col === 1), ind = r => twoCols ? r.rx : r.x - minX;
  // Sections numbered within chapters ("2.3 ..."): levels from the
  // numbers, under any parts ("I Foundations"); one not numbered, under the
  // nearest entry above it that starts further left (as "Ambiguous
  // Figures" under "1.1.3").
  const depth = r => { const m = TOC_NUMBERED.exec(r.title); return m ? m[1].split('.').length - 1 : null; };
  const PART = /^(part\s+)?[IVX]{1,4}\.?\s+[A-Z]/;
  if (raw.filter(r => depth(r) != null).length >= 3 && raw.some(r => depth(r) > 0)) {
    // (A chapter whose number isn't with its title, set apart: the one
    // just before "8.1 ...", and no further in, is chapter 8.)
    // (Not when chapter 8 is there already, its first section before 8.1
    // unnumbered.)
    const chapters = new Set();
    raw.forEach((r, i) => {
      const next = raw[i + 1], m = next && /^(\d{1,2})\.1\b/.exec(next.title);
      if (depth(r) == null && m && !chapters.has(m[1]) && !PART.test(r.title) && (r.rx || 0) <= (next.rx || 0) + 2) r.title = m[1] + ' ' + r.title;
      if (depth(r) === 0) chapters.add(TOC_NUMBERED.exec(r.title)[1]);
    });
    // (Back matter, and appendices, at the top.)
    const BACK = /^(appendix|appendices|glossary|references|bibliography|notes|(name |subject |author )?index|acknowledg)/i;
    const parts = raw.some(r => PART.test(r.title) && depth(r) == null), stack = [];
    for (const r of raw) {
      const item = entry(r);
      let lv = (PART.test(r.title) || BACK.test(r.title)) && depth(r) == null ? 0 : depth(r) != null ? depth(r) + (parts ? 1 : 0) : null;
      if (lv == null) { let k = stack.length - 1; while (k >= 0 && stack[k].rx >= (r.rx || 0) - 2) k--; lv = k + 1; }
      lv = Math.min(lv, stack.length);
      stack.length = lv;
      (lv ? stack[lv - 1].item.items : out).push(item);
      stack.push({ item, rx: r.rx || 0 });
    }
  } else {
    let cur = null;
    for (const r of raw) {
      const item = entry(r);
      if (r.head || (!heads && ind(r) <= 8)) { out.push(item); cur = r.head || !heads ? item : null; }
      else if (cur && (heads || ind(r) > 8)) cur.items.push(item);
      else out.push(item);
    }
  }
  const made = { items: out, from, to };
  // (Hardly any titles where they should be: not shown as if it were right.)
  if (found.of >= 4 && found.ok < found.of * 0.3) made.few = found;
  if (fileId) {
    TOC_CACHE[ck] = made;
    const keys = Object.keys(TOC_CACHE);
    if (keys.length > 30) delete TOC_CACHE[keys[0]];
    store.set('tocMade', TOC_CACHE);
  }
  return made;
}
// Each entry's page checked against the numbers printed on the pages about
// there, and moved to where they say: a scan with its blank pages left out
// falls further behind the book as it goes, so one difference for all of it
// isn't enough. (The pages from the entry's on, first: what was left out
// comes before a chapter, not in it.)
async function tocNearPages(raw, N, tocStart, tocEnd, read) {
  const ends = {};
  const numbersOn = async n => {
    if (ends[n]) return ends[n];
    const ls = await read(n), out = new Set();
    // (Set apart, "1 0", it's 10.)
    for (const l of ls.slice(0, 2).concat(ls.slice(-2))) {
      const t = /^\d( \d){1,3}$/.test(l.text) ? l.text.replace(/ /g, '') : l.text;
      for (const m of [/^(\d{1,4})(?=\s|$)/.exec(t), /(?:^|\s)(\d{1,4})$/.exec(t)]) if (m) out.add(+m[1]);
    }
    return ends[n] = out;
  };
  // The difference most pages from a to b have (near, the one supposed).
  const most = async (a, b, near) => {
    const votes = new Map();
    for (let n = Math.max(1, a); n <= Math.min(N, b); n++) {
      if (n >= tocStart && n <= tocEnd) continue;
      for (const v of await numbersOn(n)) if (Math.abs(n - v - near) <= 40) votes.set(n - v, (votes.get(n - v) || 0) + 1);
    }
    const best = [...votes].sort((x, y) => y[1] - x[1] || Math.abs(x[0] - near) - Math.abs(y[0] - near))[0];
    return best && best[1] >= 2 ? best[0] : null;
  };
  let drift = 0;
  for (const r of raw) {
    if (!r.num || !/^\d+$/.test(r.num) || !r.page) continue;
    const v = +r.num, was = r.page - v;
    let off = was + drift;
    for (let k = 0; k < 3; k++) {
      let got = await most(v + off, v + off + 7, off);
      if (got == null) got = await most(v + off - 7, v + off, off);
      if (got == null || got === off) break;
      off = got;
    }
    drift = off - was;
    if (v + off >= 1 && v + off <= N) r.page = v + off;
  }
}
// Is this title on the page: a line of it, or up to four together, much the
// same as it (a scan's misreadings allowed for)? 0 to 1. top: only in the
// page's first lines.
const tocKey = s => norm(s).replace(/[^a-z0-9]/g, '');
const tocBare = t => t.replace(/^(?:chapter|part|appendix|section|lecture|essay)\s*[\dA-Zivx]{1,5}\b[\s.:\u2014-]*/i, '').replace(/^[\dIlO]{1,2}(?:\s?\.\s?[\dIl]{1,2}){0,3}[.:)]?\s+|^[IVX]{1,5}[.:]?\s+/, '');
function tocAlike(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pairs = new Map();
  for (let i = 0; i < a.length - 1; i++) { const p = a.substr(i, 2); pairs.set(p, (pairs.get(p) || 0) + 1); }
  let same = 0;
  for (let i = 0; i < b.length - 1; i++) { const p = b.substr(i, 2), k = pairs.get(p) || 0; if (k) { same++; pairs.set(p, k - 1); } }
  return 2 * same / (a.length + b.length - 2);
}
function tocOnPage(lines, want, top) {
  let best = 0;
  for (let i = 0; i < Math.min(lines.length, top || Infinity); i++) {
    let s = '';
    for (let j = i; j < Math.min(lines.length, i + 4); j++) {
      s += tocKey(j === i ? tocBare(lines[j].text) : lines[j].text);
      if (j > i && s.length > want.length * 1.5 + 8) break;
      const start = want.length >= 14 && s.length >= want.length * 0.6 && s.startsWith(want.slice(0, 14)) ? 0.85 : 0;
      best = Math.max(best, start, tocAlike(s, want));
      if (s.length > want.length * 1.3) break;
    }
  }
  return best;
}
// Each entry's title looked for on the page it was given: not there, nor on
// the page either side (as a running head), it's to be checked. One with no
// page number, or none that fits, goes where its title is found between the
// entries around it. Returns how many could be looked for, and were found.
async function tocCheck(raw, N, tocStart, tocEnd, read) {
  const has = async (n, want, top) => n >= 1 && n <= N && !(n >= tocStart && n <= tocEnd) && tocOnPage(await read(n), want, top) >= (top ? 0.75 : 0.66);
  const found = { ok: 0, of: 0 };
  for (const r of raw) {
    const want = tocKey(tocBare(r.title)).slice(0, 70);
    // (Too short to be sure of, as "Art"; or nothing but its number.)
    if (!r.page || !r.num || want.length < 4) continue;
    found.of++;
    if (await has(r.page, want)) found.ok++;
    else if (await has(r.page - 1, want, 8)) { r.page--; found.ok++; }
    else if (await has(r.page + 1, want)) found.ok++;
    else r.check = true;
  }
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i], want = tocKey(tocBare(r.title)).slice(0, 70);
    if (r.page) continue;
    const before = raw.slice(0, i).reverse().find(x => x.page), after = raw.slice(i + 1).find(x => x.page && (!before || x.page >= before.page));
    const hi = after ? after.page : N;
    let lo = before ? before.page : tocEnd + 1;
    // (A heading is just before what it heads.)
    if (r.head && after) lo = Math.max(lo, hi - 4);
    if (want.length >= 4) for (let n = lo; n <= hi && !r.page; n++) if (await has(n, want, 8)) r.page = n;
    if (!r.page && r.can) r.check = true;
  }
  return found;
}
/* ---- its pages to check */
// In the outline made from a Contents, an entry whose title wasn't found on
// its page shows the page, "p. 233?", and how many there are is at the top.
// Pressed, it goes there and asks if that's where it starts: Yes, or Use
// this page, once you've turned to the one it does. Kept with the outline
// on this device. SIDE.outline.ask: the one being asked about.
function olCheckDraw() {
  const o = SIDE.outline, body = $('#vSideBody'), note = body.querySelector('.v-ol-note');
  if (!o || !note || SIDE.tab !== 'outline' || OLE.on) return;
  body.querySelectorAll('.v-ol-q, .v-ol-ask, .v-ol-check').forEach(el => el.remove());
  body.querySelectorAll('.v-ol-item.asked').forEach(el => el.classList.remove('asked'));
  const left = o.flat.filter(it => it.check).length;
  if (!left) return;
  note.parentNode.insertAdjacentHTML('afterend', `<button type="button" class="v-ol-check" data-olc="next">${left} page${left === 1 ? '' : 's'} to check</button>`);
  o.flat.forEach((it, i) => {
    const b = it.check && body.querySelector(`[data-outline="${i}"]`);
    if (!b) return;
    b.insertAdjacentHTML('beforeend', `<span class="v-ol-q" title="Its title wasn\u2019t found on this page">p. ${it.page}?</span>`);
    if (o.ask !== i) return;
    b.classList.add('asked');
    b.insertAdjacentHTML('afterend', `<div class="v-ol-ask" role="group" aria-label="${esc(it.title)}">Does it start here, on page ${it.page}?<small>If not, turn to its first page, then Use this page.</small>` +
      `<div><button type="button" class="btn primary" data-olc="yes">Yes</button><button type="button" class="btn" data-olc="here">Use this page</button></div></div>`);
  });
}
function olCheckAsk(i, go) {
  const o = SIDE.outline, body = $('#vSideBody');
  o.ask = i;
  olCheckDraw();
  if (i < 0) return;
  const b = body.querySelector(`[data-outline="${i}"]`);
  // (Inside one that's folded: unfolded.)
  for (let li = b && b.closest('li'); li; li = li.parentNode.closest('li')) if (li.classList.contains('shut') && !li.contains(document.activeElement)) { li.classList.remove('shut'); const t = li.querySelector(':scope > .v-ol-twist'); if (t) t.setAttribute('aria-expanded', 'true'); }
  if (go) { pushBack(); V.viewer.currentPageNumber = o.flat[i].page; }
  const ask = body.querySelector('.v-ol-ask');
  if (ask) ask.scrollIntoView({ block: 'nearest' });
}
$('#vSideBody').addEventListener('click', ev => {
  const o = SIDE.outline;
  if (!o || !V.doc || OLE.on) return;
  const ol = ev.target.closest('[data-outline]');
  if (ol) { const i = +ol.dataset.outline; olCheckAsk(o.flat[i] && o.flat[i].check ? i : -1); return; }
  const b = ev.target.closest('[data-olc]');
  if (!b) return;
  const act = b.dataset.olc, next = from => { const i = o.flat.findIndex((it, k) => k > from && it.check); return i >= 0 ? i : o.flat.findIndex(it => it.check); };
  if (act === 'next') { olCheckAsk(next(-1), true); if (sidePhone()) toggleSide(false); return; }
  if (act === 'anyway') { delete o.made.few; store.set('tocMade', TOC_CACHE); SIDE.outline = null; showOutline(); return; }
  if (act === 'toc') { pushBack(); V.viewer.currentPageNumber = o.made.from; if (sidePhone()) toggleSide(false); return; }
  const it = o.flat[o.ask];
  if (!it) return;
  if (act === 'here') it.page = V.viewer.currentPageNumber;
  delete it.check;
  store.set('tocMade', TOC_CACHE);
  const i = next(o.ask);
  olCheckAsk(i, i >= 0);
  // (On a phone the sidebar's over the page to look at.)
  if (i >= 0 && sidePhone()) { toggleSide(false); return; }
  // (The keyboard's place kept.)
  const to = $('#vSideBody .v-ol-ask .btn.primary') || $('#vSideBody [data-ol-edit]');
  if (to && ev.detail === 0) to.focus({ preventScroll: true });
});
// How printed page numbers become the PDF's pages: its page labels, if it
// has them; or the numbers printed at the top or foot of the pages after
// the Contents (the commonest difference between the two); or, failing
// that, where the first entry's title is found. Roman ones likewise, in
// the pages before.
async function pageMapper(doc, raw, tocStart, tocEnd, read) {
  const N = doc.numPages;
  let labels = null;
  try { labels = await doc.getPageLabels(); } catch (err) { labels = null; }
  if (labels && labels.some((l, i) => l !== String(i + 1))) {
    const at = new Map();
    labels.forEach((l, i) => { const k = String(l).trim().toLowerCase(); if (!at.has(k)) at.set(k, i + 1); });
    const hits = raw.filter(r => r.num && at.has(r.num.toLowerCase())).length;
    // (A page without a label, as a chapter's first: counted from the
    // nearest page with a number for its label.)
    const numbered = [];
    labels.forEach((l, i) => { if (/^\d+$/.test(String(l).trim())) numbered.push([+l, i + 1]); });
    const near = num => {
      let best = null;
      for (const [v, p] of numbered) if (!best || Math.abs(v - num) < Math.abs(best[0] - num)) best = [v, p];
      const p = best ? best[1] + num - best[0] : 0;
      return p >= 1 && p <= N ? p : 0;
    };
    if (hits >= raw.filter(r => r.num).length / 2) return num => at.get(num.toLowerCase()) || (/^\d+$/.test(num) ? near(+num) : 0);
  }
  const isRoman = num => /^[ivxlcdm]+$/.test(num);
  const offsetFrom = async (pages, roman) => {
    const votes = new Map();
    for (const n of pages) {
      const ls = await read(n), ends = ls.slice(0, 2).concat(ls.slice(-2));
      for (const l of ends) {
        const m = roman ? /^([ivxlc]{1,7})$/.exec(l.text) : /^(\d{1,4})$/.exec(l.text) || /^(\d{1,4})\s+\S|\S\s+(\d{1,4})$/.exec(l.text);
        const v = m && (roman ? romanValue(m[1]) : +(m[1] || m[2]));
        // (The printed number may be ahead of the PDF's: a scan starting
        // part way into a book.)
        if (v && (roman ? v <= n : v <= n + 40)) { const off = n - v; votes.set(off, (votes.get(off) || 0) + 1); }
      }
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    return best && best[1] >= 2 ? best[0] : null;
  };
  const sq = t => norm(t).replace(/^[\divxlc]+[.)]?\s+/i, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 4).join(' ');
  const findTitle = async (r, lo, hi) => {
    const want = sq(r.title);
    if (want.length < 4) return null;
    // (Not on the Contents pages, where every title is.)
    for (let n = lo; n <= hi; n++) if ((n < tocStart || n > tocEnd) && (await read(n)).some(l => sq(l.text).includes(want))) return n;
    return null;
  };
  let off = await offsetFrom(Array.from({ length: Math.min(40, N - tocEnd) }, (_, i) => tocEnd + 1 + i), false);
  if (off == null) {
    const first = raw.find(r => r.num && !isRoman(r.num));
    const at = first && await findTitle(first, tocEnd + 1, Math.min(N, tocEnd + 60));
    off = at ? at - +first.num : tocEnd;
  }
  let roff = null;
  if (raw.some(r => r.num && isRoman(r.num))) {
    roff = await offsetFrom(Array.from({ length: Math.min(tocEnd + 15, N) }, (_, i) => i + 1), true);
    if (roff == null) {
      const first = raw.find(r => r.num && isRoman(r.num));
      const at = await findTitle(first, tocEnd + 1, Math.min(N, tocEnd + 20)) || await findTitle(first, 1, tocStart - 1);
      roff = at ? at - romanValue(first.num) : 0;
    }
  }
  return num => { const p = isRoman(num) ? romanValue(num) + roff : +num + off; return p >= 1 && p <= N ? p : 0; };
}
