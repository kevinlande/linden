// Linden: Zotero, kept matching the .bib (docs/zotero-plan.md). A .bib entry made into the Zotero item it should be; what an item in Zotero needs to match it; a new work matched to an item already there; Zotero's web API; a sync; then Settings' section and the sync on its own.
// (Tested on its own, _test/pages/zotero-test.mjs, against
// zotero-bib-sync/zotero_bib_sync.py, whose rules these are: the same
// output, field for field, so moving the sync from the Mac into Linden
// changes nothing in anyone's Zotero. Settings' Zotero section, stage 4,
// is at the end of this file.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/zotero.js'] = '2026-12-23.02';
const LLZotero = (() => {
  /* ---- LaTeX -> Unicode, as the Python's clean() */
  // (Not Build.gs's latexToUnicode_: Zotero gets <i> and <b> in titles,
  // and a few things read differently; matching the Python matters more.)
  const ACCENTS = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303',
    '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b',
    c: '\u0327', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };
  const SYMBOLS = {
    ss: '\u00df', o: '\u00f8', O: '\u00d8', ae: '\u00e6', AE: '\u00c6',
    oe: '\u0153', OE: '\u0152', l: '\u0142', L: '\u0141', aa: '\u00e5',
    AA: '\u00c5', i: '\u0131', j: '\u0237', S: '\u00a7', P: '\u00b6',
    copyright: '\u00a9', textregistered: '\u00ae', texttrademark: '\u2122',
    ldots: '\u2026', dots: '\u2026', textellipsis: '\u2026',
    textendash: '\u2013', textemdash: '\u2014', textquotesingle: "'",
    textless: '<', textgreater: '>', textbar: '|', textasciitilde: '~',
    textquotedblleft: '\u201c', textquotedblright: '\u201d',
    textquoteleft: '\u2018', textquoteright: '\u2019', textdegree: '\u00b0',
    pm: '\u00b1', times: '\u00d7', circ: '\u2218', cdot: '\u00b7',
    approx: '\u2248', leq: '\u2264', geq: '\u2265', neq: '\u2260',
    infty: '\u221e', rightarrow: '\u2192', to: '\u2192', leftarrow: '\u2190',
    nabla: '\u2207', mathsemicolon: ';', alpha: '\u03b1', beta: '\u03b2',
    gamma: '\u03b3', delta: '\u03b4', epsilon: '\u03b5', theta: '\u03b8',
    lambda: '\u03bb', mu: '\u03bc', pi: '\u03c0', sigma: '\u03c3',
    tau: '\u03c4', phi: '\u03c6', psi: '\u03c8', omega: '\u03c9',
    Delta: '\u0394', Sigma: '\u03a3', Omega: '\u03a9',
    '&': '&', '%': '%', $: '$', '#': '#', _: '_', '{': '', '}': '',
    ',': ' ', ' ': ' ', ';': ' ', ':': ' ', '/': '', '\\': ' ', '-': '',
  };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const ITALIC_ARG = new Set(['emph', 'textit', 'textsl', 'mathit']);
  const BOLD_ARG = new Set(['textbf', 'mathbf']);
  const PLAIN_ARG = new Set(['textrm', 'textsc', 'textup', 'textnormal', 'textsf', 'texttt', 'mbox',
    'text', 'url', 'mathrm', 'ensuremath', 'NoCaseChange', 'MakeUppercase']);
  const SKIP_ARG = new Set(['hspace', 'vspace', 'label']);
  const ITALIC_DECL = /^\\(em|it|itshape|sl|slshape)(?![A-Za-z])\s*/;
  const BOLD_DECL = /^\\(bf|bfseries)(?![A-Za-z])\s*/;
  const OTHER_DECL = new Set(['rm', 'sc', 'scshape', 'normalfont', 'upshape', 'sf', 'tt', 'small', 'large',
    'relax', 'protect', 'noopsort']);
  const CMD = /\\([A-Za-z]+|[\s\S])/y;
  const DEGREES = /\$?\s*(\\,)?\s*\^\s*(\{\s*\\circ\s*\}|\\circ)\s*\$?/g;
  // (Python's \w, \b and \d know every script's letters and digits; JS's
  // don't, so these stand in for them.)
  const W = '[\\p{L}\\p{N}_]';
  // (Safari before 16.4 can't read a lookbehind, and a pattern it can't
  // read would stop the whole app: there, what comes before isn't checked.)
  const LB = (() => { try { return new RegExp('(?<!a)b').test('b'); } catch (e) { return false; } })();
  const notAfter = p => (LB ? '(?<!' + p + ')' : '');
  const isAlpha = s => /^\p{L}+$/u.test(s);
  const chars = s => Array.from(s);

  // The index of the '}' matching the '{' at s[i] (every brace counts, as
  // in BibTeX), or the last index.
  function groupEnd(s, i) {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === '{') depth++;
      else if (s[j] === '}' && --depth === 0) return j;
    }
    return s.length - 1;
  }
  const cmdAt = (s, i) => { CMD.lastIndex = i; const m = CMD.exec(s); return m ? { name: m[1], end: CMD.lastIndex } : null; };
  const wrap = (text, tag, rich) => (rich && text.trim() ? '<' + tag + '>' + text + '</' + tag + '>' : text);

  // One macro argument at s[i]: [converted text, the index after it].
  function arg(s, i, rich) {
    while (i < s.length && s[i] === ' ') i++;
    if (i >= s.length) return ['', i];
    if (s[i] === '{') { const j = groupEnd(s, i); return [convert(s.slice(i + 1, j), rich), j + 1]; }
    if (s[i] === '\\') { const m = cmdAt(s, i); return [has(SYMBOLS, m.name) ? SYMBOLS[m.name] : m.name, m.end]; }
    const ch = String.fromCodePoint(s.codePointAt(i));
    return [ch, i + ch.length];
  }

  // Mistyped accents such as "F\ollesdal", "S\oren", "Fran\ccois", "l'\oeil".
  function unknownCommand(name) {
    for (const p of ['oe', 'ae', 'aa', 'o']) if (name.startsWith(p) && name.length > p.length) return SYMBOLS[p] + name.slice(p.length);
    if (name.startsWith('cc') && name.length > 2) return '\u00e7' + name.slice(2);
    return name;
  }

  function convert(s, rich) {
    const out = [];
    let i = 0;
    const n = s.length;
    while (i < n) {
      const c = s[i];
      if (c === '\\') {
        const m = cmdAt(s, i);
        if (!m) { i++; continue; }
        const name = m.name;
        i = m.end;
        if (has(ACCENTS, name)) {
          if (isAlpha(name)) while (i < n && s[i] === ' ') i++;
          let a = '';
          if (i < n && s[i] === '{') { const j = groupEnd(s, i); a = convert(s.slice(i + 1, j), rich); i = j + 1; }
          else if (i < n && s[i] === '\\') { const m2 = cmdAt(s, i); a = has(SYMBOLS, m2.name) ? SYMBOLS[m2.name] : m2.name; i = m2.end; }
          else if (i < n) { a = String.fromCodePoint(s.codePointAt(i)); i += a.length; }
          if (a) { const cs = chars(a); out.push((cs[0] + ACCENTS[name] + cs.slice(1).join('')).normalize('NFC')); }
        } else if (has(SYMBOLS, name)) {
          out.push(SYMBOLS[name]);
          if (isAlpha(name) && s.startsWith('{}', i)) i += 2;
        } else if (ITALIC_ARG.has(name) || BOLD_ARG.has(name) || PLAIN_ARG.has(name)) {
          const r = arg(s, i, rich);
          i = r[1];
          const tag = ITALIC_ARG.has(name) ? 'i' : BOLD_ARG.has(name) ? 'b' : null;
          out.push(tag ? wrap(r[0], tag, rich) : r[0]);
        } else if (SKIP_ARG.has(name)) {
          i = arg(s, i, rich)[1];
          out.push(' ');
        } else if (OTHER_DECL.has(name) || ITALIC_DECL.test('\\' + name) || BOLD_DECL.test('\\' + name)) {
          // (A declaration: what it styles is handled at its group.)
        } else {
          out.push(unknownCommand(name));
        }
      } else if (c === '{') {
        const j = groupEnd(s, i), inner = s.slice(i + 1, j);
        const m = ITALIC_DECL.exec(inner) || BOLD_DECL.exec(inner);
        if (m) out.push(wrap(convert(inner.slice(m[0].length), rich), ITALIC_DECL.test(inner) ? 'i' : 'b', rich));
        else out.push(convert(inner, rich));
        i = j + 1;
      } else if (c === '}' || c === '$') {
        i++;
      } else if (c === '~') {
        out.push(' '); i++;
      } else if (s.startsWith('---', i)) {
        out.push('\u2014'); i += 3;
      } else if (s.startsWith('--', i)) {
        out.push('\u2013'); i += 2;
      } else if (s.startsWith('``', i)) {
        out.push('\u201c'); i += 2;
      } else if (s.startsWith("''", i)) {
        out.push('\u201d'); i += 2;
      } else {
        out.push(c); i++;
      }
    }
    return out.join('');
  }

  // (Python's str.strip() and \s: Unicode spaces, but not U+FEFF, which
  // JS counts as one; U+001C-1F and U+0085, which JS doesn't, never get
  // this far: they're control characters, made spaces first.)
  const SP = '[\\s\\u0085\\u001c-\\u001f]';
  const spaces = new RegExp('(?:(?!\\ufeff)' + SP + ')+', 'g');
  const strip = s => s.replace(new RegExp('^(?:(?!\\ufeff)' + SP + ')+|(?:(?!\\ufeff)' + SP + ')+$', 'g'), '');

  // A .bib field's value as plain Unicode (with <i> and <b> if rich);
  // paragraphs kept if keepLines.
  function clean(raw, rich, keepLines) {
    if (!raw) return '';
    let s = raw.replace(DEGREES, '\u00b0');
    s = convert(s, !!rich).normalize('NFC');
    s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');   // stray control characters from pasted text
    if (keepLines) {
      return s.split(new RegExp('\\n(?:(?!\\ufeff)' + SP + ')*\\n'))
        .map(p => strip(p.replace(spaces, ' '))).filter(Boolean).join('\n\n');
    }
    return strip(s.replace(spaces, ' '));
  }

  /* ---- names */
  // s split where pattern (a sticky RegExp) matches outside braces.
  function splitTop(s, pattern) {
    const out = [];
    let depth = 0, last = 0, i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (depth === 0) {
        pattern.lastIndex = i;
        const m = pattern.exec(s);
        if (m && m[0].length) { out.push(s.slice(last, i)); last = i = pattern.lastIndex; continue; }
      }
      i++;
    }
    out.push(s.slice(last));
    return out;
  }
  const AND = /\s+and\s+/y, COMMA = /,/y, GAP = /\s+/y;
  const isLower = ch => !!ch && /^\p{Lowercase}$/u.test(ch);

  function parseNames(raw, ctype) {
    const creators = [];
    for (let part of splitTop(strip(raw), AND)) {
      part = strip(part).replace(/,+$/, '');
      if (!part || part.toLowerCase() === 'others') continue;
      if (part[0] === '{' && groupEnd(part, 0) === part.length - 1) {
        creators.push({ creatorType: ctype, name: clean(part.slice(1, -1)) });
        continue;
      }
      const pieces = splitTop(part, COMMA).map(strip);
      let first, last;
      if (pieces.length >= 2) {
        last = pieces[0];
        first = pieces[pieces.length - 1];
        if (pieces.length >= 3 && pieces[1]) first = first + ', ' + pieces[1];   // von Last, Jr, First
      } else {
        const words = splitTop(part, GAP).filter(Boolean);
        if (words.length === 1) {
          creators.push({ creatorType: ctype, lastName: clean(words[0]), firstName: '' });
          continue;
        }
        let k = words.length - 1;
        for (let idx = 1; idx < words.length - 1; idx++) {
          if (isLower(chars(clean(words[idx]))[0])) { k = idx; break; }   // "Bas van Fraassen"
        }
        first = words.slice(0, k).join(' ');
        last = words.slice(k).join(' ');
      }
      creators.push({ creatorType: ctype, lastName: clean(last), firstName: clean(first) });
    }
    return creators;
  }

  /* ---- dates, URLs */
  const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function monthNumber(raw) {
    const m = clean(raw).toLowerCase().replace(/^[. ]+|[. ]+$/g, '');
    if (/^\d+$/.test(m)) { const v = Number(m); if (v >= 1 && v <= 12) return v; }
    for (let idx = 0; idx < MONTH_NAMES.length; idx++) if (m.startsWith(MONTH_NAMES[idx])) return idx + 1;
    return null;
  }
  // (Digits are 0-9 here. Python's \d also takes other scripts' digits,
  // which a .bib's years, months and days don't use.)
  const pad2 = v => (v < 10 ? '0' : '') + v;

  function buildDate(f) {
    if (f.date) return clean(f.date);
    const ym = /\d{4}/.exec(clean(f.year || ''));
    if (!ym) return clean(f.year || '');
    const mon = monthNumber(f.month || '');
    return mon ? ym[0] + '-' + pad2(mon) : ym[0];
  }

  // Zotero's accessDate must be YYYY-MM-DD: "Oct. 23, 2018" and the like
  // converted, anything else ''.
  function isoDate(raw) {
    const s = clean(raw);
    let y, mo, d;
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) {
      [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    } else {
      const ym = new RegExp(notAfter(W) + '(\\d{4})(?!' + W + ')', 'u').exec(s);
      mo = /[A-Za-z]/.test(s) ? monthNumber(strip(s.replace(/[^A-Za-z]/g, ' ')).split(' ')[0]) : null;
      const dm = new RegExp(notAfter(W) + '(\\d{1,2})(?!' + W + ')', 'u')
        .exec(s.replace(new RegExp(notAfter(W) + '\\d{4}(?!' + W + ')', 'gu'), ''));
      if (!(ym && mo && dm)) return '';
      y = Number(ym[1]); d = Number(dm[1]);
    }
    // (A real day, as Python's datetime.date() insists.)
    const t = new Date(Date.UTC(2000, 0, 1));
    t.setUTCFullYear(y, mo - 1, d);
    if (!(y >= 1 && t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d)) return '';
    return String(y).padStart(4, '0') + '-' + pad2(mo) + '-' + pad2(d);
  }

  const rawUrl = v => strip(v).replace(/^[{}]+|[{}]+$/g, '').replace(/\\([_%&#$])/g, '$1');

  /* ---- a .bib entry -> its Zotero item */
  const TYPE_MAP = {
    article: 'journalArticle', book: 'book', booklet: 'book', manual: 'book',
    proceedings: 'book', collection: 'book', mvbook: 'book',
    incollection: 'bookSection', inbook: 'bookSection',
    inproceedings: 'conferencePaper', conference: 'conferencePaper',
    phdthesis: 'thesis', mastersthesis: 'thesis', thesis: 'thesis',
    techreport: 'report', report: 'report', unpublished: 'manuscript',
    misc: 'document', online: 'webpage', electronic: 'webpage', www: 'webpage',
  };
  const CREATOR_FIELDS = [['author', 'author'], ['editor', 'editor'], ['translator', 'translator'],
    ['bookauthor', 'bookAuthor'], ['collaborator', 'contributor']];

  // Zotero's schema (api.zotero.org/schema) cut to what's used here: each
  // item type's fields (and Extra) and kinds of creator.
  function slimSchema(raw) {
    const out = { fields: {}, creatorTypes: {} };
    for (const t of raw.itemTypes) {
      out.fields[t.itemType] = t.fields.map(f => f.field).concat('extra');
      out.creatorTypes[t.itemType] = (t.creatorTypes || []).map(c => c.creatorType);
    }
    return out;
  }

  // The Zotero data a .bib entry (its type, key and raw fields, as
  // Build.gs's parseBib_ gives them) should produce: { itemType, fields,
  // creators, tags } and, for a republished work, origdate.
  function buildItem(typ, key, f, schema) {
    let ztype = has(TYPE_MAP, typ) ? TYPE_MAP[typ] : 'document';
    if (typ === 'inbook' && !f.booktitle) ztype = 'book';
    const c = (name, rich) => clean(f[name] || '', rich);
    const d = {};
    const put = (field, value) => { if (value && !has(d, field)) d[field] = value; };

    put('title', c('title', true));
    put('shortTitle', c('shorttitle', true) || c('short', true));
    put('abstractNote', clean(f.abstract || '', false, true));
    put('publicationTitle', c('journal') || c('journaltitle'));
    put('journalAbbreviation', c('shortjournal'));
    put('bookTitle', c('booktitle', true));
    put('proceedingsTitle', c('booktitle'));
    put('conferenceName', c('eventtitle'));
    put('volume', c('volume'));
    const number = c('number') || c('issue');
    if (ztype === 'journalArticle' || ztype === 'conferencePaper') put('issue', number);
    else if (ztype === 'report') put('reportNumber', number);
    else if (ztype === 'manuscript') put('number', number);
    else put('seriesNumber', number);
    const pages = clean((f.pages || '').split('--').join('-')).replace(/[\u2013\u2014]/g, '-');
    put('pages', pages.replace(new RegExp(SP + '*-+' + SP + '*', 'g'), '-'));
    put('date', buildDate(f));
    put('DOI', rawUrl(f.doi || '').replace(new RegExp('^(doi:' + SP + '*|https?://(dx\\.)?doi\\.org/)', 'i'), ''));
    put('ISSN', c('issn'));
    put('ISBN', c('isbn'));
    put('url', rawUrl(f.url || ''));
    put('accessDate', isoDate(f.urldate || ''));
    put('publisher', c('publisher'));
    put('place', c('address') || c('location') || c('place'));
    put('edition', c('edition'));
    put(ztype === 'report' ? 'seriesTitle' : 'series', c('series'));
    put('university', c('school') || (ztype === 'thesis' ? c('institution') : ''));
    put('institution', c('institution') || c('organization'));
    put('publisher', ztype === 'conferencePaper' || ztype === 'book' ? c('organization') : '');
    const thesisDefault = { phdthesis: 'PhD thesis', mastersthesis: "Master's thesis" }[typ] || '';
    put('thesisType', c('type') || thesisDefault);
    put('reportType', c('type'));
    put('manuscriptType', c('type'));
    put('language', c('language'));
    put('rights', c('copyright'));
    put('numPages', c('numpages') || c('pagetotal'));
    put('PMID', c('pmid'));
    put('PMCID', c('pmcid'));
    put('citationKey', key);

    const valid = new Set(schema.fields[ztype]);
    const fields = {};
    for (const k of Object.keys(d)) if (valid.has(k)) fields[k] = d[k];

    const ctypes = schema.creatorTypes[ztype];
    const creators = [];
    for (const [bibfield, kind] of CREATOR_FIELDS) {
      if (!f[bibfield]) continue;
      const ctype = ctypes.includes(kind) ? kind : ctypes.includes('contributor') ? 'contributor' : null;
      if (ctype) creators.push(...parseNames(f[bibfield], ctype));
    }

    const tags = [];
    for (let t of (f.keywords || '').split(/[;,]/)) {
      t = clean(t);
      if (t && !tags.includes(t)) tags.push(t);
    }
    const item = { itemType: ztype, fields, creators, tags };
    // A republished work's original year (biblatex's origdate, as Linden
    // writes it): Zotero has no field for it, so it goes in Extra as
    // "Original Date: 1900", which Zotero's citation styles read.
    const od = /\d{4}/.exec(f.origdate || f.origyear || '');
    if (od) item.origdate = od[0];
    return item;
  }

  /* ---- a work's fingerprint */
  // (The Python's item_hash: SHA-1 of json.dumps([MAPPING_VERSION, item],
  // sort_keys=True, ensure_ascii=True), byte for byte, so the Mac sync's
  // record of what's in Zotero can be taken over as it is.)
  const MAPPING_VERSION = 1;
  const pyStr = s => '"' + s.replace(/[\\"]|[^ -~]/g, ch => ({ '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' }[ch] ||
    '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'))) + '"';
  function pyJson(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'string') return pyStr(v);
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return '[' + v.map(pyJson).join(', ') + ']';
    return '{' + Object.keys(v).sort().map(k => pyStr(k) + ': ' + pyJson(v[k])).join(', ') + '}';
  }
  async function itemHash(item) {
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(pyJson([MAPPING_VERSION, item])));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }

  /* ---- comparing with what Zotero has */
  const ws = s => strip(String(s || '').replace(spaces, ' '));
  const wordBefore = notAfter(W), wordAfter = '(?!' + W + ')';
  const YEAR = new RegExp(wordBefore + '(1[4-9]|20)\\d\\d' + wordAfter, 'u');
  const YEAR_MONTH = new RegExp(wordBefore + '\\d{4}-(\\d{1,2})' + wordAfter, 'u');
  const MONTH_YEAR = new RegExp(wordBefore + '(\\d{1,2})/\\d{4}' + wordAfter, 'u');
  const MONTH_WORDS = MONTH_NAMES.map(name => new RegExp(wordBefore + name, 'u'));
  // A date's year (a string) and month (a number), either null.
  function dateParts(s) {
    s = s || '';
    const y = YEAR.exec(s);
    if (!y) return [null, null];
    const m = YEAR_MONTH.exec(s) || MONTH_YEAR.exec(s);
    let mon = m ? Number(m[1]) : null;
    if (mon === null) {
      const low = s.toLowerCase();
      const idx = MONTH_WORDS.findIndex(rx => rx.test(low));
      if (idx >= 0) mon = idx + 1;
    }
    return [y[0], mon];
  }
  // Whether Zotero's value already says what the .bib's does.
  function sameValue(field, want, have) {
    if (field === 'date') {
      const [wy, wm] = dateParts(want), [hy, hm] = dateParts(have);
      if (wy) return wy === hy && (wm === null || wm === hm);
    }
    if (field === 'pages') {
      const norm = v => ws(v).replace(new RegExp(SP + '*[-\\u2013\\u2014]+' + SP + '*', 'g'), '-');
      return norm(want) === norm(have);
    }
    if (field === 'DOI' || field === 'ISBN' || field === 'ISSN') {
      const norm = v => String(v || '').replace(new RegExp('(?:(?!\\ufeff)' + SP + '|-)', 'g'), '').toLowerCase();
      return norm(want) === norm(have);
    }
    return ws(want) === ws(have);
  }
  const creatorSig = cr => ('name' in cr && !cr.lastName ? [cr.creatorType, ws(cr.name), ''] : [cr.creatorType, ws(cr.lastName), ws(cr.firstName)]);
  const MANAGED_CREATOR_TYPES = new Set(['author', 'editor', 'translator', 'bookAuthor', 'contributor']);
  const same = (a, b) => pyJson(a) === pyJson(b);
  const KEEP_ON_TYPE_CHANGE = new Set(['key', 'version', 'itemType', 'creators', 'tags', 'collections', 'relations',
    'deleted', 'dateAdded', 'parentItem', 'extra']);

  // What a Zotero item (cur, its data) becomes to match the .bib's want
  // (buildItem's), given prev, what the last sync set (its fields' and
  // tags' names; null when the two are linked for the first time, which
  // never clears a field): [the item's new data, what changed], or [null,
  // []] when it already matches. Zotero's own fields, tags, kinds of
  // creator and Extra lines are kept.
  function planUpdate(want, cur, prev, schema, keyInExtra) {
    let neu = Object.assign({}, cur);
    delete neu.dateModified;
    const changes = [];
    const fields = Object.assign({}, want.fields);
    if (keyInExtra) delete fields.citationKey;

    if (want.itemType !== cur.itemType) {
      const valid = new Set(schema.fields[want.itemType]);
      const dropped = Object.keys(neu).filter(k => !KEEP_ON_TYPE_CHANGE.has(k) && !valid.has(k) && neu[k]);
      neu = Object.fromEntries(Object.entries(neu).filter(([k]) => KEEP_ON_TYPE_CHANGE.has(k) || valid.has(k)));
      neu.itemType = want.itemType;
      changes.push('itemType ' + cur.itemType + '->' + want.itemType);
      if (dropped.length) changes.push('dropped ' + dropped.join(','));
    }

    for (const [field, value] of Object.entries(fields)) {
      if (!sameValue(field, value, has(neu, field) ? neu[field] : '')) { neu[field] = value; changes.push(field); }
    }
    for (const field of (prev && prev.fields) || []) {
      if (!has(fields, field) && neu[field]) { neu[field] = ''; changes.push(field + ' (cleared)'); }
    }

    // Extra's lines the .bib decides: the citation key (when the API won't
    // take it as a field) and the original year; the rest left as they are.
    const old = neu.extra || '';
    const od = want.origdate || '';
    if (keyInExtra || od || /^\s*original date\s*:/im.test(old)) {
      const lines = old.split('\n').filter(l => !(keyInExtra && /^\s*citation key\s*:/i.test(l)) && !/^\s*original date\s*:/i.test(l));
      const head = (keyInExtra ? ['Citation Key: ' + want.fields.citationKey] : []).concat(od ? ['Original Date: ' + od] : []);
      const extra = head.concat(lines.filter(l => strip(l))).join('\n');
      if (extra !== old) { neu.extra = extra; changes.push('extra'); }
    }

    const ctypes = schema.creatorTypes[neu.itemType];
    const curCreators = cur.creators || [];
    const othersBefore = curCreators.filter(cr => !MANAGED_CREATOR_TYPES.has(cr.creatorType));
    const others = othersBefore.map(cr => (ctypes.includes(cr.creatorType) ? cr : Object.assign({}, cr, { creatorType: 'contributor' })));
    const managed = curCreators.filter(cr => MANAGED_CREATOR_TYPES.has(cr.creatorType));
    if (!same(want.creators.map(creatorSig), managed.map(creatorSig))) {
      neu.creators = want.creators.concat(others);
      changes.push('creators');
    } else if (!same(others, othersBefore)) {
      neu.creators = managed.concat(others);
    }

    const curTags = cur.tags || [];
    const haveTags = curTags.map(t => t.tag);
    const removed = new Set(((prev && prev.tags) || []).filter(t => !want.tags.includes(t)));
    const tags = curTags.filter(t => !removed.has(t.tag)).concat(want.tags.filter(t => !haveTags.includes(t)).map(t => ({ tag: t })));
    if (!same(tags.map(t => t.tag), haveTags)) { neu.tags = tags; changes.push('tags'); }

    return changes.length ? [neu, changes] : [null, []];
  }

  /* ---- matching a new work to an item already in Zotero */
  // A title as letters and digits only, for comparing ("\em" from old
  // imports, HTML tags and accents dropped).
  function normTitle(s) {
    s = String(s || '').replace(/<[^>]+>|\\[A-Za-z]+/g, '').normalize('NFKD').replace(/\p{M}/gu, '');
    return s.toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  const firstLast = creators => (creators && creators.length ? normTitle(creators[0].lastName || creators[0].name || '') : '');
  const extraCitekey = extra => { const m = /^\s*citation key\s*:\s*(\S+)/im.exec(extra || ''); return m ? m[1] : null; };

  // items: [[Zotero key, { data }], ...] (or an object of them). find(want,
  // taken) gives [the Zotero key, how it matched: 'citation key', 'DOI' or
  // 'title'], or [null, null]; taken: keys already linked to other works.
  function matcher(items) {
    const entries = Array.isArray(items) ? items : Object.entries(items);
    const data = new Map(entries.map(([k, it]) => [k, it.data]));
    const byKey = new Map(), byDoi = new Map(), byTitle = new Map();
    const add = (map, k, zk) => { if (!map.has(k)) map.set(k, []); map.get(k).push(zk); };
    for (const [zk, d] of data) {
      if (d.deleted) continue;
      const ck = d.citationKey || extraCitekey(d.extra);
      if (ck) add(byKey, ck, zk);
      if (d.DOI) add(byDoi, strip(d.DOI).toLowerCase(), zk);
      const t = normTitle(d.title);
      if (t) add(byTitle, t, zk);
    }
    function find(want, taken) {
      const f = want.fields;
      const free = keys => (keys || []).filter(k => !(taken && taken.has(k)));
      let cands = free(byKey.get(f.citationKey));
      if (cands.length) return [cands[0], 'citation key'];
      if (f.DOI) {
        cands = free(byDoi.get(strip(f.DOI).toLowerCase()));
        if (cands.length === 1) return [cands[0], 'DOI'];
      }
      const t = normTitle(f.title);
      cands = t ? free(byTitle.get(t)) : [];
      if (cands.length) {
        const year = dateParts(f.date)[0], author = firstLast(want.creators);
        const score = zk => {
          const d = data.get(zk), za = firstLast(d.creators || []);
          return (!author || !za || za === author ? 2 : 0) + (year !== null && dateParts(d.date)[0] === year ? 1 : 0);
        };
        let best = cands[0];
        for (const zk of cands.slice(1)) if (score(zk) > score(best)) best = zk;
        // (Short titles, "Truth", need author and year; long ones just the year.)
        const needed = t.length < 12 ? 3 : t.length >= 30 ? 1 : 2;
        if (score(best) >= needed) return [best, 'title'];
      }
      return [null, null];
    }
    return { find };
  }

  /* ---- the key, as pasted */
  // A Zotero API key is 24 letters and digits: picked out of whatever was
  // pasted round it. { key } or { error } (which never repeats the text).
  function pickKey(pasted) {
    const text = String(pasted || '');
    const found = Array.from(new Set(Array.from(text.matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z0-9]{24})(?=[^A-Za-z0-9]|$)/g), m => m[1])));
    if (found.length === 1) return { key: found[0] };
    const t = text.trim();
    if (found.length > 1) return { error: 'That has ' + found.length + ' different codes in it. Paste just the key.' };
    if (!t) return { error: 'Nothing was pasted.' };
    if (/^\d+$/.test(t)) return { error: 'That\u2019s a number: probably your Zotero user ID. The key is 24 letters and digits.' };
    if (/:\/\/|zotero\.org/.test(t)) return { error: 'That\u2019s a web address. Copy the key itself: 24 letters and digits.' };
    return { error: 'A Zotero key is 24 letters and digits; that was ' + t.length + ' characters.' };
  }

  /* ---- Zotero's web API */
  const API = 'https://api.zotero.org';
  class ZoteroError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  // A client for one key. opts: fetch and sleep (tests give their own);
  // progress(read, total) while the whole library is read.
  // Zotero's Backoff and Retry-After are waited out (up to five minutes);
  // busy (429) and server errors are tried again, five times.
  function client(apiKey, opts) {
    opts = opts || {};
    const doFetch = opts.fetch || ((u, o) => fetch(u, o));
    const sleep = opts.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    let prefix = null;
    async function request(method, path, body, headers) {
      const url = /^https?:/.test(path) ? path : API + path;
      const h = Object.assign({ 'Zotero-API-Key': apiKey, 'Zotero-API-Version': '3' }, headers || {});
      if (body !== undefined) h['Content-Type'] = 'application/json';
      for (let attempt = 0; ; attempt++) {
        let res;
        try {
          res = await doFetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
        } catch (e) {
          if (attempt >= 4) throw new ZoteroError('Zotero can\u2019t be reached.', 0);
          await sleep(5000 * (attempt + 1));
          continue;
        }
        const backoff = Number(res.headers.get('Backoff')) || 0;
        if (backoff) await sleep(Math.min(backoff, 300) * 1000);
        if ((res.status === 429 || res.status >= 500) && attempt < 4) {
          await sleep(Math.min(Number(res.headers.get('Retry-After')) || 10 * (attempt + 1), 300) * 1000);
          continue;
        }
        const text = await res.text();
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (e) { /* (an error's plain text) */ }
        return { status: res.status, headers: res.headers, json, text };
      }
    }
    // The key's owner and what it may do. Throws on a key Zotero refuses.
    async function checkKey() {
      const r = await request('GET', '/keys/current');
      if (r.status === 403 || r.status === 404) throw new ZoteroError('Zotero doesn\u2019t accept that key.', r.status);
      if (r.status !== 200 || !r.json) throw new ZoteroError('Zotero couldn\u2019t check the key (' + r.status + ').', r.status);
      const user = (r.json.access && r.json.access.user) || {};
      prefix = '/users/' + r.json.userID;
      return { userID: r.json.userID, username: r.json.username || '', library: !!user.library, write: !!user.write, notes: !!user.notes };
    }
    const need = () => { if (!prefix) throw new Error('checkKey first'); return prefix; };
    const query = params => Object.entries(params).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    // Every item (not notes or attachments), changed since a library
    // version (0: all), with the library's version now.
    async function items(since) {
      const out = [];
      let start = 0, version = null;
      for (;;) {
        const r = await request('GET', need() + '/items?' + query({ since: since || 0, includeTrashed: 1, format: 'json', start, limit: 100 }));
        if (r.status !== 200) throw new ZoteroError('Zotero\u2019s items couldn\u2019t be read (' + r.status + ').', r.status);
        if (version === null) version = Number(r.headers.get('Last-Modified-Version')) || 0;
        out.push(...r.json.filter(it => !/^(note|attachment|annotation)$/.test(it.data.itemType)));
        start += r.json.length;
        const total = Number(r.headers.get('Total-Results')) || 0;
        if (opts.progress) opts.progress(start, total || start);
        // (A short page is the last; a full one isn't, whatever the total says.)
        if (r.json.length < 100 || (total && start >= total)) return { items: out, version };
      }
    }
    // These items (by key, 50 at a time): { key: item }; one deleted for
    // good is missing, one in the trash has data.deleted.
    async function byKeys(keys) {
      const out = {};
      for (let i = 0; i < keys.length; i += 50) {
        const r = await request('GET', need() + '/items?' + query({ itemKey: keys.slice(i, i + 50).join(','), includeTrashed: 1, format: 'json', limit: 50 }));
        if (r.status !== 200) throw new ZoteroError('Zotero\u2019s items couldn\u2019t be read (' + r.status + ').', r.status);
        for (const it of r.json) out[it.key] = it;
      }
      return out;
    }
    // Zotero's own search (title, creators and year; 'everything' for a DOI).
    async function search(q, mode) {
      const r = await request('GET', need() + '/items?' + query({ q, qmode: mode || 'titleCreatorYear', format: 'json', limit: 25 }));
      if (r.status !== 200) throw new ZoteroError('Zotero\u2019s search failed (' + r.status + ').', r.status);
      return r.json.filter(it => !/^(note|attachment|annotation)$/.test(it.data.itemType));
    }
    // Write items, 50 at a time: [{ ok, item }] or [{ ok: false, error }], in order.
    async function write(objects) {
      const out = [];
      for (let i = 0; i < objects.length; i += 50) {
        const batch = objects.slice(i, i + 50);
        const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
        const r = await request('POST', need() + '/items', batch, { 'Zotero-Write-Token': token });
        if (r.status !== 200 || !r.json) {
          for (const _ of batch) out.push({ ok: false, error: 'Zotero refused the batch (' + r.status + '): ' + String(r.text || '').slice(0, 200) });
          continue;
        }
        batch.forEach((_, j) => {
          const s = String(j), res = r.json;
          if (res.successful && res.successful[s]) out.push({ ok: true, item: res.successful[s] });
          else if (res.unchanged && s in res.unchanged) out.push({ ok: true, item: null });
          else { const f = (res.failed && res.failed[s]) || {}; out.push({ ok: false, error: (f.code || '?') + ' ' + (f.message || 'unknown error') }); }
        });
      }
      return out;
    }
    async function schema() {
      const r = await request('GET', API + '/schema');
      if (r.status !== 200 || !r.json) throw new ZoteroError('Zotero\u2019s schema couldn\u2019t be read (' + r.status + ').', r.status);
      return slimSchema(r.json);
    }
    return { request, checkKey, items, byKeys, search, write, schema };
  }

  /* ---- the record of what's in Zotero (zotero.json) */
  // { user: { id, name }, keyInExtra, entries: { citation key: { zkey,
  // hash, fields, tags } }, last: the last sync's report }. The Mac sync's
  // state.json has the same entries and fingerprints: taken over as it is.
  const newRecord = user => ({ v: 1, user: user || null, keyInExtra: false, entries: {}, last: null });
  function fromMacState(state, user) {
    const rec = newRecord(user);
    rec.keyInExtra = !!state.citekey_in_extra;
    for (const [k, e] of Object.entries(state.entries || {})) rec.entries[k] = { zkey: e.zkey, hash: e.hash, fields: e.fields || [], tags: e.tags || [] };
    return rec;
  }

  /* ---- a sync */
  // The .bib's works (from parseBib_) made to match in Zotero. opts:
  // client (checked: checkKey called), schema, record (zotero.json's, or
  // null), dryRun (look, write nothing), limit (more changes than this
  // are held back unless force), force, full (check every work against
  // the whole library, as the Mac sync does each time), library (the
  // whole library as a sync returned it, used again rather than read
  // again: Send after a preview). Returns { record (to save; null
  // for a dry run or when held), report, library (when the whole library
  // was read) }. Never deletes anything: works
  // gone from the .bib are only reported.
  const FULL_FETCH_OVER = 25;
  async function sync(entries, opts) {
    const z = opts.client, schema = opts.schema;
    const record = JSON.parse(JSON.stringify(opts.record || newRecord(null)));
    const links = record.entries;
    const limit = opts.limit === undefined ? 100 : opts.limit;
    const report = { when: new Date().toISOString(), dryRun: !!opts.dryRun, held: false, created: [], updated: [], linked: [], failed: [],
      removed: [], trashed: [], dupes: [], unlinked: null, fullFetch: false };

    // What the .bib says.
    const wanted = new Map();
    for (const [typ, key, fields] of entries) {
      if (wanted.has(key)) { report.dupes.push(key); continue; }
      wanted.set(key, buildItem(typ, key, fields, schema));
    }
    const hashes = new Map();
    for (const [k, w] of wanted) hashes.set(k, await itemHash(w));

    // Works the .bib changed, or that are new.
    const changed = [], fresh = [];
    for (const k of wanted.keys()) {
      const prev = links[k];
      if (!prev) fresh.push(k);
      else if (opts.full || prev.hash !== hashes.get(k)) changed.push(k);
    }

    // Their items in Zotero: the whole library when there's a lot to
    // match, or everything is to be checked (full: every linked work, and
    // items deleted in Zotero noticed), else just the changed works' items.
    let library = null;
    const full = !!opts.full || !Object.keys(links).length || fresh.length > FULL_FETCH_OVER;
    if (full) {
      report.fullFetch = true;
      library = opts.library || null;
      if (!library) {
        library = {};
        for (const it of (await z.items(0)).items) library[it.key] = it;
      }
    }
    const current = full ? library : await z.byKeys(changed.map(k => links[k].zkey));

    // Linked works whose item is gone for good are matched afresh; one in
    // Zotero's trash is left there.
    const taken = new Set(Object.values(links).map(e => e.zkey));
    for (const k of changed.slice()) {
      const it = current[links[k].zkey];
      if (!it) { taken.delete(links[k].zkey); delete links[k]; changed.splice(changed.indexOf(k), 1); fresh.push(k); }
      else if (it.data.deleted) { report.trashed.push(k); changed.splice(changed.indexOf(k), 1); }
    }
    // (Links to works the .bib no longer has free their items, so a work
    // renamed in the .bib finds its old item.)
    for (const k of Object.keys(links)) if (!wanted.has(k)) { report.removed.push({ key: k, zkey: links[k].zkey }); taken.delete(links[k].zkey); }

    const creates = [], updates = [];
    const fullMatcher = full ? matcher(Object.entries(library)) : null;
    for (const k of fresh) {
      const want = wanted.get(k);
      let found = [null, null];
      if (fullMatcher) found = fullMatcher.find(want, taken);
      else {
        const cands = {};
        if (want.fields.title) for (const it of await z.search(normTitleWords(want.fields.title))) cands[it.key] = it;
        if (want.fields.DOI) for (const it of await z.search(want.fields.DOI, 'everything')) cands[it.key] = it;
        for (const it of await z.search(k, 'everything')) cands[it.key] = it;
        found = matcher(Object.entries(cands)).find(want, taken);
        Object.assign(current, cands);
      }
      if (found[0]) {
        taken.add(found[0]);
        const [neu, ch] = planUpdate(want, current[found[0]].data, null, schema, record.keyInExtra);
        updates.push({ k, zkey: found[0], neu, changes: ch, how: found[1] });
      } else {
        const obj = Object.assign({}, want.fields, { itemType: want.itemType, creators: want.creators, tags: want.tags.map(t => ({ tag: t })) });
        if (record.keyInExtra) { delete obj.citationKey; obj.extra = 'Citation Key: ' + k; }
        if (want.origdate) obj.extra = (obj.extra ? obj.extra + '\n' : '') + 'Original Date: ' + want.origdate;
        creates.push({ k, obj });
      }
    }
    for (const k of changed) {
      const [neu, ch] = planUpdate(wanted.get(k), current[links[k].zkey].data, links[k], schema, record.keyInExtra);
      updates.push({ k, zkey: links[k].zkey, neu, changes: ch, how: null });
    }
    if (full) report.unlinked = Object.keys(library).filter(zk => !taken.has(zk) && !library[zk].data.deleted)
      .map(zk => ({ zkey: zk, title: String(library[zk].data.title || '').replace(/<[^>]+>/g, '') }));

    // The report, and whether to write.
    const label = k => {
      const w = wanted.get(k), c = w.creators[0], y = /\d{4}/.exec(w.fields.date || '');
      return { key: k, title: String(w.fields.title || '').replace(/<[^>]+>/g, ''),
        who: [c ? c.lastName || c.name || '' : '', y ? y[0] : ''].filter(Boolean).join(' \u00b7 ') };
    };
    const writes = updates.filter(u => u.neu);
    report.created = creates.map(c => label(c.k));
    report.updated = writes.map(u => Object.assign(label(u.k), { changes: u.changes, how: u.how }));
    report.linked = updates.filter(u => !u.neu && u.how).map(u => Object.assign(label(u.k), { how: u.how }));
    report.held = !opts.dryRun && !opts.force && limit !== null && creates.length + writes.length > limit;

    const recordLink = (k, zkey) => { links[k] = { zkey, hash: hashes.get(k), fields: Object.keys(wanted.get(k).fields).sort(), tags: wanted.get(k).tags }; };
    if (opts.dryRun || report.held) return { record: null, report, library };

    for (const u of updates) if (!u.neu) recordLink(u.k, u.zkey);
    const refusedKey = results => !record.keyInExtra && results.some(r => !r.ok && /citationKey/.test(r.error));
    if (writes.length) {
      let results = await z.write(writes.map(u => u.neu));
      if (refusedKey(results)) {
        // (Zotero won't take the citationKey field: kept in Extra from now on.)
        record.keyInExtra = true;
        for (const u of writes) {
          u.neu = planUpdate(wanted.get(u.k), current[u.zkey].data, u.how ? null : links[u.k], schema, true)[0] || u.neu;
          delete u.neu.citationKey;
        }
        results = await z.write(writes.map(u => u.neu));
      }
      writes.forEach((u, i) => {
        if (results[i].ok) recordLink(u.k, u.zkey);
        else report.failed.push(Object.assign(label(u.k), { error: results[i].error }));
      });
    }
    if (creates.length) {
      let results = await z.write(creates.map(c => c.obj));
      if (refusedKey(results)) {
        record.keyInExtra = true;
        for (const c of creates) { delete c.obj.citationKey; c.obj.extra = ['Citation Key: ' + c.k].concat(c.obj.extra ? [c.obj.extra] : []).join('\n'); }
        results = await z.write(creates.map(c => c.obj));
      }
      creates.forEach((c, i) => {
        if (results[i].ok && results[i].item) recordLink(c.k, results[i].item.key);
        else report.failed.push(Object.assign(label(c.k), { error: results[i].ok ? 'no item came back' : results[i].error }));
      });
    }
    // (What couldn't be sent counts as that, not as added or updated.)
    const notSent = new Set(report.failed.map(f => f.key));
    report.created = report.created.filter(c => !notSent.has(c.key));
    report.updated = report.updated.filter(u => !notSent.has(u.key));
    for (const r of report.removed) delete links[r.key];
    record.last = Object.assign({}, report, { linked: report.linked.length });
    return { record, report, library };
  }
  // (A title's words for Zotero's search: tags and punctuation dropped, at
  // most ten words, which is plenty to find it.)
  const normTitleWords = t => String(t).replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 10).join(' ');

  return { buildItem, slimSchema, clean, parseNames, isoDate, buildDate, monthNumber, TYPE_MAP,
    itemHash, pyJson, dateParts, sameValue, planUpdate, normTitle, matcher, MAPPING_VERSION,
    pickKey, client, ZoteroError, newRecord, fromMacState, sync };
})();

