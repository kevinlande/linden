// Linden: the Proof tool: corrections marked on a PDF (replace, delete, insert, an instruction), in red and numbered, saved as the standard marks other readers and proofing systems read; listed in Annotations, copied as a list or put in a report.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, proof, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, pdfmatch, tour, zotero, retractions, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/proof.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ proof corrections */
// (docs/proof-plan.md.) The page's own text is never changed. While being
// made, a correction is Linden's own kind of mark, as underlines are: a
// highlight too faint to see, whose opacity says which kind it is, with
// the new words as its comment, drawn over by Linden. Every save makes it
// a standard mark (realLines, with proofSave): a struck passage a StrikeOut
// marked as a text edit, an insertion a Caret, an instruction an Underline,
// the words in each one's comment.
const PROOF_OPACITY = { strike: 0.04, insert: 0.05, style: 0.06 };
const PROOF_HEX = '#c8372d', PROOF_RGB = [200, 55, 45];
const proofKindOf = op => {
  if (op == null) return null;
  for (const k of Object.keys(PROOF_OPACITY)) if (Math.abs(op - PROOF_OPACITY[k]) < 0.004) return k;
  return null;
};
const PROOF_KIND = new WeakMap();
function proofKindOfEd(ed) {
  if (ed && PROOF_KIND.has(ed)) return PROOF_KIND.get(ed);
  if (!ed || !ed.div || !ed.div.classList.contains('highlightEditor')) return null;
  let k = null;
  try { const d = ed.serialize(); k = d ? proofKindOf(d.opacity) : null; } catch (err) { k = null; }
  PROOF_KIND.set(ed, k);
  return k;
}
// A mark in the PDF that's a correction: Linden's own (saved or not),
// or one made by another app (Acrobat's text edits).
function proofKindOfAnnot(a) {
  if (!a) return null;
  if (a.subtype === 'Highlight') return proofKindOf(a.opacity);
  if (a.subtype === 'StrikeOut' && a.it === 'StrikeOutTextEdit') return 'strike';
  if (a.subtype === 'Caret') return 'insert';
  if (a.subtype === 'Underline' && a.it === 'ProofInstruction') return 'style';
  return null;
}
// The instructions (the words stay, underlined) and what's inserted from a
// chip; a new paragraph inserted is a pilcrow.
const PROOF_STYLES = ['Italic', 'Bold', 'Capitals', 'Lower case', 'Close up', 'New paragraph'];
const PROOF_PARA = '\u00b6';
const PROOF_INSERTS = [['Space', ' '], ['Comma', ','], ['Full stop', '.'], ['New paragraph', PROOF_PARA]];
// (How an insertion's words are shown: a space as the proofreaders' #.)
const proofShown = (kind, text) => (kind === 'insert' && text === ' ' ? '#' : kind === 'insert' && text === PROOF_PARA ? PROOF_PARA : text);
const PROOF = { pend: null, timer: 0, gen: 0, list: [], scan: null, scanFor: null };
function proofReset() { PROOF.pend = null; PROOF.list = []; PROOF.scan = null; PROOF.scanFor = null; proofClose(); }

/* ---- saved in the PDF */
// Each page's corrections as the PDF was opened (by any app), read once
// for the paper, and only where it may have some: its bytes say so, or
// it's short enough to look anyway, or the Proof tool's been used on it.
function proofMayHave(bytes) {
  if (!bytes) return false;
  return bytesHave(bytes, '/StrikeOutTextEdit', /./, 1) || bytesHave(bytes, '/Caret', /^\/Caret\b/, 7) ||
    bytesHave(bytes, '/ProofInstruction', /./, 1) || bytesHave(bytes, '/CA 0.0', /^\/CA 0\.0[456]\b/, 12);
}
function proofSaved(force) {
  const doc = V.doc;
  if (!doc) return Promise.resolve(new Map());
  if (PROOF.scanFor === doc && PROOF.scan) return PROOF.scan;
  if (!force && !(doc.numPages <= 80 || proofMayHave(V.bytes))) return Promise.resolve(new Map());
  PROOF.scanFor = doc;
  PROOF.scan = (async () => {
    const out = new Map();
    for (let n = 1; n <= doc.numPages; n++) {
      if (V.doc !== doc) break;
      let anns = [];
      try { anns = await (await doc.getPage(n)).getAnnotations(); } catch (err) { anns = []; }
      const list = proofAnnots(anns);
      if (list.length) out.set(n, list);
    }
    return out;
  })();
  return PROOF.scan;
}
// A page's corrections from its marks. Acrobat's Replace is two marks, a
// caret holding the new words and the struck words grouped with it: one
// replacement, listed once (and left as it is: changing it here would
// leave its caret behind).
function proofAnnots(anns) {
  const byId = new Map(anns.map(a => [a.id, a]));
  const grouped = new Set(anns.filter(a => a.inReplyTo && byId.has(a.inReplyTo)).map(a => a.inReplyTo));
  const out = [];
  for (const a of anns) {
    let kind = proofKindOfAnnot(a);
    if (!kind) continue;
    let text = (a.contentsObj && a.contentsObj.str) || '', locked = false;
    if (a.subtype === 'Caret' && (a.it === 'Replace' || grouped.has(a.id))) continue;
    const to = a.inReplyTo && byId.get(a.inReplyTo);
    if (a.subtype === 'StrikeOut' && to && to.subtype === 'Caret') { text = (to.contentsObj && to.contentsObj.str) || ''; locked = true; }
    if (!a.rect) continue;
    out.push({ id: a.id, kind, text, rect: Array.from(a.rect), quads: a.quadPoints && a.quadPoints.length ? Array.from(a.quadPoints) : null, locked, mine: a.subtype === 'Highlight' });
  }
  return out;
}

