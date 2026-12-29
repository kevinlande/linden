// Linden: the Inbox: works you're considering, kept apart from your library until you add them (or let them go).
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/inbox.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ the Inbox */
// Works you came across (cited in a paper you're reading, say) and want to
// look at before deciding to keep them: their details, where you found
// them, and their PDF if you get one, kept in LibLande/inbox.json and
// LibLande/Inbox/Papers in Drive, never in the .bib. Add to library puts
// one in (with its PDF); Remove lets it go, and Linden remembers you
// passed on it. Shown in the library in the Reading list's tab (its arrow
// switches between the two), and in the reader's new tab.
// An item: { id, at (last changed), added, title, people ["Family, Given"],
// year, venue, doi, type, abs, url, from {k, title, page} or {src},
// pdf {id, n} }; one let go: { id, at, gone: 1, passed: 1 (or added: 1),
// title, doi }. Each device keeps its copy, and changes go to Drive item
// by item, the latest change to each kept, so two devices can both add.
const INBOX = { items: store.get('inbox', {}), pending: store.get('inboxPending', {}), busy: null, timer: 0, loadedAt: 0, cache: new Map() };
const IB_PRE = 'ib:';
// Faint once untouched this long.
const IB_STALE = 45 * 86400000;
const ibLive = () => Object.values(INBOX.items).filter(x => !x.gone);
const ibDoi = d => String(d || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '');
// (An item's id: its DOI, or else its title and first author.)
function ibIdOf(c) {
  const d = ibDoi(c.doi);
  if (d) return 'doi:' + d;
  return 't:' + plainTitle(c.title).slice(0, 80) + '|' + norm(tsFamily((c.people || [])[0]));
}
// One in the Inbox (or let go) for a candidate, by DOI or title.
function ibFind(c) {
  if (!c) return null;
  const byId = INBOX.items[ibIdOf(c)];
  if (byId) return byId;
  const t = plainTitle(c.title), d = ibDoi(c.doi);
  return Object.values(INBOX.items).find(x => (d && ibDoi(x.doi) === d) || (t && plainTitle(x.title) === t && (!c.year || !x.year || String(c.year) === String(x.year)))) || null;
}
const ibHas = c => { const x = ibFind(c); return x && !x.gone ? x : null; };
const ibPassed = c => { const x = ibFind(c); return x && x.gone && x.passed ? x : null; };
function ibStore() { store.set('inbox', INBOX.items); store.set('inboxPending', INBOX.pending); }

