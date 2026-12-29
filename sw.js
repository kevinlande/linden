/*
 * Linden on GitHub Pages: what lets it open, and open papers, offline.
 * (build.py fills in VERSION, VENDOR_FILES and APP_FILES, the app's own
 * scripts and styles in app/.)
 *
 * - The app (index.html, app/, server.js, the icon): from this version's
 *   copy, kept whole at install (if any part can't be fetched, the install
 *   fails and the version before stays). A new version installs beside it
 *   and waits; the page says when to switch (see server.js), and the old
 *   copy goes once the new one is in use. So every part is from one
 *   version, online or not.
 * - The libraries (PDF.js with its stylesheet, icons and fonts, pdf-lib, JSZip),
 *   served from the site's own vendor/ folder: all kept here at install
 *   (their addresses change with their versions). The fonts and Google's
 *   sign-in script: kept here once fetched.
 * - Papers: each one opened is kept here (the 60 most recent), with its
 *   checksum, and used when Google Drive can't be reached. A paper saved
 *   with marks replaces the copy kept here, so it opens with them.
 *   (The library itself is kept by the page, in IndexedDB.)
 * - Papers in Dropbox the same, at addresses of Linden's own in Drive's
 *   form (dropbox-files.js), asked of Dropbox here.
 */
importScripts('dropbox-files.js');
const VERSION = '2026-12-29.04';
const VENDOR_FILES = ["vendor/citeproc/2.4.63/citeproc_commonjs.js", "vendor/citeproc/2.5.0/citeproc_commonjs.js", "vendor/jszip/3.10.2/jszip.min.js", "vendor/pdf-lib/1.17.1/pdf-lib.min.js", "vendor/pdf.js/6.5.438/images/altText_add.svg", "vendor/pdf.js/6.5.438/images/altText_disclaimer.svg", "vendor/pdf.js/6.5.438/images/altText_done.svg", "vendor/pdf.js/6.5.438/images/altText_spinner.svg", "vendor/pdf.js/6.5.438/images/altText_warning.svg", "vendor/pdf.js/6.5.438/images/annotation-check.svg", "vendor/pdf.js/6.5.438/images/annotation-comment.svg", "vendor/pdf.js/6.5.438/images/annotation-help.svg", "vendor/pdf.js/6.5.438/images/annotation-insert.svg", "vendor/pdf.js/6.5.438/images/annotation-key.svg", "vendor/pdf.js/6.5.438/images/annotation-newparagraph.svg", "vendor/pdf.js/6.5.438/images/annotation-noicon.svg", "vendor/pdf.js/6.5.438/images/annotation-note.svg", "vendor/pdf.js/6.5.438/images/annotation-paperclip.svg", "vendor/pdf.js/6.5.438/images/annotation-paragraph.svg", "vendor/pdf.js/6.5.438/images/annotation-pushpin.svg", "vendor/pdf.js/6.5.438/images/checkmark.svg", "vendor/pdf.js/6.5.438/images/comment-actionsButton.svg", "vendor/pdf.js/6.5.438/images/comment-closeButton.svg", "vendor/pdf.js/6.5.438/images/comment-editButton.svg", "vendor/pdf.js/6.5.438/images/comment-popup-editButton.svg", "vendor/pdf.js/6.5.438/images/cursor-editorFreeHighlight.svg", "vendor/pdf.js/6.5.438/images/cursor-editorFreeText.svg", "vendor/pdf.js/6.5.438/images/cursor-editorInk.svg", "vendor/pdf.js/6.5.438/images/cursor-editorTextHighlight.svg", "vendor/pdf.js/6.5.438/images/editor-toolbar-delete.svg", "vendor/pdf.js/6.5.438/images/editor-toolbar-edit.svg", "vendor/pdf.js/6.5.438/images/findbarButton-next.svg", "vendor/pdf.js/6.5.438/images/findbarButton-previous.svg", "vendor/pdf.js/6.5.438/images/gv-editor-toolbar-close.svg", "vendor/pdf.js/6.5.438/images/gv-toolbarButton-download.svg", "vendor/pdf.js/6.5.438/images/loading-icon.gif", "vendor/pdf.js/6.5.438/images/loading.svg", "vendor/pdf.js/6.5.438/images/messageBar_closingButton.svg", "vendor/pdf.js/6.5.438/images/messageBar_info.svg", "vendor/pdf.js/6.5.438/images/messageBar_warning.svg", "vendor/pdf.js/6.5.438/images/pages_closeButton.svg", "vendor/pdf.js/6.5.438/images/pages_selected.svg", "vendor/pdf.js/6.5.438/images/pages_viewArrow.svg", "vendor/pdf.js/6.5.438/images/pages_viewButton.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-documentProperties.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-firstPage.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-handTool.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-lastPage.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-rotateCcw.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-rotateCw.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-scrollHorizontal.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-scrollPage.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-scrollVertical.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-scrollWrapped.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-selectTool.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-spreadEven.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-spreadNone.svg", "vendor/pdf.js/6.5.438/images/secondaryToolbarButton-spreadOdd.svg", "vendor/pdf.js/6.5.438/images/signature-properties-row-check.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-bookmark.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-currentOutlineItem.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-download.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-editorFreeText.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-editorHighlight.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-editorInk.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-editorSignature.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-editorStamp.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-menuArrow.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-menuArrowNova.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-openFile.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-pageDown.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-pageUp.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-presentationMode.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-print.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-search.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-secondaryToolbarToggle.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-signaturePropertiesError.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-signaturePropertiesVerified.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-viewAttachments.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-viewLayers.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-viewOutline.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-viewThumbnail.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-viewsManagerToggle.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-zoomIn.svg", "vendor/pdf.js/6.5.438/images/toolbarButton-zoomOut.svg", "vendor/pdf.js/6.5.438/images/treeitem-collapsed.svg", "vendor/pdf.js/6.5.438/images/treeitem-expanded.svg", "vendor/pdf.js/6.5.438/pdf.min.mjs", "vendor/pdf.js/6.5.438/pdf.worker.min.mjs", "vendor/pdf.js/6.5.438/pdf_viewer.css", "vendor/pdf.js/6.5.438/pdf_viewer.mjs", "vendor/pdf.js/6.5.438/standard_fonts/FoxitDingbats.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitFixed.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitFixedBold.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitFixedBoldItalic.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitFixedItalic.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitSerif.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitSerifBold.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitSerifBoldItalic.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitSerifItalic.pfb", "vendor/pdf.js/6.5.438/standard_fonts/FoxitSymbol.pfb", "vendor/pdf.js/6.5.438/standard_fonts/LiberationSans-Bold.ttf", "vendor/pdf.js/6.5.438/standard_fonts/LiberationSans-BoldItalic.ttf", "vendor/pdf.js/6.5.438/standard_fonts/LiberationSans-Italic.ttf", "vendor/pdf.js/6.5.438/standard_fonts/LiberationSans-Regular.ttf", "vendor/pdf.js/6.5.438/wasm/jbig2.wasm", "vendor/pdf.js/6.5.438/wasm/jbig2_nowasm_fallback.js", "vendor/pdf.js/6.5.438/wasm/openjpeg.wasm", "vendor/pdf.js/6.5.438/wasm/openjpeg_nowasm_fallback.js", "vendor/pdf.js/6.5.438/wasm/qcms_bg.wasm", "vendor/pdf.js/6.5.438/wasm/quickjs-eval.js", "vendor/pdf.js/6.5.438/wasm/quickjs-eval.wasm", "vendor/qrcode-generator/2.0.4/qrcode.js"];
const VENDOR = new URL('vendor/', self.location).href;
const APP = 'liblande-app-' + VERSION, LIBS = 'liblande-libs-2', PAPERS = 'liblande-papers';
// How many papers are kept, as chosen in Settings > This device (written
// by the page at KEEP_KEY in the papers' cache): 60 and no more than 1.5 GB
// of them (60 scanned books could fill an iPad), the default; 200 and 5 GB;
// or all, until the device has less than 2 GB of room left. The least
// recent let go first; always the newest.
const KEEP_PAPERS = 60, KEEP_BYTES = self.LIBLANDE_KEEP_BYTES || 1.5e9;   // (smaller in sw-test.html)
const KEEP_CHOICES = { 60: [KEEP_PAPERS, KEEP_BYTES], 200: [200, 5e9], all: [Infinity, Infinity] };
const LOW_ROOM = () => self.LIBLANDE_LOW_ROOM || 2e9;
const SHELL = ['./', 'try.js', 'server.js', 'icon.png', 'manifest.webmanifest', 'build.js', 'builder.js', 'build-worker.js', 'edits.js', 'lookup.js', 'store-dropbox.js', 'dropbox-files.js'].concat(["app/style.css", "app/files.js", "app/library.js", "app/apa.js", "app/csl.js", "app/marks.js", "app/reader.js", "app/figures.js", "app/save.js", "app/proof.js", "app/contents.js", "app/bookmarks.js", "app/pdflib.js", "app/editing.js", "app/cite.js", "app/ownstyle.js", "app/notes.js", "app/citecheck.js", "app/newpapers.js", "app/ocr.js", "app/split.js", "app/addpages.js", "app/outline.js", "app/findpdf.js", "app/titlesearch.js", "app/typed.js", "app/keywords.js", "app/chapters.js", "app/related.js", "app/marksindex.js", "app/inbox.js", "app/trash.js", "app/reviews.js", "app/citecard.js", "app/citein.js", "app/commentsview.js", "app/abstract.js", "app/pdfmatch.js", "app/tour.js", "app/zotero.js", "app/retractions.js", "app/tryit.js", "app/start.js"]);
// (A paper's copy is kept under its Drive address, as the page's FILES.key
// makes it, and Linden's own notes beside it as FILES.noteKey: app/files.js.
// The two must agree.)
const DRIVE = 'https://www.googleapis.com/drive/v3/files/';
const KEEP_KEY = DRIVE + '__keep__';
// Papers kept for a list (Settings > This device: the Reading list, groups),
// written by the page at PIN_KEY ({ids: [file id, ...]}): not counted in the
// limit, and never let go for it or for room.
const PIN_KEY = DRIVE + '__pinned__';
async function pinnedIds(c) {
  try { const r = await c.match(PIN_KEY); if (r) return new Set((await r.json()).ids || []); } catch (e) { /* none */ }
  return new Set();
}
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files/';
// (Papers in Dropbox: kept beside Drive's, under Linden's own addresses;
// their IDs, "id:...", never look like Drive's.)
const DBX = new URL('_dbx/files/', self.location).href, DBX_UPLOAD = new URL('_dbx/upload/', self.location).href;
const inDropbox = id => /^id:/.test(id);
const toNet = req => (req.url.startsWith(DBX) || req.url.startsWith(DBX_UPLOAD)
  ? self.liblandeDropboxAsDrive(req.url, { method: req.method, headers: req.headers, body: req.method === 'PATCH' ? req.clone().arrayBuffer() : undefined })
  : fetch(req));