/* ---- all of them, numbered */
// Those made or changed here (PDF.js's editors) and those in the PDF as
// opened (less any taken over or deleted), in reading order: by page,
// then down the page, then across. (Top of the first line: rect[3].)
const proofBefore = (a, b) => a.page - b.page || (Math.abs(a.rect[3] - b.rect[3]) > 3 ? b.rect[3] - a.rect[3] : a.rect[0] - b.rect[0]);
async function proofAll(force) {
  const doc = V.doc, saved = await proofSaved(force);
  if (!doc || V.doc !== doc) return [];
  const list = [], taken = new Set();
  if (V.ui) {
    for (let i = 0; i < doc.numPages; i++) {
      for (const ed of V.ui.getEditors(i)) {
        if (ed.annotationElementId) taken.add(ed.annotationElementId);
        const kind = proofKindOfEd(ed);
        if (!kind || ed.deleted || (ed.isEmpty && ed.isEmpty())) continue;
        let d = null;
        try { d = ed.serialize(); } catch (err) { d = null; }
        if (!d || !d.rect) continue;
        list.push({ ed, page: i + 1, kind, text: commentText(ed), rect: Array.from(d.rect), quads: d.quadPoints ? Array.from(d.quadPoints) : null });
      }
    }
  }
  for (const [n, arr] of saved) for (const p of arr) if (!taken.has(p.id) && !TAKEN.has(p.id)) list.push(Object.assign({ page: n }, p));
  list.sort(proofBefore);
  list.forEach((p, i) => { p.n = i + 1; });
  return list;
}

/* ---- on the page */
// A correction made here: its line (struck or under), or its caret.
const PROOF_CARET = '<svg class="ll-caret" viewBox="0 0 12 10" preserveAspectRatio="none" aria-hidden="true"><path d="M1 9.5L6 1l5 8.5"/></svg>';
function decorateProof(ed) {
  const kind = proofKindOfEd(ed);
  if (!kind) return;
  let d = null;
  try { d = ed.serialize(); } catch (err) { d = null; }
  if (!d) return;
  ed.div.classList.add('ll-proof', 'll-proof-' + kind);
  if (kind === 'insert') { if (!ed.div.querySelector(':scope > .ll-caret')) ed.div.insertAdjacentHTML('beforeend', PROOF_CARET); return; }
  if (d.quadPoints) drawLines(ed.div, d.rect, Array.from(d.quadPoints), PROOF_HEX, kind === 'style' ? 'underline' : 'strike');
}
// Each page's numbers (in the margin, level with the correction) and the
// new words over those made here; those saved in the PDF draw their own
// line or caret, and get their words here too. While one's being made,
// its line or caret, before it's a mark.
function proofSoon() { clearTimeout(PROOF.timer); PROOF.timer = setTimeout(proofDraw, 80); }
// (The size of the words over a line: a little over half its height.)
const proofSize = h => Math.max(5, Math.min(11, h * 0.62));
// A quad list's lines (PDF units: left, right, top, bottom), top first.
function proofQuads(q, rect) {
  const out = [];
  if (q && q.length >= 8) {
    for (let i = 0; i + 7 < q.length; i += 8) {
      const xs = [q[i], q[i + 2], q[i + 4], q[i + 6]], ys = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]];
      out.push({ l: Math.min(...xs), r: Math.max(...xs), t: Math.max(...ys), b: Math.min(...ys) });
    }
  } else if (rect) out.push({ l: rect[0], r: rect[2], t: rect[3], b: rect[1] });
  return out.sort((a, b) => b.t - a.t);
}
// Where an insertion's words go: its caret box is the lower part of the
// line (see proofCaretBox); the line's top is above it.
const caretLine = rect => { const h = (rect[3] - rect[1]) / 0.6; return { x: (rect[0] + rect[2]) / 2, t: rect[1] + 0.15 * h + h, h }; };
async function proofDraw() {
  if (!V.doc || !V.viewer) return;
  const my = ++PROOF.gen;
  const any = PROOF.pend || PROOF.list.length || (V.ui && document.querySelector('#vPages .ll-proof'));
  const all = await proofAll(!!any);
  if (my !== PROOF.gen) return;
  PROOF.list = all;
  document.querySelectorAll('#vPages .page[data-page-number]').forEach(page => {
    const n = +page.dataset.pageNumber, pv = V.viewer.getPageView(n - 1);
    const mine = all.filter(p => p.page === n), pend = PROOF.pend && PROOF.pend.page === n ? PROOF.pend : null;
    let box = page.querySelector(':scope > .ll-proof-layer');
    if ((!mine.length && !pend) || !pv || !pv.viewport) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.className = 'll-proof-layer'; page.appendChild(box); }
    const vp = pv.viewport;
    const at = (x, y) => { const [vx, vy] = vp.convertToViewportPoint(x, y); return [vx / vp.width * 100, vy / vp.height * 100]; };
    let h = '';
    const words = (kind, text, rect, quads) => {
      const shown = proofShown(kind, text);
      if (!shown) return '';
      let x, y, s;
      if (kind === 'insert') { const c = caretLine(rect); [x, y] = at(c.x, c.t); s = proofSize(c.h); }
      else { const q = proofQuads(quads, rect)[0]; [x, y] = at(q.l, q.t); s = proofSize(q.t - q.b); }
      return `<span class="ll-proof-new${kind === 'insert' ? ' mid' : ''}${kind === 'style' ? ' style' : ''}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;font-size:calc(var(--total-scale-factor, 1) * ${s.toFixed(2)}px)">${esc(shown)}</span>`;
    };
    // (Numbers that would overlap, as two on one line, are nudged down.)
    const ph = page.clientHeight || page.getBoundingClientRect().height || 1;
    let last = -Infinity;
    for (const p of mine) {
      const [, cy] = at(p.rect[0], (p.rect[1] + p.rect[3]) / 2), top = Math.max(cy / 100 * ph, last + 22);
      last = top;
      h += `<button type="button" class="ll-proof-n" data-proof-n="${p.n}" style="top:${top.toFixed(1)}px" title="Correction ${p.n}" aria-label="Correction ${p.n}">${p.n}</button>`;
      h += words(p.kind, p.text, p.rect, p.quads);
    }
    if (pend) {
      const [l, t] = at(pend.rect[0], pend.rect[3]), [r, b] = at(pend.rect[2], pend.rect[1]);
      h += `<div class="ll-proof-pend ${pend.kind}" style="left:${Math.min(l, r).toFixed(3)}%;top:${Math.min(t, b).toFixed(3)}%;width:${Math.abs(r - l).toFixed(3)}%;height:${Math.abs(b - t).toFixed(3)}%">${pend.kind === 'insert' ? PROOF_CARET : ''}</div>`;
    }
    box.innerHTML = h;
    const pd = box.querySelector('.ll-proof-pend.strike');
    if (pd) drawLines(pd, pend.rect, pend.quads, PROOF_HEX, 'strike');
  });
  // (The card's number, once known.)
  proofTitle();
}

