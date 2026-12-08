// Linden: Reviews: drafts you're asked to comment on (as a referee, as the editor, for a colleague or a student), kept apart from the library.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, save, contents, bookmarks, pdflib, editing, cite, notes, citecheck, newpapers, ocr, split, outline, findpdf, titlesearch, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, tour, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/reviews.js'] = '2026-12-08.02';
/* ------------------------------------------------------------ Reviews */
// See docs/reviews-plan.md. A third side of the switch (Reader | Library
// | Reviews), there when Settings > Reviews is on. Each draft is kept in
// LibLande/reviews.json, its PDF in LibLande/Reviews/Drafts (students'
// and colleagues'), Reviews/Peer reviews or Reviews/Editorial; never in
// the .bib, search or the highlights index.
// A draft: { id, at (last changed), kind, title, name, ms, round, due
// (YYYY-MM-DD), added, done (time or null), decision, groups [ids],
// fileId, fileName }; a group: { id, at, name, order } (gone: 1 once
// deleted). Each device keeps its copy, and changes go to Drive one by
// one, the latest change to each kept, as the Inbox's do.
const RV = {
  items: store.get('reviews', {}), groups: store.get('reviewGroups', {}),
  pending: store.get('reviewsPending', { items: {}, groups: {} }),
  busy: null, timer: 0, loadedAt: 0, view: store.get('rvView', 'all'), sel: null,
  sort: store.get('rvSort', { k: 'due', d: 1 }), side: store.get('rvSide', true), up: new Map(),
};
const RV_KINDS = {
  peer: { name: 'Peer review', cls: 'pr' }, editorial: { name: 'Editorial', cls: 'ed' },
  colleague: { name: 'Colleague', cls: 'co' }, student: { name: 'Student', cls: 'st' },
};
const RV_DEC = { '': 'Not decided', accept: 'Accept', minor: 'Minor revisions', major: 'Major revisions', reject: 'Reject', rr: 'Revise and resubmit', desk: 'Desk reject' };
const rvDecisions = kind => kind === 'peer' ? ['accept', 'minor', 'major', 'reject'] : kind === 'editorial' ? ['accept', 'minor', 'major', 'rr', 'reject', 'desk'] : [];
const rvJournal = kind => kind === 'peer' || kind === 'editorial';
// (Students' and colleagues' drafts share a folder.)
const rvFolderOf = kind => rvJournal(kind) ? kind : 'drafts';
const reviewsOn = () => !!store.get('reviewsOn', false);
const rvLive = () => Object.values(RV.items).filter(x => !x.gone);
const rvGroups = () => Object.values(RV.groups).filter(g => !g.gone).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name)));
const rvToday = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const rvDueAt = x => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(x.due || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]).getTime() : null; };
// (Due within a week, or overdue, and not done.)
const rvSoon = x => { const t = rvDueAt(x); return !x.done && t != null && t - rvToday() <= 7 * 86400000; };
const rvId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
/* ---- read in the reader */
// Each draft as a publication-like entry (not in the library: its key
// starts rv:), for the reader's tab. Kept out of Recent, Continue reading,
// the reading list, search and the highlights index (none of them look
// past the library), Related and For AI.
const RV_PRE = 'rv:';
const RV_CACHE = new Map();
function rvEntry(x) {
  const was = RV_CACHE.get(x.id);
  if (was && was.review === x) return was;
  const e = {
    k: RV_PRE + x.id, t: 'unpublished', review: x, a: [], e: [], u: [],
    f: { title: x.title || 'Untitled draft', year: '', note: rvNameText(x) },
    files: x.fileId ? [{ id: x.fileId, n: x.fileName || 'Draft.pdf', p: DRIVE_DIR.name + '/Reviews/' + rvFolderName(x.kind) + '/' + (x.fileName || 'Draft.pdf') }] : null,
  };
  prep(e);
  RV_CACHE.set(x.id, e);
  return e;
}
const rvByKey = k => { if (!String(k || '').startsWith(RV_PRE)) return null; const x = RV.items[k.slice(RV_PRE.length)]; return x && !x.gone ? rvEntry(x) : null; };
const rvTabDot = x => '<span class="v-tab-rv ' + (RV_KINDS[x.kind] || RV_KINDS.colleague).cls + '" aria-hidden="true"></span>';
// Opened from Reviews: the reader over it, so Library (or Esc) comes back
// to Reviews.
function rvOpen(x) {
  const e = rvEntry(x);
  if (!e.files) { toast(RV.up.get(x.id) === 'Uploading\u2026' ? 'Its PDF is still uploading.' : 'This draft has no PDF.', 3000); return; }
  openPaper(e, e.files[0]);
}
// (Back from the reader: Reviews stays only if a draft was in front.)
function rvAfterReader() {
  if ($('#reviews').hidden) return;
  if (!(V.entry && V.entry.review)) hideReviews();
}
// The bar over a draft: what it is, and that it's kept apart.
function rvBar() {
  const bar = $('#vRvBar');
  if (!bar) return;
  const x = V.entry && V.entry.review && !$('#viewer').classList.contains('start') ? RV.items[V.entry.review.id] : null;
  bar.hidden = !x;
  $('#viewer').classList.toggle('rv-paper', !!x);
  if (!x) return;
  bar.innerHTML = rvBadge(x.kind) + '<span class="ib-bar-t">' + esc([rvNameText(x), x.due && !x.done ? 'due ' + rvDueText(x) : ''].filter(Boolean).join(' \u00b7 ') || 'A draft you\u2019re reviewing') +
    ': kept apart from your library</span><span class="sp"></span><button type="button" class="btn quiet" data-rvbar="reviews">Reviews</button>';
}
$('#vRvBar').addEventListener('click', ev => { if (ev.target.closest('[data-rvbar="reviews"]')) rvFromReader(); });
function rvStore() { store.set('reviews', RV.items); store.set('reviewGroups', RV.groups); store.set('reviewsPending', RV.pending); }