self.addEventListener('install', ev => {
  ev.waitUntil((async () => {
    const app = await caches.open(APP);
    // (Past the browser's own cache, which GitHub Pages lets keep a page
    // for 10 minutes: otherwise a new version could keep the old app.)
    // (One part that can't be fetched fails the install, and the version
    // before stays; tried again at the next look for an update.)
    await app.addAll(SHELL.map(s => new Request(new URL(s, self.location).href, { cache: 'reload' })))
      .catch(e => { console.warn('Linden ' + VERSION + ' not installed (a part couldn\u2019t be fetched); the version before stays.', e); throw e; });
    // The libraries now, so the first paper opened offline works; one that
    // fails is fetched when it's first needed instead.
    const libs = await caches.open(LIBS);
    await Promise.all(VENDOR_FILES.map(async u => { if (!(await libs.match(u))) await libs.add(u).catch(() => {}); }));
    // (The first: in use at once. A new version: waits for the page.)
    if (!self.registration.active) await self.skipWaiting();
  })());
});
self.addEventListener('message', ev => { if (ev.data && ev.data.type === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('activate', ev => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if ((k.startsWith('liblande-app-') && k !== APP) || k === 'liblande-libs') await caches.delete(k);
    await self.clients.claim();
  })());
});

// A paper's two cache keys: its bytes and its checksum.
const paperId = url => { const m = url.match(/\/files\/([^/?]+)/); return m ? decodeURIComponent(m[1]) : null; };
const bytesKey = id => (inDropbox(id) ? DBX : DRIVE) + encodeURIComponent(id) + '?alt=media';
const md5Key = id => (inDropbox(id) ? DBX : DRIVE) + encodeURIComponent(id) + '?fields=md5Checksum';