/* ------------------------------------------------------------ Settings: Zotero */
// Settings > Extensions > Zotero (docs/zotero-plan.md, stage 4; the
// mock-up is _test/mock-zotero.html). Connect: a key made at zotero.org,
// pasted, checked, and kept in the LibLande folder's settings.json (by the
// server: getZotero, setZoteroKey); then the first look at Zotero, and
// what the first sync would do, before anything is sent. Connected: who,
// where the key is, the last sync, Sync now and Disconnect. The record of
// what's linked is LibLande/zotero.json (putZotero).
// ZUI.fake: the tests' stand-ins for the server and Zotero ({ call, fetch }).
// gen: counted up at Disconnect, so a sync running then doesn't write
// its links back. err: Zotero's state couldn't be read; note: said in
// place, above Sync now.
const ZUI = { st: null, schema: null, library: null, plan: null, busy: false, wired: false, fake: null, open: null, rows: null, stamp: null, gen: 0, err: '', note: '' };
const ZOT_KEY_PAGE = 'https://www.zotero.org/settings/keys/new?name=Linden&library_access=1&notes_access=0&write_access=1';
const zotCall = (name, ...args) => (ZUI.fake ? ZUI.fake.call(name, ...args) : callServer(name, ...args));
const zotClient = (key, progress) => LLZotero.client(key, { fetch: ZUI.fake && ZUI.fake.fetch, progress });
// Where the key is kept: "In Drive: Linden > settings.json".
const zotWhere = () => 'In ' + STORE_SHORT() + ': ' + DRIVE_DIR.name + ' \u203a settings.json';
const zotErr = msg => {
  $('#zotErr').hidden = !msg;
  $('#zotErrText').textContent = msg || '';
  if (msg) $('#zotKey').setAttribute('aria-invalid', 'true'); else $('#zotKey').removeAttribute('aria-invalid');
};
const zotProg = (msg, frac) => {
  $('#zotProg').hidden = !msg;
  $('#zotProg').textContent = msg || '';
  $('#zotProg').classList.toggle('busy', !!msg);
  // (Screen readers hear it start, not every page read.)
  $('#zotProg').setAttribute('aria-busy', String(!!msg && !!frac));
  const a = document.activeElement;
  if (msg && frac === 0 && (!a || a === document.body || $('#zotSec').contains(a))) $('#zotProg').focus();
  // (Sync now stays where it is while it runs, busy: the line above says how far.)
  $('#zotActs').hidden = !!ZUI.plan;
  $('#zotMeter').hidden = frac == null;
  if (frac != null) $('#zotBar').style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
};
const zotN = n => Number(n).toLocaleString();
// The .bib's stamp, remembered on this device as synced: only when
// everything was sent, so what couldn't be is tried again at the next look.
const zotSynced = (stamp, report) => store.set('zotSynced', stamp && !report.failed.length ? stamp : null);
const zotPlural = (n, one, many) => zotN(n) + ' ' + (n === 1 ? one : many);
const zotDevice = () => {
  let d = store.get('zotDevice', null);
  if (!d) { d = Math.random().toString(36).slice(2, 10); store.set('zotDevice', d); }
  return d;
};
// Before a sync that sends: this device's turn, taken in zotero.json, and
// the newest record (another device may have synced since), so two
// devices don't add the same works at once. { ok: false }: another device
// is syncing now. changed: the record is newer than the one held.
async function zotLock(st) {
  const lk = await zotCall('zoteroLock', zotDevice());
  if (!lk) return { ok: true };
  if (lk.busy) return { ok: false };
  const when = r => JSON.stringify(r && r.last && r.last.when);
  const was = when(st.record);
  if (lk.record) st.record = lk.record;
  return { ok: true, changed: was !== when(st.record) };
}
// The record written, with the keys it started from, so links another
// device made meanwhile are kept (server: putZotero).
const zotPut = (record, base) => zotCall('putZotero', record, base);
const zotBase = record => Object.keys((record && record.entries) || {});
const ZOT_BUSY_ELSEWHERE = 'Zotero is being synced from another device. Try again in a few minutes.';

