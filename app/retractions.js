// Linden: Retractions: works in the library that were retracted or withdrawn, given an expression of concern, or corrected, as Crossref (which holds Retraction Watch's database) says.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, pdfmatch, tour, zotero, retractions, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/retractions.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ retractions */
// Asked from this page, 50 DOIs a request (docs/retractions-plan.md:
// Crossref's own records carry Retraction Watch's notices, so OpenAlex
// isn't needed): every work with a DOI once, then each again after 90
// days, a little after Linden opens, and with Check now. Crossref sees
// only the DOIs. What was found is kept on this device; what you've seen
// goes to your other devices with your preferences.
const RW = { found: store.get('rwFound', {}), checked: store.get('rwChecked', {}), seen: store.get('rwSeen', {}), at: store.get('rwAt', 0), busy: null, done: 0, of: 0 };
const RW_API = 'https:\/\/api.crossref.org/works';
const RW_AGAIN = 90 * 86400000, RW_BATCH = 50;
// (Crossref's kinds of notice: the serious, a concern, and the rest, quiet.)
const RW_OUT = new Set(['retraction', 'partial_retraction', 'withdrawal', 'removal']);
const RW_NAMES = { retraction: 'Retracted', partial_retraction: 'Partly retracted', withdrawal: 'Withdrawn', removal: 'Removed', expression_of_concern: 'Expression of concern',
  correction: 'Corrected', erratum: 'Corrected', corrigendum: 'Corrected', addendum: 'Addendum', clarification: 'Clarified', reinstatement: 'Reinstated' };
