// Linden: the PDF reader: pages, marks, tools, saving, the sidebar.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/reader.js'] = '2026-12-29.04';
// A press in the margin's comments (commentsview.js) isn't on the page: no
// tool, tap or gesture of the pages' starts from one.
(() => {
  const sc = $('#vScroll'), add = sc.addEventListener, del = sc.removeEventListener, as = new WeakMap();
  sc.addEventListener = function (type, fn, o) {
    if ((type === 'pointerdown' || type === 'touchstart') && typeof fn === 'function') {
      const f = fn;
      if (!as.has(f)) as.set(f, ev => { if (!(ev.target.closest && ev.target.closest('.cm, .cm-col .v-comment'))) f.call(sc, ev); });
      fn = as.get(f);
    }
    return add.call(sc, type, fn, o);
  };
  sc.removeEventListener = function (type, fn, o) { return del.call(sc, type, ((type === 'pointerdown' || type === 'touchstart') && as.get(fn)) || fn, o); };
})();
/* ------------------------------------------------------------ PDF reader */
// The reader downloads a paper straight from Google Drive and shows it with
// PDF.js 5 (the viewer inside Firefox), which draws highlights, pen marks and
// notes stored in the PDF and can add new ones. PDF.js loads the first time
// a paper is opened.
const PDFJS = './vendor/pdf.js/6.5.438/';
// PDF.js's decoders for images in some scans (JBIG2, JPEG 2000), character
// maps and standard fonts: npm's package (the site's own copy on Pages).
// Full addresses: the worker, started from a copy, can't follow a relative one.
const PDFJS_DATA = new URL('./vendor/pdf.js/6.5.438/', location.href).href;
let pdfjsReady = null, viewerReady = null;
// Whether a mark is selected (PDF.js 6 keeps this on the mark itself).
const isPicked = ed => !!ed && (V.ui && V.ui.isSelected ? V.ui.isSelected(ed) : !!ed.isSelected);
// A document closed: in PDF.js 6, through the task that opened it.
function closePdf(d) {
  if (!d) return undefined;
  return d.loadingTask ? d.loadingTask.destroy() : d.destroy();
}
// Every PDF opened with the one worker, handed over: then closing a paper
// leaves it running. (Left to PDF.js, a paper's task shares the worker and
// takes it down on closing; a paper opened meanwhile, as one is on a slow
// iPhone, fails: "the worker is being destroyed".)
let PDF_WORKER = null;
// (Fonts keep their names, as "Times-Italic": Quote tells italic and bold
// by them.)
const openPdf = (lib, params) => lib.getDocument(Object.assign({ fontExtraProperties: true, wasmUrl: PDFJS_DATA + 'wasm/',
  cMapUrl: PDFJS_DATA + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDFJS_DATA + 'standard_fonts/' }, params, PDF_WORKER ? { worker: PDF_WORKER } : {}));
// PDF.js 6's search uses RegExp.escape, new in Safari 18.2: without it
// (an iPhone on an older iOS), searching a paper finds nothing. The
// characters that mean something in a pattern, escaped (also valid with
// the u flag, which PDF.js uses).
if (typeof RegExp.escape !== 'function') {
  RegExp.escape = s => String(s).replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}
// PDF.js 6 reads a page's text (for searching a paper) with "for await"
// over a stream, which some Safari versions can't do: then every search
// in a paper was "Not found" on an iPhone. Here, and in PDF.js's worker,
// streams are made to work that way when they don't already.
function addStreamIteration() {
  const RS = self.ReadableStream;
  if (!RS || RS.prototype[Symbol.asyncIterator]) return;
  RS.prototype.values = RS.prototype.values || function ({ preventCancel = false } = {}) {
    const reader = this.getReader();
    return {
      next: () => reader.read(),
      async return(value) {
        if (!preventCancel) { const p = reader.cancel(value); reader.releaseLock(); await p; } else reader.releaseLock();
        return { done: true, value };
      },
      [Symbol.asyncIterator]() { return this; },
    };
  };
  RS.prototype[Symbol.asyncIterator] = RS.prototype.values;
}
addStreamIteration();
// PDF.js itself, with fixes to its drawing (the pen and the freehand
// highlighter, which share one drawing under way):
// - A second touch (a palm, another finger) just as a stroke ends finds the
//   stroke already gone, and PDF.js 6 throws "null is not an object
//   (evaluating 'DrawingEditor.#sl.isCancellable')": a stroke that's gone
//   is skipped.
// - PDF.js hears a stroke's end (the lift) on the window, last, and on the
//   page's layer: one of Linden's own handlers that stops the lift (a
//   drawing moved with a long press, say) left the stroke "under way". The
//   layer then ignored the next stroke; PDF.js refused strokes of the other
//   kind (it took the Pencil for a palm); and a pen stroke after a freehand
//   highlight threw "DrawingEditor.#sl.startNew is not a function". So
//   PDF.js hears the lift first (on the window, capturing); the layer only
//   ignores a press while something else is really touching the screen
//   (POINTERS_DOWN); and a new stroke with nothing else touching the screen
//   starts afresh, the stale one's listeners, drawing and pointer kind
//   cleared.
// - Safari lets go of a signal made by AbortSignal.any while things still
//   listen by it, so aborting it later does nothing: the highlighter's
//   listeners outlived it, and a drag in a margin drew a yellow streak
//   instead of scrolling. A signal of our own does the same job, held by
//   those it's made from (__llAnySignal).
// - A new text box is moved into its place among the page's marks just
//   after it's made, which takes the keyboard from it, and Safari doesn't
//   give it back without a tap. Moved once it's written, instead
//   (__llWriting).
// - A drawing deleted and brought back by Undo was no longer told of zooming,
//   and its line kept its old width on screen: told again, and set right.
// Loaded as it is if a later PDF.js doesn't have that code, or the copy
// can't be made.
window.__llAnySignal = list => {
  const own = new AbortController();
  const gone = list.find(s => s.aborted);
  if (gone) own.abort(gone.reason);
  else for (const s of list) s.addEventListener('abort', () => own.abort(s.reason), { once: true, signal: own.signal });
  return own.signal;
};
window.__llWriting = ed => {
  const div = ed && ed.div;
  if (!div || !div.querySelector('[contenteditable="true"]')) return false;
  if (!ed.llMoveWaits) {
    ed.llMoveWaits = true;
    const written = () => setTimeout(() => {
      if (div.isConnected && div.contains(document.activeElement)) return;
      div.removeEventListener('focusout', written);
      ed.llMoveWaits = false;
      if (div.isConnected && !div.querySelector('[contenteditable="true"]')) ed.moveInDOM();
    }, 0);
    div.addEventListener('focusout', written);
  }
  return true;
};
const pdfSignalFix = src => src.replace(/\bAbortSignal\.any\(/g, '(globalThis.__llAnySignal||AbortSignal.any.bind(AbortSignal))(');
const POINTERS_DOWN = new Map();
window.addEventListener('pointerdown', ev => { POINTERS_DOWN.set(ev.pointerId, Date.now()); }, true);
['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, ev => { POINTERS_DOWN.delete(ev.pointerId); }, true));
// (Anything else touching the screen? One down over a minute ago without
// a lift counts as lifted: iPadOS doesn't always say.)
window.__llOthersDown = id => { const now = Date.now(); for (const [p, t] of POINTERS_DOWN) if (p !== id && now - t < 60000) return true; return false; };
function pdfJsFix(src) {
  let out = pdfSignalFix(src).replace(/(moveEditorInDOM\((\w+)\)\{if\(!\2\.isAttachedToDOM)\)return;/, '$1||globalThis.__llWriting&&globalThis.__llWriting($2))return;');
  out = out.replace(/(rebuild\(\)\{if\(this\.parent\)\{super\.rebuild\(\);if\(null!==this\.div\)\{this\.#[\w$]+\(\);this\.#[\w$]+\(this\._drawOutlines\.box\);)/, '$1this._uiManager.addShouldRescale(this);this.onScaleChanging();');
  out = out.replace(/if\((\w+)\.#(\w+)\.isCancellable\(\)\)\{\1\.#\2\./g, 'if($1.#$2?.isCancellable()){$1.#$2.');
  out = out.replace(/(window\.addEventListener\("pointer(?:up|cancel)",(\w+)=>\{CurrentPointers\.isSamePointerIdOrRemove\(\2\.pointerId\)&&this\._endDraw(?:ingSession\(\)|\(\2\))\},\{signal:\w+)\}/g, '$1,capture:!0}');
  out = out.replace(/(pointerdown\((\w+)\)\{this\.#\w+\.getMode\(\)===\w+\.HIGHLIGHT&&this\.enableTextSelection\(\);)if\(this\.#(\w+)\)\{this\.#\3=!1;return\}/,
    '$1if(this.#$3&&globalThis.__llOthersDown&&!globalThis.__llOthersDown($2.pointerId))this.#$3=!1;if(this.#$3){this.#$3=!1;return}');
  // The drawing's private fields, by what they hold (named differently in each build).
  const clean = /static _cleanup\(\w+\)\{if\(\w+\)\{this\._currentDrawId=-1;this\._currentParent=null;(\w+)\.#(\w+)=null;\1\.#(\w+)=null;\1\.#(\w+)=null;[^}]*\}if\(\1\.#(\w+)\)\{/.exec(out);
  const start = /static startDrawing\((\w+),(\w+),(\w+),(\w+)\)\{/.exec(out);
  if (clean && start && /CurrentPointers\.clearPointerType\(\)/.test(out)) {
    const [, C, sl, al, ol, rl] = clean, ev = start[4];
    // (A drawing under way of another kind (a freehand highlight's, before
    // a pen stroke) is let go whatever else is touching the screen: iPadOS
    // doesn't always say a finger has lifted, and kept, it threw
    // "DrawingEditor.#sl.startNew is not a function".)
    const fresh = `{const _lk=${C}.#${sl};if(_lk&&typeof _lk.startNew!=="function"){if(${C}.#${rl}){${C}.#${rl}.abort();${C}.#${rl}=null}${C}.#${sl}=null;${C}.#${al}=null;${C}.#${ol}=null}}` +
      `if(!globalThis.__llOthersDown||!globalThis.__llOthersDown(${ev}.pointerId)){if(${C}.#${rl}){${C}.#${rl}.abort();${C}.#${rl}=null}CurrentPointers.clearPointerIds();CurrentPointers.clearPointerType();const _ll=${C}.#${sl};if(_ll&&(typeof _ll.startNew!=="function"||!this._currentParent)){${C}.#${sl}=null;${C}.#${al}=null;${C}.#${ol}=null}}`;
    out = out.slice(0, start.index + start[0].length) + fresh + out.slice(start.index + start[0].length);
  }
  return out;
}
// And the page viewer, with a fix: in Safari (and older Chrome), PDF.js
// tidies every text selection on the page, and one that ends at the very
// start of something outside the paper (a click on Light, in the sidebar,
// say) sent it up past the top of the page: "null is not an object
// (evaluating 'anchor.previousSibling')". It stops at the top now.
function pdfViewerFix(src) {
  return pdfSignalFix(src).replace(/while \(!(\w+)\.previousSibling\) \{\s*\1 = \1\.parentNode;\s*\}/, 'while (!$1.previousSibling) { $1 = $1.parentNode; if (!$1) return; }');
}
async function importPdfViewer() {
  try {
    const r = await fetch(PDFJS + 'pdf_viewer.mjs');
    if (r.ok) {
      const src = await r.text(), fixed = pdfViewerFix(src);
      if (fixed !== src) {
        const url = URL.createObjectURL(new Blob([fixed], { type: 'text/javascript' }));
        try { return await import(url); } finally { URL.revokeObjectURL(url); }
      }
    }
  } catch (err) { console.warn(err); }
  return import(PDFJS + 'pdf_viewer.mjs');
}
async function importPdfJs() {
  try {
    const r = await fetch(PDFJS + 'pdf.min.mjs');
    if (r.ok) {
      const src = await r.text(), fixed = pdfJsFix(src);
      if (fixed !== src) {
        const url = URL.createObjectURL(new Blob([fixed], { type: 'text/javascript' }));
        try { return await import(url); } finally { URL.revokeObjectURL(url); }
      }
    }
  } catch (err) { console.warn(err); }
  return import(PDFJS + 'pdf.min.mjs');
}
async function startPdfJs() {
  const lib = await importPdfJs();
  // (Undo and Redo, by the button or the keys: the colours on a picked mark's
  // toolbar show the one it has now.)
  const UM = lib.AnnotationEditorUIManager && lib.AnnotationEditorUIManager.prototype;
  if (UM) ['undo', 'redo'].forEach(k => { const was = UM[k]; if (was) UM[k] = function (...a) { const r = was.apply(this, a); setTimeout(barColours, 0); return r; }; });
  // A worker from another site isn't allowed, so start it from a copy.
  const r = await fetch(PDFJS + 'pdf.worker.min.mjs');
  if (!r.ok) throw new Error('worker ' + r.status);
  const url = URL.createObjectURL(new Blob(['(' + addStreamIteration + ')();\n', await r.text()], { type: 'text/javascript' }));
  const worker = new Worker(url, { type: 'module' });
  // (Started, or not: a worker whose script is bad doesn't throw here but
  // fails after, so it's waited for: its "ready", or its error.)
  const ready = new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('the worker didn\u2019t start')), 20000);
    const on = ev => { if (ev.data && ev.data.action === 'ready') { clearTimeout(t); worker.removeEventListener('message', on); ok(); } };
    worker.addEventListener('message', on);
    worker.addEventListener('error', ev => { clearTimeout(t); no(new Error('the worker failed' + (ev.message ? ': ' + ev.message : ''))); }, { once: true });
  });
  lib.GlobalWorkerOptions.workerPort = worker;
  PDF_WORKER = new lib.PDFWorker({ port: worker });
  try { await ready; }
  catch (err) {
    try { PDF_WORKER.destroy(); } catch (e2) { /* gone */ }
    worker.terminate();
    PDF_WORKER = null;
    lib.GlobalWorkerOptions.workerPort = null;
    throw err;
  }
  URL.revokeObjectURL(url);
  globalThis.pdfjsLib = lib;
  return lib;
}
// PDF.js's own files kept on this device (by sw.js, for reading offline)
// let go, so they're fetched afresh: a copy gone bad (cut short, say)
// would otherwise fail every time. Not offline (nothing to fetch them
// with), and not its fonts and character maps. Said whether there were any.
const PDFJS_CORE = /\/vendor\/pdf\.js\/[^/]+\/(pdf\.min\.mjs|pdf\.worker\.min\.mjs|pdf_viewer\.mjs|pdf_viewer\.css)$/;
async function dropPdfJsCopies() {
  if (!('caches' in window) || isOffline()) return false;
  // (Trying Linden out, caches is a stand-in: the real ones, by try.js.)
  if (window.LIBLANDE_TRY) return (await window.LIBLANDE_TRY.dropLibraries(PDFJS_CORE)) > 0;
  let n = 0;
  for (const k of await caches.keys()) {
    if (!k.startsWith('liblande-libs')) continue;
    const c = await caches.open(k);
    for (const req of await c.keys()) if (PDFJS_CORE.test(new URL(req.url).pathname)) { await c.delete(req); n++; }
  }
  return n > 0;
}
// The error said: plainly, with the browser's reason apart (shown small).
function pdfJsError(err) {
  const e = new Error(navigator.onLine ? 'The PDF reader couldn\u2019t load. Check your connection.' : 'The PDF reader couldn\u2019t load: you\u2019re offline.');
  e.detail = String((err && err.message) || err || '').replace(/\s+/g, ' ').slice(0, 120);
  return e;
}
function loadPdfJs() {
  if (!pdfjsReady) {
    pdfjsReady = (async () => {
      try { return await startPdfJs(); }
      catch (err) {
        // (Once more, from fresh copies, before saying it couldn't.)
        console.warn('PDF.js didn\u2019t start; trying fresh copies:', err);
        if (!(await dropPdfJsCopies().catch(() => false))) throw err;
        return await startPdfJs();
      }
    })().catch(err => {
      pdfjsReady = null;
      console.warn(err);
      throw pdfJsError(err);
    });
  }
  return pdfjsReady;
}
// The page viewer and its editing tools. Its stylesheet is loaded as text
// so its one rule for a ".sidebar" (a PDF.js panel) can be renamed, and its
// icons still load from cdnjs.
function loadPdfViewer() {
  if (!viewerReady) {
    viewerReady = (async () => {
      const lib = await loadPdfJs();
      const files = () => Promise.all([
        // Not the .min.css: its minifier joins some selectors together
        // (":is(.a .b) canvas" becomes ":is(.a.b)canvas"), which breaks page sizing.
        fetch(PDFJS + 'pdf_viewer.css').then(r => (r.ok ? r.text() : '')),
        importPdfViewer(),
      ]);
      // (Once more, from fresh copies, before saying it couldn't.)
      let css, viewerLib;
      try { [css, viewerLib] = await files(); }
      catch (err) {
        console.warn('The PDF viewer didn\u2019t load; trying fresh copies:', err);
        if (!(await dropPdfJsCopies().catch(() => false))) throw pdfJsError(err);
        try { [css, viewerLib] = await files(); } catch (err2) { throw pdfJsError(err2); }
      }
      const style = document.createElement('style');
      style.textContent = css.replace(/\.sidebar(?![\w-])/g, '.pdfjs-sidebar').replace(/url\((['"]?)images[/]/g, 'url($1' + PDFJS + 'images/');
      document.head.appendChild(style);
      return { lib, viewerLib };
    })().catch(err => {
      viewerReady = null;
      throw err;
    });
  }
  return viewerReady;
}

// Downloads use the same kind of short-lived token as the library download.
let tokenCache = null;
// On GitHub Pages: the PDFs of the papers Up next on your reading list,
// and of the publications added most recently (in the inbox too), are
// downloaded ahead, once each, so they open with no
// connection too (sw.js keeps them, with the papers you've opened). A
// little after Linden opens, and again whenever it comes back to the
// screen or online, or the library or reading list changes: an app kept on the home
// screen is mostly resumed, not opened afresh, and a run stops when
// Linden goes to the background. Only with a token already in hand
// (never asking you to sign in for it), and one paper at a time.
// (At most AHEAD_MOST in all, Up next first: well within the 60 papers
// sw.js keeps, so ones fetched ahead aren't pushed out by papers opened
// and fetched again each time Linden comes back.)
const AHEAD = 10, AHEAD_MOST = 30;
let aheadRun = null, aheadTimer = 0;
function fetchAheadSoon(ms) { clearTimeout(aheadTimer); aheadTimer = setTimeout(fetchAhead, ms == null ? 3000 : ms); }
function fetchAhead() {
  if (!aheadRun) aheadRun = fetchAheadNow().catch(() => {}).then(() => { aheadRun = null; refreshSavedSoon(500); });
  return aheadRun;
}
async function fetchAheadNow() {
  // (Trying it out: nothing's kept, so nothing's fetched till it's opened.)
  if (!window.LIBLANDE_PAGES || window.LIBLANDE_TRY || !window.caches || isOffline() || !ENTRIES.length) return;
  const next = readingOrder().filter(x => x.list === 'next').map(x => BYKEY.get(x.key));
  const newest = ENTRIES.slice().sort((a, b) => cmpStr(b.added || '', a.added || '')).filter(e => readablePdfs(e).length).slice(0, AHEAD);
  const list = [...new Set(next.concat(newest))].filter(e => e && readablePdfs(e).length).slice(0, AHEAD_MOST);
  const kept = await caches.open('liblande-papers');
  for (const e of list) {
    const f = readablePdfs(e)[0], url = FILES.key(f.id);
    if (await kept.match(url)) continue;
    if (isOffline() || document.hidden || !tokenCache || Date.now() - tokenCache.at > 50 * 60 * 1000) return;
    const r = await FILES.getWith(f.id, tokenCache.token);
    if (!r.ok) return;
    const bytes = await r.arrayBuffer();
    // (Kept by sw.js on its way here; here, if it isn't running yet.)
    if (!(navigator.serviceWorker && navigator.serviceWorker.controller)) {
      await kept.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/pdf' } }));
    }
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) fetchAheadSoon(); });
window.addEventListener('online', () => fetchAheadSoon(5000));
// A request to Google (Drive, Docs) with this device's token, made again
// with a fresh one if it had run out (401); given up after ms with no
// answer, if given (see fetchWithin; not for a download read as it comes).
async function googleFetch(url, opts = {}, ms) {
  const go = async t => {
    const o = Object.assign({}, opts, { headers: Object.assign({}, opts.headers, { Authorization: 'Bearer ' + t }) });
    return ms ? fetchWithin(url, o, ms) : fetch(url, o);
  };
  let r = await go(await driveToken());
  if (r.status === 401) r = await go(await driveToken(true));
  // (An answer from Drive (not the copy kept here): it can be reached.)
  if (!r.headers.get('X-LibLande-Kept')) {   // keep-name
    window.LIBLANDE_NET_OK_AT = Date.now();
    if (window.LIBLANDE_REACHABLE === false) window.dispatchEvent(new CustomEvent('liblande-net-ok'));
  }
  return r;
}
async function driveToken(fresh) {
  if (!fresh && tokenCache && Date.now() - tokenCache.at < 30 * 60 * 1000) return tokenCache.token;
  const token = await callServer('getToken', !!fresh);
  tokenCache = { token, at: Date.now() };
  return tokenCache.token;
}

// How many pages a PDF has (for the reading list's Length): from a copy
// at hand (in memory, or kept on this device for reading offline), or else
// from Drive just the pieces of the file that say so, a part at a time,
// as PDF.js asks for them (not the whole file).
async function countPdfPages(fl) {
  const task = await openPdfLight(fl);
  try { return (await task.promise).numPages; } finally { task.destroy(); }
}
// (The PDF opened so, as PDF.js's loading task; for its abstract too.)
async function openPdfLight(fl) {
  const lib = await loadPdfJs(), id = fl.id;
  let bytes = recentPdfs.get(id) || null;
  if (!bytes && window.caches) {
    const kept = await caches.match(FILES.key(id)).catch(() => null);
    if (kept) bytes = new Uint8Array(await kept.arrayBuffer());
  }
  if (bytes) return openPdf(lib, { data: bytes.slice(0) });
  const meta = await FILES.metaWith(id, 'size', await driveToken());
  if (!meta.ok) throw new Error(STORE_SHORT() + ' answered ' + meta.status);
  const size = +(await meta.json()).size;
  if (!size) throw new Error('no size');
  const part = async (a, b) => {
    const r = await FILES.getWith(id, await driveToken(), { headers: { Range: 'bytes=' + a + '-' + (b - 1) } });
    if (!r.ok) throw new Error(STORE_SHORT() + ' answered ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  };
  const CHUNK = 65536, tr = new lib.PDFDataRangeTransport(size, await part(0, Math.min(size, CHUNK)));
  tr.requestDataRange = (a, b) => { part(a, b).then(d => tr.onDataRange(a, d)).catch(() => tr.abort && tr.abort()); };
  return openPdf(lib, { range: tr, length: size, rangeChunkSize: CHUNK, disableAutoFetch: true, disableStream: true });
}

// The last few papers opened, kept in memory so reopening or sharing is instant.
const recentPdfs = new Map(), recentMd5 = new Map();
// The PDFs kept in memory, to open again at once: the last three, or fewer
// if they're big (a scanned book can be 30 MB), no more than 60 MB in all
// (but always the last one).
function trimRecentPdfs() {
  let total = 0;
  for (const b of recentPdfs.values()) total += b ? b.byteLength : 0;
  while (recentPdfs.size > 1 && (recentPdfs.size > 3 || total > 60e6)) {
    const k = recentPdfs.keys().next().value, b = recentPdfs.get(k);
    total -= b ? b.byteLength : 0;
    recentPdfs.delete(k); recentMd5.delete(k);
  }
}
// (No answer for this long, or nothing more of it for this long: given
// up, and the copy kept on this device used if there is one.)
const NET_MS = { get first() { return window.LIBLANDE_NET_MS || 25000; }, get stall() { return window.LIBLANDE_NET_MS || 20000; } };
async function getPdfBytes(file, onProgress) {
  if (recentPdfs.has(file.id)) return recentPdfs.get(file.id);
  const url = FILES.key(file.id);
  // (Known to be offline: the copy kept here at once, Drive not tried.)
  const offline = isOffline();
  try { if (offline && window.caches && await caches.match(url).catch(() => null)) throw Object.assign(new Error('offline'), { noAnswer: true }); return await getPdfBytesFrom(url, file, onProgress); } catch (err) {
    const kept = window.caches ? await caches.match(url).catch(() => null) : null;
    if (kept && (err.noAnswer || err instanceof TypeError || err.status === 401)) {
      // (Perhaps older than Drive's: its own checksum goes with it, so a
      // save finds the difference and offers Combine, never writing over
      // Drive's newer copy. Not kept for opening again: Drive's next time.)
      const bytes = new Uint8Array(await kept.arrayBuffer());
      const sum = await caches.match(FILES.sumKey(file.id)).then(x => (x ? x.json() : null)).catch(() => null);
      bytes.keptMd5 = (sum && sum.md5Checksum) || 'kept-copy';
      return bytes;
    }
    throw err;
  }
}
async function getPdfBytesFrom(url, file, onProgress) {
  const stop = window.AbortController ? new AbortController() : null;
  let timer = 0;
  const wait = ms => { clearTimeout(timer); if (stop) timer = setTimeout(() => stop.abort(), ms); };
  const noAnswer = () => { const e = new Error(STORE_NAME() + ' can\u2019t be reached just now (no answer).'); e.noAnswer = true; return e; };
  wait(NET_MS.first);
  let r;
  try { r = await googleFetch(url, stop ? { signal: stop.signal } : {}); } catch (err) { clearTimeout(timer); throw stop && stop.signal.aborted ? noAnswer() : err; }
  if (!r.ok) {
    clearTimeout(timer);
    if (r.status === 401) { const e = new Error('Not signed in to ' + (dbxKind() === 'dropbox' ? 'Dropbox' : 'Google') + ' just now.'); e.status = 401; throw e; }
    throw new Error(r.status === 404
      ? STORE_NAME() + ' can\u2019t find this file any more. It may have been moved or deleted.'
      : STORE_NAME() + ' didn\u2019t send the file (error ' + r.status + ').');
  }
  let bytes;
  const total = Number(r.headers.get('Content-Length')) || 0, keptCopy = !!r.headers.get('X-LibLande-Kept');   // keep-name
  try {
    if (r.body && r.body.getReader) {
      // (Each piece that comes puts the stall off again.)
      const reader = r.body.getReader();
      const parts = [];
      let got = 0;
      for (;;) {
        wait(NET_MS.stall);
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        if (total && onProgress) onProgress(got / total);
      }
      bytes = new Uint8Array(got);
      let at = 0;
      for (const p of parts) { bytes.set(p, at); at += p.length; }
    } else {
      wait(NET_MS.first * 4);
      bytes = new Uint8Array(await r.arrayBuffer());
    }
  } catch (err) { throw stop && stop.signal.aborted ? noAnswer() : err; } finally { clearTimeout(timer); }
  if (keptCopy) {
    const sum = await caches.match(FILES.sumKey(file.id)).then(x => (x ? x.json() : null)).catch(() => null);
    bytes.keptMd5 = (sum && sum.md5Checksum) || 'kept-copy';
    return bytes;
  }
  recentPdfs.set(file.id, bytes);
  refreshSavedSoon();
  trimRecentPdfs();
  return bytes;
}

// "Share to...": the share sheet on iPhone and iPad (PDF Expert, Files,
// Books...), a download on a computer.
// Sent to another app: the share sheet (on a touch screen; for a PDF, on
// a computer too, where the browser has one), or else downloaded. With
// mail ({ subject, text }): the citation with it, as a message's text (in
// Mail, say), and the title as its subject; without a share sheet, the
// file downloaded and the citation copied. With mail 'download': just
// downloaded.
// (refused: what to do if the share sheet won't open, too long after the
// click that asked for it.)
function openIn(bytes, name, type, downloadNote, mail, refused) {
  const file = new File([bytes], name, { type: type || 'application/pdf' });
  const saveCopy = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(downloadNote || 'Downloading ' + name + '. If nothing happens, use ' + STORE_NAME() + ' and its Open in menu.', 5000);
  };
  if (mail === 'download') { saveCopy(); return; }
  const mailNoSheet = () => {
    saveCopy();
    if (navigator.clipboard) navigator.clipboard.writeText(mail.text).then(() => toast(mail.note || 'Downloading ' + name + '; its citation is copied.', 5000)).catch(() => {});
  };
  const canShare = (coarseMQ.matches || !type || mail) && navigator.canShare && navigator.canShare({ files: [file] });
  if (!canShare) { if (mail) mailNoSheet(); else saveCopy(); return; }
  navigator.share(mail ? { files: [file], title: mail.subject, text: mail.text } : { files: [file] }).catch(err => {
    if (err && err.name === 'AbortError') return;
    if (err && err.name === 'NotAllowedError' && refused) { refused(); return; }
    if (mail) mailNoSheet(); else saveCopy();
  });
}

const V = { token: 0, lib: null, viewer: null, bus: null, link: null, doc: null, file: null, entry: null, bytes: null, md5: null,
  dirty: false, drawing: false, saving: null, tool: 'read', selected: false, canUndo: false, canRedo: false, pencil: false };
const PEN_COLORS = [['Black', '#1b1b1b'], ['Red', '#d92d20'], ['Blue', '#1f5fd6'], ['Green', '#138a4b'], ['Orange', '#e8780c']];
const HL_COLORS = [['Yellow', '#FFFF98'], ['Green', '#53FFBC'], ['Blue', '#80EBFF'], ['Pink', '#FFCBE6'], ['Red', '#FF4F5F']];
// Your names for the highlighter's colours (Claim, Objection, Look up):
// one set for everything, kept with your account (hlNames, by the colour's
// own name in lower case). Set in Settings > Appearance, or from the
// highlighter's colours; shown with the colours, on a highlight's toolbar,
// in Annotations (each a filter) and in what's copied or put in notes.
const HL_NAMES = { map: store.get('hlNames', {}) };
const hlNameOf = base => { const n = HL_NAMES.map[String(base || '').toLowerCase()]; return n ? String(n).trim() : ''; };
const hlBaseOfHex = hex => { const e = HL_COLORS.find(([, c]) => nearHex(c.toLowerCase(), String(hex || '').toLowerCase().slice(0, 7))); return e ? e[0] : ''; };
const hlNameHex = hex => hlNameOf(hlBaseOfHex(hex));
// (A colour's label: your name for it, with its own, or its own alone.)
const hlLabel = base => { const n = hlNameOf(base); return n ? n + ' (' + base.toLowerCase() + ')' : base; };
// (Where it's shown beside the colour itself: the name alone.)
const hlShown = base => hlNameOf(base) || base;
function hlNamesMerge(prefs) {
  const m = prefs && prefs.hlNames;
  if (!m || typeof m !== 'object' || JSON.stringify(m) === JSON.stringify(HL_NAMES.map)) return;
  HL_NAMES.map = m;
  store.set('hlNames', m);
  hlNamesChanged();
}
function hlNamesSet(m) {
  HL_NAMES.map = m;
  store.set('hlNames', m);
  if (gs) sendPrefs({ hlNames: m });
  hlNamesChanged();
}
// (Shown again wherever they show.)
function hlNamesChanged() {
  hlNamesForm();
  if ($('#vpPanel') && !$('#vpPanel').hidden) optionsShow();
  if (typeof SIDE !== 'undefined' && V.doc && sideOpen() && SIDE.tab === 'marks') { SIDE.marks = null; showMarks(true); }
}
// Settings > Appearance: a box for each colour.
function hlNamesForm() {
  const box = $('#hlNames');
  if (!box) return;
  if (!box.children.length) {
    box.innerHTML = HL_COLORS.map(([n, c]) => `<label class="hl-name"><i style="--sw:${c}" aria-hidden="true"></i><input type="text" data-hl-name="${n.toLowerCase()}" placeholder="${n}" maxlength="24" autocomplete="off" spellcheck="false" aria-label="Name for ${n.toLowerCase()}"></label>`).join('');
    box.addEventListener('change', ev => {
      const inp = ev.target.closest('[data-hl-name]');
      if (!inp) return;
      const m = Object.assign({}, HL_NAMES.map), v = inp.value.trim().replace(/\s+/g, ' ');
      if (v) m[inp.dataset.hlName] = v; else delete m[inp.dataset.hlName];
      hlNamesSet(m);
    });
  }
  box.querySelectorAll('[data-hl-name]').forEach(inp => { if (document.activeElement !== inp) inp.value = hlNameOf(inp.dataset.hlName); });
}
hlNamesForm();
const PEN_SIZES = [1, 2, 4];
const MARK = {
  penColor: store.get('penColor', PEN_COLORS[0][1]),
  penSize: store.get('penSize', 2),
  hlColor: store.get('hlColor', HL_COLORS[0][1]),
  // The highlighter: 'text' highlights the words dragged across, 'free' draws.
  hlMode: store.get('hlMode', 'text'),
  // The markup tool's kind: highlight, free (highlight), underline, strike.
  markKind: store.get('hlMode', 'text') === 'free' ? 'free' : 'highlight',
  // The underline button's kind: underline or strike.
  lineKind: store.get('lineKind', store.get('markKind', '') === 'strike' ? 'strike' : 'underline'),
  lineColor: store.get('lineColor', '#d92d20'),
  textColor: store.get('textColor', PEN_COLORS[0][1]),
  textSize: store.get('textSize', 14),
  // The eraser: 'part' rubs out bits of strokes, 'whole' removes strokes;
  // its radius in screen pixels.
  eraserMode: store.get('eraserMode', 'part'),
  eraserSize: store.get('eraserSize', 12),
};

// Messages over the page, optionally with buttons: [[label, action, keep],
// ...] (keep: the message stays after), and a detail in small type.
function vStatus(msg, isError, actions, detail) {
  const el = $('#vStatus');
  el.hidden = !msg;
  el.classList.toggle('err', !!isError);
  if (!msg) { el.replaceChildren(); return; }
  el.innerHTML = esc(msg) + (detail ? `<small class="v-status-why">${esc(detail)}</small>` : '') + (isError && V.file && !actions ? `<br><a href="${esc(driveUrl(V.file))}" target="_blank" rel="noopener">Open it in ${STORE_NAME()} instead</a>` : '') +
    (actions ? `<div class="v-status-acts">` + actions.map((a, i) => `<button type="button" class="btn${i === 0 ? ' primary' : ''}" data-act="${i}">${esc(a[0])}</button>`).join('') + `</div>` : '');
  if (actions) {
    el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
      if (!actions[+b.dataset.act][2]) vStatus('');
      const fn = actions[+b.dataset.act][1];
      if (fn) fn();
    }));
  }
}

// fetch, given up after ms with no answer, its (small) reply read within
// the same time (an iPad can leave a request under way when Linden goes
// to the background with none, ever, and every later save would wait
// behind it). Given up, it fails as a lost connection does, so a save
// keeps the changes on this device; err.noAnswer says so.
async function fetchWithin(url, opts, ms) {
  if (!window.AbortController) return fetch(url, opts);
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
  try {
    const r = await fetch(url, Object.assign({}, opts, { signal: stop.signal }));
    const body = await r.arrayBuffer();
    return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
  } catch (err) {
    if (stop.signal.aborted) { const e = new Error(STORE_NAME() + ' can\u2019t be reached just now (no answer).'); e.noAnswer = true; throw e; }
    throw err;
  } finally { clearTimeout(timer); }
}
async function pdfMd5(file) {
  const r = await FILES.meta(file.id, 'md5Checksum', 45 * 1000);
  if (!r.ok) return null;
  return (await r.json()).md5Checksum || null;
}

// Is some of page n on screen?
function pageInView(n) {
  const pv = V.viewer && V.viewer.getPageView(n - 1), sc = $('#vScroll');
  if (!pv || !pv.div || !sc) return false;
  const r = pv.div.getBoundingClientRect(), b = sc.getBoundingClientRect();
  return r.bottom > b.top + 40 && r.top < b.bottom - 40;
}
function ensureViewer(lib, VL) {
  if (V.viewer) return;
  const bus = new VL.EventBus();
  const link = new VL.PDFLinkService({ eventBus: bus, externalLinkTarget: VL.LinkTarget ? VL.LinkTarget.BLANK : 2 });
  // (The find controller goes to a match's page only when none of it is on
  // screen, and leaves the match itself to revealFindMatch, which scrolls
  // only when it's out of sight: so going from one match to the next, both
  // in view, doesn't move the page.)
  const findLink = Object.create(link, { page: { get: () => link.page, set: n => { if (!pageInView(n) && !srchQuiet()) link.page = n; } } });
  const findController = new VL.PDFFindController({ linkService: findLink, eventBus: bus });
  findController.scrollMatchIntoView = function () { this._scrollMatches = false; };
  const viewer = new VL.PDFViewer({
    container: $('#vScroll'), viewer: $('#vPages'), eventBus: bus, linkService: link, findController,
    annotationEditorMode: lib.AnnotationEditorType.NONE,
    annotationEditorHighlightColors: HL_COLORS.map(([n, c]) => n.toLowerCase() + '=' + c).join(','),
    // Draw pages with the graphics card, as Firefox's own viewer does (the
    // viewer component defaults to drawing in software).
    enableHWA: true,
    // A page is drawn whole at most this big (the most iOS allows one
    // canvas; bigger ones fail to draw; and on a computer, enough: each is
    // up to 64 MB); zoomed in further, PDF.js draws the part on screen
    // sharply on top.
    maxCanvasPixels: 2 ** 24,
    enableDetailCanvas: true,
    // Our own comment box (PDF.js asks the viewer for one).
    commentManager,
  });
  link.setViewer(viewer);
  bus.on('pagesinit', () => {
    cmFit();
    viewer.currentScaleValue = (V.restore && V.restore.scale) || (coarseMQ.matches ? 'page-width' : 'auto');
    cmNarrow();
    // (A page to open at, with no scroll position: as from another device.)
    const r = V.restore;
    if (r && r.top == null && r.page) viewer.scrollPageIntoView({ pageNumber: Math.min(r.page, viewer.pagesCount) });
  });
  // A tab's paper comes back where it was.
  bus.on('pagesloaded', () => {
    const r = V.restore;
    V.restore = null;
    if (r && r.top != null) { const sc = $('#vScroll'); sc.scrollTop = r.top; sc.scrollLeft = r.left || 0; }
    // (Pages of other sizes than the first have moved it: there again,
    // unless you've scrolled or gone elsewhere since: see below.)
    else if (r && r.page && !viewer.hasEqualPageSizes && !r.moved) viewer.scrollPageIntoView({ pageNumber: Math.min(r.page, viewer.pagesCount) });
  });
  bus.on('scalechanging', e => {
    $('#vZoomLevel').textContent = Math.round(e.scale * 100) + '%';
    fitShown(e.presetValue);
  });
  const findCount = (mc, state) => {
    const el = $('#vFindCount');
    const q = $('#vFindInput').value.trim();
    const none = !!q && state === 1;
    el.classList.toggle('none', none);
    el.textContent = !q ? '' : none ? 'Not found' : mc && mc.total ? (mc.current || 1) + ' of ' + mc.total + (mc.total >= 1000 ? '+' : '') : state === 3 ? 'Searching\u2026' : '';
    // (Nothing found in a scan: it has no text to find, until it's made
    // searchable.)
    $('#vFindOcr').hidden = !(none && V.scan && !OCR.file);
  };
  bus.on('updatefindmatchescount', e => findCount(e.matchesCount));
  bus.on('updatefindcontrolstate', e => { findCount(e.matchesCount, e.state); revealFindMatch(); if (e.state !== 3) srchSyncCur(); });
  // (Searching marks: what's lit in each page as it's drawn or its matches change; see srchMarkPaint.)
  bus.on('textlayerrendered', srchMarkSoon);
  bus.on('updatetextlayermatches', srchMarkSoon);
  bus.on('pagechanging', e => {
    pageShown(e.pageNumber, viewer.pagesCount);
    markCurrentThumb(true);
    railSoon();
    if (RAIL.lastPage && e.pageNumber !== RAIL.lastPage) showPagePill(e.pageNumber, viewer.pagesCount);
    RAIL.lastPage = e.pageNumber;
    noteProgress(e.pageNumber, viewer.pagesCount);
    notePosition(e.pageNumber);
    if (AWAY && ++AWAY.turns >= 3) { AWAY = null; if (FAR) FAR.done = true; showBack(); }
  });
  bus.on('pagerendered', e => { if (SPLIT.n === e.pageNumber) splitLine(); });
  bus.on('pagesloaded', e => {
    // (Search kept open as the same paper opened again: run on its text now.)
    if (SRCH.again && fsideOpen()) { SRCH.again = false; SRCH.pages = null; SRCH.doc = null; if (SRCH.q.trim().length > 1) { $('#vFindInput').value = SRCH.q.trim(); runFind(''); srchRun(); } }
    pageShown(viewer.currentPageNumber, e.pagesCount); RAIL.lastPage = viewer.currentPageNumber; railSoon();
    V.endPage = 0;
    endPageFor(V.doc, V.file).catch(err => console.warn('Where the references start:', err));
    ocrNotice(V.doc, V.file).catch(err => console.warn('Is it a scan:', err));
    highlighterFor(V.doc, V.file).catch(() => {});
  });
  // (Zoomed, a marquee's box would be round something else.)
  bus.on('scalechanging', () => { railSoon(); if (REGION.rect) hideRegionMenu(); });
  // (PDF.js 6 calls it editingstateschanged; 5, annotationeditorstateschanged.)
  const onEditingStates = e => {
    if (e.details && e.details.hasSelectedEditor) { setTimeout(toolbarAtTap, 0); setTimeout(toolbarAtTap, 120); }
    const d = e.details || {};
    V.selected = !!d.hasSelectedEditor; V.canUndo = !!d.hasSomethingToUndo; V.canRedo = !!d.hasSomethingToRedo;
    // (Nothing picked, however it was put down -- Add to notes, another
    // tool, Esc: no toolbar, glow or box left on a drawing.)
    if (!V.selected) setTimeout(() => { if (!V.selected && document.querySelector('#vPages .bar-on, #vPages .ll-boxed')) showBar(null); }, 0);
    refreshAllPins();
    // PDF.js selects a highlight as soon as it's made; show just the
    // highlight instead. (Clicking an existing one still selects it.)
    // Nothing is picked up while the eraser is on (a pen stroke PDF.js
    // finishes just after the switch comes selected).
    if (d.hasSelectedEditor && V.tool === 'eraser' && V.ui) setTimeout(() => { if (V.tool === 'eraser' && V.ui) V.ui.unselectAll(); }, 0);
    if (d.hasSelectedEditor && V.newHighlight && V.ui) {
      V.newHighlight = false;
      setTimeout(() => { if (V.ui) V.ui.unselectAll(); }, 0);
    }
    paletteState();
  };
  bus.on('annotationeditorstateschanged', onEditingStates);
  bus.on('editingstateschanged', onEditingStates);
  bus.on('annotationeditormodechanged', () => { applyMarkParams(); refreshAllPins(); modeSettle(); });
  // (No more pages drawn ahead than PDF.js's own next one: drawing more
  // ahead slowed Safari to seconds a page after each jump, as to a find
  // result, against a tenth of a second without. The blurry copies cover
  // the pages further on; see SOFT.)
  bus.on('pagerendered', e => { refreshPins(e.pageNumber); ribbonFor(e.pageNumber); proofSoon(); });
  // (The blurry copies around where you are.)
  bus.on('pagerendered', () => softSoon());
  bus.on('pagechanging', () => softSoon());
  // (Related, for this page: the page's words, as you turn to it.)
  bus.on('pagechanging', () => { if (sideOpen() && SIDE.tab === 'related') relPageSoon(); });
  bus.on('pagesloaded', () => softSoon(400));
  bus.on('annotationlayerrendered', e => { sectionLines(e.pageNumber); decorateLines(); });
  bus.on('annotationeditoruimanager', e => { V.ui = e.uiManager; watchChanges(V.ui); });
  // A jump to a page (a link, the outline, a bookmark) lands below the bars
  // at the top while they're showing.
  const scrollTo = viewer.scrollPageIntoView.bind(viewer);
  // (PDF.js calls it too as the pages change size, to stay where they
  // are: no jump. Then the line just under the bars stays there; taking
  // the bars off as well, the page slid down a little each time. Zoomed
  // about a point, as by a pinch, PDF.js keeps that point itself.)
  let scaleWas = 0;
  viewer.scrollPageIntoView = params => {
    // (A link to a part of a page ("FitR"), or with a zoom of its own, goes
    // there and leaves the zoom: it fitted that part, and the page no longer
    // fitted the window when it was turned.)
    const d = params && params.destArray, kind = d && d[1] && d[1].name;
    if (kind === 'FitR') params = Object.assign({}, params, { destArray: [d[0], { name: 'XYZ' }, d[2], d[5], null] });
    else if (kind === 'XYZ' && d[4] && ['auto', 'page-width', 'page-fit'].includes(viewer.currentScaleValue)) params = Object.assign({}, params, { destArray: [d[0], d[1], d[2], d[3], null] });
    const bars = barsNow(), loc = viewer._location, a = params && params.destArray;
    const same = !!(a && loc && params.allowNegativeOffset && a[1] && a[1].name === 'XYZ' && a[4] === null && params.pageNumber === loc.pageNumber && a[2] === loc.left && a[3] === loc.top);
    const resized = same && scaleWas && scaleWas !== viewer.currentScale;
    scrollTo(params);
    if (!resized) $('#vScroll').scrollTop -= bars;
    else if (!V.zoomAt) {
      // (Worked out whole, not added to where PDF.js left it: at the top of
      // the paper that's cut short at 0, and the page crept up.)
      const pv = viewer.getPageView(params.pageNumber - 1), sc = $('#vScroll');
      const y = pv.viewport.convertToViewportPoint(loc.left, loc.top)[1];
      sc.scrollTop += pv.div.getBoundingClientRect().top + pv.div.clientTop - sc.getBoundingClientRect().top + y + bars * (viewer.currentScale / scaleWas - 1);
    }
  };
  bus.on('scalechanging', e => { scaleWas = e.scale; });
  // A link tapped on the page (not the outline) asks where to show its
  // destination first (see LINKTAP); on a phone, it goes there.
  const goTo = link.goToDestination.bind(link);
  link.goTo = goTo;
  link.goToDestination = dest => {
    const tap = LINKTAP.at;
    LINKTAP.at = null;
    if (tap) { linkChoice(dest, tap); return Promise.resolve(); }
    return goTo(dest);
  };
  Object.assign(V, { lib, viewer, bus, link, VL, find: findController });
}
// A page's highlights, together: among themselves each covers those under
// it (the smaller on top, or the newer of two of a size, in its own
// colour: a blue word stays blue as a yellow highlight is made longer over
// it), and together they're blended onto the page, so its words show
// through. (PDF.js puts each straight on the page, blended onto it and on
// those under it, so blue on yellow came out green.) They're moved into a
// layer of their own as PDF.js adds them; PDF.js keeps hold of each, so
// it still finds, changes and removes them there.
function hlGroup(svg) {
  const wrap = svg.parentElement;
  if (!wrap || !wrap.classList.contains('canvasWrapper')) return;
  let g = wrap.querySelector(':scope > .ll-hls');
  if (!g) {
    g = document.createElement('div');
    g.className = 'll-hls';
    // (After the last canvas: PDF.js's sharper one for a close zoom goes
    // in after the page's own, and would hide them.)
    const canvas = [...wrap.querySelectorAll(':scope > canvas')].pop();
    if (canvas) canvas.after(g); else wrap.prepend(g);
  }
  const size = v => { const b = v.getBoundingClientRect(); return b.width * b.height; }, own = size(svg);
  g.insertBefore(svg, [...g.children].find(v => size(v) < own * 0.98) || null);
}
const HL_GROUPER = new MutationObserver(list => {
  for (const m of list) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.matches('svg.highlight')) hlGroup(n);
    else if (n.matches('.canvasWrapper, .page')) n.querySelectorAll('.canvasWrapper > svg.highlight').forEach(hlGroup);
  }
});
['#vPages', '#vPeekPages'].forEach(sel => { if ($(sel)) HL_GROUPER.observe($(sel), { childList: true, subtree: true }); });

// Every page PDF.js counts as on screen drawn (or none to draw).
function screenDrawn() {
  const v = V.viewer;
  if (!v || !v._getVisiblePages) return true;
  return v._getVisiblePages().views.every(x => !x.view || x.view.renderingState === 3);
}
// Blurry copies: a small picture of each page near where you are (about
// 400 dots wide, kept as a JPEG of some 40 KB), shown under the page until
// its sharp drawing is there. Scrolling fast, pages go by soft instead of
// blank. Drawn one at a time, nearest first, only while no page is being
// drawn sharply; let go of once you're far away. (PDF.js keeps what it
// read of a page, so drawing it sharply later is quicker too.)
const SOFT = { doc: null, pics: new Map(), busy: false, timer: 0 };
function softSoon(ms) { clearTimeout(SOFT.timer); SOFT.timer = setTimeout(softNext, ms == null ? 150 : ms); }
function softShow(i, url) {
  const pv = V.viewer && V.viewer.getPageView(i);
  if (!pv || !pv.div) return;
  pv.div.classList.toggle('ll-soft', !!url);
  if (url) pv.div.style.setProperty('--ll-soft', 'url("' + url + '")'); else pv.div.style.removeProperty('--ll-soft');
}
function softDrop(i) {
  const s = SOFT.pics.get(i);
  if (!s) return;
  URL.revokeObjectURL(s.url);
  SOFT.pics.delete(i);
  softShow(i, null);
}
async function softNext() {
  const v = V.viewer, doc = V.doc;
  if (!v || !doc || SOFT.busy || !v.pagesCount) return;
  if (SOFT.doc !== doc) {
    for (const s of SOFT.pics.values()) URL.revokeObjectURL(s.url);
    SOFT.pics.clear();
    SOFT.doc = doc;
  }
  // (A scan's pages are pictures, slow to read and big once read: just
  // the few nearest.)
  const n = v.pagesCount, cur = v.currentPageNumber - 1, near = V.scan ? 4 : coarseMQ.matches ? 12 : 15;
  const turn = i => { const pv = v.getPageView(i); return pv ? (pv.rotation + pv.pdfPageRotate) % 360 : 0; };
  for (const [i, s] of [...SOFT.pics]) if (Math.abs(i - cur) > near + 3 || s.turn !== turn(i)) softDrop(i);
  if (document.hidden) return;
  // (Not until the pages on screen are drawn, either.)
  if (!screenDrawn()) { softSoon(300); return; }
  for (let i = 0; i < n; i++) {
    const pv = v.getPageView(i);
    if (pv && pv.renderingState === 1) { softSoon(300); return; }
  }
  let next = -1;
  for (let k = 0; k <= near && next < 0; k++) {
    for (const i of k ? [cur + k, cur - k] : [cur]) if (i >= 0 && i < n && !SOFT.pics.has(i)) { next = i; break; }
  }
  if (next < 0) return;
  SOFT.busy = true;
  let c;
  try {
    const page = await doc.getPage(next + 1), r = turn(next);
    const one = page.getViewport({ scale: 1, rotation: r });
    const vp = page.getViewport({ scale: Math.min(1.5, 400 / one.width), rotation: r });
    c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp, background: 'white' }).promise;
    // What PDF.js read to draw it (its pictures, decoded, among them) let
    // go of, unless the page is drawn, or being drawn, on screen: as PDF.js
    // does for pages it no longer shows. Kept, each page with a copy held
    // all of it, and memory ran out.
    const pv = v.getPageView(next);
    if (!pv || pv.renderingState === 0) page.cleanup();
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.7));
    if (blob && SOFT.doc === doc && V.doc === doc) {
      const url = URL.createObjectURL(blob);
      SOFT.pics.set(next, { url, turn: r });
      softShow(next, url);
    }
  } catch (err) {
    if (SOFT.doc === doc) SOFT.pics.set(next, { url: '', turn: turn(next) });
  } finally {
    if (c) c.width = c.height = 0;
    SOFT.busy = false;
  }
  if (V.doc === doc) softSoon(30);
}

// (Something pressed or scrolled while a paper's pages are still loading.)
['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(k => window.addEventListener(k, () => { if (V.restore) V.restore.moved = true; }, { capture: true, passive: true }));
async function openReader(entry, file, pos) {
  const my = ++V.token;
  $('#viewer').classList.remove('start');
  $('#vSideBtn').disabled = false;
  $('#vStart').hidden = true;
  TAKEN.clear();
  $('#viewer').classList.remove('bars-hidden');
  V.restore = pos && (pos.top != null || pos.page) ? { page: pos.page, scale: pos.scale, top: pos.top, left: pos.left } : null;
  if (SPLIT.n && !SPLIT.busy) splitEnd();
  const samePaper = !!(V.file && file && V.file.id === file.id);
  if (!samePaper) FAR = null;
  Object.assign(V, { entry, file, bytes: null, md5: null, stale: null, scan: false, dirty: false, drawing: false, selected: false, canUndo: false, canRedo: false, pageLabels: undefined, quotePages: null, quoteFonts: null });
  hideQuote();
  $('#vTitle').textContent = entry.f.title || file.n;
  $('#vDrive').href = driveUrl(file);
  syncReaderRL();
  ibBar();
  rvBar();
  pageShown(0, 0);
  $('#vFind').hidden = true;
  // (Search, for the paper before: put away; the sidebar it stood in for,
  // kept as it is. The same paper opened again, as after it's made
  // searchable: search kept, and run again once it's open; see SRCH.again.)
  if (!$('#vFSide').hidden && !samePaper) { FS.hidSide = false; toggleFSide(false); }
  if (!samePaper) $('#viewer').classList.remove('srch-marks');
  SRCH.again = samePaper && !$('#vFSide').hidden;
  $('#vFindBtn').setAttribute('aria-pressed', 'false');
  $('#vFindCount').textContent = '';
  const fromLibrary = $('#viewer').hidden;
  $('#viewer').hidden = false;
  if (fromLibrary) sideSweep(true);
  resetSide();
  clearBack();
  resetBookmarks();
  autoReset();
  V.savedSinceOpen = false;
  toggleSide(!sidePhone() && store.get('readerSide', false));
  // (There as the paper opened, not opened since: see panelBack.)
  SIDE.at = 0;
  showPalette();
  setTool('read');
  saveUI();
  $('#vClose').focus();
  vStatus('Downloading the paper\u2026');
  try {
    // (Drive's checksum asked for alongside, not first: offline, or Drive
    // slow, the copy kept on this device opens without waiting for it.)
    const md5P = gs && !isOffline() ? pdfMd5(file).catch(() => null) : Promise.resolve(null);
    const { lib, viewerLib } = await loadPdfViewer();
    let md5 = null;
    if (recentPdfs.has(file.id)) { md5 = await md5P; if (md5 && recentMd5.get(file.id) !== md5) recentPdfs.delete(file.id); }
    const bytes = await getPdfBytes(file, f => { if (my === V.token) vStatus('Downloading the paper\u2026 ' + Math.round(f * 100) + '%'); });
    // (The copy kept on this device, Drive not answering: its checksum, not Drive's.)
    if (bytes.keptMd5) md5 = bytes.keptMd5;
    else { md5 = md5 || await md5P; if (md5) recentMd5.set(file.id, md5); }
    if (my !== V.token) return;
    // Changes kept on this device and never uploaded: opened with them,
    // if the PDF on Drive is still the one they were made to (or you said
    // to use them anyway); otherwise you're asked.
    let kept = null, clash = null;
    if (gs) {
      const j = await JOURNAL.load(file.id).catch(() => null);
      if (my !== V.token) return;
      if (j && j.bytes) {
        if (!md5 || j.base === md5 || JOURNAL_USE.has(file.id)) kept = j;
        else clash = j;
      }
      JOURNAL_USE.delete(file.id);
    }
    let data = kept ? new Uint8Array(kept.bytes) : bytes;
    vStatus('Opening\u2026');
    // PDF.js takes over the buffer it's given, so hand it a copy.
    let doc = await openPdf(lib, { data: data.slice(0), enableHWA: true }).promise;
    if (my !== V.token) { closePdf(doc); return; }
    // September's underlines and strike-throughs made real (see
    // oldLineMarks): the paper opened again, with them. (Not in the tests,
    // unless one asks: a test paper has a stroke like them.)
    let oldLines = 0;
    const seenKey = file.id + ':' + (md5 || data.length);
    if (gs && !kept && !OLD_LINES_SEEN.has(seenKey) && (!window.LIBLANDE_TEST || window.LIBLANDE_OLD_LINES) && mayHaveOldLines(data)) {
      try {
        const found = await oldLineMarks(doc);
        if (found.length) {
          const r = await convertOldLines(data, found);
          if (r.n && my === V.token) {
            // (The new one opened before the first is closed, as when
            // switching papers: they share PDF.js's worker.)
            const next = await openPdf(lib, { data: r.bytes.slice(0), enableHWA: true }).promise;
            closePdf(doc);
            doc = next; data = r.bytes; oldLines = r.n;
          }
        }
      } catch (err) { console.warn('Old underlines:', err); }
      if (my !== V.token) { closePdf(doc); return; }
      if (!oldLines) { OLD_LINES_SEEN.add(seenKey); store.set('oldLinesSeen', [...OLD_LINES_SEEN].slice(-400)); }
    }
    V.bytes = data; V.md5 = md5; V.openBytes = data;
    ensureViewer(lib, viewerLib);
    // The copy of the paper shown before (as when it's opened again after
    // pages were turned or split): closed once this one is in its place,
    // or it stays in memory, with every page's pictures.
    const before = V.doc !== doc ? V.doc : null;
    V.doc = doc;
    prsHook(doc);
    PRESS.file = null; TURN.file = null;
    prsRead(data).then(map => { if (map.turn.size && V.doc === doc) { TURN.file = { doc, map: map.turn }; TURN.any = true; } if (map.size && V.doc === doc) { PRESS.file = { doc, map }; PRESS.any = true; prsSoon(); } }).catch(err => console.warn(err));
    // (Which file it is: V.file can change before V.doc does.)
    V.docOf = file.id;
    // (PDF.js 6 counts the PDF's own marks as changes when it puts them on
    // a page again, as after an upload: a change that leaves the marks as
    // they were saved isn't one, and the count starts again, so the next
    // real change is noticed.)
    V.savedMarks = storageHash(doc);
    doc.annotationStorage.onSetModified = () => {
      if (doc !== V.doc) return;
      V.dirty = true; saveUI();
      setTimeout(() => {
        if (doc !== V.doc || V.saving || LOCAL.making) return;
        if (storageHash(doc) !== V.savedMarks) return;
        doc.annotationStorage.resetModified();
        V.dirty = false;
        // (Putting them back also counts as a step for Undo, which started
        // the auto-save clock: nothing to upload.)
        if (!V.bmDirty && !V.drawing) { clearTimeout(AUTO.timer); AUTO.first = AUTO.last = 0; }
        saveUI();
      }, 0);
    };
    doc.annotationStorage.onResetModified = () => { if (doc === V.doc && !LOCAL.making) { V.dirty = false; saveUI(); } };
    pinsReset();
    proofReset();
    const bmLoaded = loadBookmarks(doc);
    // (Where you left it on another device, more lately: offered, once its
    // pages are laid out at this device's own place for it, and kept till
    // then (see FAR). A paper with no place here opened at the latest one:
    // the way back to page 1 offered instead.)
    const latest = !!(pos && pos.latest), far = latest ? null : elsewhere(file.id);
    if (!far) FAR = null;
    else if (!FAR) {
      FAR = { file: file.id };
      // (Time on its pages from before doesn't count as reading here now.)
      if (DWELL.key === entry.k) DWELL.acc = new Map();
    }
    V.viewer.setDocument(doc);
    V.link.setDocument(doc);
    if (before) closePdf(before);
    if (far || (latest && !samePaper)) {
      const once = () => {
        V.bus.off('pagesinit', once);
        setTimeout(() => {
          if (V.doc !== doc) return;
          const here = (V.restore && V.restore.page) || V.viewer.currentPageNumber;
          if (latest) {
            if (here === 1) return;
            AWAY = { page: 1, start: true, turns: 0 };
            showBack();
            return;
          }
          // (Got there already.)
          if (!FAR) return;
          const page = Math.min(far.page, doc.numPages);
          if (page === here) { farOver(); return; }
          FAR.page = here;
          if (FAR.done) return;
          AWAY = { page, name: far.name, turns: 0 };
          showBack();
        }, 400);
      };
      V.bus.on('pagesinit', once);
    }
    closeLinkMenu(); PEEK.token++;
    // (A draft's report, shown below its page as it was opened, stays.)
    if (!(rpAtBottom() && V.entry && V.entry.review && RP.id === V.entry.review.id)) $('#vPeek').hidden = true;
    peekForget();
    vStatus('');
    if (kept) {
      bmLoaded.then(() => {
        if (doc !== V.doc) return;
        BM.pages = new Set(kept.bm || []);
        V.bmDirty = !sameSet(BM.pages, BM.saved);
        allRibbons();
        V.dirty = true;
        saveUI();
        autoSaveSoon(5000);
      });
      toast('Your marks from ' + new Date(kept.at).toLocaleString() + ' that hadn\u2019t reached ' + STORE_NAME() + ' are back' +
        (!isOffline() ? ', and are being saved to it.' : ' (kept on this device until you\u2019re online).'), 6000);
    } else if (oldLines) {
      // (To be saved: the paper as it now is, with the real ones.)
      bmLoaded.then(() => {
        if (doc !== V.doc) return;
        V.dirty = true;
        saveUI();
        autoChanged();
      });
      toast(oldLines + (oldLines === 1 ? ' underline or strike-through' : ' underlines and strike-throughs') +
        ' drawn as pen strokes by an earlier Linden ' + (oldLines === 1 ? 'is' : 'are') + ' now real, as other apps show them. Saved with the paper.', 7000);
    }
    if (clash) {
      vStatus('Marks you made on this device (' + new Date(clash.at).toLocaleString() + ') never reached ' + STORE_NAME() + ', and the PDF there has changed since.', false,
        [['Use my marks', () => { JOURNAL_USE.add(file.id); openReader(entry, file, spot()); }],
          ['Discard them', () => { forgetKept(file.id).catch(() => {}); vStatus(''); }], ['Decide later', null]]);
    }
    if (sideOpen()) showSideTab(SIDE.tab);
  } catch (err) {
    if (my !== V.token) return;
    // Offline, a request that couldn't be made (the browser's own words for
    // it are no help): said plainly.
    const net = /load failed|failed to fetch|networkerror|respondwith|network connection/i.test(errText(err));
    // (With Try again: the paper opened afresh; and Google Drive's own
    // viewer, online.)
    const acts = [['Try again', () => openReader(entry, file, pos)]];
    if (!isOffline() && !window.LIBLANDE_TRY) acts.push(['Open in ' + STORE_NAME(), () => window.open(driveUrl(file), '_blank', 'noopener'), true]);
    if (net && isOffline()) {
      vStatus(SAVED.has(file.id) ? 'Not available offline yet. Open it once online.'
        : 'You\u2019re offline, and this paper isn\u2019t on this device. Open it once online.', true, acts);
    } else vStatus(errText(err), true, acts, err && err.detail);
  }
}

// Closing saves any new markup first; if that fails the paper stays open.
// Save everything now (before switching tabs or leaving the viewer).
async function saveNow() {
  clearTimeout(AUTO.timer);
  // (A comment being written goes with the rest.)
  commentCommit();
  for (let i = 0; i < 4 && (V.dirty || V.bmDirty || V.drawing || V.saving); i++) {
    const r = await saveMarkup();
    if (!r || r === 'kept') return r;
  }
  return true;
}
// The reader stays ready for 2 minutes in the library (so going back is
// instant), then is put away (see .dormant); so is it when you switch to
// another app. Shown again, it lays out its pages afresh, at the same
// place (put away, the scroll area forgets where it was).
(() => {
  const v = $('#viewer');
  let timer = 0, was = null;
  const sleep = () => {
    if (!v.hidden || v.classList.contains('dormant')) return;
    was = V.viewer && V.doc ? { at: spot(), file: V.file } : null;
    v.classList.add('dormant');
  };
  new MutationObserver(() => {
    clearTimeout(timer);
    if (v.hidden) timer = setTimeout(sleep, 2 * 60 * 1000);
    else if (v.classList.contains('dormant')) {
      v.classList.remove('dormant');
      const back = was;
      was = null;
      requestAnimationFrame(() => {
        if (v.hidden || !V.viewer || !V.doc) return;
        refit();
        V.viewer.update();
        if (back && back.file === V.file) goSpot(back.at);
      });
    }
  }).observe(v, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('visibilitychange', () => { if (document.hidden) sleep(); });
})();
// Back to the library, with the papers left open: at once, saving any
// changes in the background (the paper stays open, so nothing is lost if
// that fails; you're told, and can come back to it).
// Between the library and the reader on a computer, with the library's
// sidebar a column beside the list: going to the reader, the column folds
// shut (the list sliding left, as the sidebar button folds it), and the
// reader is there as it closes; going back, the library is there at once
// and the column opens again. (Not with the sidebar folded or sliding
// over, on a phone, or with less motion asked for.)
const LESS_MOTION = matchMedia('(prefers-reduced-motion: reduce)');
function sideColumnWidth() {
  if (!motionOK() || app.classList.contains('side-collapsed')) return 0;
  const s = document.querySelector('.sidebar');
  if (!s || getComputedStyle(s).position === 'fixed') return 0;
  const r = s.getBoundingClientRect();
  return r.width > 40 && r.left > -2 ? Math.round(r.width) : 0;
}
const motionOK = () => !phoneMQ.matches && !LESS_MOTION.matches && !!app.animate;
const EASE = 'cubic-bezier(.2, .7, .3, 1)';
// The library's switch between its halves: its white thumb sliding from
// Library to Reader (or back), the words taking the thumb's colour as it
// arrives. Drawn inside the switch, over its track and under its words.
// Returns a tidying-up, for when the reader covers it.
function switchSlide(toReader, ms) {
  const pair = $('#readerBtn'), libTab = $('#modeLib'), sw = $('#readerPair');
  if (!sw || !libTab || pair.offsetParent === null || libTab.offsetParent === null) return Promise.resolve(() => {});
  const box = sw.getBoundingClientRect();
  const at = el => { const r = el.getBoundingClientRect(); return { left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height }; };
  const from = toReader ? at(libTab) : at(pair), to = toReader ? at(pair) : at(libTab);
  const hl = document.createElement('div');
  hl.className = 'sw-slide';
  Object.assign(hl.style, { top: from.top + 'px', height: from.height + 'px', left: from.left + 'px', width: from.width + 'px' });
  sw.classList.add('sliding');
  sw.classList.toggle('to-reader', toReader);
  sw.prepend(hl);
  // (Eased in and out, so it's seen to travel, not jump.)
  const a = hl.animate({ left: [from.left + 'px', to.left + 'px'], width: [from.width + 'px', to.width + 'px'] }, { duration: ms, easing: 'cubic-bezier(.45, 0, .25, 1)', fill: 'forwards' });
  const tidy = () => { hl.remove(); sw.classList.remove('sliding', 'to-reader'); };
  return new Promise(done => { let over = false; const end = () => { if (over) return; over = true; done(tidy); }; a.finished.then(end, end); setTimeout(end, ms + 250); });
}
// Going to the reader: the switch first, then the column folds, then the
// reader is there. Back: the library is there with its column folded,
// the switch slides back, then the column opens.
async function sideSweep(opening, toReviews) {
  if (!motionOK()) return;
  // (Over Reviews, or back to it: its own switch and sidebar.)
  if (opening ? !$('#reviews').hidden : toReviews) return rvSweep(opening);
  const v = $('#viewer'), w = sideColumnWidth();
  const full = w + 'px minmax(0, 1fr)', none = '0px minmax(0, 1fr)';
  if (opening) {
    v.style.visibility = 'hidden';
    let tidy = () => {}, fold = null;
    try {
      tidy = await switchSlide(true, 240);
      if (w) { fold = app.animate({ gridTemplateColumns: [full, none] }, { duration: 200, easing: EASE, fill: 'forwards' }); await Promise.race([fold.finished.catch(() => {}), new Promise(r => setTimeout(r, 450))]); }
    } finally {
      v.style.visibility = '';
      requestAnimationFrame(() => { tidy(); if (fold) fold.cancel(); });
    }
    return;
  }
  const hold = w ? app.animate({ gridTemplateColumns: [none, none] }, { duration: 1, fill: 'forwards' }) : null;
  const tidy = await switchSlide(false, 240);
  tidy();
  if (hold) { hold.cancel(); app.animate({ gridTemplateColumns: [none, full] }, { duration: 200, easing: EASE }); }
}
async function closeReader() {
  hideQuote();
  if ($('#viewer').hidden) return;
  // (Empty tabs aren't kept.)
  if (PTABS.list.some(t => t.blank)) {
    const front = PTABS.list[PTABS.active];
    PTABS.list = PTABS.list.filter(t => !t.blank);
    PTABS.active = front && !front.blank ? PTABS.list.indexOf(front) : Math.min(Math.max(PTABS.active, 0), PTABS.list.length - 1);
  }
  rememberTab();
  hidePanel();
  $('#viewer').hidden = true;
  sideSweep(false, rvAfterReader());
  // (Where you were, kept now: the reading list's Continue card shows it.)
  if (notePosition.t) savePositions();
  renderPaperTabs();
  const r = await saveNow();
  if (!r) toast('Your marks on this paper aren\u2019t saved yet. Open it again to save them.', 6000);
  else keptNote(r);
}
// Close the paper in the front tab (already saved, or given up).
function shutReader() {
  const entry = V.entry, fileId = V.file && V.file.id;
  noteClosed(entry && entry.k, fileId);
  unloadDoc();
  const i = PTABS.list.findIndex(t => t.fileId === fileId);
  if (i >= 0) PTABS.list.splice(i, 1);
  if (PTABS.list.length) {
    PTABS.active = Math.max(0, Math.min(i >= 0 ? i : PTABS.active, PTABS.list.length - 1));
    loadActiveTab();
  } else {
    PTABS.active = -1;
    renderPaperTabs();
    if (!$('#viewer').hidden) showStart();
  }
}
function unloadDoc() {
  // (A comment still being written, closed while its mark's still there:
  // left open, the next paper's tool change wrote it to a mark gone.)
  commentCommit(true);
  if (RN.ed) { rnFlush(); RN.ed = null; }
  V.token++;
  if (V.doc) {
    const doc = V.doc;
    V.doc = null;
    V.docOf = null;
    for (const k of [...SOFT.pics.keys()]) softDrop(k);
    SOFT.doc = null;
    V.viewer.setDocument(null);
    V.link.setDocument(null);
    closeLinkMenu(); PEEK.token++; $('#vPeek').hidden = true; peekForget();
    closePdf(doc);
  }
  V.dirty = V.drawing = false;
  V.file = null;
  resetBookmarks();
  autoReset();
  vStatus('');
  resetSide();
  clearBack();
}

/* ---- tabs: several papers open */
// Opening a paper adds a tab next to the current one (or goes to its tab if
// it's open). Only the front tab's paper is loaded; each tab remembers its
// page and zoom, and switching saves first. Library (or Esc) goes back to
// the library with the tabs kept; Viewer in the sidebar comes back. The
// tabs are remembered in this browser.
const PTABS = { list: store.get('readerTabs', []), active: store.get('readerActive', -1) };
// (An empty tab isn't kept: it's filled, or gone.)
if (PTABS.list.some(t => t.blank)) { const front = PTABS.list[PTABS.active]; PTABS.list = PTABS.list.filter(t => !t.blank); PTABS.active = front && !front.blank ? PTABS.list.indexOf(front) : (PTABS.list.length ? 0 : -1); }
function tabEntry(t) {
  // (A paper from the Inbox: see inbox.js.)
  const e = BYKEY.get(t.key) || ibByKey(t.key) || rvByKey(t.key);
  const f = e && (e.files || []).find(x => x.id === t.fileId);
  return e && f ? { e, f } : null;
}
function saveTabs() {
  store.set('readerTabs', PTABS.list.map(({ blank, key, fileId, page, scale, top, left }) => (blank ? { blank: true } : { key, fileId, page, scale, top, left })));
  store.set('readerActive', PTABS.active);
}
function renderPaperTabs() {
  if (BYKEY.size) PTABS.list = PTABS.list.filter(t => t.blank || tabEntry(t));
  if (PTABS.active >= PTABS.list.length) PTABS.active = PTABS.list.length - 1;
  if (PTABS.active < 0 && PTABS.list.length) PTABS.active = 0;
  const nav = $('#vTabs');
  closeTabsMenu();
  nav.innerHTML = PTABS.list.map((t, i) => {
    const x = !t.blank && tabEntry(t), title = t.blank ? 'New tab' : x ? (x.e.review && !x.e.referee ? rvTabTitle(x.e.review) : x.e.f.title || x.f.n) : t.key;
    return `<div class="v-tab" role="tab" aria-selected="${i === PTABS.active}"><button type="button" class="v-tab-go" data-ptab="${i}" title="${esc(title)}">${x && x.e.review ? rvTabDot(x.e.review) : ''}${x && x.e.inbox ? '<span class="v-tab-ib">' + ICON.inbox + '<span>Inbox</span></span>' : ''}${esc(title)}</button>` +
      (x && x.e.review && !x.e.referee ? rvTabStep(x.e.review, i) : '') +
      `<button type="button" class="v-tab-x" data-ptab-x="${i}" aria-label="Close ${esc(title)}" title="Close"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
  }).join('');
  const n = PTABS.list.length;
  nav.classList.toggle('single', n < 2);
  $('#viewer').classList.toggle('multi', n >= 2);
  placePaperTabs();
  // (One paper open: no tabs, so its close button is beside its title,
  // and a draft's rounds too.)
  $('#vTitleX').hidden = n !== 1 || $('#viewer').classList.contains('start');
  const one = n === 1 && !PTABS.list[0].blank && tabEntry(PTABS.list[0]);
  $('#vTitleRd').innerHTML = one && one.e.review && !one.e.referee && !$('#viewer').classList.contains('start') ? rvTabStep(one.e.review, 0) : '';
  // (On a phone, the book only with papers open; wider, Reader always, as
  // half of the switch beside Library.)
  $('#readerBtn').hidden = !n && phoneMQ.matches;
  $('#readerBtn').classList.toggle('none', !n);
  readerMoreShown();
  $('#readerMore').hidden = !n;
  // (Wider than a phone, the count even for one: it lists them.)
  $('#readerCt').textContent = n > 1 || (n && !phoneMQ.matches) ? String(n) : '';
  $('#readerCt').title = n ? 'Your open papers' : '';
  $('#vReaderCt').textContent = n > 1 || (n && !phoneMQ.matches) ? String(n) : '';
  $('#readerBtn').setAttribute('aria-label', n === 1 ? 'Back to your open paper' : 'Back to your ' + n + ' open papers');
  saveTabs();
  const on = nav.querySelector('[aria-selected="true"]');
  if (on && !$('#viewer').hidden) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  tabsMore();
}
// Where the paper tabs go: in the reader's bar, in place of the title, when
// it's wide enough for their titles (a Mac, an iPad on its side); their own
// row under it when it isn't (an iPad upright, a phone).
const TABS_IN_BAR = matchMedia('(min-width: 1000px)');
function placePaperTabs() {
  const wrap = $('.v-tabs-wrap'), bar = $('#viewer .v-bar'), title = bar && bar.querySelector('.v-title-wrap');
  if (!wrap || !title) return;
  const inBar = TABS_IN_BAR.matches;
  if (inBar && wrap.parentNode !== bar) title.after(wrap);
  else if (!inBar && wrap.parentNode === bar) bar.after(wrap);
  $('#viewer').classList.toggle('tabs-in-bar', inBar);
  // (The tabs always shown, even for one paper, with + after them: in the
  // bar, or narrower (an iPad upright, a phone) on a row of their own, with
  // no title in the bar above.)
  $('#viewer').classList.toggle('tabs-row', !inBar);
  $('#vTabs').after($('#vNewTab'));
}
TABS_IN_BAR.addEventListener('change', () => { placePaperTabs(); tabsMore(); });
// The tabs out of sight at each end of the strip, as buttons over its
// ends: a tap lists them.
const TABS_OUT = { left: [], right: [] };
function tabsMore() {
  const nav = $('#vTabs'), L = $('#vTabsLeft'), R = $('#vTabsRight');
  const box = nav.getBoundingClientRect();
  TABS_OUT.left = []; TABS_OUT.right = [];
  const room = nav.scrollWidth - nav.clientWidth;
  if (room > 1) {
    // (Only at an end it can scroll to; there, a tab partly hidden under
    // the button counts too.)
    const atStart = nav.scrollLeft < 2, atEnd = nav.scrollLeft > room - 2;
    [...nav.children].forEach((t, i) => {
      const r = t.getBoundingClientRect();
      if (!atStart && r.left < box.left + 24) TABS_OUT.left.push(i);
      else if (!atEnd && r.right > box.right - 24) TABS_OUT.right.push(i);
    });
  }
  const left = TABS_OUT.left.length, right = TABS_OUT.right.length;
  const chev = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  L.hidden = !left; R.hidden = !right;
  if (left) { L.innerHTML = chev('M15 6l-6 6 6 6') + `<b>${left}</b>`; L.setAttribute('aria-label', left + ' more open paper' + (left > 1 ? 's' : '') + ', to the left'); L.title = L.getAttribute('aria-label'); }
  if (right) { R.innerHTML = `<b>${right}</b>` + chev('M9 6l6 6-6 6'); R.setAttribute('aria-label', right + ' more open paper' + (right > 1 ? 's' : '') + ', to the right'); R.title = R.getAttribute('aria-label'); }
}
$('#vTabs').addEventListener('scroll', () => requestAnimationFrame(tabsMore), { passive: true });
// (And when the strip's width changes: the window, or the viewer shown.)
if (window.ResizeObserver) new ResizeObserver(() => tabsMore()).observe($('#vTabs'));
function closeTabsMenu() { const m = $('#tabsMenu'); if (m) m.remove(); }
function tabsMenu(side) {
  const was = $('#tabsMenu');
  closeTabsMenu();
  if (was && was.dataset.side === side) return;
  const list = TABS_OUT[side].filter(i => PTABS.list[i]);
  if (!list.length) return;
  const btn = side === 'left' ? $('#vTabsLeft') : $('#vTabsRight');
  const m = document.createElement('div');
  m.className = 'menu-list pdf-menu link-menu recent-menu';
  m.id = 'tabsMenu';
  m.dataset.side = side;
  m.setAttribute('role', 'menu');
  m.innerHTML = '<div class="menu-head">Open papers ' + (side === 'left' ? 'to the left' : 'to the right') + '</div>' + list.map(i => {
    const t = PTABS.list[i], x = !t.blank && tabEntry(t), e = x && x.e;
    const title = t.blank ? 'New tab' : x ? e.f.title || x.f.n : t.key;
    return `<div class="op-row"><button type="button" role="menuitem" data-tm="${i}"><span class="rc-title">${esc(title)}</span>` +
      (e ? `<span class="rc-sub">${esc(e.authorsShort || '')}${e.f.year ? ' \u00b7 ' + esc(e.f.year) : ''}</span>` : '') + '</button>' +
      `<button type="button" class="op-x" data-tm-x="${i}" aria-label="Close ${esc(title)}" title="Close">${ICON.x}</button></div>`;
  }).join('');
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  const x = side === 'left' ? r.left : r.right - m.offsetWidth;
  m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, x)) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  m.addEventListener('click', async ev => {
    // (Closed: the list again, with those still out of sight there.)
    const x = ev.target.closest('[data-tm-x]');
    if (x) {
      await closePaperTab(+x.dataset.tmX);
      if (TABS_OUT[side].length) tabsMenu(side);
      return;
    }
    const b = ev.target.closest('[data-tm]');
    if (!b) return;
    closeTabsMenu();
    const i = +b.dataset.tm;
    if (i !== PTABS.active) switchPaperTab(i);
  });
}
$('#vTabsLeft').addEventListener('click', () => tabsMenu('left'));
$('#vTabsRight').addEventListener('click', () => tabsMenu('right'));
document.addEventListener('pointerdown', ev => { if ($('#tabsMenu') && !ev.target.closest('#tabsMenu, .v-tabs-more, #tabs .tab.pinned')) closeTabsMenu(); }, true);
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('#tabsMenu')) { ev.stopPropagation(); closeTabsMenu(); } }, true);
// Where the front tab's paper is (only while it's showing).
function rememberTab() {
  const t = PTABS.list[PTABS.active];
  if (!t || !V.doc || !V.viewer || !V.file || V.file.id !== t.fileId || $('#viewer').hidden) return;
  const sc = $('#vScroll');
  Object.assign(t, { page: V.viewer.currentPageNumber, scale: V.viewer.currentScaleValue, top: sc.scrollTop, left: sc.scrollLeft });
  saveTabs();
}
// (Kept too as the page goes: loaded again for a new version, say, or the
// app put away, which an iPad may close unseen. Not while a paper is still
// being taken back to its place.)
const placeKept = () => { if (!V.restore) rememberTab(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) placeKept(); });
window.addEventListener('pagehide', placeKept);
// The app loaded again by itself (for a new version, or a theme): back to
// the paper that was in front, where it was.
const AGAIN_KEY = 'liblande.readerAgain';
function loadAgain() {
  placeKept();
  try { if (!$('#viewer').hidden && V.doc) sessionStorage.setItem(AGAIN_KEY, '1'); } catch (err) { /* the library, then */ }
}
async function readerAgain() {
  let was = null;
  try { was = sessionStorage.getItem(AGAIN_KEY); sessionStorage.removeItem(AGAIN_KEY); } catch (err) { was = null; }
  if (!was) return;
  // (A draft's or an Inbox paper's list can come a moment after the library.)
  const front = () => PTABS.list[Math.max(PTABS.active, 0)];
  for (let i = 0; i < 20 && front() && !tabEntry(front()); i++) await new Promise(r => setTimeout(r, 250));
  if (front() && tabEntry(front()) && $('#viewer').hidden && !sheet) showViewer();
}
function loadActiveTab() {
  const t = PTABS.list[PTABS.active];
  if (t && t.blank) { showStart(); return; }
  const x = t && tabEntry(t);
  if (!x) { if (t) PTABS.list.splice(PTABS.active, 1); renderPaperTabs(); if (!PTABS.list.length) $('#viewer').hidden = true; else loadActiveTab(); return; }
  renderPaperTabs();
  // (No place in the tab: a paper just opened.)
  openReader(x.e, x.f, t.top != null || t.page ? t : latestPlace(t.fileId));
}
async function switchPaperTab(i) {
  // (An empty tab in front, left for another: it goes.)
  const cur = PTABS.list[PTABS.active];
  if (cur && cur.blank && i !== PTABS.active && PTABS.list[i]) {
    PTABS.list.splice(PTABS.active, 1);
    if (i > PTABS.active) i--;
    PTABS.active = -1;
  }
  const t = PTABS.list[i];
  if (!t) return;
  if (V.doc && V.file && V.file.id === t.fileId) { PTABS.active = i; showViewer(); return; }
  if (V.doc) {
    if (!keptNote(await saveNow())) return;
    rememberTab();
    unloadDoc();
  }
  PTABS.active = i;
  loadActiveTab();
}
async function closePaperTab(i) {
  const t = PTABS.list[i];
  if (!t) return;
  // (A new tab, with nothing in it: just gone; the start page stays if it
  // was the last.)
  if (t.blank) {
    const was = i === PTABS.active;
    PTABS.list.splice(i, 1);
    if (i < PTABS.active) PTABS.active--;
    if (was) { PTABS.active = PTABS.list.length ? Math.min(i, PTABS.list.length - 1) : -1; if (PTABS.list.length) loadActiveTab(); else showStart(); }
    else renderPaperTabs();
    return;
  }
  if (V.doc && V.file && V.file.id === t.fileId) {
    if (!keptNote(await saveNow())) return;
    shutReader();
    return;
  }
  PTABS.list.splice(i, 1);
  if (i < PTABS.active) PTABS.active--;
  noteClosed(t.key, t.fileId);
  renderPaperTabs();
}
// Open a paper in place of the one in front (a draft's other round): in
// its tab instead, if it has one.
async function replacePaperTab(entry, file, at) {
  noteSeen(entry.k);
  const i = PTABS.list.findIndex(t => t.fileId === file.id);
  if (i >= 0 || PTABS.active < 0) { openPaper(entry, file); return; }
  // (A tab behind: its paper changed, then gone to.)
  if (at != null && at !== PTABS.active && PTABS.list[at]) {
    noteClosed(PTABS.list[at].key, PTABS.list[at].fileId);
    PTABS.list[at] = { key: entry.k, fileId: file.id };
    switchPaperTab(at);
    return;
  }
  const front = PTABS.active;
  if (V.doc) {
    if (!keptNote(await saveNow())) return;
    // (Another tab gone to while it saved: this one left as it is.)
    if (PTABS.active !== front) return;
    rememberTab();
    unloadDoc();
  }
  noteClosed(PTABS.list[PTABS.active].key, PTABS.list[PTABS.active].fileId);
  PTABS.list[PTABS.active] = { key: entry.k, fileId: file.id };
  loadActiveTab();
}
// Open a paper: in its tab if it has one, otherwise in a new tab. At a page,
// if one's given; or else where you were.
function openPaper(entry, file, page) {
  noteSeen(entry.k);
  let i = PTABS.list.findIndex(t => t.fileId === file.id);
  // (A new tab in front: the paper goes in it.)
  const front = PTABS.list[PTABS.active];
  if (i < 0 && front && front.blank) { i = PTABS.active; PTABS.list[i] = { key: entry.k, fileId: file.id }; }
  if (i < 0) {
    i = PTABS.active >= 0 ? PTABS.active + 1 : PTABS.list.length;
    PTABS.list.splice(i, 0, { key: entry.k, fileId: file.id });
  }
  if (page && V.doc && V.file && V.file.id === file.id && V.stale !== file.id) {
    // (Loaded already: there once it's in sight.)
    setTimeout(() => { if (V.doc && V.file && V.file.id === file.id) V.viewer.currentPageNumber = Math.min(page, V.viewer.pagesCount); }, 200);
  } else if (page) Object.assign(PTABS.list[i], { page, top: null, left: null });
  switchPaperTab(i);
}
// Once that file is open in the reader, laid out, and at the place it opens
// at (or going elsewhere in it would come first): its document. Null if
// another was opened instead, or it took too long.
async function readerReady(fileId) {
  for (let i = 0; i < 400; i++) {
    await new Promise(r => setTimeout(r, 150));
    const t = PTABS.list[PTABS.active];
    if (!t || t.fileId !== fileId) { if (i > 20) return null; continue; }
    if (V.doc && V.file && V.file.id === fileId && V.viewer && V.viewer.pdfDocument === V.doc && V.viewer.pagesCount && !V.restore) return V.doc;
  }
  return null;
}
function showViewer() {
  if (!PTABS.list.length) { showStart(); return; }
  if (PTABS.active < 0) PTABS.active = 0;
  const t = PTABS.list[PTABS.active];
  if (t.blank) { showStart(); return; }
  // (Also if it was changed while it was out of sight: made searchable.)
  if (!V.doc || !V.file || V.file.id !== t.fileId || V.stale === V.file.id) { V.stale = null; loadActiveTab(); return; }
  const fromLibrary = $('#viewer').hidden;
  $('#viewer').hidden = false;
  if (fromLibrary) sideSweep(true);
  renderPaperTabs();
  refit();
  allRibbons();
}
/* ---- the reader with no paper: a start page */
// As an empty Safari tab: when no paper is open (Reader pressed with none,
// the last one closed, or + for a new tab), the reader shows the papers
// closed lately on this device, those read lately on your other devices
// (where you got to there), and the reading list; one picked opens in
// this tab, where you were.
function showStart() {
  const fromLibrary = $('#viewer').hidden;
  if (V.doc) { rememberTab(); unloadDoc(); }
  hideQuote();
  $('#viewer').classList.add('start');
  $('#vSideBtn').disabled = true;
  $('#vTitle').textContent = 'New tab';
  pageShown(0, 0);
  $('#vStart').hidden = false;
  $('#viewer').hidden = false;
  if (fromLibrary) sideSweep(true);
  renderPaperTabs();
  renderStart();
  ibBar();
  rvBar();
}
function renderStart() {
  const box = $('#vStart');
  const open = new Set(PTABS.list.map(t => t.fileId).filter(Boolean));
  const fileOf = (e, id) => (e.files || []).find(f => f.id === id);
  const card = (e, f, line, extra, page) => `<button type="button" class="vs-card" data-vs-k="${esc(e.k)}" data-vs-f="${esc(f.id)}"${page ? ` data-vs-p="${page}"` : ''}>` +
    opThumb(f.id) + `<span class="vs-tx"><span class="vs-t">${esc(e.f.title || f.n)}</span><span class="vs-m">${esc([e.authorsShort, e.f.year].filter(Boolean).join(' \u00b7 '))}</span>` +
    `<span class="vs-w">${extra || ''}${esc(line)}</span>` +
    (PROGRESS[e.k] && PROGRESS[e.k].p ? `<span class="vs-prog"><b style="width:${Math.min(100, PROGRESS[e.k].p)}%"></b></span>` : '') + `</span></button>`;
  const pageOf = id => (POS[id] && POS[id].page ? 'p. ' + POS[id].page : '');
  // Closed lately on this device.
  const recent = RECENT.closed.filter(([k, id]) => !open.has(id) && BYKEY.get(k) && fileOf(BYKEY.get(k), id)).slice(0, 6)
    .map(([k, id, t]) => card(BYKEY.get(k), fileOf(BYKEY.get(k), id), [pageOf(id), ago(t)].filter(Boolean).join(' \u00b7 ')));
  // Read lately on another device.
  let files = null;
  const where = id => {
    if (!files) { files = new Map(); ENTRIES.forEach(e => (e.files || []).forEach(f => { if (f.id) files.set(f.id, { e, f }); })); }
    return files.get(id);
  };
  const others = SYNC.position ? Object.entries(POS).filter(([id, x]) => x.dev !== DEVICE && x.page && !open.has(id) && where(id))
    .sort((a, b) => b[1].at - a[1].at).slice(0, 6)
    .map(([id, x]) => { const w = where(id); return card(w.e, w.f, 'p. ' + x.page + ' \u00b7 ' + ago(Math.round(x.at / 1000)), x.name ? `<span class="vs-dev">${esc(x.name)}</span>` : '', x.page); }) : [];
  // The reading list: up next, then later. Or (its heading switches) the
  // Inbox: those with a PDF open here, the others are shown in the library.
  const inbox = rlWhich() === 'inbox';
  const rl = inbox ? ibEntries().slice(0, 6).map(e => e.files ? card(e, e.files[0], ibFromText(e.inbox)) : `<button type="button" class="vs-card vs-nopdf" data-vs-ib="${esc(e.inbox.id)}"><span class="vs-tx"><span class="vs-t">${esc(e.f.title)}</span><span class="vs-m">${esc([e.authorsShort, e.f.year].filter(Boolean).join(' \u00b7 '))}</span><span class="vs-w">${esc(ibFromText(e.inbox))}${e.inbox.from ? ' \u00b7 ' : ''}No PDF yet</span></span></button>`)
    : readingOrder().map(x => ({ x, e: BYKEY.get(x.key) })).filter(({ e }) => e && readablePdfs(e).length).slice(0, 6)
      .map(({ x, e }) => card(e, readablePdfs(e)[0], '', `<span class="vs-tag">${x.list === 'next' ? 'Up next' : 'Later'}</span>`));
  // Or Reviews: the drafts you're reviewing, the latest added first.
  const which = vsWhich();
  const drafts = which === 'reviews' ? rvHeads().filter(x => !x.done && x.fileId).sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 6)
    .map(x => `<button type="button" class="vs-card" data-vs-rv="${esc(x.id)}">` + opThumb(x.fileId) +
      `<span class="vs-tx"><span class="vs-t">${esc(x.title || x.fileName || 'Draft')}</span><span class="vs-m">${esc(rvNameText(x))}</span>` +
      `<span class="vs-w">${rvBadge(x.kind)}${esc([rvDueText(x) && 'due ' + rvDueText(x), 'added ' + ago(Math.round((x.added || 0) / 1000))].filter(Boolean).join(' \u00b7 '))}</span></span></button>`) : null;
  const col = (title, items, more) => `<section class="vs-col"><h3>${title}${more || ''}</h3>${items.length ? items.join('') : '<p class="vs-none">None yet.</p>'}</section>`;
  // (Below the reader's bar, which lies over the page.)
  box.style.paddingTop = ($('#vTop').getBoundingClientRect().height + 24) + 'px';
  box.innerHTML = col('Recently opened', recent) + col('On your other devices', others) +
    (drafts ? col(`<button type="button" class="vs-switch" data-vs-switch aria-haspopup="menu">Reviews${ICON.chev}</button>`, drafts, `<button type="button" class="linkish" data-vs-rvall>Open Reviews</button>`)
      : col(`<button type="button" class="vs-switch" data-vs-switch aria-haspopup="menu">${inbox ? 'Inbox' : 'Reading list'}${ICON.chev}</button>`, rl, `<button type="button" class="linkish" data-vs-rl>Open ${inbox ? 'the Inbox' : 'the list'}</button>`));
  opThumbs(box);
}
$('#vStart').addEventListener('click', async ev => {
  if (ev.target.closest('[data-vs-rl]')) { await closeReader(); setGroup(rlWhich()); return; }
  if (ev.target.closest('[data-vs-rvall]')) { rvFromReader(); return; }
  const dr = ev.target.closest('[data-vs-rv]');
  if (dr) { const x = RV.items[dr.dataset.vsRv]; if (x) rvOpen(x); return; }
  const sw = ev.target.closest('[data-vs-switch]');
  if (sw) { rlSwitchMenu(sw, () => renderStart()); return; }
  const nb = ev.target.closest('[data-vs-ib]');
  if (nb) { ibShow(nb.dataset.vsIb); return; }
  const c = ev.target.closest('[data-vs-k]');
  if (!c) return;
  const e = BYKEY.get(c.dataset.vsK) || ibByKey(c.dataset.vsK), f = e && (e.files || []).find(x => x.id === c.dataset.vsF);
  if (!e || !f) return;
  // (From another device: opened at the page you got to there.)
  openPaper(e, f, +c.dataset.vsP || 0);
});
// + : a new tab, at the start page; the paper in front kept as it was.
$('#vNewTab').addEventListener('click', async () => {
  // (Already in an empty tab, or on the start page with none: nothing more.)
  const front = PTABS.list[PTABS.active];
  if ((front && front.blank) || (!PTABS.list.length && $('#viewer').classList.contains('start'))) return;
  if (V.doc) {
    if (!keptNote(await saveNow())) return;
    rememberTab();
    unloadDoc();
  }
  const i = PTABS.active >= 0 ? PTABS.active + 1 : PTABS.list.length;
  PTABS.list.splice(i, 0, { blank: true });
  PTABS.active = i;
  showStart();
});

// (Put in another order by dragging: see tabDrag. The front tab stays in
// front.)
tabDrag($('#vTabs'), '.v-tab', (from, to) => {
  const front = PTABS.list[PTABS.active], [t] = PTABS.list.splice(from, 1);
  PTABS.list.splice(to, 0, t);
  PTABS.active = PTABS.list.indexOf(front);
  renderPaperTabs();
});
// (A draft's rounds: on its tab, or beside its title.)
function rvTabRdClick(ev) {
  const b = ev.target.closest('[data-ptab-rd]');
  if (!b) return false;
  const x = tabEntry(PTABS.list[+b.dataset.ptabRd]);
  if (x && x.e.review) rvTabRounds(x.e.review, b, +b.dataset.ptabRd);
  return true;
}
$('#vTitleRd').addEventListener('click', rvTabRdClick);
$('#vTabs').addEventListener('click', ev => {
  if (rvTabRdClick(ev)) return;
  const x = ev.target.closest('[data-ptab-x]');
  if (x) { closePaperTab(+x.dataset.ptabX); return; }
  const g = ev.target.closest('[data-ptab]');
  if (g && +g.dataset.ptab !== PTABS.active) switchPaperTab(+g.dataset.ptab);
});
$('#readerBtn').addEventListener('click', ev => {
  // (Not after a long press, which listed them.)
  if (RB.long) { RB.long = false; return; }
  // (Wider than a phone, its count lists the open papers, as the v does
  // on a phone.)
  if (ev.target.closest('#readerCt') && !phoneMQ.matches && PTABS.list.length) {
    clearTimeout(RB.t);
    if ($('#openMenu') && !RB.hov) { closeOpenMenu(); return; }
    RB.hov = false;
    if (!$('#openMenu')) openPapersMenu(ev.detail === 0);
    return;
  }
  closeOpenMenu();
  showViewer();
});
// The papers open, listed under the button, each with a picture of its
// first page: on a computer when the pointer rests on it, on a touch
// screen when it's held or with the v beside it; or the down arrow;
// one picked is gone to. The list stays while the pointer is over
// it, and goes once it leaves both, or on a tap elsewhere or Esc.
const RB = { t: 0, hide: 0, long: false, x: 0, y: 0 };
function closeOpenMenu() { RB.hov = false; clearTimeout(RB.hide); const m = $('#openMenu'); if (m) m.remove(); $('#readerMore').setAttribute('aria-expanded', 'false'); $('#vReaderCt').setAttribute('aria-expanded', 'false'); $('#rvToReader').setAttribute('aria-expanded', 'false'); }
// (Under the library's Reader button; or, in the reader, under the count
// on the Reader half of its switch.
// In Reviews, under its own Reader thumb.)
const openMenuAt = () => !$('#viewer').hidden ? $('#vReaderCt') : !$('#reviews').hidden ? $('#rvToReader') : $('#readerBtn');
// Whether a paper's here to read offline: the cloud with a tick, as in the
// library's list; or, in words, that it isn't. (Not when trying Linden
// out, or before what's kept has been looked at.)
function opKept(id) {
  if (!gs || !SAVED_KNOWN || window.LIBLANDE_TRY) return '';
  return SAVED.has(id) ? `<span class="op-kept" role="img" aria-label="Kept on this device" title="Kept on this device, to read offline">${KEPT_BADGE}</span>`
    : PINNED.has(id) ? `<span class="op-kept" title="On a list kept offline: it downloads when Linden is open">${WAIT_BADGE}Not downloaded yet</span>`
    : '<span class="op-kept" title="Not kept on this device: it needs a connection">\u00b7 Online only</span>';
}
function opKeptShow() {
  const m = $('#openMenu');
  if (m) m.querySelectorAll('.op-row').forEach(r => { r.querySelector('.op-st').innerHTML = opKept(r.dataset.opFile); r.classList.toggle('kept', SAVED.has(r.dataset.opFile)); });
}
// keep: as the list was ({ q, top }), drawn again as one's closed from it.
function openPapersMenu(focus, keep) {
  closeOpenMenu();
  const btn = openMenuAt();
  if (!PTABS.list.length || ($('#viewer').hidden ? btn.hidden : !btn.textContent || !btn.offsetWidth)) return;
  const m = document.createElement('div');
  m.className = 'menu-list pdf-menu link-menu recent-menu open-menu';
  m.id = 'openMenu';
  m.setAttribute('role', 'menu');
  m.setAttribute('aria-label', 'Open papers');
  const rows = PTABS.list.map((t, i) => {
    const x = tabEntry(t);
    if (!x) return '';
    const e = x.e, sub = [e.authorsShort || '', e.f.year || '', t.page > 1 ? 'p. ' + t.page : ''].filter(Boolean).join(' \u00b7 ');
    const title = e.f.title || x.f.n;
    return `<div class="op-row${i === PTABS.active ? ' on' : ''}${SAVED.has(t.fileId) ? ' kept' : ''}" data-op-file="${esc(t.fileId)}" data-op-words="${esc(norm([title, e.f.author || e.authorsShort || '', e.f.year || ''].join(' ')))}"><button type="button" role="menuitem" data-op="${i}"${i === PTABS.active ? ' aria-current="true"' : ''}>${opThumb(t.fileId)}` +
      `<span class="op-text"><span class="rc-title">${esc(title)}</span><span class="op-sub">${sub ? `<span class="rc-sub">${esc(sub)}</span>` : ''}<span class="op-st">${opKept(t.fileId)}</span></span></span></button>` +
      `<button type="button" class="op-x" data-op-x="${i}" aria-label="Close ${esc(title)}" title="Close">${ICON.x}</button></div>`;
  }).filter(Boolean);
  // (Enough of them to look through: a box to find one.)
  const many = rows.length >= 8;
  m.innerHTML = `<div class="menu-head">Open paper${PTABS.list.length === 1 ? '' : 's'}</div>` +
    (many ? '<div class="cite-find op-find"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg><input type="search" placeholder="Find an open paper" aria-label="Find an open paper" autocomplete="off" autocapitalize="off" spellcheck="false"></div>' : '') +
    `<div class="op-rows">${rows.join('')}<p class="rc-none" hidden>No open paper matches.</p></div>`;
  document.body.appendChild(m);
  const find = m.querySelector('.op-find input'), box = m.querySelector('.op-rows');
  const sift = () => {
    const words = norm(find.value).split(/\s+/).filter(Boolean);
    let n = 0;
    m.querySelectorAll('.op-row').forEach(r => { const yes = words.every(w => r.dataset.opWords.includes(w)); r.hidden = !yes; if (yes) n++; });
    m.querySelector('.rc-none').hidden = n > 0;
  };
  if (find) {
    // (It keeps its width as they go.)
    m.style.width = m.offsetWidth + 'px';
    if (keep && keep.q) { find.value = keep.q; sift(); }
    find.addEventListener('input', () => { sift(); box.scrollTop = 0; });
  }
  // (Only the list scrolled, to the one in front: scrollIntoView moved the page.)
  const front = m.querySelector('.op-row.on');
  if (keep) box.scrollTop = keep.top;
  else if (front) box.scrollTop = front.offsetTop - box.offsetTop + front.offsetHeight + 40 - box.clientHeight;
  refreshSaved().then(opKeptShow);
  (btn === $('#readerBtn') ? $('#readerMore') : btn).setAttribute('aria-expanded', 'true');
  opThumbs(m);
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.left)) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  m.addEventListener('click', ev => {
    const x = ev.target.closest('[data-op-x]');
    if (x) { closeFromList(+x.dataset.opX); return; }
    const b = ev.target.closest('[data-op]');
    if (!b) return;
    closeOpenMenu();
    switchPaperTab(+b.dataset.op);
  });
  m.addEventListener('pointerenter', () => clearTimeout(RB.hide));
  // (Not while one's being looked for.)
  m.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse' && (!find || document.activeElement !== find)) RB.hide = setTimeout(closeOpenMenu, 250); });
  m.addEventListener('keydown', ev => {
    const items = [...m.querySelectorAll('.op-row:not([hidden]) [data-op]')], i = items.indexOf(document.activeElement);
    if (ev.target === find) {
      if (ev.key === 'Enter' && !ev.isComposing && items[0]) { ev.preventDefault(); items[0].click(); return; }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    }
    if (ev.key === 'ArrowDown') { ev.preventDefault(); if (items.length) items[Math.min(items.length - 1, i + 1)].focus(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (i <= 0) (find && ev.target !== find ? find : btn).focus(); else items[i - 1].focus(); }
  });
  if (focus) { const first = m.querySelector('[aria-current]') || m.querySelector('[data-op]'); if (first) first.focus(); }
}
// (The v only on a touch screen: with a mouse or trackpad, resting
// the pointer on the button lists them.)
// (On every screen: hovering isn't the only way to the list. See the little
// arrows in style.css.)
function readerMoreShown() { $('#readerMore').hidden = $('#readerBtn').hidden; }
coarseMQ.addEventListener('change', readerMoreShown);
// Closed from the list (the reader not opened for it): the one loaded is
// saved first, as when its tab is closed; the list then drawn again, or
// put away with none left. (Recently closed, in the reader, reopens it.)
async function closeFromList(i) {
  const t = PTABS.list[i], m = $('#openMenu');
  if (!t) return;
  const keep = m && { q: (m.querySelector('.op-find input') || {}).value || '', top: m.querySelector('.op-rows').scrollTop };
  // (In the reader: as its tab's x does.)
  if (!$('#viewer').hidden) await closePaperTab(i);
  else if (V.doc && V.file && V.file.id === t.fileId) {
    if (!keptNote(await saveNow())) return;
    noteClosed(t.key, t.fileId);
    unloadDoc();
    PTABS.list.splice(i, 1);
    PTABS.active = PTABS.list.length ? Math.max(0, Math.min(i, PTABS.list.length - 1)) : -1;
    renderPaperTabs();
  } else await closePaperTab(i);
  if (PTABS.list.length) openPapersMenu(false, keep); else { closeOpenMenu(); openMenuAt().focus(); }
}
// (Pictures from Drive, as the details' thumbnails, kept with them.)
const opThumb = id => `<span class="op-thumb" data-op-thumb="${esc(id)}">${THUMBS.get(id) ? `<img src="${esc(THUMBS.get(id))}" alt="">` : ICON.doc}</span>`;
function opThumbs(m) {
  const ids = [...new Set([...m.querySelectorAll('[data-op-thumb]')].map(el => el.dataset.opThumb))].filter(id => !THUMBS.has(id) && !THUMB_WAIT.has(id));
  if (!ids.length || !gs) return;
  ids.forEach(id => THUMB_WAIT.add(id));
  callServer('getThumbnails', ids).catch(() => ({})).then(map => {
    ids.forEach(id => {
      THUMB_WAIT.delete(id);
      THUMBS.set(id, (map && map[id]) || null);
      if (!THUMBS.get(id)) setTimeout(() => { if (THUMBS.get(id) === null) THUMBS.delete(id); }, 60 * 1000);
      const el = m.isConnected && m.querySelector(`[data-op-thumb="${CSS.escape(id)}"]`);
      if (el) el.outerHTML = opThumb(id);
    });
  });
}
$('#readerMore').addEventListener('click', ev => {
  clearTimeout(RB.t);
  // (Shown by resting the pointer here: a click keeps it, not shuts it.)
  if ($('#openMenu') && RB.hov) { RB.hov = false; return; }
  if ($('#openMenu')) { closeOpenMenu(); return; }
  // (From the keyboard, into the list.)
  openPapersMenu(ev.detail === 0);
});
// In the reader, the count on the Reader half of its switch: the same,
// rested on or clicked (tapped, on a touch screen); Down from it goes in.
$('#vReaderCt').addEventListener('click', () => {
  clearTimeout(RB.t);
  if ($('#openMenu') && RB.hov) { RB.hov = false; return; }
  if ($('#openMenu')) { closeOpenMenu(); return; }
  openPapersMenu();
});
$('#vReaderCt').addEventListener('keydown', ev => { if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPapersMenu(true); } });
$('#vReaderCt').addEventListener('pointerenter', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(RB.hide);
  if (!$('#openMenu')) { clearTimeout(RB.t); RB.t = setTimeout(() => { openPapersMenu(); RB.hov = true; }, 350); }
});
$('#vReaderCt').addEventListener('pointerleave', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(RB.t);
  RB.hide = setTimeout(closeOpenMenu, 250);
});
// (Resting on the button or its v, the same; and on Reviews' Reader.)
[$('#readerBtn'), $('#readerMore'), $('#rvToReader')].forEach(b => b.addEventListener('pointerenter', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(RB.hide);
  if (!$('#openMenu')) { clearTimeout(RB.t); RB.t = setTimeout(() => { openPapersMenu(); RB.hov = true; }, 350); }
}));
[$('#readerBtn'), $('#readerMore'), $('#rvToReader')].forEach(b => b.addEventListener('pointerleave', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(RB.t);
  RB.hide = setTimeout(closeOpenMenu, 250);
}));
$('#readerBtn').addEventListener('pointerdown', ev => {
  if (ev.pointerType === 'mouse') return;
  RB.long = false;
  RB.x = ev.clientX; RB.y = ev.clientY;
  clearTimeout(RB.t);
  RB.t = setTimeout(() => { RB.long = true; openPapersMenu(); }, 450);
});
$('#readerBtn').addEventListener('pointermove', ev => { if (ev.pointerType !== 'mouse' && Math.hypot(ev.clientX - RB.x, ev.clientY - RB.y) > 10) clearTimeout(RB.t); });
['pointerup', 'pointercancel'].forEach(n => $('#readerBtn').addEventListener(n, ev => { if (ev.pointerType !== 'mouse') clearTimeout(RB.t); }));
// (Held: not the browser's own menu for it.)
$('#readerBtn').addEventListener('contextmenu', ev => { if (RB.long || $('#openMenu')) ev.preventDefault(); });
$('#readerBtn').addEventListener('keydown', ev => { if (ev.key === 'ArrowDown') { ev.preventDefault(); openPapersMenu(true); } });
document.addEventListener('pointerdown', ev => { if ($('#openMenu') && !ev.target.closest('#openMenu, #readerBtn, #readerMore, #vReaderCt')) closeOpenMenu(); }, true);
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape' || !$('#openMenu')) return;
  ev.stopPropagation();
  const back = ev.target.closest && ev.target.closest('#openMenu');
  closeOpenMenu();
  if (back) openMenuAt().focus();
}, true);
// (Not for a keyboard coming up to look for one.)
window.addEventListener('resize', () => { if (!document.activeElement || !document.activeElement.closest('.op-find')) closeOpenMenu(); });
$('#vTitleX').addEventListener('click', () => { if (PTABS.list.length) closePaperTab(PTABS.active >= 0 ? PTABS.active : 0); });
// Recently viewed: pressed again, back to the list you were on.
$('#recentBtn').addEventListener('click', () => {
  if (state.group === 'recent') { setGroup(RECENT.back && groupItems(RECENT.back) ? RECENT.back : 'all'); return; }
  RECENT.back = state.group;
  setGroup('recent');
});
// (The papers closed lately: on the start page, renderStart.)
function discardAndClose() {
  if (V.file && gs) forgetKept(V.file.id).catch(() => {});
  if (V.doc) V.doc.annotationStorage.resetModified();
  V.dirty = V.drawing = false;
  shutReader();
}

// (Moved to save.js.)
/* ---- the Pencil's hover preview */
// On iPads that sense the Pencil just above the screen, a preview of the
// tool's mark follows the tip: the pen's dot (its colour, and its width at
// this zoom), the eraser's circle, the highlighter's colour as a bar the
// height of the line of text below, an underline or strike-through, or a
// text cursor. It goes when the Pencil touches down or moves away. (A mouse
// has the tools' cursors instead.)
const HOVER = { el: null, raf: 0, x: 0, y: 0 };
function hoverHide() {
  cancelAnimationFrame(HOVER.raf);
  HOVER.raf = 0;
  if (HOVER.el) HOVER.el.hidden = true;
}
function hoverPreview() {
  HOVER.raf = 0;
  const t = V.tool, x = HOVER.x, y = HOVER.y;
  if (!V.doc || $('#viewer').hidden || t === 'read' || t === 'select' || V.selected) { hoverHide(); return; }
  if (!HOVER.el) {
    HOVER.el = document.createElement('div');
    HOVER.el.className = 'v-hover';
    HOVER.el.setAttribute('aria-hidden', 'true');
    $('#viewer').append(HOVER.el);
  }
  const el = HOVER.el, scale = (V.viewer && V.viewer.currentScale) || 1, css = scale * 96 / 72;
  // The line of text under the tip, for the highlighter and the lines.
  const span = () => document.elementsFromPoint(x, y).find(n => n.parentElement && n.parentElement.classList.contains('textLayer') && n.textContent.trim());
  let kind = 'dot', w = 8, h = 8, color = toolColor(), cx = x, cy = y, soft = false;
  if (t === 'pen') { w = h = Math.max(3, MARK.penSize * css); }
  else if (t === 'eraser') { kind = 'ring'; w = h = MARK.eraserSize * 2; color = ''; }
  else if (t === 'text') { kind = 'bar'; w = 2; h = Math.max(10, MARK.textSize * css); }
  else if (t === 'comment') { w = h = 10; color = 'var(--accent)'; }
  else if (t === 'highlight' && MARK.markKind === 'free') { w = h = Math.max(6, 12 * css); soft = true; }
  else if (t === 'highlight' || t === 'underline' || t === 'strike') {
    const sp = span(), r = sp && sp.getBoundingClientRect();
    if (t === 'highlight') { kind = 'bar'; w = 3; h = r ? r.height : 14; if (r) cy = r.top + r.height / 2; }
    else { kind = 'bar'; w = 14; h = 2; if (r) cy = t === 'underline' ? r.bottom - 1 : r.top + r.height * 0.55; }
  } else { hoverHide(); return; }
  el.className = 'v-hover ' + kind + (soft ? ' soft' : '');
  el.style.width = w + 'px';
  el.style.height = h + 'px';
  el.style.background = color;
  el.style.left = cx + 'px';
  el.style.top = cy + 'px';
  el.hidden = false;
}
(() => {
  const sc = $('#vScroll');
  sc.addEventListener('pointermove', ev => {
    if (ev.pointerType !== 'pen' || ev.buttons) return;
    HOVER.x = ev.clientX; HOVER.y = ev.clientY;
    if (!HOVER.raf) HOVER.raf = requestAnimationFrame(hoverPreview);
  }, { passive: true });
  sc.addEventListener('pointerdown', hoverHide, true);
  sc.addEventListener('pointerleave', hoverHide);
  sc.addEventListener('scroll', () => { if (HOVER.el && !HOVER.el.hidden) hoverHide(); }, { passive: true });
})();

/* ---- markup tools */
// A floating palette: read (select text), highlighter, pen; colours and
// sizes for the tool; undo, redo and delete. It can be dragged anywhere
// and tucked away into a small button.
// The highlight button (text or freehand) and the underline button
// (underline or strike-through).
const MARKUP_TOOLS = new Set(['highlight', 'underline', 'strike']);
const LINE_TOOLS = new Set(['underline', 'strike']);
const markupTool = () => 'highlight';
const lineTool = () => MARK.lineKind;
const toolOn = (btn, tool) => (btn === 'markup' ? tool === 'highlight' : btn === 'lines' ? LINE_TOOLS.has(tool) : btn === tool);
const TEXT_SIZES = [10, 14, 20];
// Finish a text box being typed in (PDF.js commits one when it loses focus).
function commitTextBox() {
  if (!V.ui) return;
  document.querySelectorAll('#vPages .freeTextEditor').forEach(div => {
    const box = div.querySelector('[contenteditable="true"]');
    if (!box) return;
    const ed = V.ui.getEditor(div.id);
    try { if (ed) ed.commitOrRemove(); } catch (err) { /* leave it */ }
  });
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.freeTextEditor')) document.activeElement.blur();
}
// The text tool: the new box takes the keyboard during the tap itself, as
// Safari on the iPad only shows the keyboard for a box focused then (PDF.js
// focuses it a moment later, and the empty box is then dropped).
$('#vScroll').addEventListener('pointerup', () => {
  if (V.tool !== 'text') return;
  const box = Array.from(document.querySelectorAll('#vPages .freeTextEditor [contenteditable="true"]')).pop();
  if (box && document.activeElement !== box) box.focus({ preventScroll: true });
});
// The text tool: a tap on the page off a box that's picked up (or being
// written in) puts it down, as elsewhere, rather than starting another
// box there; the next tap starts one.
$('#vScroll').addEventListener('pointerdown', ev => {
  if (V.tool !== 'text' || !V.ui || ev.button > 0) return;
  if (!ev.target.classList || !ev.target.classList.contains('annotationEditorLayer')) return;
  if (!document.querySelector('#vPages .annotationEditorLayer > .selectedEditor, #vPages .freeTextEditor [contenteditable="true"]')) return;
  ev.stopPropagation();
  commitTextBox();
  try { V.ui.unselectAll(); } catch (err) { /* nothing picked up */ }
}, true);
// A text box's frame, as a drawing's: its edges move it, even while it's
// being written in, and to another page, undone as one move (PDF.js's own
// way, dragging the box itself, works only once it's put down and picked up
// again); its corners change the size of its text (textSizeDown).
function textGrip(div) {
  if (div.querySelector(':scope > .ll-tframe')) return;
  const f = document.createElement('div');
  f.className = 'll-tframe';
  ['t', 'r', 'b', 'l'].forEach(e => { const g = document.createElement('span'); g.className = 'll-tgrip ' + e; f.append(g); });
  corners(f);
  div.appendChild(f);
}
$('#vScroll').addEventListener('pointerdown', ev => {
  const g = ev.target.closest && ev.target.closest('.ll-tgrip');
  if (!g || !V.ui || ev.button > 0) return;
  const div = g.closest('.freeTextEditor'), ed = div && V.ui.getEditor(div.id);
  if (!ed) return;
  ev.stopPropagation();
  ev.preventDefault();
  if (!ed.isSelected) V.ui.setSelected(ed);
  V.ui.setUpDragSession();
  let x = ev.clientX, y = ev.clientY;
  // (Where the caret is, being written in.)
  const sel = getSelection(), caret = sel.rangeCount && div.contains(sel.anchorNode) ? [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] : null;
  try { g.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
  div.classList.add('ll-moving');
  const move = e => {
    if (e.pointerId !== ev.pointerId) return;
    e.stopPropagation();
    const [dx, dy] = ed.screenToPageTranslation(e.clientX - x, e.clientY - y);
    x = e.clientX; y = e.clientY;
    V.ui.dragSelectedEditors(dx, dy);
  };
  const end = e => {
    if (e.pointerId !== ev.pointerId) return;
    g.removeEventListener('pointermove', move);
    g.removeEventListener('pointerup', end);
    g.removeEventListener('pointercancel', end);
    div.classList.remove('ll-moving');
    // (A box still being written for the first time: where it's put is part
    // of making it, not a step of its own, which Undo would come to once the
    // box had gone.)
    const fresh = !!div.querySelector('[contenteditable="true"]') && V.doc && V.doc.annotationStorage.getRawValue(ed.id) === undefined;
    if (fresh) V.ui.addCommands = c => { c.cmd(); };
    let moved = false;
    try { moved = V.ui.endDragSession(); } finally { if (fresh) delete V.ui.addCommands; }
    if (moved) markDrawing();
    // (Being written in: the caret back in it.)
    const box = div.querySelector('[contenteditable="true"]');
    if (box) {
      box.focus({ preventScroll: true });
      if (caret && box.contains(caret[0]) && box.contains(caret[2])) { try { getSelection().setBaseAndExtent(...caret); } catch (err) { /* its text changed */ } }
    }
  };
  g.addEventListener('pointermove', move);
  g.addEventListener('pointerup', end);
  g.addEventListener('pointercancel', end);
}, true);
// (The tool to show as on: yours, not Comment while it's only borrowed to
// open a comment in the PDF: see openPin.)
const toolSeen = () => (V.toolBack != null && V.tool === 'comment' ? V.toolBack : V.tool);
function setTool(tool) {
  // A passage selected while reading, and the highlighter, underline or
  // strike-through pressed: those words marked so, at once (the tool stays
  // as it was), as the Quote bar's colours do.
  const asMark = tool === 'markup' ? (MARK.markKind === 'free' ? 'highlight' : markupTool()) : tool === 'lines' ? lineTool() : tool;
  if (V.tool === 'read' && (asMark === 'highlight' || asMark === 'underline' || asMark === 'strike')) {
    const sel = quoteSelection() || (QUOTE.palSel && Date.now() - QUOTE.palSel.at < 1500 ? QUOTE.palSel.sel : null);
    if (sel && gs && V.ui) { QUOTE.palSel = null; markSelectionAs(asMark, sel.range); return; }
  }
  // The sticky note, with a passage selected (or just before the toolbar
  // was pressed): a sticky on those words, highlighted. The tool stays as
  // it was.
  if (tool === 'comment' && V.tool === 'read') {
    const sel = quoteSelection() || (QUOTE.palSel && Date.now() - QUOTE.palSel.at < 1500 ? QUOTE.palSel.sel : null);
    QUOTE.palSel = null;
    if (sel) { stickyOn(sel); return; }
  }
  // (And Proof: the card for those words. The tool stays as it was.)
  if (tool === 'proof' && V.tool === 'read') {
    const sel = quoteSelection() || (QUOTE.palSel && Date.now() - QUOTE.palSel.at < 1500 ? QUOTE.palSel.sel : null);
    QUOTE.palSel = null;
    if (sel && gs && V.ui) { proofSelection(sel.range); return; }
  }
  if (tool !== 'read') hideQuote();
  if (tool === 'markup') tool = markupTool();
  if (tool === 'lines') tool = lineTool();
  if (V.tool === 'text' && tool !== 'text') commitTextBox();
  // (The highlighter put down goes back to highlighting text, unless this
  // paper keeps it freehand: see freehandHere.)
  if (V.tool === 'highlight' && tool !== 'highlight' && MARK.markKind === 'free' && !freehandHere()) { MARK.markKind = 'highlight'; MARK.hlMode = 'text'; store.set('hlMode', 'text'); }
  V.tool = tool;
  V.fromRead = false;
  if (tool === 'highlight') MARK.hlMode = MARK.markKind === 'free' ? 'free' : 'text';
  hidePanel();
  hideRegionMenu();
  if (!$('#vComment').hidden) closeComment(true);
  proofClose();
  $('#viewer').dataset.markup = tool;
  $('#viewer').dataset.hl = MARK.hlMode;
  // (Nothing stays picked up under the eraser: a mark just drawn with the
  // pen is still selected, and would move with the Pencil.)
  if (tool === 'eraser' && V.ui) { try { V.ui.unselectAll(); } catch (err) { /* nothing selected */ } }
  eraserTouch(tool !== 'read');
  document.querySelectorAll('#vPalette [data-tool]').forEach(b => b.setAttribute('aria-pressed', String(toolOn(b.dataset.tool, toolSeen()))));
  if (tool !== 'read') store.set('lastTool', tool);
  paletteOptions();
  if (!V.viewer || !V.doc) return;
  const T = V.lib.AnnotationEditorType;
  const mode = tool === 'highlight' ? T.HIGHLIGHT : tool === 'text' ? T.FREETEXT : tool === 'read' ? T.NONE : T.INK;
  try {
    // The pen and the eraser share PDF.js's ink mode; strokes drawn with
    // the pen only become marks the eraser can find once PDF.js commits
    // them, which it does on a change of mode, so go through "none".
    if (tool !== 'pen' && mode === T.INK && V.viewer.annotationEditorMode === T.INK) {
      commitDrawing().then(() => { if (V.tool === tool && V.doc) V.viewer.annotationEditorMode = { mode: T.INK }; });
    } else {
      V.viewer.annotationEditorMode = { mode };
    }
  } catch (err) { /* not ready yet; the mode is set again on the next tap */ }
  modeSettle();
}
// PDF.js takes a moment to turn a tool on or off (longer on an iPad), and
// takes no notice of a change made meanwhile: a tool put down quickly left
// it still in that tool's mode, a finger's drag drawing; one picked up
// again quickly could be on here and off there. So once changes settle,
// the two are made to agree. (Not while a mark borrows the highlighter,
// nor a tool on that a save has put by for a moment.)
let MODE_T = 0;
function modeSettle(n = 0) {
  clearTimeout(MODE_T);
  MODE_T = setTimeout(() => {
    if (!V.viewer || !V.doc || !V.ui || !V.ui.getMode) return;
    const T = V.lib.AnnotationEditorType, tool = V.tool, at = V.viewer.annotationEditorMode;
    const want = tool === 'highlight' ? T.HIGHLIGHT : tool === 'text' ? T.FREETEXT : tool === 'read' ? T.NONE : T.INK;
    if (at === T.DISABLE || (at === want && V.ui.getMode() === want)) return;
    try {
      if (V.borrowed || V.saving) { /* looked at again */ }
      else if (at === want) V.ui.updateMode(want, null, true).catch(() => {});
      else if (tool === 'read' || n) V.viewer.annotationEditorMode = { mode: want };
    } catch (err) { /* not ready: looked at again */ }
    if (n < 12) modeSettle(n + 1);
  }, n ? 300 : 90);
}
// Cursors: crosshairs with a dot in the ink (or highlight) colour, and the
// ordinary text cursor over text in highlighter mode.
function crosshair(color, dot) {
  const r = Math.max(2, Math.min(6, dot));
  const svg = `<svg xmlns="http:\/\/www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">` +
    `<g stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></g>` +
    `<g stroke="#222" stroke-width="1.2" stroke-linecap="round"><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></g>` +
    `<circle cx="12" cy="12" r="${r}" fill="${color}" stroke="#fff" stroke-width="1.2"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, crosshair`;
}
function updateCursors() {
  const v = $('#viewer');
  v.style.setProperty('--pen-cursor', crosshair(MARK.penColor, MARK.penSize + 1));
  v.style.setProperty('--hl-cursor', crosshair(MARK.hlColor, 4));
  v.style.setProperty('--hl-color', MARK.hlColor);
  v.style.setProperty('--line-color', MARK.lineColor);
  const er = MARK.eraserSize, sz = er * 2 + 6, c = sz / 2;
  const ring = `<svg xmlns="http:\/\/www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}"><circle cx="${c}" cy="${c}" r="${er}" fill="rgba(255,255,255,.35)" stroke="#fff" stroke-width="3"/><circle cx="${c}" cy="${c}" r="${er}" fill="none" stroke="#222" stroke-width="1.3"/></svg>`;
  v.style.setProperty('--eraser-cursor', `url("data:image/svg+xml,${encodeURIComponent(ring)}") ${c} ${c}, cell`);
}
function applyMarkParams() {
  updateCursors();
  if (!V.bus) return;
  const P = V.lib.AnnotationEditorParamsType;
  const param = (type, value) => V.bus.dispatch('switchannotationeditorparams', { source: null, type, value });
  if (V.tool === 'pen') { param(P.INK_COLOR, MARK.penColor); param(P.INK_THICKNESS, MARK.penSize); param(P.INK_OPACITY, 1); }
  if (V.tool === 'highlight' || V.tool === 'comment') param(P.HIGHLIGHT_COLOR, MARK.hlColor);
  if (V.tool === 'text') { param(P.FREETEXT_COLOR, MARK.textColor); param(P.FREETEXT_SIZE, MARK.textSize); }
}
// (The toolbar's icons carry their tool's colour, --sw on the button: a part
// filled with it (.ic-fill: the highlighter's broad stroke), or a line of it
// (.ic-ink) with a light edge in the dark (.ic-halo). Hidden where an icon is used elsewhere.)
const KIND_ICONS = {
  highlight: '<svg class="i" viewBox="0 0 24 24"><path d="M14.5 2.8l5 5-7.5 7.5H7v-5z"/><path d="M11 6.3l5 5"/><path class="ic-plain" d="M4 20.5h9"/><path class="ic-fill" d="M5.4 17.8h15.6l-1.8 4.4H3.6z"/></svg>',
  free: '<svg class="i" viewBox="0 0 24 24"><path d="M4 16c3-6 5-6 7-2s4 4 9-4"/><path d="M4 20.5h16" opacity=".4"/><path class="ic-halo" d="M4 20.5h16"/><path class="ic-ink" d="M4 20.5h16"/></svg>',
  underline: '<svg class="i" viewBox="0 0 24 24"><path d="M7 4v6a5 5 0 0 0 10 0V4"/><path d="M5 20h14"/><path class="ic-halo" d="M5 20h14"/><path class="ic-ink" d="M5 20h14"/></svg>',
  strike: '<svg class="i" viewBox="0 0 24 24"><path d="M16.5 7.5C16 5.6 14.3 4.5 12 4.5c-2.8 0-4.5 1.5-4.5 3.4 0 4.2 9.4 2.6 9.4 7.4 0 2.2-2 3.7-4.9 3.7-2.6 0-4.6-1.3-5-3.3"/><path d="M4 12h16"/><path class="ic-halo" d="M4 12h16"/><path class="ic-ink" d="M4 12h16"/></svg>',
};
const KINDS = [['highlight', 'Highlight text'], ['free', 'Freehand highlight'], ['underline', 'Underline'], ['strike', 'Strike through']];
// The style button shows the tool's colour (or the eraser's size); it opens
// a small panel beside the toolbar with the tool's choices, so the toolbar
// itself stays one row (or one column) of buttons.
function toolColor() {
  const t = V.tool;
  return t === 'pen' ? MARK.penColor : t === 'underline' || t === 'strike' ? MARK.lineColor : t === 'text' ? MARK.textColor : MARK.hlColor;
}
const kindName = k => KINDS.find(([x]) => x === k)[1];
function setKind(kind) {
  if (kind === 'underline' || kind === 'strike') { MARK.lineKind = kind; store.set('lineKind', kind); setTool(kind); }
  else {
    // (Chosen for the paper open: kept for it.)
    if (V.file) { if (kind === 'free') FREEHAND.add(V.file.id); else FREEHAND.delete(V.file.id); store.set('freehandPapers', [...FREEHAND].slice(-300)); }
    MARK.markKind = kind; MARK.hlMode = kind === 'free' ? 'free' : 'text'; store.set('hlMode', MARK.hlMode); setTool('highlight');
  }
}
// Papers whose highlighter is freehand: those where you chose it (kept,
// across putting it down and opening the paper again), and those with no
// text to highlight (a scan without a text layer), found when they open.
// Elsewhere it starts as the text highlighter.
const FREEHAND = new Set(store.get('freehandPapers', []));
const freehandHere = () => !!(V.file && (FREEHAND.has(V.file.id) || V.noText));
async function highlighterFor(doc, file) {
  V.noText = false;
  // (Text on the first few pages: enough to say the paper has some.)
  let chars = 0;
  for (let n = 1; n <= Math.min(3, doc.numPages) && chars < 40; n++) {
    try { chars += (await (await doc.getPage(n)).getTextContent()).items.reduce((k, it) => k + (it.str || '').trim().length, 0); } catch (err) { chars = 40; }
  }
  if (doc !== V.doc || V.file !== file) return;
  V.noText = chars < 40;
  const free = freehandHere();
  if (free === (MARK.markKind === 'free')) return;
  MARK.markKind = free ? 'free' : 'highlight';
  MARK.hlMode = free ? 'free' : 'text';
  if (V.tool === 'highlight') setTool('highlight');
  else paletteOptions();
}
// (Proof has no colour to choose: corrections are red.)
const hasOptions = t => !!t && t !== 'read' && t !== 'select' && t !== 'proof';
// The colour each tool would use, in its icon.
function toolInks() {
  [['#vpMarkup', MARK.hlColor], ['#vpLines', MARK.lineColor], ['[data-tool="pen"]', MARK.penColor], ['[data-tool="text"]', MARK.textColor], ['[data-tool="comment"]', MARK.hlColor]].forEach(([sel, c]) => {
    const b = $('#vPalette ' + sel);
    b.style.setProperty('--sw', c);
    const w = wellOf(b);
    if (w) w.style.setProperty('--sw', c);
  });
  const e = wellOf($('#vPalette [data-tool="eraser"]'));
  if (e) e.firstChild.style.setProperty('--d', 7 + 5 * Math.max(0, ERASER_SIZES.indexOf(MARK.eraserSize)) + 'px');
}
// The tool in use opens to show its colour (the eraser, its size) as a
// button beside it in the toolbar: pressed, its colours, sizes and kinds.
const wellOf = b => { const w = b && b.nextElementSibling; return w && w.classList.contains('vp-well') ? w : null; };
// (Either button's tool.)
const toolBy = b => (b.classList.contains('vp-well') ? b.previousElementSibling : b);
function makeWells() {
  $('#vPalette').querySelectorAll('[data-tool]').forEach(b => {
    const k = b.dataset.tool;
    if (!hasOptions(k)) return;
    const w = document.createElement('button');
    w.type = 'button'; w.className = 'vp-well' + (k === 'eraser' ? ' ring' : '');
    w.innerHTML = '<i></i>';
    w.title = { markup: 'Colours and freehand', lines: 'Colours and strikethrough', comment: 'Colours', eraser: 'Sizes' }[k] || 'Colours and sizes';
    w.setAttribute('aria-label', w.title);
    w.setAttribute('aria-haspopup', 'true');
    b.after(w);
  });
}
// (Held, the toolbar keeps still under the finger: the button comes once the
// options it opened are put away.)
let OPENING = false;
function wellsShow(has) {
  const pal = $('#vPalette');
  if (OPENING || (panelOpen() && PANEL_BY && !PANEL_BY.classList.contains('vp-well'))) {
    // (But the last tool's, held straight from it, isn't seen: its room is
    // kept until then.)
    pal.querySelectorAll('.vp-well.on').forEach(w => {
      const gone = w.previousElementSibling.getAttribute('aria-pressed') !== 'true';
      w.classList.toggle('gone', gone); w.previousElementSibling.classList.toggle('welled', !gone);
    });
    return;
  }
  let moved = false;
  pal.querySelectorAll('.vp-well').forEach(w => {
    const b = w.previousElementSibling, on = has && b.getAttribute('aria-pressed') === 'true';
    w.classList.remove('gone');
    b.classList.toggle('welled', on);
    if (on !== w.classList.contains('on')) { moved = true; w.classList.toggle('on', on); }
    if (on) w.setAttribute('aria-expanded', String(panelOpen())); else w.removeAttribute('aria-expanded');
  });
  if (moved && !DRAG.on) { palSpot(); backSoon(); }
}
// The toolbar's place goes by its size without that button, so the tools
// before it stay where they are; moved over only if it wouldn't fit.
function palSize() {
  const pal = $('#vPalette'), side = pal.classList.contains('vertical'), size = side ? 'offsetHeight' : 'offsetWidth';
  const wells = [...pal.querySelectorAll('.vp-well')], on = wells.find(w => w.classList.contains('on'));
  const base = pal[size] - wells.reduce((n, w) => n + w[size], 0);
  return { side, base, full: base + (on ? on.previousElementSibling[size] : 0) };
}
function palSpot() {
  const pal = $('#vPalette'), dock = paletteDock();
  if (dock === 'top') { palStart(); return; }
  if (!pal.offsetWidth) return;
  const { side, base, full } = palSize(), A = pageArea();
  const p = side ? edgeSpot(dock, pal.offsetWidth, base) : edgeSpot(dock, base, pal.offsetHeight);
  if (side) p.top = Math.max(A.T + 8, Math.min(p.top, A.H - full - 8));
  else p.left = Math.max(A.L + 4, Math.min(p.left, A.W - A.R - full - 4));
  pal.style.left = Math.round(p.left) + 'px';
  if (side) pal.style.top = Math.round(p.top) + 'px';
}
function paletteOptions() {
  // Each button shows its kind (its icon, a dot for the less usual one, and
  // its name); and says what holding it has.
  [['#vpMarkup', 'markup', MARK.markKind, 'free', 'H'], ['#vpLines', 'lines', MARK.lineKind, 'strike', 'U']].forEach(([sel, btn, kind, odd, key]) => {
    const b = $(sel);
    b.innerHTML = KIND_ICONS[kind] || KIND_ICONS[btn === 'markup' ? 'highlight' : 'underline'];
    b.classList.toggle('odd-kind', kind === odd);
    b.dataset.name = kindName(kind);
    b.dataset.tip = kindName(kind) + ' (' + key + ')';
  });
  toolInks();
  $('#vPalette').querySelectorAll('[data-tool]').forEach(b => {
    const k = b.dataset.tool, has = hasOptions(k);
    b.classList.toggle('has-alt', has);
    if (!has) return;
    const more = { markup: 'colours and freehand', lines: 'colours and strikethrough', comment: 'colours', eraser: 'sizes' }[k] || 'colours and sizes';
    b.dataset.tip = b.dataset.tip || b.title;
    b.dataset.name = b.dataset.name || b.getAttribute('aria-label');
    b.title = b.dataset.tip.replace(/\.$/, '') + '. Hold for ' + more + '.';
    b.setAttribute('aria-label', b.dataset.name + '; hold, or Down Arrow, for ' + more);
    b.setAttribute('aria-haspopup', 'true');
  });
  optionsShow();
}
// Pressing a tool picks it up, ready, in the colour it last had (in its
// icon), and pressing it again puts it down. Holding it (or a
// right-click, or Down Arrow) picks it up with its colours, sizes and kinds
// (#vpPanel) open beside it, the colour it has right beside the tool: slide
// to another and let go, or let go first and press one. The colour button
// beside a tool in use opens the same (makeWells), pressed, or held to slide.
const panelOpen = () => !$('#vpPanel').hidden;
function optionsShow() {
  const box = $('#vpPanel'), pal = $('#vPalette');
  const has = hasOptions(toolSeen()) && !pal.hidden && !pal.classList.contains('leaving');
  if (!has || (PANEL_BY && !toolOn(PANEL_BY.dataset.tool || PANEL_BY.previousElementSibling.dataset.tool, toolSeen()))) box.hidden = true;
  else if (!box.hidden) renderPanel();
  wellsShow(has);
  pal.querySelectorAll('[data-tool]').forEach(b => {
    if (has && b.getAttribute('aria-pressed') === 'true') b.setAttribute('aria-expanded', String(!box.hidden)); else b.removeAttribute('aria-expanded');
  });
}
// In the top row the tools stand in the middle, whichever one's on, and the
// grip is at the row's left end, the side of the screen.
function palStart() {
  const row = $('#vPalRow'), pal = $('#vPalette'), del = $('#vpDelete'), grip = $('#vpGrip');
  // (Not while it's dragged: that room would make the column as wide.)
  if (DRAG.on || row.hidden || !row.clientWidth || pal.parentNode !== row) return 0;
  // (Delete comes and goes at its end, and doesn't move it; nor does the
  // colour button move the tools before it.)
  // (The toolbar's own width takes in the room after the grip.)
  const gap = parseFloat(grip.style.marginRight) || 0, { base, full } = palSize(), g = grip.offsetWidth;
  const w = base - gap - g - (del.hidden ? 0 : del.offsetWidth + 2);
  const x = Math.round(Math.max(0, Math.min((row.clientWidth - w) / 2 - 4 - g, row.clientWidth - (full - gap) - 12)));
  if (x !== gap) grip.style.marginRight = x + 'px';
  return x;
}
// (Its buttons can take their size a moment after it's put there.)
// (Its groups of buttons and the row watched, not the toolbar: that's made
// wider by the room after its grip.)
{
  const ro = new ResizeObserver(() => { if (paletteDock() === 'top') palStart(); });
  [...$('#vPalette').querySelectorAll('.vp-group'), $('#vPalRow')].forEach(el => ro.observe(el));
}
// (What's chosen first in it, as it opens, is lined up with the tool: which
// one is kept, so it stays where it is as others are chosen.)
let PANEL_AT = 0, PANEL_BY = null;
const panelMain = () => { const box = $('#vpPanel'), c = [...box.querySelectorAll('[data-color]')]; return c.length ? c : [...box.querySelectorAll('[data-ersize]')]; };
function openPanel(by) {
  const box = $('#vpPanel');
  if (!hasOptions(V.tool) || $('#vPalette').hidden || !box.hidden) return;
  box.hidden = false;
  PANEL_AT = -1;
  PANEL_BY = by || $('#vPalette [data-tool][aria-pressed="true"]');
  optionsShow();
  if (!LESS_MOTION.matches) box.animate([{ opacity: 0, transform: 'scale(.25)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2, 1.2, .4, 1)' });
}
function panelHTML(t, pencil, col) {
  // (A row has the chosen colour's name under it; a column, at the sides, the
  // highlighter's each beside it: yours, or their own.)
  const pencilIcon = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
  const sw = (list, cur) => {
    const hl = list === HL_COLORS, named = hl && col, shown = n => hl ? hlShown(n) : n, now = (list.find(x => x[1] === cur) || [''])[0];
    const names = (words, cls) => `<button type="button" class="vpp-edit${cls}" data-hl-names title="Name colours\u2026" aria-label="Name colours\u2026">${words}</button>`;
    return `<div class="vpp-colours"><div class="vpp-row${named ? ' vpp-hl' : ''}">` + list.map(([n, c]) => `<button type="button" class="vp-sw${named ? ' named' : ''}${c === cur ? ' on' : ''}" data-color="${c}" data-name="${esc(shown(n))}" aria-pressed="${c === cur}" aria-label="${esc(hl ? hlLabel(n) : n)}" style="--sw:${c}">${named ? `<span>${esc(shown(n))}</span>` : ''}</button>`).join('') +
      (named && gs ? names(pencilIcon + '<span>Name colours\u2026</span>', '') : '') + `</div>` +
      (col ? '' : hl && gs ? names(`<span class="vpp-now">${esc(shown(now))}</span>` + pencilIcon, ' vpp-name') : `<div class="vpp-name" aria-hidden="true"><span class="vpp-now">${esc(shown(now))}</span></div>`) + `</div>`;
  };
  const sizes = (list, now, name, cls, inner) => `<div class="vpp-row">` + list.map((z, i) => { const n = name[i]; return `<button type="button" class="vp-size${cls}${z === now ? ' on' : ''}" ${inner(z, i, n)}</button>`; }).join('') + `</div>`;
  let h = '';
  if (MARKUP_TOOLS.has(t)) {
    const pair = (label, kinds, now, words) => `<div class="vpp-row vpp-pair${words ? ' worded' : ''}" role="group" aria-label="${label}">` + kinds.map((k, i) => `<button type="button" data-kind="${k}" aria-pressed="${now === k}" title="${kindName(k)}" aria-label="${kindName(k)}">${KIND_ICONS[k]}${words ? `<span>${words[i]}</span>` : ''}</button>`).join('') + `</div>`;
    h += t === 'highlight' ? sw(HL_COLORS, MARK.hlColor) : sw(PEN_COLORS, MARK.lineColor);
    h += LINE_TOOLS.has(t) ? pair('Kind of line', ['underline', 'strike'], t, ['Underline', 'Strike']) : pair('Kind of highlighter', ['highlight', 'free'], MARK.markKind === 'free' ? 'free' : 'highlight', ['Text', 'Freehand']);
  } else if (t === 'pen') {
    h += sw(PEN_COLORS, MARK.penColor) + sizes(PEN_SIZES, MARK.penSize, ['Fine', 'Medium', 'Thick'], '', (z, i, n) => `data-size="${z}" title="${n}" aria-label="${n}"><i style="--d:${3 + z * 2}px"></i>`);
    // (The Pencil's pressure: only where it's used.)
    if (pencil) h += `<div class="vpp-row"><button type="button" class="vp-press" role="switch" aria-checked="${PRESS.on}" data-press><span>Pressure</span><span class="vp-tg" aria-hidden="true"></span></button></div>`;
  } else if (t === 'text') {
    h += sw(PEN_COLORS, MARK.textColor) + sizes(TEXT_SIZES, MARK.textSize, ['Small', 'Medium', 'Large'], ' vp-tsize', (z, i, n) => `data-tsize="${z}" title="${n} text" aria-label="${n} text" style="font-size:${10 + i * 4}px">A`);
  } else if (t === 'comment') {
    h += sw(HL_COLORS, MARK.hlColor);
  } else if (t === 'eraser') {
    h += `<div class="vpp-row"><button type="button" class="vp-mode${MARK.eraserMode === 'part' ? ' on' : ''}" data-ermode="part" title="Rub out parts of marks" aria-label="Rub out parts of marks"><svg class="i" viewBox="0 0 24 24"><path d="M4 15c3-6 5-6 7-2"/><path d="M15 11c2-2 3-3 5-5" stroke-dasharray="2 3"/></svg></button>` +
      `<button type="button" class="vp-mode${MARK.eraserMode === 'whole' ? ' on' : ''}" data-ermode="whole" title="Remove whole marks" aria-label="Remove whole marks"><svg class="i" viewBox="0 0 24 24"><path d="M4 16c3-6 5-6 7-2s4 4 9-4" stroke-dasharray="2 3"/></svg></button></div>` +
      sizes(ERASER_SIZES, MARK.eraserSize, ['Small', 'Medium', 'Large'], '', (r, i, n) => `data-ersize="${r}" title="${n} eraser" aria-label="${n} eraser"><i class="ring" style="--d:${6 + i * 5}px"></i>`);
  }
  return h;
}
function renderPanel() {
  const box = $('#vpPanel');
  if (!hasOptions(V.tool)) return;
  const col = $('#vPalette').classList.contains('vertical');
  box.classList.toggle('col', col);
  box.innerHTML = panelHTML(V.tool, V.pencil, col);
  if (PANEL_AT < 0) PANEL_AT = Math.max(0, panelMain().findIndex(b => b.classList.contains('on')));
  placePanel();
}
// (A colour pointed at, or slid to: its name in place of the chosen one's.)
function panelName(b) {
  const now = $('#vpPanel .vpp-now'), c = b && b.dataset.color ? b : $('#vpPanel [data-color].on');
  if (now && c) now.textContent = c.dataset.name;
}
$('#vpPanel').addEventListener('pointerover', ev => { if (ev.pointerType !== 'touch' && !SLIDE) panelName(ev.target.closest('[data-color]')); });
$('#vpPanel').addEventListener('pointerleave', () => { if (!SLIDE) panelName(null); });
// Beside the tool in use, on the page's side of the toolbar.
function placeBeside(box) {
  // (By their places in the layout, not where they're drawn: the toolbar
  // may still be gliding there.)
  const pal = $('#vPalette'), A = pageArea(), on = PANEL_BY && PANEL_BY.offsetWidth ? PANEL_BY : pal.querySelector('[data-tool][aria-pressed="true"]') || pal;
  const inPal = on.offsetParent === pal, x = on.offsetLeft + (inPal ? pal.offsetLeft : 0), y = on.offsetTop + (inPal ? pal.offsetTop - pal.scrollTop : 0);
  const w = box.offsetWidth, h = box.offsetHeight, dock = paletteDock();
  // (The colour it has level with the tool, not the panel's middle.)
  const c = panelMain()[PANEL_AT];
  let mx = w / 2, my = h / 2;
  if (c) { mx = c.offsetWidth / 2; my = c.offsetHeight / 2; for (let o = c; o && o !== box; o = o.offsetParent) { mx += o.offsetLeft; my += o.offsetTop; } mx += box.clientLeft; my += box.clientTop; }
  let left = x + on.offsetWidth / 2 - mx, top = y + on.offsetHeight / 2 - my;
  if (dock === 'left') left = pal.offsetLeft + pal.offsetWidth + 8;
  else if (dock === 'right') left = pal.offsetLeft - w - 8;
  // (Where it comes to rest: a panel opening below may still be raising it.)
  else top = dock === 'top' ? A.T + 8 : edgeSpot('bottom', pal.offsetWidth, pal.offsetHeight).top - h - 8;
  box.style.left = Math.max(A.L + 8, Math.min(A.W - A.R - w - 8, left)) + 'px';
  box.style.top = Math.max(A.T + 8, Math.min(A.H - h - 8, top)) + 'px';
  // (It grows out of the tool.)
  box.style.transformOrigin = x + on.offsetWidth / 2 - parseFloat(box.style.left) + 'px ' + (y + on.offsetHeight / 2 - parseFloat(box.style.top)) + 'px';
}
function placePanel() {
  if (!panelOpen() || $('#vPalette').hidden) return;
  placeBeside($('#vpPanel'));
}
function hidePanel() {
  const box = $('#vpPanel');
  if (!box) return;
  // (The focus, in it: back on its tool.)
  const at = box.contains(document.activeElement) && (PANEL_BY || $('#vPalette [data-tool][aria-pressed="true"]'));
  box.hidden = true;
  if (at) at.focus({ preventScroll: true });
  optionsShow();
}
// Held, without letting go: a slide chooses. Along the toolbar, by how far
// (the finger needn't leave it); over the options, what's under the finger.
// Let go, it's chosen and they close; let go elsewhere, nothing changes.
let SLIDE = null, HELD_AT = 0;
function slideOver(x, y) {
  const box = $('#vpPanel'), r = box.getBoundingClientRect(), at = document.elementFromPoint(x, y);
  const b = at && box.contains(at) && at.closest('[data-color], [data-kind], [data-size], [data-tsize], [data-ermode], [data-ersize]');
  if (b) return b;
  const dock = paletteDock(), side = dock === 'left' || dock === 'right';
  if (!{ top: y < r.top, bottom: y > r.bottom, left: x < r.left, right: x > r.right }[dock]) return null;
  const list = panelMain(), a = list[0] && list[0].getBoundingClientRect(), z = list[1] && list[1].getBoundingClientRect();
  if (!z) return null;
  const step = side ? z.top - a.top : z.left - a.left, d = side ? y - SLIDE.y : x - SLIDE.x;
  return list[Math.max(0, Math.min(list.length - 1, PANEL_AT + Math.round(d / step)))];
}
function slideTo(b) {
  $('#vpPanel').querySelectorAll('.at').forEach(o => { if (o !== b) o.classList.remove('at'); });
  if (b) b.classList.add('at');
  panelName(b);
  toolInks();
  const by = toolBy(SLIDE.b);
  if (b && b.dataset.color) [by.querySelector('.ic-ink, .ic-fill') && by, wellOf(by)].forEach(i => { if (i) i.style.setProperty('--sw', b.dataset.color); });
}
function slideStart(b, ev) {
  if (SLIDE) SLIDE.b.classList.remove('held');
  SLIDE = { b, id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false };
  b.classList.add('held');
}
function slideEnd(ev, drop) {
  const s = SLIDE;
  if (!s || ev.pointerId !== s.id) return;
  const to = s.moved && !drop && panelOpen() ? slideOver(ev.clientX, ev.clientY) : null;
  if (s.moved && panelOpen()) slideTo(null);
  SLIDE = null;
  s.b.classList.remove('held');
  if (!s.moved || drop) return;
  if (to) chooseOption(to);
  // (Seen chosen, for an instant.)
  const box = $('#vpPanel');
  if (box.hidden) return;
  if (to && !LESS_MOTION.matches) { const key = SLIDE_SHUT = {}; setTimeout(() => { if (SLIDE_SHUT === key && !SLIDE) hidePanel(); }, 180); } else hidePanel();
}
let SLIDE_SHUT = null;
window.addEventListener('pointermove', ev => {
  const s = SLIDE;
  if (!s || ev.pointerId !== s.id || !panelOpen()) return;
  if (!s.moved && Math.hypot(ev.clientX - s.x, ev.clientY - s.y) < 10) return;
  s.moved = true;
  slideTo(slideOver(ev.clientX, ev.clientY));
}, true);
window.addEventListener('pointerup', ev => slideEnd(ev), true);
window.addEventListener('pointercancel', ev => slideEnd(ev, true), true);
// (The slide isn't a scroll of the page, or of a toolbar too long for it.)
$('#vPalette').addEventListener('touchmove', ev => { if (SLIDE && ev.cancelable) ev.preventDefault(); }, { passive: false });
// Hold a tool (or right-click it, or press Down Arrow on it) for its colours,
// sizes and kinds; a tap picks it up or puts it down. The colour button
// beside it, held, is the same. Undo, held, is Redo.
(() => {
  let hold = null, swapped = 0;
  const options = (b, keys) => {
    const tool = toolBy(b).dataset.tool;
    if (!hasOptions(tool) || $('#vPalette').hidden) return;
    if (panelOpen()) hidePanel();
    OPENING = true;
    try {
      if (!toolOn(tool, V.tool)) setTool(tool);
      openPanel(b);
    } finally { OPENING = false; }
    const c = keys && ($('#vpPanel .on') || $('#vpPanel button'));
    if (c) c.focus({ preventScroll: true });
  };
  const redo = () => {
    if (!V.bus || !V.canRedo) { toast('Nothing to redo.', 1800); return; }
    V.bus.dispatch('editingaction', { source: null, name: 'redo' });
    toast('Redone', 1400);
  };
  const run = act => {
    swapped = Date.now();
    // (Any selection the long press began goes.)
    try { getSelection().removeAllRanges(); } catch (err) { /* none */ }
    act();
  };
  const stopClick = () => {
    const stop = e => { e.stopPropagation(); e.preventDefault(); };
    // (However long it's held: until just after it's let go, or the next
    // press, which is its own.)
    const gone = () => window.removeEventListener('click', stop, true), off = () => setTimeout(gone, 600);
    window.addEventListener('pointerdown', gone, { capture: true, once: true });
    window.addEventListener('click', stop, { capture: true, once: true });
    ['pointerup', 'pointercancel'].forEach(n => window.addEventListener(n, off, { capture: true, once: true }));
  };
  makeWells();
  const tools = [...$('#vPalette').querySelectorAll('[data-tool]')].filter(b => hasOptions(b.dataset.tool)).flatMap(b => [b, wellOf(b)]);
  tools.forEach(b => b.addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowDown' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    ev.preventDefault(); ev.stopPropagation();
    options(b, true);
  }));
  tools.map(b => [b, () => options(b), true]).concat([[$('#vpUndo'), redo]]).forEach(([b, act, slides]) => {
    b.addEventListener('pointerdown', ev => {
      if (ev.button > 0) return;
      clearTimeout(hold && hold.t);
      hold = { x: ev.clientX, y: ev.clientY, t: setTimeout(() => {
        hold = null; HELD_AT = performance.now(); stopClick();
        if (slides) slideStart(b, ev);
        run(act);
      }, slides ? 350 : 450) };
    });
    b.addEventListener('pointermove', ev => { if (hold && Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) > 10) { clearTimeout(hold.t); hold = null; } });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, () => { if (hold) { clearTimeout(hold.t); hold = null; } }));
    // (A long press can also send a right-click: not a second switch.)
    b.addEventListener('contextmenu', ev => { ev.preventDefault(); if (Date.now() - swapped > 800) run(act); });
    b.addEventListener('selectstart', ev => ev.preventDefault());
  });
})();
document.addEventListener('pointerdown', ev => {
  // (The button that opened it closes it itself.)
  if (!panelOpen() || ev.target.closest('#vpPanel, .vp-well')) return;
  hidePanel();
}, true);
$('#vpPanel').addEventListener('click', ev => chooseOption(ev.target));
function chooseOption(el) {
  const t = V.tool;
  // Name colours...: Settings, at the highlighter's colours.
  if (el.closest('[data-hl-names]')) {
    hidePanel();
    $('#settingsBtn').click();
    setTimeout(() => { setSettingsTab('look'); const s = $('#hlNamesSec'); if (s) s.scrollIntoView({ block: 'start' }); const i = $('#hlNames input'); if (i) i.focus(); }, 450);
    return;
  }
  // The toolbox sets the colour and size of the next mark: the drawing in
  // progress is finished first, and nothing selected takes the change.
  if (el.closest('[data-color], [data-size], [data-tsize]')) {
    if (t === 'pen') endStrokes();
    if (V.ui) V.ui.unselectAll();
  }
  const kd = el.closest('[data-kind]');
  if (kd) { if (kd.getAttribute('aria-pressed') !== 'true') { setKind(kd.dataset.kind); openPanel(PANEL_BY); } }
  const c = el.closest('[data-color]');
  if (c) {
    const v = c.dataset.color;
    if (t === 'pen') { MARK.penColor = v; store.set('penColor', v); }
    else if (t === 'underline' || t === 'strike') { MARK.lineColor = v; store.set('lineColor', v); }
    else if (t === 'text') { MARK.textColor = v; store.set('textColor', v); }
    else { MARK.hlColor = v; store.set('hlColor', v); }
    useColour(t === 'pen' || t === 'underline' || t === 'strike' || t === 'text' ? 'pen' : 'hl', v);
  }
  const z = el.closest('[data-size]');
  if (z) { MARK.penSize = +z.dataset.size; store.set('penSize', MARK.penSize); }
  const pr = el.closest('[data-press]');
  if (pr) { PRESS.on = !PRESS.on; store.set('penPressure', PRESS.on); pr.setAttribute('aria-checked', String(PRESS.on)); }
  const ts = el.closest('[data-tsize]');
  if (ts) { MARK.textSize = +ts.dataset.tsize; store.set('textSize', MARK.textSize); }
  const em = el.closest('[data-ermode]');
  if (em) { MARK.eraserMode = em.dataset.ermode; store.set('eraserMode', MARK.eraserMode); }
  const es = el.closest('[data-ersize]');
  if (es) { MARK.eraserSize = +es.dataset.ersize; store.set('eraserSize', MARK.eraserSize); }
  // (A colour chosen: put away. A size or kind chosen, they stay.)
  if (c) hidePanel();
  paletteOptions();
  applyMarkParams();
  saveToolPrefs();
}
// The tools' colours, sizes and kinds are kept on this device and with your
// Google account (so they survive Linden being updated).
const TOOL_PREFS = ['penColor', 'penSize', 'hlColor', 'hlMode', 'lineKind', 'lineColor', 'textColor', 'textSize', 'eraserMode', 'eraserSize'];
let toolPrefsTimer = 0;
function saveToolPrefs() {
  clearTimeout(toolPrefsTimer);
  toolPrefsTimer = setTimeout(() => {
    if (!gs) return;
    const tools = {};
    TOOL_PREFS.forEach(k => { tools[k] = MARK[k]; });
    sendPrefs({ tools });
  }, 1500);
}
function applyToolPrefs(tools) {
  if (!tools) return;
  TOOL_PREFS.forEach(k => { if (tools[k] != null) { MARK[k] = tools[k]; store.set(k, tools[k]); } });
  MARK.markKind = MARK.hlMode === 'free' ? 'free' : 'highlight';
  if (V.viewer) { paletteOptions(); applyMarkParams(); }
}
// (Delete comes only for marks selected together, by a box drawn round them,
// with no toolbar of their own to delete them with. Never for one just made:
// PDF.js keeps a new drawing selected.)
let DELETE_TIMER = 0;
function paletteState() {
  // (Held, it's Redo: so there while either can be done.)
  const u = $('#vpUndo'), del = $('#vpDelete');
  u.disabled = !V.canUndo && !V.canRedo;
  u.classList.toggle('none', !V.canUndo);
  u.classList.toggle('has-alt', !!V.canRedo);
  clearTimeout(DELETE_TIMER);
  const show = on => { if (del.hidden === on) { del.hidden = !on; placePalette(); } };
  // (Drawings among them show their boxes, but no toolbar.)
  const want = () => !!V.selected && REGION.picked.length > 0 && REGION.picked.every(isPicked) && !document.querySelector('#vPages .bar-on');
  if (!want()) show(false);
  else if (del.hidden) DELETE_TIMER = setTimeout(() => show(want()), 250);
}
// Shows or hides the toolbar (or its pencil button) with a short fade;
// what's going away stays in place until it has faded.
function fadeShown(el, show) {
  clearTimeout(el.fadeTimer);
  if (show) {
    el.classList.remove('leaving');
    if (!el.hidden) return;
    el.hidden = false;
    el.classList.add('entering');
    void el.offsetWidth;
    el.classList.remove('entering');
  } else if (!el.hidden) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || $('#viewer').hidden) { el.hidden = true; return; }
    el.classList.add('leaving');
    el.fadeTimer = setTimeout(() => { el.hidden = true; el.classList.remove('leaving'); }, 520);
  }
}
function showPalette() {
  const open = store.get('paletteOpen', true), pill = $('#vpShow');
  fadeShown($('#vPalette'), gs && open);
  // (Tucked away: the small button comes once the toolbar is on its way;
  // given its place then, as it has no size to place it by while hidden.)
  clearTimeout(pill.waitTimer);
  if (gs && !open && pill.hidden && !$('#vPalette').hidden) pill.waitTimer = setTimeout(() => { fadeShown(pill, store.get('paletteOpen', true) === false); placePalette(); }, 300);
  else fadeShown(pill, gs && !open);
  placePalette();
  paletteState();
  if (!$('#vBack').hidden) showBack();
}
// Where the toolbar is kept is saved with your Google account too (one
// place for iPad, one for iPhone, one for a computer), so it's where you
// left it after Linden is updated and in any browser on that device.
const deviceKind = () => /iPhone|iPod/.test(navigator.userAgent) ? 'iphone'
  : /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ipad' : 'desktop';
function savePalettePlace() {
  if (!gs) return;
  sendPrefs({ ['palette.' + deviceKind()]: { dock: paletteDock(), pos: store.get('palettePos', null), snap: store.get('paletteSnap', 'bottom'), pencil: !!store.get('pencil', false) } });
}
// The toolbar's kept along an edge of the page area: its left, its right or
// its bottom, or the top, where it's a row of the top bar. On a phone, the
// top or the bottom. (Where it was put before it had four places to be: the
// side it was docked at, else the bottom.)
const DOCKS = ['left', 'right', 'top', 'bottom'];
function paletteDock() {
  let d = store.get('paletteDock', null);
  if (!DOCKS.includes(d)) { const pos = store.get('palettePos', null); d = phoneMQ.matches ? store.get('paletteSnap', 'bottom') : (pos && pos.dock) || 'bottom'; }
  return phoneMQ.matches && d !== 'top' ? 'bottom' : d;
}
function setDock(d) {
  store.set('paletteDock', d);
  // (As an older version of the app would keep the same place.)
  store.set('palettePos', d === 'left' || d === 'right' ? { x: d === 'left' ? 0 : 1, y: 0.3, dock: d } : null);
  store.set('paletteSnap', d === 'top' ? 'top' : 'bottom');
  savePalettePlace();
}
// The height the panel below the page takes (0 when it's shut).
function peekTaken() { const p = $('#vPeek'); return p && !p.hidden && !p.classList.contains('leaving') ? p.offsetHeight : 0; }
// (The toolbar's place when not put anywhere: just above that panel.)
function peekRoom() { $('#viewer').style.setProperty('--peek-h', peekTaken() + 'px'); placePalette(); }
// The page area, within .v-body: clear of the panels at its sides (L and R
// are their widths), the bars above (T) and the panel below (H).
function pageArea() {
  const b = $('.v-body'), cl = $('#viewer').classList;
  return { W: b.clientWidth, H: b.clientHeight - peekTaken(), T: topH(),
    L: cl.contains('side-open') ? $('#vSide').offsetWidth : 0, R: cl.contains('fside-open') ? $('#vFSide').offsetWidth : 0 };
}
// Where something w by h goes along an edge: in its middle (the comments
// beside the page left clear, if there's room); at the sides, clear of the
// page rail, the scroll bar, 22px wide at the right. corner: the button it
// tucks into, at the right along the top or the bottom.
function edgeSpot(dock, w, h, corner) {
  // (The bottom row keeps clear of an iPad's or iPhone's home bar.)
  const safe = dock === 'bottom' ? parseFloat(getComputedStyle($('.v-body')).getPropertyValue('--safe-b')) || 0 : 0;
  const A = pageArea(), wide = A.W - A.L - A.R;
  if (dock === 'left' || dock === 'right') return { left: dock === 'left' ? A.L + 8 : A.W - w - (A.R ? A.R + 8 : 0) - 26, top: Math.max(A.T + 8, A.T + (A.H - A.T - h) / 2) };
  const cm = cmTaken(), room = w + 24 <= wide - cm ? wide - cm : wide;
  return { left: corner ? A.W - A.R - w - (A.R ? 34 : 16) : A.L + (room - w) / 2, top: dock === 'top' ? A.T + 8 : A.H - h - 16 - safe };
}
function placePalette() {
  if (DRAG.on) return;
  const pal = $('#vPalette'), show = $('#vpShow'), row = $('#vPalRow'), body = $('.v-body');
  const dock = paletteDock(), side = dock === 'left' || dock === 'right', top = dock === 'top';
  const rowWas = !row.hidden;
  row.hidden = !top || pal.hidden || pal.classList.contains('leaving');
  // (Gone from under hidden bars: they don't slide past where it was.)
  const jump = rowWas && row.hidden && $('#viewer').classList.contains('bars-hidden');
  if (jump) $('#vTop').style.transition = 'none';
  barsKeep();
  if (jump) { void $('#vTop').offsetWidth; $('#vTop').style.transition = ''; }
  if (top && pal.parentNode !== row) row.prepend(pal);
  else if (!top && pal.parentNode !== body) body.insertBefore(pal, $('#vpPanel').parentNode === body ? $('#vpPanel') : $('#vpShow'));
  pal.classList.toggle('vertical', side);
  pal.classList.toggle('in-bar', top);
  if (top) palStart(); else $('#vpGrip').style.marginRight = '';
  show.classList.toggle('at-top', top);
  show.classList.toggle('placed', side);
  pal.dataset.dock = show.dataset.dock = dock;
  [pal, show].forEach(el => {
    el.style.left = el.style.top = el.style.maxHeight = '';
    if (!el.offsetWidth || (el === pal ? top : !side)) return;
    if (side) { const A = pageArea(); el.style.maxHeight = Math.max(120, A.H - A.T - 16) + 'px'; }
    if (el === pal) { palSpot(); return; }
    const p = edgeSpot(dock, el.offsetWidth, el.offsetHeight);
    el.style.left = Math.round(p.left) + 'px';
    if (side) el.style.top = Math.round(p.top) + 'px';
  });
  optionsShow();
  backSoon();
  pinsFit();
}
// Moved to an edge: it glides there from where it was.
function dockTo(d, from) {
  const el = $('#vPalette').hidden ? $('#vpShow') : $('#vPalette');
  // (By its tools: at the top, the grip's apart from them.)
  const by = el.querySelector('.vp-group') || el;
  from = from || by.getBoundingClientRect();
  if (d !== store.get('paletteDock', null)) setDock(d);
  placePalette();
  const to = by.getBoundingClientRect();
  if (to.width && from.width && !LESS_MOTION.matches) el.animate([{ translate: (from.left - to.left) + 'px ' + (from.top - to.top) + 'px' }, { translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  if (!$('#vBack').hidden) showBack();
}
// (Menus are placed to be seen whole: placeMenu.)
$('#vPalette').addEventListener('pointerdown', ev => {
  // (The passage selected, in case pressing the toolbar loses it.)
  const sel = V.tool === 'read' ? quoteSelection() : null;
  QUOTE.palSel = sel ? { sel, at: Date.now() } : null;
}, true);
$('#vPalette').addEventListener('click', ev => {
  const t = ev.target.closest('button[data-tool]'), well = ev.target.closest('.vp-well');
  if (well) { if (panelOpen()) hidePanel(); else openPanel(well); return; }
  // Pressing the tool in use again puts it down (back to reading).
  if (t) {
    const on = toolOn(t.dataset.tool, V.tool);
    setTool(on ? 'read' : t.dataset.tool);
    return;
  }
  const act = ev.target.closest('#vpUndo, #vpDelete');
  // (A text box being written in: its words made a step first, so Undo
  // takes back those, not an older change to another mark.)
  // (A moment after: PDF.js is still making the box's toolbar.)
  const box = act && act.id === 'vpUndo' && document.querySelector('#vPages .freeTextEditor [contenteditable="true"]');
  if (box) {
    const empty = !box.textContent.trim() && V.doc.annotationStorage.getRawValue(box.closest('.freeTextEditor').id) === undefined;
    commitTextBox();
    // (A new one with nothing in it yet: gone, and that's all.)
    if (empty) return;
    setTimeout(() => { if (V.bus && V.canUndo) V.bus.dispatch('editingaction', { source: null, name: 'undo' }); }, 30);
    return;
  }
  if (act && act.id === 'vpUndo' && !V.canUndo) toast('Nothing to undo. Hold the button for Redo.', 2500);
  else if (act && V.bus) V.bus.dispatch('editingaction', { source: null, name: { vpUndo: 'undo', vpDelete: 'delete' }[act.id] });
});
// Swipes: a quick flick of the toolbar towards its edge tucks it away; a
// swipe in from that edge brings it back. (The grip moves it, and pressed
// tucks it away; a flick isn't a tap on the button it started on.)
function tuckPalette(open) {
  $('#vPalette').dataset.edge = paletteDock();
  // (Tucked away, its tool put down too, back to reading: left on, the
  // highlighter took every tap on the page, and a tap couldn't bring the
  // bars back.)
  if (!open && V.tool && V.tool !== 'read') setTool('read');
  store.set('paletteOpen', open);
  clearTimeout(BARS.going);
  BARS.going = 0;
  if (paletteDock() !== 'top') { showPalette(); return; }
  // (At the top, with the bars hidden, it slides up after them first. And
  // the row it takes or leaves doesn't move what's being read.)
  const sc = $('#vScroll'), go = () => {
    const h = topH();
    BARS.going = 0;
    showPalette();
    const d = topH() - h;
    if (!d) return;
    $('#viewer').style.setProperty('--top-h', topH() + 'px');
    if (sc.scrollTop > h) { BARS.quietTill = Date.now() + 120; sc.scrollTop += d; }
  };
  if (open || LESS_MOTION.matches || !$('#viewer').classList.contains('bars-hidden') || $('#vPalRow').hidden) { go(); return; }
  BARS.going = setTimeout(go, 300);
  barsKeep();
}
(() => {
  const FLICK = 40, QUICK = 400, EDGE = 28;
  const toward = (edge, dx, dy) => ({ left: -dx, right: dx, top: -dy, bottom: dy })[edge];
  const across = (edge, dx, dy) => (edge === 'left' || edge === 'right' ? Math.abs(dy) : Math.abs(dx));
  let f = null;
  // (At the top, from anywhere along its row.)
  [$('#vPalette'), $('#vPalRow')].forEach(el => el.addEventListener('pointerdown', ev => {
    f = ev.target.closest('#vpGrip') ? null : { x: ev.clientX, y: ev.clientY, t: performance.now(), id: ev.pointerId };
  }, true));
  // (A flick can start a little way out from it too, on the page: with a
  // finger, so a Pencil stroke near it isn't taken for one; not under the
  // top bar, where it would be a scroll.)
  const NEAR = 48;
  $('#vScroll').addEventListener('pointerdown', ev => {
    const p = $('#vPalette');
    if (p.hidden || paletteDock() === 'top' || ev.pointerType !== 'touch' || ev.target.closest('#vPalette')) return;
    const r = p.getBoundingClientRect();
    if (ev.clientX >= r.left - NEAR && ev.clientX <= r.right + NEAR && ev.clientY >= r.top - NEAR && ev.clientY <= r.bottom + NEAR) {
      f = { x: ev.clientX, y: ev.clientY, t: performance.now(), id: ev.pointerId, near: true };
    }
  }, true);
  window.addEventListener('pointerup', ev => {
    const s = f;
    f = null;
    if (!s || s.id !== ev.pointerId || $('#vPalette').hidden) return;
    const dx = ev.clientX - s.x, dy = ev.clientY - s.y, edge = paletteDock();
    // (Nor a slide to a colour, holding a tool.)
    if (HELD_AT > s.t || performance.now() - s.t > QUICK || toward(edge, dx, dy) < FLICK || across(edge, dx, dy) > toward(edge, dx, dy) * 0.8) return;
    // (Not the tap on whatever button the flick began on.)
    if (!s.near) {
      const stop = e => { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', stop, true), 400);
    }
    tuckPalette(false);
  }, true);
  // In from the edge: a swipe starting at the edge of the page area, while
  // the toolbar's tucked away.
  let e0 = null;
  $('#vScroll').addEventListener('pointerdown', ev => {
    e0 = null;
    if (!gs || !$('#vPalette').hidden || ev.pointerType === 'mouse') return;
    const r = $('#vScroll').getBoundingClientRect(), edge = paletteDock();
    const d = { left: ev.clientX - r.left, right: r.right - ev.clientX, top: ev.clientY - Math.max(r.top + capH(), $('#vTop').getBoundingClientRect().bottom), bottom: r.bottom - ev.clientY }[edge];
    if (d >= 0 && d <= EDGE) e0 = { x: ev.clientX, y: ev.clientY, t: performance.now(), id: ev.pointerId, edge };
  }, true);
  const inward = (x, y) => {
    const dx = x - e0.x, dy = y - e0.y, away = -toward(e0.edge, dx, dy);
    if (performance.now() - e0.t > 700) { e0 = null; return; }
    if (away >= FLICK && across(e0.edge, dx, dy) < away) { e0 = null; tuckPalette(true); }
  };
  window.addEventListener('pointermove', ev => { if (e0 && e0.id === ev.pointerId) inward(ev.clientX, ev.clientY); }, true);
  // (Taken for a scroll, a finger's pointer events stop; its touches go on.)
  $('#vScroll').addEventListener('touchmove', ev => { if (e0 && ev.touches.length === 1) inward(ev.touches[0].clientX, ev.touches[0].clientY); }, { passive: true });
  ['pointerup', 'touchend', 'touchcancel'].forEach(n => window.addEventListener(n, () => { e0 = null; }, true));
})();
// Dragged by its grip (or the button it's tucked into), the toolbar follows
// the pointer, turned the way it will lie along the nearest edge, which
// shows where it will land; let go, it glides there. Escape: back where it
// was. (Moved within the row or the page area it began in until it's let
// go: taken out of its place in the document, Safari would lose the drag.)
const DRAG = { on: false, stop: null };
function dockNear(x, y, was) {
  const b = $('.v-body').getBoundingClientRect(), A = pageArea(), row = $('#vPalRow');
  // (Still in the top bar's row: its grip is by the left edge there.)
  if (was === 'top' && !row.hidden && y < row.getBoundingClientRect().bottom) return 'top';
  const far = { top: y - b.top - barsNow() + (row.hidden ? 0 : row.offsetHeight), bottom: b.top + A.H - y };
  if (!phoneMQ.matches) { far.left = x - b.left - A.L; far.right = b.left + A.W - A.R - x; }
  // (A little further to leave the edge it's at: no flicker between two.)
  if (was in far) far[was] -= 24;
  return Object.keys(far).sort((m, n) => far[m] - far[n])[0];
}
[['#vpGrip', '#vPalette'], ['#vpShow', '#vpShow']].forEach(([handle, boxSel]) => {
  const h = $(handle), box = $(boxSel), whole = box !== h, land = $('#vpLand'), row = $('#vPalRow');
  let dragged = 0, tapped = 0;
  h.addEventListener('pointerdown', ev => {
    if (ev.button > 0 || DRAG.stop) return;
    const x0 = ev.clientX, y0 = ev.clientY;
    let to = paletteDock(), last = null, frame = 0;
    try { h.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
    // (At most once a frame.)
    const follow = () => {
      frame = 0;
      to = dockNear(last.clientX, last.clientY, to);
      const side = to === 'left' || to === 'right', A = pageArea();
      if (whole) box.classList.toggle('vertical', side);
      const op = box.offsetParent.getBoundingClientRect();
      const gx = whole ? h.offsetLeft + h.offsetWidth / 2 : h.offsetWidth / 2, gy = whole ? h.offsetTop + h.offsetHeight / 2 : h.offsetHeight / 2;
      // (Not under the top bar, unless it's from there.)
      const low = box.parentNode === row ? -1e4 : barsNow() + 4;
      box.style.left = last.clientX - op.left - gx + 'px';
      box.style.top = Math.max(low, last.clientY - op.top - gy) + 'px';
      const w = box.offsetWidth, hh = box.offsetHeight, bar = to === 'top' && whole;
      row.classList.toggle('landing', bar && !row.hidden);
      land.hidden = bar && !row.hidden;
      land.classList.toggle('bar', bar);
      const p = bar ? { left: 0, top: barsNow() } : edgeSpot(to, w, hh, !whole);
      Object.assign(land.style, { left: p.left + 'px', top: p.top + 'px', width: (bar ? A.W : w) + 'px', height: (bar ? h.offsetHeight + 9 : hh) + 'px', borderRadius: bar ? '0' : getComputedStyle(box).borderRadius });
    };
    const move = e => {
      if (e.pointerId !== ev.pointerId) return;
      if (!DRAG.on) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < 6) return;
        DRAG.on = true;
        $('#vpPanel').hidden = true;
        // (The row keeps its height, empty, till it's let go.)
        row.style.height = row.hidden ? '' : row.offsetHeight + 'px';
        box.classList.remove('in-bar', 'placed', 'at-top');
        box.classList.add('dragging');
        box.style.maxHeight = $('#vpGrip').style.marginRight = '';
      }
      last = e;
      if (!frame) frame = requestAnimationFrame(follow);
    };
    const end = how => {
      if (frame) { cancelAnimationFrame(frame); follow(); }
      h.removeEventListener('pointermove', move);
      h.removeEventListener('pointerup', up);
      h.removeEventListener('pointercancel', gone);
      window.removeEventListener('keydown', esc, true);
      DRAG.stop = null;
      if (!DRAG.on) return;
      dragged = Date.now();
      const from = (box.querySelector('.vp-group') || box).getBoundingClientRect();
      DRAG.on = false;
      land.hidden = true;
      row.classList.remove('landing');
      row.style.height = '';
      box.classList.remove('dragging');
      dockTo(how === 'up' ? to : paletteDock(), from);
    };
    const up = e => { if (e.pointerId === ev.pointerId) end('up'); };
    const gone = e => { if (e.pointerId === ev.pointerId) end('cancel'); };
    const esc = e => { if (e.key === 'Escape' && DRAG.on) { e.preventDefault(); e.stopImmediatePropagation(); end('cancel'); } };
    DRAG.stop = end;
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up);
    h.addEventListener('pointercancel', gone);
    window.addEventListener('keydown', esc, true);
  });
  // (Not a scroll of the page under it: the iPad could take it for one,
  // above all with no tool on. Its click goes with that, so a tap is told
  // as it lifts.)
  let down = null;
  h.addEventListener('touchstart', ev => { if (ev.cancelable) ev.preventDefault(); }, { passive: false });
  h.addEventListener('pointerdown', ev => { down = ev.pointerType === 'mouse' ? null : { id: ev.pointerId, x: ev.clientX, y: ev.clientY }; });
  h.addEventListener('pointerup', ev => {
    const d = down;
    down = null;
    if (d && d.id === ev.pointerId && !DRAG.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) { tapped = Date.now(); tuckPalette(!whole); }
  });
  // Pressed, not dragged: tucked away, or back.
  h.addEventListener('click', ev => {
    if (Date.now() - dragged < 400 || Date.now() - tapped < 400) return;
    tuckPalette(!whole);
    const f = whole ? $('#vpShow') : $('#vpGrip');
    if (!ev.detail) setTimeout(() => f.focus({ preventScroll: true }), whole ? 340 : 0);
  });
  h.addEventListener('keydown', ev => {
    const d = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' }[ev.key];
    if (!d || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    ev.preventDefault(); ev.stopPropagation();
    if (phoneMQ.matches && (d === 'left' || d === 'right')) return;
    dockTo(d);
    h.focus({ preventScroll: true });
  });
});
window.addEventListener('resize', () => { if (!$('#viewer').hidden) placePalette(); });

// Apple Pencil: once Linden sees the Pencil, fingers scroll and zoom
// while a tool is on, and the Pencil draws (the Pencil's squeeze and
// double-tap aren't available to web pages). A tool is only ever on when
// you choose it. The device remembers it has a Pencil (with your account
// too), so one finger scrolls from the start.
// Pen strokes. PDF.js keeps adding strokes to one drawing until its drawing
// session ends, however far apart they are (one drawing then spans the
// page: pressing anywhere in it picks it all up, and a new pen colour
// changes it). So each word written is a drawing of its own: the drawing
// is finished when the next stroke starts past a word's gap from it (or on
// another line), after a pause (1.5 s), or before the toolbox's pen colour
// or size changes. And a stroke added to a word later (after a pause, the
// dot of an i) joins that word's drawing (joinInk).
const STROKES = { box: null, cur: null, timer: 0 };
const isInk = ed => !!(ed && ed.div && ed.div.classList.contains('inkEditor') && !ed.deleted);
function endStrokes(snap, shape) {
  clearTimeout(STROKES.timer);
  STROKES.box = STROKES.cur = null;
  const sess = PRESS.session;
  PRESS.session = []; PRESS.live = null;
  if (!V.ui || !V.doc) return;
  const made = [];
  for (let i = 0; i < V.doc.numPages; i++) {
    const layer = V.ui.getLayer(i);
    if (!layer || !layer.commitOrRemove) continue;
    const had = new Set([...V.ui.getEditors(i)].filter(isInk));
    layer.commitOrRemove();
    for (const ed of V.ui.getEditors(i)) if (isInk(ed) && !had.has(ed)) made.push(ed);
  }
  prsAssign(made, sess);
  // (Held at the end: the last stroke made the shape it looks like.)
  if (snap === true && made.length) { snapInk(made[made.length - 1], shape).catch(err => console.warn(err)); return; }
  made.forEach(ed => { joinInk(ed).catch(err => console.warn(err)); });
}
/* ---- the pen's pressure */
// With the Pencil, the pen's line follows how hard it's pressed: thinner
// pressed lightly, fuller pressed hard (half to one and a half times the
// pen's size). PDF.js draws a pen stroke at one width; its line stays as
// it is (what the eraser, picking and moving go by), and a filled outline
// is drawn in its place. Each stroke's pressure is kept along its length
// (samples from start to end), so it holds however the drawing is moved or
// sized. Saved, the drawing's look in the PDF is that outline, so other
// readers show it, with its pressures kept (/LLP) for when it's opened
// again. A mouse or a finger has no pressure: drawn as before.
const PRS_N = 24;
const PRESS = { on: store.get('penPressure', true), cur: null, curPage: null, session: [], live: null, file: null, any: false, raf: 0 };
const prsW = p => 0.5 + Math.max(0, Math.min(1, p));
// The pressure part way along (f, 0 to 1) a stroke's samples.
const prsAt = (prof, f) => {
  const m = prof.length - 1, x = Math.max(0, Math.min(1, f)) * m, i = Math.floor(x), j = Math.min(m, i + 1);
  return prof[i] + (prof[j] - prof[i]) * (x - i);
};
// A stroke's points ([x, y, pressure], in the page's units) as samples
// along it, smoothed, so a shaky hand doesn't make a lumpy line.
function prsProfile(pts) {
  if (!pts || !pts.length) return null;
  const n = pts.length, at = [0];
  for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = at[n - 1], raw = [];
  let j = 0;
  for (let k = 0; k < PRS_N; k++) {
    const s = len * k / (PRS_N - 1);
    while (j < n - 2 && at[j + 1] < s) j++;
    const b = Math.min(n - 1, j + 1), span = at[b] - at[j], u = span > 0 ? Math.min(1, (s - at[j]) / span) : 0;
    raw.push(pts[j][2] + (pts[b][2] - pts[j][2]) * u);
  }
  return raw.map((v, k) => Math.round((raw[Math.max(0, k - 1)] + 2 * v + raw[Math.min(PRS_N - 1, k + 1)]) * 25) / 100);
}
// Part of a stroke's samples, from f0 to f1 of its length (a piece the
// eraser left).
const prsSlice = (prof, f0, f1) => Array.from({ length: PRS_N }, (_, k) => Math.round(prsAt(prof, f0 + (f1 - f0) * k / (PRS_N - 1)) * 100) / 100);
// A line's outline (C: its points, [x, y]), wOf(f) wide part way along:
// its two sides and round ends, as one shape to fill.
function prsOutline(C, wOf) {
  const n = C.length;
  if (!n) return [];
  const at = [0];
  for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(C[i][0] - C[i - 1][0], C[i][1] - C[i - 1][1]));
  const len = at[n - 1];
  if (len < 0.25) {
    const r = wOf(0) / 2, [x, y] = C[0], dot = [];
    for (let k = 0; k < 16; k++) { const a = k / 16 * 2 * Math.PI; dot.push([x + r * Math.cos(a), y + r * Math.sin(a)]); }
    return dot;
  }
  const L = [], R = [], ang = [], hw = [];
  for (let i = 0; i < n; i++) {
    const a = C[Math.max(0, i - 1)], b = C[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    const h = wOf(at[i] / len) / 2;
    L.push([C[i][0] - dy * h, C[i][1] + dx * h]);
    R.push([C[i][0] + dy * h, C[i][1] - dx * h]);
    ang.push(Math.atan2(dy, dx)); hw.push(h);
  }
  // (Round ends: round from one side to the other, the way the line goes.)
  const cap = (c, h, from) => { const o = []; for (let k = 1; k < 8; k++) { const a = from - Math.PI * k / 8; o.push([c[0] + h * Math.cos(a), c[1] + h * Math.sin(a)]); } return o; };
  return [...L, ...cap(C[n - 1], hw[n - 1], ang[n - 1] + Math.PI / 2), ...R.reverse(), ...cap(C[0], hw[0], ang[0] - Math.PI / 2)];
}
// The page point ([x, y, pressure], in the page's units) of a pointer event.
function prsPt(page, ev) {
  const pv = page && V.viewer && V.viewer.getPageView(+page.dataset.pageNumber - 1), cw = page && page.querySelector('.canvasWrapper');
  if (!pv || !cw) return null;
  const r = cw.getBoundingClientRect(), [x, y] = pv.viewport.convertToPdfPoint(ev.clientX - r.left, ev.clientY - r.top);
  return [x, y, ev.pressure || 0];
}
// The strokes just drawn, given the pressures they were drawn with (each
// stroke found by where it began).
function prsAssign(made, sess) {
  const pool = sess.filter(s => s.pts && s.pts.length);
  if (!pool.length) return;
  for (const ed of made) {
    let data = null;
    try { data = ed.serialize(true); } catch (err) { data = null; }
    const lists = data && data.paths && data.paths.points;
    if (!lists) continue;
    const tol = (data.thickness || 1) + 4;
    const profs = Array.from(lists, l => {
      const i = pool.findIndex(s => s.page === ed.pageIndex && Math.hypot(s.pts[0][0] - l[0], s.pts[0][1] - l[1]) < tol);
      return i < 0 ? null : prsProfile(pool.splice(i, 1)[0].pts);
    });
    if (profs.some(Boolean)) { ed._llP = profs; PRESS.any = true; }
  }
  prsSoon();
}
// A piece the eraser left of a stroke: its pressures, from where along the
// stroke it starts and ends.
function prsCut(lists, profs, left) {
  const frac = l => { const at = [0]; for (let i = 2; i + 1 < l.length; i += 2) at.push(at[at.length - 1] + Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1])); return at; };
  const arcs = lists.map(frac);
  const where = (x, y) => {
    let best = null, bd = Infinity;
    lists.forEach((l, j) => { for (let i = 0; i + 1 < l.length; i += 2) { const d = Math.hypot(l[i] - x, l[i + 1] - y); if (d < bd) { bd = d; best = [j, i / 2]; } } });
    return best;
  };
  const out = left.map(p => {
    const a = where(p[0], p[1]), b = where(p[p.length - 2], p[p.length - 1]);
    if (!a || !b || a[0] !== b[0] || !profs[a[0]]) return null;
    const at = arcs[a[0]], len = at[at.length - 1] || 1;
    return prsSlice(profs[a[0]], at[a[1]] / len, at[b[1]] / len);
  });
  return out.some(Boolean) ? out : null;
}
// The pressures' outline drawn in a drawing's SVG, over PDF.js's line
// (hidden), in its colour; or taken away (profs null).
let PRS_SCRATCH = null;
function prsScratch() {
  if (!PRS_SCRATCH || !PRS_SCRATCH.isConnected) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('aria-hidden', 'true');
    s.style.cssText = 'position:absolute;left:-10px;top:-10px;width:1px;height:1px;overflow:hidden;pointer-events:none';
    PRS_SCRATCH = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.append(PRS_SCRATCH);
    document.body.append(s);
  }
  return PRS_SCRATCH;
}
function prsClear(svg) {
  const p = svg.querySelector(':scope > path.ll-press');
  if (p) p.remove();
  svg.classList.remove('ll-pressed');
  svg._llKey = '';
}
function prsDraw(svg, profs) {
  const src = svg.firstElementChild && svg.firstElementChild.firstElementChild;
  if (!src || !profs || !profs.some(Boolean)) { prsClear(svg); return; }
  const d = src.getAttribute('d') || '', vb = (svg.getAttribute('viewBox') || '0 0 1 1').split(/\s+/).map(Number);
  const r = svg.getBoundingClientRect(), sw = parseFloat(svg.getAttribute('stroke-width')) || 1;
  if (!d || !r.width || !r.height || !(vb[2] > 0) || !(vb[3] > 0)) return;
  const sx = r.width / vb[2], sy = r.height / vb[3];
  const key = [d.length, d.slice(0, 40), d.slice(-40), sw, vb.join(), (sx / sy).toFixed(3), profs.map(p => (p ? p.join() : '')).join('|')].join(';');
  let out = svg.querySelector(':scope > path.ll-press');
  if (out && svg._llKey === key) { prsColour(svg, out); return; }
  const scr = prsScratch(), subs = d.split(/(?=M)/).filter(s => s.trim());
  let shape = '';
  subs.forEach((sub, k) => {
    scr.setAttribute('d', sub);
    const len = scr.getTotalLength(), n = Math.max(2, Math.min(400, Math.round(len * Math.max(sx, sy) / 1.5)));
    const C = [];
    for (let i = 0; i <= n; i++) { const p = scr.getPointAtLength(len * i / n); C.push([(p.x - vb[0]) * sx, (p.y - vb[1]) * sy]); }
    const prof = profs[k];
    const poly = prsOutline(C, f => sw * (prof ? prsW(prsAt(prof, f)) : 1));
    poly.forEach(([x, y], i) => { shape += (i ? 'L' : 'M') + (x / sx + vb[0]).toFixed(2) + ' ' + (y / sy + vb[1]).toFixed(2); });
    if (poly.length) shape += 'Z';
  });
  if (!out) {
    out = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    out.setAttribute('class', 'll-press');
    out.setAttribute('stroke', 'none');
    svg.append(out);
  }
  out.setAttribute('d', shape);
  for (const a of ['transform', 'transform-origin']) { const v = src.getAttribute(a); if (v) out.setAttribute(a, v); else out.removeAttribute(a); }
  prsColour(svg, out);
  svg.classList.add('ll-pressed');
  svg._llKey = key;
}
function prsColour(svg, out) {
  const c = svg.getAttribute('stroke') || 'currentColor', o = svg.getAttribute('stroke-opacity') || '1';
  if (out.getAttribute('fill') !== c) out.setAttribute('fill', c);
  if (out.getAttribute('fill-opacity') !== o) out.setAttribute('fill-opacity', o);
}
// Every drawing with pressures drawn so; the one being written too.
const prsSoon = () => { if (!PRESS.raf) PRESS.raf = requestAnimationFrame(prsSweep); };
function prsSweep() {
  PRESS.raf = 0;
  const seen = new Set();
  if (V.ui && V.doc && PRESS.any) {
    for (let i = 0; i < V.doc.numPages; i++) {
      for (const ed of V.ui.getEditors(i)) {
        if (!isInk(ed)) continue;
        // (One from the PDF: its pressures as saved.)
        if (ed._llP === undefined && ed.annotationElementId && PRESS.file && PRESS.file.doc === V.doc) ed._llP = PRESS.file.map.get(ed.annotationElementId) || null;
        if (!ed._llP || !ed.div || !ed.div.isConnected) continue;
        const page = ed.div.closest('.page'), svg = page && drawnSvg(page, ed.div.getBoundingClientRect());
        if (svg && !seen.has(svg)) { seen.add(svg); prsDraw(svg, ed._llP); }
      }
    }
  }
  if (PRESS.live && PRESS.live.isConnected && !seen.has(PRESS.live)) {
    const profs = PRESS.session.map(s => (s.pts && s.pts.length ? prsProfile(s.pts) : null));
    if (profs.some(Boolean)) { seen.add(PRESS.live); prsDraw(PRESS.live, profs); }
  }
  document.querySelectorAll('#vPages svg.draw.ll-pressed').forEach(s => { if (!seen.has(s)) prsClear(s); });
}
(() => {
  const pages = $('#vPages');
  if (!pages) return;
  new MutationObserver(list => {
    if (!PRESS.any && !PRESS.cur) return;
    let mine = true;
    for (const m of list) {
      const t = m.target;
      if (t.classList && t.classList.contains('ll-press')) continue;
      if (m.type === 'childList' && [...m.addedNodes].every(x => x.classList && x.classList.contains('ll-press'))) continue;
      mine = false;
      // (The drawing being written: the one whose line changes as it is.)
      if (PRESS.cur && !PRESS.live && m.attributeName === 'd' && t.parentElement && t.parentElement.parentElement) {
        const s = t.parentElement.parentElement;
        if (s.matches && s.matches('svg.draw') && s.closest('.page') === PRESS.curPage) PRESS.live = s;
      }
    }
    if (!mine) prsSoon();
  }).observe(pages, { subtree: true, childList: true, attributes: true, attributeFilter: ['d', 'stroke', 'stroke-width', 'stroke-opacity', 'viewBox', 'transform'] });
})();
// Saving: each drawing with pressures, as PDF.js writes it (its lines, in
// the page's units), to find it in the saved PDF by.
function prsSaved() {
  const out = [];
  if (!V.ui || !V.doc || !(PRESS.any || TURN.any)) return out;
  for (let i = 0; i < V.doc.numPages; i++) {
    for (const ed of V.ui.getEditors(i)) {
      if (!isInk(ed) || !(ed._llP || ed._llTurn != null)) continue;
      let d = null;
      try { d = ed.serialize(true); } catch (err) { d = null; }
      if (d && d.paths && d.paths.points) out.push({ page: i, lists: Array.from(d.paths.points, l => Array.from(l)), profs: ed._llP, turn: ed._llTurn, th: d.thickness || 1 });
    }
  }
  return out;
}
// A saved PDF's drawings with pressures given their outline as their
// look, and their pressures (/LLP). Any other PDF comes back as it was.
async function prsBake(bytes) {
  const want = prsSaved();
  if (!want.length) return bytes;
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber } = await loadPdfLib();
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }); } catch (err) { return bytes; }
  const N = PDFName.of, ctx = pdf.context;
  const nums = a => (a instanceof PDFArray ? a.asArray().map(v => { const x = ctx.lookup(v); return x instanceof PDFNumber ? x.asNumber() : NaN; }) : []);
  const near = (a, b) => Math.abs(a - b) < 0.1;
  const same = (l, m) => l.length === m.length && near(l[0], m[0]) && near(l[1], m[1]) && near(l[l.length - 2], m[m.length - 2]) && near(l[l.length - 1], m[m.length - 1]);
  let n = 0;
  pdf.getPages().forEach((page, pi) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = 0; i < annots.size(); i++) {
      const d = annots.lookupMaybe(i, PDFDict);
      if (!d || d.get(N('Subtype')) !== N('Ink')) continue;
      const ink = d.lookupMaybe(N('InkList'), PDFArray);
      if (!ink) continue;
      const lists = ink.asArray().map(l => nums(ctx.lookup(l)));
      const w = want.find(x => x.page === pi && !x.used && x.lists.length === lists.length && x.lists.every((l, k) => same(l, lists[k])));
      if (!w) continue;
      w.used = true;
      const bs = d.lookupMaybe(N('BS'), PDFDict), bw = bs && bs.lookupMaybe(N('W'), PDFNumber);
      // (How far it's been turned: /LLT, for its box.)
      if (w.turn) d.set(N('LLT'), ctx.obj(Math.round(w.turn * 100) / 100)); else if (w.turn != null) d.delete(N('LLT'));
      if (w.profs) prsWrite(ctx, N, d, lists, w.profs, nums(d.lookupMaybe(N('C'), PDFArray)), bw ? bw.asNumber() : w.th, nums(d.lookupMaybe(N('Rect'), PDFArray)));
      n++;
    }
  });
  return n ? pdf.save({ useObjectStreams: false }) : bytes;
}
function prsWrite(ctx, N, d, lists, profs, color, th, rect0) {
  const f = v => String(Math.round(v * 100) / 100);
  let ops = color.length === 3 ? color.map(f).join(' ') + ' rg\n' : color.length === 1 ? f(color[0]) + ' g\n' : '0 g\n';
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  lists.forEach((l, k) => {
    const C = [];
    for (let i = 0; i + 1 < l.length; i += 2) C.push([l[i], l[i + 1]]);
    const prof = profs[k];
    const poly = prsOutline(C, fr => th * (prof ? prsW(prsAt(prof, fr)) : 1));
    poly.forEach(([x, y], i) => {
      ops += f(x) + ' ' + f(y) + (i ? ' l\n' : ' m\n');
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    });
    if (poly.length) ops += 'h f\n';
  });
  if (!isFinite(x0)) return;
  if (rect0.length === 4 && rect0.every(isFinite)) { x0 = Math.min(x0, rect0[0], rect0[2]); y0 = Math.min(y0, rect0[1], rect0[3]); x1 = Math.max(x1, rect0[0], rect0[2]); y1 = Math.max(y1, rect0[1], rect0[3]); }
  const rect = [x0 - 0.5, y0 - 0.5, x1 + 0.5, y1 + 0.5].map(v => Math.round(v * 100) / 100);
  const ap = ctx.register(ctx.stream(ops, { Type: 'XObject', Subtype: 'Form', BBox: rect, Resources: {} }));
  d.set(N('AP'), ctx.obj({ N: ap }));
  d.set(N('Rect'), ctx.obj(rect));
  d.set(N('LLP'), ctx.obj(profs.map(p => p || [])));
}
// Opening: the pressures kept with a PDF's drawings, by mark.
async function prsRead(bytes) {
  const map = new Map();
  map.turn = new Map();
  if (!bytes || !(bytesHave(bytes, '/LLP', /^\/LLP\s*\[/, 8) || bytesHave(bytes, '/LLT', /^\/LLT\s*-?[\d.]/, 8))) return map;
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFRef } = await loadPdfLib();
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }); } catch (err) { return map; }
  const N = PDFName.of, ctx = pdf.context;
  for (const page of pdf.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i), d = ref instanceof PDFRef ? ctx.lookup(ref) : null;
      if (!(d instanceof PDFDict)) continue;
      const id = ref.objectNumber + 'R' + (ref.generationNumber ? ref.generationNumber : ''), t = ctx.lookup(d.get(N('LLT')));
      if (t instanceof PDFNumber && isFinite(t.asNumber())) map.turn.set(id, t.asNumber());
      const p = d.lookupMaybe(N('LLP'), PDFArray);
      if (!p) continue;
      const profs = p.asArray().map(l => { const a = ctx.lookup(l); const v = a instanceof PDFArray ? a.asArray().map(x => { const y = ctx.lookup(x); return y instanceof PDFNumber ? y.asNumber() : NaN; }) : []; return v.length > 1 && v.every(isFinite) ? v : null; });
      if (profs.some(Boolean)) map.set(id, profs);
    }
  }
  return map;
}
// Every save of a PDF (to Drive, this device, sharing, printing) through
// prsBake.
function prsHook(doc) {
  const P = doc && Object.getPrototypeOf(doc);
  if (!P || P._llPrs || typeof P.saveDocument !== 'function') return;
  const orig = P.saveDocument;
  P.saveDocument = async function (...a) { return prsBake(await orig.apply(this, a)); };
  P._llPrs = true;
}
/* ---- hold to straighten */
// Draw, and keep the pen still at the end: the shape the stroke looks
// like (a straight line, an arrow, an oval, a box) shows over it, and on
// lifting it becomes that shape, a drawing of its own. If it isn't one,
// nothing shows, and it stays as drawn. One step for Undo, which gives the
// stroke back.
const SNAP = { timer: 0, x: 0, y: 0, on: false, svg: null, pts: [], k: 1 };
// (Long enough that a pause to think, mid-word, isn't taken for it.)
const SNAP_HOLD = 700;
// The stroke so far, in the page's units (as it's kept in the PDF, so the
// shape shown is the one it becomes): the shape, shown; or nothing.
function snapPreview() {
  const k = SNAP.k || 1, flat = [];
  SNAP.pts.forEach(([x, y]) => flat.push(x / k, y / k));
  const shape = fitShape(flat, SNAP.pts.map(p => p[2]));
  SNAP.shape = shape ? shape.map(l => l.map(v => v * k)) : null;
  snapShow(SNAP.shape);
  return !!shape;
}
// The shape shown, in the page's own terms (PDF points), as it was when the
// pen lifted: what the stroke becomes, exactly. (Fitting PDF.js's kept copy
// of the stroke again, smoothed, could give another: a small box's corners
// rounded into an oval.)
function snapToPdf() {
  const page = SNAP.page, pv = page && V.viewer && V.viewer.getPageView(+page.dataset.pageNumber - 1);
  const cw = page && page.querySelector('.canvasWrapper');
  if (!SNAP.shape || !pv || !cw) return null;
  const r = cw.getBoundingClientRect();
  return SNAP.shape.map(l => { const out = []; for (let i = 0; i + 1 < l.length; i += 2) out.push(...pv.viewport.convertToPdfPoint(l[i] - r.left, l[i + 1] - r.top)); return out; });
}
function snapShow(lists) {
  if (!SNAP.svg) {
    SNAP.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    SNAP.svg.setAttribute('class', 'snap-preview');
    SNAP.svg.setAttribute('aria-hidden', 'true');
    SNAP.svg.innerHTML = '<path class="halo"/><path class="line"/>';
    document.body.append(SNAP.svg);
  }
  const svg = SNAP.svg;
  svg.classList.toggle('on', !!lists);
  if (!lists) return;
  const d = lists.map(l => { let s = ''; for (let i = 0; i + 1 < l.length; i += 2) s += (i ? 'L' : 'M') + l[i].toFixed(1) + ' ' + l[i + 1].toFixed(1); return s; }).join('');
  const w = Math.max(1.5, (MARK.penSize || 2) * (SNAP.k || 1));
  svg.querySelectorAll('path').forEach(p => p.setAttribute('d', d));
  svg.querySelector('.line').style.cssText = `stroke:${MARK.penColor};stroke-width:${w}px`;
  svg.querySelector('.halo').style.strokeWidth = (w + 6) + 'px';
}
// A stroke's points (x, y, x, y, ...) as a shape's: a list of lines, each
// a list of points; or null, if it isn't one.
// The corners of a loop drawn by hand, from how it was drawn: where the
// pen was slowest (under a third of its usual speed) and the line turns by
// more than 45 degrees. (Not at its ends: it starts and stops slowly.)
function slowCorners(L, T) {
  const n = L.length;
  if (n < 12) return null;
  const sp = L.map((p, i) => {
    const a = L[Math.max(0, i - 1)], b = L[Math.min(n - 1, i + 1)], dt = T[Math.min(n - 1, i + 1)] - T[Math.max(0, i - 1)];
    return dt > 0 ? Math.hypot(b[0] - a[0], b[1] - a[1]) / dt : NaN;
  });
  const ok = sp.filter(v => isFinite(v)).sort((x, y) => x - y);
  if (ok.length < 8) return null;
  const mid = ok[ok.length >> 1];
  if (!(mid > 0)) return null;
  let per = 0;
  for (let i = 1; i < n; i++) per += Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]);
  // (A point a little way along the line, either side.)
  const away = (i, dir) => { let d = 0, j = i; while (j + dir >= 0 && j + dir < n && d < per * 0.06) { d += Math.hypot(L[j + dir][0] - L[j][0], L[j + dir][1] - L[j][1]); j += dir; } return L[j]; };
  const out = [];
  for (let i = 2; i < n - 2; i++) {
    if (!(sp[i] < mid / 3) || !(sp[i] <= sp[i - 1] && sp[i] <= sp[i + 1])) continue;
    const a = away(i, -1), c = away(i, 1), p = L[i];
    const u = Math.atan2(p[1] - a[1], p[0] - a[0]), v = Math.atan2(c[1] - p[1], c[0] - p[0]);
    let t = Math.abs(v - u) * 180 / Math.PI; if (t > 180) t = 360 - t;
    if (t < 45) continue;
    if (out.length && Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) < per * 0.08) continue;
    out.push(p);
  }
  // (The start, if the loop began at a corner: where it comes round to its
  // start, the line turns there too.)
  const a = away(n - 1, -1), c = away(0, 1), p = L[0];
  const u = Math.atan2(L[n - 1][1] - a[1], L[n - 1][0] - a[0]), v = Math.atan2(c[1] - p[1], c[0] - p[0]);
  let t = Math.abs(v - u) * 180 / Math.PI; if (t > 180) t = 360 - t;
  if (t >= 45 && !out.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < per * 0.08)) out.unshift(p);
  return out;
}
function fitShape(f, times) {
  const P = [];
  for (let i = 0; i + 1 < f.length; i += 2) P.push([f[i], f[i + 1]]);
  if (P.length < 4) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, len = 0;
  P.forEach(([x, y], i) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); if (i) len += Math.hypot(x - P[i - 1][0], y - P[i - 1][1]); });
  const w = x1 - x0, h = y1 - y0, diag = Math.hypot(w, h);
  if (diag < 10) return null;
  const A = P[0], Z = P[P.length - 1];
  const off = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const along = (a, b, n) => { const out = []; for (let i = 0; i <= n; i++) out.push(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n); return out; };
  // (A corner at c, between the sides to a and to b, rounded: cut back d
  // along each, joined by a curve through the corner's place.)
  const rounded = (a, c, b, d) => {
    const at = (q, t) => { const L = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, k = Math.min(d, 0.45 * L) / L; return [c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k]; };
    const p = at(a), q = at(b), out = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6, u = 1 - t; out.push(u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]); }
    return out;
  };
  // Closed: it goes round, and comes back by where it began (going on
  // past it, as a hand does, or not).
  const back = P.slice(P.length >> 1).some(p => Math.hypot(p[0] - A[0], p[1] - A[1]) < 0.3 * diag);
  if (back && len > 1.8 * diag) {
    // One time round: up to where it comes closest to its start again.
    let j = P.length - 1, near = Infinity;
    for (let i = P.length >> 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - A[0], P[i][1] - A[1]); if (d < near) { near = d; j = i; } }
    const loop = P.slice(0, j + 1);
    // Its corners: the loop cut down to the fewest straight sides that
    // stay near it (the two points farthest apart first, then the point
    // farthest from each side, while it's far). An oval needs many; a
    // triangle three; a box four.
    const segDist = (p, a, b) => off(p, a, b);
    let i0 = 0, i1 = 0, far = -1;
    for (let i = 0; i < loop.length; i += 2) for (let k = i + 1; k < loop.length; k += 2) { const d = Math.hypot(loop[i][0] - loop[k][0], loop[i][1] - loop[k][1]); if (d > far) { far = d; i0 = i; i1 = k; } }
    const eps = 0.07 * diag, keep = new Set([i0, i1]);
    const split = (from, to) => {
      // (Round the loop, from one kept point to the next.)
      const idx = [];
      for (let i = from; i !== to; i = (i + 1) % loop.length) idx.push(i);
      idx.push(to);
      let worst = -1, at = -1;
      for (const i of idx.slice(1, -1)) { const d = segDist(loop[i], loop[from], loop[to]); if (d > worst) { worst = d; at = i; } }
      if (worst > eps && keep.size < 12) { keep.add(at); split(from, at); split(at, to); }
    };
    split(i0, i1); split(i1, i0);
    const C = [...keep].sort((x, y) => x - y).map(i => loop[i]);
    // (Not a corner: one it barely turns at, or one right by another --
    // a kink where the stroke began and ended, say; or a spike, where the
    // pen went a little past a corner, or began with a small hook, and
    // came straight back.)
    for (let again = true; again && C.length > 3;) {
      again = false;
      for (let i = 0; i < C.length; i++) {
        const a = C[(i + C.length - 1) % C.length], p = C[i], c = C[(i + 1) % C.length];
        const u = Math.atan2(p[1] - a[1], p[0] - a[0]), v = Math.atan2(c[1] - p[1], c[0] - p[0]);
        let t = Math.abs(v - u) * 180 / Math.PI; if (t > 180) t = 360 - t;
        if (t < 30 || Math.hypot(c[0] - p[0], c[1] - p[1]) < 0.12 * diag || (t > 140 && Math.min(Math.hypot(p[0] - a[0], p[1] - a[1]), Math.hypot(c[0] - p[0], c[1] - p[1])) < 0.25 * diag)) { C.splice(i, 1); again = true; break; }
      }
    }
    // How near each fits: the mean distance from the loop to the sides
    // through those corners, and (below) to the oval that fits its box.
    const polyErr = loop.reduce((s, p) => s + Math.min(...C.map((c, i) => segDist(p, c, C[(i + 1) % C.length]))), 0) / loop.length;
    // (Each corner twice: PDF.js draws a stroke as a smooth curve through
    // its points, which would round a corner off; through the same point
    // twice, it stays sharp.)
    const edges = pts => { const out = []; for (let i = 0; i < pts.length; i++) out.push(...along(pts[i], pts[(i + 1) % pts.length], 6)); return out; };
    // Measured along the stroke's own slant (the turn that fits it in the
    // smallest box): a box or oval drawn a little askew is still one, and
    // keeps its slant; one nearly level is made level.
    let th = 0, best = Infinity;
    for (let d = -45; d < 45; d += 3) {
      const t = d * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
      let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
      for (const [x, y] of loop) { const u = x * c + y * s, v = -x * s + y * c; a0 = Math.min(a0, u); a1 = Math.max(a1, u); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
      if ((a1 - a0) * (b1 - b0) < best * 0.98) { best = (a1 - a0) * (b1 - b0); th = t; }
    }
    if (Math.abs(th) < 6 * Math.PI / 180) th = 0;
    const tc = Math.cos(th), ts = Math.sin(th);
    const Q = loop.map(([x, y]) => [x * tc + y * ts, -x * ts + y * tc]);
    const turnBack = l => { const out = []; for (let i = 0; i + 1 < l.length; i += 2) out.push(l[i] * tc - l[i + 1] * ts, l[i] * ts + l[i + 1] * tc); return out; };
    let q0 = Infinity, r0 = Infinity, q1 = -Infinity, r1 = -Infinity;
    for (const [x, y] of Q) { q0 = Math.min(q0, x); q1 = Math.max(q1, x); r0 = Math.min(r0, y); r1 = Math.max(r1, y); }
    const W = q1 - q0, H = r1 - r0;
    // (Not a speck.)
    if (Math.max(W, H) < 8 || Math.min(W, H) < 3) return null;
    const cx = (q0 + q1) / 2, cy = (r0 + r1) / 2, rx = W / 2, ry = H / 2;
    const dev = Q.reduce((s, [x, y]) => s + Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1), 0) / Q.length;
    const ovalErr = dev * (rx + ry) / 2;
    // How much of its frame it fills, whatever its size: a box nearly all
    // (rounded corners too, which matter most in a small one), an oval
    // about four fifths, a triangle half.
    let area = 0;
    Q.forEach(([x, y], i) => { const [u, v] = Q[(i + 1) % Q.length]; area += x * v - u * y; });
    const fill = Math.abs(area) / 2 / (W * H);
    // A five-pointed star, drawn in one stroke with its lines crossing:
    // five straight sides, each turning back sharply at a point (about 144
    // degrees; a five-sided shape turns 72). It becomes an even star, kept
    // at its turn (made upright if within 4 degrees), its points rounded.
    if (C.length === 5 && polyErr < 0.06 * diag && C.every((p, i) => {
      const a = C[(i + 4) % 5], c = C[(i + 1) % 5];
      const u = Math.atan2(p[1] - a[1], p[0] - a[0]), v = Math.atan2(c[1] - p[1], c[0] - p[0]);
      let t = Math.abs(v - u) * 180 / Math.PI; if (t > 180) t = 360 - t;
      return t > 115;
    })) {
      const mx = C.reduce((s, p) => s + p[0], 0) / 5, my = C.reduce((s, p) => s + p[1], 0) / 5;
      const R = C.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / 5;
      // (Its turn: the points' angles, taken five times round, averaged.)
      let sx = 0, sy = 0;
      C.forEach(p => { const a = Math.atan2(p[1] - my, p[0] - mx); sx += Math.cos(5 * a); sy += Math.sin(5 * a); });
      let a0 = Math.atan2(sy, sx) / 5;
      const up = -Math.PI / 2, step = 2 * Math.PI / 5;
      const off5 = ((a0 - up) % step + step * 1.5) % step - step / 2;
      a0 = Math.abs(off5) < 4 * Math.PI / 180 ? up : up + off5;
      // (The points in the order a star is drawn: every second one.)
      const S = [0, 2, 4, 1, 3].map(i => [mx + R * Math.cos(a0 + i * step), my + R * Math.sin(a0 + i * step)]);
      const d = 0.08 * Math.hypot(S[1][0] - S[0][0], S[1][1] - S[0][1]), out = [];
      for (let i = 0; i < 5; i++) out.push(...rounded(S[(i + 4) % 5], S[i], S[(i + 1) % 5], d));
      out.push(out[0], out[1]);
      return [out];
    }
    // Where the pen slowed right down and turned: corners, as a hand draws
    // them (it goes round an oval evenly). Three: a triangle; four: a box.
    const slow = times && times.length === P.length ? slowCorners(loop, times.slice(0, loop.length)) : null;
    if (slow && slow.length === 3) return [edges(slow)];
    if (slow && slow.length === 4 || fill >= 0.83) {
      const S4 = slow && slow.length === 4 ? slow : null;
      const square = !S4 || S4.every((p, i) => {
        const a = S4[(i + 3) % 4], c = S4[(i + 1) % 4];
        const u = [a[0] - p[0], a[1] - p[1]], v = [c[0] - p[0], c[1] - p[1]];
        const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
        return Math.abs(cos) < Math.cos(65 * Math.PI / 180);
      });
      return [square ? turnBack(edges([[q0, r0], [q1, r0], [q1, r1], [q0, r1]])) : edges(S4)];
    }
    // Three or four sides, fitting better than the oval: that shape.
    if ((C.length === 3 || C.length === 4) && polyErr < 0.75 * ovalErr && polyErr < 0.06 * diag) {
      if (C.length === 3) return [edges(C)];
      // Square corners: a box, true to its slant; otherwise the four-sided
      // shape through its corners.
      const square = C.every((p, i) => {
        const a = C[(i + 3) % 4], c = C[(i + 1) % 4];
        const u = [a[0] - p[0], a[1] - p[1]], v = [c[0] - p[0], c[1] - p[1]];
        const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
        return Math.abs(cos) < Math.cos(70 * Math.PI / 180);
      });
      if (!square) return [edges(C)];
      return [turnBack(edges([[q0, r0], [q1, r0], [q1, r1], [q0, r1]]))];
    }
    if (dev > 0.2) return null;
    const out = [];
    for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI; out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a)); }
    return [turnBack(out)];
  }
  // A straight line (level or upright if nearly so).
  const AZ = Math.hypot(Z[0] - A[0], Z[1] - A[1]);
  const straight = (a, b, upTo) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let i = 0; i <= upTo; i++) if (off(P[i], a, b) > Math.max(2.5, 0.07 * d)) return false; return true; };
  const level = (a, b) => {
    const ang = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0])) * 180 / Math.PI;
    if (ang < 4 || ang > 176) { const y = (a[1] + b[1]) / 2; return [[a[0], y], [b[0], y]]; }
    if (Math.abs(ang - 90) < 4) { const x = (a[0] + b[0]) / 2; return [[x, a[1]], [x, b[1]]]; }
    return [a, b];
  };
  if (AZ > 0.6 * diag && straight(A, Z, P.length - 1)) {
    const [a, b] = level(A, Z);
    return [along(a, b, 12)];
  }
  // An arrow: a straight shaft out to its tip, then its head drawn back
  // from the tip: one side, or both (a V, back to the tip between them).
  // (The tip: where the shaft first gets there, not a later return to it.)
  let far = 0;
  P.forEach(p => { far = Math.max(far, Math.hypot(p[0] - A[0], p[1] - A[1])); });
  const k = P.findIndex(p => Math.hypot(p[0] - A[0], p[1] - A[1]) >= 0.96 * far);
  // (Not a speck.)
  if (far >= 10 && k > 2 && k < P.length - 1 && straight(A, P[k], k)) {
    let tail = 0, reach = 0;
    const T = P[k], ux = (T[0] - A[0]) / far, uy = (T[1] - A[1]) / far;
    for (let i = k + 1; i < P.length; i++) { tail += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); reach = Math.max(reach, Math.hypot(P[i][0] - T[0], P[i][1] - T[1])); }
    const back = (Z[0] - T[0]) * ux + (Z[1] - T[1]) * uy;
    // (Its head's sides straight, out from the tip and, for a V, back to
    // it and out again: a curl, like a j's, isn't a head.)
    const tp = P.slice(k);
    const dT = p => Math.hypot(p[0] - T[0], p[1] - T[1]), most = Math.max(...tp.map(dT));
    // (The first side: out to where it turns back towards the tip.)
    let ret = -1, bi = 0, bd = 0;
    for (let i = 1; i < tp.length; i++) {
      const d = dT(tp[i]);
      if (d > bd) { bd = d; bi = i; }
      if (bd > 0.5 * most && d < 0.35 * bd) { ret = i; break; }
    }
    const arm = (pts, a, b) => pts.every(p => off(p, a, b) <= Math.max(1.2, 0.22 * Math.hypot(b[0] - a[0], b[1] - a[1])));
    let sides = arm(tp.slice(0, bi + 1), T, tp[bi]);
    if (ret > 0) { const after = tp.slice(ret), z = after[after.length - 1]; if (after.length > 1 && dT(z) > 0.3 * bd) sides = sides && arm(after, after[0], z); }
    if (sides && tail > 0.04 * far && reach < 0.6 * far && back < 0) {
      const [a, t] = level(A, T), hl = Math.max(4, Math.min(0.25 * far, Math.max(reach, 0.08 * far)));
      const bx = -(t[0] - a[0]) / far, by = -(t[1] - a[1]) / far, c = Math.cos(0.5), s = Math.sin(0.5);
      const h1 = [t[0] + hl * (bx * c - by * s), t[1] + hl * (bx * s + by * c)];
      const h2 = [t[0] + hl * (bx * c + by * s), t[1] + hl * (-bx * s + by * c)];
      // (The head through its tip twice, so it stays a point: see edges.)
      return [along(a, t, 12), [...along(h1, t, 4), ...along(t, h2, 4)]];
    }
  }
  // A tick: a short straight line down, then a longer one up (at least half
  // as long again), turning sharply at the bottom. It keeps its ends and
  // corner, the corner a little rounded.
  let m = 0, mo = -1;
  P.forEach((p, i) => { const d = off(p, A, Z); if (d > mo) { mo = d; m = i; } });
  const M = P[m], L1 = Math.hypot(M[0] - A[0], M[1] - A[1]), L2 = Math.hypot(Z[0] - M[0], Z[1] - M[1]);
  if (m > 0 && m < P.length - 1 && L2 >= 1.5 * L1 && L2 <= 7 * L1 && L2 >= 10 && M[1] > A[1] && M[1] > Z[1] && Z[1] < M[1] - 0.4 * L2) {
    const cosT = ((A[0] - M[0]) * (Z[0] - M[0]) + (A[1] - M[1]) * (Z[1] - M[1])) / (L1 * L2);
    const ang = Math.acos(Math.max(-1, Math.min(1, cosT))) * 180 / Math.PI;
    const sideOk = (from, to, a, b) => { for (let i = from; i <= to; i++) if (off(P[i], a, b) > Math.max(1.5, 0.12 * Math.hypot(b[0] - a[0], b[1] - a[1]))) return false; return true; };
    if (ang >= 50 && ang <= 120 && sideOk(0, m, A, M) && sideOk(m, P.length - 1, M, Z)) {
      const d = Math.min(0.2 * L1, 0.1 * L2), r = rounded(A, M, Z, d);
      return [[...along(A, [r[0], r[1]], 8), ...r.slice(2), ...along([r[r.length - 2], r[r.length - 1]], Z, 8).slice(2)]];
    }
  }
  return null;
}
// The drawing just finished: its last stroke as the shape (a drawing of
// its own); the strokes before it, if any, stay a drawing as they were.
async function snapInk(ed, given) {
  if (!isInk(ed) || !V.ui || !ed.parent) return;
  const layer = ed.parent, data = ed.serialize(true);
  if (!data || !data.paths || !data.paths.points || !data.paths.points.length) return;
  const lists = Array.from(data.paths.points, l => Array.from(l));
  const shape = given || fitShape(lists[lists.length - 1]);
  if (!shape) { await joinInk(ed); return; }
  const th = data.thickness || 1;
  const make = ls => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ls.forEach(l => { for (let i = 0; i + 1 < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]); } });
    return layer.deserialize({
      annotationType: data.annotationType, color: data.color, opacity: data.opacity, thickness: data.thickness,
      paths: { points: ls.map(l => Float32Array.from(l)) }, boxes: null, pageIndex: data.pageIndex,
      rect: [x0 - th / 2, y0 - th / 2, x1 + th / 2, y1 + th / 2], rotation: data.rotation,
    });
  };
  const parts = [];
  if (lists.length > 1) { const rest = await make(lists.slice(0, -1)); if (rest && ed._llP) rest._llP = ed._llP.slice(0, -1); parts.push(rest); }
  const made = await make(shape);
  if (made) made._llShape = true;
  parts.push(made);
  if (parts.some(p => !p) || ed.deleted || !ed.div || !ed.div.isConnected) return;
  ed.remove();
  parts.forEach(p => putMark(layer, p));
  V.ui.addCommands({
    cmd: () => { ed.remove(); parts.forEach(p => putMark(layer, p, true)); },
    undo: () => { parts.forEach(p => p.remove()); putMark(layer, ed, true); },
    mustExec: false,
  });
  markDrawing();
}
// A word's size, from its box on screen: about the height of its letters
// (within reason), and the gap between words, half that.
const wordSize = b => { const h = Math.min(80, Math.max(16, b.bottom - b.top)); return { h, gap: Math.max(14, h / 2) }; };
// Whether a stroke's box (n) belongs with a word's (w): on the same line
// (its middle within the word's height; a small mark, like a dot or an
// accent, just above it too), and no more than a word's gap to the side.
function inkBelongs(w, n) {
  const { h, gap } = wordSize(w), mid = (n.top + n.bottom) / 2;
  // (Its box takes in the pen's thickness: a thick pen's dot over a short
  // word is as tall as half of it.)
  const small = n.bottom - n.top < h * 0.6;
  const line = (mid >= w.top && mid <= w.bottom) || (small && mid >= w.top - h * 0.6 && mid <= w.bottom);
  return line && n.left < w.right + gap && n.right > w.left - gap;
}
// A new drawing next to another of the same pen (one made here, not one
// from the PDF): the two made one, as one step for Undo.
async function joinInk(ed) {
  // (Not a shape made by holding still, nor anything to one: writing in a
  // box or by an arrow stays writing.)
  if (!isInk(ed) || !V.ui || !ed.parent || ed._llShape) return;
  const layer = ed.parent, data = ed.serialize(true);
  if (!data || !data.paths || !data.paths.points) return;
  const style = d => [Array.from(d.color || []).join(), d.thickness, d.opacity].join('|');
  const nb = ed.div.getBoundingClientRect();
  // (Only a small mark -- a dot, an accent, a letter -- or one over the
  // word: a whole word written after a pause is a word of its own.)
  const adds = wb => {
    const { h } = wordSize(wb);
    const small = nb.bottom - nb.top < h * 0.6 || nb.right - nb.left < h * 1.2;
    const over = nb.left < wb.right && nb.right > wb.left && nb.top < wb.bottom && nb.bottom > wb.top;
    return small || over;
  };
  const with_ = [...V.ui.getEditors(ed.pageIndex)].filter(o => o !== ed && isInk(o) && !o._llShape && !o.annotationElementId && o.parent === layer && inkBelongs(o.div.getBoundingClientRect(), nb) && adds(o.div.getBoundingClientRect()));
  const parts = [];
  for (const o of with_) { const d = o.serialize(true); if (d && d.paths && d.paths.points && style(d) === style(data)) parts.push([o, d]); }
  if (!parts.length) return;
  const all = [[ed, data], ...parts], lists = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [, d] of all) {
    for (const l of d.paths.points) lists.push(Float32Array.from(l));
    x0 = Math.min(x0, d.rect[0]); y0 = Math.min(y0, d.rect[1]); x1 = Math.max(x1, d.rect[2]); y1 = Math.max(y1, d.rect[3]);
  }
  const one = await layer.deserialize({
    annotationType: data.annotationType, color: data.color, opacity: data.opacity, thickness: data.thickness,
    paths: { points: lists }, boxes: null, pageIndex: data.pageIndex, rect: [x0, y0, x1, y1], rotation: data.rotation,
  });
  // (Not if any of them went meanwhile: undone, erased, moved on.)
  if (!one || all.some(([o]) => o.deleted || !o.div || !o.div.isConnected)) return;
  const profs = [];
  for (const [o, d] of all) for (let k = 0; k < d.paths.points.length; k++) profs.push(o._llP ? o._llP[k] || null : null);
  if (profs.some(Boolean)) one._llP = profs;
  const old = all.map(([o]) => o);
  const note = old.map(o => commentText(o)).filter(Boolean).join('\n\n');
  // One step for Undo, which takes the stroke away again: PDF.js's own
  // step for the stroke (the last one, if nothing came after) undone
  // first, and this one in its place. (If what that undid wasn't the
  // stroke, it's done again, and Undo takes two steps, as before.)
  let undone = false;
  try { V.ui.undo(); undone = !ed.div || !ed.div.isConnected; if (!undone) V.ui.redo(); } catch (err) { undone = false; }
  const back = undone ? old.filter(o => o !== ed) : old;
  back.forEach(o => o.remove());
  putMark(layer, one);
  if (note) { try { one.comment = note; } catch (err) { /* kept on the parts for Undo */ } }
  V.ui.addCommands({
    cmd: () => { old.forEach(o => o.remove()); putMark(layer, one, true); },
    undo: () => { one.remove(); back.forEach(o => putMark(layer, o, true)); },
    mustExec: false,
  });
  markDrawing();
  if (note) refreshPins(ed.pageIndex + 1);
}
(() => {
  const sc = $('#vScroll');
  // (In page terms, so scrolling doesn't move it.)
  const at = ev => [ev.clientX + sc.scrollLeft, ev.clientY + sc.scrollTop];
  const drawing = ev => V.tool === 'pen' && ev.button <= 0 && !(ev.pointerType === 'touch' && V.pencil) && !(ev.target.closest && ev.target.closest('.editToolbar, .note-pin, .ll-boxed.selectedEditor, .resizer'));
  // A drawing picked (its toolbar or its box showing): a press anywhere
  // else just puts it down, drawing nothing. (On its line, or in its box,
  // it's the drawing's; on another drawing's line, that one's picked.)
  sc.addEventListener('pointerdown', ev => {
    if (!drawing(ev) || !V.ui) return;
    const on = document.querySelector('#vPages .annotationEditorLayer > .inkEditor.selectedEditor.bar-on, #vPages .annotationEditorLayer > .inkEditor.selectedEditor.ll-boxed');
    if (!on) return;
    const reach = ev.pointerType === 'pen' ? 5 : 12;
    if (on.classList.contains('ll-boxed') && on.contains(ev.target)) return;
    if (strokeDistance(on, ev.clientX, ev.clientY) <= reach) return;
    const other = ev.target.closest && ev.target.closest('.annotationEditorLayer > .inkEditor');
    if (other && other !== on && strokeDistance(other, ev.clientX, ev.clientY) <= reach) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    putDown();
  }, true);
  // Before PDF.js (or Linden, for a press on a drawing) starts the stroke.
  sc.addEventListener('pointerdown', ev => {
    if (!drawing(ev)) return;
    clearTimeout(STROKES.timer);
    // (Past a word's gap from the word being written, or off its line: a
    // new word.)
    const [x, y] = at(ev), b = STROKES.box;
    if (b) {
      const { h, gap } = wordSize({ top: b.t, bottom: b.b });
      if (x < b.l - gap || x > b.r + gap || y < b.t - h / 2 || y > b.b + h / 2) endStrokes();
    }
    STROKES.cur = { id: ev.pointerId, l: x, r: x, t: y, b: y };
    // (The Pencil's pressure along the stroke, if it's to be followed.)
    {
      const pg = ev.target.closest && ev.target.closest('.page'), pt = PRESS.on && ev.pointerType === 'pen' ? prsPt(pg, ev) : null;
      PRESS.cur = { id: ev.pointerId, page: pg ? +pg.dataset.pageNumber - 1 : -1, pts: pt ? [pt] : null };
      PRESS.curPage = pg;
      PRESS.session.push(PRESS.cur);
    }
    // (Held still: about to straighten, if it's a shape. The page's scale
    // turns screen points into the page's units.)
    clearTimeout(SNAP.timer);
    const page = ev.target.closest && ev.target.closest('.page'), pv = page && V.viewer && V.viewer.getPageView(+page.dataset.pageNumber - 1);
    Object.assign(SNAP, { x: ev.clientX, y: ev.clientY, on: false, pts: [[ev.clientX, ev.clientY, ev.timeStamp]], k: (pv && pv.viewport && pv.viewport.scale) || 1, page, shape: null });
    snapShow(null);
    SNAP.timer = setTimeout(() => { if (LP.took) return; SNAP.on = snapPreview(); }, SNAP_HOLD);
  }, true);
  sc.addEventListener('pointermove', ev => {
    const c = STROKES.cur;
    if (!c || ev.pointerId !== c.id) return;
    const [x, y] = at(ev);
    c.l = Math.min(c.l, x); c.r = Math.max(c.r, x); c.t = Math.min(c.t, y); c.b = Math.max(c.b, y);
    // (With when: where the pen slowed, its corners. The Pencil's points in
    // between the events too.)
    const co = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
    if (co.length > 1) co.forEach(e => SNAP.pts.push([e.clientX, e.clientY, e.timeStamp])); else SNAP.pts.push([ev.clientX, ev.clientY, ev.timeStamp]);
    if (PRESS.cur && PRESS.cur.pts && PRESS.cur.id === ev.pointerId) {
      for (const e of co.length > 1 ? co : [ev]) { const p = prsPt(PRESS.curPage, e); if (p) PRESS.cur.pts.push(p); }
      prsSoon();
    }
    // Moving again: not held (yet).
    const d = Math.hypot(ev.clientX - SNAP.x, ev.clientY - SNAP.y);
    if (d > (SNAP.on ? 8 : 4)) {
      clearTimeout(SNAP.timer);
      if (SNAP.on) { SNAP.on = false; snapShow(null); }
      SNAP.x = ev.clientX; SNAP.y = ev.clientY;
      SNAP.timer = setTimeout(() => { if (LP.took) return; SNAP.on = snapPreview(); }, SNAP_HOLD);
    }
  }, { capture: true, passive: true });
  window.addEventListener('pointerup', ev => {
    const c = STROKES.cur;
    if (!c || ev.pointerId !== c.id) return;
    STROKES.cur = null;
    PRESS.cur = null;
    clearTimeout(SNAP.timer);
    if (SNAP.on) {
      // (Once PDF.js has ended the stroke.)
      SNAP.on = false;
      snapShow(null);
      const shape = snapToPdf();
      setTimeout(() => endStrokes(true, shape), 0);
      return;
    }
    const b = STROKES.box;
    STROKES.box = b ? { l: Math.min(b.l, c.l), r: Math.max(b.r, c.r), t: Math.min(b.t, c.t), b: Math.max(b.b, c.b) } : c;
    STROKES.timer = setTimeout(endStrokes, 1500);
  }, true);
  // A stroke the iPad called off (a palm, a system gesture): not held.
  window.addEventListener('pointercancel', ev => {
    const c = STROKES.cur;
    if (!c || ev.pointerId !== c.id) return;
    STROKES.cur = null;
    // (Its pressures gone with it.)
    if (PRESS.cur) { PRESS.session = PRESS.session.filter(s => s !== PRESS.cur); PRESS.cur = null; }
    clearTimeout(SNAP.timer);
    SNAP.on = false;
    snapShow(null);
    // (The words written before it still finished, in a moment.)
    clearTimeout(STROKES.timer);
    if (STROKES.box) STROKES.timer = setTimeout(endStrokes, 1500);
  }, true);
})();
// Where the Pencil's in use, it marks and fingers scroll, however the
// tool was picked (a finger that marked turned scrolls into strokes).
// One not used for 3 days is forgotten: fingers mark again (as on a
// phone: one finger marks, two scroll) until the Pencil's next used.
const pencilRecent = () => Date.now() - store.get('pencilAt', Date.now()) < 3 * 864e5;
(() => {
  const sc = $('#vScroll');
  if (matchMedia('(pointer: coarse)').matches && store.get('pencil', false) && pencilRecent()) { V.pencil = true; $('#viewer').classList.add('pencil'); }
  let stamped = 0;
  const pencilOn = () => {
    // (When it was last used: kept, at most once an hour.)
    if (Date.now() - stamped > 36e5) { stamped = Date.now(); store.set('pencilAt', stamped); }
    if (V.pencil) return;
    V.pencil = true;
    $('#viewer').classList.add('pencil');
    store.set('pencil', true);
    savePalettePlace();
  };
  sc.addEventListener('pointermove', ev => { if (ev.pointerType === 'pen' && ev.buttons) pencilOn(ev); }, { capture: true, passive: true });
  // (Anywhere in the reader: a tool picked up with it is the Pencil's, and
  // fingers scroll from then on.)
  $('#viewer').addEventListener('pointerdown', ev => { if (ev.pointerType === 'pen') pencilOn(); }, { capture: true, passive: true });
  sc.addEventListener('pointerdown', ev => {
    if (ev.pointerType === 'pen') pencilOn(ev);
    else if (ev.pointerType === 'touch' && V.pencil && V.tool !== 'read') ev.stopPropagation();
  }, { capture: true });
})();
// Stops the Pencil from scrolling while a tool is on. It's attached only
// then: a listener that can cancel touches makes Safari wait for it before
// every scroll.
const stylusStop = ev => {
  // Not on buttons and text fields: cancelling the touch would stop the
  // Pencil's tap from becoming a click.
  if (ev.target.closest && ev.target.closest('button, a, input, textarea, select, [contenteditable="true"], .editToolbar, .note-pin')) return;
  if (V.tool !== 'read' && Array.from(ev.changedTouches).some(t => t.touchType === 'stylus')) ev.preventDefault();
};
// With a markup tool on, one finger marks the page and two fingers scroll
// it (whatever the first finger had started is dropped). With the Pencil,
// fingers scroll anyway.
const PAN = { on: false, used: false, x: 0, y: 0, pid: null, target: null, down: new Set() };
// The first finger down (the one whose stroke a second finger cancels).
$('#vScroll').addEventListener('pointerdown', ev => {
  if (ev.pointerType !== 'touch') { if (!PAN.on) PAN.used = false; return; }
  if (!PAN.down.size && !PAN.on) { PAN.used = false; PAN.pid = ev.pointerId; PAN.target = ev.target; }
  PAN.down.add(ev.pointerId);
}, true);
['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, ev => { if (ev.isTrusted) PAN.down.delete(ev.pointerId); }, true));
const panMid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
const panStart = ev => {
  if (V.tool === 'read' || V.pencil || ev.touches.length !== 2) return;
  PAN.on = PAN.used = true;
  PAN.axis = null;
  PAN.t0 = performance.now();
  [PAN.x, PAN.y] = panMid(ev.touches);
  PAN.x0 = PAN.x; PAN.y0 = PAN.y;
  if (PAN.target && PAN.pid != null) {
    PAN.target.dispatchEvent(new PointerEvent('pointercancel', { pointerId: PAN.pid, pointerType: 'touch', bubbles: true }));
  }
  getSelection().removeAllRanges();
  ev.preventDefault();
};
const panMove = ev => {
  if (!PAN.on || ev.touches.length < 2) return;
  ev.preventDefault();
  const [x, y] = panMid(ev.touches), sc = $('#vScroll');
  // A quick swipe goes one way (whichever it starts with); a slower,
  // deliberate drag goes wherever the fingers do.
  if (!PAN.axis) {
    const d = Math.hypot(x - PAN.x0, y - PAN.y0);
    if (d < 8) return;
    PAN.axis = d / Math.max(1, performance.now() - PAN.t0) >= SWIPE_SPEED ? swipeAxis(x - PAN.x0, y - PAN.y0) : 'free';
  }
  if (PAN.axis !== 'y') sc.scrollLeft -= x - PAN.x;
  if (PAN.axis !== 'x') sc.scrollTop -= y - PAN.y;
  PAN.x = x; PAN.y = y;
};
const panEnd = ev => { if (ev.touches.length < 2) PAN.on = false; };
let stylusStopOn = false;
function eraserTouch(on) {
  if (on === stylusStopOn) return;
  stylusStopOn = on;
  const sc = $('#vScroll'), opt = { capture: true, passive: false };
  // (Attached only while a tool is on: listeners that can cancel touches
  // make Safari wait for them before every scroll.)
  if (on) {
    sc.addEventListener('touchstart', stylusStop, opt);
    sc.addEventListener('touchstart', panStart, opt);
    sc.addEventListener('touchmove', panMove, opt);
    sc.addEventListener('touchend', panEnd, true);
    sc.addEventListener('touchcancel', panEnd, true);
  } else {
    sc.removeEventListener('touchstart', stylusStop, { capture: true });
    sc.removeEventListener('touchstart', panStart, { capture: true });
    sc.removeEventListener('touchmove', panMove, { capture: true });
    sc.removeEventListener('touchend', panEnd, true);
    sc.removeEventListener('touchcancel', panEnd, true);
    PAN.on = false;
  }
}


/* ---- marks from text: underline, strike-through, comments */
// Drag across words (or tap one) with the underline, strike-through or
// comment tool. Underlines and strike-throughs become thin pen lines along
// each line of text (PDF.js can't make underline annotations; every viewer
// shows pen lines). A comment highlights the words and opens a comment box;
// with the comment tool, tapping an existing mark edits its comment.
// Whole words: an end that falls inside a word takes in the whole word
// if it covers at least a third of it, and otherwise leaves it out; a
// selection inside one word takes that word. (Highlights and underlines.)
const WORD = /[\p{L}\p{N}\p{M}'\u2019]/u;
const inWord = (t, i) => i > 0 && i < t.length && WORD.test(t[i - 1]) && WORD.test(t[i]);
const wordSpan = (t, i) => {
  let a = i, b = i;
  while (a > 0 && WORD.test(t[a - 1])) a--;
  while (b < t.length && WORD.test(t[b])) b++;
  return [a, b];
};
const snapWords = r => {
  const out = r.cloneRange();
  const sn = r.startContainer, en = r.endContainer;
  const st = sn.nodeType === 3 ? sn.data : null, et = en.nodeType === 3 ? en.data : null;
  if (sn === en && st != null) {
    const [a, b] = wordSpan(st, r.startOffset);
    if (r.endOffset <= b && a < b && (inWord(st, r.startOffset) || r.startOffset === a) && (inWord(st, r.endOffset) || r.endOffset === b)) {
      out.setStart(sn, a); out.setEnd(sn, b);
      return out;
    }
  }
  if (st != null && inWord(st, r.startOffset)) {
    const [a, b] = wordSpan(st, r.startOffset);
    if ((b - r.startOffset) / (b - a) >= 1 / 3) out.setStart(sn, a);
    else { let k = b; while (k < st.length && /\s/.test(st[k])) k++; out.setStart(sn, k); }
  }
  if (et != null && inWord(et, r.endOffset)) {
    const [a, b] = wordSpan(et, r.endOffset);
    if ((r.endOffset - a) / (b - a) >= 1 / 3) out.setEnd(en, b);
    else { let k = a; while (k > 0 && /\s/.test(et[k - 1])) k--; out.setEnd(en, k); }
  }
  return out.collapsed ? r : out;
};
const TEXT_TOOLS = new Set(['underline', 'strike', 'comment']);
// Highlights made by the comment tool: they exist for their comment, so
// deleting the comment deletes them too.
const COMMENT_MARKS = new WeakSet();

// The mark (PDF.js editor) under a point, if any.
function markAt(x, y) {
  if (!V.ui) return null;
  const page = document.elementsFromPoint(x, y).map(el => el.closest && el.closest('.page')).find(Boolean);
  if (!page) return null;
  const divs = Array.from(page.querySelectorAll('.annotationEditorLayer > [id]')).reverse();
  for (const div of divs) {
    const r = div.getBoundingClientRect();
    if (x < r.left - 4 || x > r.right + 4 || y < r.top - 4 || y > r.bottom + 4) continue;
    const ed = V.ui.getEditor(div.id);
    if (ed) return ed;
  }
  return null;
}

// A highlight's lines (screen boxes, one per line, top to bottom) made to
// meet: each grows halfway across the space to the next, as in Preview,
// so a highlight over several lines is one block, not stripes. (The first
// and last grow as much, so every line is as tall. Lines far apart, as
// across a paragraph break or a figure, or side by side, are left.)
function joinLines(list) {
  const out = list.map(b => Object.assign({}, b)).sort((a, b) => a.top - b.top);
  const halves = [];
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i], b = out[i + 1], h = Math.min(a.bottom - a.top, b.bottom - b.top), gap = b.top - a.bottom;
    if (gap <= 0 || gap > h * 0.9 || Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 0) continue;
    const mid = (a.bottom + b.top) / 2;
    halves.push(gap / 2);
    a.bottom = mid; b.top = mid; a.joinedDown = b.joinedUp = true;
  }
  if (halves.length) {
    const half = halves.sort((x, y) => x - y)[halves.length >> 1];
    for (const b of out) {
      if (!b.joinedUp) b.top -= half;
      if (!b.joinedDown) b.bottom += half;
    }
  }
  return out.map(({ left, right, top, bottom }) => ({ left, right, top, bottom }));
}
// Screen boxes to PDF coordinates on one page.
function pageOf(el) { return el && el.closest ? el.closest('.page') : null; }
function toPdfBoxes(page, bars) {
  const pv = V.viewer.getPageView(+page.dataset.pageNumber - 1);
  const cw = page.querySelector('.canvasWrapper').getBoundingClientRect();
  const pt = (x, y) => pv.viewport.convertToPdfPoint(x - cw.left, y - cw.top);
  return bars.map(b => {
    const [xl, yt] = pt(b.left, b.top), [xr, yb] = pt(b.right, b.bottom);
    return { xl: Math.min(xl, xr), xr: Math.max(xl, xr), yt: Math.max(yt, yb), yb: Math.min(yt, yb) };
  });
}
// The boxes of a range's letters only. (A range's own boxes include any
// element it spans, such as the page-sized one PDF.js moves among the
// words while you select.)
// The screen boxes of the text in a range. Text running another way from
// where the range starts is left out (like the rotated "Downloaded from"
// line down the side of a journal's pages, which can sit in the middle of
// the page's text). While a highlight is being made, so is text off to
// the side of where you dragged (TEXT_CLIP): PDFs don't always keep a
// column's lines together, so a range in one column can take in lines of
// the other.
let TEXT_CLIP = null;
// (And spans left out of a passage over a page break: see textSkip.)
let TEXT_SKIP = null;
// The column you dragged in: from where you dragged, side to side, out
// along the words of the lines you dragged over, as long as they run on
// (a gap wider than a line is tall, between columns, stops it). So a drag
// straight down a page takes whole lines, and one in a column only that
// column.
function dragColumn(path) {
  const near = { left: path.minX - 60, right: path.maxX + 60 };
  const page = path.page;
  if (!page) return near;
  const boxes = [];
  for (const sp of page.querySelectorAll('.textLayer span')) {
    if (!sp.textContent.trim()) continue;
    const r = sp.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < path.minY - r.height || r.top > path.maxY + r.height) continue;
    boxes.push(r);
  }
  if (!boxes.length) return near;
  const hs = boxes.map(b => b.height).sort((a, b) => a - b), gap = Math.max(6, hs[hs.length >> 1]);
  let left = path.minX, right = path.maxX;
  for (let grew = true; grew;) {
    grew = false;
    for (const b of boxes) {
      if (b.left <= right + gap && b.right >= left - gap && (b.left < left || b.right > right)) {
        left = Math.min(left, b.left); right = Math.max(right, b.right); grew = true;
      }
    }
  }
  return { left: Math.min(left, near.left + 50) - 2, right: Math.max(right, near.right - 50) + 2 };
}
const textTurn = n => {
  const el = n.nodeType === 3 ? n.parentNode : n;
  const m = el && el.style && /rotate\((-?[\d.]+)deg\)/.exec(el.style.transform || '');
  return m ? Math.round(+m[1]) % 360 : 0;
};
function textRects(r) {
  const root = r.commonAncestorContainer;
  const keep = b => !TEXT_CLIP || (b.right >= TEXT_CLIP.left && b.left <= TEXT_CLIP.right);
  if (root.nodeType === 3) return Array.from(r.getClientRects()).filter(keep);
  const out = [], sub = document.createRange(), skip = TEXT_SKIP || textSkip(r);
  // (The page's own text only: a highlight saved in the PDF has its words
  // again, hidden, over them.)
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let turn = null;
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!r.intersectsNode(n) || !n.parentElement.closest('.textLayer') || (skip && skip.has(n.parentElement.closest('.textLayer span')))) continue;
    if (turn === null) turn = textTurn(n);
    else if (textTurn(n) !== turn) continue;
    sub.selectNodeContents(n);
    if (n === r.startContainer) sub.setStart(n, r.startOffset);
    if (n === r.endContainer) sub.setEnd(n, r.endOffset);
    if (!sub.collapsed) out.push(...Array.from(sub.getClientRects()).filter(keep));
  }
  return out;
}
const hexRgb = hex => { const h = String(hex).replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0); };
// Put a mark on a page (or back on it) without PDF.js recording that as a
// step for Undo of its own: Linden records the whole change as one step.
function putMark(layer, ed, rebuild) {
  const own = Object.prototype.hasOwnProperty.call(layer, 'addUndoableEditor');
  layer.addUndoableEditor = () => {};
  try { if (rebuild) layer.addOrRebuild(ed); else layer.add(ed); } finally { if (!own) delete layer.addUndoableEditor; }
}
// Add a new mark and record it as a step for Undo.
async function addMark(page, data) {
  const idx = +page.dataset.pageNumber - 1;
  const layer = V.ui && V.ui.getLayer(idx);
  if (!layer) return null;
  const ed = await layer.deserialize(Object.assign({ pageIndex: idx, rotation: 0, boxes: null }, data));
  if (!ed) return null;
  putMark(layer, ed);
  V.ui.addCommands({ cmd: () => putMark(layer, ed, true), undo: () => ed.remove(), mustExec: false });
  markDrawing();
  return ed;
}
/* ---- underlines and strike-throughs */
// PDF.js can make highlights, drawings, text and pictures, but not the
// PDF Underline and StrikeOut marks other readers make. So Linden makes
// them as highlights of the words (they select, recolour, erase and take
// comments as highlights do) with a fill too faint to see, whose opacity
// says which they are, and draws the line over them itself (drawLines).
// Every save to Google Drive turns them into real Underline and StrikeOut
// marks (realLines), which any reader shows; on this device, until then,
// they stay as they are. Real ones already in a PDF become Linden's when
// picked up (takeOverLine), and PDF.js removes the original at the save.
// (PDF.js writes opacity to two decimal places.)
const LINE_OPACITY = { underline: 0.01, strike: 0.02 };
const lineKindOf = op => (op == null ? null : Math.abs(op - LINE_OPACITY.underline) < 0.004 ? 'underline' : Math.abs(op - LINE_OPACITY.strike) < 0.004 ? 'strike' : null);
const LINE_KIND = new WeakMap();
function lineKindOfEd(ed) {
  if (!ed || !ed.div || !ed.div.classList.contains('highlightEditor')) return null;
  if (LINE_KIND.has(ed)) return LINE_KIND.get(ed);
  let k = null;
  try { const d = ed.serialize(); k = d ? lineKindOf(d.opacity) : null; } catch (err) { k = null; }
  LINE_KIND.set(ed, k);
  return k;
}
// Where the line crosses a line of text (PDF units up from its bottom),
// and how thick it is.
const lineY = (kind, yb, yt) => (kind === 'underline' ? yb + (yt - yb) * 0.08 : yb + (yt - yb) * 0.42);
const lineThickness = h => Math.max(0.6, Math.min(2, h * 0.07));
const rgbHex = c => '#' + Array.from(c || [0, 0, 0]).slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
// The lines, in an element that covers rect (PDF units: x0 y0 x1 y1).
function drawLines(host, rect, quads, color, kind) {
  let box = host.querySelector(':scope > .ll-lines');
  if (!box) { box = document.createElement('div'); box.className = 'll-lines'; box.setAttribute('aria-hidden', 'true'); host.append(box); }
  const [x0, y0, x1, y1] = rect, w = (x1 - x0) || 1, h = (y1 - y0) || 1;
  let html = '';
  for (let i = 0; i + 7 < quads.length; i += 8) {
    const xs = [quads[i], quads[i + 2], quads[i + 4], quads[i + 6]], ys = [quads[i + 1], quads[i + 3], quads[i + 5], quads[i + 7]];
    const xl = Math.min(...xs), xr = Math.max(...xs), yb = Math.min(...ys), yt = Math.max(...ys);
    html += `<i style="left:${(xl - x0) / w * 100}%;width:${(xr - xl) / w * 100}%;top:${(y1 - lineY(kind, yb, yt)) / h * 100}%;--th:${lineThickness(yt - yb).toFixed(2)}"></i>`;
  }
  if (box.innerHTML !== html) box.innerHTML = html;
  box.style.setProperty('--c', color);
}
function decorateLine(ed) {
  const kind = lineKindOfEd(ed);
  if (!kind) return;
  let d = null;
  try { d = ed.serialize(); } catch (err) { d = null; }
  if (!d || !d.quadPoints) return;
  ed.div.classList.add('ll-line', 'll-' + kind);
  drawLines(ed.div, d.rect, Array.from(d.quadPoints), rgbHex(d.color), kind);
}
/* ---- notes pinned to a spot */
// PDF.js can't make the PDF Text marks (sticky notes) other readers make
// either. So a note is a small highlight square with a fill too faint to
// see, NOTE_OPACITY saying what it is, and a speech bubble drawn over it;
// it takes its comment as any mark does. Every save turns it into a real
// Text note (realLines); a Text note in the PDF, from any app, becomes
// Linden's when tapped (takeOverNote).
const NOTE_PT = 16;
// (NOTE_OPACITY and isNoteOpacity: moved to marks.js.)
const NOTE_KIND = new WeakMap();
function isNoteEd(ed) {
  if (!ed || !ed.div || !ed.div.classList.contains('highlightEditor')) return false;
  if (NOTE_KIND.has(ed)) return NOTE_KIND.get(ed);
  let k = false;
  try { const d = ed.serialize(); k = !!d && isNoteOpacity(d.opacity); } catch (err) { k = false; }
  NOTE_KIND.set(ed, k);
  return k;
}
const NOTE_BUBBLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z"/></svg>';
function decorateNote(ed) {
  if (!isNoteEd(ed)) return;
  ed.div.classList.add('ll-note');
  let i = ed.div.querySelector(':scope > .ll-note-icon');
  if (!i) { i = document.createElement('i'); i.className = 'll-note-icon'; i.innerHTML = NOTE_BUBBLE; ed.div.append(i); }
  let c = null;
  try { const d = ed.serialize(); c = d && d.color; } catch (err) { c = null; }
  i.style.setProperty('--c', c ? rgbHex(c) : '#ffd84a');
}
// A note centred on a spot on the screen.
async function noteMark(page, x, y) {
  const pv = V.viewer.getPageView(+page.dataset.pageNumber - 1), half = NOTE_PT / 2 * pv.viewport.scale;
  const [b] = toPdfBoxes(page, [{ left: x - half, right: x + half, top: y - half, bottom: y + half }]);
  if (!b) return null;
  const ed = await addMark(page, {
    annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: hexRgb(MARK.hlColor), opacity: NOTE_OPACITY,
    quadPoints: Float32Array.from([b.xl, b.yt, b.xr, b.yt, b.xl, b.yb, b.xr, b.yb]), rect: [b.xl, b.yb, b.xr, b.yt],
  });
  if (ed) { NOTE_KIND.set(ed, true); decorateLines(); }
  return ed;
}
// A Text note in the PDF made Linden's, in its place, with its comment.
async function takeOverNote(page, id) {
  if (!V.doc || !V.ui) return null;
  const idx = +page.dataset.pageNumber - 1, layer = V.ui.getLayer(idx);
  if (!layer) return null;
  let a = null;
  try { a = (await (await V.doc.getPage(idx + 1)).getAnnotations()).find(x => x.id === id); } catch (err) { a = null; }
  if (!a || a.subtype !== 'Text' || !a.rect) return null;
  // (Other apps' notes are drawn the same size whatever their rectangle.)
  const x0 = Math.min(a.rect[0], a.rect[2]), y1 = Math.max(a.rect[1], a.rect[3]), x1 = x0 + NOTE_PT, y0 = y1 - NOTE_PT;
  const ed = await layer.deserialize({
    annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: a.color && a.color.length >= 3 ? Array.from(a.color) : [255, 216, 74], opacity: NOTE_OPACITY,
    quadPoints: Float32Array.from([x0, y1, x1, y1, x0, y0, x1, y0]), boxes: null, pageIndex: idx, rect: [x0, y0, x1, y1], rotation: 0,
  });
  if (!ed) return null;
  NOTE_KIND.set(ed, true);
  ed.annotationElementId = a.id;
  ed._initialData = { color: [-1, -1, -1] };
  putMark(layer, ed);
  TAKEN.add(a.id);
  const note = a.contentsObj && a.contentsObj.str;
  if (note) { try { ed.comment = note; } catch (err) { /* without it */ } }
  const sec = page.querySelector(`.annotationLayer [data-annotation-id="${CSS.escape(a.id)}"]`);
  if (sec) sec.style.display = 'none';
  try { V.doc.annotationStorage.resetModifiedIds(); } catch (err) { /* older PDF.js */ }
  markDrawing();
  decorateLines();
  return ed;
}
// A tap on a note (reading, or with the comment tool) opens its comment.
// (Caught first, before the page's own handling of taps.)
const noteTarget = ev => ev.target.closest && ev.target.closest('#vPages') ? ev.target.closest('.ll-note-icon, .annotationLayer .textAnnotation') : null;
window.addEventListener('pointerdown', ev => {
  if ((V.tool !== 'read' && V.tool !== 'comment') || !noteTarget(ev)) return;
  ev.stopPropagation();
  ev.preventDefault();
}, true);
window.addEventListener('click', async ev => {
  if (V.tool !== 'read' && V.tool !== 'comment') return;
  const hit = noteTarget(ev), mine = hit && hit.matches('.ll-note-icon') ? hit : null, theirs = hit && !mine ? hit : null;
  if (!hit) return;
  ev.stopPropagation();
  ev.preventDefault();
  const anchor = (mine || theirs).getBoundingClientRect();
  if (mine) { const ed = V.ui && V.ui.getEditor(mine.closest('.highlightEditor').id); if (ed) openComment(ed, false, anchor); return; }
  const ed = await takeOverNote(theirs.closest('.page'), theirs.dataset.annotationId);
  if (ed) openComment(ed, false, anchor); else toast('That note can\u2019t be opened here.', 3000);
}, true);
// (After any change: a new mark, an undo, a new colour.)
let LINE_DECOR = 0;
function decorateLines() {
  if (LINE_DECOR) return;
  LINE_DECOR = requestAnimationFrame(() => {
    LINE_DECOR = 0;
    if (!V.ui) return;
    document.querySelectorAll('#vPages .annotationEditorLayer > .highlightEditor').forEach(div => { const ed = V.ui.getEditor(div.id); decorateLine(ed); decorateNote(ed); decorateProof(ed); });
    proofSoon();
  });
}
// (The underline tool's way with a passage, for one already selected: set
// by the tool's code below.)
let lineSel = null;
// (And the highlighter's, over a page break.)
let hlAcross = null;
// A passage selected, marked with the toolbar's highlighter, underline or
// strike-through; the selection then let go.
async function markSelectionAs(tool, range) {
  hideQuote();
  try {
    if (tool === 'highlight') await markRange(range, MARK.hlColor);
    else if (lineSel) await lineSel(tool, range);
  } finally { const s = getSelection(); if (s) s.removeAllRanges(); }
}
async function lineMarks(page, bars, kind) {
  const boxes = toPdfBoxes(page, bars);
  if (!boxes.length) return null;
  const quads = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    quads.push(b.xl, b.yt, b.xr, b.yt, b.xl, b.yb, b.xr, b.yb);
    x0 = Math.min(x0, b.xl); x1 = Math.max(x1, b.xr); y0 = Math.min(y0, b.yb); y1 = Math.max(y1, b.yt);
  }
  const ed = await addMark(page, {
    annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: hexRgb(MARK.lineColor), opacity: LINE_OPACITY[kind],
    quadPoints: Float32Array.from(quads), rect: [x0, y0, x1, y1],
  });
  if (ed) { LINE_KIND.set(ed, kind); decorateLine(ed); setTimeout(() => { if (V.ui && isPicked(ed)) V.ui.unselectAll(); }, 0); }
  return ed;
}
// Ones made on this device and not yet saved to Drive, opened again
// (the faint highlights PDF.js shows when no tool is on): their lines.
const PAGE_ANNOTS = new WeakMap();
async function sectionLines(pageNumber) {
  if (!V.doc) return;
  const page = document.querySelector(`#vPages .page[data-page-number="${pageNumber}"]`);
  if (!page) return;
  const doc = V.doc;
  let list = PAGE_ANNOTS.get(doc) && PAGE_ANNOTS.get(doc).get(pageNumber);
  if (!list) {
    try { list = await (await doc.getPage(pageNumber)).getAnnotations(); } catch (err) { return; }
    if (!PAGE_ANNOTS.has(doc)) PAGE_ANNOTS.set(doc, new Map());
    PAGE_ANNOTS.get(doc).set(pageNumber, list);
  }
  for (const a of list) {
    const sec = page.querySelector(`.annotationLayer [data-annotation-id="${CSS.escape(a.id)}"]`);
    if (!sec) continue;
    if (TAKEN.has(a.id)) { sec.style.display = 'none'; continue; }
    const kind = a.subtype === 'Highlight' ? lineKindOf(a.opacity) : null;
    if (kind && a.quadPoints) drawLines(sec, a.rect, Array.from(a.quadPoints), rgbHex(a.color), kind);
  }
}
// A real Underline or StrikeOut from the PDF, picked up: Linden's own in
// its place (same words, colour and comment), standing for the original
// as PDF.js's edited marks do (annotationElementId): PDF.js leaves the
// original out of the page it draws, writes this one in its place when
// the PDF is saved, and removes it if this one is deleted. (Not a step
// for Undo: nothing about it has changed yet.)
const TAKEN = new Set();
// (batch: the page isn't drawn again here; the caller does it once, with
// redrawPages, after taking over several.)
async function takeOverLine(hit, batch) {
  if (!V.doc || !V.ui || !hit || !hit.id) return null;
  const idx = +hit.page.dataset.pageNumber - 1, layer = V.ui.getLayer(idx);
  if (!layer) return null;
  let a = null;
  try { a = (await (await V.doc.getPage(idx + 1)).getAnnotations()).find(x => x.id === hit.id); } catch (err) { a = null; }
  // (A correction: taken over as one, its words kept; see proof.js.)
  if (a && proofKindOfAnnot(a)) { const p = proofAnnots([a])[0]; return p ? proofTakeOver(Object.assign({ page: idx + 1 }, p)) : null; }
  if (!a || !/^(Underline|StrikeOut)$/.test(a.subtype) || !a.quadPoints) return null;
  const kind = a.subtype === 'Underline' ? 'underline' : 'strike';
  const quads = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 7 < a.quadPoints.length; i += 8) {
    const xs = [0, 2, 4, 6].map(k => a.quadPoints[i + k]), ys = [1, 3, 5, 7].map(k => a.quadPoints[i + k]);
    const xl = Math.min(...xs), xr = Math.max(...xs), yb = Math.min(...ys), yt = Math.max(...ys);
    quads.push(xl, yt, xr, yt, xl, yb, xr, yb);
    x0 = Math.min(x0, xl); x1 = Math.max(x1, xr); y0 = Math.min(y0, yb); y1 = Math.max(y1, yt);
  }
  const ed = await layer.deserialize({
    annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: Array.from(a.color || [0, 0, 0]), opacity: LINE_OPACITY[kind],
    quadPoints: Float32Array.from(quads), boxes: null, pageIndex: idx, rect: [x0, y0, x1, y1], rotation: 0,
  });
  if (!ed) return null;
  LINE_KIND.set(ed, kind);
  ed.annotationElementId = a.id;
  // (PDF.js compares a mark like this with the one it stands for; this one
  // always counts as changed: it becomes an Underline again when saved.)
  ed._initialData = { color: [-1, -1, -1] };
  // (The page is drawn again, without it, once PDF.js counts this one as
  // standing for it; done when drawn.)
  const hide = async () => {
    const sec = hit.page.querySelector(`.annotationLayer [data-annotation-id="${CSS.escape(a.id)}"]`);
    if (sec) sec.style.display = 'none';
    try { V.doc.annotationStorage.resetModifiedIds(); } catch (err) { /* older PDF.js */ }
    for (let i = 0; i < 20 && !V.doc.annotationStorage.modifiedIds.ids.has(a.id); i++) await new Promise(r => requestAnimationFrame(r));
    return redrawPages([idx + 1]);
  };
  putMark(layer, ed);
  TAKEN.add(a.id);
  const note = a.contentsObj && a.contentsObj.str;
  if (note) { try { ed.comment = note; } catch (err) { /* without it */ } }
  if (batch) {
    const sec = hit.page.querySelector(`.annotationLayer [data-annotation-id="${CSS.escape(a.id)}"]`);
    if (sec) sec.style.display = 'none';
  } else await hide();
  markDrawing();
  decorateLines();
  return ed;
}
// Pages drawn again (each once), without the originals of marks taken over.
async function redrawPages(pageNumbers) {
  if (!V.viewer || !V.bus || !V.doc) return;
  try { V.doc.annotationStorage.resetModifiedIds(); } catch (err) { /* older PDF.js */ }
  const drawn = [...new Set(pageNumbers)].map(n => {
    const pv = V.viewer.getPageView(n - 1);
    if (!pv) return null;
    const p = pageDrawn(n);
    pv.reset();
    return p;
  });
  V.viewer.update();
  await Promise.all(drawn);
}
// A page drawn again, all of it: a drawing under way when it was started
// over (which PDF.js still reports) doesn't count; at a high zoom, the
// sharper detail drawn over part of it (PDF.js 6) comes after the page
// and counts too. At most 3 seconds.
function pageDrawn(n) {
  return new Promise(res => {
    let pageDone = false, timer = 0;
    const finish = () => { V.bus.off('pagerendered', seen); clearTimeout(timer); res(); };
    const seen = e => {
      if (e.pageNumber !== n) return;
      if (e.isDetailView) { if (pageDone) finish(); return; }
      pageDone = true;
      // (Without a detail layer, the page is all there is.)
      setTimeout(() => {
        const pv = V.viewer && V.viewer.getPageView(n - 1), dv = pv && pv.detailView;
        if (!dv || dv.renderingState === 3) finish();
      }, 60);
    };
    V.bus.on('pagerendered', seen);
    timer = setTimeout(finish, 3000);
  });
}
// A PDF mark (pdf-lib dict d) made an Underline or StrikeOut over the
// lines in quads, with an appearance (the line, drawn) any reader can show.
// A note as a PDF Text note: other readers draw their own icon for it.
function makeNoteMark(N, d) {
  d.set(N('Subtype'), N('Text'));
  d.set(N('Name'), N('Comment'));
  ['QuadPoints', 'AP', 'CA'].forEach(k => d.delete(N(k)));
}
function makeLineMark(ctx, N, d, kind, q, c, rect) {
  const f = v => (+v).toFixed(2);
  let ops = (c.length === 3 ? c.map(f).join(' ') : '0 0 0') + ' RG 0 J\n';
  for (let k = 0; k + 7 < q.length; k += 8) {
    const xs = [q[k], q[k + 2], q[k + 4], q[k + 6]], ys = [q[k + 1], q[k + 3], q[k + 5], q[k + 7]];
    const xl = Math.min(...xs), xr = Math.max(...xs), yb = Math.min(...ys), yt = Math.max(...ys), y = lineY(kind, yb, yt);
    ops += `${f(lineThickness(yt - yb))} w ${f(xl)} ${f(y)} m ${f(xr)} ${f(y)} l S\n`;
  }
  const ap = ctx.register(ctx.stream(ops, { Type: 'XObject', Subtype: 'Form', BBox: rect.length === 4 ? rect : [0, 0, 1, 1], Resources: {} }));
  d.set(N('Subtype'), N(kind === 'underline' ? 'Underline' : 'StrikeOut'));
  d.set(N('AP'), ctx.obj({ N: ap }));
}

// Underlines and strike-throughs Linden drew on 1 October 2026 (versions
// .10 and .11, before it made real ones) were pen strokes: one straight,
// level, thin stroke per line of text, a little under the text or through
// its middle. Found when a paper opens (only one with pen strokes is
// looked at), they become real Underline and StrikeOut marks in their
// place, saved with the paper's next upload. A stroke that isn't on a line
// of the paper's text is left as a drawing.
// (Cheap, first: a stroke of exactly two points in the file at all.)
const mayHaveOldLines = data => bytesHave(data, '/InkList', /^\/InkList\s*\[\s*\[\s*-?[\d.]+\s+-?[\d.]+\s+-?[\d.]+\s+-?[\d.]+\s*\]/, 200);
// Whether a PDF's bytes have needle (plain ASCII) where the text just
// after it, span bytes, passes test: found by the browser's own search
// for its first byte, not by making the whole file into text (30 MB of it,
// for a scanned book, on every save).
function bytesHave(data, needle, test, span) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data);
  const n = needle.length, first = needle.charCodeAt(0);
  for (let i = bytes.indexOf(first); i >= 0; i = bytes.indexOf(first, i + 1)) {
    let k = 1;
    while (k < n && bytes[i + k] === needle.charCodeAt(k)) k++;
    if (k === n && test.test(new TextDecoder('latin1').decode(bytes.subarray(i, i + span)))) return true;
  }
  return false;
}
async function oldLineMarks(doc) {
  const points = list => {
    if (!list) return [];
    if (typeof list[0] === 'number' || ArrayBuffer.isView(list)) { const o = []; for (let i = 0; i + 1 < list.length; i += 2) o.push([list[i], list[i + 1]]); return o; }
    return Array.from(list).map(p => [p.x, p.y]);
  };
  // (Each stroke exactly two points at the same height: no hand draws
  // that. 0.8 to 2 points thick, as Linden made them.)
  const level = a => {
    const w = a.borderStyle ? a.borderStyle.width : 1;
    return a.subtype === 'Ink' && a.inkLists && a.inkLists.length && w >= 0.79 && w <= 2.01 &&
      Array.from(a.inkLists).every(l => {
        const ps = points(l);
        return ps.length === 2 && Math.abs(ps[0][1] - ps[1][1]) < 0.01 && Math.abs(ps[0][0] - ps[1][0]) > 3;
      });
  };
  const found = [];
  {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const marks = (await page.getAnnotations()).filter(level);
      if (!marks.length) continue;
      const lines = (await page.getTextContent()).items.filter(it => it.str && it.str.trim())
        .map(it => ({ x0: it.transform[4], x1: it.transform[4] + it.width, b: it.transform[5], h: it.height || Math.hypot(it.transform[2], it.transform[3]) || 10 }));
      for (const a of marks) {
        const quads = [];
        let kind = null, ok = true;
        for (const l of Array.from(a.inkLists)) {
          const ps = points(l), xs = ps.map(q => q[0]), xl = Math.min(...xs), xr = Math.max(...xs), y = ps.reduce((t, q) => t + q[1], 0) / ps.length;
          const line = lines.find(it => it.x1 > xl + 1 && it.x0 < xr - 1 && y > it.b - 0.45 * it.h && y < it.b + 0.8 * it.h);
          if (!line) { ok = false; break; }
          const k = (y - line.b) / line.h < 0.12 ? 'underline' : 'strike';
          if (kind && k !== kind) { ok = false; break; }
          kind = k;
          // (A box for the line of text that puts Linden's line where the stroke was.)
          const H = line.h * 1.2, yb = y - (k === 'underline' ? 0.08 : 0.42) * H;
          quads.push(xl, yb + H, xr, yb + H, xl, yb, xr, yb);
        }
        if (ok && kind) found.push({ id: a.id, kind, quads, color: Array.from(a.color || [0.85, 0.18, 0.13]).map(v => (v > 1 ? v / 255 : v)) });
      }
    }
  }
  return found;
}
async function convertOldLines(bytes, found) {
  const { PDFDocument, PDFName, PDFDict, PDFRef } = await loadPdfLib();
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }); } catch (err) { return { bytes, n: 0 }; }
  const N = PDFName.of, ctx = pdf.context, byId = new Map(found.map(f => [f.id, f]));
  let n = 0;
  for (const page of pdf.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      if (!(ref instanceof PDFRef)) continue;
      const f = byId.get(ref.objectNumber + 'R' + (ref.generationNumber ? ref.generationNumber : ''));
      const d = f && ctx.lookup(ref);
      if (!(d instanceof PDFDict) || d.get(N('Subtype')) !== N('Ink')) continue;
      const q = f.quads;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k + 1 < q.length; k += 2) { x0 = Math.min(x0, q[k]); x1 = Math.max(x1, q[k]); y0 = Math.min(y0, q[k + 1]); y1 = Math.max(y1, q[k + 1]); }
      const rect = [x0, y0, x1, y1];
      d.delete(N('InkList')); d.delete(N('BS')); d.delete(N('Border')); d.delete(N('IT'));
      d.set(N('QuadPoints'), ctx.obj(q));
      d.set(N('Rect'), ctx.obj(rect));
      d.set(N('C'), ctx.obj(f.color));
      makeLineMark(ctx, N, d, f.kind, q, f.color, rect);
      n++;
    }
  }
  return { bytes: n ? await pdf.save({ useObjectStreams: false }) : bytes, n };
}
// Papers already looked at (file ID and checksum): not looked at again.
const OLD_LINES_SEEN = new Set(store.get('oldLinesSeen', []));

// For Google Drive (and sharing): Linden's underlines and strike-throughs
// as real Underline and StrikeOut marks, each with an appearance any PDF
// reader can draw. A file without any comes back as it was. A journal
// draft's marks (fileId, a draft under review) are signed "Reviewer":
// PDF.js leaves a new mark's author empty, and others' readers fill it in.
async function realLines(bytes, fileId) {
  const who = fileId ? rvMarkAuthor(fileId) : '';
  if (!who && !bytesHave(bytes, '/CA', /^\/CA 0\.0[1-6]\b/, 12)) return bytes;
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFHexString } = await loadPdfLib();
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }); } catch (err) { return bytes; }
  const N = PDFName.of, ctx = pdf.context;
  const nums = a => (a ? a.asArray().map(v => (v instanceof PDFNumber ? v.asNumber() : 0)) : []);
  let n = 0;
  for (const page of pdf.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const d = annots.lookupMaybe(i, PDFDict);
      if (d && who && signMark(N, PDFHexString, d, who)) n++;
      if (!d || d.get(N('Subtype')) !== N('Highlight')) continue;
      const ca = d.lookupMaybe(N('CA'), PDFNumber), kind = lineKindOf(ca && ca.asNumber());
      if (ca && isNoteOpacity(ca.asNumber())) { makeNoteMark(N, d); n++; continue; }
      const pk = ca && proofKindOf(ca.asNumber());
      if (pk) { proofSave(ctx, N, d, pk, nums(d.lookupMaybe(N('QuadPoints'), PDFArray)), nums(d.lookupMaybe(N('Rect'), PDFArray))); n++; continue; }
      if (!kind) continue;
      const q = nums(d.lookupMaybe(N('QuadPoints'), PDFArray)), c = nums(d.lookupMaybe(N('C'), PDFArray)), rect = nums(d.lookupMaybe(N('Rect'), PDFArray));
      makeLineMark(ctx, N, d, kind, q, c, rect);
      d.delete(N('CA'));
      n++;
    }
  }
  return n ? pdf.save({ useObjectStreams: false }) : bytes;
}
// (A mark with no author given one; links, form fields and popups aren't
// marks, and a mark someone else signed keeps their name.)
const UNSIGNED = new Set(['/Link', '/Widget', '/Popup']);
function signMark(N, Hex, d, who) {
  const sub = d.get(N('Subtype'));
  if (!sub || UNSIGNED.has(String(sub))) return false;
  const t = d.get(N('T'));
  if (t && String(t.decodeText ? t.decodeText() : t).trim()) return false;
  d.set(N('T'), Hex.fromText(who));
  return true;
}

// The comment box, for PDF.js's comment button on a selected mark too.
// (PDF.js 5 calls open; PDF.js 6 calls showDialog, and the rest of its
// comment interface, whose popups and sidebar Linden doesn't use: its
// own pins show comments.)
const commentManager = {
  open(ui, editor) { openComment(editor, false); },
  showDialog(ui, editor) { if (editor) openComment(editor, false); },
  setSidebarUiManager() {}, updateComment() {}, updatePopupColor() {}, removeComments() {},
  toggleCommentPopup() {}, makeCommentColor() { return null; }, destroyPopup() {},
  // (What a mark's comment button opens: Linden's comment box.)
  get dialogElement() { return document.getElementById('vComment'); },
  destroy() {}, showSidebar() {}, hideSidebar() {},
};
function commentText(ed) {
  // (One in the PDF with no pop-up of its own, as some apps leave it:
  // PDF.js gives none, though the mark has it. Changed or deleted since,
  // it gives that. Only picked up, it gives an empty one, not deleted: the
  // PDF's still holds, or lengthening the mark would lose it.)
  try { const c = ed.comment; return c && (c.deleted || c.text) ? (c.deleted ? '' : c.text) : String((ed._initialData && ed._initialData.comment) || ''); } catch (err) { return ''; }
}
// A saved comment is shown as text, with buttons for editing and deleting;
// a tap on the text (or the pencil) edits it. A new one opens for writing.
function commentView(text) {
  const box = $('#vComment');
  box.dataset.mode = 'view';
  $('#vCommentView').textContent = text;
  commentTrash();
  commentNoteBtn();
}
// The one trash: the comment; or, where it's on a mark that can go too,
// a choice of which.
function commentTrash() {
  const box = $('#vComment'), has = !!(box._ed && commentText(box._ed)) && box.dataset.new !== '1';
  const del = $('#vCommentDelete');
  del.hidden = !has && !box._canRemove;
  const t = has ? (box._canRemove ? 'Delete\u2026' : 'Delete comment') : 'Delete ' + (box._what || 'highlight');
  del.title = t; del.setAttribute('aria-label', t);
  commentWhichClose();
}
function commentWhichClose() { const m = $('#vCommentWhich'); if (m) m.remove(); }
// Add to notes: shown for a saved comment being read, on a paper in the
// library. On a draft being reviewed, two: Add to report (opened if it
// isn't), and To my notes, your own on the draft.
const NOTE_TITLE = $('#vCommentNote').title;
const commentDraft = () => rpShown() || !!(V.entry && V.entry.review && !V.entry.referee);
function commentNoteBtn() {
  const box = $('#vComment'), nb = $('#vCommentNote'), two = commentDraft();
  const on = !!(gs && V.entry && notesEntry() && box.dataset.mode === 'view' && box._ed && commentText(box._ed));
  $('#vCommentPut').hidden = nb.hidden = !on;
  $('#vCommentMine').hidden = !on || !two;
  $('#vCommentPut').classList.toggle('two', two);
  nb.querySelector('span').textContent = two ? 'Add to report' : 'Add to notes';
  nb.title = two ? 'Add to the report: under a quotation of the highlight, with its page' : NOTE_TITLE;
}
// The comment into your notes, or a draft's report: a highlight's (or
// underline's) under a quotation of its words; any other's (a note, a
// drawing's) with its page.
async function commentToNotes(mine) {
  const box = $('#vComment'), ed = box._ed, note = ed ? commentText(ed).trim() : '', k = V.entry && V.entry.k, report = !mine && commentDraft();
  if (!ed || !note || $('#vCommentPut').hidden) return;
  // (Once: a second tap while the words are read does nothing.)
  $('#vCommentPut').hidden = true;
  let w = null;
  if (box._what === 'highlight' && ed.id) { try { w = await markWords(ed.id); } catch (err) { w = null; } }
  let pg = w ? w.page : '';
  if (!w) {
    const n = (ed.pageIndex != null ? ed.pageIndex : (ed.parent && ed.parent.pageIndex)) + 1;
    try { pg = n ? (await printedPage(n)).page : ''; } catch (err) { pg = n || ''; }
  }
  if (!V.entry || V.entry.k !== k) return;
  if (box._ed === ed) closeComment(false);
  // (Put down, as Add to notes for a highlight does.)
  if (V.ui) { try { V.ui.unselectAll(); } catch (err) { /* nothing picked up */ } }
  if (report && !rpShown()) {
    rpOpen();
    for (let i = 0; i < 40 && !(rpShown() && RP.eds.body); i++) await new Promise(r => setTimeout(r, 50));
    if (!V.entry || V.entry.k !== k) return;
    // (Never into your notes instead: what's asked for is the report.)
    if (!rpShown()) { toast('The report couldn\u2019t be opened. Open it, then add the comment again.', 6000); return; }
  }
  rnAddPassage(w ? w.text : '', pg, note, mine === true);
}
$('#vCommentNote').addEventListener('click', () => commentToNotes());
$('#vCommentMine').addEventListener('click', () => commentToNotes(true));
// The iPad brings its keyboard up only for a box focused by the tap itself,
// and a new comment's box comes a moment after: a stand-in, unseen, takes
// the focus at the tap, and hands it on. (Where the tap was, so the page
// isn't moved to it.)
function keysSoon(x, y) {
  if (!coarseMQ.matches) return;
  let i = $('#keysSoon');
  if (!i) {
    i = document.createElement('input');
    i.id = 'keysSoon'; i.type = 'text'; i.autocomplete = 'off';
    i.setAttribute('aria-hidden', 'true'); i.tabIndex = -1;
    i.style.cssText = 'position:fixed;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;pointer-events:none;z-index:-1';
    $('#viewer').append(i);
  }
  i.style.left = Math.round(x) + 'px';
  i.style.top = Math.round(Math.min(y, screenH() * 0.4)) + 'px';
  i.value = '';
  i.focus({ preventScroll: true });
  clearTimeout(keysSoon.t);
  keysSoon.t = setTimeout(() => { if (document.activeElement === i) i.blur(); i.remove(); }, 2500);
}
function commentEdit() {
  const box = $('#vComment'), ta = $('#vCommentText');
  box.dataset.mode = 'edit';
  commentNoteBtn();
  const cite = box.querySelector('[data-ci-cite]');
  if (cite) cite.hidden = !gs;
  if (box._ed) ta.value = commentText(box._ed);
  // (At once, for the iPad's keyboard: see keysSoon. And once it's placed.)
  const at = () => { if (box.hidden || box.dataset.mode !== 'edit') return; ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); };
  if (coarseMQ.matches) at();
  setTimeout(at, 30);
}
// The part of the window that shows, from its top to its bottom: less, with
// the iPad's keyboard up.
function seenHeight() {
  const vv = window.visualViewport;
  return vv && Math.abs(vv.scale - 1) < 0.01 ? [vv.offsetTop, vv.offsetTop + vv.height] : [0, window.innerHeight];
}
// The comment's box kept clear of the keyboard as it comes up.
function commentClear() {
  const box = $('#vComment');
  if (box.hidden || box.classList.contains('cm-low') || box.closest('.cm-col')) return;
  const [from, to] = seenHeight(), at = box.getBoundingClientRect(), top = Math.max(from + 8, Math.min(at.top, to - at.height - 8));
  if (Math.abs(top - at.top) > 1) box.style.top = (parseFloat(box.style.top) || 0) + top - at.top + 'px';
}
// (A new mark's comment taken off again: PDF.js, drawing the page after,
// puts the comment's pop-up away, then fails looking for its place, and
// leaves the page's other marks undone. That one failure passed over.)
function commentGoes(ed) {
  const was = ed.updateFakeAnnotationElement;
  if (ed._llGoes || typeof was !== 'function') return;
  ed._llGoes = true;
  ed.updateFakeAnnotationElement = function (layer) {
    try { return was.call(this, layer); } catch (err) { if (this.deleted || commentText(this)) throw err; return undefined; }
  };
}
function openComment(ed, isNew, anchor) {
  commentGoes(ed);
  const box = $('#vComment'), ta = $('#vCommentText');
  // (Another being written: kept first; the tool stays, as this one needs it.)
  if (!box.hidden && box._ed && box._ed !== ed) { const back = V.toolBack; V.toolBack = null; closeComment(true); V.toolBack = back; }
  box.hidden = false;
  // (The mark's own toolbar would sit over the box.)
  $('#viewer').classList.add('commenting');
  // (Put down while its comment's written: picked, PDF.js took keys
  // typed in the box as its own, Delete deleting the mark, Cmd-A
  // picking every mark.)
  if (V.ui) { try { V.ui.unselectAll(); } catch (err) { /* none picked */ } }
  box.dataset.new = isNew ? '1' : '';
  box._ed = ed;
  const text = commentText(ed);
  ta.value = text;
  const what = ed.div && ed.div.classList.contains('inkEditor') ? 'drawing' : ed.div && ed.div.classList.contains('freeTextEditor') ? 'text box' : isNoteEd(ed) ? 'note' : 'highlight';
  // (A comment on its own, made with the Comment tool, or on a mark: Comment
  // either way, the tool's own name.)
  box.querySelector('.v-comment-title').textContent = 'Comment';
  box.setAttribute('aria-label', 'Comment');
  // (Its mark, deletable from here too, unless it's a note that's only a
  // comment: that goes with its comment.)
  box._what = what;
  box._canRemove = !isNew && !COMMENT_MARKS.has(ed) && !isNoteEd(ed);
  commentTrash();
  // Next to the mark, kept on screen.
  const r = anchor || (ed.div && ed.div.isConnected ? ed.div.getBoundingClientRect() : { left: 80, bottom: 120, top: 100 });
  const w = Math.min(320, window.innerWidth - 24), h = 190, seen = seenHeight();
  let top = r.bottom + 8;
  if (top + h > seen[1] - 12) top = Math.max(seen[0] + 12, r.top - h - 8);
  box.style.width = w + 'px';
  box.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left)) + 'px';
  box.style.top = top + 'px';
  if (isNew || !text) commentEdit();
  else commentView(text);
  // (In the margin, or on a phone at the bottom: see commentsview.js.)
  cmTake(box, ed);
}
// A new mark left without its comment, gone again. (One made while
// reading, as a sticky on a passage, isn't removed that way: PDF.js's
// layer is off then. So, as Remove does.)
function dropMark(ed) {
  ed.remove();
  if (ed.div && ed.div.isConnected && V.ui) { try { V.ui.setSelected(ed); V.ui.delete(); } catch (err) { /* left */ } }
}
function closeComment(save) {
  const box = $('#vComment'), ed = box._ed, isNew = box.dataset.new === '1';
  box.hidden = true;
  $('#viewer').classList.remove('commenting');
  box._ed = null;
  if (!ed) return;
  const text = $('#vCommentText').value.trim();
  // (Only what was being written is saved; a comment just being read stays.)
  if (save && box.dataset.mode === 'edit') {
    ed.comment = text || null;
    if (V.ui && V.ui.addToAnnotationStorage) V.ui.addToAnnotationStorage(ed);
    V.dirty = true;
    saveUI();
    autoChanged();
    if (isNew && !text) dropMark(ed);
  } else if (isNew && !commentText(ed)) {
    dropMark(ed);
  }
  refreshAllPins();
  // (The tool you had, back, if opening a PDF's comment changed it.)
  if (V.toolBack != null) { const t = V.toolBack; V.toolBack = null; if (V.tool === 'comment' && t !== 'comment') setTool(t); }
}
// A comment being written, kept with its mark without pressing Save:
// before the paper is saved or closed, or when you leave the app (the box
// stays open as it was; close: shut, as Done does). An empty new one
// isn't kept, nor its mark removed, until the box is closed.
function commentCommit(close) {
  const box = $('#vComment'), ed = box._ed;
  if (box.hidden || !ed || box.dataset.mode !== 'edit') return;
  if (close) { closeComment(true); return; }
  const text = $('#vCommentText').value.trim();
  if (text === commentText(ed).trim() || (!text && box.dataset.new === '1')) return;
  ed.comment = text || null;
  if (V.ui && V.ui.addToAnnotationStorage) V.ui.addToAnnotationStorage(ed);
  V.dirty = true;
  if (text) box.dataset.new = '';
  refreshAllPins();
}
// Saved: shown as text (an empty one is removed, and the box closes).
$('#vCommentSave').addEventListener('click', () => {
  const box = $('#vComment'), ed = box._ed, text = $('#vCommentText').value.trim();
  if (!ed || !text) { closeComment(true); return; }
  ed.comment = text;
  if (V.ui && V.ui.addToAnnotationStorage) V.ui.addToAnnotationStorage(ed);
  V.dirty = true;
  saveUI();
  autoChanged();
  refreshAllPins();
  box.dataset.new = '';
  box._canRemove = !COMMENT_MARKS.has(ed) && !isNoteEd(ed);
  commentView(text);
});
// Cancelled: back to the comment as it was (or, if there was none, closed).
$('#vCommentCancel').addEventListener('click', () => {
  const box = $('#vComment'), ed = box._ed, text = ed ? commentText(ed) : '';
  if (box.dataset.new === '1' || !text) { closeComment(false); return; }
  $('#vCommentText').value = text;
  commentView(text);
});
$('#vCommentEdit').addEventListener('click', commentEdit);
$('#vCommentView').addEventListener('click', ev => { if (getSelection().isCollapsed && !ciCommentTap(ev.clientX, ev.clientY)) commentEdit(); });
$('#vCommentClose').addEventListener('click', () => closeComment(true));
// A comment being read closes with Escape (not the paper), or a tap
// anywhere else.
document.addEventListener('keydown', ev => {
  const box = $('#vComment');
  if (ev.key !== 'Escape' || box.hidden || box.dataset.mode !== 'view') return;
  ev.preventDefault();
  ev.stopPropagation();
  closeComment(false);
}, true);
document.addEventListener('pointerdown', ev => {
  const box = $('#vComment');
  if (box.hidden || box.dataset.mode !== 'view' || (ev.target.closest && ev.target.closest('#vComment, .note-pin, .editToolbar, .cc-card, .cm'))) return;
  closeComment(false);
}, true);
// Delete the mark itself (and its comment), as a step Undo can take back.
function deleteMark(ed) {
  const box = $('#vComment');
  box.hidden = true;
  $('#viewer').classList.remove('commenting');
  box._ed = null;
  if (!ed || !V.ui) return;
  V.ui.setSelected(ed);
  V.ui.delete();
  markDrawing();
  refreshAllPins();
}
function commentDeleteText() {
  const ed = $('#vComment')._ed;
  if (ed && COMMENT_MARKS.has(ed)) { deleteMark(ed); return; }
  $('#vCommentText').value = '';
  $('#vComment').dataset.mode = 'edit';
  closeComment(true);
}
$('#vCommentDelete').addEventListener('click', ev => {
  const box = $('#vComment'), has = !!(box._ed && commentText(box._ed));
  if (!has) { deleteMark(box._ed); return; }
  if (!box._canRemove) { commentDeleteText(); return; }
  // (Both: which, in a small menu under it.)
  if ($('#vCommentWhich')) { commentWhichClose(); return; }
  const m = document.createElement('div');
  m.id = 'vCommentWhich';
  m.className = 'menu-list v-comment-which';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<button type="button" role="menuitem" data-cw="text">Delete this comment</button><button type="button" role="menuitem" class="danger" data-cw="mark">Delete the ${esc(box._what || 'highlight')} too</button>`;
  m.addEventListener('click', e2 => { const b = e2.target.closest('[data-cw]'); if (!b) return; commentWhichClose(); if (b.dataset.cw === 'text') commentDeleteText(); else deleteMark(box._ed); });
  ev.currentTarget.closest('.v-comment-bar').after(m);
});
$('#vCommentText').addEventListener('keydown', ev => {
  // (Its keys are its own: not PDF.js's, whose Delete took the highlight
  // away and Cmd-A picked every mark, nor the reader's shortcuts.)
  ev.stopPropagation();
  if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); closeComment(true); }
  else if (ev.key === 'Escape') { ev.preventDefault(); closeComment(false); }
});

(() => {
  const sc = $('#vScroll'), preview = $('#hlPreview');
  let anchor = null, range = null, page = null, frame = 0, start = null, hit = null;
  const caret = (x, y) => {
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p && { node: p.offsetNode, offset: p.offset }; }
    const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    return r && { node: r.startContainer, offset: r.startOffset };
  };
  const rangeTo = focus => {
    const r = document.createRange();
    try {
      r.setStart(anchor.node, anchor.offset); r.setEnd(focus.node, focus.offset);
      if (r.collapsed) { r.setStart(focus.node, focus.offset); r.setEnd(anchor.node, anchor.offset); }
    } catch (err) { return null; }
    return r.collapsed ? null : r;
  };
  // A point in the page's own text (not the text layer around it, or
  // another page): a drag's ends only count there, or a range could run
  // from a word to the end of the page.
  const inText = c => !!c && !!c.node && c.node.nodeType === 3 && !!c.node.parentElement &&
    !!c.node.parentElement.closest('.textLayer') && pageOf(c.node.parentElement) === page;
  // (A drag's far end: in any page's text, so it can run on over a page
  // break.)
  const inAnyText = c => !!c && !!c.node && c.node.nodeType === 3 && !!c.node.parentElement &&
    !!c.node.parentElement.closest('.textLayer') && !!pageOf(c.node.parentElement);
  // (The pages a range runs over, first to last.)
  const pagesOf = r => {
    const at = n => pageOf(n.nodeType === 3 ? n.parentElement : n), all = [...document.querySelectorAll('#vPages .page')];
    const i = all.indexOf(at(r.startContainer)), j = all.indexOf(at(r.endContainer));
    return i < 0 ? [] : all.slice(i, Math.max(i, j) + 1);
  };
  // The word under a point (for a tap without a drag): its letters and
  // digits, not the punctuation around them; none on a space.
  const wordAt = c => {
    if (!inText(c)) return null;
    const t = c.node.data;
    let [a, b] = wordSpan(t, c.offset);
    if (a === b && c.offset > 0) [a, b] = wordSpan(t, c.offset - 1);
    if (a === b) {
      a = c.offset; b = c.offset;
      while (a > 0 && /\S/.test(t[a - 1])) a--;
      while (b < t.length && /\S/.test(t[b])) b++;
    }
    if (a === b) return null;
    const r = document.createRange();
    r.setStart(c.node, a); r.setEnd(c.node, b);
    return r;
  };
  // One bar per line, within the page the drag started on.
  const bars = (r, pg = page) => {
    const pr = pg.getBoundingClientRect();
    const boxes = textRects(r).filter(b => b.width >= 1 && b.height >= 1 && b.top >= pr.top - 2 && b.bottom <= pr.bottom + 2)
      .sort((a, b) => a.top - b.top || a.left - b.left);
    const out = [];
    for (const b of boxes) {
      const line = out.find(l => Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top) > Math.min(l.bottom - l.top, b.height) * 0.5);
      if (line) { line.left = Math.min(line.left, b.left); line.right = Math.max(line.right, b.right); line.top = Math.min(line.top, b.top); line.bottom = Math.max(line.bottom, b.bottom); }
      else out.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom });
    }
    return out;
  };
  // (Underlines take whole words, as highlights do; strike-throughs go
  // where they're drawn.)
  // (Never the spaces at either end: a Pencil's tap that slides a little
  // is a short drag, and would take in the space after the word.)
  const trimSpaces = r => {
    const o = r.cloneRange(), one = o.startContainer === o.endContainer;
    if (o.startContainer.nodeType === 3) { const t = o.startContainer.data; let i = o.startOffset; while (i < t.length && /\s/.test(t[i]) && !(one && i >= o.endOffset)) i++; o.setStart(o.startContainer, i); }
    if (o.endContainer.nodeType === 3) { const t = o.endContainer.data; let j = o.endOffset; while (j > 0 && /\s/.test(t[j - 1]) && !(one && j <= o.startOffset)) j--; o.setEnd(o.endContainer, j); }
    return o.collapsed ? r : o;
  };
  const lineRange = (tool, r) => (tool === 'underline' ? trimSpaces(snapWords(r)) : tool === 'strike' ? trimSpaces(r) : r);
  // (A passage selected while reading: each page it runs over.)
  lineSel = async (tool, r) => {
    const w = lineRange(tool, r);
    const at = n => pageOf(n.nodeType === 3 ? n.parentElement : n);
    const a = at(w.startContainer), b = at(w.endContainer);
    const pages = [...document.querySelectorAll('#vPages .page')];
    const i = pages.indexOf(a), j = pages.indexOf(b);
    if (i < 0) return;
    if (j > i) await edgesReady(pages.slice(i, j + 1));
    for (const pg of pages.slice(i, (j < i ? i : j) + 1)) {
      const list = bars(w, pg);
      if (list.length) await lineMarks(pg, list, tool);
    }
  };
  const words = r => lineRange(V.tool, r);
  const draw = () => {
    frame = 0;
    const list = range && page ? pagesOf(words(range)).flatMap(pg => bars(words(range), pg)) : [];
    while (preview.children.length < list.length) preview.appendChild(document.createElement('div'));
    Array.from(preview.children).forEach((d, i) => {
      const b = list[i];
      d.hidden = !b;
      if (b) d.style.cssText = `left:${b.left - 1}px;top:${b.top}px;width:${b.right - b.left + 2}px;height:${b.bottom - b.top}px`;
    });
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(draw); };
  const clear = () => { range = null; anchor = null; page = null; preview.className = 'hl-preview'; Array.from(preview.children).forEach(d => { d.hidden = true; }); };
  const pen = ev => !(ev.pointerType === 'touch' && V.pencil);
  const ours = ev => TEXT_TOOLS.has(V.tool) && V.tool !== 'comment' && pen(ev);
  // The comment tool: a tap puts a note there, pinned to the spot (or
  // opens the comment of a mark tapped). Comments on highlights and
  // underlines come from the comment button on the mark's own toolbar.
  let noteAt = null;
  sc.addEventListener('pointerdown', ev => {
    if (V.tool !== 'comment' || ev.button > 0 || !pen(ev)) return;
    if (ev.target.closest('.editToolbar, .note-pin, #vComment')) return;
    ev.stopPropagation();
    ev.preventDefault();
    // (A comment open: a click anywhere else only closes it; the next one
    // puts a note down, or opens a mark's.)
    if (!$('#vComment').hidden) { closeComment(true); noteAt = null; return; }
    const ed = markAt(ev.clientX, ev.clientY);
    if (ed) { openComment(ed, false); return; }
    const page = pageOf(document.elementsFromPoint(ev.clientX, ev.clientY).find(el => el.closest && el.closest('.page .canvasWrapper, .page .textLayer, .page .annotationEditorLayer')));
    noteAt = page ? { x: ev.clientX, y: ev.clientY, page } : null;
  }, true);
  sc.addEventListener('pointerup', async ev => {
    const at = noteAt;
    noteAt = null;
    if (!at || V.tool !== 'comment' || Math.hypot(ev.clientX - at.x, ev.clientY - at.y) >= 10) return;
    ev.stopPropagation();
    keysSoon(at.x, at.y);
    const ed = await noteMark(at.page, at.x, at.y);
    if (ed) { COMMENT_MARKS.add(ed); openComment(ed, true); }
  }, true);
  sc.addEventListener('pointerdown', ev => {
    if (!ours(ev) || ev.button > 0) return;
    // (Not a mark's toolbar or its colours: those are PDF.js's.)
    if (ev.target.closest('.editToolbar, .note-pin')) return;
    ev.stopPropagation();
    ev.preventDefault();
    if (!$('#vComment').hidden) closeComment(true);
    page = pageOf(document.elementsFromPoint(ev.clientX, ev.clientY).find(el => el.closest && el.closest('.page')));
    anchor = page ? caret(ev.clientX, ev.clientY) : null;
    start = { x: ev.clientX, y: ev.clientY };
    // (An underline or strike-through already there: a tap picks it up.)
    hit = readMarkAt(ev.clientX, ev.clientY);
    preview.className = 'hl-preview line ' + V.tool;
    try { sc.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
  }, true);
  sc.addEventListener('pointermove', ev => {
    if (!anchor || !ours(ev)) return;
    ev.stopPropagation();
    // (A tap's wobble isn't a drag.)
    if (!range && start && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
    const focus = caret(ev.clientX, ev.clientY);
    if (!inText(anchor) || !inAnyText(focus)) return;
    range = rangeTo(focus);
    schedule();
  }, true);
  const up = async ev => {
    if (!anchor || !ours(ev)) { if (anchor) clear(); return; }
    ev.stopPropagation();
    const tool = V.tool, pg = page, mark = hit, at = start;
    const tap = !range && at && Math.hypot(ev.clientX - at.x, ev.clientY - at.y) < 6;
    // A tap on an underline or strike-through: it's picked up, with its
    // toolbar (and the tool comes back when it's put down).
    if (tap && mark) { clear(); hit = null; pickUpMark(mark, at.x, at.y, tool, true); return; }
    let r = range;
    if (!r && tap) r = wordAt(anchor);
    // (Over a page break: each page's part, as for a passage selected.)
    const w = r && pg ? lineRange(tool, r) : null, over = w ? pagesOf(w) : [];
    clear();
    hit = null;
    if (over.length > 1) {
      await edgesReady(over);
      for (const p2 of over) { const l2 = bars(w, p2); if (l2.length) await lineMarks(p2, l2, tool); }
      return;
    }
    const list = w ? bars(w, pg) : [];
    if (!list.length) return;
    await lineMarks(pg, list, tool);
  };
  sc.addEventListener('pointerup', up, true);
  sc.addEventListener('pointercancel', () => clear(), true);
})();

/* ---- copying part of a page */
// The select tool's box, once drawn, can be moved and sized, and has a
// toolbar: put a picture of it in your notes, copy the text inside it, copy
// or share the picture (drawn fresh from the PDF at twice screen
// resolution, marks included), and select the marks in it. Round a figure,
// Fit takes it to the figure's edges; a figure tapped is boxed so at once
// (see figures.js), and Caption adds its caption.
// (drag: the box being drawn, moved or sized; fig: the figure it fits;
// near: one it's roughly round.)
const REGION = { rect: null, hits: [], picked: [], png: null, blob: null, drag: null, fig: null, near: null, cap: false, run: 0, shut: 0 };
// Sharing a file needs the device's share sheet (iPad, iPhone, Mac Safari).
const CAN_SHARE_IMAGE = (() => {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })); } catch (err) { return false; }
})();
function pagesIn(r) {
  return Array.from(document.querySelectorAll('#vPages .page[data-page-number]')).filter(p => {
    const b = p.getBoundingClientRect();
    return b.bottom > r.top && b.top < r.bottom && b.right > r.left && b.left < r.right;
  });
}
// The words in a box as they're read: a column at a time, each paragraph's
// lines joined (a word broken at a line's end too, its hyphen kept if the
// page has it so elsewhere). Short lines, as a table's or a figure's, stay
// lines. bits: {x, r, y, h, t}: left, right, middle, height, letters.
function regionLines(bits) {
  const lines = [];
  for (const b of bits.slice().sort((a, c) => a.y - c.y || a.x - c.x)) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(b.y - line.y) < Math.max(b.h, line.h) * 0.5) { line.bits.push(b); if (b.h > line.h) { line.h = b.h; line.y = b.y; } }
    else lines.push({ y: b.y, h: b.h, bits: [b] });
  }
  for (const l of lines) {
    l.bits.sort((a, b) => a.x - b.x);
    let s = '', end = null;
    for (const b of l.bits) {
      if (end != null && b.x - end > b.h * 0.2 && !/\s$/.test(s) && !/^\s/.test(b.t)) s += ' ';
      s += b.t;
      end = b.r;
    }
    l.x = l.bits[0].x; l.r = Math.max(...l.bits.map(b => b.r));
    l.t = s.replace(/\s+/g, ' ').trim();
  }
  return lines.filter(l => l.t);
}
const medianOf = list => list.slice().sort((a, b) => a - b)[list.length >> 1];
const readsOn = lines => lines.length >= 3 && medianOf(lines.map(l => l.t.length)) >= 18;
// The white between two columns of running text: where, or null.
function regionGutter(bits) {
  if (bits.length < 6) return null;
  const x0 = Math.min(...bits.map(b => b.x)), x1 = Math.max(...bits.map(b => b.r)), n = 200, step = (x1 - x0) / n, h = medianOf(bits.map(b => b.h));
  if (!(step > 0)) return null;
  const over = new Array(n).fill(0), few = bits.length * 0.06;
  for (const b of bits) for (let i = Math.max(0, Math.ceil((b.x - x0) / step)); i < Math.min(n, Math.floor((b.r - x0) / step)); i++) over[i]++;
  let best = null;
  for (let i = 0; i < n; i++) {
    if (over[i] > few) continue;
    let j = i;
    while (j < n && over[j] <= few) j++;
    if (i > 0 && j < n && (j - i) * step > h * 0.8 && (!best || j - i > best.w)) {
      const x = x0 + (i + j) / 2 * step;
      if (readsOn(regionLines(bits.filter(b => b.r <= x))) && readsOn(regionLines(bits.filter(b => b.x >= x)))) best = { x, w: j - i };
    }
    i = j;
  }
  return best && best.x;
}
function regionWords(bits, pageText) {
  if (!bits.length) return '';
  const x = regionGutter(bits);
  if (x != null) {
    // (A line across both columns, as a title: what's above it is read
    // first, then it, then what's below.)
    const across = bits.filter(b => b.x < x - b.h * 0.5 && b.r > x + b.h * 0.5), wide = b => across.some(a => Math.abs(a.y - b.y) < a.h * 0.5);
    const bands = [];
    for (const b of bits.slice().sort((a, c) => a.y - c.y)) {
      const w = wide(b), last = bands[bands.length - 1];
      if (last && last.w === w) last.bits.push(b); else bands.push({ w, bits: [b] });
    }
    return bands.flatMap(b => (b.w ? [regionPara(regionLines(b.bits), pageText)] : [b.bits.filter(c => c.r <= x || c.x + c.r < 2 * x), b.bits.filter(c => !(c.r <= x || c.x + c.r < 2 * x))].map(s => regionWords(s, pageText)))).filter(Boolean).join('\n\n');
  }
  return regionPara(regionLines(bits), pageText);
}
function regionPara(lines, pageText) {
  const plain = s => s.replace(/\u00ad(?=.)/g, '').replace(/[\ufb00-\ufb06]/g, c => LIGATURES[c]);
  if (lines.length < 2 || medianOf(lines.map(l => l.t.length)) < 18) return lines.map(l => plain(l.t).replace(/\u00ad$/, '-')).join('\n');
  const pitch = medianOf(lines.slice(1).map((l, i) => l.y - lines[i].y)), left = medianOf(lines.map(l => l.x)), right = medianOf(lines.map(l => l.r)), page = norm(pageText);
  let out = plain(lines[0].t);
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i], was = lines[i - 1], t = plain(l.t), into = q => q.x > left + q.h * 0.8;
    const fresh = l.y - was.y > pitch * 1.45 || Math.abs(l.h - was.h) > Math.max(l.h, was.h) * 0.18 || (into(l) && !into(was))
      || (was.r < right - (right - left) * 0.18 && /[.!?:)\]"\u201d\u2019\d]$/.test(was.t));
    if (fresh) { out += '\n\n' + t; continue; }
    const m = /(\p{L}+)[-\u2010\u00ad]$/u.exec(out), on = /^\p{Ll}\p{L}*/u.exec(t);
    if (m && on) out = (page.includes(norm(m[1] + '-' + on[0])) ? out.slice(0, -1) + '-' : out.slice(0, -1)) + t;
    else out += (/[\u2013\u2014-]$/.test(out) ? '' : ' ') + t;
  }
  return out;
}
function regionText(r) {
  const out = [];
  const rng = document.createRange();
  for (const page of pagesIn(r)) {
    const bits = [];
    for (const span of page.querySelectorAll('.textLayer span')) {
      const sr = span.getBoundingClientRect();
      if (sr.right < r.left || sr.left > r.right || sr.bottom < r.top || sr.top > r.bottom || !sr.width) continue;
      const node = span.firstChild;
      if (!node || node.nodeType !== 3 || !node.data.trim()) continue;
      if (sr.left >= r.left && sr.right <= r.right && sr.top >= r.top && sr.bottom <= r.bottom) {
        bits.push({ x: sr.left, r: sr.right, y: sr.top + sr.height / 2, h: sr.height, t: node.data });
        continue;
      }
      for (let i = 0; i < node.length; i++) {
        rng.setStart(node, i); rng.setEnd(node, i + 1);
        const b = rng.getBoundingClientRect();
        const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
        if (b.width && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) bits.push({ x: b.left, r: b.right, y: cy, h: b.height, t: node.data[i] });
      }
    }
    const text = regionWords(bits, (page.querySelector('.textLayer') || {}).innerText || '');
    if (text) out.push(text);
  }
  return out.join('\n\n');
}
// A PNG of the region, drawn from the PDF (not copied off the screen).
async function regionImage(r) {
  const parts = [];
  for (const page of pagesIn(r)) {
    const pv = V.viewer.getPageView(+page.dataset.pageNumber - 1);
    if (!pv) continue;
    // (A page not drawn yet has no canvas: measured inside its border.)
    const pdfPage = pv.pdfPage || await V.doc.getPage(+page.dataset.pageNumber);
    const cw = page.querySelector('.canvasWrapper');
    let pb = cw && cw.getBoundingClientRect();
    if (!pb || !pb.width) {
      const b = page.getBoundingClientRect(), cs = getComputedStyle(page);
      pb = { left: b.left + parseFloat(cs.borderLeftWidth), top: b.top + parseFloat(cs.borderTopWidth), right: b.right - parseFloat(cs.borderRightWidth), bottom: b.bottom - parseFloat(cs.borderBottomWidth) };
    }
    const c = { left: Math.max(r.left, pb.left), top: Math.max(r.top, pb.top), right: Math.min(r.right, pb.right), bottom: Math.min(r.bottom, pb.bottom) };
    if (c.right - c.left < 2 || c.bottom - c.top < 2) continue;
    const w = c.right - c.left, h = c.bottom - c.top;
    const k = Math.min(2 * Math.max(1, window.devicePixelRatio || 1) / 1, Math.sqrt(16e6 / (w * h)));
    const vp = pdfPage.getViewport({ scale: pv.viewport.scale * k, rotation: pv.viewport.rotation });
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    await pdfPage.render({
      canvasContext: cv.getContext('2d'), viewport: vp,
      transform: [1, 0, 0, 1, -(c.left - pb.left) * k, -(c.top - pb.top) * k],
      annotationMode: V.lib.AnnotationMode.ENABLE_STORAGE,
    }).promise;
    parts.push(cv);
  }
  if (!parts.length) throw new Error('Nothing to copy there.');
  let out = parts[0];
  if (parts.length > 1) {
    out = document.createElement('canvas');
    out.width = Math.max(...parts.map(p => p.width));
    out.height = parts.reduce((n, p) => n + p.height, 0);
    const g = out.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
    let y = 0;
    for (const p of parts) { g.drawImage(p, 0, y); y += p.height; }
  }
  return new Promise((resolve, reject) => out.toBlob(b => (b ? resolve(b) : reject(new Error('The picture couldn\u2019t be made.'))), 'image/png'));
}
// The marks in a box: at least half of each. (Underlines and strike-throughs
// saved in the PDF aren't marks PDF.js can edit: those are {id, page}, and
// get Linden's in their place when they're picked up, as with a tap.)
function regionHits(r) {
  const hits = [];
  const inBox = b => {
    const w = Math.min(b.right, r.right) - Math.max(b.left, r.left), h = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top);
    return w >= 0 && h >= 0 && Math.max(1, w) * Math.max(1, h) >= 0.5 * Math.max(1, b.width) * Math.max(1, b.height);
  };
  for (const page of V.ui ? pagesIn(r) : []) {
    for (const ed of V.ui.getEditors(+page.dataset.pageNumber - 1)) {
      if (!ed.div || ed.deleted || !ed.div.isConnected) continue;
      const b = ed.div.getBoundingClientRect();
      if ((b.width || b.height) && inBox(b)) hits.push({ ed });
    }
    page.querySelectorAll('.annotationLayer section.underlineAnnotation, .annotationLayer section.strikeoutAnnotation').forEach(sec => {
      const id = sec.dataset.annotationId;
      if (!id || TAKEN.has(id) || V.ui.isDeletedAnnotationElement?.(id)) return;
      const b = sec.getBoundingClientRect();
      if (b.width && inBox(b)) hits.push({ id, page });
    });
  }
  return hits;
}
// A page's figures, on the screen: {f, page, box, cap}, each a rect.
async function figuresOn(page) {
  const list = await pageFigures(+page.dataset.pageNumber), cw = page.querySelector('.canvasWrapper');
  const o = cw && cw.isConnected && cw.getBoundingClientRect();
  if (!o || !o.width) return [];
  const at = b => b && { left: o.left + b[0] * o.width, top: o.top + b[1] * o.height, right: o.left + b[2] * o.width, bottom: o.top + b[3] * o.height };
  return list.map(f => ({ f, page, box: at(f.box), cap: at(f.cap) }));
}
const rectArea = b => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
const rectBoth = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
async function figureAt(x, y) {
  const page = pagesIn({ left: x, right: x, top: y, bottom: y })[0];
  if (!page) return null;
  return (await figuresOn(page)).filter(g => x >= g.box.left && x <= g.box.right && y >= g.box.top && y <= g.box.bottom).sort((a, b) => rectArea(a.box) - rectArea(b.box))[0] || null;
}
// The figure a box is roughly round: most of it in the box, and a good part
// of the box it. (None if it's fitted already.)
async function figureIn(r) {
  for (const page of pagesIn(r)) {
    for (const g of await figuresOn(page)) {
      const both = rectArea(rectBoth(g.box, r));
      if (both < rectArea(g.box) * 0.7 || both < rectArea(r) * 0.35) continue;
      const f = figureRect(g, false), c = figureRect(g, true), same = q => ['left', 'top', 'right', 'bottom'].every(k => Math.abs(q[k] - r[k]) < 5);
      return same(f) || same(c) ? null : g;
    }
  }
  return null;
}
function figureRect(g, cap) {
  const b = g.box, c = cap && g.cap, m = 5;
  return { left: Math.min(b.left, c ? c.left : b.left) - m, top: Math.min(b.top, c ? c.top : b.top) - m, right: Math.max(b.right, c ? c.right : b.right) + m, bottom: Math.max(b.bottom, c ? c.bottom : b.bottom) + m };
}
// The box taken to a figure (with its caption, or not).
async function fitRegion(g, cap) {
  const run = ++REGION.run, now = (await figuresOn(g.page)).find(x => x.f === g.f);
  if (!now || run !== REGION.run || V.tool !== 'select') return;
  $('#vMarquee').classList.add('glide');
  REGION.cap = !!cap;
  showRegionMenu(figureRect(now, cap), now);
}
function showRegionMenu(r, fig) {
  const hits = regionHits(r), run = ++REGION.run, bar = $('#vRegion');
  Object.assign(REGION, { rect: r, hits, fig: fig || null, near: null });
  if (!fig) REGION.cap = false;
  $('#vMarquee').hidden = false;
  $('#vMarquee').classList.add('ready');
  const marks = hits.length + ' mark' + (hits.length === 1 ? '' : 's');
  $('#vRegionMarks').hidden = !hits.length;
  $('#vRegionMarks span').textContent = marks;
  $('#vRegionMarks').setAttribute('aria-label', 'Select ' + marks);
  $('#vRegionShare').hidden = !CAN_SHARE_IMAGE;
  $('#vRegionNote').hidden = !(gs && V.entry && notesEntry() && V.docOf);
  $('#vRegionFit').hidden = true;
  $('#vRegionCap').hidden = !(fig && fig.cap);
  $('#vRegionCap').setAttribute('aria-pressed', String(REGION.cap));
  // The picture is drawn straight away, so it's ready when Copy image or
  // Share image is tapped (the share sheet opens only at once on a tap).
  const png = regionImage(r);
  REGION.png = png; REGION.blob = null;
  png.then(b => { if (REGION.png === png) REGION.blob = b; }, () => {});
  bar.hidden = false;
  REGION.at = { x: $('#vScroll').scrollLeft, y: $('#vScroll').scrollTop };
  placeRegion();
  if (!fig) figureIn(r).then(g => {
    if (!g || run !== REGION.run || !REGION.rect || REGION.drag) return;
    REGION.near = g;
    $('#vRegionFit').hidden = false;
    placeRegion();
  }, () => {});
}
// The box where it is on the page (not drawn over the bars), its toolbar
// under it, or over it, or in it if it's taller than the screen; both out
// of sight while it's scrolled out of view.
function placeRegion() {
  const r = REGION.rect, m = $('#vRegion'), box = $('#vMarquee'), sc = $('#vScroll').getBoundingClientRect(), bars = Math.max(sc.top, $('.v-top').getBoundingClientRect().bottom);
  const w = r.right - r.left, h = r.bottom - r.top;
  box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${w}px;height:${h}px`;
  box.classList.toggle('small', w < 70 || h < 60);
  if (r.top < bars + 14 || r.left < sc.left + 14 || r.right > sc.right - 14) box.style.clipPath = `inset(${Math.max(-14, bars - r.top)}px ${Math.max(-14, r.right - sc.right)}px -14px ${Math.max(-14, sc.left - r.left)}px)`;
  if (m.hidden) return;
  m.style.visibility = r.bottom > bars && r.top < sc.bottom ? '' : 'hidden';
  const mw = m.offsetWidth, mh = m.offsetHeight, pal = $('#vPalette');
  // (Clear of the markup toolbar at the bottom.)
  const low = !pal.hidden && paletteDock() === 'bottom' && pal.getBoundingClientRect().top, foot = Math.min(sc.bottom, window.innerHeight, low || Infinity) - 8;
  let top = r.bottom + 14;
  if (top + mh > foot) top = r.top - mh - 14;
  if (top < bars + 6) top = Math.max(bars + 6, Math.min(foot, r.bottom - 8) - mh);
  m.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, (Math.max(r.left, sc.left) + Math.min(r.right, sc.right) - mw) / 2)) + 'px';
  m.style.top = top + 'px';
}
// Scrolled: the box goes with the page. (It stayed where it was on the
// screen, and Copy text and Add to notes took what had come under it.)
$('#vScroll').addEventListener('scroll', () => {
  const r = REGION.rect, at = REGION.at, sc = $('#vScroll');
  $('#vMarquee').classList.remove('glide');
  if (REGION.drag) { REGION.drag.draw(); return; }
  if (!r || !at) return;
  const dx = at.x - sc.scrollLeft, dy = at.y - sc.scrollTop;
  if (!dx && !dy) return;
  REGION.rect = { left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy };
  REGION.at = { x: sc.scrollLeft, y: sc.scrollTop };
  placeRegion();
}, { passive: true });
window.addEventListener('resize', () => { if (REGION.rect) hideRegionMenu(); });
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape' || (!REGION.rect && !REGION.drag)) return;
  ev.preventDefault(); ev.stopPropagation();
  hideRegionMenu();
}, true);
function hideRegionMenu() {
  $('#vRegion').hidden = true;
  $('#vMarquee').hidden = true;
  $('#vMarquee').classList.remove('ready', 'glide');
  $('#viewer').removeAttribute('data-grip');
  REGION.run++;
  Object.assign(REGION, { rect: null, hits: [], png: null, blob: null, drag: null, fig: null, near: null, cap: false });
}
$('#vRegionFit').addEventListener('click', () => { const g = REGION.near, r = REGION.rect; if (g) fitRegion(g, !!(g.cap && r && rectArea(rectBoth(g.cap, r)) > rectArea(g.cap) * 0.6)); });
$('#vRegionCap').addEventListener('click', () => { if (REGION.fig) fitRegion(REGION.fig, !REGION.cap); });
// Add to notes: a picture of the box in your notes, with its page (on
// the page it's mostly on), kept as its place, as a drawing's is.
$('#vRegionNote').addEventListener('click', async () => {
  const r = REGION.rect;
  hideRegionMenu();
  if (!r || !V.docOf) return;
  let page = null, most = 0;
  for (const p of pagesIn(r)) {
    const b = p.getBoundingClientRect(), a = Math.max(0, Math.min(b.right, r.right) - Math.max(b.left, r.left)) * Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top));
    if (a > most) { most = a; page = p; }
  }
  const n = page && +page.dataset.pageNumber, pv = n && V.viewer.getPageView(n - 1), cw = page && page.querySelector('.canvasWrapper');
  if (!pv || !cw) { toast('Couldn\u2019t find that part of the page.', 3000); return; }
  const c = cw.getBoundingClientRect();
  const x0 = Math.max(r.left, c.left), y0 = Math.max(r.top, c.top), x1 = Math.min(r.right, c.right), y1 = Math.min(r.bottom, c.bottom);
  const [a, b] = pv.viewport.convertToPdfPoint(x0 - c.left, y0 - c.top), [d, e] = pv.viewport.convertToPdfPoint(x1 - c.left, y1 - c.top);
  const rect = [Math.min(a, d), Math.min(b, e), Math.max(a, d), Math.max(b, e)].map(v => v.toFixed(1)).join(',');
  const pp = await printedPage(n).catch(() => null), at = ' (p. ' + String((pp && pp.page) || n) + ')';
  rnAddFigure('![Clipping' + at + '](linden:file=' + V.docOf + ';page=' + n + ';rect=' + rect + ';pad=0)', at);
});
$('#vRegionText').addEventListener('click', () => {
  const text = REGION.rect ? regionText(REGION.rect) : '';
  hideRegionMenu();
  if (!text) { toast('There\u2019s no text there. Try Copy image.', 3000); return; }
  copy(text, 'Copied the text (' + text.length.toLocaleString() + ' characters)');
});
$('#vRegionImage').addEventListener('click', () => {
  const png = REGION.png;
  hideRegionMenu();
  if (!png) return;
  const share = () => png.then(async b => openIn(new Uint8Array(await b.arrayBuffer()), 'Selection.png', 'image/png', 'Downloading Selection.png'))
    .catch(err => toast('Couldn\u2019t make the picture: ' + errText(err), 5000));
  // The copy starts during the tap (Safari requires that); the picture
  // follows as it's drawn.
  try {
    navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      .then(() => toast('Copied a picture of the selection', 2200), share);
  } catch (err) { share(); }
});
// Share image: to Messages, Mail, Photos, AirDrop and so on.
function shareRegionImage(blob) {
  const file = new File([blob], ((V.entry && V.entry.f.title) || 'Selection').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60).trim() + '.png', { type: 'image/png' });
  navigator.share({ files: [file] }).catch(err => {
    if (err && err.name === 'AbortError') return;
    // Drawn too slowly for the tap to count: offer it again, now ready.
    if (err && err.name === 'NotAllowedError') {
      vStatus('The picture is ready to share.', false, [['Share', () => { vStatus(''); shareRegionImage(blob); }], ['Cancel', () => vStatus('')]]);
      return;
    }
    toast('Couldn\u2019t share the picture: ' + errText(err), 5000);
  });
}
$('#vRegionShare').addEventListener('click', () => {
  const png = REGION.png, blob = REGION.blob;
  hideRegionMenu();
  if (blob) { shareRegionImage(blob); return; }
  if (png) png.then(shareRegionImage, err => toast('Couldn\u2019t make the picture: ' + errText(err), 5000));
});
$('#vRegionMarks').addEventListener('click', async () => {
  const found = REGION.hits, lines = found.filter(h => h.id);
  hideRegionMenu();
  const hits = [], tok = V.token;
  for (const h of found) { const ed = h.ed || await takeOverLine(h, true); if (ed) hits.push(ed); }
  if (lines.length) await redrawPages(lines.map(h => +h.page.dataset.pageNumber));
  if (!hits.length || tok !== V.token || V.tool !== 'select') return;
  V.ui.unselectAll();
  hits.forEach((ed, i) => { if (i === 0) V.ui.setSelected(ed); else if (!isPicked(ed)) V.ui.toggleSelected(ed); });
  REGION.picked = hits;
  paletteState();
  // (Drawings picked up together show their boxes.)
  hits.forEach(ed => { if (isInk(ed)) { ed.div.classList.add('ll-boxed'); inkFrameShow(ed.div); } });
});
// Where a press falls on the box: a corner or side ('nw', 'e'), 'move'
// inside it, or null. (Sides only on one big enough to tell them apart.)
function regionGrip(ev) {
  const r = REGION.rect;
  if (!r || V.tool !== 'select' || (ev.pointerType === 'touch' && V.pencil) || !ev.target.closest || !ev.target.closest('#vScroll')) return null;
  const x = ev.clientX, y = ev.clientY, w = r.right - r.left, h = r.bottom - r.top, out = ev.pointerType === 'touch' ? 22 : 11;
  const inX = Math.min(out, w / 4), inY = Math.min(out, h / 4);
  if (x < r.left - out || x > r.right + out || y < r.top - out || y > r.bottom + out) return null;
  const k = (y < r.top + inY ? 'n' : y > r.bottom - inY ? 's' : '') + (x < r.left + inX ? 'w' : x > r.right - inX ? 'e' : '');
  return k || 'move';
}
document.addEventListener('pointerdown', ev => {
  if ($('#vRegion').hidden || ev.target.closest('#vRegion') || (ev.button <= 0 && regionGrip(ev))) return;
  // (With the Pencil, a finger on the page scrolls it, and the box stays:
  // only a tap puts it away.)
  if (ev.pointerType === 'touch' && V.pencil && ev.target.closest('#vScroll')) {
    const x = ev.clientX, y = ev.clientY, id = ev.pointerId;
    const done = e => {
      if (e.pointerId !== id) return;
      ['pointerup', 'pointercancel'].forEach(n => document.removeEventListener(n, done, true));
      if (e.type === 'pointerup' && Math.hypot(e.clientX - x, e.clientY - y) < 6) hideRegionMenu();
    };
    ['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, done, true));
    return;
  }
  REGION.shut = ev.timeStamp;
  hideRegionMenu();
}, true);

// Not words, in the text layer: the layer itself, its end, and the
// pictures PDF.js puts in it (a figure, a boxed panel's image). PDF.js
// starts a freehand highlight from a press on any of these, in its
// highlighting mode: a stray mark, with the text highlighter.
function blankOfText(t) {
  if (!t || !t.closest || !t.closest('.textLayer')) return false;
  const c = t.classList;
  return c.contains('textLayer') || c.contains('endOfContent') || c.contains('textLayerImages') || c.contains('textLayerImagePlaceholder') || t.getAttribute('role') === 'img' || !!t.closest('.textLayerImages');
}

/* ---- the select tool */
// Tap a mark to pick it up (then drag to move it; pen strokes and text
// boxes can be resized). Or drag a box on empty page, or tap a figure to
// box it: then copy the text or a picture of what's inside, or select the
// marks in it to delete, recolour, comment on or move them together. The
// box's corners, sides and middle can be dragged; held near the top or
// bottom of the screen, the page scrolls under it.
// PDF.js, with its highlighting on (as it is while a mark you tapped is
// picked up, for a moment after a tool is put down, and with the
// highlighter highlighting text), takes a drag on the page off the words
// for a new freehand highlight: only the freehand highlighter, chosen,
// and used with the Pencil (or a finger, if it's the finger's tool),
// draws one. Otherwise the press goes no further than Linden's own
// handling (selecting text, scrolling, picking up a mark); presses on a
// mark or its toolbar still reach it, and with the text highlighter, on
// the words.
// Reading (no tool chosen, nothing picked up): a touch on the page first
// makes sure PDF.js has no tool on, which ends a drawing it was still
// keeping under way (iPadOS can leave one, missing a finger's lift; every
// drag then drew a freehand highlight).
$('#vScroll').addEventListener('pointerdown', ev => {
  if (!V.viewer || !V.lib || V.tool !== 'read' || V.selected) return;
  const T = V.lib.AnnotationEditorType, m = V.viewer.annotationEditorMode;
  if (m === T.NONE || m === T.DISABLE) return;
  try { V.viewer.annotationEditorMode = { mode: T.NONE }; } catch (err) { /* not ready: left */ }
}, true);
$('#vScroll').addEventListener('pointerdown', ev => {
  if (!V.viewer || !V.lib) return;
  // (PDF.js's own drawing layer can still be a moment behind its viewer.)
  const H = V.lib.AnnotationEditorType.HIGHLIGHT;
  if (V.viewer.annotationEditorMode !== H && !(V.ui && V.ui.getMode && V.ui.getMode() === H)) return;
  const free = V.tool === 'highlight' && MARK.hlMode === 'free' && !(ev.pointerType === 'touch' && V.pencil);
  if (free) return;
  const t = ev.target;
  if (!t.closest || !t.closest('#vPages') || t.closest('.annotationEditorLayer > [id], .editToolbar, .note-pin')) return;
  if (V.tool === 'highlight' && t.closest('.textLayer span') && !blankOfText(t)) return;
  ev.stopPropagation();
}, true);
(() => {
  const sc = $('#vScroll'), box = $('#vMarquee');
  const ours = ev => V.tool === 'select' && !(ev.pointerType === 'touch' && V.pencil) && V.ui;
  const CURSOR = { n: 'ns', s: 'ns', e: 'ew', w: 'ew', nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', move: 'move' };
  // The box as it's dragged: from where it was and how far the pointer has
  // gone, over the page (so scrolling counts).
  function draw() {
    const d = REGION.drag;
    if (!d) return;
    const dx = d.x + sc.scrollLeft - d.x0, dy = d.y + sc.scrollTop - d.y0;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) { d.moved = true; $('#vRegion').hidden = true; box.classList.remove('glide'); box.classList.toggle('ready', d.how !== 'new'); }
    const w = d.was;
    let r;
    if (d.how === 'new') r = { left: Math.min(d.x0, d.x0 + dx), top: Math.min(d.y0, d.y0 + dy), right: Math.max(d.x0, d.x0 + dx), bottom: Math.max(d.y0, d.y0 + dy) };
    else if (d.how === 'move') r = { left: w.left + dx, top: w.top + dy, right: w.right + dx, bottom: w.bottom + dy };
    else {
      r = Object.assign({}, w);
      if (/w/.test(d.how)) r.left = Math.min(w.right - 16, w.left + dx);
      if (/e/.test(d.how)) r.right = Math.max(w.left + 16, w.right + dx);
      if (/n/.test(d.how)) r.top = Math.min(w.bottom - 16, w.top + dy);
      if (/s/.test(d.how)) r.bottom = Math.max(w.top + 16, w.bottom + dy);
    }
    REGION.rect = { left: r.left - sc.scrollLeft, right: r.right - sc.scrollLeft, top: r.top - sc.scrollTop, bottom: r.bottom - sc.scrollTop };
    REGION.at = { x: sc.scrollLeft, y: sc.scrollTop };
    box.hidden = false;
    placeRegion();
    if (!d.frame) d.frame = requestAnimationFrame(() => edge(d));
  }
  // Held near the top or bottom: the page scrolls, faster nearer the edge.
  // (Not till it's been away from there, or is going that way.)
  function edge(d) {
    d.frame = 0;
    if (REGION.drag !== d) return;
    const s = sc.getBoundingClientRect(), top = Math.max(s.top, $('.v-top').getBoundingClientRect().bottom) + 44, foot = Math.min(s.bottom, window.innerHeight) - 44;
    const by = d.y < top && d.y < d.y1 - 8 ? -(top - d.y) : d.y > foot && d.y > d.y1 + 8 ? d.y - foot : 0;
    if (!by) return;
    const was = sc.scrollTop;
    sc.scrollTop = was + Math.sign(by) * Math.min(16, 2 + Math.abs(by) / 4);
    if (sc.scrollTop !== was) draw();
    if (!d.frame) d.frame = requestAnimationFrame(() => edge(d));
  }
  sc.addEventListener('pointerdown', ev => {
    if (!ours(ev) || ev.button > 0) return;
    const grip = regionGrip(ev);
    if (!grip) {
      if (ev.target.closest('.annotationEditorLayer > [id], .editToolbar, .note-pin')) return;
      ev.stopPropagation();
      ev.preventDefault();
      const ed = markAt(ev.clientX, ev.clientY);
      if (ed) { V.ui.setSelected(ed); return; }
      if (V.fromRead) { const t = V.fromRead === true ? 'read' : V.fromRead; V.ui.unselectAll(); setTool(t); return; }
    } else { ev.stopPropagation(); ev.preventDefault(); }
    if (REGION.drag) return;
    const x = ev.clientX, y = ev.clientY, w = grip && REGION.rect;
    REGION.drag = { id: ev.pointerId, how: grip || 'new', x, y, x0: x + sc.scrollLeft, y0: y + sc.scrollTop, y1: y, draw, moved: false, frame: 0,
      // (A tap that put a box away, or marks down, does just that.)
      only: REGION.shut === ev.timeStamp || !!V.selected,
      was: w && { left: w.left + sc.scrollLeft, right: w.right + sc.scrollLeft, top: w.top + sc.scrollTop, bottom: w.bottom + sc.scrollTop }, cap: REGION.cap, fig: REGION.fig };
    // The page's figures, found meanwhile.
    if (!grip) pagesIn({ left: x, right: x, top: y, bottom: y }).forEach(p => pageFigures(+p.dataset.pageNumber));
    try { sc.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
  }, true);
  sc.addEventListener('pointermove', ev => {
    const d = REGION.drag;
    if (!d) {
      if (ev.pointerType !== 'mouse') return;
      const g = REGION.rect && !ev.buttons ? regionGrip(ev) : null;
      if (g) $('#viewer').dataset.grip = CURSOR[g]; else if ($('#viewer').dataset.grip) $('#viewer').removeAttribute('data-grip');
      return;
    }
    if (ev.pointerId !== d.id) return;
    ev.stopPropagation();
    d.x = ev.clientX; d.y = ev.clientY;
    draw();
  }, true);
  const end = async ev => {
    const d = REGION.drag;
    if (!d || ev.pointerId !== d.id) return;
    ev.stopPropagation();
    d.x = ev.clientX; d.y = ev.clientY;
    draw();
    REGION.drag = null;
    cancelAnimationFrame(d.frame);
    if (d.moved) { V.ui.unselectAll(); showRegionMenu(REGION.rect); return; }
    // A tap: in the box, nothing; on the page, a figure there is boxed.
    if (d.how !== 'new') return;
    V.ui.unselectAll();
    if (d.only) return;
    const run = ++REGION.run, g = await figureAt(d.x, d.y).catch(() => null);
    if (!g || run !== REGION.run || V.tool !== 'select' || REGION.drag) return;
    // (It opens out from the tap.)
    box.style.cssText = `left:${d.x - 10}px;top:${d.y - 10}px;width:20px;height:20px`;
    box.hidden = false;
    void box.offsetWidth;
    fitRegion(g, false);
  };
  sc.addEventListener('pointerup', end, true);
  sc.addEventListener('pointercancel', ev => {
    const d = REGION.drag;
    if (!d || ev.pointerId !== d.id) return;
    cancelAnimationFrame(d.frame);
    if (d.how === 'new') { hideRegionMenu(); return; }
    REGION.drag = null;
    if (d.moved) showRegionMenu({ left: d.was.left - sc.scrollLeft, right: d.was.right - sc.scrollLeft, top: d.was.top - sc.scrollTop, bottom: d.was.bottom - sc.scrollTop });
  }, true);
})();

/* ---- icons on the selected mark's toolbar */
// PDF.js draws the comment and delete icons as CSS masks, which Safari on
// the iPad leaves blank there; so the buttons get real icons instead.
const EDIT_ICONS = {
  comment: ['Comment', '<path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z"/><path d="M8 9h8M8 12h5"/>'],
  deleteButton: ['Delete', '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>'],
};
// A mark's colours, on its toolbar as on the Quote bar: three (and the
// mark's own, if it's another), a tap on one to change it. Highlights
// get the highlighter's colours; drawings, underlines, strike-throughs and
// text boxes the pen's. (PDF.js's own: a list that opens, for highlights;
// the system colour well for the others, which on the iPad opens a full
// colour picker over the page, or nothing.)
// The three shown are the ones you used last (the pen's for drawings,
// lines and text boxes; the highlighter's for highlights), most recent
// first, then the first of the rest; the others (and your own colour) are
// behind ... .
const RECENT_KEY = { pen: 'recentPen', hl: 'recentHl' };
function recentColours(kind) {
  const all = kind === 'hl' ? HL_COLORS : PEN_COLORS, seen = new Set(), out = [];
  const add = c => { const e = all.find(([, x]) => x.toLowerCase() === String(c).toLowerCase()); if (e && !seen.has(e)) { seen.add(e); out.push(e); } };
  store.get(RECENT_KEY[kind], []).forEach(add);
  all.forEach(([, c]) => add(c));
  return out;
}
function useColour(kind, c) {
  if (!RECENT_KEY[kind] || !c) return;
  c = String(c).toLowerCase();
  const was = store.get(RECENT_KEY[kind], []).filter(x => x !== c);
  store.set(RECENT_KEY[kind], [c, ...was].slice(0, 5));
}
// (Two colours the same but for rounding: PDF.js can give a colour back a
// shade off.)
// (Safari 26 gives a colour input's value as "color(srgb 0.85 0.18 0.13)".)
const hexOf = c => {
  const m = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/.exec(String(c || ''));
  return m ? '#' + m.slice(1).map(x => Math.round(Math.max(0, Math.min(1, +x)) * 255).toString(16).padStart(2, '0')).join('') : String(c || '').toLowerCase().slice(0, 7);
};
const nearHex = (a, b) => {
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return false;
  const x = hexRgb(a), y = hexRgb(b);
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) < 12;
};
const swOf = kind => recentColours(kind).slice(0, 3);
// (Pointed at, a colour's name beside them; its own again after.)
// (A label under the colour, over the page: the bar keeps its width.)
function hlSwTip(sw) {
  let tip = $('#hlSwTip');
  const base = sw && hlBaseOfHex(sw.dataset.color);
  if (!base) { if (tip) tip.hidden = true; return; }
  if (!tip) { tip = document.createElement('div'); tip.id = 'hlSwTip'; tip.className = 'hl-sw-tip'; tip.setAttribute('aria-hidden', 'true'); document.body.append(tip); }
  tip.textContent = hlShown(base);
  tip.hidden = false;
  const r = sw.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px';
  tip.style.top = (r.bottom + 6 + h > innerHeight - 6 ? r.top - 6 - h : r.bottom + 6) + 'px';
}
function hlNameHover(g, hex, sw) {
  hlSwTip(hex ? sw : null);
}
// (Never left behind: gone with a press anywhere, or the paper scrolled.)
document.addEventListener('pointerdown', () => hlSwTip(null), true);
document.addEventListener('keydown', () => { if ($('#hlSwTip') && !$('#hlSwTip').hidden) hlSwTip(null); }, true);
document.addEventListener('scroll', () => { if ($('#hlSwTip') && !$('#hlSwTip').hidden) hlSwTip(null); }, true);
// A mark's toolbar shows the one colour it has, as a button: pressed, all of
// them in the toolbar's place (and a drawing's thicknesses, or a text box's
// sizes), and back once one's chosen; or held, slid to one and let go, as on
// the markup toolbar. Style, or Colour where that's all it changes (or the
// name you gave a highlight's colour).
function colourList(tb) {
  if (tb.querySelector('.ll-sws')) return;
  const pickers = [...tb.querySelectorAll('input.basicColorPicker, .colorPicker')];
  const div = tb.closest('.annotationEditorLayer > [id]'), ed = div && V.ui && V.ui.getEditor(div.id);
  if (!pickers.length || !ed) return;
  const text = div.classList.contains('freeTextEditor'), ink = isInk(ed), line = lineKindOfEd(ed), hl = div.classList.contains('highlightEditor') && !line;
  const first = pickers[0], now = hexOf(first.matches('input') ? first.value : ed.color);
  const kind = hl ? 'hl' : 'pen', list = (hl ? HL_COLORS : PEN_COLORS).slice(), P = V.lib.AnnotationEditorParamsType;
  // (Its own colour, if not one of them.)
  if (!list.some(([, c]) => nearHex(c, now)) && /^#[0-9a-f]{6}$/.test(now)) list.push(['This colour', now]);
  const sizes = ink ? PEN_SIZES : text ? TEXT_SIZES : [], sizeP = ink ? P.INK_THICKNESS : P.FREETEXT_SIZE;
  const g = document.createElement('span');
  g.className = 'll-sws';
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', sizes.length ? 'Style' : 'Colour');
  const sw = ([name, c]) => { const ours = hl && HL_COLORS.some(([n]) => n === name), l = ours ? hlLabel(name) : name; return `<button type="button" data-color="${c}" ${ours ? '' : `title="${esc(name)}" `}aria-label="${esc(l)}" aria-pressed="${nearHex(c, now)}" style="--sw:${c}"></button>`; };
  const NAMES = ink ? ['Fine', 'Medium', 'Thick'] : ['Small', 'Medium', 'Large'];
  g.innerHTML = list.map(sw).join('') + sizes.map((z, i) => `<button type="button" class="ll-size${i ? '' : ' first'}" data-size="${z}" title="${NAMES[i]}" aria-label="${NAMES[i]}" aria-pressed="false">${ink ? `<i style="height:${1 + z * 1.5}px"></i>` : `<b style="font-size:${12 + i * 4}px">A</b>`}</button>`).join('');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'll-style has-icon';
  b.setAttribute('aria-expanded', 'false');
  const say = c => {
    const n = (hl && hlNameHex(c)) || (sizes.length ? 'Style' : 'Colour');
    b.style.setProperty('--sw', c);
    b.querySelector('span').textContent = n;
    b.title = sizes.length ? (ink ? 'Colour and thickness' : 'Colour and size') : 'Colour';
    b.setAttribute('aria-label', b.title);
  };
  b.innerHTML = '<i class="ll-dot"></i><span></span>';
  say(now);
  (tb.querySelector('.buttons') || first.parentElement).prepend(b, g);
  g.dataset.now = now;
  const ring = () => {
    const at = sizes.length ? +((ed.propertiesToUpdate.find(x => x[0] === sizeP) || [])[1]) : 0;
    g.querySelectorAll('[data-size]').forEach(x => x.setAttribute('aria-pressed', String(Math.abs(x.dataset.size - at) < 0.3)));
  };
  const open = on => {
    if (on) ring();
    tb.classList.toggle('ll-picking', on);
    b.setAttribute('aria-expanded', String(on));
    refitBar(tb);
  };
  if (hl) {
    g.addEventListener('pointerover', ev => { if (ev.pointerType === 'touch') return; const o = ev.target.closest('[data-color]'); hlNameHover(g, o ? o.dataset.color : null, o); });
    g.addEventListener('pointerleave', () => hlNameHover(g, null));
    g.addEventListener('click', () => hlSwTip(null));
  }
  let heldAt = 0;
  b.addEventListener('click', ev => {
    ev.stopPropagation();
    if (Date.now() - heldAt < 700) return;
    open(true);
    // (From the keyboard: on to the colours.)
    if (!ev.detail) { const o = g.querySelector('[aria-pressed="true"]') || g.firstElementChild; o.focus(); }
  });
  b.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return;
    let held = false, slid = false, over = null;
    const t = setTimeout(() => { held = true; heldAt = Date.now(); open(true); }, 320);
    const mv = e => {
      if (e.pointerId !== ev.pointerId || !held) return;
      e.preventDefault();
      slid = slid || Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 8;
      const el = document.elementFromPoint(e.clientX, e.clientY), o = slid && el && el.closest('.ll-sws button');
      const n = o && g.contains(o) ? o : null;
      if (n === over) return;
      if (over) over.classList.remove('over');
      over = n;
      if (over) over.classList.add('over');
      if (hl) hlSwTip(over);
    };
    const up = e => {
      if (e.pointerId !== ev.pointerId) return;
      clearTimeout(t);
      ['pointermove', 'pointerup', 'pointercancel'].forEach((n, i) => window.removeEventListener(n, i ? up : mv, true));
      if (!held) return;
      heldAt = Date.now();
      if (hl) hlSwTip(null);
      if (over) { over.classList.remove('over'); if (e.type === 'pointerup') choose(over); }
    };
    ['pointermove', 'pointerup', 'pointercancel'].forEach((n, i) => window.addEventListener(n, i ? up : mv, true));
  });
  pickers.forEach(x => { x.hidden = true; x.style.display = 'none'; });
  const choose = o => {
    open(false);
    if (o.dataset.size) {
      ed.updateParams(sizeP, +o.dataset.size);
      if (ink) showBar(ed); else refitBar(tb);
      markDrawing();
      return;
    }
    const c = o.dataset.color;
    g.dataset.now = c;
    say(c);
    if (line) {
      // PDF.js gives a highlight a new colour at the usual highlight
      // opacity, which would make an underline a highlight: for this
      // change (and its Undo and Redo) the opacity it uses is the line's.
      // (PDF.js 6 takes the opacity with the colour; 5 took its default.)
      if (typeof ed._updateColorAndOpacity === 'function') ed._updateColorAndOpacity(c, LINE_OPACITY[line], P.HIGHLIGHT_COLOR);
      else {
        const HE = ed.constructor, was = HE._defaultOpacity;
        HE._defaultOpacity = LINE_OPACITY[line];
        try { ed.updateParams(P.HIGHLIGHT_COLOR, c); } finally { HE._defaultOpacity = was; }
      }
      decorateLine(ed);
    } else if (hl) {
      // (A note stays a note: its own faint opacity kept.)
      if (isNoteEd(ed) && typeof ed._updateColorAndOpacity === 'function') ed._updateColorAndOpacity(c, NOTE_OPACITY, P.HIGHLIGHT_COLOR);
      else ed.updateParams(P.HIGHLIGHT_COLOR, c);
    } else {
      ed.updateParams(text ? P.FREETEXT_COLOR : P.INK_COLOR, c);
    }
    g.querySelectorAll('[data-color]').forEach(x => x.setAttribute('aria-pressed', String(x === o)));
    useColour(kind, c);
    markDrawing();
  };
  g.addEventListener('click', ev => {
    ev.stopPropagation();
    const o = ev.target.closest('button');
    if (!o) return;
    choose(o);
    if (!ev.detail) b.focus();
  });
}
// (Wider or narrower now: in the middle again, and within the window.)
function refitBar(tb) {
  if (tb.llTap) { tb.llTap.nx = 0; tb.style.translate = tb.llTap.x != null ? '-50% 0' : ''; }
  requestAnimationFrame(() => fitMarkBar(tb));
}
// Escape with the colours showing: back to the toolbar.
document.addEventListener('keydown', ev => {
  const tb = ev.key === 'Escape' && document.querySelector('#vPages .bar-on > .ll-picking');
  if (!tb) return;
  ev.stopPropagation(); ev.preventDefault();
  tb.classList.remove('ll-picking');
  const b = tb.querySelector('.ll-style');
  if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); }
  refitBar(tb);
}, true);
// The colour ringed on it, looked at again.
function barColours() {
  document.querySelectorAll('#vPages .selectedEditor > .editToolbar').forEach(tb => {
    const g = tb.querySelector('.ll-sws');
    if (g) { g.remove(); tb.querySelector('.ll-style').remove(); tb.classList.remove('ll-picking'); colourList(tb); }
  });
}
// Comment, on the toolbar of a mark that has one already: PDF.js takes its
// button away then, so it's ours, and opens the comment to edit.
function markCommentButton(tb) {
  const div = tb.parentElement, ed = div && div.id && V.ui && V.ui.getEditor(div.id), row = tb.querySelector('.buttons') || tb;
  const mine = row.querySelector('.ll-cm'), theirs = row.querySelector('button.comment:not(.ll-cm)');
  const want = !!(ed && !ed.deleted && !theirs && commentText(ed) && !isNoteEd(ed) && !proofKindOfEd(ed));
  if (!want) { if (mine) mine.remove(); return; }
  if (mine) return;
  const b = document.createElement('button'), del = row.querySelector('button.delete, .deleteButton');
  b.type = 'button';
  b.className = 'comment ll-cm';
  b.title = 'Its comment, to read or change';
  b.setAttribute('aria-label', 'Comment: read or change it');
  b.addEventListener('click', ev => {
    ev.stopPropagation();
    openComment(ed, false, b.getBoundingClientRect());
    commentEdit();
  });
  row.insertBefore(b, del && del.parentElement === row ? del : null);
}
function iconEditToolbar(root) {
  root.querySelectorAll('.editToolbar').forEach(markCommentButton);
  if (root.matches && root.matches('.editToolbar')) markCommentButton(root);
  root.querySelectorAll('.editToolbar').forEach(colourList);
  if (root.matches && root.matches('.editToolbar')) colourList(root);
  root.querySelectorAll('.editToolbar').forEach(markQuoteButtons);
  if (root.matches && root.matches('.editToolbar')) markQuoteButtons(root);
  for (const [cls, [name, svg]] of Object.entries(EDIT_ICONS)) {
    root.querySelectorAll('.editToolbar button.' + cls + ':not(.has-icon)').forEach(b => {
      b.classList.add('has-icon');
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + svg + '</svg><span>' + name + '</span>';
      if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', name);
      if (!b.title) b.title = name;
    });
  }
}
// A highlight's toolbar (one over words, picked up): Quote, as the Quote
// bar does for a selection, and Add to notes.
const QUOTE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17c2.5-.4 4-2.2 4-5V7H5v5h3"/><path d="M14 17c2.5-.4 4-2.2 4-5V7h-4v5h3"/></svg>';
const REPORT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 4.5H6.5a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-2"/><rect x="8.5" y="3" width="7" height="3" rx="1"/><path d="M9 11h6M9 14.5h6M9 18h3"/></svg>';
const NOTE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/><path d="M8.5 9h7M8.5 12.5h4"/></svg>';
function markQuoteButtons(tb) {
  const div = tb.parentElement;
  if (div && div.classList.contains('inkEditor')) { inkNoteButton(tb, div); return; }
  if (!div || tb.querySelector('.ll-mq') || !div.classList.contains('highlightEditor') || div.classList.contains('free')) return;
  const row = tb.querySelector('.buttons') || tb;
  const del = row.querySelector('button.delete, .deleteButton');
  // (Its colour, then Quote; then Add to notes before Comment and Delete.)
  const make = (cls, label, svg, word, before) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'll-mq ' + cls + ' has-icon';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = svg + '<span>' + word + '</span>';
    const at = before || row.querySelector('button.comment') || del;
    row.insertBefore(b, at && at.parentElement === row ? at : null);
    return b;
  };
  // (Its words read now: Safari copies only at once, on the tap itself,
  // not after waiting for the page's text.)
  const words = { w: null };
  markWords(div.id).then(w => { words.w = w; }, () => {});
  make('ll-mq-quote', 'Quote: copy the words as a quotation, with the citation', QUOTE_SVG, 'Quote', row.querySelector('.ll-sws + *') || row.firstElementChild).addEventListener('click', ev => { ev.stopPropagation(); markQuote(div.id, 'copy', words.w); });
  if (gs && V.entry && notesEntry()) make('ll-mq-note', toNotesWord() + ', as a quotation with its page', rpShown() ? REPORT_SVG : NOTE_SVG, rpShown() ? 'Report' : 'Notes').addEventListener('click', ev => { ev.stopPropagation(); markQuote(div.id, 'notes', words.w); });
  if (gs && V.entry && notesEntry() && rpShown()) make('ll-mq-mine', 'Add to your own notes on this draft, not the report', NOTE_SVG, 'My notes').addEventListener('click', ev => { ev.stopPropagation(); markQuote(div.id, 'mine', words.w); });
  // (A draft's highlight quoted in its report: to that point, in place of
  // adding it again.)
  if (V.entry && V.entry.review) markWords(div.id).then(w => {
    if (!w || !tb.isConnected || tb.querySelector('.ll-mq-rp') || !rpPointFor(w.text)) return;
    const add = rpShown() && row.querySelector('.ll-mq-note'), next = add && add.nextElementSibling;
    if (add) add.remove();
    make('ll-mq-rp', 'In the report: go to the point quoting this', RP_SVG, 'In report', next).addEventListener('click', ev => { ev.stopPropagation(); rpShowPoint(w.text); });
  }, () => {});
}
// A drawing's toolbar: Add to notes, as a picture of it with its page
// (see inkFigs).
// Turning a drawing: with its box, a knob above it (at its side, at the top
// of the page: its toolbar's below) to drag round, or the arrow keys on it. It settles on the
// quarter and eighth turns as it passes them. Seen turning by CSS; let go,
// the drawing is made again from its points, turned about its middle
// (moved if it would leave the page), as one step for Undo.
// Its box, handles and knob stay turned with it (its own axes, not the
// page's), here and in the saved PDF: PDF.js's box is always upright, so
// drawings have one of ours (.ll-obox).
const TURN = { busy: false, any: false, file: null };
const deg180 = d => { const n = ((d % 360) + 540) % 360 - 180; return Math.abs(n) < 0.05 ? 0 : n; };
function turnOf(ed) {
  if (ed._llTurn == null && ed.annotationElementId && TURN.file && TURN.file.doc === V.doc) ed._llTurn = TURN.file.map.get(ed.annotationElementId);
  return ed._llTurn || 0;
}
// A drawing's box along its own axes, in the page's units: its middle, half
// its width and height (its line's thickness with them).
function inkFrame(ed) {
  const data = ed.serialize(true), p = data && data.paths;
  if (!p || !p.points || !p.points.length) return null;
  const a = turnOf(ed) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const at = (x, y) => { const u = x * c - y * s, v = x * s + y * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); };
  Array.from(p.points).forEach(l => { for (let i = 0; i + 1 < l.length; i += 2) at(l[i], l[i + 1]); });
  // (Its curves can go a little past its points.)
  Array.from(p.lines || []).forEach(l => {
    for (let i = 6; i + 5 < l.length; i += 6) {
      const q = Array.from(l.slice(i - 2, i + 6));
      if (!q.every(isFinite)) continue;
      for (const t of [0.25, 0.5, 0.75]) { const k = 1 - t, A = k * k * k, B = 3 * k * k * t, C = 3 * k * t * t, D = t * t * t; at(A * q[0] + B * q[2] + C * q[4] + D * q[6], A * q[1] + B * q[3] + C * q[5] + D * q[7]); }
    }
  });
  if (!isFinite(x0)) return null;
  const u = (x0 + x1) / 2, v = (y0 + y1) / 2, m = (data.thickness || 1) / 2;
  return { x: u * c + v * s, y: -u * s + v * c, w: (x1 - x0) / 2 + m, h: (y1 - y0) / 2 + m };
}
const OBOX_H = [[-1, -1, 'nwse'], [1, -1, 'nesw'], [1, 1, 'nwse'], [-1, 1, 'nesw']];
// The corners of a box of ours, to size it by.
function corners(o) {
  OBOX_H.forEach(([hx, hy, cur]) => { const h = document.createElement('span'); h.className = 'll-oh ' + (hy < 0 ? 't' : 'b') + (hx < 0 ? 'l' : 'r'); h.style.cursor = cur + '-resize'; h.llAt = [hx, hy]; o.append(h); });
}
// The box shown: placed within PDF.js's, by its sizes, so it
// moves and zooms with it. (The layer they're in is turned as the pages
// are, so within it the page is always upright.)
function inkFrameShow(div) {
  const ed = V.ui && V.ui.getEditor(div.id), th = ed ? turnOf(ed) : 0;
  let o = div.querySelector(':scope > .ll-obox');
  const pv = ed && V.viewer.getPageView(ed.pageIndex), view = pv && pv.pdfPage && pv.pdfPage.view, layer = div.parentElement;
  const f = view && layer && layer.offsetWidth ? inkFrame(ed) : null;
  if (!f) { if (o) o.remove(); div.llFrame = null; return null; }
  if (!o) {
    o = document.createElement('div');
    o.className = 'll-obox';
    corners(o);
    div.append(o);
  }
  const k = layer.offsetWidth / (view[2] - view[0]), W = div.clientWidth, H = div.clientHeight;
  // (One made while its page was turned has a quarter turn of its own, about
  // its corner: rho.)
  const lx = (f.x - view[0]) * k, ly = (view[3] - f.y) * k, rho = +div.dataset.editorRotation || 0, a = -rho * Math.PI / 180, vx = lx - div.offsetLeft, vy = ly - div.offsetTop;
  const cx = vx * Math.cos(a) - vy * Math.sin(a) - div.clientLeft, cy = vx * Math.sin(a) + vy * Math.cos(a) - div.clientTop, w = f.w * k + 4, h = f.h * k + 4;
  Object.assign(o.style, { left: (cx - w) / W * 100 + '%', top: (cy - h) / H * 100 + '%', width: 2 * w / W * 100 + '%', height: 2 * h / H * 100 + '%', rotate: th - rho + 'deg' });
  div.llFrame = { f, th, rho, cx, cy, w, h, W, H, k, lx, ly, lw: layer.offsetWidth, lh: layer.offsetHeight };
  return div.llFrame;
}
// A place in the drawing's box, as shares of its width and height, for it
// and for its line's own picture, which is laid out as the page is seen.
function inkOrigins(ed, u, v) {
  const r = ((V.viewer.getPageView(ed.pageIndex).viewport.rotation + (+ed.div.dataset.editorRotation || 0)) % 360 + 360) % 360;
  const p = (x, y) => x * 100 + '% ' + y * 100 + '%';
  // (Third: how far to move the drawing back, as its quarter turn, if it has
  // one, goes about this place too, not its corner.)
  const a = (+ed.div.dataset.editorRotation || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), x = u * ed.div.offsetWidth, y = v * ed.div.offsetHeight;
  return [p(u, v), r === 90 ? p(1 - v, u) : r === 180 ? p(1 - u, 1 - v) : r === 270 ? p(v, 1 - u) : p(u, v), a ? x * c - y * s - x + 'px ' + (x * s + y * c - y) + 'px' : ''];
}
// How far a drawing's box, handles and knob reach on screen, up and down.
const isInkDiv = div => div.classList.contains('inkEditor');
function boxReach(div) {
  const r = div.getBoundingClientRect(), seen = [...div.querySelectorAll(':scope > .ll-obox, :scope > .ll-turn')].map(x => x.getBoundingClientRect()).filter(q => q.width);
  if (!isInkDiv(div)) return [r.top - 8, r.bottom + 8];
  return seen.length ? [Math.min(r.top, ...seen.map(q => q.top)), Math.max(r.bottom, ...seen.map(q => q.bottom))] : [r.top - 40, r.bottom];
}
function inkTurnKnob(div) {
  let k = div.querySelector(':scope > .ll-turn');
  if (!k) {
    k = document.createElement('button');
    k.type = 'button';
    k.className = 'll-turn';
    k.title = 'Turn it (drag, or the arrow keys; + and \u2212 change its size)';
    k.setAttribute('aria-label', 'Turn the drawing: arrow keys, 5 degrees each; plus and minus change its size');
    k.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.2-5.1"/><path d="M17.5 3v4.2h-4.2"/></svg><span class="ll-turn-deg" aria-hidden="true"></span>';
    div.append(k);
    inkTurnBy(k, div);
  }
  const F = inkFrameShow(div);
  Object.assign(k.style, { left: '', top: '', margin: '', rotate: '', transform: '' });
  k.querySelector('.ll-turn-deg').style.rotate = '';
  k.classList.remove('right', 'left');
  if (F) {
    // (On its own top side, wherever that points; on another if that's off
    // the page.)
    const place = q => {
      const a = (F.th + q) * Math.PI / 180, i = a - F.rho * Math.PI / 180, e = q % 180 ? F.w : F.h;
      return { q, x: F.cx + Math.sin(i) * e, y: F.cy - Math.cos(i) * e, kx: F.lx + Math.sin(a) * (e + 40), ky: F.ly - Math.cos(a) * (e + 40) };
    };
    const all = [0, 90, 270, 180].map(place), s = all.find(z => z.kx > 4 && z.kx < F.lw - 4 && z.ky > 4 && z.ky < F.lh - 4) || all[0];
    Object.assign(k.style, { left: s.x / F.W * 100 + '%', top: s.y / F.H * 100 + '%', margin: '-13px 0 0 -13px', rotate: F.th - F.rho + s.q + 'deg', transform: 'translateY(-27px)' });
    k.llSide = s.q;
    return;
  }
  k.llSide = 0;
  const pg = div.closest('.page'), r = div.getBoundingClientRect(), p = pg && pg.getBoundingClientRect(), high = !!p && r.top - p.top < 46;
  k.classList.toggle('right', high && p.right - r.right >= 46);
  k.classList.toggle('left', high && p.right - r.right < 46);
}
// (Taken on its way down to the drawing: PDF.js stops a finger's first
// touch there, in case a second makes it a pinch.)
$('#vScroll').addEventListener('pointerdown', ev => {
  const k = ev.target.closest && ev.target.closest('.ll-turn');
  if (k && k.llDown) k.llDown(ev);
  const h = ev.target.closest && ev.target.closest('.ll-oh');
  if (h) (h.closest('.freeTextEditor') ? textSizeDown : inkSizeDown)(h, ev);
}, true);
// (About its middle: PDF.js has them turn about their corners.)
const inkSpin = (el, d, o, back) => { el.style.transformOrigin = d ? o || '50% 50%' : ''; el.style.rotate = d ? d + 'deg' : ''; el.style.translate = d && back || ''; };
function inkTurnBy(k, div) {
  let at = null, deg = 0, keys = 0;
  const svg = () => { const pg = div.closest('.page'); return pg && drawnSvg(pg, div.getBoundingClientRect()); };
  let art = null;
  // (From how it was drawn, however often it's turned.)
  const was = () => { const ed = V.ui && V.ui.getEditor(div.id); return ed ? turnOf(ed) : 0; };
  const show = d => {
    deg = d;
    const ed = V.ui && V.ui.getEditor(div.id), F = div.llFrame, o = ed ? inkOrigins(ed, F ? F.cx / F.W : 0.5, F ? F.cy / F.H : 0.5) : [];
    [div, art].forEach((x, i) => { if (x) inkSpin(x, d, o[i], i ? '' : o[2]); });
    const n = Math.round(deg180(was() + d)), lab = k.querySelector('.ll-turn-deg');
    lab.textContent = n + '\u00b0';
    lab.style.rotate = -(was() + (k.llSide || 0) + d + (ed ? V.viewer.getPageView(ed.pageIndex).viewport.rotation + (F ? 0 : +div.dataset.editorRotation || 0) : 0)) + 'deg';
  };
  const done = async () => {
    const d = deg;
    k.classList.remove('on');
    if (d) await inkTurn(div, d);
    // (Not turned after all: as it was.)
    if (div.isConnected) show(0);
    if (art) inkSpin(art, 0);
    art = null;
  };
  // (Its keys and presses its own: PDF.js would move the drawing.)
  k.llDown = ev => {
    ev.stopPropagation(); ev.preventDefault();
    if (ev.button > 0 || TURN.busy) return;
    clearTimeout(keys); keys = 0;
    // (Its toolbar, once turned: below its box, not where the knob was.)
    TAP.t = 0;
    if (!art) art = svg();
    const r = (div.llFrame ? div.querySelector(':scope > .ll-obox') : div).getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    at = { id: ev.pointerId, cx, cy, a: Math.atan2(ev.clientY - cy, ev.clientX - cx), from: deg };
    try { k.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
    k.classList.add('on');
    show(deg);
  };
  k.addEventListener('pointermove', ev => {
    if (!at || ev.pointerId !== at.id) return;
    ev.stopPropagation(); ev.preventDefault();
    let d = at.from + (Math.atan2(ev.clientY - at.cy, ev.clientX - at.cx) - at.a) * 180 / Math.PI;
    d = ((d % 360) + 540) % 360 - 180;
    // (The eighths of its own turning, not of this one.)
    const w = was(), near = Math.round((w + d) / 45) * 45 - w;
    show(Math.abs(d - near) < 4 ? near : Math.round(d * 2) / 2);
  });
  const up = ev => {
    if (!at || ev.pointerId !== at.id) return;
    ev.stopPropagation();
    at = null;
    if (ev.type === 'pointercancel') show(0);
    done();
  };
  k.addEventListener('pointerup', up);
  k.addEventListener('pointercancel', up);
  k.addEventListener('click', ev => { ev.stopPropagation(); ev.preventDefault(); });
  k.addEventListener('keydown', ev => {
    const grow = { '+': 1.1, '=': 1.1, '-': 1 / 1.1 }[ev.key], F = grow && !deg && !ev.metaKey && !ev.ctrlKey && div.llFrame;
    if (F && !TURN.busy) {
      ev.stopPropagation(); ev.preventDefault();
      const ed = V.ui.getEditor(div.id), f = ed && inkFrame(ed);
      if (f) inkMake(div, (x, y) => [f.x + (x - f.x) * grow, f.y + (y - f.y) * grow], turnOf(ed), () => {}).then(m => { const n = m && m.div.querySelector('.ll-turn'); if (n) n.focus({ preventScroll: true }); });
      return;
    }
    const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[ev.key];
    if (!step || TURN.busy) return;
    ev.stopPropagation(); ev.preventDefault();
    if (!art) art = svg();
    k.classList.add('on');
    show(deg + (ev.shiftKey ? step * 3 : step));
    // (Once the keys stop.)
    clearTimeout(keys);
    keys = setTimeout(() => { keys = 0; done(); }, 600);
  });
}
// A drawing's size: a corner of its box dragged, the one across from
// it staying put, its shape kept. Seen by CSS until
// it's let go, then made again.
function inkSizeDown(h, ev) {
  ev.stopPropagation(); ev.preventDefault();
  // (Its place now: it may have been moved since its box was shown.)
  const div = h.closest('.annotationEditorLayer > [id]'), ed = div && V.ui && V.ui.getEditor(div.id), F = isInk(ed) && inkFrameShow(div);
  if (!ed || !F || ev.button > 0 || TURN.busy) return;
  const [hx, hy] = h.llAt, pg = div.closest('.page');
  // The corner that stays: in its box (shares of it), and on the page.
  const ax = -hx * F.w, ay = -hy * F.h, by0 = g => { const a = g * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [ax * c - ay * s, ax * s + ay * c]; };
  const [qx, qy] = by0(F.th), [ix, iy] = by0(F.th - F.rho), pdf = [F.f.x + qx / F.k, F.f.y - qy / F.k];
  // (No smaller than can be held; no bigger than the page.)
  const r = div.getBoundingClientRect(), p = pg.getBoundingClientRect(), lo = Math.min(1, 14 / Math.max(1, 2 * Math.max(F.w, F.h))), hi = Math.max(1, Math.min(p.width / r.width, p.height / r.height));
  sizeDrag(h, ev, div, inkOrigins(ed, (F.cx + ix) / F.W, (F.cy + iy) / F.H), drawnSvg(pg, r), lo, hi,
    (by, back) => inkMake(div, (x, y) => [pdf[0] + (x - pdf[0]) * by, pdf[1] + (y - pdf[1]) * by], turnOf(ed), back));
}
const midOf = x => { const r = x.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
const farCorner = h => [...h.parentElement.querySelectorAll('.ll-oh')].find(x => x.llAt[0] === -h.llAt[0] && x.llAt[1] === -h.llAt[1]);
// A corner (h) dragged: the mark, and its line's picture (art), grown from
// the corner across (o: see inkOrigins), between lo and hi times its size;
// done(by, back) once it's let go.
function sizeDrag(h, ev, div, o, art, lo, hi, done) {
  const A = midOf(farCorner(h)), P = midOf(h), v = [P[0] - A[0], P[1] - A[1]], len = v[0] * v[0] + v[1] * v[1] || 1, dx = P[0] - ev.clientX, dy = P[1] - ev.clientY;
  let k = 1;
  const see = () => [div, art].forEach((x, i) => { if (x) { x.style.transformOrigin = k === 1 ? '' : o[i]; x.style.scale = k === 1 ? '' : k; if (!i) x.style.translate = k === 1 ? '' : o[2]; } });
  try { h.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
  div.classList.add('ll-sizing');
  const move = e => {
    if (e.pointerId !== ev.pointerId) return;
    e.stopPropagation(); e.preventDefault();
    k = Math.max(lo, Math.min(hi, ((e.clientX + dx - A[0]) * v[0] + (e.clientY + dy - A[1]) * v[1]) / len));
    div.style.setProperty('--grow', 1 / k);
    see();
  };
  const end = async e => {
    if (e.pointerId !== ev.pointerId) return;
    e.stopPropagation();
    ['pointermove', 'pointerup', 'pointercancel'].forEach((n, i) => h.removeEventListener(n, i ? end : move));
    const by = e.type === 'pointercancel' ? 1 : k;
    const back = () => { k = 1; see(); div.classList.remove('ll-sizing'); div.style.removeProperty('--grow'); };
    TAP.t = 0;
    if (Math.abs(by - 1) > 0.005) await done(by, back);
    if (div.classList.contains('ll-sizing')) back();
  };
  h.addEventListener('pointermove', move);
  h.addEventListener('pointerup', end);
  h.addEventListener('pointercancel', end);
}
// A text box's corner: the size of its text, the corner across staying put.
function textSizeDown(h, ev) {
  ev.stopPropagation(); ev.preventDefault();
  const div = h.closest('.freeTextEditor'), ed = div && V.ui && V.ui.getEditor(div.id);
  if (!ed || ev.button > 0) return;
  const P = V.lib.AnnotationEditorParamsType, size = +((ed.propertiesToUpdate.find(x => x[0] === P.FREETEXT_SIZE) || [])[1]) || 14;
  const r = div.getBoundingClientRect(), p = div.closest('.page').getBoundingClientRect(), pad = 4;
  const at = (n, len) => (n > 0 ? -pad / len : 1 + pad / len), o = inkOrigins(ed, at(h.llAt[0], div.offsetWidth), at(h.llAt[1], div.offsetHeight));
  sizeDrag(h, ev, div, o, null, Math.min(1, 6 / size), Math.max(1, Math.min(96 / size, p.width / r.width, p.height / r.height)), (by, back) => {
    back();
    textSize(ed, Math.round(size * by * 2) / 2, farCorner(h));
  });
}
function textSize(ed, size, far) {
  // (PDF.js's change of size and the move that keeps the corner put: one
  // step for Undo.)
  let c = null;
  const was = midOf(far), from = [ed.x, ed.y];
  ed.addCommands = x => { c = x; };
  try { ed.updateParams(V.lib.AnnotationEditorParamsType.FREETEXT_SIZE, size); } finally { delete ed.addCommands; }
  if (!c) return;
  c.cmd();
  const now = midOf(far);
  ed.translate(was[0] - now[0], was[1] - now[1]);
  const to = [ed.x, ed.y], put = at => { [ed.x, ed.y] = at; ed.fixAndSetPosition(); };
  ed.addCommands({ cmd: () => { c.cmd(); put(to); }, undo: () => { c.undo(); put(from); }, post: c.post, mustExec: false });
  markDrawing();
  showBar(ed);
}
// The drawing turned d degrees clockwise as seen, about the middle of its
// box.
async function inkTurn(div, d) {
  const ed = V.ui && V.ui.getEditor(div.id), f = isInk(ed) ? inkFrame(ed) : null;
  if (!f) return null;
  // (Clockwise on the screen is clockwise on the paper, whichever way up
  // the page is; the PDF's y goes up, so the angle's sign turns over.)
  const a = -d * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return inkMake(div, (x, y) => [f.x + (x - f.x) * c - (y - f.y) * s, f.y + (x - f.x) * s + (y - f.y) * c], deg180(turnOf(ed) + d), art => { inkSpin(div, 0); if (art) inkSpin(art, 0); });
}
// A drawing made again with its points moved (each by put), turned th in
// all, and the old one put away: one step for Undo. (plain: takes off how it
// was shown meanwhile, as it's kept for Undo.)
async function inkMake(div, put, th0, plain) {
  const ed = V.ui && V.ui.getEditor(div.id);
  if (!isInk(ed) || !ed.parent || TURN.busy) return null;
  TURN.busy = true;
  try {
    const layer = ed.parent, data = ed.serialize(true);
    if (!data || !data.paths || !data.paths.points || !data.paths.points.length) return null;
    const box = ls => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      ls.forEach(l => { for (let i = 0; i + 1 < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]); } });
      return [x0, y0, x1, y1];
    };
    const lists = Array.from(data.paths.points, l => Array.from(l));
    const to = lists.map(l => { const o = []; for (let i = 0; i + 1 < l.length; i += 2) o.push(...put(l[i], l[i + 1])); return o; });
    const th = data.thickness || 1, m = th / 2;
    let q = box(to);
    const pv = V.viewer.getPageView(ed.pageIndex), page = pv && pv.pdfPage && pv.pdfPage.view;
    if (page) {
      const slip = (lo, hi, a0, a1) => (hi - lo > a1 - a0 ? 0 : lo < a0 ? a0 - lo : hi > a1 ? a1 - hi : 0);
      const dx = slip(q[0] - m, q[2] + m, page[0], page[2]), dy = slip(q[1] - m, q[3] + m, page[1], page[3]);
      if (dx || dy) { to.forEach(l => { for (let i = 0; i + 1 < l.length; i += 2) { l[i] += dx; l[i + 1] += dy; } }); q = box(to); }
    }
    const made = await layer.deserialize({
      annotationType: data.annotationType, color: data.color, opacity: data.opacity, thickness: data.thickness,
      paths: { points: to.map(l => Float32Array.from(l)) }, boxes: null, pageIndex: data.pageIndex,
      rect: [q[0] - m, q[1] - m, q[2] + m, q[3] + m], rotation: data.rotation,
    });
    if (!made || ed.deleted || !ed.div || !ed.div.isConnected) return null;
    if (ed._llP) made._llP = ed._llP.slice();
    if (ed._llShape) made._llShape = true;
    if (ed._llTurn == null) ed._llTurn = turnOf(ed);
    made._llTurn = th0;
    TURN.any = true;
    const note = commentText(ed);
    // (Its line put straight again too, for Undo: it's kept.)
    const art = drawnSvg(div.closest('.page'), div.getBoundingClientRect());
    plain(art);
    showBar(null);
    ed.remove();
    putMark(layer, made);
    if (note) { try { made.comment = note; } catch (err) { /* kept on the first for Undo */ } }
    V.ui.addCommands({
      cmd: () => { ed.remove(); putMark(layer, made, true); },
      undo: () => { made.remove(); putMark(layer, ed, true); },
      mustExec: false,
    });
    markDrawing();
    refreshPins(ed.pageIndex + 1);
    // (Still picked up, to turn or move it more.)
    V.ui.setSelected(made);
    showBar(made);
    return made;
  } finally { TURN.busy = false; }
}
function inkNoteButton(tb, div) {
  if (tb.querySelector('.ll-mq-note') || !gs || !V.entry || !notesEntry()) return;
  const row = tb.querySelector('.buttons') || tb;
  const at = row.querySelector('button.comment') || row.querySelector('button.delete, .deleteButton');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'll-mq ll-mq-note has-icon';
  // (Your notes only, a draft's too, never its report: a picture wouldn't
  // last in a report copied as text.)
  b.title = (rpShown() ? 'Add to my notes' : 'Add to notes') + ', as a picture with its page';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = NOTE_SVG + '<span>' + (rpShown() ? 'My notes' : 'Notes') + '</span>';
  row.insertBefore(b, at && at.parentElement === row ? at : null);
  b.addEventListener('click', ev => { ev.stopPropagation(); inkToNotes(div.id); });
}
// The whole of a handwritten note: each word is a drawing of its own, so
// the drawings near it on its page (beside it on its line, or on the
// lines just above and below), and those near them, in turn.
function inkNote(ed) {
  // (In its colour, and writing-sized: not a shape, a long line or a
  // drawing in another pen; and no more than a third of the page.)
  const col = String(ed.color || '').toLowerCase(), eb = ed.div.getBoundingClientRect();
  const tall = Math.max(40, 2.5 * (eb.bottom - eb.top));
  const pb = ed.div.closest('.page') ? ed.div.closest('.page').getBoundingClientRect() : null;
  const all = [...V.ui.getEditors(ed.pageIndex)].filter(o => isInk(o) && o.div && !o._llShape && String(o.color || '').toLowerCase() === col);
  const box = new Map(all.map(o => [o, o.div.getBoundingClientRect()]));
  const near = (a, b) => {
    const h = Math.min(80, Math.max(16, Math.min(a.bottom - a.top, b.bottom - b.top)));
    const vg = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)), hg = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
    return vg <= h * 1.2 && hg <= h * 2.5;
  };
  const out = [ed], seen = new Set(out);
  let u = { left: eb.left, top: eb.top, right: eb.right, bottom: eb.bottom };
  const cap = pb ? pb.width * pb.height / 3 : Infinity;
  for (let i = 0; i < out.length; i++) for (const o of all) {
    if (seen.has(o)) continue;
    const b = box.get(o);
    if (b.bottom - b.top > tall || !near(box.get(out[i]), b)) continue;
    const v = { left: Math.min(u.left, b.left), top: Math.min(u.top, b.top), right: Math.max(u.right, b.right), bottom: Math.max(u.bottom, b.bottom) };
    if ((v.right - v.left) * (v.bottom - v.top) > cap) continue;
    seen.add(o); out.push(o); u = v;
  }
  return out;
}
async function inkToNotes(id) {
  const ed = V.ui && V.ui.getEditor(id);
  let rect = null;
  try {
    for (const o of inkNote(ed)) {
      const q = o.getPDFRect();
      if (!q || Array.from(q).some(v => !isFinite(v))) continue;
      rect = rect ? [Math.min(rect[0], q[0]), Math.min(rect[1], q[1]), Math.max(rect[2], q[2]), Math.max(rect[3], q[3])] : Array.from(q);
    }
  } catch (err) { rect = null; }
  if (!rect) { toast('Couldn\u2019t find where this drawing is.', 3000); return; }
  const n = ed.pageIndex + 1, pp = await printedPage(n).catch(() => null), pg = String((pp && pp.page) || n);
  const at = ' (p. ' + pg + ')';
  const file = V.docOf ? 'file=' + V.docOf + ';' : '';
  rnAddFigure('![Handwritten' + at + '](linden:' + file + 'page=' + n + ';rect=' + Array.from(rect, v => (+v).toFixed(1)).join(',') + ')', at);
  // Put down, as after Add to notes on a highlight.
  if (V.ui) { try { V.ui.unselectAll(); } catch (err) { /* nothing picked up */ } }
  if (V.tool === 'select' && V.fromRead) setTool(V.fromRead === true ? 'read' : V.fromRead);
}
// A highlight's words (from the page's text under it) and its page as printed.
async function markWords(id) {
  const ed = V.ui && V.ui.getEditor(id);
  if (!ed || !V.doc) return null;
  let s = null;
  try { s = ed.serialize(false); } catch (err) { s = null; }
  const n = (s && s.pageIndex != null ? s.pageIndex : ed.pageIndex) + 1;
  if (!n) return null;
  const page = await V.doc.getPage(n);
  let qp = s && s.quadPoints;
  // (One in the PDF, not changed here: PDF.js gives nothing for it, so
  // its place comes from the file.)
  if (!qp && ed.annotationElementId) {
    const a = (await page.getAnnotations()).find(x => x.id === ed.annotationElementId);
    qp = a && a.quadPoints;
  }
  if (!qp) return null;
  // (As a passage selected is read, from the page as shown; if it isn't
  // drawn, from the PDF's text.)
  const letters = await markLetters(n, qp).catch(() => null);
  const text = letters ? letters.map(x => x.c).join('') : quoteText(textInQuads(await textItems(page), qp));
  if (!text) return null;
  return { text, letters, page: (await printedPage(n)).page };
}
async function markQuote(id, how, ready) {
  const w = ready || await markWords(id);
  if (!w) { toast('Couldn\u2019t read the words under this highlight.', 3000); return; }
  if (how === 'copy') {
    const { cite, block, text } = quoteWith(w.text, w.page);
    copy(text, block ? 'Copied the block quotation, with its citation' : 'Copied the quotation, with its citation', quoteHTML(w.letters, block, cite));
  } else rnAddPassage(w.text, w.page, '', how === 'mine');
  // Put down, as a tap off it does (back to reading, if it was picked up
  // while reading).
  if (V.ui) { try { V.ui.unselectAll(); } catch (err) { /* nothing picked up */ } }
  if (V.tool === 'select' && V.fromRead) setTool(V.fromRead === true ? 'read' : V.fromRead);
}
new MutationObserver(list => {
  for (const m of list) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.matches('.editToolbar, .editToolbar *') || n.querySelector('.editToolbar')) {
      iconEditToolbar(n.closest('.editToolbar') || n);
      (n.closest('.editToolbar') ? [n.closest('.editToolbar')] : n.querySelectorAll('.editToolbar')).forEach(tb => TB_SIZE.observe(tb));
      toolbarAtTap();
    }
    if (n.matches('.annotationEditorLayer > .highlightEditor')) decorateLines();
    if (n.matches('.annotationEditorLayer > .freeTextEditor')) textGrip(n);
    else if (n.matches('.annotationEditorLayer')) n.querySelectorAll(':scope > .freeTextEditor').forEach(textGrip);
  }
}).observe($('#vPages'), { childList: true, subtree: true });
// A mark's toolbar (and its colours) comes up where the mark was tapped,
// just below the tap, rather than at the mark's far corner (PDF.js's
// place, which can be far from the Pencil).
const TAP = { x: 0, y: 0, t: 0 };
$('#vScroll').addEventListener('pointerdown', ev => {
  if (ev.target.closest && ev.target.closest('.editToolbar')) return;
  Object.assign(TAP, { x: ev.clientX, y: ev.clientY, t: Date.now() });
}, true);
function toolbarAtTap() {
  if (Date.now() - TAP.t > 2500) return;
  const div = document.querySelector('#vPages .annotationEditorLayer > .selectedEditor');
  const tb = div && div.querySelector(':scope > .editToolbar');
  if (!tb || tb.classList.contains('hidden') || tb.dataset.tap === String(TAP.t)) return;
  const r = div.getBoundingClientRect();
  if (TAP.x < r.left - 30 || TAP.x > r.right + 30 || TAP.y < r.top - 30 || TAP.y > r.bottom + 30) return;
  tb.dataset.tap = String(TAP.t);
  if (barUnder(tb, div)) return;
  // Centred on the tap, a little below it (in the mark's own units, since
  // it moves and zooms with the mark); then, once it has its size, kept on
  // screen (fitMarkBar).
  const k = r.width / (div.offsetWidth || r.width) || 1;
  tb.style.insetInlineEnd = 'auto';
  tb.style.translate = '-50% 0';
  tb.style.left = (TAP.x - r.left) / k + 'px';
  tb.style.top = (TAP.y + 16 - r.top) / k + 'px';
  tb.llTap = { x: TAP.x, y: TAP.y, nx: 0 };
  requestAnimationFrame(() => fitMarkBar(tb));
}
// A drawing's, or a text box's: under the whole of it, clear of its handles
// (above it if there's no room), not over its lower part.
function barUnder(tb, div) {
  const boxed = div.matches('.ll-boxed, .freeTextEditor'), r = div.getBoundingClientRect();
  if (!boxed) return false;
  const k = r.width / (div.offsetWidth || r.width) || 1, x = Date.now() - TAP.t > 2500 ? r.left + r.width / 2 : Math.max(r.left, Math.min(TAP.x, r.right)), gap = 16;
  tb.style.insetInlineEnd = 'auto';
  tb.style.translate = '-50% 0';
  tb.style.left = (x - r.left) / k + 'px';
  tb.style.top = (Math.max(r.bottom + gap, boxReach(div)[1] + 8) - r.top) / k + 'px';
  tb.llTap = { x, y: null, nx: 0, under: gap };
  requestAnimationFrame(() => fitMarkBar(tb));
  return true;
}
// While a picked mark is dragged or sized, its toolbar's away (at the page's
// edge it pushed the page over), and then placed by where it was let go.
(() => {
  let d = null;
  window.addEventListener('pointerdown', ev => {
    d = null;
    const div = ev.target.closest && ev.target.closest('#vPages .annotationEditorLayer > .selectedEditor');
    if (!div || ev.target.closest('.editToolbar, .ll-turn, [contenteditable="true"]')) return;
    d = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, on: false };
  }, true);
  window.addEventListener('pointermove', ev => {
    if (!d || ev.pointerId !== d.id || d.on || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
    d.on = true;
    $('#viewer').classList.add('bar-away');
  }, true);
  const up = ev => {
    if (!d || ev.pointerId !== d.id) return;
    const was = d;
    d = null;
    if (!was.on) return;
    // (Once PDF.js has put the mark down where it goes.)
    setTimeout(() => {
      $('#viewer').classList.remove('bar-away');
      const div = document.querySelector('#vPages .annotationEditorLayer > .selectedEditor'), r = div && div.getBoundingClientRect();
      if (!r) return;
      // (Its knob where there's room for it here.)
      if (div.matches('.ll-boxed') && !document.querySelector('#vPages .ll-boxed.selectedEditor ~ .ll-boxed.selectedEditor')) inkTurnKnob(div);
      Object.assign(TAP, { x: Math.max(r.left, Math.min(ev.clientX, r.right)), y: Math.max(r.top, Math.min(ev.clientY, r.bottom)), t: Date.now() });
      toolbarAtTap();
    }, 0);
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
})();
// A mark's toolbar kept within the window, whenever it shows: PDF.js makes
// it (on the press, say) while it's still hidden, with no size to measure,
// and it shows a moment later. Moved sideways by its translate, so it works
// wherever it was put; above the tap if there's no room below it (or
// above the notes under the page).
function fitMarkBar(tb) {
  const div = tb.parentElement;
  if (!div || !tb.isConnected) return;
  const b = tb.getBoundingClientRect();
  if (!b.width) return;
  const r = div.getBoundingClientRect(), k = r.width / (div.offsetWidth || r.width) || 1;
  const at = tb.llTap || (tb.llTap = { x: null, y: null, nx: 0 });
  // (Beside the sidebars, which would cover it, and beside the markup
  // toolbar, docked at a side, where they're level; as far as there's room.)
  let lo = 8, hi = window.innerWidth - 8;
  const v = $('#viewer'), keep = (l, h) => { if (h - l >= b.width) { lo = l; hi = h; } };
  if (v.classList.contains('side-open')) keep(Math.max(lo, $('#vSide').getBoundingClientRect().right + 8), hi);
  if (v.classList.contains('fside-open')) keep(lo, Math.min(hi, $('#vFSide').getBoundingClientRect().left - 8));
  const pal = $('#vPalette'), p = pal.getBoundingClientRect();
  if (!pal.hidden && /left|right/.test(pal.dataset.dock || '') && p.top < b.bottom && p.bottom > b.top) {
    if (pal.dataset.dock === 'left') keep(Math.max(lo, p.right + 8), hi); else keep(lo, Math.min(hi, p.left - 8));
  }
  const dx = b.left < lo || b.width > hi - lo ? lo - b.left : b.right > hi ? hi - b.right : 0;
  if (Math.abs(dx) >= 1) {
    at.nx += dx / k;
    tb.style.translate = 'calc(' + (at.x != null ? '-50%' : '0px') + ' + ' + at.nx + 'px) 0';
  }
  if (at.y == null && !at.under) return;
  const peek = $('#vPeek'), pr = peek && !peek.hidden ? peek.getBoundingClientRect() : null;
  const floor = Math.min(window.innerHeight, pr && pr.height ? pr.top : Infinity) - 8;
  if (at.under) {
    // (Above it, clear of the knob that turns it; or, no room there either,
    // as low as it can be.)
    const roof = barsNow() + 8, boxed = at.under > 10, reach = boxed ? boxReach(div) : [r.top, r.bottom];
    const up = reach[0] - 10 - b.height, low = Math.max(r.bottom + at.under, boxed ? reach[1] + 8 : 0);
    if (low + b.height > floor) tb.style.top = ((up >= roof ? up : floor - b.height) - r.top) / k + 'px';
    return;
  }
  if (b.bottom > floor && at.y - 16 - b.height > 8) tb.style.top = (at.y - 16 - b.height - r.top) / k + 'px';
}
const TB_SIZE = new ResizeObserver(list => {
  for (const e of list) if (e.contentRect.width) { toolbarAtTap(); fitMarkBar(e.target); }
});
/* ---- picking up a mark when no tool is on */
// A tap on a mark (the Pencil, a finger or the mouse) switches to the select
// tool with that mark picked up and its toolbar showing; a tap on empty
// page then puts it down and turns the tool off again.
const READ_MARK_TYPES = ['highlight', 'underline', 'strikeout', 'squiggly', 'ink', 'freeText', 'stamp', 'text', 'square', 'circle', 'line', 'polygon', 'polyline', 'caret'];
const READ_MARKS = READ_MARK_TYPES.map(t => '.annotationLayer section.' + t + 'Annotation').join(', ') + ', .annotationEditorLayer > [id]';
function readMarkAt(x, y) {
  const page = document.elementsFromPoint(x, y).map(el => el.closest && el.closest('.page')).find(Boolean);
  if (!page) return null;
  for (const el of Array.from(page.querySelectorAll(READ_MARKS)).reverse()) {
    if (el.hidden || getComputedStyle(el).display === 'none') continue;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) return { page, el, id: el.dataset.annotationId || null };
  }
  return null;
}
async function pickUpMark(hit, x, y, back, bar) {
  // (PDF.js finishes switching tools a moment later, putting down whatever
  // is picked up as it does: a mark made here waits for that.)
  const switched = V.tool === 'select' || !V.bus ? Promise.resolve() : new Promise(res => {
    const done = () => { V.bus.off('annotationeditormodechanged', done); res(); };
    V.bus.on('annotationeditormodechanged', done);
    setTimeout(done, 2500);
  });
  setTool('select');
  V.fromRead = back || 'read';
  // (The select tool holds the mark, but no tool button lights up: you
  // didn't choose one.)
  if (V.fromRead === 'read') document.querySelectorAll('#vPalette [data-tool]').forEach(b => b.setAttribute('aria-pressed', 'false'));
  const idx = +hit.page.dataset.pageNumber - 1;
  // A real underline or strike-through from the PDF: Linden's in its place.
  const sec = hit.id && hit.page.querySelector(`.annotationLayer [data-annotation-id="${CSS.escape(hit.id)}"]`);
  if (sec && (sec.classList.contains('underlineAnnotation') || sec.classList.contains('strikeoutAnnotation'))) {
    await switched;
    const ed = V.tool === 'select' ? await takeOverLine(hit) : null;
    if (ed && V.tool === 'select') { V.ui.setSelected(ed); if (!back || bar) showBar(ed); return; }
  }
  for (let i = 0; i < 20; i++) {
    if (V.tool !== 'select') return;
    const ed = V.ui && ((hit.id && [...V.ui.getEditors(idx)].find(e => e.annotationElementId === hit.id && !e.deleted)) || markAt(x, y));
    if (ed) {
      V.ui.setSelected(ed);
      if (!back || bar) showBar(ed);
      // (Put down by PDF.js as it finished switching: picked up again,
      // unless you've since put it down or picked up another.)
      switched.then(() => setTimeout(() => {
        if (V.tool !== 'select' || !V.ui || isPicked(ed) || V.ui.firstSelectedEditor || !ed.div || !ed.div.isConnected) return;
        V.ui.setSelected(ed);
        if (!back || bar) showBar(ed);
      }, 0));
      return;
    }
    await new Promise(r => setTimeout(r, 100));
  }
  if (V.tool === 'select' && V.fromRead) setTool(V.fromRead === true ? 'read' : V.fromRead);
  toast('That mark can\u2019t be edited here.', 3000);
}
function tapOnSelection(x, y) {
  const sel = getSelection();
  if (sel.isCollapsed || !sel.rangeCount) return false;
  return [...sel.getRangeAt(0).getClientRects()].some(q => x >= q.left - 4 && x <= q.right + 4 && y >= q.top - 4 && y <= q.bottom + 4);
}
(() => {
  const sc = $('#vScroll');
  let down = null;
  sc.addEventListener('pointerdown', ev => {
    down = V.tool === 'read' && V.ui && ev.button <= 0 && !ev.target.closest('.note-pin, .editToolbar, a')
      ? { x: ev.clientX, y: ev.clientY, t: Date.now() } : null;
  }, true);
  sc.addEventListener('pointerup', ev => {
    const d = down;
    down = null;
    if (!d || V.tool !== 'read' || LP.took) return;
    if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8 || Date.now() - d.t > 600) return;
    // (A tap on a selection is the selection's. One left elsewhere -- the
    // words just highlighted, say, which the iPad keeps selected until
    // after this tap -- doesn't stop it.)
    if (tapOnSelection(d.x, d.y)) return;
    // (A correction: its card.)
    if (proofTap(d.x, d.y)) return;
    const hit = readMarkAt(d.x, d.y);
    if (!hit) return;
    getSelection().removeAllRanges();
    // (With Related open, its card for the highlight's words: see related.js.)
    relPassageMark(hit);
    pickUpMark(hit, d.x, d.y);
  }, true);
})();


/* ---- note icons for comments */
// Every mark with a comment gets a note icon in the margin beside its
// column, level with the mark; tapping it opens the comment. Comments already in
// the PDF (from any app) come from the page's annotations; marks added or
// changed in this session come from PDF.js's editors, and take precedence.
const PIN_TYPES = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Ink', 'Text', 'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Caret', 'Stamp']);
const PINS = { annots: new Map(), geo: new Map(), timer: 0, fit: '', none: {} };
// (The comments beside the page, commentsview.js: what's in its margin
// isn't the page, so a press there starts nothing on it; and the pages fit
// the width it leaves them, which PDF.js takes from vScroll's clientWidth.)
(() => {
  const sc = $('#vScroll');
  Object.defineProperty(sc, 'clientWidth', { configurable: true, get() { return Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth').get.call(sc) - cmTaken(); } });
})();
function pinsReset() { PINS.annots = new Map(); PINS.geo = new Map(); PINS.none = {}; }
// Where a page's words are, in parts of its width and height: its lines
// (L), and its text's edges, less the odd thing outside them (a page
// number, a stamp up the side). Kept, as zooming doesn't change it.
function pinGeo(pv) {
  const key = pv.id + '/' + pv.viewport.rotation;
  if (!PINS.geo.has(key)) {
    const g = { L: [], left: 0.08, right: 0.92, done: false };
    PINS.geo.set(key, g);
    g.wait = pv.pdfPage.getTextContent().then(tc => {
      const vp = pv.pdfPage.getViewport({ scale: 1, rotation: pv.viewport.rotation }), W = vp.width, H = vp.height, bits = [];
      for (const it of tc.items) {
        const n = (it.str || '').trim().length, size = it.transform ? Math.hypot(it.transform[2], it.transform[3]) : 0;
        if (!n || !size) continue;
        const [a, b, , , x, y] = it.transform, k = Math.hypot(a, b) || 1;
        const p = vp.convertToViewportPoint(x, y), q = vp.convertToViewportPoint(x + a / k * it.width, y + b / k * it.width);
        if (Math.abs(q[1] - p[1]) > Math.abs(q[0] - p[0])) continue;
        bits.push({ x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y: p[1], size, n });
      }
      // (Words of a line together; a gap wider than a letter's height
      // is one between columns.)
      bits.sort((a, b) => a.y - b.y || a.x0 - b.x0);
      const rows = [];
      for (const b of bits) { const w = rows[rows.length - 1]; if (w && Math.abs(w[0].y - b.y) < b.size * 0.3) w.push(b); else rows.push([b]); }
      for (const w of rows) {
        w.sort((a, b) => a.x0 - b.x0);
        let l = null;
        for (const b of w) {
          if (l && b.x0 - l.x1 < Math.max(l.size, b.size) * 0.9) { l.x1 = Math.max(l.x1, b.x1); l.n += b.n; } else g.L.push(l = Object.assign({}, b));
        }
      }
      g.L.forEach(l => { l.x0 /= W; l.x1 /= W; l.y /= H; });
      const all = g.L.reduce((k, l) => k + l.n, 0), edge = (list, f) => { let k = 0; for (const l of list) { k += l.n; if (k > all * 0.03) return f(l); } return null; };
      if (all > 40) {
        g.left = edge(g.L.slice().sort((a, b) => a.x0 - b.x0), l => l.x0);
        g.right = edge(g.L.slice().sort((a, b) => b.x1 - a.x1), l => l.x1);
      }
    }).catch(() => {}).then(() => { g.done = true; });
  }
  return PINS.geo.get(key);
}
// The side a mark's on (b: its box, in parts of the page): the left, if the
// words near it are in two columns and it's within the left one.
function pinSide(g, b) {
  const near = g.L.filter(l => l.y > b.y0 - 0.1 && l.y < b.y1 + 0.1), all = near.reduce((k, l) => k + l.n, 0);
  let at = 0, least = Infinity;
  for (let x = 0.25; x <= 0.751; x += 0.01) {
    let over = 0, before = 0;
    for (const l of near) { if (l.x0 < x && l.x1 > x) over += l.n; else if (l.x1 <= x) before += l.n; }
    if (over < least && before > all * 0.12 && all - before - over > all * 0.12) { least = over; at = x; }
  }
  return at && least < all * 0.2 && b.x1 < at + 0.015 ? 'l' : 'r';
}
// Where one can go: beside the words, clear of the scroll bar and of the
// markup toolbar, at a side; at its mark's corner if neither margin has the
// room. (Left out of a margin on one page, it is on all of them, till the
// zoom or the toolbar changes.)
const PIN_W = 22;
const palBeside = () => { const p = $('#vPalette'), d = paletteDock(); return (d === 'left' || d === 'right') && !p.hidden && !p.classList.contains('leaving') ? d : ''; };
function pinFit() {
  const A = pageArea();
  return [palBeside(), A.W, A.L, A.R, V.viewer ? Math.round(V.viewer.currentScale * 100) : 0].join();
}
function pinPlacer(page, g) {
  const W = page.clientWidth, A = pageArea(), b = $('.v-body').getBoundingClientRect(), x = page.getBoundingClientRect().left + page.clientLeft - b.left;
  let lo = 2, hi = W - 2;
  // (Wider than the window, it's scrolled sideways: nothing to keep clear of.)
  if (W <= A.W - A.L - A.R + 4) {
    const p = $('#vPalette'), d = palBeside();
    lo = Math.max(lo, (d === 'left' ? p.offsetLeft + p.offsetWidth + 2 : A.L) - x);
    hi = Math.min(hi, (d === 'right' ? p.offsetLeft - 2 : A.W - A.R - (A.R ? 30 : 22) - 6) - x);
  }
  const l = Math.max(lo, g.left * W - PIN_W - 6), r = Math.min(hi - PIN_W, g.right * W + 6);
  const fits = { l: l + PIN_W <= g.left * W + 3, r: r >= g.right * W - 3 };
  return (side, m) => {
    const other = side === 'l' ? 'r' : 'l';
    if (!fits[side] && fits[other] && !PINS.none[side]) { PINS.none[side] = true; refreshAllPins(); }
    const s = fits[side] && !PINS.none[side] ? side : fits[other] ? other : fits[side] ? side : 'c';
    return { s, x: s === 'l' ? l : s === 'r' ? r : Math.max(lo, Math.min(hi - PIN_W, m.x1 * W - 8)) };
  };
}
// (The toolbar moved, put away or brought back, or the page area changed.)
function pinsFit() {
  if (!V.doc || !V.viewer) return;
  const f = pinFit();
  if (f === PINS.fit) return;
  PINS.fit = f; PINS.none = {};
  if ($('#vPages .note-pins')) refreshAllPins();
}
// A mark's box, in parts of its page.
function markBox(pv, ed, a) {
  const vp = pv.viewport;
  if (a) {
    const p = vp.convertToViewportPoint(a.rect[0], a.rect[1]), q = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
    return { x0: Math.min(p[0], q[0]) / vp.width, x1: Math.max(p[0], q[0]) / vp.width, y0: Math.min(p[1], q[1]) / vp.height, y1: Math.max(p[1], q[1]) / vp.height };
  }
  if (vp.rotation && ed.div && ed.div.isConnected) {
    const p = pv.div.getBoundingClientRect(), q = ed.div.getBoundingClientRect();
    if (q.width) return { x0: (q.left - p.left) / p.width, x1: (q.right - p.left) / p.width, y0: (q.top - p.top) / p.height, y1: (q.bottom - p.top) / p.height };
  }
  return { x0: ed.x || 0, x1: (ed.x || 0) + (ed.width || 0), y0: ed.y || 0, y1: (ed.y || 0) + (ed.height || 0) };
}
async function pageComments(pv) {
  const n = pv.id;
  if (!PINS.annots.has(n)) {
    PINS.annots.set(n, pv.pdfPage.getAnnotations().then(list => list.filter(a =>
      PIN_TYPES.has(a.subtype) && a.contentsObj && a.contentsObj.str && a.contentsObj.str.trim())).catch(() => []));
  }
  return PINS.annots.get(n);
}
const pinTop = (vp, a) => Math.min(vp.convertToViewportPoint(a.rect[0], a.rect[1])[1], vp.convertToViewportPoint(a.rect[2], a.rect[3])[1]);
// (A page's not drawn yet, read from the PDF.)
async function cmRead(n) {
  const page = await V.doc.getPage(n), vp = page.getViewport({ scale: 1 });
  return (await pageComments({ id: n, pdfPage: page })).filter(a => !proofKindOfAnnot(a))
    .map(a => ({ key: a.id, frac: pinTop(vp, a) / vp.height, text: a.contentsObj.str, annot: a, note: a.subtype === 'Text' })).sort((p, q) => p.frac - q.frac);
}
async function refreshPins(n) {
  const v = V.viewer;
  if (!v || !V.doc) return;
  const pv = v.getPageView(n - 1);
  if (!pv || !pv.pdfPage || !pv.div) return;
  const page = pv.div, idx = n - 1;
  let box = page.querySelector(':scope > .note-pins');
  const pins = [], cards = [];
  const eds = V.ui ? [...V.ui.getEditors(idx)] : [];
  const taken = new Set();
  const h = page.clientHeight || page.getBoundingClientRect().height;
  for (const ed of eds) {
    if (ed.annotationElementId) taken.add(ed.annotationElementId);
    // (A comment written or taken off: its toolbar's Comment with it.)
    const bar = ed.div && ed.div.querySelector(':scope > .editToolbar');
    if (bar) iconEditToolbar(bar);
    const text = commentText(ed);
    if (!text || ed.deleted || proofKindOfEd(ed)) continue;
    const note = isNoteEd(ed);
    cards.push({ key: cmKey(ed), frac: ed.y || 0, text, ed, note });
    if (!note) { const m = markBox(pv, ed); pins.push({ top: m.y0 * h, m, text, ed }); }
  }
  for (const a of await pageComments(pv)) {
    // (A correction's words are shown over it: see proof.js.)
    if (taken.has(a.id) || proofKindOfAnnot(a)) continue;
    const sec = page.querySelector(`.annotationLayer [data-annotation-id="${CSS.escape(a.id)}"]`);
    if (sec && (sec.hidden || sec.style.display === 'none')) continue;
    const top = pinTop(pv.viewport, a), note = a.subtype === 'Text';
    cards.push({ key: a.id, frac: top / (pv.viewport.height || h), text: a.contentsObj.str, annot: a, note });
    if (sec && note) continue;
    pins.push({ top, m: markBox(pv, null, a), text: a.contentsObj.str, annot: a });
  }
  cmFound(n, cards);
  if (!pins.length) { if (box) box.remove(); return; }
  const g = pinGeo(pv);
  if (!g.done) await g.wait;
  if (V.viewer !== v || !page.isConnected) return;
  const put = pinPlacer(page, g), W = page.clientWidth || 1;
  pins.forEach(p => Object.assign(p, put(pinSide(g, p.m), p.m)));
  box = page.querySelector(':scope > .note-pins');
  if (!box) { box = document.createElement('div'); box.className = 'note-pins'; page.appendChild(box); }
  // Pins that would overlap, on their side, are nudged down.
  pins.sort((p, q) => p.top - q.top);
  const last = { l: -Infinity, r: -Infinity, c: -Infinity };
  pins.forEach(p => { p.at = Math.max(2, Math.max(p.top - (p.s === 'c' ? 16 : 0), last[p.s] + 24) - 2); last[p.s] = p.at + 2; });
  box.replaceChildren(...pins.map(p => {
    const b = document.createElement('button');
    b.type = 'button';
    // (Its touch area taller, if the next isn't close.)
    b.className = 'note-pin ' + p.s + (pins.some(q => q !== p && q.s === p.s && Math.abs(q.at - p.at) < 42) ? ' close' : '');
    b.title = p.text.length > 200 ? p.text.slice(0, 200) + '\u2026' : p.text;
    b.setAttribute('aria-label', 'Comment: ' + b.title);
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z"/></svg>';
    b.style.left = (p.x / W * 100) + '%';
    b.style.top = (p.at / h * 100) + '%';
    b.style.setProperty('--c', cmColour(p));
    b._pin = p;
    return b;
  }));
}
function refreshAllPins() {
  clearTimeout(PINS.timer);
  PINS.timer = setTimeout(() => {
    document.querySelectorAll('#vPages .page[data-page-number]').forEach(p => {
      if (p.querySelector('.canvasWrapper canvas')) refreshPins(+p.dataset.pageNumber);
    });
  }, 120);
}
$('#vPages').addEventListener('click', async ev => {
  const b = ev.target.closest('.note-pin');
  if (!b) return;
  ev.stopPropagation();
  openPin(b._pin, +b.closest('.page').dataset.pageNumber - 1, b.getBoundingClientRect());
}, true);
async function openPin(p, idx, anchor) {
  if (p.ed) { openComment(p.ed, false, anchor); return; }
  // A comment in the PDF: PDF.js turns it into an editable mark in an
  // editing mode, so the comment tool is used to find it, and the tool
  // you had is put back when the comment closes.
  if (p.note) {
    let ed = null;
    for (let i = 0; i < 30 && !ed; i++) {
      const pv = V.viewer && V.viewer.getPageView(idx);
      ed = pv && pv.div && pv.div.querySelector('.canvasWrapper canvas') ? [...V.ui.getEditors(idx)].find(e => e.annotationElementId === p.annot.id) || await takeOverNote(pv.div, p.annot.id) : null;
      if (!ed) await new Promise(r => setTimeout(r, 100));
    }
    if (ed) openComment(ed, false, anchor); else toast('That note can\u2019t be opened here.', 3000);
    return;
  }
  if (V.tool !== 'comment') { if (V.toolBack == null) V.toolBack = V.tool; setTool('comment'); }
  for (let i = 0; i < 40; i++) {
    const ed = V.ui && [...V.ui.getEditors(idx)].find(e => e.annotationElementId === p.annot.id);
    if (ed) { openComment(ed, false, anchor); return; }
    await new Promise(r => setTimeout(r, 100));
  }
  if (V.toolBack != null) { const t = V.toolBack; V.toolBack = null; setTool(t); }
  toast('That comment can\u2019t be edited here.', 3000);
}
$('#vPages').addEventListener('pointerdown', ev => { if (ev.target.closest('.note-pin')) ev.stopPropagation(); }, true);

// Highlighting text: while dragging, the words show in the highlight
// colour as continuous bars, one per line (the browser's own selection is
// hidden, since it's drawn piece by piece, and in its own blue on iPad).
// The bars follow the selection at most once a frame. With the Pencil,
// which iPadOS doesn't let select web text, Linden makes the selection
// itself; either way PDF.js turns it into the highlight on release.
(() => {
  const sc = $('#vScroll'), preview = $('#hlPreview');
  let anchor = null, range = null, frame = 0, dragging = false, path = null;
  // A spot in the page's text (not a gap, or another page).
  const pageOfNode = n => n && (n.nodeType === 3 ? n.parentNode : n).closest && (n.nodeType === 3 ? n.parentNode : n).closest('.page');
  const textAt = (x, y, page) => {
    const c = caret(x, y);
    if (!c || !c.node || c.node.nodeType !== 3 || !c.node.parentNode.closest('.textLayer')) return null;
    return !page || pageOfNode(c.node) === page ? c : null;
  };
  const caret = (x, y) => {
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p && { node: p.offsetNode, offset: p.offset }; }
    const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    return r && { node: r.startContainer, offset: r.startOffset };
  };
  const rangeTo = focus => {
    const r = document.createRange();
    try {
      r.setStart(anchor.node, anchor.offset);
      r.setEnd(focus.node, focus.offset);
      if (r.collapsed) { r.setStart(focus.node, focus.offset); r.setEnd(anchor.node, anchor.offset); }
    } catch (err) { return null; }
    return r.collapsed ? null : r;
  };
  const inText = r => { const n = r.commonAncestorContainer; return !!(n && (n.nodeType === 3 ? n.parentNode : n).closest('.textLayer, .page')); };
  // The range's boxes joined into one bar per line.
  const bars = r => {
    const boxes = textRects(r).filter(b => b.width >= 1 && b.height >= 1)
      .sort((a, b) => a.top - b.top || a.left - b.left);
    const out = [];
    for (const b of boxes) {
      const line = out.find(l => Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top) > Math.min(l.bottom - l.top, b.height) * 0.5);
      if (line) {
        line.left = Math.min(line.left, b.left); line.right = Math.max(line.right, b.right);
        line.top = Math.min(line.top, b.top); line.bottom = Math.max(line.bottom, b.bottom);
      } else {
        out.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom });
      }
    }
    return joinLines(out);
  };
  const draw = () => {
    frame = 0;
    const r = range || (dragging && getSelection().rangeCount ? getSelection().getRangeAt(0) : null);
    let list = [];
    if (r && !r.collapsed) {
      TEXT_CLIP = path ? dragColumn(path) : null;
      try { list = bars(snapWords(r)); } finally { TEXT_CLIP = null; }
    }
    while (preview.children.length < list.length) preview.appendChild(document.createElement('div'));
    Array.from(preview.children).forEach((d, i) => {
      const b = list[i];
      d.hidden = !b;
      if (b) d.style.cssText = `left:${b.left - 1}px;top:${b.top}px;width:${b.right - b.left + 2}px;height:${b.bottom - b.top}px`;
    });
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(draw); };
  const active = () => V.tool === 'highlight' && MARK.hlMode === 'text';
  // Making a highlight longer: press on it (with the Pencil, a mouse, or a
  // finger where there's no Pencil) and drag over
  // more words; it grows to take them in, keeping its colour and comment.
  // Other text highlights it reaches (or comes up next to) are merged into
  // it, their comments too. A tap still selects it. One step for Undo.
  let ext = null;
  const hlSvg = (page, r) => Array.from(page.querySelectorAll('.canvasWrapper svg.highlight')).find(v => {
    const q = v.getBoundingClientRect();
    return Math.abs(q.left - r.left) < 3 && Math.abs(q.top - r.top) < 3 && Math.abs(q.width - r.width) < 3 && Math.abs(q.height - r.height) < 3;
  }) || null;
  // The first and last letters under a highlight.
  const hlEnds = (div, page) => {
    const r = div.getBoundingClientRect(), svg = hlSvg(page, r), path = svg && svg.querySelector('path');
    const vb = svg ? (svg.getAttribute('viewBox') || '0 0 1 1').split(/\s+/).map(Number) : null;
    const inside = (px, py) => !path || !path.isPointInFill || path.isPointInFill(new DOMPoint(vb[0] + (px - r.left) / r.width * vb[2], vb[1] + (py - r.top) / r.height * vb[3]));
    const rng = document.createRange();
    let first = null, last = null;
    for (const span of page.querySelectorAll('.textLayer span')) {
      const sr = span.getBoundingClientRect();
      if (sr.right < r.left || sr.left > r.right || sr.bottom < r.top || sr.top > r.bottom) continue;
      const node = span.firstChild;
      if (!node || node.nodeType !== 3) continue;
      for (let i = 0; i < node.length; i++) {
        rng.setStart(node, i); rng.setEnd(node, i + 1);
        const b = rng.getBoundingClientRect();
        if (b.width < 0.5 || !inside(b.left + b.width / 2, b.top + b.height / 2)) continue;
        if (!first) first = { node, offset: i };
        last = { node, offset: i + 1 };
      }
    }
    return first && { first, last, opacity: (svg && parseFloat(svg.getAttribute('fill-opacity'))) || 1 };
  };
  // The text highlights of one colour on a page that overlap a range or
  // sit next to it (nothing but spaces between); the range grows to take
  // them in. Highlights of other colours stay separate.
  const sameColour = (c1, c2) => {
    const a = hexRgb(c1 || '#FFFF98'), b = hexRgb(c2 || '#FFFF98');
    return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 60;
  };
  const between = (a, b) => {
    try { const g = document.createRange(); g.setStart(a.node, a.offset); g.setEnd(b.node, b.offset); return g.toString(); } catch (err) { return 'x'; }
  };
  const touching = (page, r, skip, colour) => {
    const out = [];
    for (let pass = 0, grew = true; grew && pass < 5; pass++) {
      grew = false;
      for (const o of V.ui.getEditors(+page.dataset.pageNumber - 1)) {
        if (o === skip || out.includes(o) || o.deleted || !o.div || !o.div.isConnected) continue;
        if (!o.div.classList.contains('highlightEditor') || o.div.classList.contains('free') || lineKindOfEd(o) || !sameColour(o.color, colour)) continue;
        const e = hlEnds(o.div, page);
        if (!e) continue;
        let a, b;
        try { a = r.comparePoint(e.first.node, e.first.offset); b = r.comparePoint(e.last.node, e.last.offset); } catch (err) { continue; }
        const rs = { node: r.startContainer, offset: r.startOffset }, re = { node: r.endContainer, offset: r.endOffset };
        if (a === 1 && between(re, e.first).trim()) continue;
        if (b === -1 && between(e.last, rs).trim()) continue;
        if (r.comparePoint(e.first.node, e.first.offset) < 0) r.setStart(e.first.node, e.first.offset);
        if (r.comparePoint(e.last.node, e.last.offset) > 0) r.setEnd(e.last.node, e.last.offset);
        out.push(o);
        grew = true;
      }
    }
    return out;
  };
  // One highlight over the range in place of the old ones (their comments
  // joined), as one step for Undo.
  const replaceWith = async (page, r, old, color, opacity) => {
    const idx = +page.dataset.pageNumber - 1, layer = V.ui.getLayer(idx);
    const boxes = layer ? toPdfBoxes(page, bars(r)) : [];
    if (!boxes.length) return null;
    const quads = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of boxes) {
      quads.push(b.xl, b.yt, b.xr, b.yt, b.xl, b.yb, b.xr, b.yb);
      x0 = Math.min(x0, b.xl); x1 = Math.max(x1, b.xr); y0 = Math.min(y0, b.yb); y1 = Math.max(y1, b.yt);
    }
    const piece = await layer.deserialize({
      annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: hexRgb(color || '#FFFF98'), opacity: opacity || 1,
      quadPoints: Float32Array.from(quads), boxes: null, pageIndex: idx, rect: [x0, y0, x1, y1], rotation: 0,
    });
    if (!piece) return null;
    const note = old.map(commentText).filter(Boolean).join('\n\n');
    old.forEach(o => o.remove());
    putMark(layer, piece);
    // (Smaller ones under it, of other colours, on top for a press too, as
    // they are to see: see hlGroup.)
    const over = piece.div && piece.div.getBoundingClientRect();
    if (over) for (const o of V.ui.getEditors(idx)) {
      const b = o !== piece && o.div && o.div.isConnected && o.div.classList.contains('highlightEditor') ? o.div.getBoundingClientRect() : null;
      if (b && b.width * b.height < over.width * over.height && b.right > over.left && b.left < over.right && b.bottom > over.top && b.top < over.bottom) o.div.style.zIndex = String((+piece.div.style.zIndex || 0) + 1);
    }
    if (note) { try { piece.comment = note; } catch (err) { /* keeps the old ones on Undo */ } }
    V.ui.addCommands({
      cmd: () => { old.forEach(o => o.remove()); putMark(layer, piece, true); },
      undo: () => { piece.remove(); old.forEach(o => putMark(layer, o, true)); },
      mustExec: false,
    });
    markDrawing();
    refreshPins(idx + 1);
    // Shown, not selected (as with a new highlight).
    setTimeout(() => { if (V.ui) V.ui.unselectAll(); }, 0);
    return piece;
  };
  const extend = (x, r) => replaceWith(x.page, r, [x.ed, ...touching(x.page, r, x.ed, x.ed.color)], x.ed.color, x.ends.opacity);
  // A new highlight over or next to others of its colour joins them.
  // True if it did (and PDF.js then makes nothing of the selection).
  const mergeNew = r => {
    if (!V.ui) return false;
    const pg = n => pageOf(n.nodeType === 3 ? n.parentNode : n);
    const page = pg(r.startContainer);
    if (!page || page !== pg(r.endContainer)) return false;
    const m = r.cloneRange(), hits = touching(page, m, null, MARK.hlColor);
    if (!hits.length) return false;
    const e = hlEnds(hits[0].div, page);
    V.newHighlight = false;
    replaceWith(page, m, hits, hits[0].color, e && e.opacity).catch(err => console.warn(err));
    return true;
  };
  // A new highlight over a range, one per page it crosses (Linden makes
  // it, rather than leaving a selection for PDF.js to highlight).
  const makeNew = (r, colour) => {
    const all = [];
    TEXT_SKIP = textSkip(r);
    try {
    for (const page of document.querySelectorAll('#vPages .page')) {
      if (!r.intersectsNode(page)) continue;
      const tl = page.querySelector('.textLayer');
      if (!tl) continue;
      const sub = r.cloneRange();
      try {
        if (r.comparePoint(tl, 0) === 0) sub.setStart(tl, 0);
        if (r.comparePoint(tl, tl.childNodes.length) === 0) sub.setEnd(tl, tl.childNodes.length);
      } catch (err) { continue; }
      if (!sub.collapsed && sub.toString().trim()) all.push(replaceWith(page, sub, [], colour || MARK.hlColor, 1).catch(err => { console.warn(err); return null; }));
    }
    } finally { TEXT_SKIP = null; }
    return all;
  };
  // (For a passage selected while reading: the first page's mark.)
  hlAcross = async (r, colour) => (await Promise.all(makeNew(r, colour))).find(Boolean) || null;
  sc.addEventListener('pointerdown', ev => {
    ext = null;
    if (V.tool !== 'highlight' || !V.ui) return;
    if (ev.pointerType !== 'pen' && (!active() || ev.button || (ev.pointerType === 'touch' && V.pencil))) return;
    // (Only with the highlighter set to the highlight's colour.)
    const pressed = ev.target.closest && ev.target.closest('.annotationEditorLayer > .highlightEditor');
    const pe = pressed && V.ui.getEditor(pressed.id);
    if (pe && (!sameColour(pe.color, MARK.hlColor) || lineKindOfEd(pe))) return;
    // (Not the highlight's toolbar, such as its colours, which PDF.js puts
    // inside the highlight: a tap there changes the colour.)
    if (ev.target.closest && ev.target.closest('.editToolbar, button')) return;
    const div = ev.target.closest && ev.target.closest('.annotationEditorLayer > .highlightEditor');
    if (!div || div.classList.contains('free')) return;
    const ed = V.ui.getEditor(div.id);
    if (ed) ext = { ed, div, page: div.closest('.page'), x: ev.clientX, y: ev.clientY, id: ev.pointerId, ends: null };
  }, true);
  // (The browser would start selecting the words, in its own blue.)
  document.addEventListener('selectstart', ev => { if (ext) ev.preventDefault(); }, true);
  sc.addEventListener('pointermove', ev => {
    if (!ext || ev.pointerId !== ext.id) return;
    // (Two fingers move the page; a finger held still selects.)
    if (PAN.used || LP.took) { ext = null; range = null; return; }
    ev.stopPropagation();
    if (!ext.ends) {
      if (Math.hypot(ev.clientX - ext.x, ev.clientY - ext.y) < 6) return;
      ext.ends = hlEnds(ext.div, ext.page);
      if (!ext.ends) { ext = null; return; }
      V.ui.unselectAll();
      getSelection().removeAllRanges();
      dragging = true;
      $('#viewer').classList.add('hl-drag');
    }
    const f = caret(ev.clientX, ev.clientY);
    if (!f || !f.node || !ext.page.contains(f.node) || !f.node.parentNode.closest('.textLayer')) return;
    const e = ext.ends, r = document.createRange();
    try {
      r.setStart(e.first.node, e.first.offset);
      r.setEnd(e.last.node, e.last.offset);
      const c = r.comparePoint(f.node, f.offset);
      if (c < 0) r.setStart(f.node, f.offset); else if (c > 0) r.setEnd(f.node, f.offset);
      // (Back within it: nothing to add.)
      range = c ? r : null;
    } catch (err) { return; }
    schedule();
  }, true);
  window.addEventListener('pointercancel', () => { ext = null; }, true);
  window.addEventListener('pointerup', ev => {
    const x = ext;
    ext = null;
    if (!x || !x.ends || !range || PAN.used || LP.took) return;
    ev.stopPropagation();
    extend(x, snapWords(range)).catch(err => console.warn(err));
  }, true);
  sc.addEventListener('pointerdown', ev => {
    anchor = null; range = null; dragging = false;
    if (!active() || (ev.pointerType === 'touch' && V.pencil)) return;
    // In text mode, a press on blank page (not on words) doesn't start a
    // freehand highlight, which is what PDF.js would otherwise do.
    if (blankOfText(ev.target)) ev.stopPropagation();
    // A press on a highlight of another colour starts a new highlight over
    // it (one of the same colour is made longer instead: see ext).
    const onHl = ev.target.closest && ev.target.closest('.annotationEditorLayer > .highlightEditor:not(.free)');
    if (onHl) {
      const ed = V.ui && V.ui.getEditor(onHl.id);
      if (!ed || (sameColour(ed.color, MARK.hlColor) && !lineKindOfEd(ed)) || ev.target.closest('.editToolbar')) return;
      ev.stopPropagation();
    } else if (!ev.target.closest('.textLayer')) return;
    dragging = true;
    // The Pencil, and a finger (no Pencil known), pick the words directly:
    // the iPad doesn't let the Pencil select web text, and a phone only
    // does after a long press.
    const direct = ev.pointerType === 'pen' || ev.pointerType === 'touch' || !!onHl;
    path = { minY: ev.clientY, maxY: ev.clientY, minX: ev.clientX, maxX: ev.clientX, page: ev.target.closest('.page'), pen: direct };
    // (Highlights let presses through now, so the words under them are found.)
    $('#viewer').classList.add('hl-drag');
    if (direct) {
      anchor = textAt(ev.clientX, ev.clientY);
      getSelection().removeAllRanges();
    }
  }, true);
  sc.addEventListener('pointermove', ev => {
    if (!dragging || !path) return;
    path.minY = Math.min(path.minY, ev.clientY); path.maxY = Math.max(path.maxY, ev.clientY);
    path.minX = Math.min(path.minX, ev.clientX); path.maxX = Math.max(path.maxX, ev.clientX);
    if ((ev.pointerType !== 'pen' && ev.pointerType !== 'touch') || !path.pen || LP.took) return;
    // The Pencil's selection: from where it first touched words to where
    // it is now, on that page or the next. (Over a gap between words the
    // browser can report a spot far off; those are skipped.)
    if (!anchor) { anchor = textAt(ev.clientX, ev.clientY, path.page); return; }
    const focus = textAt(ev.clientX, ev.clientY), on = focus && pageOfNode(focus.node).getBoundingClientRect();
    if (!focus || ev.clientY < on.top || ev.clientY > on.bottom) return;
    range = rangeTo(focus);
    schedule();
  }, true);
  // The mouse (and a finger): follow the browser's own selection.
  document.addEventListener('selectionchange', () => { if (dragging && !anchor && active()) schedule(); });
  const up = () => {
    const sel = getSelection();
    if (PAN.used || LP.took) {
      sel.removeAllRanges();
      anchor = null; range = null; dragging = false;
      Array.from(preview.children).forEach(d => { d.hidden = true; });
      $('#viewer').classList.remove('hl-drag');
      return;
    }
    let made = null;
    if (anchor && range) made = snapWords(range);
    else if (dragging && active() && sel.rangeCount && !sel.isCollapsed && inText(sel.getRangeAt(0))) made = snapWords(sel.getRangeAt(0));
    // Only text within reach of where you dragged, side to side (so lines
    // of the other column don't come along); and not a highlight that then
    // still runs well above or below where you dragged (a selection that
    // jumped): that's a mistake, not what you meant.
    TEXT_CLIP = path ? dragColumn(path) : null;
    try {
      if (made && path) {
        const bs = bars(made), hs = bs.map(b => b.bottom - b.top).sort((a, b) => a - b);
        const pad = Math.max(12, 1.5 * (hs[hs.length >> 1] || 0));
        if (!bs.length || bs.some(b => b.bottom < path.minY - pad || b.top > path.maxY + pad)) {
          made = null;
          toast('That highlight ran past where you dragged, so it wasn\u2019t made. Try again.', 3500);
        }
      }
      if (made) {
        sel.removeAllRanges();
        // (Over a page break, its pages' lines may still be being read.)
        const over = pagesOver(made), clip = TEXT_CLIP;
        if (over && !over.every(p => EDGES.doc === V.doc && EDGES.has(+p.dataset.pageNumber))) {
          edgesReady(over).then(() => { TEXT_CLIP = clip; try { makeNew(made); } finally { TEXT_CLIP = null; } });
        } else if (!mergeNew(made)) makeNew(made);
      } else if (dragging && active()) sel.removeAllRanges();
    } finally { TEXT_CLIP = null; }
    path = null;
    if (dragging && active()) holdScroll();
    anchor = null; range = null;
    if (!dragging) return;
    dragging = false;
    setTimeout(() => {
      if (dragging) return;
      Array.from(preview.children).forEach(d => { d.hidden = true; });
      $('#viewer').classList.remove('hl-drag');
    }, 120);
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
})();
// A finger with a tool on (and no Pencil) marks; it doesn't start the
// phone's own text selection. (But in a text box, or a comment beside the
// page, it does: to copy or paste there.)
let lastPointer = '', penAt = 0;
window.addEventListener('pointerdown', ev => { lastPointer = ev.pointerType; if (ev.pointerType === 'pen') penAt = Date.now(); }, true);
document.addEventListener('selectstart', ev => {
  const el = ev.target && (ev.target.nodeType === 3 ? ev.target.parentNode : ev.target);
  if (lastPointer === 'touch' && !V.pencil && V.tool !== 'read' && !$('#viewer').hidden && el && el.closest && el.closest('#vScroll') && !el.closest('.cm-col, input, textarea, [contenteditable="true"]')) ev.preventDefault();
}, true);
// With a tool on, PDF.js turns any text selection into a highlight -- one
// a finger's press makes on the iPad, say. Linden makes highlights itself
// (above), so PDF.js doesn't hear of selections then.
document.addEventListener('selectionchange', ev => {
  if (V.ui && V.tool !== 'read' && !$('#viewer').hidden) ev.stopImmediatePropagation();
});

/* ---- quoting: a passage selected while reading, copied with its citation */
// A passage selected in Read mode gets a small bar with Quote, which copies
// it as APA has it: "the passage" (Lee, 2026, p. 4), or, at 40 words or
// more, as a block quotation with the citation after it. The page is the
// journal's: from the PDF's own page labels, or the publication's page
// range lined up with the PDF (a cover page skipped), or the number printed
// at the top or foot of the page. A guess is marked, and can be changed.
const QUOTE = { el: null, sel: null, timer: 0, run: 0, down: new Set() };
const LIGATURES = { '\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl', '\ufb05': 'st', '\ufb06': 'st' };
function quoteText(raw) {
  let t = String(raw).replace(/\u00ad/g, '').replace(/[\ufb00-\ufb06]/g, c => LIGATURES[c])
    .replace(/(\p{L})[-\u2010]\s*\n\s*(\p{Ll})/gu, '$1$2')
    .replace(/\s+/g, ' ').trim();
  // (Quotation marks in the passage become single ones.)
  let open = false;
  t = t.replace(/[\u201c\u201d"]/g, c => c === '\u201c' ? '\u2018' : c === '\u201d' ? '\u2019' : ((open = !open) ? '\u2018' : '\u2019'));
  return t;
}
// Italic and bold, from the passage's own fonts: each span of a page's
// text layer is one of the page's text items (those with text), in order,
// and each item names its font. A font is italic or bold by its name
// ("MinionPro-It", "Times-BoldItalic", "AdvOT1234.BI") or its flags.
// Per page: an array, one {i, b} for each span.
const FONT_I = /italic|oblique|slant|-it$|-it[a-z]*$|\bit$|\.b?i$|-ital/i;
const FONT_B = /bold|black|heavy|semibold|demibold|-bd|\bbd$|\.bi?$|-sb$/i;
async function quoteFonts(n) {
  const cache = V.quoteFonts || (V.quoteFonts = new Map());
  if (cache.has(n)) return cache.get(n);
  let out = null;
  try {
    const page = await V.doc.getPage(n);
    await page.getOperatorList();
    const items = (await page.getTextContent({ includeMarkedContent: true })).items.filter(it => it.str);
    out = items.map(it => {
      let f = null;
      try { f = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName) : null; } catch (err) { /* none */ }
      const name = String((f && f.name) || '').replace(/^[A-Z]{6}\+/, '');
      return { i: !!(f && f.italic) || FONT_I.test(name), b: !!(f && (f.bold || f.black)) || FONT_B.test(name) };
    });
  } catch (err) { out = null; }
  cache.set(n, out);
  return out;
}
// The selection as letters, each with its style (0 plain, 1 italic, 2
// bold, 3 both), line ends as "\n"; then tidied as quoteText tidies.
async function quoteLetters(range) {
  const over = pagesOver(range);
  if (over) await edgesReady(over);
  const skip = over && textSkip(range);
  const pages = new Map(), spansOf = page => {
    if (!pages.has(page)) pages.set(page, [...page.querySelectorAll('.textLayer span')].filter(x => !x.classList.contains('markedContent') && !x.querySelector('span')));
    return pages.get(page);
  };
  const root = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentNode;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const out = [];
  let was = null;
  for (let node = walk.currentNode; node; node = walk.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    if (node.nodeType === 1) { if (node.tagName === 'BR') out.push({ c: '\n', s: 0 }); continue; }
    const span = node.parentElement && node.parentElement.closest('.textLayer span');
    const page = span && span.closest('.page');
    if (!page || !page.closest('#vPages') || (skip && skip.has(span))) continue;
    if (was && was !== page) out.push({ c: '\n', s: 0 });
    was = page;
    const from = node === range.startContainer ? range.startOffset : 0, to = node === range.endContainer ? range.endOffset : node.length;
    const fonts = await quoteFonts(+page.dataset.pageNumber), k = spansOf(page).indexOf(span), f = fonts && k >= 0 ? fonts[k] : null;
    const st = f ? (f.i ? 1 : 0) + (f.b ? 2 : 0) : 0;
    for (const c of node.data.slice(from, to)) out.push({ c, s: st });
  }
  // (The text of the pages, to tell a hyphenated word from a broken one.)
  const pageText = norm([...pages.keys()].map(pg => (pg.querySelector('.textLayer') || {}).innerText || '').join('\n'));
  return tidyLetters(out, pageText);
}
// The letters under a highlight, from its page as shown (null if it isn't
// drawn), each with its style, tidied just as a passage selected is.
async function markLetters(n, qp) {
  const page = document.querySelector('#vPages .page[data-page-number="' + n + '"]'), pv = V.viewer && V.viewer.getPageView(n - 1);
  const cw = page && page.querySelector('.canvasWrapper'), spans = page ? layerSpans(page) : [];
  if (!pv || !cw || !spans.length) return null;
  const fonts = await quoteFonts(n), o = cw.getBoundingClientRect(), boxes = [];
  if (!o.width || !page.isConnected) return null;
  for (let i = 0; i + 7 < qp.length; i += 8) {
    const ps = [0, 2, 4, 6].map(k => pv.viewport.convertToViewportPoint(qp[i + k], qp[i + k + 1])), xs = ps.map(p => p[0] + o.left), ys = ps.map(p => p[1] + o.top);
    boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  const all = [], rng = document.createRange();
  let last = null;
  spans.forEach((span, k) => {
    const sr = span.getBoundingClientRect(), cy = sr.top + sr.height / 2, node = span.firstChild;
    const on = boxes.filter(b => cy >= b[1] && cy <= b[3] && sr.right > b[0] && sr.left < b[2]);
    if (!on.length || !node || node.nodeType !== 3) return;
    const f = fonts && fonts[k], s = f ? (f.i ? 1 : 0) + (f.b ? 2 : 0) : 0;
    // (On another line, or apart on this one: a space between.)
    if (last && (Math.abs(last.cy - cy) > sr.height * 0.6 || sr.left < last.right - sr.height)) all.push({ c: '\n', s: 0, in: true });
    else if (last && sr.left - last.right > sr.height * 0.2) all.push({ c: ' ', s: 0, in: true });
    for (let i = 0; i < node.length; i++) {
      rng.setStart(node, i); rng.setEnd(node, i + 1);
      const b = rng.getBoundingClientRect(), x = b.left + b.width / 2;
      all.push({ c: node.data[i], s, in: on.some(q => x >= q[0] && x <= q[2]) });
    }
    last = { cy, right: sr.right };
  });
  const L = tidyLetters(snapEnds(all).filter(x => x.in), norm((page.querySelector('.textLayer') || {}).innerText || ''));
  return L.length ? L : null;
}
function tidyLetters(out, pageText) {
  // The tidying: soft hyphens out, ligatures spelled out, a word broken at
  // a line's end joined, spaces and line ends as single spaces, quotation
  // marks inside made single.
  let L = [];
  out.forEach((x, i) => {
    // (One at a line's end is a word broken there.)
    if (x.c === '\u00ad') { if (/^\s*$/.test((out[i + 1] || {}).c || '') && out.slice(i + 1, i + 3).some(y => y.c === '\n')) L.push({ c: '-', s: x.s }); return; }
    const lig = LIGATURES[x.c];
    if (lig) [...lig].forEach(c => L.push({ c, s: x.s })); else L.push(x);
  });
  const joined = [];
  for (let i = 0; i < L.length; i++) {
    if (/[-\u2010]/.test(L[i].c) && i > 0 && /\p{L}/u.test(L[i - 1].c)) {
      let j = i + 1;
      while (j < L.length && /[ \t]/.test(L[j].c)) j++;
      if (j < L.length && L[j].c === '\n') {
        j++;
        while (j < L.length && /\s/.test(L[j].c)) j++;
        if (j < L.length && /\p{Ll}/u.test(L[j].c)) {
          // (Kept, as "sense-data", when the page has the word so elsewhere.)
          let a = i - 1, b = j;
          while (a > 0 && /\p{L}/u.test(L[a - 1].c)) a--;
          while (b < L.length - 1 && /\p{L}/u.test(L[b + 1].c)) b++;
          const word = L.slice(a, i).map(x => x.c).join('') + '-' + L.slice(j, b + 1).map(x => x.c).join('');
          if (pageText.includes(norm(word))) joined.push(L[i]);
          i = j - 1;
          continue;
        }
      }
    }
    joined.push(L[i]);
  }
  L = [];
  joined.forEach(x => {
    if (/\s/.test(x.c)) { if (L.length && L[L.length - 1].c !== ' ') L.push({ c: ' ', s: L[L.length - 1].s }); return; }
    L.push(x);
  });
  // (No space before a comma or full stop; nothing left over at the start
  // from the sentence before.)
  L = L.filter((x, i) => !(x.c === ' ' && i && L[i + 1] && /[,.]/.test(L[i + 1].c) && /[\p{L}\p{N})\]\u2019\u201d]/u.test(L[i - 1].c) && !(L[i + 2] && /[.\d]/.test(L[i + 2].c))));
  while (L.length > 1 && (/[\s,;:)\]]/.test(L[0].c) || (L[0].c === '.' && L[1].c === ' '))) L.shift();
  while (L.length && /[\s(\[]/.test(L[L.length - 1].c)) L.pop();
  L.plain = L.map(x => x.c).join('');
  let open = false;
  L.forEach(x => { if (x.c === '\u201c') x.c = '\u2018'; else if (x.c === '\u201d') x.c = '\u2019'; else if (x.c === '"') x.c = (open = !open) ? '\u2018' : '\u2019'; });
  return L;
}
// Letters to HTML: runs of the same style in <i>, <b>.
function lettersHTML(L) {
  let html = '', run = '', st = -1;
  const flush = () => { if (!run) return; let h = esc(run); if (st & 1) h = '<i>' + h + '</i>'; if (st & 2) h = '<b>' + h + '</b>'; html += h; run = ''; };
  L.forEach(x => { const s = x.c === ' ' ? st : x.s; if (s !== st) { flush(); st = s; } run += x.c; });
  flush();
  return html;
}
// The printed numbers at the top or foot of a PDF page.
async function printedNumbers(n) {
  try {
    const page = await V.doc.getPage(n), h = page.view[3] - page.view[1];
    const items = (await page.getTextContent()).items;
    return items.filter(it => /^\d{1,4}$/.test((it.str || '').trim()) && (it.transform[5] > h * 0.86 || it.transform[5] < h * 0.12)).map(it => +it.str.trim());
  } catch (err) { return []; }
}
// The journal's page for a PDF page: {page, sure}.
async function printedPage(n) {
  const doc = V.doc, cache = V.quotePages || (V.quotePages = new Map());
  if (cache.has(n)) return cache.get(n);
  let out = null;
  if (V.pageLabels === undefined) V.pageLabels = await doc.getPageLabels().catch(() => null);
  const L = V.pageLabels;
  if (L && L.some((l, i) => l !== String(i + 1)) && /^(S?\d+|[ivxlcdm]+)$/i.test(L[n - 1] || '')) out = { page: L[n - 1], sure: true };
  const m = /^(\d+)\s*[-\u2013\u2014]+\s*(\d+)$/.exec(((V.entry && V.entry.f.pages) || '').trim());
  const start = m ? +m[1] : 0, count = m ? +m[2] - start + 1 : 0, N = doc.numPages;
  if (!out && m && N === count) out = { page: String(start + n - 1), sure: true };
  if (!out && m && N === count + 1 && n > 1) out = { page: String(start + n - 2), sure: true };
  if (!out) {
    const here = await printedNumbers(n);
    if (here.length) {
      const next = n < N ? await printedNumbers(n + 1) : [], prev = n > 1 ? await printedNumbers(n - 1) : [];
      const seq = here.find(x => next.includes(x + 1) || prev.includes(x - 1));
      out = seq != null ? { page: String(seq), sure: true } : here.length === 1 ? { page: String(here[0]), sure: false } : null;
    }
  }
  if (!out) out = { page: String(m ? start + n - 1 : n), sure: false };
  cache.set(n, out);
  return out;
}
// The selection, if it's a passage of the paper being read.
function quoteSelection() {
  if ($('#viewer').hidden || !V.doc || !V.entry || V.tool !== 'read') return null;
  const s = getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const r = s.getRangeAt(0), el = n => (n && n.nodeType === 3 ? n.parentNode : n);
  const a = el(r.startContainer), b = el(r.endContainer);
  if (!a || !b || !a.closest || !a.closest('#vPages .textLayer') || !b.closest('#vPages .page')) return null;
  const text = quoteText(s.toString());
  if (text.length < 2) return null;
  const pa = +a.closest('.page').dataset.pageNumber, pb = +b.closest('.page').dataset.pageNumber;
  return { text, from: Math.min(pa, pb), to: Math.max(pa, pb), rect: r.getBoundingClientRect(), range: r.cloneRange() };
}
// The pages' tone: light (as the PDF is), sepia (warm paper), dark (the
// page turned negative) or dark sepia (dark, in browns); and how warm
// (blue light cut, 0 to 100), with any of them. A layer over the page
// only: the PDF isn't changed. Kept for this device. The moon: a tap
// switches between the last two tones; resting the pointer on it (on a
// touch screen, holding it or its v) shows the choices.
const TONES = [['light', 'Light', '#ffffff'], ['sepia', 'Sepia', '#f4e6c8'], ['dark', 'Dark', '#111111'], ['darksepia', 'Dark sepia', '#1b1610']];
const TONE = { now: store.get('pageTone', store.get('darkPages', false) ? 'dark' : 'light'), prev: store.get('pageTonePrev', null), warm: +store.get('pageWarm', 0) || 0, t: 0, hide: 0, long: false };
const isDarkTone = t => t === 'dark' || t === 'darksepia';
function applyTone() {
  const v = $('#viewer'), t = TONE.now;
  v.classList.toggle('dark-pages', isDarkTone(t));
  v.classList.toggle('tone-sepia', t === 'sepia');
  v.classList.toggle('tone-darksepia', t === 'darksepia');
  // (One tint multiplied over each page: sepia's paper, and the warmth's
  // amber, mixed. See .tinted in the styles.)
  const base = t === 'sepia' ? [244, 230, 200] : [255, 255, 255], amber = [255, 168, 88], w = TONE.warm / 100 * 0.55;
  const tint = base.map((c, i) => Math.round(c * (1 - w) + amber[i] * w));
  v.classList.toggle('tinted', t === 'sepia' || TONE.warm > 0);
  v.style.setProperty('--page-tint', 'rgb(' + tint.join(',') + ')');
  $('#vDarkBtn').setAttribute('aria-pressed', String(t !== 'light'));
  $('#vDarkBtn').dataset.tone = t;
  const p = $('#vTone');
  if (p) p.querySelectorAll('[data-tone]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tone === t)));
}
function setTone(t) {
  if (t === TONE.now) return;
  TONE.prev = TONE.now; TONE.now = t;
  store.set('pageTone', t); store.set('pageTonePrev', TONE.prev); store.set('darkPages', isDarkTone(t));
  applyTone();
}
applyTone();
$('#vDarkBtn').addEventListener('click', () => {
  if (TONE.long) { TONE.long = false; return; }
  closeTone();
  setTone(TONE.prev && TONE.prev !== TONE.now ? TONE.prev : isDarkTone(TONE.now) ? 'light' : 'dark');
});
function closeTone() { TONE.hov = false; clearTimeout(TONE.hide); const p = $('#vTone'); if (p) p.remove(); $('#vToneMore').setAttribute('aria-expanded', 'false'); }
function openTone() {
  closeTone();
  const p = document.createElement('div');
  p.id = 'vTone';
  p.className = 'v-tone';
  p.setAttribute('role', 'dialog');
  p.setAttribute('aria-label', 'Page tone');
  p.innerHTML = `<div class="v-tone-h">Page tone</div><div class="v-tone-sw">` + TONES.map(([k, label, c]) =>
    `<button type="button" data-tone="${k}" aria-pressed="${k === TONE.now}"><i style="background:${c}"></i>${label}</button>`).join('') + `</div>` +
    `<label class="v-tone-warm"><span>Warmth</span><input type="range" min="0" max="100" step="5" value="${TONE.warm}" aria-label="Warmth (less blue light)"></label>`;
  document.body.appendChild(p);
  const r = $('#vDarkBtn').getBoundingClientRect();
  p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.left + r.width / 2 - p.offsetWidth / 2)) + 'px';
  p.style.top = (r.bottom + 6) + 'px';
  $('#vToneMore').setAttribute('aria-expanded', 'true');
  p.addEventListener('click', ev => { const b = ev.target.closest('[data-tone]'); if (b) setTone(b.dataset.tone); });
  p.querySelector('input').addEventListener('input', ev => { TONE.warm = +ev.target.value; store.set('pageWarm', TONE.warm); applyTone(); });
  p.addEventListener('pointerenter', () => clearTimeout(TONE.hide));
  p.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') TONE.hide = setTimeout(closeTone, 300); });
}
// (Resting on the moon or its v, the same.)
[$('#vDarkBtn'), $('#vToneMore')].forEach(b => b.addEventListener('pointerenter', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(TONE.hide);
  if (!$('#vTone')) { clearTimeout(TONE.t); TONE.t = setTimeout(() => { openTone(); TONE.hov = true; }, 350); }
}));
[$('#vDarkBtn'), $('#vToneMore')].forEach(b => b.addEventListener('pointerleave', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(TONE.t);
  TONE.hide = setTimeout(closeTone, 300);
}));
$('#vDarkBtn').addEventListener('pointerdown', ev => {
  if (ev.pointerType === 'mouse') return;
  TONE.long = false;
  clearTimeout(TONE.t);
  TONE.t = setTimeout(() => { TONE.long = true; openTone(); }, 450);
});
['pointerup', 'pointercancel', 'pointermove'].forEach(n => $('#vDarkBtn').addEventListener(n, ev => { if (ev.pointerType !== 'mouse' && (n !== 'pointermove' || !TONE.long)) clearTimeout(TONE.t); }));
$('#vDarkBtn').addEventListener('contextmenu', ev => { if (TONE.long || $('#vTone')) ev.preventDefault(); });
// (Shown by resting the pointer here: a click keeps it, not shuts it.)
$('#vToneMore').addEventListener('click', () => {
  clearTimeout(TONE.t);
  if ($('#vTone') && TONE.hov) { TONE.hov = false; return; }
  if ($('#vTone')) closeTone(); else openTone();
});
function toneMoreShown() { $('#vToneMore').hidden = false; }
coarseMQ.addEventListener('change', toneMoreShown);
toneMoreShown();
document.addEventListener('pointerdown', ev => { if ($('#vTone') && !ev.target.closest('#vTone, #vDarkBtn, #vToneMore')) closeTone(); }, true);
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('#vTone')) { ev.stopPropagation(); closeTone(); } }, true);
function hideQuote() { if (QUOTE.el) QUOTE.el.hidden = true; QUOTE.sel = null; }
// A passage highlighted (in a colour, or the highlighter's): the mark made,
// or null. PDF.js highlights a selection only in its highlighting mode, so
// that mode first, and back to reading after. (Add to notes, the Quote
// bar's colours, and a sticky on a passage.)
const CMT_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>';
// The passage selected, highlighted, and the comment box opened on it.
async function quoteComment() {
  const s = QUOTE.sel;
  if (!s || !gs) return;
  const at = s.range.getBoundingClientRect();
  hideQuote();
  keysSoon(at.left, at.bottom);
  const ed = await markRange(s.range);
  if (!ed) { toast('It couldn\u2019t be highlighted just now.', 2500); return; }
  COMMENT_MARKS.add(ed);
  openComment(ed, true);
}
/* ---- a passage over a page break: what's between its pages left out */
// The lines of a page that aren't its text: at its top and foot, a running
// head, page number, or notice of copyright or downloading ('edge'), and
// its footnotes ('note'). Known by coming again on the pages near it, by
// their wording, or by being in a margin; or, for footnotes, by smaller type at the foot with a
// note's number or sign. In doubt, a line is taken as text: one too many
// is seen, one missing may not be. {edge, note}: the places of their runs
// among the page's, as the text layer has them.
const EDGE_NOTICE = /\u00a9|\(c\)\s*(?:19|20)\d\d|copyright|all rights reserved|downloaded (?:from|by|on)|content downloaded|https?:\/\/|\bdoi\b|\bissn\b|terms (?:and|of|&)|creative commons|open access article|published (?:online )?by\b|cambridge core|jstor/i;
const EDGE_NUMBER = /^[\s\-\u2013\u2014|\[\]]*(?:p(?:age|\.)?\s*)?(?:\d{1,5}|[ivxlc]{1,7})(?:\s*(?:of|\/)\s*\d{1,5})?[\s\-\u2013\u2014|\[\]]*$/i;
const NOTE_START = /^\s*(?:\(?\d{1,3}\)?|[*\u2020\u2021\u00a7\u00b6]+)[.\s]*[\p{Lu}\u2018\u201c'"(]/u;
const edgeKey = t => t.toLowerCase().replace(/^[\d\s.,:;|\-\u2013\u2014]+|[\d\s.,:;|\-\u2013\u2014]+$/g, '').replace(/^[ivxlc]+\s+|\s+[ivxlc]+$/g, '').replace(/\s+/g, ' ').trim();
async function edgeLines(doc, n) {
  const cache = V.edgeLines || (V.edgeLines = new Map());
  if (!cache.has(n)) cache.set(n, (async () => {
    const page = await doc.getPage(n), [, y0, , y1] = page.view;
    const items = (await page.getTextContent({ includeMarkedContent: true })).items.filter(it => it.str);
    const rows = [], turned = [];
    items.forEach((it, i) => {
      if (!it.transform || !it.str.trim()) return;
      const [a, b, c, d, x, y] = it.transform, size = Math.hypot(c, d);
      if (Math.abs(b) > Math.abs(a) * 0.2 || a < 0) { turned.push(i); return; }
      // (A note's number, small and raised, is on its note's line.)
      let r = rows.find(q => Math.abs(q.y - y) < Math.max(q.size, size) * (Math.min(q.size, size) < Math.max(q.size, size) * 0.8 ? 0.7 : 0.45));
      if (!r) rows.push(r = { y, size: 0, parts: [] });
      if (size > r.size) { r.size = size; r.y = y; }
      r.parts.push({ i, x, end: x + (it.width || 0), size, str: it.str });
    });
    // (Two columns: hardly a line crosses the middle.)
    const all = rows.flatMap(r => r.parts), x0 = Math.min(...all.map(p => p.x)), x1 = Math.max(...all.map(p => p.end)), mid = (x0 + x1) / 2;
    const n2 = p => p.str.length, sum = f => all.filter(f).reduce((k, p) => k + n2(p), 0);
    const two = all.length > 20 && sum(p => p.x < mid - 8 && p.end > mid + 8) < sum(() => true) * 0.3 && sum(p => p.x >= mid - 8) > sum(() => true) * 0.25;
    const finish = r => {
      r.parts.sort((p, q) => p.x - q.x);
      r.text = r.parts.map((p, k) => (k && p.x - r.parts[k - 1].end > r.size * 0.15 ? ' ' : '') + p.str).join('').replace(/\s+/g, ' ').trim();
      // (Its type: that of most of its letters.)
      const by = new Map();
      r.parts.forEach(p => { const s = Math.round(p.size * 4) / 4; by.set(s, (by.get(s) || 0) + n2(p)); });
      r.type = [...by].sort((p, q) => q[1] - p[1])[0][0];
      return r;
    };
    rows.sort((p, q) => q.y - p.y).forEach(finish);
    return { rows, two, mid, y0, y1, count: items.length, strs: items.map(it => it.str.normalize('NFKC')), turned: turned.length < items.length / 2 ? turned : [], finish };
  })().catch(() => null));
  return cache.get(n);
}
const EDGES = new Map();
async function pageEdges(n) {
  const doc = V.doc;
  if (!doc || n < 1 || n > doc.numPages) return null;
  if (EDGES.doc !== doc) { EDGES.clear(); EDGES.doc = doc; V.edgeLines = new Map(); }
  if (EDGES.has(n)) return EDGES.get(n);
  const near = [];
  for (let k = Math.max(1, n - 4); k <= Math.min(doc.numPages, n + 4); k++) near.push(k);
  const got = await Promise.all(near.map(k => edgeLines(doc, k)));
  const at = k => got[near.indexOf(k)], me = at(n);
  if (!me || !me.rows.length || V.doc !== doc) return null;
  // (The text's type: the largest with a fair share of these pages.)
  const by = new Map();
  let chars = 0;
  got.forEach(p => { if (p) p.rows.forEach(r => { by.set(r.type, (by.get(r.type) || 0) + r.text.length); chars += r.text.length; }); });
  const body = Math.max(...[...by].filter(([, c]) => c >= chars * 0.2).map(([s]) => s), 0) || [...by].sort((p, q) => q[1] - p[1])[0][0];
  const edge = new Set(me.turned), note = new Set(), H = me.y1 - me.y0;
  const ends = (p, top) => (top ? p.rows.slice(0, 4) : p.rows.slice(-5));
  const nums = t => [/^\D{0,3}(\d{1,5})\b/.exec(t), /\b(\d{1,5})\D{0,3}$/.exec(t)].filter(Boolean).map(m => +m[1]);
  // (By its words alone, only if it's the outermost line, or set apart from
  // the text: a reference can have a web address, a line be just a year.)
  const steps = me.rows.slice(1).map((r, i) => me.rows[i].y - r.y).sort((p, q) => p - q), step = steps[steps.length >> 1] || 0;
  const isEdge = (r, top) => {
    const i = me.rows.indexOf(r), inner = me.rows[top ? i + 1 : i - 1], apart = !inner || Math.abs(inner.y - r.y) > step * 1.3;
    const outer = top ? !i : i === me.rows.length - 1;
    if ((outer || apart) && EDGE_NUMBER.test(r.text)) return true;
    if (apart && EDGE_NOTICE.test(r.text)) return true;
    const key = edgeKey(r.text), mine = nums(r.text);
    for (const k of near) {
      const p = k !== n && at(k);
      if (!p) continue;
      for (const q of ends(p, top)) {
        if (Math.abs((q.y - p.y0) - (r.y - me.y0)) > H * 0.02) continue;
        if (q.text === r.text && r.text.length < 90) return true;
        if (key.length >= 4 && edgeKey(q.text) === key) return true;
        if (apart && Math.abs(k - n) <= 2 && mine.length && r.text.length < 90 && nums(q.text).some(v => mine.includes(v - (k - n)))) return true;
      }
    }
    return false;
  };
  const gone = new Set();
  for (const top of [true, false]) {
    const rows = top ? me.rows.slice(0, 5) : me.rows.slice(-7).reverse();
    let upTo = -1;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], far = top ? (me.y1 - r.y) / H : (r.y - me.y0) / H;
      if (far > 0.16) break;
      if (isEdge(r, top)) upTo = i;
      // (A notice of several lines, in small type: up to its last known one.)
      else if (r.type > body * 0.93) break;
    }
    rows.slice(0, upTo + 1).forEach(r => { gone.add(r); r.parts.forEach(p => edge.add(p.i)); });
  }
  // Small type wholly in a margin, beside the text (a journal's funding and
  // dates, down the first page): where the text runs from and to is by most
  // of its own letters.
  const main = me.rows.flatMap(r => r.parts).filter(p => Math.abs(p.size - body) < body * 0.05), all = main.reduce((k, p) => k + p.str.length, 0);
  if (all > 300) {
    const from = q => { let k = 0; for (const p of main.slice().sort((a, b) => (q ? b.end - a.end : a.x - b.x))) { k += p.str.length; if (k > all * 0.04) return q ? p.end : p.x; } return 0; };
    const left = from(false), right = from(true);
    me.rows.forEach(r => r.parts.forEach(p => { if (p.size <= body * 0.93 && (p.end < left - 6 || p.x > right + 6)) edge.add(p.i); }));
  }
  // The footnotes, column by column: the small type at the foot.
  for (const col of me.two ? [0, 1] : [0]) {
    const lines = me.rows.filter(r => !gone.has(r)).map(r => {
      const parts = r.parts.filter(p => !edge.has(p.i) && (!me.two || (p.x + p.end) / 2 < me.mid === (col === 0)));
      return parts.length ? me.finish({ y: r.y, size: Math.max(...parts.map(p => p.size)), parts }) : null;
    }).filter(Boolean);
    let i = lines.length;
    while (i > 0 && lines[i - 1].type <= body * 0.93) i--;
    const block = lines.slice(i);
    if (!i || !block.length) continue;
    // (Small type without a note's number first, as a quotation set off:
    // the notes are what's under the widest space, if there is one.)
    let from = 0;
    if (!NOTE_START.test(block[0].text)) {
      const gaps = block.slice(1).map((r, k) => block[k].y - r.y), mid = gaps.slice().sort((p, q) => p - q)[gaps.length >> 1] || 0, wide = Math.max(...gaps, 0);
      if (wide > mid * 1.35) from = gaps.indexOf(wide) + 1;
    }
    // (Or going on from the page before, with a note's own number further
    // down: all of it, if set apart from the text; else from that note. A
    // list of references in small type has no such numbers.)
    let notes = block.slice(from);
    const numbered = r => (r.parts.length > 1 && /^\s*(?:\d{1,3}|[*\u2020\u2021])\s*$/.test(r.parts[0].str) && r.parts[0].size < r.type * 0.85) || /^\s*\d{1,3}\.?\s+[\p{Lu}\u2018\u201c]/u.test(r.text);
    if (!NOTE_START.test(notes[0].text)) {
      const k = notes.findIndex(numbered), above = lines[i + from - 1].y - notes[0].y;
      const gap = notes.slice(1).map((r, q) => notes[q].y - r.y).sort((p, q) => p - q)[(notes.length - 1) >> 1] || 0;
      notes = k < 0 ? [] : above > gap * 1.35 ? notes : notes.slice(k);
    }
    notes.forEach(r => r.parts.forEach(p => note.add(p.i)));
  }
  // (The spaces beside them, each a run of its own in some PDFs, as either
  // side of a title in italics.)
  for (const set of [edge, note]) {
    const near2 = (i, d) => { let k = i + d; while (me.strs[k] != null && !me.strs[k].trim()) k += d; return set.has(k); };
    me.strs.map((s, i) => (!s.trim() && (near2(i, -1) || near2(i, 1)) ? i : -1)).filter(i => i >= 0).forEach(i => set.add(i));
  }
  const out = { edge, note, count: me.count, strs: me.strs };
  EDGES.set(n, out);
  return out;
}
const pageOfText = n => { const el = n && (n.nodeType === 3 ? n.parentElement : n); return el && el.closest ? el.closest('#vPages .page') : null; };
const layerSpans = page => [...page.querySelectorAll('.textLayer span')].filter(x => !x.classList.contains('markedContent') && !x.querySelector('span'));
// The pages a range runs over, if more than one; and those pages' lines
// worked out, ready for textSkip.
function pagesOver(r) {
  const a = pageOfText(r.startContainer), b = pageOfText(r.endContainer);
  if (!a || !b || a === b) return null;
  const from = +a.dataset.pageNumber, to = +b.dataset.pageNumber;
  return [...document.querySelectorAll('#vPages .page')].filter(p => +p.dataset.pageNumber >= from && +p.dataset.pageNumber <= to);
}
const edgesReady = pages => Promise.all(pages.map(p => pageEdges(+p.dataset.pageNumber).catch(() => null)));
// The spans to leave out of a passage over a page break, or null. (One it
// starts or ends in is meant, with its like on that page.)
function textSkip(r) {
  const pages = pagesOver(r);
  if (!pages || EDGES.doc !== V.doc) return null;
  const out = new Set(), spanAt = n => { const el = n.nodeType === 3 ? n.parentElement : n; return el.closest('.textLayer span'); };
  for (const p of pages) {
    const e = EDGES.get(+p.dataset.pageNumber);
    if (!e) continue;
    const spans = layerSpans(p);
    if (spans.length !== e.count || spans.some((s, i) => s.textContent.normalize('NFKC') !== e.strs[i])) continue;
    const held = [[0, r.startContainer], [pages.length - 1, r.endContainer]].filter(([k]) => pages[k] === p).map(([, c]) => spans.indexOf(spanAt(c)));
    for (const set of [e.edge, e.note]) if (!held.some(i => set.has(i))) set.forEach(i => out.add(spans[i]));
  }
  return out.size ? out : null;
}
// (Got ready as a drag begins: the pages in view.)
$('#vScroll').addEventListener('pointerdown', () => {
  if (!V.doc) return;
  const v = $('#vScroll').getBoundingClientRect();
  setTimeout(() => edgesReady([...document.querySelectorAll('#vPages .page')].filter(p => { const b = p.getBoundingClientRect(); return b.bottom > v.top - 200 && b.top < v.bottom + 200; })), 0);
}, true);
// A copy (Cmd-C) of a passage over a page break: without what's between.
document.addEventListener('copy', ev => {
  const s = QUOTE.sel, now = s && s.letters && s.to !== s.from ? quoteSelection() : null;
  if (!now || !ev.clipboardData || now.range.compareBoundaryPoints(s.range.START_TO_START, s.range) || now.range.compareBoundaryPoints(s.range.END_TO_END, s.range)) return;
  ev.clipboardData.setData('text/plain', s.letters.plain);
  ev.preventDefault();
  ev.stopImmediatePropagation();
}, true);
// A passage running onto the next page (or pages): PDF.js highlights a
// selection on its first page only, so it's highlighted a page at a time,
// each page's part of it. (The mark returned: the first page's.)
function rangeByPage(range) {
  const pageOf = n => { const el = n && n.nodeType === 3 ? n.parentElement : n; return el && el.closest ? el.closest('#vPages .page') : null; };
  const a = pageOf(range.startContainer), b = pageOf(range.endContainer);
  if (!a || !b || a === b) return null;
  const from = +a.dataset.pageNumber, to = +b.dataset.pageNumber;
  const texts = pg => {
    const tl = pg.querySelector('.textLayer'), out = [];
    if (!tl) return out;
    const w = document.createTreeWalker(tl, NodeFilter.SHOW_TEXT, { acceptNode: t => t.data.trim() && !t.parentElement.closest('.endOfContent') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP });
    for (let t = w.nextNode(); t; t = w.nextNode()) out.push(t);
    return out;
  };
  return [...document.querySelectorAll('#vPages .page')].filter(pg => +pg.dataset.pageNumber >= from && +pg.dataset.pageNumber <= to).map(pg => {
    const ts = texts(pg), r = document.createRange();
    if (pg === a) r.setStart(range.startContainer, range.startOffset); else if (ts.length) r.setStart(ts[0], 0); else return null;
    if (pg === b) r.setEnd(range.endContainer, range.endOffset); else if (ts.length) r.setEnd(ts[ts.length - 1], ts[ts.length - 1].data.length); else return null;
    return r.collapsed || !r.toString().trim() ? null : r;
  }).filter(Boolean);
}
// The highlighter dragged over a page break: PDF.js highlights the part on
// the page the drag began on; the other pages' parts are highlighted after
// it, as for a passage selected.
window.addEventListener('pointerup', ev => {
  if (V.tool !== 'highlight' || MARK.markKind === 'free' || !V.ui || $('#viewer').hidden) return;
  const s = getSelection();
  if (!s || s.isCollapsed || !s.rangeCount || !$('#vPages').contains(s.anchorNode)) return;
  const range = s.getRangeAt(0).cloneRange(), parts = rangeByPage(range);
  if (!parts || parts.length < 2) return;
  const pg = n => { const el = n && n.nodeType === 3 ? n.parentElement : n; return el && el.closest ? el.closest('#vPages .page') : null; };
  const first = pg(s.anchorNode), colour = MARK.hlColor;
  setTimeout(async () => {
    for (const r of parts) if (pg(r.startContainer) !== first) await markRangeOn(r, colour);
    const sl = getSelection();
    if (sl) sl.removeAllRanges();
    marksLiveSoon();
  }, 120);
}, true);
async function markRange(range, colour) {
  const parts = rangeByPage(range);
  if (!parts || parts.length < 2) return markRangeOn(range, colour).then(ed => { marksLiveSoon(); return ed; });
  await edgesReady(pagesOver(range) || []);
  const first = await hlAcross(range, colour);
  marksLiveSoon();
  return first;
}
function markRangeOn(range, colour) {
  const ui = V.ui, T = V.lib && V.lib.AnnotationEditorType;
  if (!ui || !T || !V.viewer || !V.bus || typeof ui.highlightSelection !== 'function') return Promise.resolve(null);
  const el = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
  const page = el && el.closest && el.closest('.page'), idx = page ? +page.dataset.pageNumber - 1 : -1;
  const box = range.getClientRects()[0] || range.getBoundingClientRect();
  return new Promise(res => {
    const run = () => {
      V.borrowed = false;
      try {
        if (colour) V.bus.dispatch('switchannotationeditorparams', { source: null, type: V.lib.AnnotationEditorParamsType.HIGHLIGHT_COLOR, value: colour });
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        V.newHighlight = true;
        ui.highlightSelection('main_toolbar');
      } catch (err) { res(null); return; }
      // (The new one: PDF.js selects it as it's made. Else the highlight
      // over the passage's first line: not one not there before, as the
      // page's others are made afresh as the mode changes.)
      const made = ui.firstSelectedEditor || null;
      // (Back to reading.)
      setTimeout(() => { if (V.tool === 'read' && V.viewer && V.doc) { try { V.viewer.annotationEditorMode = { mode: T.NONE }; } catch (err) { /* later */ } } }, 300);
      // (The new one: on the passage's page, not there before.)
      const over = e => {
        if (!e.div || e.deleted || !e.div.classList.contains('highlightEditor')) return false;
        const r = e.div.getBoundingClientRect(), cx = box.left + box.width / 2, cy = box.top + box.height / 2;
        return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
      };
      let n = 0;
      const look = () => {
        const ed = made && !made.deleted ? made : idx >= 0 ? Array.from(ui.getEditors(idx)).reverse().find(over) : null;
        if (ed || ++n > 30) res(ed || null); else setTimeout(look, 50);
      };
      look();
    };
    if (V.viewer.annotationEditorMode !== T.HIGHLIGHT) {
      V.bus.on('annotationeditormodechanged', () => setTimeout(run, 0), { once: true });
      // (Reading, its highlighter borrowed for this one mark.)
      V.borrowed = true;
      try { V.viewer.annotationEditorMode = { mode: T.HIGHLIGHT }; } catch (err) { V.borrowed = false; res(null); }
    } else run();
  });
}
// A sticky note on a passage: highlighted, and its comment box open, as a
// highlight made with the sticky tool (left empty, it goes again).
async function stickyOn(sel) {
  if (!gs) return;
  hideQuote();
  const ed = await markRange(sel.range, MARK.hlColor);
  const s = getSelection();
  if (s) s.removeAllRanges();
  if (!ed) { toast('Couldn\u2019t put a note there.', 3000); return; }
  COMMENT_MARKS.add(ed);
  // (Once back to reading: see markRange.)
  setTimeout(() => openComment(ed, true), 350);
}
function quoteDismiss() {
  if (QUOTE.el && QUOTE.el.contains(document.activeElement)) document.activeElement.blur();
  hideQuote();
  const sel = getSelection();
  if (sel) sel.removeAllRanges();
}
async function showQuote() {
  const sel = quoteSelection();
  if (!sel) { hideQuote(); return null; }
  const my = ++QUOTE.run;
  const [p1, p2] = await Promise.all([printedPage(sel.from), sel.to !== sel.from ? printedPage(sel.to) : null]);
  // (Its italics and bold, worked out now: the copy itself has to be at
  // once, on the click.)
  const L = await quoteLetters(sel.range).catch(() => null);
  if (my !== QUOTE.run) return null;
  if (L && L.length) { sel.letters = L; sel.text = L.map(x => x.c).join(''); }
  if (!QUOTE.el) {
    QUOTE.el = document.createElement('div');
    QUOTE.el.className = 'quote-bar';
    QUOTE.el.innerHTML = `<button type="button" class="quote-go" title="Copy the passage as a quotation, with its citation (${esc(keyHint('quote'))})">${ICON.quote}<span>Quote</span></button>` +
      `<label class="quote-pg"><span>p.</span><input type="text" inputmode="numeric" autocomplete="off" aria-label="Page" readonly></label>` +
      // (Highlight it, in one of the highlighter's colours.)
      `<span class="quote-hl" role="group" aria-label="Highlight">` + swOf('hl').map(([n, c]) => `<button type="button" data-qhl="${c}" title="Highlight: ${n}" aria-label="Highlight ${n.toLowerCase()}" style="--sw:${c}"></button>`).join('') + `</span>` +
      `<button type="button" class="quote-note" title="Add to notes, as a quotation with its page (and highlight it)">${NOTE_ICON}<span>Add to notes</span></button>` +
      // (With a draft's report open, the button above adds to the report;
      // this one to your own notes on the draft.)
      `<button type="button" class="quote-note quote-mine" title="Add to your own notes on this draft, not the report (and highlight it)" hidden>${NOTE_ICON}<span>To my notes</span></button>` +
      // (Highlighted, with a comment on it: the comment box opened.)
      `<button type="button" class="quote-cmt" title="Highlight it and add a comment">${CMT_ICON}<span>Comment</span></button>` +
      // (A reference selected, in the paper's bibliography say: looked up,
      // to add to the library. See related.js.)
      `<button type="button" class="quote-add" title="Look this reference up, to add it to your library" hidden>${ICON.plus}<span>Add to library</span></button>`;
    QUOTE.el.querySelector('.quote-go').addEventListener('click', quoteCopy);
    QUOTE.el.querySelector('.quote-add').addEventListener('click', () => { if (QUOTE.sel) refFind(QUOTE.sel); });
    QUOTE.el.querySelector('.quote-note').addEventListener('click', () => rnAddQuote());
    QUOTE.el.querySelector('.quote-mine').addEventListener('click', () => rnAddQuote(true));
    QUOTE.el.querySelector('.quote-cmt').addEventListener('click', quoteComment);
    QUOTE.el.querySelector('.quote-hl').addEventListener('click', ev => {
      const b = ev.target.closest('[data-qhl]'), sel = QUOTE.sel;
      if (!b || !sel) return;
      MARK.hlColor = b.dataset.qhl; store.set('hlColor', MARK.hlColor); useColour('hl', MARK.hlColor); updateCursors();
      hideQuote();
      markRange(sel.range, MARK.hlColor).then(() => { const s = getSelection(); if (s) s.removeAllRanges(); });
    });
    // (Pressing in the bar keeps the selection.) The page box can be
    // written in only once pressed: otherwise the iPad's Scribble takes a
    // Pencil passing near it for handwriting.
    QUOTE.el.addEventListener('pointerdown', ev => {
      const inp = ev.target.closest('input');
      if (!inp) { ev.preventDefault(); return; }
      if (inp.readOnly) { inp.readOnly = false; setTimeout(() => { inp.focus(); inp.select(); }, 0); }
    });
    QUOTE.el.querySelector('input').addEventListener('blur', ev => { ev.target.readOnly = true; });
    QUOTE.el.querySelector('input').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); quoteCopy(); } });
    // (Wide enough for what's typed: 327-345, say.)
    QUOTE.el.querySelector('input').addEventListener('input', ev => { ev.target.size = Math.max(3, ev.target.value.length + 1); });
    document.body.appendChild(QUOTE.el);
  }
  QUOTE.sel = sel;
  QUOTE.el.querySelector('.quote-note').hidden = !gs || !notesEntry();
  QUOTE.el.querySelector('.quote-mine').hidden = !gs || !notesEntry() || !rpShown();
  QUOTE.el.querySelector('.quote-cmt').hidden = !gs;
  QUOTE.el.querySelector('.quote-hl').hidden = !gs || !V.ui;
  QUOTE.el.querySelector('.quote-add').hidden = !gs || $('#addBtn').hidden || !refLike(sel.text, sel.from);
  // (Another passage chosen: the last copy's tidying up is called off.)
  const go = QUOTE.el.querySelector('.quote-go');
  if (go.classList.contains('done') && QUOTE.copied !== sel.text) { clearTimeout(QUOTE.doneT); go.classList.remove('done'); go.innerHTML = ICON.quote + '<span>Quote</span>'; }
  const page = p2 && p2.page !== p1.page ? p1.page + '\u2013' + p2.page : p1.page, sure = p1.sure && (!p2 || p2.sure);
  const inp = QUOTE.el.querySelector('input');
  inp.value = page;
  inp.size = Math.max(3, page.length + 1);
  QUOTE.el.classList.toggle('unsure', !sure);
  QUOTE.el.querySelector('.quote-pg').title = sure ? 'The journal\u2019s page (click to change it)' : 'Guessed page: check it';
  QUOTE.el.querySelectorAll('[data-qhl]').forEach(b => { const base = hlBaseOfHex(b.dataset.qhl) || 'Highlight', l = hlLabel(base); b.title = 'Highlight: ' + hlShown(base); b.setAttribute('aria-label', 'Highlight ' + l); });
  QUOTE.el.hidden = false;
  // (With a draft's report open, a passage goes there: said so.)
  const qn = QUOTE.el.querySelector('.quote-note');
  if (qn) { qn.querySelector('span').textContent = toNotesWord(); qn.title = toNotesWord() + ', as a quotation with its page (and highlight it)'; }
  // Where the selecting ended: the point lifted from (a drag's end), else
  // the end of the selection (made with the keys, say). Just below it, so
  // the passage isn't covered (and iOS's own menu, above, isn't either);
  // above it when there's no room below.
  const w = QUOTE.el.offsetWidth, h = QUOTE.el.offsetHeight;
  const touch = lastPointer === 'touch' || coarseMQ.matches;
  const up = QUOTE.up && Date.now() - QUOTE.up.at < 3000 ? QUOTE.up : null;
  const ends = sel.range.getClientRects(), last = ends.length ? ends[ends.length - 1] : sel.rect;
  const x = up ? up.x : last.right, yTop = up ? up.y - 10 : last.top, yBottom = up ? up.y + 14 : last.bottom;
  let top = yBottom + (touch ? 10 : 6);
  if (top + h > innerHeight - 8) top = Math.max(8, yTop - h - 6);
  QUOTE.el.style.top = top + 'px';
  QUOTE.el.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
  // (With Related open, its card for the passage: see related.js.)
  relPassage(sel.text, 'Highlight');
  return sel;
}
// A passage quoted: "the passage" (Lee, 2026, p. 4), its citation in your
// citation style (as here, APA's; see cite.js); at 40
// words or more, a block quotation (no quotation marks, the citation after
// its end). Plain text only, so it takes on the document's own font and
// colour where it's pasted (formatted text came into Word with a colour of
// its own: invisible on a dark page).
function quoteWith(passage, pg) {
  pg = String(pg || '').trim().replace(/-+/g, '\u2013');
  // (In your citation style, the page its way: see cite.js.)
  const cite = citeInText(V.entry, pg).text;
  const block = passage.split(/\s+/).length >= 40;
  return { cite, block, text: block ? passage + ' ' + cite : '\u201c' + passage.replace(/[.,;:]+$/, '') + '\u201d ' + cite };
}
function quoteHTML(letters, block, cite) {
  if (!letters) return null;
  const L = letters.slice();
  if (!block) while (L.length && /[.,;:]/.test(L[L.length - 1].c)) L.pop();
  return block ? '<p style="margin:0 0 0 0.5in">' + lettersHTML(L) + ' ' + esc(cite) + '</p>' : '\u201c' + lettersHTML(L) + '\u201d ' + esc(cite);
}
function quoteCopy() {
  const s = QUOTE.sel;
  if (!s || !V.entry) return;
  const { cite, block, text } = quoteWith(s.text, QUOTE.el.querySelector('input').value);
  // Formatted too: the passage's italics and bold (in black: see copy).
  const html = quoteHTML(s.letters, block, cite);
  QUOTE.copied = s.text;
  copy(text, block ? 'Copied the block quotation, with its citation' : 'Copied the quotation, with its citation', html);
  // (The button says so for a moment; then the bar and the selection go.)
  const go = QUOTE.el.querySelector('.quote-go');
  go.innerHTML = ICON.check + '<span>Copied</span>';
  go.classList.add('done');
  clearTimeout(QUOTE.doneT);
  if (quoteEditing()) document.activeElement.blur();
  QUOTE.doneT = setTimeout(() => {
    go.innerHTML = ICON.quote + '<span>Quote</span>';
    go.classList.remove('done');
    // (Only if it's still that passage: not one chosen meanwhile.)
    const now = quoteSelection();
    if (now && now.text !== s.text) return;
    hideQuote();
    const sel = getSelection();
    if (sel) sel.removeAllRanges();
  }, 900);
}
// (Typing in the page field moves the browser's selection there: the bar
// and the passage it had stay.)
const quoteEditing = () => !!(QUOTE.el && !QUOTE.el.hidden && QUOTE.el.contains(document.activeElement));
// (Where a drag or press over the paper ended, to put the bar there.)
// (Not while the passage is still being chosen, with a press down on the
// paper: the bar would come up under the Pencil or finger. It comes when
// it's lifted.)
document.addEventListener('pointerdown', ev => {
  if (ev.target && ev.target.closest && ev.target.closest('#vPages')) QUOTE.down.add(ev.pointerId);
}, true);
['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, ev => {
  if (!QUOTE.down.delete(ev.pointerId)) return;
  if (n === 'pointerup') QUOTE.up = { x: ev.clientX, y: ev.clientY, at: Date.now() };
  if (!QUOTE.down.size && !$('#viewer').hidden && !quoteEditing()) { clearTimeout(QUOTE.timer); QUOTE.timer = setTimeout(showQuote, 150); }
}, true));
document.addEventListener('selectionchange', () => {
  if ($('#viewer').hidden || quoteEditing()) return;
  clearTimeout(QUOTE.timer);
  if (QUOTE.el && !QUOTE.el.hidden && !quoteSelection()) hideQuote();
  if (QUOTE.down.size) { if (QUOTE.el) QUOTE.el.hidden = true; return; }
  QUOTE.timer = setTimeout(showQuote, 250);
});
$('#vScroll').addEventListener('scroll', () => {
  if (!QUOTE.el || QUOTE.el.hidden || quoteEditing()) return;
  QUOTE.up = null;
  QUOTE.el.hidden = true;
  clearTimeout(QUOTE.timer);
  QUOTE.timer = setTimeout(showQuote, 300);
}, { passive: true });

/* ---- marks: the toolbar on a tap; drawings moved with a long press */
// A mark's toolbar (colour, comment, delete) shows only when you tap the
// mark, not when it's made or picked up otherwise. A long press on a
// drawing (the Pencil, a finger or the mouse, held still for a moment)
// picks it up to move; lift to put it down (one step for Undo). With the
// pen, a stroke can start on an old drawing (only a press on its line, held
// or tapped, is about the drawing).
const LP = { took: false, hold: 450 };
// Put down whatever's selected (as a tap on empty page does); back to
// reading if it was picked up with no tool on.
function putDown() {
  showBar(null);
  if (!V.ui) return;
  V.ui.unselectAll();
  if (V.tool === 'select' && V.fromRead) setTool(V.fromRead === true ? 'read' : V.fromRead);
}
// (A drawing picked up has its box at once, to move, size or turn it, as a
// text box has.)
const INK_BAR = { div: null, t: 0 };
function showBar(ed) {
  document.querySelectorAll('#vPages .bar-on').forEach(d => d.classList.remove('bar-on'));
  document.querySelectorAll('#vPages .ll-boxed').forEach(d => d.classList.remove('ll-boxed'));
  document.querySelectorAll('#vPages .ll-picking').forEach(d => d.classList.remove('ll-picking'));
  if (!ed || !ed.div) return;
  ed.div.classList.add('bar-on');
  paletteState();
  const tb = ed.div.querySelector(':scope > .editToolbar');
  // (On a draft, where it can go changes, as its report is opened or the
  // mark is quoted in it: looked at again each time.)
  if (tb && V.entry && V.entry.review && tb.querySelector('.ll-mq')) {
    tb.querySelectorAll('.ll-mq').forEach(b => b.remove());
    markQuoteButtons(tb);
  }
  if (!isInk(ed)) return;
  ed.div.classList.add('ll-boxed'); inkTurnKnob(ed.div);
  if (tb) barUnder(tb, ed.div);
  INK_BAR.div = ed.div; INK_BAR.t = Date.now();
}
// A second tap on a drawing just given its toolbar: a double tap.
const inkTwice = div => !!div && INK_BAR.div === div && Date.now() - INK_BAR.t < 500;
// How near a point is to a drawing's line (px); Infinity if not drawn.
// Points along a drawn line, in its SVG's own units, measured once per
// shape (measuring along a path is slow on the iPad) and kept until the
// shape changes. Placing them on screen is then just arithmetic.
const PATH_PTS = new WeakMap();
function pathPoints(svg) {
  const shape = svg && svg.querySelector('path');
  if (!shape || !shape.getTotalLength) return null;
  const d = shape.getAttribute('d'), had = PATH_PTS.get(shape);
  if (had && had.d === d) return had;
  const vb = (svg.getAttribute('viewBox') || '0 0 1 1').split(/\s+/).map(Number);
  const len = shape.getTotalLength(), n = Math.min(300, Math.max(12, Math.round(len / 5))), xs = new Float32Array(n + 1), ys = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) { const p = shape.getPointAtLength(len * i / n); xs[i] = p.x; ys[i] = p.y; }
  const out = { d, vb, xs, ys };
  PATH_PTS.set(shape, out);
  return out;
}
// The closest a line comes to a point, on screen (r: the SVG's box).
function pathDistance(pp, r, x, y) {
  const sx = r.width / pp.vb[2], sy = r.height / pp.vb[3];
  let best = Infinity;
  for (let i = 0; i < pp.xs.length; i++) {
    const dx = r.left + (pp.xs[i] - pp.vb[0]) * sx - x, dy = r.top + (pp.ys[i] - pp.vb[1]) * sy - y;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
// The SVG PDF.js draws a mark's shape with (its box matches the mark's).
function drawnSvg(page, r, sel) {
  for (const v of page.querySelectorAll(sel || '.canvasWrapper svg.draw')) {
    const q = v.getBoundingClientRect();
    if (Math.abs(q.left - r.left) < 3 && Math.abs(q.top - r.top) < 3 && Math.abs(q.width - r.width) < 3 && Math.abs(q.height - r.height) < 3) return v;
  }
  return null;
}
function strokeDistance(div, x, y) {
  const r = div.getBoundingClientRect(), page = div.closest('.page');
  if (!page || x < r.left - 30 || x > r.right + 30 || y < r.top - 30 || y > r.bottom + 30) return Infinity;
  const pp = pathPoints(drawnSvg(page, r));
  // (No line found to measure: not taken as a press on it, or pressing
  // anywhere in its box would pick the drawing up instead of drawing.)
  if (!pp) return Infinity;
  return pathDistance(pp, r, x, y);
}
// The drawing under a point (on its line, within reach).
function drawingAt(x, y, reach) {
  if (!V.ui) return null;
  let best = null, bestD = reach;
  document.querySelectorAll('#vPages .annotationEditorLayer > .inkEditor').forEach(div => {
    const d = strokeDistance(div, x, y);
    if (d <= bestD) { const ed = V.ui.getEditor(div.id); if (ed && !ed.deleted) { best = ed; bestD = d; } }
  });
  return best;
}
(() => {
  const sc = $('#vScroll');
  let g = null, replaying = false, frame = 0;
  const moved = (ev, lim) => Math.hypot(ev.clientX - g.x, ev.clientY - g.y) > lim;
  // A drag that starts on a drawing mustn't turn into a scroll of the page
  // (which ends the drag on the iPad). Each drawing gets its own handler
  // for that, so touches elsewhere scroll as freely as ever.
  const armed = new WeakSet();
  const arm = el => {
    if (armed.has(el)) return;
    armed.add(el);
    el.addEventListener('touchmove', ev => { if (g && (g.dragging || g.lifting)) ev.preventDefault(); }, { passive: false });
  };
  const DRAWINGS = '.annotationEditorLayer > .inkEditor, .annotationLayer section.inkAnnotation';
  new MutationObserver(list => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches(DRAWINGS)) arm(n);
      n.querySelectorAll && n.querySelectorAll(DRAWINGS).forEach(arm);
    }
  }).observe($('#vPages'), { childList: true, subtree: true });
  // The drawing follows the pointer once a frame (not at every touch event).
  const follow = () => {
    frame = 0;
    if (!g || !g.dragging) return;
    V.ui.dragSelectedEditors(g.cx - g.lx, g.cy - g.ly);
    g.lx = g.cx; g.ly = g.cy;
  };
  // No text selection while a drawing is pressed on or moved (the iPad
  // starts one on a long press, and dragging would stretch it over the page).
  const noSelect = on => { $('#viewer').classList.toggle('lp-hold', on); if (on) getSelection().removeAllRanges(); };
  document.addEventListener('selectstart', ev => { if (g && !g.drawing) ev.preventDefault(); }, true);
  // The pen: the press becomes the start of a stroke after all.
  const draw = () => {
    g.drawing = true;
    const layer = g.div.closest('.annotationEditorLayer');
    replaying = true;
    try {
      layer.dispatchEvent(new PointerEvent('pointerdown', { clientX: g.x, clientY: g.y, pointerId: g.id, pointerType: g.type, isPrimary: true, button: 0, buttons: 1, pressure: 0.5, bubbles: true, cancelable: true }));
    } finally { replaying = false; }
  };
  // Picked up: follow the pointer.
  const lift = ed => {
    if (!g || !ed) return;
    LP.took = true;
    getSelection().removeAllRanges();
    V.ui.setSelected(ed);
    showBar(null);
    if (isInk(ed)) { ed.div.classList.add('ll-boxed'); inkTurnKnob(ed.div); }
    g.held = ed;
    V.ui.setUpDragSession();
    g.dragging = true;
    g.lifting = false;
    // From where it was pressed: it catches up with any move made while it
    // was being picked up.
    g.lx = g.x; g.ly = g.y;
    follow();
    noSelect(true);
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) { /* fine */ } }
  };
  const hold = async () => {
    if (!g) return;
    LP.took = true;
    const my = g;
    if (g.ed) { lift(g.ed); return; }
    // No tool, or another one: pick the drawing up with the select tool
    // (which takes a moment; moves meanwhile are kept, not taken as a
    // scroll).
    g.lifting = true;
    const back = V.tool;
    await pickUpMark(g.hit, g.x, g.y, back);
    // Let go before it was picked up: put it straight down.
    if (g !== my) { if (V.tool === 'select' && V.fromRead) putDown(); return; }
    if (V.tool !== 'select') { g = null; return; }
    lift(V.ui && [...(V.ui.getEditors(+g.hit.page.dataset.pageNumber - 1) || [])].find(e => isPicked(e)));
  };
  sc.addEventListener('pointerdown', ev => {
    if (replaying) return;
    LP.took = false;
    g = null;
    if (ev.button > 0 || !V.ui || $('#viewer').hidden) return;
    // (Not the toolbar, a comment icon, a link, or a selected mark's resize
    // handles.)
    if (ev.target.closest('.editToolbar, .note-pin, a, button, .resizer')) return;
    if (ev.pointerType === 'touch' && V.pencil && V.tool !== 'read') return;
    const x = ev.clientX, y = ev.clientY;
    const base = { x, y, cx: x, cy: y, id: ev.pointerId, type: ev.pointerType, t: Date.now() };
    if (V.tool === 'pen') {
      const div = ev.target.closest('.annotationEditorLayer > .inkEditor');
      if (!div) return;
      // (One with its box: PDF.js moves it, wherever in the box it's pressed.)
      if (div.classList.contains('ll-boxed') && div.classList.contains('selectedEditor')) return;
      // PDF.js would pick up the old drawing wherever its box is pressed;
      // only a press on its line is about the drawing, anywhere else draws.
      ev.stopPropagation(); ev.preventDefault();
      // (Right on its line, not just near: a dot or a full stop added to a
      // word later is drawn, not taken for a tap on the word.)
      // (A mouse or a finger can't be so exact: a little nearer.)
      g = Object.assign(base, { div, ed: strokeDistance(div, x, y) <= (ev.pointerType === 'pen' ? 5 : 12) ? V.ui.getEditor(div.id) : null, had: div.classList.contains('bar-on') });
      if (!g.ed) { draw(); return; }
      g.timer = setTimeout(hold, LP.hold);
      return;
    }
    if (V.tool === 'read' || V.tool === 'highlight') {
      const hit = V.tool === 'read' ? inkReadAt(x, y) : null;
      const ed = V.tool === 'highlight' ? drawingAt(x, y, 14) : null;
      if (!hit && !ed) return;
      g = Object.assign(base, { hit, ed });
      noSelect(true);
      g.timer = setTimeout(hold, LP.hold);
    }
  }, true);
  window.addEventListener('pointermove', ev => {
    if (!g || ev.pointerId !== g.id || replaying) return;
    g.cx = ev.clientX; g.cy = ev.clientY;
    if (g.dragging || g.lifting) {
      ev.stopPropagation(); ev.preventDefault();
      if (g.dragging && !frame) frame = requestAnimationFrame(follow);
      return;
    }
    if (g.drawing || !moved(ev, 8)) return;
    // Moved before the hold: the pen draws; anything else carries on.
    clearTimeout(g.timer);
    if (V.tool === 'pen' && g.div) { ev.stopPropagation(); draw(); return; }
    g = null;
    noSelect(false);
  }, true);
  const end = ev => {
    if (!g || (ev && ev.pointerId !== g.id)) return;
    const was = g;
    g = null;
    clearTimeout(was.timer);
    if ($('#viewer').classList.contains('lp-hold')) { noSelect(false); getSelection().removeAllRanges(); }
    if (was.dragging) {
      ev && ev.stopPropagation();
      // The last move, then put it down (deselected; back to reading if it
      // was picked up with no tool on).
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      g = was; follow(); g = null;
      getSelection().removeAllRanges();
      if (V.ui.endDragSession()) markDrawing();
      // (It stays picked up, to put right, until a tap elsewhere.)
      if (isInk(was.held) && !was.held.deleted) { showBar(was.held); return; }
      putDown();
      return;
    }
    // The pen, a tap on a drawing's line: the drawing, with its toolbar.
    // Tapped again (its toolbar showing): put it down.
    if (V.tool === 'pen' && was.ed && !was.drawing && ev && ev.type === 'pointerup') {
      ev.stopPropagation();
      if (was.had && inkTwice(was.div)) { V.ui.setSelected(was.ed); showBar(was.ed); return; }
      if (was.had) { putDown(); return; }
      V.ui.setSelected(was.ed);
      showBar(was.ed);
    }
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  // Anything pressed that isn't a mark's toolbar hides the toolbar; a tap
  // on a mark (with any tool but the pen and eraser) shows it.
  let tap = null;
  sc.addEventListener('pointerdown', ev => {
    const had = document.querySelector('#vPages .bar-on');
    // (A tap on a mark's toolbar, or its list of colours, is the toolbar's:
    // not a tap on whatever mark lies under it.)
    if (ev.target.closest('.editToolbar')) { tap = null; return; }
    // (Nor a press on a drawing with its box: moving it or changing its
    // size.)
    if (ev.target.closest('.ll-boxed.selectedEditor')) { tap = null; return; }
    // (Nor on a text box picked up: dragged, it moves; by a corner, it's
    // sized; tapped again, it's written in.)
    const tx = ev.target.closest('.freeTextEditor.selectedEditor');
    if (tx && tx === had) {
      tap = ev.target.closest('.ll-tframe, [contenteditable="true"]') ? null : { x: ev.clientX, y: ev.clientY, t: Date.now(), id: ev.pointerId, write: tx };
      return;
    }
    showBar(null);
    tap = { x: ev.clientX, y: ev.clientY, t: Date.now(), id: ev.pointerId, had };
  }, true);
  window.addEventListener('pointerup', ev => {
    const t = tap;
    tap = null;
    if (!t || t.id !== ev.pointerId || LP.took || !V.ui || $('#viewer').hidden) return;
    if (Math.hypot(ev.clientX - t.x, ev.clientY - t.y) > 8 || Date.now() - t.t > LP.hold) return;
    // (During the tap itself: Safari brings up the keyboard only then.)
    if (t.write) { const ed = V.ui.getEditor(t.write.id); if (ed && !ed.deleted) ed.enterInEditMode(); return; }
    if (V.tool === 'pen' || V.tool === 'eraser' || V.tool === 'read') return;
    // (The underline, strike-through and comment tools see to their own taps.)
    if (TEXT_TOOLS.has(V.tool)) return;
    const x = ev.clientX, y = ev.clientY;
    // A mark picked up from reading: a finger's tap on empty page puts it
    // down (the select tool leaves fingers to scroll once there's a Pencil).
    if (V.tool === 'select' && V.fromRead && ev.pointerType === 'touch' && V.pencil && !markAt(x, y)) {
      const back = V.fromRead === true ? 'read' : V.fromRead;
      V.ui.unselectAll();
      setTool(back);
      return;
    }
    setTimeout(() => {
      const ed = markAt(x, y);
      if (!ed) return;
      // The mark whose toolbar was showing, tapped again: put it down.
      if (t.had && ed.div === t.had && inkTwice(ed.div)) { showBar(ed); return; }
      if (t.had && ed.div === t.had) { putDown(); return; }
      if (!isPicked(ed)) V.ui.setSelected(ed);
      showBar(ed);
    }, 30);
  }, true);
})();
// A drawing under a point with no tool on: one made since the PDF was
// opened (still PDF.js's), or one in the page's annotations.
function inkReadAt(x, y) {
  const page = document.elementsFromPoint(x, y).map(el => el.closest && el.closest('.page')).find(Boolean);
  if (!page) return null;
  for (const div of page.querySelectorAll('.annotationEditorLayer > .inkEditor')) {
    if (strokeDistance(div, x, y) <= 14) return { page, id: null };
  }
  for (const el of Array.from(page.querySelectorAll('.annotationLayer section.inkAnnotation')).reverse()) {
    const r = el.getBoundingClientRect();
    if (r.width && x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) return { page, id: el.dataset.annotationId || null };
  }
  return null;
}

// The eraser. "Part" rubs out just what it passes over: bits of pen
// strokes and freehand highlights, and letters of text highlights;
// "Whole" removes any mark it touches. Each drag is one step for Undo.
// With the Pencil, fingers still scroll.
const ERASER_SIZES = [6, 12, 24];
(() => {
  const sc = $('#vScroll');
  let erasing = false, busy = Promise.resolve(), drag = null, shapes = new Map();
  const R = () => MARK.eraserSize;
  // A drawn shape (the SVG PDF.js draws a mark with) matching an editor box.
  const svgFor = (page, r) => {
    for (const s of page.querySelectorAll('.canvasWrapper svg.draw, .canvasWrapper svg.highlight')) {
      const q = s.getBoundingClientRect();
      if (Math.abs(q.left - r.left) < 3 && Math.abs(q.top - r.top) < 3 && Math.abs(q.width - r.width) < 3 && Math.abs(q.height - r.height) < 3) return s;
    }
    return null;
  };
  const touches = (page, div, x, y) => {
    const tol = R(), r = div.getBoundingClientRect();
    if (x < r.left - tol || x > r.right + tol || y < r.top - tol || y > r.bottom + tol) return false;
    const svg = svgFor(page, r);
    if (!svg) return true;
    if (svg.classList.contains('draw')) {
      const pp = pathPoints(svg);
      return !pp || pathDistance(pp, r, x, y) <= tol + 2;
    }
    const path = svg.querySelector('path');
    const vb = (svg.getAttribute('viewBox') || '0 0 1 1').split(/\s+/).map(Number);
    if (!path || !path.isPointInFill) return true;
    const at = (dx, dy) => path.isPointInFill(new DOMPoint(vb[0] + (x + dx - r.left) / r.width * vb[2], vb[1] + (y + dy - r.top) / r.height * vb[3]));
    return at(0, 0) || [[tol, 0], [-tol, 0], [0, tol], [0, -tol]].some(([dx, dy]) => at(dx, dy));
  };
  // Remove or add an editor, keeping track for this drag's Undo step.
  const takeAway = ed => {
    drag.layers.set(ed, ed.parent);
    if (drag.made.has(ed)) drag.made.delete(ed); else drag.gone.add(ed);
    ed.remove();
  };
  const bringIn = (layer, ed) => {
    drag.layers.set(ed, layer);
    putMark(layer, ed);
    drag.made.add(ed);
  };
  // What's left of a stroke after rubbing out a circle (PDF coordinates),
  // as runs of points. Lines are filled in first, so long straight pieces
  // can be cut too.
  const cut = (lists, cx, cy, rad) => {
    const step = Math.max(rad / 3, 0.5), out = [];
    let removed = false;
    for (const list of lists) {
      const pts = [];
      for (let i = 0; i + 1 < list.length; i += 2) {
        const x = list[i], y = list[i + 1];
        if (pts.length) {
          const [px, py] = pts[pts.length - 1], d = Math.hypot(x - px, y - py), k = Math.floor(d / step);
          for (let j = 1; j <= k; j++) pts.push([px + (x - px) * j / (k + 1), py + (y - py) * j / (k + 1)]);
        }
        pts.push([x, y]);
      }
      let run = [];
      for (const [x, y] of pts) {
        if (Math.hypot(x - cx, y - cy) <= rad) { removed = true; if (run.length >= 4) out.push(run); run = []; }
        else run.push(x, y);
      }
      if (run.length >= 4) out.push(run);
    }
    return removed ? out : null;
  };
  const eraseStroke = async (ed, page, x, y) => {
    const data = ed.serialize(true);
    const pv = V.viewer.getPageView(ed.pageIndex);
    if (!data || !data.paths || !data.paths.points || !pv) { takeAway(ed); return; }
    const box = page.querySelector('.canvasWrapper').getBoundingClientRect();
    const [cx, cy] = pv.viewport.convertToPdfPoint(x - box.left, y - box.top);
    const rad = R() / pv.viewport.scale + (data.thickness || 1) / 2;
    const lists = Array.from(data.paths.points, l => Array.from(l));
    const left = cut(lists, cx, cy, rad);
    if (!left) return;
    const layer = ed.parent;
    takeAway(ed);
    if (!left.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    left.forEach(l => { for (let i = 0; i < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]); } });
    const m = (data.thickness || 1) / 2;
    const piece = await layer.deserialize({
      annotationType: data.annotationType, color: data.color, opacity: data.opacity, thickness: data.thickness,
      paths: { points: left.map(l => Float32Array.from(l)) }, boxes: null,
      pageIndex: data.pageIndex, rect: [x0 - m, y0 - m, x1 + m, y1 + m], rotation: data.rotation,
    });
    if (piece && ed._llP) piece._llP = prsCut(lists, ed._llP, left);
    if (piece && turnOf(ed)) piece._llTurn = turnOf(ed);
    if (piece) bringIn(layer, piece);
  };
  // Freehand highlights: their stroke cut as a pen stroke's is (from its
  // middle line, widened by its width), each piece left a highlight of its
  // own.
  const eraseFree = async (ed, page, x, y) => {
    // (One from the PDF, unchanged, gives PDF.js nothing to write: it's
    // read as if changed.)
    let data = null;
    const was = ed._initialData;
    if (ed.annotationElementId) ed._initialData = { color: [-1, -1, -1] };
    try { data = ed.serialize(); } catch (err) { data = null; } finally { if (ed.annotationElementId) ed._initialData = was; }
    const pv = V.viewer.getPageView(ed.pageIndex), pts = data && data.outlines && data.outlines.points;
    if (!pts || !pts.length || !pv) { takeAway(ed); return; }
    const box = page.querySelector('.canvasWrapper').getBoundingClientRect();
    const [cx, cy] = pv.viewport.convertToPdfPoint(x - box.left, y - box.top);
    const th = data.thickness || 12, rad = R() / pv.viewport.scale + th / 2;
    const left = cut(Array.from(pts, l => Array.from(l)), cx, cy, rad);
    if (!left) return;
    const layer = ed.parent;
    takeAway(ed);
    for (const run of left) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < run.length; i += 2) { x0 = Math.min(x0, run[i]); x1 = Math.max(x1, run[i]); y0 = Math.min(y0, run[i + 1]); y1 = Math.max(y1, run[i + 1]); }
      const piece = await layer.deserialize({
        annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: data.color, opacity: data.opacity, thickness: th,
        inkLists: [Float32Array.from(run)], boxes: null, pageIndex: data.pageIndex,
        rect: [x0 - th / 2, y0 - th / 2, x1 + th / 2, y1 + th / 2], rotation: data.rotation || 0,
      });
      if (piece) bringIn(layer, piece);
    }
  };
  // Text highlights: rebuilt from the letters still under them after the
  // eraser's circle, joined into boxes line by line.
  const eraseHighlight = async (ed, div, page, x, y) => {
    const r = div.getBoundingClientRect(), svg = svgFor(page, r);
    if (svg && svg.classList.contains('free')) { await eraseFree(ed, page, x, y); return; }
    const path = svg && svg.querySelector('path');
    const pv = V.viewer.getPageView(ed.pageIndex);
    if (!path || !path.isPointInFill || !pv) { takeAway(ed); return; }
    const vb = (svg.getAttribute('viewBox') || '0 0 1 1').split(/\s+/).map(Number);
    const inside = (px, py) => path.isPointInFill(new DOMPoint(vb[0] + (px - r.left) / r.width * vb[2], vb[1] + (py - r.top) / r.height * vb[3]));
    const rad = R(), rng = document.createRange(), kept = [];
    let erased = false, found = false;
    for (const span of page.querySelectorAll('.textLayer span')) {
      const sr = span.getBoundingClientRect();
      if (sr.right < r.left || sr.left > r.right || sr.bottom < r.top || sr.top > r.bottom) continue;
      const node = span.firstChild;
      if (!node || node.nodeType !== 3) continue;
      for (let i = 0; i < node.length; i++) {
        rng.setStart(node, i); rng.setEnd(node, i + 1);
        const b = rng.getBoundingClientRect();
        if (b.width < 0.5 || !inside(b.left + b.width / 2, b.top + b.height / 2)) continue;
        found = true;
        const dx = Math.max(b.left - x, 0, x - b.right), dy = Math.max(b.top - y, 0, y - b.bottom);
        if (Math.hypot(dx, dy) <= rad) erased = true; else kept.push(b);
      }
    }
    if (!found) { takeAway(ed); return; }
    if (!erased) return;
    const layer = ed.parent;
    takeAway(ed);
    if (!kept.length) return;
    // Letters into boxes: same line, and next to each other.
    kept.sort((a, b) => (Math.abs(a.top - b.top) > a.height / 2 ? a.top - b.top : a.left - b.left));
    const boxes = [];
    for (const b of kept) {
      const last = boxes[boxes.length - 1];
      if (last && Math.abs(b.top - last.top) < b.height / 2 && b.left - last.right < b.height * 0.8) {
        last.right = Math.max(last.right, b.right); last.bottom = Math.max(last.bottom, b.bottom); last.top = Math.min(last.top, b.top);
      } else {
        boxes.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom });
      }
    }
    const cw = page.querySelector('.canvasWrapper').getBoundingClientRect();
    const toPdf = (px, py) => pv.viewport.convertToPdfPoint(px - cw.left, py - cw.top);
    const quads = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of boxes) {
      const [xl, yt] = toPdf(b.left, b.top), [xr, yb] = toPdf(b.right, b.bottom);
      quads.push(xl, yt, xr, yt, xl, yb, xr, yb);
      x0 = Math.min(x0, xl, xr); x1 = Math.max(x1, xl, xr); y0 = Math.min(y0, yt, yb); y1 = Math.max(y1, yt, yb);
    }
    const hex = String(ed.color || '#FFFF98').replace('#', '');
    const color = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) || 0);
    const opacity = parseFloat(svg.getAttribute('fill-opacity')) || 1;
    const piece = await layer.deserialize({
      annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color, opacity, quadPoints: Float32Array.from(quads),
      boxes: null, pageIndex: ed.pageIndex, rect: [x0, y0, x1, y1], rotation: 0,
    });
    if (piece) bringIn(layer, piece);
  };
  const eraseAt = async (x, y) => {
    if (!V.ui) return;
    const page = document.elementsFromPoint(x, y).map(el => el.closest && el.closest('.page')).find(Boolean);
    if (!page) return;
    for (const div of page.querySelectorAll('.annotationEditorLayer > [id]')) {
      if (!touches(page, div, x, y)) continue;
      const ed = V.ui.getEditor(div.id);
      if (!ed) continue;
      shapes.delete(div.id);
      if (MARK.eraserMode === 'part' && div.classList.contains('inkEditor')) await eraseStroke(ed, page, x, y);
      else if (MARK.eraserMode === 'part' && div.classList.contains('highlightEditor')) await eraseHighlight(ed, div, page, x, y);
      else takeAway(ed);
      // (Not for passing by a mark without rubbing any of it out.)
      if (drag.gone.size || drag.made.size) markDrawing();
    }
  };
  // Points come faster than erasing (the Pencil reports up to 240 a
  // second): gather them, and erase along the latest, skipping ones closer
  // together than a third of the eraser, so it keeps up with your hand.
  let pending = [], pumping = false;
  const queue = (x, y) => {
    pending.push([x, y]);
    if (pumping) return;
    pumping = true;
    busy = busy.then(async () => {
      while (pending.length) {
        const pts = pending;
        pending = [];
        const gap = Math.max(2, R() / 3);
        let last = null;
        for (let i = 0; i < pts.length; i++) {
          const [px, py] = pts[i];
          if (last && i < pts.length - 1 && Math.hypot(px - last[0], py - last[1]) < gap) continue;
          last = pts[i];
          await eraseAt(px, py);
        }
      }
    }).catch(err => console.warn(err)).finally(() => { pumping = false; });
  };
  const ours = ev => V.tool === 'eraser' && !(ev.pointerType === 'touch' && V.pencil);
  // A circle the size of the eraser under the Pencil or a finger (the
  // mouse gets a ring for its pointer instead): while erasing, and while
  // the Pencil hovers, on iPads that sense that. It fades soon after.
  const ring = document.createElement('div');
  ring.className = 'eraser-ring';
  ring.hidden = true;
  $('#viewer').appendChild(ring);
  let ringTimer = 0;
  const showRing = ev => {
    if (ev.pointerType === 'mouse' || V.tool !== 'eraser' || !ours(ev)) { ring.hidden = true; return; }
    const d = 2 * R();
    ring.style.width = ring.style.height = d + 'px';
    ring.style.transform = `translate(${ev.clientX - d / 2}px, ${ev.clientY - d / 2}px)`;
    ring.hidden = false;
    ring.classList.remove('fading');
    clearTimeout(ringTimer);
  };
  const fadeRing = () => {
    clearTimeout(ringTimer);
    ring.classList.add('fading');
    ringTimer = setTimeout(() => { ring.hidden = true; ring.classList.remove('fading'); }, 700);
  };
  ['pointerdown', 'pointermove'].forEach(t => sc.addEventListener(t, showRing, { capture: true, passive: true }));
  sc.addEventListener('pointerup', fadeRing, true);
  sc.addEventListener('pointercancel', fadeRing, true);
  sc.addEventListener('pointerleave', fadeRing);
  sc.addEventListener('pointerdown', ev => {
    if (!ours(ev) || ev.button > 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    erasing = true;
    if (V.ui && V.selected) { try { V.ui.unselectAll(); } catch (err) { /* fine */ } }
    shapes = new Map();
    drag = { gone: new Set(), made: new Set(), layers: new Map() };
    try { sc.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
    queue(ev.clientX, ev.clientY);
  }, true);
  sc.addEventListener('pointermove', ev => {
    if (!erasing || !ours(ev)) return;
    ev.stopPropagation();
    const list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
    (list.length ? list : [ev]).forEach(e => queue(e.clientX, e.clientY));
  }, true);
  const stop = ev => {
    if (!erasing) return;
    erasing = false;
    ev.stopPropagation();
    const d = drag;
    busy = busy.then(() => {
      shapes = new Map();
      if (!V.ui || (!d.gone.size && !d.made.size)) return;
      const gone = Array.from(d.gone), made = Array.from(d.made);
      // Already done; this records the drag as one step for Undo and Redo.
      V.ui.addCommands({
        cmd: () => { gone.forEach(e => e.remove()); made.forEach(e => putMark(d.layers.get(e), e, true)); },
        undo: () => { made.forEach(e => e.remove()); gone.forEach(e => putMark(d.layers.get(e), e, true)); },
        mustExec: false,
      });
    });
  };
  sc.addEventListener('pointerup', stop, true);
  sc.addEventListener('pointercancel', stop, true);
})();


/* ---- sidebar: pages, annotations, bookmarks, outline */
// A pane on the left of the reader (over the page on a phone): page
// thumbnails, a list of the paper's annotations, your bookmarked pages,
// and the PDF's outline (the table of contents built into some PDFs).
const MC_NOTE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v10.5h-8L7.5 19v-3.5H5z"/></svg>';
const MC_PROOF = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M9 7l3-3 3 3"/></svg>';
const SIDE = { tab: store.get('readerTab', 'pages'), io: null, thumbs: [], queue: [], busy: false, marks: null, outline: null, token: 0 };
const sideOpen = () => !$('#vSide').hidden;
// (Over the page, the whole width: a narrow window, or a phone either way up.)
const sidePhone = () => window.innerWidth < 600 || handheld();
// (The sidebar's width for a tab: see the grip, below. Not while Edit has it.)
function sideWidthFor() { if (SIDE.width && !$('#vSide').classList.contains('editing')) SIDE.width(); }

function resetSide() {
  if (SIDE.tab === 'notes' && RN.where === 'side') { rnFlush(); RN.ed = null; }
  // (A report's last words, kept before its editor is taken away: flushed
  // later, it was no longer on the page and was skipped.)
  if (typeof rpFlush === 'function') rpFlush();
  SIDE.token++;
  if (SIDE.io) SIDE.io.disconnect();
  if (SIDE.far) SIDE.far.disconnect();
  Object.assign(SIDE, { io: null, far: null, thumbs: [], queue: [], busy: false, marks: null, outline: null, pp: null, colour: null });
  Object.assign(OLE, { on: false, items: [], sel: -1, from: '' });
  $('#vSideBody').replaceChildren();
}
// A side panel (the sidebar, or search) opened or put away: it slides from
// its edge, the page's edge with it, and the pages are fitted to what's
// left once, when it's there. change: what opens or shuts it. (At once,
// with Reduce motion, on a phone, and as a paper opens.)
const PANE = { t: 0 };
function paneSlide(el, from, open, change) {
  const v = $('#viewer'), box = $('#vScroll');
  const slide = V.doc && !v.hidden && !sidePhone() && el.animate && !LESS_MOTION.matches && open === el.hidden;
  el.classList.remove('pane-out');
  if (!slide) {
    if (change()) refit();
    placePalette();
    return;
  }
  el.getAnimations().forEach(a => a.cancel());
  v.classList.add('pane-anim');
  void box.offsetWidth;
  if (!open) el.classList.add('pane-out');
  change();
  const off = (from === 'left' ? '-' : '') + '100% 0';
  const a = el.animate({ translate: open ? [off, '0 0'] : ['0 0', off] }, { duration: 220, easing: open ? 'cubic-bezier(.2, .8, .2, 1)' : 'cubic-bezier(.4, 0, .6, 1)', fill: open ? 'none' : 'forwards' });
  a.onfinish = () => { if (!open) { el.classList.remove('pane-out'); a.cancel(); } };
  placePalette();
  clearTimeout(PANE.t);
  PANE.t = setTimeout(() => {
    PANE.t = 0;
    v.classList.remove('pane-anim');
    refit(); cmFit(); placePalette(); railSoon();
  }, 240);
}
// (aside: shut or opened for search's sake, not kept as your choice.)
function toggleSide(open, aside) {
  if (open == null) open = !sideOpen();
  // (Its header under the bars: they come down, and stay while it's open.)
  if (open && typeof barsHidden === 'function') barsHidden(false);
  if (!open && SIDE.tab === 'notes' && RN.where === 'side') { rnFlush(); RN.ed = null; setTimeout(rnPressed, 0); }
  // (No room for both, as on an iPad upright: the sidebar asked for puts
  // search away.)
  if (open && fsideOpen() && (sidePhone() || !fsideRoom(true))) { FS.hidSide = false; closePaperSearch(); }
  SIDE.at = open ? performance.now() : 0;
  $('#vSideBtn').setAttribute('aria-pressed', String(open));
  if (!sidePhone() && !aside) store.set('readerSide', open);
  paneSlide($('#vSide'), 'left', open, () => {
    $('#vSide').hidden = !open;
    const was = $('#viewer').classList.contains('side-open');
    $('#viewer').classList.toggle('side-open', open && !sidePhone());
    // Only when the page area changed width (not for the phone's overlay).
    return was !== $('#viewer').classList.contains('side-open');
  });
  if (open) showSideTab(SIDE.tab);
}
// After the page area changes size, keep "fit" zooms fitting.
function refit() {
  if (!V.doc || !V.viewer) return;
  const v = V.viewer.currentScaleValue;
  if (v === 'auto' || v === 'page-width' || v === 'page-fit') V.viewer.currentScaleValue = v;
}
function showSideTab(tab) {
  // (What it shows was made for another copy of the paper, as one opened
  // again after pages were split or turned: made again.)
  if (V.doc && SIDE.forDoc !== V.doc) {
    if (SIDE.io) SIDE.io.disconnect();
    if (SIDE.far) SIDE.far.disconnect();
    SIDE.token++;
    Object.assign(SIDE, { io: null, far: null, thumbs: [], queue: [], marks: null, outline: null, pp: null, forDoc: V.doc });
  }
  // (A draft's report only for a draft; a draft has no citation, and
  // nothing in it is looked up, so no Citation or Related.)
  if (tab === 'report' && !(V.entry && V.entry.review)) tab = 'pages';
  if ((tab === 'info' || tab === 'related') && V.entry && V.entry.review) tab = 'report';
  // (Your notes kept as you leave them; a draft's report too.)
  if (SIDE.tab === 'notes' && tab !== 'notes' && RN.where === 'side') { rnFlush(); RN.ed = null; }
  if (SIDE.tab === 'report' && tab !== 'report') rpFlush();
  relPassageClose();
  if (tab === 'search') tab = 'pages';
  SIDE.tab = tab;
  store.set('readerTab', tab);
  document.querySelectorAll('#vSide [data-vtab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.vtab === tab)));
  sideWidthFor(tab);
  setTimeout(rnPressed, 0);
  if (tab === 'notes') {
    // (Below the page already: moved up here instead.)
    if ($('#vPeek').classList.contains('notes') && !$('#vPeek').hidden) { closePeek(); RN.ed = null; }
    rnMount($('#vSideBody'), notesEntry(), 'side');
    return;
  }
  if (tab === 'report') {
    // (Below the page already: moved up here instead, as your notes are.)
    if (rpAtBottom()) { rpBottomOff(); closePeek(); }
    rpMount($('#vSideBody'));
    return;
  }
  if (tab === 'info') { showInfo(); return; }
  if (tab === 'related') { showRelated(); return; }
  if (!V.doc) { $('#vSideBody').innerHTML = `<p class="v-side-note">Opening\u2026</p>`; return; }
  if (tab === 'pages') showThumbs();
  else if (tab === 'marks') showMarks();
  else if (tab === 'bookmarks') showBookmarks();
  else showOutline();
}
// Citation: the paper's entry in the library (as it is now, with any
// edits), to read and copy.
const infoEntry = () => (V.entry && BYKEY.get(V.entry.k)) || V.entry;
// The row of Copy, the link (DOI) and Edit: their words go, leaving the
// icons, when the sidebar's too narrow for all three in one row (and come
// back when it's wide enough again).
let viRowWatch = null;
function viRowFit() {
  const row = $('#vSideBody .vi-row');
  if (!row) return;
  row.classList.remove('tight');
  const tops = new Set([...row.children].map(c => c.offsetTop));
  if (tops.size > 1) row.classList.add('tight');
  if (window.ResizeObserver && !viRowWatch) viRowWatch = new ResizeObserver(() => requestAnimationFrame(viRowFit));
  if (viRowWatch) { viRowWatch.disconnect(); viRowWatch.observe($('#vSideBody')); }
}
function showInfo() {
  const body = $('#vSideBody'), e = infoEntry();
  if (!e) { body.innerHTML = `<p class="v-side-note">This paper has no entry in the library.</p>`; return; }
  const f = e.f, people = e.a && e.a.length ? e.a : e.e || [];
  let h = `<div class="v-info">`;
  h += `<div class="vi-kicker"><span>${esc(TYPE_NAMES[e.t] || e.t)}</span>` +
    `<button type="button" class="vi-key" data-icopy="key" title="Copy the cite key"><span>${esc(e.k)}</span>${ICON.copy}</button></div>`;
  h += `<h3 class="vi-title">${esc(f.title || '(untitled)')}</h3>` + rwNoteHTML(e);
  if (people.length) h += `<p class="vi-authors">${people.map(n => esc(fullName(n))).join(', ')}${!(e.a && e.a.length) && e.e ? ' (Eds.)' : ''}</p>`;
  // (Copied in one click, with the button at its corner.)
  h += `<div class="vi-ref-box"><p class="vi-ref">${citeRef(e).html}</p>` +
    `<button type="button" class="vi-ref-copy" data-icopy="apa" title="Copy the citation (${esc(keyHint('copyApa'))})" aria-label="Copy the citation">${ICON.copy}</button></div>`;
  // Copy, the links and Edit, in one row (one link: just a button).
  const links = [];
  if (f.doi) links.push([`https:\/\/doi.org/${f.doi.replace(/^https?:\/\/(dx\.)?doi\.org[/]/i, '')}`, 'DOI']);
  (e.u || []).filter(u => safeUrl(u) && !(f.doi && /doi\.org[/]/i.test(u))).slice(0, 3).forEach(u => {
    let host = u; try { host = new URL(u).hostname.replace(/^www\./, ''); } catch (err) { /* as is */ }
    links.push([u, host]);
  });
  h += `<div class="vi-row"><details class="menu"><summary class="btn" title="Copy the citation">${ICON.copy}<span>Copy</span>${ICON.chev}</summary><div class="menu-list" role="menu">` +
    [['apa', ICON.apa, 'Reference (' + citeShort() + ')'], ['apa-short', ICON.intext, 'In-text'], ['bibtex', ICON.bib, 'BibTeX'], ['qr', ICON.qr, 'QR code\u2026']].map(([k, i, l]) => `<button type="button" role="menuitem" class="mi" data-icopy="${k}">${i}<span>${l}</span></button>`).join('') + `</div></details>` +
    (links.length === 1 ? `<a class="btn" href="${esc(links[0][0])}" target="_blank" rel="noopener" title="${esc(links[0][0])}">${ICON.link}<span>${esc(links[0][1])}</span></a>`
      : links.length ? `<details class="menu"><summary class="btn" title="Open a link">${ICON.link}<span>Links</span>${ICON.chev}</summary><div class="menu-list" role="menu">` +
        links.map(([u, l]) => `<a role="menuitem" href="${esc(u)}" target="_blank" rel="noopener" title="${esc(u)}">${esc(l)}</a>`).join('') + `</div></details>` : '') +
    (gs && !e.ib && BYKEY.get(e.k) ? `<button type="button" class="btn" data-iedit title="Edit this publication\u2019s details">${ICON.pencil}<span>Edit</span></button>` : '') + `</div>`;
  if (e.kw && e.kw.length) h += `<div class="vi-kw">${e.kw.map(k => `<span>${esc(k)}</span>`).join('')}</div>`;
  h += abstractHTML(e, true);
  const skip = new Set(['abstract', 'annote', 'keywords', 'date-added', 'date-modified', 'read', 'rating']);
  const keys = Object.keys(f).filter(k => !skip.has(k) && f[k]).sort((a, b) => {
    const ia = FIELD_ORDER.indexOf(a), ib = FIELD_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  h += `<details class="vi-sec"><summary>All fields</summary><dl class="vi-fields">` +
    keys.map(k => `<dt>${esc(k)}</dt><dd>${safeUrl(f[k]) ? `<a href="${esc(f[k])}" target="_blank" rel="noopener">${esc(f[k])}</a>` : esc(f[k])}</dd>`).join('') + `</dl></details>`;
  body.innerHTML = h + `</div>`;
  viRowFit();
  body.scrollTop = 0;
}
$('#vSideBtn').addEventListener('click', () => toggleSide());
// The sidebar's width: dragged by its right edge (or with the arrow keys
// on it), kept on this device; double-click (or double-tap) for the usual
// width. The pages refit once it's let go, not at every move.
(() => {
  const grip = $('#vSideGrip'), viewer = $('#viewer'), SIDE_W = 200;
  // (As wide as you like, short of leaving the page less than 320 pixels
  // beside it, and the search sidebar its room when it's open.)
  const sideMax = () => Math.max(160, window.innerWidth - 320 - ($('#vFSide').hidden ? 0 : $('#vFSide').offsetWidth));
  const clamp = w => Math.round(Math.max(160, Math.min(w, sideMax())));
  const set = w => { const c = clamp(w); viewer.style.setProperty('--side-w', c + 'px'); grip.setAttribute('aria-valuemax', Math.round(sideMax())); grip.setAttribute('aria-valuenow', c); grip.setAttribute('aria-valuetext', c + ' pixels wide'); return c; };
  // (Two widths: narrow for Pages, Contents and Bookmarks; wide for the
  // others, whose buttons then fit on one row, and narrow again on the way
  // back. Each width is kept.)
  const wide = () => ['notes', 'report', 'info', 'marks', 'related'].includes(SIDE.tab);
  const key = () => wide() ? 'notesSideW' : 'sideW', usual = () => wide() ? Math.max(matchMedia('(pointer: coarse)').matches ? 350 : 300, store.get('sideW', 0)) : SIDE_W;
  const done = w => { store.set(key(), w); refit(); placePalette(); railSoon(); thumbsResized(); };
  set(store.get(key(), usual()));
  // (A tab of another width, as Pages to Notes: the edge slides there,
  // the page beside it with it, and the pages refit once it's there. The
  // tab's content is laid out at the width it ends at, so it never
  // rewraps on the way; with Reduce motion, at once.)
  let anim = 0;
  SIDE.width = () => {
    const was = viewer.style.getPropertyValue('--side-w'), now = clamp(store.get(key(), usual())) + 'px';
    // (Just opening: straight to its width, as it slides in.)
    if (was === now || !sideOpen() || sidePhone() || PANE.t) { set(parseFloat(now)); return; }
    const after = () => { anim = 0; viewer.classList.remove('side-anim', 'side-shrink'); refit(); placePalette(); railSoon(); };
    clearTimeout(anim);
    if (!was || matchMedia('(prefers-reduced-motion: reduce)').matches) { set(parseFloat(now)); after(); return; }
    // (The slide turned on at the width it's at, then the new width set.)
    // (Another tab while it slides: on from the width it's at, not the
    // one it was going to.)
    const from = anim ? $('#vSide').offsetWidth : parseFloat(was);
    viewer.style.setProperty('--side-to', now);
    viewer.classList.toggle('side-shrink', parseFloat(now) < from);
    viewer.classList.remove('side-anim');
    if (anim) viewer.style.setProperty('--side-w', from + 'px');
    void viewer.offsetWidth; viewer.classList.add('side-anim');
    set(parseFloat(now));
    anim = setTimeout(after, 240);
  };
  let drag = null, frame = 0;
  grip.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    // (Taken as it slides: the slide ended first, so the width it's at
    // is the one it was going to, never one on the way.)
    clearTimeout(anim); anim = 0; viewer.classList.remove('side-anim', 'side-shrink');
    drag = { id: ev.pointerId, left: $('#vSide').getBoundingClientRect().left, w: $('#vSide').offsetWidth };
    try { grip.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
    grip.classList.add('dragging');
    viewer.classList.add('side-sizing');
  });
  grip.addEventListener('pointermove', ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    ev.preventDefault();
    drag.x = ev.clientX;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (drag) drag.w = set(drag.x - drag.left); });
  });
  const end = ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    const w = drag.x != null ? set(drag.x - drag.left) : drag.w;
    drag = null;
    grip.classList.remove('dragging');
    viewer.classList.remove('side-sizing');
    done(w);
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  // Not a scroll, or a text selection, on the iPad.
  grip.addEventListener('touchstart', ev => ev.preventDefault(), { passive: false });
  grip.addEventListener('dblclick', () => done(set(usual())));
  let lastTap = 0;
  grip.addEventListener('pointerup', ev => {
    if (ev.pointerType === 'mouse') return;
    const now = Date.now();
    if (now - lastTap < 320) { lastTap = 0; done(set(usual())); } else lastTap = now;
  });
  grip.addEventListener('keydown', ev => {
    const step = ev.shiftKey ? 48 : 16;
    const d = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
    if (!d) return;
    ev.preventDefault();
    done(set($('#vSide').offsetWidth + d));
  });
  // A narrower window can't keep a wide sidebar.
  window.addEventListener('resize', () => set(store.get(key(), usual())));
})();
$('#vSide').addEventListener('click', ev => {
  const t = ev.target.closest('[data-vtab]');
  if (t) { showSideTab(t.dataset.vtab); return; }
  if (ev.target.closest('[data-iedit]')) { const e = infoEntry(); if (e && BYKEY.get(e.k)) { openEdit(BYKEY.get(e.k)); if (sheet) sheet.infoBack = true; } return; }
  const ic = ev.target.closest('[data-icopy]');
  if (ic) {
    const e = infoEntry(), kind = ic.dataset.icopy;
    if (!e) return;
    if (kind === 'apa') {
      const cite = citeRef(e);
      copy(cite.text, citeSaid('reference'), cite.html);
      // (The corner button says so, with a tick, for a moment.)
      if (ic.matches('.vi-ref-copy')) { ic.innerHTML = ICON.check; ic.classList.add('done'); setTimeout(() => { if (ic.isConnected) { ic.innerHTML = ICON.copy; ic.classList.remove('done'); } }, 1500); }
    }
    else if (kind === 'apa-short') { const cite = citeInText(e); copy(cite.text, citeSaid('in-text citation'), cite.html); }
    else if (kind === 'qr') openQr([e]);
    else copy(kind === 'key' ? e.k : bibtex(e), kind === 'key' ? 'Copied cite key' : 'Copied BibTeX');
    return;
  }
  const del = ev.target.closest('[data-bm-del]');
  if (del) { toggleBookmark(+del.dataset.bmDel); return; }
  // (While pages are being added, the numbers here are about to change.)
  if (AP.busy && ev.target.closest('[data-rot], [data-rot-all], [data-split], [data-split-all], [data-add-pages]')) { toast('Still adding pages. Try again in a moment.', 3000); return; }
  if (ev.target.closest('[data-add-pages]')) { openAddPages(); return; }
  const rot = ev.target.closest('[data-rot]');
  if (rot) { rotatePage(+rot.dataset.rotPage, +rot.dataset.rot); return; }
  const sp = ev.target.closest('[data-split]');
  if (sp) { splitStart(+sp.dataset.split, false); return; }
  if (ev.target.closest('[data-split-all]')) { splitStart(0, true); return; }
  const rotAll = ev.target.closest('[data-rot-all]');
  if (rotAll && V.doc) { rotatePages(Array.from({ length: V.doc.numPages }, (_, i) => i + 1), +rotAll.dataset.rotAll); return; }
  const pg = ev.target.closest('[data-page]');
  if (pg && V.doc) {
    const n = +pg.dataset.page, y = pg.dataset.y;
    if (n !== V.viewer.currentPageNumber || y) pushBack();
    if (y) V.viewer.scrollPageIntoView({ pageNumber: n, destArray: [null, { name: 'XYZ' }, null, +y + 40, null], allowNegativeOffset: true });
    else V.viewer.scrollPageIntoView({ pageNumber: n });
    if (sidePhone()) toggleSide(false);
    return;
  }
  const ol = ev.target.closest('[data-outline]');
  if (ol && V.doc) {
    const item = SIDE.outline && SIDE.outline.flat[+ol.dataset.outline];
    if (!item) return;
    if (item.dest) { pushBack(); V.link.goToDestination(item.dest); }
    else if (item.page) { pushBack(); V.viewer.currentPageNumber = item.page; }
    else if (item.url && safeUrl(item.url)) window.open(item.url, '_blank', 'noopener');
    if (sidePhone()) toggleSide(false);
    return;
  }
  const tw = ev.target.closest('[data-twist]');
  if (tw) { const li = tw.closest('li'); li.classList.toggle('shut'); tw.setAttribute('aria-expanded', String(!li.classList.contains('shut'))); }
});

// Pages: thumbnails drawn as they scroll into view, one at a time, with
// the paper's annotations (including new, unsaved ones).
async function showThumbs() {
  const body = $('#vSideBody'), doc = V.doc, my = SIDE.token;
  if (SIDE.thumbs.length) { body.replaceChildren(SIDE.list); markCurrentThumb(true); return; }
  const first = await doc.getPage(1);
  if (my !== SIDE.token || SIDE.tab !== 'pages') return;
  const vp = first.getViewport({ scale: 1 }), ratio = vp.height / vp.width;
  const list = document.createElement('div');
  list.className = 'v-thumbs';
  // Every page turned at once (a paper scanned sideways).
  const head = document.createElement('div');
  head.className = 'v-thumbs-head';
  head.innerHTML = `<span>All pages</span><button type="button" data-add-pages class="add" aria-label="Add pages" title="Add pages"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" data-split-all aria-label="Split all wide pages in two" title="Split two-page scans"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M12 2.5v19" stroke-dasharray="2.2 2"/></svg></button><button type="button" data-rot-all="-90" aria-label="Rotate all pages left" title="Rotate all pages left"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5A8 8 0 1 1 6 16.5"/><path d="M4 4.5v5h5"/></svg></button><button type="button" data-rot-all="90" aria-label="Rotate all pages right" title="Rotate all pages right"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 9.5A8 8 0 1 0 18 16.5"/><path d="M20 4.5v5h-5"/></svg></button>`;
  list.appendChild(head);
  for (let n = 1; n <= doc.numPages; n++) {
    const box = document.createElement('div');
    box.className = 'v-thumb-box';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'v-thumb';
    b.dataset.page = n;
    b.innerHTML = `<span class="v-thumb-img" style="aspect-ratio:${(1 / ratio).toFixed(4)}"></span><span class="v-thumb-n">${n}</span>`;
    // (Turning the page: shown on the page you're on, and on the one
    // under the pointer.)
    box.innerHTML = `<span class="v-thumb-rot"><button type="button" data-rot="-90" data-rot-page="${n}" aria-label="Rotate page ${n} left" title="Rotate left"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5A8 8 0 1 1 6 16.5"/><path d="M4 4.5v5h5"/></svg></button><button type="button" data-rot="90" data-rot-page="${n}" aria-label="Rotate page ${n} right" title="Rotate right"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 9.5A8 8 0 1 0 18 16.5"/><path d="M20 4.5v5h-5"/></svg></button><button type="button" data-split="${n}" aria-label="Split page ${n} in two" title="Split in two (two book pages scanned side by side)"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M12 2.5v19" stroke-dasharray="2.2 2"/></svg></button></span>`;
    box.prepend(b);
    list.appendChild(box);
    SIDE.thumbs.push({ el: b, done: false });
  }
  apMarkFresh(list);
  SIDE.list = list;
  body.replaceChildren(list);
  SIDE.io = new IntersectionObserver(items => items.forEach(it => {
    if (it.isIntersecting) queueThumb(+it.target.dataset.page);
  }), { root: body, rootMargin: '300px 0px' });
  SIDE.thumbs.forEach(t => SIDE.io.observe(t.el));
  // Thumbnails well out of sight are let go (a long book's would otherwise
  // all be kept, scrolled past once), and drawn again if they come back.
  SIDE.far = new IntersectionObserver(items => items.forEach(it => {
    if (it.isIntersecting) return;
    const t = SIDE.thumbs[+it.target.dataset.page - 1], box = t && t.el.querySelector('.v-thumb-img');
    if (!t || !t.done || !box) return;
    const c = box.querySelector('canvas');
    if (c) { c.width = c.height = 0; c.remove(); }
    t.done = false;
  }), { root: body, rootMargin: '2000px 0px' });
  SIDE.thumbs.forEach(t => SIDE.far.observe(t.el));
  markCurrentThumb(true);
}
function queueThumb(n) {
  const t = SIDE.thumbs[n - 1];
  if (!t || t.done || SIDE.queue.indexOf(n) >= 0) return;
  SIDE.queue.push(n);
  drawThumbs();
}
async function drawThumbs() {
  if (SIDE.busy) return;
  SIDE.busy = true;
  const my = SIDE.token;
  try {
    while (SIDE.queue.length && my === SIDE.token && V.doc) {
      const n = SIDE.queue.shift(), t = SIDE.thumbs[n - 1];
      if (!t || t.done) continue;
      const page = await V.doc.getPage(n);
      if (my !== SIDE.token) return;
      const base = page.getViewport({ scale: 1 });
      // At the size it's shown (the sidebar's width), for the screen.
      const box = t.el.querySelector('.v-thumb-img');
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5), cssW = Math.max(96, box.clientWidth || 128);
      const vp = page.getViewport({ scale: cssW / base.width * dpr });
      // (Each its own shape: a page turned sideways is wide.)
      box.style.aspectRatio = (base.width / base.height).toFixed(4);
      box.style.transform = '';
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp, annotationMode: V.lib.AnnotationMode.ENABLE_STORAGE }).promise;
      if (my !== SIDE.token) return;
      box.replaceChildren(c);
      t.done = true;
      t.w = cssW;
    }
  } catch (err) {
    /* a page that won't draw keeps its blank frame */
  } finally {
    SIDE.busy = false;
    // (Pages asked for meanwhile, for a new list, are drawn now.)
    if (my !== SIDE.token && SIDE.queue.length) setTimeout(drawThumbs, 0);
  }
}
function markCurrentThumb(scroll) {
  if (!SIDE.thumbs.length || !V.viewer) return;
  const n = V.viewer.currentPageNumber;
  SIDE.thumbs.forEach((t, i) => t.el.classList.toggle('current', i + 1 === n));
  const cur = SIDE.thumbs[n - 1];
  if (scroll && cur && sideOpen() && SIDE.tab === 'pages') cur.el.scrollIntoView({ block: 'nearest' });
}
// The sidebar made wider: thumbnails drawn smaller than they're now shown
// are drawn again (those in view now, the rest as they come into view);
// meanwhile the old drawing is stretched to fit.
function thumbsResized() {
  if (!SIDE.thumbs.length) return;
  const img = SIDE.thumbs[0].el.querySelector('.v-thumb-img'), w = img ? img.clientWidth : 0;
  if (!w) return;
  SIDE.thumbs.forEach(t => { if (t.done && (t.w || 0) < w * 0.95) t.done = false; });
  if (!sideOpen() || SIDE.tab !== 'pages') return;
  const b = $('#vSideBody').getBoundingClientRect();
  SIDE.thumbs.forEach(t => {
    const r = t.el.getBoundingClientRect();
    if (!t.done && r.bottom > b.top - 300 && r.top < b.bottom + 300) queueThumb(+t.el.dataset.page);
  });
}
// Thumbnails and the annotation list are redrawn after markup is saved.
function sideChanged() {
  SIDE.thumbs.forEach(t => { t.done = false; });
  SIDE.marks = null;
  // (And the search's, with the marks as they now are.)
  if (fsideOpen() && SRCH.q.trim().length > 1) srchRun();
  if (!sideOpen()) return;
  if (SIDE.tab === 'pages') SIDE.thumbs.forEach(t => {
    const r = t.el.getBoundingClientRect(), b = $('#vSideBody').getBoundingClientRect();
    if (r.bottom > b.top - 300 && r.top < b.bottom + 300) queueThumb(+t.el.dataset.page);
  });
  if (SIDE.tab === 'marks') showMarks();
}

// (MARK_NAMES, textInQuads and joinBroken: moved to marks.js.)
// (my: the sidebar's turn, to stop if it moves on; null for a paper not
// in the sidebar, as Copy for AI reads from the details.)
// (quiet: no "Reading page" in the sidebar, for a list already shown.)
async function collectMarks(doc, my, quiet) {
  const marks = [];
  for (let n = 1; n <= doc.numPages; n++) {
    if (my !== null && my !== SIDE.token) return null;
    const page = await doc.getPage(n);
    const anns = (await page.getAnnotations()).filter(a => MARK_NAMES[a.subtype]);
    if (!anns.length) continue;
    let items = null;
    const onPage = [];
    for (const a of anns) {
      let text = '';
      const note = a.subtype === 'Highlight' && isNoteOpacity(a.opacity), pk = proofKindOfAnnot(a);
      if (a.quadPoints && a.quadPoints.length && !note) {
        items = items || await textItems(page);
        text = textInQuads(items, a.quadPoints);
      }
      // (A correction: what's to be done, its line and the words around.)
      let proof = null;
      if (pk) { items = items || await textItems(page); proof = proofMarkInfo(a, items, page.view ? page.view[3] - page.view[1] : 792); }
      const c = a.color;
      onPage.push({
        page: n, id: a.id, y: a.rect ? a.rect[3] : null, rect: a.rect || null, quads: a.quadPoints && a.quadPoints.length ? Array.from(a.quadPoints) : null,
        name: proof ? 'Correction' : note ? 'Comment' : a.it === 'InkHighlight' ? 'Highlight' : MARK_NAMES[a.subtype],
        color: c && c.length >= 3 ? `rgb(${c[0]},${c[1]},${c[2]})` : null,
        text, note: proof ? proofNote(proof) : (a.contentsObj && a.contentsObj.str) || '', proof,
      });
      // (A highlight in a colour you've named: called that, Claim say, in
      // the list and in what's copied or put in notes.)
      const it = onPage[onPage.length - 1];
      if (it.name === 'Highlight') { const mc = markColour(it); if (mc && mc.hl && hlNameOf(mc.base)) it.name = hlNameOf(mc.base); }
    }
    // Top of the page first.
    onPage.sort((p, q) => (q.y || 0) - (p.y || 0));
    marks.push(...onPage);
    if (!quiet && n % 10 === 0 && my === SIDE.token && SIDE.tab === 'marks') $('#vSideBody').innerHTML = `<p class="v-side-note">Reading page ${n} of ${doc.numPages}\u2026</p>`;
  }
  return marks;
}
// The paper's marks as they are now, saved or not: a copy of it with the
// marks made since (made as the copy kept on the device is), read; else
// the copy last saved, or the paper as opened. (A drawing still being
// drawn isn't in it till it's put down.)
async function liveMarks(my, quiet) {
  const d0 = V.doc;
  if (!d0) return [];
  let doc = d0, temp = null;
  try {
    let bytes = null;
    if (V.dirty && !V.saving && !LOCAL.busy) {
      LOCAL.making = true;
      try { bytes = await d0.saveDocument(); } finally { LOCAL.making = false; }
      // (Underlines and strike-throughs as they'll be saved, so named so.)
      try { bytes = await realLines(bytes); } catch (err) { /* as made */ }
    } else if (V.bytes && V.savedSinceOpen) bytes = V.bytes.slice(0);
    if (bytes) { temp = await openPdf(V.lib, { data: bytes }).promise; doc = temp; }
    return await collectMarks(doc, my, quiet);
  } finally { if (temp) closePdf(temp); }
}
// A mark made, changed or deleted with the Annotations list open: the list
// read again after a pause, in place.
const MARKS_LIVE = { t: 0 };
// (What the list was read from: the marks as saved, or as they were then,
// unsaved; read again when that's changed, by whatever way.)
const marksKey = () => (V.dirty ? 'u:' + storageHash(V.doc) : 's:') + (V.md5 || '');
function marksLiveSoon() {
  clearTimeout(MARKS_LIVE.t);
  MARKS_LIVE.t = setTimeout(() => {
    if (!V.doc || !sideOpen() || SIDE.tab !== 'marks') return;
    SIDE.marks = null;
    showMarks(true);
  }, 1200);
}
async function showMarks(again) {
  const body = $('#vSideBody'), my = SIDE.token;
  if (SIDE.marks && SIDE.marksKey !== marksKey()) SIDE.marks = null;
  if (!SIDE.marks) {
    // (Read again: the list stays as it was till the new one's ready.)
    const shown = again && body.querySelector('.v-marks, .v-side-note');
    if (!shown) body.innerHTML = `<p class="v-side-note">Finding annotations\u2026</p>`;
    try {
      const key = marksKey();
      const marks = await liveMarks(my, !!shown);
      if (!marks || my !== SIDE.token) return;
      SIDE.marks = marks; SIDE.marksKey = key;
    } catch (err) {
      if (my === SIDE.token && SIDE.tab === 'marks') body.innerHTML = `<p class="v-side-note">Couldn\u2019t read the annotations: ${esc(errText(err))}</p>`;
      return;
    }
  }
  if (my !== SIDE.token || SIDE.tab !== 'marks') return;
  const keepTop = again ? body.scrollTop : 0;
  const unsaved = V.drawing ? `<p class="v-side-note">A drawing appears here once it\u2019s put down.</p>` : '';
  if (!SIDE.marks.length) { body.innerHTML = unsaved + `<p class="v-side-note">This paper has no annotations yet.</p><div class="v-marks-acts">${AI_BTN}</div>`; return; }
  // By colour: a chip for each colour used (with how many), to see only
  // those; the summary, then, is of those too.
  const cols = new Map();
  SIDE.marks.forEach(m => { const c = markColour(m); if (c) cols.set(c.key, Object.assign(cols.get(c.key) || { n: 0 }, c, { n: ((cols.get(c.key) || {}).n || 0) + 1 })); });
  // (And Comments: only those with a comment, where some have none.)
  const cmts = SIDE.marks.filter(m => String(m.note || '').trim() && !m.proof).length;
  // (And Corrections, where there are some: see proof.js.)
  const corr = proofMarks(SIDE.marks);
  if (SIDE.colour && !cols.has(SIDE.colour) && !(SIDE.colour === 'note' && cmts) && !(SIDE.colour === 'proof' && corr.length)) SIDE.colour = null;
  const chips = cols.size > 1 || (cmts && cmts < SIDE.marks.length) || corr.length ? `<div class="v-mark-cols" role="group" aria-label="Show some of the marks">` +
    `<button type="button" class="v-mark-col${SIDE.colour ? '' : ' on'}" data-mcol="" aria-pressed="${!SIDE.colour}">All <span>${SIDE.marks.length}</span></button>` +
    [...cols.values()].sort((a, b) => b.n - a.n).map(c => `<button type="button" class="v-mark-col${SIDE.colour === c.key ? ' on' : ''}" data-mcol="${esc(c.key)}" aria-pressed="${SIDE.colour === c.key}" title="${esc(c.name)}">` +
      `<i style="background:${c.css}"></i><b>${esc(c.name)}</b> <span>${c.n}</span></button>`).join('') +
    (cmts && cmts < SIDE.marks.length ? `<button type="button" class="v-mark-col${SIDE.colour === 'note' ? ' on' : ''}" data-mcol="note" aria-pressed="${SIDE.colour === 'note'}" title="Only those with a comment">${MC_NOTE}<b>Comments</b> <span>${cmts}</span></button>` : '') +
    (corr.length ? `<button type="button" class="v-mark-col${SIDE.colour === 'proof' ? ' on' : ''}" data-mcol="proof" aria-pressed="${SIDE.colour === 'proof'}" title="The corrections, numbered as on the page">${MC_PROOF}<b>Corrections</b> <span>${corr.length}</span></button>` : '') + `</div>` : '';
  // (Corrections: their own list, with the journal's page numbers.)
  if (SIDE.colour === 'proof') {
    SIDE.pp = SIDE.pp || new Map();
    for (const n of new Set(corr.map(m => m.page))) if (!SIDE.pp.has(n)) SIDE.pp.set(n, (await printedPage(n)).page);
    if (my !== SIDE.token || SIDE.tab !== 'marks') return;
    SIDE.proof = corr;
    const rvp = V.entry && V.entry.review && !V.entry.referee ? V.entry.review : null;
    body.innerHTML = unsaved + chips + proofSideHtml(corr, n => SIDE.pp.get(n) || String(n), !!rvp);
    if (keepTop) body.scrollTop = keepTop;
    return;
  }
  const shown = SIDE.marks.filter(sideMarkShown);
  // (A draft you're reviewing: its own notes, and its report.)
  const rvx = V.entry && V.entry.review && !V.entry.referee ? V.entry.review : null;
  const worded = shown.filter(m => m.text || m.note).length;
  // (One bar split in three, short words, so it fits a narrow sidebar;
  // the titles say the rest.)
  let h = unsaved + chips + (worded ? `<div class="v-marks-acts" role="group" aria-label="The annotations"><button type="button" data-marks-copy aria-label="Copy summary" title="Copy a summary: every highlight and note, by page, with the reference">${ICON.copy}<span>Summary</span></button>` + AI_BTN +
    (gs ? `<button type="button" data-marks-notes aria-label="All to notes" title="Add ${SIDE.colour === 'note' ? 'these comments' : 'them all'} to ${rvx ? 'the draft' : 'the publication'}\u2019s Notes">${NOTE_ICON}<span>To notes</span></button>` : '') +
    (rvx && shown.some(m => String(m.note || '').trim()) ? `<button type="button" data-marks-report aria-label="Comments to the report" title="Add the comments shown to your report: each a point, with its page (and the words it\u2019s on)">${RP_CMT_ICON}<span>To report</span></button>` : '') + `</div>` : '') + `<div class="v-marks">`, last = 0;
  // (A mark of words, as a highlight or underline: Copy and Quote at its
  // top right.)
  SIDE.shown = shown;
  shown.forEach((m, i) => {
    if (m.page !== last) { h += `<div class="v-marks-page">Page ${m.page}</div>`; last = m.page; }
    h += `<div class="v-mark-wrap"><button type="button" class="v-mark" data-page="${m.page}"${m.y != null ? ` data-y="${m.y}"` : ''}>` +
      `<span class="v-mark-sw" style="background:${m.color || 'var(--faint)'}"></span><span class="v-mark-body">` +
      `<span class="v-mark-kind">${esc(m.name)}</span>` +
      (m.text ? `<span class="v-mark-text">\u201c${esc(m.text.length > 220 ? m.text.slice(0, 220) + '\u2026' : m.text)}\u201d</span>` : '') +
      (m.note ? `<span class="v-mark-note">${esc(m.note)}</span>` : '') + `</span></button>` +
      (m.text ? `<span class="v-mark-acts"><button type="button" data-mk-copy="${i}" title="Copy the words" aria-label="Copy the words">${ICON.copy}</button>` +
        `<button type="button" data-mk-quote="${i}" title="Copy as a quotation, with its page and citation" aria-label="Copy as a quotation">${ICON.quote}</button></span>` : '') + `</div>`;
  });
  body.innerHTML = h + `</div>`;
  if (keepTop) body.scrollTop = keepTop;
  // (The journal's page numbers, for the summary: worked out now, so the
  // copy is at once on the click.)
  SIDE.pp = SIDE.pp || new Map();
  for (const n of new Set(SIDE.marks.map(m => m.page))) if (!SIDE.pp.has(n)) SIDE.pp.set(n, (await printedPage(n)).page);
}
// A paper's highlights and notes as text: by page (the journal's), the
// kind, the words marked, the comment; the reference first, when asked.
// A mark's colour: its key (rounded), how to show it, and its name (the
// nearest of the highlighter's, else "Other").
function markColour(m) {
  const x = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(m.color || '');
  if (!x) return null;
  const rgb = x.slice(1, 4).map(Number);
  let best = null, d = Infinity, isHl = false;
  HL_COLORS.concat(PEN_COLORS).forEach(([name, hex], i) => {
    const c = hexRgb(hex), e = Math.abs(c[0] - rgb[0]) + Math.abs(c[1] - rgb[1]) + Math.abs(c[2] - rgb[2]);
    if (e < d) { d = e; best = name; isHl = i < HL_COLORS.length; }
  });
  const name = d < 90 ? best : 'Other';
  // (A highlighter colour you've named: shown by your name for it.)
  const label = name !== 'Other' && isHl ? hlNameOf(name) || name : name;
  return { key: name === 'Other' ? rgb.map(v => Math.round(v / 32)).join('-') : (isHl ? '' : 'pen-') + name, name: label, base: name, hl: isHl && name !== 'Other', css: m.color };
}
$('#vSideBody').addEventListener('click', ev => {
  const b = ev.target.closest('[data-mcol]');
  if (!b) return;
  SIDE.colour = b.dataset.mcol || null;
  showMarks();
});
// (Shown in Annotations: all, those of a colour, or those with a comment.)
const sideMarkShown = m => !SIDE.colour || (SIDE.colour === 'proof' ? !!m.proof : SIDE.colour === 'note' ? !!String(m.note || '').trim() && !m.proof : (markColour(m) || {}).key === SIDE.colour);
function marksSummary(withRef) {
  const list = (SIDE.marks || []).filter(m => (m.text || m.note) && sideMarkShown(m)), pg = n => (SIDE.pp && SIDE.pp.get(n)) || String(n);
  const ref = citeRef(V.entry);
  const text = (withRef ? ref.text + '\n\n' : '') + list.map(m => 'p. ' + pg(m.page) + ' \u2014 ' + m.name +
    (m.text ? ': \u201c' + m.text + '\u201d' : '') + (m.note ? (m.text ? '\n    Comment: ' : ': ') + m.note : '')).join('\n');
  const html = (withRef ? '<p>' + ref.html + '</p>' : '') + '<ul>' + list.map(m => `<li><b>p. ${esc(pg(m.page))}</b> ${esc(m.name)}` +
    (m.text ? `: \u201c${esc(m.text)}\u201d` : '') + (m.note ? (m.text ? '<br>' : ': ') + `<i>${esc(m.note)}</i>` : '') + '</li>').join('') + '</ul>';
  return { text, html, n: list.length };
}
/* ---- Copy for AI */
// A prompt to paste into Claude (or another AI): summarize this paper,
// weighing my highlights and notes. With the paper's APA citation, its
// text page by page (by the page numbers printed in it, where the PDF
// gives them), and then the highlights and notes with their pages. Nothing
// is sent anywhere by Linden: it's copied, for you to paste. (A scan
// without text says so; a very long PDF is cut short, and says where.)
const AI_MAX = 600000;
const AI_BTN = `<button type="button" data-ai-copy aria-label="Copy for AI" title="Copy a prompt for Claude: this paper, with your highlights">${ICON.ai}<span>For AI</span></button>`;
async function aiPrompt(entry, doc, marks, pp) {
  const labels = await doc.getPageLabels().catch(() => null), useL = labels && labels.some((l, i) => l !== String(i + 1));
  const name = n => (pp && pp.get(n)) || (useL && labels[n - 1]) || String(n);
  let body = '', letters = 0, cut = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const items = (await (await doc.getPage(n)).getTextContent()).items;
    const t = items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    letters += t.replace(/\s/g, '').length;
    if (body.length + t.length > AI_MAX) { cut = n; break; }
    if (t) body += '\n\n[Page ' + name(n) + ']\n' + t;
  }
  const scan = !cut && letters < doc.numPages * 40;
  const mk = (marks || []).filter(m => m.text || m.note);
  const marksText = mk.map(m => 'p. ' + name(m.page) + ' \u2014 ' + m.name + (m.text ? ': \u201c' + quoteText(m.text) + '\u201d' : '') + (m.note ? (m.text ? '\n    My note: ' : ': ') + m.note : '')).join('\n');
  // (A compact outline, about a page or two: the question, the claim, the
  // argument, then each section's main point.)
  const text = 'Please summarize the paper below for me as a compact outline, about one to two pages long. ' +
    'Begin with three short parts: its key question; its main claim (its thesis or conclusion); and its argument for that claim, step by step. ' +
    'Then go through the paper section by section, in order: for each, its heading (or a short name, if it has none) and pages, and its main point in one or two sentences. ' +
    'Use headings and brief bullet points rather than long paragraphs. ' +
    'Where the passages I highlighted or underlined bear on a point, bring them in, and take up my notes: what they ask, doubt or connect. Quote the paper only briefly, with page numbers.\n\n' +
    'Citation (' + citeShort() + '):\n' + citeRef(entry).text + '\n\n' +
    'The paper\u2019s text, page by page' + (useL || pp ? ' (page numbers as printed)' : '') + ':' +
    (scan ? '\n\n(This PDF is a scan with little or no text to read, so its text isn\u2019t here: work from the citation and my highlights and notes, and say what you can\u2019t tell from them.)' : body) +
    (cut ? '\n\n(The text stops before page ' + name(cut) + ' of ' + doc.numPages + ': the rest was too long to include.)' : '') + '\n\n' +
    'My highlights and notes' + (mk.length ? ' (' + mk.length + '):\n' + marksText : ':\nI haven\u2019t highlighted or noted anything in this paper yet, so summarize it as a whole.') + '\n\n' +
    'Remember: a compact outline of about one to two pages (the key question, claim and argument, then each section\u2019s main point), with my highlights and notes weighed in.';
  return { text, marks: mk.length, pages: cut ? cut - 1 : doc.numPages, scan, cut };
}
// Copied as soon as you click (Safari allows the clipboard only then), its
// text filled in as it's read.
function aiCopy(make) {
  toast('Reading the paper\u2019s text for the prompt\u2026', 0, null, true);
  const p = make();
  const said = r => 'Copied a prompt for an AI: the citation, ' + (r.scan ? 'no text (a scan)' : r.pages + ' page' + (r.pages === 1 ? '' : 's') + ' of text') + ', and ' + r.marks + ' highlight' + (r.marks === 1 ? '' : 's') + ' and notes. Paste it into Claude.';
  const failed = err => toast('Couldn\u2019t make the prompt: ' + errText(err), 6000);
  try {
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      navigator.clipboard.write([new ClipboardItem({ 'text/plain': p.then(r => new Blob([r.text], { type: 'text/plain' })) })])
        .then(() => p.then(r => toast(said(r), 6000)), () => p.then(r => copy(r.text, said(r)), failed));
      return;
    }
  } catch (err) { /* as below */ }
  p.then(r => copy(r.text, said(r)), failed);
}
// From the reader (the paper open, its marks as listed); or from a
// publication's details (its first PDF read here).
function aiCopyOpen() {
  // (Never a draft you're reviewing: it's confidential.)
  if (!V.doc || !V.entry || V.entry.review) return;
  const entry = V.entry, doc = V.doc;
  aiCopy(async () => aiPrompt(entry, doc, SIDE.marks || await collectMarks(doc, null), SIDE.pp));
}
function aiCopyFor(e) {
  const fl = readablePdfs(e)[0];
  if (!fl) return;
  aiCopy(async () => {
    const doc = await openPdf(await loadPdfJs(), { data: (await getPdfBytes(fl)).slice(0) }).promise;
    try { return await aiPrompt(e, doc, await collectMarks(doc, null)); } finally { closePdf(doc); }
  });
}
$('#vSideBody').addEventListener('click', ev => { if (ev.target.closest('[data-ai-copy]')) aiCopyOpen(); });
// A mark's words, copied; or as a quotation (as Quote does a selection),
// with the journal's page. The icon ticks for a moment.
$('#vSideBody').addEventListener('click', async ev => {
  const b = ev.target.closest('[data-mk-copy], [data-mk-quote]');
  if (!b) return;
  ev.stopPropagation();
  const m = (SIDE.shown || [])[+(b.dataset.mkCopy || b.dataset.mkQuote)];
  if (!m || !m.text || !V.entry) return;
  const words = quoteText(m.text);
  if (b.dataset.mkCopy != null) copy(words, 'Copied the words');
  else {
    const pg = (SIDE.pp && SIDE.pp.get(m.page)) || (await printedPage(m.page)).page;
    const q = quoteWith(words, String(pg || ''));
    copy(q.text, q.block ? 'Copied the block quotation, with its citation' : 'Copied the quotation, with its citation');
  }
  const was = b.innerHTML;
  b.innerHTML = ICON.check;
  b.classList.add('done');
  setTimeout(() => { if (b.isConnected) { b.innerHTML = was; b.classList.remove('done'); } }, 1200);
}, true);
$('#vSideBody').addEventListener('click', ev => {
  if (ev.target.closest('[data-marks-copy]')) { const s = marksSummary(true); copy(s.text, 'Copied ' + s.n + ' highlight' + (s.n === 1 ? '' : 's') + ' and notes, with the reference', s.html); return; }
  if (ev.target.closest('[data-marks-notes]') && V.entry) {
    // (Your notes open below the paper: what's in them kept first, and
    // shown again with these added.)
    const k = V.entry.k, cm = SIDE.colour === 'note';
    let added = '', shown = null, had = '';
    rnFlush().then(() => {
      if (RN.ed && RN.e && RN.e.k === k) { shown = RN.ed; had = htmlToMd(shown); }
      const e = BYKEY.get(k) || rvByKey(k) || V.entry, s = marksSummary(false), was = notesOf(e).trim();
      const head = (cm ? 'Comments (' : 'Highlights and notes (') + new Date().toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) + '):\n';
      added = head + s.text;
      const said = 'Added ' + s.n + (cm ? ' comment' + (s.n === 1 ? '' : 's') : ' highlight' + (s.n === 1 ? '' : 's') + ' and notes') + ' to the Notes';
      // (A draft's notes are kept in Reviews, never the .bib.)
      if (e.review) { const x = RV.items[e.review.id]; if (!x) return; rvSet(x, { notes: (was ? was + '\n\n' : '') + head + s.text }); toast(said, 2500); return; }
      return quickSet(e, { annote: (was ? was + '\n\n' : '') + head + s.text }, said);
    }).then(() => {
      const e = BYKEY.get(k) || rvByKey(k);
      if (!e || !rnFor(e)) return;
      // (Typed in while these were being saved: those words kept, with these
      // after them.)
      const now = RN.ed && RN.ed === shown ? htmlToMd(shown) : had;
      if (added && now !== had) { const md = (now.trim() ? now.trim() + '\n\n' : '') + added; clearTimeout(RN.timer); RN.last = { k, md }; const last = RN.last; notesSave(k, md, true).then(ok => { if (ok && RN.last === last) RN.last = null; }); }
      RN.ed = null; rnMount(RN.host, e, RN.where);
    });
  }
  if (ev.target.closest('[data-marks-report]') && V.entry && V.entry.review) {
    rpAddMarks((SIDE.marks || []).filter(m => sideMarkShown(m) && String(m.note || '').trim()));
  }
});

// Outline: the PDF's table of contents, as a tree.
async function showOutline() {
  const body = $('#vSideBody'), my = SIDE.token;
  if (!SIDE.outline) {
    body.innerHTML = `<p class="v-side-note">Reading the outline\u2026</p>`;
    let items = null;
    try { items = await V.doc.getOutline(); } catch (err) { items = null; }
    if (my !== SIDE.token) return;
    const flat = [];
    const walk = list => (list || []).map(it => {
      const i = flat.push(it) - 1;
      const kids = it.items && it.items.length ? `<ul>${walk(it.items)}</ul>` : '';
      return `<li class="${kids ? 'has-kids' : ''}">` + (kids ? `<button type="button" class="v-ol-twist" data-twist aria-expanded="true" aria-label="Show or hide">${ICON.chev}</button>` : '<span class="v-ol-pad"></span>') +
        `<button type="button" class="v-ol-item" data-outline="${i}">${esc(it.title || 'Untitled')}</button>${kids}</li>`;
    }).join('');
    // The page bookmarks are under Bookmarks.
    let rest = (items || []).filter(it => !isBookmarkItem(it)), note = '', made = null;
    // (None in the file: one made from the printed Contents, if there is one.)
    if (!rest.length) {
      if (SIDE.tab === 'outline') body.innerHTML = `<p class="v-side-note">This PDF has no outline built in. Looking for a Contents page\u2026</p>`;
      let failed = null;
      try { made = await printedContents(V.doc, V.file && V.file.id); } catch (err) { failed = err; console.warn('Reading the Contents page:', err); }
      if (my !== SIDE.token) return;
      if (made && made.few) {
        // (Found, but its titles aren't where it says: said, not shown as
        // the outline.)
        SIDE.outline = { flat, html: '', items: [], made };
        if (SIDE.tab === 'outline') showOutline();
        return;
      }
      if (made && made.items.length) {
        rest = made.items;
        note = `Made from the printed Contents (page${made.from === made.to ? ' ' + made.from : 's ' + made.from + '\u2013' + made.to}).`;
      } else if (failed) {
        // (Said, rather than that there's none.)
        SIDE.outline = { flat, html: '', items: [], none: `This PDF has no outline built in, and its Contents page couldn\u2019t be read: ${esc(errText(failed))}` };
        if (SIDE.tab === 'outline') showOutline();
        return;
      }
    }
    const html = rest.length ? `<ul class="v-outline">${walk(rest)}</ul>` : '';
    SIDE.outline = { flat, html, items: rest, note, made, ask: -1 };
  }
  if (SIDE.tab !== 'outline') return;
  // Being edited (see outline.js): the editor.
  if (OLE.on) { oleRender(); return; }
  const o = SIDE.outline;
  if (o.html) {
    body.innerHTML = `<div class="v-ol-head"><span class="v-ol-note">${esc(o.note || '')}</span>` + OL_MAKE_MENU +
      `<button type="button" class="btn" data-ol-edit title="Change the outline, and save it into the PDF">Edit</button></div>` + o.html;
    olCheckDraw();
    return;
  }
  if (o.made && o.made.few) {
    body.innerHTML = `<div class="v-ol-few"><p>There\u2019s a Contents on page ${o.made.from}, but most of its titles aren\u2019t on the pages it gives.</p>` +
      `<p class="muted">${o.made.few.ok || 'None'} of ${o.made.few.of} matched. The page numbers may be misread.</p>` +
      `<div><button type="button" class="btn primary" data-olc="toc">Go to page ${o.made.from}</button><button type="button" class="btn" data-olc="anyway">Use it anyway</button>` +
      `<button type="button" class="btn" data-ol-make="heads" title="Lines in larger type than the text">From the headings</button></div></div>`;
    return;
  }
  // None: ways to make one.
  body.innerHTML = `<p class="v-side-note">${o.none || 'No outline, and no Contents page in the first pages.'}</p>` +
    `<div class="v-ol-make"><span>Make one:</span>` +
    `<button type="button" class="btn" data-ol-make="toc" title="The Contents page you\u2019re on, or else the one Linden finds">From the Contents</button>` +
    `<button type="button" class="btn" data-ol-make="heads" title="Lines in larger type than the text">From the headings</button>` +
    `<button type="button" class="btn" data-ol-make="empty" title="Add entries yourself, page by page">Empty, to fill in</button></div>`;
}

// Make... (an outline afresh), in the Outline tab and its editor.
const OL_MAKE_MENU = `<details class="menu right v-ole-make"><summary class="btn" title="Make the outline afresh">Make\u2026</summary><div class="menu-list" role="menu">` +
  `<button type="button" role="menuitem" data-ol-make="toc">From the Contents</button>` +
  `<button type="button" role="menuitem" data-ol-make="heads">From the headings</button>` +
  `<button type="button" role="menuitem" data-ol-make="empty">Empty</button></div></details>`;

// (Moved to contents.js.)
// (Moved to bookmarks.js.)
/* ---- back after following a link */
// Following a link inside the paper (to a reference, a figure, a section)
// remembers where you were; "Back to page n" returns there. Several links
// in a row step back one at a time.
const BACK = [];
// Where you are now (to come back to).
function spot() {
  const sc = $('#vScroll');
  return { page: V.viewer.currentPageNumber, top: sc.scrollTop, left: sc.scrollLeft, scale: V.viewer.currentScale };
}
// Remember a place to come back to (now, or one given), before a jump.
// After going back, the button offers a return to where you'd jumped to.
let FWD = null;
// The place in this paper on another device, offered by the same pill
// ({page, name, turns}; or start: page 1, of a paper opened further on):
// gone with its x, once taken, or after three pages turned.
let AWAY = null;
function pushBack(from) {
  BACK.push(from || spot());
  if (BACK.length > 20) BACK.shift();
  FWD = null;
  setTimeout(showBack, 0);
}
function goSpot(b) {
  if (!b || !V.doc) return;
  if (Math.abs(V.viewer.currentScale - b.scale) < 0.001) $('#vScroll').scrollTo(b.left, b.top);
  else V.viewer.currentPageNumber = b.page;
}
// A link inside the paper offers two ways to see where it goes: go there,
// or show it in a panel along the bottom, leaving your place as it is (in
// a narrow window too). On a phone, too small for the panel, it goes
// there, with Back. A link to the reference list shows the work's card
// instead, with both in it (see citecard.js). (The link's own click handler hands PDF.js the
// destination, which goToDestination then passes to linkChoice.)
const LINKTAP = { at: null };
$('#vPages').addEventListener('click', ev => {
  const a = ev.target.closest('.annotationLayer a');
  if (!a || !V.doc || !(a.getAttribute('href') || '').startsWith('#')) return;
  LINKTAP.at = { x: ev.clientX, y: ev.clientY, phone: handheld() };
  setTimeout(() => { LINKTAP.at = null; }, 0);
}, true);
// Where a destination is: its page, and how far down it (in PDF units).
async function destWhere(dest) {
  const d = typeof dest === 'string' ? await V.doc.getDestination(dest) : dest;
  if (!Array.isArray(d)) return null;
  const ref = d[0];
  const index = ref && typeof ref === 'object' ? await V.doc.getPageIndex(ref) : Number.isInteger(ref) ? ref : null;
  if (index == null) return null;
  const kind = d[1] && d[1].name, top = kind === 'XYZ' ? d[3] : kind === 'FitH' || kind === 'FitBH' ? d[2] : kind === 'FitR' ? d[5] : null;
  return { page: index + 1, top: typeof top === 'number' ? top : null };
}
function closeLinkMenu() { const m = $('#linkMenu'); if (m) m.remove(); }
async function linkChoice(dest, at) {
  closeLinkMenu();
  let where = null;
  try { where = await destWhere(dest); } catch (err) { /* go there instead */ }
  if (!where) { pushBack(); V.link.goTo(dest); return; }
  // (A link to the reference list: the work's card, with these two in it;
  // see citecard.js. Otherwise, on a phone, there at once.)
  if (await ccShowLink(dest, where, at)) return;
  if (at.phone) { pushBack(); V.link.goTo(dest); return; }
  const m = document.createElement('div');
  m.className = 'menu-list pdf-menu link-menu';
  m.id = 'linkMenu';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<button type="button" role="menuitem" data-link="go"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h14"/><path d="M13 6l6 6-6 6"/></svg><span>Go to page ${where.page}</span></button>` +
    `<button type="button" role="menuitem" data-link="peek"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 13.5h17"/><path d="M7 16.8h10" opacity=".6"/></svg><span>Show in split screen</span></button>`;
  document.body.appendChild(m);
  m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, at.x - 12)) + 'px';
  m.style.top = (at.y + 14 + m.offsetHeight > window.innerHeight - 8 ? Math.max(8, at.y - m.offsetHeight - 10) : at.y + 14) + 'px';
  m.addEventListener('click', ev => {
    const b = ev.target.closest('[data-link]');
    if (!b) return;
    closeLinkMenu();
    if (b.dataset.link === 'go') { closePeek(); pushBack(); V.link.goTo(dest); }
    else showPeek(dest, where);
  });
}
document.addEventListener('pointerdown', ev => { if ($('#linkMenu') && !ev.target.closest('#linkMenu')) closeLinkMenu(); }, true);
$('#vScroll').addEventListener('scroll', closeLinkMenu, { passive: true });
// The panel: a second, smaller viewer of the same paper (sharing what's
// already loaded), at the paper's zoom (or narrower, to fit), with your
// marks; it opens at the link's destination and scrolls through every page.
// Links in it move it, not the paper.
const PEEK = { token: 0, dest: null, viewer: null, link: null, bus: null };
function peekViewer() {
  if (PEEK.viewer) return PEEK.viewer;
  const VL = V.VL, bus = new VL.EventBus();
  const link = new VL.PDFLinkService({ eventBus: bus, externalLinkTarget: VL.LinkTarget ? VL.LinkTarget.BLANK : 2 });
  const viewer = new VL.PDFViewer({
    container: $('#vPeekBody'), viewer: $('#vPeekPages'), eventBus: bus, linkService: link,
    annotationEditorMode: V.lib.AnnotationEditorType.DISABLE,
    annotationMode: V.lib.AnnotationMode.ENABLE_STORAGE,
    enableHWA: true,
  });
  link.setViewer(viewer);
  bus.on('pagechanging', e => { $('#vPeekTitle').textContent = 'Page ' + e.pageNumber; });
  Object.assign(PEEK, { viewer, link, bus });
  return viewer;
}
function peekForget() {
  if (!PEEK.viewer || !PEEK.viewer.pdfDocument) return;
  PEEK.viewer.setDocument(null);
  PEEK.link.setDocument(null);
}
// Its pages as big as the paper's, or as wide as they can be.
function peekFit(n) {
  const main = V.viewer.getPageView(n - 1), body = $('#vPeekBody');
  PEEK.viewer.currentScaleValue = main && main.width > body.clientWidth - 24 ? 'page-width' : String(V.viewer.currentScale);
  PEEK.wide = body.clientWidth;
}
// (Fitted again as its width changes: the iPad turned, the sidebar opened.
// After the paper's own, which it goes by.)
new ResizeObserver(() => {
  clearTimeout(PEEK.fitT);
  PEEK.fitT = setTimeout(() => {
    const body = $('#vPeekBody'), v = PEEK.viewer;
    if (!v || !V.doc || v.pdfDocument !== V.doc || $('#vPeek').hidden || !body.clientWidth || body.clientWidth === PEEK.wide || !PEEK.wide) return;
    peekFit(v.currentPageNumber);
  }, 260);
}).observe($('#vPeekBody'));
async function showPeek(dest, where) {
  peekGone();
  rnBottomOff();
  const my = ++PEEK.token;
  PEEK.dest = dest;
  const panel = $('#vPeek');
  $('#vPeekTitle').textContent = 'Page ' + where.page;
  if (panel.hidden) {
    peekHeight(peekShare());
    peekIn();
  }
  const viewer = peekViewer();
  if (viewer.pdfDocument !== V.doc) {
    const ready = new Promise(r => PEEK.bus.on('pagesinit', r, { once: true }));
    viewer.setDocument(V.doc);
    PEEK.link.setDocument(V.doc);
    await ready;
    if (my !== PEEK.token) return;
  }
  peekFit(where.page);
  if (dest) PEEK.link.goToDestination(dest);
  else {
    // Split screen: where the paper is now.
    const loc = V.viewer._location;
    viewer.scrollPageIntoView(loc && loc.pageNumber === where.page && loc.top != null
      ? { pageNumber: where.page, destArray: [null, { name: 'XYZ' }, loc.left, loc.top, null], allowNegativeOffset: true }
      : { pageNumber: where.page });
  }
  $('#vSplitBtn').setAttribute('aria-pressed', 'true');
  showBack();
  peekRoom();
}
// (Slid away; or wanted again before it has: finished with at once.)
function peekGone() {
  if (!PEEK.shut) return;
  clearTimeout(PEEK.shut); PEEK.shut = 0;
  const panel = $('#vPeek');
  panel.hidden = true; panel.classList.remove('leaving');
  rnBottomOff(); showBack(); peekRoom();
}
function closePeek() {
  const panel = $('#vPeek');
  PEEK.token++;
  $('#vSplitBtn').setAttribute('aria-pressed', 'false');
  if (panel.hidden) return;
  if (panel.classList.contains('notes') && RN.where === 'bottom') { rnFlush(); RN.ed = null; }
  rpBottomOff();
  panel.style.transition = panel.style.clipPath = '';
  panel.classList.remove('entering');
  panel.classList.add('leaving');
  peekRoom();
  clearTimeout(PEEK.shut);
  PEEK.shut = setTimeout(peekGone, 220);
}
$('#vPeekX').addEventListener('click', closePeek);
// (A tap of the Apple Pencil on the panel's buttons, acted on as it
// lifts: on the iPad its click can go missing, over the paper. The click,
// if it comes too, isn't acted on twice.)
function penTaps(b) {
  let at = 0;
  b.addEventListener('pointerup', ev => {
    if (ev.pointerType !== 'pen' || !b.contains(document.elementFromPoint(ev.clientX, ev.clientY))) return;
    at = Date.now();
    b.click();
  });
  b.addEventListener('click', ev => { if (ev.isTrusted && Date.now() - at < 800) ev.stopImmediatePropagation(); }, true);
}
penTaps($('#vPeekX'));
// Shown: slid up from the bottom. (From the first frame drawn: Safari
// stops drawing as the keyboard starts to come, and a slide begun before
// that was over, unseen, when it drew again.)
function peekIn() {
  const panel = $('#vPeek'), my = PEEK.shownAt = performance.now();
  panel.hidden = false;
  panel.style.transition = 'none';
  panel.classList.add('entering'); void panel.offsetWidth;
  const go = () => {
    if (PEEK.shownAt !== my || !panel.classList.contains('entering')) return;
    panel.style.transition = ''; void panel.offsetWidth; panel.classList.remove('entering');
  };
  requestAnimationFrame(() => requestAnimationFrame(go));
  // (Frames aren't drawn in a page out of sight.)
  setTimeout(go, 600);
}
// Its height, as a share of the page area with the keyboard down (so it's
// as tall with it up): at least 120px, and leaving 80px of the paper
// showing between it and the bars at the top. (Remembered: your notes, or
// a report, apart from the split screen.)
const peekKey = () => $('#vPeek').classList.contains('notes') ? 'notesH' : 'peekH';
const peekShare = () => store.get(peekKey(), peekKey() === 'notesH' ? 0.36 : 1 / 3);
function peekLimits() {
  const v = $('#viewer'), body = $('.v-body').clientHeight || window.innerHeight, up = v.classList.contains('kb-up');
  const H = body + (up ? KB.h : 0), room = H - (up || KB.soon ? KB.h : 0);
  const bars = v.classList.contains('kb-tight') ? 0 : barsNow();
  return { H, min: 120, max: Math.max(120, room - bars - 80) };
}
function peekHeight(share) {
  const { H, min, max } = peekLimits();
  const px = Math.max(min, Math.min(max, share * H));
  $('#vPeek').style.height = px + 'px';
  if (!$('#vPeek').hidden) requestAnimationFrame(peekRoom);
  return px / H;
}
// Dragging the handle, or anywhere on the header but its buttons, resizes
// it. While dragging, the panel is made as tall as it can be and slid down
// (which the iPad does smoothly); its height is set when you let go. The
// header never scrolls the window, however it's dragged.
(() => {
  const panel = $('#vPeek'), grip = $('#vPeekGrip'), head = panel.querySelector('.v-peek-head');
  let drag = null, frame = 0;
  const handle = t => t.closest('#vPeekGrip') || (t.closest('.v-peek-head') && !t.closest('button'));
  const place = () => {
    frame = 0;
    if (!drag) return;
    drag.h = Math.max(drag.lim.min, Math.min(drag.lim.max, drag.h0 + drag.y0 - drag.y));
    panel.style.transform = 'translateY(' + (drag.lim.max - drag.h) + 'px)';
  };
  panel.addEventListener('pointerdown', ev => {
    if (ev.button > 0 || !handle(ev.target)) return;
    ev.preventDefault();
    const lim = peekLimits();
    drag = { y0: ev.clientY, y: ev.clientY, h0: panel.offsetHeight, h: panel.offsetHeight, lim, id: ev.pointerId, el: ev.target };
    panel.classList.add('resizing');
    panel.style.height = lim.max + 'px';
    panel.style.transform = 'translateY(' + (lim.max - drag.h0) + 'px)';
    try { ev.target.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
  });
  panel.addEventListener('pointermove', ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    drag.y = ev.clientY;
    if (!frame) frame = requestAnimationFrame(place);
  });
  const up = ev => {
    if (!drag || (ev && ev.pointerId !== drag.id)) return;
    if (frame) { cancelAnimationFrame(frame); place(); }
    const { h, lim } = drag;
    drag = null;
    // (Height and slide together, before the panel's own animation is back.)
    panel.style.transform = '';
    panel.style.height = h + 'px';
    requestAnimationFrame(() => panel.classList.remove('resizing'));
    store.set(peekKey(), h / lim.H);
    if (PEEK.viewer && PEEK.viewer.pdfDocument) PEEK.viewer.update();
    showBack();
    peekRoom();
  };
  panel.addEventListener('pointerup', up);
  panel.addEventListener('pointercancel', up);
  // No scrolling or bouncing of the window from the header (taps on its
  // buttons still work: only moves are stopped).
  head.addEventListener('touchmove', ev => ev.preventDefault(), { passive: false });
  grip.addEventListener('touchmove', ev => ev.preventDefault(), { passive: false });
  const reset = ev => {
    if (!handle(ev.target)) return;
    store.set(peekKey(), peekHeight(peekKey() === 'notesH' ? 0.36 : 1 / 3));
    if (PEEK.viewer && PEEK.viewer.pdfDocument) PEEK.viewer.update();
  };
  panel.addEventListener('dblclick', reset);
  grip.addEventListener('keydown', ev => {
    const step = { ArrowUp: 40, ArrowDown: -40 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    store.set(peekKey(), peekHeight((panel.offsetHeight + step) / peekLimits().H));
    if (PEEK.viewer && PEEK.viewer.pdfDocument) PEEK.viewer.update();
  });
  window.addEventListener('resize', () => { if (!panel.hidden) peekHeight(peekShare()); });
})();
// Go there: to the link's destination; in split screen, to where the
// panel is.
penTaps($('#vPeekGo'));
$('#vPeekGo').addEventListener('click', () => {
  const d = PEEK.dest, loc = PEEK.viewer && PEEK.viewer._location;
  closePeek();
  if (d) { pushBack(); V.link.goTo(d); return; }
  if (loc && V.doc) {
    pushBack();
    V.viewer.scrollPageIntoView({ pageNumber: loc.pageNumber, destArray: [null, { name: 'XYZ' }, loc.left, loc.top, null], allowNegativeOffset: true });
  }
});
$('#vSplitBtn').addEventListener('click', () => {
  if (!V.doc) return;
  peekGone();
  if (!$('#vPeek').hidden && !$('#vPeek').classList.contains('notes')) { closePeek(); return; }
  closeLinkMenu();
  showPeek(null, { page: V.viewer.currentPageNumber, top: null });
});
// Your notes, beside the paper or below it (see RN in notes.js).
$('#vNotesBtn').addEventListener('click', () => { peekGone(); toggleReaderNotes(); });
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape') return;
  if ($('#linkMenu')) { closeLinkMenu(); ev.stopImmediatePropagation(); ev.preventDefault(); }
  // (Not while it has something of its own open: citing, or a link.)
  else if (!$('#vPeek').hidden && !ciOpen() && !document.querySelector('.nv-linkbox')) { closePeek(); ev.stopImmediatePropagation(); ev.preventDefault(); }
}, true);
// Escape, with no tool on and nothing else open: the panel you opened last
// (the sidebar, or the comments beside the page) is put away, before the
// paper. One there as the paper opened stays: Escape is the paper's.
function panelBack() {
  const open = [[sideOpen() && SIDE.at, () => (rnShown() && RN.where === 'side' ? closeReaderNotes() : toggleSide(false))], [cmShown() && CM.at, () => cmTurn(false)]].filter(p => p[0]).sort((a, b) => b[0] - a[0]);
  if (!open.length) return false;
  open[0][1]();
  return true;
}
// (Kept clear of the toolbar as that moves: as the iPad's turned, or a panel
// opens. Now, and once it's done sliding.)
let BACK_T = 0;
function backSoon() {
  if ($('#vBack').hidden) return;
  const again = () => { if (!$('#vBack').hidden) showBack(); };
  requestAnimationFrame(again);
  clearTimeout(BACK_T); BACK_T = setTimeout(again, 300);
}
function showBack() {
  const el = $('#vBack');
  const last = BACK[BACK.length - 1];
  el.hidden = !(last || FWD || AWAY) || $('#viewer').hidden;
  if (el.hidden) return;
  el.classList.toggle('fwd', !last && !(!FWD && AWAY.start));
  el.querySelector('span').textContent = last ? 'Back to page ' + last.page : FWD ? 'Return to page ' + FWD.page
    : AWAY.start ? 'Back to page 1'
    : 'Go to page ' + AWAY.page + ', where you were on your ' + (AWAY.name || 'other device');
  // Above the panel, when it's open; and there, or not, clear of the markup
  // toolbar and its button.
  const peek = peekTaken();
  let bottom = peek ? peek + 12 : null;
  el.style.bottom = bottom != null ? bottom + 'px' : '';
  const r = el.getBoundingClientRect();
  [$('#vPalette'), $('#vpShow')].forEach(o => {
    if (o.hidden) return;
    const q = o.getBoundingClientRect();
    if (q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) {
      bottom = Math.max(bottom || 0, $('.v-body').getBoundingClientRect().bottom - q.top + 10);
    }
  });
  if (bottom != null) el.style.bottom = bottom + 'px';
}
// The browser's own scroll bar (on a computer): dragging it to another
// page offers Back too.
(() => {
  const sc = $('#vScroll');
  let from = null;
  sc.addEventListener('pointerdown', ev => {
    from = null;
    if (ev.pointerType !== 'mouse' || ev.target !== sc || !V.doc) return;
    const r = sc.getBoundingClientRect();
    if (ev.clientX > r.left + sc.clientWidth + cmTaken() || ev.clientY > r.top + sc.clientHeight) from = spot();
  }, true);
  window.addEventListener('pointerup', () => {
    const f = from;
    from = null;
    if (f && V.doc && V.viewer.currentPageNumber !== f.page) pushBack(f);
  }, true);
})();
// Two fingers with a tool on (scrolled here, see panMove, and the pinch
// preview): a quick swipe goes one way, up and down or side to side,
// whichever it starts with; a slower, deliberate drag goes wherever the
// fingers do. (SWIPE_SPEED: px per ms.) One finger is left to the browser:
// iOS can't be made to keep its own scrolling to one direction (shutting
// the other direction mid-scroll makes the page jump).
const SWIPE_SPEED = 0.6;
const swipeAxis = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? 'x' : 'y');
/* ---- the scroll bar, and the page number on a new page */
// The scroll bar, on every device: it starts below the toolbar (the
// browser's own ran up behind it, where it couldn't be grabbed). The page
// number shows on all.
const TOUCH_UI = matchMedia('(pointer: coarse)');
const RAIL = { frame: 0, drag: null, pillTimer: 0, activeTimer: 0, lastPage: 0 };
function railMetrics() {
  const sc = $('#vScroll'), rail = $('#vRail');
  const H = rail.clientHeight, max = sc.scrollHeight - sc.clientHeight;
  const th = Math.max(36, Math.min(H, H * sc.clientHeight / Math.max(1, sc.scrollHeight)));
  return { sc, H, max, th };
}
function drawRail() {
  RAIL.frame = 0;
  const rail = $('#vRail'), m = railMetrics();
  rail.hidden = $('#viewer').hidden || !V.doc || m.max < 20;
  if (rail.hidden) return;
  const t = $('#vThumb');
  t.style.height = m.th + 'px';
  t.style.top = (m.max > 0 ? m.sc.scrollTop / m.max * (m.H - m.th) : 0) + 'px';
  if (V.viewer) $('#vThumbTip').textContent = 'Page ' + V.viewer.currentPageNumber + ' of ' + V.viewer.pagesCount;
}
const railSoon = () => { if (!RAIL.frame) RAIL.frame = requestAnimationFrame(drawRail); };
$('#vScroll').addEventListener('scroll', () => {
  railSoon();
  $('#vRail').classList.add('active');
  clearTimeout(RAIL.activeTimer);
  RAIL.activeTimer = setTimeout(() => $('#vRail').classList.remove('active'), 900);
}, { passive: true });
window.addEventListener('resize', railSoon);
try { TOUCH_UI.addEventListener('change', railSoon); } catch (err) { /* older Safari: checked on each scroll anyway */ }
(() => {
  const rail = $('#vRail'), thumb = $('#vThumb');
  const moveTo = y => {
    const m = railMetrics(), r = rail.getBoundingClientRect();
    const top = Math.max(0, Math.min(m.H - m.th, y - r.top - RAIL.drag.grab));
    m.sc.scrollTop = m.H > m.th ? top / (m.H - m.th) * m.max : 0;
  };
  // (Beside a page's top corner, where a tap bookmarks it, a finger's tap
  // on the bar is meant for that: only a drag scrolls from there.)
  const cornerAt = ev => (ev.pointerType === 'mouse' ? null : [...document.querySelectorAll('#vPages .pg-mark')].find(b => {
    const q = b.getBoundingClientRect();
    return ev.clientY >= q.top && ev.clientY <= q.bottom && q.right > rail.getBoundingClientRect().left - 60;
  }) || null);
  rail.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const tr = thumb.getBoundingClientRect();
    // On the thumb: hold it where it was grabbed. On the track: jump there.
    const grab = ev.clientY >= tr.top && ev.clientY <= tr.bottom ? ev.clientY - tr.top : tr.height / 2;
    RAIL.drag = { id: ev.pointerId, grab, from: V.doc ? spot() : null, corner: cornerAt(ev), y: ev.clientY };
    rail.classList.add('dragging');
    try { rail.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
    if (!RAIL.drag.corner) moveTo(ev.clientY);
  });
  rail.addEventListener('pointermove', ev => {
    if (!RAIL.drag || ev.pointerId !== RAIL.drag.id) return;
    ev.preventDefault();
    if (RAIL.drag.corner) {
      if (Math.abs(ev.clientY - RAIL.drag.y) < 8) return;
      RAIL.drag.corner = null;
    }
    moveTo(ev.clientY);
  });
  const end = ev => {
    if (!RAIL.drag || ev.pointerId !== RAIL.drag.id) return;
    const { from, corner } = RAIL.drag;
    RAIL.drag = null;
    rail.classList.remove('dragging');
    if (corner) { if (ev.type === 'pointerup') corner.click(); return; }
    // Dragged to another page: Back returns to where you were.
    if (from && V.doc && V.viewer.currentPageNumber !== from.page) pushBack(from);
  };
  rail.addEventListener('pointerup', end);
  rail.addEventListener('pointercancel', end);
})();
// The library's list gets the same scroll bar (touch screens), labelled
// while dragging with where it is in the sort order: the author, year,
// date or title there.
const LR = { frame: 0, drag: null, activeTimer: 0 };
const libRail = (() => {
  const rail = document.createElement('div');
  rail.className = 'v-rail l-rail';
  rail.hidden = true;
  rail.setAttribute('aria-hidden', 'true');
  rail.innerHTML = '<div class="v-grab"><span class="v-grab-tip"></span></div>';
  $('#listwrap').appendChild(rail);
  return rail;
})();
function libRailLabel() {
  const v = state.view, e = v[rowAt(listEl.scrollTop + 1)];
  if (!e) return '';
  const cut = t => (t.length > 26 ? t.slice(0, 25) + '\u2026' : t);
  if (state.sort === 'author') return cut((e.authorsInit || '').split(/,| & /)[0]);
  if (state.sort === 'year') return e.f.year || '';
  if (state.sort === 'added') return e.added.slice(0, 10);
  if (state.sort === 'title') return cut(e.f.title || '');
  if (state.sort === 'venue') return cut(e.venue || '');
  const d = colDef(state.sort);
  return d && d.cell ? cut(String(d.cell(e))) : '';
}
function drawLibRail() {
  LR.frame = 0;
  const rail = libRail, max = listEl.scrollHeight - listEl.clientHeight;
  rail.hidden = !TOUCH_UI.matches || !ENTRIES.length || max < 40 || !listEl.offsetParent;
  if (rail.hidden) return;
  // (Below the headings: in Glass, the list runs up behind them and the
  // toolbar, listOver high.)
  const H = listEl.clientHeight - listOver - 8, th = Math.max(36, Math.min(H, H * (listEl.clientHeight - listOver) / listEl.scrollHeight));
  rail.style.top = (listEl.offsetTop + listOver + 4) + 'px';
  rail.style.bottom = 'auto';
  rail.style.height = H + 'px';
  const g = rail.firstElementChild;
  g.style.height = th + 'px';
  g.style.top = (listEl.scrollTop / max * (H - th)) + 'px';
  if (LR.drag) g.firstElementChild.textContent = libRailLabel();
}
function libRailSoon() { if (!LR.frame) LR.frame = requestAnimationFrame(drawLibRail); }
listEl.addEventListener('scroll', () => {
  libRailSoon();
  libRail.classList.add('active');
  clearTimeout(LR.activeTimer);
  LR.activeTimer = setTimeout(() => libRail.classList.remove('active'), 900);
}, { passive: true });
window.addEventListener('resize', libRailSoon);
(() => {
  const rail = libRail, g = rail.firstElementChild;
  const moveTo = y => {
    const r = rail.getBoundingClientRect(), H = rail.clientHeight, th = g.offsetHeight, max = listEl.scrollHeight - listEl.clientHeight;
    const top = Math.max(0, Math.min(H - th, y - r.top - LR.drag.grab));
    listEl.scrollTop = H > th ? top / (H - th) * max : 0;
    g.firstElementChild.textContent = libRailLabel();
  };
  rail.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const gr = g.getBoundingClientRect();
    LR.drag = { id: ev.pointerId, grab: ev.clientY >= gr.top && ev.clientY <= gr.bottom ? ev.clientY - gr.top : gr.height / 2 };
    rail.classList.add('dragging');
    try { rail.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
    moveTo(ev.clientY);
  });
  rail.addEventListener('pointermove', ev => { if (LR.drag && ev.pointerId === LR.drag.id) { ev.preventDefault(); moveTo(ev.clientY); } });
  const end = ev => { if (LR.drag && ev.pointerId === LR.drag.id) { LR.drag = null; rail.classList.remove('dragging'); } };
  rail.addEventListener('pointerup', end);
  rail.addEventListener('pointercancel', end);
})();
// In the reader, a tap on an empty part of the bar at the top goes back to
// the top. (In the library, a tap on the tab that's showing does.)
const bareTap = el => !el.closest('button, a, input, select, textarea, summary, details, label, .tab, .search, .v-tab');
// (Pressed there and let go there: a press begun on a button that moved
// from under it is the button's.)
['.v-bar', '#vTabs'].forEach(sel => {
  let bare = false;
  $(sel).addEventListener('pointerdown', ev => { bare = bareTap(ev.target); });
  $(sel).addEventListener('click', ev => {
    const began = bare || !ev.isTrusted;
    bare = false;
    if (!began || !bareTap(ev.target) || !V.doc) return;
    $('#vScroll').scrollTo({ top: 0, behavior: LESS_MOTION.matches ? 'auto' : 'smooth' });
  });
});
// The page number (or the zoom: zoomPill), for a moment, at the bottom
// (above the markup toolbar if that's in the way). Not while dragging the scroll bar, which shows it.
function showPagePill(n, total) {
  const pill = $('#vPagePill');
  if (RAIL.drag || $('#viewer').hidden || (total != null && !total)) return;
  pill.textContent = total == null ? n : n + ' / ' + total;
  pill.style.bottom = '';
  pill.classList.add('show');
  const r = pill.getBoundingClientRect();
  let bottom = null;
  [$('#vPalette'), $('#vpShow'), $('#vpPanel'), $('#vBack')].forEach(o => {
    if (o.hidden) return;
    const q = o.getBoundingClientRect();
    if (q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) {
      bottom = Math.max(bottom || 0, $('.v-body').getBoundingClientRect().bottom - q.top + 10);
    }
  });
  if (bottom != null) pill.style.bottom = bottom + 'px';
  clearTimeout(RAIL.pillTimer);
  RAIL.pillTimer = setTimeout(() => pill.classList.remove('show'), 1200);
}
const BARS = { down: null, lastTap: null, tapTimer: 0, scrollAt: 0, active: new Set(), multiAt: 0, slid: null, quietTill: 0, going: 0 };
const topH = () => $('#vTop').offsetHeight;
// Hidden, the bars leave the markup toolbar, if it's their last row, at the
// top of the window (below the status bar's strip): how much of them stays.
const capH = () => { const c = $('.status-cap'); return c ? c.offsetHeight : 0; };
// (That strip is 6px even where the window starts below the status bar:
// there it only gives Safari its colour, and the toolbar goes to the very
// top, not leaving a sliver of the bar above it.)
const keptH = () => { const row = $('#vPalRow'), cap = capH(); return row.hidden || BARS.going ? 0 : topH() - row.offsetTop + (cap > 6 ? cap : 0); };
const barsNow = () => ($('#viewer').classList.contains('bars-hidden') ? keptH() : topH());
function barsKeep() { $('#viewer').style.setProperty('--bar-keep', keptH() + 'px'); }
new ResizeObserver(() => { $('#viewer').style.setProperty('--top-h', topH() + 'px'); placePalette(); }).observe($('#vTop'));
function barsHidden(on) {
  const v = $('#viewer');
  if (on === v.classList.contains('bars-hidden')) return;
  barsKeep();
  v.classList.toggle('bars-hidden', on);
  topSlide(on);
  // (The scroll bar grows or shrinks with it: its thumb drawn again, as
  // it slides and once it's there.)
  const t0 = performance.now(), each = () => { drawRail(); if (performance.now() - t0 < 340) requestAnimationFrame(each); };
  requestAnimationFrame(each);
}
// At the top of a paper, the page slides up with the bars as they go (not
// leaving their space empty above it), and back down with them if it
// hasn't been scrolled since. Further down they slide over the page, as
// ever. (Scrolled at once, then the pages eased from where they were, as
// the bars are: by translate, apart from the transform zooming uses.)
function topSlide(hide) {
  const sc = $('#vScroll'), pages = $('#vPages'), h = topH() - keptH();
  let d = 0;
  if (hide) {
    BARS.slid = null;
    if (sc.scrollTop >= h - 1) return;
    // (As far as it really goes: a short paper may not scroll so far.)
    const was = sc.scrollTop;
    sc.scrollTop = h;
    d = sc.scrollTop - was;
    if (d < 1) return;
    BARS.slid = { at: sc.scrollTop, d };
  } else {
    const s = BARS.slid;
    BARS.slid = null;
    if (!s || Math.abs(sc.scrollTop - s.at) > 2) return;
    d = -s.d;
    sc.scrollTop -= s.d;
  }
  BARS.quietTill = Date.now() + 120;
  if (LESS_MOTION.matches || !pages.animate) return;
  pages.animate({ translate: ['0 ' + d + 'px', '0 0'] }, { duration: 300, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}
// The on-screen keyboard (an iPad's, typing your notes): Safari leaves the
// page as tall as the screen and slides it up to show the caret, taking
// the bars and the sidebar's header off the top. So the reader is made to
// fit what's left above the keyboard, where it's been slid to: the paper
// stays where it was, and the bars slide back in over it.
// (Against the page's own height: innerHeight loses the keyboard too.)
// Writing below the page, it needn't slide at all: the keyboard's height is
// known from last time (the first time, guessed: an iPad's), so the panel
// makes room for it before it comes (KB.soon). If none comes (a keyboard
// of its own), that's known next time.
const KB = { h: 0, soon: 0, moved: null };
const kbKey = () => innerWidth > screenH() ? 'kbWide' : 'kbTall';
const kbGlide = { duration: 280, easing: 'cubic-bezier(.2, .8, .2, 1)' };
// (The panel below the page, eased from where it was.)
function peekFrom(top) {
  const p = $('#vPeek');
  if (p.hidden || p.classList.contains('leaving')) return;
  peekHeight(peekShare());
  if (p.classList.contains('entering')) return;
  const d = top - p.getBoundingClientRect().top;
  if (Math.abs(d) > 2 && !LESS_MOTION.matches && p.animate) p.animate({ translate: ['0 ' + d + 'px', '0 0'] }, kbGlide);
}
function kbFit() {
  const vv = window.visualViewport, v = $('#viewer'), sc = $('#vScroll');
  if (!vv || v.hidden) { kbSoonOff(); v.classList.remove('kb-up', 'kb-tight', 'kb-lift'); KB.moved = null; return; }
  const h = document.documentElement.clientHeight - vv.height * (vv.scale || 1), up = h > 120, was = v.classList.contains('kb-up');
  if (!up && KB.soon) return;
  const p0 = $('#vPeek').hidden ? 0 : $('#vPeek').getBoundingClientRect().top;
  const grew = Math.abs(KB.h - h) > 2;
  if (up) { KB.h = h; store.set(kbKey(), h); }
  kbSoonOff();
  v.classList.toggle('kb-up', up);
  // (Held wide, the keyboard leaves little: the bars and the toolbar make
  // way for what's being written, unless it's in the bars.)
  const tight = up && vv.height < 420 && !$('#vTop').contains(document.activeElement);
  v.classList.toggle('kb-tight', tight);
  // (Writing beside or below the paper, it moves up to where they were.)
  v.classList.toggle('kb-lift', tight && !!document.activeElement.closest('#vSide, #vPeek'));
  v.style.setProperty('--vv-top', (up ? vv.offsetTop : 0) + 'px');
  v.style.setProperty('--vv-h', vv.height + 'px');
  // (Turned, or a taller keyboard, with it up: the panel fitted again.)
  if (was === up) { if (up && grew && p0) peekHeight(peekShare()); return; }
  if (up && vv.offsetTop > 1) {
    const at = sc.scrollTop;
    BARS.quietTill = Date.now() + 120;
    sc.scrollTop = at + vv.offsetTop;
    KB.moved = { by: sc.scrollTop - at, at: sc.scrollTop };
    if (!tight && !v.classList.contains('bars-hidden') && !LESS_MOTION.matches && $('#vTop').animate) $('#vTop').animate({ translate: ['0 -100%', '0 0'] }, kbGlide);
  } else if (!up && KB.moved) {
    BARS.quietTill = Date.now() + 120;
    if (Math.abs(sc.scrollTop - KB.moved.at) < 3) sc.scrollTop -= KB.moved.by;
    KB.moved = null;
  }
  if (p0) peekFrom(p0);
  // (The toolbar measured with the keyboard up would stay short: fitted again.)
  setTimeout(placePalette, 50);
}
function kbSoonOff() {
  if (!KB.soon) return;
  clearTimeout(KB.soon); KB.soon = 0;
  $('#viewer').classList.remove('kb-soon');
}
$('#vPeekNotes').addEventListener('focusin', ev => {
  const v = $('#viewer'), h = store.get(kbKey(), Math.round(screenH() * (innerWidth > screenH() ? 0.5 : 0.33))), panel = $('#vPeek');
  if (!coarseMQ.matches || !window.visualViewport || KB.soon || v.classList.contains('kb-up') || !(h > 120) || !ev.target.closest('input, textarea, [contenteditable="true"]')) return;
  const top = panel.getBoundingClientRect().top, fresh = performance.now() - (PEEK.shownAt || 0) < 100;
  // (The Pencil: the iPad writes by hand then, with no keyboard, and the
  // panel moving would take the words from under its stroke.)
  if (!fresh && Date.now() - penAt < 1500) return;
  KB.h = h;
  KB.soon = setTimeout(() => {
    const t = panel.getBoundingClientRect().top;
    store.set(kbKey(), 0);
    kbSoonOff();
    peekFrom(t);
  }, 1600);
  v.style.setProperty('--kb-h', h + 'px');
  v.classList.add('kb-soon');
  if (!fresh) { peekFrom(top); return; }
  // (Just opened: put where it goes, clear of the keyboard, and uncovered
  // from the bottom up. Slid up instead, Safari found what's written in
  // out of sight below and moved the whole page to it.)
  const my = PEEK.shownAt = performance.now(), shut = 'inset(calc(100% + ' + h + 'px) 0 -100vh 0)';
  peekHeight(peekShare());
  panel.style.transition = 'none'; panel.classList.remove('entering');
  if (LESS_MOTION.matches || !panel.animate) return;
  panel.style.clipPath = shut;
  const go = () => {
    if (!panel.style.clipPath) return;
    panel.style.clipPath = ''; panel.style.transition = '';
    if (PEEK.shownAt === my && !panel.hidden) panel.animate({ clipPath: [shut, 'inset(-30px 0 -100vh 0)'] }, kbGlide);
  };
  requestAnimationFrame(() => requestAnimationFrame(go));
  setTimeout(go, 600);
});
if (window.visualViewport) { visualViewport.addEventListener('resize', kbFit); visualViewport.addEventListener('scroll', kbFit); }
const keepBars = () => !TOUCH_UI.matches || !$('#vFind').hidden || sideOpen() || fsideOpen() || !$('#vComment').hidden || panelOpen() || $('#vShare').open || $('#vRLMenu').open || V.selected;
// Something open that a tap on the page puts away, as it's pressed (it's
// gone by the time the tap is known for one): that tap does only that.
const tapCloses = () => !$('#vComment').hidden || !$('#vProof').hidden || panelOpen() || !!V.selected || !!document.querySelector('#viewer details.menu[open], #vTone, #linkMenu, #openMenu, #tabsMenu, .cc-card, #vRegion:not([hidden])') || !!(QUOTE.el && !QUOTE.el.hidden && !$('#viewer').classList.contains('bars-hidden'));
// (With the bars hidden, a tap on a passage selected still brings them back.)
window.addEventListener('pointerdown', () => { BARS.closes = tapCloses(); }, true);
// (Scrolling leaves them as they are: only a tap hides or shows them.)
// The link within the paper nearest a point, if one is within reach (px).
// (Not links to websites: a near miss shouldn't open another page.)
function linkNear(x, y, reach) {
  let best = null, bestD = reach;
  document.querySelectorAll('#vPages .annotationLayer a[href^="#"]').forEach(a => {
    const r = a.getBoundingClientRect();
    if (!r.width || r.bottom < y - reach || r.top > y + reach) return;
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d <= bestD) { best = a; bestD = d; }
  });
  return best;
}
// A tap on the page (with no tool on) hides them, or brings them back;
// so does a finger's, with a tool on and the Pencil drawing (fingers don't
// mark then). Not a touch that isn't meant as a tap: one that stops the
// page while it's still gliding, one of several fingers at once, or a
// palm (a large touch: the iPad gives a fingertip as 40 or 50px across).
// (Not the page's own slide with the bars: see topSlide.)
$('#vScroll').addEventListener('scroll', () => { if (Date.now() > BARS.quietTill) BARS.scrollAt = Date.now(); }, { passive: true });
$('#vScroll').addEventListener('pointerdown', ev => {
  const now = Date.now();
  if (BARS.active.size) BARS.multiAt = now;
  BARS.active.add(ev.pointerId);
  BARS.down = { x: ev.clientX, y: ev.clientY, t: now, gliding: now - BARS.scrollAt < 150, palm: ev.pointerType === 'touch' && Math.max(ev.width || 0, ev.height || 0) > 100 };
}, true);
['pointerup', 'pointercancel'].forEach(n => window.addEventListener(n, ev => { setTimeout(() => BARS.active.delete(ev.pointerId), 0); }, true));
$('#vScroll').addEventListener('pointerup', ev => {
  const d = BARS.down;
  BARS.down = null;
  const fingerOnly = V.tool !== 'read' && V.pencil && ev.pointerType === 'touch';
  if (!d || (V.tool !== 'read' && !fingerOnly) || !TOUCH_UI.matches) return;
  if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8 || Date.now() - d.t > 400) return;
  if (d.gliding || d.palm || BARS.active.size > 1 || Date.now() - BARS.multiAt < 400) return;
  // (Hidden, a tap brings them back wherever it lands on the paper: on a
  // mark, which it also picks up, or ending a selection.)
  const hiddenNow = $('#viewer').classList.contains('bars-hidden');
  if (ev.target.closest('a, button, .editToolbar') || LP.took) return;
  const mark = !!readMarkAt(ev.clientX, ev.clientY);
  if (!hiddenNow) {
    if (ev.target.closest('.annotationLayer section')) return;
    // Not when the tap ends a text selection.
    if (!getSelection().isCollapsed) return;
    // A tap on a mark picks it up (see above), rather than the bars.
    if (mark) return;
  }
  // Hidden, a tap on a mark brings them back, and is the mark's: not
  // taken for a link or citation beside it.
  if (mark) {
    clearTimeout(BARS.tapTimer);
    BARS.lastTap = null;
    BARS.tapTimer = setTimeout(() => barsHidden(false), 300);
    return;
  }
  // A tap just beside a link within the paper (they can be tiny, like a
  // footnote's star) is a tap on the link, not on the page.
  // (Not when it's right on a citation of its own, which has its card.)
  const near = linkNear(ev.clientX, ev.clientY, 24);
  if (near && !ccTapTarget(ev.clientX, ev.clientY)) {
    const x = ev.clientX, y = ev.clientY;
    setTimeout(() => near.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y })), 0);
    return;
  }
  // A second tap soon after, nearby, is a double tap: zoom (see
  // doubleTapZoom). So a single tap waits a moment before showing or
  // hiding the bars, as iOS does where double tap is used.
  const x = ev.clientX, y = ev.clientY, last = BARS.lastTap, now = Date.now();
  clearTimeout(BARS.tapTimer);
  if (last && now - last.t < 320 && Math.hypot(x - last.x, y - last.y) < 40) {
    BARS.lastTap = null;
    doubleTapZoom(x, y);
    return;
  }
  BARS.lastTap = { t: now, x, y };
  // A tap on a citation shows its card (see citecard.js), not the bars,
  // hidden or not; a second tap is still a double tap.
  if (ccTapAt(x, y) || BARS.closes) return;
  BARS.tapTimer = setTimeout(() => {
    BARS.lastTap = null;
    const hidden = $('#viewer').classList.contains('bars-hidden');
    if (hidden) barsHidden(false);
    else if (!keepBars()) barsHidden(true);
  }, 300);
}, true);
// Double tap (no tool on, or a finger's with the Pencil in use; touch
// screens): the page's width, then the
// column you tapped fitted to the screen (a single column, or none found:
// twice the size), then the whole page, then the width again. The spot
// you tapped stays under your finger.
// The zoom glides: the pages are laid out at the new size straight away,
// then drawn (by a transform) where they were, and eased into place.
let tapZoomEnd = 0;
function tapZoomGlide(page, change, before) {
  const pages = $('#vPages');
  clearTimeout(tapZoomEnd);
  pages.classList.remove('tap-zoom');
  pages.style.transform = '';
  before = before || page.getBoundingClientRect();
  change();
  const after = page.getBoundingClientRect(), box = pages.getBoundingClientRect();
  if (!after.width || !before.width) return;
  const k = before.width / after.width, dx = before.left - after.left, dy = before.top - after.top;
  if (Math.abs(k - 1) < 0.01 && Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  pages.style.transformOrigin = (after.left - box.left) + 'px ' + (after.top - box.top) + 'px';
  pages.style.transform = `translate(${dx}px, ${dy}px) scale(${k})`;
  pages.getBoundingClientRect();
  pages.classList.add('tap-zoom');
  pages.style.transform = '';
  tapZoomEnd = setTimeout(() => pages.classList.remove('tap-zoom'), 320);
}
function doubleTapZoom(x, y, before) {
  if (!V.viewer || !V.doc) return;
  const pagesEl = $('#vPages');
  clearTimeout(tapZoomEnd);
  pagesEl.classList.remove('tap-zoom');
  pagesEl.style.transform = '';
  const sc = $('#vScroll'), v = V.viewer.currentScaleValue;
  const page = document.elementsFromPoint(x, y).map(el => el.closest && el.closest('.page')).find(Boolean);
  if (!page) return;
  if (before && before.page !== page) before = null;
  const pr = page.getBoundingClientRect(), fy = (y - pr.top) / pr.height, fx = (x - pr.left) / pr.width;
  // After a zoom: put the same spot of the page back under the finger (or
  // the column's left edge at the screen's).
  const settle = (fl, gap) => {
    const r = page.getBoundingClientRect(), sr = sc.getBoundingClientRect();
    if (fl != null) sc.scrollLeft += r.left + fl * r.width - (sr.left + gap);
    else sc.scrollLeft += r.left + fx * r.width - x;
    sc.scrollTop += r.top + fy * r.height - y;
  };
  if (v === 'page-fit') {
    const fit = V.viewer.currentScale, r0 = page.getBoundingClientRect();
    const was = { left: r0.left, top: r0.top, width: r0.width, page };
    V.viewer.currentScaleValue = 'page-width';
    zoomPill();
    // (On a phone held upright the whole page and the page's width are the
    // same size: skip on to the column.)
    if (Math.abs(V.viewer.currentScale - fit) <= 0.02) { settle(); doubleTapZoom(x, y, was); return; }
    tapZoomGlide(page, settle, was);
    return;
  }
  if (v !== 'page-width' && v !== 'auto') {
    tapZoomGlide(page, () => {
      V.viewer.currentScaleValue = 'page-fit';
      V.viewer.scrollPageIntoView({ pageNumber: +page.dataset.pageNumber });
      zoomPill();
    }, before);
    return;
  }
  // The column: lines of text on this page within reach above and below,
  // that run under the tapped spot.
  let left = Infinity, right = -Infinity;
  for (const span of page.querySelectorAll('.textLayer span')) {
    if (/rotate/.test(span.style.transform) || !span.textContent.trim()) continue;
    const b = span.getBoundingClientRect();
    if (b.bottom < y - 250 || b.top > y + 250 || b.left > x + 12 || b.right < x - 12) continue;
    left = Math.min(left, b.left); right = Math.max(right, b.right);
  }
  const gap = 10, w = right - left;
  let k = w > 60 ? (sc.clientWidth - 2 * gap) / w : 2;
  if (k < 1.25) k = 2;
  k = Math.min(k, 4);
  tapZoomGlide(page, () => {
    zoomBy(k, x, y);
    settle(w > 60 && k !== 2 ? (left - pr.left) / pr.width : null, gap);
  }, before);
}
function clearBack() { BACK.length = 0; FWD = null; AWAY = null; $('#vBack').hidden = true; }
$('#vBackGo').addEventListener('click', () => {
  if (!V.doc) return;
  if (BACK.length) {
    const here = spot(), b = BACK.pop();
    goSpot(b);
    // With nothing further back, offer the way back to where you were.
    if (!BACK.length) FWD = here;
  } else if (FWD) {
    const here = spot(), f = FWD;
    FWD = null;
    goSpot(f);
    BACK.push(here);
  } else if (AWAY) {
    const here = spot(), page = AWAY.page;
    AWAY = null;
    V.viewer.currentPageNumber = page;
    farOver();
    BACK.push(here);
  }
  showBack();
});
// (Turned down: this device's place is the one kept from now on.)
$('#vBackX').addEventListener('click', () => { const off = AWAY && !AWAY.start; clearBack(); if (off) farOver(); });

/* ---- zoom, page, share */
const zoomBy = (factor, x, y) => {
  if (!V.viewer || !V.doc) return;
  const r = $('#vScroll').getBoundingClientRect();
  V.zoomAt = true;
  try { V.viewer.updateScale({ scaleFactor: factor, origin: [x == null ? r.left + r.width / 2 : x, y == null ? r.top + r.height / 2 : y], drawingDelay: 300 }); }
  finally { V.zoomAt = false; }
  zoomPill();
};
// (Library, chosen: the library, even from a draft opened in Reviews; Esc
// goes back to where you came from.)
$('#vClose').addEventListener('click', () => { RV.toLib = true; closeReader().finally(() => { RV.toLib = false; }); });
// Moving between the Reader and the Library: the tabs of the side you
// arrive at (the groups' in the Library, the papers' in the Reader) fade in
// from beside the switch, one after another. (However it's moved: the
// viewer's hidden is watched.)
function tabsIn(box) {
  if (!box || !box.animate || box.offsetParent === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const left = box.getBoundingClientRect().right;
  const items = [...box.querySelectorAll('#recentBtn, [role="tab"]')].filter(el => el.offsetParent !== null && el.getBoundingClientRect().left < left);
  items.slice(0, 12).forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translateX(-10px)' }, { opacity: 1, transform: 'none' }],
    { duration: 200, delay: i * 30, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'backwards' }));
}
{
  const vw = $('#viewer');
  let was = vw.hidden;
  new MutationObserver(() => {
    if (vw.hidden === was) return;
    was = vw.hidden;
    requestAnimationFrame(() => tabsIn(was ? $('#tabs') : $('#vTabs')));
  }).observe(vw, { attributes: true, attributeFilter: ['hidden'] });
}
// Page and zoom (#vView, in the bar): the page, to go to another; the zoom;
// and the page's fits. Neither number stays in the bar: each shows on the
// page for a moment as it changes.
function pageShown(n, total) {
  const inp = $('#vPageNo');
  $('#vPage').textContent = total ? 'of ' + total : '';
  if (document.activeElement !== inp) inp.value = total ? n : '';
}
function zoomPill() {
  if (V.doc && !$('#vView').open) showPagePill(Math.round(V.viewer.currentScale * 100) + '%');
}
function zoomStep(up) {
  if (!V.doc) return;
  if (up) V.viewer.increaseScale(); else V.viewer.decreaseScale();
  zoomPill();
}
function fitShown(preset) {
  // (As a paper opens: the page's width, up to 125%.)
  if (preset === 'auto' && V.viewer && V.viewer.currentScale < 1.25) preset = 'page-width';
  document.querySelectorAll('#vView [data-fit]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.fit === preset)));
}
$('#vZoomIn').addEventListener('click', () => zoomStep(true));
$('#vZoomOut').addEventListener('click', () => zoomStep(false));
$('#vView').addEventListener('click', ev => {
  const b = ev.target.closest('[data-fit]');
  if (b && V.doc) V.viewer.currentScaleValue = b.dataset.fit;
});
$('#vView').addEventListener('toggle', () => { if (V.doc) pageShown(V.viewer.currentPageNumber, V.viewer.pagesCount); });
$('#vPageNo').addEventListener('focus', ev => ev.target.select());
$('#vPageNo').addEventListener('keydown', ev => {
  if (ev.key !== 'Enter' || !V.doc) return;
  ev.preventDefault();
  const n = parseInt(ev.target.value, 10);
  if (!(n >= 1 && n <= V.viewer.pagesCount)) { toast('This paper has pages 1 to ' + V.viewer.pagesCount + '.', 2500); ev.target.select(); return; }
  ev.target.blur();
  $('#vView').open = false;
  if (n === V.viewer.currentPageNumber) return;
  pushBack();
  V.viewer.currentPageNumber = n;
});

// Search in the paper with PDF.js's find controller: every match is
// highlighted, and found in a panel of its own on the right (the magnifier,
// at the right end of the bar; Cmd-F; Esc puts it away), beside the
// sidebar, so the outline, your notes or the pages can stay open while you
// search. Where there isn't room for both (an iPad upright), search takes
// the sidebar's place while it's open, and gives it back as it was; the
// sidebar asked for then puts search away. On a phone it fills the screen.
const FS = { hidSide: false };
const fsideOpen = () => !$('#vFSide').hidden;
// (Room for both, with a page of at least 520px between them?)
function fsideRoom(sideToo) {
  if (sidePhone()) return true;
  const side = sideToo || sideOpen() ? ($('#vSide').offsetWidth || parseInt(getComputedStyle($('#viewer')).getPropertyValue('--side-w'), 10) || 200) : 0;
  const fs = $('#vFSide').offsetWidth || parseInt(getComputedStyle($('#viewer')).getPropertyValue('--fside-w'), 10) || 300;
  return window.innerWidth - side - fs >= 520;
}
function toggleFSide(open) {
  if (open && typeof barsHidden === 'function') barsHidden(false);
  // (Put away with the find bar not showing, as on a phone: matches unlit.)
  if (!open && $('#vFind').hidden && V.bus) V.bus.dispatch('findbarclose', { source: null });
  if (!open) { $('#viewer').classList.remove('srch-marks'); srchMarkSoon(); }
  paneSlide($('#vFSide'), 'right', open, () => {
    $('#vFSide').hidden = !open;
    const was = $('#viewer').classList.contains('fside-open');
    $('#viewer').classList.toggle('fside-open', open && !sidePhone());
    return was !== $('#viewer').classList.contains('fside-open');
  });
  $('#vFindBtn').setAttribute('aria-pressed', String(open || !$('#vFind').hidden));
  if (open) showSearch();
}
const searchShowing = () => !$('#vFind').hidden || fsideOpen();
function closePaperSearch() {
  const hadFocus = $('#vFSide').contains(document.activeElement) || $('#vFind').contains(document.activeElement);
  closeFind();
  if (fsideOpen()) toggleFSide(false);
  // (The sidebar it took the place of, back as it was.)
  if (FS.hidSide) { FS.hidSide = false; toggleSide(true, true); }
  $('#vFindBtn').setAttribute('aria-pressed', 'false');
  if (hadFocus) $('#vFindBtn').focus({ preventScroll: true });
  // (The marks left outlined on a phone: gone with the search.)
  if ($('#viewer').classList.contains('srch-marks')) { $('#viewer').classList.remove('srch-marks'); srchMarkSoon(); }
}
function openFind() {
  if (!V.doc) return;
  if (!fsideOpen()) {
    // (On a phone, both fill the screen: the sidebar shut, and not given back.)
    if (sideOpen() && sidePhone()) toggleSide(false, true);
    else if (sideOpen() && !fsideRoom()) { FS.hidSide = true; toggleSide(false, true); }
    toggleFSide(true);
  }
  $('#vFindBtn').setAttribute('aria-pressed', 'true');
  const input = $('#vFindInput');
  if (input.value.trim()) runFind('');
  const side = $('#vSrchInput');
  if (side) { if (!side.value && input.value) { side.value = input.value; SRCH.q = input.value; srchRun(); } side.focus(); side.select(); }
  else { input.focus(); input.select(); }
}
$('#vFSideClose').addEventListener('click', closePaperSearch);
window.addEventListener('resize', () => {
  if (!fsideOpen()) return;
  const was = $('#viewer').classList.contains('fside-open');
  $('#viewer').classList.toggle('fside-open', !sidePhone());
  if (sideOpen() && (sidePhone() || !fsideRoom())) { FS.hidSide = !sidePhone(); toggleSide(false, true); }
  if (was !== $('#viewer').classList.contains('fside-open')) { refit(); placePalette(); }
});
// Its width: dragged by its left edge (or with the arrow keys on it), kept
// on this device; double-click (or double-tap) for the usual width.
(() => {
  const grip = $('#vFSideGrip'), viewer = $('#viewer'), USUAL = 300;
  const clamp = w => Math.round(Math.max(240, Math.min(w, Math.max(240, Math.min(480, window.innerWidth * 0.45)))));
  const set = w => { const c = clamp(w); viewer.style.setProperty('--fside-w', c + 'px'); grip.setAttribute('aria-valuenow', c); grip.setAttribute('aria-valuetext', c + ' pixels wide'); return c; };
  const done = w => { store.set('fsideW', w); refit(); placePalette(); railSoon(); };
  set(store.get('fsideW', USUAL));
  let drag = null, frame = 0;
  grip.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return;
    ev.preventDefault(); ev.stopPropagation();
    drag = { id: ev.pointerId, right: $('#vFSide').getBoundingClientRect().right, w: $('#vFSide').offsetWidth };
    try { grip.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
    grip.classList.add('dragging');
    viewer.classList.add('side-sizing');
  });
  grip.addEventListener('pointermove', ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    ev.preventDefault();
    drag.x = ev.clientX;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (drag) drag.w = set(drag.right - drag.x); });
  });
  const end = ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    const w = drag.x != null ? set(drag.right - drag.x) : drag.w;
    drag = null;
    grip.classList.remove('dragging');
    viewer.classList.remove('side-sizing');
    done(w);
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  grip.addEventListener('touchstart', ev => ev.preventDefault(), { passive: false });
  grip.addEventListener('dblclick', () => done(set(USUAL)));
  let lastTap = 0;
  grip.addEventListener('pointerup', ev => {
    if (ev.pointerType === 'mouse') return;
    const now = Date.now();
    if (now - lastTap < 320) { lastTap = 0; done(set(USUAL)); } else lastTap = now;
  });
  grip.addEventListener('keydown', ev => {
    const step = ev.shiftKey ? 48 : 16;
    const d = ev.key === 'ArrowLeft' ? step : ev.key === 'ArrowRight' ? -step : 0;
    if (!d) return;
    ev.preventDefault();
    done(set($('#vFSide').offsetWidth + d));
  });
  window.addEventListener('resize', () => set(store.get('fsideW', USUAL)));
})();
function closeFind() {
  $('#vFind').hidden = true;
  $('#vFindBtn').setAttribute('aria-pressed', 'false');
  if (V.bus) V.bus.dispatch('findbarclose', { source: null });
}
function runFind(type, previous) {
  if (!V.bus || !V.doc) return;
  const query = $('#vFindInput').value.trim();
  if (!query) { $('#vFindCount').textContent = ''; V.bus.dispatch('findbarclose', { source: null }); return; }
  V.bus.dispatch('find', { source: null, type, query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: !!previous, matchDiacritics: false });
}
let findTimer;
$('#vFindBtn').addEventListener('click', () => { if (searchShowing()) closePaperSearch(); else openFind(); });
$('#vFindClose').addEventListener('click', closeFind);
$('#vFindNext').addEventListener('click', () => runFind('again', false));
$('#vFindPrev').addEventListener('click', () => runFind('again', true));
// (In any box you type in, Cmd-A, Cmd-Z, Delete and Backspace are the
// box's own: PDF.js's shortcuts for its marks, on the window, stand aside
// only for text and number boxes, and took them from a search box, a
// text area or a page you write on (notes, the report), so Cmd-A selected
// nothing and Delete deleted nothing.)
const typingBox = t => t instanceof Element && (t.isContentEditable || t.tagName === 'TEXTAREA' ||
  (t instanceof HTMLInputElement && !/^(checkbox|radio|range|file|color|button|submit|reset|image|hidden)$/.test(t.type)));
document.addEventListener('keydown', ev => {
  const t = ev.target;
  if (!typingBox(t)) return;
  const k = ev.key;
  if (k === 'Backspace' || k === 'Delete' || ((ev.metaKey || ev.ctrlKey) && /^[azy]$/i.test(k))) ev.stopPropagation();
});
$('#vFindInput').addEventListener('input', () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(() => {
    runFind('');
    // (The sidebar's search, the same words.)
    const side = $('#vSrchInput');
    if (side && side.value !== $('#vFindInput').value) { side.value = $('#vFindInput').value; SRCH.q = side.value; srchRun(); }
  }, 200);
});
$('#vFindInput').addEventListener('keydown', ev => {
  if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(findTimer); runFind('again', ev.shiftKey); }
  else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePaperSearch(); }
});
/* ---- the sidebar's search: this paper's text, highlights and notes */
// Cmd-F (or the magnifier) opens a search in the sidebar: what's found in
// the paper's text (by page), its highlights and notes, and your notes,
// each a tap away (Text first, then Marks, Notes, and All). The text's
// matches are lit in the pages too, with < > by the search box to step
// through them; a scan with no text offers OCR. (The find bar is only for
// a phone, where the sidebar covers the page.)
const SRCH = { cur: -1, q: '', seg: store.get('srchSeg', 'text'), doc: null, pages: null, loading: null, token: 0, t: 0 };
const SRCH_SEGS = [['text', 'Text'], ['marks', 'Marks'], ['notes', 'Notes'], ['all', 'All']];
// (Case, and the different hyphens, not minded; the text's length kept.)
const srchFold = s => String(s || '').toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/[^\x00-\x7f]/g, c => { const d = c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return d.length === 1 ? d : c; });
function srchHits(text, q, max) {
  const t = srchFold(text), f = srchFold(q), out = [];
  if (!f) return out;
  for (let i = t.indexOf(f); i >= 0 && out.length < max; i = t.indexOf(f, i + f.length)) out.push(i);
  return out;
}
// (Enough around it to get the gist: about a sentence each side, cut
// where a word ends.)
function srchSnip(text, i, len, around) {
  const before = around || 55, after = around ? around + 20 : 105;
  let a = Math.max(0, i - before), b = Math.min(text.length, i + len + after);
  if (a > 0) { const sp = text.indexOf(' ', a); if (sp > 0 && sp < i) a = sp + 1; }
  if (b < text.length) { const sp = text.lastIndexOf(' ', b); if (sp > i + len) b = sp; }
  return (a ? '\u2026' : '') + esc(text.slice(a, i)) + '<mark>' + esc(text.slice(i, i + len)) + '</mark>' + esc(text.slice(i + len, b)) + (b < text.length ? '\u2026' : '');
}
// The paper's text, page by page, read once (for this copy of it). A word
// broken over two lines is joined, just as PDF.js's find joins it (its
// normalize): the list and the page then count the same matches.
const srchJoin = s => s.replace(/(\p{Ll})-\n(?=\p{Ll})|(\p{Lu})-\n(?=\p{L})/gu, '$1$2').replace(/(\S-)\n/gu, '$1').replace(/\s+/g, ' ');
function srchPages() {
  if (SRCH.doc === V.doc && SRCH.loading) return SRCH.loading;
  const doc = SRCH.doc = V.doc;
  SRCH.loading = (async () => {
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      try { out.push(srchJoin((await (await doc.getPage(n)).getTextContent()).items.map(it => it.str + (it.hasEOL ? '\n' : '')).join(''))); }
      catch (err) { out.push(''); }
    }
    if (SRCH.doc === doc) SRCH.pages = out;
    return out;
  })();
  return SRCH.loading;
}
// Its highlights and notes, as the Annotations tab has them.
async function srchMarks() {
  if (SIDE.marks && SIDE.marksKey === marksKey()) return SIDE.marks;
  const d0 = V.doc, key = marksKey();
  try {
    const m = await liveMarks(null);
    if (m && V.doc === d0 && SIDE.forDoc === d0) { SIDE.marks = m; SIDE.marksKey = key; }
    return m || [];
  } catch (err) { return []; }
}
function showSearch() {
  const body = $('#vFSideBody');
  body.innerHTML = `<div class="srch"><div class="srch-box"><label>${ICON.search}<input type="search" id="vSrchInput" placeholder="Search this paper" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Search this paper" value="${esc(SRCH.q)}"></label>` +
    `<span class="srch-count" id="vSrchCount" aria-live="polite" hidden></span>` +
    `<button type="button" class="srch-step" data-srch-step="-1" hidden aria-label="Previous result" title="Previous (\u21e7Return)"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>` +
    `<button type="button" class="srch-step" data-srch-step="1" hidden aria-label="Next result" title="Next (Return)"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></div>` +
    `<div class="rel-seg srch-seg" role="tablist">` + SRCH_SEGS.map(([k, l]) => `<button type="button" role="tab" data-srch-seg="${k}" aria-selected="${SRCH.seg === k}">${l}<span class="rel-n"></span></button>`).join('') + `</div>` +
    `<div class="srch-list" id="vSrchList"></div></div>`;
  const inp = $('#vSrchInput');
  inp.addEventListener('input', () => {
    clearTimeout(SRCH.t);
    SRCH.t = setTimeout(() => {
      SRCH.q = inp.value;
      srchRun();
      // (Lit in the pages too.)
      $('#vFindInput').value = SRCH.q.trim();
      runFind('');
    }, 200);
  });
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(SRCH.t); if (SRCH.q !== inp.value) { SRCH.q = inp.value; $('#vFindInput').value = SRCH.q.trim(); srchRun().then(() => srchStep(ev.shiftKey ? -1 : 1)); } else srchStep(ev.shiftKey ? -1 : 1); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePaperSearch(); }
  });
  srchRun();
}
async function srchRun() {
  const list = $('#vSrchList');
  if (!list || !V.doc) return;
  const my = ++SRCH.token, q = SRCH.q.trim();
  const counts = n => SRCH_SEGS.forEach(([k]) => { const c = document.querySelector(`[data-srch-seg="${k}"] .rel-n`); if (c) c.textContent = n && n[k] != null ? ' ' + n[k] : ''; });
  SRCH.cur = -1; SRCH.sel = (SRCH.sel || 0) + 1;
  if (q.length < 2) { list.innerHTML = ''; counts(null); srchCount(); SRCH.mk = []; SRCH.curMk = -1; srchLight(); return; }
  if (!SRCH.pages || SRCH.doc !== V.doc) list.innerHTML = `<p class="v-side-note">Searching\u2026</p>`;
  const [pages, marks] = await Promise.all([srchPages(), srchMarks()]);
  if (my !== SRCH.token || !$('#vSrchList')) return;
  // The text: each match, under its page (the first 300).
  const text = [], textH = [];
  pages.forEach((p, i) => {
    const at = srchHits(p, q, 300 - text.length);
    if (!at.length) return;
    textH.push(`<p class="srch-page"><span>Page ${i + 1}</span><span>${at.length} result${at.length === 1 ? '' : 's'}</span></p>`);
    at.forEach((a, nth) => { const h = `<button type="button" class="srch-hit" data-srch-page="${i + 1}" data-nth="${nth}" data-srch-text><span>${srchSnip(p, a, q.length)}</span></button>`; text.push(h); textH.push(h); });
  });
  // The highlights and notes in the PDF.
  SRCH.mk = marks.filter(m => srchHits(m.text, q, 1).length || srchHits(m.note, q, 1).length);
  SRCH.curMk = -1;
  const mk = SRCH.mk.map((m, mi) => {
    const c = markColour(m), t = srchHits(m.text, q, 1).length ? m.text : m.note, at = srchHits(t, q, 1)[0];
    return `<button type="button" class="srch-hit" data-mk="${mi}" data-page="${m.page}"${m.y != null ? ` data-y="${m.y}"` : ''}><span class="srch-pg">p. ${m.page}</span>` +
      `<i class="srch-sw" style="background:${c ? c.css : 'var(--line)'}"></i><span>${srchSnip(t, at, q.length)}</span></button>`;
  });
  // Your notes, paragraph by paragraph; a tap opens them there.
  const notes = [];
  if (V.entry && BYKEY.get(V.entry.k)) {
    let nth = 0;
    notesPlain(notesOf(BYKEY.get(V.entry.k))).replace(/[*#>_`]/g, '').split(/\n\s*\n/).forEach(p => {
      srchHits(p, q, 50).forEach(at => { notes.push(`<button type="button" class="srch-hit" data-srch-note="${nth}"><span class="srch-pg">${ICON.pencil}</span><span>${srchSnip(p, at, q.length)}</span></button>`); nth++; });
    });
  }
  counts({ text: text.length >= 300 ? '300+' : text.length, marks: mk.length, notes: notes.length, all: text.length + mk.length + notes.length });
  const sec = (h, rows) => rows.length ? `<p class="rel-sec">${h}</p>` + rows.join('') : '';
  const none = SRCH.seg !== 'notes' && SRCH.seg !== 'marks' && V.scan && !OCR.file
    ? `<p class="v-side-note">This scan has no text yet.</p><p class="v-side-note"><button type="button" class="btn" data-srch-ocr>Make searchable</button></p>`
    : `<p class="v-side-note">Not found.</p>`;
  const h = SRCH.seg === 'text' ? textH.join('') : SRCH.seg === 'marks' ? mk.join('') : SRCH.seg === 'notes' ? notes.join('')
    : sec('Annotations', mk) + sec('Your notes', notes) + sec('In the text', textH);
  list.innerHTML = h || none;
  srchCount();
  srchLight();
}
// What's lit in the pages, by the tab chosen: in Text and All, every match
// (PDF.js's find); in Marks, only the matches inside the marks with the
// words, in the usual colour (the chosen mark's as the current match);
// in Notes, nothing. In Marks and Notes the page isn't moved to a match in
// the text (quiet).
const srchQuiet = () => fsideOpen() && (SRCH.seg === 'marks' || SRCH.seg === 'notes');
function srchLight() {
  const q = SRCH.q.trim();
  $('#viewer').classList.toggle('srch-marks', fsideOpen() && SRCH.seg === 'marks' && q.length > 1);
  if (!V.bus || !fsideOpen() || q.length < 2) { srchMarkSoon(); return; }
  $('#vFindInput').value = q;
  if (SRCH.seg === 'notes') V.bus.dispatch('findbarclose', { source: null });
  else runFind('highlightallchange');
  srchMarkSoon();
}
let srchMarkFrame = 0;
// (A moment after the page's drawn or its matches change; several at once, once.)
function srchMarkSoon() { clearTimeout(srchMarkFrame); srchMarkFrame = setTimeout(srchMarkPaint, 40); }
// A mark's boxes on its page, in the page's own pixels (one a line, from
// its quadrilaterals; else its rectangle).
function srchMarkBoxes(m, pv) {
  const vp = pv.viewport, out = [];
  // (Its corners turned into the page's pixels: PDF.js 6 converts points only.)
  const box = r => {
    const [x1, y1] = vp.convertToViewportPoint(r[0], r[1]), [x2, y2] = vp.convertToViewportPoint(r[2], r[3]);
    out.push({ l: Math.min(x1, x2), t: Math.min(y1, y2), r: Math.max(x1, x2), b: Math.max(y1, y2) });
  };
  if (m.quads && m.quads.length >= 8) {
    for (let i = 0; i + 7 < m.quads.length; i += 8) {
      const xs = [m.quads[i], m.quads[i + 2], m.quads[i + 4], m.quads[i + 6]], ys = [m.quads[i + 1], m.quads[i + 3], m.quads[i + 5], m.quads[i + 7]];
      box([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
  } else if (m.rect) box(m.rect);
  return out;
}
// A mark brought into view: left where it is if it's on screen already
// (false); else scrolled to a third of the way down (true); or null, if its
// place on its page isn't known (gone to as before).
function srchShowMark(m) {
  const pv = V.viewer && V.viewer.getPageView(m.page - 1), sc = $('#vScroll');
  if (!pv || !pv.div || !pv.viewport || !sc) return null;
  const boxes = srchMarkBoxes(m, pv);
  if (!boxes.length) return null;
  const pr = pv.div.getBoundingClientRect(), sx = pv.div.offsetWidth ? pr.width / pv.div.offsetWidth : 1;
  const top = pr.top + Math.min(...boxes.map(b => b.t)) * sx, bottom = pr.top + Math.max(...boxes.map(b => b.b)) * sx;
  const box = sc.getBoundingClientRect();
  let vtop = box.top;
  document.querySelectorAll('#vTop, #viewer .v-bar, #vFind').forEach(b => { if (!b.hidden && b.offsetParent !== null) vtop = Math.max(vtop, b.getBoundingClientRect().bottom); });
  if (top >= vtop + 8 && bottom <= box.bottom - 8) return false;
  pushBack();
  sc.scrollTop += top - (vtop + (box.bottom - vtop) / 3);
  return true;
}
function srchMarkPaint() {
  srchMarkFrame = 0;
  const on = $('#viewer').classList.contains('srch-marks') && V.viewer;
  document.querySelectorAll('#vPages .textLayer .highlight.in-mark').forEach(el => el.classList.remove('in-mark', 'cur-mk'));
  if (!on) return;
  const byPage = new Map();
  (SRCH.mk || []).forEach((m, i) => { if (!byPage.has(m.page)) byPage.set(m.page, []); byPage.get(m.page).push([m, i]); });
  for (const [n, list] of byPage) {
    const pv = V.viewer.getPageView(n - 1);
    if (!pv || !pv.div || !pv.viewport) continue;
    const all = [];
    list.forEach(([m, i]) => srchMarkBoxes(m, pv).forEach(bx => all.push(Object.assign(bx, { cur: i === SRCH.curMk }))));
    // (The words lit by the search: kept only inside these marks; the chosen one's as the current match.)
    const pr = pv.div.getBoundingClientRect(), sx = pv.div.offsetWidth ? pr.width / pv.div.offsetWidth : 1;
    pv.div.querySelectorAll('.textLayer .highlight').forEach(h => {
      const r = h.getBoundingClientRect(), l = (r.left - pr.left) / sx, t = (r.top - pr.top) / sx, rr = (r.right - pr.left) / sx, b = (r.bottom - pr.top) / sx;
      const cx = (l + rr) / 2, cy = (t + b) / 2;
      const inBoxes = all.filter(bx => cx >= bx.l - 1 && cx <= bx.r + 1 && cy >= bx.t - 2 && cy <= bx.b + 2);
      if (inBoxes.length) { h.classList.add('in-mark'); if (inBoxes.some(bx => bx.cur)) h.classList.add('cur-mk'); }
    });
  }
}
// Stepping through what's found: the < > by the search box, Return and
// shift-Return in it, or the arrow keys in the list. The one chosen is
// marked, and gone to; in the text, it's the match lit as chosen in the
// page (the page moving only if it's out of sight).
const srchRows = () => [...document.querySelectorAll('#vSrchList .srch-hit')];
const srchPageOf = r => +(r.dataset.srchPage || r.dataset.page || 0);
function srchCount() {
  const el = $('#vSrchCount');
  if (!el) return;
  const n = srchRows().length, all = n >= 300 && SRCH.seg === 'text' ? '300+' : n;
  el.textContent = !n ? '' : SRCH.cur >= 0 ? (SRCH.cur + 1) + ' of ' + all : all + ' found';
  // (Nothing found: no count, and no < > to press.)
  el.hidden = !n;
  document.querySelectorAll('[data-srch-step]').forEach(b => { b.hidden = !n; });
}
// (PDF.js's chosen match moved on its own, by Cmd-G or the phone's find
// bar: the list follows. Not while a result chosen here is on its way.)
function srchSyncCur() {
  const sel = V.find && V.find.selected;
  if (!sel || sel.pageIdx < 0 || !fsideOpen() || SRCH.busy) return;
  const rows = srchRows(), i = rows.findIndex(r => r.dataset.srchText != null && +r.dataset.srchPage === sel.pageIdx + 1 && +r.dataset.nth === sel.matchIdx);
  if (i < 0 || i === SRCH.cur) return;
  SRCH.cur = i;
  rows.forEach(r => { r.classList.toggle('current', r === rows[i]); if (r === rows[i]) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current'); });
  rows[i].scrollIntoView({ block: 'nearest' });
  srchCount();
}
function srchStep(d) {
  const rows = srchRows(), n = rows.length;
  if (!n) return;
  let i;
  if (SRCH.cur >= 0) i = (SRCH.cur + d + n) % n;
  else {
    // (None chosen yet: the first from this page on, or the last before it.)
    const here = V.viewer ? V.viewer.currentPageNumber : 1;
    i = d > 0 ? rows.findIndex(r => srchPageOf(r) >= here) : rows.map(srchPageOf).findLastIndex(p => p && p <= here);
    if (i < 0) i = d > 0 ? 0 : n - 1;
  }
  srchGo(i, true);
}
function srchGo(i, stepped) {
  const rows = srchRows(), row = rows[i];
  if (!row) return;
  SRCH.cur = i;
  rows.forEach(r => { r.classList.toggle('current', r === row); if (r === row) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current'); });
  row.scrollIntoView({ block: 'nearest' });
  if (stepped && document.activeElement && document.activeElement.closest('#vSrchList')) row.focus();
  srchCount();
  if (row.dataset.srchText != null) {
    const p = +row.dataset.srchPage;
    if (!pageInView(p)) pushBack();
    srchSelect(p - 1, +row.dataset.nth);
    // (On a phone the sidebar covers the page: a tap puts it away, with the
    // find bar to go on from there.)
    if (sidePhone() && !stepped) { $('#vFind').hidden = false; toggleFSide(false); $('#vFindBtn').setAttribute('aria-pressed', 'true'); }
  } else if (row.dataset.srchNote != null) {
    // (A note: your notes open in the sidebar there, the words chosen.)
    const q = SRCH.q.trim(), nth = +row.dataset.srchNote;
    if (!sideOpen()) toggleSide(true);
    showSideTab('notes');
    setTimeout(() => srchInNotes(q, nth), 120);
  } else if (row.dataset.page) {
    // (A mark: gone to, and glowing there.)
    SRCH.curMk = row.dataset.mk != null ? +row.dataset.mk : -1;
    srchMarkSoon();
    const n = +row.dataset.page, y = row.dataset.y, m = row.dataset.mk != null && SRCH.mk ? SRCH.mk[+row.dataset.mk] : null;
    // (Moved only if the mark isn't on screen, as a match in the text is.)
    const shown = m ? srchShowMark(m) : null;
    if (shown === null) {
      if (n !== V.viewer.currentPageNumber || y) pushBack();
      if (y) V.viewer.scrollPageIntoView({ pageNumber: n, destArray: [null, { name: 'XYZ' }, null, +y + 40, null], allowNegativeOffset: true });
      else if (!pageInView(n)) V.viewer.scrollPageIntoView({ pageNumber: n });
    }
    if (sidePhone() && !stepped) {
      const marksOn = $('#viewer').classList.contains('srch-marks');
      toggleFSide(false);
      if (marksOn) { $('#viewer').classList.add('srch-marks'); srchMarkSoon(); }
    }
  }
}
// A match in the text chosen: PDF.js's find made to choose that one (the
// nth on its page) as its current match, lit in the page.
async function srchSelect(pi, nth) {
  const fc = V.find, q = SRCH.q.trim(), doc = V.doc;
  if (!fc || !V.bus || !q) return;
  // (These words searched for by PDF.js first, if they aren't yet.)
  if (!fc.state || fc.state.query !== q) { $('#vFindInput').value = q; runFind(''); }
  // (Its search settled, and that page's matches counted, first.)
  const my = SRCH.sel = (SRCH.sel || 0) + 1, until = performance.now() + 5000;
  const ready = () => !fc._dirtyMatch && !fc._findTimeout && fc._resumePageIdx == null && fc._pageMatches[pi];
  SRCH.busy = my;
  try { while (!ready() && performance.now() < until) await new Promise(r => setTimeout(r, 50)); }
  finally { if (SRCH.busy === my) SRCH.busy = 0; }
  if (my !== SRCH.sel || V.doc !== doc || !ready()) return;
  const m = fc._pageMatches[pi];
  // (PDF.js reads the page's text a little differently, and found none
  // there: the page, at least.)
  if (!m.length) { if (!pageInView(pi + 1)) V.viewer.scrollPageIntoView({ pageNumber: pi + 1 }); return; }
  nth = Math.min(nth, m.length - 1);
  fc._offset = { pageIdx: pi, matchIdx: nth > 0 ? nth - 1 : null, wrapped: false };
  // (PDF.js starts again from the page on screen if the last match chosen
  // is out of sight: not here, where the one to choose is given.)
  const vis = fc.onIsPageVisible;
  fc.onIsPageVisible = () => true;
  try { runFind('again', false); } finally { fc.onIsPageVisible = vis; }
}
// A note found: the notes open there, the words chosen.
function srchInNotes(q, nth) {
  const ed = RN.ed;
  if (!ed) return;
  const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
  let n, k = 0;
  while ((n = w.nextNode())) {
    for (const at of srchHits(n.data, q, 50)) {
      if (k++ < nth) continue;
      const r = document.createRange();
      r.setStart(n, at); r.setEnd(n, at + q.length);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      (n.parentElement || ed).scrollIntoView({ block: 'center' });
      return;
    }
  }
}
$('#vFSideBody').addEventListener('keydown', ev => {
  if (!ev.target.closest('#vSrchList') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[ev.key];
  if (!d) return;
  ev.preventDefault(); ev.stopPropagation();
  srchStep(d);
});
$('#vFSideBody').addEventListener('click', ev => {
  const seg = ev.target.closest('[data-srch-seg]');
  if (seg) {
    SRCH.seg = seg.dataset.srchSeg; store.set('srchSeg', SRCH.seg);
    document.querySelectorAll('[data-srch-seg]').forEach(b => b.setAttribute('aria-selected', String(b === seg)));
    srchRun();
    return;
  }
  const st = ev.target.closest('[data-srch-step]');
  if (st) { srchStep(+st.dataset.srchStep); return; }
  const ocr = ev.target.closest('[data-srch-ocr]');
  if (ocr) { ocr.classList.add('busy'); ocr.disabled = true; makeSearchable(); return; }
  // (A result: chosen, and gone to (a mark by [data-page], above).)
  const hit = ev.target.closest('.srch-hit');
  if (hit) srchGo(srchRows().indexOf(hit), false);
});
// (Its items, as the details' Share menu has them, before Google Drive.)
$('#vDrive').insertAdjacentHTML('beforebegin', shareItems(k => `data-vshare="${k}"`, true) + '<hr class="mi-sep">');
// (The draft itself, not a referee's report.)
const vShareRev = () => { const x = V.entry && !V.entry.referee && V.entry.review; return x && V.file && V.file.id === x.fileId ? x : null; };
// Share and Download follow the paper: a Feedback or Supervision draft
// with a report goes with the report as its first page (Clean: the draft
// without your marks, the report still first). Journals' drafts don't:
// their reports go through the journal's forms.
const vShareWithRep = () => { const x = vShareRev(), y = x && (RV.items[x.id] || x); return y && !rvJournal(y.kind) && !rpDoc(y, false).empty ? y : null; };
// (Its shortcuts, yours as they are now, each time it opens.)
$('#vShare').addEventListener('toggle', () => {
  if (!$('#vShare').open) return;
  const rep = !!vShareWithRep();
  $('#vShare [data-vshare="s0"] span').textContent = rep ? 'Share with the report\u2026' : 'Share\u2026';
  $('#vShare [data-vshare="d0"] span').textContent = rep ? 'Download with the report' : 'Download';
  $('#vShare [data-vshare="s1"]').setAttribute('aria-label', rep ? 'Share the draft clean (no marks), with the report' : 'Share a clean copy (no annotations)');
  $('#vShare [data-vshare="d1"]').setAttribute('aria-label', rep ? 'Download the draft clean (no marks), with the report' : 'Download a clean copy (no annotations)');
  $('#vShare').querySelectorAll('[data-key-hint]').forEach(k => { k.textContent = keyHint(k.dataset.keyHint); });
  $('#vShare').querySelectorAll('[data-key-title]').forEach(b => { b.title = b.getAttribute('aria-label') + ' (' + keyHint(b.dataset.keyTitle) + ')'; });
});
$('#vShare').addEventListener('click', async ev => {
  const b = ev.target.closest('[data-vshare]');
  if (!b) return;
  $('#vShare').open = false;
  if (!V.file) return;
  if (b.dataset.vshare === 'pr') { openSharePages(V.entry, V.file, true); return; }
  const rep = vShareWithRep();
  if (rep) { rpAnnotated(rep, null, b.dataset.vshare[0] === 'd' ? 'download' : 'share', b.dataset.vshare[1] === '1'); return; }
  const mail = b.dataset.vshare[0] === 'd' ? 'download' : V.entry ? mailOf(V.entry) : null;
  if (b.dataset.vshare[1] === '1') { prepareShare(V.file, true, mail, $('#vShare summary')); return; }
  if (!V.bytes) { toast('The paper is still downloading.', 2000); return; }
  if (V.drawing) { await commitDrawing(); V.drawing = false; if (V.tool !== 'read') setTool(V.tool); }
  try {
    openIn((V.dirty || V.bmDirty) && V.doc ? await realLines(await withBookmarks(await V.doc.saveDocument()), V.file.id) : V.bytes, V.file.n, null, null, mail);
  } catch (err) { toast(errText(err), 5000, null, false, 'problem'); }
});
window.addEventListener('resize', () => {
  if ($('#viewer').hidden || !V.doc) return;
  const v = V.viewer.currentScaleValue;
  if (v === 'auto' || v === 'page-width' || v === 'page-fit') V.viewer.currentScaleValue = v;
});
// Zooming by pinch or trackpad: the pages are scaled on screen while the
// gesture lasts (cheap), and PDF.js lays them out and redraws them once at
// the end, rather than at every step.
// With two fingers the pages also follow the fingers (move is how far
// they've gone), so zooming and moving the page happen together.
const PINCH = { k: 1, x: 0, y: 0, timer: 0, s0: null, move: [0, 0] };
function zoomPreview(k, x, y, move) {
  if (!V.doc) return;
  const sc = $('#vScroll'), pages = $('#vPages');
  if (PINCH.k === 1 && !pages.classList.contains('zooming')) {
    clearTimeout(tapZoomEnd);
    pages.classList.remove('tap-zoom');
    const r = sc.getBoundingClientRect();
    PINCH.x = x; PINCH.y = y;
    PINCH.s0 = [sc.scrollLeft, sc.scrollTop];
    pages.style.transformOrigin = (sc.scrollLeft + x - r.left) + 'px ' + (sc.scrollTop + y - r.top) + 'px';
    pages.classList.add('zooming');
  }
  const scale = V.viewer.currentScale;
  PINCH.k = Math.max(0.25 / scale, Math.min(10 / scale, k));
  PINCH.move = move || [0, 0];
  // Any scrolling the browser did meanwhile is taken off, so the page
  // moves just as the fingers do.
  const tx = PINCH.move[0] + sc.scrollLeft - PINCH.s0[0], ty = PINCH.move[1] + sc.scrollTop - PINCH.s0[1];
  pages.style.transform = `translate(${tx}px, ${ty}px) scale(${PINCH.k})`;
}
function zoomCommit() {
  clearTimeout(PINCH.timer);
  const sc = $('#vScroll'), pages = $('#vPages'), k = PINCH.k, [mx, my] = PINCH.move, s0 = PINCH.s0;
  // The page under the fingers, and where the preview shows it.
  const page = document.elementsFromPoint(PINCH.x + mx, PINCH.y + my).map(el => el.closest && el.closest('.page')).find(Boolean);
  const shown = page && page.getBoundingClientRect();
  pages.style.transform = '';
  pages.classList.remove('zooming');
  PINCH.k = 1; PINCH.move = [0, 0]; PINCH.s0 = null;
  // Zoom about where the fingers started, then move by as far as they went.
  if (s0) { sc.scrollLeft = s0[0]; sc.scrollTop = s0[1]; }
  if (Math.abs(k - 1) > 0.02) zoomBy(k, PINCH.x, PINCH.y);
  if (mx || my) { sc.scrollLeft -= mx; sc.scrollTop -= my; }
  // PDF.js centres pages narrower than the screen, which its zoom doesn't
  // allow for; line the page up with where the preview had it.
  if (shown) {
    const now = page.getBoundingClientRect();
    sc.scrollLeft += now.left - shown.left;
    sc.scrollTop += now.top - shown.top;
  }
}
// Ctrl + scroll wheel, and trackpad pinch outside Safari. (Safari sends its
// own gesture events, below, so there it isn't needed; a wheel listener
// that can cancel scrolling makes every scroll wait for it.)
if (!('GestureEvent' in window)) {
  $('#vScroll').addEventListener('wheel', ev => {
    if (!ev.ctrlKey || !V.doc) return;
    ev.preventDefault();
    zoomPreview(PINCH.k * Math.exp(-ev.deltaY / 120), ev.clientX, ev.clientY);
    clearTimeout(PINCH.timer);
    PINCH.timer = setTimeout(zoomCommit, 180);
  }, { passive: false });
}

// Pinch to zoom with two fingers: scale (and move) what's on screen while
// the fingers move, then let PDF.js redraw at the new size.
(() => {
  const sc = $('#vScroll'), pages = $('#vPages');
  let pinch = null, gesture = 1;
  const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  // Two fingers on a touch screen. The listeners are passive (they never
  // hold up scrolling); the scroll area's touch-action keeps the browser
  // from zooming the whole page.
  sc.addEventListener('touchstart', ev => {
    const fingers = Array.from(ev.touches).filter(t => t.touchType !== 'stylus');
    if (fingers.length !== 2) return;
    const x = (fingers[0].clientX + fingers[1].clientX) / 2, y = (fingers[0].clientY + fingers[1].clientY) / 2;
    // On a phone, the gesture is one or the other: a pinch zooms (without
    // moving the page) and a two-finger drag moves it (without zooming),
    // decided by which the fingers do first. On an iPad, both at once.
    pinch = { d: gap(fingers), x, y, mode: phoneMQ.matches ? null : 'both', t0: performance.now() };
    zoomPreview(1, x, y);
  }, { passive: true });
  sc.addEventListener('touchmove', ev => {
    const fingers = Array.from(ev.touches).filter(t => t.touchType !== 'stylus');
    if (!pinch || fingers.length !== 2) return;
    const x = (fingers[0].clientX + fingers[1].clientX) / 2, y = (fingers[0].clientY + fingers[1].clientY) / 2;
    let k = gap(fingers) / pinch.d;
    const mv = [x - pinch.x, y - pinch.y];
    // On an iPad, the page doesn't zoom until the fingers have pinched (or
    // spread) by 30 px, and by more than half as far as they've moved
    // together, so a two-finger scroll doesn't wobble the size; from there
    // it zooms smoothly on.
    if (pinch.mode === 'both') {
      const spread = Math.abs(gap(fingers) - pinch.d);
      if (!pinch.zoomFrom && spread > 30 && spread > 0.5 * Math.hypot(mv[0], mv[1])) pinch.zoomFrom = k;
      k = pinch.zoomFrom ? k / pinch.zoomFrom : 1;
    }
    // (On a phone: a clear pinch or spread, more than half as far as the
    // fingers have moved together, zooms; otherwise a move of the fingers
    // together moves the page.)
    if (!pinch.mode) {
      const spread = Math.abs(gap(fingers) - pinch.d), move = Math.hypot(mv[0], mv[1]);
      if (spread > Math.max(24, 0.15 * pinch.d) && spread > 0.5 * move) pinch.mode = 'zoom';
      else if (move > 14) pinch.mode = 'pan';
      else return;
    }
    // With a tool on, two fingers scroll in one direction (see panMove).
    if (V.tool !== 'read' && !V.pencil && Math.hypot(mv[0], mv[1]) >= 8) {
      pinch.axis = pinch.axis || (Math.hypot(mv[0], mv[1]) / Math.max(1, performance.now() - pinch.t0) >= SWIPE_SPEED ? swipeAxis(mv[0], mv[1]) : 'free');
      if (pinch.axis !== 'free') mv[pinch.axis === 'x' ? 1 : 0] = 0;
    }
    if (pinch.mode === 'zoom') zoomPreview(k, PINCH.x, PINCH.y, [0, 0]);
    else if (pinch.mode === 'pan') zoomPreview(1, PINCH.x, PINCH.y, mv);
    else zoomPreview(k, PINCH.x, PINCH.y, mv);
  }, { passive: true });
  const endPinch = ev => {
    if (!pinch || ev.touches.length >= 2) return;
    pinch = null;
    zoomCommit();
  };
  sc.addEventListener('touchend', endPinch, { passive: true });
  sc.addEventListener('touchcancel', endPinch, { passive: true });
  // Safari's own pinch gestures: a trackpad on a Mac. (On iPad the touch
  // listeners above handle it.)
  document.addEventListener('gesturestart', ev => {
    if ($('#viewer').hidden) return;
    ev.preventDefault();
    gesture = 1;
    if (!coarseMQ.matches && V.doc) zoomPreview(1, ev.clientX, ev.clientY);
  });
  document.addEventListener('gesturechange', ev => {
    if ($('#viewer').hidden || pinch || !V.doc) return;
    ev.preventDefault();
    if (coarseMQ.matches) return;
    zoomPreview(ev.scale, PINCH.x, PINCH.y);
  });
  document.addEventListener('gestureend', ev => {
    if ($('#viewer').hidden || pinch || !V.doc || coarseMQ.matches) return;
    ev.preventDefault();
    zoomCommit();
  });
})();

// (Moved to pdflib.js.)
const cleanName = name => name.replace(/\s*\.pdf$/i, '') + ' (clean).pdf';


// "Share to...": the PDF as is, or a clean copy, from the button (anchor)
// in the reader or the details. The share sheet only opens straight after
// a click, so if getting the PDF from Drive or making the copy takes a
// while, a bar fills along the button's foot, and then "ready" appears
// under it, to click; quicker, the share sheet opens at once. A download
// is saved as soon as it's ready. The last clean copy is kept, for the same
// PDF. (mail: the citation to go with it; see openIn.)
const mailOf = e => ({ subject: String(e.f.title || e.k).replace(/[{}]/g, ''), text: citeRef(e).text });
const CLEAN = { src: null, made: null };
function shareProgress(anchor) {
  if (!anchor || !anchor.getBoundingClientRect().width) return { set() {}, creep() {}, done() {}, none: true };
  anchor.classList.add('share-busy');
  const bar = document.createElement('span');
  bar.className = 'share-prog';
  anchor.appendChild(bar);
  let w = 0, timer = 0;
  const put = f => { w = Math.max(w, Math.min(1, f)); bar.style.width = (w * 100) + '%'; };
  return {
    set: put,
    // (Making a clean copy can't be measured: the bar creeps on, and fills
    // when it's done.)
    creep() { clearInterval(timer); timer = setInterval(() => put(w + (0.92 - w) * 0.08), 150); },
    done() { clearInterval(timer); put(1); setTimeout(() => { bar.remove(); anchor.classList.remove('share-busy'); }, 250); },
  };
}
function showReady(note, name, label, go, anchor) {
  const bar = $('#readyBar'), r = anchor && anchor.getBoundingClientRect();
  bar.querySelector('span').innerHTML = `<b>${esc(note)}</b> \u00b7 ${esc(name)}`;
  const b = bar.querySelector('#readyGo');
  b.lastChild.textContent = label;
  b.onclick = () => { bar.hidden = true; go(); };
  // (Under the button, pointing to it; or, with none in sight, at the foot.)
  const pop = r && r.width > 0;
  bar.classList.toggle('ready-pop', !!pop);
  Object.assign(bar.style, pop ? { top: (r.bottom + 10) + 'px', right: Math.max(8, innerWidth - r.right - 8) + 'px', bottom: 'auto', left: 'auto' } : { top: '', right: '', bottom: '', left: '' });
  if (pop) bar.style.setProperty('--arrow', Math.max(10, r.width / 2 + 3) + 'px');
  bar.hidden = false;
  b.focus();
}
async function prepareShare(file, clean, mail, anchor) {
  if (!clean && recentPdfs.has(file.id)) { openIn(recentPdfs.get(file.id), file.n, null, null, mail); return; }
  const t0 = performance.now(), prog = shareProgress(anchor);
  if (prog.none) toast(recentPdfs.has(file.id) ? 'Making a clean copy\u2026' : 'Getting the PDF from ' + STORE_NAME() + '\u2026', 0);
  try {
    let bytes = await getPdfBytes(file, f => prog.set(clean ? f * 0.5 : f)), name = file.n, note = '';
    if (clean) {
      if (CLEAN.src !== bytes) {
        if (prog.none) toast('Making a clean copy\u2026', 0);
        prog.creep();
        CLEAN.made = await cleanPdf(bytes);
        CLEAN.src = bytes;
      }
      bytes = CLEAN.made.bytes;
      name = cleanName(file.n);
      note = CLEAN.made.removed ? 'Clean copy ready' : 'No annotations to remove';
    }
    prog.done();
    if (prog.none) toast('', 1);
    // (Downloading needs no click of its own, as the share sheet does.)
    if (mail === 'download') { openIn(bytes, name, null, null, 'download'); return; }
    const ready = () => showReady(note || 'Ready', name, 'Share', () => openIn(bytes, name, null, null, mail), anchor);
    // (Soon enough after the click: the share sheet at once; if the
    // browser says it's too late after all, "ready".)
    if (performance.now() - t0 < (window.LIBLANDE_SHARE_WAIT == null ? 800 : window.LIBLANDE_SHARE_WAIT)) openIn(bytes, name, null, null, mail, ready); else ready();
  } catch (err) {
    prog.done();
    toast((clean ? 'Couldn\u2019t make a clean copy: ' : 'Couldn\u2019t get the PDF: ') + errText(err), 6000);
  }
}
$('#readyClose').addEventListener('click', () => { $('#readyBar').hidden = true; });

// Print or export: some or all of a PDF's pages, downloaded, shared or
// printed (made here; the file in Drive is untouched).
// The range is in the PDF's own page numbers; the printed ones are shown,
// and go in the file's name and the message, only when they're known for
// sure (the PDF's page labels or, in the reader, printedPage's sure ones).
// Its picks: the page you're on (in the reader), and a book's chapters
// from the library (where their printed pages can be found in the PDF),
// or else the PDF's own contents. From the details, the PDF is fetched
// and opened for the sheet (SP.own), closed with it.
const SP = { tok: 0, own: null };
// (inReader: from the reader's menu, the open paper: its page, and its
// marks not yet saved. at: 'page', just the page you're on.)
// Its choices are kept, for a draft in Reviews and for the rest apart.
async function openSharePages(entry, file, inReader, at) {
  if (!file) return;
  spClose();
  const here = !!(inReader && V.doc && V.file && V.file.id === file.id);
  // (What can go with it: a draft's report, the Notes tab's notes.)
  const ne = entry && (BYKEY.get(entry.k) || rvByKey(entry.k)), x = ne && !ne.referee && ne.review && (RV.items[ne.review.id] || ne.review);
  SP.optKey = x ? 'printOptsRv' : 'printOpts';
  // (With the comments open beside the page: in the margin to begin with,
  // the choice kept for other times left as it is.)
  SP.cm = here && cmShown() ? 'margin' : '';
  const my = SP.tok, po = prOpts();
  Object.assign(SP, { entry, file, here, doc: here ? V.doc : null, bytes: null, N: here ? V.doc.numPages : 0, labels: null,
    picks: [], kind: '', pp: new Map(), clean: po.clean, swapped: false, show: 0 });
  SP.prRep = x && !rpDoc(x, false).empty ? x : null;
  SP.prNotes = ne && String(notesOf(ne) || '').trim() ? ne : null;
  sheet = { mode: 'pages' };
  // (Download and Share... beside Print; on a narrow screen, as icons.)
  const acts = (gs ? `<button type="button" class="btn sheet-go sp-dl" data-sp-dl aria-label="Download" title="Download it, as a PDF">${ICON.download}<span>Download</span></button>` +
    `<button type="button" class="btn sheet-go sp-dl" data-sp-sh aria-label="Share" title="Share it, as a PDF">${ICON.share}<span>Share\u2026</span></button>` : '');
  const head = sheetHead('Print or export', `${ICON.print}<span>Print</span>`).replace('<button type="submit"', acts + '<button type="submit"');
  const prMore =
    `<fieldset class="fld grp-fieldset"><legend>Comments, written out</legend><div class="seg sp-seg pr-seg3" role="radiogroup" aria-label="Comments, written out">` +
    `<button type="button" role="radio" data-pr-cm="no">No</button><button type="button" role="radio" data-pr-cm="margin">In the margin</button><button type="button" role="radio" data-pr-cm="end">At the end</button></div>` +
    `<p class="pr-hint" id="prCmHint"></p></fieldset>` +
    (SP.prRep || SP.prNotes ? `<fieldset class="fld grp-fieldset"><legend>With it</legend>` +
      (SP.prRep ? `<label class="pr-ck"><input type="checkbox" id="prRep"${po.rep ? ' checked' : ''}><span><b>The report</b><small>First, as you\u2019d send it (not what\u2019s for the editor)</small></span></label>` : '') +
      (SP.prNotes ? `<label class="pr-ck"><input type="checkbox" id="prNotes"${po.notes ? ' checked' : ''}><span><b>Notes</b><small>From the Notes tab, after the pages</small></span></label>` : '') +
      `</fieldset>` : '');
  showSheet(head +
    `<fieldset class="fld grp-fieldset"><legend>Pages</legend>` +
    `<div class="sp-range"><span class="sp-unit">PDF pages</span><input id="spFrom" type="text" inputmode="numeric" autocomplete="off" aria-label="First page">` +
    `<span class="sp-of">to</span><input id="spTo" type="text" inputmode="numeric" autocomplete="off" aria-label="Last page"><span class="sp-of" id="spOf"></span></div>` +
    `<p class="sp-printed" id="spPrinted" hidden></p><div class="sp-picks" id="spPicks"></div></fieldset>` +
    `<fieldset class="fld grp-fieldset"><legend>The PDF</legend><div class="seg sp-seg" role="radiogroup" aria-label="The PDF">` +
    `<button type="button" role="radio" data-sp-clean="0">With your marks</button><button type="button" role="radio" data-sp-clean="1">Clean</button></div></fieldset>` + prMore +
    `<div class="sp-sum" id="spSum" aria-live="polite"></div><div class="dup-note" id="spNote" hidden></div>`, 'Print');
  $('#sheet').classList.add('pr-sheet-mode');
  // (Which pages after what to make: as the mockup has it.)
  $('#spSum').before($('#spFrom').closest('fieldset'));
  $('#sheet').classList.add('head-mode', 'compact');
  spSegs();
  spEnable(false);
  try {
    if (!here) {
      sheetMsg('Getting the PDF\u2026');
      SP.bytes = await getPdfBytes(file);
      if (my !== SP.tok) return;
      SP.own = SP.doc = await openPdf(await loadPdfJs(), { data: SP.bytes.slice(0) }).promise;
      if (my !== SP.tok) { spClose(); return; }
      SP.N = SP.doc.numPages;
      sheetMsg('');
    }
    const L = await SP.doc.getPageLabels().catch(() => null);
    SP.labels = L && L.length === SP.N && L.some((l, i) => l !== String(i + 1)) ? L : null;
    await spFindPicks();
    if (my !== SP.tok) return;
  } catch (err) {
    if (my !== SP.tok) return;
    sheetMsg('');
    spNote(isOffline() ? 'You\u2019re offline, and this PDF isn\u2019t kept on this device. Try again when you\u2019re connected.' : 'Couldn\u2019t get the PDF: ' + errText(err), true);
    return;
  }
  const cur = here ? V.viewer.currentPageNumber : 0;
  $('#spOf').textContent = 'of ' + SP.N;
  $('#spFrom').value = here && at === 'page' ? cur : 1;
  $('#spTo').value = here && at === 'page' ? cur : SP.N;
  spEnable(true);
  spSegs();
  spPicksHTML();
  spShow();
  if (!coarseMQ.matches) { $('#spFrom').focus(); $('#spFrom').select(); }
}
function spClose() {
  SP.tok++;
  if (SP.own) { const d = SP.own; SP.own = null; closePdf(d).catch(() => {}); }
  SP.doc = null; SP.bytes = null;
}
function spEnable(on) {
  ['#spFrom', '#spTo'].forEach(s => { const el = $(s); if (el) el.disabled = !on; });
  $('#sheetBody').querySelectorAll('.sheet-go, .sp-seg button').forEach(b => { b.disabled = !on; });
  $('#sheetSave').disabled = !on;
}
function spNote(msg, warn) {
  const n = $('#spNote');
  if (!n) return;
  n.hidden = !msg;
  n.classList.toggle('warn', !!warn);
  n.innerHTML = msg ? (warn ? ICON.alert : '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.3"/></svg>') + `<span>${esc(msg)}</span>` : '';
}
function spSegs() {
  $('#sheetBody').querySelectorAll('[data-sp-clean]').forEach(b => b.setAttribute('aria-checked', String((b.dataset.spClean === '1') === SP.clean)));
  const po = prOpts();
  $('#sheetBody').querySelectorAll('[data-pr-cm]').forEach(b => { b.setAttribute('aria-checked', String(!SP.clean && b.dataset.prCm === po.cm)); b.disabled = SP.clean; });
  const h = $('#prCmHint');
  if (h) h.textContent = SP.clean ? 'Only with your marks.' : (po.cm === 'margin' ? 'Each page with its comments beside it.' : po.cm === 'end' ? 'Numbers on the marks, the comments listed after.' : 'Printed: the marks, not the comments.') +
    (gs ? ' Downloads keep them as PDF comments.' : '');
}
// A page's printed number, {page, sure}, or null where it can't be told.
async function spPrinted(n) {
  if (SP.pp.has(n)) return SP.pp.get(n);
  let r = null;
  if (SP.labels) r = { page: SP.labels[n - 1], sure: /^(\d+|[ivxlcdm]+)$/i.test(SP.labels[n - 1] || '') };
  else if (SP.here && V.doc === SP.doc) r = await printedPage(n).catch(() => null);
  SP.pp.set(n, r);
  return r;
}
async function spPrintedRange(r) {
  const a = await spPrinted(r.from), b = r.to === r.from ? a : await spPrinted(r.to);
  if (!a || !b || !a.sure || !b.sure) return null;
  if (/^\d+$/.test(a.page) && /^\d+$/.test(b.page) && +b.page - +a.page !== r.to - r.from) return null;
  return { a: a.page, b: b.page };
}
const spPP = pr => pr.a === pr.b ? 'p. ' + pr.a : 'pp. ' + pr.a + '\u2013' + pr.b;
// The page an entry of the PDF's outline goes to, or 0.
async function outlinePage(doc, it) {
  try {
    const d = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
    return !Array.isArray(d) || d[0] == null ? 0 : typeof d[0] === 'object' ? (await doc.getPageIndex(d[0])) + 1 : Number.isInteger(d[0]) ? d[0] + 1 : 0;
  } catch (err) { return 0; }
}
// The book's chapters (the entry's, or the book it's a chapter of), each
// found in the PDF by its printed pages; else the PDF's contents.
async function spFindPicks() {
  const e = SP.entry, N = SP.N, doc = SP.doc;
  const bookKey = e && (isBook(e) ? e.k : CHAPTER_OF.get(e.k));
  const chs = (bookKey && CHAPTERS.get(bookKey)) || [];
  let toPdf = null;
  if (chs.length && SP.labels) {
    const at = new Map();
    SP.labels.forEach((l, i) => { if (!at.has(l)) at.set(l, i + 1); });
    toPdf = p => at.get(String(p)) || 0;
  } else if (chs.length && SP.here) {
    const cur = V.viewer.currentPageNumber, r = await spPrinted(cur);
    if (r && r.sure && /^\d+$/.test(r.page)) { const off = +r.page - cur; toPdf = p => p - off; }
  }
  const out = [];
  if (toPdf) for (const c of chs) {
    const m = /^(\d+)\s*[-\u2013\u2014]+\s*(\d+)$/.exec(String(c.f.pages || '').replace(/[{}]/g, '').trim());
    if (!m) continue;
    const a = toPdf(+m[1]), b = toPdf(+m[2]);
    if (a >= 1 && b >= a && b <= N) out.push({ title: (c.f.chapter ? shownValue(String(c.f.chapter)) + '. ' : '') + shownValue(String(c.f.title || c.k)), from: a, to: b, pages: 'pp. ' + m[1] + '\u2013' + m[2] });
  }
  if (out.length && (bookKey === e.k || out.length > 1)) { SP.picks = out; SP.kind = 'Chapter'; return; }
  // The PDF's contents: its top level (or, under a single heading, the level below it).
  let items = (await doc.getOutline().catch(() => null)) || [];
  if (items.length === 1 && items[0].items && items[0].items.length > 1) items = items[0].items;
  const starts = [];
  for (const it of items.slice(0, 300)) {
    const p = await outlinePage(doc, it);
    if (p >= 1 && p <= N) starts.push({ title: String(it.title || '').trim() || 'Untitled', from: p });
  }
  starts.sort((a, b) => a.from - b.from);
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    s.to = i + 1 < starts.length ? Math.max(s.from, starts[i + 1].from - 1) : N;
    const pr = await spPrintedRange(s);
    s.pages = pr ? spPP(pr) : s.from === s.to ? String(s.from) : s.from + '\u2013' + s.to;
  }
  SP.picks = starts.length > 1 ? starts : [];
  SP.kind = 'Section';
}
async function spPicksHTML() {
  const el = $('#spPicks');
  if (!el) return;
  let h = '';
  h += `<button type="button" class="btn sp-pick" data-sp-all>All pages <small>${SP.N}</small></button>`;
  if (SP.here) {
    const cur = V.viewer.currentPageNumber, pr = await spPrinted(cur);
    h += `<button type="button" class="btn sp-pick" data-sp-here>This page <small>${esc(pr && pr.sure ? 'p. ' + pr.page : String(cur))}</small></button>`;
  }
  if (SP.picks.length) h += `<details class="menu sp-ch"><summary class="btn sp-pick" aria-label="${SP.kind}"><span class="sp-ch-t">${SP.kind}</span><small class="sp-ch-p"></small>${ICON.chev}</summary>` +
    `<div class="menu-list" role="menu">` + SP.picks.map((p, i) => `<button type="button" role="menuitem" class="mi" data-sp-pick="${i}"><span class="sp-ch-name">${esc(p.title)}</span><small>${esc(p.pages)}</small></button>`).join('') + `</div></details>`;
  el.innerHTML = h;
  el.hidden = !h;
}
// The range typed: "61" and "83", or "61-83" in the first box; kept to the
// PDF's pages, a backwards one turned round, an empty "to" one page.
const spRead = () => pageRange($('#spFrom').value, $('#spTo').value, SP.N);
function pageRange(a, b, N) {
  const num = v => /^\s*\d+\s*$/.test(v) ? +v : null;
  const m = /^\s*(\d+)\s*[-\u2013\u2014:]+\s*(\d+)\s*$/.exec(a);
  if (m) { a = m[1]; b = m[2]; }
  const x0 = num(a), y0 = String(b).trim() === '' ? x0 : num(b);
  if (x0 == null || y0 == null) return { bad: true };
  let x = Math.max(1, Math.min(N, x0)), y = Math.max(1, Math.min(N, y0)), swapped = false;
  if (y < x) { [x, y] = [y, x]; swapped = true; }
  return { from: x, to: y, swapped };
}
function spFix() {
  const r = spRead();
  if (r.bad) return r;
  $('#spFrom').value = r.from; $('#spTo').value = r.to;
  SP.swapped = r.swapped;
  return r;
}
function spName(r, pr, o) {
  const base = o && o.rep ? rpAnnotName(o.rep).replace(/\.pdf$/, '') : SP.file.n.replace(/\s*\.pdf$/i, '');
  const part = r.from === 1 && r.to === SP.N ? '' : ', ' + (pr ? (pr.a === pr.b ? 'p. ' + pr.a : 'pp. ' + pr.a + '-' + pr.b) : r.from === r.to ? 'PDF page ' + r.from : 'PDF pages ' + r.from + '-' + r.to);
  return base + part + (SP.clean ? ' (clean)' : '') + '.pdf';
}
// What will be made: the printed pages, the chosen pick, the count and the
// file's name (and, with room, its first and last pages).
async function spShow() {
  if (!sheet || sheet.mode !== 'pages' || !SP.N) return;
  const my = ++SP.show, r = spRead();
  if (r.bad) return;
  sheetMsg('');
  const pr = await spPrintedRange(r);
  if (my !== SP.show || !$('#spSum')) return;
  const p = $('#spPrinted');
  p.hidden = !pr && !SP.swapped;
  p.innerHTML = (pr ? `Printed ${pr.a === pr.b ? 'page' : 'pages'} <b>${esc(pr.a === pr.b ? pr.a : pr.a + '\u2013' + pr.b)}</b>` : '') +
    (SP.swapped ? `<span class="sp-swap">${pr ? ' \u00b7 ' : ''}Swapped: the last page came first</span>` : '');
  const i = SP.picks.findIndex(x => x.from === r.from && x.to === r.to), ch = $('#spPicks .sp-ch');
  if (ch) {
    ch.querySelector('.sp-ch-t').textContent = i >= 0 ? SP.picks[i].title : SP.kind;
    ch.querySelector('.sp-ch-p').textContent = i >= 0 ? SP.picks[i].pages : '';
    ch.querySelectorAll('[data-sp-pick]').forEach(b => b.classList.toggle('cur', +b.dataset.spPick === i));
  }
  prSum(r, r.to - r.from + 1, pr);
}
function spBusy(btn, on) {
  spEnable(!on);
  if (!on) spSegs();
  $('#sheetCancel').disabled = on;
  const x = $('#sheetBody .sheet-x');
  if (x) x.disabled = on;
  if (btn) btn.classList.toggle('busy', on);
}
// (how: 'print', 'download' or 'share'.)
async function spGo(how) {
  if (!sheet || sheet.mode !== 'pages' || !SP.N) return;
  const r = spFix();
  if (r.bad) { sheetMsg('Type page numbers, like 12 to 20.', true); return; }
  spShow();
  if (how === 'print') { prGo(r); return; }
  const download = how === 'download', my = SP.tok;
  const t0 = performance.now(), file = SP.file, entry = SP.entry, clean = SP.clean, po = prOpts();
  const o = { r, N: SP.N, clean, cm: clean ? 'no' : po.cm, rep: SP.prRep && po.rep ? SP.prRep : null, notes: SP.prNotes && po.notes ? SP.prNotes : null,
    label: n => (SP.labels && SP.labels[n - 1]) || String(n) };
  const btn = $(download ? '#sheetBody [data-sp-dl]' : '#sheetBody [data-sp-sh]');
  spBusy(btn, true);
  try {
    o.src = await prSrc(file, clean);
    if (my !== SP.tok) return;
    const bytes = await exMake(o);
    if (my !== SP.tok) return;
    const pr = r.from === 1 && r.to === SP.N ? null : await spPrintedRange(r), name = spName(r, pr, o);
    spBusy(btn, false);
    closeSheet();
    if (download) { openIn(bytes, name, null, null, 'download'); return; }
    const mail = entry ? mailOf(entry) : null;
    if (mail && pr) { mail.subject += ', ' + spPP(pr); mail.text += '\n\n' + (pr.a === pr.b ? 'Page ' + pr.a : 'Pages ' + pr.a + '\u2013' + pr.b) + '.'; }
    const ready = () => showReady('Ready', name, 'Share', () => openIn(bytes, name, null, null, mail), null);
    // (As prepareShare: soon enough after the click, the share sheet at once.)
    if (performance.now() - t0 < (window.LIBLANDE_SHARE_WAIT == null ? 800 : window.LIBLANDE_SHARE_WAIT)) openIn(bytes, name, null, null, mail, ready); else ready();
  } catch (err) {
    if (my !== SP.tok) return;
    spBusy(btn, false);
    sheetMsg('Couldn\u2019t make the PDF: ' + errText(err), true);
  }
}
$('#sheetBody').addEventListener('click', ev => {
  if (!sheet || sheet.mode !== 'pages') return;
  if (ev.target.closest('[data-sp-dl]')) { ev.preventDefault(); spGo('download'); return; }
  if (ev.target.closest('[data-sp-sh]')) { ev.preventDefault(); spGo('share'); return; }
  const c = ev.target.closest('[data-sp-clean]');
  if (c) { SP.clean = c.dataset.spClean === '1'; prOpts({ clean: SP.clean }); spSegs(); spShow(); return; }
  const cm = ev.target.closest('[data-pr-cm]');
  if (cm) { prOpts({ cm: cm.dataset.prCm }); spSegs(); spShow(); return; }
  const set = (a, b) => { $('#spFrom').value = a; $('#spTo').value = b; SP.swapped = false; spShow(); };
  if (ev.target.closest('[data-sp-all]')) { set(1, SP.N); return; }
  if (ev.target.closest('[data-sp-here]')) { const n = V.viewer.currentPageNumber; set(n, n); return; }
  const p = ev.target.closest('[data-sp-pick]');
  if (p) { const x = SP.picks[+p.dataset.spPick]; p.closest('details').open = false; if (x) set(x.from, x.to); }
});
$('#sheetBody').addEventListener('input', ev => { if (sheet && sheet.mode === 'pages' && /^sp(From|To)$/.test(ev.target.id)) { SP.swapped = false; spShow(); } });
$('#sheetBody').addEventListener('change', ev => {
  if (!sheet || sheet.mode !== 'pages') return;
  if (ev.target.id === 'prRep') { prOpts({ rep: ev.target.checked }); spShow(); }
  else if (ev.target.id === 'prNotes') { prOpts({ notes: ev.target.checked }); spShow(); }
});
$('#sheetBody').addEventListener('change', ev => {
  if (!sheet || sheet.mode !== 'pages' || !/^sp(From|To)$/.test(ev.target.id)) return;
  if (spFix().bad) sheetMsg('Type page numbers, like 12 to 20.', true); else spShow();
});

/* ------------------------------------------------------------ Print */
// Share's Print...: the Pages sheet's choices (which pages, clean or with
// your marks), and what you wrote in comments (beside each page or listed
// after them), a draft's report (first) and the Notes tab's notes (after).
// The pages are drawn here, as pictures for the printer, into a layer only
// printing shows (#printRoot): Safari printing a PDF itself, in a web app,
// prints blank or the app's page.
const PR = { tok: 0, urls: [], root: null, timer: 0 };
// (The last choices, kept.)
function prOpts(set) {
  const k = SP.optKey || 'printOpts', o = Object.assign({ clean: false, cm: 'margin', rep: true, notes: false }, store.get(k, {}));
  if (set) { Object.assign(o, set); store.set(k, o); if (set.cm) SP.cm = ''; }
  if (SP.cm) o.cm = SP.cm;
  return o;
}
// A comment's edge on paper: its mark's colour, a pale one stronger (a
// highlighter's yellow can hardly be seen as a thin line on white).
function prEdge(color) {
  const c = (String(color || '').match(/\d+/g) || []).slice(0, 3).map(Number);
  if (c.length < 3) return null;
  if (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] < 170) return c;
  const top = Math.max(...c);
  return c.map(v => Math.round(Math.max(0, top - (top - v) * 2.2) * 0.88));
}
// What will come out, said under the choices.
function prSum(r, n, pr) {
  const po = prOpts(), parts = [];
  if (SP.prRep && po.rep) parts.push('the report first');
  if (!SP.clean && po.cm === 'margin') parts.push('comments in the margin');
  if (!SP.clean && po.cm === 'end') parts.push('comments after');
  if (SP.prNotes && po.notes) parts.push('notes after');
  $('#spSum').innerHTML = `<span class="sp-txt"><b>${n.toLocaleString()} ${n === 1 ? 'page' : 'pages'}</b>, ${SP.clean ? 'clean' : 'with your marks'}` +
    (parts.length ? '<br><span class="sp-fn">' + esc(parts.join(', ').replace(/^./, c => c.toUpperCase())) + '</span>' : '') +
    (gs ? '<br><span class="sp-fn">' + esc(spName(r, r.from === 1 && r.to === SP.N ? null : pr, { rep: SP.prRep && po.rep ? SP.prRep : null })) + '</span>' : '') + '</span>';
  spNote('');
}
// The PDF as it is now: in the reader, your marks saved or not.
async function prSrc(file, clean) {
  if (SP.here && V.file && V.file.id === file.id && V.bytes) {
    if (!clean && V.drawing) { await commitDrawing(); V.drawing = false; if (V.tool !== 'read') setTool(V.tool); }
    return !clean && (V.dirty || V.bmDirty) && V.doc ? realLines(await withBookmarks(await V.doc.saveDocument()), file.id) : V.bytes;
  }
  return SP.bytes || getPdfBytes(file);
}
async function prGo(r) {
  const file = SP.file, clean = SP.clean, po = prOpts(), my = SP.tok;
  const o = { r, clean, cm: clean ? 'no' : po.cm, rep: SP.prRep && po.rep ? SP.prRep : null, notes: SP.prNotes && po.notes ? SP.prNotes : null };
  const btn = $('#sheetBody .sheet-go[type="submit"]');
  spBusy(btn, true);
  try {
    o.src = await prSrc(file, clean);
  } catch (err) {
    if (my !== SP.tok) return;
    spBusy(btn, false);
    sheetMsg('Couldn\u2019t get the PDF: ' + errText(err), true);
    return;
  }
  // (The sheet closed meanwhile: nothing printed.)
  if (my !== SP.tok) return;
  spBusy(btn, false);
  closeSheet();
  return prRun(o);
}
function prClear() {
  PR.tok++;
  clearTimeout(PR.timer);
  if (PR.root) { PR.root.remove(); PR.root = null; }
  PR.urls.forEach(u => URL.revokeObjectURL(u));
  PR.urls = [];
  document.body.classList.remove('pr-printing');
}
// A drawn page's own side margins, left out where comments go beside it
// (its words then print nearly as big as on the other pages): where what's
// on it begins and ends across, 0 to 1. Looked for in a small copy.
function prSides(c) {
  const s = document.createElement('canvas');
  s.width = 300; s.height = Math.max(1, Math.round(300 * c.height / c.width));
  const ctx = s.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, s.width, s.height);
  const d = ctx.getImageData(0, 0, s.width, s.height).data;
  let a = s.width, b = -1;
  for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) < 235) { const x = (i / 4) % s.width; if (x < a) a = x; if (x > b) b = x; }
  s.width = s.height = 0;
  return b - a < 60 ? [0, 1] : [Math.max(0, a / 300 - 0.02), Math.min(1, (b + 1) / 300 + 0.02)];
}
// Each page at about 144 dpi, as a JPEG; the comments numbered in page
// order, each placed by its mark's top right corner.
async function prRun(o) {
  prClear();
  const my = PR.tok;
  const cancel = { label: 'Cancel', run: () => { if (my === PR.tok) prClear(); } };
  const say = t => toast(t, 0, cancel, true);
  say('Getting the pages ready\u2026');
  let doc = null, c = null;
  try {
    doc = await openPdf(await loadPdfJs(), { data: o.src.slice(0) }).promise;
    if (my !== PR.tok) return;
    const L = await doc.getPageLabels().catch(() => null);
    const label = n => (L && L[n - 1]) || String(n);
    const marks = o.cm === 'no' ? [] : ((await collectMarks(doc, null)) || []).filter(m => m.page >= o.r.from && m.page <= o.r.to && String(m.note || '').trim());
    if (my !== PR.tok) return;
    marks.forEach((m, i) => { m.n = i + 1; });
    const total = o.r.to - o.r.from + 1, pages = [];
    // (Long prints a little coarser: the iPad keeps every picture.)
    const px = total > 120 ? 1100 : total > 40 ? 1400 : 1700;
    // (No comments in these pages: full size, nothing beside them.)
    if (o.cm === 'margin' && !marks.length) o.cm = 'no';
    c = document.createElement('canvas');
    for (let n = o.r.from; n <= o.r.to; n++) {
      if (my !== PR.tok) return;
      if (total > 1) say(`Getting page ${(n - o.r.from + 1).toLocaleString()} of ${total.toLocaleString()} ready\u2026`);
      const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(2, px / Math.max(v1.width, v1.height)) });
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      // (Clean: no marks drawn; else the marks as saved.)
      await page.render({ canvasContext: ctx, viewport: vp, annotationMode: o.clean ? 0 : 1 }).promise;
      // (With comments beside it: without its own side margins.)
      const beside = o.cm === 'margin' && marks.some(m => m.page === n);
      const [x0, x1] = beside ? prSides(c) : [0, 1];
      let pic = c;
      if (x1 - x0 < 1) {
        pic = document.createElement('canvas');
        pic.width = Math.round((x1 - x0) * c.width); pic.height = c.height;
        pic.getContext('2d').drawImage(c, -Math.round(x0 * c.width), 0);
      }
      const blob = await new Promise(res => pic.toBlob(res, 'image/jpeg', 0.88));
      const ratio = pic.height / pic.width;
      if (pic !== c) pic.width = pic.height = 0;
      page.cleanup();
      if (my !== PR.tok) return;
      const url = URL.createObjectURL(blob);
      PR.urls.push(url);
      // (A mark with no place: no number on the page; its comment at the top.)
      const on = marks.filter(m => m.page === n).map(m => {
        if (!m.rect) return Object.assign({}, m, { left: -1, top: 0 });
        const rc = m.rect, a = vp.convertToViewportPoint(rc[0], rc[1]), b = vp.convertToViewportPoint(rc[2], rc[3]);
        return Object.assign({}, m, { left: Math.min(97, (Math.max(a[0], b[0]) / vp.width - x0) / (x1 - x0) * 100), top: Math.max(0, Math.min(a[1], b[1]) / vp.height * 100) });
      });
      pages.push({ url, on, ratio, beside, part: x1 - x0, n });
    }
    c.width = c.height = 0;
    closePdf(doc).catch(() => {});
    doc = null;
    // (Sizes in inches, to fit A4 and Letter with half-inch margins, and
    // some room to spare where a browser keeps wider ones.)
    const W = 7.0, H = 9.4;
    let h = o.rep ? `<section class="pr-sheet pr-text">${rpDoc(o.rep, false).html}</section>` : '';
    for (const pg of pages) {
      // (Beside comments, no bigger than the page would be alone. A page
      // with none is its full size, with nothing beside it.)
      const alone = Math.min(W, H / (pg.ratio * pg.part)), w = pg.beside ? Math.min(5.2, alone * pg.part) : alone;
      const nums = o.cm === 'no' ? '' : pg.on.filter(m => m.left >= 0).map(m => `<span class="pr-n" style="left:${m.left.toFixed(2)}%;top:${m.top.toFixed(2)}%">${m.n}</span>`).join('');
      const img = `<div class="pr-img" style="width:${w.toFixed(3)}in"><img src="${pg.url}" alt="" style="aspect-ratio:1/${pg.ratio.toFixed(5)}">${nums}</div>`;
      h += pg.beside
        ? `<section class="pr-sheet pr-page pr-margin" data-label="${esc(label(pg.n))}">${img}<aside class="pr-cms" style="width:${(W - w - 0.12).toFixed(3)}in;height:${(w * pg.ratio).toFixed(3)}in">` +
          pg.on.map(m => `<div class="pr-c" data-top="${m.top.toFixed(2)}"${prEdge(m.color) ? ` style="border-left-color:rgb(${prEdge(m.color).join(',')})"` : ''}><b>${m.n}</b> ${esc(String(m.note).trim())}</div>`).join('') + `</aside></section>`
        : `<section class="pr-sheet pr-page">${img}</section>`;
    }
    if (o.cm === 'end' && marks.length) {
      h += `<section class="pr-sheet pr-text"><h2>Comments</h2>` + marks.map(m => `<div class="pr-e"><span class="pr-p">p.\u00a0${esc(label(m.page))}</span><div><b>${m.n}</b> ${esc(String(m.note).trim())}` +
        (m.text ? `<div class="pr-q">\u201c${esc(m.text.length > 240 ? m.text.slice(0, 240) + '\u2026' : m.text)}\u201d</div>` : '') + `</div></div>`).join('') + `</section>`;
    }
    if (o.notes) h += `<section class="pr-sheet pr-text"><h2>Notes</h2>${mdToHtml(notesPlain(notesOf(o.notes)))}</section>`;
    const root = PR.root = document.createElement('div');
    root.id = 'printRoot';
    root.className = 'pr-root pr-measure';
    root.innerHTML = h;
    document.body.appendChild(root);
    // (Beside its mark, else just below the comment before it; what
    // still doesn't fit, listed on a sheet after that page.)
    root.querySelectorAll('.pr-cms').forEach(a => {
      const place = () => {
        const Hpx = a.offsetHeight;
        let below = 0;
        for (const c of a.children) {
          const y = Math.max(+c.dataset.top / 100 * Hpx, below);
          c.style.top = (y / Hpx * 100).toFixed(2) + '%';
          below = y + c.offsetHeight + 4;
        }
        return below <= Hpx;
      };
      if (place()) return;
      a.classList.add('tight');
      const more = [];
      while (!place() && a.children.length > 1) { const last = a.lastElementChild; last.remove(); more.unshift(last); }
      if (!more.length) return;
      const sec = a.closest('section'), ex = document.createElement('section');
      ex.className = 'pr-sheet pr-text';
      ex.innerHTML = `<h2>Page ${esc(sec.dataset.label)}: more comments</h2>`;
      more.forEach(c => { const d = document.createElement('div'); d.className = 'pr-e pr-e1'; d.innerHTML = '<div>' + c.innerHTML + '</div>'; ex.appendChild(d); });
      sec.after(ex);
    });
    root.classList.remove('pr-measure');
    document.body.classList.add('pr-printing');
    toast('', 1);
    window.print();
    // (Kept a while: Safari can say it's done before the printer has the
    // pages, and in a web app on the iPad print() may do nothing at all.)
    PR.timer = setTimeout(() => { if (my === PR.tok) prClear(); }, 10 * 60000);
  } catch (err) {
    if (my !== PR.tok) return;
    prClear();
    toast('Couldn\u2019t get it ready to print: ' + errText(err), 6000);
  } finally {
    if (c) c.width = c.height = 0;
    if (doc) closePdf(doc).catch(() => {});
  }
}
// Download and Share...: a real PDF, made with pdf-lib. The pages chosen
// (clean, or with your marks, which stay PDF comments); comments written
// out: numbers on the marks and, in the margin, a wider page with each
// comment beside its mark (what doesn't fit, and a turned page's, listed
// after), or all listed after the pages; a draft's report before, notes
// after.
async function exMake(o) {
  let bytes = o.r.from === 1 && o.r.to === o.N ? o.src : await pagesPdf(o.src, o.r.from, o.r.to);
  if (o.clean) bytes = (await cleanPdf(bytes)).bytes;
  let marks = [];
  if (o.cm !== 'no') {
    const pj = await openPdf(await loadPdfJs(), { data: bytes.slice(0) }).promise;
    try { marks = ((await collectMarks(pj, null)) || []).filter(m => String(m.note || '').trim()); } finally { closePdf(pj).catch(() => {}); }
    marks.forEach((m, i) => { m.n = i + 1; });
  }
  const page = m => o.label(m.page + o.r.from - 1);
  let listed = [], head = '';
  if (marks.length) {
    const P = await loadPdfLib(), doc = await pdfLibOpen(bytes);
    const F = await doc.embedFont(P.StandardFonts.Helvetica), FB = await doc.embedFont(P.StandardFonts.HelveticaBold);
    const ink = P.rgb(0.478, 0.361, 0), black = P.rgb(0, 0, 0);
    // (Each comment's edge, in its mark's colour.)
    const edge = m => { const c = prEdge(m.color); return c ? P.rgb(c[0] / 255, c[1] / 255, c[2] / 255) : P.rgb(0.886, 0.761, 0); };
    doc.getPages().forEach((pg, i) => {
      const on = marks.filter(m => m.page === i + 1);
      if (!on.length) return;
      const box = pg.getCropBox(), k = Math.max(0.7, Math.min(1.6, Math.min(box.width, box.height) / 612));
      // (Each number at its mark's top right corner, inside the page.)
      const badges = () => on.forEach(m => {
        if (!m.rect) return;
        const t = String(m.n), sz = 8 * k, w = FB.widthOfTextAtSize(t, sz) + 4 * k, h = 10.5 * k;
        const x = Math.max(box.x, Math.min(box.x + box.width - w, Math.max(m.rect[0], m.rect[2]) - w * 0.3));
        const y = Math.max(box.y, Math.min(box.y + box.height - h, Math.max(m.rect[1], m.rect[3]) - h * 0.4));
        pg.drawRectangle({ x, y, width: w, height: h, color: P.rgb(1, 0.953, 0.769), borderColor: ink, borderWidth: 0.5 });
        pg.drawText(t, { x: x + 2 * k, y: y + 2.6 * k, size: sz, font: FB, color: black });
      });
      if (o.cm !== 'margin' || pg.getRotation().angle % 360) { badges(); if (o.cm === 'margin') listed.push(...on); return; }
      // (The page made wider at the right, the page itself and its marks
      // as they were; each comment level with its mark, else just below
      // the one before.)
      const extra = Math.round(Math.max(200, box.width * 0.5)), right = box.x + box.width, mb = pg.getMediaBox();
      pg.setMediaBox(mb.x, mb.y, Math.max(mb.x + mb.width, right + extra) - mb.x, mb.height);
      pg.setCropBox(box.x, box.y, box.width + extra, box.height);
      ['TrimBox', 'BleedBox', 'ArtBox'].forEach(b => pg.node.delete(P.PDFName.of(b)));
      pg.drawRectangle({ x: right, y: box.y, width: extra, height: box.height, color: P.rgb(1, 1, 1) });
      pg.drawLine({ start: { x: right, y: box.y }, end: { x: right, y: box.y + box.height }, thickness: 0.5, color: P.rgb(0.75, 0.75, 0.75) });
      const sz = 8.5 * k, ld = sz * 1.3, x0 = right + 14 * k, width = extra - 26 * k, foot = box.y + 18 * k;
      let below = box.y + box.height - 18 * k;
      for (let j = 0; j < on.length; j++) {
        const m = on[j], num = m.n + '  ', nw = FB.widthOfTextAtSize(num, sz);
        const lines = pdfWrap(String(m.note).trim(), F, sz, width - nw), h = lines.length * ld;
        // (Level with its mark; near the foot, up as far as it must, but
        // not over the comment before it.)
        let top = Math.min(m.rect ? Math.max(m.rect[1], m.rect[3]) : below, below);
        if (top - h < foot) top = Math.min(below, foot + h);
        if (top - h < foot) { listed.push(...on.slice(j)); break; }
        pg.drawLine({ start: { x: x0 - 6 * k, y: top }, end: { x: x0 - 6 * k, y: top - h + 2 * k }, thickness: 2.2 * k, color: edge(m) });
        pg.drawText(num, { x: x0, y: top - sz, size: sz, font: FB, color: ink });
        lines.forEach((l, li) => pg.drawText(l, { x: x0 + nw, y: top - sz - li * ld, size: sz, font: F, color: black }));
        below = top - h - 5 * k;
      }
      badges();
    });
    bytes = await doc.save();
    if (o.cm === 'end') { listed = marks; head = 'Comments'; } else head = 'More comments';
  }
  const item = m => `<p><b>p. ${esc(page(m))}, ${m.n}.</b> ${esc(String(m.note).trim())}</p>` +
    (m.text ? `<blockquote><p><i>\u201c${esc(m.text.length > 240 ? m.text.slice(0, 240) + '\u2026' : m.text)}\u201d</i></p></blockquote>` : '');
  let back = listed.length ? `<h3>${head}</h3>` + listed.map(item).join('') : '';
  if (o.notes) back += `<h3>Notes</h3>` + mdToHtml(notesPlain(notesOf(o.notes)));
  if (!back && !o.rep) return bytes;
  return aroundPdf(o.rep ? await rpPdfBytes(o.rep) : null, bytes, back ? await htmlPdfBytes(back, '') : null);
}
// Words in lines of a width, in the letters the PDF's fonts have (lines
// kept where the text breaks them; a word too long for a line, cut).
function pdfWrap(text, font, size, width) {
  const out = [], fits = t => font.widthOfTextAtSize(t, size) <= width;
  String(text).split('\n').forEach(par => {
    let line = '';
    rpWin(par).split(/ +/).forEach(w => {
      while (w && !fits(w)) {
        if (line) { out.push(line); line = ''; }
        let n = w.length - 1;
        while (n > 1 && !fits(w.slice(0, n))) n--;
        out.push(w.slice(0, n)); w = w.slice(n);
      }
      if (!w) return;
      const t = line ? line + ' ' + w : w;
      if (fits(t)) { line = t; return; }
      out.push(line); line = w;
    });
    out.push(line);
  });
  return out;
}
// (Gone a minute after printing; the next print clears it at once.)
window.addEventListener('afterprint', () => {
  if (!PR.root) return;
  const my = PR.tok;
  clearTimeout(PR.timer);
  PR.timer = setTimeout(() => { if (my === PR.tok) prClear(); }, 60000);
});
// Cmd-P: the sheet, for the paper in the reader or chosen in the library
// (not the browser printing the app's page).
// (Cmd on a Mac or iPad; Ctrl elsewhere.)
document.addEventListener('keydown', ev => {
  const mod = /Mac|iP(hone|ad|od)/.test(navigator.platform || '') ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
  if (!mod || ev.altKey || ev.shiftKey || ev.code !== 'KeyP' || ev.repeat) return;
  ev.preventDefault();
  if (sheet) return;
  if (!$('#viewer').hidden) {
    if (V.file) openSharePages(V.entry, V.file, true);
    return;
  }
  const rev = $('#reviews');
  const e = (!rev || rev.hidden) && state.selKey && BYKEY.get(state.selKey), f = e && (e.files || []).find(x => /\.pdf$/i.test(x.n || ''));
  if (f) openSharePages(e, f, false);
  else toast(rev && !rev.hidden ? 'Open a draft to print it.' : 'Choose a paper with a PDF to print it.', 3000);
});