// Settings opened: shown where there's a server (or the tests' stand-in).
async function zotSettings() {
  const sec = $('#zotSec');
  sec.hidden = !(window.LIBLANDE_PAGES || ZUI.fake);
  if (sec.hidden) return;
  zotWire();
  // (While a sync runs, what's known is shown; it's shown again after.)
  if (!ZUI.busy) {
    if (!ZUI.plan) { $('#zotPlan').hidden = true; $('#zotPlan').textContent = ''; }
    $('#zotReport').hidden = true; $('#zotReport').textContent = '';
    // (Till Drive answers: as it was last time on this device, or, the
    // first time, "Checking": not "Connect to Zotero" flashing up for
    // someone connected.)
    if (!ZUI.st) {
      const was = zotWas();
      if (was) zotRender(was);
      else { $('#zotOff').hidden = $('#zotOn').hidden = true; $('#zotCheck').hidden = false; }
    }
    try { ZUI.st = await zotCall('getZotero'); ZUI.err = ''; } catch (e) { ZUI.err = 'Couldn\u2019t check Zotero: ' + errText(e); }
    $('#zotCheck').hidden = true;
  }
  zotRender();
  if (ZUI.plan && ZUI.st && ZUI.st.connected) zotPlanShow();
  if (ZUI.open === 'report') zotReportShow(true);
  if (ZUI.open) { ZUI.open = null; sec.scrollIntoView({ block: 'start' }); }
}
// What was last known here of the connection (no key: who, which
// library, the last sync), so a check that fails, offline, doesn't make
// a connected library look disconnected.
const zotWas = () => store.get('zotWas', null);
function zotKeep(st) {
  if (!st || !st.connected) { store.set('zotWas', null); return; }
  store.set('zotWas', { connected: true, was: true, user: st.user ? { name: st.user.name } : null, thisLibrary: st.thisLibrary, bibName: st.bibName, record: { last: (st.record && st.record.last) || null } });
}
function zotRender(shown) {
  if (!shown && ZUI.st && !ZUI.err) zotKeep(ZUI.st);
  const st = shown || ZUI.st || (ZUI.err && zotWas()) || { connected: false };
  $('#zotOff').hidden = !!st.connected;
  $('#zotOn').hidden = !st.connected;
  // (The note on a failed check: under the button it stops, in either state.)
  const note = $('#zotOnErr');
  if (st.connected) $('#zotActs').before(note); else $('#zotConnect').parentElement.after(note);
  // (Not read: not taken for "not connected", so a key isn't pasted over one.)
  $('#zotConnect').disabled = !!ZUI.err;
  if (!st.connected && ZUI.err) { $('#zotSteps').hidden = true; $('#zotConnect').setAttribute('aria-expanded', 'false'); }
  $('#zotOnErr').hidden = !(ZUI.err || ZUI.note);
  $('#zotOnErrText').textContent = ZUI.err || ZUI.note;
  if (ZUI.err || ZUI.errShown) { zotErr(ZUI.err); ZUI.errShown = !!ZUI.err; }
  if (!st.connected) {
    $('#zotWhereText').textContent = 'Your key is kept ' + zotWhere().replace(/^In /, 'in ') + ', for all your devices; it isn\u2019t shown again. Delete it at zotero.org/settings/keys at any time.';
    return;
  }
  $('#zotUser').textContent = (st.user && st.user.name) || 'Zotero';
  $('#zotKeyWhere').textContent = zotWhere();
  $('#zotLibRow').hidden = st.thisLibrary !== false;
  $('#zotLib').textContent = (st.bibName || 'another library') + ' (not the one open: open it to sync)';
  const last = st.record && st.record.last;
  const off = isOffline();
  let line = '';
  if (last) {
    const bits = [];
    if (last.failed.length) bits.push(zotN(last.failed.length) + ' couldn\u2019t be sent');
    if (last.updated.length) bits.push(zotN(last.updated.length) + ' updated');
    if (last.created.length) bits.push(zotN(last.created.length) + ' added');
    line = esc(ago(Date.parse(last.when) / 1000)) + ' \u00b7 <button type="button" class="linkish" id="zotReportBtn" aria-expanded="' + String(!$('#zotReport').hidden) + '" aria-controls="zotReport">' +
      esc(bits.join(', ') || 'nothing to change') + '</button>';
  } else line = 'Not yet';
  $('#zotLast').innerHTML = line + (off ? ' \u00b7 Offline' : '');
  $('#zotLast').classList.toggle('zot-warn', !!(last && last.failed.length));
  $('#zotSync').disabled = off || ZUI.busy || st.thisLibrary === false || !!st.was;
  $('#zotOffBtn').disabled = ZUI.busy;
  $('#zotActs').hidden = !!ZUI.plan;
}