/* ---- kept in Drive */
// (Changes: kept here at once, sent a moment later; while offline, kept to
// send when back.)
function ibPut(x) {
  x.at = Math.max(Date.now(), (INBOX.items[x.id] && INBOX.items[x.id].at || 0) + 1);
  INBOX.items[x.id] = x;
  INBOX.pending[x.id] = x;
  INBOX.cache.delete(x.id);
  ibStore();
  ibSendSoon();
  ibChanged();
}
function ibSendSoon() { clearTimeout(INBOX.timer); INBOX.timer = setTimeout(ibSend, 600); }
async function ibSend() {
  if (!gs || INBOX.busy || isOffline()) return;
  const items = INBOX.pending;
  if (!Object.keys(items).length) return;
  INBOX.pending = {};
  ibStore();
  INBOX.busy = callServer('putInbox', { items }).then(r => { if (ibMerge(r)) ibChanged(); }, () => {
    // (Not sent: kept, unless changed again meanwhile.)
    Object.entries(items).forEach(([id, x]) => { if (!INBOX.pending[id] || INBOX.pending[id].at < x.at) INBOX.pending[id] = x; });
    ibStore();
  }).finally(() => { INBOX.busy = null; });
  await INBOX.busy;
}
window.addEventListener('online', ibSendSoon);
window.addEventListener('liblande-reach', ev => { if (ev.detail && ev.detail.ok) ibSendSoon(); });
// What Drive has, merged in: each item kept at its latest change.
function ibMerge(r) {
  let changed = false;
  Object.entries((r && r.items) || {}).forEach(([id, x]) => {
    const mine = INBOX.items[id];
    if (!x || (mine && (mine.at || 0) >= (x.at || 0))) return;
    INBOX.items[id] = x;
    INBOX.cache.delete(id);
    changed = true;
  });
  if (changed) ibStore();
  return changed;
}
// Read from Drive on opening (and again after a while away): then what's
// waiting here is sent.
function ibLoad(force) {
  if (!gs || (!force && Date.now() - INBOX.loadedAt < 60 * 1000)) return Promise.resolve();
  INBOX.loadedAt = Date.now();
  return Promise.resolve().then(() => callServer('getInbox', force ? '' : INBOX.stamp)).then(r => { if (ibMerge(r)) ibChanged(); INBOX.stamp = (r && r.stamp) || ''; }, () => {}).then(ibSendSoon);
}
// (Read again when back in front, from another app or window, and every
// two minutes while in front: a Mac's window can stay in front all day
// while you add to the Inbox on the iPad. Reviews the same.)
function ibAgain() {
  if (document.hidden || !ENTRIES.length) return;
  ibLoad();
  rvLoad();
}
document.addEventListener('visibilitychange', ibAgain);
window.addEventListener('focus', ibAgain);
// (Left alone (see leftAlone): every ten minutes, and at once when it's
// used again. Each look costs battery.)
window.addEventListener('liblande-used-again', ibAgain);
setInterval(() => { if (!leftAlone() || Date.now() - INBOX.loadedAt > 9.5 * 60 * 1000) ibAgain(); }, 2 * 60 * 1000);
// Shown again wherever it shows: the tab's count, the list, the reader's
// start page and bar.
function ibChanged() {
  if (!ENTRIES.length) return;
  if (state.group === 'inbox') refresh(false); else renderTabs();
  if (!$('#viewer').hidden && $('#viewer').classList.contains('start')) renderStart();
  ibBar();
}

/* ---- as rows in the library */
// Each item as a publication-like entry (not in the library: its key
// starts ib:), for the list's rows and columns, searching and sorting.
function ibEntry(x) {
  const was = INBOX.cache.get(x.id);
  if (was && was.inbox === x) return was;
  const people = (x.people || []).map(p => { const [fam, giv] = String(p).split(','); return [String(fam || '').trim(), String(giv || '').trim()]; }).filter(p => p[0]);
  const t = TYPE_NAMES[x.type] ? x.type : x.type === 'chapter' ? 'incollection' : 'article';
  const venueField = t === 'book' ? 'publisher' : /^(incollection|inbook|inproceedings|conference)$/.test(t) ? 'booktitle' : t === 'article' ? 'journal' : 'howpublished';
  // (As shown in a publication's details: 91--101 as 91\u2013101, and so on.)
  const more = {};
  if (x.f && typeof x.f === 'object') Object.keys(x.f).forEach(n => { more[n] = shownValue(String(x.f[n])); });
  const e = {
    k: IB_PRE + x.id, t, inbox: x, a: people, e: more.editor ? parseNamesLite(more.editor) : [], u: x.url ? [x.url] : [],
    f: Object.assign({}, more, { title: x.title || '', year: x.year ? String(x.year) : '', doi: x.doi || '', abstract: x.abs || '',
      'date-added': new Date(x.added || x.at || Date.now()).toISOString().replace('T', ' ').slice(0, 19) }, x.venue || !more[venueField] ? { [venueField]: x.venue || '' } : {}),
    files: x.pdf && x.pdf.id ? [{ id: x.pdf.id, n: x.pdf.n || 'PDF', p: DRIVE_DIR.name + '/Inbox/Papers/' + (x.pdf.n || 'PDF') }] : null,
  };
  prep(e);
  INBOX.cache.set(x.id, e);
  return e;
}
const ibEntries = () => ibLive().sort((a, b) => (b.added || 0) - (a.added || 0)).map(ibEntry);
const ibByKey = k => { if (!String(k || '').startsWith(IB_PRE)) return null; const x = INBOX.items[k.slice(IB_PRE.length)]; return x && !x.gone ? ibEntry(x) : null; };
const ibStale = x => Date.now() - Math.max(x.added || 0, x.touched || 0) > IB_STALE;

