// Linden: the comments beside the page. Comments, in the reader's bar, shows a paper's comments all open in its right margin, each level with its words; the one picked opens in full there, to read, change or delete. Without the room (a phone), one at a time at the bottom, with arrows to the next.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/commentsview.js'] = '2026-12-29.04';
// The comments are found a page at a time, as the pages are drawn, by the
// note icons (refreshPins, in reader.js), whose place these take. The one
// picked is the comment box itself (#vComment), moved into the margin: so
// it's written, saved and deleted as it is anywhere else.
const CM = { on: !!store.get('cmView', false), pages: new Map(), doc: null, el: null, key: '', was: null, frame: 0, still: true, step: 0, home: null };
const CM_LINE = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
CM_LINE.setAttribute('class', 'cm-line');
CM_LINE.setAttribute('aria-hidden', 'true');
CM_LINE.innerHTML = '<path/>';
CM.el = $('#cmCol');
CM.el.append(CM_LINE);
CM.home = $('#vComment').nextSibling;

/* ---- room for it */
const cmWidth = () => ($('#vScroll').offsetWidth >= 900 ? 288 : 252);
const cmRoom = () => $('#vScroll').offsetWidth >= 640;
// (Showing: on, a paper open, and room beside its page.)
function cmShown() { return $('#viewer').classList.contains('cm-on'); }
// (What it takes of the page area's width, for the fits: see vScroll's
// clientWidth, in reader.js.)
function cmTaken() { return cmShown() ? CM.taken || 0 : 0; }
function cmFit() {
  const v = $('#viewer'), want = CM.on && !!V.doc && cmRoom(), w = want ? cmWidth() : 0;
  const b = $('#vCmBtn');
  if (v.hidden || !$('#vScroll').offsetWidth) return;
  // (A panel sliding beside it: once that's done; see paneSlide.)
  if (PANE.t) return;
  b.setAttribute('aria-pressed', String(want));
  b.title = CM.on && !want && V.doc ? 'Comments, beside the page: no room for them now. Click to make room' : 'Comments, beside the page';
  if (want === cmShown() && w === (CM.taken || 0)) return;
  // (One open where it was: put down, before it's moved.)
  if (!$('#vComment').hidden && want !== cmShown()) closeComment(true);
  if (!want) cmHome();
  CM.taken = w;
  v.style.setProperty('--cm-w', w + 'px');
  v.classList.toggle('cm-on', want);
  CM.still = true;
  if (V.doc && V.viewer && V.viewer.currentScaleValue) {
    const val = V.viewer.currentScaleValue, fits = val === 'auto' || val === 'page-width' || val === 'page-fit';
    if (fits) refit();
    else if (want) cmNarrow();
    if (!want && CM.was) { if (val === 'page-width') V.viewer.currentScaleValue = CM.was; CM.was = null; }
  }
  cmSoon();
}
// (Zoomed by hand, so the page would push it off the screen: the page's
// width; and back as it was when it's put away.)
function cmNarrow() {
  if (!cmShown() || !V.viewer) return;
  const val = V.viewer.currentScaleValue, pv = V.viewer.getPageView(V.viewer.currentPageNumber - 1);
  if (val !== 'page-width' && pv && pv.div && pv.div.offsetWidth + CM.taken > $('#vScroll').offsetWidth) { V.viewer.currentScaleValue = 'page-width'; CM.was = val; }
}
$('#vCmBtn').addEventListener('click', () => {
  // (On, but with no room for them: room made, rather than turned off.)
  cmTurn(!CM.on || !cmShown());
});
function cmTurn(on) {
  CM.on = on;
  CM.at = on ? performance.now() : 0;
  store.set('cmView', on);
  // (No room beside the sidebar, or search: that's put away.)
  if (on && !cmRoom()) { if (sideOpen()) toggleSide(false, true); if (!cmRoom() && fsideOpen()) closePaperSearch(); }
  // (The page eased to its new size, not put there at once.)
  const pv = V.viewer && V.doc && V.viewer.getPageView(V.viewer.currentPageNumber - 1);
  if (pv && pv.div && !PANE.t && !LESS_MOTION.matches) tapZoomGlide(pv.div, cmFit); else cmFit();
  if (on) setTimeout(() => { if (CM.on && cmShown()) cmNone(); }, PANE.t ? 300 : 0);
}
// (Turned on where there are none: said, rather than an empty margin.)
async function cmNone() {
  const d = V.doc;
  const all = await cmAll();
  if (V.doc === d && all && !all.length && cmShown()) toast('No comments in this paper yet.', 3000);
}
new ResizeObserver(() => { cmFit(); cmSoon(); }).observe($('#vScroll'));
// (The pages: zoomed, added, or another paper's.)
new ResizeObserver(() => { CM.still = true; cmSoon(); }).observe($('#vPages'));

