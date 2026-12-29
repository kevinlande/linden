// Linden: citing as you write, in your notes and a report: Cite (the toolbar's, Ctrl-Cmd-C, or typing "((") puts a small field where you're typing, to find a work and cite it there; words selected are looked at (a citation typed by hand, a work's name, a topic), to link or cite; and a citation in the text shows its work's card.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/citein.js'] = '2026-12-29.04';
// Where you can cite: a report's sections, a publication's notes (in the
// details, beside the paper, popped out) and your notes on a draft.
const CI_ED = '.notes-rich[data-rp-sec], .notes-rich[data-notes-key], .rv-nedit';
// (Read as well as written in: a comment's text, where a citation has its card.)
const CI_RD = CI_ED + ', #vCommentView, .cm-t';
const CI = { f: null, chip: null, card: null, lastEd: null, lastRange: null, selT: 0, hoverT: 0, down: false, seq: 0 };
const ciEditor = n => {
  const el = n && (n.nodeType === 1 ? n : n.parentElement), ed = el && el.closest && el.closest(CI_ED);
  return ed && ed.isContentEditable ? ed : null;
};
// A comment's box is plain text (a textarea, as the PDF keeps it), with no
// ranges of its own: one of these stands for where you are in it.
const CI_TA = '#vCommentText';
const ciTaRange = (ta, a = ta.selectionStart, b = ta.selectionEnd) => ({ ta, a, b, collapsed: a === b, toString: () => ta.value.slice(a, b), cloneRange: () => ciTaRange(ta, a, b) });
const ciTa = () => { const a = document.activeElement; return a && a.matches(CI_TA) ? a : null; };
const ciVal = ed => (ed.matches(CI_TA) ? ed.value : ed.textContent);
// (Where its caret is on the screen: its text laid out again in a copy.)
function ciTaRect(r) {
  const ta = r.ta, cs = getComputedStyle(ta), box = ta.getBoundingClientRect(), m = document.createElement('div'), at = document.createElement('span');
  ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].forEach(k => { m.style[k] = cs[k]; });
  Object.assign(m.style, { position: 'fixed', left: box.left + 'px', top: box.top + 'px', width: (ta.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)) + 'px', boxSizing: 'border-box', borderStyle: 'solid', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
  m.textContent = ta.value.slice(0, r.a);
  at.textContent = '\u200b';
  m.append(at);
  document.body.append(m);
  const q = at.getBoundingClientRect();
  m.remove();
  // (Scrolled out of sight in it: at its edge.)
  const top = Math.max(box.top, Math.min(box.bottom - q.height, q.top - ta.scrollTop));
  return { left: q.left, right: q.left, top, bottom: top + q.height, height: q.height };
}
// (Anything of these, open: the pop-outs leave Esc to them.)
const ciOpen = () => !!(CI.f || CI.card || CI.chip);
// The report an editor is in (its style, what it cites), or notes.
function ciCtx(ed) {
  if (ed && ed.matches('[data-rp-sec]')) {
    const x = RP.id && RV.items[RP.id];
    if (x && RP.host && RP.host.contains(ed)) return { rp: true, x, st: rpStyle(x), cites: (x.report && x.report.cites) || {} };
  }
  return { rp: false, st: CITE.id, cites: {} };
}
// (Your library's own works: not the Inbox's, nor drafts.)
const ciLib = () => ENTRIES.filter(e => !e.k.startsWith(IB_PRE) && !e.k.startsWith(RV_PRE));
// A report's works, those not in the library too; and the library.
function ciPool(c) {
  const lib = ciLib(), have = new Set(lib.map(e => e.k));
  return lib.concat(Object.values(c.cites).filter(s => !have.has(s.k)).map(rpCited));
}
const CI_HAY = new WeakMap();
const ciHay = e => {
  let h = CI_HAY.get(e);
  if (h == null) { h = norm(String(e.f.title || '').replace(/[{}]/g, '') + ' ' + tyWho(e).map(n => n[0]).join(' ') + ' ' + (e.f.year || '')); CI_HAY.set(e, h); }
  return h;
};
// (And its keywords and abstract, for a topic.)
const CI_ALL = new WeakMap();
const ciHayAll = e => {
  let h = CI_ALL.get(e);
  if (h == null) { h = ciHay(e) + ' ' + norm(String(e.f.keywords || '') + ' ' + String(e.f.abstract || '')); CI_ALL.set(e, h); }
  return h;
};
// A page typed at the end ("p 34", "pp. 34-6") goes into the citation.
function ciQuery(q) {
  let page = '';
  q = String(q || '').replace(/(?:^|\s)(?:p|pp|pages?)\.?\s*(\d+[a-z]?(?:\s*[-\u2013]\s*\d+[a-z]?)?)\s*$/i, (m, p) => { page = p.replace(/\s+/g, ''); return ''; });
  return { q: q.trim(), words: norm(q).split(/\s+/).filter(Boolean), page };
}
// Narrative, Burge (2010), from the parenthetical, (Burge, 2010): for
// author-date styles; a numbered style's [1] has none.
function ciNarr(t) {
  const m = /^\((.+?),?\s+((?:\d{4}|n\.d\.)[a-z]?(?:[,\s].*)?)\)$/.exec(t || '');
  return m && !/[;()]/.test(m[1]) ? m[1].replace(/ & /g, ' and ') + ' (' + m[2] + ')' : null;
}
// What goes in: one work (with a page) or several, in the style's order.
function ciText(list, page, narr, st) {
  const t = list.length > 1 ? citeInTextMany(list, st).text : citeInText(list[0], page, st).text;
  return narr && list.length === 1 ? ciNarr(t) || t : t;
}
// (At a sentence's start, or after "As": Burge (2010) argues...; and in
// place of words, which were names in the sentence, unless in brackets.)
const ciNarrHere = (before, after, replacing) => replacing ? !/[(\[;]\s*$/.test(before) : /(^|[.!?]\s+)$/.test(before) || /\b(as|by|following|unlike)\s*$/i.test(before);
// The text before and after a range, in its editor.
function ciAround(ed, range) {
  if (range.ta) return { before: ed.value.slice(0, range.a), after: ed.value.slice(range.b) };
  const a = document.createRange(), b = document.createRange();
  a.selectNodeContents(ed); a.setEnd(range.startContainer, range.startOffset);
  b.selectNodeContents(ed); b.setStart(range.endContainer, range.endOffset);
  return { before: a.toString(), after: b.toString() };
}
const ciRecent = () => store.get('citeRecent', []);
const ciKeep = keys => store.set('citeRecent', keys.concat(ciRecent().filter(k => !keys.includes(k))).slice(0, 8));

// (Another work in the library with its first author and year; and a
// work's address, to link to.)
const ciTwins = e => { const w = tyWho(e)[0], y = e.f.year; return !!(w && y) && ciLib().some(x => x !== e && x.f.year === y && tyWho(x)[0] && norm(tyWho(x)[0][0]) === norm(w[0])); };
const ciUrl = e => (e.f.doi ? 'https://doi.org/' + npDoi(e.f.doi) : safeUrl(String(e.f.url || '').trim()) || '').replace(/\(/g, '%28').replace(/\)/g, '%29');

/* ---- putting a citation in */
// The works (each { e } from the library or a report, or { c } found
// online), where the range is: in place of it, or after it.
function ciPut(ed, range, items, o = {}) {
  if (!range || !items.length) return false;
  if (!ed || !ed.isConnected || (range.ta && !ed.offsetParent)) { toast('Not cited: the notes were drawn again as they saved. Try again.', 4000); return false; }
  const c = ciCtx(ed);
  // (By key: the library may have been built again since the list.)
  items = items.map(it => it.e && BYKEY.get(it.e.k) ? { e: BYKEY.get(it.e.k) } : it);
  const snaps = items.map(it => it.c ? rpSnapFound(it.c) : rpSnap(it.e));
  const list = items.map((it, i) => it.e && BYKEY.get(it.e.k) === it.e ? it.e : rpCited(snaps[i]));
  ed.focus();
  let r = range.cloneRange();
  if (range.ta) { if (o.after) r = ciTaRange(ed, range.b, range.b); ed.setSelectionRange(r.a, r.b); }
  else {
    const s = getSelection();
    s.removeAllRanges();
    if (o.after) r.collapse(false);
    s.addRange(r);
  }
  const { before, after } = ciAround(ed, r);
  const narr = o.narr != null ? o.narr : ciNarrHere(before, after, !r.collapsed);
  let text = ciText(list, o.page || '', narr, c.st);
  if ((r.collapsed || o.after) && before && !/[\s(\[]$/.test(before)) text = ' ' + text;
  // (In notes, one of several works by an author in a year: kept as a link
  // to it, so its card knows which.)
  const url = !range.ta && !c.rp && !o.after && list.length === 1 && ciTwins(list[0]) ? ciUrl(list[0]) : '';
  const was = ciVal(ed);
  if (url) {
    nvExec('insertHTML', esc(text.slice(0, text.length - text.trimStart().length)) + '<a href="' + esc(url) + '">' + esc(text.trim()) + '</a>');
    // (The caret after the link, not in it: what's typed next isn't part of it.)
    const s2 = getSelection(), n = s2.anchorNode, a = n && (n.nodeType === 1 ? n : n.parentElement).closest('a');
    if (a && ed.contains(a)) { const r2 = document.createRange(); r2.setStartAfter(a); r2.collapse(true); s2.removeAllRanges(); s2.addRange(r2); }
  } else nvExec('insertText', text);
  if (range.ta && ed.value === was) ed.setRangeText(text, r.a, r.b, 'end');
  ed.dispatchEvent(new Event('input'));
  const done = { ed, was, text: ciVal(ed), rp: c.rp, x: c.x, add: {} };
  // (A work retracted, or with an expression of concern: said as it's cited.)
  const bad = list.filter(e => rwCiteMsg(e));
  if (bad.length) done.warn = 'Cited. ' + bad.map(e => '\u201c' + shortTitle(e.f.title || e.k) + '\u201d was ' + rwCiteMsg(e) + '.').join(' ');
  if (c.rp) {
    snaps.forEach(sn => { if (!c.cites[sn.k]) done.add[sn.k] = sn; });
    if (Object.keys(done.add).length) { rpSetReport(c.x, { cites: Object.assign({}, c.cites, done.add) }); rpRenderRefs(); CI.hist = [done].concat(CI.hist || []).slice(0, 20); }
  }
  ciKeep(list.filter(e => BYKEY.get(e.k) === e).map(e => e.k));
  rwCited(list.filter(e => BYKEY.get(e.k) === e).map(e => e.k));
  // (Notes keep the citation as text: one found online can be added.)
  const out = !c.rp && gs && items.find(it => it.c && !it.c.have);
  if (done.warn) toast(done.warn, 9000);
  if (out) toast('Cited. \u201c' + shortTitle(out.c.title || '') + '\u201d isn\u2019t in your library.', 7000, [{ label: 'Add to library\u2026', run: () => { if (NOTES.pop) NOTES.pop.close(); relAddFrom(out.c); } }]);
  return done;
}
// "Cited." with Undo: the text as it was, and a report's References.
function ciCited(done) {
  if (!done) return;
  toast(done.warn || 'Cited.', done.warn ? 9000 : 4000, [{ label: 'Undo', run: () => {
    const ed = done.ed;
    if (!ed.isConnected || ciVal(ed) !== done.text) { toast('Written in since: use Edit \u203a Undo.', 3000); return; }
    ed.focus(); nvExec('undo'); ed.dispatchEvent(new Event('input'));
  } }]);
}
// Undone (Cmd-Z, Undo, or the citation taken out again), a report's
// citation's works leave the References it put them in; redone, back.
function ciHist(ed) {
  const t = ed.textContent;
  (CI.hist || []).forEach(h => {
    if (h.ed !== ed) return;
    const back = !h.undone && t === h.was, again = h.undone && t === h.text;
    if (!back && !again) return;
    const x = RV.items[h.x.id];
    if (!x) return;
    const cites = Object.assign({}, (x.report && x.report.cites) || {});
    Object.keys(h.add).forEach(k => { if (back) delete cites[k]; else cites[k] = h.add[k]; });
    h.undone = back;
    rpSetReport(x, { cites }); rpRenderRefs();
  });
}
document.addEventListener('input', ev => { if (CI.hist && CI.hist.length && ev.target.matches && ev.target.matches('[data-rp-sec]')) ciHist(ev.target); });

/* ---- the Cite field */
// Put where you're typing; your library's works as you type (those
// already cited first), Find online last. Return cites, ";" adds another,
// Tab switches (Burge, 2010) and Burge (2010), Esc leaves it as it was.
function ciField(ed, range, parens) {
  if (!gs || !ed || !range) return;
  ciClose(); ciChipClose(); ciCardClose();
  const replacing = !range.collapsed;
  const { before, after } = ciAround(ed, range);
  const el = document.createElement('div');
  el.className = 'ci-field';
  el.innerHTML = '<span class="ci-chips"></span><input type="text" class="ci-in" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="ciList" aria-label="Cite: an author, title words or a year" placeholder="Author, title or year" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">';
  const list = document.createElement('div');
  const touch = handheld() || matchMedia('(pointer: coarse)').matches;
  list.className = 'ci-list' + (touch ? ' ci-touch' : '') + (touch && ciStrip() ? ' ci-strip' : '');
  list.id = 'ciList';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Works to cite');
  document.body.append(el, list);
  const f = CI.f = { ed, range: range.cloneRange(), el, list, touch, input: el.querySelector('input'), picks: [], items: [], at: 0, narr: ciNarrHere(before, after, replacing), found: null, seq: 0, parens: !!parens };
  if (replacing) f.input.value = range.toString().trim().slice(0, 120);
  ciPlace();
  f.input.focus({ preventScroll: true });
  ciFind();
}
function ciClose(back) {
  const f = CI.f;
  if (!f) return;
  CI.f = null;
  f.el.remove(); f.list.remove();
  if (back && f.ed.isConnected) {
    f.ed.focus({ preventScroll: true });
    if (f.range.ta) f.ed.setSelectionRange(f.range.a, f.range.b);
    else { const s = getSelection(); s.removeAllRanges(); s.addRange(f.range); }
    if (f.parens) { nvExec('insertText', '(('); f.ed.dispatchEvent(new Event('input')); }
  }
  // (The details' notes, put off being drawn again while it was open.)
  if (NOTES.redraw) setTimeout(() => { if (NOTES.redraw && !CI.f) renderDetail(); }, 0);
}
// (At the caret: an empty line has no box of its own, so its block's.)
function ciRect(range) {
  if (range.ta) return ciTaRect(range);
  const r = range.cloneRange(); r.collapse(range.collapsed);
  let rect = r.getClientRects()[0];
  // (After an element's last child: the character before it, its right.)
  if ((!rect || (!rect.width && !rect.height)) && r.startContainer.nodeType === 1 && r.startOffset > 0) {
    let n = r.startContainer.childNodes[r.startOffset - 1];
    while (n && n.nodeType === 1 && n.lastChild) n = n.lastChild;
    if (n && n.nodeType === 3 && n.data.length) {
      const c = document.createRange(); c.setStart(n, n.data.length - 1); c.setEnd(n, n.data.length);
      const q = [...c.getClientRects()].pop();
      if (q) rect = { left: q.right, right: q.right, top: q.top, bottom: q.bottom, height: q.height };
    }
  }
  if (!rect || (!rect.width && !rect.height)) {
    const n = r.startContainer, el = n.nodeType === 1 ? (n.childNodes[r.startOffset] && n.childNodes[r.startOffset].nodeType === 1 ? n.childNodes[r.startOffset] : n) : n.parentElement;
    const b = el.getBoundingClientRect(), lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
    rect = { left: b.left + (parseFloat(getComputedStyle(el).paddingLeft) || 0), right: b.left, top: b.top, bottom: b.top + lh, height: lh };
  }
  return rect;
}
// On a touch screen, the works are a strip above the keyboard, on a phone or
// with the iPad's full keyboard up. With its small, floating one (which
// covers what it's over, and doesn't say where it is; the iPad's own
// shortcuts are then along the bottom, over a strip there), or none, they're
// a list with what's being written.
function ciStrip() {
  const vv = window.visualViewport;
  return handheld() || (!!vv && document.documentElement.clientHeight - vv.height * (vv.scale || 1) > 120);
}
function ciPlace() {
  const f = CI.f;
  if (!f) return;
  if (f.touch && f.list.classList.contains('ci-strip') !== ciStrip()) {
    f.list.classList.toggle('ci-strip');
    f.list.style.cssText = '';
    ciDrawList(f.heads || [], !!f.input.value.trim());
    return;
  }
  const r = ciRect(f.range), w = f.el.offsetWidth, box = f.ed.getBoundingClientRect();
  // (Just after the caret, clear of the character before it; with no
  // room there before the editor's edge, under its line, from the
  // editor's left, so as not to cover what's written. Safari offers a
  // contact's AutoFill for a field that says "name": its words avoid it.)
  const at = r.left + 3;
  const fits = at + w <= Math.min(innerWidth - 8, box.right + 24);
  const left = fits ? at : Math.max(box.left, Math.min(at, box.right - w));
  f.el.style.left = Math.max(8, Math.min(innerWidth - w - 8, left)) + 'px';
  f.el.style.top = Math.max(8, fits ? r.top + (r.height || 20) / 2 - f.el.offsetHeight / 2 : r.bottom + 2) + 'px';
  if (f.list.classList.contains('ci-strip')) {
    const vv = window.visualViewport;
    f.list.style.top = ((vv ? vv.offsetTop + vv.height : innerHeight) - f.list.offsetHeight) + 'px';
    return;
  }
  if (f.touch) {
    // Over the comment's box, or the line being written: the small keyboard
    // is mostly below. With no room there, under it.
    const box = f.ed.closest('.v-comment'), at = f.el.getBoundingClientRect(), b = box ? box.getBoundingClientRect() : at, [from, to] = seenHeight();
    const over = Math.min(b.top, at.top) - 6 - from - 8, under = to - 8 - Math.max(b.bottom, at.bottom) - 6, up = over >= 140 || over >= under;
    f.list.style.maxHeight = Math.max(96, Math.min(244, up ? over : under)) + 'px';
    f.list.style.width = Math.min(innerWidth - 16, box ? Math.max(300, b.width) : 380) + 'px';
    f.list.style.left = Math.max(8, Math.min(innerWidth - f.list.offsetWidth - 8, b.left)) + 'px';
    f.list.style.top = (up ? Math.max(from + 8, Math.min(b.top, at.top) - 6 - f.list.offsetHeight) : Math.min(Math.max(b.bottom, at.bottom) + 6, to - 8 - f.list.offsetHeight)) + 'px';
    return;
  }
  const fr = f.el.getBoundingClientRect(), h = f.list.offsetHeight, lw = f.list.offsetWidth;
  f.list.style.left = Math.max(8, Math.min(innerWidth - lw - 8, fr.left)) + 'px';
  f.list.style.top = (fr.bottom + 4 + h <= seenBottom() - 8 ? fr.bottom + 4 : Math.max(8, fr.top - h - 4)) + 'px';
}
// The list: empty, what's cited here and lately; else the works with
// every word typed (cited here first), then Find online.
function ciFind() {
  const f = CI.f;
  if (!f) return;
  const c = ciCtx(f.ed), { q, words, page } = ciQuery(f.input.value);
  const taken = new Set(f.picks.map(it => (it.e || {}).k || (it.c && it.c.doi)));
  let items = [], heads = [];
  if (!words.length) {
    const here = Object.values(c.cites).map(s => BYKEY.get(s.k) || rpCited(s)).slice(0, 5);
    const recent = ciRecent().map(k => BYKEY.get(k)).filter(e => e && !here.some(h => h.k === e.k)).slice(0, 5);
    if (here.length) { heads.push([0, c.rp ? 'Cited in this report' : 'Cited here']); items = items.concat(here.map(e => ({ e }))); }
    if (recent.length) { heads.push([items.length, 'Recently cited']); items = items.concat(recent.map(e => ({ e }))); }
  } else {
    const cited = new Set(Object.keys(c.cites).concat(ciRecent()));
    const hits = ciPool(c).filter(e => words.every(w => ciHay(e).includes(w)));
    hits.sort((a, b) => (cited.has(b.k) - cited.has(a.k)) || ((b.f.year || '') > (a.f.year || '') ? 1 : -1));
    items = hits.slice(0, 6).map(e => ({ e }));
    if (f.found && f.found.q === q) items = items.concat(f.found.list.filter(x => !items.some(it => it.e && x.have && it.e.k === x.have.k)).slice(0, 5).map(x => x.have ? { e: x.have } : { c: x }));
    if (!(f.found && f.found.q === q && f.found.list)) items.push({ online: q });
  }
  f.items = items.filter(it => !taken.has((it.e || {}).k || (it.c && it.c.doi) || '-'));
  f.at = Math.min(f.at, Math.max(0, f.items.length - 1));
  f.page = page;
  ciDrawList(heads, words.length);
}
function ciDrawList(heads, typed) {
  const f = CI.f, c = ciCtx(f.ed);
  f.heads = heads;
  const name = it => it.e ? citeInText(it.e, '', c.st).text.replace(/^\(|\)$/g, '') : [tsFamily((it.c.people || [])[0]) || '', it.c.year].filter(Boolean).join(', ');
  const title = it => String(it.e ? it.e.f.title || '' : it.c.title || '').replace(/[{}]/g, '');
  let h = '';
  f.items.forEach((it, i) => {
    const hd = heads.find(x => x[0] === i);
    if (hd && !f.list.classList.contains('ci-strip')) h += '<p class="ci-hd" role="presentation">' + esc(hd[1]) + '</p>';
    const id = 'ciIt' + i, cur = i === f.at ? ' cur' : '';
    if (it.online != null) { h += '<button type="button" class="ci-it ci-on' + cur + '" id="' + id + '" role="option" aria-selected="' + !!cur + '" data-ci-at="' + i + '">' + (f.found && f.found.wait ? 'Looking online\u2026' : 'Find \u201c' + esc(it.online) + '\u201d online\u2026') + '</button>'; return; }
    const pill = it.c ? '<span class="ci-pill">online</span>' : it.e && !BYKEY.get(it.e.k) ? '<span class="ci-pill">in the References</span>' : '';
    h += '<button type="button" class="ci-it' + cur + '" id="' + id + '" role="option" aria-selected="' + !!cur + '" data-ci-at="' + i + '"><b>' + esc(name(it)) + '</b><span class="ci-t">' + esc(title(it)) + '</span>' + (it.e ? rwTag(it.e) : '') + pill + '</button>';
  });
  if (!f.items.length) h += '<p class="ci-none" role="presentation">' + (typed ? 'Nothing found.' : 'Type an author, title words or a year. (Also \u2303\u2318C, or typing ((.)') + '</p>';
  if (f.found && f.found.none && !f.found.wait) h += '<p class="ci-none" role="presentation">Nothing found online.</p>';
  if (!f.touch) {
    const one = f.items[f.at];
    const alt = one && one.e && !f.picks.length ? ciText([one.e], f.page, !f.narr, c.st) : '';
    h += '<p class="ci-ft" aria-hidden="true"><span><kbd>\u2191\u2193</kbd> choose</span><span><kbd>Return</kbd> cite' + (f.picks.length ? ' ' + (f.picks.length + 1 > 2 ? 'them' : 'both') : '') + '</span><span><kbd>;</kbd> and another</span>' +
      (alt && alt !== ciText([one.e], f.page, f.narr, c.st) ? '<span><kbd>Tab</kbd> ' + esc(alt) + '</span>' : '') + '<span><kbd>Esc</kbd> cancel</span></p>';
  }
  f.list.innerHTML = h;
  f.input.setAttribute('aria-activedescendant', f.items.length ? 'ciIt' + f.at : '');
  f.el.querySelector('.ci-chips').innerHTML = f.picks.map(it => '<span class="ci-chip-w">' + esc(name(it)) + '</span>').join('');
  ciPlace();
  const cur = f.list.querySelector('.cur');
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
async function ciOnline(q) {
  const f = CI.f;
  if (!f || !q) return;
  if (isOffline()) { toast('You\u2019re offline: only your library can be searched.', 3000); return; }
  const my = ++f.seq;
  f.found = { q, wait: true, list: [] };
  ciFind();
  let r;
  try { r = await tsFind(q); } catch (err) { r = { list: [] }; }
  if (CI.f !== f || my !== f.seq) return;
  f.found = { q, list: r.list || [], none: !(r.list || []).length };
  const n = f.items.findIndex(it => it.c || (it.e && (r.list || []).some(x => x.have && x.have.k === it.e.k)));
  ciFind();
  if (n >= 0) { f.at = f.items.findIndex(it => it.c) >= 0 ? f.items.findIndex(it => it.c) : f.at; ciDrawList([], true); }
}
// Return, or a click: cited with any chosen before it.
function ciPick(i) {
  const f = CI.f, it = f && f.items[i];
  if (!f) return;
  if (it && it.online != null) { ciOnline(it.online); return; }
  const items = f.picks.concat(it ? [it] : []);
  if (!items.length) return;
  const { ed, range, narr, page } = f;
  ciClose();
  ciPut(ed, range, items, { narr: items.length === 1 ? narr : false, page });
}
document.addEventListener('input', ev => {
  if (CI.f && ev.target === CI.f.input) { CI.f.at = 0; CI.f.seq++; CI.f.found = CI.f.found && CI.f.found.q === ciQuery(CI.f.input.value).q ? CI.f.found : null; ciFind(); }
});
document.addEventListener('keydown', ev => {
  const f = CI.f;
  if (!f || ev.target !== f.input) return;
  ev.stopImmediatePropagation();
  const k = ev.key;
  if (k === 'Escape') { ev.preventDefault(); ciClose(true); }
  else if (k === 'ArrowDown' || k === 'ArrowUp') { ev.preventDefault(); if (f.items.length) { f.at = (f.at + (k === 'ArrowDown' ? 1 : -1) + f.items.length) % f.items.length; ciDrawList([], true); } }
  else if (k === 'Enter' && !ev.isComposing) { ev.preventDefault(); ciPick(f.items.length ? f.at : -1); }
  else if (k === 'Tab') { ev.preventDefault(); f.narr = !f.narr; ciFind(); }
  else if (k === ';') {
    const it = f.items[f.at];
    if (it && it.online == null) { ev.preventDefault(); f.picks.push(it); f.input.value = ''; f.at = 0; f.found = null; ciFind(); }
  } else if (k === 'Backspace' && !f.input.value && f.picks.length) { ev.preventDefault(); f.picks.pop(); ciFind(); }
}, true);
document.addEventListener('pointerdown', ev => {
  if (CI.f && !CI.f.el.contains(ev.target) && !CI.f.list.contains(ev.target)) ciClose();
  if (CI.f && CI.f.list.contains(ev.target)) ev.preventDefault();
}, true);
document.addEventListener('click', ev => {
  const b = CI.f && ev.target.closest && ev.target.closest('[data-ci-at]');
  if (b && CI.f.list.contains(b)) ciPick(+b.dataset.ciAt);
});
window.addEventListener('resize', () => { ciPlace(); if (CI.card) ciCardPlace(); });
if (window.visualViewport) { visualViewport.addEventListener('resize', ciPlace); visualViewport.addEventListener('scroll', ciPlace); }
document.addEventListener('scroll', ev => {
  if (CI.f && !CI.f.list.contains(ev.target)) ciPlace();
  if (CI.chip) ciChipClose();
  if (CI.card && !CI.card.contains(ev.target)) ciCardClose();
}, true);

/* ---- opening it */
// The toolbars' Cite: in that toolbar's editor, where you were.
const CI_BTN = '[data-ci-cite]';
function ciFrom(btn) {
  const cb = btn.closest('#vComment');
  if (cb) { const ta = cb.querySelector(CI_TA); ciField(ta, ciTaRange(ta)); return; }
  let root = btn.parentElement;
  while (root && root !== document.body && !root.querySelector(CI_ED)) root = root.parentElement;
  if (!root || root === document.body) return;
  const eds = [...root.querySelectorAll(CI_ED)].filter(e => e.isContentEditable);
  const ed = CI.lastEd && eds.includes(CI.lastEd) ? CI.lastEd : (RP.last && RP.eds[RP.last] && eds.includes(RP.eds[RP.last]) ? RP.eds[RP.last] : eds[0]);
  ciAt(ed);
}
// (Where the caret was in it, else its end.)
function ciAt(ed) {
  if (!ed || !ed.isContentEditable) return;
  const s = getSelection();
  let r = s.rangeCount && ed.contains(s.anchorNode) ? s.getRangeAt(0) : null;
  if (!r) r = CI.lastRange && CI.lastEd === ed && ed.contains(CI.lastRange.startContainer) ? CI.lastRange : null;
  if (!r && RP.range && ed.contains(RP.range.startContainer)) r = RP.range;
  if (!r) { r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); }
  ciField(ed, r.cloneRange());
}
document.addEventListener('mousedown', ev => { if (ev.target.closest && ev.target.closest(CI_BTN)) ev.preventDefault(); }, true);
document.addEventListener('click', ev => {
  const b = ev.target.closest && ev.target.closest(CI_BTN);
  if (!b) return;
  ev.stopPropagation(); ev.preventDefault();
  ciFrom(b);
}, true);
// Ctrl-Cmd-C (Ctrl-Alt-C off a Mac): where you're writing, or in the
// report or notes open.
const ciMac = /Mac|iP(hone|ad|od)/.test(navigator.platform || '');
document.addEventListener('keydown', ev => {
  if (ev.code !== 'KeyC' || !ev.ctrlKey || ev.shiftKey || !(ciMac ? ev.metaKey && !ev.altKey : ev.altKey && !ev.metaKey && !(ev.getModifierState && ev.getModifierState('AltGraph')))) return;
  const ta = ciTa();
  if (ta) { ev.preventDefault(); ev.stopPropagation(); ciField(ta, ciTaRange(ta)); return; }
  const s = getSelection(), ed = s.rangeCount && ciEditor(s.anchorNode);
  let target = ed;
  if (!target) {
    const vis = e => e && e.isConnected && e.isContentEditable && e.offsetParent;
    target = [CI.lastEd, NOTES.pop && document.querySelector('.np-edit'), RP.last && RP.eds[RP.last], RP.eds && RP.eds.body].find(vis);
  }
  if (!target) { if (gs) toast('Click in your notes or a report first, to cite there.', 3000); return; }
  ev.preventDefault(); ev.stopPropagation();
  if (ed) ciField(ed, s.getRangeAt(0).cloneRange()); else ciAt(target);
}, true);
// Typing "((" opens it there, the brackets taken out.
document.addEventListener('input', ev => {
  if (ev.inputType !== 'insertText' || ev.data !== '(' || CI.f || CI.opening) return;
  if (ev.target.matches && ev.target.matches(CI_TA)) {
    const ta = ev.target, at = ta.selectionStart;
    if (!gs || at !== ta.selectionEnd || ta.value.slice(at - 2, at) !== '((') return;
    CI.opening = true;
    Promise.resolve().then(() => {
      CI.opening = false;
      if (ta.value.slice(at - 2, at) !== '((') return;
      ta.setSelectionRange(at - 2, at);
      nvExec('delete');
      if (ta.value.slice(at - 2, at) === '((') ta.setRangeText('', at - 2, at, 'end');
      ciField(ta, ciTaRange(ta), true);
    });
    return;
  }
  const ed = ciEditor(ev.target);
  if (!ed || ed !== ev.target) return;
  const s = getSelection();
  if (!s.rangeCount || !s.isCollapsed) return;
  const r = s.getRangeAt(0), n = r.startContainer;
  if (n.nodeType !== 3 || r.startOffset < 2 || n.data.slice(r.startOffset - 2, r.startOffset) !== '((') return;
  const del = document.createRange();
  del.setStart(n, r.startOffset - 2); del.setEnd(n, r.startOffset);
  // (After this input's own edit is done: one edit can't start another.)
  CI.opening = true;
  Promise.resolve().then(() => {
    CI.opening = false;
    if (!ed.isConnected || del.toString() !== '((') return;
    s.removeAllRanges(); s.addRange(del);
    nvExec('delete');
    ed.dispatchEvent(new Event('input'));
    ciField(ed, getSelection().getRangeAt(0).cloneRange(), true);
  });
});
// (Where you were, in which: for the buttons, which take the focus.)
document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (!s.rangeCount) return;
  const ed = ciEditor(s.anchorNode);
  if (ed) { CI.lastEd = ed; CI.lastRange = s.getRangeAt(0).cloneRange(); }
  clearTimeout(CI.selT);
  if (CI.chip && !(ed && !s.isCollapsed)) ciChipClose();
  if (ed && !s.isCollapsed && !CI.f) CI.selT = setTimeout(ciSelSettled, 450);
});
document.addEventListener('pointerdown', () => { CI.down = true; }, true);
// (A touch that becomes a selection ends cancelled, on an iPad, not lifted.)
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { CI.down = false; if (CI.pending) { CI.pending = false; clearTimeout(CI.selT); CI.selT = setTimeout(ciSelSettled, 250); } }, true));

