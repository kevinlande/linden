// Linden: adding and editing, BibTeX pasted in, selecting several, updates, cite keys, versions, export, the keyboard.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/editing.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ add and edit */
const TYPE_FIELDS = {
  article: ['journal', 'volume', 'number', 'pages'],
  incollection: ['booktitle', 'editor', 'pages', 'publisher'],
  inbook: ['booktitle', 'editor', 'pages', 'publisher'],
  inproceedings: ['booktitle', 'editor', 'pages', 'publisher'],
  conference: ['booktitle', 'editor', 'pages', 'publisher'],
  book: ['editor', 'edition', 'publisher'],
  proceedings: ['editor', 'publisher'],
  phdthesis: ['school'],
  mastersthesis: ['school'],
  techreport: ['number', 'institution'],
  unpublished: ['note'],
  online: ['organization', 'month', 'urldate'],
  misc: ['howpublished', 'publisher', 'note'],
};
const FIELD_LABELS = { title: 'Title', author: 'Authors', editor: 'Editors', year: 'Year', journal: 'Journal',
  booktitle: 'Book title', volume: 'Volume', number: 'Number', pages: 'Pages', publisher: 'Publisher',
  edition: 'Edition', school: 'School', institution: 'Institution', howpublished: 'Published as', note: 'Note',
  doi: 'DOI', url: 'URL', issn: 'ISSN', isbn: 'ISBN', abstract: 'Abstract', annote: 'Notes', month: 'Month', address: 'Place',
  origdate: 'Original year', organization: 'Organization', urldate: 'Accessed' };
// (A field's name for one type: a web page's organization is its site.)
const TYPE_LABELS = { online: { organization: 'Site name' } };
const typeFieldLabel = (n, type) => (TYPE_LABELS[type] && TYPE_LABELS[type][n]) || FIELD_LABELS[n] || n;
const SHORT_FIELDS = new Set(['year', 'origdate', 'month', 'volume', 'number', 'pages', 'edition', 'urldate']);
// A republished work (a book in a new printing, a translation, a chapter
// reprinted in a collection): the year it first came out, beside the year
// of the one in hand (biblatex's origdate; APA prints both).
const ORIG_TYPES = new Set(['book', 'incollection', 'inbook']);
const AREA_FIELDS = new Set(['abstract', 'annote', 'note']);
const TYPE_CHOICES = [['article', 'Journal article'], ['incollection', 'Book chapter'], ['book', 'Book'],
  ['inproceedings', 'Conference paper'], ['phdthesis', 'PhD thesis'], ['techreport', 'Report'],
  ['unpublished', 'Unpublished'], ['online', 'Website'], ['misc', 'Other']];
// The type menu: these, and the type it has if it's another.
const typeOptions = cur => TYPE_CHOICES.concat(cur && !TYPE_CHOICES.some(([v]) => v === cur) ? [[cur, TYPE_NAMES[cur] || cur]] : [])
  .map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
let sheet = null;
let lastBibStamp = 0;