/* ---- the comments */
// (What refreshPins found on a page; kept for the pages no longer drawn.)
function cmFound(n, list) {
  if (CM.doc !== V.doc) { CM.doc = V.doc; CM.pages.clear(); CM.still = true; }
  CM.pages.set(n, list.sort((a, b) => a.frac - b.frac));
  if (cmShown()) cmSoon();
}
const cmKey = ed => ed.annotationElementId || ed.id;
const cmPageOf = ed => (ed.pageIndex != null ? ed.pageIndex : (ed.parent && ed.parent.pageIndex) || 0) + 1;
// A mark's colour, for its comment's edge.
function cmColour(p) {
  if (p.note) return '#ffd84a';
  if (p.annot) { const c = p.annot.color; return c && c.length >= 3 ? 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')' : 'var(--accent)'; }
  const c = p.ed.color;
  return typeof c === 'string' && /^#|^rgb/.test(c) ? c : 'var(--accent)';
}
const cmSoon = () => { if (!CM.frame) CM.frame = requestAnimationFrame(cmDraw); };
// The picked one's words, outlined on the page: round their lines together,
// or round the mark (a drawing, a text box).
function cmRing(ed) {
  let el = document.querySelector('#vPages .cm-ring');
  const pv = ed && V.viewer && V.viewer.getPageView(cmPageOf(ed) - 1);
  if (!pv || !pv.div || !pv.div.isConnected) { if (el) el.remove(); return; }
  const vp = pv.viewport, W = vp.width, H = vp.height, pad = 2.5;
  let d = null, L = [];
  // (One as it is in the PDF gives its lines as they were read.)
  if (!vp.rotation) { try { d = ed.serialize() || ed._initialData; } catch (err) { /* its box, then */ } }
  const q = d && !isNoteEd(ed) && d.quadPoints;
  for (let i = 0; q && i + 7 < q.length; i += 8) {
    const p = [0, 2, 4, 6].map(k => vp.convertToViewportPoint(q[i + k], q[i + k + 1])), xs = p.map(z => z[0]), ys = p.map(z => z[1]);
    L.push({ l: Math.min(...xs) - pad, r: Math.max(...xs) + pad, t: Math.min(...ys) - pad, b: Math.max(...ys) + pad });
  }
  if (!L.length) { const m = markBox(pv, ed); L = [{ l: m.x0 * W - pad, r: m.x1 * W + pad, t: m.y0 * H - pad, b: m.y1 * H + pad }]; }
  // (Lines one under the next go in one outline; on to another column, or
  // past a gap, another.)
  const sets = [];
  for (const o of L) {
    const s = sets[sets.length - 1], p = s && s[s.length - 1];
    if (p && Math.abs(o.t - p.t) < (p.b - p.t) * 0.5 && o.l < p.r + 12) { p.r = Math.max(p.r, o.r); p.l = Math.min(p.l, o.l); p.b = Math.max(p.b, o.b); p.t = Math.min(p.t, o.t); }
    else if (p && o.t > p.t && o.t < p.b + (p.b - p.t) * 0.9 && o.l < p.r - 4 && o.r > p.l + 4) s.push(o); else sets.push([o]);
  }
  const n = x => x.toFixed(1), path = sets.map(s => {
    for (let i = 1; i < s.length; i++) s[i].t = s[i - 1].b = (s[i].t + s[i - 1].b) / 2;
    return 'M' + s.map(o => n(o.r) + ' ' + n(o.t) + 'L' + n(o.r) + ' ' + n(o.b)).join('L') + 'L' + s.slice().reverse().map(o => n(o.l) + ' ' + n(o.b) + 'L' + n(o.l) + ' ' + n(o.t)).join('L') + 'Z';
  }).join('');
  if (!el || el.parentNode !== pv.div || el._ed !== ed) {
    if (el) el.remove();
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('class', 'cm-ring');
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('preserveAspectRatio', 'none');
    el.innerHTML = '<path/>';
    el._ed = ed;
    pv.div.append(el);
  }
  el.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  el.style.setProperty('--c', cmColour({ ed, note: isNoteEd(ed) }));
  if (el.firstChild.getAttribute('d') !== path) el.firstChild.setAttribute('d', path);
}
// One card a comment, kept from one drawing to the next (so a click in
// progress isn't lost, and they glide); the picked one is the box.
function cmDraw() {
  CM.frame = 0;
  if (!cmShown()) { cmRing(null); return; }
  const col = CM.el, sc = $('#vScroll'), box = $('#vComment'), open = !box.hidden && box.parentNode === col ? box._ed : null;
  if (CM.doc !== V.doc) { CM.pages.clear(); CM.doc = V.doc; }
  const pages = $('#vPages');
  if (pages.classList.contains('zooming') || pages.classList.contains('tap-zoom')) { setTimeout(cmSoon, 120); return; }
  const have = new Map([...col.querySelectorAll('.cm')].map(e => [e.dataset.key, e]));
  const sr = sc.getBoundingClientRect(), L = [];
  const place = (n, frac) => {
    const pv = V.viewer && V.viewer.getPageView(n - 1);
    if (!pv || !pv.div || !pv.div.isConnected) return null;
    const r = pv.div.getBoundingClientRect();
    return { y: r.top - sr.top + sc.scrollTop + frac * r.height - 6, x: r.right - sr.left + sc.scrollLeft };
  };
  const okey = open ? cmKey(open) : '';
  for (const [n, list] of CM.pages) for (const p of list) {
    if (p.key === okey) continue;
    const at = place(n, p.frac);
    if (!at) continue;
    let e = have.get(p.key);
    if (!e) {
      e = document.createElement('div');
      e.className = 'cm';
      e.dataset.key = p.key;
      e.tabIndex = 0;
      e.setAttribute('role', 'button');
      e.innerHTML = '<div class="cm-t"></div>';
      e._new = true;
      col.append(e);
    }
    have.delete(p.key);
    e._pin = p; e._page = n;
    const t = e.firstChild;
    if (t.textContent !== p.text) t.textContent = p.text;
    e.setAttribute('aria-label', 'Comment, page ' + n + ': ' + p.text);
    e.style.setProperty('--c', cmColour(p));
    L.push({ e, y: at.y, x: at.x });
  }
  have.forEach(e => e.remove());
  if (open) {
    const at = place(cmPageOf(open), open.y || 0);
    if (at) { box.style.setProperty('--c', cmColour({ ed: open, note: isNoteEd(open) })); L.push({ e: box, y: at.y, x: at.x, on: true }); }
  }
  // Each level with its words; the picked one exactly, the others moved
  // out of its way.
  L.sort((a, b) => a.y - b.y || (a.on ? -1 : b.on ? 1 : 0));
  L.forEach(l => { l.h = l.e.offsetHeight; l.p = l.y; });
  const gap = 6, k = L.findIndex(l => l.on);
  for (let i = k - 1; i >= 0; i--) L[i].p = Math.min(L[i].y, L[i + 1].p - L[i].h - gap);
  if (L.length) L[0].p = Math.max(4, L[0].p);
  for (let i = 1; i < L.length; i++) L[i].p = Math.max(i <= k ? L[i].p : L[i].y, L[i - 1].p + L[i - 1].h + gap);
  col.classList.toggle('still', CM.still);
  CM.still = false;
  L.forEach(l => {
    if (l.e._new) { l.e.style.transition = 'none'; l.e._new = false; requestAnimationFrame(() => { l.e.style.transition = ''; }); }
    l.e.style.left = (l.x + (l.on ? 6 : 12)) + 'px';
    l.e.style.top = l.p + 'px';
  });
  cmRing(open);
  // Its line, from the end of its words' first line. (Not from the left of
  // two columns: it would cross the other's words. The outline says it.)
  const path = CM_LINE.firstChild, l = L[k], q = open && open.div && open.div.isConnected ? open.div.getBoundingClientRect() : null;
  if (!l || !q || !q.width) { path.setAttribute('d', ''); return; }
  const pv = V.viewer.getPageView(cmPageOf(open) - 1), g = pinGeo(pv);
  if (!g.done) g.wait.then(cmSoon);
  if (!g.done || pinSide(g, markBox(pv, open)) === 'l') { path.setAttribute('d', ''); return; }
  const one = pv.div.offsetHeight * 0.017;
  const x1 = Math.min(q.right - sr.left + sc.scrollLeft, l.x), y1 = q.top - sr.top + sc.scrollTop + Math.min(q.height, one);
  CM_LINE.style.setProperty('--c', cmColour({ ed: open, note: isNoteEd(open) }));
  path.setAttribute('d', 'M' + x1 + ' ' + y1 + 'H' + Math.max(x1, l.x - 12) + 'L' + (l.x + 6) + ' ' + (l.p + 16));
}

