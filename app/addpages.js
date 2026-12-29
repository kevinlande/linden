// Linden: Add pages: another PDF's pages, or a blank one, put into the paper being read.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/addpages.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ add pages */
// From the + in the Pages tab's "All pages" row (a window: what, which of
// its pages, where), or PDFs dropped among the thumbnails (put in where the
// line shows). Written into the PDF itself, like a turned page (rewritePdf:
// a backup kept, the paper opened again where you were), with Undo.
// What goes by the PDF's own numbers moves with its page: bookmarks, the
// drawings and clippings in your notes and report, the pages read, your
// place. What goes by the printed page ("p. 331" in your notes) is kept by
// writing the paper's page numbers into the PDF as its page labels, the
// pages added being S1, S2... (as a supplement's are), unless they fill a
// gap in the numbers.
const AP = { busy: false, file: null, count: 0, what: 'pdf', all: true, at: 'end', cur: 1, seq: 0, fresh: null, drop: -1 };
const apReady = () => {
  if (!V.doc || !V.file || !V.viewer) return false;
  if (!gs || isOffline()) { toast('Adding pages needs a connection.', 3500); return false; }
  if (AP.busy || ROT.busy || ROT.want.size || SPLIT.busy || V.saving) { toast('Still saving the last change. Try again in a moment.', 3500); return false; }
  return true;
};
async function apCount(file) {
  const lib = await loadPdfJs();
  let doc = null;
  try {
    doc = await openPdf(lib, { data: new Uint8Array(await file.arrayBuffer()) }).promise;
    return doc.numPages;
  } catch (err) {
    throw new Error(/password/i.test(String((err && err.name) + (err && err.message))) ? '\u201c' + file.name + '\u201d is password-protected.' : '\u201c' + file.name + '\u201d couldn\u2019t be read as a PDF.');
  } finally { if (doc) closePdf(doc).catch(() => {}); }
}

/* ---- the window */
const apSeg = (g, label, opts, on) => `<div class="seg ap-seg" role="radiogroup" aria-label="${label}" data-ap="${g}">` +
  opts.map(([k, t]) => `<button type="button" role="radio" data-v="${k}" aria-checked="${k === on}">${t}</button>`).join('') + '</div>';
