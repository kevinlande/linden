// Linden: A PDF's marks as text (which text a highlight covers, the kinds of mark), and notes' Markdown as HTML. Shared with Linden for Word (pages/word), which loads this file on its own.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/marks.js'] = '2026-12-29.04';
/* ---- a PDF's marks */
// A note is a highlight drawn this faint (see reader.js).
const NOTE_OPACITY = 0.03;
const isNoteOpacity = op => op != null && Math.abs(op - NOTE_OPACITY) < 0.004;
// Annotations: every highlight, drawing, note and shape, by page, with the
// highlighted words where the PDF has text.
const MARK_NAMES = { Highlight: 'Highlight', Underline: 'Underline', StrikeOut: 'Strikethrough', Squiggly: 'Squiggly underline',
  Ink: 'Drawing', Text: 'Comment', FreeText: 'Text box', Square: 'Rectangle', Circle: 'Oval', Line: 'Line', Polygon: 'Shape',
  PolyLine: 'Lines', Stamp: 'Stamp', Caret: 'Insertion' };
// A page's text, each run with the font family its letters are measured in
// (the one the reader lays its text out in: see textInQuads).
async function textItems(page) {
  const tc = await page.getTextContent();
  tc.items.forEach(it => { it.ff = ((tc.styles || {})[it.fontName] || {}).fontFamily || 'sans-serif'; });
  return tc.items;
}
// Where each letter of a run starts, from 0 to 1 along it (and its end, 1).
let RULER = null;
function letterEdges(it) {
  if (it.le) return it.le;
  const s = it.str, n = s.length;
  if (RULER === null) { try { RULER = document.createElement('canvas').getContext('2d') || false; } catch (err) { RULER = false; } }
  const out = [0];
  let whole = 0;
  if (RULER) { RULER.font = '40px ' + (it.ff || 'sans-serif'); whole = RULER.measureText(s).width; }
  for (let i = 1; i < n; i++) out.push(whole > 0 ? RULER.measureText(s.slice(0, i)).width / whole : i / n);
  out.push(1);
  return (it.le = out);
}
// A mark's ends put right, by a letter: a word it takes all but one letter
// of is taken whole, and one letter of the next word is left out. (Letters
// in order, each {c, in}; other parts of words are as they were marked.)
function snapEnds(all) {
  const L = c => /[\p{L}\p{M}]/u.test(c || '');
  for (const dir of [1, -1]) {
    let i = dir > 0 ? all.findIndex(x => x.in && x.c.trim()) : all.length - 1;
    if (dir < 0) while (i >= 0 && !(all[i].in && all[i].c.trim())) i--;
    if (i < 0 || !all[i] || !L(all[i].c)) continue;
    let out = 0, inn = 0;
    for (let k = i - dir; all[k] && !all[k].in && L(all[k].c); k -= dir) out++;
    for (let k = i; all[k] && all[k].in && L(all[k].c); k += dir) inn++;
    if (out === 1 && inn >= 2) all[i - dir].in = true;
    else if (out >= 2 && inn === 1 && all.some((x, k) => x.in && x.c.trim() && k !== i)) all[i].in = false;
  }
  return all;
}
// (Spaces a PDF puts before a comma or full stop, and punctuation left
// over from the sentence before.)
const tidySpaces = t => t.replace(/([\p{L}\p{N})\]\u2019\u201d]) +([,.])(?![.\d])/gu, '$1$2').replace(/^[\s,;:)\]]+(?=\S)/, '').replace(/^\.\s+/, '').replace(/[\s(\[]+$/, '');
// The words under a mark's boxes: the letters whose middles are in them.
function textInQuads(items, qp) {
  const lines = [];
  for (let i = 0; i + 7 < qp.length; i += 8) {
    const xs = [qp[i], qp[i + 2], qp[i + 4], qp[i + 6]], ys = [qp[i + 1], qp[i + 3], qp[i + 5], qp[i + 7]];
    const r = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, l = lines[lines.length - 1];
    // (Two boxes side by side are one line.)
    if (l && r.x0 >= l.x1 - 2 && Math.min(l.y1, r.y1) - Math.max(l.y0, r.y0) > Math.min(l.y1 - l.y0, r.y1 - r.y0) * 0.5) {
      l.boxes.push(r); l.x1 = r.x1; l.y0 = Math.min(l.y0, r.y0); l.y1 = Math.max(l.y1, r.y1);
    } else lines.push(Object.assign({ boxes: [r] }, r));
  }
  const used = new Set(), all = [];
  for (const l of lines) {
    const runs = [];
    for (const it of items) {
      // (A line's words once, though the boxes of two lines overlap.)
      if (!it.str || !it.transform || used.has(it)) continue;
      const x = it.transform[4], y = it.transform[5], w = it.width || 0, h = it.height || Math.hypot(it.transform[2], it.transform[3]), cy = y + h / 2;
      if (w <= 0 || cy < l.y0 || cy > l.y1 || x + w < l.x0 - h || x > l.x1 + h) continue;
      const e = letterEdges(it), cs = [];
      let any = false;
      for (let i = 0; i < it.str.length; i++) {
        const mid = x + (e[i] + e[i + 1]) / 2 * w, inn = l.boxes.some(b => mid >= b.x0 && mid <= b.x1 && cy >= b.y0 && cy <= b.y1);
        any = any || inn;
        cs.push({ c: it.str[i], in: inn });
      }
      if (any) used.add(it);
      runs.push({ x, end: x + w, h, cs });
    }
    runs.sort((p, q) => p.x - q.x);
    let end = null;
    for (const r of runs) {
      const last = all[all.length - 1];
      if (end !== null && r.x - end > r.h * 0.2 && last && last.c.trim() && r.cs[0].c.trim()) all.push({ c: ' ', in: last.in && r.cs[0].in });
      all.push(...r.cs);
      end = r.end;
    }
    all.push({ c: '\n', in: true });
  }
  const text = snapEnds(all).filter(x => x.in).map(x => x.c).join('');
  return tidySpaces(joinBroken(text.replace(/\s+/g, ' ').trim(), items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('')));
}
// A word broken at a line's end ("na- ture"), joined: "nature", or
// "sense-data" when the page has it so elsewhere, unbroken.
function joinBroken(t, pageText) {
  const page = norm(pageText || '');
  return t.replace(/(\p{L}+)[-\u2010\u00ad] (\p{Ll}+)/gu, (m, a, b) => page.includes(norm(a + '-' + b)) ? a + '-' + b : a + b).replace(/\u00ad/g, '');
}

/* ---- Markdown, the little of it notes need */
function mdInline(s) {
  // A drawing from the paper (Add to notes on it): where it is, drawn
  // from the PDF where the paper's open (inkFigs); elsewhere its words.
  // (Set aside while the rules below run: its place isn't Markdown, and a
  // Drive id's - and _ would be taken for italics.)
  const figs = [];
  return esc(s)
    .replace(/!\[([^\]]*)\]\((linden:[^\s)]+)\)/g, (m, alt, src) => { figs.push(`<span class="ink-fig" contenteditable="false" data-ink="${encodeURIComponent(src)}"><span class="ink-cap">${alt}</span></span>`); return '\u0000' + (figs.length - 1) + '\u0000'; })
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/g, '$1<i>$2</i>')
    .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<i>$2</i>')
    .replace(PG_TAG, (m, pre, tag, pg) => `${pre}<span class="pl" data-pg="${pg}">${tag}</span>`)
    .replace(/\u0000(\d+)\u0000/g, (m, i) => figs[+i]);
}
// Your notes as words, for searching: a drawing's place in them
// (![Handwritten (p. 847)](linden:...)) only its caption.
// A numbered list's labels by how deep it is: 1. at the top, a) one level
// in, i) two in, then again. (Kept as numbers in the Markdown; shown so.)
function listLabel(n, depth) {
  const d = depth % 3;
  if (d === 0) return n + '.';
  if (d === 1) { let s = ''; for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + (k - 1) % 26) + s; return s + ')'; }
  let s = '', k = n;
  [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].forEach(([v, r]) => { while (k >= v) { s += r; k -= v; } });
  return s + ')';
}
// (Markdown's numbered lines, labelled by depth, for plain text.)
function mdListLabels(md) {
  const stack = [];
  return String(md || '').split('\n').map(line => {
    const m = /^(\s*)(?:([-*+])|(\d+)[.)])(\s+.*)$/.exec(line);
    // (A line indented under an item is more of it, not the list's end.)
    if (!m) { if (line.trim() && !(stack.length && /^\s/.test(line))) stack.length = 0; return line; }
    const ind = m[1].replace(/\t/g, '    ').length;
    while (stack.length && ind < stack[stack.length - 1]) stack.pop();
    if (!stack.length || ind > stack[stack.length - 1]) stack.push(ind);
    return m[2] ? line : m[1] + listLabel(+m[3], stack.length - 1) + m[4];
  }).join('\n');
}
// (The same in HTML, for Word and mail: a nested numbered list's type.)
function htmlListTypes(html) {
  return html.replace(/<(\/?)(ol|ul)\b([^>]*)>/g, (() => {
    const st = [];
    return (all, close, tag, rest) => {
      if (close) { st.pop(); return all; }
      const d = st.length;
      st.push(tag);
      return tag === 'ol' && d % 3 ? '<ol type="' + (d % 3 === 1 ? 'a' : 'i') + '"' + rest + '>' : all;
    };
  })());
}
function notesPlain(md) { return String(md || '').replace(/!\[([^\]]*)\]\(linden:[^\s)]*\)/g, '$1'); }
// A page in your notes, "p. 331" (or "pp. 331-2", or a roman one): shown
// as a tag, which goes to that page of the paper. (Still plain text in the
// .bib.)
const PG_TAG = /(^|[\s(\[\u201c])(pp?\.\s?(S?\d+|[ivxlcdm]+)(?:\s?[\u2013-]\s?(?:S?\d+|[ivxlcdm]+))?)(?=[\s).,;:\]\u201d]|$)/gi;
function mdToHtml(md) {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n'), out = [];
  let para = [], stack = [], quote = [];
  const flushPara = () => { if (para.length) out.push('<p>' + para.map(mdInline).join('<br>') + '</p>'); para = []; };
  // (A list, its items' own lists in them; a numbered one starting where its first number says.)
  const listHtml = l => `<${l.tag}${l.tag === 'ol' && l.start !== 1 ? ` start="${l.start}"` : ''}>` +
    l.items.map(x => '<li>' + x.t.split('\n').map(mdInline).join('<br>') + x.kids.map(listHtml).join('') + '</li>').join('') + `</${l.tag}>`;
  const flushList = () => { if (stack.length) out.push(listHtml(stack[0])); stack = []; };
  const listLine = (ind, tag, num, t) => {
    while (stack.length > 1 && ind < stack[stack.length - 1].ind) stack.pop();
    let top = stack[stack.length - 1];
    const make = () => ({ ind, tag, start: tag === 'ol' ? (num || 1) : 1, items: [] });
    if (!top) { flushPara(); top = make(); stack = [top]; }
    else if (ind > top.ind) { const l = make(); top.items[top.items.length - 1].kids.push(l); stack.push(l); top = l; }
    else if (top.tag !== tag) {
      if (stack.length === 1) { flushList(); top = make(); stack = [top]; }
      else { stack.pop(); const l = make(); const up = stack[stack.length - 1]; up.items[up.items.length - 1].kids.push(l); stack.push(l); top = l; }
    }
    top.items.push({ t, kids: [] });
  };
  const flushQuote = () => { if (quote.length) out.push('<blockquote>' + mdToHtml(quote.join('\n')) + '</blockquote>'); quote = []; };
  for (const line of lines) {
    let m;
    if (/^>\s?/.test(line)) { flushPara(); flushList(); quote.push(line.replace(/^>\s?/, '')); continue; }
    flushQuote();
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flushPara(); flushList(); const t = m[1].length === 1 ? 'h3' : 'h4'; out.push(`<${t}>${mdInline(m[2])}</${t}>`); continue; }
    if ((m = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line))) { flushPara(); listLine(m[1].replace(/\t/g, '    ').length, m[2] ? 'ul' : 'ol', +m[3] || 0, m[4]); continue; }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    // (A line indented under an item, with no blank line between: more of
    // that item, on a line of its own, as a comment's second paragraph.)
    if (stack.length && /^\s+\S/.test(line)) { const top = stack[stack.length - 1], it = top.items[top.items.length - 1]; if (it && !it.kids.length) { it.t += '\n' + line.trim(); continue; } }
    flushList();
    para.push(line);
  }
  flushPara(); flushList(); flushQuote();
  return out.join('');
}