/* ---- the box, in the margin or at the bottom */
// Where the comment box goes, once openComment (reader.js) has filled it;
// false: beside its mark, as it does itself.
function cmTake(box, ed) {
  cmBarFit(box);
  if (cmShown()) {
    if (box.parentNode !== CM.el) CM.el.append(box);
    box.style.width = ''; box.style.left = ''; box.style.top = '';
    box.classList.remove('cm-low');
    cmDraw();
    return true;
  }
  cmHome();
  if (!sidePhone()) { box.classList.remove('cm-low'); return false; }
  box.classList.add('cm-low');
  box.style.width = ''; box.style.left = '';
  cmLow(ed);
  return true;
}
function cmHome() {
  const box = $('#vComment');
  if (box.parentNode === CM.el) CM.home.parentNode.insertBefore(box, CM.home);
}
// (Above the keyboard, and its words above it.)
function cmLow(ed) {
  const box = $('#vComment');
  if (box.hidden || !box.classList.contains('cm-low')) return;
  const vv = window.visualViewport, end = vv ? vv.offsetTop + vv.height : innerHeight;
  box.style.top = Math.max(8, end - box.offsetHeight - 10) + 'px';
  if (!ed || !ed.div || !ed.div.isConnected) return;
  const r = ed.div.getBoundingClientRect(), over = r.bottom + 12 - box.getBoundingClientRect().top;
  if (over > 0) $('#vScroll').scrollTop += over;
}
if (window.visualViewport) ['resize', 'scroll'].forEach(t => visualViewport.addEventListener(t, () => { if (t === 'resize') cmLow($('#vComment')._ed); commentClear(); }));
new ResizeObserver(() => { cmSoon(); cmLow(); commentClear(); }).observe($('#vComment'));
// (Closed, by whatever way: its page's comments looked at again at once.)
new MutationObserver(() => {
  const box = $('#vComment');
  if (!box.hidden) { if (box._ed) CM.at = cmPageOf(box._ed); return; }
  if (CM.at && V.doc) refreshPins(CM.at);
  cmSoon();
}).observe($('#vComment'), { attributes: true, attributeFilter: ['hidden'] });