const rawOf = (e, n) => ((e.r && e.r[n] != null ? e.r[n] : e.f[n]) || '');
const shownValue = v => v.replace(/\\([&%$#_{}])/g, '$1').replace(/---/g, '\u2014').replace(/--/g, '\u2013').replace(/[{}]/g, '');
const pad2 = n => String(n).padStart(2, '0');
function bibdeskTime(d = new Date()) {
  const off = -d.getTimezoneOffset(), a = Math.abs(off);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} ${off >= 0 ? '+' : '-'}${pad2(Math.floor(a / 60))}${pad2(a % 60)}`;
}
const fileTime = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
function parseNamesLite(s) {
  return s.split(/\s+and\s+/i).map(n => n.replace(/[{}]/g, '').trim()).filter(Boolean).map(n => {
    if (n.indexOf(',') >= 0) { const bits = n.split(','); return [bits[0].trim(), bits[bits.length - 1].trim()]; }
    const w = n.split(/\s+/), last = w.pop();
    return [last, w.join(' ')];
  });
}
// A list of full names as written in prose ("Daniel M. Bear, Chaofei Fan,
// and Jiajun Wu", or with "&" or ";"), as BibTeX has them: "Bear, Daniel
// M. and Fan, Chaofei and Wu, Jiajun". Null if it isn't one: BibTeX's own
// "Last, First and Last, First", one "Last, First", or just two names
// with a comma between (as a two-word surname: "Le Bear, Daniel Michael").
const NAME_PARTICLE = /^(van|von|de|der|den|del|della|di|da|du|la|le|dos|das|ten|ter|bin|ibn|al)$/;
const NAME_SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv)$/i;
function namesFromList(s) {
  const t = String(s || '').trim();
  if (!t || /[{}\\]/.test(t) || !/[,;&]/.test(t)) return null;
  const parts = t.split(/\s*(?:;|,?\s*&\s*|,\s*and\s+|,|\s+and\s+)\s*/i).map(p => p.trim()).filter(Boolean);
  const words = p => p.split(/\s+/).filter(w => !NAME_SUFFIX.test(w));
  if (parts.some(p => words(p).length < 2)) return null;
  if (parts.length < 3 && !/[;&]/.test(t)) return null;
  return parts.map(p => {
    const w = p.split(/\s+/), suffix = NAME_SUFFIX.test(w[w.length - 1]) ? w.pop() : '';
    // (A surname with "van", "de"... starts there.)
    let at = w.findIndex((x, i) => i > 0 && i < w.length - 1 && NAME_PARTICLE.test(x));
    if (at < 0) at = w.length - 1;
    return w.slice(at).join(' ') + (suffix ? ', ' + suffix : '') + ', ' + w.slice(0, at).join(' ');
  }).join(' and ');
}
// (In Add and Edit: the authors or editors box, so written.)
function namesTidy(el, say) {
  const to = namesFromList(el.value);
  if (!to) return false;
  el.value = to;
  if (say) sheetMsg('Read the ' + (FIELD_LABELS[el.dataset.field] || el.dataset.field).toLowerCase() + ' as ' + to.split(' and ').length + ' names, and wrote them as BibTeX does (Last, First and Last, First). Check them.');
  return true;
}
$('#sheetBody').addEventListener('change', ev => {
  if (sheet && /^(add|edit)$/.test(sheet.mode) && ev.target.matches('[data-field="author"], [data-field="editor"]')) namesTidy(ev.target, true);
});
// (Every brace counts, as for BibTeX, a backslash before it or not.)
function balanced(v) {
  let depth = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '{') depth++;
    else if (v[i] === '}' && --depth < 0) return false;
  }
  return depth === 0;
}
// (makeCiteKey, a new publication's cite key: titlesearch.js, shared with
// Linden for Word.)

function formFieldNames(type, present) {
  const list = ['title', 'author', 'year'].concat(ORIG_TYPES.has(type) || present('origdate') ? ['origdate'] : [], TYPE_FIELDS[type] || TYPE_FIELDS.misc, ['doi', 'url']);
  Object.keys(FIELD_LABELS).forEach(n => { if (list.indexOf(n) < 0 && present(n) && !AREA_FIELDS.has(n)) list.push(n); });
  return list.concat(['abstract', 'annote'].filter(n => list.indexOf(n) < 0));
}
function fieldInput(n, value, lead, type) {
  const id = 'fld-' + n;
  const hint = n === 'author' || n === 'editor' ? ' placeholder="Last, First and Last, First"'
    : n === 'origdate' ? ' placeholder="Year of original publication" title="Year of original publication (if this is a reprint, new printing or translation)" inputmode="numeric"'
    : n === 'urldate' ? ' placeholder="YYYY-MM-DD" title="The day you looked at it"' : '';
  const input = AREA_FIELDS.has(n) || n === 'title'
    ? `<textarea id="${id}" data-field="${n}" rows="${n === 'abstract' ? 4 : 2}"${n === 'abstract' ? ' placeholder=" "' : ''}>${esc(value)}</textarea>`
    : `<input id="${id}" data-field="${n}" type="text" value="${esc(value)}" autocomplete="off"${hint}${n === 'doi' || n === 'url' ? ' autocapitalize="off" spellcheck="false"' : ''}>`;
  // (An empty abstract: Find, beside its name; see abstract.js.)
  if (n === 'abstract') return `<div class="fld abs-fld"><div class="abs-lab"><label for="${id}">${esc(typeFieldLabel(n, type))}</label><button type="button" class="btn" data-abs-fill title="Look for it in the PDF and online">Find</button></div>${input}</div>`;
  return `<div class="fld${SHORT_FIELDS.has(n) ? ' short' + (lead ? ' lead' : '') : ''}"><label for="${id}">${esc(typeFieldLabel(n, type))}</label>${input}</div>`;
}
// The fields, in order; a short field that starts a row (its name lines
// up with the names of the long fields) is the lead.
const fieldsHtml = (names, get, type) => names.map((n, i) => fieldInput(n, get(n), !i || !SHORT_FIELDS.has(names[i - 1]), type)).join('');
const kwChip = k => `<span class="kw-chip" data-kw="${esc(k)}">${esc(k)}<button type="button" aria-label="Remove ${esc(k)}">\u00d7</button></span>`;
function keywordEditor(list) {
  return `<div class="fld"><label for="kwInput">Keywords</label><div class="kw-edit" id="kwEdit">${list.map(kwChip).join('')}` +
    `<input id="kwInput" placeholder="Add a keyword" autocomplete="off" autocapitalize="off" spellcheck="false"></div>` +
    // (Suggested ones: see keywords.js.)
    `<div class="kw-sugs" id="kwSugs" hidden></div></div>`;
}
/* Groups, chosen as keywords are: a chip for each it's in, and a box that
   suggests your groups as you type, or makes a new one (made when the
   sheet is saved, not before). For the library's Add and Edit, and for
   Reviews' Add. names: the groups there are; quiet: ones not suggested. */
const GRP_BOXES = new WeakMap();
const grpChip = (name, isNew) => `<span class="kw-chip grp-pick${isNew ? ' new' : ''}" data-grp="${esc(name)}"${isNew ? ' title="A new group, made when you save"' : ''}>${esc(name)}${isNew ? '<i>new</i>' : ''}<button type="button" aria-label="Take it out of ${esc(name)}">\u00d7</button></span>`;
// (Several publications changed at once, only some of them in it: how many,
// and a tap on its name puts the rest in; see openBulk.)
const grpPart = (name, c, n) => `<span class="kw-chip grp-pick part" data-grp="${esc(name)}"><button type="button" class="grp-all" title="In ${c} of the ${n}: put them all in" aria-label="${esc(name)}, in ${c} of the ${n}: put them all in">${esc(name)}<span class="bulk-n">${c}/${n}</span></button><button type="button" aria-label="Take them out of ${esc(name)}">\u00d7</button></span>`;
// (ids: the box's and its input's, as attributes.)
const groupEditor = (boxId, inputId) => `<div class="kw-edit grp-edit" ${boxId}><input ${inputId} maxlength="120" placeholder="Add to a group, or name a new one" aria-label="Groups" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`;
const grpHave = box => [...box.querySelectorAll('.grp-pick:not(.part)')].map(c => c.dataset.grp);
function grpAdd(box, v) {
  v = String(v || '').trim();
  const input = box.querySelector('input'), names = GRP_BOXES.get(box).names(), low = v.toLowerCase();
  // (An existing one however its capitals are typed.)
  const name = names.includes(v) ? v : names.find(n => n.toLowerCase() === low) || v;
  const part = [...box.querySelectorAll('.grp-pick.part')].find(c => c.dataset.grp === name);
  if (part) part.outerHTML = grpChip(name, false);
  else if (name && !grpHave(box).some(n => n === name || (!names.includes(n) && n.toLowerCase() === low))) input.insertAdjacentHTML('beforebegin', grpChip(name, !names.includes(name)));
  input.value = '';
  kwSuggHide(input);
}
function grpSet(box, list) {
  box.querySelectorAll('.grp-pick').forEach(c => c.remove());
  list.forEach(n => grpAdd(box, n));
}
// The groups chosen (one typed but not entered, too).
function grpList(box) {
  if (box.querySelector('input').value.trim()) grpAdd(box, box.querySelector('input').value);
  return grpHave(box);
}
function grpSuggest(box) {
  const input = box.querySelector('input'), o = GRP_BOXES.get(box), typed = input.value.trim(), q = typed.toLowerCase(), have = grpHave(box);
  let list = box.querySelector('.kw-sugg');
  if (!list) { list = document.createElement('div'); list.className = 'kw-sugg'; list.setAttribute('role', 'listbox'); box.appendChild(list); }
  const all = o.names(), hits = all.filter(n => !have.includes(n) && !o.quiet().includes(n) && n.toLowerCase().includes(q));
  if (q) hits.sort((a, b) => a.toLowerCase().indexOf(q) > 0 ? (b.toLowerCase().indexOf(q) > 0 ? 0 : 1) : b.toLowerCase().indexOf(q) > 0 ? -1 : 0);
  const fresh = typed && !all.concat(have).some(n => n.toLowerCase() === q);
  list.innerHTML = hits.map(n => `<button type="button" role="option" data-grp-add="${esc(n)}">${esc(n)}</button>`).join('') +
    (fresh ? `<button type="button" role="option" class="grp-new" data-grp-add="${esc(typed)}">${ICON.plus}<span>New group \u201c${esc(typed)}\u201d</span></button>` : '');
  list.hidden = !list.children.length;
}
function grpWire(box, list, names, quiet) {
  GRP_BOXES.set(box, { names, quiet: quiet || (() => []) });
  const input = box.querySelector('input');
  grpSet(box, list);
  input.addEventListener('focus', () => grpSuggest(box));
  input.addEventListener('input', () => grpSuggest(box));
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) kwSuggHide(input); }, 250));
  input.addEventListener('keydown', ev => {
    if (kwSuggKey(ev)) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const on = box.querySelector('.kw-sugg:not([hidden]) .on');
      grpAdd(box, on ? on.dataset.grpAdd : input.value);
      grpSuggest(box);
    } else if (ev.key === 'Backspace' && !input.value) {
      const chips = box.querySelectorAll('.grp-pick:not(.part)');
      if (chips.length) { chips[chips.length - 1].remove(); grpSuggest(box); }
    }
  });
  // (Pressed, the input keeps the focus, and the keyboard stays up.)
  box.addEventListener('mousedown', ev => { if (ev.target.closest('[data-grp-add]')) ev.preventDefault(); });
  box.addEventListener('click', ev => {
    const p = ev.target.closest('[data-grp-add]'), x = ev.target.closest('.grp-pick button');
    if (x && x.classList.contains('grp-all')) { grpAdd(box, x.parentElement.dataset.grp); return; }
    // (The list stays, to choose several; a click elsewhere or Esc closes it.)
    if (p) { grpAdd(box, p.dataset.grpAdd); input.focus(); grpSuggest(box); } else if (x) x.parentElement.remove(); else if (ev.target === box) input.focus();
  });
}
// The library's: its static groups. (In Add, not the reading list, which
// has its own tick there.)
const groupField = () => `<div class="fld"><label for="grpInput">Groups</label>${groupEditor('id="grpEdit"', 'id="grpInput"')}</div>`;
const libGroupNames = () => GROUPS.map(g => g.name);
// (A new group's name that would unbalance the .bib's braces: said, not saved.)
const badGroupName = list => list.find(n => !libGroupNames().includes(n) && !balanced(n));
const BAD_GROUP = n => 'The group name \u201c' + n + '\u201d has unbalanced braces { }. Take it out and name it again.';
/* Keyword suggestions, under a box for adding keywords: the library's
   keywords that contain what's typed, those that start with it first.
   (Safari's own list, for an <input list=...>, came up blank.) */
const kwWrap = el => el.closest('.kw-edit, .kw-add-wrap');
function kwSuggest(input, have) {
  const wrap = kwWrap(input);
  let box = wrap.querySelector('.kw-sugg');
  if (!box) { box = document.createElement('div'); box.className = 'kw-sugg'; box.setAttribute('role', 'listbox'); wrap.appendChild(box); }
  const q = input.value.replace(/[;,]+$/, '').trim().toLowerCase(), hits = [];
  if (q) for (const k of KEYWORDS.keys()) {
    const i = k.toLowerCase().indexOf(q);
    if (i >= 0 && have.indexOf(k) < 0) hits.push([i ? 1 : 0, k]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  box.innerHTML = hits.slice(0, 8).map(x => `<button type="button" role="option" data-kw-pick="${esc(x[1])}">${esc(x[1])}</button>`).join('');
  box.hidden = !hits.length;
}
function kwSuggHide(input) { const w = kwWrap(input), b = w && w.querySelector('.kw-sugg'); if (b) b.hidden = true; }
// Up and down move through the suggestions, Escape puts them away: true
// if the key was for them.
function kwSuggKey(ev) {
  const w = kwWrap(ev.target), box = w && w.querySelector('.kw-sugg');
  if (!box || box.hidden) return false;
  const opts = [...box.children], i = opts.findIndex(o => o.classList.contains('on'));
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    const n = ev.key === 'ArrowDown' ? Math.min(opts.length - 1, i + 1) : Math.max(-1, i - 1);
    opts.forEach((o, j) => o.classList.toggle('on', j === n));
    if (n >= 0) opts[n].scrollIntoView({ block: 'nearest' });
    return true;
  }
  if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); box.hidden = true; return true; }
  return false;
}
// The suggestion picked with the arrow keys, if any.
const kwSuggOn = input => { const w = kwWrap(input), o = w && w.querySelector('.kw-sugg:not([hidden]) .on'); return o ? o.dataset.kwPick : ''; };
// (Pressed, the input keeps the focus, and the keyboard stays up.)
document.addEventListener('mousedown', ev => { if (ev.target.closest('[data-kw-pick]')) ev.preventDefault(); });
document.addEventListener('click', ev => {
  const p = ev.target.closest('[data-kw-pick]');
  if (!p) return;
  const input = kwWrap(p).querySelector('input');
  if (input.id === 'kwInput') { addKeyword(p.dataset.kwPick); input.focus(); return; }
  const e = BYKEY.get(state.selKey);
  if (e) addDetailKeyword(e, p.dataset.kwPick, input);
});
// Adding a keyword from the details: the + Keyword chip opens a box.
function openKwAdd(btn) {
  const wrap = btn.parentElement;
  btn.hidden = true;
  wrap.insertAdjacentHTML('beforeend', `<input class="kw-add-input" type="text" placeholder="Add a keyword" aria-label="Add a keyword" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">`);
  wrap.querySelector('.kw-add-input').focus();
}
function closeKwAdd(input) {
  const wrap = kwWrap(input);
  if (!wrap) return;
  const b = wrap.querySelector('.kw-sugg');
  if (b) b.remove();
  input.remove();
  wrap.querySelector('[data-kw-add]').hidden = false;
}
function addDetailKeyword(e, v, input) {
  v = v.replace(/[;,]+$/, '').trim();
  const raw = rawOf(e, 'keywords'), have = splitKw(raw);
  if (!v || have.indexOf(v) >= 0) { closeKwAdd(input); return; }
  input.disabled = true;
  kwSuggHide(input);
  have.push(v);
  quickSet(e, { keywords: have.join(/,/.test(raw) && !/;/.test(raw) ? ', ' : '; ') }, 'Added the keyword \u201c' + v + '\u201d');
}
const starButtons = r => [1, 2, 3, 4, 5].map(i => `<button type="button" data-star="${i}" aria-label="${i} star${i > 1 ? 's' : ''}">${i <= r ? '\u2605' : '\u2606'}</button>`).join('');

// Every sheet's title and buttons in a bar at its top (Cancel as an x at
// the left, the title, then Save or Done), as on an iPad or a Mac: in view
// without scrolling, and above the keyboard. Edit, Add and the others
// that draw their own (sheetHead) keep theirs; for the rest, the sheet's
// own Cancel and Save are moved into one, with its first heading.
function sheetButtonsHome() {
  const bar = $('#sheetForm > .setup-actions');
  [$('#sheetCancel'), $('#sheetSave')].forEach(b => { if (b.parentElement !== bar) bar.append(b); });
}
function sheetTitleBar() {
  const body = $('#sheetBody');
  if (body.querySelector(':scope > .sheet-head')) return;
  const head = document.createElement('div');
  head.className = 'sheet-head sheet-head-auto';
  const h = body.querySelector(':scope > h2') || body.querySelector(':scope > :first-child > h2') || document.createElement('h2');
  head.append($('#sheetCancel'), h, $('#sheetSave'));
  body.prepend(head);
  $('#sheet').classList.add('head-mode');
}
function sheetBodyHTML(html) {
  sheetButtonsHome();
  $('#sheetBody').innerHTML = html;
  sheetTitleBar();
}
function showSheet(html, saveLabel) {
  // (Never busy to start with, whatever the last one was left as.)
  sheetBusy(false);
  // (On an iPad or computer, a panel over the library; a phone's fills the
  // screen.)
  $('#sheet').classList.remove('head-mode', 'compact', 'join-sheet', 'pr-sheet-mode', 'os-mode', 'news-mode');
  $('#sheet').classList.add('pop');
  sheetBodyHTML(html);
  $('#sheetSave').textContent = saveLabel;
  $('#sheetSave').classList.remove('danger');
  $('#sheetSave').hidden = false;
  $('#sheetCancel').hidden = false;
  $('#sheetCancel').textContent = 'Cancel';
  sheetMsg('');
  $('#sheet').hidden = false;
  $('#sheet').scrollTop = $('#sheetForm').scrollTop = 0;
  closeDrawer();
  const first = $('#sheetBody').querySelector('input[type="text"], textarea');
  if (first && !coarseMQ.matches) first.focus();
}
// Add: a work found that's already in the library, said above the form
// until another is looked up (not in a toast, gone before you reach Add).
function addHave(have) {
  const old = $('#addHave');
  if (old) old.remove();
  if (!have) return;
  const n = document.createElement('div');
  n.id = 'addHave';
  n.className = 'dup-note';
  n.innerHTML = `${ICON.dups}<span>Already in your library: \u201c${esc(have.f.title || have.k)}\u201d. You can still add it.</span>`;
  const row = $('#doiLookup') && ($('#doiLookup').closest('.doi-row') || $('#doiLookup').parentElement);
  if (row) row.after(n);
}
function sheetMsg(msg, isError) {
  const e = $('#sheetError'), s = $('#sheetStatus');
  e.hidden = !(isError && msg); e.textContent = isError ? msg : '';
  s.hidden = !(!isError && msg); s.textContent = isError ? '' : msg || '';
  // (What's happening shows on the busy button too: the line here can be
  // far down the form, and isn't scrolled to then.)
  const busy = $('#sheet').querySelectorAll('.btn.busy');
  if (msg && !isError) busy.forEach(b => { b.textContent = msg; });
  // In Add, a pop-up over the form instead (its lookups are at the top,
  // and the line is at the foot of a long form: no jump down to it),
  // with a spinner while it's still at work.
  if (sheet && sheet.mode === 'add') {
    if (msg) toast(msg, isError ? 6000 : /\u2026$/.test(msg) ? 30000 : 4000, null, !isError && /\u2026$/.test(msg));
    else if ($('#toast').classList.contains('busy')) $('#toast').classList.remove('show');
    return;
  }
  // (The form can be long, with Add at the top.)
  if (msg && (isError || !busy.length)) (isError ? e : s).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function sheetBusy(on) {
  $('#sheetSave').disabled = $('#sheetCancel').disabled = on;
  $('#sheetBody').querySelectorAll('.sheet-go, .sheet-x').forEach(b => { b.disabled = on; });
  // While saving, the Save (or Add) button says so, with a spinner, and
  // the form fades.
  $('#sheet').classList.toggle('saving', on);
  [$('#sheetSave'), ...$('#sheetBody').querySelectorAll('.sheet-go')].forEach(b => {
    if (on && !b.classList.contains('busy')) { b.dataset.label = b.textContent; b.classList.add('busy'); b.textContent = 'Saving\u2026'; }
    else if (!on && b.classList.contains('busy')) { b.classList.remove('busy'); b.textContent = b.dataset.label; }
  });
}
// (A panel opened from a manuscript's report, Add say, goes back to the
// report when it closes, saved or not.)
function closeSheet() {
  // (Matching PDFs, opened from Settings or the first setup: back to it, the choices kept.)
  if (sheet && sheet.setupBack) { $('#setup').hidden = false; if (pmBack) pmBack(); }
  if (sheet && sheet.mode === 'pdfadd') paClosed();
  const back = sheet && sheet.msBack, np = sheet && sheet.npBack, info = sheet && sheet.infoBack, rel = sheet && sheet.relBack;
  // (Add's "Scanning text..." and the like go with it.)
  if (sheet && sheet.mode === 'add' && $('#toast').classList.contains('busy')) $('#toast').classList.remove('show');
  // (Print or export: the PDF it opened, closed.)
  if (sheet && sheet.mode === 'pages') spClose();
  if (sheet && sheet.chBook) chPdfClose();
  $('#sheet').hidden = true;
  undockSheet();
  sheet = null;
  if (back) setTimeout(() => { if (!sheet) msReturn(back); }, 0);
  // (And one opened from New papers, back to New papers.)
  if (np) setTimeout(() => { if (!sheet) openNewPapers(); }, 0);
  // (Edit from the reader's Info: Info shows what was saved.)
  // (A moment later: Edit closes its panel just before the change is applied.)
  if (info) setTimeout(() => { if (SIDE.tab === 'info' && !$('#vSide').hidden) showInfo(); }, 0);
  // (Add from the reader's Related: the list again, what was added marked.)
  if (rel) setTimeout(() => { if (SIDE.tab === 'related' && !$('#vSide').hidden && !$('#viewer').hidden) showRelated(); }, 0);
}

// Edit, from the reader: the panel in the reader's sidebar, in place of
// what it shows (its tabs still there), the sidebar widened for it while
// it's open (as it was, after). Put back where it was when it closes.
const DOCK = { home: null, width: null };
function dockSheet() {
  const el = $('#sheet'), side = $('#vSide'), viewer = $('#viewer');
  if (el.classList.contains('in-side')) return;
  if (side.hidden) toggleSide(true);
  DOCK.home = el.nextSibling;
  DOCK.width = viewer.style.getPropertyValue('--side-w');
  const w = side.getBoundingClientRect().width;
  if (w < 380) viewer.style.setProperty('--side-w', Math.min(380, Math.max(w, innerWidth * 0.45)) + 'px');
  side.classList.add('editing');
  side.appendChild(el);
  el.classList.remove('pop');
  el.classList.add('in-side');
  el.scrollTop = 0;
  refit();
}
// (Another tab, or the sidebar closed, while editing: Edit is cancelled.)
document.addEventListener('click', ev => {
  if ($('#sheet').classList.contains('in-side') && ev.target.closest('#vSide [data-vtab], #vSideBtn')) closeSheet();
}, true);
function undockSheet() {
  const el = $('#sheet');
  if (!el.classList.contains('in-side')) return;
  el.classList.remove('in-side');
  $('#vSide').classList.remove('editing');
  document.body.insertBefore(el, DOCK.home && DOCK.home.parentNode === document.body ? DOCK.home : null);
  const viewer = $('#viewer');
  if (DOCK.width) viewer.style.setProperty('--side-w', DOCK.width); else viewer.style.removeProperty('--side-w');
  refit();
}

// The top row of the Add and Edit forms: Cancel, the title, and the button
// that saves (which submits the form).
const sheetHead = (title, go) => `<div class="sheet-head"><button type="button" class="tb-btn sheet-x" data-sheet-cancel aria-label="Cancel" title="Cancel"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` +
  `<h2>${title}</h2><button type="submit" class="btn primary sheet-go">${go}</button></div>`;
function openEdit(e) {
  // (Not while its last changes are still being saved.)
  if (SAVING.has(e.k)) { toast('Still saving the last changes to \u201c' + shortTitle(e.f.title || e.k) + '\u201d; a moment\u2026', 2500); return; }
  sheet = { mode: 'edit', entry: e };
  const rating = parseInt(e.f.rating, 10) || 0;
  let h = sheetHead('Edit publication', 'Save');
  h += `<div class="fld-row rate-row"><div class="rate"><span class="lbl">Rating</span><div class="stars-edit" id="starsEdit" data-rating="${rating}">${starButtons(rating)}</div></div>` +
    `<label class="check"><input type="checkbox" id="readBox"${e.f.read === '1' ? ' checked' : ''}> Read</label></div>`;
  // The cite key: changed with the rest (only straight into the .bib).
  const keyOk = !e.ib;
  h += `<div class="fld"><label for="editType">Type</label><select id="editType">${typeOptions(e.t)}</select></div>`;
  h += `<div class="fields-grid" id="editFields">${editFieldsHtml(e, e.t, null)}</div>`;
  h += keywordEditor(splitKw(rawOf(e, 'keywords')));
  if (!e.ib) h += groupField();
  // (A panel over the library, like Add; a phone's fills the screen.)
  showSheet(h, 'Save');
  $('#sheet').classList.add('head-mode', 'compact');
  if (!e.ib) grpWire($('#grpEdit'), e.groups || [], libGroupNames);
  // (Authors saved as a list in prose: offered as BibTeX has them, to save.)
  $('#sheetBody').querySelectorAll('[data-field="author"], [data-field="editor"]').forEach(el => namesTidy(el, true));
  // (From the reader: in its sidebar, beside the paper; not on a phone.)
  if (!$('#viewer').hidden && !phoneMQ.matches) dockSheet();
  kwsSheet();
  editDoiRow();
}
// Edit's fields for a type: the cite key, then those the type has, and
// any others it has a value for. (vals: what's in the form now, when the
// type is changed: kept, and a field emptied there still shown, so
// saving takes it out; one empty before and for the old type only goes.)
function editFieldsHtml(e, type, vals) {
  const keyOk = !e.ib;
  const keyFld = `<div class="fld"><label for="editKey">Cite key</label><input id="editKey" class="key-fld" type="text" value="${esc(vals && vals.__key != null ? vals.__key : e.k)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"` +
    (keyOk ? '' : ` disabled title="Move it into your library to change its cite key"`) + `></div>`;
  const get = n => vals && vals[n] != null ? vals[n] : rawOf(e, n);
  return keyFld + fieldsHtml(formFieldNames(type, n => get(n) || rawOf(e, n)), get, type);
}
// Fill in, next to the DOI: what Crossref has for the empty fields.
function editDoiRow() {
  const doi = $('#fld-doi');
  if (!doi || doi.parentElement.classList.contains('doi-row')) return;
  const row = document.createElement('div');
  row.className = 'doi-row';
  doi.replaceWith(row);
  row.append(doi);
  row.insertAdjacentHTML('beforeend', `<button type="button" class="btn" id="editDoiGo" title="Fill in the empty fields from the DOI">Fill in</button>`);
}
// The type changed in Edit: the fields for it, what's typed kept.
function editRetype() {
  const e = sheet && sheet.entry, grid = $('#editFields');
  if (!e || !grid) return;
  const vals = sheetValues();
  if ($('#editKey')) vals.__key = $('#editKey').value;
  grid.innerHTML = editFieldsHtml(e, $('#editType').value, vals);
  editDoiRow();
}
// Edit's Fill in: puts what Crossref has into the form's empty fields
// (adding any the form doesn't show), without saving; nothing already
// filled in changes.
async function lookupIntoEdit() {
  const doi = $('#fld-doi').value.trim(), btn = $('#editDoiGo');
  if (!doi) { sheetMsg('Type or paste a DOI first.', true); return; }
  btn.disabled = true;
  sheetMsg('Looking up the DOI\u2026');
  try {
    const r = await callServer('lookupDoi', doi), filled = [];
    Object.keys(r.fields).forEach(n => {
      if (n === 'doi') return;
      let v = r.fields[n];
      if (n === 'month') v = tidyMonth(v);
      let el = $('#sheetBody').querySelector(`[data-field="${n}"]`);
      if (el && el.value.trim()) return;
      if (!el) {
        const grid = $('#sheetBody .fields-grid'), before = grid.querySelector('[data-field="abstract"]');
        const tmp = document.createElement('div');
        tmp.innerHTML = fieldInput(n, '');
        grid.insertBefore(tmp.firstChild, before ? before.closest('.fld') : null);
        el = $('#sheetBody').querySelector(`[data-field="${n}"]`);
      }
      el.value = v;
      el.classList.add('just-filled');
      filled.push((FIELD_LABELS[n] || n));
    });
    const said = filled.map(l => (l === l.toUpperCase() ? l : l.toLowerCase()));
    sheetMsg(filled.length
      ? 'Filled in the ' + (said.length > 1 ? said.slice(0, -1).join(', ') + ' and ' + said[said.length - 1] : said[0]) + ' from ' + (r.source || 'Crossref') + '. Check them, then save.'
      : 'Nothing to fill in: ' + (r.source || 'Crossref') + ' has nothing for the empty fields.');
  } catch (err) {
    sheetMsg(errText(err), true);
  } finally {
    btn.disabled = false;
  }
}

// (inbox: into the Inbox, not the library: + with the Inbox open.)
function openAdd(pdf, inbox) {
  sheet = { mode: 'add', pdf: null, toInbox: !!inbox };
  const save = inbox ? 'Add to Inbox' : 'Add to library';
  const h = sheetHead(inbox ? 'Add to your Inbox' : 'Add a publication', save) +
    `<div class="fld"><label for="doiLookup">Find</label><div class="doi-row">` +
    `<input id="doiLookup" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Title, DOI, ISBN, arXiv ID or BibTeX" aria-controls="tsList">` +
    `<button type="button" class="btn" id="doiGo" title="Look it up and fill in the form" aria-label="Search">${ICON.search}<span>Search</span></button>` +
    (navigator.clipboard && navigator.clipboard.readText ? `<button type="button" class="btn" id="bibPaste" title="Fill in from the DOI or BibTeX entry you copied" aria-label="Paste">${ICON.paste}<span>Paste</span></button>` : '') +
    // (A photo of the paper or book: see titlesearch.js.)
    `<button type="button" class="btn photo-go" id="photoGo" title="From a photo of the paper or book" aria-label="From a photo">${ICON.camera}</button>` +
    `<input type="file" id="photoIn" accept="image/*" hidden>` +
    `</div><div class="ts-list" id="tsList" hidden></div></div>` +
    `<div class="fld"><label for="addType">Type</label><select id="addType">${TYPE_CHOICES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>` +
    `<div class="fields-grid" id="addFields"></div>` + keywordEditor([]) +
    // (Not for the Inbox: its works aren't in the library, to be grouped.)
    (inbox ? '' : groupField()) +
    `<div class="fld"><label for="addPdf">PDF <span class="opt">(optional)</span></label><div class="add-pdf-row"><input type="file" id="addPdf" accept="application/pdf,.pdf" hidden><label class="btn add-pdf-pick" for="addPdf" tabindex="0" role="button"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20V4"/><path d="M14 3.5v4h4"/></svg><span>Choose PDF\u2026</span></label>` +
    // (Its free copy, or the article through your library: see findpdf.js.)
    `<details class="menu" id="addFind"><summary class="btn" title="Its free copy, or the article through your library">${FIND_ICON}<span>Find PDF</span>${ICON.chev}</summary><div class="menu-list" role="menu" id="addFindList"></div></details></div>` +
    `<p class="add-pdf-name" id="addPdfName" hidden></p></div>` +
    (inbox ? '' : `<label class="check"><input type="checkbox" id="addRL">Put it on my reading list</label>`);
  showSheet(h, save);
  $('#sheet').classList.add('head-mode', 'compact', 'pop');
  renderAddFields({});
  if (!inbox) grpWire($('#grpEdit'), [], libGroupNames, () => { const g = readingGroup(); return g ? [g.name] : []; });
  // (A PDF chosen here is read for its DOI or ISBN too, as one dropped is.)
  $('#sheetBody .add-pdf-pick').addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); $('#addPdf').click(); } });
  $('#addPdf').addEventListener('change', ev => { const f = ev.target.files[0]; if (f && sheet && f !== sheet.pdf) setAddPdf(f); });
  $('#addPdfName').addEventListener('click', ev => { if (ev.target.closest('[data-add-pdf-x]')) clearAddPdf(); });
  if (pdf) setAddPdf(pdf);
}
// Adding from a paper's web page: a link to Linden ending
// "#add=<DOI, arXiv ID, ISBN, or 'title: ... author: ...'>&from=<the page>",
// as the bookmark and the Safari extension (Settings > Adding from the web)
// open, opens Add filled in: from Crossref (as a DOI typed would be), or
// the title search's matches to choose from; then Find PDF opened. Kept
// for the page's session until the library's open (and a sign-in, if one
// comes first), then cleared, so reloading doesn't add it again.
const ADD_LINK_KEY = 'landelib.addLink';
function addLinkTake() {
  try {
    const h = new URLSearchParams(location.hash.slice(1)), q = h.get('add');
    if (!q) return;
    sessionStorage.setItem(ADD_LINK_KEY, JSON.stringify({ q: q.trim(), from: h.get('from') || '' }));
    history.replaceState(null, '', location.pathname + location.search);
  } catch (err) { /* (no session storage: the link is just ignored) */ }
}
addLinkTake();
window.addEventListener('hashchange', () => { addLinkTake(); openLinkTake(); groupLinkTake(); if (ENTRIES && ENTRIES.length) { addFromLink(); openFromLink(); groupFromLink(); } });
// Opening one publication from a link: "#open=<cite key>", with
// "&view=notes" for its Notes or "&view=edit" for Edit (as Linden for
// Word opens it). Kept for the session until the library's open, as
// #add is.
const OPEN_LINK_KEY = 'landelib.openLink';
function openLinkTake() {
  try {
    const h = new URLSearchParams(location.hash.slice(1)), k = h.get('open');
    if (!k) return;
    sessionStorage.setItem(OPEN_LINK_KEY, JSON.stringify({ k, view: h.get('view') || '' }));
    history.replaceState(null, '', location.pathname + location.search);
  } catch (err) { /* (as above) */ }
}
openLinkTake();
async function openFromLink() {
  let p = null;
  try { p = JSON.parse(sessionStorage.getItem(OPEN_LINK_KEY) || 'null'); sessionStorage.removeItem(OPEN_LINK_KEY); } catch (err) { p = null; }
  if (!p || !p.k) return;
  let e = BYKEY.get(p.k);
  // (Not in the library as it opened: one just added in Word, say. The
  // .bib checked for changes first, and the library built again.)
  if (!e) {
    toast('Looking for \u201c' + p.k + '\u201d in your .bib\u2026', 0, null, true);
    await rebuildNow();
    toast('', 1);
    e = BYKEY.get(p.k);
  }
  if (!e) { toast('\u201c' + p.k + '\u201d isn\u2019t in your library.', 6000); return; }
  if (sheet) closeSheet();
  // (Shown in the list: the search cleared, or All, if it's not there.)
  if (!state.view.some(x => x.k === e.k)) {
    if (state.q) { $('#q').value = ''; state.q = ''; }
    if (state.group !== 'all' && !state.view.some(x => x.k === e.k)) setGroup('all'); else refresh(false);
  }
  const i = state.view.findIndex(x => x.k === e.k);
  if (i >= 0) select(i); else { state.selKey = e.k; renderDetail(); }
  if (phoneMQ.matches) go('detail');
  if (p.view === 'notes') setDetailView('notes');
  else if (p.view === 'edit' && gs && !$('#addBtn').hidden) openEdit(e);
}
// A static group from a link, as Syllabus makes for a course's readings:
// "#group=<its name>&keys=<cite keys, with commas between>". Nothing is
// changed until it's agreed to: a panel says what would go in the group
// (made, if there's none of that name), and what's in it now that the link
// doesn't name, which stays unless it's ticked. One save to the .bib, with
// Undo; no publication is deleted. Kept for the session, as #add is.
const GROUP_LINK_KEY = 'landelib.groupLink';
function groupLinkTake() {
  try {
    const h = new URLSearchParams(location.hash.slice(1)), name = (h.get('group') || '').replace(/\s+/g, ' ').trim();
    if (!name) return;
    const keys = [...new Set((h.get('keys') || '').split(',').map(k => k.trim()).filter(Boolean))];
    sessionStorage.setItem(GROUP_LINK_KEY, JSON.stringify({ name, keys }));
    history.replaceState(null, '', location.pathname + location.search);
  } catch (err) { /* (no session storage: the link is just ignored) */ }
}
groupLinkTake();
async function groupFromLink() {
  let p = null;
  try { p = JSON.parse(sessionStorage.getItem(GROUP_LINK_KEY) || 'null'); sessionStorage.removeItem(GROUP_LINK_KEY); } catch (err) { p = null; }
  if (!p || !p.name) return;
  const name = p.name, rg = readingGroup();
  if (!gs || $('#addBtn').hidden) { toast('Sign in to Linden to make the group \u201c' + name + '\u201d.', 8000); return; }
  if (name.length > 120 || !balanced(name) || (rg && rg.name === name)) { toast('The link\u2019s group name can\u2019t be used.', 6000); return; }
  if (!groupReady()) return;
  const inLib = k => { const e = BYKEY.get(k); return e && !e.ib ? e : null; };
  // (One just added elsewhere: the .bib checked for changes first.)
  if (p.keys.some(k => !inLib(k))) {
    toast('Checking your library\u2026', 0, null, true);
    await rebuildNow();
    toast('', 1);
  }
  const list = p.keys.map(inLib).filter(Boolean), missing = p.keys.filter(k => !inLib(k));
  const g = (DATA.groups || []).find(x => x.name === name), add = list.filter(e => !g || !g.keys.includes(e.k));
  const extra = g ? g.keys.filter(k => !p.keys.includes(k)).map(inLib).filter(Boolean) : [];
  if (!list.length) { toast('None of the link\u2019s publications are in this library.', 6000); return; }
  if (sheet) closeSheet();
  if (g && !add.length && !extra.length) { setGroup('s:' + name); toast('\u201c' + name + '\u201d is up to date' + (missing.length ? '; ' + missing.length + ' of the link\u2019s aren\u2019t in this library' : ''), 5000); return; }
  const line = e => esc(e.f.title || e.k) + ` <span class="fu-who">\u00b7 ${esc([e.authorsShort, e.f.year].filter(Boolean).join(', '))}</span>`;
  sheet = { mode: 'grplink', name, add, extra, made: !g };
  showSheet(`<h2>${g ? 'Update' : 'Make'} a group</h2><p class="sheet-note gl-top">A link from another app asks to ${g ? 'update' : 'make'} the static group <b>\u201c${esc(name)}\u201d</b>.</p>` +
    (add.length ? `<div class="fu-item"><div class="fu-title">${g ? 'To add' : 'In it'}: ${plural(add.length, 'publication', 'publications')}</div>${add.map(e => `<p class="gl-line">${line(e)}</p>`).join('')}</div>` : '') +
    (extra.length ? `<div class="fu-item"><div class="fu-title">In the group, but not in the link</div><p class="sheet-note">${extra.length === 1 ? 'It stays unless you tick it.' : 'They stay unless you tick them.'} Nothing is deleted from your library.</p>` +
      extra.map((e, i) => `<label class="check"><input type="checkbox" data-gl="${i}"> Take out: ${line(e)}</label>`).join('') + `</div>` : '') +
    (missing.length ? `<p class="sheet-note">Not in this library: ${missing.map(esc).join(', ')}.</p>` : ''), g ? 'Update group' : 'Make group');
}
async function saveGroupLink() {
  const s = sheet, name = s.name, out = s.extra.filter((e, i) => { const b = $('#sheetBody').querySelector(`[data-gl="${i}"]`); return b && b.checked; });
  if (!s.add.length && !out.length) { closeSheet(); setGroup('s:' + name); toast('Nothing changed', 2000); return; }
  if (!groupReady()) return;
  sheetBusy(true);
  let r;
  try { r = await groupSwap(name, s.add, out); } catch (err) { if (sheet === s) { sheetBusy(false); sheetMsg('Couldn\u2019t save the group: ' + errText(err), true); } else toast('Couldn\u2019t save the group: ' + errText(err), 8000); return; }
  if (sheet === s) { sheetBusy(false); closeSheet(); }
  const n = r.added.length, m = r.removed.length;
  if (!n && !m) { toast('Nothing was changed: the publications have changed elsewhere since Linden read them. Refresh, then try the link again.', 9000); return; }
  setGroup('s:' + name);
  toast((s.made ? 'Made \u201c' + name + '\u201d, with ' + plural(n, 'publication', 'publications') : '\u201c' + name + '\u201d: ' + [n && n + ' added', m && m + ' taken out'].filter(Boolean).join(', ')) +
    (r.skipped ? '; ' + r.skipped + ' left out (changed elsewhere since Linden read them)' : ''), 8000, { label: 'Undo', run: async () => {
    if (!groupReady()) return;
    if (s.made) { deleteGroup(name); return; }
    try { await groupSwap(name, r.removed, r.added); } catch (err) { toast('Couldn\u2019t undo it: ' + errText(err), 8000); return; }
    toast('Undone', 2000);
  } });
}
// Publications into a static group and others out of it, in one save.
async function groupSwap(name, add, remove) {
  const item = (e, a, b) => ({ key: e.k, set: {}, groups: { add: a, remove: b }, expectHash: e.h || null });
  const res = await inTurn(() => callServer('saveEntries', { items: [...add.map(e => item(e, [name], [])), ...remove.map(e => item(e, [], [name]))], modified: bibdeskTime(), backupName: fileTime() }));
  if (res.stamp) lastBibStamp = res.stamp;
  if (res.gh) DATA.gh = res.gh;
  const ok = e => !!(res.hashes && res.hashes[e.k]), added = add.filter(ok), removed = remove.filter(ok);
  added.concat(removed).forEach(e => { e.h = res.hashes[e.k]; });
  added.forEach(e => regroup(DATA, e.k, [name], []));
  removed.forEach(e => regroup(DATA, e.k, [], [name]));
  init(DATA, true);
  afterWrite();
  // (As they are in the library now: init may have made them afresh.)
  const now = l => l.map(e => BYKEY.get(e.k) || e);
  return { added: now(added), removed: now(removed), skipped: (res.skipped || []).length };
}
async function addFromLink() {
  let p = null;
  try { p = JSON.parse(sessionStorage.getItem(ADD_LINK_KEY) || 'null'); sessionStorage.removeItem(ADD_LINK_KEY); } catch (err) { p = null; }
  if (!p || !p.q) return;
  if (!gs || $('#addBtn').hidden) { toast('Sign in to Linden to add \u201c' + p.q.replace(/^title:\s*/, '').replace(/\s+author:.*$/, '') + '\u201d.', 8000); return; }
  if (sheet) closeSheet();
  openAdd();
  let host = '';
  try { host = new URL(p.from).hostname.replace(/^www\./, ''); } catch (err) { host = ''; }
  $('#sheetBody .fld').insertAdjacentHTML('beforebegin', `<p class="add-from">${ICON.link}<span><b>From the page you were on</b>${host ? `<span class="add-from-src">${esc(host)}</span>` : ''}</span></p>`);
  $('#doiLookup').value = p.q;
  // (A title: its matches, to choose one; a DOI or ID: filled in.)
  if (tsIsQuery(p.q)) { tsSearch(p.q); sheetMsg('No DOI on the page; these match its title. Choose one.'); return; }
  if (!(await lookupIntoForm()) || !sheet || sheet.mode !== 'add') return;
  const url = $('#sheetBody').querySelector('[data-field="url"]');
  if (url && !url.value && /^https?:/.test(p.from) && !/doi\.org\//.test(p.from)) url.value = p.from;
  const find = $('#addFind');
  if (find) find.open = true;
}
// Settings > Adding from the web: the bookmark (dragged to the bar, or its
// code copied), and the description for Safari's Describe Extension, both
// opening this Linden's address.
function webAddBase() { return location.origin + location.pathname; }
function webAddBookmark() {
  const js = "(function(){var m=function(n){var e=document.querySelector('meta[name=\"'+n+'\" i]');return e?e.content:''};" +
    "var d=m('citation_doi')||m('dc.identifier')||m('prism.doi')||m('bepress_citation_doi'),x=d.match(/10\\.\\d{4,9}\\/[^\\s\"<>]+/);" +
    "if(!x){var a=document.querySelector('a[href*=\"doi.org/10.\"]');x=a&&a.href.match(/10\\.\\d{4,9}\\/[^\\s\"<>?#]+/)}" +
    "var q=x?x[0].replace(/[.,;)]+$/,''):'';if(!q&&m('citation_arxiv_id'))q='arXiv:'+m('citation_arxiv_id');" +
    "if(!q){var t=m('citation_title')||m('dc.title')||document.title,au=(m('citation_author')||m('dc.creator')).split(',')[0].trim().split(/\\s+/).pop();q='title: '+t+(au?' author: '+au:'')}" +
    "window.open('" + webAddBase() + "#add='+encodeURIComponent(q)+'&from='+encodeURIComponent(location.href),'_blank')})()";
  return 'javascript:' + encodeURIComponent(js);
}
function webAddDescription() {
  return 'Add a toolbar button called "Add to Linden". When clicked, read the current page\u2019s citation details from its meta tags: ' +
    'the DOI (citation_doi, dc.identifier, prism.doi, or failing those the first doi.org link on the page), the arXiv ID (citation_arxiv_id), ' +
    'the title (citation_title) and the first author (the first citation_author). Then open a new tab at ' + webAddBase() + '#add= followed by, URL-encoded: ' +
    'the DOI if there is one; otherwise "arXiv:" and the arXiv ID; otherwise "title: " and the title, then " author: " and the first author\u2019s surname. ' +
    'Then add &from= and the URL-encoded address of the page. If the page has no title meta tag, use the page\u2019s own title.';
}
if ($('#webBm')) {
  $('#webBm').href = webAddBookmark();
  $('#webBm').addEventListener('click', ev => { ev.preventDefault(); toast('Drag it to your bookmarks bar.', 4000); });
  const copy = (text, what) => navigator.clipboard.writeText(text).then(() => toast(what, 6000), () => toast('Couldn\u2019t copy it.', 4000));
  $('#webExtCopy').addEventListener('click', () => copy(webAddDescription(), 'Copied. In Safari, open the address bar\u2019s menu, choose Describe Extension, and paste it in.'));
  $('#webBmCopy').addEventListener('click', () => copy(decodeURIComponent(webAddBookmark()), 'Copied. Bookmark any page, name it \u201cAdd to Linden\u201d, then edit it and paste this in place of its address.'));
}
// (The abstract a work came with, from the Inbox or a card: put back when
// what's looked up has none, if it's the same work.)
function absKept(values) {
  const k = sheet && sheet.absKeep;
  if (!k || values.abstract) return values;
  const same = (k.doi && values.doi && k.doi.toLowerCase() === values.doi.toLowerCase()) || (k.title && values.title && norm(k.title.replace(/[{}]/g, '')) === norm(values.title.replace(/[{}]/g, '')));
  return same ? Object.assign({}, values, { abstract: k.text }) : values;
}
function renderAddFields(values) {
  values = absKept(values);
  const type = $('#addType').value;
  $('#addFields').innerHTML = fieldsHtml(formFieldNames(type, n => values[n]), n => values[n] || '', type);
  kwsSheet();
}
function sheetValues() {
  const vals = {};
  $('#sheetBody').querySelectorAll('[data-field]').forEach(el => { vals[el.dataset.field] = el.value.trim(); });
  return vals;
}
function addKeyword(v) {
  v = v.replace(/[;,]+$/, '').trim();
  const box = $('#kwEdit'), input = $('#kwInput');
  if (v && ![...box.querySelectorAll('.kw-chip')].some(c => c.dataset.kw === v)) input.insertAdjacentHTML('beforebegin', kwChip(v));
  input.value = '';
  kwSuggHide(input);
  kwsSheet();
}
function sheetKeywords() {
  const pending = $('#kwInput').value.trim();
  if (pending) addKeyword(pending);
  return [...$('#kwEdit').querySelectorAll('.kw-chip')].map(c => c.dataset.kw);
}

/* ------------------------------------------------------------ BibTeX pasted in */
const looksLikeBibtex = t => /@\s*[A-Za-z]+\s*[{(]/.test(t) && /=/.test(t);
// One BibTeX entry (the first, if there are several): {type, key, fields:
// {name: value as written in the .bib}, more: whether others follow}.
// Braces count as BibTeX counts them; a bare word (a month like jan, or an
// @string name) stays as it is, and parts joined with # are joined.
function parseBibtexEntry(s) {
  const head = /@\s*([A-Za-z]+)\s*([{(])/g;
  let m;
  while ((m = head.exec(s)) && /^(comment|string|preamble)$/i.test(m[1])) { /* skip */ }
  if (!m) return null;
  const close = m[2] === '{' ? '}' : ')', n = s.length;
  let i = head.lastIndex;
  const comma = s.indexOf(',', i);
  if (comma < 0) return null;
  const key = s.slice(i, comma).trim();
  i = comma + 1;
  const fields = {};
  for (;;) {
    while (i < n && /[\s,]/.test(s[i])) i++;
    if (i >= n || s[i] === close) break;
    const nm = /^([A-Za-z][\w\-:.+]*)\s*=\s*/.exec(s.slice(i, i + 300));
    if (!nm) break;
    i += nm[0].length;
    const parts = [];
    for (;;) {
      while (i < n && /\s/.test(s[i])) i++;
      if (s[i] === '{') {
        let d = 0, j = i;
        for (; j < n; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) break; }
        parts.push(s.slice(i + 1, j));
        i = j + 1;
      } else if (s[i] === '"') {
        let d = 0, j = i + 1;
        for (; j < n; j++) { if (s[j] === '{') d++; else if (s[j] === '}') d--; else if (s[j] === '"' && d === 0) break; }
        parts.push(s.slice(i + 1, j));
        i = j + 1;
      } else {
        const t = /^[\w\-.:+\/]+/.exec(s.slice(i, i + 300));
        if (!t) break;
        parts.push(t[0]);
        i += t[0].length;
      }
      while (i < n && /\s/.test(s[i])) i++;
      if (s[i] === '#') { i++; continue; }
      break;
    }
    fields[nm[1].toLowerCase()] = parts.join('').replace(/\s+/g, ' ').trim();
  }
  return { type: m[1].toLowerCase(), key, fields, more: /@\s*[A-Za-z]+\s*[{(]/.test(s.slice(i)) };
}
// Fields of BibDesk's own, and the dates, which Linden sets itself.
const BIB_OWN = n => /^bdsk-/.test(n) || ['file', 'local-url', 'date-added', 'date-modified'].indexOf(n) >= 0;
function fillFromBibtex(text) {
  const p = parseBibtexEntry(text);
  if (!p || !Object.keys(p.fields).length) {
    sheetMsg('That doesn\u2019t look like a BibTeX entry. One starts like @article{key, and has fields like title = {\u2026}.', true);
    return;
  }
  const f = {};
  Object.keys(p.fields).forEach(n => { if (!BIB_OWN(n) && p.fields[n]) f[n] = p.fields[n]; });
  const kws = splitKw(f.keywords);
  delete f.keywords;
  const sel = $('#addType');
  if (![...sel.options].some(o => o.value === p.type)) sel.add(new Option(p.type, p.type));
  sel.value = p.type;
  renderAddFields(f);
  // Fields the form has no box for go in too, as they are.
  const shown = new Set([...$('#sheetBody').querySelectorAll('[data-field]')].map(el => el.dataset.field));
  sheet.extra = {};
  Object.keys(f).forEach(n => { if (!shown.has(n)) sheet.extra[n] = f[n]; });
  $('#kwEdit').querySelectorAll('.kw-chip').forEach(c => c.remove());
  kws.forEach(addKeyword);
  $('#doiLookup').value = '';
  const extra = Object.keys(sheet.extra);
  const have = f.doi && ENTRIES.find(x => (x.f.doi || '').toLowerCase() === f.doi.toLowerCase());
  addHave(have);
  sheetMsg('Filled in from the BibTeX' + (p.more ? ' (its first entry)' : '') + '.' +
      (extra.length ? ' Also kept, without a box here: ' + extra.join(', ') + '.' : ''));
}
// The box: a BibTeX entry, a DOI to look up, or a title to search for
// (see titlesearch.js); Return again on the same title goes into the list.
function fillFromBox() {
  const t = $('#doiLookup').value;
  if (looksLikeBibtex(t)) { tsClose(); fillFromBibtex(t); return; }
  if (tsIsQuery(t)) {
    const first = t.trim() === TS.q && $('#tsList .ts-item');
    if (first) first.focus(); else tsSearch(t);
    return;
  }
  tsClose();
  lookupIntoForm();
}
// Paste: what was copied, read straight from the clipboard. (Safari,
// and a web app added to the Dock, asks first with a Paste bubble, and
// may refuse: then the box is ready for Cmd-V, which always works.)
// (Or what was read already, from +'s menu: the clipboard has to be
// asked at the tap itself.)
async function pasteIntoForm(read) {
  let t = '';
  try { t = await (read || navigator.clipboard.readText()); } catch (err) {
    const box = $('#doiLookup');
    box.focus(); box.select();
    sheetMsg(coarseMQ.matches ? 'The browser didn\u2019t let Linden read what you copied. Touch and hold the box, then choose Paste.'
      : 'The browser didn\u2019t let Linden read what you copied. Press \u2318V to paste it into the box.');
    return;
  }
  if (!t.trim()) { sheetMsg('Nothing has been copied. Copy a DOI or a BibTeX entry first.', true); return; }
  if (looksLikeBibtex(t)) { fillFromBibtex(t); return; }
  $('#doiLookup').value = t.trim().replace(/\s+/g, ' ');
  fillFromBox();
}

async function lookupIntoForm() {
  addHave(null);
  if (sheet) sheet.extra = {};
  const doi = $('#doiLookup').value.trim();
  if (!doi) { sheetMsg('Type a title, or paste a DOI or ISBN, first.', true); return; }
  $('#doiGo').disabled = true;
  sheetMsg(/^\s*(isbn|\d{9})/i.test(doi) ? 'Looking up the ISBN\u2026' : 'Looking up the DOI\u2026');
  try {
    const r = await callServer('lookupDoi', doi);
    $('#addType').value = TYPE_CHOICES.some(([v]) => v === r.type) ? r.type : 'misc';
    renderAddFields(r.fields);
    const digits = v => String(v || '').replace(/[^\dXx]/g, '').toUpperCase();
    const have = (r.fields.doi && ENTRIES.find(x => (x.f.doi || '').toLowerCase() === r.fields.doi.toLowerCase())) ||
      (r.fields.isbn && ENTRIES.find(x => String(x.f.isbn || '').split(/[,;\s]+/).map(digits).includes(r.fields.isbn)));
    addHave(have);
    sheetMsg('Filled in from ' + (r.source || 'Crossref') + '.');
    return true;
  } catch (err) {
    sheetMsg(errText(err), true);
    return false;
  } finally {
    $('#doiGo').disabled = false;
  }
}

// (A PDF of this name in the folder, made since `since`: one that arrived
// though its answer didn't.)
async function uploadLanded(name, info, since) {
  try {
    const r = await FILES.madeSince(info.folderId, name, since, info.token, 20000);
    if (!r.ok) return null;
    const f = ((await r.json()).files || [])[0];
    return f ? { id: f.id } : null;
  } catch (err) { return null; }
}
async function uploadPdf(file, name, info, again) {
  // (A while for it to go, by its size, at a slow 25 KB a second, and at
  // least a minute; then given up, saying so.)
  const stop = window.AbortController ? new AbortController() : null, t0 = new Date(Date.now() - 5 * 60000).toISOString();
  const timer = stop && setTimeout(() => stop.abort(), Math.max(60000, (file.size || 0) / 25));
  let r;
  try {
    r = await FILES.create(info.folderId, name, file, info.token, stop && stop.signal);
  } catch (err) {
    // (It may have arrived all the same: one of that name, made since this
    // began, is it. Otherwise said, to try again.)
    const found = await uploadLanded(name, info, t0);
    if (found) return found;
    throw new Error(stop && stop.signal.aborted ? 'The PDF didn\u2019t finish uploading (the connection is too slow just now). Try again.' : STORE_NAME() + ' can\u2019t be reached just now, so the PDF wasn\u2019t uploaded.');
  } finally { if (timer) clearTimeout(timer); }
  // (Its token lapsed: nothing was made, so asked again once with a new one.)
  if (r.status === 401 && !again) return uploadPdf(file, name, Object.assign({}, info, { token: await callServer('getToken', true) }), true);
  if (!r.ok) throw new Error(STORE_NAME() + ' didn\u2019t accept the PDF (error ' + r.status + ').');
  return r.json();
}

// After a save: the library rebuilt from the .bib (for your other devices,
// and the next time Linden opens), once the edits pause. Each change is
// already shown here, and a rebuild reads the whole .bib, so one rebuild
// for a run of edits, not one each. (Sooner if you leave Linden or tap
// Refresh; if it never happens, the next start or refresh builds.)
const REBUILD = { timer: 0, wait: 45 * 1000 };
function afterWrite() {
  clearTimeout(REBUILD.timer);
  REBUILD.timer = setTimeout(rebuildNow, REBUILD.wait);
}
async function rebuildNow() {
  clearTimeout(REBUILD.timer);
  REBUILD.timer = 0;
  try {
    status = await callServer('refreshNow');
    setReading(status.reading);
    if (status.building) await waitForBuild();
    if (status.stamp !== loadedStamp) await update();
  } catch (err) {
    /* The next refresh picks the change up. */
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && REBUILD.timer) rebuildNow(); });

function applyLocal(e, set, add, remove) {
  setFields(e, set);
  regroup(DATA, e.k, add, remove);
  init(DATA, true);
}
// A publication put into static groups (new ones made) and out of others,
// in the library as it's shown.
function regroup(data, key, add, remove) {
  const groups = data.groups = data.groups || [];
  add.forEach(name => {
    let g = groups.find(x => x.name === name);
    if (!g) groups.push(g = { name, keys: [] });
    if (g.keys.indexOf(key) < 0) g.keys.push(key);
  });
  groups.forEach(g => { if (remove.indexOf(g.name) >= 0) g.keys = g.keys.filter(k => k !== key); });
}

// A new static group, named right in the sidebar: the + opens a name box
// at the top of the static groups, with a tick box to include the
// publications picked in selection mode (or else the one selected); Return
// or the tick makes it, Esc or the cross cancels. (Publications in the
// LibLande inbox can't go in: they aren't in the .bib yet.)
const NG = { open: false, name: '', with: true, busy: false, error: '', focus: false };
function newGroupItems() {
  const keys = state.picking && state.picked.size ? Array.from(state.picked) : state.selKey ? [state.selKey] : [];
  return keys.map(k => BYKEY.get(k)).filter(e => e && !e.ib);
}
function newGroupRow() {
  const items = newGroupItems();
  const cut = t => (t.length > 34 ? t.slice(0, 33) + '\u2026' : t);
  const withLabel = items.length === 1 ? 'With \u201c' + esc(cut(items[0].f.title || items[0].k)) + '\u201d' : 'With the ' + items.length + ' selected';
  return `<div class="ng-row"><div class="ng-line">${ICON.folder}` +
    `<input id="ngName" type="text" placeholder="New group name" autocomplete="off" spellcheck="false" value="${esc(NG.name)}"${NG.busy ? ' disabled' : ''} aria-label="New static group name">` +
    `<button type="button" class="ng-btn ng-go" data-ng-go title="Create (Return)" aria-label="Create the group"${NG.busy ? ' disabled' : ''}><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>` +
    `<button type="button" class="ng-btn" data-ng-cancel title="Cancel (Esc)" aria-label="Cancel"${NG.busy ? ' disabled' : ''}><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>` +
    (items.length ? `<label class="ng-with"><input type="checkbox" id="ngWith"${NG.with ? ' checked' : ''}${NG.busy ? ' disabled' : ''}> ${withLabel}</label>` : '') +
    `<p class="ng-msg${NG.error ? ' err' : ''}" id="ngError"${NG.error || NG.busy ? '' : ' hidden'}>${esc(NG.error || (NG.busy ? 'Creating\u2026' : ''))}</p></div>`;
}
function openNewGroup() {
  Object.assign(NG, { open: true, name: '', with: true, busy: false, error: '', focus: true });
  renderGroups();
}
function closeNewGroup() {
  if (NG.busy) return;
  NG.open = false;
  renderGroups();
}
async function createNewGroup() {
  if (NG.busy) return;
  const name = NG.name.trim();
  const fail = msg => { NG.error = msg; NG.busy = false; NG.focus = true; renderGroups(); };
  if (!name) return fail('Give the group a name.');
  if (name.length > 120) return fail('That name is too long (120 characters at most).');
  if (GROUPS.some(g => g.name === name)) return fail('There\u2019s already a group called \u201c' + name + '\u201d.');
  const items = NG.with ? newGroupItems() : [], keys = items.map(e => e.k);
  NG.busy = true; NG.error = '';
  renderGroups();
  try {
    const now = bibdeskTime();
    const res = await callServer('createGroup', { name, keys, modified: now, backupName: fileTime() });
    const what = items.length === 1 ? ', with \u201c' + (items[0].f.title || items[0].k) + '\u201d in it' : items.length ? ', with ' + items.length + ' publications in it' : '';
    Object.assign(NG, { open: false, busy: false, name: '' });
    if (res && res.queued) {
      DATA.groups = (DATA.groups || []).concat([{ name, keys: keys.slice() }]);
      init(DATA, true);
      toast('Created \u201c' + name + '\u201d on this device; it goes to ' + STORE_NAME() + ' when you\u2019re back online', 5000);
    } else {
      DATA.groups = (DATA.groups || []).concat([{ name, keys: keys.slice() }]);
      if (res && res.gh) DATA.gh = res.gh;
      if (res && res.stamp) lastBibStamp = res.stamp;
      items.forEach(e => {
        setFields(e, { 'date-modified': now });
        if (res && res.hashes && res.hashes[e.k]) e.h = res.hashes[e.k];
      });
      init(DATA, true);
      toast('Created the static group \u201c' + name + '\u201d' + what, 3000);
      afterWrite();
    }
    if (state.picking && items.length) setPicking(false);
    setGroup('s:' + name);
  } catch (err) {
    fail(errText(err));
  }
}
// A static group deleted (its publications stay) or renamed, from its
// \u22ef in the sidebar: only its lines in the .bib, with Undo. (Not
// offline; changes still waiting to go, which may name it, go first.)
function groupReady() {
  if (isOffline()) { toast('Changing a group needs a connection.', 4000); return false; }
  return true;
}
async function changeGroup(req) {
  const res = await inTurn(() => callServer('changeGroup', Object.assign({ backupName: fileTime() }, req)));
  if (res && res.gh) DATA.gh = res.gh;
  if (res && res.stamp) lastBibStamp = res.stamp;
  return res;
}
async function deleteGroup(name) {
  if (!groupReady()) return;
  toast('Deleting the group \u201c' + name + '\u201d\u2026', 0, null, true);
  let res;
  try { res = await changeGroup({ op: 'delete', name }); } catch (err) { toast('Couldn\u2019t delete the group: ' + errText(err), 8000); return; }
  const id = 's:' + name, open = TABS.includes(id) || state.group === id, i = (DATA.groups || []).findIndex(g => g.name === name);
  const was = i >= 0 ? DATA.groups[i] : { name, keys: [] }, n = was.keys.length;
  if (TABS.includes(id)) closeTab(id);
  if (state.group === id) setGroup('all');
  if (i >= 0) DATA.groups.splice(i, 1);
  init(DATA, true);
  afterWrite();
  toast('Deleted the group \u201c' + name + '\u201d.' + (n ? ' Its ' + (n === 1 ? 'publication stays' : n.toLocaleString() + ' publications stay') + ' in your library.' : ''), 8000, { label: 'Undo', run: async () => {
    if (!groupReady()) return;
    try { await changeGroup({ op: 'restore', name, dict: res.dict, index: res.index }); } catch (err) { toast('Couldn\u2019t put the group back: ' + errText(err), 8000); return; }
    DATA.groups = DATA.groups || [];
    if (!DATA.groups.some(g => g.name === name)) DATA.groups.splice(Math.min(Math.max(i, 0), DATA.groups.length), 0, was);
    init(DATA, true);
    afterWrite();
    if (open) setGroup(id);
    toast('Undone', 2000);
  } });
}
async function renameGroup(name, to, undoing) {
  const no = GROUPS.some(g => g.name === to) ? 'There\u2019s already a group called \u201c' + to + '\u201d.' : !balanced(to) ? 'That name has unbalanced braces { }.' : '';
  renderGroups();
  if (no) { toast(no, 5000); return; }
  if (!groupReady()) return;
  toast('Renaming the group\u2026', 0, null, true);
  try { await changeGroup({ op: 'rename', name, to }); } catch (err) { toast('Couldn\u2019t rename the group: ' + errText(err), 8000); return; }
  const g = (DATA.groups || []).find(x => x.name === name);
  if (g) g.name = to;
  // (What's kept by its name: its tab, its place in the sidebar, papers
  // kept offline, and New papers' lists.)
  const a = 's:' + name, b = 's:' + to, swap = list => list.map(x => (x === a ? b : x));
  TABS = swap(TABS); store.set('tabs', TABS);
  if (state.group === a) { state.group = b; store.set('group', b); }
  if ((SIDE_ORDER.s || []).includes(a)) { SIDE_ORDER.s = swap(SIDE_ORDER.s); SIDE_ORDER.at = Date.now(); store.set('sideOrder', SIDE_ORDER); sendPrefs({ sideOrder: SIDE_ORDER }); }
  if (KL.lists.groups.includes(a)) { KL.lists.groups = swap(KL.lists.groups); klSave(); }
  if (NP.cfg && (NP.cfg.mine === a || NP.cfg.like === a)) { ['mine', 'like'].forEach(k => { if (NP.cfg[k] === a) NP.cfg[k] = b; }); NP.cfg.at = Date.now(); npSave(true); }
  init(DATA, true);
  afterWrite();
  toast(undoing ? 'Undone' : 'Renamed the group to \u201c' + to + '\u201d.', undoing ? 2000 : 6000, undoing ? null : { label: 'Undo', run: () => renameGroup(to, name, true) });
}
async function saveEdit() {
  $('#sheetBody').querySelectorAll('[data-field="author"], [data-field="editor"]').forEach(el => namesTidy(el, false));
  const e = sheet.entry, vals = sheetValues(), set = {};
  Object.keys(vals).forEach(n => { if (vals[n] !== rawOf(e, n).trim()) set[n] = vals[n]; });
  const oldKwRaw = rawOf(e, 'keywords'), kws = sheetKeywords();
  if (splitKw(oldKwRaw).join('\n') !== kws.join('\n')) set.keywords = kws.join(/,/.test(oldKwRaw) && !/;/.test(oldKwRaw) ? ', ' : '; ');
  const rating = +$('#starsEdit').dataset.rating, oldRating = parseInt(e.f.rating, 10) || 0;
  if (rating !== oldRating) set.rating = rating || e.f.rating != null ? String(rating) : '';
  const read = $('#readBox').checked;
  if (read !== (e.f.read === '1')) set.read = read ? '1' : '0';
  const inGroups = e.groups || [], groups = $('#grpEdit') ? grpList($('#grpEdit')) : inGroups;
  const add = groups.filter(n => !inGroups.includes(n)), remove = inGroups.filter(n => !groups.includes(n));
  const badG = badGroupName(add);
  if (badG) { sheetMsg(BAD_GROUP(badG), true); return; }
  const keyBox = $('#editKey'), newKey = keyBox && !keyBox.disabled ? keyBox.value.trim() : e.k, rename = newKey !== e.k;
  const type = $('#editType') ? $('#editType').value : e.t, retype = type !== e.t ? type : null;
  if (!Object.keys(set).length && !add.length && !remove.length && !rename && !retype) { closeSheet(); toast('No changes to save', 1800); return; }
  if (rename) {
    const why = keyProblem(newKey, e);
    if (why) { sheetMsg(why, true); keyBox.focus(); return; }
  }
  if ('title' in set && !set.title) { sheetMsg('A publication needs a title.', true); return; }
  const bad = Object.keys(set).find(n => !balanced(set[n]));
  if (bad) { sheetMsg('The ' + (FIELD_LABELS[bad] || bad) + ' field has unbalanced braces { }. Check it and try again.', true); return; }
  // The panel closes, and the save goes on with a bar to say so; if it
  // fails, Try again opens the panel again as you left it.
  const snap = { vals, kws, rating, read, groups, key: newKey, type };
  const name = '\u201c' + shortTitle(vals.title || e.f.title || e.k) + '\u201d';
  closeSheet();
  SAVING.add(e.k);
  toast('Saving changes to ' + name + '\u2026', 0, null, true);
  let saved = false;
  try {
    const changed = Object.keys(set).length || add.length || remove.length || retype;
    const done = changed ? await inTurn(() => writeEdit(e, set, add, remove, null, retype)) : '';
    saved = true;
    infoAgain();
    if (!rename) { toast(done, 2500); return; }
    toast('Changing the cite key of ' + name + '\u2026', 0, null, true);
    const old = e.k, res = await inTurn(() => renameCore(e, newKey));
    infoAgain();
    renameSaid(old, newKey, res);
  } catch (err) {
    toast((saved ? 'The other changes to ' + name + ' were saved, but the cite key wasn\u2019t: ' : 'Couldn\u2019t save ' + name + ': ') + errText(err), 12000,
      { label: 'Try again', run: () => { const now = BYKEY.get(e.k) || e; if (saved) snap.vals = null; reopenEdit(now, snap, errText(err)); } });
  } finally {
    SAVING.delete(e.k);
  }
}
// Saves still going on (after their panels closed): by publication. Each
// goes in its turn, after those before it, so it's made from the library
// as they left it (its static groups, the cite keys taken).
const SAVING = new Set();
let saveTurn = Promise.resolve();
const inTurn = fn => { const run = saveTurn.then(fn, fn); saveTurn = run.catch(() => {}); return run; };
const shortTitle = t => { t = String(t).replace(/[{}]/g, ''); return t.length > 60 ? t.slice(0, 57).replace(/\s+\S*$/, '') + '\u2026' : t; };
// (The reader's Citation tab, if it's showing, with what was saved.)
const infoAgain = () => { if (SIDE.tab === 'info' && !$('#viewer').hidden && !$('#vSide').hidden) showInfo(); };
// Edit opened again as it was left (snap: from saveEdit; its fields
// left as they are if they were saved), with why it didn't save.
function reopenEdit(e, snap, why) {
  openEdit(e);
  if (!sheet || sheet.mode !== 'edit') return;
  const body = $('#sheetBody');
  if (snap.type && snap.type !== e.t && $('#editType')) { $('#editType').value = snap.type; editRetype(); }
  if (snap.vals) Object.keys(snap.vals).forEach(n => { const el = body.querySelector(`[data-field="${CSS.escape(n)}"]`); if (el) el.value = snap.vals[n]; });
  $('#kwEdit').querySelectorAll('.kw-chip').forEach(c => c.remove());
  snap.kws.forEach(addKeyword);
  $('#starsEdit').dataset.rating = snap.rating;
  $('#starsEdit').innerHTML = starButtons(snap.rating);
  $('#readBox').checked = snap.read;
  if ($('#grpEdit')) grpSet($('#grpEdit'), snap.groups);
  if ($('#editKey') && !$('#editKey').disabled) $('#editKey').value = snap.key;
  sheetMsg(why, true);
}
// Saves changed fields (and static groups) of a publication: as a pending
// edit, or straight into the .bib (or inbox). before() runs once the save
// has gone through, before the page updates. Returns what to tell you.
// (type: a new type for it, @book for @article, say.)
// Shown at once: kept on this device and sent a moment later, with others
// made meanwhile (soon: server.js's outbox). One that can't be made is
// put back as it was here, and kept to try again (see WROTE, below).
async function writeEdit(e, set, add, remove, before, type) {
  if (set.month) set.month = tidyMonth(set.month);
  const was = { set: Object.fromEntries(Object.keys(set).concat('date-modified').map(n => [n, rawOf(e, n)])), type: type ? e.t : null };
  const now = bibdeskTime(), create = add.filter(n => !libGroupNames().includes(n));
  const res = await callServer('saveEntry', Object.assign({
    where: e.ib ? 'inbox' : 'main', key: e.k, set, groups: Object.assign({ add, remove }, create.length ? { create } : {}),
    expectStamp: e.ib ? null : Math.max(typeof DATA.built === 'number' ? DATA.built : 0, lastBibStamp),
    expectHash: e.h || null,
    expectGroupsHash: add.length || remove.length ? DATA.gh || null : null,
    modified: now, backupName: fileTime(), soon: true,
  }, type ? { type } : {}));
  if (!e.ib && res && res.stamp) lastBibStamp = res.stamp;
  if (type) e.t = type;
  if (res && res.hash) e.h = res.hash;
  if (res && res.groupsHash && !e.ib) DATA.gh = res.groupsHash;
  if (before) before();
  applyLocal(e, Object.assign({}, set, { 'date-modified': now }), add, remove);
  if (res && res.soon) {
    WROTE.push(Object.assign(was, { id: res.id, key: e.k, add, remove }));
    return 'Saved';
  }
  // (Offline: kept on this device, and saved when it's back online.)
  if (res && res.queued) { e.offline = true; renderDetail(); return 'Saved on this device; it goes to ' + (e.ib ? 'your inbox' : DATA.source) + ' when you\u2019re back online'; }
  afterWrite();
  return e.ib ? 'Saved to your inbox' : 'Saved to ' + DATA.source;
}
// The edits shown and not in the .bib yet: what each changed, to put back
// if it can't be made. A field changed again since keeps the later value,
// and what the later one would put back becomes this one's.
const WROTE = [];
function wroteNot(ids) {
  let any = false;
  WROTE.filter(w => ids.includes(w.id)).reverse().forEach(w => {
    const i = WROTE.indexOf(w), later = WROTE.slice(i + 1).filter(x => x.key === w.key), e = BYKEY.get(w.key), set = {};
    WROTE.splice(i, 1);
    if (!e) return;
    Object.keys(w.set).forEach(n => { const x = later.find(y => n in y.set); if (x) x.set[n] = w.set[n]; else set[n] = w.set[n]; });
    const t = w.type && later.find(x => x.type);
    if (t) t.type = w.type; else if (w.type) e.t = w.type;
    setFields(e, set);
    regroup(DATA, w.key, w.remove, w.add);
    any = true;
  });
  if (any) { init(DATA, true); if (!sheet) renderDetail(); }
}
// The rating and Read on the details' date line.
// Saves at once, then offers Undo (which puts back what was there).
async function quickSet(e, set, msg, undoing) {
  const meta = detailEl.querySelector('.d-meta') || document.createElement('div');
  if (meta.classList.contains('busy')) return;
  meta.classList.add('busy');
  const before = {};
  Object.keys(set).forEach(n => { before[n] = rawOf(e, n).trim(); });
  toast('Saving\u2026', 0);
  try {
    const done = await writeEdit(e, set, [], []);
    if (undoing) toast('Undone', 2000);
    else toast(msg || done, 6000, { label: 'Undo', run: () => { const now = BYKEY.get(e.k); if (now) quickSet(now, before, null, true); } });
  } catch (err) {
    toast('Couldn\u2019t save: ' + errText(err), 5000);
    renderDetail();
  } finally {
    meta.classList.remove('busy');
  }
}

// A publication as the library shows it, from the fields of a new one.
function newEntry(type, key, vals, now, inbox) {
  const e = { k: key, t: type, f: {} };
  if (inbox) e.ib = 1;
  Object.keys(vals).forEach(n => {
    e.f[n] = AREA_FIELDS.has(n) ? vals[n] : shownValue(vals[n]);
    if (e.f[n] !== vals[n]) (e.r = e.r || {})[n] = vals[n];
  });
  if (vals.author) e.a = parseNamesLite(vals.author);
  if (vals.editor) e.e = parseNamesLite(vals.editor);
  if (vals.url) e.u = [vals.url];
  e.f['date-added'] = e.f['date-modified'] = now;
  return e;
}
async function saveAdd() {
  $('#sheetBody').querySelectorAll('[data-field="author"], [data-field="editor"]').forEach(el => namesTidy(el, false));
  const type = $('#addType').value, vals = sheetValues();
  if (!vals.title) { sheetMsg('A publication needs a title.', true); return; }
  const kws = sheetKeywords();
  if (kws.length) vals.keywords = kws.join('; ');
  // (Fields from a pasted BibTeX entry that the form has no box for.)
  Object.keys(sheet.extra || {}).forEach(n => { if (!vals[n]) vals[n] = sheet.extra[n]; });
  // (A chapter added from its book: linked to it. Another chapter whose
  // book is in the library, found by its title: linked to it too, and its
  // book details it lacks filled in from the book; see chapters.js.)
  if (sheet.chapterOf && BYKEY.has(sheet.chapterOf)) vals.crossref = sheet.chapterOf;
  const bookOf = !vals.crossref && (type === 'incollection' || type === 'inbook') ? lcBookFor(vals) : null;
  if (bookOf) Object.assign(vals, lcFill(vals, bookOf));
  if (vals.month) vals.month = tidyMonth(vals.month);
  Object.keys(vals).forEach(n => { if (!vals[n]) delete vals[n]; });
  // Already in the library? Say so once; a second press adds it anyway.
  const mine = dupKeys({ f: vals, a: vals.author ? parseNamesLite(vals.author) : null, e: vals.editor ? parseNamesLite(vals.editor) : null });
  const draft = { f: vals };
  const same = ENTRIES.find(x => dupKeys(x).some(k => mine.indexOf(k) >= 0) && !differentBooks(draft, x));
  if (same && sheet.dupWarned !== same.k) {
    sheet.dupWarned = same.k;
    sheetMsg('This looks like \u201c' + (same.f.title || same.k) + '\u201d (' + (same.authorsShort || same.k) + (same.f.year ? ', ' + same.f.year : '') + '), already in your ' + (same.ib ? 'inbox' : 'library') + '. Press ' + $('#sheetSave').textContent + ' again to add it anyway.', true);
    return;
  }
  if (sheet.toInbox) { saveAddInbox(type, vals); return; }
  const bad = Object.keys(vals).find(n => !balanced(vals[n]));
  if (bad) { sheetMsg('The ' + (FIELD_LABELS[bad] || bad) + ' field has unbalanced braces { }. Check it and try again.', true); return; }
  const groups = $('#grpEdit') ? grpList($('#grpEdit')) : [], badG = badGroupName(groups);
  if (badG) { sheetMsg(BAD_GROUP(badG), true); return; }
  let key = makeCiteKey(vals);
  let pdf = $('#addPdf').files[0] || sheet.pdf;
  // (From the Inbox: its PDF there, unless another was chosen.)
  const inboxId = sheet.inboxId || null, inboxPdf = !pdf && sheet.inboxPdf && sheet.inboxPdf.id ? sheet.inboxPdf : null;
  const toRead = $('#addRL').checked;
  // (A chapter's pages from its book's PDF, unless a PDF was chosen.)
  if (!pdf && chPdfWanted()) {
    const s = sheet;
    $('#sheetSave').disabled = true;
    sheetMsg('Taking the chapter\u2019s pages from the book\u2019s PDF\u2026');
    try { pdf = await chPdfFile(vals.title); } catch (err) { if (sheet === s) { $('#sheetSave').disabled = false; sheetMsg('Couldn\u2019t take the pages from the book\u2019s PDF: ' + errText(err), true); } return; }
    if (sheet !== s) return;
    $('#sheetSave').disabled = false;
  }
  if (pdf && isOffline()) { sheetMsg('Adding a publication with its PDF needs a connection. Add it without the PDF now, and attach the PDF when you\u2019re back online.', true); return; }
  // The panel closes, and the adding goes on with a bar to say so; if it
  // fails, Try again opens the panel again as you left it.
  const snap = { type, vals: Object.assign({}, vals), groups, pdf, toRead, dup: sheet.dupWarned, inboxId, inboxPdf: sheet.inboxPdf }, name = '\u201c' + shortTitle(vals.title) + '\u201d';
  closeSheet();
  // (Not from the Inbox: shown at once, and saved in the background.)
  if (!inboxId) { addAtOnce(snap, name, bookOf); return; }
  // (From the Inbox: said in its bar and its details while it's added.)
  if (inboxId) ibAdding(inboxId, pdf ? 'Uploading its PDF\u2026' : 'Adding to your library\u2026');
  try {
    let upload = inboxPdf ? { id: inboxPdf.id } : null, pdfName = null;
    if (pdf) {
      toast('Uploading the PDF for ' + name + '\u2026', 0, null, true);
      const info = await callServer('getInboxUploadInfo');
      pdfName = key + '.pdf';
      upload = await uploadPdf(pdf, pdfName, info);
    }
    toast('Adding ' + name + '\u2026', 0, null, true);
    if (inboxId) ibAdding(inboxId, 'Adding to your library\u2026');
    // (Its cite key made in its turn, after any added before it.)
    const now = bibdeskTime();
    const res = await inTurn(() => { key = makeCiteKey(vals); return callServer('addToMain', { type, key, fields: vals, groups, uploadId: upload && upload.id, prefix: papersPrefix(), avoid: unseenFolders(), now, backupName: fileTime() }); });
    const e = newEntry(type, key, vals, now, false);
    e.h = res.hash;
    if (res && res.queued) e.offline = true;
    if (res.file) e.files = [res.file];
    DATA.entries.push(e);
    regroup(DATA, key, groups, []);
    if (res.gh) DATA.gh = res.gh;
    init(DATA, true);
    toast('', 1);
    // (From the Inbox: it becomes the library's where it's open, its paper
    // in the reader as it was, and its details.)
    if (inboxId) { ibAdding(null); ibBecame(inboxId, e); }
    // (Shown, unless you've gone on to something else meanwhile.)
    if (!sheet && $('#viewer').hidden) {
      setGroup('all');
      state.selKey = key;
      renderDetail();
      revealSelected();
      if (phoneMQ.matches) go('detail');
    }
    if (toRead) rlAdd(key);
    if (inboxId) ibAdded(inboxId);
    if (res && res.queued) { showDone(vals.title, 'Added on this device; it goes to ' + DATA.source + ' when you\u2019re back online'); return; }
    showDone(vals.title, 'Added to ' + DATA.source + (res.file ? ', with its PDF in ' + res.file.p.replace(/[/][^/]*$/, '') : '') +
      (bookOf ? '; linked to its book, \u201c' + shortTitle(bookOf.f.title || bookOf.k) + '\u201d' : ''));
    afterWrite();
    // (A book: its chapters already in the library, offered to link.)
    if (isBook(e)) setTimeout(() => lcOfferFor(e), 1200);
  } catch (err) {
    if (inboxId) ibAdding(null);
    // (A folder Linden isn't given yet: Add papers first.)
    toast('Couldn\u2019t add ' + name + ': ' + errText(err), 12000, (err && err.unseenFolder ? [{ label: 'Add papers', run: addPapers }] : []).concat([{ label: 'Try again', run: () => reopenAdd(snap, errText(err)) }]));
  }
}
// A new publication shown at once and saved a moment later (soon: as
// edits are), and its PDF after it (pdfSend). One that can't be added is
// taken off again, and Try again opens Add as it was.
const ADDED = [];
async function addAtOnce(snap, name, bookOf) {
  const { type, vals, groups, pdf, toRead } = snap, now = bibdeskTime();
  let e, res;
  // (batch: one of several, whose window says how they're going.)
  if (!snap.batch) toast('Adding ' + name + '\u2026', 0, null, true);
  try {
    // (Its cite key made in its turn, after any added before it.)
    e = await inTurn(async () => {
      const key = makeCiteKey(vals);
      res = await callServer('addToMain', Object.assign({ type, key, fields: vals, groups, uploadId: null, prefix: papersPrefix(), avoid: unseenFolders(), now, backupName: fileTime(), soon: true }, groups.length && DATA.gh ? { expectGroupsHash: DATA.gh } : {}));
      const x = newEntry(type, key, vals, now, false);
      if (res.hash) x.h = res.hash;
      if (res.queued && !res.soon) x.offline = true;
      if (res.soon) ADDED.push({ id: res.id, key, snap });
      DATA.entries.push(x);
      regroup(DATA, key, groups, []);
      if (res.gh) DATA.gh = res.gh;
      return x;
    });
  } catch (err) {
    toast('Couldn\u2019t add ' + name + ': ' + errText(err), 12000, [{ label: 'Try again', run: () => reopenAdd(snap, errText(err)) }]);
    return;
  }
  init(DATA, true);
  if (!snap.batch) toast('', 1);
  const key = e.k;
  if (pdf && snap.batch) await pdfSend(e, pdf, { quiet: true, batch: snap.batch });
  else if (pdf) pdfSend(e, pdf, snap.quiet ? { quiet: true } : {});
  // (Shown, unless you've gone on to something else meanwhile.)
  if (!sheet && !snap.batch && $('#viewer').hidden) {
    setGroup('all');
    state.selKey = key;
    renderDetail();
    revealSelected();
    if (phoneMQ.matches) go('detail');
  }
  if (toRead) rlAdd(key);
  // (Said by what asked for it: a draft from Reviews.)
  if (snap.quiet) { afterWrite(); return e; }
  if (res.queued && !res.soon) { showDone(vals.title, 'Added on this device; it goes to ' + DATA.source + ' when you\u2019re back online'); return; }
  showDone(vals.title, 'Added to ' + DATA.source + (pdf ? '; its PDF is uploading' : '') + (bookOf ? '; linked to its book, \u201c' + shortTitle(bookOf.f.title || bookOf.k) + '\u201d' : ''));
  afterWrite();
  if (isBook(e)) setTimeout(() => lcOfferFor(e), 1200);
}
// Those that couldn't be added (their outbox ids): off the page again.
function addedNot(failed) {
  const mine = failed.filter(f => (f.ids || []).some(id => ADDED.some(a => a.id === id)));
  mine.forEach(f => {
    const a = ADDED.splice(ADDED.findIndex(x => f.ids.includes(x.id)), 1)[0];
    DATA.entries = DATA.entries.filter(x => x.ib || x.k !== a.key);
    (DATA.groups || []).forEach(g => { g.keys = g.keys.filter(k => k !== a.key); });
    PDFUP.jobs.filter(j => j.key === a.key).forEach(pdfDrop);
    if (READING.items.some(x => x.key === a.key)) rlRemove(a.key);
    if (state.selKey === a.key) state.selKey = null;
    if (window.liblandeDiscardStuck) window.liblandeDiscardStuck(a.id);
    toast('Couldn\u2019t add \u201c' + shortTitle(a.snap.vals.title) + '\u201d: ' + f.reason, 0, [{ label: 'Try again', run: () => reopenAdd(a.snap, f.reason) }]);
  });
  if (mine.length) { init(DATA, true); if (!sheet) renderDetail(); }
  return failed.filter(f => !mine.includes(f));
}
// Into the Inbox (Add opened with the Inbox open): its details, and its
// PDF (uploaded to LibLande/Inbox/Papers); not in the .bib.
function saveAddInbox(type, vals) {
  const pdf = $('#addPdf').files[0] || sheet.pdf;
  if (pdf && isOffline()) { sheetMsg('Adding a PDF needs a connection. Add it without the PDF now, and attach the PDF when you\u2019re back online.', true); return; }
  const people = (vals.author ? parseNamesLite(vals.author) : vals.editor ? parseNamesLite(vals.editor) : []).map(([f, g]) => g ? f + ', ' + g : f);
  const x = ibAdd({ title: vals.title, people, year: vals.year || '', venue: vals.journal || vals.booktitle || vals.publisher || '', doi: vals.doi || '', type, abs: vals.abstract || '', url: vals.url || '', fields: vals });
  if (!x) return;
  closeSheet();
  ibShow(x.id);
  if (pdf) ibAttach(x, pdf);
}
// Add opened again as it was left, with why it didn't add.
function reopenAdd(snap, why) {
  openAdd(snap.pdf || undefined);
  const sel = $('#addType');
  if (![...sel.options].some(o => o.value === snap.type)) sel.add(new Option(snap.type, snap.type));
  sel.value = snap.type;
  const f = Object.assign({}, snap.vals), kws = splitKw(f.keywords || '');
  delete f.keywords;
  renderAddFields(f);
  // (Fields the form has no box for, kept as they were.)
  const shown = new Set([...$('#sheetBody').querySelectorAll('[data-field]')].map(el => el.dataset.field));
  sheet.extra = {};
  Object.keys(f).forEach(n => { if (!shown.has(n)) sheet.extra[n] = f[n]; });
  if (f.crossref && BYKEY.has(f.crossref)) { sheet.chapterOf = f.crossref; delete sheet.extra.crossref; }
  kws.forEach(addKeyword);
  if ($('#grpEdit')) grpSet($('#grpEdit'), snap.groups || []);
  $('#addRL').checked = snap.toRead;
  sheet.dupWarned = snap.dup;
  if (snap.inboxId) { sheet.inboxId = snap.inboxId; sheet.inboxPdf = snap.inboxPdf; ibAddPdfNote(); }
  sheetMsg(why, true);
}

$('#sheetForm').addEventListener('submit', ev => {
  ev.preventDefault();
  if (!sheet || $('#sheetSave').disabled) return;
  if (sheet.mode === 'pages') spGo('print'); else if (sheet.mode === 'ownstyle') ownSave(); else if (sheet.mode === 'edit') saveEdit(); else if (sheet.mode === 'forth') saveForth(); else if (sheet.mode === 'join') saveJoin(); else if (sheet.mode === 'grplink') saveGroupLink(); else if (sheet.mode === 'export') runExport(); else if (sheet.mode === 'export-save') saveExport(); else if (sheet.mode === 'help' || sheet.mode === 'msreport' || sheet.mode === 'newpapers' || sheet.mode === 'qr' || sheet.mode === 'waiting') closeSheet(); else if (sheet.mode === 'npfollow') saveFollow(); else if (sheet.mode === 'mscheck') runMsCheck(); else if (sheet.mode === 'msfix') runMsFix(); else if (sheet.mode === 'smart') saveSmart(); else if (sheet.mode === 'zotrev') zotApply(); else if (sheet.mode === 'pdfmatch') pmCreate(); else if (sheet.mode === 'pdfadd') { if (sheet.step === 'check') paGo(); else if (sheet.step === 'add') closeSheet(); } else if (sheet.mode === 'pdfleft') closeSheet(); else if (sheet.mode === 'bulk') saveBulk(); else if (sheet.mode === 'kwtidy') saveKwTidy(); else if (sheet.mode === 'linkch') saveLinkChapters(); else if (sheet.mode === 'trash' || sheet.mode === 'trashdel' || sheet.mode === 'trashkey') trSheetSave(); else if (sheet.mode === 'attachto') chAttachTo(); else if (sheet.mode === 'chpages') chAttachPages(); else if (sheet.mode === 'addpages') apSheetGo(); else if (sheet.mode === 'attach') { const a = sheet, mode = ($('#sheetBody').querySelector('[name=attachMode]:checked') || {}).value; closeSheet(); runAttach(a.entry, a.file, mode === 'replace'); } else saveAdd();
});
$('#sheetCancel').addEventListener('click', closeSheet);
$('#sheetBody').addEventListener('click', ev => { const x = ev.target.closest('[data-sheet-cancel]'); if (x && !x.disabled) closeSheet(); });
$('#sheetBody').addEventListener('click', ev => {
  const star = ev.target.closest('[data-star]');
  if (star) {
    const box = $('#starsEdit'), n = +star.dataset.star;
    const r = +box.dataset.rating === n ? 0 : n;
    box.dataset.rating = r;
    box.innerHTML = starButtons(r);
    return;
  }
  const x = ev.target.closest('.kw-chip button');
  if (x) { x.parentElement.remove(); kwsSheet(); return; }
  if (ev.target.closest('#doiGo')) fillFromBox();
  if (ev.target.closest('#bibPaste')) pasteIntoForm();
  if (ev.target.closest('#editDoiGo')) lookupIntoEdit();
});
$('#sheetBody').addEventListener('keydown', ev => {
  if (ev.target.id === 'kwInput') {
    if (kwSuggKey(ev)) return;
    if (ev.key === 'Enter' || ev.key === ',' || ev.key === ';') { ev.preventDefault(); addKeyword(kwSuggOn(ev.target) || ev.target.value); }
    else if (ev.key === 'Backspace' && !ev.target.value) { const chips = $('#kwEdit').querySelectorAll('.kw-chip'); if (chips.length) chips[chips.length - 1].remove(); }
  }
  if (ev.target.id === 'doiLookup' && ev.key === 'Enter') { ev.preventDefault(); fillFromBox(); }
});
// A BibTeX entry pasted into the DOI box fills in the form at once (with
// its line breaks, which a one-line box would drop).
// (And Cmd-V in Add, outside a box: into the DOI box, as if pasted
// there.)
document.addEventListener('paste', ev => {
  if (!sheet || sheet.mode !== 'add' || $('#sheet').hidden) return;
  const inBox = ev.target.id === 'doiLookup';
  if (!inBox && ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable="true"]')) return;
  const t = ev.clipboardData && ev.clipboardData.getData('text');
  if (!t || !t.trim()) return;
  if (looksLikeBibtex(t)) { ev.preventDefault(); tsClose(); fillFromBibtex(t); return; }
  if (inBox) return;
  ev.preventDefault();
  $('#doiLookup').value = t.trim().replace(/\s+/g, ' ');
  fillFromBox();
});
// With a tool on, PDF.js takes every copy, cut and paste in the page for
// its marks, and stops the browser's own: nothing could be pasted into a
// comment or notes, nor copied from them. It doesn't hear of one in a text
// field, or of words selected with no mark picked. (Here, after the paste
// above, which is Linden's own, and before PDF.js's, added when it loads.)
['copy', 'cut', 'paste'].forEach(k => document.addEventListener(k, ev => {
  if (!V.ui) return;
  const el = ev.target && (ev.target.nodeType === 3 ? ev.target.parentNode : ev.target);
  const field = !!(el && el.closest && el.closest('input, textarea, select, [contenteditable="true"]'));
  if (field || (k !== 'paste' && !getSelection().isCollapsed && !V.ui.hasSelection)) ev.stopImmediatePropagation();
}));
$('#sheetBody').addEventListener('input', ev => {
  if (ev.target.id === 'kwInput') kwSuggest(ev.target, [...$('#kwEdit').querySelectorAll('.kw-chip')].map(c => c.dataset.kw));
});
$('#sheetBody').addEventListener('focusout', ev => {
  if (ev.target.id === 'kwInput') setTimeout(() => { if (document.activeElement !== ev.target) kwSuggHide(ev.target); }, 250);
});
$('#sheetBody').addEventListener('change', ev => {
  if (ev.target.id === 'kwInput' && KEYWORDS.has(ev.target.value.trim())) addKeyword(ev.target.value);
  if (ev.target.id === 'addType') {
    const vals = sheetValues();
    sheet.absKeep = null;
    renderAddFields(vals);
  }
  if (ev.target.id === 'editType') editRetype();
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('#sheet').hidden && !$('#sheetCancel').disabled) closeSheet(); });
$('#addBtn').addEventListener('click', () => {
  // (Not after a long press, which showed its menu.)
  if (AB.long) { AB.long = false; return; }
  openAdd(undefined, addToInboxHere());
});
// (+ with the Inbox open in the library: adds to the Inbox.)
const addToInboxHere = () => state.group === 'inbox' && $('#viewer').hidden;
// On a touch screen, + held: Paste (a BibTeX entry, a DOI or ISBN, or a
// title, from the clipboard) or From a photo (the camera, or a photo
// chosen), each opening Add with that under way. (On a phone, + can be
// in the toolbar's More menu: held there, the same; see addHold.)
const AB = { t: 0, long: false, x: 0, y: 0 };
function closeAddMenu() { AH.hov = false; const m = $('#addMenu'); if (m) m.remove(); $('#addMore').setAttribute('aria-expanded', 'false'); }
function openAddMenu(btn) {
  closeAddMenu();
  btn = btn || $('#addBtn');
  if ($('#addBtn').hidden) return;
  const m = document.createElement('div');
  m.className = 'menu-list pdf-menu link-menu recent-menu add-menu';
  m.id = 'addMenu';
  m.setAttribute('role', 'menu');
  m.setAttribute('aria-label', 'Add a publication');
  // (With a book selected, a chapter of it too, named by its title.)
  const sel = state.selKey && BYKEY.get(state.selKey), book = !state.picking && isBook(sel) && !sel.ib ? sel : null;
  m.innerHTML = `<div class="menu-head">${addToInboxHere() ? 'Add to your Inbox' : 'Add a publication'}</div>` +
    (navigator.clipboard && navigator.clipboard.readText ? `<button type="button" role="menuitem" class="mi" data-add="paste">${ICON.paste}<span class="op-text"><span class="rc-title">Paste</span><span class="rc-sub">A BibTeX entry, DOI or title you copied</span></span></button>` : '') +
    `<button type="button" role="menuitem" class="mi" data-add="photo">${ICON.camera}<span class="op-text"><span class="rc-title">From a photo</span><span class="rc-sub">Take one, or choose one</span></span></button>` +
    (addToInboxHere()
      ? `<button type="button" role="menuitem" class="mi" data-add="library">${ICON.lib}<span class="op-text"><span class="rc-title">Add to library</span><span class="rc-sub">Straight into your .bib</span></span></button>`
      : `<button type="button" role="menuitem" class="mi" data-add="inbox">${ICON.inbox}<span class="op-text"><span class="rc-title">Add to Inbox</span><span class="rc-sub">To read and decide on, not in your library yet</span></span></button>`) +
    (gs ? `<button type="button" role="menuitem" class="mi" data-add="pdfs">${ICON.doc}<span class="op-text"><span class="rc-title">Add PDFs</span><span class="rc-sub">A folder, or several at once</span></span></button>` : '') +
    (book ? `<button type="button" role="menuitem" class="mi" data-add="chapter">${ICON.addChapter}<span class="op-text"><span class="rc-title">Add a chapter</span><span class="rc-sub">To ${esc(shortTitle(book.f.title || book.k))}</span></span></button>` : '');
  document.body.appendChild(m);
  $('#addMore').setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  m.addEventListener('pointerenter', () => clearTimeout(AH.hide));
  m.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') AH.hide = setTimeout(closeAddMenu, 250); });
  m.addEventListener('keydown', ev => {
    const items = [...m.querySelectorAll('[data-add]')], i = items.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') { ev.preventDefault(); items[Math.min(items.length - 1, i + 1)].focus(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (i > 0) items[i - 1].focus(); }
  });
  m.addEventListener('click', ev => {
    const b = ev.target.closest('[data-add]');
    if (!b) return;
    closeAddMenu();
    if (b.dataset.add === 'pdfs') { paOpen(); return; }
    if (b.dataset.add === 'chapter') { if (book) openAddChapter(book); return; }
    if (b.dataset.add === 'inbox' || b.dataset.add === 'library') { openAdd(undefined, b.dataset.add === 'inbox'); return; }
    if (b.dataset.add === 'paste') {
      // (Asked now, at the tap, as browsers require.)
      let read;
      try { read = navigator.clipboard.readText(); } catch (err) { read = Promise.reject(err); }
      read.catch(() => {});
      openAdd(undefined, addToInboxHere());
      pasteIntoForm(read);
    } else {
      openAdd(undefined, addToInboxHere());
      $('#photoIn').click();
    }
  });
}
// A + held (a finger or Pencil, not a mouse): its menu, under it; then
// AB.long, so the click that can follow the hold doesn't open Add too.
// (shown: what to do once it's held, as the More menu closing first.)
function addHold(btn, shown) {
  btn.addEventListener('pointerdown', ev => {
    if (ev.pointerType === 'mouse') return;
    AB.long = false;
    AB.x = ev.clientX; AB.y = ev.clientY;
    clearTimeout(AB.t);
    AB.t = setTimeout(() => {
      AB.long = true;
      const r = btn.getBoundingClientRect();
      if (shown) shown();
      openAddMenu({ getBoundingClientRect: () => r });
    }, 450);
  });
  btn.addEventListener('pointermove', ev => { if (ev.pointerType !== 'mouse' && Math.hypot(ev.clientX - AB.x, ev.clientY - AB.y) > 10) clearTimeout(AB.t); });
  ['pointerup', 'pointercancel'].forEach(n => btn.addEventListener(n, ev => { if (ev.pointerType !== 'mouse') clearTimeout(AB.t); }));
  btn.addEventListener('contextmenu', ev => { if (AB.long || $('#addMenu')) ev.preventDefault(); });
}
addHold($('#addBtn'));
// With a mouse or trackpad, the menu comes when the pointer rests on +,
// and goes once it has left both (as the open papers' list does); or Down
// on + from the keyboard. On a touch screen (an iPad or iPhone), a v
// beside + as well as holding it, as the open papers' button has.
const AH = { t: 0, hide: 0 };
// (Resting on + or its v, the same.)
[$('#addBtn'), $('#addMore')].forEach(b => b.addEventListener('pointerenter', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(AH.hide);
  if (!$('#addMenu')) { clearTimeout(AH.t); AH.t = setTimeout(() => { openAddMenu(); AH.hov = true; }, 350); }
}));
[$('#addBtn'), $('#addMore')].forEach(b => b.addEventListener('pointerleave', ev => {
  if (ev.pointerType !== 'mouse') return;
  clearTimeout(AH.t);
  AH.hide = setTimeout(closeAddMenu, 250);
}));
// (A click on + opens Add, so the menu resting on it brought goes; not the
// click that can follow a hold, which showed the menu.)
$('#addBtn').addEventListener('click', () => { clearTimeout(AH.t); if (!AB.long) closeAddMenu(); }, true);
$('#addBtn').addEventListener('keydown', ev => { if (ev.key === 'ArrowDown') { ev.preventDefault(); openAddMenu(); const first = $('#addMenu [data-add]'); if (first) first.focus(); } });
$('#addMore').addEventListener('click', ev => {
  clearTimeout(AH.t);
  // (Shown by resting the pointer here: a click keeps it, not shuts it.)
  if ($('#addMenu') && AH.hov) { AH.hov = false; return; }
  if ($('#addMenu')) { closeAddMenu(); return; }
  openAddMenu();
  if (ev.detail === 0) { const first = $('#addMenu [data-add]'); if (first) first.focus(); }
});
function addMoreShown() { $('#addMore').hidden = $('#addBtn').hidden; }
new MutationObserver(addMoreShown).observe($('#addBtn'), { attributes: true, attributeFilter: ['hidden'] });
coarseMQ.addEventListener('change', addMoreShown);
addMoreShown();
document.addEventListener('pointerdown', ev => { if ($('#addMenu') && !ev.target.closest('#addMenu, #addBtn, #addMore')) closeAddMenu(); }, true);
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('#addMenu')) { ev.stopPropagation(); closeAddMenu(); } }, true);
window.addEventListener('resize', closeAddMenu);