/* ---- adding */
// A work into the Inbox, from a citation's card, Related or Cited here:
// its details (and where it was found: the paper open in the reader, at
// the page you're on).
// (The citation's other parts, when they're known: volume, issue,
// pages, month, publisher and the like, for its page's citation line.)
const IB_FIELDS = ['volume', 'number', 'pages', 'month', 'publisher', 'address', 'booktitle', 'editor', 'edition', 'series', 'school', 'institution', 'howpublished', 'note'];
function ibFields(fields) {
  const out = {};
  if (fields) IB_FIELDS.forEach(n => { if (fields[n] && typeof fields[n] === 'string') out[n] = fields[n].replace(/[{}]/g, '').slice(0, 300); });
  return Object.keys(out).length ? out : null;
}
function ibAdd(c, from) {
  if (!gs || !c || !c.title) return null;
  const have = ibHas(c);
  if (have) { toast('Already in your Inbox', 2200, { label: 'Show', run: () => ibShow(have.id) }); return have; }
  const x = ibItem(c, from);
  ibPut(x);
  toast('Added to your Inbox', 2600, { label: 'Show', run: () => ibShow(x.id) });
  return x;
}
// (The item for a candidate. bib: its .bib fields and type, when they're
// known already, as from Zotero, to fill in Add with if it has no DOI.)
function ibItem(c, from) {
  const id = ibIdOf(c), was = INBOX.items[id];
  const x = {
    id, added: Date.now(), title: String(c.title).replace(/[{}]/g, ''), people: (c.people || []).slice(0, 30), year: c.year ? String(c.year) : '',
    venue: c.venue || '', doi: ibDoi(c.doi), type: c.type || '', abs: c.absText || c.abs || '', url: c.url || '',
    from: from || ibFrom(),
  };
  const more = ibFields(c.fields);
  if (more) x.f = more;
  if (c.bib) x.bib = c.bib;
  if (was && was.pdf) x.pdf = was.pdf;
  return x;
}
// Where it was found: the paper open in the reader, and the page.
function ibFrom() {
  if ($('#viewer').hidden || !V.entry || !V.doc) return null;
  const e = V.entry, label = V.pageLabels && V.pageLabels[V.viewer.currentPageNumber - 1];
  return { k: e.k, title: [e.authorsShort || '', e.f && e.f.year || ''].filter(Boolean).join(' '), page: String(label || V.viewer.currentPageNumber) };
}
const ibFromText = x => !x.from ? '' : x.from.src ? x.from.src : (x.from.title || 'a paper') + (x.from.page ? ', p. ' + x.from.page : '');