/* ---- picking one */
CM.el.addEventListener('click', ev => {
  const e = ev.target.closest('.cm');
  if (!e || !e._pin) return;
  if (ev.target.closest('.cm-t') && ciCommentTap(ev.clientX, ev.clientY)) return;
  cmOpen(e._page, e._pin, e);
});
CM.el.addEventListener('keydown', ev => {
  const e = ev.target.closest('.cm');
  if (!e || ev.target !== e || (ev.key !== 'Enter' && ev.key !== ' ')) return;
  ev.preventDefault(); ev.stopPropagation();
  cmOpen(e._page, e._pin, e);
});
// (Its page drawn first, if it isn't: gone to.)
async function cmOpen(n, p, el) {
  const pv = V.viewer.getPageView(n - 1);
  if (!pv.div.querySelector('.canvasWrapper canvas')) cmGo(n, p);
  await openPin(p, n - 1, (el || pv.div).getBoundingClientRect());
}
function cmGo(n, p) {
  const pv = V.viewer.getPageView(n - 1), sc = $('#vScroll');
  if (!pv || !pv.div) return;
  const r = pv.div.getBoundingClientRect(), s = sc.getBoundingClientRect(), y = r.top + p.frac * r.height;
  if (y > s.top + 90 && y < s.top + s.height * 0.5) return;
  sc.scrollTop += y - (s.top + Math.max(100, s.height * 0.25));
}