/* ---- kept in Drive */
// (Changes: kept here at once, sent a moment later; while offline, kept to
// send when back.)
function rvPut(x, which) {
  which = which || 'items';
  const all = RV[which];
  x.at = Math.max(Date.now(), (all[x.id] && all[x.id].at || 0) + 1);
  all[x.id] = x;
  RV.pending[which][x.id] = x;
  rvStore();
  rvSendSoon();
  rvRender();
}
function rvSendSoon() { clearTimeout(RV.timer); RV.timer = setTimeout(rvSend, 600); }
async function rvSend() {
  if (!gs || RV.busy || isOffline()) return;
  const sent = RV.pending;
  if (!Object.keys(sent.items).length && !Object.keys(sent.groups).length) return;
  RV.pending = { items: {}, groups: {} };
  rvStore();
  RV.busy = callServer('putReviews', sent).then(r => { if (rvMerge(r)) rvRender(); }, () => {
    // (Not sent: kept, unless changed again meanwhile.)
    ['items', 'groups'].forEach(k => Object.entries(sent[k]).forEach(([id, x]) => { if (!RV.pending[k][id] || RV.pending[k][id].at < x.at) RV.pending[k][id] = x; }));
    rvStore();
  }).finally(() => { RV.busy = null; });
  await RV.busy;
}
window.addEventListener('online', rvSendSoon);
window.addEventListener('liblande-reach', ev => { if (ev.detail && ev.detail.ok) rvSendSoon(); });
// What Drive has, merged in: each draft and group kept at its latest change.
function rvMerge(r) {
  if (!r || typeof r !== 'object') return false;
  let changed = false;
  ['items', 'groups'].forEach(k => Object.entries(r[k] || {}).forEach(([id, x]) => {
    if (!x || typeof x !== 'object') return;
    const mine = RV[k][id];
    if (RV.pending[k][id] && (!mine || mine.at >= (x.at || 0))) return;
    if (!mine || (mine.at || 0) < (x.at || 0)) { RV[k][id] = Object.assign({}, x, { id }); changed = true; }
  }));
  if (changed) rvStore();
  return changed;
}
function rvLoad(force) {
  if (!gs || !reviewsOn() || (!force && Date.now() - RV.loadedAt < 60 * 1000)) return Promise.resolve();
  RV.loadedAt = Date.now();
  return callServer('getReviews').then(r => { if (rvMerge(r)) rvRender(); rvSendSoon(); }, () => { RV.loadedAt = 0; });
}