function zotWire() {
  if (ZUI.wired) return;
  ZUI.wired = true;
  $('#zotMake').href = ZOT_KEY_PAGE;
  $('#zotConnect').addEventListener('click', () => {
    const open = $('#zotSteps').hidden;
    $('#zotSteps').hidden = !open;
    $('#zotConnect').setAttribute('aria-expanded', String(open));
    if (open) $('#zotKey').focus();
  });
  $('#zotKey').addEventListener('input', () => { $('#zotKeyGo').disabled = !$('#zotKey').value.trim(); zotErr(''); });
  $('#zotKey').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); if (!$('#zotKeyGo').disabled) zotConnect(); } });
  $('#zotKeyGo').addEventListener('click', zotConnect);
  $('#zotSync').addEventListener('click', () => zotRun());
  $('#zotOffBtn').addEventListener('click', () => {
    $('#zotOffText').textContent = 'The key is removed from ' + STORE_SHORT() + ' (' + DRIVE_DIR.name + ' \u203a settings.json), so none of your devices sync to Zotero. Your Zotero library stays as it is; to connect again you\u2019ll need a new key.';
    $('#zotOffAsk').showModal(); $('#zotOffNo').focus();
  });
  $('#zotOffNo').addEventListener('click', () => $('#zotOffAsk').close());
  $('#zotOffYes').addEventListener('click', async () => {
    $('#zotOffAsk').close();
    try {
      await zotCall('setZoteroKey', null);
      ZUI.gen++;
      ZUI.st = { connected: false }; ZUI.plan = null; ZUI.library = null; ZUI.note = '';
      store.set('zotSynced', null);
      $('#zotReport').hidden = true; $('#zotReport').textContent = '';
      $('#zotPlan').hidden = true; $('#zotPlan').textContent = '';
      $('#zotSteps').hidden = true; $('#zotConnect').setAttribute('aria-expanded', 'false');
      zotRender();
      $('#zotConnect').focus();
      toast('Disconnected from Zotero', 3000);
    } catch (e) { toast('Couldn\u2019t disconnect: ' + errText(e), 5000); }
  });
  $('#zotLast').addEventListener('click', ev => { if (ev.target.closest('#zotReportBtn')) zotReportShow(); });
  $('#zotReport').addEventListener('click', ev => {
    const b = ev.target.closest('[data-zot-rep-more]');
    if (!b) return;
    const [items, row] = ZUI.rows[b.dataset.zotRepMore];
    b.parentNode.innerHTML = items.map(row).join('');
  });
  $('#zotPlan').addEventListener('click', ev => {
    const more = ev.target.closest('[data-zot-more]');
    if (more) { zotPlanList(more.dataset.zotMore, true); return; }
    if (ev.target.closest('#zotSend')) zotSend();
    else if (ev.target.closest('#zotNotNow')) { ZUI.plan = null; ZUI.library = null; $('#zotPlan').hidden = true; $('#zotPlan').textContent = ''; zotRender(); $('#zotSync').focus(); }
  });
}

