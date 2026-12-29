// Linden: Your own citation styles: a style kept as chips (which fields, in what order, how each looks, and the punctuation around it), and turned into a CSL style for citeproc-js (ownCsl). docs/custom-styles-plan.md.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/ownstyle.js'] = '2026-12-29.04';
/* ---- a style, as chips */
// A style is { name, base, t: { cite, article, book... }, and the rest of
// it, for every type (OWN_REST) }. A chip is { f, form, b, a, st, w }: the
// field; the form it takes; the punctuation before and after it, which is
// only there when the field is; its looks (i italic, b bold, q quoted,
// s small capitals); and, for a chip of your own words, the words.
const OWN_TYPES = [['cite', 'In-text citation'], ['article', 'Journal article'], ['book', 'Book'], ['chapter', 'Chapter'],
  ['conference', 'Conference paper'], ['thesis', 'Thesis'], ['report', 'Report'], ['web', 'Web page']];
// Which CSL types each of them is for. (Any other kind of work: as a book.)
const OWN_CSL_TYPES = { article: 'article-journal article-magazine article-newspaper article', chapter: 'chapter entry entry-encyclopedia entry-dictionary',
  conference: 'paper-conference', thesis: 'thesis', report: 'report', web: 'webpage post post-weblog' };
// The fields, and the forms each can take, the usual one first.
const OWN_FORMS = {
  author: ['last-i', 'last-first', 'i-last', 'first-last', 'last'], editor: ['i-last', 'last-i', 'last-first', 'first-last', 'last'],
  year: ['y'], title: ['s', 'T', 'as'], container: ['s', 'T', 'as', 'abbr'], volume: ['n'], issue: ['n'],
  pages: ['n', 'pp'], page: ['n', 'pp'], edition: ['ord'], publisher: ['n', 'place-n', 'n-place'], place: ['n'], kind: ['n'], number: ['n'], series: ['n'],
  doi: ['link', 'bare'], url: ['n'], seen: ['dmy', 'mdy'], num: ['n'], words: ['n'],
};
// What holds for every type, where a style doesn't say.
const OWN_REST = {
  and: 'and',             // "A and B", '&' or ''
  comma: 'auto',          // a comma before it: 'auto' (three or more), 'always', 'never', 'inverted' (after "Last, F.")
  max: 20, show: 19,      // a list's authors: more than max, and the first show are given, then et al.
  last: false,            // ... and the last author after them (APA)
  citeMax: 2, citeShow: 1, // the same, in the text
  allInverted: true,      // "Last, F." for every author, not only the first
  etalItalic: false,
  open: '(', close: ')', between: '; ', // around a citation, and between two
  each: false,            // each with its own: [1], [2]
  collapse: true,         // (Lee, 2020, 2021)
  citeSort: '',           // several cited at once: as you put them, or by 'author' or 'year'
  order: 'author',        // the list's order, or 'cited'
  then: 'year',           // ... then by year, or by title
  dash: '',               // for the same author again
  ranges: 'expanded',     // pages: expanded (481-503), minimal-two (481-503, 1124-31), chicago
  stop: 'always',         // a full stop at the end; 'unless-link'
  nodate: 'n.d.',         // '' for nothing
  ed: ['Ed.', 'Eds.'], edIn: 'after', // (Ed.) after an editor's name, Ed. after a comma ('comma'), or "edited by" before it ('before')
  edLead: ['short', ' (', ')'],       // ... for a book known by its editors: Ed. or 'long' (editor), and what's around it
  commaEtAl: false,       // a comma before et al., in the list
  gap: ' ',               // between initials
  accessed: 'long',       // months: in full, or 'short'
  lang: 'en-US',
};

const ownEsc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ownAt = o => Object.keys(o).filter(k => o[k] != null && o[k] !== '').map(k => ' ' + k + '="' + ownEsc(o[k]) + '"').join('');
const ownLooks = st => ({ 'font-style': /i/.test(st || '') ? 'italic' : null, 'font-weight': /b/.test(st || '') ? 'bold' : null,
  'font-variant': /s/.test(st || '') ? 'small-caps' : null, quotes: /q/.test(st || '') ? 'true' : null });

// People: "Last, F.", "First Last"...
function ownNames(S, variable, form, o) {
  const inverted = form === 'last-i' || form === 'last-first', initials = form === 'last-i' || form === 'i-last';
  const and = o.cite && S.citeAnd != null ? S.citeAnd : S.and;
  const comma = { always: 'always', never: 'never', inverted: 'after-inverted-name' }[S.comma] || 'contextual';
  const name = '<name' + ownAt({
    form: form === 'last' ? 'short' : null, and: and === '&' ? 'symbol' : and ? 'text' : null, delimiter: ', ',
    // (Two names in the running text, "First Last" or "Last": no comma.)
    'delimiter-precedes-last': S.comma !== 'never' && (o.cite || !inverted) ? 'contextual' : comma,
    'delimiter-precedes-et-al': S.commaEtAl && inverted ? 'always' : null,
    // (A name given as initials keeps its stops, in full names too.)
    initialize: initials ? null : 'false', 'initialize-with': '.' + (initials ? S.gap : ' '), 'name-as-sort-order': inverted ? (S.allInverted ? 'all' : 'first') : null,
    'sort-separator': inverted ? ', ' : null,
    'et-al-min': o.max ? o.max + 1 : null, 'et-al-use-first': o.max ? o.show : null, 'et-al-use-last': o.max && o.last ? 'true' : null }) + '/>';
  return { name, etal: S.etalItalic ? '<et-al font-style="italic"/>' : '' };
}
function ownAuthor(S, ch, o) {
  const n = ownNames(S, 'author', ch.form, o);
  // (No authors: the editors, said to be; no one at all: the title.)
  const ed = o.cite ? '' : '<label' + ownAt({ form: S.edLead[0], prefix: S.edLead[1], suffix: S.edLead[2] }) + '/>';
  return '<names variable="author"' + ownAt(ownLooks(ch.st)) + '>' + n.name + n.etal + '<substitute><names variable="editor">' + n.name + n.etal + ed +
    '</names>' + (o.cite ? '<text macro="cite-title"/>' : '<text macro="title-' + o.type + '"/>') + '</substitute></names>';
}
function ownEditor(S, ch) {
  const n = ownNames(S, 'editor', ch.form, { max: S.edMax || S.max, show: S.edShow || S.show });
  const label = '<label' + ownAt(S.edIn === 'before' ? { form: 'verb', suffix: ' ' } : { form: 'short', prefix: S.edIn === 'after' ? ' (' : ', ', suffix: S.edIn === 'after' ? ')' : '' }) + '/>';
  // (Said to be before the names: then only once, for all of them.)
  return '<names variable="editor"' + ownAt(ownLooks(ch.st)) + '>' + (S.edIn === 'before' ? label + n.name + n.etal : n.name + n.etal + label) + '</names>';
}
const ownText = (variable, ch, more) => '<text' + ownAt(Object.assign({ variable }, more, ownLooks(ch.st))) + '/>';
const ownCase = form => form === 'T' ? { 'text-case': 'title' } : {};
const ownIf = (test, then, other) => '<choose><if' + ownAt(test) + '>' + then + '</if>' + (other ? '<else>' + other + '</else>' : '') + '</choose>';