/* ---- making one */
// The screen boxes of a range's text, one per line, on one page (as the
// underline tool's).
function proofBars(r, page) {
  const pr = page.getBoundingClientRect();
  const boxes = textRects(r).filter(b => b.width >= 1 && b.height >= 1 && b.top >= pr.top - 2 && b.bottom <= pr.bottom + 2)
    .sort((a, b) => a.top - b.top || a.left - b.left);
  const out = [];
  for (const b of boxes) {
    const line = out.find(l => Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top) > Math.min(l.bottom - l.top, b.height) * 0.5);
    if (line) { line.left = Math.min(line.left, b.left); line.right = Math.max(line.right, b.right); line.top = Math.min(line.top, b.top); line.bottom = Math.max(line.bottom, b.bottom); }
    else out.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom });
  }
  return out;
}
const proofCaret = (x, y) => {
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p && { node: p.offsetNode, offset: p.offset }; }
  const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
  return r && { node: r.startContainer, offset: r.startOffset };
};
const proofInText = (c, page) => !!c && !!c.node && c.node.nodeType === 3 && !!c.node.parentElement &&
  !!c.node.parentElement.closest('.textLayer') && pageOf(c.node.parentElement) === page;
// (Never the spaces at either end.)
function proofTrim(r) {
  const o = r.cloneRange(), one = o.startContainer === o.endContainer;
  if (o.startContainer.nodeType === 3) { const t = o.startContainer.data; let i = o.startOffset; while (i < t.length && /\s/.test(t[i]) && !(one && i >= o.endOffset)) i++; o.setStart(o.startContainer, i); }
  if (o.endContainer.nodeType === 3) { const t = o.endContainer.data; let j = o.endOffset; while (j > 0 && /\s/.test(t[j - 1]) && !(one && j <= o.startOffset)) j--; o.setEnd(o.endContainer, j); }
  return o.collapsed ? r : o;
}
// Struck words waiting for the card: their lines on the page (the first
// page they're on), in PDF units.
function proofPendRange(range) {
  const r = proofTrim(range);
  const page = pageOf(r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer);
  if (!page) return null;
  const bars = proofBars(r, page);
  if (!bars.length) return null;
  const boxes = toPdfBoxes(page, bars), quads = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    quads.push(b.xl, b.yt, b.xr, b.yt, b.xl, b.yb, b.xr, b.yb);
    x0 = Math.min(x0, b.xl); x1 = Math.max(x1, b.xr); y0 = Math.min(y0, b.yb); y1 = Math.max(y1, b.yt);
  }
  const words = r.toString().replace(/\s+/g, ' ').trim();
  return { kind: 'strike', pageEl: page, page: +page.dataset.pageNumber, quads, rect: [x0, y0, x1, y1], words,
    anchor: { left: bars[0].left, top: bars[0].top, bottom: bars[bars.length - 1].bottom } };
}
// An insertion at the gap nearest a point: a small box over the lower
// part of the line there (the caret's), and the words either side.
function proofCaretBox(c, page) {
  const t = c.node.data, rr = document.createRange();
  let x = null, top = 0, bottom = 0;
  // (The gap: the right edge of the letter before, else the left of the
  // one after.)
  if (c.offset > 0) { rr.setStart(c.node, c.offset - 1); rr.setEnd(c.node, c.offset); const b = rr.getBoundingClientRect(); if (b.height) { x = b.right; top = b.top; bottom = b.bottom; } }
  if (x == null && c.offset < t.length) { rr.setStart(c.node, c.offset); rr.setEnd(c.node, c.offset + 1); const b = rr.getBoundingClientRect(); if (b.height) { x = b.left; top = b.top; bottom = b.bottom; } }
  if (x == null) return null;
  const h = bottom - top, w = h * 0.36;
  const [b] = toPdfBoxes(page, [{ left: x - w, right: x + w, top: bottom - h * 0.45, bottom: bottom + h * 0.15 }]);
  if (!b) return null;
  const before = (t.slice(0, c.offset).match(/(\S+)\s*$/) || [])[1] || '', after = (t.slice(c.offset).match(/^\s*(\S+)/) || [])[1] || '';
  return { kind: 'insert', pageEl: page, page: +page.dataset.pageNumber, rect: [b.xl, b.yb, b.xr, b.yt],
    quads: [b.xl, b.yt, b.xr, b.yt, b.xl, b.yb, b.xr, b.yb], before, after, anchor: { left: x - 20, top, bottom: bottom + h * 0.2 } };
}
// The mark made from what's waiting, with its words; a step for Undo.
async function proofMake(p, kind, text) {
  if (!p || !V.ui) return null;
  const ed = await addMark(p.pageEl, {
    annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: PROOF_RGB.slice(), opacity: PROOF_OPACITY[kind],
    quadPoints: Float32Array.from(p.quads), rect: p.rect,
  });
  if (!ed) return null;
  PROOF_KIND.set(ed, kind);
  proofWords(ed, text);
  setTimeout(() => { if (V.ui && isPicked(ed)) V.ui.unselectAll(); }, 0);
  return ed;
}
function proofWords(ed, text) {
  commentGoes(ed);
  ed.comment = text || null;
  if (V.ui && V.ui.addToAnnotationStorage) V.ui.addToAnnotationStorage(ed);
  V.dirty = true;
  saveUI();
  autoChanged();
  decorateLines();
}
// One made over again as another kind (an instruction instead of struck
// words, or back): the old one deleted and the new one put in its place.
async function proofRekind(ed, kind, text) {
  let d = null;
  try { d = ed.serialize(); } catch (err) { d = null; }
  const page = document.querySelector(`#vPages .page[data-page-number="${(d ? d.pageIndex : ed.pageIndex) + 1}"]`);
  if (!d || !page) return null;
  V.ui.setSelected(ed);
  V.ui.delete();
  return proofMake({ pageEl: page, quads: Array.from(d.quadPoints), rect: Array.from(d.rect) }, kind, text);
}
// A saved correction (Linden's, or another app's) made Linden's, in
// its place, to be changed: as underlines are (takeOverLine).
async function proofTakeOver(p) {
  if (!V.doc || !V.ui || p.locked) return null;
  const idx = p.page - 1, layer = V.ui.getLayer(idx), page = document.querySelector(`#vPages .page[data-page-number="${p.page}"]`);
  if (!layer || !page) return null;
  const qs = proofQuads(p.quads, p.rect), quads = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of qs) { quads.push(q.l, q.t, q.r, q.t, q.l, q.b, q.r, q.b); x0 = Math.min(x0, q.l); x1 = Math.max(x1, q.r); y0 = Math.min(y0, q.b); y1 = Math.max(y1, q.t); }
  const ed = await layer.deserialize({
    annotationType: V.lib.AnnotationEditorType.HIGHLIGHT, color: PROOF_RGB.slice(), opacity: PROOF_OPACITY[p.kind],
    quadPoints: Float32Array.from(quads), boxes: null, pageIndex: idx, rect: [x0, y0, x1, y1], rotation: 0,
  });
  if (!ed) return null;
  PROOF_KIND.set(ed, p.kind);
  ed.annotationElementId = p.id;
  ed._initialData = { color: [-1, -1, -1] };
  putMark(layer, ed);
  TAKEN.add(p.id);
  if (p.text) { try { ed.comment = p.text; } catch (err) { /* without it */ } }
  const sec = page.querySelector(`.annotationLayer [data-annotation-id="${CSS.escape(p.id)}"]`);
  if (sec) sec.style.display = 'none';
  try { V.doc.annotationStorage.resetModifiedIds(); } catch (err) { /* older PDF.js */ }
  await redrawPages([p.page]);
  markDrawing();
  decorateLines();
  return ed;
}