function setFields(e, set) {
  Object.keys(set).forEach(n => {
    const v = set[n];
    if (!v) { delete e.f[n]; if (e.r) delete e.r[n]; }
    else {
      const shown = AREA_FIELDS.has(n) ? v : shownValue(v);
      e.f[n] = shown;
      if (shown !== v) (e.r = e.r || {})[n] = v; else if (e.r) delete e.r[n];
    }
    if (n === 'author') { if (v) e.a = parseNamesLite(v); else delete e.a; }
    if (n === 'editor') { if (v) e.e = parseNamesLite(v); else delete e.e; }
  });
}


// Edits made with no connection, kept on this device until it's back (on
// GitHub Pages: server.js's window.liblandeOutbox), shown as made.
function overlayOffline(data) {
  const kept = window.liblandeOutbox ? window.liblandeOutbox() : [];
  if (!kept.length) return;
  const main = new Map(data.entries.filter(e => !e.ib).map(e => [e.k, e])), inbox = new Map(data.entries.filter(e => e.ib).map(e => [e.k, e]));
  kept.forEach(x => {
    const r = x.args[0] || {};
    // (Added, renamed and new groups first, in the order made.)
    if ((x.name === 'addToMain' || x.name === 'addToInbox') && !main.has(r.key) && !inbox.has(r.key)) {
      const e = newEntry(r.type, r.key, r.fields || {}, r.now, x.name === 'addToInbox');
      if (!x.soon || isOffline() || Date.now() - x.at > 60000) e.offline = true;
      data.entries.push(e);
      if (x.name === 'addToMain') regroup(data, r.key, r.groups || [], []);
      (x.name === 'addToInbox' ? inbox : main).set(r.key, e);
      return;
    }
    if (x.name === 'renameKey') {
      const e = main.get(r.key), to = String(r.newKey || '').trim();
      if (!e || !to || main.has(to)) return;
      e.k = to; e.offline = true;
      main.delete(r.key); main.set(to, e);
      (data.groups || []).forEach(g => { g.keys = g.keys.map(k => (k === r.key ? to : k)); });
      return;
    }
    if (x.name === 'createGroup') {
      if (!(data.groups || []).some(g => g.name === r.name)) (data.groups = data.groups || []).push({ name: r.name, keys: (r.keys || []).slice() });
      return;
    }
    if (x.name !== 'saveEntry') return;
    const e = (r.where === 'inbox' ? inbox : main).get(r.key);
    if (!e) return;
    if (!x.soon || isOffline() || Date.now() - x.at > 60000) e.offline = true;
    setFields(e, Object.assign({}, r.set || {}, r.modified ? { 'date-modified': r.modified } : {}));
    if (r.type) e.t = r.type;
    regroup(data, e.k, (r.groups && r.groups.add) || [], (r.groups && r.groups.remove) || []);
  });
}
// The cloud in the toolbars: offline (struck through), or changes kept
// on this device and waiting to go to Drive: library changes (server.js's
// outbox) and papers whose marks are kept here (JOURNAL). A tap says what
// that means.
async function netBadge() {
  NET.changes = (window.liblandeOutbox ? window.liblandeOutbox().length : 0) + Object.keys(INBOX.pending || {}).length;
  NET.pdfs = PDFUP.jobs.filter(j => !j.stuck).length;
  // (Edits just made, and PDFs, on their way.)
  NET.soon = !!(NET.changes + NET.pdfs) && !isOffline() && !Object.keys(INBOX.pending || {}).length && (window.liblandeOutbox ? window.liblandeOutbox() : []).every(x => x.soon && Date.now() - x.at < 60000);
  NET.stuck = (window.liblandeStuck ? window.liblandeStuck().length : 0) + PDFUP.jobs.filter(j => j.stuck).length;
  try { NET.papers = ((await JOURNAL.run('readonly', st => st.getAllKeys())) || []).filter(k => !String(k).startsWith('open:')).length; } catch (err) { NET.papers = 0; }
  netRender();
}
// The clouds as things are. The viewer's also says how the open paper's
// saving is going (it took over from a Save button): changes not yet on
// Drive (an arrow; a tap saves them now), saving (it pulses), saved (a
// tick, for a moment).
function netRender() {
  const off = isOffline(), n = NET.changes + NET.papers + (NET.pdfs || 0);
  document.querySelectorAll('[data-net]').forEach(b => {
    const viewer = b.id === 'vNetBadge', st = viewer && !$('#viewer').hidden ? NET.save : '';
    b.hidden = !gs || (!off && !n && !st && !NET.stuck);
    b.classList.toggle('off', off);
    // (Changes that couldn't be made: a mark on the cloud until they're seen to.)
    b.classList.toggle('attn', !!NET.stuck);
    ['unsaved', 'saving', 'saved'].forEach(c => b.classList.toggle(c, (st || (NET.soon && !NET.papers ? 'saving' : '')) === c && !off));
    b.querySelector('.net-n').textContent = n + (NET.stuck || 0) ? String(n + (NET.stuck || 0)) : '';
    b.title = st && !off ? saveText(st) : netText();
    b.setAttribute('aria-label', b.title);
  });
}
const saveText = st => st === 'saving' ? 'Saving this paper\u2019s marks to ' + STORE_NAME() + '\u2026' : st === 'saved' ? 'Saved to ' + STORE_NAME()
  : 'Not on ' + STORE_NAME() + ' yet. Tap to save now (\u2318S).';
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
function netText() {
  const parts = [NET.changes && plural(NET.changes, 'change to your library', 'changes to your library'), NET.pdfs && plural(NET.pdfs, 'PDF', 'PDFs'), NET.papers && 'marks on ' + plural(NET.papers, 'paper', 'papers')].filter(Boolean);
  const waiting = parts.length ? parts.join(' and ') + (NET.changes + NET.papers + (NET.pdfs || 0) === 1 && !NET.papers ? ' is' : ' are') + ' kept on this device' : '';
  if (isOffline()) return 'You\u2019re offline. ' + (waiting ? waiting.charAt(0).toUpperCase() + waiting.slice(1) + ', and go to ' + STORE_NAME() + ' when you\u2019re back online.' : 'Changes are kept here until you\u2019re online.');
  if (NET.soon && !NET.papers && !NET.stuck) return 'Saving ' + [NET.changes && plural(NET.changes, 'change', 'changes'), NET.pdfs && plural(NET.pdfs, 'PDF', 'PDFs')].filter(Boolean).join(' and ') + ' to ' + STORE_NAME() + '\u2026';
  const stuck = NET.stuck ? ' ' + plural(NET.stuck, 'change', 'changes') + ' couldn\u2019t be made: tap the cloud to see.' : '';
  return (waiting ? waiting.charAt(0).toUpperCase() + waiting.slice(1) + ', waiting for ' + STORE_NAME() + '.' : NET.stuck ? 'Everything else is saved to ' + STORE_NAME() + '.' : 'Everything is saved to ' + STORE_NAME() + '.') + stuck;
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-net]');
  if (!b) return;
  // (The viewer's, with changes to save and Drive there: save them now.)
  if (b.id === 'vNetBadge' && NET.save === 'unsaved' && !isOffline()) { saveMarkup().then(keptNote); return; }
  if (b.id === 'vNetBadge' && NET.save === 'saving') { toast(saveText(NET.save), 4000); return; }
  openWaiting();
});

