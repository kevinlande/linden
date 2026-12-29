// Linden: messages, navigation, and starting up.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/start.js'] = '2026-12-29.04';
// On GitHub Pages, every part of the app must be from the same version: a
// part kept from an older one (the offline copy, served when the network
// was slow) lacks what this page needs. Then the kept copies go, and the
// page opens again, once, from the network (and starting up waits).
// (Here, in the last of the app's scripts, so all of them are in.)
let RELOADING = false;
if (window.LIBLANDE_PAGES && navigator.onLine) {
  const want = (($('#version') || {}).textContent || '').replace('Version ', '');
  const parts = window.LIBLANDE_PARTS || {};
  const old = ['server', 'builder', 'edits', 'build'].concat($('#appLoader').dataset.parts.split(' ')).filter(k => parts[k] !== want);
  if (want && old.length) {
    let tried = false;
    try { tried = sessionStorage.getItem('liblande.partsFixed') === want; } catch (e) { tried = true; }
    if (!tried) {
      try { sessionStorage.setItem('liblande.partsFixed', want); } catch (e) { /* tried once anyway */ }
      const again = () => location.reload();
      RELOADING = true;
      // (Only once the internet's seen to answer, past the copy: with Wi-Fi
      // and no internet, letting the copy go would leave nothing to open.)
      const net = window.AbortController ? new AbortController() : null;
      if (net) setTimeout(() => net.abort(), 8000);
      // (sw.js itself, which no worker keeps a copy of, asked for anew: so
      // the answer is the internet's. Then only other versions' copies go,
      // not this version's, which a new worker may have just made.)
      fetch('sw.js?net=' + Date.now(), Object.assign({ cache: 'no-store', headers: { 'X-LibLande-Net': '1' } }, net ? { signal: net.signal } : {}))
        .then(r => { if (!r.ok) throw new Error('no'); return window.caches ? caches.keys().then(ks => Promise.all(ks.filter(k => k.indexOf('liblande-app-') === 0 && k !== 'liblande-app-' + want).map(k => caches.delete(k)))) : null; })
        .then(again, () => { RELOADING = false; console.warn('Linden: parts from another version, and the internet not answering: kept as they are.'); });
    } else {
      console.warn('Linden: parts from another version: ' + old.join(', '));
    }
  }
}
// A new version, installed whole beside this one: switched to at once if
// Linden has only just opened and nothing's open to lose; otherwise
// offered (Reload), and taken next time Linden opens anyway.
const OPENED_AT = Date.now();
function updateNow() {
  const w = window.LIBLANDE_UPDATE;
  if (!w) return;
  loadAgain();
  window.LIBLANDE_UPDATING = true;
  try { w.postMessage({ type: 'skipWaiting' }); } catch (e) { location.reload(); }
}
const updateSafe = () => !sheet && !(window.V && V.doc && (V.dirty || V.bmDirty || V.drawing)) && !(window.NOTES && NOTES.pop) && !(typeof RN !== 'undefined' && RN.ed && RN.ed.contains(document.activeElement));
function updateOffer() {
  if (Date.now() - OPENED_AT < 20000 && updateSafe()) { updateNow(); return; }
  setTimeout(() => toast('A new version of Linden is ready.', 120000, { label: 'Reload', run: updateWhenSaved }), 1500);
}
// (The open paper saved first; switched only once nothing's left unsaved.)
async function updateWhenSaved() {
  if (typeof saveNow === 'function' && window.V && V.doc) { try { await saveNow(); } catch (e) { /* said there */ } }
  if (window.V && V.doc && (V.dirty || V.bmDirty)) { toast('Your marks aren\u2019t saved yet, so Linden didn\u2019t reload. Try again once they are.', 6000); return; }
  updateNow();
}
window.addEventListener('liblande-update', updateOffer);
// (One found before this script ran, as Linden loaded: offered now.)
if (window.LIBLANDE_UPDATE) setTimeout(updateOffer, 0);
// Another window switched to the new version: this one's parts in memory
// are the old ones, so it's offered a reload too.
window.addEventListener('liblande-switched', () => setTimeout(() => toast('Linden was updated in another window.', 30000, { label: 'Reload', run: () => { if (window.V && V.doc && (V.dirty || V.bmDirty)) saveNow().finally(() => { loadAgain(); location.reload(); }); else { loadAgain(); location.reload(); } } }), 500));
/* ------------------------------------------------------------ clipboard + toast */
let toastTimer;
// action: {label, run}, a button in the message (such as Undo).
// (busy: work going on, a spinner before the message, as a save after
// its panel has closed.)
// A message (docs/design.md, Messages): what's done (a tick), what's
// under way (a spinner), or a problem, which stays until it's closed or
// acted on. Its kind from its words, or given: toast(msg, ms, action,
// busy, kind) with kind 'ok', 'info' or 'problem'.
const TOAST_PROBLEM = /^(couldn[\u2019']t|can[\u2019']t|cannot|could not|failed|not saved|nothing (was )?saved|no connection|that name|there[\u2019']s already|drive didn[\u2019']t|dropbox didn[\u2019']t|offline\b)|needs a connection|\b(failed|error)\b/i;
const TOAST_DONE = /^(copied|saved|added|deleted|renamed|removed|moved|undone|restored|sent|shared|exported|downloaded|linked|unlinked|updated|put |made|kept|marked|turned|done|created|published|imported|replaced|merged|cleared|closed|opened|filed|attached|uploaded|emptied)\b/i;
const TOAST_X = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const TOAST_TICK = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const TOAST_BANG = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v6M12 16.5v.5"/></svg>';
function toastHide() {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.classList.remove('show');
  t.inert = true;
}
function toast(msg, ms = 1800, action, busy, kind) {
  const t = $('#toast');
  t.inert = false;
  const acts = [].concat(action || []);
  kind = busy ? 'busy' : kind || (TOAST_PROBLEM.test(String(msg)) ? 'problem' : TOAST_DONE.test(String(msg)) ? 'ok' : 'info');
  const problem = kind === 'problem';
  // (A problem stays; one with Undo has time to be seen.)
  if (problem) ms = 0;
  else if (acts.length && ms) ms = Math.max(ms, 8000);
  t.className = 'toast show t-' + kind + (busy ? ' busy' : '') + (acts.length ? ' has-action' : '');
  t.setAttribute('role', problem ? 'alert' : 'status');
  t.innerHTML = (kind === 'info' ? '' : `<span class="t-ic">${kind === 'busy' ? '<span class="t-spin"></span>' : problem ? TOAST_BANG : TOAST_TICK}</span>`) + '<span class="t-msg"></span>';
  t.querySelector('.t-msg').textContent = msg;
  // (One button, or several: [{label, run}, ...].)
  acts.forEach(a => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 't-act';
    b.textContent = a.label;
    b.addEventListener('click', () => { toastHide(); a.run(); });
    t.append(b);
  });
  // (Closed by hand: a problem, or one that waits.)
  if (problem || acts.length || (!ms && !busy)) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 't-x';
    x.setAttribute('aria-label', 'Close');
    x.innerHTML = TOAST_X;
    x.addEventListener('click', toastHide);
    t.append(x);
  }
  // (Time left, along its foot, for one that can be undone.)
  if (ms && acts.length) { const line = document.createElement('span'); line.className = 't-time'; line.style.animationDuration = ms + 'ms'; t.append(line); }
  clearTimeout(toastTimer);
  t.toastLeft = ms;
  t.toastAt = Date.now();
  if (ms) toastTimer = setTimeout(toastHide, ms);
  placeToast();
  toastFollow();
}
// (Kept clear of what's under it for a few seconds after it's shown, and
// after anything's pressed, typed or resized, which is when things move.)
function toastFollow() {
  const t = $('#toast');
  placeToast.till = Date.now() + 5000;
  if (placeToast.t) return;
  placeToast.t = setInterval(() => {
    if (t.classList.contains('show') && Date.now() < placeToast.till) placeToast();
    else { clearInterval(placeToast.t); placeToast.t = 0; }
  }, 400);
}
['pointerdown', 'pointerup', 'keydown', 'resize'].forEach(n => window.addEventListener(n, () => { if ($('#toast').classList.contains('show')) toastFollow(); }, { capture: true, passive: true }));
// (Pointed at, it waits: the time left kept, and started again after.)
$('#toast').addEventListener('pointerdown', () => { $('#toast').pressedAt = Date.now(); }, true);
$('#toast').addEventListener('pointerenter', ev => {
  const t = $('#toast');
  if (ev.pointerType === 'touch' || !t.toastLeft || !t.classList.contains('show')) return;
  clearTimeout(toastTimer);
  t.toastLeft = Math.max(1500, t.toastLeft - (Date.now() - t.toastAt));
  t.classList.add('waiting');
});
$('#toast').addEventListener('pointerleave', () => {
  const t = $('#toast');
  if (!t.classList.contains('waiting')) return;
  t.classList.remove('waiting');
  t.toastAt = Date.now();
  toastTimer = setTimeout(toastHide, t.toastLeft);
});
// A message stays clear of what's along the bottom while reading: the
// markup toolbar (wherever it's been moved), the button it tucks into,
// "Back to page", the "Finished it?" bar. It sits above the highest of
// them that's under it (looked at again while it shows, as they move).
function placeToast() {
  const t = $('#toast');
  if ($('#viewer').hidden) { t.style.bottom = ''; return; }
  t.style.bottom = '';
  const tr = t.getBoundingClientRect(), H = innerHeight;
  let lift = 0;
  document.querySelectorAll('#vPalette, .vp-show, #vBack, #quoteBar').forEach(el => {
    if (!el || el.hidden || !el.offsetParent) return;
    const r = el.getBoundingClientRect();
    if (!r.width || r.top < H * 0.45) return;
    // (Only one that's under the message, side to side.)
    if (r.right < tr.left - 6 || r.left > tr.right + 6) return;
    lift = Math.max(lift, H - r.top + 10);
  });
  if (lift) t.style.bottom = lift + 'px';
}
function copy(text, msg, html) {
  const fallback = () => {
    document.querySelector('.copybox')?.remove();
    const box = document.createElement('div');
    box.className = 'copybox';
    box.innerHTML = `<div><span>Select all and copy</span><button class="btn">Done</button></div><textarea readonly id="copyText"></textarea>`;
    box.querySelector('textarea').value = text;
    box.querySelector('button').onclick = () => box.remove();
    document.body.appendChild(box);
    const ta = box.querySelector('textarea'); ta.focus(); ta.select();
  };
  const plain = () => navigator.clipboard.writeText(text).then(() => toast(msg), fallback);
  // (Formatted text pastes with the colours it's given: without them,
  // Safari gave it the page's own, white in the dark theme, and it came
  // into Word invisible. So black on nothing, as from any printed page;
  // italics and bold as they are.)
  if (html) html = '<div style="color:#000000;background-color:transparent">' + html + '</div>';
  try {
    if (html && window.ClipboardItem && navigator.clipboard.write) {
      navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]).then(() => toast(msg), plain);
    } else {
      plain();
    }
  } catch { fallback(); }
}

/* ------------------------------------------------------------ settings' tabs */
// Settings in tabs: Library, Appearance, Citing, This device (reading
// offline, and sync), Extensions (Word,
// adding from the web); opening at Library each time.
function setSettingsTab(t) {
  if (!document.querySelector('#setupEdit .set-sec[data-stab="' + t + '"]')) t = 'library';
  document.querySelectorAll('#setTabs [data-stab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.stab === t)));
  document.querySelectorAll('#setupEdit .set-sec').forEach(s => s.classList.toggle('off-tab', s.dataset.stab !== t));
  if (t === 'sync') keepShow().catch(() => {});
  $('#setup').scrollTop = 0;
  const card = $('#setupForm');
  if (card) card.scrollTop = 0;
}
$('#setTabs').addEventListener('click', ev => { const b = ev.target.closest('[data-stab]'); if (b) setSettingsTab(b.dataset.stab); });

/* ------------------------------------------------------------ where a new library goes */
// (Chosen in Settings; '' is the top of My Drive or Dropbox.)
const NEWLIB = { parent: '', name: '' };
const whereTop = () => (dbxKind() === 'dropbox' ? 'Dropbox' : 'My Drive');
const whereText = () => (NEWLIB.parent ? '\u201c' + NEWLIB.name + '\u201d' : 'your ' + STORE_NAME());
function whereShow() {
  document.querySelectorAll('[data-lib-where-name]').forEach(el => { el.textContent = NEWLIB.parent ? NEWLIB.name : whereTop() + (dbxKind() === 'dropbox' ? ' (top level)' : ''); });
  document.querySelectorAll('[data-lib-where-top]').forEach(el => { el.hidden = !NEWLIB.parent; el.textContent = dbxKind() === 'dropbox' ? 'Top level' : 'Top of My Drive'; el.title = 'Make it at the top of ' + whereTop(); });
}
/* ------------------------------------------------------------ the storage's name in the page */
// The page's own words that name Google Drive (marked data-store-words),
// for a library in Dropbox: its name in their text and titles.
function storeWords() {
  if (dbxKind() !== 'dropbox') return;
  const to = s => s.replace(/(Google|My) Drive|\bDrive\b/g, 'Dropbox');
  document.querySelectorAll('[data-store-words]').forEach(el => {
    if (el.title) el.title = to(el.title);
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) n.nodeValue = to(n.nodeValue);
  });
}
storeWords();
/* ------------------------------------------------------------ the Drive folder's name */
// "Linden" or "Linden" (see DRIVE_DIR in library.js): asked of the
// server once the library is there, and when Settings opens; shown in
// Settings' Backups row, and used in the paths the app shows.
function driveFolderName() {
  return callServer('driveFolder').then(r => {
    if (!r || !r.name) return;
    DRIVE_DIR.name = r.name;
    store.set('driveName', r.name);
    const b = $('#driveBackups');
    if (b) b.textContent = 'In ' + STORE_SHORT() + ': ' + r.name + ' \u203a Backups';
  }).catch(() => {});
}
DRIVE_DIR.name = store.get('driveName', DRIVE_DIR.name);
if (window.LIBLANDE_PAGES) setTimeout(driveFolderName, 8000);