function openAddPages() {
  if (!apReady()) return;
  const N = V.doc.numPages;
  Object.assign(AP, { file: null, count: 0, what: 'pdf', all: true, at: 'end', cur: V.viewer.currentPageNumber });
  AP.seq++;
  sheet = { mode: 'addpages', fileId: V.file.id };
  showSheet(sheetHead('Add pages', 'Add') +
    `<fieldset class="fld grp-fieldset"><legend>What to add</legend>${apSeg('what', 'What to add', [['pdf', 'Another PDF'], ['blank', 'A blank page']], 'pdf')}</fieldset>` +
    '<div class="ap-file" id="apFile"></div><input type="file" id="apInput" accept="application/pdf,.pdf" hidden>' +
    `<fieldset class="fld grp-fieldset" id="apWhich" hidden><legend>Which of its pages</legend>${apSeg('all', 'Which of its pages', [['all', 'All'], ['some', 'Some']], 'all')}` +
    '<div class="sp-range" id="apRange" hidden><span class="sp-unit">Pages</span><input id="apFrom" type="text" inputmode="numeric" autocomplete="off" aria-label="First page"><span class="sp-of">to</span><input id="apTo" type="text" inputmode="numeric" autocomplete="off" aria-label="Last page"></div></fieldset>' +
    `<fieldset class="fld grp-fieldset"><legend>Where</legend>${apSeg('at', 'Where', [['start', 'At the start'], ...(AP.cur < N ? [['cur', 'After page ' + AP.cur]] : []), ['end', 'At the end']], 'end')}</fieldset>` +
    '<p class="hint" id="apHint"></p>', 'Add');
  $('#sheet').classList.add('head-mode', 'compact', 'pop');
  apDraw();
}
const apRange = () => {
  if (AP.all) return [1, AP.count];
  const a = parseInt($('#apFrom').value, 10), b = parseInt($('#apTo').value, 10);
  return a >= 1 && b >= a && b <= AP.count ? [a, b] : null;
};
function apDraw() {
  if (!sheet || sheet.mode !== 'addpages') return;
  const pdf = AP.what === 'pdf', r = pdf && AP.file && AP.count ? apRange() : null, n = pdf ? (r ? r[1] - r[0] + 1 : 0) : 1;
  $('#apFile').hidden = !pdf;
  $('#apFile').innerHTML = !AP.file ? '<button type="button" class="btn" data-ap-pick>Choose a PDF\u2026</button>'
    : `<div><b>${esc(AP.file.name)}</b><small>${AP.count ? AP.count + (AP.count === 1 ? ' page' : ' pages') : 'Reading\u2026'}</small></div><button type="button" class="btn" data-ap-pick>Change\u2026</button>`;
  $('#apWhich').hidden = !pdf || AP.count < 2;
  $('#apRange').hidden = AP.all;
  document.querySelectorAll('#sheetBody [data-ap]').forEach(g => {
    const on = g.dataset.ap === 'all' ? (AP.all ? 'all' : 'some') : AP[g.dataset.ap];
    g.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === on)));
  });
  $('#apHint').textContent = AP.at === 'end' ? 'The other pages keep their places.' : 'Your bookmarks and the page links in your notes keep to their pages.';
  const go = $('#sheetBody .sheet-go'), label = n ? 'Add ' + n + (n === 1 ? ' page' : ' pages') : 'Add';
  [go, $('#sheetSave')].forEach(b => { if (b) { b.disabled = !n; b.textContent = label; } });
}
async function apChosen(file) {
  if (!file || !sheet || sheet.mode !== 'addpages') return;
  if (!isPdf(file)) { sheetMsg('That isn\u2019t a PDF.', true); return; }
  const my = ++AP.seq;
  Object.assign(AP, { file, count: 0, all: true });
  sheetMsg('');
  apDraw();
  try {
    const n = await apCount(file);
    if (my !== AP.seq) return;
    AP.count = n;
    if ($('#apFrom')) { $('#apFrom').value = '1'; $('#apTo').value = String(n); }
  } catch (err) {
    if (my !== AP.seq) return;
    AP.file = null;
    sheetMsg(errText(err), true);
  }
  apDraw();
}
function apSheetGo() {
  if (!V.doc || !V.file || V.file.id !== sheet.fileId) { closeSheet(); return; }
  const r = AP.what === 'pdf' ? AP.file && AP.count && apRange() : null;
  if (AP.what === 'pdf' && !r) return;
  const at = AP.at === 'start' ? 0 : AP.at === 'cur' ? AP.cur : V.doc.numPages;
  const part = r ? { file: AP.file, from: r[0], to: r[1] } : { blank: true, from: 1, to: 1 };
  if (!apReady()) return;
  closeSheet();
  addPages([part], at);
}
$('#sheetBody').addEventListener('click', ev => {
  if (!sheet || sheet.mode !== 'addpages') return;
  if (ev.target.closest('[data-ap-pick]')) { $('#apInput').click(); return; }
  const b = ev.target.closest('[data-ap] button');
  if (!b) return;
  const g = b.parentElement.dataset.ap;
  if (g === 'all') AP.all = b.dataset.v === 'all'; else AP[g] = b.dataset.v;
  apDraw();
});
$('#sheetBody').addEventListener('change', ev => { if (ev.target.id === 'apInput') { const f = ev.target.files[0]; ev.target.value = ''; apChosen(f); } });
$('#sheetBody').addEventListener('input', ev => { if (ev.target.id === 'apFrom' || ev.target.id === 'apTo') apDraw(); });