/* ---- the switch */
// (The third side, with a count of the drafts due within a week.)
function rvSwitch() {
  const on = reviewsOn(), n = rvLive().filter(rvSoon).length;
  ['#reviewsBtn', '#vReviews'].forEach(s => { const b = $(s); if (b) b.hidden = !on; });
  ['#reviewsCt', '#rvReviewsCt'].forEach(s => { const ct = $(s); if (ct) ct.textContent = on && n ? String(n) : ''; });
  const lbl = n ? 'Reviews (' + n + ' due within a week)' : 'Reviews';
  ['#reviewsBtn', '#vReviews'].forEach(s => { const b = $(s); if (b) { b.title = lbl; b.setAttribute('aria-label', lbl); } });
  if (!on && !$('#reviews').hidden) hideReviews();
}
function showReviews() {
  if (!reviewsOn()) return;
  const v = $('#reviews');
  // (Its sidebar as wide as the library's.)
  const w = $('#sidebar').getBoundingClientRect().width;
  v.style.setProperty('--rv-side-w', (w > 120 ? Math.round(w) : 236) + 'px');
  v.hidden = false;
  document.documentElement.classList.add('rv-open');
  // (On a phone the sidebar covers the list: folded to start with.)
  if (phoneMQ.matches) RV.side = false;
  // (The reader's count beside its thumb, as in the library.)
  $('#rvReaderCt').textContent = $('#readerCt').textContent;
  rvRender();
  rvLoad();
  const add = $('#rvAdd');
  if (add) add.focus({ preventScroll: true });
}
function hideReviews() {
  $('#reviews').hidden = true;
  document.documentElement.classList.remove('rv-open');
}
async function rvFromReader() {
  await rvSlide($('.v-halves'), $('.v-halves .v-half-r'), $('#vReviews'));
  await closeReader();
  showReviews();
}
// The switch's thumb sliding to the side chosen (as between Library and
// Reader), the words taking its colour as it comes; then that side shown.
function rvSlide(sw, from, to, ms = 240) {
  if (!sw || !from || !to || !motionOK() || from.offsetParent === null || to.offsetParent === null) return Promise.resolve();
  const box = sw.getBoundingClientRect();
  const at = el => { const r = el.getBoundingClientRect(); return { left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height }; };
  const a = at(from), b = at(to), hl = document.createElement('div');
  hl.className = 'rv-slide';
  Object.assign(hl.style, { top: a.top + 'px', height: a.height + 'px', left: a.left + 'px', width: a.width + 'px' });
  sw.classList.add('rv-sliding');
  from.classList.add('rv-from');
  to.classList.add('rv-to');
  sw.prepend(hl);
  const anim = hl.animate({ left: [a.left + 'px', b.left + 'px'], width: [a.width + 'px', b.width + 'px'] }, { duration: ms, easing: 'cubic-bezier(.45, 0, .25, 1)', fill: 'forwards' });
  const tidy = () => { hl.remove(); sw.classList.remove('rv-sliding'); from.classList.remove('rv-from'); to.classList.remove('rv-to'); };
  return new Promise(done => {
    let over = false;
    const end = () => { if (over) return; over = true; done(); requestAnimationFrame(tidy); };
    anim.finished.then(end, end);
    setTimeout(end, ms + 250);
  });
}