/* ---- words selected */
// What they are: a citation typed by hand ("Burge (2010)", "Palmer
// 1977", several), matched to the works it could be (as the Word add-in
// does); words that name a work ("Burge origins"): Replace; other words,
// a topic: Cite after it; neither found here, looked for online.
function ciSelInfo(ed, range) {
  const text = range.toString().replace(/\s+/g, ' ').trim();
  if (text.length < 3 || text.length > 200 || /\n/.test(range.toString().trim())) return null;
  const c = ciCtx(ed), pool = ciPool(c);
  let typed = findTyped(text);
  if (!typed.length) typed = findTyped('(' + text.replace(/^\(|\)$/g, '') + ')');
  if (typed.length) {
    const parts = [];
    typed.forEach(t => t.parts.forEach(pt => matchTyped(pt, pool).forEach((m, yi) => parts.push({
      label: pt.names.join(' & ') + (pt.etal ? ' et al.' : '') + ' ' + pt.years[yi].y + pt.years[yi].letter, cands: m.cands, pick: m.pick, sure: m.sure, page: pt.page }))));
    return { kind: 'typed', text, parts };
  }
  const words = tsWords(text);
  if (!words.length) return null;
  const lib = ciLib(), name = lib.filter(e => words.every(w => ciHay(e).includes(w)));
  if (name.length) return { kind: 'name', text, list: name.slice(0, 5).map(e => ({ e })) };
  const stop = /^(the|and|of|in|on|for|to|a|an|its|their|with|from|by|as|is|are|that|this)$/;
  const key = words.filter(w => !stop.test(w) && w.length > 2);
  if (!key.length) return null;
  const topic = lib.map(e => {
    const h = ciHayAll(e), t = norm(String(e.f.title || ''));
    return { e, n: key.filter(w => h.includes(w)).length, t: key.filter(w => t.includes(w)).length };
  }).filter(x => x.n === key.length).sort((a, b) => b.t - a.t || ((b.e.f.year || '') > (a.e.f.year || '') ? 1 : -1)).slice(0, 5);
  return { kind: topic.length ? 'topic' : 'online', text, list: topic.map(x => ({ e: x.e })) };
}
function ciSelSettled() {
  if (CI.down) { CI.pending = true; return; }
  const s = getSelection();
  if (!s.rangeCount || s.isCollapsed || CI.f) return;
  const ed = ciEditor(s.anchorNode);
  if (!ed || !ed.contains(s.focusNode)) return;
  const range = s.getRangeAt(0).cloneRange(), info = ciSelInfo(ed, range);
  // (Nothing in the library: no chip, for words selected to bold or copy.)
  if (!info || info.kind === 'online') return;
  ciChip(ed, range, info);
}
// The chip, by the selection: what it found; a tap opens the card. Link
// at once on it, in a report, when there's one sure work for each.
function ciChip(ed, range, info) {
  ciChipClose(); ciCardClose();
  const c = ciCtx(ed);
  let label, link = false;
  if (info.kind === 'typed') {
    const found = info.parts.filter(p => p.pick), cited = info.parts.every(p => p.pick && c.cites[p.pick.k]);
    label = (info.parts.length > 1 ? info.parts.length + ' citations' : info.parts[0].label) + ' \u00b7 ' + (!found.length ? 'not in your library' : cited && c.rp ? 'in the References' : found.length < info.parts.length ? found.length + ' in your library' : 'in your library');
    link = c.rp && !cited && info.parts.every(p => p.pick && p.sure);
  } else label = 'Cite\u2026' + (info.list.length ? ' \u00b7 ' + info.list.length + ' in your library' : '');
  // (Words naming just one work: Replace, on the chip, with its title.)
  const one = info.kind === 'name' && info.list.length === 1 ? info.list[0].e : null;
  if (one) label = shortTitle(String(one.f.title || one.k).replace(/[{}]/g, ''));
  const el = document.createElement('div');
  el.className = 'ci-sel';
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = '<button type="button" class="ci-sel-b" data-ci-sel aria-haspopup="dialog" title="' + esc(ciMac ? 'Option-Return' : 'Alt-Enter') + '">' + (info.kind === 'typed' ? RP_CITE_ICON : '') + '<span>' + esc(label) + '</span></button>' + (link ? '<button type="button" class="ci-sel-link" data-ci-link>Add to References</button>' : one ? '<button type="button" class="ci-sel-link" data-ci-rep>Replace</button>' : '');
  document.body.appendChild(el);
  CI.chip = { el, ed, range, info };
  const rs = [...range.getClientRects()].filter(r => r.width || r.height), last = rs[rs.length - 1] || ed.getBoundingClientRect(), first = rs[0] || last;
  const h = el.offsetHeight, w = el.offsetWidth;
  const box = (ed.closest('.rp-popbody, .np, #vSideBody, #vPeekNotes, .nv-wrap, .rv-notes') || ed).getBoundingClientRect();
  // (On a touch screen, clear of the end handle: beside it, else before
  // the last line's words.)
  const touch = matchMedia('(pointer: coarse)').matches;
  const tl = last.right + 18 + w <= innerWidth - 8 ? last.right + 18 : last.left - 18 - w >= 8 ? last.left - 18 - w : last.right - w / 2;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, touch ? tl : last.right - w / 2)) + 'px';
  el.style.top = (last.bottom + 6 + h <= Math.min(seenBottom(), box.bottom + 40) - 8 ? last.bottom + 6 : Math.max(8, first.top - h - 6)) + 'px';
}
function ciChipClose() { if (CI.chip) { CI.chip.el.remove(); CI.chip = null; } }
['pointerdown', 'mousedown'].forEach(t => document.addEventListener(t, ev => { if ((CI.chip && CI.chip.el.contains(ev.target)) || (CI.card && CI.card.contains(ev.target))) ev.preventDefault(); }, true));
function ciChipAct(target) {
  const ch = CI.chip;
  if (!ch || !ch.el.contains(target)) return;
  if (target.closest('[data-ci-link]')) { ciLink(ch, ch.info.parts.map(p => p.pick)); ciChipClose(); return; }
  if (target.closest('[data-ci-rep]')) {
    ciChipClose();
    ciCited(ciPut(ch.ed, ch.range, ch.info.list, {}));
    return;
  }
  if (target.closest('[data-ci-sel]')) ciSelCard(ch);
}
document.addEventListener('click', ev => { if (CI.chip && CI.chip.el.contains(ev.target)) ciChipAct(ev.target); });
// (On a touch screen, done on the touch itself: a tap out of the text
// would otherwise leave it, the keyboard and the selection gone, and the
// chip with them, before the click.)
document.addEventListener('touchstart', ev => { if (CI.chip && CI.chip.el.contains(ev.target)) ev.preventDefault(); }, { capture: true, passive: false });
document.addEventListener('touchend', ev => {
  if (!CI.chip || !CI.chip.el.contains(ev.target)) return;
  ev.preventDefault();
  ciChipAct(ev.target);
}, { capture: true, passive: false });
// (A report's Link: the works in its References; the words left as typed.)
function ciLink(ch, works) {
  const c = ciCtx(ch.ed);
  if (!c.rp) return;
  const add = {};
  works.filter(Boolean).forEach(e => { if (!c.cites[e.k]) add[e.k] = BYKEY.get(e.k) === e ? rpSnap(e) : c.cites[e.k] || rpSnap(e); });
  const keys = Object.keys(add);
  if (!keys.length) { toast('Already in the References.', 2500); return; }
  rpSetReport(c.x, { cites: Object.assign({}, c.cites, add) });
  rpRenderRefs();
  ciKeep(keys.filter(k => BYKEY.get(k)));
  toast(keys.length > 1 ? 'Added ' + keys.length + ' works to the References.' : 'Added to the References.', 5000, [{ label: 'Undo', run: () => {
    const x = RV.items[c.x.id], cites = Object.assign({}, (x.report && x.report.cites) || {});
    keys.forEach(k => delete cites[k]);
    rpSetReport(x, { cites }); rpRenderRefs();
  } }]);
}

