// Linden: loose PDFs matched to the references of a .bib, to make a library of them; and several PDFs added to the library at once.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/pdfmatch.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ what a PDF says it is */
// Letters and digits only, in one string: a title broken over lines, with
// ligatures, accents or odd dashes, still the same.
const pmLet = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const pmDoi = s => String(s || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '').replace(/[.,;:)\]]+$/, '');
// How a line starts in a PDF that's about a work, not the work itself.
const PM_ABOUT = /^\W*(?:supplement(?:ary|al)? (?:material|information|data|appendix|methods|text)|supplement(?:ary)?$|supporting information|online appendix|comment(?:ary)? on|repl(?:y|ies) to|response to|(?:a |book )?review of|book reviews?\b|errat(?:um|a)\b|corrigend(?:um|a)\b|correction to|pr[e\u00e9]cis of)/i;
// A line that dates it: copyright, received, a volume.
const PM_DATED = /\u00a9|\(c\)|copyright|received|accepted|published|available online|preprint|arxiv|posted|\bvol(?:ume|\.)?\s*\d|\bno\.\s*\d|\bpp?\.\s*\d|version|forthcoming|draft/i;
const PM_HEAD = /^(?:abstract|introduction|keywords?|contents|references|summary|article|research(?: article)?|original article|review(?: article)?|report|letters?|open access|editorial|chapter\s+\S+|part\s+\S+|\d+|[ivxlc]+)$/i;
// pages: its first two pages' text items; meta: {title, author, dois} from
// its own details; name: its file's. What's in it to match by.
function pmRead(pages, meta, name) {
  const lines = pages.flatMap((p, n) => absLines(p.items, n)), size = new Map();
  let chars = 0;
  lines.forEach(l => { const n = l.text.length, h = Math.round(l.h * 2) / 2; chars += n; size.set(h, (size.get(h) || 0) + n); });
  const body = [...size.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0])[0] || 0;
  const text = lines.map(l => l.text).join('\n');
  // (Where a title would be: bigger than the text, or among a page's first lines.)
  const tops = new Set(); [0, 1].forEach(p => lines.filter(l => l.page === p).slice(0, 14).forEach(l => tops.add(l)));
  const pages2 = [0, 1].map(n => {
    let s = '';
    const own = lines.filter(l => l.page === n).map(l => { const k = { let: pmLet(l.text), text: l.text, h: l.h, y: l.y, at: s.length, top: tops.has(l), big: l.h > body * 1.1 }; s += k.let; return k; }).filter(k => k.let);
    return { let: s, lines: own };
  }).filter(g => g.lines.length);
  const dois = new Set();
  for (const m of (text + '\n' + text.replace(/\n/g, '')).matchAll(/\b10\.\d{4,9}\/[^\s"<>]+/g)) dois.add(pmDoi(m[0]));
  const own = new Set((meta.dois || []).map(pmDoi));
  const years = new Set();
  lines.forEach(l => { if (PM_DATED.test(l.text)) (l.text.match(/\b(?:1[5-9]|20)\d\d\b/g) || []).forEach(y => years.add(+y)); });
  // Its title, to show: its own details' if that's printed on it, or else its biggest lines.
  const front = pmLet(text), mt = String(meta.title || '').replace(/\s+/g, ' ').trim();
  let title = mt.length > 7 && /\s/.test(mt) && front.indexOf(pmLet(mt)) >= 0 ? mt : '';
  if (!title) {
    const cand = lines.filter(l => l.page === 0 && l.h > body * 1.1 && !PM_HEAD.test(l.text) && (l.text.match(/\p{L}/gu) || []).length > 3);
    const top = cand.length ? Math.max(...cand.map(l => l.h)) : 0, at = cand.findIndex(l => l.h > top * 0.97);
    const run = [];
    for (let i = at; at >= 0 && i < cand.length && run.length < 4 && cand[i].h > top * 0.9; i++) run.push(cand[i].text);
    title = run.join(' ').replace(/(\p{L})- (?=\p{Ll})/gu, '$1').slice(0, 240);
  }
  return {
    scan: chars < 100, front, title, doi: [...own][0] || [...dois][0] || '', own, dois, years, name: pmLet(name.replace(/\.pdf$/i, '')),
    pages2, metaTitle: pmLet(mt),
    all: new Set((text.match(/\b(?:1[5-9]|20)\d\d\b/g) || []).map(Number)),
    pages: meta.pages || 0,
    // (Its first lines, its own title, or its file's name after the author's, say.)
    about: [...tops].slice(0, 14).some(l => PM_ABOUT.test(l.text)) || PM_ABOUT.test(mt) || /\b(?:supp(?:l|lement(?:ary|al)?)?|erratum|corrigendum)\b/i.test(name.replace(/[_.\d-]+/g, ' ')),
  };
}
// Where a title is in a PDF: 2, printed as its title (whole lines of their
// own, not part of a longer title); 1, at least where titles are; 0, only
// in the text; -1, nowhere.
function pmPlace(p, title, who) {
  let best = -1;
  for (const g of p.pages2) {
    for (let at = g.let.indexOf(title); at >= 0; at = g.let.indexOf(title, at + 1)) {
      const end = at + title.length;
      let i = g.lines.length - 1; while (g.lines[i].at > at) i--;
      let j = i; while (j + 1 < g.lines.length && g.lines[j + 1].at < end) j++;
      const a = g.lines[i], z = g.lines[j], up = g.lines[i - 1], down = g.lines[j + 1];
      const goesOn = (x, y) => !!x && !!y && Math.abs(x.h - y.h) <= Math.max(x.h, y.h) * 0.06 && Math.abs(x.y - y.y) < Math.max(x.h, y.h) * 2.1;
      const rest = z.let.slice(end - z.at), before = a.let.slice(0, at - a.at);
      const byName = s => who.some(w => s.indexOf(w) >= 0 && s.indexOf(w) < 24);
      const starts = /^\d{0,3}$/.test(before) && (!goesOn(up, a) || /[.\d]$/.test(up.text) || up.let.length < 4 || byName(up.let));
      const ends = (rest.length <= 2 || byName(rest)) && (rest.length > 2 || !goesOn(z, down) || byName(down.let) || /[*\u2217\u2020\u00b9\u2070]\s*$/.test(z.text));
      const top = a.top || a.big;
      best = Math.max(best, top ? (starts && ends ? 2 : 1) : 0);
      if (best === 2) return 2;
    }
  }
  if (p.metaTitle === title && best >= 0) return 2;
  return best;
}
// The references, ready to compare: letters only.
function pmRefs(entries) {
  return entries.map((e, i) => {
    const title = pmLet(e.title), main = pmLet(String(e.title || '').split(/[:?.!]\s/)[0]);
    return { i, e, title, main: main.length >= 16 && main.length < title.length ? main : '', who: (e.who || []).slice(0, 3).map(pmLet).filter(w => w.length > 1), year: +((/\d{4}/.exec(e.year || '') || [0])[0]), doi: pmDoi(e.doi), venue: pmLet(e.venue) };
  });
}
// How one PDF fits one reference: a score, whether it's sure, and why.
function pmFit(p, r) {
  const doi = !!r.doi && (p.own.has(r.doi) || p.dois.has(r.doi));
  const place = r.title.length > 3 && p.front.indexOf(r.title) >= 0 ? pmPlace(p, r.title, r.who) : -1;
  const whole = place === 2, head = whole || (place === 1 && r.title.length > 15);
  const main = !head && !!r.main && p.front.indexOf(r.main) >= 0 && pmPlace(p, r.main, r.who) === 2;
  // (Only mentioned in the text, as a work it cites is: not taken as a fit.)
  const inText = !head && r.title.length >= 16 && p.front.indexOf(r.title) >= 0;
  const named = r.title.length >= 10 && p.name.indexOf(r.title.slice(0, 40)) >= 0;
  if (!doi && !head && !main && !named) {
    // (A scan, or no title found: its name's author and year will do to suggest.)
    const w = r.who[0];
    if (w && w.length > 2 && r.year && p.name.indexOf(w) >= 0 && p.name.indexOf(String(r.year)) >= 0) return { score: 1.5, sure: false, why: 'name' };
    return null;
  }
  const who = r.who.some(w => p.front.indexOf(w) >= 0), whoName = r.who.some(w => w.length > 2 && p.name.indexOf(w) >= 0);
  const near = r.year && [...p.years].some(y => Math.abs(y - r.year) <= 1), same = r.year && p.all.has(r.year);
  const other = r.year && p.years.size && !near && !same ? Math.max(...p.years) : 0;
  const venue = r.venue.length > 5 && p.front.indexOf(r.venue) >= 0;
  const score = (doi ? 6 : 0) + (whole ? 1.5 : 0) + (head ? 4 + Math.min(1.5, r.title.length / 60) : main ? 2.5 : inText ? 1.5 : 0) + (named ? 1.5 : 0) + (who ? 2 : 0) + (whoName ? 0.5 : 0) + (near ? 1 : same ? 0.6 : 0) + (venue ? 1 : 0) - (other ? 1 : 0);
  let sure = false, why = '';
  // (A chapter has its book's title on it too; a short title can be anywhere.)
  const book = /^(?:book|proceedings|collection)$/i.test(r.e.type || '') && p.pages && p.pages < 80, short = r.title.length < 16 && !doi && !(venue && (near || same));
  if (p.about && !(PM_ABOUT.test(r.e.title || ''))) why = 'about';
  else if (doi && !book && (whole || (p.own.has(r.doi) && (head || main || inText || (who && (near || same)))) || (p.dois.size === 1 && head && who))) sure = true;
  else if (doi) why = 'doi';
  else if (book) why = 'book';
  else if (short) why = 'short';
  else if (other) why = 'year';
  else if (whole && who && r.title.length >= 8) sure = true;
  else if (whole && r.title.length >= 28 && (near || same) && venue) sure = true;
  else if (main && who && (near || same) && r.main.length >= 20) sure = true;
  else if (p.scan && named && whoName && r.year && p.name.indexOf(String(r.year)) >= 0) sure = true;
  else why = p.scan ? 'scan' : head && !who ? 'who' : 'part';
  return { score, sure, why: sure ? (doi ? 'doi' : p.scan ? 'name' : who ? 'who' : 'year') : why, other };
}
// Which reference a PDF is: {sure, why, list: [{r, score}], best first}.
function pmMatch(p, refs) {
  let out = [];
  for (const r of refs) { const f = pmFit(p, r); if (f) out.push(Object.assign(f, { r })); }
  if (!out.length) return { sure: false, why: 'none', list: [] };
  // (A title inside another's, "Vision" in "Vision and touch": the longer one.)
  out = out.filter(a => !out.some(b => b !== a && b.r.title.length > a.r.title.length && b.r.title.indexOf(a.r.title) >= 0 && b.score > a.score));
  out.sort((a, b) => b.score - a.score);
  const top = out[0], close = out.filter(x => x !== top && top.score - x.score < 1);
  const list = [top].concat(close).slice(0, 4);
  // (Another only mentioned in it doesn't put a sure one in doubt.)
  const rival = close.some(x => x.sure || x.r.title === top.r.title || x.r.title.length >= top.r.title.length);
  if (close.length && !(top.sure && !rival)) return { sure: false, why: top.r.title && close.some(x => x.r.title === top.r.title) ? 'twins' : top.score <= 1.5 ? top.why : 'several', list, other: top.other };
  return { sure: top.sure, why: top.why, list, other: top.other };
}

/* ------------------------------------------------------------ a library from a .bib and loose PDFs */
// Settings > Add an existing library > Another app (and at the first
// setup): a .bib, and a folder of PDFs it doesn't link (Mendeley's or
// EndNote's, say). Each PDF's first pages are read here, on the device, and
// matched to a reference; what isn't sure is asked about; then a new
// library is made (importLibrary in pages/edits.js).
const PM = { bib: null, pdfs: [], run: 0, st: null, tab: 'check', undo: null };
// (Makes it, with Settings showing how it's going: set in start.js.)
let pmImport = null, pmBack = null;
const pmN = (n, one, many) => n.toLocaleString() + ' ' + (n === 1 ? one : many || one + 's');
const PM_SURE = { doi: 'DOI', who: 'Title and author', year: 'Title and year', name: 'File name', link: 'Linked in the .bib', you: 'Your choice' };
function pmWhy(x) {
  const r = x.list && x.list[0] && x.list[0].r, y = x.other;
  switch (x.why) {
    case 'year': return 'The PDF gives ' + y + (r && r.year ? ', not ' + r.year : '') + ': perhaps another version';
    case 'twins': return pmN(x.list.length, 'reference') + ' with this title';
    case 'several': return 'More than one reference fits';
    case 'scan': return 'A scan with no text, so only its file\u2019s name could be used';
    case 'name': return 'Only its file\u2019s name fits';
    case 'about': return 'Perhaps about this work, not the work itself';
    case 'book': return 'Short for a book: perhaps a chapter of it';
    case 'short': return 'Such a short title could be a coincidence';
    case 'who': return 'The title fits, but its authors weren\u2019t found';
    case 'doi': return 'It has this one\u2019s DOI, but not its title';
    case 'taken': return 'This reference already has a PDF';
    case 'change': return 'Choose its reference';
    case 'bad': return 'This PDF couldn\u2019t be read';
    case 'left': return 'You said none of these';
    case 'found': return 'Its DOI is this reference\u2019s';
    default: return x.list && x.list.length ? 'Only part of the title fits' : x.p && x.p.scan ? 'A scan with no text' : x.p && x.p.doi ? 'Not in the .bib. It has a DOI, to look it up by' : 'Not in the .bib';
  }
}
// One PDF, opened and read.
async function pmOpen(file, name) {
  const lib = await loadPdfJs(), task = openPdf(lib, { data: new Uint8Array(await file.arrayBuffer()) });
  try {
    return await absWithin((async () => {
      const doc = await task.promise, pages = [];
      for (let n = 1; n <= Math.min(2, doc.numPages); n++) pages.push({ items: (await (await doc.getPage(n)).getTextContent()).items });
      let m = null;
      try { m = await doc.getMetadata(); } catch (err) { m = null; }
      const info = (m && m.info) || {}, xmp = m && m.metadata && m.metadata.getAll ? m.metadata.getAll() : {};
      const dois = [...Object.values(xmp), info.Subject, info.Keywords, info.doi].flat().filter(v => typeof v === 'string').join(' ').match(/\b10\.\d{4,9}\/[^\s"<>]+/g) || [];
      return pmRead(pages, { title: info.Title || [].concat(xmp['dc:title'] || [])[0] || '', author: info.Author || '', dois, pages: doc.numPages }, name);
    })(), 30000);
  } finally { try { await task.destroy(); } catch (err) { /* closed */ } }
}
// Its first page, as a picture w pixels wide (for a row, or larger).
async function pmPicture(file, w) {
  const lib = await loadPdfJs(), task = openPdf(lib, { data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const page = await (await task.promise).getPage(1), k = Math.min(2, window.devicePixelRatio || 1);
    const vp = page.getViewport({ scale: w * k / page.getViewport({ scale: 1 }).width });
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise;
    const url = c.toDataURL('image/jpeg', 0.8);
    c.width = c.height = 0;
    return url;
  } finally { try { await task.destroy(); } catch (err) { /* closed */ } }
}
// Files that are the same, byte for byte: all but one of each (the one
// with the shortest name: "x.pdf", not "x (1).pdf").
async function pmCopies(items) {
  const by = new Map(), seen = new Set();
  items.forEach(x => { const l = by.get(x.file.size) || []; l.push(x); by.set(x.file.size, l); });
  for (const l of by.values()) {
    if (l.length < 2) continue;
    for (const x of l.sort((a, b) => a.name.length - b.name.length)) {
      let h;
      try { h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await x.file.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join(''); } catch (err) { continue; }
      if (seen.has(h)) x.at = 'copy'; else seen.add(h);
    }
  }
}
// The .bib and the PDFs chosen (either from the folder's own files).
async function pmTakeBib(f) {
  // (On an iPad any file can be chosen: a PDF's bytes can look like entries.)
  if (!/\.(?:bib|bibtex|txt)$/i.test(f.name)) throw new Error(f.name + ' isn\u2019t a .bib file.');
  const text = (await f.text()).replace(/^\uFEFF/, '');
  const plan = await callServer('importPlan', text);
  if (!plan.entries.length) throw new Error(f.name + ' has no publications in it.');
  PM.bib = { name: f.name, text, entries: plan.entries, refs: pmRefs(plan.entries) };
  PM.st = null;
}
function pmTakePdfs(list) {
  const path = f => f.webkitRelativePath || f.name;
  PM.pdfs = Array.from(list || []).filter(f => /\.pdf$/i.test(f.name) && !/(^|\/)\./.test(path(f))).map(f => ({ file: f, path: path(f) }));
  PM.st = null;
}
const pmReset = () => { PM.run++; PM.bib = null; PM.pdfs = []; PM.st = null; PM.undo = null; };
// PDFs the .bib links itself (its file fields: the end of a path, or a
// name only one of them has).
function pmLinked() {
  const norm = p => String(p || '').replace(/\\/g, '/').normalize('NFC'), byName = new Map(), out = new Map();
  PM.pdfs.forEach(x => { const n = norm(x.path).split('/').pop(); byName.set(n, (byName.get(n) || []).concat(x)); });
  PM.bib.refs.forEach(r => (r.e.paths || []).forEach(p => {
    const l = byName.get(norm(p).split('/').pop()) || [], x = l.length === 1 ? l[0] : l.find(y => { const a = norm(y.path).split('/').slice(1).join('/'); return a.indexOf('/') > 0 && norm(p).endsWith('/' + a); });
    if (x && !out.has(x)) out.set(x, r);
  }));
  return out;
}

// The window: reading, then checking.
async function pmStart() {
  if (sheet) return;
  const mine = ++PM.run;
  // (Closed and opened again with the same files: as it was left.)
  if (PM.st) { pmShow(); return; }
  const linked = pmLinked(), items = PM.pdfs.map(x => ({ file: x.file, name: x.file.name, path: x.path, at: '', to: '', list: [], why: '' }));
  showSheet(`<div class="sheet-head"><button type="button" class="tb-btn sheet-x" data-sheet-cancel aria-label="Cancel" title="Cancel">${ICON.x}</button><h2>Matching PDFs</h2></div>` +
    '<div class="pm pm-reading"><div class="keep-meter" aria-hidden="true"><i id="pmBar"></i></div><p class="hint" id="pmCount" role="status">Reading first pages\u2026</p></div>', 'Create library');
  $('#sheet').classList.add('head-mode');
  $('#setup').hidden = true;
  const s = sheet = { mode: 'pdfmatch', setupBack: true, reading: true };
  let done = 0, last = 0;
  const said = () => {
    if (Date.now() - last < 120 && done < items.length) return;
    last = Date.now();
    if (sheet !== s) return;
    $('#pmBar').style.width = (items.length ? done / items.length * 100 : 100) + '%';
    $('#pmCount').textContent = 'Reading first pages: ' + done.toLocaleString() + ' of ' + items.length.toLocaleString() + '. ' + pmN(items.filter(x => x.at === 'ok').length, 'match', 'matches') + ' so far.';
  };
  const queue = items.slice();
  await pmCopies(items);
  await Promise.all([0, 1, 2].map(async () => {
    while (queue.length) {
      if (sheet !== s || PM.run !== mine) return;
      const x = queue.shift(), r = linked.get(PM.pdfs[items.indexOf(x)]);
      if (x.at !== 'copy') {
        let bad = false;
        // (One the .bib links needn't be read.)
        if (r) Object.assign(x, { at: 'ok', to: r.e.key, why: 'link', score: 99, list: [{ r }] });
        else {
          try { x.p = await pmOpen(x.file, x.name); } catch (err) { bad = true; x.p = pmRead([], {}, x.name); }
          const m = pmMatch(x.p, PM.bib.refs);
          Object.assign(x, { list: m.list, why: m.why, other: m.other, score: m.list.length ? m.list[0].score : 0 });
          x.at = m.sure ? 'ok' : m.list.length ? 'check' : 'none';
          if (m.sure) x.to = m.list[0].r.e.key;
          if (bad && !m.list.length) x.why = 'bad';
        }
      }
      done++;
      said();
    }
  }));
  if (sheet !== s || PM.run !== mine) return;
  // (Two for one reference: the better fit has it, the other's asked about.)
  const has = new Set();
  items.filter(x => x.at === 'ok').sort((a, b) => b.score - a.score).forEach(x => { if (has.has(x.to)) Object.assign(x, { at: 'check', to: '', why: 'taken' }); else has.add(x.to); });
  PM.st = { items };
  PM.tab = pmOf('check').length ? 'check' : pmOf('none').length ? 'none' : 'ok';
  pmShow();
}
const pmOf = at => PM.st.items.filter(x => (at === 'ok' ? x.at === 'ok' || x.at === 'add' : x.at === at));
function pmShow() {
  showSheet(sheetHead('Check the matches', 'Create library') + '<div class="pm" id="pmBody"></div>', 'Create library');
  $('#sheet').classList.add('head-mode');
  $('#setup').hidden = true;
  sheet = { mode: 'pdfmatch', setupBack: true };
  pmDraw();
}
const pmRefHtml = (r, use) => `<span><b>${esc(r.e.title || r.e.key)}</b><small>${esc([(r.e.who || []).slice(0, 3).join(', ') + ((r.e.who || []).length > 3 ? ' and others' : ''), r.year || r.e.year, r.e.venue].filter(Boolean).join(' \u00b7 '))}</small></span><span class="pm-use">${use}</span>`;
const pmRow = x => {
  const i = PM.st.items.indexOf(x), taken = new Set(pmOf('ok').map(y => y.to));
  const cand = r => `<button type="button" class="pm-cand" data-pm-to="${PM.bib.refs.indexOf(r)}">${pmRefHtml(r, taken.has(r.e.key) ? 'Attach too' : 'Match')}</button>`;
  return `<div class="pm-row" data-pm="${i}"><button type="button" class="pm-page" data-pm-big aria-label="First page of ${esc(x.name)}, larger">${x.pic ? `<img src="${x.pic}" alt="">` : ''}</button><div class="pm-side"><div class="pm-file">${esc(x.name)}</div>` +
    `<div class="pm-title">${esc((x.p && x.p.title) || 'No title could be read')}</div><div class="pm-why">${esc(pmWhy(x))}</div>` +
    (x.at === 'check' ? x.list.map(m => cand(m.r)).join('') : '') +
    (x.find ? `<input type="search" class="pm-find" placeholder="Title, author or year" aria-label="Find its reference" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="pm-found"></div>` : '') +
    `<div class="pm-acts">${x.at === 'none' ? `<button type="button" class="btn" data-pm-add>Add as a new work</button>` : ''}` +
    (x.find ? '' : `<button type="button" class="${x.at === 'none' ? 'btn' : 'linkish'}" data-pm-other>${x.at === 'none' ? 'Choose a reference\u2026' : 'Another reference\u2026'}</button>`) +
    `${x.at === 'check' ? '<button type="button" class="linkish" data-pm-no>None of these</button>' : ''}</div></div></div>`;
};
const PM_MANY = 100;
function pmDraw() {
  if (!sheet || sheet.mode !== 'pdfmatch' || !$('#pmBody')) return;
  const n = { check: pmOf('check').length, none: pmOf('none').length, ok: pmOf('ok').length };
  const tab = (k, w) => `<button type="button" role="radio" data-pm-tab="${k}" aria-checked="${PM.tab === k}">${w} <span class="pm-n">${n[k].toLocaleString()}</span></button>`;
  const list = pmOf(PM.tab), many = list.slice(0, sheet.many || PM_MANY);
  let h = `<div class="seg pm-tabs" role="radiogroup" aria-label="PDFs">${tab('check', 'To check')}${tab('none', 'No match')}${tab('ok', 'Matched')}</div>`;
  if (PM.tab === 'ok') {
    const byKey = new Map(PM.bib.refs.map(r => [r.e.key, r]));
    h += many.map(x => `<div class="pm-line" data-pm="${PM.st.items.indexOf(x)}"><span><b>${esc(x.at === 'add' ? x.add.fields.title || x.name : (byKey.get(x.to) || { e: {} }).e.title || x.to)}</b><small>${esc(x.name)}</small></span><em>${x.at === 'add' ? 'New work' : PM_SURE[x.why] || ''}</em><button type="button" class="linkish" data-pm-change aria-label="Change the match for ${esc(x.name)}">Change\u2026</button></div>`).join('');
  } else h += many.map(pmRow).join('');
  if (list.length > many.length) h += `<button type="button" class="btn pm-more" data-pm-more>Show ${pmN(Math.min(PM_MANY, list.length - many.length), 'more', 'more')}</button>`;
  if (!list.length) h += `<p class="pm-none">${PM.tab === 'check' ? 'Nothing to check.' : PM.tab === 'none' ? 'Every PDF has a match.' : 'No matches yet.'}</p>`;
  if (PM.tab !== 'ok' && list.length) h += '<p class="hint">Any you leave here aren\u2019t copied into the library. They stay in your own folder.</p>';
  $('#pmBody').innerHTML = h;
  pmPics();
}
// Pages drawn as they come into view, one at a time.
let pmSeen = null;
function pmPics(items, body) {
  items = items || PM.st.items; body = body || $('#pmBody');
  if (pmSeen) pmSeen.disconnect();
  const want = [];
  let on = false;
  const next = async () => {
    if (on) return;
    on = true;
    while (want.length) {
      const el = want.shift(), x = el.isConnected && items[+el.closest('[data-pm]').dataset.pm];
      if (!x || x.pic || x.noPic) continue;
      try { x.pic = await absWithin(pmPicture(x.file, 92), 20000); } catch (err) { x.noPic = true; continue; }
      if (el.isConnected) el.innerHTML = `<img src="${x.pic}" alt="">`;
    }
    on = false;
  };
  pmSeen = new IntersectionObserver(l => { l.forEach(e => { if (e.isIntersecting) { pmSeen.unobserve(e.target); want.push(e.target); } }); next(); }, { root: $('#sheet'), rootMargin: '300px' });
  body.querySelectorAll('.pm-page:empty').forEach(el => pmSeen.observe(el));
}
// A choice made: said, with Undo, and the next row's first button focused.
function pmSet(x, change, said) {
  const was = { at: x.at, to: x.to, why: x.why, add: x.add, find: x.find, list: x.list };
  const row = $('#pmBody').querySelector(`[data-pm="${PM.st.items.indexOf(x)}"]`), after = row && row.nextElementSibling && row.nextElementSibling.dataset.pm;
  Object.assign(x, { find: false }, change);
  pmDraw();
  const to = after != null && $('#pmBody').querySelector(`[data-pm="${after}"] :is(.pm-cand, .btn, .linkish)`);
  (to || $('#pmBody').querySelector('.pm-tabs [aria-checked="true"]')).focus({ preventScroll: true });
  toast(said, 8000, { label: 'Undo', run: () => { Object.assign(x, was); if (PM.tab === 'ok') PM.tab = was.at === 'add' ? 'ok' : was.at; pmDraw(); toast('Undone'); } });
}
function pmFind(x, q, box) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const hits = !words.length ? [] : PM.bib.refs.filter(r => { r.hay = r.hay || norm([r.e.title, (r.e.who || []).join(' '), r.e.year, r.e.key].join(' ')); return words.every(w => r.hay.indexOf(w) >= 0); }).slice(0, 8);
  const taken = new Set(pmOf('ok').map(y => y.to));
  box.innerHTML = hits.map(r => `<button type="button" class="pm-cand" data-pm-to="${PM.bib.refs.indexOf(r)}">${pmRefHtml(r, taken.has(r.e.key) ? 'Attach too' : 'Match')}</button>`).join('') || (words.length ? '<p class="hint">No reference has those words.</p>' : '');
}
// Not in the .bib: looked up by its DOI, or else with the title read.
async function pmAdd(x, b) {
  const p = x.p || {};
  let type = 'misc', fields = { title: String(p.title || x.name.replace(/\.pdf$/i, '')).replace(/[{}\\]/g, '') };
  if (p.doi) {
    b.classList.add('busy'); b.disabled = true; b.textContent = 'Looking it up\u2026';
    try {
      const r = await callServer('lookupDoi', p.doi), doi = pmDoi(r.fields.doi || p.doi), same = PM.bib.refs.find(y => y.doi === doi);
      if (!PM.st || PM.st.items.indexOf(x) < 0) return;
      if (same) { Object.assign(x, { at: 'check', why: 'found', list: [{ r: same }] }); PM.tab = 'check'; pmDraw(); return; }
      type = r.type; fields = Object.assign({}, r.fields);
    } catch (err) {
      if ($('#pmBody')) pmDraw();
      toast('Couldn\u2019t look it up: ' + errText(err), 0, { label: 'Add with its title', run: () => { if (PM.st) pmSet(x, { at: 'add', add: { type, fields } }, 'Will be added as a new work'); } }, false, 'problem');
      return;
    }
  }
  if (sheet && sheet.mode === 'pdfmatch') pmSet(x, { at: 'add', add: { type, fields } }, 'Will be added as a new work');
}
async function pmBig(x) {
  const o = document.createElement('div');
  o.className = 'ch-big'; o.id = 'pmBig';
  o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'First page');
  o.innerHTML = `<div class="ch-big-box"><div class="ch-big-head"><b>First page</b><span>${esc(x.name)}</span><button type="button" class="tb-btn" aria-label="Close" title="Close (Esc)">${ICON.x}</button></div><div class="ch-big-page"></div></div>`;
  const from = document.activeElement;
  o.shut = () => { o.remove(); if (from && from.isConnected) from.focus({ preventScroll: true }); };
  o.addEventListener('click', ev => { if (ev.target === o || ev.target.closest('.tb-btn')) o.shut(); });
  document.body.append(o);
  o.querySelector('.tb-btn').focus();
  const w = Math.min(820, innerWidth - 40, Math.round((innerHeight - 120) * 0.72));
  try { const src = await pmPicture(x.file, w); o.querySelector('.ch-big-page').innerHTML = `<img src="${src}" alt="Its first page" style="display:block;width:${w}px">`; }
  catch (err) { o.querySelector('.ch-big-page').innerHTML = '<p class="hint" style="padding:24px">This PDF couldn\u2019t be read.</p>'; }
}
// The library made: its entries, what's matched, and works to add.
function pmCreate() {
  if (!PM.st || !pmImport) return;
  const links = [], adds = [], keys = new Set(PM.bib.entries.map(e => e.key.toLowerCase()));
  PM.st.items.slice().sort((a, b) => (b.score || 0) - (a.score || 0)).forEach(x => {
    if (x.at === 'ok') links.push({ key: x.to, file: x.file, name: x.name });
    else if (x.at === 'add') {
      const base = makeCiteKey(x.add.fields).replace(/[^\w:.-]+/g, '');
      let key = base, n = 1;
      while (keys.has(key.toLowerCase())) key = base + '-' + (++n);
      keys.add(key.toLowerCase());
      adds.push({ type: x.add.type, key, fields: x.add.fields });
      links.push({ key, file: x.file, name: x.name });
    }
  });
  const left = PM.st.items.filter(x => x.at === 'check' || x.at === 'none').map(x => x.path), copies = PM.st.items.filter(x => x.at === 'copy').length;
  const text = PM.bib.text;
  $('#toast').classList.remove('show');
  closeSheet();
  pmImport({ bibText: text, links, adds }, () => {
    pmReset();
    if (left.length || copies) setTimeout(() => pmLeft(left, copies), 0);
  });
}
// What wasn't copied, once it's made.
function pmLeft(left, copies) {
  if (sheet) return;
  showSheet(sheetHead('PDFs left out', 'Done') + '<div class="pm"><p class="hint">' + (left.length ? esc(pmN(left.length, 'PDF') + ' had no reference chosen. ' + (left.length === 1 ? 'It\u2019s' : 'They\u2019re') + ' still in your own folder.') : '') +
    (copies ? (left.length ? ' ' : '') + esc(pmN(copies, 'exact copy', 'exact copies') + ' of another PDF ' + (copies === 1 ? 'was' : 'were') + ' left out too.') : '') + '</p>' +
    (left.length ? '<ul class="pm-left">' + left.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul><button type="button" class="btn" data-pm-copy>Copy the list</button>' : '') + '</div>', 'Done');
  $('#sheet').classList.add('head-mode');
  sheet = { mode: 'pdfleft', left };
}
if (typeof document !== 'undefined' && $('#sheetBody')) {
  $('#sheetBody').addEventListener('click', ev => {
    if (!sheet) return;
    if (sheet.mode === 'pdfleft') { if (ev.target.closest('[data-pm-copy]')) copy(sheet.left.join('\n'), 'Copied'); return; }
    if (sheet.mode !== 'pdfmatch' || !PM.st) return;
    const on = s => ev.target.closest(s), tab = on('[data-pm-tab]');
    if (tab) { PM.tab = tab.dataset.pmTab; sheet.many = 0; pmDraw(); $('#pmBody').querySelector('[data-pm-tab][aria-checked="true"]').focus({ preventScroll: true }); return; }
    if (on('[data-pm-more]')) { sheet.many = (sheet.many || PM_MANY) + PM_MANY; pmDraw(); return; }
    const row = on('[data-pm]'), x = row && PM.st.items[+row.dataset.pm];
    if (!x) return;
    const to = on('[data-pm-to]');
    if (to) { const r = PM.bib.refs[+to.dataset.pmTo]; pmSet(x, { at: 'ok', to: r.e.key, why: 'you' }, 'Matched'); }
    else if (on('[data-pm-no]')) pmSet(x, { at: 'none', why: 'left', list: [] }, 'Moved to No match');
    else if (on('[data-pm-other]')) { x.find = true; pmDraw(); $('#pmBody').querySelector(`[data-pm="${row.dataset.pm}"] .pm-find`).focus(); }
    else if (on('[data-pm-change]')) {
      const r = PM.bib.refs.find(y => y.e.key === x.to);
      Object.assign(x, { at: x.at === 'add' ? 'none' : 'check', why: x.at === 'add' ? '' : 'change', to: '', add: null, find: true, list: r ? [{ r }] : [] });
      PM.tab = x.at; pmDraw();
      const el = $('#pmBody').querySelector(`[data-pm="${row.dataset.pm}"] .pm-find`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); }
    } else if (on('[data-pm-add]')) pmAdd(x, on('[data-pm-add]'));
    else if (on('[data-pm-big]')) pmBig(x);
  });
  $('#sheetBody').addEventListener('input', ev => { if (sheet && sheet.mode === 'pdfmatch' && ev.target.classList.contains('pm-find')) { const row = ev.target.closest('[data-pm]'); pmFind(PM.st.items[+row.dataset.pm], ev.target.value, row.querySelector('.pm-found')); } });
  // (Return in the box: not the form's Create.)
  $('#sheetBody').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.classList && ev.target.classList.contains('pm-find')) ev.preventDefault(); });
  document.addEventListener('keydown', ev => { const o = ev.key === 'Escape' && $('#pmBig'); if (o) { ev.stopPropagation(); ev.preventDefault(); o.shut(); } }, true);
}

/* ------------------------------------------------------------ several PDFs added to the library */
// + 's menu > Add PDFs (a folder, or several), or several dropped on the
// library: each read here as above and matched to a publication you have
// (attached to it), or looked up online by its DOI or title (a new one, in
// the library or the Inbox), or else asked about. One whose publication
// has a PDF is left out, unless you say. Nothing changes until Add.
// An item's at: ok (to attach: to, a cite key, or twin, a new one here),
// new (add: {type, fields}), check, have (left out: why), out (by you).
const PA = { run: 0, st: null, tab: 'check', to: 'lib', left: false, job: null };
const paWho = f => String(f.author || f.editor || '').split(/\s+and\s+/i).map(tsFamily).filter(Boolean);
const paRef = c => pmRefs([{ key: '', title: String(c.fields.title || '').replace(/[{}\\]/g, ''), who: paWho(c.fields), year: c.fields.year || '', doi: c.fields.doi || '', venue: c.fields.journal || c.fields.booktitle || '', type: c.type }])[0];
const paLib = () => pmRefs(ENTRIES.filter(e => !e.ib).map(e => ({ key: e.k, title: String(e.f.title || '').replace(/[{}]/g, ''), who: ((e.a && e.a.length ? e.a : e.e) || []).map(n => n[0]), year: e.f.year || '', doi: e.f.doi || '', venue: e.venue || '', type: e.t })));
const paHasPdf = k => { const e = BYKEY.get(k); return !!e && ((e.files || []).length > 0 || !!pdfPending(k)); };
const paOf = at => PA.st.items.filter(x => x.at === at);
const paHead = title => `<div class="sheet-head"><button type="button" class="tb-btn sheet-x" data-sheet-cancel aria-label="Cancel" title="Cancel">${ICON.x}</button><h2>${title}</h2></div>`;
function paSheet(html, s) {
  showSheet(html, 'Add');
  $('#sheet').classList.add('head-mode');
  sheet = Object.assign({ mode: 'pdfadd' }, s);
}
function paOpen() {
  if (sheet) return;
  if (PA.job) { paProgress(); return; }
  PA.to = addToInboxHere() ? 'inbox' : 'lib';
  const lib = ENTRIES.filter(e => !e.ib), none = lib.filter(e => !paHasPdf(e.k)).length;
  paSheet(paHead('Add PDFs') + `<div class="pm"><p class="hint">Each PDF is attached to its publication if you have it, or added as a new one if you don\u2019t. ${none ? none.toLocaleString() + ' of your ' + pmN(lib.length, 'publication') + ' ' + (none === 1 ? 'has' : 'have') + ' no PDF.' : ''}</p>` +
    '<div class="pa-pick"><button type="button" class="btn" data-pa-pick="paDirIn">Folder of PDFs\u2026</button><button type="button" class="btn" data-pa-pick="paFilesIn">Choose PDFs\u2026</button></div>' +
    '<input type="file" id="paDirIn" webkitdirectory multiple hidden><input type="file" id="paFilesIn" accept="application/pdf,.pdf" multiple hidden>' +
    '<p class="hint">They\u2019re read on this device; one you don\u2019t have is looked up online by its DOI or title. Nothing changes until you\u2019ve seen what goes where, and your own files stay as they are.</p></div>', { step: 'pick' });
}
// Files dropped, folders among them opened. (Their entries are taken at
// once: the drop's own list is gone a moment later.)
function paDropped(dt) {
  const tops = Array.from(dt.items || []).map(i => (i.kind === 'file' && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
  if (!tops.some(t => t.isDirectory)) return null;
  const out = [], walk = async t => {
    if (out.length > 3000 || /^\./.test(t.name)) return;
    if (t.isFile) { if (/\.pdf$/i.test(t.name)) out.push(await new Promise((ok, no) => t.file(ok, no))); return; }
    const rd = t.createReader();
    for (let l; (l = await new Promise((ok, no) => rd.readEntries(ok, no))).length;) for (const c of l) await walk(c);
  };
  return (async () => { for (const t of tops) await walk(t).catch(() => {}); return out; })();
}
// What a PDF not in the library is, online: by its DOI, or else its title,
// if what's found is printed on it. (maybe: found, but not surely it.)
async function paOnline(p) {
  let maybe = null, failed = false;
  const look = async doi => { const r = await absWithin(callServer('lookupDoi', doi), 20000); return { type: r.type, fields: Object.assign({}, r.fields, { doi: r.fields.doi || doi }) }; };
  const fit = (c, doi) => { const r = paRef(c); if (doi) r.doi = doi; const f = r.title && pmFit(p, r); return !!f && f.sure; };
  for (const doi of [...new Set([...p.own, ...p.dois])].slice(0, 2)) {
    try {
      const c = await look(doi);
      if (fit(c, doi)) return Object.assign(c, { by: 'From its DOI' });
      if (p.own.has(doi) || (p.dois.size === 1 && p.scan)) maybe = maybe || Object.assign(c, { by: 'From its DOI' });
    } catch (err) { failed = failed || !/not found|\b404\b|no .*DOI/i.test(errText(err)); }
  }
  const t = p.title || '';
  if (!p.scan && t.length >= 12 && /\S\s+\S/.test(t)) {
    const { list, failed: no } = await tsFind(t.slice(0, 200));
    if (no.length === TS_SOURCES.length) failed = true;
    for (const c of list.slice(0, 6)) {
      const own = { type: c.type, fields: Object.assign({ title: c.title, author: c.people.join(' and '), year: c.year, doi: c.doi || '' }, c.fields || {}) };
      if (!fit(own)) continue;
      if (c.doi) { try { return Object.assign(await look(c.doi), { by: 'Found by its title' }); } catch (err) { /* as the search has it */ } }
      return Object.assign(own, { by: 'Found by its title' });
    }
  }
  return maybe ? Object.assign(maybe, { maybe: true }) : failed ? { failed: true } : null;
}
// One PDF: read, matched, looked up. (r: the library's references.)
async function paOne(x, refs) {
  let bad = false;
  try { x.p = await pmOpen(x.file, x.name); } catch (err) { bad = true; x.p = pmRead([], {}, x.name); }
  const m = pmMatch(x.p, refs);
  Object.assign(x, { list: m.list.map(l => ({ r: l.r })), why: m.why, other: m.other, score: m.list.length ? m.list[0].score : 0 });
  if (m.sure) { Object.assign(x, { at: paHasPdf(m.list[0].r.e.key) ? 'have' : 'ok', to: m.list[0].r.e.key }); return; }
  x.at = 'check';
  if (bad) { if (!m.list.length) x.why = 'bad'; return; }
  // (Not surely one here: looked up too, which can settle it. One with the
  // same title as one here is asked about, as perhaps another version.)
  const c = await paOnline(x.p);
  if (!m.list.length) { await paFound(x, refs, c); return; }
  if (!c || c.failed || c.maybe) return;
  const t = pmLet(c.fields.title), e = paInLib(c), was = Object.assign({}, x);
  if (e || !m.list.some(l => l.r.title === t || l.r.title.indexOf(t) >= 0 || (l.r.main && t.indexOf(l.r.main) === 0))) await paFound(x, refs, c);
  if (x.at === 'check') Object.assign(x, was);
}
const paInLib = c => { const f = c.fields, e = tsHave({ doi: f.doi || '', title: String(f.title || '').replace(/[{}]/g, ''), year: f.year || '', people: String(f.author || '').split(/\s+and\s+/i) }); return e && !e.ib ? e : null; };
// (What was found online: perhaps a publication you have after all.)
async function paFound(x, refs, c) {
  if (!c || c.failed) { x.why = c ? 'net' : 'nowhere'; return; }
  const f = c.fields, e = paInLib(c);
  if (e) {
    // (The same DOI; or its title and first author, with no other DOI.)
    const r = refs.find(y => y.e.key === e.k), d = pmDoi(f.doi), same = !!r && (r.doi && d ? r.doi === d : !!r.who[0] && r.who[0] === pmLet(paWho(f)[0]) && r.title === pmLet(f.title));
    if (same && !c.maybe) Object.assign(x, { at: paHasPdf(e.k) ? 'have' : 'ok', to: e.k, why: r.doi && d ? 'doi' : 'who', score: 6 });
    else Object.assign(x, { why: 'online', list: r ? [{ r }] : [] });
    return;
  }
  x.add = { type: c.type, fields: f, by: c.by };
  if (c.maybe) x.why = 'maybe'; else x.at = 'new';
}
async function paStart(files) {
  if (PA.job) { toast('Still adding the last PDFs.', 3000); return; }
  const list = Array.from(files || []).filter(f => isPdf(f) && !/(^|\/)\./.test(f.webkitRelativePath || f.name));
  if (!list.length) { toast('There are no PDFs there.', 3000); return; }
  if (sheet && sheet.mode !== 'pdfadd') return;
  const mine = ++PA.run, refs = paLib(), items = list.map(f => ({ file: f, name: f.name, path: f.webkitRelativePath || f.name, at: '', to: '', list: [], why: '' }));
  PA.st = null;
  paSheet(paHead('Reading PDFs') + '<div class="pm pm-reading"><div class="keep-meter" aria-hidden="true"><i id="paBar"></i></div><p class="hint" id="paCount" role="status">Reading first pages\u2026</p></div>', { step: 'read' });
  const s = sheet, gone = () => sheet !== s || PA.run !== mine;
  let done = 0;
  const said = () => {
    if (gone()) return;
    const n = items.filter(x => x.at === 'ok' || x.at === 'have').length;
    $('#paBar').style.width = done / items.length * 100 + '%';
    $('#paCount').textContent = 'Reading first pages: ' + done.toLocaleString() + ' of ' + items.length.toLocaleString() + '. ' + n.toLocaleString() + ' already in your library.';
  };
  await pmCopies(items);
  const queue = items.slice();
  await Promise.all([0, 1, 2].map(async () => {
    while (queue.length && !gone()) {
      const x = queue.shift();
      if (x.at === 'copy') Object.assign(x, { at: 'have', why: 'copy' });
      else try { await paOne(x, refs); } catch (err) { Object.assign(x, { at: 'check', why: 'bad' }); }
      done++;
      said();
    }
  }));
  if (gone()) return;
  // Two of one publication: the better fit has it. Two of one new work: the first.
  const has = new Set(), fresh = new Map();
  items.filter(x => x.at === 'ok').sort((a, b) => b.score - a.score).forEach(x => { if (has.has(x.to)) Object.assign(x, { at: 'have', why: 'twice' }); else has.add(x.to); });
  items.filter(x => x.at === 'new').forEach(x => {
    const f = x.add.fields, k = pmDoi(f.doi) || pmLet(f.title) + '|' + pmLet(paWho(f)[0]);
    if (fresh.has(k)) Object.assign(x, { at: 'have', why: 'twice', twin: fresh.get(k) }); else fresh.set(k, x);
  });
  PA.st = { items, refs };
  PA.left = false;
  PA.tab = paOf('check').length ? 'check' : paOf('new').length ? 'new' : 'ok';
  paShow();
}
function paShow() {
  paSheet(sheetHead('Check the PDFs', 'Add') + '<div class="pm" id="paBody"></div>', { step: 'check' });
  paDraw();
}
const paWhy = x => ({
  nowhere: x.p && x.p.scan ? 'A scan with no text' : 'No publication found, here or online', net: 'Couldn\u2019t be looked up just now', maybe: 'Found by the DOI in it, but its title doesn\u2019t match',
  online: 'Looks like one you have', bad: 'This PDF couldn\u2019t be read', twins: 'More than one publication has this title', several: 'More than one publication fits', change: 'Choose its publication',
  doi: 'It has this one\u2019s DOI, but not its title',
}[x.why] || pmWhy(x));
const paLeftWhy = x => (x.at === 'out' ? 'you left it out' : x.why === 'copy' ? 'the same file as another here' : x.why === 'twice' ? 'another PDF here is of the same work'
  : x.same === true ? 'the same file as the one it has' : x.same === false ? 'not the same file as the one it has' : 'it has a PDF already');
const paTitle = x => { const y = x.twin || x, e = BYKEY.get(x.to); return x.at !== 'new' && e ? e.f.title || e.k : (y.add && String(y.add.fields.title || '').replace(/[{}]/g, '')) || (x.p && x.p.title) || x.name; };
const paMeta = f => [paWho(f).slice(0, 3).join(', ') + (paWho(f).length > 3 ? ' and others' : ''), f.year, String(f.journal || f.booktitle || f.publisher || '').replace(/[{}]/g, '')].filter(Boolean).join(' \u00b7 ');
const paCand = (r, i) => `<button type="button" class="pm-cand" data-pa-to="${i}">${pmRefHtml(r, paHasPdf(r.e.key) || paOf('ok').some(y => y.to === r.e.key) ? 'Attach too' : 'Attach')}</button>`;
function paRow(x) {
  const isNew = x.at === 'new', f = x.add && x.add.fields;
  return `<div class="pm-row" data-pm="${PA.st.items.indexOf(x)}"><button type="button" class="pm-page" data-pa-big aria-label="First page of ${esc(x.name)}, larger">${x.pic ? `<img src="${x.pic}" alt="">` : ''}</button><div class="pm-side"><div class="pm-file">${esc(x.name)}</div>` +
    `<div class="pm-title">${esc(isNew ? paTitle(x) : (x.p && x.p.title) || 'No title could be read')}</div>` + (isNew && paMeta(f) ? `<div class="pm-file pa-meta">${esc(paMeta(f))}</div>` : '') +
    `<div class="pm-why">${esc(isNew ? x.add.by || 'You chose to add it' : paWhy(x))}</div>` +
    (isNew ? '' : x.list.map(m => paCand(m.r, PA.st.refs.indexOf(m.r))).join('') +
      (x.why === 'maybe' && f ? `<button type="button" class="pm-cand" data-pa-new><span><b>${esc(String(f.title || '').replace(/[{}]/g, ''))}</b><small>${esc(paMeta(f))}</small></span><span class="pm-use">Add</span></button>` : '')) +
    (x.find ? '<input type="search" class="pm-find" placeholder="Title, author or year" aria-label="Find its publication" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="pm-found"></div>' : '') +
    '<div class="pm-acts">' + (isNew ? '' : x.list.length ? '<button type="button" class="linkish" data-pa-look>It\u2019s a new work</button>'
      : `<button type="button" class="btn" data-pa-name>Add by its ${x.p && x.p.title ? 'title' : 'file name'}</button>`) +
    (x.find ? '' : `<button type="button" class="linkish" data-pa-find>${isNew ? 'It\u2019s one I have\u2026' : x.list.length ? 'Another publication\u2026' : 'Choose a publication\u2026'}</button>`) +
    '<button type="button" class="linkish" data-pa-out>Leave out</button></div></div></div>';
}
function paDraw() {
  if (!sheet || sheet.mode !== 'pdfadd' || sheet.step !== 'check' || !$('#paBody')) return;
  const n = { check: paOf('check').length, new: paOf('new').length, ok: paOf('ok').length }, left = paOf('have').concat(paOf('out')), all = n.new + n.ok;
  const tab = (k, w) => `<button type="button" role="radio" data-pa-tab="${k}" aria-checked="${PA.tab === k}">${w} <span class="pm-n">${n[k].toLocaleString()}</span></button>`;
  const list = paOf(PA.tab), many = list.slice(0, sheet.many || PM_MANY);
  let h = `<div class="seg pm-tabs" role="radiogroup" aria-label="PDFs">${tab('check', 'To check')}${tab('new', 'New')}${tab('ok', 'Attach')}</div>`;
  if (PA.tab === 'new' && list.length) h += `<div class="pa-to"><span>Add ${list.length === 1 ? 'it' : 'them'} to</span><span class="seg" role="radiogroup" aria-label="Where to add them"><button type="button" role="radio" data-pa-where="lib" aria-checked="${PA.to === 'lib'}">Library</button><button type="button" role="radio" data-pa-where="inbox" aria-checked="${PA.to === 'inbox'}">Inbox</button></span></div>`;
  h += PA.tab === 'ok' ? many.map(x => `<div class="pm-line" data-pm="${PA.st.items.indexOf(x)}"><span><b>${esc(paTitle(x))}</b><small>${esc(x.name)}</small></span><em>${PM_SURE[x.why] || ''}</em><button type="button" class="linkish" data-pa-change aria-label="Change the publication for ${esc(x.name)}">Change\u2026</button></div>`).join('') : many.map(paRow).join('');
  if (list.length > many.length) h += `<button type="button" class="btn pm-more" data-pa-more>Show ${pmN(Math.min(PM_MANY, list.length - many.length), 'more', 'more')}</button>`;
  if (!list.length) h += `<p class="pm-none">${PA.tab === 'check' ? 'Nothing to check.' : PA.tab === 'new' ? 'No new publications.' : 'Nothing to attach.'}</p>`;
  if (PA.tab === 'check' && list.length) h += '<p class="hint">Any you leave here aren\u2019t added. They stay in your own folder.</p>';
  if (left.length) {
    h += `<div class="pa-left"><span>${pmN(left.length, 'PDF')} left out${paOf('have').length === left.length && left.every(x => !/copy|twice/.test(x.why)) ? (left.length === 1 ? ': its publication already has one' : ': their publications already have one') : ''}</span><button type="button" class="linkish" data-pa-left aria-expanded="${PA.left}">${PA.left ? 'Hide' : 'Show'}</button></div>`;
    if (PA.left) h += left.map(x => `<div class="pm-line" data-pm="${PA.st.items.indexOf(x)}"><span><b>${esc(paTitle(x))}</b><small>${esc(x.name)} \u00b7 ${paLeftWhy(x)}</small></span>${x.at === 'out' ? '<button type="button" class="linkish" data-pa-back>Put back</button>' : x.why === 'copy' || x.same === true ? '' : '<button type="button" class="linkish" data-pa-too>Attach too</button>'}</div>`).join('');
  }
  $('#paBody').innerHTML = h;
  [$('#sheetSave'), $('#sheetBody').querySelector('.sheet-go')].forEach(b => { b.textContent = all ? 'Add ' + pmN(all, 'PDF') : 'Add'; b.disabled = !all; });
  pmPics(PA.st.items, $('#paBody'));
}
// Those left out, seen: whether each is the very file its publication has
// (told by Google Drive's own sums, if it gives them).
async function paSame() {
  const st = PA.st, ask = paOf('have').filter(x => x.to && x.same === undefined && x.why !== 'twice');
  const ids = [...new Set(ask.flatMap(x => ((BYKEY.get(x.to) || {}).files || []).map(f => f.id).filter(Boolean)))];
  if (!ids.length) return;
  let sums;
  try { sums = await callServer('fileSums', ids); } catch (err) { return; }
  for (const x of ask) {
    const known = ((BYKEY.get(x.to) || {}).files || []).map(f => sums[f.id]);
    if (!known.length || known.some(s => !s || !s.sha256)) continue;
    x.same = false;
    if (known.some(s => +s.size === x.file.size)) {
      try {
        const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await x.file.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('');
        x.same = known.some(s => s.sha256 === h);
      } catch (err) { x.same = undefined; }
    }
  }
  if (PA.st === st && PA.left) paDraw();
}
function paSet(x, change, said) {
  const keep = ['at', 'to', 'why', 'add', 'find', 'list', 'twin'], was = {}, tab = PA.tab;
  keep.forEach(k => { was[k] = x[k]; });
  const row = $('#paBody').querySelector(`[data-pm="${PA.st.items.indexOf(x)}"]`), after = row && row.nextElementSibling && row.nextElementSibling.dataset.pm;
  Object.assign(x, { find: false }, change);
  paDraw();
  const to = after != null && $('#paBody').querySelector(`[data-pm="${after}"] :is(.pm-cand, .btn, .linkish)`);
  (to || $('#paBody').querySelector('.pm-tabs [aria-checked="true"]')).focus({ preventScroll: true });
  toast(said, 8000, { label: 'Undo', run: () => { Object.assign(x, was); PA.tab = tab; paDraw(); toast('Undone'); } });
}
const paBare = x => ({ type: 'misc', fields: { title: String((x.p && x.p.title) || x.name.replace(/\.pdf$/i, '')).replace(/[{}\\]/g, '') } });
// Said to be new, though one like it is here: looked up, or else by its title.
async function paLook(x, b) {
  const st = PA.st;
  b.disabled = true; b.textContent = 'Looking it up\u2026';
  let c = null;
  try { c = await paOnline(x.p); } catch (err) { /* by its title */ }
  if (PA.st !== st || x.at !== 'check') return;
  paSet(x, { at: 'new', add: c && !c.failed && !c.maybe ? { type: c.type, fields: c.fields, by: c.by } : paBare(x) }, 'Will be added as a new publication');
}

/* ---- added */
// Attached first (each kept on this device and sent in the background, as
// any PDF is), then the new ones. The window can be closed meanwhile.
async function paGo() {
  const st = PA.st;
  if (!st || PA.job || !paOf('ok').length && !paOf('new').length) return;
  const ok = paOf('ok').sort((a, b) => (b.score || 0) - (a.score || 0)), fresh = paOf('new'), inbox = PA.to === 'inbox';
  const out = st.items.filter(x => /^(?:check|have|out)$/.test(x.at));
  const job = PA.job = { id: 'pa' + Date.now().toString(36), total: ok.length + fresh.length, sent: 0, done: 0, failed: [], out, all: false };
  PA.st = null;
  $('#toast').classList.remove('show');
  paProgress();
  const attach = async (x, key) => {
    const e = BYKEY.get(key);
    if (!e || e.ib) throw new Error('Its publication isn\u2019t in your library now.');
    await pdfSend(e, x.file, { quiet: true, batch: job.id });
  };
  const each = async (l, fn) => { for (const x of l) { try { await fn(x); } catch (err) { job.failed.push(x); } job.sent++; } };
  await each(ok.filter(x => !x.twin), x => attach(x, x.to));
  await each(fresh, async x => {
    const vals = {};
    Object.entries(x.add.fields).forEach(([n, v]) => { if (v) vals[n] = String(v); });
    if (inbox) { x.key = await paInbox(x, vals); return; }
    const e = await addAtOnce({ type: x.add.type, vals, groups: [], pdf: x.file, toRead: false, quiet: true, batch: job.id }, '\u201c' + shortTitle(vals.title) + '\u201d');
    if (!e) throw new Error('not added');
    x.key = e.k;
  });
  await each(ok.filter(x => x.twin), x => { if (inbox || !x.twin.key) throw new Error('its publication wasn\u2019t added'); return attach(x, x.twin.key); });
  job.all = true;
}
// (Into the Inbox: its PDF first asked of one that's there already.)
async function paInbox(x, vals) {
  const people = vals.author ? parseNamesLite(vals.author).map(([f, g]) => (g ? f + ', ' + g : f)) : [];
  const c = { title: vals.title, people, year: vals.year || '', venue: vals.journal || vals.booktitle || vals.publisher || '', doi: vals.doi || '', type: x.add.type, abs: vals.abstract || '', url: vals.url || '', fields: vals };
  const was = ibHas(c);
  if (was && was.pdf) throw new Error('It has a PDF in your Inbox.');
  const it = was || ibItem(c);
  if (!was) ibPut(it);
  if (!(await ibAttach(it, x.file, true))) throw new Error('not uploaded');
  return it.id;
}
const paState = () => {
  const job = PA.job, mine = PDFUP.jobs.filter(j => j.batch === job.id), stuck = mine.filter(j => j.stuck).length;
  return { stuck, done: Math.max(0, job.sent - job.failed.length - mine.length), over: job.all && mine.length === stuck };
};
function paProgress() {
  const job = PA.job;
  paSheet('<div class="sheet-head"><h2 id="paTtl">Adding PDFs</h2><button type="submit" class="btn primary sheet-go">Done</button></div><div class="pm"><div class="keep-meter" aria-hidden="true"><i id="paBar"></i></div><p class="hint" id="paCount" role="status"></p>' +
    '<p class="hint" id="paKeep">You can press Done and carry on. Keep Linden open until they\u2019re all in.</p><div id="paAfter"></div></div>', { step: 'add', job });
  $('#sheetSave').textContent = 'Done';
  paTick();
  clearInterval(job.timer);
  job.timer = setInterval(paTick, 400);
}
function paTick() {
  const job = (sheet && sheet.mode === 'pdfadd' && sheet.job) || PA.job, on = !!sheet && sheet.mode === 'pdfadd' && sheet.job === job;
  if (!job || PA.job !== job) return;
  const s = paState(), bad = job.failed.length + s.stuck;
  if (on) {
    $('#paBar').style.width = (s.over ? 100 : s.done / job.total * 100) + '%';
    $('#paCount').textContent = s.over ? pmN(s.done, 'PDF') + ' added' : isOffline() ? 'Waiting for a connection: ' + s.done + ' of ' + job.total + ' in ' + STORE_NAME() : 'Copying to ' + STORE_NAME() + ': ' + s.done.toLocaleString() + ' of ' + job.total.toLocaleString();
    $('#paTtl').textContent = s.over ? 'PDFs added' : 'Adding PDFs';
    $('#paKeep').hidden = s.over;
    const none = s.over ? ENTRIES.filter(e => !e.ib && !paHasPdf(e.k)).length : 0;
    const h = (bad ? `<div class="pm-line"><span><b>${pmN(bad, 'PDF')} couldn\u2019t be added</b><small>${job.failed.length ? esc(job.failed.map(x => x.name).slice(0, 4).join(', ')) + (job.failed.length > 4 ? '\u2026' : '') : 'Kept here to try again'}</small></span>${s.stuck ? '<button type="button" class="linkish" data-pa-stuck>Show</button>' : ''}</div>` : '') +
      (job.out.length ? `<div class="pm-line"><span><b>${pmN(job.out.length, 'PDF')} left out</b><small>Still in your own folder</small></span><button type="button" class="linkish" data-pa-copy>Copy the list</button></div>` : '') +
      (none ? `<div class="pm-line"><span><b>${pmN(none, 'publication')} still ${none === 1 ? 'has' : 'have'} no PDF</b><small>Find PDF can look for free copies</small></span><button type="button" class="linkish" data-pa-none>Show them</button></div>` : '');
    if ($('#paAfter').innerHTML !== h && job.h !== h) { job.h = h; $('#paAfter').innerHTML = h; }
  }
  if (!s.over) return;
  clearInterval(job.timer);
  PA.job = null;
  if (!on) toast(pmN(s.done, 'PDF') + ' added' + (bad ? '; ' + bad.toLocaleString() + ' couldn\u2019t be' : ''), 5000);
}
// (Closed before Add: what was read and chosen, kept for a moment.)
function paClosed() {
  const st = PA.st;
  if (sheet.step === 'read') PA.run++;
  if (sheet.step === 'check' && st) toast('No PDFs were added', 8000, { label: 'Go back', run: () => { if (!sheet && !PA.job) { PA.st = st; paShow(); } } });
}
window.addEventListener('beforeunload', ev => { if (!window.LIBLANDE_TRY && PA.job && !PA.job.all) { ev.preventDefault(); ev.returnValue = ''; } });
if (typeof document !== 'undefined' && $('#sheetBody')) {
  $('#sheetBody').addEventListener('change', ev => { if (ev.target.id === 'paDirIn' || ev.target.id === 'paFilesIn') paStart(ev.target.files); });
  $('#sheetBody').addEventListener('input', ev => {
    if (!sheet || sheet.mode !== 'pdfadd' || !PA.st || !ev.target.classList.contains('pm-find')) return;
    const words = norm(ev.target.value).split(/\s+/).filter(Boolean), refs = PA.st.refs;
    const hits = !words.length ? [] : refs.filter(r => { r.hay = r.hay || norm([r.e.title, (r.e.who || []).join(' '), r.e.year, r.e.key].join(' ')); return words.every(w => r.hay.indexOf(w) >= 0); }).slice(0, 8);
    ev.target.closest('[data-pm]').querySelector('.pm-found').innerHTML = hits.map(r => paCand(r, refs.indexOf(r))).join('') || (words.length ? '<p class="hint">No publication has those words.</p>' : '');
  });
  $('#sheetBody').addEventListener('click', ev => {
    if (!sheet || sheet.mode !== 'pdfadd') return;
    const on = s => ev.target.closest(s), pick = on('[data-pa-pick]');
    if (pick) { $('#' + pick.dataset.paPick).click(); return; }
    if (on('[data-pa-copy]')) { copy(sheet.job.out.map(x => x.path).join('\n'), 'Copied'); return; }
    if (on('[data-pa-stuck]')) { closeSheet(); openWaiting(); return; }
    if (on('[data-pa-none]')) { closeSheet(); setGroup('all'); openSearch(true); $('#q').value = '-has:pdf'; $('#q').dispatchEvent(new Event('input', { bubbles: true })); return; }
    if (!PA.st || sheet.step !== 'check') return;
    const tab = on('[data-pa-tab]'), where = on('[data-pa-where]');
    if (tab) { PA.tab = tab.dataset.paTab; sheet.many = 0; paDraw(); $('#paBody').querySelector('[data-pa-tab][aria-checked="true"]').focus({ preventScroll: true }); return; }
    if (where) { PA.to = where.dataset.paWhere; paDraw(); $('#paBody').querySelector('[data-pa-where][aria-checked="true"]').focus({ preventScroll: true }); return; }
    if (on('[data-pa-more]')) { sheet.many = (sheet.many || PM_MANY) + PM_MANY; paDraw(); return; }
    if (on('[data-pa-left]')) { PA.left = !PA.left; paDraw(); $('#paBody').querySelector('[data-pa-left]').focus({ preventScroll: true }); if (PA.left) paSame(); return; }
    const row = on('[data-pm]'), x = row && PA.st.items[+row.dataset.pm];
    if (!x) return;
    const to = on('[data-pa-to]');
    if (to) paSet(x, { at: 'ok', to: PA.st.refs[+to.dataset.paTo].e.key, why: 'you', twin: null }, 'Will be attached');
    else if (on('[data-pa-new]')) paSet(x, { at: 'new' }, 'Will be added as a new publication');
    else if (on('[data-pa-name]')) paSet(x, { at: 'new', add: paBare(x) }, 'Will be added as a new publication');
    else if (on('[data-pa-look]')) paLook(x, on('[data-pa-look]'));
    else if (on('[data-pa-out]')) { x.wasAt = x.at; paSet(x, { at: 'out' }, 'Left out'); }
    else if (on('[data-pa-back]')) paSet(x, { at: x.wasAt || 'check' }, 'Put back');
    else if (on('[data-pa-too]')) paSet(x, { at: 'ok', why: 'you' }, 'Will be attached as another file');
    else if (on('[data-pa-find]') || on('[data-pa-change]')) {
      if (on('[data-pa-change]')) { const r = PA.st.refs.find(y => y.e.key === x.to); Object.assign(x, { at: 'check', why: 'change', to: '', twin: null, list: r ? [{ r }] : [] }); PA.tab = 'check'; }
      x.find = true;
      paDraw();
      const el = $('#paBody').querySelector(`[data-pm="${row.dataset.pm}"] .pm-find`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); }
    } else if (on('[data-pa-big]')) pmBig(x);
  });
}