/* ---- the card */
// Under the words (or the caret), in the shape of a comment's: what's to
// be done, chips for the usual instructions, and its buttons. A new one
// isn't a mark till it's chosen: closed without, nothing's made.
const proofKindName = (kind, text) => (kind === 'insert' ? 'Insert' : kind === 'style' ? 'Instruction' : text ? 'Replace' : 'Delete');
function proofTitle() {
  const box = $('#vProof'), c = PROOF.card;
  if (!box || box.hidden || !c) return;
  let n = c.ed ? (PROOF.list.find(p => p.ed === c.ed) || {}).n : null;
  if (!c.ed && c.pend) n = PROOF.list.filter(p => proofBefore(p, c.pend) < 0).length + 1;
  $('#vProofTitle').textContent = (n ? 'Correction ' + n + ' \u00b7 ' : '') + proofKindName(c.kind, $('#vProofText').value.trim());
}
function proofOpen(c) {
  const box = $('#vProof'), field = $('#vProofText');
  if (!$('#vComment').hidden) closeComment(true);
  PROOF.card = c;
  box.hidden = false;
  box.dataset.kind = c.kind;
  box.dataset.new = c.ed ? '' : '1';
  const was = $('#vProofWas');
  if (c.kind === 'insert') was.innerHTML = c.before || c.after ? `<span>${esc(c.before)}</span><b class="pf-caret">\u2038</b><span>${esc(c.after)}</span>` : '';
  else was.innerHTML = c.words ? `<${c.kind === 'style' ? 'u' : 's'}>${esc(c.words.length > 160 ? c.words.slice(0, 160) + '\u2026' : c.words)}</${c.kind === 'style' ? 'u' : 's'}>` : '';
  was.hidden = !was.innerHTML;
  field.value = c.text || '';
  field.placeholder = c.kind === 'insert' ? 'Insert\u2026' : 'Replace with\u2026';
  field.setAttribute('aria-label', c.kind === 'insert' ? 'Insert' : 'Replace with');
  const chips = c.kind === 'insert' ? PROOF_INSERTS.map(([n, v]) => [n, v]) : PROOF_STYLES.map(n => [n, n]);
  $('#vProofChips').innerHTML = chips.map(([n, v]) => `<button type="button" data-pf-chip="${esc(v)}" aria-pressed="${String(c.kind === 'style' ? c.text === v : c.kind === 'insert' && !!c.text && c.text === v)}">${esc(n)}</button>`).join('');
  $('#vProofDelete').hidden = !c.ed;
  proofButtons();
  // Under what it's on, kept on screen.
  const r = c.anchor || (c.ed && c.ed.div && c.ed.div.isConnected ? c.ed.div.getBoundingClientRect() : { left: 80, top: 100, bottom: 120 });
  const w = Math.min(340, window.innerWidth - 24);
  box.style.width = w + 'px';
  box.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left)) + 'px';
  const h = box.offsetHeight || 200;
  let top = r.bottom + 10;
  // (Above the keyboard on the iPad: the visible part of the window.)
  const vh = window.visualViewport ? window.visualViewport.height + window.visualViewport.offsetTop : window.innerHeight;
  if (top + h > vh - 12) top = Math.max(12, r.top - h - 10);
  box.style.top = top + 'px';
  proofTitle();
  proofSoon();
  setTimeout(() => { field.focus({ preventScroll: true }); field.setSelectionRange(field.value.length, field.value.length); }, 30);
}
function proofButtons() {
  const c = PROOF.card;
  if (!c) return;
  const text = $('#vProofText').value.trim(), go = $('#vProofGo'), del = $('#vProofDel'), hint = $('#vProofHint');
  del.hidden = c.kind === 'insert' || !!c.ed;
  if (c.ed) { go.textContent = 'Done'; go.disabled = false; hint.textContent = ''; }
  else if (c.kind === 'insert') { go.textContent = 'Insert'; go.disabled = !text; hint.textContent = text ? 'Return to insert' : ''; }
  else { go.textContent = 'Replace'; go.disabled = !text; hint.textContent = text ? 'Return to replace' : 'Return to delete'; }
  proofTitle();
}
function proofClose() {
  const box = $('#vProof');
  if (!box) return;
  const had = !!PROOF.pend;
  box.hidden = true;
  PROOF.card = null;
  PROOF.pend = null;
  if (had) proofSoon();
}
// Chosen: made (a new one), or changed (one already there). An empty
// insertion, or one changed to nothing, is no correction: deleted.
async function proofChoose(kind, text) {
  const c = PROOF.card;
  if (!c) return;
  text = String(text == null ? '' : text);
  if (kind !== 'insert') text = text.trim();
  proofClose();
  if (!c.ed) {
    if (kind === 'insert' && !text) return;
    await proofMake(c.pend, kind, text);
    return;
  }
  if (kind === 'insert' && !text) { deleteMark(c.ed); proofSoon(); return; }
  if (kind !== c.kind) { await proofRekind(c.ed, kind, text); return; }
  if (text !== commentText(c.ed)) proofWords(c.ed, text);
}
// The card's own keys: Return chooses, Escape closes it (a new one unmade).
function proofReturn() {
  const c = PROOF.card;
  if (!c) return;
  const text = $('#vProofText').value;
  if (c.kind === 'insert') { if (text) proofChoose('insert', text); return; }
  // (An instruction kept as it is unless something else is typed.)
  if (c.kind === 'style' && c.ed && text.trim() === c.text) { proofClose(); return; }
  proofChoose('strike', text);
}
$('#vProofText').addEventListener('input', proofButtons);
$('#vProofText').addEventListener('keydown', ev => {
  ev.stopPropagation();
  if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); proofReturn(); }
  else if (ev.key === 'Escape') { ev.preventDefault(); proofClose(); }
});
$('#vProofGo').addEventListener('click', proofReturn);
$('#vProofDel').addEventListener('click', () => proofChoose('strike', ''));
$('#vProofClose').addEventListener('click', proofClose);
$('#vProofDelete').addEventListener('click', () => { const c = PROOF.card; if (!c || !c.ed) return; proofClose(); deleteMark(c.ed); proofSoon(); });
$('#vProofChips').addEventListener('click', ev => {
  const b = ev.target.closest('[data-pf-chip]'), c = PROOF.card;
  if (!b || !c) return;
  if (c.kind === 'insert') proofChoose('insert', b.dataset.pfChip);
  else proofChoose('style', b.dataset.pfChip);
});
// A tap anywhere else closes it (a new one unmade).
document.addEventListener('pointerdown', ev => {
  const box = $('#vProof');
  if (box.hidden || (ev.target.closest && ev.target.closest('#vProof'))) return;
  PROOF.closedAt = Date.now();
  proofClose();
}, true);