/* ---- What's waiting for Google Drive, in one place */
// From the cloud: every change kept on this device for Drive (library
// changes, the Inbox, papers' marks), and those that couldn't be made
// (changed elsewhere meanwhile, say), each with what it was, why, and
// Try again, Copy (its content, never lost) or Discard.
const WT_NAMES = { saveEntry: 'Edit', addToMain: 'Added', createGroup: 'New group', readingOps: 'Reading list', renameKey: 'New cite key' };
function wtWhat(x) {
  const r = (x.args || [])[0] || {}, e = r.key && BYKEY.get(r.key), t = e ? '\u201c' + shortTitle(e.f.title || e.k) + '\u201d' : r.key ? r.key : '';
  if (x.name === 'saveEntry') {
    const fields = Object.keys(r.set || {}).filter(n => n !== 'date-modified').map(n => (FIELD_LABELS[n] || n).toLowerCase());
    const g = r.groups || {}, groups = (g.add || []).map(n => 'into ' + n).concat((g.remove || []).map(n => 'out of ' + n));
    return { title: t || 'A publication', what: fields.concat(groups).join(', ') || 'changes' };
  }
  if (x.name === 'addToMain') return { title: '\u201c' + shortTitle((r.fields && r.fields.title) || r.key || '') + '\u201d', what: 'added to your library' };
  if (x.name === 'createGroup') return { title: r.name || 'A group', what: 'a new group' + ((r.keys || []).length ? ', with ' + plural(r.keys.length, 'publication', 'publications') : '') };
  if (x.name === 'renameKey') return { title: t || r.key, what: 'cite key ' + r.key + ' \u2192 ' + r.newKey };
  if (x.name === 'readingOps') return { title: 'Your reading list', what: plural((r.ops || []).length, 'change', 'changes') };
  return { title: WT_NAMES[x.name] || x.name, what: '' };
}
async function wtPapers() {
  let keys = [];
  try { keys = ((await JOURNAL.run('readonly', st => st.getAllKeys())) || []).filter(k => typeof k === 'string' && !k.startsWith('open:')); } catch (err) { keys = []; }
  return keys.map(id => { const e = ENTRIES.find(x => (x.files || []).some(f => f.id === id)); return e ? '\u201c' + shortTitle(e.f.title || e.k) + '\u201d' : 'A paper'; });
}
// Changes that couldn't be made because the publication was changed
// elsewhere first: one row per publication and field (its last save),
// yours beside what's there now. Those already there are let go.
const wtClashed = x => x.name === 'saveEntry' && /changed since/i.test(x.reason || '');
const wtNorm = v => String(v || '').replace(/\s+/g, ' ').trim();
const wtShown = (f, v) => (f === 'annote' ? String(v || '').replace(/\\\{&\}|\\&/g, '&') : shownValue(String(v || '')));
// (A reason kept from before, naming another app: not shown so.)
const wtReason = t => String(t || '').replace(/\s*\((perhaps|say)[^)]*BibDesk[^)]*\)/gi, '');
function wtGroups(stuck) {
  const by = new Map();
  stuck.filter(wtClashed).sort((x, y) => (x.at || 0) - (y.at || 0)).forEach(x => {
    const r = x.args[0] || {}, e = r.where !== 'inbox' && BYKEY.get(r.key);
    if (!e) return;
    Object.keys(r.set || {}).filter(f => f !== 'date-modified').forEach(f => {
      const id = r.key + '\n' + f, g = by.get(id) || { key: r.key, where: r.where, field: f, n: 0 };
      Object.assign(g, { mine: r.set[f], at: x.at, n: g.n + 1, e, now: rawOf(e, f) });
      by.set(id, g);
    });
  });
  return [...by.values()];
}
// A field taken out of every kept change to that publication (one left
// with nothing to do goes).
function wtDropField(list, key, field) {
  return list.filter(x => {
    const r = (x.args || [])[0] || {};
    if (!wtClashed(x) || r.key !== key || !r.set || !(field in r.set)) return true;
    delete r.set[field];
    const g = r.groups || {};
    return Object.keys(r.set).some(f => f !== 'date-modified') || (g.add || []).length || (g.remove || []).length;
  });
}
// (Words in one and not the other, marked: <del> in yours, <ins> in
// what's there. Too long to compare: shown as they are.)
function wtDiff(a, b) {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/), n = A.length, m = B.length;
  if (n * m > 4e6) return { a: esc(a), b: esc(b), onlyMine: true };
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0, x = '', y = '', onlyMine = false;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { x += esc(A[i]); y += esc(B[j]); i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { y += /^\s+$/.test(B[j]) ? esc(B[j]) : '<ins>' + esc(B[j]) + '</ins>'; j++; }
    else { if (!/^\s+$/.test(A[i])) onlyMine = true; x += /^\s+$/.test(A[i]) ? esc(A[i]) : '<del>' + esc(A[i]) + '</del>'; i++; }
  }
  return { a: x, b: y, onlyMine };
}
const wtWhen = t => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
async function openWaiting() {
  if (sheet && sheet.mode !== 'waiting') { toast(netText(), 6000); return; }
  const was = sheet && sheet.mode === 'waiting' ? sheet : null;
  const out = window.liblandeOutbox ? window.liblandeOutbox() : [];
  let stuck = window.liblandeStuck ? window.liblandeStuck() : [];
  // (Already in the library: let go, and said.)
  let cleared = was ? was.cleared : 0;
  const same = window.liblandeSetStuck ? wtGroups(stuck).filter(g => wtNorm(g.mine) === wtNorm(g.now)) : [];
  same.forEach(g => { stuck = wtDropField(stuck, g.key, g.field); cleared++; });
  if (same.length) window.liblandeSetStuck(stuck);
  const rows = wtGroups(stuck), others = stuck.filter(x => !wtClashed(x) || !rows.some(g => g.key === (x.args[0] || {}).key));
  const papers = await wtPapers(), inbox = Object.keys(INBOX.pending || {}).length, off = isOffline();
  // (A reading-list change isn't tried again: sent late, it could undo a
  // newer one.)
  const retry = x => (x.name === 'readingOps' ? '' : `<button type="button" class="btn" data-wt-retry="${esc(x.id)}">Try again</button>`);
  const row = (x, s) => { const w = wtWhat(x); return `<li class="wt-row"><div class="wt-t"><b>${esc(w.title)}</b><span>${esc(w.what)}${x.at ? ' · ' + esc(ago(Math.round(x.at / 1000))) : ''}</span>` +
    (s && !wtClashed(x) ? `<span class="wt-why">${esc(wtReason(x.reason))}</span>` : '') + `</div>` +
    (s ? `<div class="wt-acts">${retry(x)}<button type="button" class="btn quiet" data-wt-copy="${esc(x.id)}">Copy</button><button type="button" class="btn quiet danger" data-wt-drop="${esc(x.id)}">Discard</button></div>` : '') + `</li>`; };
  const clash = (g, k) => {
    const d = wtDiff(wtShown(g.field, g.mine), wtShown(g.field, g.now)), label = (FIELD_LABELS[g.field] || g.field);
    return `<li class="wt-clash" data-wc="${k}"><b>“${esc(shortTitle(g.e.f.title || g.e.k))}”</b>` +
      `<div class="wt-meta">${esc(label)} · your change from ${esc(wtWhen(g.at))}${g.n > 1 ? ' (' + g.n + ' saves, the last shown)' : ''}</div>` +
      `<div class="wt-cmp"><div class="wt-box"><h4>Yours</h4><div>${d.a || '<i>empty</i>'}</div></div><div class="wt-box${d.onlyMine ? '' : ' pick'}"><h4>There now</h4><div>${d.b || '<i>empty</i>'}</div></div></div>` +
      (d.onlyMine ? '' : `<p class="wt-hint">${ICON.check}<span>What’s there now has all of yours, and more. Keeping it is probably right.</span></p>`) +
      `<div class="wt-acts"><button type="button" class="btn quiet" data-wc-copy>Copy yours</button><button type="button" class="btn" data-wc-mine>Use yours</button><button type="button" class="btn primary" data-wc-keep>Keep what’s there</button></div></li>`;
  };
  const pdfBad = PDFUP.jobs.filter(j => j.stuck), pdfOn = PDFUP.jobs.filter(j => !j.stuck);
  const pdfRow = j => `<li class="wt-row"><div class="wt-t"><b>\u201c${esc(shortTitle(j.title))}\u201d</b><span>${esc(j.name)}</span>${j.stuck ? `<span class="wt-why">${esc(j.stuck)}</span>` : ''}</div>` +
    (j.stuck ? `<div class="wt-acts"><button type="button" class="btn" data-wt-pdf="${esc(j.id)}">Try again</button><button type="button" class="btn quiet danger" data-wt-pdfdrop="${esc(j.id)}">Discard</button></div>` : '') + `</li>`;
  const only = rows.length + others.length && !pdfBad.length && !pdfOn.length && !out.length && !papers.length && !inbox;
  const n = rows.length + others.length;
  let h = only ? `<h2>${plural(n, 'change', 'changes')} not saved</h2>` : `<h2>Waiting for ${STORE_NAME()}</h2><p class="sheet-note">${esc(netText())}</p>`;
  if ((out.length || papers.length || inbox) && !off) h += `<p class="wt-send"><button type="button" class="btn primary" data-wt-send>Send now</button></p>`;
  if (rows.length) {
    if (!only) h += `<h3 class="wt-h attn">Not saved (${rows.length})</h3>`;
    h += `<p class="sheet-note">${rows.length === 1 ? 'This publication was' : 'These publications were'} changed somewhere else before your ${rows.length === 1 ? 'change' : 'changes'} reached ${STORE_NAME()}. ${rows.length === 1 ? 'Keep' : 'For each, keep'} what’s there or use yours.</p>` +
      (rows.length > 1 ? `<p class="wt-bulk"><button type="button" class="btn" data-wc-all>Keep what’s there for all</button></p>` : '') +
      `<ul class="wt-list">${rows.map(clash).join('')}</ul>`;
  }
  if (others.length) h += `<h3 class="wt-h attn">Couldn’t be made (${others.length})</h3><ul class="wt-list">${others.map(x => row(x, true)).join('')}</ul>`;
  if (cleared) h += `<p class="wt-cleared">${cleared === 1 ? '1 other was' : cleared + ' others were'} already in the library, so ${cleared === 1 ? 'it was' : 'they were'} cleared.</p>`;
  if (pdfBad.length) h += `<h3 class="wt-h attn">PDFs not saved (${pdfBad.length})</h3><ul class="wt-list">${pdfBad.map(pdfRow).join('')}</ul>`;
  if (pdfOn.length) h += `<h3 class="wt-h">PDFs on their way (${pdfOn.length})</h3><ul class="wt-list">${pdfOn.map(pdfRow).join('')}</ul>`;
  if (out.length) h += `<h3 class="wt-h">Changes to your library (${out.length})</h3><ul class="wt-list">${out.map(x => row(x, false)).join('')}</ul>`;
  if (papers.length) h += `<h3 class="wt-h">Marks kept on this device (${papers.length})</h3><ul class="wt-list">${papers.map(t => `<li class="wt-row"><div class="wt-t"><b>${esc(t)}</b><span>highlights and notes</span></div></li>`).join('')}</ul>`;
  if (inbox) h += `<h3 class="wt-h">Your Inbox</h3><ul class="wt-list"><li class="wt-row"><div class="wt-t"><b>${plural(inbox, 'change', 'changes')}</b><span>works added or removed</span></div></li></ul>`;
  if (!n && !pdfBad.length && !pdfOn.length && !out.length && !papers.length && !inbox) h += `<p class="wt-none">Nothing waiting: everything is on ${STORE_NAME()}.</p>`;
  const top = was && $('#sheetBody') ? $('#sheetBody').scrollTop : 0;
  if (was) { sheetBodyHTML(h); $('#sheetCancel').hidden = true; $('#sheetBody').scrollTop = top; } else { showSheet(h, 'Done'); $('#sheetCancel').hidden = true; }
  sheet = { mode: 'waiting', rows, cleared };
  // (Each box scrolled to where they differ.)
  $('#sheetBody').querySelectorAll('.wt-box > div').forEach(b => { const m = b.querySelector('ins,del'); if (m && b.scrollHeight > b.clientHeight) b.scrollTop = Math.max(0, m.offsetTop - b.offsetTop - 24); });
}
$('#sheetBody').addEventListener('click', async ev => {
  if (!sheet || sheet.mode !== 'waiting') return;
  const stuck = () => (window.liblandeStuck ? window.liblandeStuck() : []);
  const r = ev.target.closest('[data-wt-retry]'), c = ev.target.closest('[data-wt-copy]'), d = ev.target.closest('[data-wt-drop]');
  // (Drawn again when done, if it's still open.)
  const again = () => { netBadge(); if (sheet && sheet.mode === 'waiting') openWaiting(); };
  const li = ev.target.closest('[data-wc]'), g = li && sheet.rows[+li.dataset.wc];
  const send = ev.target.closest('[data-wt-send]');
  const pa = ev.target.closest('[data-wt-pdf]'), pd = ev.target.closest('[data-wt-pdfdrop]');
  if (pa) { pdfAgain(pa.dataset.wtPdf); return; }
  if (pd) { const j = PDFUP.jobs.find(x => x.id === pd.dataset.wtPdfdrop); if (j) await pdfDrop(j); pdfShown(); return; }
  if (ev.target.closest('[data-wc-all]')) {
    let list = stuck();
    sheet.rows.forEach(x => { list = wtDropField(list, x.key, x.field); });
    window.liblandeSetStuck(list);
    toast('Kept what’s there for ' + plural(sheet.rows.length, 'publication', 'publications') + '.', 4000);
    again();
  } else if (g && ev.target.closest('[data-wc-keep]')) {
    window.liblandeSetStuck(wtDropField(stuck(), g.key, g.field));
    again();
  } else if (g && ev.target.closest('[data-wc-copy]')) {
    copy(wtShown(g.field, g.mine), 'Copied your version');
  } else if (g && ev.target.closest('[data-wc-no]')) {
    again();
  } else if (g && ev.target.closest('[data-wc-mine]')) {
    if (isOffline()) { toast('This needs a connection.', 3000); return; }
    const b = ev.target.closest('[data-wc-mine]');
    // (Over something else: said what goes, and asked.)
    if (wtNorm(g.now) && b.dataset.sure !== '1') {
      const now = wtNorm(wtShown(g.field, g.now));
      li.querySelector('.wt-acts').outerHTML = `<div class="wt-sure"><p>Use yours? ${esc(FIELD_LABELS[g.field] || g.field)} will be your version from ${esc(wtWhen(g.at))}, and what’s there now (“${esc(now.length > 60 ? now.slice(0, 60) + '…' : now)}”) will be gone.</p>` +
        `<div class="wt-acts"><button type="button" class="btn quiet" data-wc-no>Cancel</button><button type="button" class="btn danger" data-wc-mine data-sure="1">Use yours</button></div></div>`;
      return;
    }
    b.disabled = true; b.textContent = 'Sending…';
    const id = 'u' + Date.now().toString(36);
    const list = wtDropField(stuck(), g.key, g.field).concat([{ id, name: 'saveEntry', at: Date.now(), reason: 'changed since',
      args: [{ where: g.where, key: g.key, set: { [g.field]: g.mine }, groups: { add: [], remove: [] }, modified: bibdeskTime(), backupName: fileTime() }] }]);
    window.liblandeSetStuck(list);
    await window.liblandeRetryStuck(id, true);
    afterWrite();
    again();
  } else if (send) {
    if (send.classList.contains('busy')) return;
    send.classList.add('busy'); send.disabled = true;
    await Promise.all([window.liblandeSendNow ? window.liblandeSendNow().catch(() => {}) : null, uploadKept(true), ibSend()]);
    again();
  } else if (r && window.liblandeRetryStuck) {
    if (isOffline()) { toast('This needs a connection.', 3000); return; }
    r.disabled = true; r.textContent = 'Sending…';
    await window.liblandeRetryStuck(r.dataset.wtRetry, false);
    again();
  } else if (c) {
    const x = stuck().find(y => y.id === c.dataset.wtCopy);
    if (x) { const w = wtWhat(x); copy(w.title + ': ' + w.what + '\n' + JSON.stringify(x.args && x.args[0], null, 2), 'Copied what the change was'); }
  } else if (d && window.liblandeDiscardStuck) {
    if (d.dataset.sure !== '1') { d.dataset.sure = '1'; d.textContent = 'Discard it'; return; }
    window.liblandeDiscardStuck(d.dataset.wtDrop);
    again();
  }
});
window.addEventListener('liblande-waiting', netBadge);
setInterval(() => { if (!document.hidden && gs) netBadge(); }, 20000);
// Back online: what was kept on this device has gone to Drive (or couldn't).
window.addEventListener('liblande-outbox', ev => {
  netBadge();
  const d = ev.detail || {}, n = d.late == null ? d.saved || 0 : d.late, failed = addedNot(d.failed || []);
  // (What each publication is now, for the next change to it.)
  Object.keys(d.hashes || {}).forEach(k => { const e = BYKEY.get(k); if (e && !e.ib) { e.h = d.hashes[k]; delete e.offline; } });
  if (d.stamp) lastBibStamp = d.stamp;
  if (d.gh) DATA.gh = d.gh;
  (d.done || []).forEach(id => { [WROTE, ADDED].forEach(list => { const i = list.findIndex(w => w.id === id); if (i >= 0) list.splice(i, 1); }); });
  if (failed.length) wroteNot(failed.flatMap(f => f.ids || []));
  let msg = n ? n + ' change' + (n === 1 ? '' : 's') + ' made offline ' + (n === 1 ? 'is' : 'are') + ' now saved to ' + STORE_NAME() + '.' : '';
  if (failed.length) {
    const who = failed.map(f => { const e = f.key && BYKEY.get(f.key); return e ? '\u201c' + (e.f.title || e.k) + '\u201d' : f.key; }).filter(Boolean);
    msg += (msg ? ' ' : '') + failed.length + ' couldn\u2019t be' + (who.length ? ' (' + who.slice(0, 3).join(', ') + (who.length > 3 ? '\u2026' : '') + ')' : '') + ': ' + wtReason(failed[0].reason);
  }
  if (msg) toast(msg, failed.length ? 10000 : 5000, failed.length ? { label: 'Show', run: openWaiting } : null);
  afterWrite();
});