/* ---- adding them */
// The paper's page numbers as printed, one for each page ('' for one with
// none), to write into it; null when there's nothing to keep (none known,
// and the pages go at the end).
async function apNames(doc, at) {
  const N = doc.numPages, L = await doc.getPageLabels().catch(() => null);
  if (L && L.some((l, i) => l !== String(i + 1))) return Array.from(L, l => String(l || ''));
  const got = [];
  for (let n = 1; n <= N; n++) got.push(await printedPage(n));
  const m = /^(\d+)\s*[-\u2013\u2014]+\s*(\d+)$/.exec(((V.entry && V.entry.f.pages) || '').trim()), start = m ? +m[1] : 0;
  const sure = got.map((p, i) => (p && p.sure && /^\d+$/.test(p.page) ? i : -1)).filter(i => i >= 0);
  if (!sure.length) return at >= N ? null : got.map((p, i) => String(m ? start + i : i + 1));
  // (A page whose number isn't printed: counted from the nearest one's.)
  return got.map((p, i) => {
    if (p && p.sure) return p.page;
    const k = sure.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a)), v = +got[k].page + i - k;
    return v >= Math.max(1, start) ? String(v) : '';
  });
}
function apNewNames(names, at, n, blank) {
  const a = +names[at - 1], b = +names[at];
  if (a && b && b - a - 1 === n) return Array.from({ length: n }, (_, i) => String(a + 1 + i));
  if (blank) return Array(n).fill('');
  const last = names.reduce((s, x) => { const m = /^S(\d+)$/.exec(x); return m ? Math.max(s, +m[1]) : s; }, 0);
  return Array.from({ length: n }, (_, i) => 'S' + (last + 1 + i));
}
const apRoman = n => [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
  .reduce((s, [v, t]) => { while (n >= v) { s += t; n -= v; } return s; }, '');
function apRomanValue(s) {
  const V1 = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  const n = [...s.toLowerCase()].reduce((t, c, i, all) => t + (V1[c] < (V1[all[i + 1]] || 0) ? -V1[c] : V1[c]), 0);
  return n > 0 && apRoman(n) === s.toLowerCase() ? n : 0;
}
// The page labels, as runs that count up (PDF's own way of keeping them).
function apWriteNames(doc, names, P) {
  const { PDFName, PDFHexString } = P, nums = [];
  let run = null;
  names.forEach((name, i) => {
    const m = /^(S?)([1-9]\d*)$/.exec(name), rn = !m && /^([ivxlcdm]+|[IVXLCDM]+)$/.test(name) ? apRomanValue(name) : 0;
    const k = m ? { s: 'D', p: m[1], v: +m[2] } : rn ? { s: name === name.toLowerCase() ? 'r' : 'R', p: '', v: rn } : { s: '', p: name, v: 0 };
    if (run && run.s === k.s && run.p === k.p && (!k.s || k.v === run.v + i - run.i)) return;
    run = Object.assign(k, { i });
    const d = {};
    if (k.s) { d.S = k.s; d.St = k.v; }
    if (k.p) d.P = PDFHexString.fromText(k.p);
    nums.push(i, d);
  });
  doc.catalog.set(PDFName.of('PageLabels'), doc.context.obj({ Nums: nums }));
}
// The PDF with the parts put in after page at. Each: a PDF's pages from
// and to, or a blank page the size of the one it follows.
async function insertPagesPdf(bytes, parts, at, names) {
  const P = await loadPdfLib(), doc = await pdfLibOpen(bytes);
  let to = at;
  for (const p of parts) {
    if (p.blank) {
      const by = doc.getPage(Math.max(0, at - 1)), box = by.getCropBox(), page = doc.insertPage(to++, [box.width, box.height]);
      page.setRotation(P.degrees(by.getRotation().angle));
      continue;
    }
    const src = await P.PDFDocument.load(await pagesPdf(new Uint8Array(await p.file.arrayBuffer()), p.from, p.to), { updateMetadata: false, throwOnInvalidObject: false });
    for (const pg of await doc.copyPages(src, src.getPageIndices())) doc.insertPage(to++, pg);
  }
  if (names) apWriteNames(doc, names, P); else doc.catalog.delete(P.PDFName.of('PageLabels'));
  return doc.save();
}
// What's kept by the PDF's own page numbers: put right as the new PDF
// takes the old one's place. What it was is given back, for Undo.
function apMoveKept(id, k, move) {
  const was = { end: END_PAGES[id], pos: POS[id], prog: PROGRESS[k] };
  if (END_PAGES[id]) END_PAGES[id] = move(END_PAGES[id]);
  if (POS[id]) POS[id] = Object.assign({}, POS[id], { page: move(POS[id].page) });
  const x = PROGRESS[k];
  // (Never less read than it was, for having more pages.)
  if (x && !x.reset) PROGRESS[k] = Object.assign({}, x, { base: Math.max(x.base || 0, x.p || 0), at: Date.now() }, x.pages ? { pages: rangesOf(new Set([...pagesOf(x.pages)].map(move))) } : null, x.n ? { n: move(x.n) } : null);
  apKeptSave();
  return was;
}
function apKeptBack(id, k, was) {
  [[END_PAGES, id, was.end], [POS, id, was.pos], [PROGRESS, k, was.prog]].forEach(([o, key, v]) => { if (v === undefined) delete o[key]; else o[key] = v; });
  if (PROGRESS[k]) PROGRESS[k] = Object.assign({}, PROGRESS[k], { at: Date.now() });
  apKeptSave();
}
function apKeptSave() {
  store.set('endPages', END_PAGES); store.set('positions', POS); store.set('progress', PROGRESS);
  // (Sent to your other devices with the next change of place; the time on
  // each page started afresh.)
  noteProgress.t = notePosition.t = 1;
  clearInterval(DWELL.timer); DWELL.timer = 0; DWELL.key = null; DWELL.page = 0;
}
// The drawings and clippings in your notes (and a draft's report): each
// says which PDF page it's from.
const AP_FIG = /\blinden:(?:file=([\w-]+);)?page=(\d+)(?=;rect=)/g;
async function apMoveNotes(k, id, only, move) {
  const text = md => String(md || '').replace(AP_FIG, (m, f, n) => ((f ? f === id : only) ? 'linden:' + (f ? 'file=' + f + ';' : '') + 'page=' + move(+n) : m));
  await rnFlush(); rpFlush();
  // (Those on screen, or the next save would put the old pages back.)
  const eds = new Set();
  document.querySelectorAll('.ink-fig[data-ink]').forEach(f => {
    const now = decodeURIComponent(f.dataset.ink), next = text(now), ed = f.closest('[contenteditable="true"]');
    if (next === now || (!/file=/.test(now) && !(f.closest('[data-notes-key]') && f.closest('[data-notes-key]').dataset.notesKey === k))) return;
    if (ed) eds.add([ed, ed._was === htmlToMd(ed)]);
    f.dataset.ink = encodeURIComponent(next);
  });
  eds.forEach(([ed, clean]) => { if (clean) ed._was = htmlToMd(ed); });
  const x = String(k).startsWith(RV_PRE) ? RV.items[rvIdOfKey(k)] : null;
  if (x) {
    if (text(x.notes) !== String(x.notes || '')) rvSet(x, { notes: text(x.notes) });
    const r = x.report || {}, next = {};
    Object.keys(r).forEach(f => { next[f] = typeof r[f] === 'string' ? text(r[f]) : r[f]; });
    if (Object.keys(r).some(f => next[f] !== r[f])) rvSet(x, { report: next });
    return true;
  }
  const e = BYKEY.get(k), md = e ? notesRaw(e) : '';
  return !e || text(md) === md ? true : notesSave(k, text(md), true);
}
const apSame = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
async function addPages(parts, at) {
  if (!apReady()) return;
  const file = V.file, doc = V.doc, k = V.entry.k, N = doc.numPages, cur = V.viewer.currentPageNumber;
  const only = !!V.entry.review || readablePdfs(V.entry).length < 2, n = parts.reduce((s, p) => s + p.to - p.from + 1, 0);
  const move = q => (q > at ? q + n : q), back = q => (q > at + n ? q - n : q);
  let was = null, out = null, kept = null;
  AP.busy = true;
  saveUI('saving');
  toast(n === 1 ? 'Adding a page\u2026' : 'Adding ' + n + ' pages\u2026', 0, null, true);
  try {
    const names = await apNames(doc, at);
    if (doc !== V.doc) throw new Error('the paper was closed.');
    if (names) names.splice(at, 0, ...apNewNames(names, at, n, parts.every(p => p.blank)));
    await rewritePdf(file, async bytes => {
      was = bytes;
      const marks = new Set([...BM.pages].map(move));
      out = await insertPagesPdf(bytes, parts, at, names);
      if (marks.size) out = await withBookmarks(out, marks, true);
      return out;
    }, { pages: N + n, page: move(cur) === cur ? 0 : cur + n, saved: () => { kept = apMoveKept(file.id, k, move); AP.fresh = { file: file.id, from: at + 1, n, t: Date.now() }; } });
    const noted = at >= N || await apMoveNotes(k, file.id, only, move);
    apShowFresh();
    const where = at === 0 ? ' at the start' : at >= N ? ' at the end' : ' after page ' + at;
    if (noted) toast('Added ' + (n === 1 ? 'a page' : n + ' pages') + where + '.', 12000, { label: 'Undo', run: undo });
  } catch (err) {
    toast('Couldn\u2019t add the page' + (n === 1 ? '' : 's') + ': ' + errText(err), 6000);
  } finally {
    AP.busy = false;
    saveUI();
  }
  async function undo() {
    if (!apReady()) return;
    const here = V.viewer.currentPageNumber;
    AP.busy = true;
    saveUI('saving');
    toast('Taking them out again\u2026', 0, null, true);
    try {
      await rewritePdf(file, async bytes => {
        if (!apSame(bytes, out)) throw new Error('you\u2019ve marked the PDF since. The PDF as it was is in LibLande \u203a Backups.');
        return was;
      }, { pages: N, page: here > at ? Math.max(1, Math.min(N, here > at + n ? here - n : at)) : 0, saved: () => { apKeptBack(file.id, k, kept); AP.fresh = null; } });
      if (at < N) await apMoveNotes(k, file.id, only, back);
      toast('Undone', 2000);
    } catch (err) {
      toast('Couldn\u2019t undo it: ' + errText(err), 6000);
    } finally {
      AP.busy = false;
      saveUI();
    }
  }
}
// The pages just added, said so under their thumbnails, and brought into view.
function apMarkFresh(list) {
  const f = AP.fresh;
  if (!f || f.file !== V.docOf || Date.now() - f.t > 120000) return;
  list.querySelectorAll('.v-thumb').forEach(b => b.classList.toggle('added', +b.dataset.page >= f.from && +b.dataset.page < f.from + f.n));
}
function apShowFresh() {
  setTimeout(() => {
    const b = SIDE.tab === 'pages' && sideOpen() && $('#vSideBody .v-thumb.added');
    if (b) b.scrollIntoView({ block: 'center' });
  }, 450);
}

/* ---- PDFs dropped among the thumbnails */
const apOver = ev => hasFiles(ev) && !!V.doc && !!gs && SIDE.tab === 'pages' && !!$('#vSideBody .v-thumbs');
// The page they'd go after (0: the start), and the line there.
function apPlace(x, y) {
  const boxes = [...document.querySelectorAll('#vSideBody .v-thumb-box')];
  const i = boxes.findIndex(b => { const r = b.getBoundingClientRect(); return y < r.top + r.height / 2 || (y < r.bottom && x < r.left + r.width / 2 && b.offsetWidth < b.parentElement.clientWidth * 0.7); });
  return i < 0 ? boxes.length : i;
}
function apLine(at) {
  AP.drop = at;
  let line = $('#apLine');
  if (at < 0) { if (line) line.remove(); $('#dropHint').hidden = true; return; }
  const list = $('#vSideBody .v-thumbs'), boxes = [...list.querySelectorAll('.v-thumb-box')];
  if (!line) { line = document.createElement('div'); line.id = 'apLine'; line.className = 'ap-line'; }
  if (line.parentElement !== list) list.append(line);
  const next = boxes[at], prev = boxes[at - 1];
  line.style.top = (next ? next.offsetTop - 8 : prev.offsetTop + prev.offsetHeight + 6) + 'px';
  $('#dropHint').textContent = at === 0 ? 'Drop to add its pages at the start' : at === boxes.length ? 'Drop to add its pages at the end' : 'Drop to add its pages after page ' + at;
  $('#dropHint').hidden = false;
}
$('#vSideBody').addEventListener('dragover', ev => {
  if (!apOver(ev)) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'copy';
  const body = $('#vSideBody'), r = body.getBoundingClientRect(), edge = 44;
  // (Near the top or bottom: scrolled on.)
  if (ev.clientY < r.top + edge) body.scrollTop -= 14; else if (ev.clientY > r.bottom - edge) body.scrollTop += 14;
  AP.drop = apPlace(ev.clientX, ev.clientY);
});
// (After the library's own look at the drag, which puts its hint away.)
document.addEventListener('dragover', ev => { if (AP.drop >= 0) apLine(ev.target.closest && ev.target.closest('#vSideBody') ? AP.drop : -1); });
document.addEventListener('dragleave', ev => { if (!ev.relatedTarget && AP.drop >= 0) apLine(-1); });
document.addEventListener('dragend', () => { if (AP.drop >= 0) apLine(-1); });
$('#vSideBody').addEventListener('drop', async ev => {
  if (!apOver(ev)) return;
  ev.preventDefault();
  const at = apPlace(ev.clientX, ev.clientY), files = Array.from(ev.dataTransfer.files || []).filter(isPdf), id = V.file.id;
  apLine(-1);
  if (!files.length) { toast('That isn\u2019t a PDF.', 3000); return; }
  if (!apReady()) return;
  try {
    const parts = [];
    for (const file of files) parts.push({ file, from: 1, to: await apCount(file) });
    if (V.file && V.file.id === id) addPages(parts, at);
  } catch (err) { toast('Couldn\u2019t add the pages: ' + errText(err), 6000); }
});