/* ---- opening one */
// The correction under a point (its words, its caret, its number), if any.
function proofHit(x, y) {
  if (!V.viewer || !PROOF.list.length) return null;
  const num = document.elementsFromPoint(x, y).find(el => el.classList && el.classList.contains('ll-proof-n'));
  if (num) return PROOF.list.find(p => p.n === +num.dataset.proofN) || null;
  const page = document.elementsFromPoint(x, y).map(el => el.closest && el.closest('#vPages .page')).find(Boolean);
  if (!page) return null;
  const n = +page.dataset.pageNumber, pv = V.viewer.getPageView(n - 1), cw = page.querySelector('.canvasWrapper');
  if (!pv || !cw) return null;
  const o = cw.getBoundingClientRect();
  for (const p of PROOF.list.filter(q => q.page === n).reverse()) {
    for (const q of proofQuads(p.quads, p.rect)) {
      const [ax, ay] = pv.viewport.convertToViewportPoint(q.l, q.t), [bx, by] = pv.viewport.convertToViewportPoint(q.r, q.b);
      const l = o.left + Math.min(ax, bx), r = o.left + Math.max(ax, bx), t = o.top + Math.min(ay, by), b = o.top + Math.max(ay, by);
      if (x >= l - 4 && x <= r + 4 && y >= t - 4 && y <= b + 4) return p;
    }
  }
  return null;
}
async function proofOpenFor(p, anchor) {
  if (!p) return;
  if (p.locked) { toast('That correction was made in another app (as a Replace): it can\u2019t be changed here.', 4000); return; }
  const ed = p.ed || await proofTakeOver(p);
  if (!ed) { toast('That correction can\u2019t be changed here.', 3000); return; }
  let words = '';
  if (p.kind !== 'insert' && ed.id) { try { const w = await markWords(ed.id); words = w ? w.text : ''; } catch (err) { words = ''; } }
  const text = commentText(ed);
  proofOpen({ ed, kind: p.kind, text, words, anchor: anchor || (ed.div && ed.div.isConnected ? ed.div.getBoundingClientRect() : null),
    before: '', after: '' });
}
// A tap on a correction, reading or with Proof: its card. (Reading, from
// the reader's own tap: see the read tool's pointerup.)
function proofTap(x, y) {
  const p = proofHit(x, y);
  if (!p) return false;
  getSelection().removeAllRanges();
  proofOpenFor(p, { left: x - 20, top: y - 12, bottom: y + 12 });
  return true;
}
// A number in the margin: its correction's card, with any tool.
$('#vPages').addEventListener('click', ev => {
  const b = ev.target.closest && ev.target.closest('.ll-proof-n');
  if (!b) return;
  ev.stopPropagation();
  ev.preventDefault();
  const p = PROOF.list.find(q => q.n === +b.dataset.proofN), r = b.getBoundingClientRect();
  proofOpenFor(p, { left: r.right + 6, top: r.top, bottom: r.bottom });
}, true);
$('#vPages').addEventListener('pointerdown', ev => { if (ev.target.closest && ev.target.closest('.ll-proof-n')) ev.stopPropagation(); }, true);