/* ---- on a phone: from one to the next */
// Every comment in the paper, in order. (Pages not drawn yet are read.)
async function cmAll() {
  const d = V.doc, out = [];
  if (!d) return null;
  for (let n = 1; n <= d.numPages; n++) {
    let list = CM.doc === d ? CM.pages.get(n) : null;
    if (!list) { try { list = await cmRead(n); } catch (err) { list = []; } }
    if (V.doc !== d) return null;
    list.forEach(p => out.push({ n, p }));
  }
  return out;
}
{
  const bar = document.querySelector('#vComment .v-comment-bar'), title = bar.querySelector('.v-comment-title');
  title.insertAdjacentHTML('afterend', '<button type="button" class="cm-step" data-cm-step="-1" hidden aria-label="Previous comment"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button><button type="button" class="cm-step" data-cm-step="1" hidden aria-label="Next comment"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>');
  bar.addEventListener('click', ev => { const b = ev.target.closest('[data-cm-step]'); if (b) cmStep(+b.dataset.cmStep); });
}
// (Which it is, of how many; the arrows only where they're needed.)
async function cmBarFit(box) {
  const my = ++CM.step, steps = box.querySelectorAll('.cm-step'), ed = box._ed;
  steps.forEach(b => { b.hidden = true; });
  if (cmShown() || !sidePhone() || box.dataset.new === '1') return;
  const all = await cmAll();
  if (my !== CM.step || !all || box._ed !== ed || box.hidden) return;
  const i = all.findIndex(x => x.p.key === cmKey(ed));
  if (i < 0 || all.length < 2) return;
  box.querySelector('.v-comment-title').textContent = (i + 1) + ' of ' + all.length;
  steps.forEach(b => { b.hidden = false; });
}
async function cmStep(by) {
  const box = $('#vComment'), ed = box._ed, all = await cmAll();
  if (!ed || !all || box._ed !== ed) return;
  const i = all.findIndex(x => x.p.key === cmKey(ed));
  if (i < 0 || all.length < 2) return;
  const to = all[(i + by + all.length) % all.length];
  cmGo(to.n, to.p);
  await openPin(to.p, to.n - 1, $('#vComment').getBoundingClientRect());
}