/* ---- the list */
const RV_COLS = [
  { k: 'title', name: 'Draft' }, { k: 'kind', name: 'Kind' }, { k: 'name', name: 'Name' },
  { k: 'due', name: 'Due' }, { k: 'decision', name: 'Decision' },
];
function rvShown() {
  const v = RV.view;
  let list = rvLive().filter(x => v === 'done' ? !!x.done : !x.done);
  if (RV_KINDS[v]) list = list.filter(x => x.kind === v);
  else if (v.startsWith('g:')) list = list.filter(x => (x.groups || []).includes(v.slice(2)));
  const { k, d } = RV.sort;
  const val = x => k === 'due' ? (rvDueAt(x) ?? Infinity) : k === 'kind' ? Object.keys(RV_KINDS).indexOf(x.kind) : k === 'decision' ? Object.keys(RV_DEC).indexOf(x.decision || '') : String(x[k] || '').toLowerCase();
  return list.sort((a, b) => { const p = val(a), q = val(b); return (p < q ? -1 : p > q ? 1 : (b.added || 0) - (a.added || 0)) * d; });
}
const rvBadge = kind => { const k = RV_KINDS[kind] || RV_KINDS.colleague; return '<span class="rv-badge ' + k.cls + '">' + esc(k.name) + '</span>'; };
const rvDec = x => rvJournal(x.kind) ? '<span class="rv-dec' + (x.decision ? '' : ' none') + '">' + esc(RV_DEC[x.decision || '']) + '</span>' : '';
function rvDueText(x) {
  const t = rvDueAt(x);
  if (t == null) return '';
  const days = Math.round((t - rvToday()) / 86400000);
  const date = new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  return x.done ? date : days < 0 ? date + ', overdue' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : date;
}
const rvNameText = x => [x.name, rvJournal(x.kind) && x.round ? 'round ' + x.round : ''].filter(Boolean).join(', ');
function rvViewName() {
  const v = RV.view;
  return v === 'done' ? 'Done' : RV_KINDS[v] ? RV_KINDS[v].name : v.startsWith('g:') ? ((RV.groups[v.slice(2)] || {}).name || 'Group') : 'All reviews';
}
function rvRender() {
  rvSwitch();
  if ($('#reviews').hidden) return;
  if (RV.view.startsWith('g:') && !rvGroups().some(g => 'g:' + g.id === RV.view)) RV.view = 'all';
  rvRenderSide();
  rvRenderList();
  rvRenderDetail();
}
function rvRenderSide() {
  const side = $('#rvSide'), live = rvLive(), open = live.filter(x => !x.done);
  $('#rvAside').hidden = !RV.side;
  $('#rvSideBtn').setAttribute('aria-pressed', String(RV.side));
  const row = (v, name, n, cls) => '<button type="button" class="rv-g' + (RV.view === v ? ' on' : '') + (cls ? ' ' + cls : '') + '" data-rv-view="' + esc(v) + '"' + (RV.view === v ? ' aria-current="true"' : '') + '><span class="nm">' + esc(name) + '</span><span class="n">' + (n || '') + '</span></button>';
  let h = row('all', 'All reviews', open.length);
  h += '<div class="rv-h">Kinds</div>';
  Object.entries(RV_KINDS).forEach(([k, d]) => { h += row(k, d.name, open.filter(x => x.kind === k).length, 'k-' + d.cls); });
  h += '<div class="rv-h">Groups<button type="button" class="tb-btn rv-gadd" id="rvGroupAdd" aria-label="New group" title="New group"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>';
  rvGroups().forEach(g => { h += row('g:' + g.id, g.name, open.filter(x => (x.groups || []).includes(g.id)).length, 'grp'); });
  if (!rvGroups().length) h += '<p class="rv-hint">A class, your supervisees, a journal you edit for: a draft can be in several.</p>';
  h += '<div class="rv-h"></div>' + row('done', 'Done', live.filter(x => x.done).length);
  side.innerHTML = h;
}
function rvRenderList() {
  const shown = rvShown(), g = RV.view.startsWith('g:') && RV.groups[RV.view.slice(2)];
  if (RV.sel && !shown.some(x => x.id === RV.sel)) RV.sel = null;
  // (The list's name in the bar, as the library's first tab.)
  $('#rvTabName').textContent = rvViewName();
  $('#rvTabCt').textContent = shown.length ? shown.length.toLocaleString() : '';
  let h = '<div class="rv-head"><h2 class="rv-vname">' + esc(rvViewName()) + '</h2>';
  if (g) h += '<button type="button" class="btn" data-rv-act="grename">Rename</button><button type="button" class="btn" data-rv-act="gdelete">Delete group</button>';
  h += '</div>';
  if (!shown.length) {
    const any = rvLive().length;
    h += '<div class="rv-empty"><p>' + (RV.view === 'done' ? 'Reviews you mark Done are kept here, with their PDFs.' : g ? 'No drafts in this group yet. Drag one here, or add it in its details.' : any ? 'No drafts here.' : 'Drafts you\u2019re asked to comment on: manuscripts you referee or handle as editor, and your students\u2019 and colleagues\u2019 work.') + '</p>' +
      (RV.view === 'done' ? '' : '<p class="rv-drop-hint">Add a draft (a PDF), or drop one here.</p>') + '</div>';
    $('#rvList').innerHTML = h;
    return;
  }
  h += '<table class="rv-table"><thead><tr>' + RV_COLS.map(c => {
    const on = RV.sort.k === c.k;
    return '<th class="c-' + c.k + '"' + (on ? ' aria-sort="' + (RV.sort.d > 0 ? 'ascending' : 'descending') + '"' : '') + '><button type="button" data-rv-sort="' + c.k + '">' + esc(c.name) + (on ? (RV.sort.d > 0 ? ' \u25b4' : ' \u25be') : '') + '</button></th>';
  }).join('') + '</tr></thead><tbody>';
  shown.forEach(x => {
    const up = RV.up.get(x.id);
    h += '<tr data-rv="' + esc(x.id) + '" draggable="true"' + (RV.sel === x.id ? ' class="sel" aria-selected="true"' : ' aria-selected="false"') + '>' +
      '<td class="c-title"><span class="t">' + esc(x.title || 'Untitled draft') + '</span>' + (up ? ' <span class="rv-up">' + esc(up) + '</span>' : '') + '</td>' +
      '<td class="c-kind">' + rvBadge(x.kind) + '</td>' +
      '<td class="c-name">' + esc(rvNameText(x)) + '</td>' +
      '<td class="c-due' + (rvSoon(x) ? ' soon' : '') + '">' + esc(rvDueText(x)) + '</td>' +
      '<td class="c-decision">' + rvDec(x) + '</td></tr>';
  });
  $('#rvList').innerHTML = h + '</tbody></table>';
}
// The details of the one picked, below the list: everything about it
// changed here, at once.
function rvRenderDetail() {
  const det = $('#rvDet'), x = RV.sel && RV.items[RV.sel];
  // (A field being typed in keeps its place and what's typed: put back
  // after.)
  const a = document.activeElement, keep = x && det.dataset.id === x.id && det.contains(a) && a.id && a.tagName === 'INPUT' ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  det.hidden = !x;
  det.dataset.id = x ? x.id : '';
  if (!x) { det.innerHTML = ''; return; }
  const choice = (name, opts, cur) => '<span class="rv-choice" role="radiogroup" aria-label="' + esc(name) + '">' + opts.map(([v, label]) =>
    '<button type="button" role="radio" aria-checked="' + (v === cur) + '" data-rv-set="' + esc(name.toLowerCase()) + '" data-v="' + esc(v) + '"' + (v === cur ? ' class="on"' : '') + '>' + esc(label) + '</button>').join('') + '</span>';
  const names = [...new Set(rvLive().filter(y => y.name && rvJournal(y.kind) === rvJournal(x.kind)).map(y => y.name))].sort();
  const j = rvJournal(x.kind), grps = rvGroups();
  let h = '<div class="rv-det-l">' + rvBadge(x.kind) +
    '<input class="rv-title-in" id="rvTitleIn" data-rv-field="title" value="' + esc(x.title || '') + '" placeholder="Title" aria-label="Title">' +
    '<div class="rv-fields">' +
    '<span class="rv-lab">Kind</span>' + choice('Kind', Object.entries(RV_KINDS).map(([k, d]) => [k, d.name]), x.kind) +
    '<label class="rv-lab" for="rvNameIn">' + (j ? 'Journal' : 'Name') + '</label><span><input id="rvNameIn" data-rv-field="name" list="rvNames" value="' + esc(x.name || '') + '" placeholder="' + (j ? 'Ergo, No\u00fbs\u2026' : 'Whose draft') + '"><datalist id="rvNames">' + names.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist></span>';
  if (j) h += '<label class="rv-lab" for="rvMsIn">Manuscript</label><span class="rv-pair"><input id="rvMsIn" data-rv-field="ms" value="' + esc(x.ms || '') + '" placeholder="Number"><label for="rvRoundIn">Round</label><input id="rvRoundIn" class="rv-round" data-rv-field="round" inputmode="numeric" value="' + esc(x.round || '') + '" placeholder="1"></span>';
  h += '<label class="rv-lab" for="rvDueIn">Due</label><span><input type="date" id="rvDueIn" data-rv-field="due" value="' + esc(x.due || '') + '"></span>';
  if (j) h += '<span class="rv-lab">' + (x.kind === 'editorial' ? 'Decision' : 'Recommend') + '</span>' + choice('Decision', [['', 'Not decided']].concat(rvDecisions(x.kind).map(d => [d, RV_DEC[d]])), x.decision || '');
  h += '<span class="rv-lab">Groups</span><span class="rv-chips">' + (grps.length ? grps.map(g => {
    const on = (x.groups || []).includes(g.id);
    return '<button type="button" class="rv-chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-rv-group="' + esc(g.id) + '">' + esc(g.name) + '</button>';
  }).join('') : '<span class="rv-hint">None yet: make one in the sidebar.</span>') + '</span>';
  h += '</div></div><div class="rv-det-r">' +
    '<p class="rv-file">' + (RV.up.get(x.id) ? esc(RV.up.get(x.id)) : x.fileId ? 'PDF in LibLande \u203a Reviews \u203a ' + esc(rvFolderName(x.kind)) : 'No PDF') + '</p>' +
    (x.fileId ? '<button type="button" class="btn primary" data-rv-act="read">Read</button>' : '') +
    '<button type="button" class="btn" data-rv-act="done">' + (x.done ? 'Not done' : 'Done') + '</button>' +
    '</div>';
  det.innerHTML = h;
  if (keep) {
    const f = document.getElementById(keep.id);
    if (f) { f.value = keep.v; f.focus({ preventScroll: true }); try { f.setSelectionRange(keep.s, keep.e); } catch (err) { /* (a date) */ } }
  }
}
const rvFolderName = kind => ({ peer: 'Peer reviews', editorial: 'Editorial' }[kind] || 'Drafts');