/* ------------------------------------------------------------ a small .bib */
// Settings > Library: the .bib without the bookmarks a Mac app (BibDesk)
// keeps with each link to a PDF (slimBib_ in Build.gs). DATA.bm: how much
// they take up in it now.
const smallMB = n => (n / 1e6).toFixed(1) + ' MB';
const smallSays = on => 'Saves faster. Your .bib leaves out the bookmarks some Mac apps store with each PDF' + (DATA && DATA.bm > 100000 ? ' (' + smallMB(DATA.bm) + ' now)' : '') +
  '; the links to your PDFs stay. ' + (on ? 'If such an app puts them back, Linden takes them out at your next change.' : 'A copy is kept in Backups first.');
$('#smallBox').addEventListener('change', async ev => {
  const box = ev.target, on = box.checked;
  box.disabled = true;
  if (on) toast('Making your .bib smaller\u2026', 0, null, true);
  try {
    const r = await inTurn(() => callServer('setSmallBib', on, { backupName: fileTime() }));
    if (status) status.smallBib = on;
    if (r.stamp) lastBibStamp = r.stamp;
    if (on) {
      if (DATA) DATA.bm = 0;
      toast(r.now < r.was ? 'Your .bib is now ' + smallMB(r.now) + ' (it was ' + smallMB(r.was) + ')' : 'Your .bib is as small as it goes already', 6000);
      if (r.now < r.was) rebuildNow();
    } else toast('Bookmarks are left alone from now on', 3000);
  } catch (err) {
    box.checked = !on;
    toast('Couldn\u2019t change it: ' + errText(err), 6000);
  }
  box.disabled = false;
  $('#smallHint').textContent = smallSays(box.checked);
});

/* ------------------------------------------------------------ reading offline */
// Settings > This device: how many papers sw.js keeps for reading offline
// (60, 200 or all; written for it at KEEP_KEY in the papers' cache), what's
// kept now, and Remove kept papers. The default: 200 in the app added to
// the Dock or Home Screen (where Safari doesn't clear what's kept), 60 in
// a browser tab.
const KEEP_KEY = FILES.noteKey('keep'), PAPERS_CACHE = 'liblande-papers';
const KEEP_MAX = { 60: ['Up to 60 papers, about 1.5 GB', 1.5e9, 60], 200: ['Up to 200 papers, about 5 GB', 5e9, 200], all: ['Every paper you open, while there\u2019s room', 0, 0] };
// (What Remove (or Keep offline) in the #keepAsk dialog does.)
const KEEP_ASK = { run: null };
const installedApp = () => !!((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone);
const sizeText = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : (n > 0 ? Math.max(1, Math.round(n / 1e6)) : 0) + ' MB';
async function keepChoice() {
  try { const r = await (await caches.open(PAPERS_CACHE)).match(KEEP_KEY); if (r) { const v = String((await r.json()).keep); if (KEEP_MAX[v]) return { v, set: true }; } } catch (e) { /* the default */ }
  return { v: installedApp() ? '200' : '60', set: false };
}
async function keepSet(v) {
  await (await caches.open(PAPERS_CACHE)).put(KEEP_KEY, new Response(JSON.stringify({ keep: v }), { headers: { 'Content-Type': 'application/json' } }));
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (sw) sw.postMessage({ type: 'trim' });
}
// (What's kept: the recently opened (keys, n, bytes, sizes, in the order
// kept, oldest first), and apart, those kept for lists (lists: {n, bytes}).)
const KEPT_SIZE = new Map();
async function keptPapers() {
  const c = await caches.open(PAPERS_CACHE), pins = await klPinned(c);
  const all = (await c.keys()).filter(r => FILES.idOfKey(r.url));
  // (Each paper's size read once, then remembered: with the whole library
  // kept, reading thousands one by one took seconds on the iPad. Read
  // fifty at a time.)
  const sizeOf = async r => {
    if (KEPT_SIZE.has(r.url)) return KEPT_SIZE.get(r.url);
    const x = await c.match(r), s = Number(x && x.headers.get('X-LibLande-Size')) || 0;   // keep-name
    if (s) KEPT_SIZE.set(r.url, s);
    return s;
  };
  const got = [];
  for (let i = 0; i < all.length; i += 50) got.push(...await Promise.all(all.slice(i, i + 50).map(sizeOf)));
  // (Ones no longer kept: forgotten, so a paper kept again is read afresh.)
  const urls = new Set(all.map(r => r.url));
  for (const u of KEPT_SIZE.keys()) if (!urls.has(u)) KEPT_SIZE.delete(u);
  const keys = [], sizes = [], lists = { n: 0, bytes: 0 };
  all.forEach((r, i) => {
    const s = got[i];
    if (pins.has(FILES.idOfKey(r.url))) { lists.n++; lists.bytes += s; } else { keys.push(r); sizes.push(s); }
  });
  return { c, keys, sizes, n: keys.length, bytes: sizes.reduce((a, b) => a + b, 0), lists, pins };
}
async function keepShow() {
  const sec = $('#keepSec');
  if (!sec || sec.hidden) return;
  // (The choices shown at once; what's kept, and how big, once counted.)
  klRender(null);
  const { v } = await keepChoice();
  sec.querySelectorAll('[data-keep]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.keep === v)));
  const k = await keptPapers();
  let room = 0;
  try { const e = await navigator.storage.estimate(); room = Math.max(0, (e.quota || 0) - (e.usage || 0)); } catch (e) { room = 0; }
  $('#keepNow').innerHTML = `<b>${k.n.toLocaleString()} ${k.n === 1 ? 'paper' : 'papers'}</b>, ${sizeText(k.bytes)}`;
  $('#keepRoom').textContent = room ? 'Room for ' + sizeText(room) + ' more' : '';
  // (Full by whichever is nearer its limit: the count or the size.)
  const cap = KEEP_MAX[v][1] || (k.bytes + room), byN = KEEP_MAX[v][2] ? k.n / KEEP_MAX[v][2] : 0;
  const full = Math.max(byN, cap ? k.bytes / cap : 0);
  $('#keepBar').style.width = Math.min(100, Math.max(k.n ? 1.5 : 0, full * 100)) + '%';
  $('#keepMax').textContent = KEEP_MAX[v][0];
  $('#keepClear').disabled = !k.n;
  $('#keepTab').hidden = installedApp();
  $('#keepListsNow').hidden = !k.lists.n;
  $('#keepListsNow').innerHTML = `<span><b>${k.lists.n.toLocaleString()} ${k.lists.n === 1 ? 'paper' : 'papers'}</b>, ${sizeText(k.lists.bytes)}, kept for ${KL.lists.all ? 'the whole library' : 'lists'} (not counted in the limit)</span>`;
  klRender(k);
}
// (On Pages, where sw.js keeps papers; and on the test page.)
if ((window.LIBLANDE_PAGES || window.LIBLANDE_TEST) && window.caches && $('#keepSec')) {
  $('#keepSec').hidden = false;
  // (The default, written once, so sw.js keeps to it.)
  keepChoice().then(c => { if (!c.set) keepSet(c.v).catch(() => {}); });
  const keepTo = async v => {
    try { await keepSet(v); } catch (e) { toast('Couldn\u2019t change it: ' + errText(e), 5000); }
    setTimeout(keepShow, 600);
    keepShow();
  };
  // (A smaller choice than what's kept: asked first, saying what would go.)
  const keepAsk = (title, text, yes, run) => {
    $('#keepAskTitle').textContent = title; $('#keepAskText').textContent = text; $('#keepYes').textContent = yes;
    KEEP_ASK.run = run;
    $('#keepAsk').showModal(); $('#keepNo').focus();
  };
  $('#keepSeg').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-keep]');
    if (!b || b.getAttribute('aria-checked') === 'true') return;
    const v = b.dataset.keep, [, maxB, maxN] = KEEP_MAX[v];
    if (maxN) {
      const k = await keptPapers(), sizes = k.sizes;
      let n = k.n, bytes = k.bytes, gone = 0, goneB = 0;
      for (let i = 0; i < sizes.length - 1 && (n > maxN || bytes > maxB); i++) { n--; bytes -= sizes[i]; gone++; goneB += sizes[i]; }
      if (gone) { keepAsk('Keep only the ' + maxN + ' most recent?', gone.toLocaleString() + ' ' + (gone === 1 ? 'paper' : 'papers') + ', ' + sizeText(goneB) + ', will be removed from this device. They\u2019re still in ' + STORE_NAME() + '.', 'Remove', () => keepTo(v)); return; }
    }
    keepTo(v);
  });
  $('#keepClear').addEventListener('click', async () => {
    const k = await keptPapers();
    keepAsk('Remove the kept papers?', 'Remove ' + k.n.toLocaleString() + ' ' + (k.n === 1 ? 'paper' : 'papers') + ', ' + sizeText(k.bytes) + ', from this device? They\u2019re still in ' + STORE_NAME() + ', and marks not yet saved there are kept.', 'Remove', keepClear);
  });
  $('#keepNo').addEventListener('click', () => $('#keepAsk').close());
  $('#keepYes').addEventListener('click', () => { $('#keepAsk').close(); const run = KEEP_ASK.run; KEEP_ASK.run = null; if (run) run(); });
  async function keepClear() {
    try {
      // (The recently opened; those kept for lists stay.)
      const k = await keptPapers();
      for (const r of k.keys) { await k.c.delete(r); await k.c.delete(r.url.replace('?alt=media', '?fields=md5Checksum')); }
      toast('Removed ' + k.n.toLocaleString() + ' kept ' + (k.n === 1 ? 'paper' : 'papers') + ' (' + sizeText(k.bytes) + ').', 4000);
    } catch (e) { toast('Couldn\u2019t remove them: ' + errText(e), 5000); }
    keepShow();
    if (typeof refreshSaved === 'function') refreshSaved();
  }
}

/* ------------------------------------------------------------ lists kept offline */
// Settings > This device: the Reading list and groups chosen to keep
// offline on this device (KL.lists, kept here only), every paper in them
// downloaded ahead (one at a time, while the app's open, in front and
// online), ones added later too. The papers' ids are written for sw.js at
// PIN_KEY: not counted in the limit, never let go for it. A list over 200
// papers or about 2 GB is asked about first. Or the whole library
// (KL.lists.all): every paper, the Reading list's and the groups' first.
const PIN_KEY = FILES.noteKey('pinned');
const KL = { lists: store.get('offlineLists', { rl: false, groups: [] }), running: false, again: false, done: 0, total: 0, failed: 0, t: 0, note: '',
  // (Papers that couldn't be downloaded: not tried again for a day.)
  skip: new Map() };