// Connect: the key picked out of what was pasted, checked with Zotero,
// saved; then the first look.
async function zotConnect() {
  const got = LLZotero.pickKey($('#zotKey').value);
  if (got.error) { zotErr(got.error); $('#zotKey').focus(); return; }
  const go = $('#zotKeyGo');
  go.disabled = true; go.classList.add('busy');
  try {
    let who;
    try { who = await zotClient(got.key).checkKey(); } catch (e) {
      zotErr(e.status === 403 || e.status === 404 ? 'Zotero doesn\u2019t accept that key. Check it was copied whole, or make a new one.'
        : e.status === 0 ? 'Zotero can\u2019t be reached. Try again when you\u2019re online.' : 'Couldn\u2019t check the key: ' + errText(e));
      return;
    }
    if (!who.library || !who.write) { zotErr('That key can\u2019t ' + (who.library ? 'write to' : 'read') + ' your library: make one with Allow library access and Allow write access ticked.'); return; }
    await zotCall('setZoteroKey', { key: got.key, userID: who.userID, username: who.username });
    $('#zotKey').value = '';
    ZUI.st = await zotCall('getZotero'); ZUI.err = '';
    zotRender();
    zotRun();
  } catch (e) {
    zotErr('The key couldn\u2019t be saved: ' + errText(e));
  } finally {
    go.classList.remove('busy'); go.disabled = !$('#zotKey').value.trim();
  }
}