/* ---- changes */
function rvSet(x, changes) {
  const y = Object.assign({}, x, changes);
  rvPut(y);
  return y;
}
async function rvSetKind(x, kind) {
  if (!RV_KINDS[kind] || x.kind === kind) return;
  const was = x.kind;
  const y = rvSet(x, { kind, decision: rvDecisions(kind).includes(x.decision) ? x.decision : '' });
  // (Its PDF goes with it, to its kind's folder.)
  if (y.fileId && rvFolderOf(was) !== rvFolderOf(kind)) {
    try { await callServer('moveReviewFile', { id: y.fileId, kind }); } catch (err) { toast('The PDF couldn\u2019t be moved to Reviews \u203a ' + rvFolderName(kind) + ' just now: ' + ((err && err.message) || err), 6000); }
  }
}
// A PDF added as a draft: kept at once, its PDF uploaded to its kind's
// folder meanwhile.
async function rvAddFile(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name || '') && file.type !== 'application/pdf') { toast('Only PDFs can be added as drafts.', 4000); return; }
  const v = RV.view, kind = RV_KINDS[v] ? v : store.get('rvLastKind', 'peer');
  const g = v.startsWith('g:') ? [v.slice(2)] : [];
  const x = { id: rvId(), kind, title: String(file.name || 'Draft').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim(), name: '', ms: '', round: '', due: '', added: Date.now(), done: null, decision: '', groups: g, fileId: null, fileName: file.name || 'Draft.pdf' };
  if (v === 'done') RV.view = 'all';
  RV.sel = x.id;
  RV.up.set(x.id, 'Uploading\u2026');
  rvPut(x);
  const t = $('#rvTitleIn');
  if (t) { t.focus(); t.select(); }
  try {
    const info = await callServer('getReviewUploadInfo', { kind });
    const up = await uploadPdf(file, x.fileName, info);
    RV.up.delete(x.id);
    const now = RV.items[x.id];
    if (now) rvSet(now, { fileId: up.id });
    // (Its kind changed meanwhile: moved after it.)
    if (now && rvFolderOf(now.kind) !== rvFolderOf(kind)) callServer('moveReviewFile', { id: up.id, kind: now.kind }).catch(() => {});
  } catch (err) {
    RV.up.set(x.id, 'Not uploaded');
    rvRender();
    toast(((err && err.message) || 'The PDF wasn\u2019t uploaded.') + ' Remove the draft and add it again.', 8000);
  }
}
function rvGroupNew() {
  const side = $('#rvSide'), row = document.createElement('div');
  row.className = 'rv-g rv-g-new';
  row.innerHTML = '<input id="rvGroupName" placeholder="Group name" aria-label="New group\u2019s name" enterkeyhint="done">';
  const add = $('#rvGroupAdd').closest('.rv-h');
  let after = add;
  while (after.nextElementSibling && after.nextElementSibling.classList.contains('grp')) after = after.nextElementSibling;
  const hint = side.querySelector('.rv-hint');
  if (hint) hint.remove();
  after.after(row);
  const inp = row.querySelector('input');
  let over = false;
  const finish = keep => {
    if (over) return;
    over = true;
    const name = inp.value.trim();
    if (keep && name) {
      const g = { id: rvId(), name, order: rvGroups().length };
      rvPut(g, 'groups');
      RV.view = 'g:' + g.id;
      store.set('rvView', RV.view);
    }
    rvRender();
  };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } });
  inp.addEventListener('blur', () => finish(true));
  inp.focus();
}
function rvGroupRename(g) {
  const h = $('#rvList .rv-vname');
  if (!h) return;
  const inp = document.createElement('input');
  inp.className = 'rv-vname-in';
  inp.value = g.name;
  inp.setAttribute('aria-label', 'Group\u2019s name');
  h.replaceWith(inp);
  let over = false;
  const finish = keep => {
    if (over) return;
    over = true;
    const name = inp.value.trim();
    if (keep && name && name !== g.name) rvPut(Object.assign({}, g, { name }), 'groups'); else rvRender();
  };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } });
  inp.addEventListener('blur', () => finish(true));
  inp.focus();
  inp.select();
}
// (A group deleted: its drafts stay, out of it.)
function rvGroupDelete(g) {
  const n = rvLive().filter(x => (x.groups || []).includes(g.id)).length;
  if (!confirm('Delete the group \u201c' + g.name + '\u201d?' + (n ? ' Its ' + (n === 1 ? 'draft stays' : n + ' drafts stay') + ' in Reviews.' : ''))) return;
  rvPut({ id: g.id, name: g.name, gone: 1 }, 'groups');
  rvLive().filter(x => (x.groups || []).includes(g.id)).forEach(x => rvSet(x, { groups: x.groups.filter(id => id !== g.id) }));
  RV.view = 'all';
  store.set('rvView', RV.view);
  rvRender();
}
function rvToGroup(x, gid, on) {
  const has = (x.groups || []).includes(gid);
  if (has === on) return;
  rvSet(x, { groups: on ? (x.groups || []).concat(gid) : x.groups.filter(id => id !== gid) });
}