/* ------------------------------------------------------------ selecting several */
// Select mode (the toolbar's Select button, or Cmd/Ctrl-click and
// Shift-click on a computer) picks several publications for export or
// copying. Picks are kept by cite key, so they survive searches and groups.
state.picking = false;
state.picked = new Set();
state.anchor = null;
const pickedEntries = () => Array.from(state.picked).map(k => BYKEY.get(k)).filter(Boolean);

function setPicking(on, seedKey) {
  // (Not in the Inbox: its works aren't in the library, to be grouped.)
  if (on && (state.group === 'inbox' || state.group === 'trash')) { toast('Here, choose one at a time.', 2600); return; }
  state.picking = on;
  if (!on) state.picked.clear();
  else if (seedKey) state.picked.add(seedKey);
  state.anchor = null;
  app.classList.toggle('picking', on);
  paint();
  renderPickBar();
  renderDetail();
}
function togglePick(i, range) {
  const e = state.view[i];
  if (!e) return;
  if (range && state.anchor != null && state.view[state.anchor]) {
    const a = Math.min(state.anchor, i), b = Math.max(state.anchor, i);
    for (let j = a; j <= b; j++) state.picked.add(state.view[j].k);
  } else if (state.picked.has(e.k)) {
    state.picked.delete(e.k);
  } else {
    state.picked.add(e.k);
  }
  state.anchor = i;
  if (!phoneMQ.matches) state.selKey = e.k;
  paint();
  renderPickBar();
  renderDetail();
}
function renderPickBar() {
  const btn = $('#selectBtn');
  btn.classList.toggle('on', state.picking);
  btn.setAttribute('aria-pressed', String(state.picking));
  fitToolbar();
  btn.title = state.picking ? 'Done selecting' : 'Select several';
  const bar = $('#pickBar');
  bar.hidden = !state.picking;
  if (!state.picking) return;
  $('#listwrap').style.setProperty('--pick-bottom', ($('.status').offsetHeight + 8) + 'px');
  const n = state.picked.size;
  bar.querySelector('.pick-count').textContent = n ? n + ' selected' : 'Tap publications to select them';
  $('#pickNone').hidden = !n;
  $('#pickExport').hidden = !n || !gs;
  $('#pickBulk').hidden = $('#pickRL').hidden = !n || !gs;
  $('#pickJoin').hidden = !(gs && n >= 2 && pickedEntries().every(x => !x.ib));
}
const SHOW_REFS = 200, SIDE_PDFS = 24;
// Join: a merge, one branch curving into another (Copy has the two pages).
const JOIN_ICON = '<svg class="i" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 7v10"/><path d="M6 7c0 4 4 5 10 5"/></svg>';
// Several selected: the buttons on one row, with their names while they
// fit, then just icons (all but Export's, then all).
function fitSelActs() {
  const a = detailEl.querySelector('.sel-acts');
  if (!a) return;
  a.classList.remove('icons', 'icons-all');
  if (a.scrollWidth > a.clientWidth + 1) a.classList.add('icons');
  if (a.scrollWidth > a.clientWidth + 1) a.classList.add('icons-all');
}
function selectionHTML() {
  const list = pickedEntries();
  const withPdf = list.filter(e => (e.files || []).some(f => f.id)).length;
  const n = list.length;
  // (Wide: their PDFs beside, small, each opening its paper; at most SIDE_PDFS.)
  const pdfs = [];
  list.forEach(e => (e.files || []).forEach((fl, j) => { if (fl.id) pdfs.push([e, fl, j]); }));
  const side = detailWide() && pdfs.length ? `<aside class="d-side sel-side"><div class="sel-thumbs">` +
    pdfs.slice(0, SIDE_PDFS).map(([e, fl, j]) => `<button type="button" class="thumb" data-read-key="${esc(e.k)}" data-read="${j}" title="Read ${esc(fl.n)}">${thumbBox(fl.id)}<span class="thumb-name">${esc(fl.n.replace(/\.pdf$/i, ''))}</span></button>`).join('') +
    `</div>` + (pdfs.length > SIDE_PDFS ? `<p class="d-venue">and ${(pdfs.length - SIDE_PDFS).toLocaleString()} more</p>` : '') + `</aside>` : '';
  return (side ? `<div class="d-two">` : '') + `<div class="d-inner"><div class="d-kicker"><span class="d-type">Selection</span></div>` +
    `<h1 class="d-title">${n} publication${n === 1 ? '' : 's'} selected</h1>` +
    `<p class="d-venue">${withPdf} of them ${withPdf === 1 ? 'has' : 'have'} a PDF in ${STORE_NAME()}.</p>` +
    `<div class="actions sel-acts">` + (gs ? `<button type="button" class="btn primary" data-export title="Share: to ${STORE_NAME()}, this device, or another app">${ICON.share}<span>Share</span></button>` : '') +
    (gs && n >= 2 && list.every(x => !x.ib) ? `<button type="button" class="btn" data-join title="Join as versions of one" aria-label="Join as versions of one">${JOIN_ICON}<span>Join</span></button>` : '') +
    (gs ? `<button type="button" class="btn" data-bulk title="Keywords and groups" aria-label="Keywords and groups">${ICON.tag}<span>Keywords</span></button>` +
      `<button type="button" class="btn" data-bulk-rl title="Add to reading list" aria-label="Add to reading list">${ICON.bookmark}<span>Reading list</span></button>` : '') +
    (gs && list.every(x => !x.ib) ? `<button type="button" class="btn" data-trash-sel title="Move the selected to the Trash" aria-label="Move to Trash">${ICON.trash}<span>Move to Trash\u2026</span></button>` : '') +
    (gs && LIBS.list.length && list.some(x => !x.ib) ? `<button type="button" class="btn" data-copy-lib-sel title="Copy to another library" aria-label="Copy to another library">${ICON.lib}<span>Library</span></button>` : '') +
    `<details class="menu"><summary class="btn" title="Copy the citations" aria-label="Copy the citations">${ICON.copy}<span>Copy</span>${ICON.chev}</summary>` +
    `<div class="menu-list" role="menu"><button type="button" role="menuitem" class="mi" data-copy-sel="bibtex">${ICON.bib}<span>BibTeX</span><kbd>${esc(keyHint('copyBib'))}</kbd></button>` +
    `<button type="button" role="menuitem" class="mi" data-copy-sel="apa">${ICON.apa}<span>References <small class="mi-style" data-cite-label>${esc(citeShort())}</small></span><kbd>${esc(keyHint('copyApa'))}</kbd></button>` +
    `<button type="button" role="menuitem" class="mi" data-copy-sel="short">${ICON.intext}<span>In-text <small class="mi-style" data-cite-label>${esc(citeShort())}</small></span><kbd>${esc(keyHint('copyShort'))}</kbd></button>` +
    `<button type="button" role="menuitem" class="mi" data-copy-sel="qr">${ICON.qr}<span>QR code\u2026</span></button></div></details>` +
    `<button type="button" class="btn" data-pick-clear title="${coarseMQ.matches ? 'Clear the selection' : 'Clear the selection and stop selecting'}" aria-label="Clear selection">${ICON.x}<span>Clear</span></button>` + `</div>` +
    `<section class="d-sec"><h3>References (${esc(citeShort())})</h3><div class="apa-refs">` +
    citeList(list.slice(0, 400)).slice(0, SHOW_REFS).map(r => `<p>${r.html}</p>`).join('') +
    (n > SHOW_REFS ? `<p class="d-venue">and ${(n - SHOW_REFS).toLocaleString()} more. Copy and Share include them all.</p>` : '') +
    `</div></section></div>` + (side ? side + `</div>` : '');
}


