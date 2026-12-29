// Linden: Reviews: drafts you're asked to comment on (as a referee, as the editor, for a colleague or a student), kept apart from the library.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/reviews.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ Reviews */
// See docs/reviews-plan.md. A third side of the switch (Reader | Library
// | Reviews), there when Settings > Reviews is on. Each draft is kept in
// LibLande/reviews.json, its PDF in LibLande/Reviews/Drafts (students'
// and colleagues'), Reviews/Peer reviews or Reviews/Editorial; never in
// the .bib, search or the highlights index.
// A draft: { id, at (last changed), kind, title, name, ms, round, due
// (YYYY-MM-DD), added, done (time or null), decision, groups [ids],
// fileId, fileName, line, lineAt }; a group: { id, at, name, order }
// (gone: 1 once deleted). (line: rounds or versions of one piece of work
// share it; lineAt orders them: see rvLineOf.) Each device keeps its copy, and changes go to Drive one by
// one, the latest change to each kept, as the Inbox's do.
const RV = {
  items: store.get('reviews', {}), groups: store.get('reviewGroups', {}), prefs: store.get('reviewPrefs', {}),
  pending: Object.assign({ items: {}, groups: {}, prefs: {} }, store.get('reviewsPending', {})),
  busy: null, timer: 0, loadedAt: 0, view: store.get('rvView', 'all'), sel: null,
  sort: store.get('rvSort', { k: 'due', d: 1 }), up: new Map(), tabs: store.get('rvTabs', []), edit: null, dtab: store.get('rvDetTab', 'details'),
  base: store.get('rvBase', 'all'), q: '', quiet: false,
};
const RV_KINDS_IDS = ['peer', 'editorial', 'colleague', 'student'];
const RV_KINDS = {
  peer: { name: 'Peer review', cls: 'pr' }, editorial: { name: 'Editorial', cls: 'ed' },
  colleague: { name: 'Feedback', cls: 'co' }, student: { name: 'Supervision', cls: 'st' },
};
// (The first tab's list: All reviews, a kind, or the Archive (its key
// 'done', as a draft's is); groups are tabs.)
if (!(RV.base === 'all' || RV.base === 'done' || RV_KINDS_IDS.includes(RV.base))) RV.base = 'all';
if (RV.view === 'done' || RV_KINDS_IDS.includes(RV.view)) RV.base = RV.view;
const RV_DEC = { '': 'Not decided', accept: 'Accept', minor: 'Minor revisions', major: 'Major revisions', reject: 'Reject', rr: 'Revise and resubmit', desk: 'Desk reject' };
const rvDecisions = kind => kind === 'peer' ? ['accept', 'minor', 'major', 'reject'] : kind === 'editorial' ? ['accept', 'minor', 'major', 'rr', 'reject', 'desk'] : [];
const rvJournal = kind => kind === 'peer' || kind === 'editorial';
// (Students' and colleagues' drafts share a folder.)
const rvFolderOf = kind => rvJournal(kind) ? kind : 'drafts';
// (Who a draft's marks are by, saved in its PDF: a referee or editor stays
// anonymous, "Reviewer"; on a student's or colleague's draft (Supervision,
// Feedback), you, by your account's name, or unsigned if it isn't known.)
const rvMarkAuthor = fileId => {
  const x = Object.values(RV.items).find(x => x && !x.gone && (x.fileId === fileId || (x.referees || []).some(r => r.fileId === fileId)));
  if (!x) return '';
  return rvJournal(x.kind) ? 'Reviewer' : rvMyName();
};
// (Your account's name, kept by the sign-in (pages/server.js) under its own key.)
const rvMyName = () => { try { return String(JSON.parse(localStorage.getItem('liblande.pages.userName')) || '').trim(); } catch (err) { return ''; } };
// Reviews: on or off for your account (prefs.json, so all your devices
// show it), and hidden on this device if you choose (a phone, say).
const reviewsAcct = () => !!store.get('reviewsOn', false);
const reviewsHere = () => store.get('reviewsHere', true) !== false;
const reviewsOn = () => reviewsAcct() && reviewsHere();
const rvLive = () => Object.values(RV.items).filter(x => !x.gone);
const rvGroups = () => Object.values(RV.groups).filter(g => !g.gone).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name)));
const rvToday = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const rvDueAt = x => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(x.due || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]).getTime() : null; };
// (Due within a week, or overdue, and not done.)
const rvSoon = x => { const t = rvDueAt(x); return !x.done && rvIsLatest(x) && t != null && t - rvToday() <= 7 * 86400000; };
// Rounds (a journal's) and versions (a student's or colleague's): drafts
// of one piece of work joined in a line, each with its own PDF, report,
// notes, due date and decision. They share x.line; x.lineAt orders them
// (when added, at first). The latest stands for the line: in the list,
// the counts and what's due.
const rvLineOrder = x => (x.lineAt != null ? x.lineAt : (x.added || 0));
function rvLineOf(x) {
  if (!x) return [];
  if (!x.line) return [x];
  return rvLive().filter(y => y.line === x.line).sort((a, b) => rvLineOrder(a) - rvLineOrder(b) || (a.added || 0) - (b.added || 0));
}
const rvLatest = x => { const l = rvLineOf(x); return l[l.length - 1] || x; };
const rvIsLatest = x => !x.line || rvLatest(x) === x;
const rvHeads = () => rvLive().filter(rvIsLatest);
const rvStepWord = kind => (rvJournal(kind) ? 'round' : 'version');
// (Its number in the line: a journal's round as written, if it is.)
const rvStepNo = x => (rvJournal(x.kind) && x.round ? x.round : String(rvLineOf(x).indexOf(x) + 1));
const rvStepChip = x => (rvJournal(x.kind) ? 'Round ' + rvStepNo(x) : 'v' + rvStepNo(x));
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
    files: x.fileId && !x.trashed ? [{ id: x.fileId, n: x.fileName || 'Draft.pdf', p: DRIVE_DIR.name + '/Reviews/' + rvFolderName(x.kind) + '/' + (x.fileName || 'Draft.pdf') }] : null,
  };
  prep(e);
  RV_CACHE.set(x.id, e);
  return e;
}
// (A key: the draft's id, then ~ and a referee's, for a referee's report.)
const rvIdOfKey = k => String(k).slice(RV_PRE.length).split('~')[0];
const rvByKey = k => {
  if (!String(k || '').startsWith(RV_PRE)) return null;
  const [id, rid] = String(k).slice(RV_PRE.length).split('~'), x = RV.items[id];
  if (!x || x.gone) return null;
  if (!rid) return rvEntry(x);
  const r = (x.referees || []).find(y => y.id === rid);
  return r && r.fileId && !x.trashed ? rvRefEntry(x, r) : null;
};
// A referee's report (editorial), read in the reader: the draft's, so its
// notes and its letter are beside it (Add to report puts a passage in the
// letter); kept apart as the draft is.
function rvRefEntry(x, r) {
  const k = RV_PRE + x.id + '~' + r.id, was = RV_CACHE.get(k);
  if (was && was.review === x && was.referee === r) return was;
  const e = {
    k, t: 'unpublished', review: x, referee: r, a: [], e: [], u: [],
    f: { title: r.label + ': ' + (x.title || 'Untitled draft'), year: '', note: rvNameText(x) },
    files: [{ id: r.fileId, n: r.fileName || 'Referee report.pdf', p: DRIVE_DIR.name + '/Reviews/Editorial/' + (r.fileName || 'Referee report.pdf') }],
  };
  prep(e);
  RV_CACHE.set(k, e);
  return e;
}
const rvTabTitle = x => [rvJournal(x.kind) ? (x.ms || x.name) : x.name, x.title || 'Untitled draft'].filter(Boolean).join(' \u00b7 ');
// (With a draft's report showing, Add to notes puts things in it: so named.)
const toNotesWord = () => (rpShown() ? 'Add to report' : 'Add to notes');
// A draft in a line, on its reader tab (or beside its title, the only one
// open): its round or version and a v, for the line's others.
const rvTabStep = (x, i) => rvLineOf(x).length > 1 ? '<button type="button" class="v-tab-rd" data-ptab-rd="' + i + '" aria-haspopup="menu" aria-expanded="false" title="Its ' + rvStepWord(x.kind) + 's">' + esc(rvStepChip(x)) + ICON.chev + '</button>' : '';
// The menu: each one (a tap opens it in this tab; New tab, or a
// Cmd-click, in a tab of its own); then New round (or version).
function rvTabRounds(x, btn, at) {
  if (RVM.el && RVM.el.id === 'rvRoundsMenu') { rvMenuClose(); return; }
  // (The tab itself kept, not its place: tabs closed or moved while the
  // menu is open, the round still goes in this one, or nowhere.)
  const tab = at != null ? PTABS.list[at] : null;
  const line = rvLineOf(x), word = rvStepWord(x.kind), Word = word[0].toUpperCase() + word.slice(1);
  const items = [{ head: x.title || 'Untitled draft' }].concat(line.map(y => {
    const pdf = y.fileId && !y.trashed, due = rvDueDate(y);
    return { k: y.id, icon: '<span class="rv-dot ' + (RV_KINDS[y.kind] || RV_KINDS.colleague).cls + '" aria-hidden="true"></span>', title: Word + ' ' + rvStepNo(y),
      sub: [!pdf ? 'No PDF' : '', y === rvLatest(y) && due ? 'due ' + due : '', y.decision && rvJournal(y.kind) ? RV_DEC[y.decision] : ''].filter(Boolean).join(' \u00b7 '),
      checked: y === x ? true : undefined, side: y !== x && pdf && !PTABS.list.some(t => t.fileId === y.fileId) ? 'New tab' : null };
  })).concat([{ k: '+new', icon: ICON.plus, title: 'New ' + word + '\u2026', sub: 'Its details from ' + word + ' ' + rvStepNo(rvLatest(x)) }]);
  rvMenu('rvRoundsMenu', Word + 's', items, btn, (k, side) => {
    if (k === '+new') { rvAddSheet(null, rvLatest(x)); return; }
    const y = RV.items[k];
    if (!y || y === x) return;
    if (!y.fileId || y.trashed) { toast(Word + ' ' + rvStepNo(y) + ' has no PDF.', 3000); return; }
    const e = rvEntry(y);
    if (side) { openPaper(e, e.files[0]); return; }
    const i = tab ? PTABS.list.indexOf(tab) : -1;
    if (tab && i < 0) return;
    replacePaperTab(e, e.files[0], i < 0 ? undefined : i);
  }, { btn, cls: 'rv-rounds-menu' });
}
const rvTabDot = x => '<span class="v-tab-rv ' + (RV_KINDS[x.kind] || RV_KINDS.colleague).cls + '" aria-hidden="true"></span>';
// Opened from Reviews: the reader over it, so Library (or Esc) comes back
// to Reviews.
function rvOpen(x) {
  if (x.trashed) { rvTrashedSay(x, rvOpen); return; }
  rvReaderFresh();
  const e = rvEntry(x);
  if (!e.files) { toast(RV.up.get(x.id) === 'Uploading\u2026' ? 'Its PDF is still uploading.' : 'This draft has no PDF.', 3000); return; }
  openPaper(e, e.files[0]);
}
// (Back from the reader: Reviews stays only if a draft was in front, or
// Reviews was asked for. Says whether it's there.)
function rvAfterReader() {
  if ($('#reviews').hidden) return false;
  if (!RV.toLib && (RV.back || (V.entry && V.entry.review))) return true;
  hideReviews();
  return false;
}
// To the reader from Reviews and back, as from the library: its switch
// slides, then its sidebar folds; back, the switch slides, then it opens.
function rvSideWidth() {
  const a = $('#rvAside');
  if (!motionOK() || tabletMQ.matches || app.classList.contains('side-collapsed') || !a) return 0;
  const r = a.getBoundingClientRect();
  return r.width > 40 ? Math.round(r.width) : 0;
}
async function rvSweep(opening) {
  const v = $('#viewer'), rv = $('#reviews'), w = rvSideWidth(), sw = $('.rv-switch');
  const on = $('.rv-switch .rv-th.on'), rd = $('#rvToReader');
  const full = w + 'px minmax(0, 1fr)', none = '0px minmax(0, 1fr)';
  if (opening) {
    v.style.visibility = 'hidden';
    let fold = null;
    try {
      await rvSlide(sw, on, rd);
      if (w) { fold = rv.animate({ gridTemplateColumns: [full, none] }, { duration: 200, easing: EASE, fill: 'forwards' }); await Promise.race([fold.finished.catch(() => {}), new Promise(r => setTimeout(r, 450))]); }
    } finally {
      v.style.visibility = '';
      requestAnimationFrame(() => { if (fold) fold.cancel(); });
    }
    return;
  }
  const hold = w ? rv.animate({ gridTemplateColumns: [none, none] }, { duration: 1, fill: 'forwards' }) : null;
  await rvSlide(sw, rd, on);
  if (hold) { hold.cancel(); rv.animate({ gridTemplateColumns: [none, full] }, { duration: 200, easing: EASE }); }
}
// A draft in the reader: marked so (no reading list, AI or Related); the
// first time it's opened here, its Report tab shown, and the first draft
// of all says once that drafts are kept apart from the library.
function rvBar() {
  const x = V.entry && V.entry.review && !$('#viewer').classList.contains('start') ? RV.items[V.entry.review.id] : null;
  $('#viewer').classList.toggle('rv-paper', !!x);
  if (rpAtBottom() && !RP.pop) { if (!x) { rpBottomOff(); closePeek(); } else if (RP.id !== x.id) rpMount($('#vPeekNotes')); }
  if (!x) return;
  if (sideOpen() && (SIDE.tab === 'info' || SIDE.tab === 'related')) showSideTab('report');
  const seen = store.get('rvSeen', []);
  if (seen.includes(x.id)) return;
  store.set('rvSeen', seen.concat(x.id).slice(-300));
  // (There as the draft opened, not opened by you: Escape is the paper's.)
  setTimeout(() => { if (V.entry && V.entry.review && V.entry.review.id === x.id) { rvShowSide('report'); SIDE.at = 0; } }, 0);
  if (!store.get('rvApartSaid', false)) {
    store.set('rvApartSaid', true);
    toast('Drafts you review stay out of your library: their notes and report are kept in Reviews.', 6000);
  }
}
/* ---- the report */
// A draft's report, in the reader's sidebar (its Report tab): what you
// send, apart from your notes (which are yours alone). Its sections by
// kind; each written as notes are, its pages "(p. 4)" taking you there.
// While it's open, Add to notes (a passage, a highlight, a comment) puts
// the passage here, under the heading last written under.
const RP = { id: null, host: null, eds: {}, timer: 0, last: null, range: null, pop: null, bottom: false };
// (The boxes: the report, and for a referee, what's for the editor only.)
function rpSections(kind) {
  const name = kind === 'editorial' ? 'Decision letter' : kind === 'peer' ? 'To the authors' : 'Your comments';
  return [['body', name, kind === 'editorial' ? 'To the author: the decision and what the referees found\u2026' : 'Your report\u2026']]
    .concat(kind === 'peer' ? [['editor', 'For the editor only', 'Confidential: not in what the authors see\u2026']] : []);
}
// (The headings a new report starts with, each with what goes under it.)
function rpHeads(kind) {
  if (kind === 'editorial') return [];
  const j = kind === 'peer';
  return [
    [j ? 'Summary' : 'Overall', j ? 'What the paper argues, and what you make of it\u2026' : 'What works, and what most needs doing\u2026'],
    [j ? 'Major comments' : 'Main comments', 'A point to a line; a passage added goes here\u2026'],
    [j ? 'Minor comments' : 'Smaller points', 'Typos, references, small fixes\u2026'],
  ];
}
// The report's text: one Markdown body. (One written before, in sections,
// is joined, each under its heading.)
const RP_OLD = { summary: ['Summary', 'Overall'], major: ['Major comments', 'Main comments'], minor: ['Minor comments', 'Smaller points'], letter: ['Decision letter', 'Decision letter'] };
function rpBody(x) {
  const r = x.report || {};
  if (typeof r.body === 'string') return r.body;
  return Object.keys(RP_OLD).filter(k => rpHasText(r[k])).map(k => (x.kind === 'editorial' && k === 'letter' ? '' : '## ' + RP_OLD[k][x.kind === 'peer' ? 0 : 1] + '\n\n') + String(r[k]).trim()).join('\n\n');
}
const rpText = (x, k) => k === 'body' ? rpBody(x) : String((x.report || {})[k] || '');
// (The body's parts: each heading, and what's under it.)
function rpChunks(md) {
  const out = [{ head: '', md: [] }];
  String(md || '').split('\n').forEach(line => {
    const m = /^#{1,6}\s+(.*)$/.exec(line);
    if (m) out.push({ head: m[1].trim(), md: [] }); else out[out.length - 1].md.push(line);
  });
  return out.map(c => ({ head: c.head, md: c.md.join('\n').trim() }));
}
const rpShown = () => !!(RP.host && RP.host.isConnected && RP.id && !RP.pop && !$('#viewer').hidden && (RP.host.id === 'vPeekNotes' ? rpAtBottom() : SIDE.tab === 'report' && sideOpen()));
// The report beside the page (the sidebar's Report tab) or below it (the
// split screen's place, as your notes can be): below where the page beside
// it would be too narrow, or where it's been moved, kept for the screen
// held this way, wide or tall. On a phone or an iPad held in the hand,
// always the sidebar.
const rpWhereKey = () => innerWidth > screenH() ? 'reportWhereWide' : 'reportWhereTall';
function rpWhere() {
  if (handheld()) return 'side';
  const chosen = store.get(rpWhereKey(), null);
  if (chosen === 'side' || chosen === 'bottom') return chosen;
  const w = $('#viewer').clientWidth || innerWidth;
  const side = Math.max(320, Math.min(store.get('notesSideW', 380), w * 0.5));
  return sidePhone() || w - side < 480 ? 'bottom' : 'side';
}
const rpAtBottom = () => !!(RP.bottom && !$('#vPeek').hidden);
// (Below the page: the panel your notes use there, showing the report.)
function rpBottom() {
  const panel = $('#vPeek');
  peekGone();
  if (panel.classList.contains('notes') && RN.where === 'bottom' && RN.ed) { rnFlush(); RN.ed = null; }
  PEEK.token++;
  PEEK.dest = null;
  panel.classList.add('notes');
  panel.setAttribute('aria-label', 'Report');
  $('#vPeekTitle').textContent = 'Report';
  $('#vPeekNotes').hidden = false;
  $('#vSplitBtn').setAttribute('aria-pressed', 'false');
  if (panel.hidden) {
    peekHeight(peekShare());
    peekIn();
  }
  RP.bottom = true;
  rpMount($('#vPeekNotes'));
  showBack();
  peekRoom();
  setTimeout(rnPressed, 0);
}
// (Gone from below the page: kept first.)
function rpBottomOff() {
  if (!RP.bottom) return;
  RP.bottom = false;
  if (RP.host && RP.host.id === 'vPeekNotes') { rpFlush(); RP.host = null; RP.eds = {}; }
}
// The report shown where it goes.
function rpOpen() {
  if (rpWhere() === 'bottom') { if (SIDE.tab === 'report' && sideOpen()) { showSideTab('pages'); toggleSide(false); } if (!rpAtBottom()) rpBottom(); return; }
  if (!sideOpen()) toggleSide(true);
  showSideTab('report');
}
// Beside the page, or below it (its toolbar's button): kept for the screen
// held this way.
function rpMove(to) {
  store.set(rpWhereKey(), to);
  rpFlush();
  if (to === 'bottom') {
    // (The sidebar back to its pages, and closed: opened again, it isn't the report.)
    if (SIDE.tab === 'report') { RP.host = null; showSideTab('pages'); if (sideOpen()) toggleSide(false); }
    rpBottom();
  } else {
    if (rpAtBottom()) { rpBottomOff(); closePeek(); }
    if (!sideOpen()) toggleSide(true);
    showSideTab('report');
  }
  const ed = RP.eds.body || Object.values(RP.eds)[0];
  if (ed) ed.focus({ preventScroll: true });
}
function rpMount(host, x0) {
  rpFlush();
  // (Popped out: the sidebar says so, the report stays in the window.)
  if (RP.pop && host !== RP.pop.body) { host.innerHTML = '<p class="v-side-note">The report is popped out. <button type="button" class="linkish" data-rp-back>Put it back</button></p>'; return; }
  const e = V.entry && V.entry.review ? rvByKey(V.entry.k) : null, x = x0 || (host.closest && host.closest('#rvDet') ? null : e && RV.items[e.review.id]);
  Object.assign(RP, { id: x ? x.id : null, host, eds: {}, last: null, range: null });
  if (!x) { host.innerHTML = '<p class="v-side-note">Only a draft you\u2019re reviewing has a report.</p>'; return; }
  const r = x.report || {}, j = rvJournal(x.kind);
  // (The round or version before it, if it's in a line.)
  const line = rvLineOf(x), prev = line[line.indexOf(x) - 1] || null;
  // (The notes' toolbar, for the section written in.)
  const fb = (k, title, icon) => '<button type="button" data-rp-fmt="' + k + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' + icon + '</button>';
  const fi = d => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
  const popped = RP.pop && host === RP.pop.body;
  // (In the reader: a button to move it below the page, or back beside it.)
  const at = host.id === 'vPeekNotes' ? 'bottom' : host.id === 'vSideBody' ? 'side' : null;
  const mv = at && !handheld() ? fb('move', RN_MOVE[at === 'bottom' ? 'side' : 'bottom'][0].replace('your notes', 'the report'), RN_MOVE[at === 'bottom' ? 'side' : 'bottom'][1]) : '';
  const go = (k, icon, label, title) => '<button type="button" class="rp-do" data-rp="' + k + '" title="' + esc(title) + '">' + icon + '<span>' + label + '</span></button>';
  let h = '<div class="rn-tools rp-fmt">' + NV_BAR(fb, fi) + '<span class="rn-state rp-state" aria-live="polite" data-ok>Saved</span>' +
    go('copy', ICON.copy, 'Copy', 'Copy the report: formatted (for email or Word) and as plain text (for a journal\u2019s form)') +
    go('pdf', ICON.download, 'PDF', 'The report as a PDF, to send or upload (never what\u2019s for the editor)') + '</div><div class="rp">';
  // (A later round or version: your last report on it, folded, read only;
  // a point ticked off as addressed (kept with that one, never copied).)
  if (prev && rpHasText(rpBody(prev))) h += '<details class="rp-prev"' + (RP.prevOpen ? ' open' : '') + '><summary>' + ICON.chev + '<span>Your ' + (rvStepWord(prev.kind) === 'round' ? 'round ' : 'feedback on version ') + esc(rvStepNo(prev)) + (rvStepWord(prev.kind) === 'round' ? ' report' : '') +
    (prev.decision && rvJournal(prev.kind) ? ' \u00b7 ' + esc(RV_DEC[prev.decision]) : '') + '</span></summary><div class="rp-prev-body notes-rich" data-rp-prev="' + esc(prev.id) + '"></div></details>';
  if (j) h += '<label class="rp-dec"><span>' + (x.kind === 'editorial' ? 'Decision' : 'Recommendation') + '</span><select data-rp-dec>' +
    [''].concat(rvDecisions(x.kind)).map(d => '<option value="' + d + '"' + ((x.decision || '') === d ? ' selected' : '') + '>' + esc(RV_DEC[d]) + '</option>').join('') + '</select></label>';
  if (x.kind === 'editorial') h += '<section class="rp-sec rp-referees" aria-label="Referees"></section>';
  rpSections(x.kind).forEach(([k, name, hint]) => {
    // (What's for the editor: copied from beside it, with the recommendation.)
    const own = k === 'editor' ? '<button type="button" class="btn quiet rp-h-btn" data-rp="copyEd" title="Copy what\u2019s for the editor: your recommendation and this">' + ICON.copy + '<span>Copy</span></button>' : '';
    h += '<section class="rp-sec rp-' + k + (k === 'editor' ? ' rp-private' : '') + '"><h4><span>' + esc(name) + '</span>' + own + '</h4><div class="rp-edit notes-rich" data-rp-sec="' + k + '" role="textbox" aria-multiline="true" aria-label="' + esc(name) + '" data-placeholder="' + esc(hint) + '"></div></section>';
  });
  h += '<section class="rp-sec rp-refs"></section>';
  if (rpDoc(x, false).empty) h += '<p class="rp-hint">While the report is open, Add to report (on a passage or a highlight) puts it here, with its page; a page after a quotation goes to its highlight.</p>';
  h += '</div>';
  // (As in your notes: the paper's highlights and comments, to insert, each
  // a point with its page; kept at the foot as the report scrolls.)
  // (And where the report is: moved, or popped out.)
  const place = popped || handheld() ? '' : mv + fb('pop', 'Pop out', POP_ICON);
  if (at || popped || place) h += '<div class="rp-ins">' + (at || popped ? '<div class="rn-marks rp-marks" hidden></div>' : '') + '<div class="rn-foot">' + place +
    (at || popped ? '<button type="button" class="linkish" data-rp-marks aria-expanded="false" title="Insert highlights, comments or corrections">Insert highlights or comments</button>' : '') + '</div></div>';
  RP.marks = null;
  host.innerHTML = h;
  rpPrevFill(host);
  host.querySelectorAll('[data-rp-sec]').forEach(ed => {
    const k = ed.dataset.rpSec;
    RP.eds[k] = ed;
    const md = rpText(x, k);
    noteEditor(ed, md, rpEdited);
    // (A new report: the kind's headings, a line under each to write on.)
    if (k === 'body' && !rpHasText(md) && rpHeads(x.kind).length) {
      ed.innerHTML = rpHeads(x.kind).map(([n, hint]) => '<h4>' + esc(n) + '</h4><p data-ph="' + esc(hint) + '"><br></p>').join('');
      nvEmpty(ed);
    }
    ed.addEventListener('input', () => ed.querySelectorAll('p[data-ph]').forEach(p => { if (p.textContent.trim()) p.removeAttribute('data-ph'); }));
    nvTagPages(ed);
    ed.addEventListener('focus', () => { RP.last = k; });
    ed.addEventListener('blur', ev => { if (!ciToField(ev)) nvTagPages(ed); rpFlush(); });
  });
  rpRenderRefs();
  rpRenderReferees();
  // (The style's formatter, if it isn't APA, fetched the first time.)
  citeLoad(rpStyle(x)).then(() => { if (RP.id === x.id) rpRenderRefs(); }, () => {});
}
const RP_CITE_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4c-3.5 4-3.5 12 0 16M16 4c3.5 4 3.5 12 0 16M10 12h4"/></svg>';
// Pop out: the report large, in a window over the reader; the sidebar's
// Report tab says where it is. Closed (Done or Esc), it's back in the sidebar.
function rpPopOut() {
  const x = RP.id && RV.items[RP.id];
  if (!x || RP.pop) return;
  rpFlush();
  const wrap = document.createElement('div');
  wrap.className = 'np-wrap rp-pop';
  wrap.innerHTML = '<div class="np-scrim" data-rp-popx></div><div class="np" role="dialog" aria-modal="true" aria-label="Report on ' + esc(x.title || 'the draft') + '">' +
    '<div class="np-head"><h2>Report<small>' + esc(x.title || '') + '</small></h2><button type="button" class="btn primary np-done" data-rp-popx title="Done (Esc)">Done</button></div>' +
    '<div class="rp-popbody"></div></div>';
  document.body.appendChild(wrap);
  const side = RP.host;
  RP.pop = { wrap, body: wrap.querySelector('.rp-popbody'), side, id: x.id };
  rpMount(RP.pop.body, x);
  if (side && side.isConnected && side !== RP.pop.body) rpMount(side, x);
  const ed = RP.eds.summary || Object.values(RP.eds)[0];
  if (ed) ed.focus();
}
function rpPopClose() {
  if (!RP.pop) return;
  rpFlush();
  const { wrap, side, id } = RP.pop;
  RP.pop = null;
  wrap.remove();
  RP.host = null;
  RP.eds = {};
  if (side && side.isConnected && side.closest('#rvDet')) rpMount(side, RV.items[id]);
  else if (side && side.isConnected && (side.id === 'vPeekNotes' ? rpAtBottom() : SIDE.tab === 'report')) rpMount(side);
}
document.addEventListener('keydown', ev => {
  if (RP.pop && ev.key === 'Escape' && !ciOpen() && !document.querySelector('.nv-linkbox')) { ev.preventDefault(); ev.stopPropagation(); rpPopClose(); }
}, true);
document.addEventListener('click', ev => {
  if (RP.pop && ev.target.closest('[data-rp-popx]')) { rpPopClose(); return; }
  if (ev.target.closest('[data-rp-back]')) rpPopClose();
});
function rpState(text) { const st = RP.host && RP.host.querySelector('.rp-state'); if (st) rnState(st, text); }
function rpEdited() {
  rpState('Edited');
  clearTimeout(RP.timer);
  RP.timer = setTimeout(rpFlush, 1200);
}
// (Kept with the draft in reviews.json: only the sections changed.)
function rpFlush() {
  clearTimeout(RP.timer);
  const x = RP.id && RV.items[RP.id];
  if (!x || !Object.keys(RP.eds).length) return;
  const r = Object.assign({}, x.report || {});
  let changed = false;
  Object.entries(RP.eds).forEach(([k, ed]) => {
    if (!ed.isConnected) return;
    const md = htmlToMd(ed).trim();
    // (Only the headings it started with: nothing written yet.)
    if (k === 'body' && typeof r.body !== 'string' && !rpHasText(md) && !rpHasText(rpBody(x))) return;
    if (md !== rpText(x, k).trim() || (k === 'body' && typeof r.body !== 'string')) {
      r[k] = md; changed = true;
      if (k === 'body') Object.keys(RP_OLD).forEach(o => delete r[o]);
    }
  });
  if (changed) rvSet(x, { report: r });
  rpState('Saved');
}
// Comments (in the reader's toolbar, and popped out): every comment in the
// PDF open in the reader, as it is now, each a point as Add to report puts
// it, in page order; then said once.
// The last round's report, read only: each point (and paragraph) a tap
// marks addressed, or not.
const rpAddrKey = el => String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);
function rpPrevFill(host) {
  const box = host.querySelector('[data-rp-prev]'), y = box && RV.items[box.dataset.rpPrev];
  if (!y) return;
  box.innerHTML = '<p class="rp-prev-hint">Tap a point to mark it addressed.</p>' + mdToHtml(rpBody(y));
  const done = new Set(y.addressed || []);
  box.querySelectorAll('li, p').forEach(el => {
    if ((el.tagName === 'P' && el.closest('li')) || el.classList.contains('rp-prev-hint')) return;
    if (!rpAddrKey(el)) return;
    el.classList.add('rp-pt');
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.classList.toggle('rp-addr', done.has(rpAddrKey(el)));
    el.setAttribute('aria-pressed', String(done.has(rpAddrKey(el))));
    el.title = 'Mark it addressed (or not)';
  });
  box.closest('details').addEventListener('toggle', ev => { RP.prevOpen = ev.target.open; });
  box.addEventListener('keydown', ev => { const el = ev.target.closest('.rp-pt'); if (el && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); rpPrevToggle(el); } });
}
function rpPrevToggle(el) {
  const box = el.closest('[data-rp-prev]'), y = box && RV.items[box.dataset.rpPrev];
  if (!y) return;
  const k = rpAddrKey(el), done = new Set(y.addressed || []), on = !done.has(k);
  if (on) done.add(k); else done.delete(k);
  rvSet(y, { addressed: [...done] });
  el.classList.toggle('rp-addr', on);
  el.setAttribute('aria-pressed', String(on));
}
const RP_CMT_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>';
// The panel at the report's foot: the paper's marks as it is now.
async function rpMarks() {
  const box = RP.host && RP.host.querySelector('.rp-marks'), btn = RP.host && RP.host.querySelector('[data-rp-marks]');
  if (!box) return;
  const open = box.hidden;
  box.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open || !V.doc) return;
  box.innerHTML = '<p class="nv-none">Reading the highlights\u2026</p>';
  const doc = V.doc;
  try {
    // (As they are now: those made since it was saved too.)
    const marks = ((await liveMarks(null)) || []).filter(m => m.text || m.note);
    let labels = null;
    try { labels = await doc.getPageLabels(); } catch (err) { labels = null; }
    if (!box.isConnected) return;
    RP.marks = { marks, labels, proof: true };
    box.innerHTML = marks.length ? nvMarksHTML(RP.marks, true) : '<p class="nv-none">No highlights or comments in this PDF yet.</p>';
  } catch (err) { if (box.isConnected) box.innerHTML = '<p class="nv-none">Couldn\u2019t read them: ' + esc(errText(err)) + '</p>'; }
}
function rpPutMarks(marks, labels, what) {
  marks.forEach(m => rpAddPassage(m.text || '', (labels && labels[m.page - 1]) || String(m.page), m.note, true));
  rpFlush();
  toast('Added ' + marks.length + ' ' + (what || 'comment' + (marks.length === 1 ? '' : 's')) + ' to the report', 2500);
}
// From Annotations (those shown): the report brought up, then each put in.
async function rpAddMarks(marks) {
  const x = V.entry && V.entry.review && RV.items[V.entry.review.id], doc = V.doc;
  if (!x || !marks.length) return;
  let labels = null;
  try { labels = await doc.getPageLabels(); } catch (err) { labels = null; }
  rvShowSide('report');
  for (let i = 0; i < 40 && RP.id !== x.id; i++) await new Promise(r => setTimeout(r, 50));
  if (RP.id !== x.id || V.doc !== doc) return;
  rpPutMarks(marks, labels);
}
// A passage (with its page), a comment, or both: a point in the comments,
// or a paragraph in the others. (many: one of several put in together,
// saved and said once, by the caller.)
function rpAddPassage(text, pg, note, many) {
  const x = RP.id && RV.items[RP.id];
  if (!x) return;
  pg = String(pg || '').trim().replace(/-+/g, '\u2013');
  // (A comment's paragraphs kept apart: paragraphs of their own, or lines
  // of one point.)
  note = String(note || '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  text = String(text || '').replace(/\s+/g, ' ').trim();
  if (!text && !note) return;
  const k = RP.last === 'editor' && RP.eds.editor ? 'editor' : 'body', ed = RP.eds[k];
  if (!ed) return;
  const at = pg ? ' (p. ' + pg + ')' : '';
  const q = text ? '\u201c' + text.replace(/[.,;:]+$/, '') + '\u201d' + at : '';
  // (Under a heading: the one written under last, or Major comments, or
  // the last; a point under a heading of comments or points.)
  const kids = [...ed.children], heads = kids.filter(n => /^H[1-6]$/.test(n.nodeName));
  let head = null;
  if (k === 'body' && heads.length) {
    const r0 = RP.range && ed.contains(RP.range.startContainer) ? RP.range.startContainer : null;
    const blk = r0 && kids.find(n => n === r0 || n.contains(r0));
    if (blk) head = heads.filter(h => kids.indexOf(h) <= kids.indexOf(blk)).pop() || null;
    if (!head) head = heads.find(h => /^(major|main)\b/i.test(h.textContent.trim())) || heads[heads.length - 1];
  }
  const end = head ? (kids.slice(kids.indexOf(head) + 1).find(n => /^H[1-6]$/.test(n.nodeName)) || null) : null;
  const point = head ? /comment|point/i.test(head.textContent) : k === 'body';
  const add = point ? ('1. ' + (q ? q + (note ? ': ' + note : '') : note + at)).replace(/\n/g, '\n   ') : q ? '> ' + q + (note ? '\n\n' + note.replace(/\n/g, '\n\n') : '') : (note + at).replace(/\n/g, '\n\n');
  const tmp = document.createElement('div');
  tmp.innerHTML = mdToHtml(add);
  // (Put after what's under the heading: an empty line taken, a list added to.)
  let prev = end ? end.previousElementSibling : ed.lastElementChild;
  if (prev && prev !== head && prev.nodeName === 'P' && !prev.textContent.trim()) { const p2 = prev.previousElementSibling; prev.remove(); prev = p2; }
  let last;
  if (point && prev && prev !== head && /^(UL|OL)$/.test(prev.nodeName) && tmp.firstElementChild && tmp.firstElementChild.nodeName === 'OL') {
    last = tmp.firstElementChild.firstElementChild;
    prev.appendChild(last);
  } else {
    const nodes = [...tmp.childNodes];
    nodes.forEach(n => ed.insertBefore(n, end));
    last = nodes.filter(n => n.nodeType === 1).pop();
  }
  nvEmpty(ed);
  nvTagPages(ed);
  if (many) return;
  rpFlush();
  if (last) { last = last.lastElementChild && last.nodeName !== 'LI' ? last.lastElementChild : last; last.scrollIntoView({ block: 'nearest' }); last.classList.add('rn-new'); setTimeout(() => last.classList.remove('rn-new'), 1400); }
  toast('Added to ' + (head ? head.textContent.trim() : k === 'editor' ? 'what\u2019s for the editor' : 'the report') + at, 2200);
}
// The report as text: formatted and plain, one copy; the authors' (or the
// person's), or what's for the editor (peer reviews).
const rpPlain = md => mdListLabels(notesPlain(String(md || ''))).replace(/^>\s?/gm, '').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?!\w)/g, '$1$2').replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, '$1');
// (A section with no words in it, an empty point, say, isn't in it.)
const rpHasText = md => /[\p{L}\p{N}]/u.test(rpPlain(String(md || '').replace(/^#{1,6}\s.*$/gm, '')));
function rpDoc(x, forEd) {
  const r = x.report || {};
  const head = forEd ? 'For the editor' : x.kind === 'peer' ? 'Referee report' : x.kind === 'editorial' ? 'Decision' : 'Comments';
  const plain = [], html = [];
  const line = (t, tag) => { plain.push(t); html.push('<' + tag + '>' + esc(t) + '</' + tag + '>'); };
  line(head + (x.title ? ': \u201c' + x.title + '\u201d' : ''), 'h3');
  const meta = rvJournal(x.kind) ? [x.name, x.ms ? 'manuscript ' + x.ms : '', x.round ? 'round ' + x.round : ''].filter(Boolean).join(', ') : '';
  if (meta) line(meta.charAt(0).toUpperCase() + meta.slice(1), 'p');
  // (A referee's recommendation goes to the editor; an editor's decision in the letter.)
  if (x.decision && (x.kind === 'editorial' ? !forEd : forEd)) line((x.kind === 'editorial' ? 'Decision: ' : 'Recommendation: ') + RV_DEC[x.decision], 'p');
  // (A heading with nothing under it isn't in it.)
  const parts = forEd ? [{ head: '', md: String(r.editor || '').trim() }] : rpChunks(rpBody(x));
  const kept = parts.filter(c => rpHasText(c.md));
  kept.forEach(c => {
    plain.push('');
    if (c.head) { plain.push(rpPlain(c.head)); html.push(mdToHtml('## ' + c.head)); }
    plain.push(rpPlain(c.md));
    // (Pages as words, not the reader's links to them.)
    html.push(htmlListTypes(mdToHtml(c.md)).replace(/<span class="pl"[^>]*>([^<]*)<\/span>/g, '$1'));
  });
  // (The works cited, in the report's style, hanging-indented.)
  const refs = forEd ? [] : rpRefs(x);
  if (refs.length) {
    plain.push('', 'References');
    html.push('<h4>References</h4>');
    refs.forEach(f => { plain.push(f.text); html.push('<p style="padding-left:2em;text-indent:-2em">' + f.html + '</p>'); });
  }
  return { plain: plain.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n', html: html.join('\n'), empty: !kept.length };
}
// Before a peer review's report leaves (copied, as a PDF, shared): what
// in it could tell the authors who wrote it, your own works cited and
// your name, said once for the words as they are, to go on or see where.
// (Only said: citing yourself is sometimes right.)
const RP_ANON = { ok: new Map(), again: null, x: null, name: '' };
function rpAnonNames() {
  const out = new Set();
  const me = typeof npMe === 'function' ? npMe() : '';
  if (me) out.add(me.split(',')[0].trim());
  const full = rvMyName();
  if (full) { out.add(full); const parts = full.split(/\s+/); out.add(parts[parts.length - 1]); }
  return [...out].filter(n => n.length > 2);
}
function rpAnonIssues(x, plain) {
  const out = [];
  let mine = new Set();
  try { mine = new Set(npList(npPick(npCfg(), 'mine')).map(e => e.k)); } catch (err) { /* none chosen */ }
  Object.values((x.report && x.report.cites) || {}).filter(s => s && mine.has(s.k)).slice(0, 4).forEach(s => {
    const a = (s.a && s.a[0] && s.a[0][0]) || '', y = (s.f && s.f.year) || 'n.d.';
    out.push({ say: 'Your own work, cited: ' + (a ? a + ' (' + y + '), ' : '') + '\u201c' + shortTitle((s.f && s.f.title) || s.k) + '\u201d', find: a });
  });
  // (Your name outside a citation: "Lande (2021)" is a work, cited as
  // anyone's; a name with no year, as signed or "my", is you.)
  const said = [];
  rpAnonNames().sort((a, b) => a.length - b.length).forEach(n => {
    if (said.some(m => n.includes(m))) return;
    const re = new RegExp('(^|[^\\p{L}])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}])(?!(?: et al\\.?)?,?\\s*\\(?\\d{4})', 'gu');
    const k = (plain.match(re) || []).length;
    if (k) said.push(n);
    if (k) out.push({ say: 'Your name, \u201c' + n + '\u201d' + (k > 1 ? ', ' + k + ' times' : ''), find: n, name: true });
  });
  return out;
}
// True: asked (again() runs on Continue); false: nothing to say, go on.
function rpAnonStop(x, again) {
  if (!x || x.kind !== 'peer') return false;
  const d = rpDoc(x, false);
  if (d.empty || RP_ANON.ok.get(x.id) === d.plain) return false;
  const l = rpAnonIssues(x, d.plain);
  if (!l.length) return false;
  Object.assign(RP_ANON, { again, x, plain: d.plain, find: (l.find(o => o.name) || l[0]).find });
  $('#rpAnonList').innerHTML = l.map(o => '<li>' + esc(o.say) + '</li>').join('');
  $('#rpAnonShow').hidden = !RP_ANON.find;
  $('#rpAnonAsk').showModal(); $('#rpAnonGo').focus();
  return true;
}
$('#rpAnonGo').addEventListener('click', () => {
  $('#rpAnonAsk').close();
  const f = RP_ANON.again;
  if (RP_ANON.x) RP_ANON.ok.set(RP_ANON.x.id, RP_ANON.plain);
  RP_ANON.again = null;
  if (f) f();
});
$('#rpAnonShow').addEventListener('click', async () => {
  $('#rpAnonAsk').close();
  const x = RP_ANON.x, find = RP_ANON.find;
  RP_ANON.again = null;
  if (!x || !find) return;
  // (Its report, open in the reader, at the first place it says so.)
  if (!(RP.id === x.id && !$('#viewer').hidden) && typeof rvOpen === 'function') await rvOpen(x);
  rvShowSide('report');
  setTimeout(() => rpShowPoint(find), 300);
});
function rpCopy(forEd, x, asked) {
  rpFlush();
  x = x ? RV.items[x.id] || x : RP.id && RV.items[RP.id];
  if (!x) return;
  if (!forEd && !asked && rpAnonStop(x, () => rpCopy(forEd, x, true))) return;
  const d = rpDoc(x, forEd);
  if (d.empty && !(forEd && x.decision)) { toast(forEd ? 'Nothing for the editor yet.' : 'The report is empty so far.', 2500); return; }
  copy(d.plain, forEd ? 'Copied what\u2019s for the editor' : 'Copied the report (formatted and plain)', d.html);
}
document.addEventListener('click', ev => {
  if (!RP.host || !RP.host.contains(ev.target)) return;
  if (rpRefereeClick(ev)) return;
  const fm = ev.target.closest('[data-rp-fmt]');
  if (fm && fm.dataset.rpFmt === 'pop') { rpPopOut(); return; }
  if (fm && fm.dataset.rpFmt === 'move') { rpMove(RP.host && RP.host.id === 'vPeekNotes' ? 'side' : 'bottom'); return; }
  if (fm) {
    const ed = RP.eds[RP.last] || Object.values(RP.eds)[0];
    if (!ed) return;
    if (document.activeElement !== ed) {
      ed.focus();
      const s = getSelection();
      s.removeAllRanges();
      if (RP.range && ed.contains(RP.range.startContainer)) s.addRange(RP.range);
      else { const rg = document.createRange(); rg.selectNodeContents(ed); rg.collapse(false); s.addRange(rg); }
    }
    nvCommand(ed, fm.dataset.rpFmt);
    return;
  }
  if (ev.target.closest('[data-rp-marks]')) { rpMarks(); return; }
  if (ev.target.closest('[data-np-insall]') && RP.marks) {
    const list = nvInsShown(RP.marks), k = nvInsKind(RP.marks), lb = RP.marks.labels;
    // (Corrections: under Minor corrections, as Annotations' To report.)
    if (k === 'pf') proofToReport(list, n => (lb && lb[n - 1]) || String(n));
    else rpPutMarks(list, lb, nvInsWhat(k, ' highlights and comments').trim());
    return;
  }
  const ins = ev.target.closest('[data-np-ins]');
  if (ins && RP.marks) {
    const m = RP.marks.marks[+ins.dataset.npIns], lb = RP.marks.labels;
    if (m && m.proof && nvInsKind(RP.marks) === 'pf') proofToReport([m], n => (lb && lb[n - 1]) || String(n));
    else if (m) rpAddPassage(m.text || '', (lb && lb[m.page - 1]) || String(m.page), m.note);
    return;
  }
  const b = ev.target.closest('[data-rp]');
  if (b) {
    const w = b.dataset.rp;
    if (w === 'pdf') rpPdf();
    else rpCopy(w === 'copyEd');
    return;
  }
  const pt = ev.target.closest('[data-rp-prev] .rp-pt');
  if (pt) { rpPrevToggle(pt); return; }
  const un = ev.target.closest('[data-rp-unref]'), x = RP.id && RV.items[RP.id];
  if (un && x) {
    const cites = Object.assign({}, (x.report && x.report.cites) || {});
    delete cites[un.dataset.rpUnref];
    rpSetReport(x, { cites });
    rpRenderRefs();
    toast('Out of the References (its citation in the text is left).', 3000);
    return;
  }
  const tag = ev.target.closest('.rp-edit .pl[data-pg]');
  if (tag) { const q = rpQuoteBefore(tag); if (q) rpGoMark(tag.dataset.pg, q); else rnGo(tag.dataset.pg); }
});
document.addEventListener('change', ev => {
  const s = ev.target.closest && ev.target.closest('[data-rp-dec]'), x = RP.id && RV.items[RP.id];
  if (s && x) { rvSet(x, { decision: s.value }); return; }
  const st = ev.target.closest && ev.target.closest('[data-rp-style]');
  if (st && x) {
    rpSetReport(x, { style: st.value });
    citeLoad(st.value).then(rpRenderRefs, () => toast('That style couldn\u2019t load: APA meanwhile.', 3000));
    rpRenderRefs();
  }
});
// (The report's buttons keep the caret where it was.)
document.addEventListener('mousedown', ev => { if (RP.host && RP.host.contains(ev.target) && ev.target.closest('[data-rp], [data-rp-fmt], [data-rp-unref]')) ev.preventDefault(); });
/* ---- works cited */
// Cite (app/citein.js): a work in your library, or one found online by
// the words typed (only those are sent, and only when you ask); its
// in-text citation put where you were writing, and the work in the
// report's References. The work is kept with the report, so one not in
// the library (or taken out of it later) is still there.
const RP_FIELDS = ['title', 'year', 'month', 'date', 'journal', 'booktitle', 'publisher', 'address', 'volume', 'number', 'pages', 'edition', 'series', 'chapter', 'school', 'institution', 'howpublished', 'note', 'doi', 'url', 'type'];
function rpSnap(e) {
  const f = {};
  RP_FIELDS.forEach(n => { if (e.f && e.f[n]) f[n] = String(e.f[n]); });
  return { k: e.k, t: e.t || 'misc', a: (e.a || []).map(n => n.slice()), e: (e.e || []).map(n => n.slice()), f, u: (e.u || []).slice(0, 1) };
}
// (One found online: through the library's copy if it has one.)
function rpSnapFound(c) {
  if (c.have) return rpSnap(c.have);
  const f = {};
  // (As the library shows its own: 91--101 with an en dash, and so on.)
  Object.keys(c.fields || {}).forEach(n => { if (n !== 'author' && c.fields[n]) f[n] = shownValue(String(c.fields[n])); });
  if (c.doi) f.doi = c.doi;
  const a = (c.people || []).map(p => { const [fam, giv] = String(p).split(','); return [String(fam || '').trim(), String(giv || '').trim()]; }).filter(p => p[0]);
  return { k: makeCiteKey(Object.assign({}, c.fields, { doi: c.doi || '' })), t: c.type || 'misc', a, e: [], f, u: f.url ? [f.url] : [] };
}
const RP_CITED = new Map();
function rpCited(s) {
  const id = JSON.stringify(s);
  let e = RP_CITED.get(id);
  if (!e) { e = { k: s.k, t: s.t, a: s.a || [], e: s.e || [], u: s.u || [], f: Object.assign({}, s.f) }; prep(e); RP_CITED.set(id, e); }
  return e;
}
const rpStyle = x => (x.report && x.report.style) || CITE.id;
// The References, in the report's style and its order.
function rpRefs(x) {
  const list = Object.values((x.report && x.report.cites) || {}).map(rpCited);
  return list.length ? citeList(list, rpStyle(x)) : [];
}
function rpRenderRefs() {
  const x = RP.id && RV.items[RP.id], box = RP.host && RP.host.querySelector('.rp-refs');
  if (!x || !box) return;
  const st = rpStyle(x), refs = rpRefs(x);
  const opts = [...OWN.list.map(s => [s.id, s.name]), ...CITE_COMMON.map(c => [c[0], c[1]])];
  [st, CITE.id].forEach(id => { if (!opts.some(o => o[0] === id)) opts.push([id, citeTitle(id)]); });
  box.innerHTML = '<h4>References</h4>' +
    '<label class="rp-dec rp-style"><span>Style</span><select data-rp-style>' + opts.map(([v, n]) => '<option value="' + esc(v) + '"' + (v === st ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' +
    (refs.length ? '<ol class="rp-reflist">' + refs.map(r => '<li><span class="rp-ref">' + r.html + '</span><button type="button" class="tb-btn rp-unref" data-rp-unref="' + esc(r.e.k) + '" aria-label="Take out of the References" title="Take out of the References">' + ICON.x + '</button></li>').join('') + '</ol>'
      : rpDoc(x, false).empty ? '<p class="rp-hint">Cite (\u2303\u2318C, or type (() puts a work\u2019s citation where you\u2019re writing, and the work here.</p>' : '');
}
function rpSetReport(x, changes) {
  rpFlush();
  x = RV.items[x.id] || x;
  return rvSet(x, { report: Object.assign({}, x.report || {}, changes) });
}
// (The section written in last, and where in it.)
document.addEventListener('selectionchange', () => {
  if (!RP.host || !RP.host.isConnected) return;
  const s = getSelection();
  if (!s.rangeCount) return;
  const ed = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
  const sec = ed && ed.closest && ed.closest('[data-rp-sec]');
  if (sec && RP.host.contains(sec)) { RP.range = s.getRangeAt(0).cloneRange(); RP.last = sec.dataset.rpSec; }
});
/* ---- the report as a PDF */
// The authors' report (never what's for the editor), as a PDF to send or
// upload: shared on an iPad, downloaded on a computer. No author is put
// in it, so a referee's stays anonymous.
const rpPdfName = x => ((x.kind === 'peer' ? 'Referee report' : x.kind === 'editorial' ? 'Decision letter' : 'Comments') + (x.title ? ' - ' + String(x.title).slice(0, 60) : '')).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
async function rpPdf(x, asked) {
  rpFlush();
  x = x ? RV.items[x.id] || x : RP.id && RV.items[RP.id];
  if (!x) return;
  if (!asked && rpAnonStop(x, () => rpPdf(x, true))) return;
  if (rpDoc(x, false).empty) { toast('The report is empty so far.', 2500); return; }
  let bytes;
  try { bytes = await rpPdfBytes(x); } catch (err) { toast('Couldn\u2019t make the PDF: ' + errText(err), 5000); return; }
  openIn(bytes, rpPdfName(x), 'application/pdf');
}
// A student's or colleague's draft to send back: the PDF with your marks
// (as now, saved or not), the report as its first page (if there's one).
const rpAnnotName = x => ('Comments on ' + (x.title ? String(x.title).slice(0, 60) : 'the draft')).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
async function rvDraftBytes(x) {
  if (V.file && V.file.id === x.fileId && V.bytes) {
    if (V.drawing) { await commitDrawing(); V.drawing = false; if (V.tool !== 'read') setTool(V.tool); }
    return (V.dirty || V.bmDirty) && V.doc ? realLines(await withBookmarks(await V.doc.saveDocument()), x.fileId) : V.bytes;
  }
  return getPdfBytes({ id: x.fileId, n: x.fileName || '' });
}
// (how: 'share', the share sheet (on the Mac too); 'download'; else as
// openIn does: the share sheet on touch, a download on the Mac.)
// (clean: the draft without your marks, the report still first.)
// (plain: the draft alone, as it is or clean, without the report.)
async function rpAnnotated(x, btn, how, clean, plain, asked) {
  rpFlush();
  x = x ? RV.items[x.id] || x : RP.id && RV.items[RP.id];
  if (!x) return;
  if (!plain && !asked && rpAnonStop(x, () => rpAnnotated(x, btn, how, clean, plain, true))) return;
  if (!x.fileId) { toast('This draft has no PDF.', 2500); return; }
  if (btn) btn.disabled = true;
  const t0 = performance.now();
  try {
    let bytes = await rvDraftBytes(x);
    if (clean) bytes = (await cleanPdf(bytes)).bytes;
    const out = plain || rpDoc(x, false).empty ? bytes : await frontPagesPdf(await rpPdfBytes(x), bytes, x.title || '');
    const base = plain ? (x.fileName || rvTitleOf(x.title) + '.pdf').replace(/(\.pdf)?$/i, '.pdf') : rpAnnotName(x);
    const name = clean ? base.replace(/\.pdf$/i, ' (clean).pdf') : base;
    // (As prepareShare: soon enough after the click, the share sheet at
    // once; else "ready", whose click opens it.)
    // (Its message, and an email's subject: "Comments on" its title.)
    if (how === 'share') {
      const words = 'Comments on ' + (x.title ? '\u201c' + x.title + '\u201d' : name.replace(/\.pdf$/i, ''));
      const mail = { subject: words, text: words, note: 'Downloading ' + name + '; \u201c' + words + '\u201d is copied, for the message.' };
      RP.lastShare = mail;
      const ready = () => showReady('Ready', name, 'Share', () => openIn(out, name, null, null, mail), null);
      if (performance.now() - t0 < (window.LIBLANDE_SHARE_WAIT == null ? 800 : window.LIBLANDE_SHARE_WAIT)) openIn(out, name, null, null, mail, ready); else ready();
    }
    else if (how === 'download') openIn(out, name, 'application/pdf', null, 'download');
    else openIn(out, name, 'application/pdf');
  } catch (err) { toast((plain ? 'Couldn\u2019t get its PDF: ' : 'Couldn\u2019t make the annotated PDF: ') + errText(err), 5000); }
  finally { if (btn) btn.disabled = false; }
}
// (The PDF's own fonts write Western European letters, and the quotation
// marks and dashes: others lose their accents, or become "?".)
const RP_WIN = '\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178';
// (Hyphens, dashes and spaces it lacks, as ones it has.)
const RP_LIKE = { '\u2010': '-', '\u2011': '-', '\u2012': '\u2013', '\u2015': '\u2014', '\u2212': '-', '\u2032': '\'', '\u2033': '"', '\u2009': ' ', '\u200a': ' ', '\u202f': ' ', '\u2002': ' ', '\u2003': ' ' };
const rpWin = s => [...String(s)].map(ch => {
  const c = ch.charCodeAt(0);
  if ((c >= 32 && c < 127) || (c >= 160 && c < 256) || RP_WIN.includes(ch)) return ch;
  if (c < 32) return ' ';
  if (RP_LIKE[ch]) return RP_LIKE[ch];
  const b = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return b && b.charCodeAt(0) < 256 ? b : '?';
}).join('');
// Blocks from the report's HTML: { runs: [{ t, b, i }], size, indent, hang, bullet, before }.
// (How many lists a list is in.)
const rpDepth = n => { let d = 0; for (let p = n.parentElement; p; p = p.parentElement) if (/^(OL|UL)$/.test(p.nodeName)) d++; return d; };
function rpBlocks(html) {
  const body = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html').body, out = [];
  const runs = (n, b, i, acc) => {
    n.childNodes.forEach(c => {
      if (c.nodeType === 3) { acc.push({ t: c.data.replace(/\s+/g, ' '), b, i }); return; }
      if (c.nodeType !== 1 || /^(UL|OL)$/.test(c.nodeName)) return;
      if (c.nodeName === 'BR') { acc.push({ t: '\n', b, i }); return; }
      runs(c, b || /^(B|STRONG)$/.test(c.nodeName), i || /^(I|EM)$/.test(c.nodeName), acc);
    });
    return acc;
  };
  const walk = (n, indent, quote) => [...n.children].forEach(c => {
    const nm = c.nodeName;
    if (nm === 'H3' || nm === 'H1' || nm === 'H2') out.push({ runs: runs(c, true, false, []), size: 15, before: out.length ? 14 : 0, indent });
    else if (/^H[4-6]$/.test(nm)) out.push({ runs: runs(c, true, false, []), size: 12, before: 14, indent });
    else if (nm === 'UL' || nm === 'OL') [...c.children].forEach((li, j) => {
      out.push({ runs: runs(li, false, quote, []), indent: indent + 18, bullet: nm === 'OL' ? listLabel((parseInt(c.getAttribute('start'), 10) || 1) + j, rpDepth(c)) : '\u2022', before: 4 });
      [...li.children].filter(k => /^(UL|OL)$/.test(k.nodeName)).forEach(k => walk({ children: [k] }, indent + 18, quote));
    });
    else if (nm === 'BLOCKQUOTE') walk(c, indent + 18, quote);
    else out.push({ runs: runs(c, false, quote, []), indent, hang: /text-indent/.test(c.getAttribute('style') || '') ? 24 : 0, before: 6 });
  });
  walk(body, 0, false);
  return out.filter(b => b.runs.some(r => r.t.trim()));
}
const rpPdfBytes = x => htmlPdfBytes(rpDoc(x, false).html, rpDoc(x, false).plain.split('\n')[0]);
// Plain HTML (headings, paragraphs, lists, bold and italic) as Letter
// pages in Times: the report, and Print or export's comments and notes.
async function htmlPdfBytes(html, title) {
  // (Nothing in its properties says what made it, or when (a date gives
  // your time zone): a referee's report isn't told apart by them.)
  const P = await loadPdfLib(), doc = await P.PDFDocument.create({ updateMetadata: false });
  const F = {
    r: await doc.embedFont(P.StandardFonts.TimesRoman), b: await doc.embedFont(P.StandardFonts.TimesRomanBold),
    i: await doc.embedFont(P.StandardFonts.TimesRomanItalic), bi: await doc.embedFont(P.StandardFonts.TimesRomanBoldItalic),
  };
  const W = 612, H = 792, M = 72, pages = [];
  let page = null, y = 0;
  const newPage = () => { page = doc.addPage([W, H]); pages.push(page); y = H - M; };
  newPage();
  rpBlocks(html).forEach(blk => {
    const sz = blk.size || 11, ld = Math.round(sz * 1.4), left = M + (blk.indent || 0), hang = blk.hang || 0;
    const toks = [];
    blk.runs.forEach(r => {
      const f = F[r.b && r.i ? 'bi' : r.b ? 'b' : r.i ? 'i' : 'r'];
      String(r.t).split(/(\n| +)/).forEach(w => { if (w) toks.push(w === '\n' ? { br: true } : / /.test(w) && !w.trim() ? { t: ' ', f, sp: true } : { t: rpWin(w), f }); });
    });
    if (y < H - M) y -= blk.before || 0;
    let line = [], lw = 0, first = true;
    const put = () => {
      while (line.length && line[line.length - 1].sp) line.pop();
      if (y - ld < M) newPage();
      const base = y - sz;
      let at = left + (first ? 0 : hang);
      if (first && blk.bullet) page.drawText(blk.bullet, { x: left - 14, y: base, size: sz, font: F.r });
      line.forEach(t => { if (!t.sp) page.drawText(t.t, { x: at, y: base, size: sz, font: t.f }); at += t.f.widthOfTextAtSize(t.t, sz); });
      y -= ld;
      line = []; lw = 0; first = false;
    };
    toks.forEach(t => {
      if (t.br) { put(); return; }
      const w = t.f.widthOfTextAtSize(t.t, sz), room = W - M - left - (first ? 0 : hang);
      if (t.sp && !line.length) return;
      if (!t.sp && lw + w > room && line.some(o => !o.sp)) { put(); }
      if (t.sp && !line.length) return;
      line.push(t); lw += w;
    });
    if (line.length) put();
  });
  if (pages.length > 1) pages.forEach((p, i) => { const s = String(i + 1); p.drawText(s, { x: (W - F.r.widthOfTextAtSize(s, 9)) / 2, y: M / 2, size: 9, font: F.r }); });
  if (title) doc.setTitle(title);
  return doc.save();
}

/* ---- points and their marks */
// A point quoting a highlight is tied to it both ways, by its words: a
// point's page goes to the highlight on it (or the page, if there's none);
// a highlight quoted in the report has In report on its toolbar.
const rpKey = s => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
function rpHas(hay, text) {
  const k = rpKey(text).slice(0, 60);
  return k.length >= 12 && rpKey(hay).includes(k);
}
const RP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 4.5H6.5a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-2"/><rect x="8.5" y="3" width="7" height="3" rx="1"/><path d="M9 11.5l1.5 1.5 2.5-2.5M9 17h6"/></svg>';
function rpPointFor(text) {
  const x = V.entry && V.entry.review && RV.items[V.entry.review.id];
  if (!x || !text) return null;
  return rpSections(x.kind).map(s => s[0]).find(k => rpHas(rpText(x, k), text)) || null;
}
function rpShowPoint(text) {
  const k = rpPointFor(text);
  if (!k) return;
  rvShowSide('report');
  const ed = RP.eds[k];
  if (!ed) return;
  const all = [...ed.querySelectorAll('li, p, blockquote')].filter(n => rpHas(n.textContent, text));
  const el = all.find(n => !all.some(m => m !== n && n.contains(m))) || ed;
  el.scrollIntoView({ block: 'center' });
  el.classList.remove('rn-new'); void el.offsetWidth; el.classList.add('rn-new');
  setTimeout(() => el.classList.remove('rn-new'), 1600);
}
// (The quotation a page belongs to: the last before it in its line.)
function rpQuoteBefore(tag) {
  const blk = tag.closest('li, p, blockquote, div') || tag.parentElement, rg = document.createRange();
  rg.setStart(blk, 0);
  rg.setEndBefore(tag);
  const m = /\u201c([^\u201d]+)\u201d[^\u201c]*$/.exec(rg.toString());
  return m ? m[1] : '';
}
// The highlight (or underline) on a page whose words are these: one
// marked here, or one in the PDF.
async function rpMarkEl(n, quote) {
  const page = await V.doc.getPage(n), items = await textItems(page), idx = n - 1;
  const words = qp => { try { return quoteText(textInQuads(items, qp)); } catch (err) { return ''; } };
  const same = t => t && (rpHas(t, quote) || rpHas(quote, t));
  for (const ed of V.ui ? [...V.ui.getEditors(idx)] : []) {
    if (ed.deleted || !ed.div || !ed.div.isConnected || !ed.div.classList.contains('highlightEditor')) continue;
    let s = null;
    try { s = ed.serialize(false); } catch (err) { s = null; }
    if (s && s.quadPoints && same(words(s.quadPoints))) return ed.div;
  }
  const pv = V.viewer && V.viewer.getPageView(idx);
  if (!pv || !pv.div) return null;
  for (const a of await page.getAnnotations()) {
    if (!a.quadPoints || !same(words(a.quadPoints))) continue;
    const el = pv.div.querySelector('.annotationLayer [data-annotation-id="' + CSS.escape(a.id) + '"]');
    if (el && el.offsetParent !== null) return el;
  }
  return null;
}
async function rpGoMark(pg, quote) {
  await rnGo(pg);
  const n = await rnPageOf(String(pg));
  if (!n || !V.doc) return;
  for (let i = 0; i < 12; i++) {
    const el = await rpMarkEl(n, quote).catch(() => null);
    if (el) {
      el.scrollIntoView({ block: 'center' });
      el.classList.remove('rp-mark-flash'); void el.offsetWidth; el.classList.add('rp-mark-flash');
      setTimeout(() => el.classList.remove('rp-mark-flash'), 1800);
      return;
    }
    await new Promise(r => setTimeout(r, 150));
  }
}

// Report or notes, for a draft.
function rvShowSide(tab) {
  if (tab === 'notes') { toggleReaderNotes(); return; }
  if (tab === 'report') { rpOpen(); return; }
  if (!sideOpen()) toggleSide(true);
  showSideTab(tab);
}
function rvStore() { store.set('reviews', RV.items); store.set('reviewGroups', RV.groups); store.set('reviewPrefs', RV.prefs); store.set('reviewsPending', RV.pending); }
// (What's kept in reviews.json and merged by time: drafts, groups, and
// Reviews' settings, the same on every device.)
const RV_MAPS = ['items', 'groups', 'prefs'];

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
  if (!RV_MAPS.some(k => Object.keys(sent[k] || {}).length)) return;
  RV.pending = { items: {}, groups: {}, prefs: {} };
  rvStore();
  RV.busy = callServer('putReviews', sent).then(r => { if (rvMerge(r)) rvRender(); }, () => {
    // (Not sent: kept, unless changed again meanwhile.)
    RV_MAPS.forEach(k => Object.entries(sent[k] || {}).forEach(([id, x]) => { if (!RV.pending[k][id] || RV.pending[k][id].at < x.at) RV.pending[k][id] = x; }));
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
  RV_MAPS.forEach(k => Object.entries(r[k] || {}).forEach(([id, x]) => {
    if (!x || typeof x !== 'object') return;
    const mine = RV[k][id];
    if (RV.pending[k][id] && (!mine || mine.at >= (x.at || 0))) return;
    if (!mine || (mine.at || 0) < (x.at || 0)) { RV[k][id] = Object.assign({}, x, { id }); changed = true; }
  }));
  if (changed) { rvStore(); const b = $('#rvTrashBox'); if (b) b.checked = rvArchiveTrash(); }
  return changed;
}
function rvLoad(force) {
  if (!gs || !reviewsOn() || (!force && Date.now() - RV.loadedAt < 60 * 1000)) return Promise.resolve();
  RV.loadedAt = Date.now();
  return callServer('getReviews', force ? '' : RV.stamp).then(r => { if (rvMerge(r)) rvRender(); RV.stamp = (r && r.stamp) || ''; rvSendSoon(); }, () => { RV.loadedAt = 0; });
}

/* ---- on or off: for your account, and on this device */
// Settings' rows as things are.
function rvSettingsRows() {
  $('#reviewsBox').checked = reviewsAcct();
  $('#rvHereBox').checked = reviewsHere();
  $('#rvHereRow').hidden = !reviewsAcct();
  $('#rvTrashRow').hidden = !reviewsAcct();
  $('#rvTrashBox').checked = rvArchiveTrash();
}
// For your account. Turned on here, it shows here too; from another
// device (other), it's only taken in.
function rvSetAcct(on, other) {
  // (Turned on for the first time: new, with a dot till it's first opened,
  // and a glow once it's in view.)
  if (on && !reviewsAcct()) store.set('rvNew', true);
  store.set('reviewsOn', on);
  if (!other) {
    sendPrefs({ reviews: on });
    if (on) store.set('reviewsHere', true);
  }
  rvSettingsRows();
  rvSwitch();
  if (reviewsOn()) rvLoad(true);
  if (on && store.get('rvNew', false)) rvGlowSoon();
}
// The new side of the switch: slides in and glows (three times), once it
// can be seen (not under Settings); see style.css.
function rvGlowSoon() {
  clearTimeout(rvGlowSoon.t);
  const b = $('#reviewsBtn');
  if (!b || b.hidden || !store.get('rvNew', false)) return;
  if (!$('#setup').hidden || !$('#viewer').hidden) { rvGlowSoon.t = setTimeout(rvGlowSoon, 400); return; }
  b.classList.remove('rv-glow');
  void b.offsetWidth;
  b.classList.add('rv-glow');
  b.addEventListener('animationend', function end(ev) {
    if (ev.animationName !== 'rvGlow') return;
    b.classList.remove('rv-glow');
    b.removeEventListener('animationend', end);
  });
}
function rvSetHere(on) {
  store.set('reviewsHere', on);
  rvSettingsRows();
  rvSwitch();
  if (on) rvLoad(true);
  else toast('Reviews hidden on this device', 6000, { label: 'Undo', run: () => rvSetHere(true) });
}
// Your account's choice, read on opening, on Refresh and on coming back
// after a minute away. Never made yet: this device's own is saved for the
// account (from before Reviews followed your account), or, if it's off,
// you're asked once.
function rvPrefs(prefs) {
  if (!prefs || typeof prefs !== 'object') return;
  const acct = prefs.reviews;
  if (typeof acct !== 'boolean') {
    if (reviewsAcct()) sendPrefs({ reviews: true });
    else rvAskSoon();
    return;
  }
  if (acct === reviewsAcct()) return;
  // (Turned off on another device while you're in Reviews here: taken in
  // next time, rather than closing it under you.)
  if (!acct && !$('#reviews').hidden) return;
  rvSetAcct(acct, true);
  if (acct && reviewsHere()) toast('Reviews turned on from another device', 8000, { label: 'Hide here', run: () => rvSetHere(false) });
}
// Offered until decided (Turn on, or Not now, saved for your account): a
// dashed third side of the switch, + Reviews, once the library's showing
// (not over setup, the tour or a paper); a tap on it says what it is.
function rvAskSoon() {
  if (store.get('rvAsked', false) || rvAskSoon.t || !$('#rvOffer').hidden) return;
  rvAskSoon.t = setTimeout(function go() {
    if ((TOUR && TOUR.on) || !$('#setup').hidden || !$('#viewer').hidden || !ENTRIES.length) { rvAskSoon.t = setTimeout(go, 5000); return; }
    rvAskSoon.t = 0;
    if (!reviewsAcct() && !store.get('rvAsked', false)) $('#rvOffer').hidden = false;
  }, 3000);
}
function rvAskDone() {
  store.set('rvAsked', true);
  clearTimeout(rvAskSoon.t); rvAskSoon.t = 0;
  rvOfferCard(false);
  $('#rvOffer').hidden = true;
}
// The card under + Reviews: what it is, Not now and Turn on.
function rvOfferCard(open) {
  const card = $('#rvAsk'), btn = $('#rvOffer');
  card.hidden = !open;
  btn.setAttribute('aria-expanded', String(!!open));
  if (!open) return;
  const r = btn.getBoundingClientRect(), w = card.offsetWidth;
  const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - 44));
  card.style.left = left + 'px';
  card.style.top = (r.bottom + 10) + 'px';
  card.style.setProperty('--tip', Math.round(r.left + r.width / 2 - left - 5) + 'px');
  $('#rvAskOn').focus();
}

/* ---- the switch */
// (The third side, with a count of the drafts due within a week.)
function rvSwitch() {
  const on = reviewsOn(), n = rvLive().filter(rvSoon).length;
  ['#reviewsBtn', '#vReviews'].forEach(s => { const b = $(s); if (b) b.hidden = !on; });
  ['#reviewsCt', '#rvReviewsCt', '#vReviewsCt'].forEach(s => { const ct = $(s); if (ct) ct.textContent = on && n ? String(n) : ''; });
  const lbl = n ? 'Reviews (' + n + ' due within a week)' : 'Reviews';
  ['#reviewsBtn', '#vReviews'].forEach(s => { const b = $(s); if (b) { b.title = lbl; b.setAttribute('aria-label', lbl); } });
  $('#reviewsBtn').classList.toggle('rv-new', on && store.get('rvNew', false));
  if (on && !$('#rvOffer').hidden) rvAskDone();
  if (!on && !$('#reviews').hidden) hideReviews();
}
function showReviews() {
  if (!reviewsOn()) return;
  const v = $('#reviews');
  v.hidden = false;
  document.documentElement.classList.add('rv-open');
  // (Notes or a report written in the reader meanwhile: drawn again.)
  $('#rvDet').dataset.tab = '';
  // (Opened once: no longer new.)
  if (store.get('rvNew', false)) { store.set('rvNew', false); rvSwitch(); }
  // (Its sidebar as the library's left it; the list first on a phone.)
  v.dataset.view = 'list';
  v.classList.remove('side-open');
  rvSyncSide();
  rvRender();
  rvLoad();
  // (The list takes the keys: Up and Down, Return to read.)
  $('#rvList').focus({ preventScroll: true });
}
function hideReviews() {
  rvMenuClose();
  rvReaderFresh();
  $('#reviews').hidden = true;
  document.documentElement.classList.remove('rv-open');
}
// (One slide, as back to the library: Reviews' own switch, once it's there.)
async function rvFromReader() {
  // (Reviews under the reader as it goes, its sidebar sweeping open.)
  RV.back = true;
  if ($('#reviews').hidden) showReviews();
  try { await closeReader(); } finally { RV.back = false; }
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

// Library and Reviews, one for the other: while the switch's thumb
// slides, the sidebar's lists and the main list go out the way it goes
// (Reviews is to the right of Library), a short way and fading; the
// other's come in from the other side. (Not with less motion asked for.)
const RV_LIB_PANES = () => [$('#groups'), $('#list'), $('#detail')];
const RV_PANES = () => [$('#rvSide'), $('#reviews .rv-main')];
function rvPanesOut(els, dir) {
  if (!motionOK()) return [];
  return els.filter(el => el && el.offsetParent !== null).map(el => el.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-24 * dir}px)`, opacity: 0 }],
    { duration: 240, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' }));
}
function rvPanesIn(els, dir) {
  if (!motionOK()) return;
  els.filter(el => el && el.offsetParent !== null).forEach(el => el.animate([{ transform: `translateX(${24 * dir}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: EASE }));
}
// (The ones gone out put back, once hidden.)
const rvPanesBack = out => out.forEach(a => a.cancel());

/* ---- the list */
// The list's columns, as the library's: Title always; the rest chosen in
// the menu at the end of the headings (or a right-click or long press on
// them), kept on this device for wide and narrower screens; their widths
// dragged at a heading's edge.
const RV_COLS = {
  title: { name: 'Title' },
  name: { name: 'Name', w: 'minmax(100px, 18%)' },
  kind: { name: 'Kind', w: '112px' },
  due: { name: 'Due', w: '110px' },
  decision: { name: 'Decision', w: '140px' },
  added: { name: 'Added', w: '86px' },
  ms: { name: 'Manuscript', w: '120px' },
  groups: { name: 'Groups', w: 'minmax(80px, 14%)' },
};
const RV_COL_DEFAULT = { wide: ['title', 'name', 'kind', 'due', 'decision'], narrow: ['title', 'name', 'due'] };
function rvCols() {
  const c = store.get('rvColumns.' + colLayout(), null);
  const list = Array.isArray(c) && c.includes('title') ? c : RV_COL_DEFAULT[colLayout()];
  return Object.keys(RV_COLS).filter(k => list.includes(k));
}
let rvColWidths = store.get('rvColWidths', {});
function rvApplyCols() {
  const tracks = [coarseMQ.matches ? '34px' : '30px'].concat(rvCols().map(k => k === 'title' ? 'minmax(0, 1fr)' : rvColWidths[k] ? rvColWidths[k] + 'px' : RV_COLS[k].w), ['26px']);
  $('#rvList').style.setProperty('--cols', tracks.join(' '));
}
function rvSetCols(list) {
  store.set('rvColumns.' + colLayout(), list);
  rvRenderList();
}
// (The columns menu: the library's, with Reviews' columns.)
function rvColMenu(x, y) {
  closeColMenu();
  const on = new Set(rvCols()), box = document.createElement('div');
  box.className = 'col-menu';
  box.id = 'colMenu';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Columns');
  box.innerHTML = '<h4>Columns</h4>' + Object.keys(RV_COLS).map(k => '<label class="' + (k === 'title' ? 'off' : '') + '"><input type="checkbox" data-col-toggle="' + k + '"' + (on.has(k) ? ' checked' : '') + (k === 'title' ? ' disabled' : '') + '>' + esc(RV_COLS[k].name) + '</label>').join('') +
    '<button type="button" class="linkish" id="colReset">Back to the usual columns</button>';
  document.body.appendChild(box);
  const w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w + 20)) + 'px';
  box.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, y + 6)) + 'px';
  box.addEventListener('change', ev => {
    const c = ev.target.closest('[data-col-toggle]');
    if (!c) return;
    const k = c.dataset.colToggle, now = rvCols();
    rvSetCols(c.checked ? now.concat(now.includes(k) ? [] : [k]) : now.filter(z => z !== k));
  });
  box.querySelector('#colReset').addEventListener('click', () => { store.set('rvColumns.' + colLayout(), null); rvRenderList(); rvColMenu(x, y); });
}
const rvAddedText = x => { if (!x.added) return ''; const d = new Date(x.added); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const rvGroupNames = x => rvGroups().filter(g => (x.groups || []).includes(g.id)).map(g => g.name).join(', ');
const rvShown = () => rvShownIn(RV.view);
// (A line's latest for each line, as the view and the search have them.)
function rvShownIn(v) {
  let list = rvHeads().filter(x => v === 'done' ? !!x.done : !x.done);
  if (RV_KINDS[v]) list = list.filter(x => x.kind === v);
  // (The search: words in its title, whose it is, its number, its kind;
  // any of a line's drafts, the line shown.)
  const q = norm(RV.q || '').trim();
  if (q) list = list.filter(x => rvLineOf(x).some(y => rvMatch(y, q)));
  else if (v.startsWith('g:')) list = list.filter(x => (x.groups || []).includes(v.slice(2)));
  const { k, d } = RV.sort;
  const val = x => k === 'due' ? (rvDueAt(x) ?? Infinity) : k === 'kind' ? Object.keys(RV_KINDS).indexOf(x.kind) : k === 'decision' ? Object.keys(RV_DEC).indexOf(x.decision || '') : k === 'added' ? (x.added || 0) : k === 'file' ? (x.fileId && !x.trashed ? 0 : 1) : k === 'groups' ? rvGroupNames(x).toLowerCase() || '\uffff' : String(x[k] || '').toLowerCase();
  return list.sort((a, b) => { const p = val(a), q = val(b); return (p < q ? -1 : p > q ? 1 : (b.added || 0) - (a.added || 0)) * d; });
}
const rvMatch = (x, q) => q.split(/\s+/).every(w => norm([x.title, x.name, x.ms, x.abstract, (RV_KINDS[x.kind] || {}).name].join(' ')).includes(w));
// The rows as shown: each line's latest, and under it, unfolded (or one
// of them found by the search), the line's earlier ones, latest first.
const RV_OPEN = new Set(store.get('rvOpenLines', []));
function rvRows() {
  const q = norm(RV.q || '').trim(), out = [];
  rvShown().forEach(x => {
    out.push(x);
    const line = rvLineOf(x);
    if (line.length > 1 && (RV_OPEN.has(x.line) || (q && line.slice(0, -1).some(y => rvMatch(y, q))))) out.push(...line.slice(0, -1).reverse());
  });
  return out;
}
function rvFoldLine(line, open) {
  if (open == null) open = !RV_OPEN.has(line);
  if (open) RV_OPEN.add(line); else RV_OPEN.delete(line);
  store.set('rvOpenLines', [...RV_OPEN]);
  rvRenderList();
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
const rvDueDate = x => { const t = rvDueAt(x); return t == null ? '' : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };
// (A round in a line is in its chip, not here.)
const rvNameText = x => [x.name, rvJournal(x.kind) && x.round && rvLineOf(x).length < 2 ? 'round ' + x.round : ''].filter(Boolean).join(', ');
function rvViewName() {
  return rvViewNameOf(RV.view);
}
function rvRender() {
  rvSwitch();
  if ($('#reviews').hidden) return;
  if (RV.view.startsWith('g:') && !rvGroups().some(g => 'g:' + g.id === RV.view)) RV.view = RV.base;
  rvRenderSide();
  rvRenderList();
  // (A field saved as it's left: the details not drawn again under it.)
  if (!RV.quiet) rvRenderDetail();
}
// The sidebar works as the library's, and folds with it: folding one
// folds the other.
function rvSideShown() {
  const v = $('#reviews');
  return phoneMQ.matches ? v.dataset.view === 'groups' : tabletMQ.matches ? v.classList.contains('side-open') : !app.classList.contains('side-collapsed');
}
function rvSyncSide() {
  const v = $('#reviews');
  v.classList.toggle('side-collapsed', app.classList.contains('side-collapsed'));
  const b = $('#rvSideBtn');
  if (b) b.setAttribute('aria-pressed', String(rvSideShown()));
}
function rvFold(collapsed) {
  const v = $('#reviews'), from = getComputedStyle(v).gridTemplateColumns;
  foldSide(collapsed);
  rvSyncSide();
  if (!motionOK()) return;
  const to = getComputedStyle(v).gridTemplateColumns;
  if (from !== to) v.animate({ gridTemplateColumns: [from, to] }, { duration: 200, easing: EASE });
}
// (A list chosen, or the drawer closed: back to the list.)
function rvSideAway() {
  const v = $('#reviews');
  v.classList.remove('side-open');
  v.dataset.view = 'list';
  rvSyncSide();
}
function rvRenderSide() {
  const side = $('#rvSide'), live = rvHeads(), open = live.filter(x => !x.done);
  rvSyncSide();
  const row = (v, name, n, cls, own) => {
    const cur = RV.view === v ? ' aria-current="true"' : '', inner = rvViewIcon(v) + '<span class="nm">' + esc(name) + '</span><span class="n">' + (n || '') + '</span>';
    const k = 'rv-g' + (RV.view === v ? ' on' : '') + (cls ? ' ' + cls : '');
    // (A group: its button and its \u22ef side by side, as the library's.)
    if (own) return '<div class="' + k + '" data-rv-view="' + esc(v) + '"><button type="button" class="grp-go" aria-keyshortcuts="Shift+F10"' + cur + '>' + inner + '</button>' + GM_DOTS + '</div>';
    return '<button type="button" class="' + k + '" data-rv-view="' + esc(v) + '"' + cur + '>' + inner + '</button>';
  };
  let h = row('all', 'All reviews', open.length);
  h += '<div class="rv-h">Kinds</div>';
  Object.entries(RV_KINDS).forEach(([k, d]) => { h += row(k, d.name, open.filter(x => x.kind === k).length, 'k-' + d.cls); });
  h += '<div class="rv-h">Groups<button type="button" class="tb-btn rv-gadd" id="rvGroupAdd" aria-label="New group" title="New group"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>';
  rvGroups().forEach(g => { h += row('g:' + g.id, g.name, open.filter(x => (x.groups || []).includes(g.id)).length, 'grp grp-own', true); });
  if (!rvGroups().length) h += '<p class="rv-hint">A class, your supervisees, a journal you edit for: a draft can be in several.</p>';
  h += '<div class="rv-h"></div>' + row('done', 'Archive', live.filter(x => x.done).length);
  side.innerHTML = h;
}
function rvRenderList() {
  const shown = rvShown(), rows = rvRows(), g = RV.view.startsWith('g:') && RV.groups[RV.view.slice(2)];
  // (One picked that's folded away: its line's latest picked instead.)
  if (RV.sel && !rows.some(x => x.id === RV.sel)) { const y = RV.items[RV.sel]; RV.sel = y && shown.includes(rvLatest(y)) ? rvLatest(y).id : null; }
  // (The list's name in the bar, as the library's first tab.)
  rvRenderTabs();
  // (The search, when it's open: as the library's, over the list.)
  let h = RV.searching ? '<div class="rv-head rv-search"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg><input type="search" id="rvSearch" placeholder="Search drafts: a title, a name, a number" aria-label="Search drafts" autocomplete="off" spellcheck="false" value="' + esc(RV.q) + '"><button type="button" class="tb-btn" data-rv-act="unsearch" aria-label="Close the search" title="Close the search (Esc)">' + ICON.x + '</button></div>' : '';
  if (!shown.length) {
    const any = rvLive().length;
    h += '<div class="rv-empty"><p>' + (RV.q ? 'No drafts match \u201c' + esc(RV.q) + '\u201d.' : RV.view === 'done' ? (rvArchiveTrash() ? 'Drafts you archive are kept here, with their reports; journal manuscripts\u2019 PDFs go to the Trash.' : 'Drafts you archive are kept here, with their PDFs.') : g ? 'No drafts in this group yet. Drag one here, or put one in it from its details.' : any ? 'No drafts here.' : 'Drafts you\u2019re asked to comment on: manuscripts you referee or handle as editor, drafts you give feedback on, and those you supervise.') + '</p>' +
      (RV.view === 'done' || RV.q ? '' : '<p><button type="button" class="btn primary" data-rv-act="add">' + ICON.plus + '<span>Add a draft\u2026</span></button></p><p class="rv-drop-hint">Or drop a PDF here.</p>') + '</div>';
    rvListHTML(h);
    return;
  }
  // (The headings and rows are the library's: its file column, grips,
  // sort arrow and the columns button at the end.)
  const cols = rvCols(), ti = cols.indexOf('title');
  rvApplyCols();
  const headBtn = (k, inner, extra) => {
    const on = RV.sort.k === k;
    return '<button type="button" data-rv-sort="' + k + '" data-col-cell="' + k + '"' + (on ? ' class="on"' : '') + ' aria-sort="' + (on ? (RV.sort.d > 0 ? 'ascending' : 'descending') : 'none') + '"' + (extra || '') + '>' + inner + (on && k !== 'file' ? '<i class="arr">' + (RV.sort.d > 0 ? ICON.up : ICON.down) + '</i>' : '') + '</button>';
  };
  h += '<div class="colhead rv-colhead" role="row">' + headBtn('file', '<svg class="i" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>', ' title="Its PDF" aria-label="Its PDF"') +
    cols.map((k, i) => {
      const name = '<span>' + esc(RV_COLS[k].name) + '</span>';
      if (k === 'title') return headBtn(k, name);
      const grip = '<i class="col-grip" data-col="' + k + '" data-dir="' + (i < ti ? 1 : -1) + '" title="Drag to resize; double-click to reset"></i>';
      return headBtn(k, i < ti ? name + grip : grip + name);
    }).join('') +
    '<button type="button" class="col-menu-btn" data-rv-cols aria-label="Choose columns" title="Choose columns" aria-haspopup="dialog"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/></svg></button></div><div class="rv-rows" role="listbox" aria-label="Drafts">';
  const cell = (k, x, head, line, disc, up) => {
    if (k === 'title') return '<span class="c-title">' + disc + '<span class="t">' + esc(x.title || 'Untitled draft') + '</span>' + (line.length > 1 ? '<span class="rv-step">' + esc(rvStepChip(x)) + '</span>' : '') + (up ? '<span class="rv-up">' + esc(up) + '</span>' : '') + '</span>';
    if (k === 'kind') return '<span class="c-kind">' + rvBadge(x.kind) + '</span>';
    if (k === 'name') return '<span class="c-name">' + esc(rvNameText(x)) + '</span>';
    if (k === 'due') return '<span class="c-due' + (rvSoon(x) ? ' soon' : '') + '">' + esc(head ? rvDueText(x) : rvDueDate(x)) + '</span>';
    if (k === 'decision') return '<span class="c-decision">' + rvDec(x) + '</span>';
    if (k === 'added') return '<span class="c-added">' + esc(rvAddedText(x)) + '</span>';
    if (k === 'ms') return '<span class="c-x">' + esc(x.ms || '') + '</span>';
    return '<span class="c-x">' + esc(rvGroupNames(x)) + '</span>';
  };
  rows.forEach((x, i) => {
    const up = RV.up.get(x.id), line = rvLineOf(x), head = line[line.length - 1] === x, open = head && line.length > 1 && rows[i + 1] && rows[i + 1].line === x.line;
    // (A line's latest: its > to show the earlier ones; an earlier one:
    // under it, as a book's chapters are in the library.)
    const disc = head && line.length > 1 ? '<button type="button" class="book-disc rv-disc' + (open ? ' open' : '') + '" data-rv-fold="' + esc(x.line) + '" aria-expanded="' + !!open + '" aria-label="' + (open ? 'Hide' : 'Show') + ' its earlier ' + rvStepWord(x.kind) + 's" title="' + (open ? 'Hide' : 'Show') + ' the earlier ' + rvStepWord(x.kind) + 's"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>' : '';
    // (Its PDF: the library's file icon, with its cloud when kept on this
    // device for offline.)
    const kept = x.fileId && SAVED.has(x.fileId), wait = !kept && x.fileId && PINNED.has(x.fileId);
    const file = x.fileId && !x.trashed ? '<button type="button" class="fileicon' + (kept ? ' saved' : '') + '" data-rv-read="' + esc(x.id) + '" title="Read it' + (kept ? ' (kept on this device)' : wait ? ' (to be kept on this device)' : '') + '" aria-label="Read the PDF' + (kept ? ' (kept on this device)' : '') + '">' + ICON.doc + (kept ? KEPT_BADGE : wait ? WAIT_BADGE : '') + '</button>' : '';
    h += '<div role="option" data-rv="' + esc(x.id) + '" id="rvr-' + esc(x.id) + '"' + (coarseMQ.matches ? '' : ' draggable="true"') + ' class="row rv-row' + (i % 2 ? ' odd' : '') + (head ? '' : ' child') + (RV.sel === x.id ? ' sel" aria-selected="true"' : '" aria-selected="false"') + '>' +
      '<span class="c-file">' + file + '</span>' + cols.map(k => cell(k, x, head, line, disc, up)).join('') + '</div>';
  });
  rvListHTML(h + '</div>');
}
// (Drawn again, the search keeps what's typed and where.)
function rvListHTML(h) {
  const a = document.activeElement, s = a && a.id === 'rvSearch' ? [a.selectionStart, a.selectionEnd] : null;
  const list = $('#rvList');
  list.innerHTML = h;
  if (RV.sel) list.setAttribute('aria-activedescendant', 'rvr-' + RV.sel); else list.removeAttribute('aria-activedescendant');
  const inp = s && $('#rvSearch');
  if (inp) { inp.focus({ preventScroll: true }); try { inp.setSelectionRange(s[0], s[1]); } catch (err) { /* (none) */ } }
}
// The details of the one picked, below the list: everything about it
// changed here, at once.
// A draft's details, as a publication's are in the library: what's
// written reads as text, and a tap on it opens it to change (Return or
// leaving it keeps it; Esc doesn't). Kind and decision are menus that
// read as words; groups are chips, as keywords are, with + Group.
const RV_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14.5 3v4.5H19"/><path d="M9 14l2.2 2.2L16 11.5"/></svg>';
// The details pane: Details, Notes or Report, as its switch says. Notes
// and the report open there are left as they are while written in (only
// another draft, or the switch, draws them again).
const RVN = { ed: null, id: null, t: 0 };
const RV_DTABS = [['details', 'Details'], ['notes', 'Notes'], ['report', 'Report']];
function rvDetFlush() {
  if (RP.host && RP.host.closest && RP.host.closest('#rvDet')) rpFlush();
  rvNotesFlush();
}
function rvRenderDetail() {
  const det = $('#rvDet'), x = RV.sel && RV.items[RV.sel], tab = RV.dtab;
  if (x && det.dataset.id === x.id && tab !== 'details' && det.dataset.tab === tab && det.querySelector('.rv-dbody')) return;
  rvDetFlush();
  if (x && tab !== 'details') {
    det.hidden = false;
    det.dataset.id = x.id;
    det.dataset.tab = tab;
    det.innerHTML = rvDetHead(rvBadge(x.kind) + '<span class="rv-dh-t">' + esc(x.title || 'Untitled draft') + '</span>') + '<div class="rv-dbody rv-d' + tab + '"></div>';
    const body = det.querySelector('.rv-dbody');
    if (tab === 'notes') rvNotesMount(body, x); else rpMount(body, x);
    return;
  }
  det.dataset.tab = 'details';
  // (A field being typed in keeps its place and what's typed: put back
  // after.)
  const a = document.activeElement, keep = x && det.dataset.id === x.id && det.contains(a) && a.id && a.tagName === 'INPUT' ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  if (!x || det.dataset.id !== x.id) RV.edit = null;
  det.hidden = !x;
  det.dataset.id = x ? x.id : '';
  if (!x) { det.innerHTML = ''; return; }
  const j = rvJournal(x.kind), ed = RV.edit;
  const val = (k, text, empty, label) => '<button type="button" class="rv-val' + (text ? '' : ' empty') + '" data-rv-edit="' + k + '" aria-label="' + esc(label + (text ? ': ' + text : '')) + '" title="' + esc('Change the ' + label.toLowerCase()) + '">' + esc(text || empty) + '</button>';
  const pick = (k, label, opts, cur, cls) => '<span class="rv-pick' + (cls ? ' ' + cls : '') + '"><span class="rv-pick-t" aria-hidden="true">' + esc((opts.find(o => o[0] === cur) || opts[0])[1]) + '</span><select data-rv-pick="' + k + '" aria-label="' + esc(label) + '">' +
    opts.map(([v, n]) => '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>' + ICON.chev + '</span>';
  const names = [...new Set(rvLive().filter(y => y.name && rvJournal(y.kind) === j).map(y => y.name))].sort();
  // (Its PDF's first page, as the library's details have; Read on a tap.)
  // (As the library's details: the kind on the top line with the switch;
  // what it is on the left; at the right its PDF's first page over Read.)
  let h = rvDetHead('<span class="rv-kind">' + pick('kind', 'Kind', Object.entries(RV_KINDS).map(([k, d]) => [k, d.name]), x.kind, 'rv-badge ' + (RV_KINDS[x.kind] || RV_KINDS.colleague).cls) + '</span>') +
    '<div class="rv-dbody rv-dmain"><div class="rv-det-l">';
  // (In a line: its rounds or versions, each to its own; + New round.)
  const line = rvLineOf(x), word = rvStepWord(x.kind);
  if (line.length > 1) h += '<div class="rv-steps" role="group" aria-label="' + (word === 'round' ? 'Rounds' : 'Versions') + '"><span class="rv-lab">' + (word === 'round' ? 'Rounds' : 'Versions') + '</span>' +
    line.map(y => '<button type="button" class="rv-stepb' + (y === x ? ' on' : '') + '" data-rv-step="' + esc(y.id) + '"' + (y === x ? ' aria-current="true"' : '') + ' title="' + esc(y.title || 'Untitled draft') + '">' + esc(rvStepNo(y)) + (y.due ? '<small>' + esc((y.done ? '' : y === line[line.length - 1] ? 'due ' : '') + rvDueDate(y)) + '</small>' : '') + '</button>').join('') +
    '<button type="button" class="rv-stepb rv-stepadd" data-rv-act="newstep">' + ICON.plus + '<span>New ' + word + '</span></button></div>';
  h += ed === 'title' ? '<input class="rv-title-in" id="rvTitleIn" data-rv-field="title" value="' + esc(x.title || '') + '" placeholder="Title" aria-label="Title">'
    : '<h2 class="rv-title">' + val('title', x.title, 'Untitled draft', 'Title') + '</h2>';
  h += '<div class="rv-fields">';
  h += '<span class="rv-lab">' + (j ? 'Journal' : 'Name') + '</span><span>' + (ed === 'name'
    ? '<input id="rvNameIn" data-rv-field="name" list="rvNames" value="' + esc(x.name || '') + '" placeholder="' + (j ? 'Ergo, No\u00fbs\u2026' : 'Whose draft') + '"><datalist id="rvNames">' + names.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist>'
    : val('name', x.name, j ? 'Add the journal' : 'Add whose it is', j ? 'Journal' : 'Name')) + '</span>';
  if (j) h += '<span class="rv-lab">Manuscript</span><span class="rv-pair">' + (ed === 'ms'
    ? '<input id="rvMsIn" data-rv-field="ms" value="' + esc(x.ms || '') + '" placeholder="Number" aria-label="Manuscript number"><label for="rvRoundIn">Round</label><input id="rvRoundIn" class="rv-round" data-rv-field="round" inputmode="numeric" value="' + esc(x.round || '') + '">'
    : val('ms', [x.ms, x.round ? 'round ' + x.round : ''].filter(Boolean).join(', '), 'Add its number and round', 'Manuscript')) + '</span>';
  h += '<span class="rv-lab">Due</span><span>' + (ed === 'due'
    ? '<input type="date" id="rvDueIn" data-rv-field="due" value="' + esc(x.due || '') + '" aria-label="Due">'
    : val('due', x.due ? rvDueText(x) : '', 'Add when it\u2019s due', 'Due')) + '</span>';
  if (x.kind === 'editorial' && (x.referees || []).length) h += '<span class="rv-lab">Referees</span><span class="rv-refsum">' + esc(rvRefSummary(x)) + '</span>';
  if (j) h += '<span class="rv-lab">' + (x.kind === 'editorial' ? 'Decision' : 'Recommendation') + '</span><span>' + pick('decision', x.kind === 'editorial' ? 'Decision' : 'Recommendation', [['', 'Not decided']].concat(rvDecisions(x.kind).map(d => [d, RV_DEC[d]])), x.decision || '') + '</span>';
  h += '</div>';
  // (Groups: as keywords are, each to its list; + Group to put it in one, or make one.)
  const mine = rvGroups().filter(g => (x.groups || []).includes(g.id));
  // (Its abstract, as the library's; a tap on it changes it, in Edit.)
  h += x.abstract ? '<section class="d-sec rv-abs"><h3>Abstract</h3><p class="d-abstract" data-rv-act="editabs" title="Change the abstract">' + esc(x.abstract) + '</p></section>'
    : '<button type="button" class="rv-val empty rv-abs-add" data-rv-act="editabs">Add an abstract</button>';
  h += '<div class="chips rv-gchips">' + mine.map(g => '<span class="chip grp-chip rv-gchip"><button type="button" data-rv-goto="g:' + esc(g.id) + '" title="Open the group">' + esc(g.name) + '</button><button type="button" class="rv-gx" data-rv-ungroup="' + esc(g.id) + '" aria-label="Take it out of ' + esc(g.name) + '" title="Take it out of the group">\u00d7</button></span>').join('') +
    (ed === 'group' ? '<span class="kw-add-wrap"><input class="kw-add-input" id="rvGroupIn" list="rvGroupList" placeholder="A group, or a new one" aria-label="Put it in a group" autocomplete="off"><datalist id="rvGroupList">' + rvGroups().filter(g => !mine.includes(g)).map(g => '<option value="' + esc(g.name) + '">').join('') + '</datalist></span>'
      : '<button type="button" class="chip kw-add" data-rv-edit="group" title="Put it in a group (a class, your supervisees, a journal)">+ Group</button>') + '</div>';
  const mi = (k, icon, name, title) => '<button type="button" role="menuitem" class="mi" data-rv-act="' + k + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + icon + '<span>' + esc(name) + '</span></button>';
  const rep = mi('copyrep', ICON.copy, 'Copy the report', 'Copy the report: formatted (for email or Word) and as plain text (for a journal\u2019s form)') +
    (x.kind === 'peer' ? mi('copyed', ICON.copy, 'Copy for the editor', 'Your recommendation and what\u2019s for the editor only') : '') +
    mi('pdfrep', ICON.download, 'PDF of the report', 'The report as a PDF (never what\u2019s for the editor)');
  // (Share: the library's menu, for the draft's PDF; a Feedback or
  // Supervision draft's also with the report as its first page.)
  const sa = k => 'data-rv-share="' + k + '"';
  const share = x.fileId && !x.trashed ? shareRow(sa, 's', ICON.share, 'Share\u2026', 'Share a clean copy (no annotations)') + shareRow(sa, 'd', ICON.download, 'Download', 'Download a clean copy (no annotations)') +
    (j ? '' : '<div class="menu-head">With the report</div>' + shareRow(sa, 'rs', ICON.share, 'Share with the report\u2026', 'With the report, and a clean copy of the draft') + shareRow(sa, 'rd', ICON.download, 'Download with the report', 'With the report, and a clean copy of the draft')) : '';
  const more = (x.fileId ? '<div class="menu-head">PDF in LibLande \u203a Reviews \u203a ' + esc(rvFolderName(x.kind)) + '</div>' : mi('attach', ICON.clip, 'Attach a PDF\u2026')) +
    rvLibItem(x, mi) +
    mi('newstep', ICON.plus, 'New ' + word + '\u2026', 'The next ' + word + ': Add, filled in from this one') +
    mi('join', RV_LINE_ICON, 'Join with\u2026', 'Make it a ' + word + ' of another draft (or drag it onto one)') +
    (line.length > 1 ? mi('unline', RV_LINE_ICON, 'Take out of the ' + word + 's', 'Show it as a draft of its own') : '') +
    '<button type="button" role="menuitem" class="mi mi-danger" data-rv-act="remove">' + ICON.trash + '<span>Remove from Reviews</span></button>';
  h += '</div><aside class="d-side rv-det-r"><button type="button" class="btn d-edit" data-rv-act="edit">' + ICON.pencil + '<span>Edit</span></button>' +
    (x.fileId && !x.trashed ? '<div class="thumbs t-side"><button type="button" class="thumb rv-thumb" data-rv-act="read" title="Read it">' + thumbBox(x.fileId) + '</button></div>' : '') +
    '<div class="actions">' +
    (x.trashed ? '<button type="button" class="btn primary act-read" data-rv-act="untrash" title="Its PDF went to the Trash when it was archived">' + UNDO_ICON + '<span>Restore its PDF</span></button>'
      : x.fileId ? '<button type="button" class="btn primary act-read" data-rv-act="read">' + ICON.read + '<span>Read</span></button>'
      : '<button type="button" class="btn primary act-read" data-rv-act="attach" title="Attach its PDF, to read it here">' + ICON.clip + '<span>Attach a PDF</span></button>') +
    '<details class="menu"><summary class="btn" title="The report: Copy, or a PDF">' + RP_SVG.replace('<svg ', '<svg class="i" ') + '<span>Report</span>' + ICON.chev + '</summary><div class="menu-list" role="menu">' + rep + '</div></details>' +
    (share ? '<details class="menu"><summary class="btn" title="Share a copy to another app">' + ICON.share + '<span class="share-word">Share</span>' + ICON.chev + '</summary><div class="menu-list" role="menu">' + share + '</div></details>' : '') +
    '<details class="menu act-more"><summary class="btn" title="More" aria-label="More"><svg class="i dots" viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/></svg><span>More</span></summary><div class="menu-list" role="menu">' + more + '</div></details>' +
    '</div>' +
    '<div class="d-meta"><label class="q-read"><input type="checkbox" data-rv-done' + (x.done ? ' checked' : '') + '> Archived' + (rvArchiveTrash() && rvJournal(x.kind) && (x.fileId || x.trashed) ? ' <span class="muted">(its PDF to the Trash)</span>' : '') + '</label></div>' +
    rvWritten(x) + rvLibLine(x) +
    (RV.up.get(x.id) ? '<p class="rv-file">' + esc(RV.up.get(x.id)) + '</p>' : '') +
    '</aside></div>';
  det.innerHTML = h;
  rvThumbs(det);
  const f = keep && document.getElementById(keep.id);
  if (f) { f.value = keep.v; f.focus({ preventScroll: true }); try { f.setSelectionRange(keep.s, keep.e); } catch (err) { /* (a date) */ } }
  else if (ed) { const i = det.querySelector('input'); if (i) { i.focus({ preventScroll: true }); try { i.select(); } catch (err) { /* (a date) */ } } }
}
// (The switch, as the library's Details | Notes: icons with their names.)
const RV_DICON = { details: () => ICON.doc, notes: () => NOTE_ICON, report: () => RP_SVG.replace('<svg ', '<svg class="i" ') };
const RV_DTIP = { details: 'The draft\u2019s details', notes: 'Your own notes on it', report: 'Your report on it' };
function rvDetHead(left) {
  return '<div class="rv-dhead"><span class="rv-dh-l">' + (left || '') + '</span><span class="nv-seg rv-dseg" role="tablist" aria-label="Show">' +
    RV_DTABS.map(([k, n]) => '<button type="button" role="tab" aria-selected="' + (RV.dtab === k) + '" data-rv-dtab="' + k + '" title="' + RV_DTIP[k] + '">' + RV_DICON[k]() + '<span class="nv-lbl">' + n + '</span></button>').join('') + '</span></div>';
}
function rvDetTab(k) {
  if (!RV_DTABS.some(t => t[0] === k) || RV.dtab === k) return;
  rvDetFlush();
  RV.dtab = k;
  store.set('rvDetTab', k);
  rvDetHeight();
  RV.edit = null;
  $('#rvDet').dataset.tab = '';
  rvRenderDetail();
}
// (The thumbnail, from Drive, as the library's.)
function rvThumbs(det) {
  const el = det.querySelector('[data-thumb]');
  const id = el && el.dataset.thumb;
  if (!id || THUMBS.has(id) || !gs) return;
  callServer('getThumbnails', [id]).catch(() => ({})).then(map => {
    THUMBS.set(id, (map && map[id]) || null);
    const now = det.querySelector('[data-thumb="' + CSS.escape(id) + '"]');
    if (now) now.outerHTML = thumbBox(id);
  });
}
// A draft's own notes, in the details pane: the reader's notes themselves
// (rnMount: the same buttons, caret kept, saving, Cite field), without
// what needs the paper (moving them, popping out, inserting highlights).
// The reader's, if they were showing, are put back on going back there.
function rvNotesMount(host, x) {
  if (RN.host && RN.host.isConnected && !RN.host.closest('#rvDet')) RVN.reader = { host: RN.host, where: RN.where };
  rnMount(host, rvEntry(x), 'pane');
  Object.assign(RVN, { ed: RN.ed, id: x.id });
}
function rvNotesFlush() {
  if (RN.ed && RN.ed === RVN.ed && RN.ed.isConnected) rnFlush();
}
// (Back in the reader: its notes and report drawn again from what the
// details pane kept, so neither is left showing what was there before.)
function rvReaderFresh() {
  rvDetFlush();
  const e = V.entry && V.entry.review ? rvByKey(V.entry.k) : null;
  if (!e) return;
  // (The notes were last in the details pane: back to the reader's place.)
  if (RN.host && RN.host.closest('#rvDet')) {
    const r = RVN.reader;
    RVN.reader = null;
    if (r && r.host.isConnected) rnMount(r.host, e, r.where);
    else Object.assign(RN, { ed: null, host: null, e: null });
  } else if (rnFor(e) && RN.host) { rnFlush(); RN.ed = null; rnMount(RN.host, e, RN.where); }
  if (RP.host && (!RP.host.isConnected || RP.host.closest('#rvDet')) && !RP.pop) { RP.host = null; if (rpAtBottom()) rpMount($('#vPeekNotes')); else if (SIDE.tab === 'report' && sideOpen()) rpMount($('#vSideBody')); }
}
// (Open to change: one field at a time.)
function rvEdit(k) {
  RV.edit = k;
  rvRenderDetail();
}
function rvEditDone(next) {
  if (!RV.edit) return;
  RV.edit = null;
  rvRenderDetail();
  // (Where Tab was going: that, drawn again; else the field just left.)
  const to = next && $('#rvDet ' + next);
  if (to) { to.focus({ preventScroll: true }); return; }
  const b = $('#rvDet .rv-val, #rvDet [data-rv-edit]');
  if (b && (document.activeElement === document.body || !document.activeElement)) b.focus({ preventScroll: true });
}
// (What focus went to, as a selector to find it once drawn again.)
function rvWhereTo(el) {
  if (!el || !el.closest || !el.closest('#rvDet')) return null;
  for (const a of ['data-rv-edit', 'data-rv-pick', 'data-rv-act', 'data-rv-dtab', 'data-rv-goto', 'data-rv-ungroup', 'data-rv-done']) {
    const t = el.closest('[' + a + ']');
    if (t) return '[' + a + (t.getAttribute(a) ? '="' + CSS.escape(t.getAttribute(a)) + '"' : '') + ']';
  }
  return null;
}
// + Group: an existing group by its name, or a new one made.
function rvGroupByName(x, name) {
  name = String(name || '').trim();
  if (!name || !x) return;
  rvToGroup(RV.items[x.id] || x, rvGroupNamed(name).id, true);
}
function rvGroupNamed(name) {
  let g = rvGroups().find(y => y.name === name) || rvGroups().find(y => y.name.toLowerCase() === name.toLowerCase());
  if (!g) { g = { id: rvId(), name, order: rvGroups().length }; rvPut(g, 'groups'); }
  return g;
}

/* ---- tabs */
// The sidebar's lists open as tabs, as the library's groups do: All
// reviews first, always there; the others closed with their x.
function rvTabOk(v) {
  return v.startsWith('g:') && rvGroups().some(g => 'g:' + g.id === v);
}
function rvOpenView(v) {
  RV.view = v;
  store.set('rvView', v);
  if (v.startsWith('g:')) { if (!RV.tabs.includes(v)) { RV.tabs.push(v); store.set('rvTabs', RV.tabs); } }
  else { RV.base = v; store.set('rvBase', v); }
  rvRender();
}
function rvCloseTab(v) {
  RV.tabs = RV.tabs.filter(t => t !== v);
  store.set('rvTabs', RV.tabs);
  if (RV.view === v) { RV.view = RV.base; store.set('rvView', RV.view); }
  rvRender();
}
// (The first tab's v: All reviews, each kind, the Archive; the one shown ticked.)
function rvBaseMenu(btn) {
  if (RVM.el && RVM.el.id === 'rvBaseMenu') { rvMenuClose(); return; }
  const n = v => rvShownIn(v).length.toLocaleString();
  const it = (v, sub) => ({ k: v, icon: rvViewIcon(v), title: rvViewNameOf(v), sub, ct: n(v), checked: RV.base === v });
  rvMenu('rvBaseMenu', 'Reviews\u2019 lists', [it('all', 'Every draft not archived')].concat(RV_KINDS_IDS.map(k => it(k, ''))).concat([it('done', rvArchiveTrash() ? 'Finished reviews, with their reports' : 'Finished reviews, with their PDFs')]), btn, v => rvOpenView(v), { cls: 'rl-switch', btn });
}
const RV_ARCH_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="4.5" rx="1"/><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4"/></svg>';
const rvViewIcon = v => v === 'all' ? RV_ICON : v === 'done' ? RV_ARCH_ICON : RV_KINDS[v] ? '<span class="rv-dot ' + RV_KINDS[v].cls + '" aria-hidden="true"></span>' : ICON.folder;
function rvViewNameOf(v) {
  return v === 'done' ? 'Archive' : RV_KINDS[v] ? RV_KINDS[v].name : v.startsWith('g:') ? ((RV.groups[v.slice(2)] || {}).name || 'Group') : 'All reviews';
}
function rvRenderTabs() {
  const box = $('#reviews .rv-tabs');
  if (!box) return;
  RV.tabs = RV.tabs.filter(rvTabOk);
  if (RV.view !== 'all' && !RV.tabs.includes(RV.view) && rvTabOk(RV.view)) RV.tabs.push(RV.view);
  store.set('rvTabs', RV.tabs);
  const n = v => rvShownIn(v).length;
  const tab = (v, x) => '<button type="button" class="tab rv-tab" role="tab" data-rv-tab="' + esc(v) + '" aria-selected="' + (RV.view === v) + '" title="' + esc(rvViewNameOf(v)) + '">' + rvViewIcon(v) +
    '<span class="nm">' + esc(rvViewNameOf(v)) + '</span><span class="ct">' + (n(v) ? n(v).toLocaleString() : '') + '</span>' +
    (x ? '<span class="tab-x" data-rv-close="' + esc(v) + '" role="button" aria-label="Close ' + esc(rvViewNameOf(v)) + '" title="Close">' + ICON.x + '</span>' : '') + '</button>';
  const was = box.scrollLeft;
  const first = tab(RV.base, false).replace('</button>', '<span class="tab-dd" data-rv-dd role="button" aria-haspopup="menu" aria-label="All reviews, a kind, or the Archive" title="All reviews, a kind, or the Archive">' + ICON.chev + '</span></button>');
  box.innerHTML = first + RV.tabs.map(v => tab(v, true)).join('');
  box.scrollLeft = was;
  const cur = box.querySelector('[aria-selected="true"]');
  // (The chosen tab brought into view, as the library's are: only if it's out.)
  if (cur) {
    const b = box.getBoundingClientRect(), r = cur.getBoundingClientRect();
    if (r.left < b.left) box.scrollLeft -= b.left - r.left + 8;
    else if (r.right > b.right) box.scrollLeft += r.right - b.right + 8;
  }
}
// (What's written so far: notes, and the report's sections.)
function rvWritten(x) {
  const r = x.report || {}, secs = rpChunks(rpBody(x)).filter(c => rpHasText(c.md)).map(c => c.head || 'written').concat(rpHasText(r.editor) ? ['for the editor'] : []);
  const n = Object.keys(r.cites || {}).length;
  const bits = [String(x.notes || '').trim() ? 'Notes' : '', secs.length ? 'Report: ' + secs.join(', ') : 'No report yet', n ? n + (n === 1 ? ' work cited' : ' works cited') : ''].filter(Boolean);
  return '<p class="rv-file rv-written">' + esc(bits.join(' \u00b7 ')) + '</p>';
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
  if (x.trashed) { toast('Its PDF is in the Trash: restore it first, then change the kind.', 5000); rvRender(); return; }
  const was = x.kind, wasDec = x.decision || '';
  const y = rvSet(x, { kind, decision: rvDecisions(kind).includes(x.decision) ? x.decision : '' });
  const undo = { label: 'Undo', run: () => { const z = RV.items[x.id]; if (z) { rvSetKind(z, was); const w = RV.items[x.id]; if (w && wasDec) rvSet(w, { decision: wasDec }); } } };
  const said = 'Now in ' + RV_KINDS[kind].name + (y.fileId && rvFolderOf(was) !== rvFolderOf(kind) ? '; its PDF moved to LibLande \u203a Reviews \u203a ' + rvFolderName(kind) + '.' : '.');
  if (!(y.fileId && rvFolderOf(was) !== rvFolderOf(kind))) { toast(said, 5000, undo); return; }
  // (Its PDF goes with it, to its kind's folder.)
  {
    try {
      await callServer('moveReviewFile', { id: y.fileId, kind });
      toast(said, 5000, undo);
    } catch (err) { toast('The PDF couldn\u2019t be moved to Reviews \u203a ' + rvFolderName(kind) + ' just now: ' + ((err && err.message) || err), 6000); }
  }
}
// A PDF attached to a draft added without one: to its kind's folder.
async function rvAttach(x, file) {
  if (file && !/\.pdf$/i.test(file.name || '') && file.type !== 'application/pdf') { toast('Only PDFs can be attached.', 4000); return; }
  RV.up.set(x.id, 'Uploading\u2026');
  rvSet(x, { fileName: file.name || 'Draft.pdf' });
  try {
    const info = await callServer('getReviewUploadInfo', { kind: x.kind });
    const up = await uploadPdf(file, file.name || 'Draft.pdf', info);
    RV.up.delete(x.id);
    const now = RV.items[x.id];
    if (now) rvSet(now, { fileId: up.id });
  } catch (err) {
    RV.up.delete(x.id);
    rvRender();
    toast(((err && err.message) || 'The PDF wasn\u2019t uploaded.'), 6000);
  }
}
// A PDF from Google Drive, as a draft: a copy of it uploaded to Reviews
// (where it is stays as it was).
async function rvFromDrive() {
  let res;
  try { res = await callServer('pickFiles', { what: 'pdfs', title: 'Choose a draft' }); } catch (err) { toast(errText(err), 5000, null, false, 'problem'); return; }
  const d = res && res.docs && res.docs[0];
  if (!d) return;
  try {
    const b = await getPdfBytes({ id: d.id, n: d.name });
    rvAddFile(new File([b], d.name || 'Draft.pdf', { type: 'application/pdf' }));
  } catch (err) { toast('Couldn\u2019t get \u201c' + (d.name || 'that PDF') + '\u201d: ' + errText(err), 5000); }
}
// A PDF added as a draft: kept at once, its PDF uploaded to its kind's
// folder meanwhile.
// Add: a sheet with the draft's details, its PDF chosen (or dropped on it,
// or on the list), or none yet. Added, its PDF goes to its kind's folder.
const RVA = { after: null, file: null, wrap: null, auto: '', abs: '', pdf: null };
function rvAddFile(file) {
  if (file && !/\.pdf$/i.test(file.name || '') && file.type !== 'application/pdf') { toast('Only PDFs can be added as drafts.', 4000); return; }
  // (Add to library has its own PDF: a file dropped on it is left alone.)
  if (RVA.wrap && RVA.wrap.querySelector('.rv-lib')) return;
  if (RVA.wrap && RVA.wrap.isConnected) { rvAddSetFile(file); return; }
  rvAddSheet(file);
}
// PDFs dropped on the list, or on Add: the first of them.
function rvDropFiles(ev) {
  const all = [...ev.dataTransfer.files], f = all.find(isPdf) || all[0];
  if (!f) return;
  if (all.length > 1 && isPdf(f)) toast('Using ' + f.name + ' (drop one PDF at a time).', 3000);
  rvAddFile(f);
}
const rvTitleOf = name => String(name || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
// after: the line's latest, for New round (or version): filled in from it,
// with the next number, and joined to it.
// edit: a draft, all of it changed here (focus: a field to start in).
function rvAddSheet(file, after, edit, focus) {
  rvAddClose();
  const v = RV.view, kind = edit ? edit.kind : after ? after.kind : RV_KINDS[v] ? v : store.get('rvLastKind', 'peer');
  const in0 = edit ? edit.groups || [] : after ? after.groups || [] : v.startsWith('g:') ? [v.slice(2)] : [];
  const word = after ? rvStepWord(after.kind) : '', next = after ? String((parseInt(rvStepNo(after), 10) || rvLineOf(after).length) + 1) : '';
  const wrap = document.createElement('div');
  wrap.className = 'rv-add-wrap';
  wrap.innerHTML = '<div class="np-scrim" data-rva-x></div><form class="rv-add" role="dialog" aria-modal="true" aria-labelledby="rvAddH" novalidate>' +
    '<div class="sheet-head rv-add-head"><button type="button" class="tb-btn sheet-x" data-rva-x aria-label="Cancel" title="Cancel (Esc)">' + ICON.x + '</button><h2 id="rvAddH">' + (edit ? 'Edit draft' : after ? 'New ' + word : 'Add a draft') + '</h2><button type="submit" class="btn primary sheet-go">' + (edit ? 'Save' : 'Add') + '</button></div>' +
    (edit ? '' : '<div class="rv-add-file"></div>') +
    '<label class="rv-add-row"><span>Kind</span><select name="kind">' + Object.entries(RV_KINDS).map(([k, d]) => '<option value="' + k + '"' + (k === kind ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('') + '</select></label>' +
    '<label class="rv-add-row"><span>Title</span><input name="title" autocomplete="off" placeholder="The draft\u2019s title"></label>' +
    '<label class="rv-add-row"><span class="rv-add-nl"></span><input name="name" list="rvAddNames" autocomplete="off"><datalist id="rvAddNames"></datalist></label>' +
    '<div class="rv-add-row rv-add-j"><span>Manuscript</span><span class="rv-pair"><input name="ms" placeholder="Number" aria-label="Manuscript number" autocomplete="off"><label for="rvAddRound">Round</label><input id="rvAddRound" class="rv-round" name="round" inputmode="numeric" aria-label="Round"></span></div>' +
    '<label class="rv-add-row"><span>Due</span><input type="date" name="due"></label>' +
    (edit ? '<label class="rv-add-row rv-add-j"><span class="rv-add-dl">Decision</span><select name="decision"></select></label>' : '') +
    '<div class="rv-add-row rv-add-abs"><span><label for="rvAddAbs">Abstract</label></span><div><textarea name="abstract" id="rvAddAbs" rows="4" placeholder="Optional"></textarea>' +
      '<div class="rv-abs-get"><button type="button" class="btn" data-rva-abs>Get it from the PDF</button><span class="abs-src" role="status"></span></div></div></div>' +
    // (Not a <label>: a click on it would press the first chip's x.)
    '<div class="rv-add-row"><span>Groups</span>' + groupEditor('id="rvAddGroups"', 'id="rvAddGroup"') + '</div>' +
    (after ? '<p class="rv-add-line">Joined to \u201c' + esc(after.title || 'Untitled draft') + '\u201d as ' + word + ' ' + esc(next) + '. Its notes and report start empty; ' + word + ' ' + esc(rvStepNo(after)) + '\u2019s stay with it.</p>' : '') +
    '</form>';
  document.body.appendChild(wrap);
  RVA.wrap = wrap;
  RVA.after = after ? after.id : null;
  RVA.file = null;
  RVA.auto = RVA.abs = '';
  RVA.pdf = edit && rvEntry(edit).files ? rvEntry(edit).files[0] : null;
  const form = wrap.querySelector('form');
  const kindNow = () => {
    const k = form.kind.value, j = rvJournal(k);
    form.querySelector('.rv-add-nl').textContent = j ? 'Journal' : 'Name';
    form.name.placeholder = j ? 'Ergo, No\u00fbs\u2026' : 'Whose draft';
    form.querySelectorAll('.rv-add-j').forEach(r => { r.hidden = !j; });
    if (form.decision) {
      const was = form.decision.value || (edit && edit.decision) || '';
      form.querySelector('.rv-add-dl').textContent = k === 'editorial' ? 'Decision' : 'Recommendation';
      form.decision.innerHTML = [''].concat(rvDecisions(k)).map(d => '<option value="' + d + '"' + (d === was ? ' selected' : '') + '>' + esc(RV_DEC[d]) + '</option>').join('');
    }
    form.querySelector('#rvAddNames').innerHTML = [...new Set(rvLive().filter(y => y.name && rvJournal(y.kind) === j).map(y => y.name))].sort().map(n => '<option value="' + esc(n) + '">').join('');
  };
  kindNow();
  form.kind.addEventListener('change', kindNow);
  if (edit) {
    ['title', 'name', 'ms', 'round', 'due', 'abstract'].forEach(n => { form[n].value = edit[n] || ''; });
  }
  if (after) {
    form.title.value = after.title || '';
    form.name.value = after.name || '';
    form.ms.value = after.ms || '';
    form.round.value = next;
  }
  if (!edit) rvAddSetFile(file);
  rvAbsLine();
  form.abstract.addEventListener('input', () => rvAbsLine());
  grpWire(form.querySelector('#rvAddGroups'), rvGroups().filter(g => in0.includes(g.id)).map(g => g.name), () => rvGroups().map(g => g.name));
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const title = form.title.value.trim();
    if (!title) { form.title.focus(); toast('Add its title.', 2500); return; }
    if (edit) {
      // (Its kind first: its PDF moves with it; then the rest.)
      const id = edit.id, k = form.kind.value, j = rvJournal(k);
      const ch = { title, name: form.name.value.trim(), due: form.due.value, abstract: form.abstract.value.trim() };
      if (j) Object.assign(ch, { ms: form.ms.value.trim(), round: form.round.value.trim(), decision: form.decision.value });
      const groups = grpList(form.querySelector('#rvAddGroups')).map(n => rvGroupNamed(n).id);
      rvAddClose();
      if (k !== edit.kind) { store.set('rvLastKind', k); await rvSetKind(RV.items[id], k); }
      const now = RV.items[id];
      if (!now) return;
      const diff = {};
      Object.keys(ch).forEach(n => { if ((now[n] || '') !== ch[n]) diff[n] = ch[n]; });
      // (Those it's in, a deleted group's left out of the comparison.)
      const had = (now.groups || []).filter(id => rvGroups().some(g => g.id === id));
      if (had.slice().sort().join() !== groups.slice().sort().join()) diff.groups = groups;
      if (Object.keys(diff).length) rvSet(now, diff);
      rvRender();
      return;
    }
    store.set('rvLastKind', form.kind.value);
    const f = RVA.file, to = RVA.after && RV.items[RVA.after];
    const groups = grpList(form.querySelector('#rvAddGroups')).map(n => rvGroupNamed(n).id);
    rvAddClose();
    rvAddMake({ kind: form.kind.value, title, name: form.name.value.trim(), ms: form.ms.value.trim(), round: form.round.value.trim(), due: form.due.value, abstract: form.abstract.value.trim(), groups }, f, to);
  });
  wrap.addEventListener('click', ev => {
    if (ev.target.closest('[data-rva-x]')) { rvAddClose(); return; }
    if (ev.target.closest('[data-rva-pick]')) { RVA.attach = null; $('#rvFile').click(); }
    if (ev.target.closest('[data-rva-drive]')) rvFromDrive();
    if (ev.target.closest('[data-rva-abs]')) rvAbsGet();
  });
  wrap.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); rvAddClose(); } });
  // (A PDF dropped anywhere while Add is open is its PDF. Edit takes none.)
  if (!edit) {
    const over = ev => { if (hasFiles(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; form.classList.add('rv-drop'); } };
    wrap.addEventListener('dragenter', over);
    wrap.addEventListener('dragover', over);
    wrap.addEventListener('dragleave', ev => { if (!wrap.contains(ev.relatedTarget)) form.classList.remove('rv-drop'); });
    wrap.addEventListener('drop', ev => {
      form.classList.remove('rv-drop');
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      rvDropFiles(ev);
    });
  }
  (edit ? (focus && form[focus]) || form.title : after ? form.due : form.title.value ? form.name : form.title).focus();
}
// (The PDF chosen: its name, and its title from the file, or from the PDF
// itself if it has one, unless one's been typed.)
function rvAddSetFile(file) {
  const wrap = RVA.wrap;
  if (!wrap) return;
  RVA.file = file || null;
  const form = wrap.querySelector('form'), box = wrap.querySelector('.rv-add-file');
  box.innerHTML = file
    ? ICON.doc + '<span class="rv-add-fn">' + esc(file.name || 'Draft.pdf') + '</span><button type="button" class="btn quiet" data-rva-pick>Change\u2026</button>'
    : '<button type="button" class="btn" data-rva-pick>' + ICON.doc + '<span>Choose a PDF\u2026</span></button>' + (gs && driveHere() ? '<button type="button" class="btn" data-rva-drive>' + ICON.drive + '<span>From Google Drive\u2026</span></button>' : '') + '<span class="rv-add-or">or drop one here; or add it without one</span>';
  if (!file) return;
  // (The abstract got from another PDF goes with it, unless it's been changed.)
  RVA.pdf = file;
  if (RVA.abs && form.abstract.value === RVA.abs) form.abstract.value = '';
  RVA.abs = '';
  rvAbsLine();
  if (!RVA.after && (!form.title.value.trim() || form.title.value === RVA.auto)) form.title.value = RVA.auto = rvTitleOf(file.name);
  loadPdfLib().then(P => file.arrayBuffer().then(b => P.PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false }))).then(doc => {
    const t = String(doc.getTitle() || '').trim();
    if (t && t.length > 3 && !/^(?:untitled\b|microsoft word\b|document\d*$)/i.test(t) && RVA.file === file && form.title.value === RVA.auto) form.title.value = RVA.auto = t;
  }).catch(() => {});
}
// Its abstract, got from its PDF: offered while there's a PDF and none is
// written. Only ever read here: a draft is never looked for online.
function rvAbsLine(say) {
  const line = RVA.wrap && RVA.wrap.querySelector('.rv-abs-get');
  if (!line) return;
  const b = line.querySelector('button');
  b.hidden = !RVA.pdf || !!RVA.wrap.querySelector('form').abstract.value.trim();
  line.querySelector('span').textContent = say || '';
}
async function rvAbsGet() {
  const wrap = RVA.wrap, pdf = RVA.pdf, box = wrap && wrap.querySelector('form').abstract, b = wrap && wrap.querySelector('[data-rva-abs]');
  if (!pdf || b.disabled) return;
  b.disabled = true;
  rvAbsLine('Reading the PDF\u2026');
  const r = await absFromPdfs([pdf]);
  b.disabled = false;
  if (RVA.wrap !== wrap || RVA.pdf !== pdf) return;
  // (Typed in meanwhile: left as it is.)
  if (box.value.trim()) { rvAbsLine(); return; }
  if (!r.text) { rvAbsLine(r.scan ? 'The PDF is a scan, with no text to read.' : r.err ? 'The PDF couldn\u2019t be read just now.' : 'None found in the PDF.'); return; }
  const on = document.activeElement === b;
  box.value = RVA.abs = r.text;
  rvAbsLine('From the PDF' + (r.page ? ', page ' + r.page : '') + ': check it before you ' + (RVA.file ? 'add' : 'save') + '.');
  if (on || document.activeElement === document.body) box.focus({ preventScroll: true });
}
function rvAddClose() {
  if (RVA.wrap) RVA.wrap.remove();
  RVA.wrap = null;
  RVA.file = RVA.pdf = null;
  RVA.after = null;
}
// (after: the line's latest, for New round: the new one joined after it.)
async function rvAddMake(d, file, after) {
  const x = { id: rvId(), kind: d.kind, title: d.title, name: d.name || '', ms: d.ms || '', round: d.round || '', due: d.due || '', abstract: d.abstract || '', added: Date.now(), done: null, decision: '', groups: d.groups || [], fileId: null, fileName: file ? file.name || 'Draft.pdf' : '' };
  if (!rvJournal(x.kind)) { x.ms = ''; x.round = ''; }
  if (after && RV.items[after.id]) {
    const a = RV.items[after.id], line = a.line || a.id;
    if (!a.line) rvSet(a, { line, lineAt: rvLineOrder(a) });
    Object.assign(x, { line, lineAt: Math.max(...rvLineOf(RV.items[a.id]).map(rvLineOrder)) + 1 });
  }
  if (RV.view === 'done') RV.view = 'all';
  RV.sel = x.id;
  if (file) RV.up.set(x.id, 'Uploading\u2026');
  rvPut(x);
  if (!file) return;
  const kind = x.kind;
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
/* ---- rounds and versions: joined, or taken out */
const RV_LINE_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></svg>';
// (Each draft's place in its line, kept to undo.)
const rvLineWas = list => list.map(y => ({ id: y.id, line: y.line, lineAt: y.lineAt, round: y.round }));
function rvLineBack(was) {
  was.forEach(w => { const y = RV.items[w.id]; if (y) rvSet(y, { line: w.line, lineAt: w.lineAt, round: w.round }); });
}
// A journal's rounds numbered as they stand.
function rvRenumber(line) {
  const l = rvLive().filter(y => y.line === line).sort((a, b) => rvLineOrder(a) - rvLineOrder(b));
  if (l.length < 2) { l.forEach(y => rvSet(y, { line: undefined, lineAt: undefined })); return; }
  // (A journal's rounds as you typed them, if they go up in order (2, 3
  // when you didn't have round 1); otherwise numbered from 1.)
  const j = l.filter(y => rvJournal(y.kind)), nums = j.map(y => parseInt(y.round, 10));
  if (nums.every((n, i) => n > 0 && (i === 0 || n > nums[i - 1]))) return;
  j.forEach((y, i) => { if (y.round !== String(i + 1)) rvSet(y, { round: String(i + 1) }); });
}
// moved (and its line, if it's in one) joined to target's line: after its
// latest, or (earlier) before its first. Said, with Undo and the other way.
function rvJoin(target, moved, earlier) {
  target = target && RV.items[target.id]; moved = moved && RV.items[moved.id];
  if (!target || !moved || target === moved) return;
  const tl = rvLineOf(target), ml = rvLineOf(moved);
  if (tl.includes(moved)) return;
  const was = rvLineWas(tl.concat(ml)), line = target.line || target.id;
  const at = tl.map(rvLineOrder), lo = Math.min(...at), hi = Math.max(...at);
  tl.forEach(y => { if (y.line !== line || y.lineAt == null) rvSet(y, { line, lineAt: rvLineOrder(y) }); });
  ml.forEach((y, i) => rvSet(RV.items[y.id], { line, lineAt: earlier ? lo - (ml.length - i) : hi + 1 + i }));
  rvRenumber(line);
  const now = RV.items[moved.id], word = rvStepWord(now.kind);
  RV_OPEN.add(line); store.set('rvOpenLines', [...RV_OPEN]);
  RV.sel = moved.id;
  rvRender();
  const head = rvLineOf(now)[0];
  toast('Joined: ' + word + ' ' + rvStepNo(now) + ' of \u201c' + ((earlier ? rvLatest(now) : head).title || 'Untitled draft') + '\u201d', 7000, [
    { label: 'Undo', run: () => { rvLineBack(was); RV.sel = moved.id; rvRender(); } },
    { label: earlier ? 'Make it the later one' : 'Make it the earlier one', run: () => { rvLineBack(was); rvJoin(RV.items[target.id], RV.items[moved.id], !earlier); } },
  ]);
}
// Taken out of its line: a draft of its own again (with Undo).
function rvUnjoin(x) {
  const line = x.line;
  if (!line) return;
  const was = rvLineWas(rvLineOf(x)), word = rvStepWord(x.kind);
  rvSet(x, { line: undefined, lineAt: undefined });
  rvRenumber(line);
  RV.sel = x.id;
  rvRender();
  toast('Taken out of the ' + word + 's', 6000, { label: 'Undo', run: () => { rvLineBack(was); RV.sel = x.id; rvRender(); } });
}
// Join with: the drafts it could join, the same name first (where there's
// no dragging, as on an iPad).
function rvJoinPick(x) {
  const mine = rvLineOf(x), others = rvHeads().filter(y => !mine.includes(y));
  if (!others.length) { toast('No other drafts to join it with.', 3000); return; }
  const same = y => (y.name && y.name === x.name ? 0 : 1);
  const list = others.sort((a, b) => same(a) - same(b) || (b.added || 0) - (a.added || 0)).slice(0, 12);
  const at = document.querySelector('#rvDet [data-rv-act="join"]') || document.querySelector('#rvDet .act-more summary') || $('#rvList');
  const det = document.querySelector('#rvDet details.act-more[open]');
  if (det) det.open = false;
  rvMenu('rvJoinMenu', 'Join with', [{ head: 'Make it a ' + rvStepWord(x.kind) + ' of\u2026' }].concat(list.map(y => ({ k: y.id, icon: '<span class="rv-dot ' + (RV_KINDS[y.kind] || RV_KINDS.colleague).cls + '" aria-hidden="true"></span>', title: y.title || 'Untitled draft', sub: [y.name, rvLineOf(y).length > 1 ? rvStepChip(y) : ''].filter(Boolean).join(' \u00b7 ') }))), at, id => rvJoin(RV.items[id], RV.items[x.id]), { cls: 'rv-join-menu' });
}
/* ---- a draft added to the library */
// Add to library (a Feedback or Supervision draft's More): an Unpublished
// publication made from it, its PDF a copy (with your marks, or clean),
// your notes with it if you like; the report stays here. The draft keeps
// the cite key it was given (x.lib: { k, b: the library's .bib }), so a
// later version updates the same publication. A journal's manuscript is
// confidential, so it's never added: Find it published looks for the
// published paper by its title, the only thing sent, and adds that.
const rvLibHas = y => {
  const e = y && y.lib && BYKEY.get(y.lib.k), b = LIBS.current && LIBS.current.bibId;
  return e && !e.ib && (!y.lib.b || !b || y.lib.b === b) ? e : null;
};
// The publication a draft's line was added as, and the version it's from.
function rvLibOf(x) {
  for (const y of rvLineOf(x).slice().reverse()) { const e = rvLibHas(y); if (e) return { e, from: y }; }
  return null;
}
// The draft a publication came from (the latest version added).
function rvDraftOf(e) {
  if (!e || e.ib || !reviewsOn()) return null;
  const l = rvLive().filter(y => y.lib && y.lib.k === e.k && rvLibHas(y) === e);
  return l.sort((a, b) => (b.lib.at || 0) - (a.lib.at || 0))[0] || null;
}
// (Its cite key changed in the library.)
function rvLibRekey(from, to) { rvLive().forEach(y => { if (y.lib && y.lib.k === from && rvLibSame(y)) rvSet(y, { lib: Object.assign({}, y.lib, { k: to }) }); }); }
const rvLibSame = y => !y.lib.b || !LIBS.current || y.lib.b === LIBS.current.bibId;
// In a publication's details: where it came from.
function rvFromLine(e) {
  const x = rvDraftOf(e);
  if (!x) return '';
  return '<p class="rv-lib-line"><span>From Reviews' + (rvLineOf(x).length > 1 ? ', version ' + esc(rvStepNo(x)) : '') + (x.done ? ' (archived)' : '') + '</span><button type="button" class="linkish" data-rv-draft="' + esc(x.id) + '">Show the draft</button></p>';
}
// In a draft's: that it's in the library.
function rvLibLine(x) {
  const l = rvJournal(x.kind) ? null : rvLibOf(x);
  if (!l) return '';
  return '<p class="rv-lib-line"><span>' + (l.from === x ? 'In your library' : 'Version ' + esc(rvStepNo(l.from)) + ' is in your library') + '</span><button type="button" class="linkish" data-rv-act="libshow">Show it</button></p>';
}
function rvLibItem(x, mi) {
  if (!gs) return '';
  if (rvJournal(x.kind)) return '<button type="button" role="menuitem" class="mi" data-rv-act="findpub">' + ICON.search + '<span class="op-text"><span>Find it published\u2026</span><span class="rv-mi-sub">By its title; nothing else is sent</span></span></button>';
  const l = rvLibOf(x);
  return l && l.from === x ? mi('libshow', ICON.lib, 'Show it in your library') : mi('tolib', ICON.lib, 'Add to library\u2026', 'As an unpublished manuscript');
}
// Shown in the library, or in Reviews.
function rvShowInLib(e) {
  if (!$('#reviews').hidden) hideReviews();
  if (!state.view.some(x => x.k === e.k)) {
    if (state.q) { $('#q').value = ''; state.q = ''; }
    if (state.group !== 'all') setGroup('all'); else refresh(false);
  }
  state.selKey = e.k;
  paint();
  renderDetail();
  revealSelected();
  if (phoneMQ.matches) go('detail');
}
function rvShowDraft(id) {
  const x = RV.items[id];
  if (!x || x.gone || !reviewsOn()) return;
  if (RV.q) rvSearch(false);
  RV.view = x.done ? 'done' : 'all';
  RV.base = RV.view;
  store.set('rvView', RV.view); store.set('rvBase', RV.base);
  RV.sel = id;
  if (x.line && !rvIsLatest(x)) { RV_OPEN.add(x.line); store.set('rvOpenLines', [...RV_OPEN]); }
  showReviews();
}
detailEl.addEventListener('click', ev => { const b = ev.target.closest('[data-rv-draft]'); if (b) rvShowDraft(b.dataset.rvDraft); });

// Whose it is, in full: the name kept with the draft, if it has a surname;
// or one on its first page that starts with it.
const rvFullName = s => /\S\s+\S/.test(String(s || '').trim());
async function rvAuthorFrom(x) {
  const first = String(x.name || '').trim();
  if (!first || /[,;&]/.test(first)) return '';
  const fl = rvEntry(x).files && rvEntry(x).files[0];
  if (!fl) return '';
  const look = async doc => (await (await doc.getPage(1)).getTextContent()).items.map(i => (i.str || '') + (i.hasEOL ? '\n' : '')).join('');
  let text = '';
  if (V.doc && V.file && V.file.id === fl.id) text = await look(V.doc);
  else {
    const task = openPdf(await loadPdfJs(), { data: (await getPdfBytes(fl)).slice(0) });
    try { text = await look(await task.promise); } finally { task.destroy(); }
  }
  const m = new RegExp('(?:^|[^\\p{L}])(' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[ \\t]+\\p{Lu}[\\p{L}.\u2019\'-]*){1,3})', 'u').exec(text.slice(0, 4000));
  return m ? m[1].replace(/[ \t]+/g, ' ').trim() : '';
}
function rvLibSheet(x, apart) {
  if (!gs || rvJournal(x.kind)) return;
  if (sheet) { toast('Save or cancel what\u2019s open first.', 3000); return; }
  const had = apart ? null : rvLibOf(x);
  if (had && had.from === x) { rvShowInLib(had.e); return; }
  rvAddClose();
  const e = had && had.e, pdf = !!(x.fileId && !x.trashed), n = rvLineOf(x).length > 1 ? ' of version ' + rvStepNo(x) : '';
  const old = e && readablePdfs(e)[0];
  const row = (label, body, cls) => '<div class="rv-add-row' + (cls ? ' ' + cls : '') + '"><span>' + label + '</span><div>' + body + '</div></div>';
  const tick = (name, on, words, sub) => '<label class="rv-lib-ck"><input type="checkbox" name="' + name + '"' + (on ? ' checked' : '') + '><span>' + words + (sub ? '<small>' + sub + '</small>' : '') + '</span></label>';
  const which = '<div class="seg rv-lib-seg" role="radiogroup" aria-label="Its PDF">' + [['marks', 'With my marks'], ['clean', 'Clean copy']].concat(e ? [] : [['none', 'No PDF']])
    .map(o => '<button type="button" role="radio" data-rvl-pdf="' + o[0] + '" aria-checked="' + (o[0] === 'marks') + '">' + o[1] + '</button>').join('') + '</div><small class="rv-lib-said"></small>';
  const year = String(new Date(x.added || Date.now()).getFullYear()), notes = String(x.notes || '').trim();
  let h;
  if (e) {
    const diff = [];
    if (pdf) diff.push(tick('pdf', true, 'Its PDF becomes version ' + esc(rvStepNo(x)), old ? esc(old.n) + ', with any marks on it, goes to the Trash for ' + TR_DAYS + ' days' : '') + '<div class="rv-lib-in">' + which + '</div>');
    if (x.title && norm(x.title) !== norm(shownValue(e.f.title || ''))) diff.push(tick('title', true, 'Its title: \u201c' + esc(x.title) + '\u201d', 'Now \u201c' + esc(e.f.title || '') + '\u201d'));
    if (year > String(e.f.year || '')) diff.push(tick('year', true, 'Its year: ' + esc(year), e.f.year ? 'Now ' + esc(e.f.year) : ''));
    if (x.abstract && x.abstract.trim() !== String(e.f.abstract || '').trim()) diff.push(tick('abstract', !e.f.abstract, 'Its abstract', e.f.abstract ? 'The new one is different' : ''));
    h = '<p class="rv-add-line">Version ' + esc(rvStepNo(had.from)) + ' of this draft is in your library. This is version ' + esc(rvStepNo(x)) + '.</p>' +
      '<div class="rv-lib-have"><b>' + esc(e.f.title || e.k) + '</b><small>' + esc([e.authorsShort, e.f.year, e.k].filter(Boolean).join(' \u00b7 ')) + '</small></div>' +
      '<div class="rv-lib-list">' + diff.join('') + (x.done ? '' : tick('archive', true, 'Archive the draft in Reviews', 'Its versions and their reports are kept there')) + '</div>' +
      '<p class="rv-add-line">Its cite key, groups, keywords and notes stay as they are.</p>' +
      '<div><button type="button" class="linkish" data-rvl-apart>Add as a separate publication instead</button></div>';
  } else {
    h = '<label class="rv-add-row"><span>Title</span><input name="title" autocomplete="off"></label>' +
      row('<label for="rvlWho">Authors</label>', '<input name="who" id="rvlWho" autocomplete="off" placeholder="First Last and First Last"><small class="rv-lib-who" role="status"></small>', 'rv-lib-top') +
      '<label class="rv-add-row"><span>Year</span><input name="year" inputmode="numeric" class="rv-lib-year" autocomplete="off"></label>' +
      '<label class="rv-add-row"><span>Note</span><input name="note" autocomplete="off"></label>' +
      (pdf ? row('PDF' + esc(n), which, 'rv-lib-top rv-lib-pdf') : '') +
      (notes || !x.done ? row('Also', (notes ? tick('notes', true, 'Copy my notes', 'The report stays in Reviews') : '') + (x.done ? '' : tick('archive', true, 'Archive the draft in Reviews', rvLineOf(x).length > 1 ? 'Its versions and their reports are kept there' : 'It\u2019s kept there, with its report')), 'rv-lib-top') : '') +
      '<div class="rv-lib-apa"><small>How it will be cited (APA)</small><p></p></div>';
  }
  const wrap = document.createElement('div');
  wrap.className = 'rv-add-wrap';
  wrap.innerHTML = '<div class="np-scrim" data-rva-x></div><form class="rv-add rv-lib" role="dialog" aria-modal="true" aria-labelledby="rvLibH" novalidate>' +
    '<div class="sheet-head rv-add-head"><button type="button" class="tb-btn sheet-x" data-rva-x aria-label="Cancel" title="Cancel (Esc)">' + ICON.x + '</button><h2 id="rvLibH">' + (e ? 'Already in your library' : 'Add to library') + '</h2><button type="submit" class="btn primary sheet-go">' + (e ? 'Update' : 'Add') + '</button></div>' +
    h + '<p class="rv-lib-err" role="alert" hidden></p></form>';
  document.body.appendChild(wrap);
  RVA.wrap = wrap;
  RVA.file = RVA.pdf = RVA.after = null;
  const form = wrap.querySelector('form'), box = form.elements, says = s => { const p = form.querySelector('.rv-lib-err'); p.hidden = !s; p.textContent = s || ''; if (s) p.scrollIntoView({ block: 'nearest' }); };
  let how = 'marks', warned = '';
  const setHow = k => {
    how = k;
    form.querySelectorAll('[data-rvl-pdf]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.rvlPdf === k)));
    const s = form.querySelector('.rv-lib-said');
    if (s) s.textContent = { marks: 'Your highlights and comments go with it.', clean: 'Without your highlights and comments.', none: 'Its details only.' }[k];
  };
  const valsNow = () => {
    const v = { title: box.title.value.trim(), author: namesFromList(box.who.value) || box.who.value.trim(), year: box.year.value.trim(), note: box.note.value.trim() || 'Unpublished manuscript' };
    Object.keys(v).forEach(k => { if (!v[k]) delete v[k]; });
    return v;
  };
  const cite = () => {
    const v = valsNow(), p = form.querySelector('.rv-lib-apa p');
    try { p.innerHTML = apaCitationOf(newEntry('unpublished', 'x', v, '', false)).html; } catch (err) { p.textContent = ''; }
  };
  setHow('marks');
  if (!e) {
    box.title.value = x.title || '';
    box.who.value = String(x.name || '').trim();
    box.year.value = year;
    box.note.value = 'Unpublished manuscript';
    cite();
    form.addEventListener('input', () => { warned = ''; says(''); cite(); });
    if (pdf && x.name && !rvFullName(x.name)) {
      const was = box.who.value;
      absWithin(rvAuthorFrom(x), 30000).then(w => {
        if (!w || RVA.wrap !== wrap || box.who.value !== was) return;
        box.who.value = w;
        form.querySelector('.rv-lib-who').textContent = 'From its first page. In Reviews it\u2019s under \u201c' + was + '\u201d.';
        cite();
      }).catch(() => {});
    }
  }
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const go = form.querySelector('.sheet-go');
    if (go.disabled) return;
    const on = k => !!(box[k] && box[k].checked);
    let vals = null;
    if (e) {
      vals = {};
      if (on('title')) vals.title = x.title;
      if (on('year')) vals.year = year;
      if (on('abstract')) vals.abstract = x.abstract;
      if (!Object.keys(vals).length && !on('pdf')) { says('Nothing is ticked to change.'); return; }
    } else {
      vals = valsNow();
      if (!vals.title) { box.title.focus(); says('Add its title.'); return; }
      if (!vals.author) { box.who.focus(); says('Add who wrote it.'); return; }
      if (x.abstract) vals.abstract = x.abstract;
      if (notes && on('notes')) vals.annote = notes;
      // (As Add does: said once, then a second press adds it.)
      const mine = dupKeys({ f: vals, a: parseNamesLite(vals.author) }), same = ENTRIES.find(y => dupKeys(y).some(k => mine.includes(k)));
      if (same && warned !== same.k) { warned = same.k; says('This looks like \u201c' + (same.f.title || same.k) + '\u201d (' + [same.authorsShort, same.f.year].filter(Boolean).join(', ') + '), already in your library. Press Add again to add it anyway.'); return; }
    }
    if (Object.values(vals).some(v => !balanced(v))) { says('There are unbalanced braces { } in it: check the title, abstract and notes.'); return; }
    const want = pdf && how !== 'none' && (!e || on('pdf')), archive = on('archive'), kind = how;
    if (want && isOffline()) { says('Its PDF needs a connection. ' + (e ? 'Try again once you\u2019re back online.' : 'Choose No PDF to add it now, or try again once you\u2019re back online.')); return; }
    // (Its PDF first: nothing is added if it can't be had.)
    let file = null;
    if (want) {
      go.disabled = true; go.classList.add('busy');
      const was = go.textContent;
      go.textContent = 'Getting its PDF\u2026';
      try {
        let bytes = await rvDraftBytes(x);
        if (kind === 'clean') bytes = (await cleanPdf(bytes)).bytes;
        file = new File([bytes.slice(0)], (x.fileName || rvTitleOf(x.title) || 'Draft').replace(/(\.pdf)?$/i, '.pdf'), { type: 'application/pdf' });
      } catch (err) { says('Couldn\u2019t get its PDF: ' + errText(err)); }
      go.disabled = false; go.classList.remove('busy'); go.textContent = was;
      if (!file || RVA.wrap !== wrap) return;
    }
    rvAddClose();
    if (e) rvLibUpdate(x.id, e.k, vals, file, old, archive);
    else rvLibAdd(x.id, vals, file, archive);
  });
  wrap.addEventListener('click', ev => {
    const s = ev.target.closest('[data-rvl-pdf]');
    if (s) { setHow(s.dataset.rvlPdf); return; }
    if (ev.target.closest('[data-rva-x]')) rvAddClose();
    else if (ev.target.closest('[data-rvl-apart]')) rvLibSheet(x, true);
  });
  wrap.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); rvAddClose(); return; }
    // (The arrows, along its PDF's choices.)
    const s = ev.target.closest('[data-rvl-pdf]'), d = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
    if (!s || !d) return;
    ev.preventDefault();
    const l = [...form.querySelectorAll('[data-rvl-pdf]')], b = l[(l.indexOf(s) + d + l.length) % l.length];
    setHow(b.dataset.rvlPdf); b.focus();
  });
  (e ? form.querySelector('.sheet-go') : box.who).focus();
}
// (Its line archived with it, as Archived does; those moved, to undo.)
async function rvLibArchive(x) {
  const l = rvLineOf(x).filter(y => !y.done).map(y => y.id);
  for (const id of l) await rvDone(RV.items[id], true, true);
  return l;
}
async function rvLibAdd(id, vals, file, archive) {
  const e = await addAtOnce({ type: 'unpublished', vals, groups: [], pdf: file, toRead: false, quiet: true }, '\u201c' + shortTitle(vals.title) + '\u201d', null);
  const x = RV.items[id];
  if (!e || !x) return;
  const y = rvSet(x, { lib: { k: e.k, b: LIBS.current ? LIBS.current.bibId : '', at: Date.now() } });
  const gone = archive ? await rvLibArchive(y) : [];
  if (!sheet && $('#viewer').hidden) rvShowInLib(e);
  toast('Added to your library' + (gone.length ? ', and archived in Reviews' : '') + (file ? '. Its PDF is uploading.' : '.'), 8000, { label: 'Undo', run: () => rvLibUndo(id, e.k, gone) });
}
// Undone: out of the library (to the Trash), and the draft as it was.
async function rvLibUndo(id, k, gone) {
  // (Its PDF not sent yet: not sent. On its way: waited for, or it would be
  // filed with nothing to go with.)
  const mine = () => PDFUP.jobs.filter(j => j.key === k);
  if (!PDFUP.busy) for (const j of mine()) await pdfDrop(j);
  if (mine().some(j => !j.stuck)) toast('Waiting for its PDF to finish uploading\u2026', 0, null, true);
  for (let t = 0; t < 240 && mine().some(j => !j.stuck); t++) await new Promise(r => setTimeout(r, 500));
  const done = await trMove([k]);
  if (!done.length) return;
  const x = RV.items[id];
  if (x) rvSet(x, { lib: undefined });
  for (const g of gone) { const y = RV.items[g]; if (y && y.done) await rvDone(y, false, true); }
  toast('Undone: it\u2019s out of your library, and in the Trash for ' + TR_DAYS + ' days', 4000);
}
async function rvLibUpdate(id, k, vals, file, old, archive) {
  const e = BYKEY.get(k), x = RV.items[id];
  if (!e || !x) return;
  try { if (Object.keys(vals).length) await writeEdit(e, vals, [], []); }
  catch (err) { toast('Couldn\u2019t update it: ' + errText(err), 8000, null, false, 'problem'); return; }
  if (file) pdfSend(e, file, Object.assign({ quiet: true }, old ? { replace: true, replaceId: old.id, oldName: old.n } : {}));
  const y = rvSet(x, { lib: { k, b: LIBS.current ? LIBS.current.bibId : '', at: Date.now() } });
  const no = rvStepNo(y), gone = archive ? await rvLibArchive(y) : [];
  if (!sheet && $('#viewer').hidden) rvShowInLib(BYKEY.get(k) || e);
  toast('Updated from version ' + no + (gone.length ? ', and archived in Reviews' : '') + (file ? '. Its new PDF is uploading.' : '.'), 5000);
}
// The published paper, looked for in Add by the draft's title alone.
function rvFindPublished(x) {
  if (!String(x.title || '').trim()) { toast('Add its title first.', 3000); return; }
  if (sheet) { toast('Save or cancel what\u2019s open first.', 3000); return; }
  if (isOffline()) { toast('Looking for it needs a connection.', 3500); return; }
  hideReviews();
  relAddFrom({ search: x.title.trim() });
}
// + 's menu: From a file (a PDF, then Add), or without one.
function rvAddMenu(btn) {
  if (RVM.el && RVM.el.id === 'rvAddMenu') { rvMenuClose(); return; }
  rvMenu('rvAddMenu', 'Add a draft', [{ head: 'Add a draft' },
    { k: 'file', icon: ICON.doc, title: 'From this device\u2026', sub: 'A PDF here, then its details' }]
    .concat(gs && driveHere() ? [{ k: 'drive', icon: ICON.drive, title: 'From Google Drive\u2026', sub: 'A copy of a PDF in your Drive' }] : [])
    .concat([{ k: 'none', icon: ICON.plus, title: 'Without a PDF', sub: 'Its details only; attach its PDF later' }]),
    btn, k => { if (k === 'file') { RVA.attach = null; $('#rvFile').click(); } else if (k === 'drive') rvFromDrive(); else rvAddSheet(null); }, { btn, alignRight: true });
}
// Reviews' menus (+'s v, the first tab's v, a draft's, a group's): as the
// library's, they go with Esc, a tap elsewhere, or leaving Reviews; Up and
// Down move in them. items: { head } or { k, icon, title, sub, ct,
// checked (a tick), check (a tick box), danger }.
const RVM = { el: null, back: null, btn: null };
function rvMenuClose(refocus) {
  const m = RVM.el;
  RVM.el = null;
  if (!m) return;
  m.remove();
  if (RVM.btn) RVM.btn.setAttribute('aria-expanded', 'false');
  if (refocus && RVM.back && RVM.back.isConnected) RVM.back.focus({ preventScroll: true });
  RVM.btn = null;
}
function rvMenu(id, label, items, at, onPick, opts = {}) {
  rvMenuClose();
  const m = document.createElement('div');
  m.className = 'menu-list pdf-menu link-menu recent-menu rv-menu ' + (opts.cls || 'add-menu');
  m.id = id;
  m.setAttribute('role', 'menu');
  m.setAttribute('aria-label', label);
  m.innerHTML = items.map(it => it.head != null ? '<div class="menu-head">' + esc(it.head) + '</div>' :
    '<button type="button" role="' + (it.check != null ? 'menuitemcheckbox' : it.checked != null ? 'menuitemradio' : 'menuitem') + '"' +
    (it.check != null ? ' aria-checked="' + !!it.check + '"' : it.checked != null ? ' aria-checked="' + !!it.checked + '"' : '') +
    ' class="mi' + (it.danger ? ' mi-danger' : '') + (it.side !== undefined ? ' mi-has-side' : '') + '" data-rvm="' + esc(it.k) + '">' + (it.icon || '') +
    '<span class="op-text"><span class="rc-title">' + esc(it.title) + '</span>' + (it.sub ? '<span class="rc-sub">' + esc(it.sub) + '</span>' : '') + '</span>' +
    (it.checked || it.check ? '<span class="rlw-tick" aria-hidden="true">\u2713</span>' : '') + (it.ct != null ? '<span class="lm-ct">' + esc(String(it.ct)) + '</span>' : '') + '</button>' +
    (it.side ? '<button type="button" class="btn mi-side" data-rvm-side="' + esc(it.k) + '">' + esc(it.side) + '</button>' : '')).join('');
  document.body.appendChild(m);
  Object.assign(RVM, { el: m, back: document.activeElement, btn: opts.btn || null });
  if (RVM.btn) RVM.btn.setAttribute('aria-expanded', 'true');
  const r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, opts.alignRight ? r.right - m.offsetWidth : r.left)) + 'px';
  let top = r.bottom + 6;
  if (top + m.offsetHeight > innerHeight - 8) top = Math.max(8, r.top - m.offsetHeight - 6);
  m.style.top = top + 'px';
  m.addEventListener('click', ev => {
    const sd = ev.target.closest('[data-rvm-side]');
    if (sd) { rvMenuClose(true); onPick(sd.dataset.rvmSide, true); return; }
    const b = ev.target.closest('[data-rvm]');
    if (!b) return;
    // (Cmd-click: as its side button, if it has one.)
    const side = (ev.metaKey || ev.ctrlKey) && !!m.querySelector('[data-rvm-side="' + CSS.escape(b.dataset.rvm) + '"]');
    rvMenuClose(true);
    onPick(b.dataset.rvm, side);
  });
  m.addEventListener('keydown', ev => {
    const its = [...m.querySelectorAll('[data-rvm], [data-rvm-side]')], i = its.indexOf(document.activeElement);
    if (!its.length) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); its[(i + 1) % its.length].focus(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); its[(i - 1 + its.length) % its.length].focus(); }
    else if (ev.key === 'Home') { ev.preventDefault(); its[0].focus(); }
    else if (ev.key === 'End') { ev.preventDefault(); its[its.length - 1].focus(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); rvMenuClose(true); }
    else if (ev.key === 'Tab') rvMenuClose();
  });
  const first = m.querySelector('[data-rvm][aria-checked="true"]') || m.querySelector('[data-rvm]');
  if (first) first.focus({ preventScroll: true });
  return m;
}
document.addEventListener('pointerdown', ev => {
  if (RVM.el && !RVM.el.contains(ev.target) && !(RVM.btn && RVM.btn.contains(ev.target))) rvMenuClose();
}, true);
// (What a draft's buttons and menus do, by name.)
function rvAct(k, x) {
  if (k === 'read') rvOpen(x);
  else if (k === 'copyrep') rpCopy(false, x);
  else if (k === 'copyed') rpCopy(true, x);
  else if (k === 'pdfrep') rpPdf(x);
  else if (k === 'annot') rpAnnotated(x);
  else if (k === 'edit') rvAddSheet(null, null, x);
  else if (k === 'editabs') rvAddSheet(null, null, x, 'abstract');
  else if (k === 'remove') rvRemove(x);
  else if (k === 'attach') { RVA.attach = x.id; $('#rvFile').click(); }
  else if (k === 'done') rvDoneLine(x, !x.done);
  else if (k === 'newstep') rvAddSheet(null, rvLatest(x));
  else if (k === 'join') rvJoinPick(x);
  else if (k === 'tolib') rvLibSheet(x);
  else if (k === 'libshow') { const l = rvLibOf(x); if (l) rvShowInLib(l.e); }
  else if (k === 'findpub') rvFindPublished(x);
  else if (k === 'unline') rvUnjoin(x);
  else if (k === 'untrash') rvUntrashPdfs(x).then(ok => { if (ok) toast('Its PDF is restored.', 3000); });
}
// A line archived (or taken out) as one: its latest said, with Undo; the
// earlier ones with it, quietly.
function rvDoneLine(x, on) {
  const others = rvLineOf(x).filter(y => y !== x && !!y.done !== on);
  Promise.all(others.map(y => rvDone(y, on, true))).catch(err => toast('Couldn\u2019t move an earlier one\u2019s PDF: ' + errText(err), 5000));
  return rvDone(RV.items[x.id] || x, on, false, others.map(y => y.id));
}
// Archived (or taken out), with Undo.
function rvDone(x, on, quiet, also) {
  // (Settings > Reviews: a journal draft archived, its PDFs go to the Trash;
  // taken out of the Archive, they come back first, so a draft in your
  // reviews never has its PDF in the Trash.)
  const trash = on && rvArchiveTrash() && rvJournal(x.kind) && rvPdfsOf(x).length > 0 && !x.trashed;
  const undo = { label: 'Undo', run: async () => {
    await going;
    const y = RV.items[x.id];
    if (!y) return;
    await rvDone(y, !on, true);
    // (Its line's others, archived with it, back with it.)
    for (const id of also || []) { const z = RV.items[id]; if (z && !!z.done === on) await rvDone(z, !on, true); }
    RV.sel = x.id; rvRender();
  } };
  let going;
  if (on) {
    rvSet(x, { done: Date.now() });
    if (trash && (isOffline() || !gs)) {
      going = Promise.resolve();
      if (!quiet) toast('Archived, but offline: its PDF stays where it is. Archive it again once you’re online to move it to the Trash.', 7000);
      return going;
    }
    going = trash ? rvTrashPdfs(x) : Promise.resolve();
    if (!quiet) toast(trash ? 'Archived; ' + (rvPdfsOf(x).length > 1 ? 'its PDFs go' : 'its PDF goes') + ' to the Trash for 45 days, the report kept.' : rvPdfsOf(x).length ? 'Archived, with its PDF.' : 'Archived.', 6000, undo);
    return going;
  }
  if (!x.trashed) {
    rvSet(x, { done: null });
    if (!quiet) toast('Back in your reviews.', 5000, undo);
    return (going = Promise.resolve());
  }
  going = rvUntrashPdfs(x).then(ok => {
    if (!ok) return;
    const y = RV.items[x.id];
    if (y) rvSet(y, { done: null });
    if (!quiet) toast('Back in your reviews, with its PDF.', 5000, undo);
  });
  return going;
}
const rvArchiveTrash = () => !!(RV.prefs.archiveTrash && RV.prefs.archiveTrash.on);
// (A draft's PDFs: its own, and the referees' reports on it.)
const rvPdfsOf = x => [x.fileId ? { id: x.fileId, n: x.fileName || 'Draft.pdf' } : null]
  .concat((x.referees || []).filter(r => r.fileId).map(r => ({ id: r.fileId, n: r.fileName || 'Referee report.pdf' }))).filter(Boolean);