/* ---- the tool */
// Drag across words: struck, and the card asks what for. A tap between
// letters: a caret, and the card asks what to insert. A tap on a
// correction: its card. (Fingers scroll once there's a Pencil, as with
// the other tools.)
(() => {
  const sc = $('#vScroll'), preview = $('#hlPreview');
  let g = null, frame = 0;
  const pen = ev => !(ev.pointerType === 'touch' && V.pencil);
  const draw = () => {
    frame = 0;
    const list = g && g.range ? proofBars(proofTrim(g.range), g.page) : [];
    while (preview.children.length < list.length) preview.appendChild(document.createElement('div'));
    Array.from(preview.children).forEach((d, i) => {
      const b = list[i];
      d.hidden = !b;
      if (b) d.style.cssText = `left:${b.left - 1}px;top:${b.top}px;width:${b.right - b.left + 2}px;height:${b.bottom - b.top}px`;
    });
  };
  const clear = () => { g = null; preview.className = 'hl-preview'; Array.from(preview.children).forEach(d => { d.hidden = true; }); };
  sc.addEventListener('pointerdown', ev => {
    if (V.tool !== 'proof' || ev.button > 0 || !pen(ev)) return;
    if (ev.target.closest('.editToolbar, .note-pin, #vProof, .ll-proof-n')) return;
    ev.stopPropagation();
    ev.preventDefault();
    // (A card open: this tap only closes it -- see above -- unless it's on
    // a correction.)
    const shut = PROOF.closedAt && Date.now() - PROOF.closedAt < 300;
    const page = pageOf(document.elementsFromPoint(ev.clientX, ev.clientY).find(el => el.closest && el.closest('.page')));
    g = { x: ev.clientX, y: ev.clientY, page, anchor: page ? proofCaret(ev.clientX, ev.clientY) : null, range: null, hit: proofHit(ev.clientX, ev.clientY), shut };
    preview.className = 'hl-preview line strike proof';
    try { sc.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ }
  }, true);
  sc.addEventListener('pointermove', ev => {
    if (!g || V.tool !== 'proof' || !pen(ev)) return;
    ev.stopPropagation();
    if (!g.range && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 6) return;
    const focus = proofCaret(ev.clientX, ev.clientY);
    if (!proofInText(g.anchor, g.page) || !proofInText(focus, g.page)) return;
    const r = document.createRange();
    try {
      r.setStart(g.anchor.node, g.anchor.offset); r.setEnd(focus.node, focus.offset);
      if (r.collapsed) { r.setStart(focus.node, focus.offset); r.setEnd(g.anchor.node, g.anchor.offset); }
    } catch (err) { return; }
    g.range = r.collapsed ? null : r;
    if (!frame) frame = requestAnimationFrame(draw);
  }, true);
  sc.addEventListener('pointerup', ev => {
    if (!g || V.tool !== 'proof' || !pen(ev)) { if (g) clear(); return; }
    ev.stopPropagation();
    const at = g, tap = !at.range && Math.hypot(ev.clientX - at.x, ev.clientY - at.y) < 6;
    clear();
    if (tap && at.hit) { proofOpenFor(at.hit, { left: at.x - 20, top: at.y - 12, bottom: at.y + 12 }); return; }
    if (at.shut) return;
    let p = null;
    if (at.range) p = proofPendRange(at.range);
    else if (tap && proofInText(at.anchor, at.page)) p = proofCaretBox(at.anchor, at.page);
    if (!p) return;
    proofPending(p);
  }, true);
  sc.addEventListener('pointercancel', () => clear(), true);
})();
function proofPending(p) {
  PROOF.pend = p;
  proofOpen({ pend: p, kind: p.kind, text: '', words: p.words || '', before: p.before || '', after: p.after || '', anchor: p.anchor });
}
// A passage selected while reading, then Proof: the card for those words.
function proofSelection(range) {
  hideQuote();
  const p = proofPendRange(range);
  const s = getSelection();
  if (s) s.removeAllRanges();
  if (p) proofPending(p);
}

/* ---- saving */
// Linden's correction (pdf-lib dict d, a Highlight whose opacity says
// which kind) made the standard mark, with an appearance any reader can
// draw: struck or underlined lines, or a caret. Its words are its comment.
function proofSave(ctx, N, d, kind, q, rect) {
  const f = v => (+v).toFixed(2), c = PROOF_RGB.map(v => (v / 255).toFixed(3)).join(' ');
  let ops = c + ' RG 0 J 0 j\n', box = rect;
  if (kind === 'insert') {
    const [x0, y0, x1, y1] = rect, w = Math.max(0.5, (y1 - y0) * 0.09);
    ops += `${f(w)} w ${f(x0 + w)} ${f(y0 + w)} m ${f((x0 + x1) / 2)} ${f(y1 - w)} l ${f(x1 - w)} ${f(y0 + w)} l S\n`;
    d.set(N('Subtype'), N('Caret'));
    d.set(N('Sy'), N('None'));
    ['QuadPoints', 'IT'].forEach(k => d.delete(N(k)));
  } else {
    const line = kind === 'style' ? 'underline' : 'strike';
    for (let k = 0; k + 7 < q.length; k += 8) {
      const xs = [q[k], q[k + 2], q[k + 4], q[k + 6]], ys = [q[k + 1], q[k + 3], q[k + 5], q[k + 7]];
      const xl = Math.min(...xs), xr = Math.max(...xs), yb = Math.min(...ys), yt = Math.max(...ys), y = lineY(line, yb, yt);
      ops += `${f(lineThickness(yt - yb) * 1.15)} w ${f(xl)} ${f(y)} m ${f(xr)} ${f(y)} l S\n`;
    }
    d.set(N('Subtype'), N(kind === 'style' ? 'Underline' : 'StrikeOut'));
    d.set(N('IT'), N(kind === 'style' ? 'ProofInstruction' : 'StrikeOutTextEdit'));
  }
  const ap = ctx.register(ctx.stream(ops, { Type: 'XObject', Subtype: 'Form', BBox: box.length === 4 ? box : [0, 0, 1, 1], Resources: {} }));
  d.set(N('AP'), ctx.obj({ N: ap }));
  d.set(N('C'), ctx.obj(PROOF_RGB.map(v => +(v / 255).toFixed(3))));
  d.delete(N('CA'));
}