/* ---- many publications changed at once: keywords, groups, reading list */
// For the publications selected: keywords taken off all of them (a tap on
// one) or added to all; a chip for each group they're in, as in Edit, with
// how many of them if not all (left as they are, unless it's tapped or
// taken off). One save to the .bib, one backup.
function openBulk() {
  const list = pickedEntries().filter(e => !e.ib), n = list.length;
  if (!n) { toast('Publications in your inbox can\u2019t be changed together. Move them into your library first.', 4000); return; }
  const kws = new Map();
  list.forEach(e => e.kw.forEach(k => kws.set(k, (kws.get(k) || 0) + 1)));
  const rg = readingGroup(), groups = GROUPS.filter(g => g !== rg).map(g => ({ name: g.name, c: list.filter(e => g.items.includes(e)).length })).filter(g => g.c);
  sheet = { mode: 'bulk', list, groups: groups.map(g => g.name) };
  showSheet(`<h2>Change ${n} publication${n === 1 ? '' : 's'}</h2>` +
    `<div class="fld"><label>Keywords</label>` +
    (kws.size ? `<p class="sheet-note">Tap a keyword to take it off all of them.</p><div class="bulk-kws">` +
      [...kws].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, c]) =>
        `<button type="button" class="chip bulk-kw" data-kw="${esc(k)}" aria-pressed="false">${esc(k)}<span class="bulk-n">${c === n ? 'all' : c + '/' + n}</span></button>`).join('') + `</div>` : '') +
    `<input id="bulkKwAdd" type="text" placeholder="Add keywords to all (comma-separated)" autocomplete="off"></div>` +
    `<div class="fld"><label for="bulkGrpIn">Groups</label>` +
    (groups.some(g => g.c < n) ? `<p class="sheet-note">A number means only some are in that group. Tap its name to put them all in.</p>` : '') +
    groupEditor('id="bulkGrp"', 'id="bulkGrpIn"') + `</div>`, 'Save');
  grpWire($('#bulkGrp'), groups.filter(g => g.c === n).map(g => g.name), libGroupNames, () => (rg ? [rg.name] : []));
  $('#bulkGrpIn').insertAdjacentHTML('beforebegin', groups.filter(g => g.c < n).map(g => grpPart(g.name, g.c, n)).join(''));
}
$('#sheetBody').addEventListener('click', ev => {
  const k = sheet && sheet.mode === 'bulk' && ev.target.closest('.bulk-kw');
  if (k) { const off = k.getAttribute('aria-pressed') !== 'true'; k.setAttribute('aria-pressed', String(off)); k.classList.toggle('off', off); }
});
async function saveBulk() {
  const s = sheet, body = $('#sheetBody');
  const drop = new Set([...body.querySelectorAll('.bulk-kw.off')].map(b => b.dataset.kw));
  const more = $('#bulkKwAdd').value.split(/[,;]/).map(x => x.trim()).filter(Boolean);
  // (Chosen: all of them in it. Its chip gone: all out. A number still on
  // it: left as they are.)
  const gAdd = grpList($('#bulkGrp')), some = [...body.querySelectorAll('.grp-pick.part')].map(c => c.dataset.grp);
  const gRemove = s.groups.filter(g => !gAdd.includes(g) && !some.includes(g)), badG = badGroupName(gAdd);
  if (badG) { sheetMsg(BAD_GROUP(badG), true); return; }
  const inGroup = (name, e) => { const g = GROUPS.find(x => x.name === name); return !!g && g.items.includes(e); };
  const todo = s.list.map(e => {
    const raw = rawOf(e, 'keywords'), have = splitKw(raw), next = have.filter(k => !drop.has(k));
    more.forEach(k => { if (next.indexOf(k) < 0) next.push(k); });
    const set = next.join('\u0001') !== have.join('\u0001') ? { keywords: next.join(/,/.test(raw) && !/;/.test(raw) ? ', ' : '; ') } : {};
    return { e, set, add: gAdd.filter(n => !inGroup(n, e)), remove: gRemove.filter(n => inGroup(n, e)) };
  }).filter(x => Object.keys(x.set).length || x.add.length || x.remove.length);
  if (!todo.length) { closeSheet(); return; }
  sheetBusy(true);
  const t0 = Date.now();
  let step = '';
  const tell = () => { if (step && sheet === s) sheetMsg(step + '\u2026 (' + Math.round((Date.now() - t0) / 1000) + ' s)'); };
  const clock = setInterval(tell, 1000);
  try {
    const now = bibdeskTime();
    const res = await callServer('saveEntries', { items: todo.map(x => ({ key: x.e.k, set: x.set, groups: { add: x.add, remove: x.remove }, expectHash: x.e.h || null })),
      modified: now, backupName: fileTime(), onStep: t => { step = t; tell(); } });
    if (res.stamp) lastBibStamp = res.stamp;
    if (res.gh) DATA.gh = res.gh;
    let done = 0;
    todo.forEach(x => {
      if (!res.hashes[x.e.k]) return;
      x.e.h = res.hashes[x.e.k];
      if (Object.keys(x.set).length) setFields(x.e, Object.assign({}, x.set, { 'date-modified': now }));
      x.add.forEach(name => {
        let g = (DATA.groups || []).find(y => y.name === name);
        if (!g) { g = { name, keys: [] }; (DATA.groups = DATA.groups || []).push(g); }
        if (g.keys.indexOf(x.e.k) < 0) g.keys.push(x.e.k);
      });
      (DATA.groups || []).forEach(g => { if (x.remove.indexOf(g.name) >= 0) g.keys = g.keys.filter(k => k !== x.e.k); });
      done++;
    });
    init(DATA, true);
    afterWrite();
    closeSheet();
    const skipped = res.skipped || [];
    toast('Changed ' + done + ' publication' + (done === 1 ? '' : 's') + (skipped.length ? '; ' + skipped.length + ' left as they were (changed elsewhere since Linden read them)' : ''), skipped.length ? 7000 : 4000);
  } catch (err) {
    if (sheet === s) sheetMsg(errText(err), true);
  } finally {
    clearInterval(clock);
    if (sheet === s) sheetBusy(false);
  }
}
function bulkReading() {
  const list = pickedEntries().filter(e => !RL.has(e.k));
  if (!list.length) { toast('They\u2019re all on your reading list already', 2500); return; }
  let next = 0;
  list.forEach(e => { const l = upNextCount() < UP_NEXT ? 'next' : 'later'; if (l === 'next') next++; rlOp({ op: 'add', key: e.k, list: l }); });
  toast('Added ' + list.length + ' to your reading list' + (next === list.length ? ', in Up next' : next ? ': ' + next + ' in Up next, ' + (list.length - next) + ' in Later' : ', in Later'), 3000);
}

/* ------------------------------------------------------------ forthcoming: updates */
/* ---- saved searches: groups that fill themselves */
// Kept with your preferences ({at, list: [{name, q}]}), so your other
// devices have them too.
const SMART = store.get('smart', { at: 0, list: [] });
function smartSave() {
  SMART.at = Date.now();
  store.set('smart', SMART);
  if (gs && SYNC.smart) sendPrefs({ smart: SMART });
  renderGroups();
}
function smartMerge(prefs) {
  const x = SYNC.smart && prefs && prefs.smart;
  if (x && x.at > SMART.at) { SMART.at = x.at; SMART.list = x.list || []; store.set('smart', SMART); }
}
function renderSmartBar() {
  const bar = $('#smartBar'), x = state.group.startsWith('q:') && SMART.list.find(y => y.name === state.group.slice(2));
  bar.hidden = !x;
  if (x) bar.querySelector('.rl-count').innerHTML = `${ICON.search}<code>${esc(x.q)}</code>`;
}
// Saving a search, or changing one: its name and what it searches for.
function openSmart(x) {
  sheet = { mode: 'smart', was: x ? x.name : null };
  showSheet(`<h2>${x ? 'Change the saved search' : 'Save this search'}</h2>` +
    `<p class="sheet-note">A saved search is a group in the sidebar that fills itself: whatever matches, now and later.</p>` +
    `<div class="fld"><label for="smartName">Name</label><input id="smartName" type="text" value="${esc(x ? x.name : state.q.trim())}"></div>` +
    `<div class="fld"><label for="smartQ">Search for</label><input id="smartQ" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(x ? x.q : state.q.trim())}"></div>` +
    `<p class="sheet-note">Fields: <code>author:lee</code> <code>year:2020-2024</code> <code>kw:perception</code> <code>journal:mind</code> <code>type:book</code> <code>has:pdf</code> <code>is:unread</code>. <code>\u2212word</code> leaves out; <code>"quotes"</code> match whole words.</p>`, x ? 'Save' : 'Save search');
  $('#smartName').focus();
}
function saveSmart() {
  const name = $('#smartName').value.trim(), q = $('#smartQ').value.trim(), was = sheet.was;
  if (!name || !q) { sheetMsg('Give it a name and something to search for.', true); return; }
  if (name !== was && SMART.list.some(x => x.name === name)) { sheetMsg('There\u2019s already a saved search called \u201c' + name + '\u201d.', true); return; }
  const i = SMART.list.findIndex(x => x.name === was), item = { name, q };
  if (i >= 0) SMART.list[i] = item; else SMART.list.push(item);
  closeSheet();
  smartSave();
  $('#q').value = ''; state.q = '';
  setGroup('q:' + name);
}
$('#searchSave').addEventListener('click', () => openSmart(null));
$('#smartEdit').addEventListener('click', () => { const x = SMART.list.find(y => y.name === state.group.slice(2)); if (x) openSmart(x); });
$('#smartDel').addEventListener('click', () => {
  const i = SMART.list.findIndex(y => y.name === state.group.slice(2));
  if (i < 0) return;
  const [x] = SMART.list.splice(i, 1);
  smartSave();
  setGroup('all');
  toast('Deleted the saved search \u201c' + x.name + '\u201d', 6000, { label: 'Undo', run: () => { SMART.list.splice(i, 0, x); smartSave(); setGroup('q:' + x.name); } });
});
function renderForthBar() {
  const bar = $('#forthBar');
  bar.hidden = !(gs && state.group === 'forth');
  if (bar.hidden) return;
  const n = groupItems('forth').length;
  bar.querySelector('.rl-count').textContent = n ? n + ' forthcoming or not yet in an issue' : 'Nothing forthcoming';
  $('#forthCheck').hidden = !n;
}
$('#forthCheck').addEventListener('click', () => checkForthcoming());
$('#pickJoin').addEventListener('click', () => openJoin(pickedEntries()));
$('#pickBulk').addEventListener('click', () => openBulk());
$('#pickRL').addEventListener('click', () => bulkReading());
// What Crossref has on a publication: by its DOI, or else by its title
// and first author (only a match of the same title counts).
const CROSSREF = 'https:\/\/api.crossref.org/works';
const plainTitle = t => norm(String(t || '')).replace(/[^a-z0-9]+/g, '');
// Crossref turns away requests that come too fast (429, "too many"):
// then a wait, longer each time, or as long as it asks, and again.
async function crossrefGet(url) {
  for (let n = 0; ; n++) {
    const r = await fetch(url);
    if (r.status !== 429 || n >= 5) return r;
    const asked = parseFloat(r.headers.get('Retry-After'));
    await new Promise(ok => setTimeout(ok, asked > 0 ? Math.min(asked, 30) * 1000 : 1000 * 2 ** n));
  }
}
async function crossrefFor(e) {
  const doi = String(e.f.doi || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org[/]/i, '').replace(/^doi:\s*/i, '');
  if (/^10\.\S+[/]\S+$/.test(doi)) {
    const r = await crossrefGet(CROSSREF + '/' + doi.split('/').map(encodeURIComponent).join('/'));
    if (r.ok) return (await r.json()).message;
    if (r.status !== 404) throw new Error('Crossref answered ' + r.status);
  }
  if (!e.f.title) return null;
  const who = ((e.a && e.a[0]) || [''])[0];
  const r = await crossrefGet(CROSSREF + '?rows=5&query.bibliographic=' + encodeURIComponent(e.f.title) + (who ? '&query.author=' + encodeURIComponent(who) : ''));
  if (!r.ok) throw new Error('Crossref answered ' + r.status);
  const want = plainTitle(e.f.title);
  return ((await r.json()).message.items || []).find(w => plainTitle((w.title || [])[0]) === want) || null;
}
// The changes Crossref suggests: [{n, from, to, on}], on = ticked to start
// with. Only empty fields are filled, and a "forthcoming" year; another
// year is offered unticked (Crossref's can be the online-first year).
function forthChanges(e, w) {
  const f = e.f, out = [];
  const inIssue = !!(w.volume || w.page);
  const parts = ((inIssue && (w['published-print'] || w.issued)) || w['published-online'] || w.issued || {})['date-parts'];
  const year = parts && parts[0] && parts[0][0] ? String(parts[0][0]) : '';
  const month = parts && parts[0] && parts[0][1] ? MONTH_ABBR[parts[0][1] - 1] : '';
  // (Crossref's text can have HTML's codes, as "&amp;": the characters.)
  const clean = v => { let s = String(v || ''); if (/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/i.test(s)) { const t = document.createElement('textarea'); t.innerHTML = s; s = t.value; } return s.replace(/[{}]/g, '').trim(); };
  const add = (n, to, on) => { to = clean(to); if (to && to !== (f[n] || '')) out.push({ n, from: f[n] || '', to, on }); };
  if (inIssue && year) {
    const forth = !f.year || FORTH_RE.test(f.year);
    if (forth || f.year !== year) add('year', year, forth);
    if (!f.volume) add('volume', w.volume, true);
    if (!f.number) add('number', w.issue, true);
    if (!f.pages && w.page) add('pages', String(w.page).replace(/-/g, '--'), true);
    if (!f.month && month) add('month', month, true);
  }
  if (!f.doi) add('doi', w.DOI, true);
  if (e.t === 'article' && !f.journal) add('journal', (w['container-title'] || [])[0], true);
  return { changes: out, inIssue };
}
async function checkForthcoming() {
  const list = groupItems('forth').slice(0, 60);
  if (!list.length) return;
  const found = [], none = [], failed = [];
  toast('Asking Crossref about ' + list.length + ' publication' + (list.length === 1 ? '' : 's') + '\u2026', 0);
  // (One at a time: Crossref turns away several at once.)
  for (const e of list) {
    try {
      const w = await crossrefFor(e);
      const c = w ? forthChanges(e, w) : null;
      if (c && c.changes.length) found.push({ e, changes: c.changes, inIssue: c.inIssue }); else none.push(e);
    } catch (err) { failed.push(e); }
    toast('Asking Crossref\u2026 (' + (found.length + none.length + failed.length) + ' of ' + list.length + ')', 0);
  }
  toast('', 1);
  found.sort((a, b) => cmpStr(a.e.f.title || a.e.k, b.e.f.title || b.e.k));
  sheet = { mode: 'forth', found };
  const label = n => FIELD_LABELS[n] || n;
  showSheet(`<h2>Updates from Crossref</h2>` +
    (found.length ? `<p class="sheet-note">Only empty fields are filled. A different year is unticked: Crossref\u2019s may be the online date.</p>` +
      found.map((x, j) => `<div class="fu-item"><div class="fu-title">${esc(x.e.f.title || x.e.k)} <span class="fu-who">${esc(x.e.authorsShort || '')}${x.inIssue ? '' : ' \u00b7 not in an issue yet'}</span></div>` +
        x.changes.map((c, k) => `<label class="check"><input type="checkbox" data-fu="${j}:${k}"${c.on ? ' checked' : ''}> ${esc(label(c.n))}: ${c.from ? `<s>${esc(c.from)}</s> \u2192 ` : ''}${esc(c.to)}</label>`).join('') + `</div>`).join('')
      : `<p class="sheet-note">Crossref has nothing new on any of them yet.</p>`) +
    (none.length ? `<details class="fu-none"><summary>No update yet (${none.length})</summary>${none.map(e => `<p>${esc(e.f.title || e.k)}</p>`).join('')}</details>` : '') +
    (failed.length ? `<p class="sheet-note">Crossref couldn\u2019t be asked about ${failed.length}. Try again later.</p>` : ''),
    found.length ? 'Save' : 'Done');
  if (!found.length) $('#sheetCancel').hidden = true;
}
async function saveForth() {
  const s = sheet;
  if (!s.found.length) { closeSheet(); return; }
  const todo = s.found.map((x, j) => {
    const set = {};
    x.changes.forEach((c, k) => { const b = $('#sheetBody').querySelector(`[data-fu="${j}:${k}"]`); if (b && b.checked) set[c.n] = c.to; });
    return { e: x.e, set };
  }).filter(x => Object.keys(x.set).length);
  if (!todo.length) { closeSheet(); return; }
  sheetBusy(true);
  let done = 0;
  try {
    // Straight to the .bib: all of them in one save.
    {
      sheetMsg('Saving ' + todo.length + ' update' + (todo.length === 1 ? '' : 's') + ' to ' + DATA.source + '\u2026');
      const now = bibdeskTime();
      // (Each step shows as it starts, with the time so far: a slow one
      // can be seen, and named.)
      const t0 = Date.now();
      let step = '';
      const tell = () => { if (step && sheet === s) sheetMsg(step + '\u2026 (' + Math.round((Date.now() - t0) / 1000) + ' s)'); };
      const clock = setInterval(tell, 1000);
      let res;
      try {
        res = await callServer('saveEntries', { items: todo.map(x => ({ key: x.e.k, set: x.set, expectHash: x.e.h || null })), modified: now, backupName: fileTime(),
          onStep: t => { step = t; tell(); } });
      } finally { clearInterval(clock); }
      if (res.stamp) lastBibStamp = res.stamp;
      todo.forEach(x => {
        if (!res.hashes[x.e.k]) return;
        x.e.h = res.hashes[x.e.k];
        setFields(x.e, Object.assign({}, x.set, { 'date-modified': now }));
        done++;
      });
      init(DATA, true);
      afterWrite();
      closeSheet();
      const skipped = res.skipped || [];
      toast('Updated ' + done + ' publication' + (done === 1 ? '' : 's') +
        (skipped.length ? '; ' + skipped.length + ' left as they were (changed elsewhere since Linden read them)' : ''), skipped.length ? 7000 : 4000);
      return;
    }
    for (const x of todo) {
      sheetMsg('Saving ' + (++done) + ' of ' + todo.length + '\u2026');
      await writeEdit(x.e, x.set, [], []);
    }
    closeSheet();
    toast('Updated ' + todo.length + ' publication' + (todo.length === 1 ? '' : 's'), 4000);
  } catch (err) {
    sheetMsg((done ? 'Saved ' + (done - 1) + '; then: ' : '') + errText(err), true);
  } finally {
    if (sheet === s) sheetBusy(false);
  }
}