async function klPinned(c) {
  try { const r = await c.match(PIN_KEY); if (r) return new Set((await r.json()).ids || []); } catch (e) { /* none */ }
  return new Set();
}
const klSave = () => store.set('offlineLists', KL.lists);
const klGroups = () => (GROUPS || []).map(g => 's:' + g.name).concat((SMART && SMART.list || []).map(x => 'q:' + x.name));
// A list's papers' PDFs (each readable file), the Reading list's in its
// order (Up next first).
function klFiles(id) {
  const out = [];
  for (const e of groupItems(id) || []) if (!e.ib) for (const f of readablePdfs(e)) out.push(f);
  return out;
}
// Every paper in the library (not the Inbox's), each file once.
function klAllFiles() {
  const seen = new Set(), out = [];
  for (const e of ENTRIES) if (!e.ib) for (const f of readablePdfs(e)) if (!seen.has(f.id)) { seen.add(f.id); out.push(f); }
  return out;
}
function klTargets() {
  const seen = new Set(), out = [];
  const add = f => { if (!seen.has(f.id)) { seen.add(f.id); out.push(f); } };
  if (KL.lists.rl || KL.lists.all) klFiles('toread').forEach(add);
  KL.lists.groups.forEach(id => klFiles(id).forEach(add));
  if (KL.lists.all) klAllFiles().forEach(add);
  return out;
}
const klAny = () => !!(KL.lists.all || KL.lists.rl || KL.lists.groups.length);
// (About how much: the average of what's kept here, or 3 MB a paper.)
const klAvg = k => (k && (k.n + k.lists.n) ? (k.bytes + k.lists.bytes) / (k.n + k.lists.n) : 3e6);
const klAbout = (n, k) => n.toLocaleString() + ' ' + (n === 1 ? 'paper' : 'papers') + (k ? ', about ' + sizeText(n * klAvg(k)) : '');
function klRender(k) {
  const rl = $('#keepRl');
  if (!rl) return;
  rl.checked = !!KL.lists.rl;
  $('#keepAll').checked = !!KL.lists.all;
  $('#keepAllHint').textContent = 'Every paper in it, downloaded ahead; ones you add later too. ' + klAbout(klAllFiles().length, k) + '.';
  // (With the whole library kept, the lists are in it: their choices kept
  // for when it's turned off.)
  $('.keep-lists').classList.toggle('all', !!KL.lists.all);
  $('#keepRlHint').textContent = 'Every paper on it, downloaded ahead; ones you add later too. ' + klAbout(klFiles('toread').length, k) + '.';
  const have = new Set(klGroups());
  $('#keepGroups').innerHTML = KL.lists.groups.filter(id => have.has(id)).map(id => `<label class="keep-grp"><span class="set-text"><span class="nm">${esc(groupName(id))}</span><span class="hint">${esc(klAbout(klFiles(id).length, k))}</span></span>` +
    `<span class="switch"><input type="checkbox" role="switch" checked data-kl-off="${esc(id)}" aria-label="Keep ${esc(groupName(id))} offline"><span aria-hidden="true"></span></span></label>`).join('');
  $('#keepGroupMenu').innerHTML = `<div class="menu-head">Keep a group offline</div>` + (klGroups().map(id => {
    const on = KL.lists.groups.includes(id);
    return `<button type="button" role="menuitem" class="mi" data-kl-group="${esc(id)}"><span>${esc(groupName(id))}</span><small>${esc(klAbout(klFiles(id).length, k).replace(' papers, about', ' \u00b7').replace(' paper, about', ' \u00b7'))}</small>${on ? '<span class="chk">\u2713</span>' : ''}</button>`;
  }).join('') || '<div class="menu-head">No groups yet.</div>');
  klProgress();
}
function klProgress() {
  const p = $('#keepProg');
  if (!p) return;
  const busy = KL.running && KL.total > KL.done;
  p.hidden = !busy && !KL.failed && !KL.note;
  p.classList.toggle('busy', busy);
  p.textContent = busy ? 'Downloading for offline: ' + KL.done.toLocaleString() + ' of ' + KL.total.toLocaleString() + '\u2026'
    : KL.note || (KL.failed ? KL.failed + (KL.failed === 1 ? ' paper' : ' papers') + ' couldn\u2019t be downloaded (not found in ' + STORE_SHORT() + ', or out of reach).' : '');
}
// Turning a list on or off: the papers written for sw.js, then fetched.
// (Shown at once; the downloads go on behind.)
async function klChange(fn) {
  fn();
  klSave();
  if (typeof keepShow === 'function') keepShow().catch(() => {});
  klSync();
}
async function klSync() {
  // (Not before the library's there: its lists would look empty, and what
  // they keep be let go.)
  if (!window.caches || !gs || !ENTRIES.length) return;
  if (KL.running) { KL.again = true; return; }
  KL.running = true;
  try {
    do {
      KL.again = false;
      KL.note = '';
      const c = await caches.open(PAPERS_CACHE), files = klTargets(), ids = new Set(files.map(f => f.id));
      // (Those no longer kept for a list: removed, so they don't push out
      // the papers you opened yourself.)
      for (const id of await klPinned(c)) if (!ids.has(id)) { await c.delete(FILES.key(id)); await c.delete(FILES.sumKey(id)); }
      await c.put(PIN_KEY, new Response(JSON.stringify({ ids: [...ids] }), { headers: { 'Content-Type': 'application/json' } }));
      const have = new Set((await c.keys()).map(r => FILES.idOfKey(r.url)).filter(Boolean));
      const now = Date.now(), todo = files.filter(f => !have.has(f.id) && !(KL.skip.get(f.id) > now - 864e5));
      KL.total = todo.length; KL.done = 0; KL.failed = 0;
      klProgress();
      for (const f of todo) {
        if (KL.again || isOffline() || document.hidden) break;
        // (Only with a sign-in still good, never asking for one.)
        let tok = null;
        try { tok = await callServer('quietToken'); } catch (e) { tok = null; }
        if (!tok) { KL.note = 'Waiting for your ' + (dbxKind() === 'dropbox' ? 'Dropbox' : 'Google') + ' sign-in to download the rest (open a paper, or tap Reconnect).'; break; }
        KL.tok = tok;
        // (Room left, looked at as it goes: stopped short of the last 2 GB.)
        try { const e = await navigator.storage.estimate(); if (e.quota && e.quota - e.usage < 2e9) { KL.note = 'Not enough room on this device to keep more for your lists.'; break; } } catch (e) { /* not known */ }
        const kept = await klFetch(c, f);
        if (kept === 'stop') break;
        if (!kept) { KL.failed++; KL.skip.set(f.id, Date.now()); }
        KL.done++;
        klProgress();
        if (typeof refreshSavedSoon === 'function') refreshSavedSoon(500);
      }
    } while (KL.again);
  } finally {
    KL.running = false;
    klProgress();
    if (typeof refreshSaved === 'function') refreshSaved();
    if ($('#keepSec') && !$('#keepSec').classList.contains('off-tab') && !$('#setup').hidden) keepShow().catch(() => {});
  }
}
// One paper: fetched with this device's token (kept by sw.js on its way:
// read through and let go, not held here), then checked for. true: kept;
// false: not (to skip for a day); 'stop': signed out, or no room.
async function klFetch(c, f) {
  const url = FILES.key(f.id), sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  let r;
  try { r = await FILES.getWith(f.id, KL.tok); } catch (e) { return false; }
  if (r.status === 401 || r.status === 403) return 'stop';
  if (!r.ok) return false;
  try {
    if (sw && r.body && r.body.getReader) { const rd = r.body.getReader(); for (;;) { const { done } = await rd.read(); if (done) break; } }
    else {
      // (No sw.js yet: kept here.)
      const blob = await r.blob();
      await c.put(url, new Response(blob, { headers: { 'Content-Type': 'application/pdf', 'X-LibLande-Size': String(blob.size) } }));   // keep-name
    }
  } catch (e) { return false; }
  // (sw.js writes it as it comes: a few seconds for it to be there.)
  for (let i = 0; i < 20; i++) { if (await c.match(url)) return true; await new Promise(res => setTimeout(res, 250)); }
  KL.note = 'Not enough room on this device to keep more for your lists.';
  return 'stop';
}
// (Looked at again: soon after the start, every ten minutes, back online,
// back in front.)
if ((window.LIBLANDE_PAGES || window.LIBLANDE_TEST) && window.caches) {
  const later = ms => { clearTimeout(KL.t); KL.t = setTimeout(() => { if (klAny()) klSync(); }, ms); };
  later(15000);
  setInterval(() => later(0), 10 * 60 * 1000);
  window.addEventListener('online', () => later(3000));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) later(3000); });
  $('#keepRl').addEventListener('change', ev => klChange(() => { KL.lists.rl = ev.target.checked; }));
  // The whole library: asked about first, with its size and the room here.
  $('#keepAll').addEventListener('change', async ev => {
    if (!ev.target.checked) { klChange(() => { KL.lists.all = false; }); return; }
    ev.target.checked = false;
    const k = await keptPapers(), n = klAllFiles().length;
    let room = 0;
    try { const e = await navigator.storage.estimate(); room = Math.max(0, (e.quota || 0) - (e.usage || 0)); } catch (e) { room = 0; }
    $('#keepAskTitle').textContent = 'Keep the whole library offline?';
    $('#keepAskText').textContent = klAbout(n, k) + ', downloaded to this device' + (room ? ' (room for ' + sizeText(room) + ')' : '') + '. Papers you add later follow. Downloads run while Linden is open and online, the Reading list first, and stop short of the last 2 GB of room.';
    $('#keepYes').textContent = 'Keep offline';
    KEEP_ASK.run = () => klChange(() => { KL.lists.all = true; });
    $('#keepAsk').showModal(); $('#keepNo').focus();
  });
  $('#keepGroups').addEventListener('change', ev => {
    const b = ev.target.closest('[data-kl-off]');
    if (b && !b.checked) klChange(() => { KL.lists.groups = KL.lists.groups.filter(x => x !== b.dataset.klOff); });
  });
  $('#keepGroupMenu').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-kl-group]');
    if (!b) return;
    b.closest('details').open = false;
    const id = b.dataset.klGroup;
    if (KL.lists.groups.includes(id)) { klChange(() => { KL.lists.groups = KL.lists.groups.filter(x => x !== id); }); return; }
    const k = await keptPapers(), n = klFiles(id).length, est = n * klAvg(k);
    const go = () => klChange(() => { KL.lists.groups.push(id); });
    if (n > 200 || est > 2e9) {
      let room = 0;
      try { const e = await navigator.storage.estimate(); room = Math.max(0, (e.quota || 0) - (e.usage || 0)); } catch (e) { room = 0; }
      $('#keepAskTitle').textContent = 'Keep \u201c' + groupName(id) + '\u201d offline?';
      $('#keepAskText').textContent = klAbout(n, k) + ', downloaded to this device' + (room ? ' (room for ' + sizeText(room) + ')' : '') + '. Papers added to the group later follow. Downloads run while Linden is open and online.';
      $('#keepYes').textContent = 'Keep offline';
      KEEP_ASK.run = go;
      $('#keepAsk').showModal(); $('#keepNo').focus();
      return;
    }
    go();
  });
}

/* ------------------------------------------------------------ navigation */
function go(view) {
  app.dataset.view = view;
  requestAnimationFrame(glassOver);
  if (view === 'list') { requestAnimationFrame(() => { sizeList(); revealSelected(); }); }
  renderDetail();
}
$('#back').addEventListener('click', () => go(app.dataset.view === 'detail' ? 'list' : 'groups'));
function closeDrawer() { app.classList.remove('side-open'); }
// The sidebar column folded or opened on a computer, the list sliding to
// fill the room (as when going to the reader and back), unless less motion
// is asked for.
function foldSide(collapsed) {
  const from = getComputedStyle(app).gridTemplateColumns;
  app.classList.toggle('side-collapsed', collapsed);
  store.set('sideCollapsed', collapsed);
  if (!app.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const to = getComputedStyle(app).gridTemplateColumns;
  if (from !== to) app.animate({ gridTemplateColumns: [from, to] }, { duration: 200, easing: 'cubic-bezier(.2, .7, .3, 1)' });
}
$('#sideToggle').addEventListener('click', () => {
  if (phoneMQ.matches) go('groups');
  else if (tabletMQ.matches) app.classList.toggle('side-open');
  else foldSide(!app.classList.contains('side-collapsed'));
});
$('#sideClose').addEventListener('click', closeDrawer);
// The Linden icon at the top of the sidebar closes it too.
$('.side-head .app-icon').addEventListener('click', () => {
  if (phoneMQ.matches) go('list');
  else if (tabletMQ.matches) closeDrawer();
  else foldSide(true);
});
$('#scrim').addEventListener('click', closeDrawer);
const onLayout = () => {
  if (!ENTRIES.length) return;
  if (!phoneMQ.matches) { app.dataset.view = 'list'; if (!state.selKey && state.view[0]) state.selKey = state.view[0].k; }
  if (!tabletMQ.matches) closeDrawer();
  sizeList(); revealSelected(); renderDetail();
};
phoneMQ.addEventListener('change', onLayout);
phoneMQ.addEventListener('change', renderTabs);
tabletMQ.addEventListener('change', onLayout);
coarseMQ.addEventListener('change', onLayout);
window.addEventListener('resize', () => requestAnimationFrame(paint));

/* splitter */
(() => {
  const sp = $('#splitter'), wrap = $('#listwrap');
  let startY, startH;
  sp.addEventListener('pointerdown', ev => {
    startY = ev.clientY; startH = wrap.getBoundingClientRect().height;
    sp.setPointerCapture(ev.pointerId);
  });
  sp.addEventListener('pointermove', ev => {
    if (startY == null) return;
    const max = $('#main').getBoundingClientRect().height - 160;
    const h = Math.max(120, Math.min(max, startH + ev.clientY - startY));
    app.style.setProperty('--list-h', h + 'px');
    paint();
  });
  const end = () => {
    if (startY == null) return;
    startY = null;
    store.set('listH', Math.round(wrap.getBoundingClientRect().height));
  };
  sp.addEventListener('pointerup', end);
  sp.addEventListener('pointercancel', end);
})();

/* keyboard */
document.addEventListener('keydown', ev => {
  // (Reviews showing over the library: its keys aren't the library's, so a
  // Delete there can't delete the publication picked under it.)
  if (!$('#reviews').hidden && $('#viewer').hidden) return;
  if (!$('#viewer').hidden) {
    const typing = /^(input|textarea|select)$/i.test(ev.target.tagName || '') || ev.target.isContentEditable;
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 's') { ev.preventDefault(); saveMarkup().then(keptNote); return; }
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'f') { ev.preventDefault(); openFind(); return; }
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'g') { ev.preventDefault(); if (fsideOpen() && srchRows().length) srchStep(ev.shiftKey ? -1 : 1); else runFind('again', ev.shiftKey); return; }
    // Esc with the Quote bar up: just the bar goes (and the selection),
    // even from its page field; not the paper.
    if (ev.key === 'Escape' && QUOTE.el && !QUOTE.el.hidden) { ev.preventDefault(); quoteDismiss(); return; }
    // (Your shortcuts first: see KEY_ACTS.)
    const mine = !typing && KEY_ACTS.find(a => inScope(a, 'pdf') && keyIs(ev, a.id));
    if (mine) { ev.preventDefault(); runPdfKey(mine.id); return; }
    if (typing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    // Escape with the search showing: it's put away, before anything else.
    if (ev.key === 'Escape' && searchShowing() && !V.selected && $('#vComment').hidden && !panelOpen()) { ev.preventDefault(); closePaperSearch(); return; }
    // Escape: a tool that's on is put down (back to reading); with none on,
    // the paper is closed. (A selected mark, or an open panel, goes first.)
    if (ev.key === 'Escape' && !V.selected && $('#vComment').hidden && !panelOpen()) {
      if (V.tool !== 'read') { ev.preventDefault(); setTool('read'); } else if (panelBack()) ev.preventDefault(); else closeReader();
    }
    else if (ev.key === 'Escape' && panelOpen()) hidePanel();
    else if ((ev.key === '+' || ev.key === '=') && V.doc) zoomStep(true);
    else if (ev.key === '-' && V.doc) zoomStep(false);
    return;
  }
  const tag = (ev.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea' || ev.target.isContentEditable || NOTES.pop) return;
  if (!$('#sheet').hidden) return;
  if (ev.key === 'Escape' && state.picking) { setPicking(false); return; }
  if (ev.key === 'a' && (ev.metaKey || ev.ctrlKey) && state.view.length && state.group !== 'inbox' && state.group !== 'trash') {
    ev.preventDefault();
    if (!state.picking) setPicking(true);
    state.view.forEach(e => state.picked.add(e.k));
    paint(); renderPickBar(); renderDetail();
    return;
  }
  if ((ev.key === 'f' && (ev.metaKey || ev.ctrlKey)) || ev.key === '/') { ev.preventDefault(); openSearch(true); return; }
  // Your shortcuts (by physical key, since Option changes the letter typed).
  const mine = KEY_ACTS.find(a => inScope(a, 'lib') && keyIs(ev, a.id));
  if (mine) {
    ev.preventDefault();
    if (mine.id === 'edit') { const e = state.selKey && BYKEY.get(state.selKey); if (e && gs) openEdit(e); }
    else if (mine.id === 'notesView') setDetailView(NOTES.view === 'notes' ? 'details' : 'notes');
    else if (mine.id === 'notesPop') { const e = state.selKey && BYKEY.get(state.selKey); if (e && gs) openNotesPop(e); }
    else copyAs({ copyApa: 'apa', copyShort: 'short', copyBib: 'bibtex', copyKey: 'key' }[mine.id]);
    return;
  }
  if (ev.key === '?' && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); openShortcuts(); return; }
  const inList = !document.activeElement || document.activeElement === document.body || $('#listwrap').contains(document.activeElement);
  if (ev.key === 'Enter' && inList && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
    const e = state.selKey && BYKEY.get(state.selKey);
    const f = e && (e.files || []).find(x => x.id);
    if (f && gs) { ev.preventDefault(); openPaper(e, f); }
    else if (chReadable(e)) { ev.preventDefault(); chReadIn(e); }
    return;
  }
  // Type to jump: letters, digits and spaces while the list has focus.
  if (inList && !ev.metaKey && !ev.ctrlKey && !ev.altKey && ev.key.length === 1 &&
      /[\p{L}\p{N}'.\- ]/u.test(ev.key) && (ev.key !== ' ' || typeBuf)) {
    ev.preventDefault();
    typeToJump(ev.key);
    return;
  }
  // Delete (or Cmd-Backspace): to the Trash, asked first.
  if (inList && gs && (ev.key === 'Delete' || (ev.key === 'Backspace' && ev.metaKey)) && state.group !== 'inbox' && state.group !== 'trash') {
    const list = state.picking && state.picked.size ? pickedEntries() : [BYKEY.get(state.selKey)].filter(Boolean);
    if (list.length) { ev.preventDefault(); trAskPub(list); }
    return;
  }
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    if (!state.view.length) return;
    ev.preventDefault();
    const i = state.view.findIndex(e => e.k === state.selKey);
    select(Math.max(0, Math.min(state.view.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1))));
  }
});