// Into the Trash (Linden > Trash, 45 days, Restore there), noted on the
// draft as trashed, so Read says where its PDF is and offers it back.
async function rvTrashPdfs(x) {
  const files = rvPdfsOf(x);
  if (!files.length || !gs || x.trashed) return;
  try {
    const r = await callServer('trashThing', { kind: 'review', item: { title: x.title || 'Untitled draft', who: rvNameText(x), year: '', review: x.id }, files });
    trSet(r.trash);
    if (!(r.item.files || []).length) {
      // (Nothing moved: no note in the Trash for it.)
      try { trSet(await callServer('forgetTrash', { ids: [r.item.id] })); } catch (e) { /* an empty note, to delete */ }
      toast('Archived, but its PDF couldn’t go to the Trash.', 6000);
      return;
    }
    const y = RV.items[x.id];
    if (!y) return;
    rvSet(y, { trashed: { id: r.item.id, at: Date.now() } });
    // (Taken out of the Archive meanwhile: straight back.)
    const z = RV.items[x.id];
    if (z && !z.done) await rvUntrashPdfs(z);
  } catch (err) { toast('Archived, but its PDF couldn’t go to the Trash: ' + errText(err), 6000); }
}
// Back from the Trash, where they were. Says whether they are.
async function rvUntrashPdfs(x) {
  const t = x && x.trashed;
  if (!t) return true;
  if (isOffline()) { toast('Its PDF is in the Trash; restoring it needs a connection.', 4500); return false; }
  try {
    trSet((await callServer('untrashThing', { id: t.id })).trash);
  } catch (err) {
    if (!/isn.t in the Trash/.test(errText(err))) { toast('Couldn’t restore its PDF from the Trash: ' + errText(err), 6000); return false; }
    // (Not there: restored already, on another device or from the Trash
    // itself; or, 45 days on, deleted for good. Its file ids are kept, as
    // they may still be good.)
    const y = RV.items[x.id];
    if (y) rvSet(y, { trashed: null });
    toast('It isn’t in the Trash any more: restored already, or deleted for good after 45 days.', 6000);
    return true;
  }
  const y = RV.items[x.id];
  if (y) rvSet(y, { trashed: null });
  return true;
}
// (A draft whose PDF is in the Trash: said so, to put back and read.)
function rvTrashedSay(x, then) {
  toast('Its PDF is in the Trash, since it was archived.', 6000, { label: 'Restore', run: async () => { if (await rvUntrashPdfs(x)) { const y = RV.items[x.id]; if (y && then) then(y); } } });
}
let rvDetHeight = () => {};
// The handle above the details pane: dragged (or Up and Down on it), the
// pane taller or shorter, kept as left.
(() => {
  const sp = $('#rvSplit'), rv = $('#reviews');
  // (One height for Details, Notes and Report, as the library's details
  // keep theirs: the switch never moves the handle.)
  const key = () => 'rvDetH';
  rvDetHeight = () => { const h = store.get(key(), store.get('rvDetH.details', 0)); rv.style.setProperty('--rv-det-h', h ? h + 'px' : '42%'); };
  rvDetHeight();
  const set = h => {
    const max = $('#reviews .rv-main').getBoundingClientRect().height - 120;
    h = Math.round(Math.max(150, Math.min(max, h)));
    rv.style.setProperty('--rv-det-h', h + 'px');
    return h;
  };
  let y0 = null, start = 0;
  sp.addEventListener('pointerdown', ev => { y0 = ev.clientY; start = $('#rvDet').getBoundingClientRect().height; try { sp.setPointerCapture(ev.pointerId); } catch (err) { /* (a pointer no longer down) */ } });
  sp.addEventListener('pointermove', ev => { if (y0 != null) set(start - (ev.clientY - y0)); });
  const end = () => { if (y0 == null) return; y0 = null; store.set(key(), Math.round($('#rvDet').getBoundingClientRect().height)); };
  sp.addEventListener('pointerup', end);
  sp.addEventListener('pointercancel', end);
  sp.addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    store.set(key(), set($('#rvDet').getBoundingClientRect().height + (ev.key === 'ArrowUp' ? 24 : -24)));
  });
})();
// A draft removed from Reviews (Undo puts it back). Its PDF stays in
// Linden > Reviews in Drive: never deleted here.
function rvRemove(x) {
  rvSet(x, { gone: 1 });
  RV.sel = null;
  rvRender();
  toast('Removed \u201c' + (x.title || 'the draft') + '\u201d. ' + (x.trashed ? 'Its PDF is in the Trash.' : x.fileId ? 'Its PDF stays in LibLande \u203a Reviews.' : ''), 6000, { label: 'Undo', run: () => { const y = RV.items[x.id]; if (y) { rvSet(y, { gone: undefined }); RV.sel = x.id; rvRender(); } } });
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
      rvOpenView('g:' + g.id);
      return;
    }
    rvRender();
  };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } });
  inp.addEventListener('blur', () => finish(true));
  inp.focus();
}
function rvGroupRename(g, row) {
  renameInRow(row, g.name, to => {
    if (to) rvPut(Object.assign({}, RV.groups[g.id] || g, { name: to }), 'groups'); else rvRender();
  }, to => rvGroups().some(y => y.id !== g.id && y.name === to) ? 'There\u2019s already a group called \u201c' + to + '\u201d.' : '');
}
// (Its \u22ef in the sidebar, as the library's groups have.)
function rvGroupMore(b) {
  const g = RV.groups[b.closest('.rv-g').dataset.rvView.slice(2)];
  if (g) groupMenu(g.name, b, row => rvGroupRename(g, row), () => rvGroupDelete(g));
}
// (A group deleted: its drafts stay, out of it.)
function rvGroupDelete(g) {
  const was = Object.assign({}, g), ins = rvLive().filter(x => (x.groups || []).includes(g.id)).map(x => x.id);
  rvPut({ id: g.id, name: g.name, gone: 1 }, 'groups');
  ins.forEach(id => { const x = RV.items[id]; rvSet(x, { groups: x.groups.filter(k => k !== g.id) }); });
  if (RV.view === 'g:' + g.id) { RV.view = RV.base; store.set('rvView', RV.view); }
  rvRender();
  toast('Deleted the group \u201c' + g.name + '\u201d.' + (ins.length ? ' Its ' + (ins.length === 1 ? 'draft stays' : ins.length + ' drafts stay') + ' in Reviews.' : ''), 6000, { label: 'Undo', run: () => {
    rvPut(Object.assign({}, was, { gone: undefined }), 'groups');
    ins.forEach(id => { const x = RV.items[id]; if (x && !(x.groups || []).includes(g.id)) rvSet(x, { groups: (x.groups || []).concat(g.id) }); });
    rvOpenView('g:' + g.id);
    toast('Undone', 2000);
  } });
}
function rvToGroup(x, gid, on) {
  const has = (x.groups || []).includes(gid);
  if (has === on) return;
  rvSet(x, { groups: on ? (x.groups || []).concat(gid) : x.groups.filter(id => id !== gid) });
}