/* ---- the card */
// For words selected, and for a citation in the text: the works it could
// be, each to link, cite, read or show.
function ciCardEl(label) {
  ciCardClose();
  const el = document.createElement('div');
  el.className = 'cc-card ci-card';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', label);
  document.body.appendChild(el);
  CI.card = el;
  el.addEventListener('pointerenter', () => { CI.inCard = true; clearTimeout(CI.hideT); });
  el.addEventListener('pointerleave', () => { CI.inCard = false; if (!CI.cardPinned) ciHideSoon(); });
  el.addEventListener('click', ciCardClick);
  return el;
}
function ciCardClose() {
  CI.seq++;
  clearTimeout(CI.hideT);
  if (CI.card) { CI.card.remove(); CI.card = null; }
  CI.cardFor = null; CI.cardPinned = false; CI.inCard = false; CI.at = null;
}
const ciHideSoon = () => { clearTimeout(CI.hideT); CI.hideT = setTimeout(() => { if (!CI.inCard && !CI.cardPinned) ciCardClose(); }, 320); };
function ciCardPlace() {
  const el = CI.card, a = CI.cardAt;
  if (!el || !a) return;
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, a.left - 12)) + 'px';
  el.style.top = (a.bottom + 4 + h <= seenBottom() - 8 ? a.bottom + 4 : Math.max(8, a.top - h - 4)) + 'px';
}
const ciMeta = it => {
  if (it.e) return [ccNames({ e: it.e }), it.e.venue || it.e.f.journal || it.e.f.booktitle || it.e.f.publisher || '', it.e.f.year || ''].map(s => String(s).replace(/[{}]/g, '')).filter(Boolean).join(' \u00b7 ');
  return [ccNames(it.c), it.c.venue || '', it.c.year || ''].filter(Boolean).join(' \u00b7 ');
};
const ciTitle = it => String(it.e ? it.e.f.title || it.e.k : it.c.title || '').replace(/[{}]/g, '');
const ciB = (act, label, primary, i) => '<button type="button" class="btn' + (primary ? ' primary' : '') + '" data-ci="' + act + '"' + (i != null ? ' data-ci-i="' + i + '"' : '') + '>' + esc(label) + '</button>';
// Words selected: the chip's card.
function ciSelCard(ch) {
  const info = ch.info, c = ciCtx(ch.ed);
  // (A citation in notes: its works' card, as in a PDF.)
  if (info.kind === 'typed' && (!c.rp || info.parts.every(p => p.pick && c.cites[p.pick.k]))) {
    const rs = [...ch.range.getClientRects()];
    ciChipClose();
    ciCiteCard({ ed: ch.ed, range: ch.range, text: info.text, parts: info.parts, rect: rs[rs.length - 1] || ch.ed.getBoundingClientRect() }, true);
    return;
  }
  const el = ciCardEl(info.kind === 'typed' ? 'A citation\u2019s work' : 'Cite');
  CI.cardFor = { ch, rows: [] };
  CI.cardPinned = true;
  CI.cardAt = ch.el.getBoundingClientRect();
  ciChipClose();
  CI.chip = null;
  if (info.kind === 'online') { ciSelOnline(); return; }
  ciSelDraw();
  const b = el.querySelector('.btn');
  if (b) b.focus({ preventScroll: true });
}
async function ciSelOnline() {
  const cf = CI.cardFor, my = CI.seq;
  cf.wait = true; ciSelDraw();
  let r;
  try { r = isOffline() ? { list: [] } : await tsFind(cf.ch.info.text); } catch (err) { r = { list: [] }; }
  if (my !== CI.seq || CI.cardFor !== cf) return;
  cf.wait = false;
  cf.online = (r.list || []).slice(0, 4).map(x => x.have ? { e: x.have } : { c: x });
  ciSelDraw();
}
function ciSelDraw() {
  const cf = CI.cardFor, el = CI.card, info = cf.ch.info, c = ciCtx(cf.ch.ed);
  if (!el) return;
  const row = (it, i, acts) => '<div class="ci-row"><div class="ci-row-t"><p class="cc-t">' + esc(ciTitle(it)) + (it.c ? ' <span class="ci-pill">online</span>' : '') + '</p><p class="cc-m">' + esc(ciMeta(it)) + '</p></div><div class="ci-row-a">' + acts + '</div></div>';
  let h = '<div class="cc-bd">';
  cf.rows = [];
  if (info.kind === 'typed') {
    const many = info.parts.length > 1;
    h += '<p class="cc-kind">Citation \u00b7 ' + esc(info.text.length > 60 ? info.text.slice(0, 58) + '\u2026' : info.text) + '</p>';
    info.parts.forEach((p, pi) => {
      if (many) h += '<p class="ci-part">' + esc(p.label) + '</p>';
      else h += '<p class="ci-sub">' + (p.cands.length > 1 ? p.cands.length + ' works could be this one:' : p.cands.length ? 'In your library:' : 'Not in your library.') + '</p>';
      p.cands.slice(0, 4).forEach(e => {
        const i = cf.rows.push({ e, part: pi }) - 1, chosen = p.pick === e;
        h += row({ e }, i, many ? '<button type="button" class="btn' + (chosen ? ' on' : '') + '" data-ci="choose" data-ci-i="' + i + '" aria-pressed="' + chosen + '">' + (chosen ? 'Chosen' : 'Choose') + '</button>' : c.cites[e.k] ? '<span class="ci-pill">in the References</span>' : ciB('link', 'Add to References', true, i));
      });
      if (!p.cands.length && many) h += '<p class="ci-sub">Not in your library.</p>';
    });
    h += '</div><div class="cc-acts">' + (many ? ciB('linkall', info.parts.length === 2 ? 'Add both' : 'Add all', true) : '') + ciB('search', 'Search\u2026') + '</div>';
  } else {
    const replace = info.kind === 'name';
    h += '<p class="cc-kind">Selected \u201c' + esc(info.text.length > 50 ? info.text.slice(0, 48) + '\u2026' : info.text) + '\u201d</p>';
    const list = info.list.concat(cf.online || []);
    h += '<p class="ci-sub">' + (replace ? 'Names a work in your library:' : info.list.length ? 'Not a citation. In your library:' : cf.wait ? '<span class="cc-spin"></span> Looking online\u2026' : cf.online ? (cf.online.length ? 'Not in your library. Found online:' : 'Nothing found, here or online.') : 'Not in your library.') + '</p>';
    list.forEach(it => {
      const i = cf.rows.push(it) - 1, open = CI.at === i;
      const main = replace ? ciB('replace', 'Replace', true, i) : ciB('after', 'Cite after it', true, i);
      const other = replace ? ciB('after', 'Cite after it', false, i) : ciB('replace', 'Replace', false, i);
      h += row(it, i, main + (open ? other : '<button type="button" class="cc-ib" data-ci="more" data-ci-i="' + i + '" aria-label="More ways to cite it" title="More">\u22ef</button>'));
    });
    h += '</div><div class="cc-acts">' + ciB('search', 'Search\u2026') + (!cf.online && !cf.wait && info.list.length ? ciB('online', 'Find online') : '') + '</div>';
  }
  el.innerHTML = h;
  ciCardPlace();
}
// A citation in the text: its works (in your library, or a report's),
// as a citation's card in a PDF; Read, or Show in library.
function ciCiteCard(t, pinned, keepFocus) {
  const c = ciCtx(t.ed);
  let list = [];
  // (Linked to a work: that one only.)
  if (t.href) {
    const id = npDoi(t.href), hit = ciLib().find(e => (e.f.doi && npDoi(e.f.doi) === id) || (e.f.url && e.f.url === t.href));
    if (hit) list.push(hit);
  }
  if (!list.length) t.parts.forEach(p => p.cands.forEach(e => { if (!list.includes(e)) list.push(e); }));
  // (The report's own first, among those it could be.)
  list.sort((a, b) => !!c.cites[b.k] - !!c.cites[a.k]);
  const el = ciCardEl('The work cited');
  CI.cardFor = { cite: t, list, i: 0, amb: t.parts.some(p => p.cands.length > 1) && !t.href };
  CI.cardPinned = !!pinned;
  CI.cardAt = t.rect;
  ciCiteDraw();
  if (pinned && !keepFocus) { const b = el.querySelector('.cc-acts .btn'); if (b) b.focus({ preventScroll: true }); }
}
function ciCiteDraw() {
  const cf = CI.cardFor, el = CI.card, e = cf.list[cf.i];
  if (!el) return;
  let h;
  if (!e) {
    h = '<div class="cc-bd"><p class="cc-kind">Not found</p><p class="cc-m">Not in your library' + (ciCtx(cf.cite.ed).rp ? ' or the References' : '') + '.</p></div>' +
      (gs ? '<div class="cc-acts">' + ciB('find', 'Find online\u2026') + '</div>' : '');
  } else {
    const n = cf.list.length, mine = BYKEY.get(e.k) === e;
    const pager = n > 1 ? '<span class="cc-pager"><button type="button" data-ci="prev" aria-label="Previous">' + ccIcon('l') + '</button>' + (cf.i + 1) + ' of ' + n + '<button type="button" data-ci="next" aria-label="Next">' + ccIcon('r') + '</button></span>' : '';
    const stars = mine ? Math.max(0, Math.min(5, e.rating || 0)) : 0;
    const kind = mine ? '<span class="cc-dot"></span>' + (n > 1 && cf.amb ? n + ' works in your library' : 'In your library') + (stars ? ' <span class="cc-stars" aria-label="' + stars + ' stars">' + '\u2605'.repeat(stars) + '\u2606'.repeat(5 - stars) + '</span>' : '') + (e.f.read === '1' ? ' \u00b7 Read' : '') : 'In the References, not in your library';
    const abs = mine ? String(e.f.abstract || '').replace(/[{}]/g, '').trim() : '';
    let acts = '';
    const ib = (act, label) => '<button type="button" class="btn primary" data-ci="' + act + '">' + (act === 'read' ? ccIcon('read') : '') + '<span>' + label + '</span></button>';
    if (mine) acts += readablePdfs(e).length ? ib('read', 'Read') : ib('show', 'Show in library');
    if (mine && readablePdfs(e).length) acts += ciB('show', 'Show in library');
    // (Notes keep text: two works with one author and year, the one meant
    // kept as a link to it.)
    const url = ciUrl(e);
    if (cf.amb && !ciCtx(cf.cite.ed).rp && url && cf.cite.ed.isContentEditable && cf.cite.range) acts += ciB('thisone', 'Keep this one');
    acts += '<span class="cc-sp"></span><button type="button" class="cc-ib" data-ci="copy" title="Copy the reference" aria-label="Copy the reference">' + ICON.copy + '</button>';
    h = '<div class="cc-bd"><p class="cc-kind">' + kind + pager + '</p><p class="cc-t">' + esc(ciTitle({ e })) + '</p><p class="cc-m">' + esc(ciMeta({ e })) + '</p>' +
      (abs ? '<p class="cc-abs">' + esc(abs) + '</p>' : '') + '</div><div class="cc-acts">' + acts + '</div>';
  }
  el.innerHTML = h;
  ciCardPlace();
}
function ciCardClick(ev) {
  const b = ev.target.closest('[data-ci]'), cf = CI.cardFor;
  CI.cardPinned = true;
  if (!b || !cf) return;
  const act = b.dataset.ci, i = +b.dataset.ciI;
  if (cf.cite) {
    const t = cf.cite, e = cf.list[cf.i];
    if (act === 'prev' || act === 'next') { cf.i = (cf.i + (act === 'next' ? 1 : -1) + cf.list.length) % cf.list.length; ciCiteDraw(); ciRefocus('[data-ci="' + act + '"]'); return; }
    ciCardClose();
    if ((act === 'read' || act === 'show') && e) {
      if (NOTES.pop) NOTES.pop.close();
      if (act === 'read') relOpen(e); else ciShow(e);
    } else if (act === 'copy' && e) { const r = citeRef(e); copy(r.text, 'Copied the ' + citeShort() + ' reference', r.html); }
    else if (act === 'find') { if (NOTES.pop) NOTES.pop.close(); relAddFrom({ search: t.text }); }
    else if (act === 'thisone' && e) {
      const url = ciUrl(e);
      t.ed.focus();
      const s = getSelection(); s.removeAllRanges(); s.addRange(t.range);
      nvExec('createLink', url);
      s.collapseToEnd();
      t.ed.dispatchEvent(new Event('input'));
      toast('Linked to \u201c' + shortTitle(e.f.title || e.k) + '\u201d.', 3000);
    }
    return;
  }
  const ch = cf.ch, it = cf.rows[i];
  if (act === 'more') { CI.at = i; ciSelDraw(); ciRefocus('[data-ci-i="' + i + '"]:not(.primary)'); return; }
  if (act === 'choose') { ch.info.parts[it.part].pick = it.e; ciSelDraw(); ciRefocus('[data-ci="choose"][data-ci-i="' + i + '"]'); return; }
  if (act === 'online') { ciSelOnline(); return; }
  ciCardClose();
  if (act === 'link' || act === 'linkall') {
    ciLink(ch, act === 'link' ? [it && it.e] : ch.info.parts.map(p => p.pick));
    // (Back where you were, after the words.)
    if (ch.ed.isConnected) { ch.ed.focus({ preventScroll: true }); const s = getSelection(), r = ch.range.cloneRange(); r.collapse(false); s.removeAllRanges(); s.addRange(r); }
  }
  else if (act === 'search') {
    const info = ch.info, q = info.kind === 'typed' ? info.parts.map(p => p.label.replace(/ & /g, ' ')).join(' ') : info.text;
    const r = ch.range.cloneRange();
    ciField(ch.ed, r);
    if (CI.f) { CI.f.input.value = q; ciFind(); }
  } else if ((act === 'replace' || act === 'after') && it) {
    ciCited(ciPut(ch.ed, ch.range, [it], { after: act === 'after' }));
  }
}
// (A button drawn again: the focus on it as it was.)
const ciRefocus = sel => { const b = CI.card && CI.card.querySelector(sel); if (b) b.focus({ preventScroll: true }); };
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && (CI.card || CI.chip)) { ev.preventDefault(); ev.stopImmediatePropagation(); const back = CI.card && CI.card.contains(document.activeElement) && (CI.cardFor && (CI.cardFor.ch || CI.cardFor.cite) || {}).ed; ciCardClose(); ciChipClose(); if (back) back.focus({ preventScroll: true }); return; }
  // (With the chip: Alt-Return opens the card.)
  if (ev.key === 'Enter' && ev.altKey && CI.chip) { ev.preventDefault(); ev.stopPropagation(); ciSelCard(CI.chip); }
}, true);
document.addEventListener('pointerdown', ev => {
  if (CI.card && !CI.card.contains(ev.target)) ciCardClose();
  if (CI.chip && !CI.chip.el.contains(ev.target)) ciChipClose();
}, true);
// (Typing takes the chip away.)
document.addEventListener('input', ev => { if (CI.chip && ciEditor(ev.target)) ciChipClose(); });