// One chip, as CSL. Each is a group with its punctuation, which prints
// nothing, punctuation included, when its field is empty.
function ownChip(S, ch, o) {
  let x = '';
  switch (ch.f) {
    case 'author': x = ownAuthor(S, ch, o); break;
    case 'editor': x = ownEditor(S, ch); break;
    // (With the letter that tells two of the same year apart: 2011a. Not
    // dated: "forthcoming" and the like, else n.d.)
    case 'year': {
      const none = S.nodate ? '<group><text value="' + ownEsc(S.nodate) + '"/><text variable="year-suffix" prefix="-"/></group>' : '';
      x = '<choose><if variable="issued"><group><date variable="issued"><date-part name="year"/></date><text variable="year-suffix"/></group></if>' +
        '<else-if variable="status"><group><text variable="status"' + ownAt({ 'text-case': !o.cite && /^\s*$/.test(ch.b) ? 'capitalize-first' : null }) + '/><text variable="year-suffix" prefix="-"/></group></else-if>' + (none ? '<else>' + none + '</else>' : '') + '</choose>';
      break;
    }
    case 'title': x = o.cite ? '<text macro="cite-title"/>' : '<text macro="title-' + o.type + '"/>'; break;
    case 'container': x = ownText('container-title', ch, Object.assign(ownCase(ch.form), ch.form === 'abbr' ? { form: 'short' } : {})); break;
    case 'volume': x = ownText('volume', ch); break;
    case 'issue': x = ownText('issue', ch); break;
    case 'pages': x = (ch.form === 'pp' ? '<label variable="page" form="short" suffix=" "/>' : '') + ownText('page', ch); break;
    case 'page': x = (ch.form === 'pp' ? '<label variable="locator" form="short" suffix=" "/>' : ownIf({ locator: 'page', match: 'none' }, '<label variable="locator" form="short" suffix=" "/>')) + ownText('locator', ch); break;
    case 'edition': x = ownIf({ 'is-numeric': 'edition' }, '<group delimiter=" "><number variable="edition" form="ordinal"' + ownAt(ownLooks(ch.st)) + '/><text term="edition" form="short"/></group>', ownText('edition', ch)); break;
    // (With its city, in one: "Oxford: Oxford University Press".)
    case 'publisher': {
      const pub = ownText('publisher', ch), place = ownText('publisher-place', ch);
      x = ch.form === 'place-n' ? '<group delimiter=": ">' + place + pub + '</group>' : ch.form === 'n-place' ? '<group delimiter=", ">' + pub + place + '</group>' : pub;
      break;
    }
    case 'place': x = ownText('publisher-place', ch); break;
    case 'kind': x = ownText('genre', ch); break;
    case 'number': x = ownText('number', ch); break;
    case 'series': x = ownText('collection-title', ch); break;
    case 'doi': x = ownText('DOI', ch, ch.form === 'bare' ? {} : { prefix: 'https://doi.org/' }); break;
    case 'url': x = ownText('URL', ch); break;
    case 'seen': {
      const m = '<date-part name="month"' + (S.accessed === 'short' ? ' form="short"' : ''), y = '<date-part name="year"';
      x = '<date variable="accessed">' + (ch.form === 'mdy' ? m + ' suffix=" "/>' + '<date-part name="day" suffix=", "/>' + y + '/>' : '<date-part name="day" suffix=" "/>' + m + ' suffix=" "/>' + y + '/>') + '</date>';
      break;
    }
    case 'num': x = ownText('citation-number', ch); break;
    // (Before the book or its editors, "In" say: only when there's one.)
    case 'words': {
      const next = o.row[o.row.indexOf(ch) + 1], w = '<text' + ownAt(Object.assign({ value: ch.w, prefix: ch.b, suffix: ch.a }, ownLooks(ch.st))) + '/>';
      return next && (next.f === 'editor' || next.f === 'container') ? ownIf({ variable: 'container-title editor', match: 'any' }, w) : w;
    }
    default: return '';
  }
  x = '<group' + ownAt({ prefix: ch.b, suffix: ch.a }) + '>' + x + '</group>';
  // A web address only where there's no DOI beside it; when it was looked
  // at, only with the address.
  if (ch.f === 'url' && o.row.some(c => c.f === 'doi')) x = ownIf({ variable: 'DOI', match: 'none' }, x);
  if (ch.f === 'seen') x = ownIf({ variable: 'URL' }, x);
  return x;
}
// One type's line.
function ownLine(S, type) {
  const row = S.t[type], line = row.map(ch => ownChip(S, ch, { type, row, max: S.max, show: S.show, last: S.last })).join('');
  const stopped = '<group suffix=".">' + line + '</group>', open = '<group>' + line + '</group>';
  if (S.stop !== 'unless-link') return stopped;
  const links = row.filter(c => c.f === 'doi' || c.f === 'url').map(c => c.f === 'doi' ? 'DOI' : 'URL').join(' ');
  return links ? ownIf({ variable: links, match: 'any' }, open, stopped) : stopped;
}

// The style as CSL.
function ownCsl(style) {
  const S = Object.assign({}, OWN_REST, style), types = OWN_TYPES.map(t => t[0]).filter(t => t !== 'cite' && S.t[t]);
  const cite = S.t.cite, numbered = cite.some(c => c.f === 'num'), dated = cite.some(c => c.f === 'year');
  const macros = types.map(t => {
    const ch = S.t[t].find(c => c.f === 'title') || { form: 's', st: '' };
    return '<macro name="title-' + t + '">' + ownText('title', ch, ownCase(ch.form)) + '</macro>' + '<macro name="line-' + t + '">' + ownLine(S, t) + '</macro>';
  }).join('');
  // (A title in the text, for a work with no author: as it looks in the
  // list, for a book or an article.)
  const looksOf = t => { const ch = S.t[t].find(c => c.f === 'title') || { form: 's', st: '' }; return /[iq]/.test(ch.st) ? ch : Object.assign({}, ch, { st: t === 'book' ? 'i' : 'q' }); };
  const T = ch => ownText('title', ch, Object.assign({ form: 'short', 'text-case': 'title' }));
  const citeTitle = '<macro name="cite-title">' + ownIf({ type: 'article-journal article-magazine article-newspaper chapter paper-conference webpage' + (looksOf('web').st.includes('i') ? '-' : ''), match: 'any' }, T(looksOf('article')), T(looksOf('book'))) + '</macro>';
  const branch = types.filter(t => t !== 'book').map((t, i) => '<' + (i ? 'else-if' : 'if') + ' type="' + OWN_CSL_TYPES[t] + '" match="any"><text macro="line-' + t + '"/></' + (i ? 'else-if' : 'if') + '>').join('') + '<else><text macro="line-book"/></else>';
  const o = { cite: true, row: cite, max: S.citeMax, show: S.citeShow };
  // (No year to tell two works by the same author apart: the title.)
  const apart = numbered || dated || cite.some(c => c.f === 'title') ? '' : ownIf({ disambiguate: 'true' }, '<text macro="cite-title" prefix=", "/>');
  const at = cite.findIndex(c => c.f === 'author');
  // (An author and the year after it: what's between them is given to the
  // pair, so it goes when the author does, as in "Lee, 2020, 2021".)
  const pair = at >= 0 && cite[at + 1] && cite[at + 1].f === 'year';
  const citeLine = cite.map((ch, i) => {
    if (pair && i === at) return '<group' + ownAt({ delimiter: ch.a + cite[i + 1].b }) + '>' + ownChip(S, Object.assign({}, ch, { a: '' }), o) + ownChip(S, Object.assign({}, cite[i + 1], { b: '' }), o) + '</group>';
    return pair && i === at + 1 ? '' : ownChip(S, ch, o) + (i === at ? apart : '');
  }).join('');
  const citeSort = { author: '<sort><key macro="by"/><key variable="issued"/></sort>', year: '<sort><key variable="issued"/></sort>' }[S.citeSort] || '';
  const key = '<macro name="by"><names variable="author"><name name-as-sort-order="all" form="long"/><substitute><names variable="editor"/><text variable="title"/></substitute></names></macro>';
  const sort = S.order === 'cited' ? '' : '<sort><key macro="by"/>' + (S.then === 'title' ? '' : '<key variable="issued"/>') + '<key variable="title"/></sort>';
  const num = numbered ? '<text variable="citation-number"' + ownAt({ prefix: S.numOpen == null ? S.open : S.numOpen, suffix: S.numClose == null ? S.close : S.numClose }) + '/>' : '';
  return '<?xml version="1.0" encoding="utf-8"?>\n<style' + ownAt({ xmlns: 'http://purl.org/net/xbiblio/csl', class: 'in-text', version: '1.0', 'demote-non-dropping-particle': 'sort-only', 'page-range-format': S.ranges, 'default-locale': S.lang }) + '>' +
    '<info><title>' + ownEsc(S.name) + '</title><id>' + ownEsc(S.id || 'own') + '</id><category citation-format="' + (numbered ? 'numeric' : dated ? 'author-date' : 'author') + '"/><updated>2026-01-01T00:00:00+00:00</updated></info>' +
    '<locale xml:lang="en"><terms><term name="editor" form="short"><single>' + ownEsc(S.ed[0]) + '</single><multiple>' + ownEsc(S.ed[1]) + '</multiple></term><term name="editor" form="verb">edited by</term></terms></locale>' +
    key + citeTitle + macros +
    '<citation' + ownAt(numbered ? { collapse: S.collapse ? 'citation-number' : null } : { 'disambiguate-add-names': 'true', 'disambiguate-add-givenname': 'true', 'givenname-disambiguation-rule': 'primary-name-with-initials',
      'disambiguate-add-year-suffix': dated ? 'true' : null, collapse: S.collapse && dated ? 'year' : null }) + '>' +
    (numbered ? '<sort><key variable="citation-number"/></sort>' : citeSort) +
    '<layout' + ownAt(S.each ? { delimiter: S.between } : { prefix: S.open, suffix: S.close, delimiter: S.between }) + '>' + (S.each ? '<group' + ownAt({ prefix: S.open, suffix: S.close }) + '>' + citeLine + '</group>' : citeLine) + '</layout></citation>' +
    '<bibliography' + ownAt({ 'hanging-indent': numbered ? null : 'true', 'second-field-align': numbered ? 'flush' : null, 'subsequent-author-substitute': S.dash }) + '>' + sort +
    '<layout>' + num + '<choose>' + branch + '</choose></layout></bibliography></style>';
}