/* ---- wiring */
(() => {
  const v = $('#reviews');
  if (!v) return;
  $('#reviewsBtn').addEventListener('click', async () => {
    if (!$('#viewer').hidden) { rvFromReader(); return; }
    await rvSlide($('#readerPair'), $('#modeLib'), $('#reviewsBtn'));
    showReviews();
  });
  $('#vReviews').addEventListener('click', rvFromReader);
  const here = () => $('.rv-switch .rv-th.on');
  $('#rvToLib').addEventListener('click', async () => { await rvSlide($('.rv-switch'), here(), $('#rvToLib')); hideReviews(); });
  $('#rvToReader').addEventListener('click', async () => { await rvSlide($('.rv-switch'), here(), $('#rvToReader')); hideReviews(); showViewer(); });
  $('#rvSettings').addEventListener('click', () => $('#settingsBtn').click());
  $('#rvBrand').innerHTML = $('#sidebar .side-head h1').innerHTML;
  $('#rvSideBtn').addEventListener('click', () => { RV.side = !RV.side; store.set('rvSide', RV.side); rvRenderSide(); });
  $('#rvAdd').addEventListener('click', () => $('#rvFile').click());
  $('#rvFile').addEventListener('change', ev => { const f = ev.target.files && ev.target.files[0]; ev.target.value = ''; rvAddFile(f); });
  $('#reviewsBox').addEventListener('change', ev => {
    store.set('reviewsOn', ev.target.checked);
    rvSwitch();
    if (ev.target.checked) rvLoad(true);
  });
  v.addEventListener('click', ev => {
    const t = ev.target;
    const view = t.closest('[data-rv-view]');
    if (view) { RV.view = view.dataset.rvView; store.set('rvView', RV.view); if (phoneMQ.matches) RV.side = false; rvRender(); return; }
    if (t.closest('#rvGroupAdd')) { rvGroupNew(); return; }
    const sort = t.closest('[data-rv-sort]');
    if (sort) { const k = sort.dataset.rvSort; RV.sort = { k, d: RV.sort.k === k ? -RV.sort.d : 1 }; store.set('rvSort', RV.sort); rvRenderList(); return; }
    const row = t.closest('tr[data-rv]');
    if (row) { RV.sel = RV.sel === row.dataset.rv && ev.metaKey ? null : row.dataset.rv; rvRenderList(); rvRenderDetail(); return; }
    const x = RV.sel && RV.items[RV.sel];
    const set = t.closest('[data-rv-set]');
    if (set && x) {
      if (set.dataset.rvSet === 'kind') { store.set('rvLastKind', set.dataset.v); rvSetKind(x, set.dataset.v); }
      else rvSet(x, { decision: set.dataset.v });
      return;
    }
    const chip = t.closest('[data-rv-group]');
    if (chip && x) { rvToGroup(x, chip.dataset.rvGroup, !(x.groups || []).includes(chip.dataset.rvGroup)); return; }
    const act = t.closest('[data-rv-act]');
    if (!act) return;
    const g = RV.view.startsWith('g:') && RV.groups[RV.view.slice(2)];
    if (act.dataset.rvAct === 'grename' && g) rvGroupRename(g);
    else if (act.dataset.rvAct === 'gdelete' && g) rvGroupDelete(g);
    else if (act.dataset.rvAct === 'read' && x) rvOpen(x);
    else if (act.dataset.rvAct === 'done' && x) { rvSet(x, { done: x.done ? null : Date.now() }); toast(x.done ? 'Back in your reviews.' : 'Done: kept in Done, with its PDF.'); }
  });
  // (A draft's row double-clicked, or Return on it: read it.)
  v.addEventListener('dblclick', ev => { const r = ev.target.closest('tr[data-rv]'); if (r && RV.items[r.dataset.rv]) rvOpen(RV.items[r.dataset.rv]); });
  // (Typed fields kept as they're left, or on Return.)
  v.addEventListener('change', ev => {
    const f = ev.target.closest('[data-rv-field]'), x = RV.sel && RV.items[RV.sel];
    if (!f || !x) return;
    const k = f.dataset.rvField, val = f.value.trim();
    if ((x[k] || '') !== val) rvSet(x, { [k]: val });
  });
  v.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && ev.target.matches('[data-rv-field]')) { ev.preventDefault(); ev.target.blur(); }
    if (ev.key === 'Escape' && !ev.target.matches('input')) { ev.preventDefault(); hideReviews(); }
  });
  // (A PDF dropped on the list is added; a draft dropped on a group goes in it.)
  const list = $('#rvList'), side = $('#rvSide');
  list.addEventListener('dragstart', ev => { const r = ev.target.closest && ev.target.closest('tr[data-rv]'); if (r) { ev.dataTransfer.setData('text/x-rv', r.dataset.rv); ev.dataTransfer.effectAllowed = 'copy'; } });
  const hasFile = ev => [...(ev.dataTransfer && ev.dataTransfer.types || [])].includes('Files');
  list.addEventListener('dragover', ev => { if (hasFile(ev)) { ev.preventDefault(); list.classList.add('rv-drop'); } });
  list.addEventListener('dragleave', ev => { if (!list.contains(ev.relatedTarget)) list.classList.remove('rv-drop'); });
  list.addEventListener('drop', ev => {
    list.classList.remove('rv-drop');
    if (!hasFile(ev)) return;
    ev.preventDefault();
    [...ev.dataTransfer.files].filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf').forEach(rvAddFile);
  });
  side.addEventListener('dragover', ev => { const g = ev.target.closest && ev.target.closest('.rv-g.grp'); if (g && [...ev.dataTransfer.types].includes('text/x-rv')) { ev.preventDefault(); g.classList.add('rv-drop'); } });
  side.addEventListener('dragleave', ev => { const g = ev.target.closest && ev.target.closest('.rv-g.grp'); if (g) g.classList.remove('rv-drop'); });
  side.addEventListener('drop', ev => {
    const g = ev.target.closest && ev.target.closest('.rv-g.grp'), id = ev.dataTransfer.getData('text/x-rv');
    if (!g || !id || !RV.items[id]) return;
    ev.preventDefault();
    const gid = g.dataset.rvView.slice(2);
    rvToGroup(RV.items[id], gid, true);
    toast('Added to \u201c' + ((RV.groups[gid] || {}).name || 'the group') + '\u201d.');
  });
  rvSwitch();
})();