// (Selected in the library, the reader closed: as relOpen, without the PDF.)
function ciShow(e) {
  if (!$('#viewer').hidden) $('#vClose').click();
  if (!state.view.some(x => x.k === e.k)) {
    if (state.q) { $('#q').value = ''; state.q = ''; }
    if (state.group !== 'all') setGroup('all'); else refresh(false);
  }
  const i = state.view.findIndex(x => x.k === e.k);
  if (i >= 0) select(i); else { state.selKey = e.k; renderDetail(); }
  if (phoneMQ.matches) go('detail');
}

/* ---- a citation in the text: its card */
// Resting the pointer on one for half a second (a tap, on a touch
// screen), in your notes or a report: "(Burge, 2010)", "Burge (2010)".
function ciCiteAt(x, y) {
  const el = document.elementFromPoint(x, y), host = el && el.closest && el.closest(CI_RD);
  if (!host) return null;
  let node, off;
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (!r) return null; node = r.startContainer; off = r.startOffset; }
  else if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (!p) return null; node = p.offsetNode; off = p.offset; }
  if (!node || node.nodeType !== 3 || !host.contains(node)) return null;
  const block = node.parentElement.closest('p, li, blockquote, h3, h4, div') || host;
  const pre = document.createRange();
  pre.selectNodeContents(block); pre.setEnd(node, off);
  const at = pre.toString().length, text = block.textContent;
  const t = findTyped(text).find(t => at >= t.at && at <= t.at + t.text.length);
  if (!t) return null;
  const range = ciSpan(block, t.at, t.at + t.text.length);
  if (!range) return null;
  const rects = [...range.getClientRects()];
  if (!rects.some(r => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2)) return null;
  const a = node.parentElement.closest('a[href]');
  const ed = host.closest(CI_RD) || host, c = ciCtx(ed), pool = ciPool(c);
  const parts = [];
  t.parts.forEach(pt => matchTyped(pt, pool).forEach(m => parts.push(m)));
  return { key: t.at + '|' + t.text, block, ed, range, text: t.text, parts, href: a ? a.getAttribute('href') : '', rect: rects[rects.length - 1] };
}
// (A stretch of a block's text, as a range.)
function ciSpan(block, from, to) {
  const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let n, pos = 0, started = false;
  while ((n = w.nextNode())) {
    const len = n.data.length;
    if (!started && from <= pos + len) { r.setStart(n, from - pos); started = true; }
    if (started && to <= pos + len) { r.setEnd(n, to - pos); return r; }
    pos += len;
  }
  return null;
}
document.addEventListener('pointermove', ev => {
  if (ev.pointerType !== 'mouse' || CI.f || (CI.card && CI.cardPinned)) return;
  if (!ccHoverOn() || !ev.target.closest || !ev.target.closest('.notes-rich, #vCommentView, .cm-t')) { if (CI.card && !CI.inCard && CI.cardFor && CI.cardFor.cite) ciHideSoon(); clearTimeout(CI.hoverT); CI.hoverKey = ''; return; }
  const x = ev.clientX, y = ev.clientY;
  clearTimeout(CI.hoverT);
  CI.hoverT = setTimeout(() => {
    if (CI.down || !getSelection().isCollapsed && CI.chip) return;
    let t = null;
    try { t = ciCiteAt(x, y); } catch (err) { t = null; }
    if (!t) { if (CI.card && !CI.inCard && CI.cardFor && CI.cardFor.cite) ciHideSoon(); CI.hoverKey = ''; return; }
    if (CI.card && CI.cardFor && CI.cardFor.cite && CI.hoverKey === t.key) { clearTimeout(CI.hideT); return; }
    CI.hoverKey = t.key;
    ciCiteCard(t, false);
  }, 500);
}, { passive: true });
// (A tap: the card, the caret left where it went. Not when writing there
// already: a tap is then to put the caret in it, to change it.)
document.addEventListener('pointerdown', ev => { CI.wasIn = (ev.pointerType !== 'mouse' || !ccHoverOn()) && document.activeElement && document.activeElement.closest ? document.activeElement.closest(CI_ED) : null; }, true);
document.addEventListener('pointerup', ev => {
  // (A mouse's click too, when cards don't come of resting on it.)
  if (!ccOn() || (ev.pointerType === 'mouse' && (ccHoverOn() || ev.button)) || CI.f || !ev.target.closest || !ev.target.closest('.notes-rich')) return;
  if (CI.wasIn && CI.wasIn.contains(ev.target)) return;
  const x = ev.clientX, y = ev.clientY;
  setTimeout(() => {
    if (!getSelection().isCollapsed) return;
    let t = null;
    try { t = ciCiteAt(x, y); } catch (err) { t = null; }
    if (t) ciCiteCard(t, true, true);
  }, 30);
});