/* ---- the switch: Reading list or Inbox */
const rlWhich = () => (store.get('rlWhich', 'toread') === 'inbox' ? 'inbox' : 'toread');
// (The blank tab's third column: the reading list, the Inbox, or Reviews.)
const vsWhich = () => (reviewsOn() && store.get('vsReviews', false) ? 'reviews' : rlWhich());
function rlSwitchMenu(btn, onPick) {
  const was = $('#tabsMenu');
  closeTabsMenu();
  if (was && was.dataset.side === 'rlswitch') return;
  const m = document.createElement('div');
  m.className = 'menu-list pdf-menu link-menu recent-menu rl-switch';
  m.id = 'tabsMenu';
  m.dataset.side = 'rlswitch';
  m.setAttribute('role', 'menu');
  const n = id => (id === 'reviews' ? rvHeads().filter(x => !x.done) : groupItems(id) || []).length.toLocaleString();
  const cur = vsWhich();
  const item = (id, icon, name, sub) => `<button type="button" role="menuitemradio" aria-checked="${cur === id}" data-rlw="${id}">${icon}` +
    `<span class="op-text"><span class="rc-title">${name}</span><span class="rc-sub">${sub}</span></span><span class="lm-ct">${n(id)}</span></button>`;
  m.innerHTML = item('toread', ICON.bookmark, 'Reading list', 'In your library, to read') + item('inbox', ICON.inbox, 'Inbox', 'Not in your library yet, to decide on') +
    (reviewsOn() ? item('reviews', RV_ICON, 'Reviews', 'Drafts you\u2019re reviewing, latest added') : '');
  m.querySelectorAll('[aria-checked="true"] .lm-ct').forEach(c => c.insertAdjacentHTML('beforebegin', '<span class="rlw-tick" aria-hidden="true">\u2713</span>'));
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left)) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  // (Opened by resting the pointer on the tab: kept while the pointer's on it.)
  m.addEventListener('pointerenter', () => clearTimeout(RLH.hide));
  m.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse' && RLH.hov) RLH.hide = setTimeout(rlMenuClose, 250); });
  m.addEventListener('click', ev => {
    const b = ev.target.closest('[data-rlw]');
    if (!b) return;
    closeTabsMenu();
    // (Reviews is only the blank tab's: the reading list's own choice kept.)
    store.set('vsReviews', b.dataset.rlw === 'reviews');
    if (b.dataset.rlw !== 'reviews') store.set('rlWhich', b.dataset.rlw);
    onPick(b.dataset.rlw);
  });
}

// Resting the pointer on the tab (as on the Reader button) brings the
// menu down; leaving it, and the menu, puts it away.
const RLH = { t: 0, hide: 0, hov: false, on: false };
const rlMenuOpen = () => { const m = $('#tabsMenu'); return !!(m && (m.dataset.side === 'rlswitch' || m.dataset.side === 'home')); };
// The first tab's menu: the library (by its name), then the reading list
// and the Inbox, each with its count, the one shown ticked; one chosen
// opens in the tab.
function homeMenu(btn) {
  const was = $('#tabsMenu');
  closeTabsMenu();
  if (was && was.dataset.side === 'home') return;
  const m = document.createElement('div');
  m.className = 'menu-list pdf-menu link-menu recent-menu rl-switch home-menu';
  m.id = 'tabsMenu';
  m.dataset.side = 'home';
  m.setAttribute('role', 'menu');
  m.setAttribute('aria-label', 'Your library, reading list or Inbox');
  const cur = btn.dataset.tab;
  const item = (id, sub) => `<button type="button" role="menuitemradio" aria-checked="${cur === id}" data-home="${id}">${listIcon(id)}` +
    `<span class="op-text"><span class="rc-title">${esc(homeName(id))}</span><span class="rc-sub">${sub}</span></span><span class="lm-ct">${(groupItems(id) || []).length.toLocaleString()}</span></button>`;
  m.innerHTML = item('all', 'Your whole library') + (gs ? '<div class="menu-sep"></div>' + item('toread', 'In your library, to read') + item('inbox', 'Not in your library yet, to decide on') : '') +
    (RECENT.seen.length || cur === 'recent' ? item('recent', 'The publications you looked at lately') : '');
  m.querySelectorAll('[aria-checked="true"] .lm-ct').forEach(c => c.insertAdjacentHTML('beforebegin', '<span class="rlw-tick" aria-hidden="true">\u2713</span>'));
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left)) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  m.addEventListener('pointerenter', () => clearTimeout(RLH.hide));
  m.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse' && RLH.hov) RLH.hide = setTimeout(rlMenuClose, 250); });
  m.addEventListener('click', ev => {
    const b = ev.target.closest('[data-home]');
    if (!b) return;
    closeTabsMenu();
    if (b.dataset.home === 'toread' || b.dataset.home === 'inbox') store.set('rlWhich', b.dataset.home);
    if (b.dataset.home === state.group) { listEl.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    // (Recently viewed: Back goes to the list you were on.)
    if (b.dataset.home === 'recent') RECENT.back = state.group;
    setGroup(b.dataset.home);
  });
}
function rlMenuClose() { RLH.hov = false; if (rlMenuOpen()) closeTabsMenu(); }
const homeTab = () => (phoneMQ.matches || !$('#tabs .tab.pinned [data-home-dd]') ? null : $('#tabs .tab.pinned'));
$('#tabs').addEventListener('pointerover', ev => {
  if (ev.pointerType !== 'mouse') return;
  const tab = ev.target.closest('.tab.pinned');
  if (tab && !homeTab()) return;
  if (!tab || (ev.relatedTarget && tab.contains(ev.relatedTarget))) return;
  RLH.on = true;
  clearTimeout(RLH.hide);
  if (rlMenuOpen()) return;
  clearTimeout(RLH.t);
  RLH.t = setTimeout(() => {
    const now = homeTab();
    if (!now || !RLH.on || rlMenuOpen()) return;
    homeMenu(now);
    RLH.hov = true;
  }, 350);
});
$('#tabs').addEventListener('pointerout', ev => {
  if (ev.pointerType !== 'mouse') return;
  const tab = ev.target.closest('.tab.pinned');
  if (!tab || (ev.relatedTarget && tab.contains(ev.relatedTarget))) return;
  RLH.on = false;
  clearTimeout(RLH.t);
  if (RLH.hov) RLH.hide = setTimeout(rlMenuClose, 250);
});