// The search over the list: opened (from its button, Cmd-F or /), or
// closed and cleared.
function rvSearch(on) {
  RV.searching = on;
  if (!on) RV.q = '';
  $('#rvSearchBtn').setAttribute('aria-expanded', String(on));
  rvRenderList();
  if (on) { const i = $('#rvSearch'); if (i) { i.focus(); i.select(); } }
  else $('#rvList').focus({ preventScroll: true });
}
// (A hold on a touch screen: its timer, where, and whether it came.)
const RVH = { held: false };
const RVD = { id: null };
// The row a draft would join marked, and what dropping it there does said
// (at the top, as the library's).
let rvJoinEl = null;
function rvJoinMark(r, target, moved) {
  if (rvJoinEl && rvJoinEl !== r) rvJoinEl.classList.remove('join-on');
  rvJoinEl = r || null;
  const hint = $('#dropHint');
  if (!r) { if (hint.dataset.rv) { hint.hidden = true; delete hint.dataset.rv; } return; }
  r.classList.add('join-on');
  const word = rvStepWord(target.kind), n = rvLineOf(target).length + 1;
  hint.dataset.rv = '1';
  hint.textContent = 'Drop to make it ' + word + ' ' + n + ' of \u201c' + (rvLineOf(target)[0].title || 'Untitled draft') + '\u201d';
  hint.hidden = false;
}
// On a touch screen, as the library's rows: hold a draft, then drag it onto
// another (to join it) or onto a group in the sidebar (to put it in).
function rvHoldDrag(v) {
  let h = null;
  const stop = at => {
    if (!h) return;
    clearTimeout(h.timer);
    if (h.ghost) h.ghost.remove();
    rvJoinMark(null);
    document.querySelectorAll('#rvSide .rv-drop').forEach(g => g.classList.remove('rv-drop'));
    if (h.on) {
      RVH.held = true;
      setTimeout(() => { RVH.held = false; }, 400);
      const el = at && document.elementFromPoint(at.x, at.y), r = el && el.closest('.rv-row[data-rv]'), g = el && el.closest('#rvSide .rv-g.grp');
      const m = RV.items[h.id], y = r && RV.items[r.dataset.rv];
      if (m && y && !rvLineOf(y).includes(m)) rvJoin(y, m);
      else if (m && g) { const gid = g.dataset.rvView.slice(2); rvToGroup(m, gid, true); toast('Added to \u201c' + ((RV.groups[gid] || {}).name || 'the group') + '\u201d.'); }
    }
    h = null;
  };
  v.addEventListener('pointerdown', ev => {
    if (h || ev.pointerType === 'mouse') return;
    const row = ev.target.closest('.rv-row[data-rv]');
    if (!row || !RV.items[row.dataset.rv] || ev.target.closest('[data-rv-fold]')) return;
    h = { id: row.dataset.rv, pid: ev.pointerId, x0: ev.clientX, y0: ev.clientY, on: false };
    h.timer = setTimeout(() => {
      if (!h) return;
      h.on = true;
      h.ghost = document.createElement('div');
      h.ghost.className = 'drag-ghost';
      h.ghost.textContent = (RV.items[h.id] || {}).title || 'Untitled draft';
      document.body.appendChild(h.ghost);
      h.ghost.style.left = h.x0 + 'px'; h.ghost.style.top = h.y0 + 'px';
      if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) { /* (none) */ } }
    }, 450);
  });
  v.addEventListener('pointermove', ev => {
    if (!h || ev.pointerId !== h.pid) return;
    if (!h.on) { if (Math.hypot(ev.clientX - h.x0, ev.clientY - h.y0) > 8) { clearTimeout(h.timer); h = null; } return; }
    h.ghost.style.left = ev.clientX + 'px'; h.ghost.style.top = ev.clientY + 'px';
    const el = document.elementFromPoint(ev.clientX, ev.clientY), r = el && el.closest('.rv-row[data-rv]'), g = el && el.closest('#rvSide .rv-g.grp');
    const m = RV.items[h.id], y = r && RV.items[r.dataset.rv];
    if (y && m && !rvLineOf(y).includes(m)) rvJoinMark(r, y, m); else rvJoinMark(null);
    document.querySelectorAll('#rvSide .rv-drop').forEach(x => { if (x !== g) x.classList.remove('rv-drop'); });
    if (g) g.classList.add('rv-drop');
  });
  v.addEventListener('pointerup', ev => { if (h && ev.pointerId === h.pid) stop({ x: ev.clientX, y: ev.clientY }); });
  v.addEventListener('pointercancel', ev => { if (h && ev.pointerId === h.pid) stop(null); });
  v.addEventListener('touchmove', ev => { if (h && h.on) ev.preventDefault(); }, { passive: false });
  v.addEventListener('contextmenu', ev => { if (h) ev.preventDefault(); });
  // (The tap that ends a drag doesn't pick a row.)
  v.addEventListener('click', ev => { if (RVH.held && ev.target.closest('.rv-row[data-rv], [data-rv-view]')) { RVH.held = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
}

/* ---- Editorial: the referees' reports */
// An editorial draft's referees: each report a PDF (uploaded to
// Linden > Reviews > Editorial, read in the reader beside the
// manuscript, its passages added to the letter) or text pasted in, with
// the referee's recommendation; or a referee not in yet, so the count
// says how many are. Kept with the draft in reviews.json as referees:
// [{ id, label, decision, fileId, fileName, text, at }].
const RP_REF_DECS = ['accept', 'minor', 'major', 'reject'];
const rvRefIn = r => !!(r.fileId || (r.text && r.text.trim()));
function rvRefSummary(x) {
  const rs = x.referees || [], n = rs.filter(rvRefIn).length;
  const decs = rs.filter(r => r.decision).map(r => RV_DEC[r.decision]);
  return n + ' of ' + rs.length + ' in' + (decs.length ? ' \u00b7 ' + decs.join(', ') : '');
}
const RP_REF = { open: new Set(), up: new Map(), paste: null, rename: null };
function rvRefSet(x, rid, changes) {
  const rs = (x.referees || []).map(r => (r.id === rid ? Object.assign({}, r, changes, { at: Date.now() }) : r));
  return rvSet(x, { referees: rs });
}
function rvRefNext(x) {
  const n = (x.referees || []).reduce((m, r) => Math.max(m, +(/(\d+)\s*$/.exec(r.label || '') || [0, 0])[1]), 0);
  return { id: rvId(), label: 'Referee ' + (n + 1), decision: '', fileId: null, fileName: '', text: '', at: Date.now() };
}
function rpRenderReferees() {
  const x = RP.id && RV.items[RP.id], box = RP.host && RP.host.querySelector('.rp-referees');
  if (!x || !box) return;
  const rs = x.referees || [], n = rs.filter(rvRefIn).length;
  const decOpts = r => [['', 'No recommendation']].concat(RP_REF_DECS.map(d => [d, RV_DEC[d]]));
  let h = '<h4><span>Referees' + (rs.length ? ' <span class="rp-ref-n">' + n + ' of ' + rs.length + ' in</span>' : '') + '</span></h4>';
  if (!rs.length) h += '<p class="rp-hint">Their reports, each a PDF or pasted text, with what they recommend; a referee\u2019s PDF opens beside the manuscript, and Add to report puts a passage from it in your letter.</p>';
  h += '<ul class="rp-ref-list">' + rs.map(r => {
    const up = RP_REF.up.get(r.id), shown = RP_REF.open.has(r.id) && r.text;
    const name = RP_REF.rename === r.id
      ? '<input class="rp-ref-name-in" data-rp-ref-name="' + esc(r.id) + '" value="' + esc(r.label) + '" aria-label="The referee\u2019s name">'
      : '<span class="rp-ref-w' + (rvRefIn(r) ? '' : ' muted') + '">' + esc(r.label) + '</span>';
    const sel = opts => '<span class="rv-pick rp-ref-dec' + (r.decision ? '' : ' none') + '"><span class="rv-pick-t" aria-hidden="true">' + esc(r.decision ? RV_DEC[r.decision] : (rvRefIn(r) ? 'No recommendation' : 'Not in yet')) + '</span><select data-rp-ref-dec="' + esc(r.id) + '" aria-label="' + esc(r.label) + '\u2019s recommendation">' +
      opts.map(([v, t]) => '<option value="' + v + '"' + ((r.decision || '') === v ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' + ICON.chev + '</span>';
    const go = up ? '<span class="rp-ref-up">' + esc(up) + '</span>'
      : !rvRefIn(r) ? '<span class="muted rp-ref-wait">Not in yet</span><button type="button" class="btn quiet rp-h-btn" data-rp-ref-more="' + esc(r.id) + '" aria-haspopup="menu">' + ICON.plus + '<span>Add\u2026</span></button>'
      : r.fileId ? '<button type="button" class="btn quiet rp-h-btn" data-rp-ref-read="' + esc(r.id) + '" title="Read it beside the manuscript">' + ICON.read + '<span>Read</span></button>'
      : r.text ? '<button type="button" class="btn quiet rp-h-btn" data-rp-ref-show="' + esc(r.id) + '" aria-expanded="' + !!shown + '">' + (shown ? 'Hide' : 'Show') + '</button>' : '';
    return '<li class="rp-ref-row" data-rp-ref="' + esc(r.id) + '"><div class="rp-ref-top">' + name + (rvRefIn(r) || up ? sel(decOpts(r)) : '') + go +
      '<button type="button" class="tb-btn rp-ref-more" data-rp-ref-more="' + esc(r.id) + '" aria-label="More for ' + esc(r.label) + '" aria-haspopup="menu" title="More"><svg class="i dots" viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/></svg></button></div>' +
      (shown ? '<div class="rp-ref-text notes-rich">' + mdToHtml(r.text) + '</div>' : '') + '</li>';
  }).join('') + '</ul>';
  if (RP_REF.paste) h += '<div class="rp-ref-paste"><textarea aria-label="' + esc(RP_REF.paste.label) + '\u2019s report" placeholder="' + esc(RP_REF.paste.label) + '\u2019s report, pasted\u2026">' + esc(RP_REF.paste.text || '') + '</textarea><div class="rp-ref-paste-go"><button type="button" class="btn quiet" data-rp-ref-paste="no">Cancel</button><button type="button" class="btn primary" data-rp-ref-paste="yes">' + (RP_REF.paste.rid ? 'Save' : 'Add') + '</button></div></div>';
  else h += '<button type="button" class="btn quiet rp-ref-add" data-rp-ref-add aria-haspopup="menu">' + ICON.plus + '<span>Add a referee\u2019s report</span>' + ICON.chev + '</button>';
  box.innerHTML = h;
  const ta = box.querySelector('.rp-ref-paste textarea');
  if (ta && RP_REF.paste.focus) { RP_REF.paste.focus = false; ta.focus(); }
  const ni = box.querySelector('.rp-ref-name-in');
  if (ni) { ni.focus(); ni.select(); }
}
// (A PDF for a referee: uploaded to Editorial, named for the manuscript.)
const rvRefWho = r => (/^Referee \d+$/.test(r.label) ? r.label.toLowerCase() : r.label);
async function rvRefUpload(x, r, file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name || '') && file.type !== 'application/pdf') { toast('Only a PDF can be a referee\u2019s report here; paste its text instead.', 4500); return; }
  const name = ((x.ms || x.title || 'Manuscript').slice(0, 60) + ' - ' + r.label + '.pdf').replace(/[\\/:*?"<>|]+/g, ' ');
  RP_REF.up.set(r.id, 'Uploading\u2026');
  if (!(x.referees || []).some(y => y.id === r.id)) rvSet(x, { referees: (x.referees || []).concat(r) });
  rpRenderReferees();
  try {
    const info = await callServer('getReviewUploadInfo', { kind: 'editorial' });
    const up = await uploadPdf(file, name, info);
    RP_REF.up.delete(r.id);
    const now = RV.items[x.id];
    if (now) rvRefSet(now, r.id, { fileId: up.id, fileName: name });
  } catch (err) {
    RP_REF.up.delete(r.id);
    toast((err && err.message) || 'The PDF wasn\u2019t uploaded.', 6000);
  }
  rpRenderReferees();
}
// (Where a referee's PDF comes from: this device, or Google Drive.)
function rvRefPick(x, r, from) {
  if (from === 'drive') {
    callServer('pickFiles', { what: 'pdfs', title: 'Choose ' + rvRefWho(r) + '\u2019s report' }).then(async res => {
      const d = res && res.docs && res.docs[0];
      if (!d) return;
      const b = await getPdfBytes({ id: d.id, n: d.name });
      rvRefUpload(RV.items[x.id] || x, r, new File([b], d.name || 'Referee report.pdf', { type: 'application/pdf' }));
    }).catch(err => toast(errText(err), 5000, null, false, 'problem'));
    return;
  }
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'application/pdf,.pdf';
  inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (f) rvRefUpload(RV.items[x.id] || x, r, f); });
  inp.click();
}
function rvRefRead(x, r) {
  if (x.trashed) { rvTrashedSay(x, y => { const s = (y.referees || []).find(z => z.id === r.id); if (s) rvRefRead(y, s); }); return; }
  rpFlush();
  const e = rvRefEntry(x, r);
  openPaper(e, e.files[0]);
}
// A referee's pasted report, added to the end of the letter under their
// name (to say what they found, or send it on).
function rvRefToLetter(x, r) {
  const ed = RP.eds.body;
  if (!ed || !r.text) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = mdToHtml('## ' + r.label + '\n\n' + r.text.trim());
  nvEmpty(ed);
  [...tmp.childNodes].forEach(n => ed.appendChild(n));
  ed.dispatchEvent(new Event('input'));
  rpFlush();
  toast('Added ' + rvRefWho(r) + '\u2019s report to the end of the letter.', 3000);
}
function rvRefRemove(x, r) {
  const was = (x.referees || []).slice();
  rvSet(x, { referees: was.filter(y => y.id !== r.id) });
  rpRenderReferees();
  toast('Took out ' + r.label + '.' + (r.fileId ? ' Its PDF stays in LibLande \u203a Reviews \u203a Editorial.' : ''), 6000, { label: 'Undo', run: () => { const y = RV.items[x.id]; if (y) { rvSet(y, { referees: was }); rpRenderReferees(); } } });
}
function rvRefMenu(x, r, at) {
  const items = [{ head: r.label }]
    .concat(r.fileId ? [{ k: 'read', icon: ICON.read, title: 'Read', sub: 'Beside the manuscript' }] : [])
    .concat(r.text ? [{ k: 'letter', icon: ICON.plus, title: 'Add to the letter', sub: 'At its end, under the referee\u2019s name' }, { k: 'edit', icon: ICON.pencil, title: 'Change the text\u2026' }] : [])
    .concat(!rvRefIn(r) ? [{ k: 'dev', icon: ICON.doc, title: 'From this device\u2026' }].concat(gs && driveHere() ? [{ k: 'drive', icon: ICON.drive, title: 'From Google Drive\u2026' }] : []).concat([{ k: 'paste', icon: ICON.paste, title: 'Paste the report\u2026' }]) : [])
    .concat([{ k: 'rename', icon: ICON.pencil, title: 'Rename\u2026' }, { head: '' }, { k: 'remove', icon: ICON.trash, title: 'Remove', danger: true }]);
  rvMenu('rpRefMenu', r.label, items, at, k => {
    const y = RV.items[x.id], s = y && (y.referees || []).find(z => z.id === r.id);
    if (!s) return;
    if (k === 'read') rvRefRead(y, s);
    else if (k === 'letter') rvRefToLetter(y, s);
    else if (k === 'edit') { RP_REF.paste = { rid: s.id, label: s.label, text: s.text, focus: true }; rpRenderReferees(); }
    else if (k === 'paste') { RP_REF.paste = { rid: s.id, label: s.label, text: '', focus: true }; rpRenderReferees(); }
    else if (k === 'dev' || k === 'drive') rvRefPick(y, s, k);
    else if (k === 'rename') { RP_REF.rename = s.id; rpRenderReferees(); }
    else if (k === 'remove') rvRefRemove(y, s);
  }, { btn: at.nodeType ? at : null, alignRight: true });
}
function rvRefAddMenu(x, btn) {
  const r = rvRefNext(x);
  rvMenu('rpRefAdd', 'Add a referee\u2019s report', [{ head: r.label }, { k: 'dev', icon: ICON.doc, title: 'From this device\u2026' }]
    .concat(gs && driveHere() ? [{ k: 'drive', icon: ICON.drive, title: 'From Google Drive\u2026' }] : [])
    .concat([{ k: 'paste', icon: ICON.paste, title: 'Paste the report\u2026', sub: 'From an email or the journal\u2019s site' }, { k: 'wait', icon: ICON.clock, title: 'Not in yet', sub: 'Counted, to add the report when it comes' }]),
    btn, k => {
      const y = RV.items[x.id];
      if (!y) return;
      if (k === 'dev' || k === 'drive') rvRefPick(y, r, k);
      else if (k === 'paste') { RP_REF.paste = { rid: null, label: r.label, text: '', focus: true, r }; rpRenderReferees(); }
      else { rvSet(y, { referees: (y.referees || []).concat(r) }); rpRenderReferees(); }
    }, { btn });
}
// (Its clicks, in the report; says whether it took one.)
function rpRefereeClick(ev) {
  const t = ev.target, x = RP.id && RV.items[RP.id];
  if (!x || !t.closest('.rp-referees')) return false;
  const ref = id => (x.referees || []).find(r => r.id === id);
  const b = t.closest('[data-rp-ref-read], [data-rp-ref-show], [data-rp-ref-more], [data-rp-ref-add], [data-rp-ref-paste]');
  if (!b) return true;
  if (b.dataset.rpRefRead) { const r = ref(b.dataset.rpRefRead); if (r) rvRefRead(x, r); }
  else if (b.dataset.rpRefShow) { const id = b.dataset.rpRefShow; if (RP_REF.open.has(id)) RP_REF.open.delete(id); else RP_REF.open.add(id); rpRenderReferees(); }
  else if (b.dataset.rpRefMore) { const r = ref(b.dataset.rpRefMore); if (r) rvRefMenu(x, r, b); }
  else if (b.hasAttribute('data-rp-ref-add')) rvRefAddMenu(x, b);
  else if (b.dataset.rpRefPaste) {
    const p = RP_REF.paste, text = (RP.host.querySelector('.rp-ref-paste textarea') || {}).value || '';
    RP_REF.paste = null;
    if (b.dataset.rpRefPaste === 'yes' && p && text.trim()) {
      if (p.rid) rvRefSet(x, p.rid, { text: text.trim() });
      else rvSet(x, { referees: (x.referees || []).concat(Object.assign({}, p.r, { text: text.trim() })) });
    }
    rpRenderReferees();
  }
  return true;
}
// (A referee's recommendation chosen; a name typed.)
document.addEventListener('change', ev => {
  const s = ev.target.closest && ev.target.closest('[data-rp-ref-dec]'), x = RP.id && RV.items[RP.id];
  if (s && x) { rvRefSet(x, s.dataset.rpRefDec, { decision: s.value }); rpRenderReferees(); }
});
function rpRefRenameDone(inp, keep) {
  const x = RP.id && RV.items[RP.id], id = inp.dataset.rpRefName;
  RP_REF.rename = null;
  if (keep && x && inp.value.trim()) rvRefSet(x, id, { label: inp.value.trim() });
  rpRenderReferees();
}
document.addEventListener('keydown', ev => {
  const inp = ev.target.closest && ev.target.closest('[data-rp-ref-name]');
  if (!inp) return;
  if (ev.key === 'Enter') { ev.preventDefault(); rpRefRenameDone(inp, true); }
  else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); rpRefRenameDone(inp, false); }
}, true);
document.addEventListener('focusout', ev => { const inp = ev.target.closest && ev.target.closest('[data-rp-ref-name]'); if (inp && RP_REF.rename) setTimeout(() => { if (RP_REF.rename === inp.dataset.rpRefName) rpRefRenameDone(inp, true); }, 0); });