// What a work without some of a line's fields can leave: "This'," at the
// end, or a stop and then a comma. (The engine's HTML in, and out.)
function ownTidy(h) {
  return h.replace(/,([\u2019\u201d]?(?:<\/i>)?)\.(?=\s*(?:<\/div>\s*)*$)/, '$1.').replace(/\.([\u2019\u201d]),/g, '.$1').replace(/<\/i>\.,/g, '</i>.')
    .replace(/([\u2019\u201d]),\.(?=\s*(?:<\/div>\s*)*$)/, '$1.');
}

/* ---- the styles to start from */
const ownC = (f, form, b, a, st, w) => { const c = { f, form: form || OWN_FORMS[f][0], b: b || '', a: a || '', st: st || '' }; if (w) c.w = w; return c; };
const OWN_BASES = (() => {
  const c = ownC;
  return {
    apa: { name: 'APA', and: '&', comma: 'always', max: 20, show: 19, last: true, citeMax: 2, citeSort: 'author', stop: 'unless-link', t: {
      cite: [c('author', 'last'), c('year', 'y', ', '), c('page', 'pp', ', ')],
      article: [c('author', 'last-i', '', '.'), c('year', 'y', ' (', ').'), c('title', 's', ' ', '.'), c('container', 'T', ' ', '', 'i'), c('volume', 'n', ', ', '', 'i'), c('issue', 'n', '(', ')'), c('pages', 'n', ', '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      book: [c('author', 'last-i', '', '.'), c('year', 'y', ' (', ').'), c('title', 's', ' ', '', 'i'), c('edition', 'ord', ' (', ')'), c('publisher', 'n', '. '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      chapter: [c('author', 'last-i', '', '.'), c('year', 'y', ' (', ').'), c('title', 's', ' ', '.'), c('words', 'n', ' ', '', '', 'In'), c('editor', 'i-last', ' ', ','), c('container', 's', ' ', '', 'i'), c('pages', 'pp', ' (', ')'), c('publisher', 'n', '. '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      conference: [c('author', 'last-i', '', '.'), c('year', 'y', ' (', ').'), c('title', 's', ' ', '.'), c('container', 'T', ' ', '', 'i'), c('pages', 'n', ', '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      thesis: [c('author', 'last-i', '', '.'), c('year', 'y', ' (', ').'), c('title', 's', ' ', '', 'i'), c('kind', 'n', ' [', ']'), c('publisher', 'n', '. '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      report: [c('author', 'last-i', '', '.'), c('year', 'y', ' (', ').'), c('title', 's', ' ', '', 'i'), c('number', 'n', ' (No. ', ')'), c('publisher', 'n', '. '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      web: [c('author', 'last-i', '', '.'), c('year', 'y', ' (', ').'), c('title', 's', ' ', '', 'i'), c('container', 'as', '. '), c('url', 'n', '. ')] } },
    chicago: { name: 'Chicago', and: 'and', comma: 'always', allInverted: false, max: 6, show: 3, citeMax: 2, ranges: 'chicago', edIn: 'before', ed: ['ed.', 'eds.'], edLead: ['short', ', ', ''], t: {
      cite: [c('author', 'last'), c('year', 'y', ' '), c('page', 'n', ', ')],
      article: [c('author', 'last-first', '', '.'), c('year', 'y', ' ', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'T', ' ', '', 'i'), c('volume', 'n', ' '), c('issue', 'n', ' (', ')'), c('pages', 'n', ': '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      book: [c('author', 'last-first', '', '.'), c('year', 'y', ' ', '.'), c('title', 'T', ' ', '', 'i'), c('edition', 'ord', '. '), c('publisher', 'n', '. '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      chapter: [c('author', 'last-first', '', '.'), c('year', 'y', ' ', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'T', ' In ', '', 'i'), c('editor', 'first-last', ', '), c('publisher', 'n', '. '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      conference: [c('author', 'last-first', '', '.'), c('year', 'y', ' ', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'T', ' ', '', 'i'), c('editor', 'first-last', ', '), c('pages', 'n', ', '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      thesis: [c('author', 'last-first', '', '.'), c('year', 'y', ' ', '.'), c('title', 'T', ' ', '.', 'q'), c('kind', 'n', ' '), c('publisher', 'n', ', '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      report: [c('author', 'last-first', '', '.'), c('year', 'y', ' ', '.'), c('title', 'T', ' ', '', 'i'), c('number', 'n', '. No. '), c('publisher', 'n', '. '), c('doi', 'link', '. '), c('url', 'n', '. ')],
      web: [c('author', 'last-first', '', '.'), c('year', 'y', ' ', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'as', ' '), c('url', 'n', '. ')] } },
    mla: { name: 'MLA', and: 'and', comma: 'always', allInverted: false, max: 2, show: 1, citeMax: 2, ranges: 'minimal-two', edIn: 'before', edLead: ['long', ', ', ''], commaEtAl: true, then: 'title', dash: '\u2014\u2014\u2014', nodate: '', t: {
      cite: [c('author', 'last'), c('page', 'n', ' ')],
      article: [c('author', 'last-first', '', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'T', ' ', '', 'i'), c('volume', 'n', ', vol. '), c('issue', 'n', ', no. '), c('year', 'y', ', '), c('pages', 'pp', ', '), c('doi', 'link', ', '), c('url', 'n', ', ')],
      book: [c('author', 'last-first', '', '.'), c('title', 'T', ' ', '.', 'i'), c('edition', 'ord', ' ', ','), c('publisher', 'n', ' '), c('year', 'y', ', '), c('doi', 'link', ', '), c('url', 'n', ', ')],
      chapter: [c('author', 'last-first', '', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'T', ' ', '', 'i'), c('editor', 'first-last', ', '), c('publisher', 'n', ', '), c('year', 'y', ', '), c('pages', 'pp', ', '), c('doi', 'link', ', '), c('url', 'n', ', ')],
      conference: [c('author', 'last-first', '', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'T', ' ', '', 'i'), c('editor', 'first-last', ', '), c('year', 'y', ', '), c('pages', 'pp', ', '), c('doi', 'link', ', '), c('url', 'n', ', ')],
      thesis: [c('author', 'last-first', '', '.'), c('title', 'T', ' ', '.', 'i'), c('year', 'y', ' '), c('publisher', 'n', '. '), c('kind', 'n', ', '), c('doi', 'link', ', '), c('url', 'n', ', ')],
      report: [c('author', 'last-first', '', '.'), c('title', 'T', ' ', '.', 'i'), c('number', 'n', ' no. ', ','), c('publisher', 'n', ' '), c('year', 'y', ', '), c('doi', 'link', ', '), c('url', 'n', ', ')],
      web: [c('author', 'last-first', '', '.'), c('title', 'T', ' ', '.', 'q'), c('container', 'as', ' ', '', 'i'), c('year', 'y', ', '), c('url', 'n', ', ')] } },
    harvard: { name: 'Harvard', and: 'and', comma: 'never', max: 3, show: 1, citeMax: 3, etalItalic: true, gap: '', citeSort: 'year', lang: 'en-GB', nodate: 'no date', ed: ['ed.', 'eds'], t: {
      cite: [c('author', 'last'), c('year', 'y', ', '), c('page', 'pp', ', ')],
      article: [c('author', 'last-i'), c('year', 'y', ' (', ')'), c('title', 's', ' ', ',', 'q'), c('container', 'T', ' ', '', 'i'), c('volume', 'n', ', '), c('issue', 'n', '(', ')'), c('pages', 'pp', ', '), c('doi', 'link', '. Available at: '), c('url', 'n', '. Available at: '), c('seen', 'dmy', ' (Accessed: ', ')')],
      book: [c('author', 'last-i'), c('year', 'y', ' (', ')'), c('title', 's', ' ', '.', 'i'), c('edition', 'ord', ' ', '.'), c('publisher', 'place-n', ' '), c('doi', 'link', '. Available at: '), c('url', 'n', '. Available at: '), c('seen', 'dmy', ' (Accessed: ', ')')],
      chapter: [c('author', 'last-i'), c('year', 'y', ' (', ')'), c('title', 's', ' ', ',', 'q'), c('editor', 'i-last', ' in '), c('container', 's', ' ', '.', 'i'), c('publisher', 'place-n', ' '), c('pages', 'pp', ', '), c('doi', 'link', '. Available at: '), c('url', 'n', '. Available at: '), c('seen', 'dmy', ' (Accessed: ', ')')],
      conference: [c('author', 'last-i'), c('year', 'y', ' (', ')'), c('title', 's', ' ', ',', 'q'), c('editor', 'i-last', ' in '), c('container', 's', ' ', '.', 'i'), c('publisher', 'place-n', ' '), c('pages', 'pp', ', '), c('doi', 'link', '. Available at: '), c('url', 'n', '. Available at: '), c('seen', 'dmy', ' (Accessed: ', ')')],
      thesis: [c('author', 'last-i'), c('year', 'y', ' (', ')'), c('title', 's', ' ', '', 'i'), c('kind', 'n', '. '), c('publisher', 'n', '. '), c('doi', 'link', '. Available at: '), c('url', 'n', '. Available at: '), c('seen', 'dmy', ' (Accessed: ', ')')],
      report: [c('author', 'last-i'), c('year', 'y', ' (', ')'), c('title', 's', ' ', '', 'i'), c('number', 'n', '. ', '.'), c('publisher', 'place-n', ' '), c('doi', 'link', '. Available at: '), c('url', 'n', '. Available at: '), c('seen', 'dmy', ' (Accessed: ', ')')],
      web: [c('author', 'last-i'), c('year', 'y', ' (', ')'), c('title', 's', ' ', '', 'i'), c('container', 'as', ', ', '', 'i'), c('url', 'n', '. Available at: '), c('seen', 'dmy', ' (Accessed: ', ')')] } },
    ieee: { name: 'IEEE', and: 'and', comma: 'always', max: 6, show: 1, etalItalic: true, open: '[', close: ']', between: ', ', each: true, collapse: false, order: 'cited', edIn: 'comma', edLead: ['short', ', ', ''], accessed: 'short', stop: 'unless-link', t: {
      cite: [c('num'), c('page', 'pp', ', ')],
      article: [c('author', 'i-last', '', ','), c('title', 's', ' ', ',', 'q'), c('container', 'abbr', ' ', '', 'i'), c('volume', 'n', ', vol. '), c('issue', 'n', ', no. '), c('pages', 'pp', ', '), c('year', 'y', ', '), c('doi', 'bare', ', doi: '), c('url', 'n', '. [Online]. Available: ')],
      book: [c('author', 'i-last', '', ','), c('title', 's', ' ', '', 'i'), c('edition', 'ord', ', '), c('publisher', 'place-n', '. '), c('year', 'y', ', '), c('doi', 'bare', '. doi: '), c('url', 'n', '. [Online]. Available: ')],
      chapter: [c('author', 'i-last', '', ','), c('title', 's', ' ', ',', 'q'), c('container', 's', ' in ', '', 'i'), c('editor', 'i-last', ', '), c('publisher', 'place-n', ', '), c('year', 'y', ', '), c('pages', 'pp', ', '), c('doi', 'bare', '. doi: '), c('url', 'n', '. [Online]. Available: ')],
      conference: [c('author', 'i-last', '', ','), c('title', 's', ' ', ',', 'q'), c('container', 'T', ' in ', '', 'i'), c('publisher', 'n', ', '), c('year', 'y', ', '), c('pages', 'pp', ', '), c('doi', 'bare', '. doi: '), c('url', 'n', '. [Online]. Available: ')],
      thesis: [c('author', 'i-last', '', ','), c('title', 's', ' ', ',', 'q'), c('kind', 'n', ' '), c('publisher', 'n', ', '), c('year', 'y', ', '), c('doi', 'bare', '. doi: '), c('url', 'n', '. [Online]. Available: ')],
      report: [c('author', 'i-last', '', ','), c('title', 's', ' ', ',', 'q'), c('publisher', 'n-place', ' '), c('number', 'n', ', '), c('year', 'y', ', '), c('doi', 'bare', '. doi: '), c('url', 'n', '. [Online]. Available: ')],
      web: [c('author', 'i-last', '', ','), c('title', 's', ' ', ',', 'q'), c('container', 'as', ' '), c('seen', 'mdy', '. Accessed: '), c('url', 'n', '. [Online]. Available: ')] } },
  };
})();

/* ---- yours, kept with your account */
// In your preferences (ownStyles), so every device has them. A style's id
// is "own:" and a few letters: used wherever a style's id is.
const OWN = { list: store.get('ownStyles', []), s: null, type: 'article', at: -1, undo: [], drag: null, skip: 0, t: 0 };
const isOwn = id => /^own:/.test(id || '');
const ownFind = id => OWN.list.find(s => s.id === id);
function ownKeep(list) {
  OWN.list = list;
  store.set('ownStyles', list);
  sendPrefs({ ownStyles: list });
}
// From your account, on opening. (An engine for one that's changed is made again.)
function ownMerge(prefs) {
  if (!prefs || !Array.isArray(prefs.ownStyles)) return;
  const was = new Map(OWN.list.map(s => [s.id, JSON.stringify(s)]));
  OWN.list = prefs.ownStyles.filter(s => s && isOwn(s.id) && s.t && s.t.cite);
  store.set('ownStyles', OWN.list);
  OWN.list.forEach(s => { if (was.get(s.id) !== JSON.stringify(s)) CITE.engines.delete(s.id); });
}
// A publication as one of your styles wants it: titles in sentence case,
// where it asks for that, as APA has them here (names keep their capitals).
function ownItem(S, item, e) {
  if (!item || !e) return item;
  const type = Object.keys(OWN_CSL_TYPES).find(t => OWN_CSL_TYPES[t].split(' ').includes(item.type)) || 'book', out = Object.assign({}, item);
  const form = f => (S.t[type].find(c => c.f === f) || {}).form;
  if (form('title') === 's' && item.title) out.title = sentenceCase(item.title, rawOf(e, 'title'));
  if (form('container') === 's' && item['container-title']) out['container-title'] = sentenceCase(item['container-title'], rawOf(e, 'booktitle'));
  return out;
}

/* ---- the sheet */
// The works shown: one of each type.
const OWN_WORKS = (() => {
  const n = (...l) => l.map(x => ({ family: x[0], given: x[1] })), y = (...d) => ({ 'date-parts': [d] });
  const oup = { publisher: 'Oxford University Press', 'publisher-place': 'Oxford' };
  return {
    article: { type: 'article-journal', author: n(['Treisman', 'Anne M.'], ['Gelade', 'Garry']), issued: y(1980), title: 'A feature-integration theory of attention', 'container-title': 'Cognitive Psychology', 'container-title-short': 'Cogn. Psychol.', volume: '12', issue: '1', page: '97\u2013136', DOI: '10.1016/0010-0285(80)90005-5' },
    book: Object.assign({ type: 'book', author: n(['Siegel', 'Susanna']), issued: y(2010), title: 'The contents of visual experience', edition: '2' }, oup),
    chapter: Object.assign({ type: 'chapter', author: n(['Burge', 'Tyler']), issued: y(2006), title: 'Perception and its objects', editor: n(['Gendler', 'Tamar Szab\u00f3'], ['Hawthorne', 'John']), 'container-title': 'Perceptual experience', page: '481\u2013503' }, oup),
    conference: { type: 'paper-conference', author: n(['Vaswani', 'Ashish'], ['Shazeer', 'Noam'], ['Parmar', 'Niki'], ['Uszkoreit', 'Jakob']), issued: y(2017), title: 'Attention is all you need', 'container-title': 'Advances in neural information processing systems', page: '5998\u20136008', publisher: 'Curran Associates', 'publisher-place': 'Long Beach' },
    thesis: { type: 'thesis', author: n(['Shannon', 'Claude E.']), issued: y(1940), title: 'An algebra for theoretical genetics', genre: 'PhD dissertation', publisher: 'Massachusetts Institute of Technology' },
    report: { type: 'report', author: n(['Marr', 'David']), issued: y(1976), title: 'Early processing of visual information', number: '340', publisher: 'MIT AI Laboratory', 'publisher-place': 'Cambridge, MA' },
    web: { type: 'webpage', author: n(['Crane', 'Tim'], ['French', 'Craig']), issued: y(2021), title: 'The problem of perception', 'container-title': 'Stanford Encyclopedia of Philosophy', URL: 'https:\/\/plato.stanford.edu/entries/perception-problem/', accessed: y(2026, 12, 23) },
  };
})();
Object.keys(OWN_WORKS).forEach(k => { OWN_WORKS[k].id = k; });
const OWN_FIELDS = { author: 'Authors', editor: 'Editors', year: 'Year', title: 'Title', container: 'Journal or book', volume: 'Volume', issue: 'Issue', pages: 'Pages', page: 'Page cited', edition: 'Edition', publisher: 'Publisher', place: 'City', kind: 'Kind of thesis', number: 'Number', series: 'Series', doi: 'DOI', url: 'Web address', seen: 'Date looked at', num: 'Its number', words: 'Words' };
const OWN_STOCK = [['Who', ['author', 'editor']], ['What', ['title', 'container', 'edition', 'kind', 'series']], ['When', ['year', 'seen']], ['Where in it', ['volume', 'issue', 'pages', 'number', 'page', 'num']], ['Published', ['publisher', 'place']], ['Links', ['doi', 'url']], ['Your own', ['words']]];
// (Which fields a type can have; the rest aren't offered.)
const OWN_HAS = { cite: ['author', 'title', 'year', 'page', 'num', 'words'],
  article: ['author', 'title', 'container', 'year', 'volume', 'issue', 'pages', 'doi', 'url', 'seen', 'words'],
  book: ['author', 'editor', 'title', 'edition', 'series', 'volume', 'year', 'publisher', 'place', 'doi', 'url', 'seen', 'words'],
  chapter: ['author', 'editor', 'title', 'container', 'edition', 'series', 'volume', 'year', 'pages', 'publisher', 'place', 'doi', 'url', 'seen', 'words'],
  conference: ['author', 'editor', 'title', 'container', 'series', 'volume', 'year', 'pages', 'publisher', 'place', 'doi', 'url', 'seen', 'words'],
  thesis: ['author', 'title', 'kind', 'year', 'publisher', 'place', 'doi', 'url', 'seen', 'words'],
  report: ['author', 'title', 'number', 'series', 'year', 'publisher', 'place', 'doi', 'url', 'seen', 'words'],
  web: ['author', 'title', 'container', 'year', 'url', 'seen', 'doi', 'words'] };
const ownTitleCase = s => s.replace(/(^|[\s:-])(?!(?:a|an|and|the|of|for|in|on|to|or|its)\b)(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase()).replace(/^\p{Ll}/u, c => c.toUpperCase());
// A chip's words, for the work shown: as near as a chip can say it (the
// list below is the real thing).
function ownSay(ch, type) {
  const w = OWN_WORKS[type === 'cite' ? 'article' : type], S = Object.assign({}, OWN_REST, OWN.s);
  const ini = g => g.split(' ').map(x => x[0] + '.').join(S.gap);
  const people = l => {
    const cite = type === 'cite', max = cite ? S.citeMax : S.max, one = (p, i) => {
      const f = !S.allInverted && i && /^last-/.test(ch.form) ? { 'last-i': 'i-last', 'last-first': 'first-last' }[ch.form] : ch.form;
      return { 'last-i': p.family + ', ' + ini(p.given), 'last-first': p.family + ', ' + p.given, 'i-last': ini(p.given) + ' ' + p.family, 'first-last': p.given + ' ' + p.family, last: p.family }[f];
    };
    if (l.length > max) return l.slice(0, cite ? S.citeShow : S.show).map(one).join(', ') + ' et al.';
    return l.length < 2 ? l.map(one).join('') : l.slice(0, -1).map(one).join(', ') + (/^last-/.test(ch.form) && S.comma !== 'never' ? ', ' : ' ') + (S.and || '') + ' ' + one(l[l.length - 1], l.length - 1);
  };
  const cased = s => ch.form === 'T' ? ownTitleCase(s) : s;
  const v = { author: () => people(w.author), editor: () => w.editor && people(w.editor), year: () => String(w.issued['date-parts'][0][0]), title: () => cased(w.title),
    container: () => ch.form === 'abbr' ? w['container-title-short'] || w['container-title'] : w['container-title'] && cased(w['container-title']), volume: () => w.volume, issue: () => w.issue,
    pages: () => w.page && (ch.form === 'pp' ? 'pp. ' : '') + w.page, page: () => (ch.form === 'pp' ? 'p. ' : '') + '104', edition: () => w.edition && '2nd ed.', place: () => w['publisher-place'], kind: () => w.genre, number: () => w.number,
    publisher: () => ch.form === 'place-n' && w['publisher-place'] ? w['publisher-place'] + ': ' + w.publisher : ch.form === 'n-place' && w['publisher-place'] ? w.publisher + ', ' + w['publisher-place'] : w.publisher,
    doi: () => w.DOI && (ch.form === 'bare' ? '' : 'https:\/\/doi.org/') + w.DOI, url: () => w.URL, seen: () => ch.form === 'mdy' ? 'December 23, 2026' : '23 December 2026', num: () => '1', words: () => ch.w }[ch.f];
  return (v && v()) || '';
}
const ownLookHTML = (ch, s) => {
  let h = esc(s);
  if (/q/.test(ch.st)) h = (OWN.s.lang === 'en-GB' ? '\u2018' : '\u201c') + h + (OWN.s.lang === 'en-GB' ? '\u2019' : '\u201d');
  if (/i/.test(ch.st)) h = '<i>' + h + '</i>';
  if (/b/.test(ch.st)) h = '<b>' + h + '</b>';
  return /s/.test(ch.st) ? '<span style="font-variant:small-caps">' + h + '</span>' : h;
};
const ownRow = () => OWN.s.t[OWN.type];
const ownCopy = x => JSON.parse(JSON.stringify(x));

function ownOpen(id) {
  const kept = id && ownFind(id), base = kept ? kept.base : { apa: 'apa', 'chicago-author-date': 'chicago', 'modern-language-association': 'mla', 'harvard-cite-them-right': 'harvard', ieee: 'ieee' }[CITE.id] || 'apa';
  OWN.s = kept ? ownCopy(kept) : Object.assign(ownCopy(OWN_BASES[base]), { base, name: 'My ' + OWN_BASES[base].name, id: '' });
  OWN.type = 'article'; OWN.at = -1; OWN.undo = [];
  sheet = { mode: 'ownstyle' };
  showSheet(sheetHead(kept ? 'Your citation style' : 'Make your own style', 'Save') +
    '<div class="os-set"><label>Name <input type="text" id="osName" maxlength="60" autocomplete="off" value="' + esc(OWN.s.name) + '"></label>' +
    '<label>Start from <select id="osFrom">' + Object.keys(OWN_BASES).map(k => '<option value="' + k + '"' + (k === base ? ' selected' : '') + '>' + OWN_BASES[k].name + '</option>').join('') + '</select></label>' +
    '<button type="button" class="btn" id="osUndo" disabled>Undo</button>' + (kept ? '<button type="button" class="btn" id="osDelete">Delete style\u2026</button>' : '') + '</div>' +
    '<div class="os-main"><nav class="os-types" id="osTypes" aria-label="Kinds of work"></nav><div class="os-work" id="osWork"></div></div><div class="os-prev" id="osPrev" aria-live="polite"></div>', 'Save');
  $('#sheet').classList.add('head-mode', 'os-mode');
  ownDraw();
}
// Before a change: as it was, for Undo.
function ownMark() {
  OWN.undo.push(JSON.stringify(OWN.s));
  if (OWN.undo.length > 100) OWN.undo.shift();
  $('#osUndo').disabled = false;
}
const ownChipHTML = (ch, i) => {
  // (One this example hasn't got, a web address say: its name, dimmed.)
  const has = ownSay(ch, OWN.type), say = has || OWN_FIELDS[ch.f], pt = s => s.trim() ? '<span class="os-pt" aria-hidden="true">' + esc(s.trim()) + '</span>' : '';
  return '<span class="os-u">' + pt(ch.b) + '<span class="os-chip' + (i === OWN.at ? ' on' : '') + (ch.f === 'words' ? ' words' : '') + (has ? '' : ' none') + '" role="button" tabindex="0" data-os-i="' + i + '" aria-pressed="' + (i === OWN.at) + '" aria-label="' + esc(OWN_FIELDS[ch.f] + ': ' + say) + '">' +
    '<small>' + OWN_FIELDS[ch.f] + '</small><span class="os-v">' + (has ? ownLookHTML(ch, say) : 'none here') + '</span></span>' + pt(ch.a) + '</span>';
};
function ownLineDraw() {
  const cite = OWN.type === 'cite', S = Object.assign({}, OWN_REST, OWN.s), end = s => cite && s ? '<span class="os-pt" aria-hidden="true">' + esc(s) + '</span>' : '';
  $('#osLine').innerHTML = end(S.open) + ownRow().map(ownChipHTML).join('') + end(S.close);
}
const ownSeg = (key, now, list) => '<div class="seg os-seg" role="radiogroup" data-os-rest="' + key + '">' + list.map(([v, name]) => '<button type="button" role="radio" aria-checked="' + (String(now) === String(v)) + '" data-v="' + esc(v) + '">' + esc(name) + '</button>').join('') + '</div>';
function ownDraw() {
  const S = Object.assign({}, OWN_REST, OWN.s), base = OWN_BASES[OWN.s.base], type = OWN.type;
  $('#osTypes').innerHTML = [...OWN_TYPES, ['all', 'Names and the list']].map(([k, name]) => {
    const changed = k !== 'all' && JSON.stringify(OWN.s.t[k]) !== JSON.stringify(base.t[k]);
    return '<button type="button" data-os-type="' + k + '" aria-pressed="' + (k === type) + '"><span>' + name + '</span>' + (changed ? '<i title="Changed"></i><span class="sr-only">, changed</span>' : '') + '</button>';
  }).join('');
  if (type === 'all') {
    const r = (name, h) => '<div class="os-r"><b>' + name + '</b>' + h + '</div>';
    $('#osWork').innerHTML = '<h3>Names and the list</h3><p class="hint">For every kind of work.</p><div class="os-ed">' +
      r('Last author', ownSeg('and', S.and, [['&', 'A & B'], ['and', 'A and B'], ['', 'A, B']])) +
      r('Comma before it', ownSeg('comma', S.comma, [['always', 'Always'], ['auto', 'If three or more'], ['never', 'Never']])) +
      r('Et al. after', ownSeg('max', S.max, [[1, '1'], [2, '2'], [3, '3'], [6, '6'], [10, '10'], [20, '20']])) +
      r('Then list', ownSeg('show', S.show, [[1, 'The first'], [3, 'The first 3'], [19, 'The first 19']])) +
      r('In the text, after', ownSeg('citeMax', S.citeMax, [[1, '1'], [2, '2'], [3, '3'], [5, '5']])) +
      r('Order', ownSeg('order', S.order, [['author', 'By author'], ['cited', 'As cited']])) +
      r('Same author again', ownSeg('dash', S.dash, [['', 'Name'], ['\u2014\u2014\u2014', '\u2014\u2014\u2014']])) +
      r('Page ranges', ownSeg('ranges', S.ranges, [['expanded', '481\u2013503, 1124\u20131131'], ['minimal-two', '481\u2013503, 1124\u201331']])) +
      r('At the end', ownSeg('stop', S.stop, [['always', 'A full stop'], ['unless-link', 'None after a link']])) + '</div>';
  } else {
    const row = ownRow(), ch = row[OWN.at], used = new Set(row.map(c => c.f)), S0 = S;
    $('#osWork').innerHTML = '<h3>' + OWN_TYPES.find(t => t[0] === type)[1] + '</h3><p class="hint">Drag to reorder, or off the line to remove. Click a part to change it. A part a work doesn\u2019t have is left out, with its punctuation.</p>' +
      '<div class="os-line" id="osLine" role="group" aria-label="The parts, in order"></div>' + (ch ? ownEdit(ch) : '') +
      (type === 'cite' ? '<div class="os-ed"><div class="os-r"><b>Around it</b>' + ownSeg('open', S0.open, [['(', '( )'], ['[', '[ ]'], ['', 'None']]) + '</div></div>' : '') +
      '<div class="os-stock" aria-label="Parts to add">' + OWN_STOCK.map(([name, fs]) => {
        const l = fs.filter(f => OWN_HAS[type].includes(f));
        return l.length ? '<div><h4>' + name + '</h4><div class="os-chips">' + l.map(f => '<span class="os-chip' + (used.has(f) && f !== 'words' ? ' used' : '') + '" role="button" tabindex="0" data-os-f="' + f + '">' + OWN_FIELDS[f] + '</span>').join('') + '</div></div>' : '';
      }).join('') + '</div>';
    ownLineDraw();
  }
  ownPreview();
}
// The chip picked: its form, its looks, and what's around it.
function ownEdit(ch) {
  const forms = OWN_FORMS[ch.f].filter(f => OWN.type !== 'cite' || ch.f !== 'author' || f === 'last' || f === 'first-last' || f === 'i-last');
  const said = forms.map(f => [f, ownSay(Object.assign({}, ch, { form: f }), OWN.type)]), NAMES = { as: 'As in your library', s: 'Sentence case', T: 'Title Case', abbr: 'Abbreviated' };
  const others = OWN.type !== 'cite' && OWN_TYPES.some(([k]) => k !== 'cite' && k !== OWN.type && OWN.s.t[k].some(c => c.f === ch.f));
  return '<div class="os-ed" id="osEd">' +
    (ch.f === 'words' ? '<div class="os-r"><b>Words</b><input type="text" id="osWords" maxlength="60" value="' + esc(ch.w || '') + '"></div>' : '') +
    (forms.length > 1 ? '<div class="os-r"><b>' + OWN_FIELDS[ch.f] + '</b><div class="os-forms">' + said.map(([f, s]) => '<button type="button" data-os-form="' + f + '" aria-pressed="' + (f === ch.form) + '">' + esc(NAMES[f] || s || f) + '</button>').join('') + '</div></div>' : '') +
    '<div class="os-r"><b>Looks</b><div class="os-forms">' + [['i', '<i>Italic</i>'], ['b', '<b>Bold</b>'], ['q', '\u201cQuoted\u201d'], ['s', '<span style="font-variant:small-caps">Small caps</span>']].map(([k, n]) => '<button type="button" data-os-st="' + k + '" aria-pressed="' + ch.st.includes(k) + '">' + n + '</button>').join('') + '</div></div>' +
    '<div class="os-r"><b>Around it</b><label>before <input type="text" class="os-p" id="osB" autocomplete="off" value="' + esc(ch.b) + '"></label><label>after <input type="text" class="os-p" id="osA" autocomplete="off" value="' + esc(ch.a) + '"></label></div>' +
    '<div class="os-foot">' + (others ? '<button type="button" class="btn" id="osSame">Same in every kind</button>' : '') + '<button type="button" class="btn" id="osCut">Remove</button></div></div>';
}
// The list as it will look, by the formatter itself.
function ownPreview() {
  clearTimeout(OWN.t);
  OWN.t = setTimeout(async () => {
    const box = $('#osPrev');
    if (!box || !sheet || sheet.mode !== 'ownstyle') return;
    let h;
    try {
      const engine = await ownEngine(OWN.s, k => OWN_WORKS[k]), ids = Object.keys(OWN_WORKS);
      engine.updateItems(ids);
      const [meta, list] = engine.makeBibliography();
      const cite = cslOut(ownTidy(engine.makeCitationCluster([{ id: 'article', locator: '104', label: 'page' }]))), two = cslOut(ownTidy(engine.makeCitationCluster([{ id: 'book' }, { id: 'web' }])));
      const row = (k, html) => '<button type="button" class="os-ref' + (k === 'cite' ? ' cite' : '') + '" data-os-type="' + k + '" aria-pressed="' + (k === OWN.type) + '">' + html + '</button>';
      h = row('cite', 'Features are bound by attention ' + cite.html + '. Some disagree ' + two.html + '.') + list.map((x, i) => row(meta.entry_ids[i][0], cslOut(ownTidy(x)).html)).join('');
    } catch (err) { h = '<p class="hint">' + (isOffline() ? 'You\u2019re offline, and the citation formatter isn\u2019t on this device yet, so this can\u2019t be shown.' : 'This couldn\u2019t be shown: ' + esc(errText(err))) + '</p>'; }
    if ($('#osPrev') === box) box.innerHTML = '<h3>How it looks</h3>' + h;
  }, 60);
}
// An engine for one of your styles.
async function ownEngine(S, item) {
  const CSL = await cslEngineLib(), lang = S.lang || 'en-US';
  await cslLocale('en-US');
  if (lang !== 'en-US') { try { await cslLocale(lang); } catch (err) { /* (en-US then) */ } }
  const engine = new CSL.Engine({ retrieveLocale: l => CITE.locales[l] || CITE.locales['en-US'], retrieveItem: item }, ownCsl(S), lang);
  engine.setOutputFormat('html');
  return engine;
}
function ownSave() {
  const s = OWN.s, name = $('#osName').value.trim();
  if (!name) { sheetMsg('Give it a name.', true); $('#osName').focus(); return; }
  s.name = name;
  const old = s.id && ownFind(s.id);
  if (!old) s.id = 'own:' + Math.random().toString(36).slice(2, 9);
  ownKeep(old ? OWN.list.map(x => x.id === s.id ? s : x) : [...OWN.list, s]);
  CITE.engines.delete(s.id);
  closeSheet();
  citeChoose(s.id, name);
  citeSettings();
  toast('Saved. ' + name + ' is your citation style now.', 3500);
}
function ownDelete() {
  const s = ownFind(OWN.s.id), was = OWN.list, on = CITE.id === s.id;
  ownKeep(OWN.list.filter(x => x.id !== s.id));
  CITE.recent = CITE.recent.filter(x => x.id !== s.id);
  store.set('citeRecent', CITE.recent);
  closeSheet();
  if (on) citeChoose('apa'); else sendPrefs({ citeRecent: CITE.recent });
  citeSettings();
  toast(s.name + ' deleted' + (on ? '; back to APA.' : '.'), 8000, { label: 'Undo', run: () => { ownKeep(was); if (on) citeChoose(s.id, s.name); citeSettings(); } });
}

/* ---- dragging, clicks and keys */
if ($('#sheetBody')) {
  const body = $('#sheetBody'), D = () => sheet && sheet.mode === 'ownstyle';
  const add = (f, n) => { ownMark(); ownRow().splice(n, 0, ownC(f, OWN.type === 'cite' && f === 'author' ? 'last' : '', n ? ' ' : '', '', '', f === 'words' ? 'in press' : '')); OWN.at = n; };
  body.addEventListener('pointerdown', ev => {
    const el = D() && ev.target.closest('.os-chip');
    if (!el || ev.button > 0 || OWN.drag) return;
    OWN.drag = { el, id: ev.pointerId, x: ev.clientX, y: ev.clientY, i: el.dataset.osI != null ? +el.dataset.osI : -1, f: el.dataset.osF, to: -1 };
  });
  document.addEventListener('pointermove', ev => {
    const d = OWN.drag;
    if (!d || ev.pointerId !== d.id) return;
    if (!d.ghost) {
      if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
      const r = d.el.getBoundingClientRect();
      d.dx = d.x - r.left; d.dy = d.y - r.top;
      d.ghost = d.el.cloneNode(true);
      d.ghost.classList.add('os-ghost');
      $('#sheet').append(d.ghost);
      d.el.classList.add('lifted');
      d.gap = document.createElement('span'); d.gap.className = 'os-gap';
    }
    d.ghost.style.left = ev.clientX - d.dx + 'px'; d.ghost.style.top = ev.clientY - d.dy + 'px';
    const line = $('#osLine'), r = line.getBoundingClientRect(), over = ev.clientX > r.left - 20 && ev.clientX < r.right + 20 && ev.clientY > r.top - 24 && ev.clientY < r.bottom + 24;
    line.classList.toggle('over', over);
    d.ghost.classList.toggle('off', !over && d.i >= 0);
    d.gap.remove(); d.to = -1;
    if (!over) return;
    const chips = [...line.querySelectorAll('.os-chip')];
    let n = chips.findIndex(c => { const q = c.getBoundingClientRect(); return ev.clientY < q.top - 4 || (ev.clientY < q.bottom + 4 && ev.clientX < q.left + q.width / 2); });
    if (n < 0) n = chips.length;
    d.to = n;
    if (chips[n]) line.insertBefore(d.gap, chips[n].parentElement); else if (chips.length) chips[chips.length - 1].parentElement.after(d.gap); else line.append(d.gap);
  });
  const drop = (ev, put) => {
    const d = OWN.drag;
    if (!d) return;
    OWN.drag = null;
    if (!d.ghost) return;
    d.ghost.remove(); d.gap.remove();
    OWN.skip = Date.now();
    if (put && D()) {
      const row = ownRow();
      if (d.i >= 0 && d.to >= 0) {
        const n = d.to > d.i ? d.to - 1 : d.to;
        if (n !== d.i) { ownMark(); row.splice(n, 0, row.splice(d.i, 1)[0]); OWN.at = OWN.at === d.i ? n : -1; }
      } else if (d.i >= 0) { ownMark(); row.splice(d.i, 1); OWN.at = -1; } else if (d.to >= 0) add(d.f, d.to);
    }
    if (D()) ownDraw();
  };
  document.addEventListener('pointerup', ev => { if (OWN.drag && ev.pointerId === OWN.drag.id) drop(ev, true); });
  document.addEventListener('pointercancel', ev => { if (OWN.drag && ev.pointerId === OWN.drag.id) drop(ev, false); });
  body.addEventListener('keydown', ev => {
    const el = D() && ev.target.closest('.os-chip');
    if (!el || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); el.click(); return; }
    const i = el.dataset.osI != null ? +el.dataset.osI : -1, row = ownRow(), n = { ArrowLeft: i - 1, ArrowRight: i + 1 }[ev.key];
    if (i < 0) return;
    if (n >= 0 && n < row.length) { ev.preventDefault(); ownMark(); row.splice(n, 0, row.splice(i, 1)[0]); if (OWN.at === i) OWN.at = n; ownDraw(); $('#osLine').querySelectorAll('.os-chip')[n].focus(); } else if (ev.key === 'Backspace' || ev.key === 'Delete') {
      ev.preventDefault(); ownMark(); row.splice(i, 1); OWN.at = -1; ownDraw();
      const c = $('#osLine').querySelectorAll('.os-chip'); if (c.length) c[Math.min(i, c.length - 1)].focus();
    }
  });
  body.addEventListener('click', ev => {
    if (!D() || Date.now() - OWN.skip < 60) return;
    const q = s => ev.target.closest(s), s = OWN.s;
    let b;
    if ((b = q('[data-os-type]'))) { OWN.type = b.dataset.osType; OWN.at = -1; ownDraw(); return; }
    if (q('#osUndo')) { s.name = $('#osName').value; OWN.s = Object.assign(JSON.parse(OWN.undo.pop()), { name: s.name }); OWN.at = -1; $('#osFrom').value = OWN.s.base; ownDraw(); $('#osUndo').disabled = !OWN.undo.length; return; }
    if (q('#osDelete')) { ownDelete(); return; }
    if ((b = q('[data-os-rest] [data-v]'))) {
      const k = b.parentElement.dataset.osRest, v = b.dataset.v;
      ownMark();
      s[k] = /^(max|show|citeMax)$/.test(k) ? +v : v;
      if (k === 'open') s.close = { '(': ')', '[': ']' }[v] || '';
      // (Never more shown than there's room for before et al.)
      const S = Object.assign({}, OWN_REST, s);
      if (k === 'max' && S.show > S.max) s.show = S.max > 3 ? 3 : 1;
      if (k === 'show' && S.show > S.max) s.max = S.show + 1;
      if (k === 'max' || k === 'show') s.last = false;
      if (k === 'citeMax') s.citeShow = 1;
      ownDraw(); return;
    }
    if (OWN.type === 'all') return;
    const row = ownRow(), ch = row[OWN.at];
    if ((b = q('#osLine .os-chip'))) OWN.at = OWN.at === +b.dataset.osI ? -1 : +b.dataset.osI;
    else if ((b = q('.os-stock .os-chip'))) { const n = row.findIndex(c => c.f === b.dataset.osF); if (n >= 0 && b.dataset.osF !== 'words') OWN.at = n; else add(b.dataset.osF, row.length); } else if (!ch) return;
    else if ((b = q('[data-os-form]'))) { ownMark(); ch.form = b.dataset.osForm; } else if ((b = q('[data-os-st]'))) { ownMark(); const k = b.dataset.osSt; ch.st = ch.st.includes(k) ? ch.st.replace(k, '') : ch.st + k; } else if (q('#osCut')) { ownMark(); row.splice(OWN.at, 1); OWN.at = -1; } else if (q('#osSame')) {
      ownMark();
      OWN_TYPES.forEach(([k]) => { if (k !== 'cite') s.t[k].forEach(c => { if (c.f === ch.f) { c.form = ch.form; c.st = ch.st; } }); });
      toast(OWN_FIELDS[ch.f] + ': the same form and look in every kind of work.', 3000);
    } else return;
    ownDraw();
  });
  body.addEventListener('input', ev => {
    if (!D()) return;
    const ch = OWN.type !== 'all' && ownRow()[OWN.at], k = { osB: 'b', osA: 'a', osWords: 'w' }[ev.target.id];
    if (!ch || !k) return;
    if (!ev.target.dataset.marked) { ownMark(); ev.target.dataset.marked = '1'; }
    ch[k] = ev.target.value;
    ownLineDraw(); ownPreview();
  });
  body.addEventListener('change', ev => {
    if (!D() || ev.target.id !== 'osFrom') return;
    const base = ev.target.value, name = $('#osName').value, was = 'My ' + OWN_BASES[OWN.s.base].name;
    ownMark();
    OWN.s = Object.assign(ownCopy(OWN_BASES[base]), { base, id: OWN.s.id, name: name === was ? 'My ' + OWN_BASES[base].name : name });
    $('#osName').value = OWN.s.name;
    OWN.at = -1;
    ownDraw();
  });
}
