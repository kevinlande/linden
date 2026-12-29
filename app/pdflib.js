// Linden: pdf-lib: loading it, clean copies without marks, and rebuilding a damaged PDF.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/pdflib.js'] = '2026-12-29.04';
// Clean copies: the same PDF with markup annotations (highlights, pen
// marks, notes, shapes) removed, using pdf-lib. Links and form fields stay.
// Marks that an app has flattened into the page itself can't be removed.
const PDFLIB = './vendor/pdf-lib/1.17.1/pdf-lib.min.js';
const MARKUP = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Ink', 'Text', 'FreeText', 'Popup',
  'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Stamp', 'Caret', 'FileAttachment', 'Sound', 'Redact']);
let pdfLibReady = null;
function loadPdfLib() {
  if (!pdfLibReady) {
    pdfLibReady = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = PDFLIB;
      s.onload = () => resolve(window.PDFLib);
      s.onerror = () => reject(new Error('A PDF tool Linden needs (pdf-lib) couldn\u2019t load. Check your connection.'));
      document.head.appendChild(s);
    });
    pdfLibReady.catch(() => { pdfLibReady = null; });
  }
  return pdfLibReady;
}

async function cleanPdf(bytes) {
  const { PDFDocument, PDFName, PDFArray, PDFDict, PDFRef } = await loadPdfLib();
  const open = data => PDFDocument.load(data, { updateMetadata: false, throwOnInvalidObject: false });
  let doc;
  try {
    doc = await open(bytes);
  } catch (err) {
    if (/encrypt/i.test(String(err && err.message))) {
      throw new Error('This PDF is password-protected, so Linden can\u2019t make a clean copy of it.');
    }
    // A damaged file: rebuild it from its objects and try again.
    try {
      doc = await open(rebuildPdf(bytes));
    } catch (err2) {
      throw new Error('Linden couldn\u2019t read this PDF to make a clean copy. Its file structure may be damaged.');
    }
  }
  const ctx = doc.context;
  const drop = ref => { if (ref instanceof PDFRef) ctx.delete(ref); };
  let removed = 0;
  for (const page of doc.getPages()) {
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) continue;
    const keep = [];
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      const dict = annots.lookup(i);
      const subtype = dict instanceof PDFDict ? dict.get(PDFName.of('Subtype')) : null;
      if (!subtype || !MARKUP.has(subtype.toString().replace(/^[/]/, ''))) { keep.push(ref); continue; }
      removed++;
      // Take the annotation's drawing and text out of the file too.
      const ap = dict.lookup(PDFName.of('AP'));
      if (ap instanceof PDFDict) {
        for (const key of ['N', 'R', 'D']) {
          const v = ap.get(PDFName.of(key));
          if (v instanceof PDFRef) drop(v);
          else if (v instanceof PDFDict) v.entries().forEach(([, s]) => drop(s));
        }
      }
      drop(ref);
    }
    if (keep.length) page.node.set(PDFName.of('Annots'), ctx.obj(keep));
    else page.node.delete(PDFName.of('Annots'));
  }
  return { bytes: await doc.save(), removed };
}
// Some of a PDF's pages (from and to: the PDF's own numbers, from 1), as a
// PDF of their own: the pages with their marks, links to web pages, and
// nothing else of the rest. Links within the PDF go (their pages may be
// gone), and so do the ties pdf-lib would follow back to the whole file (an
// annotation's page, a form field's other parts, article threads): copied,
// they'd bring every page along.
async function pagesPdf(bytes, from, to) {
  const { PDFDocument, PDFName, PDFArray, PDFDict } = await loadPdfLib();
  const open = data => PDFDocument.load(data, { updateMetadata: false, throwOnInvalidObject: false });
  let src;
  try {
    src = await open(bytes);
  } catch (err) {
    if (/encrypt/i.test(String(err && err.message))) throw new Error('This PDF is password-protected, so Linden can\u2019t take pages out of it.');
    try { src = await open(rebuildPdf(bytes)); } catch (err2) { throw new Error('Linden couldn\u2019t read this PDF to take pages out of it. Its file structure may be damaged.'); }
  }
  const N = src.getPageCount();
  from = Math.max(1, Math.min(N, from)); to = Math.max(from, Math.min(N, to));
  const n = k => PDFName.of(k), idx = [];
  for (let i = from - 1; i < to; i++) idx.push(i);
  for (const i of idx) {
    const node = src.getPage(i).node;
    node.delete(n('B'));
    const annots = node.lookup(n('Annots'));
    if (!(annots instanceof PDFArray)) { node.delete(n('Annots')); continue; }
    const keep = [];
    for (let j = 0; j < annots.size(); j++) {
      const dict = annots.lookup(j);
      if (!(dict instanceof PDFDict)) continue;
      const type = String(dict.get(n('Subtype')) || '');
      const act = dict.lookup(n('A'));
      const goTo = act instanceof PDFDict && !/URI/.test(String(act.get(n('S')) || ''));
      if (type === '/Widget' || (type === '/Link' && (dict.has(n('Dest')) || goTo))) continue;
      ['P', 'StructParent'].forEach(k => dict.delete(n(k)));
      keep.push(annots.get(j));
    }
    if (keep.length) node.set(n('Annots'), src.context.obj(keep)); else node.delete(n('Annots'));
  }
  const out = await PDFDocument.create({ updateMetadata: false });
  (await out.copyPages(src, idx)).forEach(p => out.addPage(p));
  const title = src.getTitle && src.getTitle();
  if (title) out.setTitle(title);
  return await out.save();
}
// Pages put before a PDF (a report before the draft it's about): the
// PDF's pages whole, with their marks; its title kept, or the one given.
async function frontPagesPdf(front, bytes, title) {
  const { PDFDocument } = await loadPdfLib();
  const open = data => PDFDocument.load(data, { updateMetadata: false, throwOnInvalidObject: false });
  let src;
  try {
    src = await open(bytes);
  } catch (err) {
    if (/encrypt/i.test(String(err && err.message))) throw new Error('This PDF is password-protected, so Linden can\u2019t add pages to it.');
    try { src = await open(rebuildPdf(bytes)); } catch (err2) { throw new Error('Linden couldn\u2019t read this PDF. Its file structure may be damaged.'); }
  }
  const out = await open(front);
  (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
  const t = title || (src.getTitle && src.getTitle());
  if (t) out.setTitle(t);
  return await out.save();
}
// A PDF with pages put before it (a report) and after it (comments, notes):
// the PDF itself kept as it is (its outline, links and marks), the others'
// pages added around it.
async function aroundPdf(front, bytes, back) {
  const { PDFDocument } = await loadPdfLib();
  const open = data => PDFDocument.load(data, { updateMetadata: false, throwOnInvalidObject: false });
  const out = await pdfLibOpen(bytes);
  if (back) { const b = await open(back); (await out.copyPages(b, b.getPageIndices())).forEach(pg => out.addPage(pg)); }
  if (front) { const f = await open(front); (await out.copyPages(f, f.getPageIndices())).forEach((pg, i) => out.insertPage(i, pg)); }
  return await out.save();
}
// A fresh copy of a PDF whose structure is damaged, rebuilt from its
// objects. Some apps (PDF Expert, for one) can leave a save half-written:
// an index ("xref" table) or trailer cut off mid-line, with the next object
// starting right after. Viewers cope; pdf-lib doesn't. This keeps the
// newest complete copy of each object, skips truncated ones, and writes a
// new index and trailer.
function rebuildPdf(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  let maxSize = 0;
  for (const m of text.matchAll(/[/]Size\s+(\d+)/g)) maxSize = Math.max(maxSize, +m[1]);
  if (!maxSize) maxSize = 1e7;
  const HEAD = /(\d+)[ \t\r\n]+(\d+)[ \t\r\n]+obj\b/g;
  const objs = new Map();
  let m;
  while ((m = HEAD.exec(text))) {
    // A damaged save can run digits together ("...dd591250 0 obj"): take
    // the longest ending of the digit run that's a plausible object number.
    let digits = m[1];
    const before = m.index > 0 ? text[m.index - 1] : ' ';
    if (!/[\s>\]]/.test(before) || +digits > maxSize) {
      let k = 0;
      while (k < digits.length - 1 && +digits.slice(k) > maxSize) k++;
      digits = digits.slice(k);
    }
    const num = +digits, gen = +m[2], bodyStart = HEAD.lastIndex;
    const endobj = text.indexOf('endobj', bodyStart);
    if (endobj < 0) break;
    const streamAt = text.indexOf('stream', bodyStart);
    let end = endobj;
    if (streamAt >= 0 && streamAt < endobj) {
      // Truncated if another object starts inside the dictionary part.
      HEAD.lastIndex = bodyStart;
      const inner = HEAD.exec(text);
      if (inner && inner.index < streamAt) { HEAD.lastIndex = inner.index; continue; }
      const len = /[/]Length\s+(\d+)(?!\s+\d+\s+R)/.exec(text.slice(bodyStart, streamAt));
      let dataStart = streamAt + 6;
      if (text[dataStart] === '\r') dataStart++;
      if (text[dataStart] === '\n') dataStart++;
      let endstream = len ? text.indexOf('endstream', dataStart + +len[1]) : -1;
      if (endstream < 0 || endstream > dataStart + +(len ? len[1] : 0) + 64) endstream = text.indexOf('endstream', dataStart);
      if (endstream < 0) break;
      end = text.indexOf('endobj', endstream);
      if (end < 0) break;
    } else {
      HEAD.lastIndex = bodyStart;
      const inner = HEAD.exec(text);
      if (inner && inner.index < endobj) { HEAD.lastIndex = inner.index; continue; }
    }
    end += 6;
    const dict = text.slice(bodyStart, Math.min(end, bodyStart + 400));
    if (!/[/]Type\s*[/]XRef\b/.test(dict)) objs.set(num, { gen, bodyStart, end });
    HEAD.lastIndex = end;
  }
  const lastRef = re => { let r = null; for (const x of text.matchAll(re)) if (objs.has(+x[1])) r = x[1] + ' ' + x[2] + ' R'; return r; };
  let root = lastRef(/[/]Root\s+(\d+)\s+(\d+)\s+R/g);
  if (!root) {
    for (const [num, o] of objs) {
      if (/[/]Type\s*[/]Catalog\b/.test(text.slice(o.bodyStart, Math.min(o.end, o.bodyStart + 400)))) root = num + ' ' + o.gen + ' R';
    }
  }
  if (!root) throw new Error('No document catalog');
  const info = lastRef(/[/]Info\s+(\d+)\s+(\d+)\s+R/g);
  const enc = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const chunks = [enc('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n')];
  let pos = chunks[0].length;
  const where = new Map();
  const nums = [...objs.keys()].sort((a, b) => a - b);
  for (const num of nums) {
    const o = objs.get(num);
    where.set(num, [pos, o.gen]);
    const head = enc(num + ' ' + o.gen + ' obj'), body = bytes.subarray(o.bodyStart, o.end), nl = enc('\n');
    chunks.push(head, body, nl);
    pos += head.length + body.length + nl.length;
  }
  const size = (nums.length ? nums[nums.length - 1] : 0) + 1;
  let xref = 'xref\n0 ' + size + '\n0000000000 65535 f \n';
  for (let n = 1; n < size; n++) {
    const w = where.get(n);
    xref += w ? String(w[0]).padStart(10, '0') + ' ' + String(w[1]).padStart(5, '0') + ' n \n' : '0000000000 65535 f \n';
  }
  xref += 'trailer\n<< /Size ' + size + ' /Root ' + root + (info ? ' /Info ' + info : '') + ' >>\nstartxref\n' + pos + '\n%%EOF\n';
  chunks.push(enc(xref));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