/* ---- an item's page in the library */
function ibDetailHTML(e) {
  const x = e.inbox, people = e.a.length ? e.a : e.e;
  const venue = venueHTML(e);
  const link = x.doi ? 'https:\/\/doi.org/' + x.doi : safeUrl(x.url) ? x.url : '';
  const from = x.from ? `<div class="ib-from">${IB_NOTE_ICON}<span>Found in ` +
    (x.from.k && BYKEY.get(x.from.k) ? `<button type="button" class="linkish" data-ib="from">${esc(ibFromText(x))}</button>` : esc(ibFromText(x))) +
    ` \u00b7 ${esc(ago(Math.round((x.added || x.at) / 1000)))}</span></div>` : '';
  const pdf = e.files && e.files[0];
  const finds = findPdfItems(e);
  let side = pdf
    ? `<button type="button" class="btn primary" data-ib="read">${ICON.read}<span>Read</span></button><p class="ib-state">PDF in your Inbox</p>`
    : `<details class="menu ib-find"${finds ? '' : ' hidden'}><summary class="btn primary">${FIND_ICON}<span>Find PDF</span>${ICON.chev}</summary><div class="menu-list" role="menu">${finds}</div></details>` +
      `<button type="button" class="btn${finds ? '' : ' primary'}" data-ib="attach">${ICON.plus}<span>Attach a PDF\u2026</span></button><p class="ib-state">Or drop its PDF here.</p>`;
  const adding = INBOX.adding && INBOX.adding.id === x.id;
  side += (adding ? `<button type="button" class="btn busy" disabled aria-live="polite">${esc(INBOX.adding.what)}</button>` : `<button type="button" class="btn" data-ib="add">${ICON.plus}<span>Add to library</span></button>`) +
    `<button type="button" class="btn quiet" data-ib="remove">${ICON.trash}<span>Remove</span></button>`;
  // (Its PDF's first page, as a publication's: a tap reads it.)
  const thumb = pdf && pdf.id ? `<div class="thumbs t-side" aria-label="PDF"><button type="button" class="thumb" data-ib="read" title="Read ${esc(pdf.n)}">${thumbBox(pdf.id)}<span class="thumb-name">${esc(pdf.n)}</span></button></div>` : '';
  const main = `<div class="ib-main"><div class="d-kicker"><span class="d-type">${esc(TYPE_NAMES[e.t] || 'Publication')}</span><span class="pill ib-pill">${ICON.inbox}Inbox</span></div>` +
    `<h1 class="d-title">${esc(x.title || '(untitled)')}</h1>` +
    (people.length ? `<div class="d-authors">` + people.map((n, j) => `<span class="d-au"><button data-author="${esc(nameKey(n))}" title="Find publications by ${esc(nameKey(n))}">${esc(fullName(n))}</button>${j < people.length - 1 ? ',' : ''}</span>`).join(' ') +
      (!e.a.length ? ' <span class="d-venue">(Eds.)</span>' : '') + `</div>` : '') +
    (venue ? `<div class="d-venue d-cite">${venue}</div>` : '') +
    (link ? `<p class="ib-link"><a href="${esc(link)}" target="_blank" rel="noopener">${esc(x.doi ? 'doi.org/' + x.doi : link.replace(/^https?:\/\//, ''))}</a></p>` : '') +
    from + `</div>`;
  const abs = abstractHTML(e);
  // Laid out as a publication's details: wide, two columns (the PDF and
  // the buttons on the right); narrow, one, the buttons before the abstract.
  if (detailWide()) return `<div class="d-two ib-page"><div class="d-inner">${main}${abs}</div><aside class="d-side ib-side">${thumb}${side}</aside></div>`;
  return `<div class="d-inner ib-page">${main}<div class="ib-side">${thumb}${side}</div>${abs}</div>`;
}
const IB_NOTE_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/></svg>';
detailEl.addEventListener('click', ev => {
  const e = ibByKey(state.selKey);
  if (!e) return;
  const fp = ev.target.closest('[data-find-pdf]');
  if (fp) { const d = fp.closest('details'); if (d) d.open = false; findPdf(e, fp.dataset.findPdf); return; }
  const b = ev.target.closest('[data-ib]');
  if (b) ibAct(e, b.dataset.ib);
});
function ibAct(e, act) {
  const x = e.inbox;
  if (act === 'read') { if (e.files) { x.touched = Date.now(); openPaper(e, e.files[0]); } }
  else if (act === 'attach') { IB_ATTACH.x = x; $('#ibAttachInput').click(); }
  else if (act === 'add') ibToLibrary(x);
  else if (act === 'remove') ibRemove(x);
  else if (act === 'from' && x.from && BYKEY.get(x.from.k)) relOpen(BYKEY.get(x.from.k));
}
// A PDF for it: uploaded to LibLande/Inbox/Papers (where Add files it
// from, when it's added).
const IB_ATTACH = { x: null };
// (quiet: one of several, whose window says how they're going. Answers
// whether it's attached.)
async function ibAttach(x, file, quiet) {
  if (!isPdf(file)) { toast('Only a PDF can go with it, and \u201c' + (file && file.name) + '\u201d isn\u2019t one.', 4000); return; }
  if (isOffline()) { toast('Attaching a PDF needs a connection.', 4000); return; }
  if (!quiet) toast('Uploading ' + file.name + '\u2026', 0, null, true);
  try {
    const info = await callServer('getInboxUploadInfo');
    const name = (tsFamily((x.people || [])[0]) || 'Inbox') + (x.year ? ' ' + x.year : '') + ' - ' + String(x.title || '').slice(0, 60).replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.pdf';
    const up = await uploadPdf(file, name, info);
    const now = INBOX.items[x.id];
    if (!now || now.gone) { if (!quiet) toast('', 1); return false; }
    ibPut(Object.assign({}, now, { pdf: { id: up.id, n: name }, touched: Date.now() }));
    // (The one it replaces: let go.)
    if (now.pdf && now.pdf.id && now.pdf.id !== up.id) callServer('trashInboxFile', { id: now.pdf.id }).catch(() => {});
    if (!quiet) toast('PDF attached', 2200, { label: 'Read', run: () => { const e = ibByKey(IB_PRE + x.id); if (e && e.files) openPaper(e, e.files[0]); } });
    return true;
  } catch (err) { if (!quiet) toast('Couldn\u2019t attach the PDF: ' + errText(err), 6000); return false; }
}
$('#ibAttachInput').addEventListener('change', ev => {
  const file = ev.target.files[0], x = IB_ATTACH.x;
  ev.target.value = '';
  IB_ATTACH.x = null;
  if (file && x) ibAttach(x, file);
});
// Let go (with Undo for a moment): its PDF to Drive's trash, and Linden
// remembers you passed on it.
function ibRemove(x, quiet) {
  const before = Object.assign({}, x);
  ibPut({ id: x.id, gone: 1, passed: 1, title: x.title, doi: x.doi, year: x.year, people: (x.people || []).slice(0, 1), passedAt: Date.now() });
  if (!$('#viewer').hidden && V.entry && V.entry.k === IB_PRE + x.id) ibBar();
  // (Into the Trash, with its PDF, to put back for 45 days. Offline: let
  // go here, its PDF left in LibLande/Inbox/Papers.)
  const sent = !isOffline() ? callServer('trashThing', { kind: 'inbox', item: { title: x.title || '', who: (x.people || []).map(tsFamily).slice(0, 2).join(' & ') + ((x.people || []).length > 2 ? ' et al.' : ''), year: x.year || '', inbox: before },
    files: x.pdf && x.pdf.id ? [x.pdf] : [] }).then(r => { trSet(r.trash); return r.item; }, () => null) : Promise.resolve(null);
  if (quiet) return;
  toast('Removed \u201c' + shortTitle(x.title || '') + '\u201d from your Inbox (in the Trash for 45 days)', 6000, { label: 'Undo', run: async () => {
    const item = await sent;
    if (item) trRestore(item.id, true); else ibPut(Object.assign(before, { touched: Date.now() }));
  } });
}
// Into the library: Add, filled in from it (its DOI, or its details), with
// its PDF; once added, it leaves the Inbox.
function ibToLibrary(x) {
  if (!gs || $('#addBtn').hidden) return;
  if (sheet) { toast('Save or cancel ' + (sheet.mode === 'edit' ? 'Edit' : 'what\u2019s open') + ' first.', 4000); return; }
  relAddFrom(Object.assign({ title: x.title, people: x.people || [], abs: x.abs || '' }, x.doi ? { doi: x.doi } : x.bib ? { type: x.bib.type, fields: x.bib.fields, src: ibFromText(x) } : {}));
  if (!sheet) return;
  sheet.inboxId = x.id;
  if (x.pdf && x.pdf.id) { sheet.inboxPdf = x.pdf; ibAddPdfNote(); }
}
// (In Add: its PDF from the Inbox, said so.)
function ibAddPdfNote() {
  const note = $('#addPdfName');
  if (note && sheet && sheet.inboxPdf && !$('#addPdf').files[0] && !sheet.pdf) { note.hidden = false; note.textContent = 'With its PDF from your Inbox: ' + sheet.inboxPdf.n; }
}
// Being added (Add saved, the library's answer awaited): its bar in the
// reader and its details say so, and can't add it twice. ibAdding(null)
// when it's done or failed.
function ibAdding(id, what) {
  INBOX.adding = id ? { id, what } : null;
  ibBar();
  if ($('#viewer').hidden && state.selKey && state.selKey.startsWith(IB_PRE)) renderDetail();
}
// Added, as the library's publication e: where the Inbox's was open, e
// instead, with nothing closed. Its PDF was moved, not copied, so the
// reader keeps it as it is (your place, your marks) and only what it's
// of changes: the bar goes, and notes and the reading list are offered.
function ibBecame(id, e) {
  const k = IB_PRE + id, f = (e.files || [])[0];
  if (state.selKey === k) state.selKey = e.k;
  if (!f) return;
  let moved = false;
  PTABS.list.forEach(t => { if (t.key === k && t.fileId === f.id) { t.key = e.k; moved = true; } });
  if (!moved) return;
  saveTabs();
  if (V.entry && V.entry.k === k && V.file && V.file.id === f.id) {
    V.entry = e;
    V.file = f;
    $('#vTitle').textContent = e.f.title || f.n;
    $('#vDrive').href = driveUrl(f);
    syncReaderRL();
    ibBar(true);
    rvBar();
    if (sideOpen() && (SIDE.tab === 'info' || SIDE.tab === 'related')) showSideTab(SIDE.tab);
  }
  renderPaperTabs();
}
// Added: out of the Inbox (its PDF went with it).
function ibAdded(id) {
  const x = INBOX.items[id];
  if (!x || x.gone) return;
  ibPut({ id, gone: 1, added: 1, title: x.title, doi: x.doi, year: x.year, people: (x.people || []).slice(0, 1) });
}
// Shown in the library, in the Inbox.
function ibShow(id) {
  if (!$('#viewer').hidden) closeReader();
  store.set('rlWhich', 'inbox');
  if (state.group !== 'inbox') setGroup('inbox');
  state.selKey = IB_PRE + id;
  refresh(false);
  revealSelected();
  if (phoneMQ.matches) go('detail');
}