async function keepPaper(id, bytesRes, md5) {
  const c = await caches.open(PAPERS);
  // (Its size noted with it, for the limit: read once, here.)
  const blob = await bytesRes.blob();
  await c.delete(bytesKey(id));   // (re-added last: the most recent)
  // (No room left (with All, say): the least recent let go until it fits.)
  for (let tries = 0; ; tries++) {
    try { await c.put(bytesKey(id), new Response(blob, { headers: { 'Content-Type': 'application/pdf', 'X-LibLande-Size': String(blob.size) } })); break; }   // keep-name
    catch (err) {
      const pins = await pinnedIds(c);
      const kept = (await c.keys()).filter(r => r.url.endsWith('?alt=media') && !pins.has(paperId(r.url)) && paperId(r.url) !== id);
      if (tries >= 30 || !kept.length) throw err;
      await c.delete(kept[0]);
      const old = paperId(kept[0].url);
      if (old) await c.delete(md5Key(old));
    }
  }
  if (md5 != null) await c.put(md5Key(id), new Response(JSON.stringify({ md5Checksum: md5 }), { headers: { 'Content-Type': 'application/json' } }));
  await trimPapers(c);
}
// The kept papers down to the choice (see KEEP_CHOICES), oldest first.
async function trimPapers(c) {
  let choice = '60';
  try { const r = await c.match(KEEP_KEY); if (r) choice = String((await r.json()).keep); } catch (e) { /* the default */ }
  const [maxN, maxB] = KEEP_CHOICES[choice] || KEEP_CHOICES[60];
  let low = 0;
  if (choice === 'all' && self.navigator && self.navigator.storage && self.navigator.storage.estimate) {
    try { const e = await self.navigator.storage.estimate(); low = Math.max(0, LOW_ROOM() - (e.quota - e.usage)); } catch (e) { low = 0; }
  }
  const pins = await pinnedIds(c);
  const kept = (await c.keys()).filter(r => r.url.endsWith('?alt=media') && !pins.has(paperId(r.url)));
  const sizes = await Promise.all(kept.map(async r => { const x = await c.match(r); return Number(x && x.headers.get('X-LibLande-Size')) || 0; }));   // keep-name
  let total = sizes.reduce((a, n) => a + n, 0), count = kept.length;
  for (let i = 0; i < kept.length - 1 && (count > maxN || total > maxB || (low > 0 && count > KEEP_PAPERS)); i++) {
    await c.delete(kept[i]);
    const old = paperId(kept[i].url);
    if (old) await c.delete(md5Key(old));
    count--; total -= sizes[i]; low -= sizes[i];
  }
}

