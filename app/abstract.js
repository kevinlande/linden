// Linden: a publication's abstract, found in its PDF or online, to check and save.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/abstract.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ its abstract, in the PDF */
// A paper's abstract as printed, from the words of its first pages
// (pages: PDF.js's text items, and each page's width and height): under
// "Abstract" (or "Summary"), or before a line of keywords or the
// Introduction; '' if there isn't one that's plainly it.
const ABS_HEAD = /^(?:abstract|summary|synopsis|a ?b ?s ?t ?r ?a ?c ?t|s ?u ?m ?m ?a ?r ?y)\b\s*(?:[:.\u2014\u2013|-]+\s*)?/i;
const ABS_END = /^(?:key ?-?words?|key ?-?words? and phrases|index terms|subject (?:terms|classification)|article (?:info|history)|abbreviations|introduction|(?:\d{1,2}|[IVX]{1,4})[.:]?\s+(?:introduction|background)\b|1[.:]?\s+[A-Z]|I\.\s+[A-Z]|contents$|table of contents|acknowledge?ments?|author note|correspondence|corresponding author|address for|e-?mail|received\b|accepted\b|published|copyright|\u00a9|\(c\)|doi\b|https?:|www\.|jel class|pacs\b|citation:|funding|open access|significance$|highlights$|statement of|public significance|this (?:article|paper|work|research) (?:was|is) (?:supported|published|funded)|downloaded from|\*\s?\S)/i;
const ABS_NOT = /^(?:\d+|page \d+.*|vol\..*|[ivxlc]+)$/i;
// (What else is set apart near a title: where they work, thanks, how to cite.)
const ABS_BLOCK_NOT = /\b(?:university of|department of|school of|to cite this|to link to this|correspond(?:ence|ing)|supported by|copyright|all rights reserved|grateful to|thanks? to|isbn|downloaded|terms (?:and|&) conditions|this article was|published by|reprinted|indebted to|themed issue|available online|significance statement|research was (?:conducted|supported|funded)|address(?:es)? \d|key laboratory)\b/i;
// A manuscript's line numbers, down its margin: numbers in one column that
// go up by the same step each time. Left out.
function absNumbers(items) {
  const cols = new Map(), out = new Set();
  for (const it of items) {
    if (!it.transform || !/^\s*\d{1,4}\s*$/.test(it.str || '')) continue;
    // (Lined up at their right, or their left.)
    [Math.round((it.transform[4] + (it.width || 0)) / 3), 'l' + Math.round(it.transform[4] / 3)].forEach(k => { if (!cols.has(k)) cols.set(k, []); cols.get(k).push(it); });
  }
  // (Three do if they stand clear of the text, at its left: each fifth line
  // numbered, say.)
  const left = cols.size ? Math.min(...items.filter(it => it.transform && (it.str || '').trim() && !/^\s*\d{1,4}\s*$/.test(it.str) && Math.abs(it.transform[1]) < 0.01).map(it => it.transform[4])) : 0;
  for (const l of cols.values()) {
    if (l.length < (l.every(it => it.transform[4] + (it.width || 0) < left) ? 3 : 5)) continue;
    l.sort((a, b) => b.transform[5] - a.transform[5]);
    const steps = l.slice(1).map((it, i) => +it.str - +l[i].str), step = steps.slice().sort((a, b) => a - b)[steps.length >> 1];
    if (step > 0 && steps.filter(s => s === step).length >= steps.length * 0.8) l.forEach(it => out.add(it));
  }
  return out;
}
// Lines, in the order they're read: letters on one baseline, left to right.
function absLines(items, page) {
  const nums = absNumbers(items);
  const lines = [];
  let l = null;
  for (const it of items) {
    if (typeof it.str !== 'string' || !it.transform || nums.has(it)) continue;
    const [a, b, , d, x, y] = it.transform;
    // (Not text set sideways, as "Downloaded from" down the side.)
    if (Math.abs(b) > Math.abs(a) + 0.01) continue;
    const h = Math.abs(d) || it.height || 0, w = it.width || 0;
    if (!it.str.trim()) { if (l && it.str) l.gap = true; continue; }
    const same = l && Math.abs(y - l.y) < Math.max(l.h, h) * 0.45 && x > l.x1 - l.h * 1.5 && x - l.x1 < l.h * 2.6;
    if (!same) { l = { text: '', x0: x, x1: x, y, h, n: 0, page, font: it.fontName }; lines.push(l); }
    const space = l.text && (l.gap || x - l.x1 > h * 0.17) && !/\s$/.test(l.text) && !/^\s/.test(it.str);
    l.text += (space ? ' ' : '') + it.str;
    l.gap = false;
    l.x1 = Math.max(l.x1, x + w);
    // (Its size: that of most of its letters, not a superscript's.)
    if (it.str.length > l.n) { l.n = it.str.length; l.h = h; l.font = it.fontName; if (h >= l.h) l.y = y; }
  }
  lines.forEach(k => { k.text = k.text.replace(/\s+/g, ' ').trim(); });
  return lines.filter(k => k.text);
}
// Lines joined: a word broken at a line's end made whole.
function absJoin(lines) {
  let out = '';
  for (const { text } of lines) {
    if (/[\u00ad]$/.test(out)) out = out.slice(0, -1) + text;
    else if (/\p{L}[-\u2010]$/u.test(out) && /^\p{Ll}/u.test(text)) {
      // (Kept with its hyphen if the word's in the text so, as "self-report".)
      out = out.slice(0, -1) + text;
    } else out += (out ? ' ' : '') + text;
  }
  return out.normalize('NFC').replace(/\ufb00/g, 'ff').replace(/\ufb01/g, 'fi').replace(/\ufb02/g, 'fl').replace(/\ufb03/g, 'ffi').replace(/\ufb04/g, 'ffl').replace(/\u00ad/g, '').replace(/\s+/g, ' ').replace(/ ([,.;:)])/g, '$1').trim();
}
const absOk = s => s.length >= 150 && s.length <= 4000 && s.split(' ').length >= 25 && (s.match(/\p{L}/gu) || []).length / s.length > 0.7;
// From line i on: those that go on as it began (its size, its column),
// until something that ends it.
function absRun(lines, i, first) {
  const out = [];
  let ref = null, prev = null, chars = 0;
  if (first) { out.push({ text: first }); ref = lines[i - 1]; prev = ref; chars = first.length; }
  let skipped = 0;
  for (let j = i; j < lines.length; j++) {
    const l = lines[j];
    if (ABS_END.test(l.text) && (chars > 80 || !/^(?:received|accepted|published|copyright|\u00a9|doi|https?:|article)/i.test(l.text))) { if (chars > 80) break; if (/^(?:introduction|1[.:]?\s|key)/i.test(l.text)) break; skipped++; continue; }
    if (ABS_NOT.test(l.text)) continue;
    if (!ref || (chars < 60 && l.text.length > 30 && !first)) { ref = l; }
    // (Another size: a heading, a footnote, or the paper itself.)
    if (Math.abs(l.h - ref.h) > ref.h * 0.07 && l.text.length > 3) {
      if (chars > 150) break;
      if (++skipped > 6) break;
      continue;
    }
    if (prev && prev.page === l.page && chars > 150) {
      const gap = prev.y - l.y, step = absStep(out);
      // (Well below the line before, after a sentence's end: past it.)
      if (gap > Math.max(step * 1.75, l.h * 2) && /[.!?)\u201d"]$/.test(prev.text)) break;
      // (Up again: another column, which goes on only mid-sentence.)
      if (gap < -l.h && /[.!?]$/.test(prev.text)) break;
    }
    if (prev && prev.page !== l.page && /[.!?]$/.test(prev.text)) break;
    out.push(l); prev = l; chars += l.text.length;
    if (chars > 4200) return [];
  }
  return out;
}
const absStep = ls => { const g = []; for (let i = 1; i < ls.length; i++) if (ls[i].y && ls[i - 1].y && ls[i].page === ls[i - 1].page) { const d = ls[i - 1].y - ls[i].y; if (d > 0) g.push(d); } g.sort((a, b) => a - b); return g[g.length >> 1] || 99; };
function absFind(pages) {
  const lines = pages.flatMap((p, n) => absLines(p.items, n));
  for (let i = 0; i < lines.length; i++) {
    const m = ABS_HEAD.exec(lines[i].text);
    if (!m) continue;
    const rest = lines[i].text.slice(m[0].length).trim();
    // ("Summary of..." in a sentence isn't the heading.)
    if (rest && !/[:.\u2014\u2013|-]\s*$/.test(m[0]) && !/^[A-Z\u201c"'(]/.test(rest)) continue;
    if (/^s/i.test(m[0]) && rest && !/[:.\u2014\u2013]\s*$/.test(m[0])) continue;
    const s = absJoin(absRun(lines, i + 1, rest)).replace(ABS_HEAD, '');
    if (absOk(s)) return { text: s, how: 'heading', page: lines[i].page + 1 };
  }
  // No heading: the words just before the keywords, or the Introduction, on
  // the first two pages, in one size.
  const k = lines.findIndex(l => l.page < 2 && /^(?:key ?-?words?\b|index terms|(?:1[.:]?\s+|I\.\s+)?introduction$)/i.test(l.text));
  if (k > 3) {
    let i = k - 1;
    while (i >= 0 && (ABS_NOT.test(lines[i].text) || (lines[i].text.length < 40 && k - i < 8 && !/[.!?]$/.test(lines[i].text)))) i--;
    const ref = lines[i], out = [];
    for (; i >= 0 && ref; i--) {
      const l = lines[i], next = out[0];
      if (l.page !== ref.page || Math.abs(l.h - ref.h) > ref.h * 0.07) break;
      if (next && (l.y - next.y > Math.max(absStep(out) * 1.75, l.h * 2.2) || l.y < next.y - l.h)) break;
      out.unshift(l);
    }
    const s = absJoin(out);
    if (absOk(s) && /^[\p{Lu}\u201c"'(\d]/u.test(s) && /[.!?)\u201d"]$/.test(s) && !ABS_BLOCK_NOT.test(s.slice(0, 200))) return { text: s, how: 'before', page: ref.page + 1 };
  }
  // Neither: a block of its own on the first pages, under something bigger
  // (the title), in another size than the text after it or set in from it.
  for (let i = 1; i < lines.length; i++) {
    const ref = lines[i];
    if (!/^[\p{Lu}\u201c"'(\d]/u.test(ref.text) || ref.text.length < 35 || ABS_END.test(ref.text) || ABS_BLOCK_NOT.test(ref.text)) continue;
    if (!lines.slice(0, i).some(l => l.page === ref.page && l.h > ref.h * 1.15 && l.y > ref.y && l.text.length > 8)) continue;
    let j = i + 1;
    for (; j < lines.length; j++) {
      const l = lines[j], b = lines[j - 1];
      if (l.page !== ref.page || Math.abs(l.h - ref.h) > ref.h * 0.04 || b.y - l.y > l.h * 1.9 || l.y > b.y + 1) break;
    }
    const out = lines.slice(i, j), after = lines.slice(j, j + 9).filter(l => l.text.length > 28);
    const s = absJoin(out), left = Math.min(...out.map(l => l.x0)), right = Math.max(...out.map(l => l.x1));
    if (out.length < 4 || s.length < 300 || s.length > 2600 || !absOk(s) || !/[.!?)\u201d"]$/.test(s) || ABS_BLOCK_NOT.test(s.slice(0, 200))) { if (out.length > 1) i = j - 1; continue; }
    // (The text after it: enough of it, and set differently.)
    const l = after[1], prose = after.length >= 3 && !after.slice(0, 3).some(x => ABS_BLOCK_NOT.test(x.text));
    if (prose && (Math.abs(l.h - ref.h) > ref.h * 0.04 || Math.abs(l.x0 - left) > 7 || Math.abs(l.x1 - right) > ref.h * 4)) return { text: s, how: 'block', page: ref.page + 1 };
    break;
  }
  return { text: '', how: '' };
}

/* ---- where it's looked for */
// (Not its publisher's line, nor braces, which the .bib counts.)
function absTidy(t) {
  return String(t || '').replace(/<\/?[a-z][^<>]*>/gi, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').replace(/^(?:abstract|summary)[:.\s]+/i, '')
    .replace(/\s*(?:\(?\s*PsycINFO Database Record\b.*|\(?(?:\u00a9|\(c\)|\u00d3|\u00e3|\u00df|Q|Copyright)\s*(?:\u00a9\s*)?(?:19|20)\d\d\b.{0,120}?(?:all rights reserved|elsevier|wiley|springer|sage|b\.\s?v|ltd|inc|association)\b.{0,60})$/i, '').trim();
}
// From an open PDF: its first three pages.
async function absRead(doc) {
  const pages = [];
  let chars = 0;
  for (let p = 1; p <= Math.min(3, doc.numPages); p++) {
    const c = await (await doc.getPage(p)).getTextContent();
    pages.push({ items: c.items });
    c.items.forEach(i => { chars += (i.str || '').trim().length; });
  }
  const r = absFind(pages);
  return { text: absTidy(r.text), page: r.page || 0, scan: chars < 100 };
}
// (Taking too long: given up on, the rest going on without it.)
const absWithin = (p, ms) => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(new Error('no answer')), ms))]);
// From a file: one chosen here (a File), or one of the library's (its
// first pages only, or, if they can't be had alone, all of it).
async function absFromFile(fl) {
  const lib = await loadPdfJs();
  const read = async task => { try { return await absRead(await task.promise); } finally { task.destroy(); } };
  if (fl instanceof Blob) return read(openPdf(lib, { data: new Uint8Array(await fl.arrayBuffer()) }));
  if (V.doc && V.file && V.file.id === fl.id) return absRead(V.doc);
  try { return await read(await openPdfLight(fl)); }
  catch (err) { return read(openPdf(lib, { data: await mxBytes(fl) })); }
}
// From a work's PDFs, the first with one: { text, page }, or why not:
// { none } (it has no PDF), { scan }, { err }.
async function absFromPdfs(files) {
  if (!files.length) return { text: '', none: true };
  let out = null;
  for (const fl of files.slice(0, 3)) {
    let r;
    try { r = await absWithin(absFromFile(fl), 60000); } catch (err) { r = { text: '', err: true }; }
    if (r.text) return r;
    out = out || r;
  }
  return out;
}
// Online: by its DOI (OpenAlex, Semantic Scholar, then Crossref); with no
// DOI, by its title, when the work found has the same title and first
// author. { text, by }, or { off } (offline), { err } (no answer).
async function absOnline(w) {
  if (isOffline()) return { text: '', off: true };
  const doi = npDoi(w.doi);
  let err = false;
  if (doi) {
    let text = '';
    try { text = await absWithin(npAbstract({ id: 'doi:' + doi, doi }), 25000); } catch (e) { err = true; }
    if (!text) { try { text = (await absWithin(callServer('lookupDoi', doi), 25000)).fields.abstract || ''; } catch (e) { /* (not one of Crossref's) */ } }
    text = absTidy(text);
    return text ? { text, by: 'doi' } : { text: '', err };
  }
  const title = String(w.title || '').replace(/[{}]/g, '').trim(), who = tsFirstFam(w.who);
  if (!title) return { text: '' };
  try {
    const r = await tsFind('title: ' + title + (who ? ' author: ' + String(w.who).split(/\s+and\s+|,/i)[0].replace(/[{}]/g, '').trim() : ''));
    const same = r.list.filter(c => plainTitle(c.title) === plainTitle(title) && (!who || tsFirstFam((c.people || [])[0]) === who)).slice(0, 3);
    for (const c of same) {
      const text = absTidy(await absWithin(ccAbstract({ id: c.id, doi: c.doi }), 25000));
      if (text) return { text, by: 'title' };
    }
    return { text: '', err: !same.length && r.failed.length > 1 };
  } catch (e) { return { text: '', err: true }; }
}

/* ---- in a publication's details, and the reader's Citation tab */
// By key, while it's looked for or being checked: { pdf, web } (undefined
// until each has answered), tab (the one shown) and val (as you've
// changed each).
const ABSF = new Map();
const absEntry = k => ibByKey(k) || BYKEY.get(k);
// Its section: the abstract, or a button to find one.
function abstractHTML(e, info) {
  const f = e.f;
  if (!f.abstract && !(gs && !e.trash && (e.inbox || BYKEY.get(e.k)))) return '';
  const inner = f.abstract ? `<p${info ? '' : ' class="d-abstract"'}>${esc(f.abstract)}</p>` : `<div data-abs-for="${esc(e.k)}">${absInner(e.k)}</div>`;
  return info ? `<details class="vi-sec" open><summary>Abstract</summary>${inner}</details>` : `<section class="d-sec"><h3>Abstract</h3>${inner}</section>`;
}
function absTop(s) {
  const p = s.pdf && s.pdf.text, w = s.web && s.web.text;
  const note = s.tab === 'pdf' ? (s.pdf.page ? 'Page ' + s.pdf.page : '') : s.tab === 'web' && s.web.by === 'title' ? 'Found by its title: check it\u2019s this work' : '';
  if (p && w) {
    return `<div class="seg" role="radiogroup" aria-label="Where it\u2019s from">` + [['pdf', 'From the PDF'], ['web', 'Online']].map(([t, l]) =>
      `<button type="button" role="radio" aria-checked="${s.tab === t}" data-abs="${t}">${l}</button>`).join('') + `</div>` + (note ? `<span class="abs-src">${esc(note)}</span>` : '');
  }
  const still = p && !s.web ? '. Looking online too\u2026' : w && !s.pdf ? '. Reading the PDF too\u2026' : '';
  if (p) return `<span class="abs-src">From the PDF${note ? ', ' + note.toLowerCase() : ''}${still}</span>`;
  if (w) return `<span class="abs-src">${note ? esc(note) : 'Found online'}${still}</span>`;
  // Neither: where it was looked for, and what couldn't be.
  const a = s.pdf, b = s.web;
  const online = b.off ? 'You\u2019re offline, so it wasn\u2019t looked for online.' : b.err ? 'It couldn\u2019t be looked up online just now.' : '';
  const pdf = a.none ? '' : a.scan ? 'The PDF is a scan, with no text to read.' : a.err ? 'The PDF couldn\u2019t be read just now.' : '';
  const none = !pdf && !a.none && !online ? 'None found in the PDF or online.' : !online ? 'None found online.' : !pdf && !a.none ? 'None found in the PDF.' : '';
  return `<span class="abs-src">${[pdf, none, online].filter(Boolean).join(' ')}</span>`;
}
function absInner(k) {
  const s = ABSF.get(k);
  if (!s) return `<button type="button" class="chip kw-add" data-abs="find" title="Look in the PDF and online">+ Find abstract</button>`;
  if (!s.tab && !(s.pdf && s.web)) return `<div class="abs-find"><div class="abs-top" role="status"><span class="abs-src">Looking${s.has ? s.pdf ? ' online' : s.web ? ' in the PDF' : ' in the PDF and online' : ' online'}\u2026</span><button type="button" class="btn" data-abs="cancel">Cancel</button></div></div>`;
  const v = s.val[s.tab || 'own'] || '';
  return `<div class="abs-find"><div class="abs-top" role="status">${absTop(s)}</div>` +
    `<textarea class="${s.tab ? '' : 'short'}" data-abs-text aria-label="Abstract"${s.tab ? '' : ' placeholder="Paste or type it here"'}>${esc(v)}</textarea>` +
    `<div class="abs-btns"><button type="button" class="btn" data-abs="cancel">Cancel</button><button type="button" class="btn primary" data-abs="save"${v.trim() ? '' : ' disabled'}>Save</button></div></div>`;
}
// Drawn again in its place, wherever it's shown. (Being typed in: only
// the line above the box.)
function absDraw(k) {
  document.querySelectorAll('[data-abs-for]').forEach(box => {
    if (box.dataset.absFor !== k) return;
    const s = ABSF.get(k), ta = box.querySelector('[data-abs-text]');
    if (s && ta && ta === document.activeElement) box.querySelector('.abs-top').innerHTML = absTop(s);
    else box.innerHTML = absInner(k);
  });
}
// (Its box has the focus: the details aren't drawn again under it.)
const absTyping = () => { const a = document.activeElement, b = a && a.matches('[data-abs-text]') && detailEl.contains(a) && a.closest('[data-abs-for]'); return !!b && b.dataset.absFor === state.selKey; };
function absStart(e) {
  const k = e.k, files = readablePdfs(e), s = { has: files.length > 0, val: {}, tab: '' };
  ABSF.set(k, s);
  const got = (t, r) => {
    if (ABSF.get(k) !== s) return;
    s[t] = r;
    if (r.text) { s.val[t] = r.text; if (!s.tab) s.tab = t; }
    absDraw(k);
  };
  absDraw(k);
  absFromPdfs(files).then(r => got('pdf', r), () => got('pdf', { text: '', err: true }));
  absOnline({ doi: rawOf(e, 'doi'), title: e.f.title, who: rawOf(e, 'author') || rawOf(e, 'editor') || absWho(e) }).then(r => got('web', r), () => got('web', { text: '', err: true }));
}
// (An Inbox item's first author, as a name in a .bib.)
const absWho = e => { const p = (e.a && e.a[0]) || (e.e && e.e[0]); return p ? p[0] + (p[1] ? ', ' + p[1] : '') : ''; };
async function absSave(k, btn) {
  const e = absEntry(k), s = ABSF.get(k), text = String((s && s.val[s.tab || 'own']) || '').trim();
  if (!e || !text) return;
  if (!balanced(text)) { toast('Each { needs its }: fix the braces first.', 5000); return; }
  // (Out of the box, so the details can be drawn with it saved.)
  if (document.activeElement && document.activeElement.matches('[data-abs-text]')) document.activeElement.blur();
  btn.disabled = true;
  if (e.inbox) { ABSF.delete(k); ibPut(Object.assign({}, e.inbox, { abs: text })); if (state.selKey === k) renderDetail(); toast('Abstract added', 2600); }
  else {
    await quickSet(e, { abstract: text }, 'Abstract added');
    // (Not saved: what you had is still here.)
    const now = BYKEY.get(k);
    if (now && now.f.abstract) ABSF.delete(k); else { absDraw(k); return; }
  }
  if (!$('#viewer').hidden && sideOpen() && SIDE.tab === 'info') showInfo();
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-abs]'), box = b && b.closest('[data-abs-for]');
  if (!box) return;
  const k = box.dataset.absFor, act = b.dataset.abs, s = ABSF.get(k), e = absEntry(k);
  if (act === 'find') { if (e) absStart(e); }
  else if (act === 'cancel') { ABSF.delete(k); absDraw(k); }
  else if (act === 'save') absSave(k, b);
  else if (s && s.tab !== act) { s.tab = act; absDraw(k); const on = box.querySelector('[data-abs="' + act + '"]'); if (on) on.focus(); }
});
document.addEventListener('input', ev => {
  const box = ev.target.matches && ev.target.matches('[data-abs-text]') && ev.target.closest('[data-abs-for]'), s = box && ABSF.get(box.dataset.absFor);
  if (!s) return;
  s.val[s.tab || 'own'] = ev.target.value;
  box.querySelector('[data-abs="save"]').disabled = !ev.target.value.trim();
});

/* ---- in Add and Edit */
// Find, beside an empty Abstract box: filled in from the PDF (Edit: the
// publication's; Add: the one chosen, or the Inbox's), or else online, by
// what's in the form; not saved until you save.
async function absFill(btn) {
  const at = sheet, val = n => { const el = $(`#sheetBody [data-field="${n}"]`); return el ? el.value.trim() : ''; };
  if (!at || btn.disabled) return;
  const chosen = $('#addPdf') && $('#addPdf').files[0] || at.pdf;
  const files = chosen ? [chosen] : at.inboxPdf ? [at.inboxPdf] : at.entry ? readablePdfs(at.entry) : [];
  btn.disabled = true;
  const say = (m, bad) => { if (sheet === at) sheetMsg(m, bad); };
  try {
    if (files.length) say('Looking in the PDF\u2026');
    let r = await absFromPdfs(files), from = 'the PDF';
    if (!r.text && sheet === at) { say('Looking online\u2026'); r = await absOnline({ doi: val('doi'), title: val('title'), who: val('author') || val('editor') }); from = 'online'; }
    if (sheet !== at) return;
    const box = $('#sheetBody [data-field="abstract"]');
    if (!box) return;
    if (!r.text) { say(r.err ? 'The abstract couldn\u2019t be looked up online just now.' : r.off ? 'No abstract found, and you\u2019re offline.' : 'No abstract found.', true); return; }
    // (Typed in meanwhile: left as it is.)
    if (box.value.trim()) { say(''); return; }
    box.value = r.text;
    say('Abstract filled in from ' + from + (r.by === 'title' ? ', by its title' : '') + '. Check it before you save.');
  } finally { btn.disabled = false; }
}
$('#sheetBody').addEventListener('click', ev => { const b = ev.target.closest('[data-abs-fill]'); if (b) absFill(b); });