/* ------------------------------------------------------------ load */
// With the server (pages/server.js, standing in for google.script.run):
// the library from Google Drive. Without one (the local tests): fetch
// library.json next to the page.
const gs = window.google && google.script && google.script.run;
const callServer = (name, ...args) => new Promise((resolve, reject) => {
  const runner = gs.withSuccessHandler(resolve).withFailureHandler(reject);
  if (typeof runner[name] !== 'function') {
    reject(new Error('Linden can\u2019t do this (' + name + '). Close it and open it again to get the latest version.'));
    return;
  }
  runner[name](...args);
});
// Your preferences saved with your account (prefs.json, through the
// server): nothing comes of a failure, as the next save carries them too.
// done() once saved. (A function, so it can be used from any part, even
// one run before this.)
function sendPrefs(changes, done) {
  const run = window.google && google.script && google.script.run;
  if (!run) return;
  let r = run.withFailureHandler(() => {});
  if (done) r = r.withSuccessHandler(done);
  r.savePrefs(changes);
}
const errText = err => ((err && err.message) || String(err)).replace(/^(Exception|Error): /, '');
let status = null, statusReq = null;
let showSetup = () => {};
let switchLibraryTo = () => {}, openNewLibrary = () => {};
// Settings' other libraries: Switch to each, or x to take it off the list.
function renderLibOthers(st) {
  // (In Settings, the open one first, ticked.)
  const cur = st.configured && st.bibName ? `<div class="set-lib cur">${ICON.check}<b>${esc(st.bibName.replace(/\.bib$/i, ''))}</b><em>open</em></div>` : '';
  $('#libOthers').innerHTML = cur + (st.libraries || []).filter(l => l.bibId).map(l => {
    const name = esc((l.name || 'another library').replace(/\.bib$/i, ''));
    return `<div class="set-lib-row"><button type="button" class="set-lib" data-lib="${esc(l.bibId)}" data-papers="${esc(l.papersId || '')}">${ICON.lib}<span>Switch to <b>${name}</b></span></button>` +
      `<button type="button" class="tb-btn set-lib-x" data-lib-forget="${esc(l.bibId)}" data-name="${name}" title="Take ${name} off the list (its files stay in ${STORE_NAME()})" aria-label="Take ${name} off the list">${ICON.x}</button></div>`;
  }).join('');
}

// With limited access (Pages): the PDFs the library links that Linden
// hasn't been given yet, and giving it them in Google's picker. (Inbox
// entries aside.)
// And the folders the .bib names that Linden can't see (BibDesk made
// them after setup): asked for first, and never made a second time.
let ACCESS = 'full', TO_ADD = null;
const notAdded = () => ENTRIES.reduce((n, e) => n + (e.ib ? 0 : (e.files || []).filter(f => f.x).length), 0);
const unseenFolders = () => (DATA && DATA.unseen) || [];
const pdfsText = n => n.toLocaleString() + ' PDF' + (n === 1 ? '' : 's');
const foldersText = n => n.toLocaleString() + ' new folder' + (n === 1 ? '' : 's');
const toAddText = (n, f) => [n ? pdfsText(n) : '', f ? foldersText(f) : ''].filter(Boolean).join(' and ');
function renderAddPapers() {
  const n = notAdded(), f = unseenFolders().length;
  $('#addPapersRow').hidden = ACCESS !== 'limited';
  $('#curNotAdded').textContent = n || f ? toAddText(n, f) + ' to add' : 'All added';
}
async function addPapers() {
  const before = notAdded();
  try {
    const r = await callServer('addPapers', { folders: unseenFolders() });
    if (!r.added && !r.folders) return;
    toast('Adding ' + toAddText(r.added, r.folders) + ' to your library\u2026', 0);
    status = await callServer('getStatus');
    if (status.building) await waitForBuild();
    if (status.stamp !== loadedStamp) await update(true);
    const left = notAdded(), f = unseenFolders().length, linked = Math.max(0, before - left);
    toast(pdfsText(linked) + ' linked' + (left || f ? '; ' + toAddText(left, f) + ' still to add' : ''), 8000, left || f ? [{ label: 'Add more', run: addPapers }] : null);
    renderAddPapers();
  } catch (err) {
    toast('Couldn\u2019t add the PDFs: ' + errText(err), 6000);
  }
}
// With limited access: what's still to add, said when the library first
// opens in a session, and again whenever an update brings more (new
// papers filed in BibDesk). (True if it said so.)
async function offerAddPapers(tour) {
  if (!window.LIBLANDE_PAGES || !ENTRIES.length) return false;
  const first = TO_ADD === null;
  if (first) { try { ACCESS = (await callServer('getAccess')).access; } catch (e) { return false; } }
  if (ACCESS !== 'limited') return false;
  const n = notAdded(), f = unseenFolders().length, more = !first && n + f > TO_ADD;
  TO_ADD = n + f;
  if (!(n + f) || !(first || more)) return false;
  toast((first ? '' : 'New in your library: ') + toAddText(n, f) + ' to give Linden, from your ' + STORE_NAME(), 15000, [{ label: 'Add them', run: addPapers }].concat(tour ? [{ label: 'Take the tour', run: startTour }] : []));
  return true;
}

// A build runs on this device (pages/server.js and builder.js), in the
// background; ask after it until it's done, reporting progress.
async function waitForBuild(progress) {
  const start = Date.now();
  while (status && status.configured && status.building) {
    const secs = Math.round((Date.now() - start) / 1000);
    if (secs > 10 * 60) throw new Error('Still building. Check again in a few minutes.');
    if (progress) progress(secs);
    // (Trying it out, a small library in memory: built in a moment.)
    await new Promise(r => setTimeout(r, window.LIBLANDE_TRY ? 100 : 4000));
    status = await callServer('getStatus');
  }
  if (status && status.error) throw new Error('Linden couldn\u2019t build your library: ' + status.error);
  if (status && status.configured && status.stamp == null) throw new Error('The build didn\u2019t finish. Tap Refresh to try again.');
  return status;
}

// Loading-screen progress, with elapsed time, so a slow step is visible.
const t0 = Date.now();
function stage(msg) {
  const el = $('#loading > span');
  if (el && !$('#loading').hidden) el.textContent = msg + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)';
}
// (With a way on: again, or Settings, where the library's files are chosen.)
const showError = err => {
  $('#loading').innerHTML = `<b>The library didn\u2019t load</b><span>${esc(errText(err))}</span><small>Version ${esc(APP_VERSION)}</small>` +
    `<div class="loading-acts"><button type="button" class="btn" data-load-again>Try again</button>${status ? '<button type="button" class="btn primary" data-load-settings>Settings\u2026</button>' : ''}</div>`;
  $('#loading').querySelector('[data-load-again]').addEventListener('click', () => location.reload());
  const set = $('#loading').querySelector('[data-load-settings]');
  if (set) set.addEventListener('click', () => { $('#loading').hidden = true; showSetup(status, false); });
};

function gunzipJSON(bytes) {
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text().then(JSON.parse);
}
const b64ToBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

// Download library.json.gz from Google Drive. If that fails, the server is
// asked for it (getLibrary), which tries again more patiently. (The test
// page's stand-in sends it as base64.)
async function download() {
  // The status (from getStatus) says where the library is, with a token;
  // only without them (or if the token has run out) is the server asked.
  const fromStatus = status && status.libraryId && status.token ? { id: status.libraryId, stamp: status.stamp, token: status.token } : null;
  // (A library just built on this device is at hand.)
  const built = window.LIBLANDE_BUILT;
  if (built && status && built.id === status.libraryId && built.stamp === status.stamp) return { stamp: built.stamp, gz: built.gz };
  // (Not forever: no answer, or the library not all here, in 3 minutes:
  // given up, and asked for another way.)
  const get = async info => {
    const stop = window.AbortController ? new AbortController() : null, timer = stop && setTimeout(() => stop.abort(), 180000);
    try {
      const r = await FILES.getWith(info.id, info.token, stop ? { signal: stop.signal } : {});
      const body = r.ok ? await r.arrayBuffer() : null;
      return { ok: r.ok, status: r.status, arrayBuffer: async () => body };
    } finally { if (timer) clearTimeout(timer); }
  };
  try {
    let info = fromStatus, r = null;
    if (info) { stage('Downloading the library from ' + STORE_NAME()); r = await get(info); }
    if (!r || r.status === 401 || r.status === 403) {
      stage('Finding the library in ' + STORE_NAME());
      info = await callServer('getLibraryInfo');
      stage('Downloading the library from ' + STORE_NAME());
      r = await get(info);
    }
    if (!r.ok) throw new Error(STORE_SHORT() + ' answered ' + r.status);
    return { stamp: info.stamp, gz: new Uint8Array(await r.arrayBuffer()) };
  } catch (e) {
    console.warn('Direct ' + STORE_SHORT() + ' download failed; trying again another way.', e);
    stage('Downloading the library again');
    const r = await callServer('getLibrary');
    return { stamp: r.stamp, gz: r.gz || b64ToBytes(r.library) };
  }
}

// A copy of the last download, kept in this browser (IndexedDB) so the page
// opens instantly; it's replaced whenever Drive has a newer one.
const cache = {
  db() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('landelib', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('lib');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  },
  async get() {
    try {
      const db = await this.db();
      const v = await new Promise(resolve => {
        const q = db.transaction('lib').objectStore('lib').get('current');
        q.onsuccess = () => resolve(q.result || null);
        q.onerror = () => resolve(null);
      });
      db.close();
      if (v && !v.gz && v.library) v.gz = b64ToBytes(v.library); /* older format */
      return v && v.gz ? v : null;
    } catch { return null; }
  },
  // (Sign out: none kept on this device.)
  async clear() {
    try {
      const db = await this.db();
      await new Promise(done => { const tx = db.transaction('lib', 'readwrite'); tx.objectStore('lib').delete('current'); tx.oncomplete = tx.onerror = tx.onabort = done; });
      db.close();
    } catch {}
  },
  async put(v) {
    try {
      const db = await this.db();
      const tx = db.transaction('lib', 'readwrite');
      tx.objectStore('lib').put({ stamp: v.stamp, gz: v.gz }, 'current');
      tx.oncomplete = tx.onerror = tx.onabort = () => db.close();
    } catch {}
  },
};