// What the page's check last found (see REACH in library.js): Google not
// answering, a paper kept here is served at once, not after the network
// has been tried (which on a bad connection can take minutes).
let REACHABLE = true;
// (How long Drive has to answer for a paper kept here before the copy is used.)
const KEPT_AFTER_MS = () => self.LIBLANDE_KEPT_AFTER_MS || 6000;
// (And the choice of how many papers changed in Settings: down to it now,
// not at the next paper.)
self.addEventListener('message', ev => {
  if (ev.data && ev.data.type === 'reach') REACHABLE = !!ev.data.ok;
  if (ev.data && ev.data.type === 'trim') ev.waitUntil(caches.open(PAPERS).then(trimPapers));
  // (The page asks whether this version knows papers in Dropbox.)
  if (ev.data && ev.data.type === 'dropbox?' && ev.ports && ev.ports[0]) ev.ports[0].postMessage({ dropbox: true });
});

self.addEventListener('fetch', ev => {
  const req = ev.request, url = req.url;
  // Papers and their checksums: the internet first, the copy kept here if
  // it can't be reached.
  if (req.method === 'GET' && (url.startsWith(DRIVE) || url.startsWith(DBX))) {
    // (Part of a paper, to count its pages: straight to Drive, not kept.)
    if (req.headers.has('range')) { if (url.startsWith(DBX)) ev.respondWith(toNet(req)); return; }
    const u = new URL(url), id = paperId(url);
    const media = u.searchParams.get('alt') === 'media', md5 = u.searchParams.get('fields') === 'md5Checksum';
    // (Anything else of Dropbox's, its other details: asked of it, not kept.)
    if (!id || !(media || md5)) { if (url.startsWith(DBX)) ev.respondWith(toNet(req)); return; }
    ev.respondWith((async () => {
      // (Only the paper itself: never its checksum, which says what's on
      // Drive, so a save still finds a change made elsewhere. Marked as
      // the kept copy, so the page treats it as one.)
      if (!REACHABLE && media) {
        const kept = await caches.match(bytesKey(id), { cacheName: PAPERS });
        if (kept) { const h = new Headers(kept.headers); h.set('X-LibLande-Kept', '1'); return new Response(kept.body, { status: 200, headers: h }); }   // keep-name
      }
      // (Kept here, and Drive slow to answer (or not at all, while the
      // browser still says online): the copy after a few seconds.)
      const keptNow = media ? await caches.match(bytesKey(id), { cacheName: PAPERS }) : null;
      const asKept = k => { const h = new Headers(k.headers); h.set('X-LibLande-Kept', '1'); return new Response(k.body, { status: 200, headers: h }); };   // keep-name
      try {
        const net = toNet(req);
        // (Dropbox says which version the bytes are: kept with them.)
        const sumOf = r => r.headers.get('X-LibLande-Sum');   // keep-name
        const res = keptNow ? await Promise.race([net, new Promise(r => setTimeout(() => r(null), KEPT_AFTER_MS()))]) : await net;
        if (!res) { ev.waitUntil(net.then(r => { if (r && r.ok) return keepPaper(id, r, sumOf(r)); }).catch(() => {})); return asKept(keptNow); }
        if (res.ok) {
          const c = await caches.open(PAPERS);
          if (media) ev.waitUntil(keepPaper(id, res.clone(), sumOf(res)));
          else if (md5) ev.waitUntil(c.put(md5Key(id), res.clone()));
        }
        return res;
      } catch (err) {
        const kept = await caches.match(media ? bytesKey(id) : md5Key(id), { cacheName: PAPERS });
        if (kept) return media ? asKept(kept) : kept;
        throw err;
      }
    })());
    return;
  }
  // A paper saved (marks, or Combine): what was sent is what's kept now.
  if (req.method === 'PATCH' && (url.startsWith(UPLOAD) || url.startsWith(DBX_UPLOAD))) {
    const id = url.startsWith(DBX_UPLOAD) ? decodeURIComponent(url.slice(DBX_UPLOAD.length).split(/[?#]/)[0]) : paperId(url);
    if (!id) return;
    ev.respondWith((async () => {
      const body = await req.clone().arrayBuffer();
      // (Offline: a plain network error, which the page knows to keep the
      // changes on the device for.)
      let res;
      try { res = await toNet(req); } catch (e) { return Response.error(); }
      if (res.ok) {
        const info = await res.clone().json().catch(() => ({}));
        ev.waitUntil(keepPaper(id, new Response(body, { headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(body.byteLength) } }),
          info.md5Checksum || null));
      }
      return res;
    })());
    return;
  }
  if (req.method !== 'GET') return;
  const u = new URL(url);
  // The libraries: the copy kept here (a new version has a new address).
  if (url.startsWith(VENDOR)) {
    ev.respondWith((async () => {
      const c = await caches.open(LIBS);
      const kept = await c.match(req, { ignoreSearch: true });
      if (kept) return kept;
      // (Offline, one not kept: plainly unavailable, which PDF.js copes
      // with (a font, say, is then drawn with another), not an error.)
      let res;
      try { res = await fetch(req); } catch (e) { return new Response('', { status: 503, statusText: 'Offline' }); }
      if (res.ok) c.put(req, res.clone());
      return res;
    })());
    return;
  }
  // The app itself: this version's copy (whole, from the install), so no
  // part comes from another version. New versions come by a new sw.js.
  // (A request the page marks X-LibLande-Net goes to the network only: its
  // check that the internet answers before letting the copy go.)
  if (u.origin === self.location.origin) {
    if (req.headers.get('X-LibLande-Net')) return;
    ev.respondWith((async () => {
      const app = await caches.open(APP);
      // (Only the app's own page is kept as the app: opening cite.html,
      // privacy.html or terms.html mustn't replace it.)
      const root = new URL('./', self.registration.scope).pathname;
      const isApp = req.mode === 'navigate' && (u.pathname === root || u.pathname === root + 'index.html');
      // (One asked for by its version (?v=, as the Word add-in does): not
      // the copy's, which may be another version; the network's, the copy
      // only if that fails.)
      const versioned = !isApp && u.searchParams.has('v');
      const kept = await app.match(isApp ? './' : req, { ignoreSearch: true });
      if (kept && !versioned) return kept;
      if (versioned) { try { return await fetch(req, { cache: 'no-cache' }); } catch (e) { if (kept) return kept; throw e; } }
      // (Not in the copy (another page of the site; or the copy not made
      // yet): the network; one of the app's own files kept, if the copy
      // is still being made.)
      let res;
      try { res = await fetch(req, { cache: 'no-cache' }); } catch (e) {
        if (req.mode !== 'navigate') throw e;
        return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offline</title><p style="font:16px system-ui;margin:2em">You\u2019re offline, and this page isn\u2019t kept on this device. Try again when you\u2019re online.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      if (res.ok && isApp && !(await app.match('./'))) app.put('./', res.clone());
      return res;
    })());
    return;
  }
  // The fonts, Google's sign-in script: kept once fetched.
  const lib = u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com';
  const gis = url.startsWith('https://accounts.google.com/gsi/client');
  if (lib || gis) {
    ev.respondWith((async () => {
      const c = await caches.open(LIBS);
      const kept = await c.match(req);
      if (kept && lib) return kept;
      try {
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') c.put(req, res.clone());
        return res;
      } catch (e) {
        if (kept) return kept;
        throw e;
      }
    })());
  }
});