/* ------------------------------------------------------------ cite keys */
// The cite key, changed in place: Return saves, Esc or leaving cancels.
function editKey(e) {
  const btn = detailEl.querySelector('.citekey-box') || detailEl.querySelector('.citekey');
  if (!btn) return;
  const input = document.createElement('input');
  input.className = 'citekey-input';
  input.value = e.k;
  input.setAttribute('aria-label', 'New cite key');
  input.autocapitalize = 'off'; input.spellcheck = false;
  btn.replaceWith(input);
  const ren = detailEl.querySelector('[data-rename]');
  if (ren) ren.hidden = true;
  input.focus(); input.select();
  let over = false;
  const finish = go => {
    if (over) return;
    over = true;
    if (go && input.value.trim() && input.value.trim() !== e.k) renameEntry(e, input.value.trim()); else renderDetail();
  };
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(false));
}
// Why a cite key won't do ('' if it will).
function keyProblem(k, e) {
  if (!k) return 'A publication needs a cite key.';
  if (/[\s,{}()"#%'=\\~]/.test(k)) return 'A cite key can\u2019t have spaces or any of , { } ( ) " # % \' = \\ ~ in it.';
  const other = ENTRIES.find(x => x !== e && x.k.toLowerCase() === k.toLowerCase());
  if (other) return k + ' is already the cite key of \u201c' + (other.f.title || other.k) + '\u201d.';
  return '';
}
async function renameEntry(e, newKey) {
  const old = e.k, why = keyProblem(newKey, e);
  if (why) { toast(why, 5000, null, false, 'problem'); renderDetail(); return; }
  toast('Changing the cite key\u2026', 0);
  try {
    renameSaid(old, newKey, await renameCore(e, newKey));
  } catch (err) {
    toast('Couldn\u2019t change the cite key: ' + errText(err), 6000);
    renderDetail();
  }
}
function renameSaid(old, newKey, res) {
  toast('Cite key changed to ' + newKey + (res.queued ? ' on this device; it goes to ' + DATA.source + ' when you\u2019re back online.' : '.') + ' Documents that cite ' + old + ' need the new key.', 7000);
  if (!res.queued) afterWrite();
}
// The new key, in the .bib and here too: the entry, its groups, links to
// it, what was viewed. Throws if it couldn't.
async function renameCore(e, newKey) {
  const old = e.k;
  {
    const res = await callServer('renameKey', { key: old, newKey, expectHash: e.h || null, backupName: fileTime() });
    e.k = newKey; e.h = res.hash;
    pdfRekey(old, newKey);
    rvLibRekey(old, newKey);
    if (res.gh) DATA.gh = res.gh;
    (DATA.groups || []).forEach(g => { g.keys = g.keys.map(k => (k === old ? newKey : k)); });
    ENTRIES.forEach(x => ['crossref', 'related', 'versionof'].forEach(n => {
      [x.f, x.r].forEach(o => { if (o && o[n]) o[n] = o[n].split(',').map(k => (k.trim() === old ? newKey : k)).join(','); });
    }));
    RECENT.seen.forEach(x => { if (x[0] === old) x[0] = newKey; });
    store.set('recentSeen', RECENT.seen);
    const pairs = [...NOT_DUPS].map(p => p.split('|').map(k => (k === old ? newKey : k))).map(([a, b]) => pairOf(a, b));
    NOT_DUPS.clear(); pairs.forEach(p => NOT_DUPS.add(p)); store.set('notDups', [...NOT_DUPS]);
    sendPrefs(SYNC.recent ? { recentSeen: RECENT.seen.slice(0, 100), notDups: [...NOT_DUPS] } : { notDups: [...NOT_DUPS] });
    if (res.reading) setReading(res.reading);
    if (state.selKey === old) state.selKey = newKey;
    if (res.queued) e.offline = true;
    init(DATA, true);
    return res;
  }
}

/* ------------------------------------------------------------ versions: joining */
/* ------------------------------------------------------------ chapters */
// A chapter added from its book (Add chapter... in the book's details): the
// chapter's type, the book's title, editors (or, for a book by one author,
// its author), publisher, place, year, ISBN and series filled in, and the
// link to the book (crossref) made when it's added. You give the title,
// authors and pages.
function openAddChapter(book, pdf) {
  openAdd();
  sheet.chapterOf = book.k;
  $('#sheetBody .sheet-head h2').textContent = 'Add a chapter';
  const raw = n => rawOf(book, n), f = { booktitle: raw('title') };
  if (raw('editor')) f.editor = raw('editor'); else if (raw('author')) f.author = raw('author');
  ['publisher', 'address', 'year', 'isbn', 'series', 'volume', 'edition'].forEach(n => { if (raw(n)) f[n] = raw(n); });
  $('#addType').value = 'incollection';
  renderAddFields(f);
  $('#sheetBody .fld').insertAdjacentHTML('beforebegin', `<p class="add-in">${ICON.link}<span>In <b>${esc(book.f.title || book.k)}</b>, linked to it</span></p>`);
  // (Its pages from the book's PDF, if it has one; and its chapters not
  // yet in the library, suggested: see chapters.js.)
  if (readablePdfs(book).length) chPdfSetup(book);
  const found = chSuggest(book);
  if (pdf) { sheet.chFound = found; setAddPdf(pdf); }
  const t = $('#sheetBody [data-field="title"]');
  if (t && !coarseMQ.matches) t.focus();
}
// In a book's details: its chapters in the library, in the book's order;
// in a chapter's: its book.
// (With "+ Add chapter" at its head: a book's chapter added, with the
// book's details filled in. A book with none yet has just that.)
// (And those in the library that name this book but aren't linked to it
// yet, each to link with a tap, or all at once: see chapters.js.)
function chaptersHTML(e) {
  const list = CHAPTERS.get(e.k) || [], add = gs && !e.ib && isBook(e), loose = add ? chLoose(e) : [];
  if (!list.length && !add) return '';
  const btn = add ? `<button type="button" class="ch-add" data-add-chapter title="Add a chapter of this book, with the book\u2019s details filled in">${ICON.addChapter}<span>Add chapter</span></button>` : '';
  // (Its PDF: read, on its way, or one to attach; one dropped on the row is
  // the chapter's.)
  const pdf = (c, link) => {
    if (!gs || c.ib) return '';
    const i = (c.files || []).findIndex(f => f.id), on = pdfPending(c.k), name = esc(c.f.title || c.k);
    if (i >= 0) return `<button type="button" class="ch-link ch-file" data-read-key="${esc(c.k)}" data-read="${i}" title="Read ${name}">${ICON.read}<span>Read</span></button>`;
    if (on) return `<button type="button" class="ch-link ch-file" data-pdf-coming title="${on.stuck ? esc(on.stuck) : 'Its PDF is uploading'}">${on.stuck ? 'Not saved' : 'Uploading\u2026'}</button>`;
    if (c.files && c.files.length) return '';
    const inBook = readablePdfs(e).length;
    return (inBook ? `<button type="button" class="ch-link ch-file" data-ch-read="${esc(c.k)}" title="Read ${name} in this book\u2019s PDF">${ICON.read}<span>Read in book</span></button>` : '') +
      `<button type="button" class="ch-link ch-file" data-ch-attach="${esc(c.k)}" title="Attach a PDF to ${name} (or drop one here)" aria-label="Attach a PDF to ${name}">${ICON.clip}${link || inBook ? '' : '<span>Attach</span>'}</button>`;
  };
  const row = (c, link) => `<li data-ch-row="${esc(c.k)}"><button type="button" data-version="${esc(c.k)}"><span class="ch-t">${esc(c.f.title || c.k)}</span>${c.authorsShort ? `<span class="ch-a">${esc(c.authorsShort)}</span>` : ''}</button>` +
    (c.f.pages ? `<span class="ch-pp">pp. ${esc(c.f.pages.replace(/-+/g, '\u2013'))}</span>` : '') +
    `<span class="ch-acts">` + pdf(c, link) +
    (link ? `<button type="button" class="ch-link" data-ch-link="${esc(c.k)}" title="Link it to this book">Link</button>` : '') + `</span></li>`;
  const looseHTML = loose.length ? `<div class="ch-loose"><h4><span>Not linked yet \u00b7 ${loose.length}</span>${loose.length > 1 ? `<button type="button" class="ch-link" data-ch-link-all>Link all</button>` : ''}</h4><ul>${loose.map(c => row(c, true)).join('')}</ul></div>` : '';
  if (!list.length) return `<section class="d-sec d-chapters"><h3><span>Chapters</span>${btn}</h3>${looseHTML}</section>`;
  return `<section class="d-sec d-chapters"><h3><span>Chapters in your library \u00b7 ${list.length}</span>${btn}</h3><ul>` + list.map(c => row(c, false)).join('') + `</ul>${looseHTML}</section>`;
}
function inBookHTML(e) {
  const b = CHAPTER_OF.has(e.k) && BYKEY.get(CHAPTER_OF.get(e.k));
  if (!b) return '';
  const who = [b.authorsShort, b.f.publisher].filter(Boolean).join(' \u00b7 ');
  return `<div class="d-inbook">In: <button type="button" data-version="${esc(b.k)}">${esc(b.f.title || b.k)}</button>${who ? ` <span>\u00b7 ${esc(who)}</span>` : ''}</div>`;
}
function versionsHTML(e) {
  const mainK = VERSION_OF.get(e.k), main = mainK ? BYKEY.get(mainK) : (VERSIONS.has(e.k) ? e : null);
  if (!main) return '';
  const family = [main].concat(VERSIONS.get(main.k) || []);
  const line = x => {
    const where = x.venue || (x.f.publisher ? x.f.publisher : '');
    const me = x === e;
    return `<li${me ? ' class="me"' : ''}>` + (me ? `<b>This one</b>` : `<button type="button" data-version="${esc(x.k)}">${esc(x.f.title || x.k)}</button>`) +
      ` <span class="v-where">${esc([x.f.year, where, x.f.edition ? x.f.edition + ' ed.' : ''].filter(Boolean).join(' \u00b7 '))}</span>` +
      (x === main ? ` <span class="pill">Main</span>` : gs && !x.ib ? ` <button type="button" class="v-unjoin" data-unjoin="${esc(x.k)}" title="Show it as a separate publication">Unjoin</button>` : '') + `</li>`;
  };
  return `<section class="d-sec d-versions"><h3>Versions</h3><ul>${family.map(line).join('')}</ul></section>`;
}
// Join: the other publications name the main one in their versionof field.
// From a selection: a small panel to choose the main version.
function openJoin(list) {
  list = list.filter(Boolean);
  if (list.length < 2) return;
  const first = list.slice().sort((a, b) => a.yearN - b.yearN)[0];
  sheet = { mode: 'join', list };
  showSheet(sheetHead('Join as versions', 'Join') +
    `<p class="join-q">Which is the main version?</p>` +
    `<p class="sheet-note">The others are listed under it, as other versions of the same work: a reprint, a translation, another edition.</p>` +
    `<div class="join-choices">` + list.map(x => `<label class="join-choice"><input type="radio" name="joinMain" value="${esc(x.k)}"${x === first ? ' checked' : ''}>` +
      `<span class="jc-text"><span class="jc-title">${esc(x.f.title || x.k)}</span>` +
      `<span class="jc-meta">${esc([x.authorsShort, x.f.year, x.venue || x.f.publisher, x.f.edition ? x.f.edition + ' ed.' : ''].filter(Boolean).join(' \u00b7 '))}</span></span>` +
      `<span class="jc-main">Main</span></label>`).join('') + `</div>`, 'Join');
  $('#sheet').classList.add('head-mode', 'compact', 'pop', 'join-sheet');
}
// Join `others` under `main`: each names it in its versionof field (in place
// of any main version it had before). Returns what each had, for Undo.
async function joinUnder(main, others, progress) {
  const before = [];
  let n = 0;
  for (const x of others) {
    if (progress) progress(++n, others.length);
    // (In versionof; an older untyped "related" of Linden's moves there.)
    const was = { versionof: rawOf(x, 'versionof').trim(), related: rawOf(x, 'related').trim() };
    before.push([x, was]);
    const keep = relatedKeys(x).filter(k => k !== main.k && k !== VERSION_OF.get(x.k));
    await writeEdit(x, Object.assign({ versionof: [main.k].concat(keep).join(',') }, x.f.relatedtype ? {} : { related: '' }), [], []);
  }
  init(DATA, true);
  state.selKey = main.k; refresh(false); revealSelected();
  return before;
}
async function saveJoin() {
  const s = sheet, main = BYKEY.get(($('#sheetBody').querySelector('[name=joinMain]:checked') || {}).value);
  if (!main) return;
  const others = s.list.filter(x => x !== main);
  sheetBusy(true);
  try {
    await joinUnder(main, others, (n, of) => sheetMsg(of > 1 ? 'Joining ' + n + ' of ' + of + '\u2026' : 'Joining\u2026'));
    closeSheet();
    setPicking(false);
    const orig = others.length === 1 ? origOffer(main, others[0]) : null;
    toast('Joined ' + others.length + ' version' + (others.length === 1 ? '' : 's') + ' under \u201c' + (main.f.title || main.k) + '\u201d', orig ? 10000 : 4000, orig || undefined);
  } catch (err) {
    sheetMsg(errText(err), true);
  } finally {
    if (sheet === s) sheetBusy(false);
  }
}
// Dragged onto a row: joined under it at once (the row dropped on is the
// main version), with Undo.
// (instead: the other thing the drop could have meant, offered with Undo:
// see relateByDrag.)
async function joinByDrag(main, moved, instead) {
  toast('Joining\u2026', 0);
  try {
    const before = await joinUnder(main, [moved]);
    const undo = async quiet => {
      try {
        for (const [x, was] of before) { const now = BYKEY.get(x.k); if (now) await writeEdit(now, now.f.relatedtype ? { versionof: was.versionof } : was, [], []); }
        init(DATA, true); refresh(false);
        if (!quiet) toast('Undone', 2000);
        return true;
      } catch (err) { toast('Couldn\u2019t undo: ' + errText(err), 5000); return false; }
    };
    const orig = origOffer(main, moved);
    toast('\u201c' + (moved.f.title || moved.k) + '\u201d is now a version of \u201c' + (main.f.title || main.k) + '\u201d', instead || orig ? 10000 : 6000,
      [{ label: 'Undo', run: () => undo(false) }].concat(instead ? [{ label: instead.label, run: async () => { if (await undo(true)) instead.run(); } }] : [], orig ? [orig] : []));
  } catch (err) {
    toast('Couldn\u2019t join them: ' + errText(err), 6000);
  }
}
// A later version of an earlier work: the earlier one's year offered as
// its original year (a reprint, new printing or translation; not for a
// new edition, which is a work of its own in APA's eyes, so it's offered,
// not set).
function origOffer(main, later) {
  const y = (/\d{4}/.exec(main.f.year || '') || [''])[0], ly = (/\d{4}/.exec(later.f.year || '') || [''])[0];
  if (!y || !ly || +y >= +ly || later.f.origdate || !gs || later.ib) return null;
  return { label: 'Original year: ' + y, run: () => quickSet(later, { origdate: y }, 'Original year ' + y + ' set') };
}
// One publication dropped on another (dragged with the mouse, or held and
// dragged with a finger): a chapter dropped on a book becomes a chapter of
// it (crossref, as Link chapters does); anything else, a version of it
// (related). Either way the other is offered after, with Undo; with the
// mouse, Option (Alt-) held as it's dropped swaps them.
const chapterOnBook = (target, moved) => (moved.t === 'incollection' || moved.t === 'inbook') && isBook(target);
const dropMeans = (target, moved, alt) => (chapterOnBook(target, moved) && !alt ? 'chapter' : 'version');
function relateByDrag(target, moved, alt) {
  const can = chapterOnBook(target, moved);
  if (dropMeans(target, moved, alt) === 'chapter') {
    lcLinkTo(target, [moved], { label: 'Make it a version instead', run: () => joinByDrag(target, moved) });
  } else {
    joinByDrag(target, moved, can ? { label: 'Make it a chapter instead', run: () => lcLinkTo(target, [moved]) } : null);
  }
}
function unjoin(x) {
  if (!x) return;
  const mainK = VERSION_OF.get(x.k);
  const rest = relatedKeys(x).filter(k => k !== mainK).join(',');
  quickSet(x, Object.assign({ versionof: rest }, x.f.relatedtype ? {} : { related: '' }), 'Shown as a separate publication');
}
// On a computer: drag a row onto another to join it under that one (not
// while selecting several: there, onto a group or library only).
const rowDrag = () => !!gs && !coarseMQ.matches && state.group !== 'inbox' && state.group !== 'trash';
const KEY_TYPE = 'application/x-liblande-key';
let dragKey = null;
rowsEl.addEventListener('dragstart', ev => {
  const r = ev.target.closest && ev.target.closest('.row[data-i]');
  const e = r && state.view[+r.dataset.i];
  if (!e || e.ib) { ev.preventDefault(); return; }
  dragKey = e.k;
  ev.dataTransfer.setData(KEY_TYPE, e.k);
  ev.dataTransfer.setData('text/plain', e.k);
  // ("move": Safari doesn't drop a "link" drag.)
  ev.dataTransfer.effectAllowed = 'copyMove';
  // (One of those selected brings them all: how many, under the pointer.
  // The browser takes its picture of it at once, so it's gone after.)
  const n = state.picked.has(e.k) ? state.picked.size : 1;
  if (n > 1 && ev.dataTransfer.setDragImage) {
    const tag = document.createElement('div');
    tag.className = 'drag-ghost drag-many';
    tag.textContent = n + ' publications';
    document.body.appendChild(tag);
    ev.dataTransfer.setDragImage(tag, -12, 10);
    setTimeout(() => tag.remove(), 0);
  }
});
rowsEl.addEventListener('dragend', () => { dragKey = null; markJoin(null); libDropOn(null); });
// A row dropped on another library in the sidebar: copied to it; on a
// static group: put in it.
const DROP_ON = '.grp[data-lib]:not(.cur), .sec[data-sec="s"] .grp[data-g^="s:"]';
let libDropEl = null;
function libDropOn(b) {
  if (libDropEl && libDropEl !== b) libDropEl.classList.remove('drop-on');
  libDropEl = b || null;
  if (libDropEl) libDropEl.classList.add('drop-on');
}
const libOver = ev => {
  const b = ev.target.closest && ev.target.closest(DROP_ON);
  if (!dragKey || !b) { libDropOn(null); return; }
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'copy';
  libDropOn(b);
};
$('#groups').addEventListener('dragenter', libOver);
$('#groups').addEventListener('dragover', libOver);
$('#groups').addEventListener('dragleave', ev => { if (libDropEl && !libDropEl.contains(ev.relatedTarget)) libDropOn(null); });
$('#groups').addEventListener('drop', ev => {
  const b = ev.target.closest && ev.target.closest(DROP_ON);
  const key = dragKey || (ev.dataTransfer && ev.dataTransfer.getData(KEY_TYPE));
  libDropOn(null);
  if (!b || !key) return;
  ev.preventDefault();
  dragKey = null;
  // (A selected row brings the rest of the selection with it.)
  const keys = state.picked.has(key) ? [...state.picked] : [key];
  dropOnSide(b, keys);
});
function dropOnSide(b, keys) {
  if (b.dataset.lib) copyToLibrary(keys, LIBS.list.find(l => l.bibId === b.dataset.lib));
  else addToGroup(keys, b.dataset.g.slice(2));
}
// Publications put in a static group by a drop: one save to the .bib (as
// Keywords and groups does). Ones already in it, or in the
// LibLande inbox, are left out.
async function addToGroup(keys, name) {
  const g = (DATA.groups || []).find(x => x.name === name);
  const list = keys.map(k => BYKEY.get(k)).filter(e => e && !e.ib && !(g && g.keys.includes(e.k)));
  const what = n => (n === 1 && keys.length === 1 ? '\u201c' + (BYKEY.get(keys[0]).f.title || keys[0]) + '\u201d' : n + ' publication' + (n === 1 ? '' : 's'));
  if (!list.length) { toast((keys.length === 1 ? 'It\u2019s' : 'They\u2019re') + ' already in ' + name, 2500); return; }
  toast('Putting ' + what(list.length) + ' in ' + name + '\u2026', 0);
  try {
    const res = await callServer('saveEntries', { items: list.map(e => ({ key: e.k, set: {}, groups: { add: [name], remove: [] }, expectHash: e.h || null })),
      modified: bibdeskTime(), backupName: fileTime() });
    if (res.stamp) lastBibStamp = res.stamp;
    if (res.gh) DATA.gh = res.gh;
    let done = 0;
    list.forEach(e => {
      if (!res.hashes[e.k]) return;
      e.h = res.hashes[e.k];
      let grp = (DATA.groups || []).find(y => y.name === name);
      if (!grp) { grp = { name, keys: [] }; (DATA.groups = DATA.groups || []).push(grp); }
      if (!grp.keys.includes(e.k)) grp.keys.push(e.k);
      done++;
    });
    init(DATA, true);
    afterWrite();
    const skipped = (res.skipped || []).length;
    toast(done ? 'Put ' + what(done) + ' in ' + name + (skipped ? '; ' + skipped + ' left out (changed elsewhere since Linden read them)' : '') : 'Nothing put in ' + name, 5000);
  } catch (err) { toast('Couldn\u2019t put ' + (list.length === 1 ? 'it' : 'them') + ' in ' + name + ': ' + errText(err), 7000); }
}
// With a finger (an iPad): hold a publication, then drag it onto another
// library in the sidebar (which opens, if it's tucked away) to copy it
// there. A finger that moves before the hold is up is scrolling.
const ROW_DRAG = { on: false };
(() => {
  const list = $('#list');
  let h = null;
  const libUnder = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest(DROP_ON); };
  const start = () => {
    h.on = ROW_DRAG.on = true;
    h.keys = state.picked.has(h.e.k) ? [...state.picked] : [h.e.k];
    h.row.classList.add('held');
    h.ghost = document.createElement('div');
    h.ghost.className = 'drag-ghost';
    h.ghost.textContent = h.keys.length > 1 ? h.keys.length + ' publications' : (h.e.f.title || h.e.k);
    document.body.appendChild(h.ghost);
    place(h.x0, h.y0);
    // (The sidebar comes out when the finger nears the left edge: until
    // then the list is there to drop on.)
    if (navigator.vibrate) navigator.vibrate(8);
    const sel = window.getSelection && window.getSelection();
    if (sel) sel.removeAllRanges();
  };
  // (Kept on the screen: centred above the finger, near the left edge it
  // went half off.)
  const place = (x, y) => { const half = Math.min(h.ghost.offsetWidth, 260) / 2 + 8; h.ghost.style.left = Math.max(half, Math.min(innerWidth - half, x)) + 'px'; h.ghost.style.top = y + 'px'; };
  // Another publication under the finger (not the one held, nor one in
  // the inbox), to make this a chapter or version of.
  const rowUnder = (x, y) => {
    const el = document.elementFromPoint(x, y), r = el && el.closest('#rows .row[data-i], #rows .card[data-i]');
    const e = r && state.view[+r.dataset.i];
    return e && e !== h.e && !e.ib && h.keys.length === 1 && !state.picking ? { r, e } : null;
  };
  const over = (x, y) => {
    h.x = x; h.y = y;
    // (Near the left edge: the sidebar out, to drop on a library or group.
    // Not only at the very edge, on an iPad, which is the system's own
    // swipe; but only for a finger that's gone left to get there, not one
    // that began there, or is going down the list's left side.)
    if (x < 44 || (tabletMQ.matches && x < 120 && x < h.x0 - 60)) {
      if (tabletMQ.matches && !app.classList.contains('side-open')) { app.classList.add('side-open'); h.opened = true; }
      else if (app.classList.contains('side-collapsed')) { app.classList.remove('side-collapsed'); h.uncollapsed = true; }
    }
    const b = libUnder(x, y);
    libDropOn(b);
    h.join = b ? null : rowUnder(x, y);
    markJoin(h.join && h.join.r, h.join && h.join.e, h.e, false);
  };
  // (Held near the list's top or bottom, it scrolls, to reach the rest.)
  const auto = () => {
    if (!h || !h.on) return;
    const r = list.getBoundingClientRect(), d = h.y < r.top + 56 ? -1 : h.y > r.bottom - 56 ? 1 : 0;
    // (Only with the finger over the list itself: not below it, nor over
    // the sidebar out on top of it, where it scrolled on and on unseen.)
    const on = d && h.x > r.left && h.x < r.right && h.y > r.top && h.y < r.bottom && (document.elementFromPoint(h.x, h.y) || list).closest('#list');
    if (on) { list.scrollTop += d * 9; over(h.x, h.y); }
    h.raf = requestAnimationFrame(auto);
  };
  const stop = drop => {
    if (!h) return;
    clearTimeout(h.timer);
    if (h.on) {
      cancelAnimationFrame(h.raf);
      const b = drop && libUnder(drop.x, drop.y), j = drop && !b && h.join;
      h.ghost.remove();
      h.row.classList.remove('held');
      libDropOn(null);
      markJoin(null);
      if (j) relateByDrag(j.e, h.e, false);
      if (h.opened) setTimeout(closeDrawer, b ? 600 : 0);
      if (h.uncollapsed) app.classList.add('side-collapsed');
      if (b) dropOnSide(b, h.keys);
      // (The tap that ends it doesn't open the publication.)
      h.row.addEventListener('click', ev => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
      setTimeout(() => { ROW_DRAG.on = false; }, 0);
    }
    h = null;
  };
  list.addEventListener('pointerdown', ev => {
    if (h || ev.pointerType === 'mouse' || !gs || phoneMQ.matches) return;
    const row = ev.target.closest('.row[data-i], .card[data-i]'), e = row && state.view[+row.dataset.i];
    if (!e || e.ib) return;
    h = { row, e, id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY, on: false };
    h.timer = setTimeout(() => { if (h && !h.on) { start(); h.raf = requestAnimationFrame(auto); } }, 450);
  });
  list.addEventListener('pointermove', ev => {
    if (!h || ev.pointerId !== h.id) return;
    if (!h.on) { if (Math.hypot(ev.clientX - h.x0, ev.clientY - h.y0) > 8) stop(null); return; }
    place(ev.clientX, ev.clientY);
    over(ev.clientX, ev.clientY);
  });
  list.addEventListener('pointerup', ev => { if (h && ev.pointerId === h.id) stop({ x: ev.clientX, y: ev.clientY }); });
  list.addEventListener('pointercancel', ev => { if (h && ev.pointerId === h.id) stop(null); });
  list.addEventListener('touchmove', ev => { if (h && h.on) ev.preventDefault(); }, { passive: false });
  list.addEventListener('contextmenu', ev => { if (h) ev.preventDefault(); });
})();
let joinEl = null;
function markJoin(r, e, moved, alt) {
  if (joinEl && joinEl !== r) joinEl.classList.remove('join-on');
  joinEl = r || null;
  if (joinEl) joinEl.classList.add('join-on');
  const hint = $('#dropHint');
  hint.hidden = !r;
  if (!r) return;
  const chapter = moved && dropMeans(e, moved, alt) === 'chapter';
  hint.textContent = chapter ? 'Drop to make it a chapter of \u201c' + (e.f.title || e.k) + '\u201d' + (coarseMQ.matches ? '' : ' (\u2325 for a version)')
    : 'Drop to make it a version of \u201c' + (e.f.title || e.k) + '\u201d (the main one)' + (moved && chapterOnBook(e, moved) && !coarseMQ.matches ? ' (no \u2325 for a chapter)' : '');
}
// (Safari takes a row as somewhere to drop only if it says so as the drag
// enters it, as well as while it's over it.)
const joinOver = ev => {
  if (!dragKey) return;
  const r = ev.target.closest && ev.target.closest('.row[data-i]');
  const e = r && state.view[+r.dataset.i];
  if (!e || e.k === dragKey || e.ib || state.picking) { markJoin(null); return; }
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'move';
  markJoin(r, e, BYKEY.get(dragKey), ev.altKey);
};
rowsEl.addEventListener('dragenter', joinOver);
rowsEl.addEventListener('dragover', joinOver);
rowsEl.addEventListener('drop', ev => {
  if (!dragKey) return;
  ev.preventDefault();
  const r = ev.target.closest && ev.target.closest('.row[data-i]'), e = r && state.view[+r.dataset.i], moved = BYKEY.get(dragKey);
  dragKey = null;
  markJoin(null);
  if (!e || !moved || e === moved || state.picking) return;
  relateByDrag(e, moved, ev.altKey);
});

/* ------------------------------------------------------------ export */
function exportDefaultName() {
  const d = new Date();
  return 'Linden export ' + d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
// The choices as tiles: an icon, a name, and a line under it.
const EXP_ICON = {
  drive: '<svg class="i" viewBox="0 0 24 24"><path d="M8.5 4h7l6 10.5-3.5 6h-12L2.5 14.5z"/><path d="M8.5 4l6.5 10.5h6.5"/><path d="M6 20.5l6.2-10.6"/></svg>',
  dropbox: '<svg class="i" viewBox="0 0 24 24"><path d="M7 3.5l5 3.2-5 3.2-5-3.2z"/><path d="M17 3.5l5 3.2-5 3.2-5-3.2z"/><path d="M7 9.9l5 3.2-5 3.2-5-3.2z"/><path d="M17 9.9l5 3.2-5 3.2-5-3.2z"/><path d="M7 17.4l5 3.1 5-3.1"/></svg>',
  marked: '<svg class="i" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8 12.5h8" stroke-width="3.2" opacity=".45"/><path d="M8 17h5"/></svg>',
  none: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M6 18L18 6"/></svg>',
};
function expTile(name, value, icon, title, sub, on) {
  return `<label class="exp-tile"><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}>` +
    `${icon}<b>${title}</b><small>${sub}</small></label>`;
}
function openExport(dest) {
  const list = pickedEntries();
  if (!list.length) { toast('Select some publications first', 2000); return; }
  sheet = { mode: 'export' };
  const withPdf = list.filter(e => (e.files || []).some(f => f.id)).length, n = list.length;
  const share = dest === 'share' && !!navigator.canShare, tryOut = !!window.LIBLANDE_TRY;
  showSheet(`<h2>Share ${n} publication${n === 1 ? '' : 's'}</h2>` +
    `<p class="exp-what" id="expWhat"></p>` +
    `<fieldset class="fld grp-fieldset"><legend>To</legend><div class="exp-tiles">` +
    // (Trying Linden out: no Drive to put them in.)
    (tryOut ? '' : expTile('expDest', 'drive', dbxKind() === 'dropbox' ? EXP_ICON.dropbox : EXP_ICON.drive, STORE_NAME(), 'A new folder in ' + DRIVE_DIR.name + ' \u203a Exports', !share)) +
    expTile('expDest', 'device', ICON.download, 'This device', coarseMQ.matches ? 'Save to Files' : 'One .zip file', tryOut && !share) +
    (navigator.canShare ? expTile('expDest', 'share', ICON.share, 'Another app', 'Mail, Messages, AirDrop\u2026', share) : '') +
    `</div></fieldset>` +
    `<fieldset class="fld grp-fieldset"><legend>PDFs <span class="opt">(${withPdf} of ${n} have one)</span></legend><div class="exp-tiles">` +
    expTile('expPdf', 'asis', EXP_ICON.marked, 'As they are', 'With your highlights and notes', true) +
    expTile('expPdf', 'clean', ICON.eraser, 'Clean', 'Annotations removed', false) +
    expTile('expPdf', 'none', EXP_ICON.none, 'None', 'No PDFs', false) +
    `</div></fieldset>` +
    // (The .bib and the reference list as files: kept as last chosen.)
    `<label class="check exp-refs"><input type="checkbox" id="expRefs"${store.get('expRefs', true) ? ' checked' : ''}> Include references.bib and references.rtf</label>` +
    `<div class="fld" id="expNameFld"><label for="expName">Folder name</label><input id="expName" type="text" value="${esc(exportDefaultName())}" autocomplete="off"></div>`, 'Share');
  // What will be made, and the folder name only where there's a folder.
  const body = $('#sheetBody');
  const sync = () => {
    const d = (body.querySelector('[name=expDest]:checked') || {}).value, m = (body.querySelector('[name=expPdf]:checked') || {}).value;
    $('#expNameFld').hidden = d === 'share';
    const refs = $('#expRefs').checked;
    const parts = (refs ? ['references.bib', `references.rtf (${esc(citeShort())})`] : [])
      .concat(m === 'none' || !withPdf ? [] : [`${withPdf} PDF${withPdf === 1 ? '' : 's'}${m === 'clean' ? ' (clean)' : ''}`]);
    if (d === 'share') parts.push('the references in the message');
    $('#expWhat').innerHTML = `${ICON.bib}<span>${parts.length ? parts.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'Nothing: choose PDFs or the references files'}</span>`;
  };
  body.querySelectorAll('.exp-tiles input').forEach(r => r.addEventListener('change', sync));
  $('#expRefs').addEventListener('change', ev => { store.set('expRefs', ev.target.checked); sync(); });
  sync();
}

async function driveCopy(id, name, folderId, token) {
  const r = await FILES.copy(id, name, folderId, token);
  if (!r.ok) throw new Error(STORE_NAME() + ' couldn\u2019t copy it (error ' + r.status + ')');
}

async function runExport() {
  const list = pickedEntries();
  const mode = ($('#sheetBody').querySelector('input[name="expPdf"]:checked') || {}).value || 'asis';
  const dest = ($('#sheetBody').querySelector('input[name="expDest"]:checked') || {}).value || 'drive';
  const name = ($('#expName').value.trim() || exportDefaultName()).replace(/[\\:*?"<>|]+/g, '-').replace(/[/]/g, '-');
  const withRefs = $('#expRefs').checked;
  // One PDF per linked file in Drive, named by cite key.
  const pdfs = [];
  if (mode !== 'none') {
    list.forEach(e => (e.files || []).filter(f => f.id).forEach((f, j) => pdfs.push({ e, f, name: e.k + (j ? '-' + (j + 1) : '') + '.pdf' })));
  }
  const bib = '% Exported from Linden on ' + bibdeskTime() + ': ' + list.length + ' publication' + (list.length === 1 ? '' : 's') + '\n\n' +
    list.map(e => {
      const own = pdfs.filter(p => p.e === e).map(p => ':' + p.name + ':PDF');
      return bibtex(e, own.length ? { file: own.join(';') } : null);
    }).join('\n');
  const refs = citeList(list);
  const docs = withRefs ? { rtf: apaRtf(refs) } : null;
  if (!withRefs && !pdfs.length && dest !== 'share') { sheetMsg('Nothing to save: choose PDFs, or include the references files.', true); return; }
  // (Shared: the references in the message too, as one paper's share has its own.)
  const mail = dest === 'share' ? (list.length === 1 ? mailOf(list[0]) : { subject: shareSubject(list), text: refs.map(r => r.text).join('\n\n') }) : null;
  if (dest === 'device' || dest === 'share') { await exportToDevice(name, bib, docs, pdfs, mode, mail); return; }
  sheetBusy(true);
  sheetMsg('Creating the folder\u2026');
  try {
    const res = await callServer('createExport', { name, bib: docs ? bib : null, rtf: docs ? docs.rtf : null });
    const failed = [];
    let done = 0;
    const one = async p => {
      try {
        if (mode === 'asis') {
          await driveCopy(p.f.id, p.name, res.folderId, res.token);
        } else {
          const result = await cleanPdf(await getPdfBytes(p.f));
          await uploadPdf(new File([result.bytes], p.name, { type: 'application/pdf' }), p.name, { folderId: res.folderId, token: res.token });
        }
      } catch (err) {
        failed.push(p.name + ': ' + errText(err));
      }
      done++;
      sheetMsg((mode === 'clean' ? 'Making clean copies: ' : 'Copying PDFs: ') + done + ' of ' + pdfs.length);
    };
    // A few at a time: copies happen inside Drive; clean copies pass through this page.
    const queue = pdfs.slice();
    await Promise.all(Array.from({ length: mode === 'clean' ? 2 : 4 }, async () => { while (queue.length) await one(queue.shift()); }));
    const ok = pdfs.length - failed.length;
    sheetMsg('');
    $('#sheetBody').insertAdjacentHTML('beforeend', `<div class="export-done"><p><b>Exported to ${esc(DRIVE_DIR.name)} \u203a Exports \u203a ${esc(res.name)}</b>: ` +
      exportWhat(!!docs, pdfs.length, ok, mode) + `.</p>` +
      (failed.length ? `<p class="warn">${failed.length} PDF${failed.length === 1 ? '' : 's'} couldn\u2019t be added: ${esc(failed.join('; '))}</p>` : '') +
      `<a class="btn primary" href="${esc(res.url)}" target="_blank" rel="noopener">${ICON.drive}<span>Open the folder in ${STORE_NAME()}</span></a></div>`);
    $('#sheetSave').hidden = true;
    $('#sheetCancel').textContent = 'Close';
    $('#sheetBody').querySelectorAll('input').forEach(i => { i.disabled = true; });
  } catch (err) {
    sheetMsg(errText(err), true);
  } finally {
    sheetBusy(false);
  }
}


// Export to this device: separate files through the share sheet on iPhone
// and iPad, one .zip file elsewhere (or if the share sheet refuses them).
const JSZIP = './vendor/jszip/3.10.2/jszip.min.js';
let jszipReady = null;
function loadJSZip() {
  if (!jszipReady) {
    jszipReady = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = JSZIP;
      s.onload = () => resolve(window.JSZip);
      s.onerror = () => reject(new Error('The tool for making .zip files couldn\u2019t load. Check your connection.'));
      document.head.appendChild(s);
    });
    jszipReady.catch(() => { jszipReady = null; });
  }
  return jszipReady;
}

async function exportToDevice(name, bib, docs, pdfs, mode, mail) {
  const share = !!mail;
  sheetBusy(true);
  sheetMsg('Preparing\u2026');
  try {
    // Every file of the export, kept as separate files.
    const files = docs ? [
      new File([bib], 'references.bib', { type: 'text/plain' }),
      new File([docs.rtf], 'references.rtf', { type: 'text/plain' }),
    ] : [];
    const failed = [];
    let done = 0;
    const one = async p => {
      try {
        let bytes = await getPdfBytes(p.f);
        if (mode === 'clean') bytes = (await cleanPdf(bytes)).bytes;
        files.push(new File([bytes], p.name, { type: 'application/pdf' }));
      } catch (err) {
        failed.push(p.name + ': ' + errText(err));
      }
      done++;
      sheetMsg((mode === 'clean' ? 'Making clean copies: ' : 'Getting PDFs: ') + done + ' of ' + pdfs.length);
    };
    const queue = pdfs.slice();
    await Promise.all(Array.from({ length: 2 }, async () => { while (queue.length) await one(queue.shift()); }));
    // iPhone and iPad: the share sheet takes the files as they are (Save to
    // Files puts them in a folder you pick or make). Elsewhere: one .zip.
    // Share: the files as they are too, or one .zip if the sheet won't take them.
    // (No files, shared: just the references, as the message.)
    const separate = (share && !files.length) || ((share || coarseMQ.matches) && !!navigator.canShare && navigator.canShare({ files }));
    let zipBlob = null;
    if (!separate) {
      sheetMsg('Making the .zip file\u2026');
      zipBlob = await makeZip(name, files);
    }
    const ok = pdfs.length - failed.length;
    const size = separate ? files.reduce((n, f) => n + f.size, 0) : zipBlob.size;
    const what = exportWhat(!!docs, pdfs.length, ok, mode);
    const how = share ? (coarseMQ.matches ? 'Tap' : 'Click') + ' Share, then choose an app.' : coarseMQ.matches ? 'Tap Save, then choose <b>Save to Files</b>.' : 'Click Save to download it.';
    sheetMsg('');
    $('#sheetBody').querySelectorAll('input').forEach(i => { i.disabled = true; });
    $('#sheetBody').insertAdjacentHTML('beforeend', `<div class="export-done"><p>` + (files.length ? `<b>${separate ? files.length + ' file' + (files.length === 1 ? ' is' : 's are') + ' ready' : esc(name) + '.zip is ready'}</b> ` +
      `(${(size / 1048576).toFixed(1)} MB): ${esc(what)}.` : `<b>Ready:</b> the references, as the message.`) + `</p>` +
      (failed.length ? `<p class="warn">${failed.length} PDF${failed.length === 1 ? '' : 's'} couldn\u2019t be added: ${esc(failed.join('; '))}</p>` : '') +
      `<p>${how}</p></div>`);
    sheet = { mode: 'export-save', name, files: separate ? files : null, zipBlob, share, mail };
    $('#sheetSave').textContent = share ? 'Share\u2026' : 'Save\u2026';
  } catch (err) {
    sheetMsg(errText(err), true);
  } finally {
    sheetBusy(false);
  }
}

async function makeZip(name, files) {
  const JSZip = await loadJSZip();
  const zip = new JSZip();
  const folder = zip.folder(name);
  files.forEach(f => folder.file(f.name, f));
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

// The subject for several shared: the group's name when they're all of
// it (a course's readings, say); otherwise who and when, as cited, the
// first three and how many more: Papers: Ford, 2023; Lee, 2020 and 5 more.
function shareSubject(list) {
  const g = state.group, keys = new Set(list.map(e => e.k));
  if (!['all', 'inbox', 'dups', 'recent'].includes(g) && !String(state.q || '').trim() && state.view.length === list.length && state.view.every(e => keys.has(e.k))) return groupName(g);
  const cite = e => citeInText(e).text.replace(/^\((.*)\)$/, '$1');
  const shown = list.slice(0, 3).map(cite).join('; '), more = list.length - 3;
  return 'Papers: ' + shown + (more > 0 ? ' and ' + more + ' more' : '');
}
// What was made, for the message at the end.
function exportWhat(refs, asked, ok, mode) {
  const p = asked ? ok + ' PDF' + (ok === 1 ? '' : 's') + (mode === 'clean' ? ' (clean copies)' : '') : '';
  return refs ? 'references.bib, references.rtf' + (p ? ' and ' + p : '') : p || 'the references';
}
// The files, and when shared, the references as the message (Mail's
// subject and body).
const shareData = (s, files) => s.mail ? Object.assign(files.length ? { files } : {}, { title: s.mail.subject, text: s.mail.text }) : { files };
function saveExport() {
  const s = sheet;
  const finish = () => { $('#sheetSave').hidden = true; $('#sheetCancel').textContent = 'Close'; };
  if (s.zipBlob) {
    // (To share: the .zip through the share sheet; downloaded if it won't take it.)
    const zf = new File([s.zipBlob], s.name + '.zip', { type: 'application/zip' });
    if (s.share && navigator.canShare && navigator.canShare({ files: [zf] })) {
      navigator.share(shareData(s, [zf])).then(finish).catch(err => {
        if (err && err.name === 'AbortError') return;
        openIn(s.zipBlob, s.name + '.zip', 'application/zip', 'Downloading ' + s.name + '.zip.', 'download');
        finish();
      });
      return;
    }
    openIn(s.zipBlob, s.name + '.zip', 'application/zip', 'Downloading ' + s.name + '.zip.');
    finish();
    return;
  }
  navigator.share(shareData(s, s.files)).then(finish).catch(async err => {
    if (err && err.name === 'AbortError') return;
    // The share sheet wouldn't take the files one by one (too many, or too
    // large): make one .zip file instead, for another tap on Save.
    sheetBusy(true);
    sheetMsg('Making a .zip instead\u2026');
    try {
      s.zipBlob = await makeZip(s.name, s.files);
      sheetMsg(s.name + '.zip is ready. ' + (s.share ? 'Share it again.' : 'Tap Save again, then choose Save to Files.'));
    } catch (e) {
      sheetMsg(errText(e), true);
    } finally {
      sheetBusy(false);
    }
  });
}


$('#selectBtn').addEventListener('click', () => setPicking(!state.picking));
$('#pickAll').addEventListener('click', () => { state.view.forEach(e => state.picked.add(e.k)); paint(); renderPickBar(); renderDetail(); });
$('#pickNone').addEventListener('click', () => { state.picked.clear(); paint(); renderPickBar(); renderDetail(); });
$('#pickDone').addEventListener('click', () => setPicking(false));
$('#pickExport').addEventListener('click', openExport);

/* ------------------------------------------------------------ keyboard: type to jump, shortcuts */
// Typing letters while the list has focus jumps to the first publication
// whose sorted column starts with them ("La" -> Lande when sorting by author).
let typeBuf = '', typeTimer = null;
function typeToJump(ch) {
  clearTimeout(typeTimer);
  typeTimer = setTimeout(() => { typeBuf = ''; }, 900);
  typeBuf += ch;
  const want = norm(typeBuf);
  const keyOf = {
    author: e => e.kAuthor, title: e => e.kTitle, venue: e => e.kVenue,
    year: e => String(e.yearN || ''), added: e => e.added,
  }[state.sort] || (e => e.kAuthor);
  const i = state.view.findIndex(e => keyOf(e).startsWith(want));
  if (i >= 0) select(i);
}

// The publications a copy shortcut acts on: the selection while selecting,
// otherwise the one shown.
function copyTargets() {
  if (state.picking && state.picked.size) return pickedEntries();
  const e = state.selKey && BYKEY.get(state.selKey);
  return e ? [e] : [];
}
function copyAs(kind) {
  const list = copyTargets(), n = list.length;
  if (!n) { toast('Select a publication first', 1800); return; }
  const many = n > 1 ? ' for ' + n + ' publications' : '';
  if (kind === 'apa') {
    const refs = citeList(list);
    copy(refs.map(r => r.text).join('\n\n'), citeSaid('reference', n),
      n > 1 ? refs.map(r => '<p>' + r.html + '</p>').join('') : refs[0].html);
  } else if (kind === 'short') {
    const c = citeInTextMany(list);
    copy(c.text, 'Copied the ' + citeShort() + ' in-text citation' + many, c.html);
  } else if (kind === 'bibtex') {
    copy(list.map(e => bibtex(e)).join('\n'), 'Copied BibTeX' + many);
  } else if (kind === 'key') {
    copy(list.map(e => e.k).join(','), n > 1 ? 'Copied ' + n + ' cite keys' : 'Copied cite key');
  } else if (kind === 'qr') openQr(list);
}

/* ---- a QR code of references */
// For one publication or several (a selection, as a group's): a QR code
// that, scanned with a phone, opens a page on Linden's site showing
// them, APA, with Copy and their DOIs. The references are in the link
// itself (deflated, in base64url): nothing is uploaded or kept anywhere.
// A QR code holds about 2,900 characters: some 10 to 15 references.
const QRLIB = './vendor/qrcode-generator/2.0.4/qrcode.js';
let qrReady = null;
function loadQrLib() {
  if (!qrReady) {
    qrReady = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = QRLIB;
      s.onload = () => ok(window.qrcode);
      s.onerror = () => no(new Error('The QR code maker couldn\u2019t load. Check your connection.'));
      document.head.appendChild(s);
    });
    qrReady.catch(() => { qrReady = null; });
  }
  return qrReady;
}
// (The page: on Linden's own site, as this copy is, or the public one.)
const qrPage = () => /\.github\.io$/.test(location.hostname) ? new URL('cite.html', location.href).href.split('#')[0] : 'https:\/\/kevinlande.github.io/linden/cite.html';
async function qrLink(list) {
  const refs = citeList(list).map(r => {
    const e = r.e, doi = String(e.f.doi || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
    return [r.html.replace(/<(?!\/?i>)[^>]*>/g, ''), doi || '', doi ? '' : ((e.u || []).find(u => safeUrl(u)) || '')];
  });
  const bytes = new Uint8Array(await new Response(new Blob([JSON.stringify(refs)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return qrPage() + '#r=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// The code drawn on a canvas, with a margin; null if the link is too long
// for one.
function qrCanvas(qrcode, link) {
  let qr = null;
  for (const level of ['M', 'L']) {
    try { qr = qrcode(0, level); qr.addData(link, 'Byte'); qr.make(); break; } catch (err) { qr = null; }
  }
  if (!qr) return null;
  const n = qr.getModuleCount(), cell = Math.max(4, Math.floor(512 / (n + 8))), size = (n + 8) * cell;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect((k + 4) * cell, (r + 4) * cell, cell, cell);
  return c;
}
async function openQr(list) {
  if (!list.length) { toast('Select a publication first', 1800); return; }
  const n = list.length, what = n === 1 ? '\u201c' + shortTitle(list[0].f.title || list[0].k) + '\u201d' : n + ' references';
  sheet = { mode: 'qr' };
  showSheet(`<h2>QR code</h2><p class="sheet-note">Making it\u2026</p>`, 'Done');
  $('#sheetCancel').hidden = true;
  const s = sheet;
  try {
    const [qrcode, link] = await Promise.all([loadQrLib(), qrLink(list)]);
    if (sheet !== s) return;
    const c = qrCanvas(qrcode, link);
    if (!c) {
      sheetBodyHTML(`<h2>QR code</h2><p class="sheet-note">${n} references are too many for one QR code (it holds about 2,900 characters, some 10 to 15 references). Select fewer, and make one for each part.</p>`);
      return;
    }
    s.link = link; s.canvas = c; s.name = n === 1 ? list[0].k : n + ' references';
    sheetBodyHTML(`<h2>QR code</h2><p class="sheet-note">Scan with a phone\u2019s camera to see the ${n === 1 ? 'citation' : 'citations'}.</p>` +
      `<div class="qr-box"></div><div class="qr-acts"><button type="button" class="btn" data-qr-copy>${ICON.copy}<span>Copy link</span></button>` +
      `<button type="button" class="btn" data-qr-save>${ICON.download}<span>Save image</span></button>` +
      `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">${ICON.drive}<span>Open the page</span></a></div>`);
    $('#sheetBody .qr-box').appendChild(c);
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', 'QR code for ' + what);
  } catch (err) {
    if (sheet === s) sheetBodyHTML(`<h2>QR code</h2><p class="setup-error">${esc(errText(err))}</p>`);
  }
}
$('#sheetBody').addEventListener('click', ev => {
  if (!sheet || sheet.mode !== 'qr' || !sheet.link) return;
  if (ev.target.closest('[data-qr-copy]')) copy(sheet.link, 'Copied the link');
  if (ev.target.closest('[data-qr-save]')) {
    const name = 'QR code - ' + sheet.name.replace(/[\\/:*?"<>|]/g, '') + '.png';
    sheet.canvas.toBlob(b => { if (b) b.arrayBuffer().then(buf => openIn(new Uint8Array(buf), name, 'image/png', 'Saving ' + name + '.', 'download')); }, 'image/png');
  }
});

/* ---- keyboard shortcuts, the changeable ones yours to set */
// A shortcut is a key (KeyboardEvent.code) with any of Ctrl, Alt, Shift
// and Meta, as "Alt+KeyA". Library ones work in the list; reader ones
// while a paper is open; both, in either (the citations: in the reader,
// the open paper's). Yours are kept with your preferences, so your other
// devices have them too.
const KEY_ACTS = [
  { id: 'copyApa', scope: 'both', def: 'Alt+KeyA', label: 'Copy the reference (your citation style)' },
  { id: 'copyShort', scope: 'both', def: 'Alt+Shift+KeyA', label: 'Copy the in-text citation (your citation style)' },
  { id: 'copyBib', scope: 'lib', def: 'Alt+KeyB', label: 'Copy BibTeX' },
  { id: 'copyKey', scope: 'lib', def: 'Alt+KeyK', label: 'Copy cite key' },
  { id: 'edit', scope: 'lib', def: 'Alt+KeyE', label: 'Edit the publication' },
  { id: 'notesView', scope: 'both', def: 'Alt+KeyN', label: 'Notes: in the details pane, or beside the paper' },
  { id: 'notesPop', scope: 'both', def: 'Alt+Shift+KeyN', label: 'Pop out your notes' },
  { id: 'quote', scope: 'pdf', def: 'Alt+KeyC', label: 'Copy the selected passage as a quotation, with its citation' },
  { id: 'closeTab', scope: 'pdf', def: 'Alt+KeyW', label: 'Close the paper\u2019s tab' },
  { id: 'done', scope: 'pdf', def: 'Alt+KeyD', label: 'Done: mark read' },
  { id: 'share', scope: 'pdf', def: 'Alt+KeyM', label: 'Share with citation (a Feedback or Supervision draft: with the report)' },
  { id: 'shareClean', scope: 'pdf', def: 'Alt+Shift+KeyM', label: 'Share a clean copy (no annotations)' },
  { id: 'download', scope: 'pdf', def: 'Alt+KeyS', label: 'Download (save) the paper as it is' },
  { id: 'downloadClean', scope: 'pdf', def: 'Alt+Shift+KeyS', label: 'Download a clean copy (no annotations)' },
  { id: 'sharePages', scope: 'pdf', def: 'Alt+Shift+KeyP', label: 'Print or export this page\u2026' },
  { id: 'markup', scope: 'pdf', def: 'KeyH', label: 'Highlighter' },
  { id: 'lines', scope: 'pdf', def: 'KeyU', label: 'Underline and strike-through' },
  { id: 'proof', scope: 'pdf', def: 'KeyR', label: 'Proof: replace, delete or insert' },
  { id: 'pen', scope: 'pdf', def: 'KeyP', label: 'Pen' },
  { id: 'eraser', scope: 'pdf', def: 'KeyE', label: 'Eraser' },
  { id: 'text', scope: 'pdf', def: 'KeyT', label: 'Text box' },
  { id: 'comment', scope: 'pdf', def: 'KeyN', label: 'Comment' },
  { id: 'select', scope: 'pdf', def: 'KeyV', label: 'Select marks' },
  { id: 'bookmark', scope: 'pdf', def: 'KeyB', label: 'Bookmark the page' },
];
const KEYS = { mine: store.get('keys', {}), at: store.get('keysAt', 0), listen: null };
const keyOf = id => KEYS.mine[id] || KEY_ACTS.find(a => a.id === id).def;
const comboOf = ev => [ev.ctrlKey && 'Ctrl', ev.altKey && 'Alt', ev.shiftKey && 'Shift', ev.metaKey && 'Meta'].filter(Boolean).concat(ev.code).join('+');
const keyIs = (ev, id) => comboOf(ev) === keyOf(id);
// (In the library, or the reader: a shortcut for both is in each.)
const inScope = (a, scope) => a.scope === scope || a.scope === 'both';
const scopesMeet = (a, b) => a.scope === 'both' || b.scope === 'both' || a.scope === b.scope;
const KEY_NAMES = { Minus: '\u2212', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: '\'', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Backquote: '`', Space: 'Space', ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192' };
function keyLabel(combo) {
  const parts = combo.split('+'), code = parts.pop();
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : KEY_NAMES[code] || code;
  return parts.map(p => ({ Ctrl: '\u2303', Alt: '\u2325', Shift: '\u21e7', Meta: '\u2318' })[p]).join('') + key;
}
const keyHint = id => keyLabel(keyOf(id));
function keysSave() {
  KEYS.at = Date.now();
  store.set('keys', KEYS.mine);
  store.set('keysAt', KEYS.at);
  if (gs && SYNC.keys) sendPrefs({ keys: KEYS.mine, keysAt: KEYS.at });
}
function keysMerge(prefs) {
  if (SYNC.keys && prefs && prefs.keysAt > KEYS.at) { KEYS.mine = prefs.keys || {}; KEYS.at = prefs.keysAt; store.set('keys', KEYS.mine); store.set('keysAt', KEYS.at); }
}
// The ones that stay as they are.
const KEYS_FIXED = {
  lib: [['Return', 'Read the PDF'], ['\u2191 \u2193', 'Previous or next publication'], ['Letters', 'Jump in the sorted column'],
    ['/ or \u2318F', 'Search'], ['\u2318-click, \u21e7-click', 'Select several publications'], ['\u2318A', 'Select all shown'], ['Esc', 'Stop selecting, or close a window'], ['?', 'This list']],
  pdf: [['\u2318F', 'Search in the paper'], ['\u2318S', 'Save the marks now'], ['+ \u2212', 'Zoom in or out'], ['Esc', 'Drop the tool, or close the paper']],
};
function openShortcuts() {
  sheet = { mode: 'help' };
  KEYS.listen = null;
  const rows = scope => KEY_ACTS.filter(a => inScope(a, scope)).map(a =>
    `<tr><th><button type="button" class="key-set" data-key-id="${a.id}" title="Change it"><kbd>${esc(keyHint(a.id))}</kbd></button></th><td>${esc(a.label)}${KEYS.mine[a.id] ? ' <span class="key-mine">yours</span>' : ''}</td></tr>`).join('') +
    KEYS_FIXED[scope].map(([k, d]) => `<tr><th><kbd>${esc(k)}</kbd></th><td>${esc(d)}</td></tr>`).join('');
  showSheet(`<h2>Keyboard shortcuts</h2><p class="sheet-note">Click a shortcut in a box to change it, then press the keys you want. With several publications selected, the copy shortcuts copy all of them.</p>` +
    `<h3 class="keys-h">In the library</h3><table class="keys"><tbody>${rows('lib')}</tbody></table>` +
    `<h3 class="keys-h">Reading a paper</h3><table class="keys"><tbody>${rows('pdf')}</tbody></table>` +
    (Object.keys(KEYS.mine).length ? `<p><button type="button" class="btn" data-keys-reset>Back to the usual shortcuts</button></p>` : ''), 'Done');
  $('#sheetCancel').hidden = true;
}
$('#sheetBody').addEventListener('click', ev => {
  if (!sheet || sheet.mode !== 'help') return;
  if (ev.target.closest('[data-keys-reset]')) { KEYS.mine = {}; keysSave(); openShortcuts(); return; }
  const b = ev.target.closest('[data-key-id]');
  if (!b) return;
  $('#sheetBody').querySelectorAll('.key-set.listening').forEach(x => { x.classList.remove('listening'); x.innerHTML = `<kbd>${esc(keyHint(x.dataset.keyId))}</kbd>`; });
  KEYS.listen = b.dataset.keyId;
  b.classList.add('listening');
  b.innerHTML = '<kbd>Press keys\u2026</kbd>';
  sheetMsg('');
});
// While waiting for the new keys: Esc gives up; a combination already in
// use, or the browser's, is refused, with why.
document.addEventListener('keydown', ev => {
  if (!KEYS.listen || !sheet || sheet.mode !== 'help') return;
  ev.preventDefault();
  ev.stopImmediatePropagation();
  if (/^(Shift|Alt|Control|Meta|OS)(Left|Right)?$/.test(ev.code) || /^(Shift|Alt|Control|Meta)$/.test(ev.key)) return;
  const id = KEYS.listen, a = KEY_ACTS.find(x => x.id === id);
  if (ev.key === 'Escape') { KEYS.listen = null; openShortcuts(); return; }
  const combo = comboOf(ev);
  let why = '';
  if (ev.metaKey) why = '\u2318 shortcuts belong to the browser. Try \u2325 or \u2303 instead.';
  else if (inScope(a, 'lib') && !ev.altKey && !ev.ctrlKey) why = 'In the library, letters on their own jump through the list, so add \u2325 or \u2303.';
  else {
    const other = KEY_ACTS.find(x => x.id !== id && scopesMeet(x, a) && keyOf(x.id) === combo);
    if (other) why = keyLabel(combo) + ' is already for \u201c' + other.label + '\u201d.';
    const fixed = (a.scope === 'both' ? ['lib', 'pdf'] : [a.scope]).some(s => KEYS_FIXED[s].some(([k]) => k === keyLabel(combo))) || ['Escape', 'Enter', 'Tab'].includes(ev.code) || /^Arrow/.test(ev.code);
    if (!why && fixed) why = keyLabel(combo) + ' is already taken.';
  }
  if (why) { sheetMsg(why, true); return; }
  KEYS.listen = null;
  if (combo === a.def) delete KEYS.mine[id]; else KEYS.mine[id] = combo;
  keysSave();
  openShortcuts();
  toast(a.label + ': ' + keyLabel(combo), 2500);
}, true);
// What a reader shortcut does.
function runPdfKey(id) {
  const tog = t => { if (gs) setTool(V.tool === t ? 'read' : t); };
  if (id === 'quote') showQuote().then(sel => { if (sel) quoteCopy(); else toast('Select a passage to quote first', 1800); });
  else if (id === 'closeTab') { if (PTABS.active >= 0) closePaperTab(PTABS.active); }
  else if (id === 'notesView') toggleReaderNotes();
  else if (id === 'notesPop') { const e = V.entry && BYKEY.get(V.entry.k); if (e && gs) openNotesPop(e); }
  else if (id === 'done') readerDone();
  else if (id === 'markup') { if (gs) setTool(V.tool === 'highlight' ? 'read' : 'markup'); }
  else if (id === 'lines') { if (gs) setTool(LINE_TOOLS.has(V.tool) ? 'read' : 'lines'); }
  else if (id === 'bookmark') { if (V.doc) toggleBookmark(V.viewer.currentPageNumber); }
  // (As the Share menu's items: the key press lets the share sheet open.)
  else if (id === 'copyApa' || id === 'copyShort') {
    const e = V.entry;
    if (!e) return;
    if (id === 'copyApa') { const r = citeRef(e); copy(r.text, citeSaid('reference'), r.html); }
    else { const c = citeInText(e); copy(c.text, citeSaid('in-text citation'), c.html); }
  }
  else if (id === 'sharePages') { if (V.file) openSharePages(V.entry, V.file, true, 'page'); }
  else if (SHARE_KEYS[id]) { const b = $(`#vShare [data-vshare="${SHARE_KEYS[id]}"]`); if (b && V.file) b.click(); }
  else tog(id);
}

$('#keysBtn').addEventListener('click', openShortcuts);