let loadedStamp = null;
async function show(lib, again) {
  stage('Opening the library');
  const d = await gunzipJSON(lib.gz);
  loadedStamp = lib.stamp;
  init(d, again);
  return d;
}
async function update(quiet) {
  if (!quiet) toast('Downloading the updated library\u2026', 0);
  const lib = await download();
  const d = await show(lib, true);
  cache.put(lib);
  fetchAheadSoon();
  if (!quiet) toast('Library updated: ' + d.source + ' as of ' + builtText(d), 3000);
  // (New papers that Linden isn't given yet: said so, after that.)
  if (TO_ADD !== null) offerAddPapers();
  // (Zotero follows the .bib: app/zotero.js.)
  zotAutoSoon();
}

if (RELOADING) {
  /* (Opening again, with every part from this version.) */
} else if (!gs) {
  fetch('library.json')
    .then(r => { if (!r.ok) throw new Error(r.status + ' ' + r.statusText); return r.json(); })
    .then(d => init(d))
    .catch(showError);
} else {
  (async () => {
    stage('Checking this browser for a saved copy');
    const cached = await Promise.race([cache.get(), new Promise(r => setTimeout(() => r(null), 3000))]);
    if (!window.LIBLANDE_TEST || /[?&]news\b/.test(location.search)) newsSoon(!!cached);
    if (cached) {
      // A saved copy means Linden is set up: show Add and Settings now,
      // not after Google Drive answers (how adding works is remembered from
      // last time until then).
      $('#settingsBtn').hidden = false; $('#addBtn').hidden = false;
      await show(cached, false);
      // The reading list as last known, too, until Drive answers (it says
      // when it's from; offline, it's all there is).
      const known = window.liblandeKnownLists && window.liblandeKnownLists();
      if (known && known.reading && known.at) setReading(Object.assign({}, known.reading, { staleAt: known.at }));
    }
    stage(gs ? 'Checking ' + STORE_NAME() : 'Loading');
    statusReq = callServer('getStatus');
    statusReq.catch(() => { statusReq = null; });
    status = await statusReq;
    if (status.token) tokenCache = { token: status.token, at: Date.now() };
    // The theme saved with your account wins over this browser's copy.
    const saved = status.prefs && status.prefs.theme, toSave = store.get('themeToSave', null);
    if (toSave) {
      // (Chosen just before the page opened again: saved with your account now.)
      sendPrefs({ theme: toSave }, () => store.set('themeToSave', null));
    } else if (saved && saved !== store.get('theme', 'auto')) { store.set('theme', saved); applyTheme(saved); }
    const look = status.prefs && status.prefs.style;
    if (look && look !== store.get('style', 'liblande') && $('#setup').hidden) { store.set('style', look); applyStyle(look); }
    citeMerge(status.prefs);
    hlNamesMerge(status.prefs);
    if (status.prefs && typeof status.prefs.glass === 'boolean' && status.prefs.glass !== glassNow()) { store.set('glass', status.prefs.glass); applyGlass(status.prefs.glass); }
    // (Reviews, on or off for your account.)
    rvPrefs(status.prefs);
    // And what you looked at lately.
    if (status.prefs) {
      recentMerge(status.prefs);
      msMerge(status.prefs);
      npMerge(status.prefs);
      rwMerge(status.prefs);
      sideOrderMerge(status.prefs);
      libCountsMerge(status.prefs);
      proxiesMerge(status.prefs);
      smartMerge(status.prefs);
      keysMerge(status.prefs);
      progressMerge(status.prefs);
      positionsMerge(status.prefs);
      if (notDupsMerge(status.prefs) && ENTRIES.length) { findDups(); refresh(false); }
      lcNoMerge(status.prefs);
      if (ENTRIES.length) renderGroups();
    }
    // So is where the markup toolbar was left, on this kind of device.
    const place = status.prefs && status.prefs['palette.' + deviceKind()];
    if (place) {
      store.set('palettePos', place.pos || null);
      if (place.dock) store.set('paletteDock', place.dock);
      if (place.snap) store.set('paletteSnap', place.snap);
      if (place.pencil && matchMedia('(pointer: coarse)').matches && pencilRecent()) { store.set('pencil', true); V.pencil = true; $('#viewer').classList.add('pencil'); }
      if (!$('#viewer').hidden) placePalette();
    }
    // And how the tools were set.
    if (status.prefs && status.prefs.tools) applyToolPrefs(status.prefs.tools);
    if (!status.configured) { $('#settingsBtn').hidden = $('#addBtn').hidden = true; showSetup(status, false); return; }
    setReading(status.reading);
    setLibraries(status);
    $('#settingsBtn').hidden = false; $('#addBtn').hidden = false;
    if (status.stamp == null && !status.building) status = await callServer('refreshNow');
    if (status.building) {
      if (ENTRIES.length) toast('Updating your library\u2026', 0);
      await waitForBuild(secs => stage('Building your library. A large library takes a minute or two'));
    }
    if (status.stamp !== loadedStamp) {
      if (ENTRIES.length) { await update(); return; }
      const lib = await download();
      await show(lib, false);
      cache.put(lib);
    }
  })().then(seedReading).then(() => { setTimeout(uploadKept, 3000); fetchAheadSoon(20000); refreshSaved(); offerAddPapers(); zotAutoSoon(8000); setTimeout(pdfGo, 2500); }).catch(err => {
    if (ENTRIES.length) toast('Couldn\u2019t check for updates: ' + errText(err), 5000);
    else showError(err);
  });

  // Refresh: look at the .bib now (rebuilding the library if it changed),
  // then load the library if it's newer than the copy on this page.
  const btn = $('#refreshBtn');
  btn.hidden = false;
  btn.addEventListener('click', () => {
    if (btn.classList.contains('busy')) return;
    btn.classList.add('busy');
    $('#pull').classList.add('busy');
    toast('Checking ' + STORE_NAME() + ' for changes\u2026', 0);
    // (A rebuild waiting for edits to pause happens now.)
    clearTimeout(REBUILD.timer); REBUILD.timer = 0;
    callServer('refreshNow')
      .then(async st => {
        status = st;
        if (!st.configured) { toast('', 1); showSetup(st, false); return null; }
        setReading(st.reading);
        pullPrefs(st.prefs);
        // (The Inbox, Reviews and the Trash read again too: changed on
        // another device, they aren't in the .bib.)
        await Promise.all([ibLoad(true), rvLoad(true), trLoad(true)]);
        if (st.building) {
          await waitForBuild(secs => toast('Rebuilding your library\u2026 (' + secs + ' s)', 0));
        }
        const newer = status.stamp !== loadedStamp;
        if (newer) await update();
        // (And Zotero, with both ways on.)
        const z = await zotLook();
        if (z && z.n) zotTell(z.n);
        else if (z && z.failed) toast((newer ? 'Library updated' : 'Already up to date') + ', but Zotero couldn\u2019t be checked', 5000);
        else if (z && z.held) return null;
        else if (!newer) toast('Already up to date', 2200);
        else if (z) toast('Library updated', 2200);
        return null;
      })
      .catch(err => toast('Refresh failed: ' + errText(err), 5000))
      .finally(() => { btn.classList.remove('busy'); $('#pull').classList.remove('busy'); });
  });

  // Swipe a row of the reading list, as in Mail: right for Up next (Later,
  // if it's there already), left for Done. (Only there: in the library most
  // rows had little or nothing to swipe for, and it felt finicky.) The row
  // follows the finger (or, on a computer, two fingers on the trackpad),
  // the action behind it. A long swipe (past 40% of the row) does it; a
  // short one leaves the row open with the action as a button, until a
  // tap or a scroll elsewhere.
  (() => {
    const list = $('#list'), REVEAL = 56, OPEN = 104;
    const FULL = row => Math.max(150, row.clientWidth * 0.4);
    let sw = null, opened = null, quiet = 0, ignoring = false;
    const acts = e => {
      const x = gs && !e.ib && state.group === 'toread' && RL.get(e.k);
      if (!x) return {};
      return {
        right: x.list === 'next' ? { id: 'later', label: 'Later', icon: 'later' } : { id: 'next', label: 'Up next', icon: 'next' },
        left: { id: 'done', label: 'Done', icon: 'check' },
      };
    };
    const bgFor = (row, a) => {
      const bg = document.createElement('div');
      // (A short row, as on a computer: the icon beside the label.)
      bg.className = 'swipe-bg' + (row.offsetHeight < 44 ? ' flat' : '');
      bg.style.top = row.style.top; bg.style.height = row.style.height;
      const side = (d, x) => x ? `<button type="button" class="swipe-act ${d}" data-swipe="${d}" tabindex="-1"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${RL_ICONS[x.icon]}</svg>${esc(x.label)}</button>` : '';
      bg.innerHTML = side('right', a.right) + side('left', a.left);
      row.before(bg);
      return bg;
    };
    const run = (act, e) => {
      if (act.id === 'next' || act.id === 'later') rlMove(e.k, act.id);
      else if (act.id === 'done') rlDone(e.k);
    };
    const settle = (row, bg, x) => {
      row.style.transition = 'transform .32s cubic-bezier(.32, .72, 0, 1)';
      row.style.transform = x ? `translateX(${x}px)` : '';
      if (!x) setTimeout(() => { if (row.style.transform) return; row.style.transition = row.style.background = ''; bg.remove(); }, 340);
    };
    const close = () => {
      if (!opened) return;
      const o = opened;
      opened = null;
      o.bg.classList.remove('open');
      settle(o.row, o.bg, 0);
    };
    // Where the row is drawn for a swipe this far: with resistance past the
    // line, and barely at all the way with no action.
    const follow = dx => {
      const full = FULL(sw.row), none = (dx > 0 && !sw.a.right) || (dx < 0 && !sw.a.left);
      let x = none ? dx / 6 : Math.abs(dx) > full ? Math.sign(dx) * (full + (Math.abs(dx) - full) * 0.4) : dx;
      sw.dx = none ? 0 : dx;
      sw.row.style.transform = `translateX(${x}px)`;
      sw.bg.classList.toggle('to-right', dx > 0);
      sw.bg.classList.toggle('shown', Math.abs(sw.dx) >= REVEAL);
      sw.bg.classList.toggle('full', Math.abs(sw.dx) >= full);
    };
    const begin = (row, wheel) => {
      const e = row && state.view[+row.dataset.i];
      if (!e) return false;
      const a = acts(e);
      if (!a.left && !a.right) return false;
      if (opened && opened.row !== row) close();
      // (An open row swiped again: from where it is.)
      const from = opened && opened.row === row ? opened.x : 0;
      const bg = opened && opened.row === row ? opened.bg : bgFor(row, a);
      opened = null;
      bg.classList.remove('open');
      sw = { row, e, a, bg, dx: from, base: from, on: true, wheel, acc: from, peak: 0, fall: 0, last: 0 };
      row.style.transition = '';
      row.style.background = 'var(--bg)';
      return true;
    };
    const release = () => {
      if (!sw) return;
      const { row, bg, dx, e, a } = sw;
      sw = null;
      list._swiped = true;
      setTimeout(() => { list._swiped = false; }, 400);
      const act = dx > 0 ? a.right : dx < 0 ? a.left : null;
      if (act && Math.abs(dx) >= FULL(row)) { bg.classList.add('full'); settle(row, bg, 0); run(act, e); return; }
      if (act && Math.abs(dx) >= REVEAL) {
        const x = Math.sign(dx) * OPEN;
        bg.classList.add('open', 'shown');
        bg.classList.remove('full');
        bg.classList.toggle('to-right', dx > 0);
        opened = { row, bg, e, act, x };
        settle(row, bg, x);
        return;
      }
      settle(row, bg, 0);
    };
    // The open row's button: the action; anything else closes it.
    list.addEventListener('click', ev => {
      const b = ev.target.closest('.swipe-bg.open [data-swipe]');
      if (b && opened) { ev.stopPropagation(); const o = opened; close(); run(o.act, o.e); return; }
      if (list._swiped) { ev.stopPropagation(); ev.preventDefault(); list._swiped = false; return; }
      if (opened && !ev.target.closest('.swipe-bg')) { ev.stopPropagation(); ev.preventDefault(); close(); }
    }, true);
    list.addEventListener('scroll', () => { if (opened) close(); }, { passive: true });
    document.addEventListener('pointerdown', ev => { if (opened && !list.contains(ev.target)) close(); }, true);

    // Touch.
    let t0 = null;
    list.addEventListener('touchstart', ev => {
      t0 = null;
      if (ev.touches.length !== 1 || state.picking || sw) return;
      const row = ev.target.closest('#list .row, #list .card');
      if (!row) return;
      t0 = { row, x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    }, { passive: true });
    list.addEventListener('touchmove', ev => {
      if (ROW_DRAG.on) { t0 = null; return; }
      if (!t0 && !(sw && !sw.wheel)) return;
      const t = ev.touches[0];
      if (!sw) {
        const dx = t.clientX - t0.x, dy = t.clientY - t0.y;
        // (A scroll, not a swipe: let it be.)
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { t0 = null; return; }
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if (!begin(t0.row, false)) { t0 = null; return; }
        sw.x0 = t.clientX;
      }
      ev.preventDefault();
      follow(sw.base + t.clientX - sw.x0);
    }, { passive: false });
    list.addEventListener('touchend', () => { t0 = null; if (sw && !sw.wheel) release(); });
    list.addEventListener('touchcancel', () => { t0 = null; if (sw && !sw.wheel) { sw.dx = 0; release(); } });

    // A trackpad: a two-finger swipe sideways comes as sideways scrolling.
    // The row follows it; when the fingers lift (the scrolling then coasts
    // on, ever slower, which isn't counted) or stop, it's let go.
    list.addEventListener('wheel', ev => {
      const sideways = Math.abs(ev.deltaX) > Math.abs(ev.deltaY);
      if (ignoring) {
        if (sideways) ev.preventDefault();
        clearTimeout(quiet);
        quiet = setTimeout(() => { ignoring = false; }, 180);
        return;
      }
      // (Sideways scrolling over the list is never the list's: it doesn't
      // scroll that way, nor go back a page.)
      if (sideways) ev.preventDefault();
      if (!sw) {
        if (!sideways || state.picking || Math.abs(ev.deltaX) < 3) { if (opened && !sideways) close(); return; }
        if (!begin(ev.target.closest('#list .row, #list .card'), true)) return;
      } else if (!sw.wheel) return;
      ev.preventDefault();
      const d = -ev.deltaX * (ev.deltaMode === 1 ? 16 : 1), m = Math.abs(d);
      // Lifted: the deltas fall away steadily from their peak (momentum).
      sw.fall = m < sw.last ? sw.fall + 1 : 0;
      sw.last = m;
      sw.peak = Math.max(sw.peak, m);
      if (sw.peak > 6 && sw.fall >= 3 && m < sw.peak * 0.6) {
        release();
        ignoring = true;
        clearTimeout(quiet);
        quiet = setTimeout(() => { ignoring = false; }, 180);
        return;
      }
      sw.acc += d;
      follow(sw.acc);
      clearTimeout(quiet);
      quiet = setTimeout(() => { if (sw && sw.wheel) release(); }, 160);
    }, { passive: false });
  })();

  // Pull to refresh: drag the top of the list down and let go.
  (() => {
    const list = $('#list'), pull = $('#pull'), FAR = 70;
    let y0 = null, d = 0;
    const show = () => {
      const k = Math.min(1, d / FAR);
      pull.style.opacity = String(k);
      pull.style.transform = `translateY(${Math.min(d, FAR) * .7 - 40}px) rotate(${k * 270}deg)`;
      pull.classList.toggle('armed', d >= FAR);
    };
    const reset = () => { y0 = null; d = 0; pull.classList.remove('armed'); pull.style.opacity = ''; pull.style.transform = ''; };
    list.addEventListener('touchstart', ev => {
      y0 = list.scrollTop <= 0 && ev.touches.length === 1 && !btn.classList.contains('busy') ? ev.touches[0].clientY : null;
      d = 0;
    }, { passive: true });
    list.addEventListener('touchmove', ev => {
      if (y0 == null) return;
      if (list.scrollTop > 0 || ROW_DRAG.on) { reset(); return; }
      d = Math.max(0, ev.touches[0].clientY - y0);
      show();
    }, { passive: true });
    const end = () => {
      if (y0 == null) return;
      const go = d >= FAR;
      reset();
      if (go) btn.click();
    };
    list.addEventListener('touchend', end);
    list.addEventListener('touchcancel', reset);
  })();

  // Setup: choose the .bib file and papers folder.
  const setupMsg = (msg, kind) => {
    const e = $('#setupError'), s = $('#setupStatus');
    e.hidden = !(kind === 'error' && msg);
    e.textContent = kind === 'error' ? msg || '' : '';
    s.hidden = !(kind === 'status' && msg);
    s.textContent = kind === 'status' ? msg : '';
  };
  // The first setup's three ways in: a BibDesk .bib (links, or Google's
  // picker), a Zotero export, or an empty library.
  function setWay(way) {
    $('#setupWays').querySelectorAll('[data-way]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.way === way)));
    $('#linkFields').hidden = $('#setupGo').hidden = way !== 'bib';
    $('#newLibRow').hidden = way !== 'new';
    $('#zotRow').hidden = way !== 'zotero';
    $('#matchRow').hidden = way !== 'match';
    setupMsg('', 'status');
    const first = { bib: '#bibLink', new: '#newLibName' }[way];
    if (first && !$(first).closest('[hidden]')) $(first).focus();
  }
  $('#setupWays').addEventListener('click', ev => {
    const b = ev.target.closest('[data-way]');
    if (b) setWay(b.dataset.way);
  });
  // On Pages: the .bib and the papers folder chosen in Google's picker
  // (with limited access, also the folders in it and the PDFs, which gives
  // them to Linden). (The choices go in the link boxes, hidden, as IDs.)
  const PICKED = { bibParent: '' };
  function pickMode(on, limited) {
    $('#linkInputs').hidden = on;
    $('#pickSteps').hidden = !on;
    $('#pickSteps').classList.toggle('full', !limited);
  }
  const limitedPicks = () => !$('#pickSteps').hidden;
  const picked = (what, text, ok) => {
    const g = $('#pickSteps').querySelector('[data-got="' + what + '"]');
    g.textContent = text || '';
    g.classList.toggle('ok', !!ok);
  };
  function resetPicks() { ['bib', 'papers', 'folders', 'pdfs'].forEach(w => picked(w, '')); PICKED.bibParent = ''; }
  $('#pickSteps').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-pick]');
    if (!b || b.disabled) return;
    const what = b.dataset.pick;
    const papersId = $('#papersLink').value.trim() || (!$('#setHead').hidden && status && status.papersId) || '';
    if (what === 'folders' && !papersId) { setupMsg('Choose your papers folder first.', 'error'); return; }
    b.disabled = true;
    setupMsg('', 'error');
    try {
      const opts = what === 'bib' ? { what: 'bib', title: 'Choose your .bib file' }
        : what === 'papers' ? { what: 'folder', parent: PICKED.bibParent || undefined, title: 'Choose your papers folder' }
          : what === 'folders' ? { what: 'folders', parent: papersId, settle: false, title: 'Select every folder, then Select' }
            : { what: 'pdfs', settle: false, title: 'Select your PDFs, then Select' };
      const res = await callServer('pickFiles', opts);
      const d = res.docs[0];
      if (!d) {
        if (res.missing.length) setupMsg('Google hasn\u2019t given Linden \u201c' + res.missing[0].name + '\u201d yet. Choose it again in a moment.', 'error');
        return;
      }
      if (what === 'bib') {
        if (!/\.bib$/i.test(d.name)) { setupMsg('\u201c' + d.name + '\u201d isn\u2019t a .bib file.', 'error'); return; }
        $('#bibLink').value = d.id;
        PICKED.bibParent = d.parentId || '';
        picked('bib', d.name, true);
      } else if (what === 'papers') {
        $('#papersLink').value = d.id;
        picked('papers', d.name, true);
        picked('folders', '');
      } else if (what === 'folders') picked('folders', res.docs.length.toLocaleString() + ' folder' + (res.docs.length === 1 ? '' : 's'), true);
      else picked('pdfs', pdfsText(res.docs.length), true);
    } catch (err) {
      setupMsg(errText(err), 'error');
    } finally {
      b.disabled = false;
    }
  });
  // From Zotero: its BibTeX export (a folder with a .bib and its files, or
  // the .bib alone), read here, then copied into a new library in Drive.
  const ZOT = { text: '', files: [] };
  function zotReset() {
    ZOT.text = ''; ZOT.files = [];
    $('#zotWhat').hidden = $('#zotNameRow').hidden = true;
    $('#zotName').value = '';
  }
  $('#zotPick').addEventListener('click', () => $('#zotInput').click());
  $('#zotBibPick').addEventListener('click', () => $('#zotBibInput').click());
  const zotTake = async list => {
    const path = f => f.webkitRelativePath || f.name;
    // (Not the Finder's hidden files.)
    const all = Array.from(list || []).filter(f => !/(^|\/)\./.test(path(f)));
    zotReset();
    const bibs = all.filter(f => /\.bib$/i.test(f.name)).sort((a, b) => path(a).split('/').length - path(b).split('/').length);
    if (!bibs.length) { setupMsg('There\u2019s no .bib file there. In Zotero, export to BibTeX.', 'error'); return; }
    const bib = bibs[0], dir = path(bib).split('/').slice(0, -1).join('/');
    try { ZOT.text = await bib.text(); } catch (e) { setupMsg('Linden couldn\u2019t read ' + bib.name + '.', 'error'); return; }
    // (Paths from the .bib's folder, as its links have them.)
    ZOT.files = all.filter(f => !/\.bib$/i.test(f.name)).map(f => ({ path: dir && path(f).indexOf(dir + '/') === 0 ? path(f).slice(dir.length + 1) : path(f), file: f }));
    const n = (ZOT.text.match(/@(?!comment\b|string\b|preamble\b)\w+\s*\{/gi) || []).length;
    if (!n) { zotReset(); setupMsg(bib.name + ' has no publications in it.', 'error'); return; }
    setupMsg('', 'error');
    $('#zotWhat').textContent = bib.name + ': ' + n.toLocaleString() + ' publication' + (n === 1 ? '' : 's') +
      (ZOT.files.length ? ', ' + ZOT.files.length.toLocaleString() + ' file' + (ZOT.files.length === 1 ? '' : 's') : '');
    $('#zotWhat').classList.add('ok');
    $('#zotWhat').hidden = $('#zotNameRow').hidden = false;
    const base = bib.name.replace(/\.bib$/i, '').trim();
    $('#zotName').value = /^exported items$/i.test(base) || !base ? 'Zotero' : base;
    $('#zotName').focus();
  };
  // (iPadOS and iOS have no type for a .bib, and grey one out in Files if
  // asked for it by name: any file there, and what isn't a .bib is said.)
  if (deviceKind() !== 'desktop') ['#zotBibInput', '#matchBibIn'].forEach(s => { $(s).accept = 'application/octet-stream,text/plain'; });
  ['#zotInput', '#zotBibInput'].forEach(s => $(s).addEventListener('change', ev => { const f = ev.target.files; zotTake(f).finally(() => { ev.target.value = ''; }); }));
  const zotImport = () => {
    const name = $('#zotName').value.trim();
    if (!ZOT.text) return;
    if (!name) { setupMsg('Give the library a name.', 'error'); $('#zotName').focus(); return; }
    const req = {
      name, parent: NEWLIB.parent, bibText: ZOT.text, files: ZOT.files, now: bibdeskTime(),
      onProgress: (d, t) => { if (t) setupMsg('Copying files into your ' + STORE_NAME() + ': ' + d.toLocaleString() + ' of ' + t.toLocaleString() + '.', 'status'); },
    };
    otherLibrary('importLibrary', [req], 'Making \u201c' + name + '\u201d in ' + whereText() + '.', false, undefined, st => {
      const m = st.imported && st.imported.missing;
      return m ? ' (' + m.toLocaleString() + ' linked file' + (m === 1 ? ' wasn\u2019t' : 's weren\u2019t') + ' in the export)' : '';
    });
  };
  $('#zotGo').addEventListener('click', zotImport);
  // From another app: a .bib, and PDFs it doesn't link (pdfmatch.js).
  function matchShow() {
    const got = (el, t) => { el.textContent = t; el.classList.toggle('ok', !!t); };
    got($('#matchBibGot'), PM.bib ? PM.bib.name + ': ' + pmN(PM.bib.entries.length, 'reference') : '');
    got($('#matchPdfGot'), PM.pdfs.length ? pmN(PM.pdfs.length, 'PDF') : '');
    $('#matchSome').hidden = PM.pdfs.length > 0;
    $('#matchNameRow').hidden = !(PM.bib && PM.pdfs.length);
    $('#matchGo').textContent = PM.st ? 'Check the matches' : 'Match PDFs';
    if (!$('#matchName').value && PM.bib) $('#matchName').value = PM.bib.name.replace(/\.bib$/i, '').trim();
  }
  const matchTake = async (list, what) => {
    const all = Array.from(list || []);
    if (!all.length) return;
    setupMsg('', 'error');
    try {
      if (what === 'bib') await pmTakeBib(all[0]);
      else {
        pmTakePdfs(all);
        if (!PM.pdfs.length) { setupMsg('There are no PDFs there.', 'error'); return; }
        // (A .bib in the same folder: taken too, if it's the only one.)
        const bibs = all.filter(f => /\.bib$/i.test(f.name));
        if (!PM.bib && bibs.length === 1) await pmTakeBib(bibs[0]);
      }
    } catch (err) { setupMsg(errText(err), 'error'); }
    finally { matchShow(); }
  };
  [['#matchBib', '#matchBibIn', 'bib'], ['#matchDir', '#matchDirIn', 'pdfs'], ['#matchSome', '#matchSomeIn', 'pdfs']].forEach(([b, inp, what]) => {
    $(b).addEventListener('click', () => $(inp).click());
    $(inp).addEventListener('change', ev => { matchTake(ev.target.files, what).finally(() => { ev.target.value = ''; }); });
  });
  const matchGo = () => {
    if (!PM.bib || !PM.pdfs.length) return;
    if (!$('#matchName').value.trim()) { setupMsg('Give the library a name.', 'error'); $('#matchName').focus(); return; }
    setupMsg('', 'error');
    pmStart();
  };
  $('#matchGo').addEventListener('click', matchGo);
  $('#matchName').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); matchGo(); } });
  pmBack = () => { matchShow(); $('#matchRow').scrollIntoView({ block: 'center' }); };
  pmImport = (req, made) => {
    const name = $('#matchName').value.trim();
    PRESSED.el = $('#matchGo'); PRESSED.at = Date.now();
    Object.assign(req, { name, parent: NEWLIB.parent, now: bibdeskTime(),
      onProgress: (d, t) => { if (t) setupMsg('Copying PDFs into your ' + STORE_NAME() + ': ' + d.toLocaleString() + ' of ' + t.toLocaleString() + '.', 'status'); } });
    otherLibrary('importLibrary', [req], 'Making \u201c' + name + '\u201d in ' + whereText() + '.', false, undefined, () => { $('#matchRow').hidden = true; $('#matchName').value = ''; made(); return ''; });
  };
  $('#zotName').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); zotImport(); } });
  // Setup (first time): the links and Build my library. Settings (once set
  // up): changes take effect only on Save; Cancel (or Esc) leaves things as
  // they were. New links rebuild the library.
  showSetup = (st, canCancel) => {
    const configured = !!(st && st.configured) && canCancel;
    $('#loading').hidden = true;
    $('#setup').hidden = false;
    $('#setup').classList.toggle('head-mode', configured);
    // (Settings: a panel over the library; the first setup fills the screen.)
    $('#setup').classList.toggle('pop', configured);
    $('#setHead').hidden = !configured;
    $('#setTabs').hidden = !configured;
    $('#setupTitle').hidden = configured;
    $('#setupIntro').hidden = configured;
    $('#setupEdit').hidden = !configured;
    $('#linkFields').hidden = configured;
    $('#bibLink').value = $('#papersLink').value = '';
    // (The first setup: from a .bib, from Zotero or from nothing, on the
    // screen. Settings, under Libraries: Add an existing library (a .bib or
    // Zotero) and New empty library, each opening below.)
    $('#libActs').hidden = !configured;
    $('#setupWays').querySelector('[data-way="new"]').hidden = configured;
    if (configured) {
      $('#libsHere').append($('#setLibs'));
      $('#addLibRow').append($('#setupWays'), $('#linkFields'), $('#zotRow'), $('#matchRow'));
      libForm(null);
    } else {
      $('#setupIntro').after($('#setupWays'));
      $('#setupEdit').after($('#linkFields'));
      $('#linkFields').after($('#setLibs'));
      $('#setLibs').append($('#zotRow'), $('#matchRow'));
      $('#addLibRow').hidden = true;
      setWay('bib');
    }
    // (Libraries used before: in Settings with the open one; at a first
    // setup, any listed, to go back to.)
    renderLibOthers(st || {});
    resetPicks();
    zotReset();
    matchShow();
    // (On Pages: this device's access to Drive, and Google's picker in
    // place of links. In Settings, limited can be made full; the other
    // way is chosen at a first sign-in.)
    pickMode(false);
    $('#adoptFirst').hidden = true;
    if (window.LIBLANDE_PAGES) driveFolderName();
    if (window.LIBLANDE_PAGES) callServer('getAccess').then(a => {
      ACCESS = a.access;
      pickMode(true, a.access === 'limited');
      if (a.provider === 'dropbox') { $('#setupIntro').textContent = 'Your references and their PDFs, kept in your Dropbox as a BibTeX library: a .bib file and a folder of papers.'; storeWords(); }
      if (configured) renderAddPapers();
      // (A first setup with limited access can't see a LibLande folder made
      // before with full access: the way back to it, offered here.)
      $('#adoptFirst').hidden = configured || a.access !== 'limited';
      if (!configured) return;
      $('#signOutSec').hidden = false;
      $('#signOutBtn').disabled = false;
      // (Google Drive or Dropbox: see server.js.)
      const dbx = a.provider === 'dropbox';
      $('#signOutSec h3').textContent = dbx ? 'Dropbox account' : 'Google account';
      $('#signOutWhere').textContent = dbx ? 'Dropbox' : 'Google Drive';
      $('#curEmail').textContent = a.email || (dbx ? 'Dropbox' : 'Google');
      $('#accessRow').hidden = dbx;
      if (dbx) { $('#adoptRow').hidden = true; return; }
      $('#curAccess').textContent = a.access === 'limited' ? 'Limited: the files you\u2019ve given Linden' : 'Full';
      $('#accessFull').hidden = a.access !== 'limited';
      $('#adoptRow').hidden = a.access !== 'limited';
    }).catch(() => {});
    if (configured) {
      renderThemePicks();
      $('#glassBox').checked = !!glassNow();
      $('#coversBox').checked = coversOn();
      rvSettingsRows();
      zotSettings();
      renderProxies();
      $('#citeFind').value = '';
      citeSettings();
      citeLabels();
      $('#setup').querySelectorAll('[data-sync]').forEach(b => { b.checked = SYNC[b.dataset.sync] !== false; });
      $('#curBib').textContent = st.bibName || '';
      // (Not known, in a library built before this was: offered.)
      $('#smallRow').hidden = !(st.smallBib || !DATA || DATA.bm == null || DATA.bm > 100000);
      $('#smallBox').checked = !!st.smallBib;
      $('#smallHint').textContent = smallSays(st.smallBib);
      $('#curPapers').textContent = st.papersName || '';
    }
    setupMsg(st && st.problem, 'error');
    // (Always opening at its first tab.)
    if (configured) setSettingsTab('library');
    $('#setup').scrollTop = 0;
    if (!configured) $('#bibLink').focus();
  };
  // (Every setting takes effect as it's changed. Esc closes; Done, which
  // reads the links first if a new .bib or folder was given, is submit.)
  const closeSettings = () => {
    if ($('#setSave').disabled) return;
    proxiesTidy();
    $('#setup').hidden = true;
  };
  // (Glass: as soon as it's switched, and on your other devices too.)
  $('#glassBox').addEventListener('change', ev => {
    store.set('glass', ev.target.checked);
    applyGlass(ev.target.checked);
    sendPrefs({ glass: ev.target.checked });
  });
  // Linden in Word: its installer, on a Mac (not an iPad or iPhone).
  $('#wordSec').hidden = !/Mac/.test(navigator.platform) || navigator.maxTouchPoints > 1;
  document.querySelectorAll('[data-word-copy]').forEach(b => b.addEventListener('click', () => copy(b.previousElementSibling.textContent, 'Copied: paste it in Go to Folder')));
  $('#coversBox').addEventListener('change', ev => { store.set('coversOn', ev.target.checked); sweepCovers(); renderDetail(); });
  $('#setup').querySelectorAll('[data-sync]').forEach(b => b.addEventListener('change', () => {
    SYNC[b.dataset.sync] = b.checked;
    store.set('sync', SYNC);
  }));
  // Full access from now on: signed in again (a tap), then everything in
  // Drive is in reach.
  $('#addPapersBtn').addEventListener('click', () => { closeSettings(); addPapers(); });
  $('#accessFull').addEventListener('click', async () => {
    try { await callServer('setAccess', 'full'); location.reload(); }
    catch (e) { toast(errText(e), 4000, null, false, 'problem'); }
  });
  // Limited access: the LibLande folder used before (with full access),
  // with your settings, reading list and preferences, given in Google's
  // picker and used from now on; then Linden starts again with it.
  $('#adoptFirst').addEventListener('click', ev => { if (ev.target.closest('[data-adopt-first]')) $('#adoptBtn').click(); });
  $('#adoptBtn').addEventListener('click', async () => {
    const b = $('#adoptBtn');
    b.disabled = true;
    setupMsg(null);
    try {
      const r = await callServer('adoptDataFolder');
      if (!r.adopted) return;
      setupMsg('Using your earlier folder\u2026', 'status');
      await cache.clear();
      location.reload();
    } catch (err) {
      setupMsg('Couldn\u2019t use that folder: ' + errText(err), 'error');
    } finally { b.disabled = false; }
  });
  // Settings > Libraries: one form open at a time, below the two buttons
  // (which: 'add', 'new' or null).
  function libForm(which) {
    whereShow();
    $('#addLibRow').hidden = which !== 'add';
    $('#newLibRow').hidden = which !== 'new';
    $('#addLibBtn').setAttribute('aria-expanded', String(which === 'add'));
    $('#newLibBtn').setAttribute('aria-expanded', String(which === 'new'));
    if (which === 'add') setWay('bib');
    if (which === 'new') $('#newLibName').focus();
  }
  $('#addLibBtn').addEventListener('click', () => libForm($('#addLibRow').hidden ? 'add' : null));
  $('#linkGo').addEventListener('click', () => saveSettingsPage());
  // Sign out of this device: asked first, in a dialog (Cancel has the
  // focus). Not while marks on a paper are still to reach Drive. Then the
  // sign-in, this device's settings, the saved library and the papers kept
  // for offline are all forgotten here, and Linden starts again.
  $('#signOutBtn').addEventListener('click', () => { $('#signOutAsk').showModal(); $('#signOutNo').focus(); });
  $('#signOutNo').addEventListener('click', () => $('#signOutAsk').close());
  $('#signOutYes').addEventListener('click', async () => {
    const b = $('#signOutBtn');
    $('#signOutAsk').close();
    b.disabled = true;
    try {
      const kept = ((await JOURNAL.run('readonly', st => st.getAllKeys()).catch(() => [])) || []).filter(id => typeof id === 'string' && !id.startsWith('open:'));
      if (V.dirty || V.bmDirty || V.saving || kept.length) {
        throw new Error('Marks on ' + (kept.length > 1 ? kept.length + ' papers' : 'a paper') + ' haven\u2019t reached ' + STORE_NAME() + ' yet. Open Linden online and let them save, then sign out.');
      }
      if (PDFUP.jobs.length) throw new Error('A PDF hasn\u2019t reached ' + STORE_NAME() + ' yet. Let it finish (or see to it in the list the cloud opens), then sign out.');
      setupMsg('Signing out\u2026', 'status');
      await callServer('signOut');
      try { Object.keys(localStorage).filter(k => k.indexOf('landelib.') === 0).forEach(k => localStorage.removeItem(k)); } catch (e) { /* private mode */ }
      await cache.clear();
      await Promise.all(['liblande-papers', 'liblande-libs-2'].map(n => caches.delete(n).catch(() => false)));
      await Promise.all(['landelib', 'landelib-marks', 'linden-pdfs'].map(n => new Promise(done => {
        try { const r = indexedDB.deleteDatabase(n); r.onsuccess = r.onerror = r.onblocked = () => done(); } catch (e) { done(); }
      })));
      location.reload();
    } catch (err) {
      setupMsg(errText(err), 'error');
      b.disabled = false;
    }
  });
  $('#setClose').addEventListener('click', closeSettings);
  // A library taken off the list: x, then x again to be sure (its folder
  // and files stay in Google Drive).
  $('#libOthers').addEventListener('click', async ev => {
    const x = ev.target.closest('[data-lib-forget]');
    if (!x) return;
    ev.stopPropagation();
    if (!x.classList.contains('sure')) {
      $('#libOthers').querySelectorAll('.sure').forEach(b => b.classList.remove('sure'));
      x.classList.add('sure');
      setupMsg('Click \u00d7 again to take ' + x.dataset.name + ' off the list. Its folder and files stay in your ' + STORE_NAME() + '.', 'status');
      return;
    }
    x.disabled = true;
    try {
      status = await callServer('forgetLibrary', x.dataset.libForget);
      delete LIB_COUNTS[x.dataset.libForget];
      store.set('libCounts', LIB_COUNTS);
      setLibraries(status);
      renderLibOthers(status);
      setupMsg(x.dataset.name + ' is off the list. To add it again, use a different .bib file and paste the link to its .bib.', 'status');
    } catch (err) { setupMsg(errText(err), 'error'); x.disabled = false; }
  }, true);
  // Another library: a new, empty one, or one used before. Linden builds
  // it, as for new links, and opens it.
  // (From the sidebar, quiet: what's happening in a message at the foot.)
  let switching = false;
  // (The button last pressed in the setup, as Safari doesn't focus one it clicks.)
  const PRESSED = { el: null, at: 0 };
  $('#setup').addEventListener('pointerdown', ev => { const b = ev.target.closest && ev.target.closest('.btn'); if (b) { PRESSED.el = b; PRESSED.at = Date.now(); } }, true);
  const otherLibrary = async (call, args, what, quiet, target, note) => {
    if (switching) return;
    switching = true;
    // (A first setup: the tour offered once it's open, as for a .bib.)
    const first = !$('#setup').hidden && !$('#setup').classList.contains('head-mode');
    // (The button pressed shows it's at work: the one just pressed, or the
    // one beside the box Return was pressed in. Not from the sidebar.)
    const typedIn = document.activeElement && { newLibName: '#newLibGo', zotName: '#zotGo', matchName: '#matchGo' }[document.activeElement.id];
    const go = quiet ? null : (PRESSED.el && Date.now() - PRESSED.at < 2000 && PRESSED.el.isConnected ? PRESSED.el : typedIn ? $(typedIn) : null);
    if (go) go.classList.add('busy');
    const say = (m, kind) => (quiet ? (m ? toast(m, kind === 'error' ? 7000 : 0) : null) : setupMsg(m, kind));
    const btns = ['#setSave', '#setClose', '#setupGo', '#newLibGo', '#zotGo', '#zotPick', '#zotBibPick', '#matchGo', '#matchBib', '#matchDir', '#matchSome'].map(s => $(s)).concat([...$('#libOthers').querySelectorAll('button'), ...$('#setupWays').querySelectorAll('button')]);
    btns.forEach(b => { if (b) b.disabled = true; });
    const msg = what + (call === 'createLibrary' ? '' : ' Linden builds it, which can take a minute or two for a large library.');
    say(msg, 'status');
    foldLibSub(target);
    try {
      status = await callServer(call, ...args);
      await waitForBuild(secs => say(msg + ' (' + secs + ' s)', 'status'));
      say('Downloading the library\u2026', 'status');
      const lib = await download();
      await show(lib, ENTRIES.length > 0);
      cache.put(lib);
      if (status.reading) setReading(status.reading);
      setLibraries(status);
      if (!quiet) setupMsg('', 'status');
      // (A theme only tried out goes back, as with Cancel.)
      $('#setup').hidden = true;
      $('#settingsBtn').hidden = false; $('#addBtn').hidden = false;
      $('#newLibRow').hidden = true; $('#newLibName').value = '';
      $('#zotRow').hidden = true; zotReset();
      const more = note ? note(status) : '';
      if (first) { if (!(await offerAddPapers(true))) toast('Library ready' + (ENTRIES.length ? ': ' + ENTRIES.length.toLocaleString() + ' publication' + (ENTRIES.length === 1 ? '' : 's') : ''), 15000, [{ label: 'Take the tour', run: startTour }, { label: 'Features', run: openFeatures }]); return; }
      toast('Now using ' + (status.bibName || 'the library').replace(/\.bib$/i, '') + ': ' + ENTRIES.length.toLocaleString() + ' publication' + (ENTRIES.length === 1 ? '' : 's') + more, more ? 8000 : 3500);
    } catch (err) {
      say((quiet ? 'Couldn\u2019t switch: ' : '') + errText(err), 'error');
    } finally {
      btns.forEach(b => { if (b) b.disabled = false; });
      if (go) go.classList.remove('busy');
      switching = false;
      endLibSwitch();
    }
  };
  switchLibraryTo = l => otherLibrary('switchLibrary', [l.bibId, l.papersId || ''], 'Switching to ' + libName(l) + '.', true, l);
  // (+ beside Libraries: Settings, at the new library's name.)
  openNewLibrary = async () => {
    $('#settingsBtn').click();
    for (let i = 0; i < 150 && ($('#setup').hidden || $('#setupEdit').hidden); i++) await new Promise(r => setTimeout(r, 100));
    if ($('#setup').hidden) return;
    setSettingsTab('library');
    libForm('new');
    $('#newLibRow').scrollIntoView({ block: 'center' });
    $('#newLibName').focus();
  };
  $('#newLibBtn').addEventListener('click', () => libForm($('#newLibRow').hidden ? 'new' : null));
  const createLib = () => {
    const name = $('#newLibName').value.trim();
    if (!name) { setupMsg('Give the new library a name.', 'error'); $('#newLibName').focus(); return; }
    otherLibrary('createLibrary', [name, NEWLIB.parent], 'Making \u201c' + name + '\u201d in ' + whereText() + '.');
  };
  $('#newLibGo').addEventListener('click', createLib);
  // Where a new library goes (a new empty one, or one from Zotero): the top
  // of My Drive or Dropbox, or a folder chosen with Change.
  $('#setLibs').addEventListener('click', async ev => {
    const top = ev.target.closest('[data-lib-where-top]');
    if (top) { NEWLIB.parent = ''; NEWLIB.name = ''; whereShow(); return; }
    const b = ev.target.closest('[data-lib-where]');
    if (!b || b.disabled) return;
    b.disabled = true;
    setupMsg('', 'error');
    try {
      const res = await callServer('pickFiles', { what: 'folder', parent: NEWLIB.parent || undefined, title: 'Choose where the new library goes' });
      const d = res.docs[0];
      if (d) { NEWLIB.parent = d.id; NEWLIB.name = d.name; whereShow(); }
      else if (res.missing.length) setupMsg('Google hasn\u2019t given Linden \u201c' + res.missing[0].name + '\u201d yet. Choose it again in a moment.', 'error');
    } catch (err) {
      setupMsg(errText(err), 'error');
    } finally { b.disabled = false; }
  });
  $('#newLibName').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); createLib(); } });
  $('#libOthers').addEventListener('click', ev => {
    const b = ev.target.closest('[data-lib]');
    if (b) otherLibrary('switchLibrary', [b.dataset.lib, b.dataset.papers], 'Switching to ' + b.querySelector('b').textContent + '.', false, LIBS.list.find(l => l.bibId === b.dataset.lib));
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('#setup').hidden && !$('#setHead').hidden && !$('#signOutAsk').open && !$('#keepAsk').open) { ev.preventDefault(); closeSettings(); } });
  // With a saved copy, Settings shows before Google Drive has answered: wait
  // for the answer (or ask again, if it failed) rather than show the
  // first-time setup.
  $('#settingsBtn').addEventListener('click', async () => {
    closeDrawer();
    if (!status) {
      toast('Opening Settings\u2026', 0);
      try {
        status = await (statusReq || (statusReq = callServer('getStatus')));
        toast('', 1);
      } catch (err) {
        statusReq = null;
        toast('Couldn\u2019t open Settings: ' + errText(err), 5000);
        return;
      }
    }
    showSetup(status, true);
  });
  // Save in Settings: the switch and the tick box, then any new links.
  const saveSettingsPage = async () => {
    const save = $('#setSave'), close = $('#setClose');
    const bibLink = $('#bibLink').value.trim(), papersLink = $('#papersLink').value.trim();
    if (!$('#linkFields').hidden && !bibLink && papersLink) { setupMsg(limitedPicks() ? 'Choose your .bib file too (even if it\u2019s the same one).' : 'Paste the link to your .bib file too (even if it\u2019s the same one).', 'error'); return; }
    save.disabled = close.disabled = true;
    setupMsg('', 'error');
    const notes = [];
    try {
      if (bibLink) {
        setupMsg('Reading your .bib and finding your papers\u2026', 'status');
        status = await callServer('saveSettings', bibLink, papersLink);
        await waitForBuild(secs => setupMsg('Reading your .bib and finding your papers\u2026 ' + secs + ' s', 'status'));
        setupMsg('Downloading your library\u2026', 'status');
        const lib = await download();
        await show(lib, ENTRIES.length > 0);
        cache.put(lib);
        notes.push('library ready: ' + ENTRIES.length.toLocaleString() + ' publications');
      }
      const look = document.documentElement.getAttribute('data-style') || 'liblande';
      if (look !== store.get('style', 'liblande')) {
        store.set('style', look);
        sendPrefs({ style: look });
      }
      setupMsg('', 'status');
      proxiesTidy();
      $('#setup').hidden = true;
      if (notes.length) toast('Settings saved', 2000);
    } catch (err) {
      setupMsg(errText(err), 'error');
    } finally {
      save.disabled = close.disabled = false;
    }
  };
  $('#setupForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!$('#setHead').hidden) { saveSettingsPage(); return; }
    const go = $('#setupGo'), cancel = { disabled: false };
    if (go.disabled) return;
    const bibLink = $('#bibLink').value.trim(), papersLink = $('#papersLink').value.trim();
    if (!bibLink) { setupMsg(limitedPicks() ? 'Choose your .bib file first.' : 'Paste the link to your .bib file first.', 'error'); return; }
    if (limitedPicks() && ACCESS === 'limited' && !papersLink) { setupMsg('Choose your papers folder too.', 'error'); return; }
    go.disabled = cancel.disabled = true;
    go.classList.add('busy');
    $('#setupWays').querySelectorAll('button').forEach(b => { b.disabled = true; });
    setupMsg('Reading your .bib and finding your papers\u2026', 'status');
    try {
      status = await callServer('saveSettings', bibLink, papersLink);
      await waitForBuild(secs => setupMsg('Reading your .bib and finding your papers\u2026 ' + secs + ' s', 'status'));
      setupMsg('Downloading your library\u2026', 'status');
      const lib = await download();
      await show(lib, ENTRIES.length > 0);
      cache.put(lib);
      $('#setup').hidden = true;
      $('#settingsBtn').hidden = false; $('#addBtn').hidden = false;
      $('#bibLink').value = $('#papersLink').value = '';
      // (New here: the tour and Features offered, once; with limited
      // access, first the PDFs still to add.)
      if (await offerAddPapers(true)) return;
      toast('Library ready: ' + ENTRIES.length.toLocaleString() + ' publications', 15000, [{ label: 'Take the tour', run: startTour }, { label: 'Features', run: openFeatures }]);
    } catch (err) {
      setupMsg(errText(err), 'error');
    } finally {
      go.classList.remove('busy');
      $('#setupWays').querySelectorAll('button').forEach(b => { b.disabled = false; });
      go.disabled = cancel.disabled = false;
    }
  });
}
// For the test suite (_test/suite.html) only: a few of the reader's
// insides, when the test page asks for them.
if (window.LIBLANDE_TEST) window.LL = { AP, pageFigures, findFigures, regionText, REGION, addPages, apNames, printedPage, NEWS, openNews, newsSoon, DWELL, PROGRESS, closeReader, leftAlone, updateNow, textInQuads, textItems, snapEnds, tidySpaces, markWords, markLetters, quoteLetters, pageEdges, pagesOver, textSkip, hlAcross, TOUCH_UI, PA, pmOpen, commentText, notesOf, rnBottom, srchJoin, rvAddSheet, rvAddSetFile, addMark, showBar, inkTurn, turnOf, inkFrameShow, inkTurnKnob, prsRead, prOpts, exMake, closeSheet, CM, cmDraw, cmAll, cmFit, openComment, ibShow, absFind, absTidy, ABSF, addToGroup, groupLinkTake, groupFromLink, PRESS, prsRead, prsBake, prsProfile, SIDE_ORDER, RW, RW_CITED, rwCited, rwYours, rwCheck, rwLevel, ZUI, zotSettings, zotAuto, zotOpen, zotReview, zotDiff, ZOT_AUTO, CI, ciField, ciPut, ciSelInfo, ciCiteAt, ciChip, ciSelCard, ciCiteCard, findTyped, RV, RV_PRE, rvOpen, rvDone, rvRefUpload, rvRefSummary, rvMarkAuthor, closePdf, realLines, getPdfBytes, rpAnnotated, frontPagesPdf, rvShowSide, SIDE, rvJoin, rpBody, rpChunks, listLabel, rvByKey, RP, rpDoc, rpFlush, rpShown, rpSnap, rpSnapFound, rpRefs, rpPdfBytes, rpBlocks, rpPointFor, rpShowPoint, rpGoMark, rpMarkEl, markWords, reviewsOn, showReviews, hideReviews, rvAddFile, rvSend, rvLoad, rvMerge, rvRender, rvSetKind, NOTES, mdToHtml, htmlToMd, inkFigs, inkNote, notesPlain, notesSave, notesMarks, openNotesPop, setDetailView, nvInsertMark, nvMarksHTML, rnAddPassage, commentToNotes, apaCitation, renderDetail, state, CITE, citeRef, citeInText, citeInTextMany, citeList, citeChoose, citeLoad, citeShort, msFixes, quoteWith, addFromLink, addLinkTake, openFromLink, openLinkTake, pdfMetaQuery, webAddBookmark, webAddDescription, aiPrompt, aiCopyFor, aiCopyOpen, relateByDrag, apaCitation, origYear, chPdfPage, chPdfFile, CHP, lcFind, openLinkChapters, lcOffer, SIDE_FOLD, CHAPTERS: () => CHAPTERS, CHAPTER_ROWS: () => CHAPTER_ROWS, CHAPTER_OF: () => CHAPTER_OF, findChapters, toggleBook, OPEN_BOOKS, openAddChapter, fromPhoto, photoQuery, photoAsks, photoFind, photoDoi, photoLines, PHOTO, openQr, qrLink, LEN, countPdfPages, setSort, setCols, pageCount, setGroup, REACH, reachCheck, isOffline, apaCitation, apaInText, loadPdfLib, entries: () => ENTRIES, KWS, kwsSuggest, kwsKey, kwsWithOA, ktFind, ktSpelling, openKwTidy, TS, tsSearch, tsMerge, tsIsQuery, tsClose, PROGRESS, SOFT, RN, rnAddQuote, showQuote, toggleReaderNotes, progressMerge, progressReset, PROXIES, proxyPrefix, proxyLink, findPdf, renderProxies, TOUR, startTour, endTour, openFeatures, FEATURES, toggleBookmark, OLE, oleMake, headingOutline, pageRows, writeOutline, SPLIT, foldOf, splitStart, splitApply, printedContents, nvQuote, showPeek, pushBack, tocClean, tocReadings, tocPick, checkPdf, uploadMarked, netError, REBUILD, rebuildNow, afterWrite, POS, shutReader, AWAY_SINCE, progressBoth, pullPrefs, saveProgress, pageLines, OCR, makeSearchable, ocrLayer, textlessPages, openMsCheck, openExport, runMsCheck, LIBS, renderGroups, SMART, NP, npCheck, npClearOld, openNewPapers, openFollow, sweepCovers, COVERS, V, BM, JOURNAL, LOCAL, AUTO, saveMarkup, setTool, setReading, renderRLBar, netBadge, placeToast, POS, MARK, PDFJS, pdfJsFix, pdfViewerFix, findEndPage, refHeading, combineMarks, makeZip, MARK_ERASER: () => MARK.eraserSize,
  lib: () => ({ ENTRIES, BYKEY, DATA, VERSION_OF, VERSIONS, NESTED, state, TABS, groupName, RECENT }), init, refresh, openEdit, isForthcoming, forthChanges, parseBibtexEntry,
  oldLineMarks, convertOldLines, fetchAhead, PTABS, renderPaperTabs, openPdf, loadPdfJs, addStreamIteration, msCheck, showMsReport, msCites, msRef, msDocx, MS, msVisible,
  refLike, ccEntryFor, REF, REL, RELP, relCites, relPassage, markRange, MX, mxSnip, mxStatus, SRCH, srchRun, showSideTab, toggleSide, openPapersMenu, CC, ccTargetAt, ccTapAt, ccClose, ccCiteAt, ccLines, ccNoteAt, ccNotes, ccShortOnly, pencilRecent, PEEK, INBOX, ibAdd, openAddMenu, ibByKey, ibEntries, ibRemove, ibAdded, ibHas, ibPassed, rlWhich, ibLoad, ibToLibrary, ibPut, IB_PRE, closeReader, openPaper, uploadPdf, openWaiting, get sheet() { return sheet; }, TRASH, trAskPub, trRestore, trByKey, trLoad, trSet, trEntries, ccSpanAt, srchMarks, srchSnip };