/* ---- wiring */
(() => {
  const v = $('#reviews');
  if (!v) return;
  $('#reviewsBtn').addEventListener('click', async () => {
    if (!$('#viewer').hidden) { rvFromReader(); return; }
    const out = rvPanesOut(RV_LIB_PANES(), 1);
    try { await rvSlide($('#readerPair'), $('#modeLib'), $('#reviewsBtn')); } finally {
      try { showReviews(); } finally { rvPanesBack(out); }
    }
    rvPanesIn(RV_PANES(), 1);
  });
  $('#vReviews').addEventListener('click', rvFromReader);
  const here = () => $('.rv-switch .rv-th.on');
  $('#rvToLib').addEventListener('click', async () => {
    const out = rvPanesOut(RV_PANES(), -1);
    try { await rvSlide($('.rv-switch'), here(), $('#rvToLib')); } finally {
      try { hideReviews(); } finally { rvPanesBack(out); }
    }
    rvPanesIn(RV_LIB_PANES(), -1);
  });
  // (The reader opens over Reviews, its switch sliding once, as Read's does.)
  // (As the library's Reader: its count lists the open papers.)
  $('#rvToReader').addEventListener('click', ev => {
    if (ev.target.closest('#rvReaderCt') && !phoneMQ.matches && PTABS.list.length) {
      clearTimeout(RB.t);
      if ($('#openMenu') && !RB.hov) { closeOpenMenu(); return; }
      RB.hov = false;
      if (!$('#openMenu')) openPapersMenu(ev.detail === 0);
      return;
    }
    closeOpenMenu();
    showViewer();
  });
  // (From the keyboard: Down opens the list, as on a menu button; Return
  // goes to the reader.)
  $('#rvToReader').addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowDown' || phoneMQ.matches || !PTABS.list.length) return;
    ev.preventDefault();
    if (!$('#openMenu')) openPapersMenu(true);
  });
  $('#rvSettings').addEventListener('click', () => $('#settingsBtn').click());
  $('#rvBrand').innerHTML = $('#sidebar .side-head h1').innerHTML;
  $('#rvSideBtn').addEventListener('click', () => {
    if (phoneMQ.matches) { v.dataset.view = 'groups'; rvSyncSide(); }
    else if (tabletMQ.matches) { v.classList.toggle('side-open'); rvSyncSide(); }
    else rvFold(!app.classList.contains('side-collapsed'));
  });
  $('#rvSideClose').addEventListener('click', rvSideAway);
  $('#rvScrim').addEventListener('click', rvSideAway);
  // (The icon at its top closes it, as the library's does.)
  const icon = $('#rvBrand .app-icon');
  if (icon) icon.addEventListener('click', () => { if (phoneMQ.matches || tabletMQ.matches) rvSideAway(); else rvFold(true); });
  const relayout = () => { v.dataset.view = 'list'; v.classList.remove('side-open'); rvSyncSide(); };
  phoneMQ.addEventListener('change', relayout);
  tabletMQ.addEventListener('change', relayout);
  $('#rvAdd').addEventListener('click', () => rvAddSheet(null));
  $('#rvSearchBtn').addEventListener('click', () => rvSearch(!RV.searching));
  // (The reader's count beside its thumb, as in the library: kept as it changes.)
  const rct = () => { $('#rvReaderCt').textContent = $('#readerCt').textContent; };
  new MutationObserver(rct).observe($('#readerCt'), { childList: true, characterData: true, subtree: true });
  rct();
  $('#rvAddMore').addEventListener('click', ev => rvAddMenu(ev.currentTarget));
  $('#rvFile').addEventListener('change', ev => {
    const f = ev.target.files && ev.target.files[0], to = RVA.attach && RV.items[RVA.attach];
    ev.target.value = '';
    RVA.attach = null;
    if (!f) return;
    if (to) rvAttach(to, f); else rvAddFile(f);
  });
  // (Kept in reviews.json, for every device.)
  $('#rvTrashBox').addEventListener('change', ev => rvPut({ id: 'archiveTrash', on: ev.target.checked }, 'prefs'));
  $('#reviewsBox').addEventListener('change', ev => { rvAskDone(); rvSetAcct(ev.target.checked); });
  $('#rvHereBox').addEventListener('change', ev => rvSetHere(ev.target.checked));
  $('#rvOffer').addEventListener('click', () => rvOfferCard($('#rvAsk').hidden));
  // (The card closed by Esc, or a tap or click elsewhere.)
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('#rvAsk').hidden) { ev.preventDefault(); rvOfferCard(false); $('#rvOffer').focus(); } });
  document.addEventListener('pointerdown', ev => { if (!$('#rvAsk').hidden && !ev.target.closest('#rvAsk, #rvOffer')) rvOfferCard(false); });
  window.addEventListener('resize', () => { if (!$('#rvAsk').hidden) rvOfferCard(false); });
  $('#rvAskOn').addEventListener('click', () => {
    rvAskDone();
    rvSetAcct(true);
    toast('Reviews is on, on all your devices', 5000);
  });
  $('#rvAskNo').addEventListener('click', () => {
    rvAskDone();
    rvSetAcct(false);
    toast('Turn it on any time in Settings \u203a Library', 5000);
  });
  v.addEventListener('click', ev => {
    const t = ev.target, gm = gmHit(ev);
    if (gm) { rvGroupMore(gm); return; }
    if (t.closest('.grp-renaming')) return;
    const view = t.closest('[data-rv-view]');
    if (view) { rvSideAway(); rvOpenView(view.dataset.rvView); return; }
    const close = t.closest('[data-rv-close]');
    if (close) { ev.stopPropagation(); rvCloseTab(close.dataset.rvClose); return; }
    const dd = t.closest('[data-rv-dd]');
    if (dd) { ev.stopPropagation(); rvBaseMenu(dd); return; }
    const tb = t.closest('[data-rv-tab]');
    if (tb) { RV.view = tb.dataset.rvTab; store.set('rvView', RV.view); rvRender(); return; }
    const go = t.closest('[data-rv-goto]');
    if (go) { rvOpenView(go.dataset.rvGoto); return; }
    if (t.closest('#rvGroupAdd')) { rvGroupNew(); return; }
    if (t.closest('[data-rv-cols]')) { if ($('#colMenu')) closeColMenu(); else { const r = t.closest('[data-rv-cols]').getBoundingClientRect(); rvColMenu(r.right, r.bottom); } return; }
    if (t.closest('.rv-colhead .col-grip') || (t.closest('.rv-colhead') && colDragged)) return;
    const rd = t.closest('[data-rv-read]');
    if (rd && RV.items[rd.dataset.rvRead]) { ev.stopPropagation(); RV.sel = rd.dataset.rvRead; rvRenderList(); rvRenderDetail(); rvOpen(RV.items[rd.dataset.rvRead]); return; }
    const sort = t.closest('[data-rv-sort]');
    if (sort) { const k = sort.dataset.rvSort; RV.sort = { k, d: RV.sort.k === k ? -RV.sort.d : k === 'added' ? -1 : 1 }; store.set('rvSort', RV.sort); rvRenderList(); return; }
    const fold = t.closest('[data-rv-fold]');
    if (fold) { ev.stopPropagation(); rvFoldLine(fold.dataset.rvFold); return; }
    const step = t.closest('[data-rv-step]');
    if (step && RV.items[step.dataset.rvStep]) {
      const y = RV.items[step.dataset.rvStep];
      if (!rvIsLatest(y) && y.line) { RV_OPEN.add(y.line); store.set('rvOpenLines', [...RV_OPEN]); }
      RV.sel = y.id; rvRenderList(); rvRenderDetail(); return;
    }
    const row = t.closest('.rv-row[data-rv]');
    if (row) {
      if (RVH.held) { RVH.held = false; return; }
      RV.sel = RV.sel === row.dataset.rv && ev.metaKey ? null : row.dataset.rv; rvRenderList(); rvRenderDetail();
      $('#rvList').focus({ preventScroll: true });
      return;
    }
    const x = RV.sel && RV.items[RV.sel];
    const dt = t.closest('[data-rv-dtab]');
    if (dt) { rvDetTab(dt.dataset.rvDtab); return; }
    const edit = t.closest('[data-rv-edit]');
    if (edit && x) { rvEdit(edit.dataset.rvEdit); return; }
    const un = t.closest('[data-rv-ungroup]');
    if (un && x) { rvToGroup(x, un.dataset.rvUngroup, false); return; }
    const sh = t.closest('[data-rv-share]');
    if (sh && x) {
      const m = /^(r?)([sd])([01])$/.exec(sh.dataset.rvShare);
      const menu = sh.closest('details.menu');
      if (menu) menu.open = false;
      if (m) rpAnnotated(x, null, m[2] === 's' ? 'share' : 'download', m[3] === '1', !m[1]);
      return;
    }
    const act = t.closest('[data-rv-act]');
    if (!act) return;
    const k = act.dataset.rvAct;
    if (k === 'add') { rvAddSheet(null); return; }
    if (k === 'unsearch') { rvSearch(false); return; }
    if (x) rvAct(k, x);
  });
  // (Archived: a tick, as Have read is in the library.)
  v.addEventListener('change', ev => { if (ev.target.matches('[data-rv-done]')) { const x = RV.sel && RV.items[RV.sel]; if (x) rvDoneLine(x, ev.target.checked); } });
  colHeadWire($('#rvList'), {
    cols: rvCols, widths: () => rvColWidths, min: {},
    setWidths: (w, keep) => { rvColWidths = w; if (keep) store.set('rvColWidths', w); },
    apply: rvApplyCols, menu: rvColMenu,
    cell: k => $('#rvList').querySelector('.rv-colhead [data-col-cell="' + CSS.escape(k) + '"]'),
  });
  // (On a touch screen a hold on a draft drags it, as in the library: onto
  // another, to join it; onto a group, to put it in.)
  rvHoldDrag(v);
  // The list from the keyboard, as the library's: Up and Down, Return to read.
  $('#rvList').addEventListener('keydown', ev => {
    if (ev.target !== $('#rvList') && !ev.target.closest('.rv-row[data-rv]')) return;
    const list = rvRows(), i = list.findIndex(x => x.id === RV.sel);
    let to = -1;
    if (ev.key === 'ArrowDown') to = Math.min(list.length - 1, i + 1);
    else if (ev.key === 'ArrowUp') to = i < 0 ? 0 : Math.max(0, i - 1);
    else if (ev.key === 'Home') to = 0;
    else if (ev.key === 'End') to = list.length - 1;
    else if ((ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && i >= 0 && list[i].line) {
      ev.preventDefault();
      const h = rvLatest(list[i]);
      if (ev.key === 'ArrowLeft' && list[i] !== h) RV.sel = h.id;
      rvFoldLine(h.line, ev.key === 'ArrowRight');
      rvRenderDetail();
      return;
    }
    else if (ev.key === 'Enter' && i >= 0) { ev.preventDefault(); const x = list[i]; if (x.fileId) rvOpen(x); else rvDetTab('details'); return; }
    if (to < 0 || !list.length) return;
    ev.preventDefault();
    RV.sel = list[to].id;
    rvRenderList(); rvRenderDetail();
    const r = $('#rvr-' + CSS.escape(RV.sel));
    if (r) r.scrollIntoView({ block: 'nearest' });
  });
  // (The search: typed in, the list as it goes; Esc closes it.)
  v.addEventListener('input', ev => { if (ev.target.id === 'rvSearch') { RV.q = ev.target.value; rvRenderList(); } });
  // (A draft's row double-clicked, or Return on it: read it.)
  v.addEventListener('dblclick', ev => { const r = ev.target.closest('.rv-row[data-rv]'); if (r && RV.items[r.dataset.rv]) rvOpen(RV.items[r.dataset.rv]); });
  // (Typed fields kept as they're left, or on Return.)
  v.addEventListener('change', ev => {
    const x = RV.sel && RV.items[RV.sel], pk = ev.target.closest('[data-rv-pick]');
    if (pk && x) {
      if (pk.dataset.rvPick === 'kind') { store.set('rvLastKind', pk.value); rvSetKind(x, pk.value); }
      else rvSet(x, { decision: pk.value });
      return;
    }
    const f = ev.target.closest('[data-rv-field]');
    if (!f || !x) return;
    const k = f.dataset.rvField, val = f.value.trim();
    if ((x[k] || '') === val) return;
    RV.quiet = true;
    try { rvSet(x, { [k]: val }); } finally { RV.quiet = false; }
  });
  // (Left, the field reads as text again; Esc puts back what was there.)
  $('#rvDet').addEventListener('mousedown', ev => { if (ev.target.closest('[data-rvn-fmt]')) ev.preventDefault(); });
  $('#rvDet').addEventListener('focusout', ev => {
    if (!RV.edit || !ev.target.matches('input')) return;
    const to = ev.relatedTarget;
    if (to && to.closest && to.closest('#rvDet') && to.matches('input')) return;
    if (ev.target.id === 'rvGroupIn' && ev.target.value.trim()) rvGroupByName(RV.items[RV.sel], ev.target.value);
    const next = rvWhereTo(to);
    setTimeout(() => rvEditDone(next), 0);
  });
  v.addEventListener('keydown', ev => {
    const gm = gmHit(ev);
    if (gm) { rvGroupMore(gm); return; }
    if (ev.target.id === 'rvSearch' && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); rvSearch(false); return; }
    if (ev.target.id === 'rvSearch' && (ev.key === 'ArrowDown' || ev.key === 'Enter')) { ev.preventDefault(); const l = rvShown(); if (l.length) { if (!l.some(x => x.id === RV.sel)) { RV.sel = l[0].id; rvRenderList(); rvRenderDetail(); } $('#rvList').focus({ preventScroll: true }); } return; }
    // (Cmd-F or /: the search, as in the library.)
    if (((ev.metaKey || ev.ctrlKey) && ev.key === 'f') || (ev.key === '/' && !ev.target.closest('input, textarea, select, [contenteditable="true"]'))) { ev.preventDefault(); rvSearch(true); return; }
    if (ev.target.id === 'rvGroupIn' && ev.key === 'Enter') { ev.preventDefault(); const val = ev.target.value; ev.target.value = ''; RV.edit = null; rvGroupByName(RV.items[RV.sel], val); rvRenderDetail(); return; }
    if (ev.key === 'Escape' && RV.edit && ev.target.matches('#rvDet input')) {
      ev.preventDefault(); ev.stopPropagation();
      const x = RV.sel && RV.items[RV.sel];
      if (x && ev.target.dataset.rvField) ev.target.value = x[ev.target.dataset.rvField] || '';
      RV.edit = null;
      rvRenderDetail();
      return;
    }
    // (Return: what's typed kept, and the field text again, at once; not by
    // way of blur, which Safari doesn't always send.)
    if (ev.key === 'Enter' && ev.target.matches('#rvDet input[data-rv-field]')) {
      ev.preventDefault();
      const x = RV.sel && RV.items[RV.sel], was = RV.edit, ch = {};
      $('#rvDet').querySelectorAll('input[data-rv-field]').forEach(i => { const val = i.value.trim(); if (x && (x[i.dataset.rvField] || '') !== val) ch[i.dataset.rvField] = val; });
      RV.edit = null;
      if (x && Object.keys(ch).length) rvSet(x, ch);
      rvRenderDetail();
      const b = $('#rvDet [data-rv-edit="' + was + '"]');
      if (b) b.focus({ preventScroll: true });
      return;
    }
    if (ev.key === 'Enter' && ev.target.matches('[data-rv-field]')) { ev.preventDefault(); ev.target.blur(); }
    if (ev.key === 'Escape' && !ev.target.matches('input')) { if (v.querySelector('details.menu[open]')) return; ev.preventDefault(); hideReviews(); }
  });
  // (A PDF dropped on the list is added; a draft dropped on a group goes in it.)
  const list = $('#rvList'), side = $('#rvSide');
  // ("move": Safari doesn't drop a "copy" drag on a row.)
  list.addEventListener('dragstart', ev => { const r = ev.target.closest && ev.target.closest('.rv-row[data-rv]'); if (r) { RVD.id = r.dataset.rv; ev.dataTransfer.setData('text/x-rv', r.dataset.rv); ev.dataTransfer.effectAllowed = 'copyMove'; } });
  list.addEventListener('dragend', () => { RVD.id = null; rvJoinMark(null); });
  // (Its row redrawn while dragged, its dragend may never come here.)
  document.addEventListener('dragend', () => { if (RVD.id) { RVD.id = null; rvJoinMark(null); } }, true);
  const hasFile = ev => [...(ev.dataTransfer && ev.dataTransfer.types || [])].includes('Files');
  // (A draft dragged over another: that row marked, and what dropping does
  // said; Safari takes it as a place to drop only if told so as it enters.)
  const over = ev => {
    if (!RVD.id) return false;
    const r = ev.target.closest && ev.target.closest('.rv-row[data-rv]'), y = r && RV.items[r.dataset.rv], m = RV.items[RVD.id];
    if (!y || !m || rvLineOf(y).includes(m)) { rvJoinMark(null); return false; }
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    rvJoinMark(r, y, m);
    return true;
  };
  list.addEventListener('dragenter', over);
  list.addEventListener('dragover', ev => { if (over(ev)) return; if (hasFile(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; list.classList.add('rv-drop'); } });
  list.addEventListener('dragleave', ev => { if (!list.contains(ev.relatedTarget)) { list.classList.remove('rv-drop'); rvJoinMark(null); } });
  list.addEventListener('drop', ev => {
    list.classList.remove('rv-drop');
    if (RVD.id) {
      const r = ev.target.closest && ev.target.closest('.rv-row[data-rv]'), y = r && RV.items[r.dataset.rv], m = RV.items[RVD.id];
      rvJoinMark(null);
      RVD.id = null;
      if (y && m && !rvLineOf(y).includes(m)) { ev.preventDefault(); rvJoin(y, m); }
      return;
    }
    if (!hasFile(ev)) return;
    ev.preventDefault();
    rvDropFiles(ev);
  });
  side.addEventListener('dragover', ev => { const g = ev.target.closest && ev.target.closest('.rv-g.grp'); if (g && [...ev.dataTransfer.types].includes('text/x-rv')) { ev.preventDefault(); g.classList.add('rv-drop'); } });
  side.addEventListener('dragleave', ev => { const g = ev.target.closest && ev.target.closest('.rv-g.grp'); if (g) g.classList.remove('rv-drop'); });
  side.addEventListener('drop', ev => {
    const g = ev.target.closest && ev.target.closest('.rv-g.grp'), id = ev.dataTransfer.getData('text/x-rv');
    if (!g || !id || !RV.items[id]) return;
    ev.preventDefault();
    const gid = g.dataset.rvView.slice(2);
    RVD.id = null; rvJoinMark(null);
    rvToGroup(RV.items[id], gid, true);
    toast('Added to \u201c' + ((RV.groups[gid] || {}).name || 'the group') + '\u201d.');
  });
  rvSwitch();
})();