/* ---- linked citations, dotted */
// A citation in the text with its work: in notes, one in your library (or
// linked to it); in a report, one in its References. Dotted underneath,
// drawn over the text (a CSS highlight), so nothing in it changes.
const CI_HL = window.Highlight && window.CSS && CSS.highlights ? new window.Highlight() : null;
if (CI_HL) CSS.highlights.set('ci-cited', CI_HL);
const CI_BLOCKS = 'p, li, blockquote, h3, h4, div';
function ciMarkAll() {
  if (!CI_HL) return;
  CI_HL.clear();
  let lib = null;
  document.querySelectorAll(CI_RD).forEach(ed => {
    if (!ed.isConnected || !ed.offsetParent) return;
    const c = ciCtx(ed);
    const pool = c.rp ? Object.values(c.cites).map(sn => BYKEY.get(sn.k) || rpCited(sn)) : (lib = lib || ciLib());
    if (!pool.length) return;
    const blocks = [...ed.querySelectorAll(CI_BLOCKS)].filter(b => !b.querySelector(CI_BLOCKS));
    (blocks.length ? blocks : [ed]).forEach(b => {
      const text = b.textContent;
      if (!/\d{4}|n\.d\./.test(text)) return;
      findTyped(text).forEach(t => {
        if (!t.parts.every(pt => matchTyped(pt, pool).every(m => m.cands.length))) return;
        const r = ciSpan(b, t.at, t.at + t.text.length);
        if (r) CI_HL.add(r);
      });
    });
  });
}
let ciMarkT = 0;
const ciMarkSoon = () => { clearTimeout(ciMarkT); ciMarkT = setTimeout(ciMarkAll, 300); };
// (As you write; and as editors are drawn, and a report's References change.)
document.addEventListener('input', ev => { if (ev.target.closest && ev.target.closest('.notes-rich')) ciMarkSoon(); });
// Cite, in a comment being written.
document.querySelector('#vComment .v-comment-acts').insertAdjacentHTML('afterbegin', '<button type="button" class="btn v-comment-cite" data-ci-cite title="' + esc('Cite (\u2303\u2318C, or type ((): a work\u2019s citation in the comment') + '">' + RP_CITE_ICON + '<span>Cite</span></button>');
// (A citation in a comment you're reading, clicked or tapped: its card.
// Anywhere else in it edits it: see reader.js.)
function ciCommentTap(x, y) {
  if (!ccOn()) return false;
  let t = null;
  try { t = ciCiteAt(x, y); } catch (err) { t = null; }
  if (t) ciCiteCard(t, true, true);
  return !!t;
}
// (Cite's word, left out of a toolbar it would make wrap: just its icon.)
const CI_RO = window.ResizeObserver ? new ResizeObserver(es => es.forEach(e => ciToolsFit(e.target))) : null;
function ciToolsFit(tb) {
  if (!tb.isConnected) { if (CI_RO) CI_RO.unobserve(tb); return; }
  tb.classList.remove('ci-tight');
  const kids = [...tb.children].filter(k => k.offsetParent);
  if (kids.length && kids.some(k => k.offsetTop > kids[0].offsetTop + 4)) tb.classList.add('ci-tight');
}
// (The Annotations tab's colours: a dot and a number each, without their
// names, where they'd take two rows.)
const mcFit = g => { g.classList.remove('tight'); const k = g.children; if (k.length && k[k.length - 1].offsetTop > k[0].offsetTop + 4) g.classList.add('tight'); };
const MC_RO = window.ResizeObserver ? new ResizeObserver(es => requestAnimationFrame(() => es.forEach(e => { if (e.target.isConnected) mcFit(e.target); else MC_RO.unobserve(e.target); }))) : null;
new MutationObserver(() => { const g = document.querySelector('#vSideBody > .v-mark-cols'); if (g && !g.mcSeen) { g.mcSeen = true; mcFit(g); if (MC_RO) MC_RO.observe(g); } }).observe(document.querySelector('#vSideBody'), { childList: true });
const ciToolsAll = () => document.querySelectorAll('.nv-cite').forEach(b => { const tb = b.parentElement; if (!tb.ciSeen && CI_RO) { tb.ciSeen = true; CI_RO.observe(tb); } ciToolsFit(tb); });
new MutationObserver(ms => { if (ms.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches('.nv-cite, .rn-tools, .np-tools') || n.querySelector('.nv-cite'))))) requestAnimationFrame(ciToolsAll); })
  .observe(document.body, { childList: true, subtree: true });
if (CI_HL) new MutationObserver(ms => { if (ms.some(m => m.target.nodeType === 1 && (m.target.closest('.notes-rich, .rp-refs, #vCommentView, .cm-col') || [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches('.notes-rich, .rp-refs') || n.querySelector('.notes-rich, .rp-refs')))))) ciMarkSoon(); })
  .observe(document.body, { childList: true, subtree: true });