const RW_NOTICE = { retraction: 'Retraction notice', partial_retraction: 'Retraction notice', withdrawal: 'Withdrawal notice', removal: 'Removal notice', expression_of_concern: 'The expression of concern' };
const rwDoi = e => { const d = npDoi(e && e.f && e.f.doi); return /^10\.\S+\/\S+$/.test(d) && !/,/.test(d) ? d : ''; };
// A work's notices, oldest first: [{ kind, year, doi }].
const rwOf = e => (rwDoi(e) && RW.found[rwDoi(e)]) || [];
// How serious: 'out' (retracted, withdrawn), 'concern', 'note' (a
// correction and the like), or ''. A reinstatement after a retraction
// undoes it.
function rwLevel(e) {
  const list = rwOf(e);
  if (!list.length) return '';
  let out = -1, back = -1;
  list.forEach((n, i) => { if (RW_OUT.has(n.kind)) out = i; if (n.kind === 'reinstatement') back = i; });
  if (out > back) return 'out';
  if (list.some(n => n.kind === 'expression_of_concern')) return 'concern';
  return 'note';
}
// (The notice that says the most: the last retraction, else the concern, else the last.)
function rwMain(e) {
  const list = rwOf(e), lv = rwLevel(e);
  if (lv === 'out') return list.filter(n => RW_OUT.has(n.kind)).pop();
  if (lv === 'concern') return list.filter(n => n.kind === 'expression_of_concern').pop();
  return list[list.length - 1];
}
// Those that matter: retracted, or a concern, not yet seen (Tools' count).
const rwNew = () => ENTRIES.filter(e => !e.ib && /^(out|concern)$/.test(rwLevel(e)) && !RW.seen[rwDoi(e)]);
const rwSave = () => { store.set('rwFound', RW.found); store.set('rwChecked', RW.checked); store.set('rwAt', RW.at); };
function rwSeenAll() {
  let n = 0;
  ENTRIES.forEach(e => { const d = rwDoi(e); if (d && rwLevel(e) && !RW.seen[d]) { RW.seen[d] = Date.now(); n++; } });
  if (!n) return;
  store.set('rwSeen', RW.seen);
  if (gs && SYNC.alerts !== false) sendPrefs({ rwSeen: RW.seen });
}
function rwMerge(prefs) {
  if (!prefs || !prefs.rwSeen) return;
  Object.entries(prefs.rwSeen).forEach(([k, v]) => { if (!RW.seen[k]) RW.seen[k] = v; });
  store.set('rwSeen', RW.seen);
}
const rwFetch = (u, o) => (window.LIBLANDE_NP_FETCH || fetch)(u, o);
// (Too fast for Crossref, 429: a wait, as long as it asks or longer each time.)
async function rwGet(url) {
  for (let n = 0; ; n++) {
    const r = await rwFetch(url);
    if (r.status !== 429 || n >= 4) return r;
    const asked = parseFloat(r.headers && r.headers.get ? r.headers.get('Retry-After') : '');
    await new Promise(ok => setTimeout(ok, asked > 0 ? Math.min(asked, 30) * 1000 : (window.LIBLANDE_TEST ? 10 : 1000) * 2 ** n));
  }
}
// Every work not checked in 90 days (or all, with Check now), in batches.
function rwCheck(all) {
  if (RW.busy) return RW.busy;
  const now = Date.now(), want = [...new Set(ENTRIES.filter(e => !e.ib).map(rwDoi).filter(Boolean))].filter(d => all || !(now - (RW.checked[d] || 0) < RW_AGAIN));
  RW.done = 0; RW.of = want.length;
  RW.busy = (async () => {
    for (let i = 0; i < want.length; i += RW_BATCH) {
      const part = want.slice(i, i + RW_BATCH);
      const r = await rwGet(RW_API + '?filter=' + part.map(d => 'doi:' + encodeURIComponent(d)).join(',') + '&rows=' + RW_BATCH + '&select=DOI,updated-by');
      if (!r.ok) throw new Error('Crossref answered ' + r.status);
      const items = ((await r.json()).message || {}).items || [];
      const got = new Map(items.map(it => [String(it.DOI || '').toLowerCase(), it['updated-by'] || []]));
      part.forEach(d => {
        const ups = (got.get(d) || []).map(u => ({ kind: String(u.type || '').replace(/-/g, '_'), year: ((((u.updated || {})['date-parts'] || [[]])[0] || [])[0]) || null, doi: String(u.DOI || '').toLowerCase() }))
          .filter(u => u.kind).sort((a, b) => (a.year || 0) - (b.year || 0));
        if (ups.length) RW.found[d] = ups; else delete RW.found[d];
        RW.checked[d] = Date.now();
      });
      RW.done = Math.min(want.length, i + RW_BATCH);
      rwSave();
      rwShow();
      if (i + RW_BATCH < want.length) await new Promise(ok => setTimeout(ok, window.LIBLANDE_TEST ? 0 : 1000));
    }
    RW.at = Date.now();
    rwSave();
  })().finally(() => { RW.busy = null; rwShow(); });
  rwShow();
  return RW.busy;
}
// (What shows it, drawn again: Tools' count, the list, the bar, the details.)
function rwShow() {
  if (typeof renderGroups !== 'function' || !ENTRIES.length) return;
  renderGroups();
  if (state.group === 'rw') refresh(false);
  else { renderRwBar(); if (state.selKey) renderDetail(); }
}
// A little after Linden opens: those not checked in 90 days.
let rwAutoSet = false;
function rwAuto() {
  if (rwAutoSet) return;
  rwAutoSet = true;
  setTimeout(() => {
    if (!gs || isOffline() || (window.LIBLANDE_TEST && !window.LIBLANDE_NP_FETCH)) return;
    rwCheck(false).catch(() => {});
  }, window.LIBLANDE_TEST ? 0 : 30000);
}
// Those to show in Retractions: retracted first, then concerns, then the rest.
const RW_ORDER = { out: 0, concern: 1, note: 2 };
const rwItems = () => ENTRIES.filter(e => !e.ib && rwLevel(e)).sort((a, b) => RW_ORDER[rwLevel(a)] - RW_ORDER[rwLevel(b)] || ((rwMain(b) || {}).year || 0) - ((rwMain(a) || {}).year || 0));
// The bar above the list: how many were checked, and Check now.
function renderRwBar() {
  const bar = $('#rwBar');
  if (!bar) return;
  bar.hidden = state.group !== 'rw';
  if (bar.hidden) return;
  const withDoi = ENTRIES.filter(e => !e.ib && rwDoi(e)).length, without = ENTRIES.filter(e => !e.ib).length - withDoi;
  const checked = ENTRIES.filter(e => !e.ib && RW.checked[rwDoi(e)]).length;
  bar.querySelector('.rl-count').textContent = RW.busy ? 'Checking with Crossref\u2026 ' + RW.done.toLocaleString() + ' of ' + RW.of.toLocaleString()
    : checked ? checked.toLocaleString() + ' works checked' + (RW.at ? ', ' + new Date(RW.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '') + (without ? '; ' + without.toLocaleString() + ' without a DOI can\u2019t be' : '')
    : 'Not checked yet';
  $('#rwCheck').disabled = !!RW.busy;
}
// A work's notice: in the details and the reader's Citation tab. Red for
// a retraction, amber for a concern, quiet for a correction.
function rwNoteHTML(e) {
  const lv = rwLevel(e);
  if (!lv) return '';
  const m = rwMain(e), when = m.year ? ' in ' + m.year : '';
  const link = n => n.doi ? ` <a href="https:\/\/doi.org/${esc(n.doi)}" target="_blank" rel="noopener">${esc(RW_NOTICE[n.kind] || 'The notice')} \u2197</a>` : '';
  let h = `<div class="rw-note rw-${lv}" role="note">`;
  if (lv === 'out') h += `<b>${esc(RW_NAMES[m.kind] || 'Retracted')}${esc(when)}.</b>${link(m)}`;
  else if (lv === 'concern') h += `<b>An expression of concern${esc(when)}.</b>${link(m)}`;
  else h += rwOf(e).map(n => `${esc(RW_NAMES[n.kind] || 'Updated')}${n.year ? ' in ' + n.year : ''}${n.doi ? ` (<a href="https:\/\/doi.org/${esc(n.doi)}" target="_blank" rel="noopener">notice \u2197</a>)` : ''}`).join('; ') + '.';
  return h + `</div>`;
}
// Citing one (the Cite field, Cite Check): what to say, or ''.
function rwCiteMsg(e) {
  const lv = rwLevel(e);
  if (lv !== 'out' && lv !== 'concern') return '';
  const m = rwMain(e), when = m.year ? ' in ' + m.year : '';
  return (lv === 'out' ? (RW_NAMES[m.kind] || 'Retracted').toLowerCase() + when : 'given an expression of concern' + when);
}
// Works you've cited (in a manuscript Cite Check read, or with the Cite
// field), kept on this device for a year: New papers says when one of
// them, or one of your own, is retracted or given a concern.
const RW_CITED = store.get('rwCited', {});
function rwCited(keys) {
  const now = Date.now();
  keys.forEach(k => { if (k) RW_CITED[k] = now; });
  Object.keys(RW_CITED).forEach(k => { if (now - RW_CITED[k] > 365 * 86400000) delete RW_CITED[k]; });
  store.set('rwCited', RW_CITED);
}
// (Yours, from New papers' "Your papers", then those cited.)
function rwYours() {
  const mine = new Set(npList(npPick(npCfg(), 'mine')).map(e => e.k));
  return ENTRIES.filter(e => !e.ib && rwCiteMsg(e) && (mine.has(e.k) || RW_CITED[e.k]))
    .map(e => ({ e, mine: mine.has(e.k) })).sort((a, b) => b.mine - a.mine);
}
const rwYoursNew = () => rwYours().filter(x => !RW.seen[rwDoi(x.e)]).length;
function rwYoursSeen() {
  const l = rwYours().filter(x => !RW.seen[rwDoi(x.e)]);
  if (!l.length) return;
  l.forEach(x => { RW.seen[rwDoi(x.e)] = Date.now(); });
  store.set('rwSeen', RW.seen);
  if (gs && SYNC.alerts !== false) sendPrefs({ rwSeen: RW.seen });
}
// At the top of New papers: each, with its notice and a way to it.
function rwNpHTML() {
  return rwYours().map(({ e, mine }) => {
    const m = rwMain(e) || {};
    return `<div class="rw-note rw-${rwLevel(e)} np-rw"><b>${mine ? 'Your paper' : 'A work you cited'}</b>, \u201c${esc(shortTitle(e.f.title || e.k))}\u201d, was ${esc(rwCiteMsg(e))}. ` +
      (m.doi ? `<a href="https:\/\/doi.org/${esc(m.doi)}" target="_blank" rel="noopener">${esc(RW_NOTICE[m.kind] || 'The notice')} \u2197</a> ` : '') +
      `<button type="button" class="linkish" data-rw-show="${esc(e.k)}">Show it</button></div>`;
  }).join('');
}
// "Show it": the work, in Corrected & retracted.
function rwShowWork(k) {
  closeSheet();
  setGroup('rw');
  state.selKey = k;
  paint(); renderDetail(); revealSelected();
}
// The list's mark, beside the title: retracted or a concern only.
function rwTag(e) {
  const lv = rwLevel(e);
  if (lv !== 'out' && lv !== 'concern') return '';
  const m = rwMain(e), word = lv === 'out' ? (RW_NAMES[m.kind] || 'Retracted') : 'Concern';
  return `<span class="rw-tag rw-${lv}" title="${esc((lv === 'out' ? word : 'An expression of concern') + (m.year ? ' in ' + m.year : ''))}">${esc(word)}</span>`;
}
document.addEventListener('click', ev => {
  if (ev.target.closest && ev.target.closest('#rwCheck')) { rwCheck(true).catch(err => toast('Couldn\u2019t check with Crossref: ' + errText(err), 5000)); }
});