// A sync: the first one looks only, and shows what it would do; later
// ones send, unless there are more than 100 changes, which are shown
// first in the same way.
async function zotRun() {
  const st = ZUI.st;
  if (!st || !st.connected || ZUI.busy) return;
  ZUI.busy = true;
  const gen = ZUI.gen;
  const btn = $('#zotSync');
  btn.classList.add('busy'); btn.disabled = true; $('#zotOffBtn').disabled = true;
  ZUI.plan = null; ZUI.note = ''; $('#zotPlan').hidden = true; $('#zotPlan').textContent = '';
  $('#zotOnErr').hidden = true;
  try {
    if (zotBase(st.record).length && !(await zotLock(st)).ok) { ZUI.note = ZOT_BUSY_ELSEWHERE; return; }
    const bib = await zotCall('zoteroBib'), entries = bib.entries;
    ZUI.stamp = bib.stamp;
    const first = !st.record || !st.record.entries || !Object.keys(st.record.entries).length;
    if (first) zotProg('Reading your Zotero library', 0);
    const z = zotClient(st.key, (n, total) => zotProg('Reading your Zotero library: ' + zotN(Math.min(n, total)) + ' of ' + zotN(total) + ' items', total ? n / total : 0));
    const who = await z.checkKey();
    if (!ZUI.schema) ZUI.schema = await z.schema();
    // (A record from another Zotero account isn't this one's.)
    const record = first || (st.record.user && st.record.user.id !== who.userID) ? null : st.record;
    const r = await LLZotero.sync(entries, { client: z, schema: ZUI.schema, record: record || LLZotero.newRecord({ id: who.userID, name: who.username }), dryRun: !record });
    zotProg('');
    if (!record || r.report.held) {
      const nothing = !r.report.created.length && !r.report.updated.length;
      ZUI.library = r.library;
      if (nothing && !record) { await zotSend(entries, z, who, true); zotDone(r.report, entries.length); return; }
      ZUI.plan = { report: r.report, first: !record, entries, z, who, stamp: bib.stamp };
      zotPlanShow();
    } else {
      if (gen !== ZUI.gen) return;
      await zotPut(r.record, zotBase(record));
      st.record = r.record;
      zotSynced(bib.stamp, r.report);
      zotRender();
      if (!$('#zotReport').hidden) zotReportShow(true);
    }
  } catch (e) {
    zotProg('');
    if (e.status === 403 || e.status === 401) ZUI.note = ZOT_KEY_REFUSED;
    else toast('Couldn\u2019t sync with Zotero: ' + errText(e), 6000);
  } finally {
    ZUI.busy = false;
    btn.classList.remove('busy');
    zotRender();
  }
}
const ZOT_KEY_REFUSED = 'Zotero no longer accepts the key. Disconnect, then connect with a new one.';
// Nothing to send at the first sync: said so.
function zotDone(report, n) {
  const el = $('#zotPlan');
  el.hidden = false;
  // (Status, so a line, not a box: docs/design.md.)
  el.innerHTML = '<p class="zot-sum" role="status"><span>Zotero already matches your .bib (' +
    zotPlural(n, 'work', 'works') + ').' + (report.unlinked && report.unlinked.length ? ' ' + zotPlural(report.unlinked.length, 'item', 'items') + ' only in Zotero ' + (report.unlinked.length === 1 ? 'is' : 'are') + ' left as ' + (report.unlinked.length === 1 ? 'it is' : 'they are') + '.' : '') + '</span></p>';
}
// What a sync would do, before it's sent.
function zotPlanShow() {
  const p = ZUI.plan, rep = p.report;
  const add = rep.created.length, upd = rep.updated.length, same = rep.linked.length, only = rep.unlinked ? rep.unlinked.length : 0;
  let sum = (p.first ? 'The first sync' : 'This sync') + ' would ' + [add ? 'add ' + zotPlural(add, 'work', 'works') + ' to Zotero' : '', upd ? 'update ' + zotN(upd) : ''].filter(Boolean).join(' and ');
  if (same) sum += '; ' + zotN(same) + ' already match';
  sum += '.';
  if (only) sum += ' ' + zotPlural(only, 'item', 'items') + ' only in Zotero ' + (only === 1 ? 'is' : 'are') + ' left as ' + (only === 1 ? 'it is' : 'they are') + '.';
  const el = $('#zotPlan');
  el.hidden = false;
  const a = document.activeElement, moveFocus = !a || a === document.body || a === $('#zotProg');
  el.innerHTML = '<p class="zot-sum" tabindex="-1">' + esc(sum) + '</p><div class="zot-works">' +
    (add ? '<div class="zot-lh">To add</div><div data-zot-list="add"></div>' : '') +
    (upd ? '<div class="zot-lh">To update</div><div data-zot-list="upd"></div>' : '') +
    '</div><div class="zot-go"><button type="button" class="linkish" id="zotNotNow">Not now</button><button type="button" class="btn" id="zotSend">Send to Zotero</button></div>';
  if (add) zotPlanList('add', false);
  if (upd) zotPlanList('upd', false);
  $('#zotActs').hidden = true;
  if (moveFocus) el.querySelector('.zot-sum').focus();
}
// (A field's name in words: publicationTitle, "publication title".)
const zotField = c => c.split(' ')[0].replace(/->.*/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
function zotPlanList(which, all) {
  const rep = ZUI.plan.report, list = which === 'add' ? rep.created : rep.updated;
  const shown = all ? list : list.slice(0, 2);
  const row = w => '<div class="zot-w"><span class="zot-t">' + esc(w.title || w.key) + '</span><span class="zot-m">' +
    esc(which === 'add' ? w.who || w.key : Array.from(new Set(w.changes.map(zotField))).join(', ').replace(/^./, c => c.toUpperCase())) + '</span></div>';
  $('[data-zot-list="' + which + '"]').innerHTML = shown.map(row).join('') +
    (list.length > shown.length ? '<button type="button" class="linkish" data-zot-more="' + which + '">and ' + zotN(list.length - shown.length) + ' more</button>' : '');
}
// Send: the sync done, with the library already read.
async function zotSend(entries, z, who, quiet) {
  const p = ZUI.plan || {};
  entries = entries || p.entries; z = z || p.z; who = who || p.who;
  const st = ZUI.st;
  // (Sent from the plan while a sync runs on its own: not twice at once.)
  if (!quiet && ZUI.busy) return;
  const gen = ZUI.gen;
  const send = $('#zotSend');
  if (send) { send.disabled = true; send.classList.add('busy'); }
  ZUI.busy = true;
  try {
    const lk = await zotLock(st);
    if (!lk.ok) { toast(ZOT_BUSY_ELSEWHERE, 6000); return; }
    // (Another device synced since this was read: Zotero is read again.)
    if (lk.changed) ZUI.library = null;
    const record = p.first === false || (lk.changed && zotBase(st.record).length) ? st.record : null;
    const base = zotBase(record);
    const r = await LLZotero.sync(entries, { client: z, schema: ZUI.schema, library: ZUI.library, force: true,
      record: record || LLZotero.newRecord({ id: who.userID, name: who.username }) });
    if (gen !== ZUI.gen) return;
    await zotPut(r.record, base);
    st.record = r.record;
    const stamp = p.stamp || ZUI.stamp;
    zotSynced(stamp, r.report);
    ZUI.plan = null; ZUI.library = null;
    if (!quiet) {
      $('#zotPlan').hidden = true; $('#zotPlan').textContent = '';
      const f = r.report.failed.length;
      toast('Sent to Zotero' + (f ? ': ' + zotN(f) + ' couldn\u2019t be sent' : ''), 4000);
    }
  } catch (e) {
    if (quiet) throw e;
    if (e.status === 403 || e.status === 401) ZUI.note = ZOT_KEY_REFUSED;
    else toast('Couldn\u2019t sync with Zotero: ' + errText(e), 6000);
  } finally {
    ZUI.busy = false;
    if (send && send.isConnected) { send.disabled = false; send.classList.remove('busy'); }
    zotRender();
    if (!quiet && !ZUI.plan) $('#zotSync').focus();
  }
}

/* ------------------------------------------------------------ Zotero, on its own */
// Stage 5: a sync after the .bib changes (looked at when the library
// opens, and whenever a newer library is loaded: after Linden's own
// saves, on Refresh, and after edits made elsewhere), quietly. It speaks
// only when works couldn't be sent (Report), or when more than 100
// changes are waiting (Review: shown in Settings, as the first sync is).
// Not before the first sync has been sent, from Settings. Offline, it
// waits until Linden is online. The .bib's stamp last synced on this
// device is remembered (zotSynced), so an unchanged .bib costs one look.
// held: the .bib's stamp whose changes are waiting for Review (looked at
// again only when the .bib changes, or after the page is opened again).
const ZOT_AUTO = { again: false, keyWarned: false, timer: 0, held: null };
function zotAutoSoon(ms) {
  clearTimeout(ZOT_AUTO.timer);
  ZOT_AUTO.timer = setTimeout(zotAuto, ms == null ? 3000 : ms);
}
async function zotAuto() {
  if (!(window.LIBLANDE_PAGES || ZUI.fake) || isOffline()) return;
  if (ZUI.busy) { ZOT_AUTO.again = true; return; }
  let chk;
  try { chk = await zotCall('zoteroCheck'); } catch (e) { return; }
  if (!chk || !chk.connected || !chk.thisLibrary) return;
  if (chk.bibStamp && (store.get('zotSynced', null) === chk.bibStamp || ZOT_AUTO.held === chk.bibStamp)) return;
  ZUI.busy = true;
  const gen = ZUI.gen;
  try {
    const st = await zotCall('getZotero');
    ZUI.st = st; ZUI.err = '';
    if (!st.connected || !zotBase(st.record).length) return;
    if (!(await zotLock(st)).ok) { setTimeout(() => zotAutoSoon(0), 120000); return; }
    const base = zotBase(st.record);
    const bib = await zotCall('zoteroBib');
    const z = zotClient(st.key);
    const who = await z.checkKey();
    if (st.record.user && st.record.user.id !== who.userID) return;
    if (!ZUI.schema) ZUI.schema = await z.schema();
    const r = await LLZotero.sync(bib.entries, { client: z, schema: ZUI.schema, record: st.record, limit: 100 });
    if (r.report.held) {
      const n = r.report.created.length + r.report.updated.length;
      ZUI.library = r.library;
      ZUI.plan = { report: r.report, first: false, entries: bib.entries, z, who, stamp: bib.stamp };
      ZOT_AUTO.held = bib.stamp;
      toast(zotN(n) + ' changes for Zotero are waiting', 15000, [{ label: 'Review', run: () => zotOpen('plan') }]);
      return;
    }
    if (gen !== ZUI.gen) return;
    await zotPut(r.record, base);
    st.record = r.record;
    zotSynced(bib.stamp, r.report);
    // (Tried again at each change; said again only when what failed differs.)
    const f = r.report.failed.length, failed = r.report.failed.map(x => x.key).sort().join(' ');
    if (f && failed !== store.get('zotFailSeen', '')) toast(zotPlural(f, 'work', 'works') + ' couldn\u2019t be sent to Zotero', 10000, [{ label: 'Report', run: () => zotOpen('report') }]);
    store.set('zotFailSeen', failed);
  } catch (e) {
    // (A dropped connection: tried again next time. A key Zotero refuses:
    // said once.)
    if (e.status === 403 || e.status === 401) ZUI.note = ZOT_KEY_REFUSED;
    if ((e.status === 403 || e.status === 401) && !ZOT_AUTO.keyWarned) {
      ZOT_AUTO.keyWarned = true;
      toast('Zotero no longer accepts the key', 10000, [{ label: 'Settings', run: () => zotOpen() }]);
    } else console.warn('Zotero sync:', e);
  } finally {
    ZUI.busy = false;
    if (zotShown()) { zotRender(); if (ZUI.plan && $('#zotPlan').hidden) zotPlanShow(); }
    if (ZOT_AUTO.again) { ZOT_AUTO.again = false; zotAutoSoon(1000); }
  }
}
// (Not in the tests run in Node, which have no window.)
const zotShown = () => !$('#setup').hidden && !$('#zotSec').hidden && ZUI.wired;
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { zotAutoSoon(5000); if (zotShown()) zotRender(); });
  window.addEventListener('offline', () => { if (zotShown()) zotRender(); });
}
// Settings > Extensions > Zotero opened, with what's waiting (plan) or
// the last sync's report shown.
async function zotOpen(what) {
  ZUI.open = what || null;
  const was = !$('#setup').hidden;
  if (!was) $('#settingsBtn').click();
  for (let i = 0; i < 60 && $('#setup').hidden; i++) await new Promise(r => setTimeout(r, 50));
  setSettingsTab('ext');
  // (Settings already open: shown again, with the plan or report.)
  if (was) zotSettings();
}