/* ---- in the reader */
// An Inbox paper open: a bar to say so, with Add to library and Remove;
// your notes and the reading list aren't for it.
// (fold: the paper open became the library's, so the bar folds away
// rather than going at once.)
function ibBar(fold) {
  const bar = $('#vIbBar');
  if (!bar) return;
  const x = V.entry && V.entry.inbox && !$('#viewer').classList.contains('start') ? INBOX.items[V.entry.inbox.id] : null;
  const live = x && !x.gone;
  $('#viewer').classList.toggle('ib-paper', !!x);
  if (!x) { if (fold) ibBarFold(bar); else { if (bar.ibFold) bar.ibFold.cancel(); bar.hidden = true; } return; }
  if (bar.ibFold) { bar.ibFold.cancel(); bar.ibFold = null; }
  bar.hidden = false;
  const adding = live && INBOX.adding && INBOX.adding.id === x.id;
  bar.innerHTML = adding
    ? `${ICON.inbox}<span class="ib-bar-t">In your <b>Inbox</b>, not your library</span><span class="sp"></span><button type="button" class="btn busy ib-adding" disabled aria-live="polite">${esc(INBOX.adding.what)}</button>`
    : live
    ? `${ICON.inbox}<span class="ib-bar-t">In your <b>Inbox</b>, not your library</span><span class="sp"></span>` +
      `<button type="button" class="btn primary" data-ibbar="add">${ICON.plus}<span>Add to library</span></button><button type="button" class="btn quiet" data-ibbar="remove">Remove</button>`
    : `${ICON.inbox}<span class="ib-bar-t">${x.added ? 'Added to your library' : 'Removed from your Inbox'}</span>`;
}
// (Gone while you read, over 200ms: its height to nothing.)
function ibBarFold(bar) {
  if (bar.hidden || bar.ibFold) return;
  const h = bar.offsetHeight;
  if (!h || !bar.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { bar.hidden = true; return; }
  bar.style.overflow = 'hidden';
  const a = bar.ibFold = bar.animate([{ height: h + 'px', opacity: 1 }, { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderBottomWidth: '0px', opacity: 0 }], { duration: 200, easing: 'ease-in' });
  const end = () => { if (bar.ibFold !== a) return; bar.ibFold = null; bar.style.overflow = ''; bar.hidden = true; };
  a.onfinish = end;
  a.oncancel = () => { if (bar.ibFold === a) bar.ibFold = null; bar.style.overflow = ''; };
}
$('#vIbBar').addEventListener('click', ev => {
  const b = ev.target.closest('[data-ibbar]'), x = V.entry && V.entry.inbox && INBOX.items[V.entry.inbox.id];
  if (!b || !x || x.gone) return;
  if (b.dataset.ibbar === 'add') ibToLibrary(x); else ibRemove(x);
});