/* ---- the list */
// The lines of a page's text, top to bottom, in the column a point is in
// (from the text that runs past it, up or down the page), with a running
// head at the top left out: which of them is at y (PDF units), counted
// from 1; 0 if it can't be told.
function proofLineNo(items, x, y, pageH) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.str.trim() || !it.transform) continue;
    const h = Math.abs(it.transform[3]) || it.height || 0;
    if (!h || Math.abs(it.transform[1]) > 0.01) continue;
    rows.push({ x0: it.transform[4], x1: it.transform[4] + (it.width || 0), y: it.transform[5], h });
  }
  if (!rows.length) return 0;
  // (The column: where the text crossing x starts and ends, most of it.)
  const cross = rows.filter(r => r.x0 <= x + 1 && r.x1 >= x - 1);
  if (!cross.length) return 0;
  const pct = (a, k) => a.slice().sort((m, n) => m - n)[Math.floor((a.length - 1) * k)];
  const cl = pct(cross.map(r => r.x0), 0.2), cr = pct(cross.map(r => r.x1), 0.8);
  const inCol = rows.filter(r => (r.x0 + r.x1) / 2 >= cl - 2 && (r.x0 + r.x1) / 2 <= cr + 2);
  // (Its lines: baselines a little apart, top first.)
  const lines = [];
  for (const r of inCol.sort((a, b) => b.y - a.y)) {
    const l = lines.find(k => Math.abs(k.y - r.y) < Math.min(k.h, r.h) * 0.5);
    if (l) l.h = Math.max(l.h, r.h); else lines.push({ y: r.y, h: r.h });
  }
  lines.sort((a, b) => b.y - a.y);
  // (A running head: the top line, in the top of the page, well apart.)
  if (lines.length > 2) {
    const gaps = lines.slice(1, 12).map((l, i) => lines[i].y - l.y).slice(1).sort((a, b) => a - b), gap = gaps[gaps.length >> 1] || 0;
    if (gap && lines[0].y > pageH * 0.85 && lines[0].y - lines[1].y > gap * 1.8) lines.shift();
  }
  const i = lines.findIndex(l => y >= l.y - l.h * 0.35 && y <= l.y + l.h * 0.9);
  return i >= 0 ? i + 1 : 0;
}
// The words before an insertion, from the page's text (the run it's in,
// split where it's likely to be, by its width).
function proofContext(items, x, y) {
  let best = null;
  for (const it of items) {
    if (!it.str || !it.transform) continue;
    const h = Math.abs(it.transform[3]) || it.height || 0, x0 = it.transform[4], x1 = x0 + (it.width || 0);
    if (!h || Math.abs(it.transform[5] - y) > h * 0.6 || x0 > x + 1) continue;
    if (!best || x0 > best.x0) best = { x0, x1, it };
  }
  if (!best) return { before: '', after: '' };
  const s = best.it.str, k = best.x1 > best.x0 ? Math.max(0, Math.min(s.length, Math.round((x - best.x0) / (best.x1 - best.x0) * s.length))) : s.length;
  return { before: (s.slice(0, k).match(/(\S+)\s*$/) || [])[1] || '', after: (s.slice(k).match(/^\s*(\S+)/) || [])[1] || '' };
}
// Filled in for collectMarks: a correction's kind, words, line and place.
function proofMarkInfo(a, items, pageH) {
  const kind = proofKindOfAnnot(a);
  if (!kind || !a.rect) return null;
  const text = (a.contentsObj && a.contentsObj.str) || '';
  const top = proofQuads(a.quadPoints ? Array.from(a.quadPoints) : null, Array.from(a.rect))[0];
  let x, y, ctx = { before: '', after: '' };
  if (kind === 'insert') { const c = caretLine(Array.from(a.rect)); x = c.x; y = c.t - c.h * 0.8; ctx = proofContext(items, x, y); }
  else { x = (top.l + Math.min(top.r, top.l + 20)) / 2; y = top.b + (top.t - top.b) * 0.25; }
  return { kind, text, line: proofLineNo(items, x, y, pageH), before: ctx.before, after: ctx.after, replyTo: a.inReplyTo || null, it: a.it || '' };
}
// The corrections among a paper's marks, Acrobat's Replace taken as one.
function proofMarks(marks) {
  const list = (marks || []).filter(m => m.proof).sort((a, b) => proofBefore({ page: a.page, rect: a.rect || [0, 0, 0, a.y || 0] }, { page: b.page, rect: b.rect || [0, 0, 0, b.y || 0] }));
  const carets = new Map(list.filter(m => m.proof.kind === 'insert').map(m => [m.id, m]));
  const out = [];
  for (const m of list) {
    const to = m.proof.replyTo && carets.get(m.proof.replyTo);
    if (to) { m.proof.text = to.proof.text; to.proof.skip = true; }
    if (m.proof.kind === 'insert' && m.proof.it === 'Replace') m.proof.skip = true;
  }
  list.forEach(m => { if (!m.proof.skip) { m.proof.n = out.length + 1; out.push(m); } });
  return out;
}
// One correction in words, for the list and what's copied: where it is,
// and what's to be done.
function proofSay(m, pg) {
  const p = m.proof, q = s => '\u201c' + s + '\u201d', words = String(m.text || '').trim();
  const where = 'p. ' + pg + (p.line ? ', l. ' + p.line : '');
  let what;
  if (p.kind === 'insert') {
    const ins = p.text === ' ' ? 'a space' : p.text === PROOF_PARA ? 'a new paragraph' : q(p.text);
    what = (p.text === PROOF_PARA ? 'start ' : 'insert ') + ins + (p.before ? ' after ' + q(p.before) : p.after ? ' before ' + q(p.after) : '');
    if (p.text === PROOF_PARA) what = 'start a new paragraph' + (p.after ? ' at ' + q(p.after) : p.before ? ' after ' + q(p.before) : '');
  } else if (p.kind === 'style') what = (words ? q(words) + ': ' : '') + p.text.toLowerCase();
  else what = p.text ? (words ? q(words) + ' \u2192 ' : 'replace with ') + q(p.text) : 'delete ' + (words ? q(words) : 'the words struck');
  return { where, what };
}
function proofListText(list, pg) {
  const e = V.entry, name = e ? (e.a ? String(e.a).split(/ and /)[0].split(',')[0].trim() + ', ' : '') + (e.ti || e.t || '') : (V.file && V.file.name) || 'the PDF';
  const head = 'Corrections to ' + String(name).replace(/[{}]/g, '').slice(0, 120) + ' (' + list.length + ')';
  return head + '\n' + list.map(m => { const s = proofSay(m, pg(m.page)); return m.proof.n + '. ' + s.where + ': ' + s.what; }).join('\n');
}
// The report's Minor corrections (a draft in Reviews): a heading, if
// there isn't one, and a point for each.
async function proofToReport(list, pg) {
  const x = V.entry && V.entry.review && RV.items[V.entry.review.id];
  if (!x || !list.length) return;
  rvShowSide('report');
  for (let i = 0; i < 40 && RP.id !== x.id; i++) await new Promise(r => setTimeout(r, 50));
  const ed = RP.id === x.id && RP.eds && RP.eds.body;
  if (!ed) return;
  const head = [...ed.querySelectorAll('h1,h2,h3,h4')].find(h => /minor corrections/i.test(h.textContent));
  const md = (head ? '' : '### Minor corrections\n\n') + list.map(m => { const s = proofSay(m, pg(m.page)); return '- ' + s.where + ': ' + s.what; }).join('\n');
  const tmp = document.createElement('div');
  tmp.innerHTML = mdToHtml(md);
  if (head) {
    let at = head.nextElementSibling;
    if (at && /^(UL|OL)$/.test(at.nodeName)) { const l = tmp.querySelector('ul, ol'); if (l) at.append(...l.children); }
    else head.after(...tmp.childNodes);
  } else {
    const last = ed.lastElementChild;
    if (last && last.nodeName === 'P' && !last.textContent.trim()) last.remove();
    ed.append(...tmp.childNodes);
  }
  rpFlush();
  toast('Added ' + list.length + ' correction' + (list.length === 1 ? '' : 's') + ' to the report', 2500);
}
// (Its words in a mark's note, where marks are listed together: in
// Annotations' All, the summary, notes.)
function proofNote(p) {
  if (p.kind === 'insert') return p.text === PROOF_PARA ? 'New paragraph' : 'Insert \u201c' + proofShown('insert', p.text) + '\u201d';
  if (p.kind === 'style') return p.text;
  return p.text ? '\u2192 \u201c' + p.text + '\u201d' : 'Delete';
}
// Annotations' Corrections: numbered as on the page, each with its page and
// line; Copy list, and To report for a draft in Reviews.
function proofSideHtml(list, pg, report) {
  const what = m => {
    const p = m.proof, w = String(m.text || '').trim(), sw = w.length > 140 ? w.slice(0, 140) + '\u2026' : w;
    if (p.kind === 'insert') {
      const ins = p.text === ' ' ? '<i class="pf-say">a space</i>' : p.text === PROOF_PARA ? '<i class="pf-say">new paragraph</i>' : `<ins>${esc(p.text)}</ins>`;
      return (p.text === PROOF_PARA ? '' : '<i class="pf-say">Insert</i> ') + ins + (p.before ? ` <i class="pf-say">after</i> \u201c${esc(p.before)}\u201d` : p.after ? ` <i class="pf-say">before</i> \u201c${esc(p.after)}\u201d` : '');
    }
    if (p.kind === 'style') return `<u>${esc(sw)}</u> <i class="pf-say">${esc(p.text.toLowerCase())}</i>`;
    return p.text ? `<s>${esc(sw)}</s> \u2192 <ins>${esc(p.text)}</ins>` : `<i class="pf-say">Delete</i> <s>${esc(sw)}</s>`;
  };
  return `<div class="v-marks-acts" role="group" aria-label="The corrections"><button type="button" data-proof-copy aria-label="Copy list" title="Copy the corrections as a numbered list, with pages and lines">${ICON.copy}<span>Copy list</span></button>` +
    (report ? `<button type="button" data-proof-report aria-label="To report" title="Add them to your report, under Minor corrections">${RP_CMT_ICON}<span>To report</span></button>` : '') + `</div>` +
    `<div class="v-marks pf-list">` + list.map(m => `<div class="v-mark-wrap"><button type="button" class="v-mark pf-row" data-page="${m.page}"${m.y != null ? ` data-y="${m.y}"` : ''}>` +
      `<span class="pf-n">${m.proof.n}</span><span class="v-mark-body"><span class="v-mark-kind">p. ${esc(pg(m.page))}${m.proof.line ? ', line ' + m.proof.line : ''}</span>` +
      `<span class="pf-what">${what(m)}</span></span></button></div>`).join('') + `</div>`;
}
$('#vSideBody').addEventListener('click', ev => {
  const b = ev.target.closest('[data-proof-copy], [data-proof-report]');
  if (!b || !SIDE.proof) return;
  const list = SIDE.proof, pg = n => (SIDE.pp && SIDE.pp.get(n)) || String(n);
  if (b.matches('[data-proof-copy]')) copy(proofListText(list, pg), 'Copied ' + list.length + ' correction' + (list.length === 1 ? '' : 's'));
  else proofToReport(list, pg);
});