// The last sync's report: what was added and updated (and which fields),
// what couldn't be sent and why, works gone from the .bib (still in
// Zotero), and items only in Zotero (when the whole library was read).
function zotReportShow(open) {
  const el = $('#zotReport'), btn = $('#zotReportBtn');
  const last = ZUI.st && ZUI.st.record && ZUI.st.record.last;
  if (open === undefined) open = el.hidden;
  el.hidden = !open || !last;
  if (btn) btn.setAttribute('aria-expanded', String(!el.hidden));
  if (el.hidden) { el.textContent = ''; return; }
  const parts = [];
  const list = (id, head, items, row, note) => {
    if (!items || !items.length) return;
    parts.push('<div class="zot-lh">' + esc(head) + ' \u00b7 ' + zotN(items.length) + '</div>' + (note ? '<p class="hint">' + esc(note) + '</p>' : '') +
      '<div data-zot-rep="' + id + '">' + items.slice(0, 5).map(row).join('') +
      (items.length > 5 ? '<button type="button" class="linkish" data-zot-rep-more="' + id + '">and ' + zotN(items.length - 5) + ' more</button>' : '') + '</div>');
  };
  const w = (t, m, warn, key) => '<div class="zot-w"><span class="zot-t' + (key ? ' zot-ck' : '') + '">' + esc(t) + '</span><span class="zot-m' + (warn ? ' zot-warn' : '') + '">' + esc(m) + '</span></div>';
  const fields = u => Array.from(new Set((u.changes || []).map(zotField))).join(', ').replace(/^./, c => c.toUpperCase());
  ZUI.rows = {
    failed: [last.failed, u => w(u.title || u.key, u.error, true)],
    created: [last.created, u => w(u.title || u.key, u.who || u.key)],
    updated: [last.updated, u => w(u.title || u.key, fields(u))],
    removed: [last.removed, u => w(u.title || u.key, 'Still in Zotero', false, !u.title)],
    unlinked: [last.unlinked, u => w(u.title || u.zkey, 'Only in Zotero')],
  };
  list('failed', 'Couldn\u2019t be sent', last.failed, ZUI.rows.failed[1], 'Tried again at the next sync.');
  list('created', 'Added', last.created, ZUI.rows.created[1]);
  list('updated', 'Updated', last.updated, ZUI.rows.updated[1]);
  list('removed', 'Gone from the .bib', last.removed, ZUI.rows.removed[1], 'Left in Zotero: delete them there if you want them gone.');
  list('unlinked', 'Only in Zotero', last.unlinked, ZUI.rows.unlinked[1], 'Left as they are.');
  el.innerHTML = '<div class="zot-works">' + (parts.join('') || '<p class="hint">Nothing to change.</p>') + '</div>';
}
