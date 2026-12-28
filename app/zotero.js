// Linden: Zotero, kept matching the .bib (docs/zotero-plan.md). A .bib entry made into the Zotero item it should be; what an item in Zotero needs to match it; a new work matched to an item already there; Zotero's web API; a sync; then Settings' section and the sync on its own.
// (Tested on its own, _test/pages/zotero-test.mjs, against
// zotero-bib-sync/zotero_bib_sync.py, whose rules these are: the same
// output, field for field, so moving the sync from the Mac into Linden
// changes nothing in anyone's Zotero. Settings' Zotero section, stage 4,
// is at the end of this file.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/zotero.js'] = '2026-12-28.10';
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
  // kind: a Zotero type to make it instead (a preprint stays one).
  function buildItem(typ, key, f, schema, kind) {
    let ztype = has(TYPE_MAP, typ) ? TYPE_MAP[typ] : 'document';
    if (typ === 'inbook' && !f.booktitle) ztype = 'book';
    if (kind && schema.fields[kind]) ztype = kind;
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

  /* ---- a Zotero item -> its .bib entry (docs/zotero-twoway-plan.md) */
  // Text as the .bib writes it: accents as {\'e}, & as \&, dashes as --;
  // what LaTeX has no plain letter for (Greek, say) stays as it is.
  const SPECIAL = {};
  for (const n of ['ss', 'o', 'O', 'ae', 'AE', 'oe', 'OE', 'l', 'L', 'aa', 'AA', 'i', 'j', 'S', 'P', 'copyright']) SPECIAL[SYMBOLS[n]] = '{\\' + n + '}';
  for (const ch of '&%$#_') SPECIAL[ch] = '\\' + ch;
  Object.assign(SPECIAL, { '\u2013': '--', '\u2014': '---', '\u201c': '``', '\u201d': "''", '\u2018': '`', '\u2019': "'",
    '\u00a0': ' ', '~': '{\\textasciitilde}' });
  const COMBINING = {};
  for (const n of Object.keys(ACCENTS)) COMBINING[ACCENTS[n]] = n;
  const HTML = { i: '\\emph{', em: '\\emph{', b: '\\textbf{', strong: '\\textbf{', sub: '\\textsubscript{', sup: '\\textsuperscript{', span: '{' };
  const balanced = s => {
    let depth = 0;
    for (const c of s) if (c === '{') depth++; else if (c === '}' && --depth < 0) return false;
    return depth === 0;
  };

  function encode(text, rich) {
    text = String(text || '').normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
    // (LaTeX in it already, as in some abstracts: left as it is, unless
    // its braces would unbalance the .bib.)
    const tex = /\\[A-Za-z]/.test(text) && balanced(text);
    if (!tex) text = text.replace(/[\\{}]/g, '');
    let out = '';
    const open = [];
    for (let i = 0; i < text.length;) {
      if (rich && text[i] === '<') {
        const m = /^<(\/?)(i|em|b|strong|sub|sup|span)(\s[^>]*)?>/i.exec(text.slice(i));
        if (m) {
          const t = m[2].toLowerCase();
          if (!m[1]) { out += HTML[t]; open.push(t); }
          else if (open[open.length - 1] === t) { out += '}'; open.pop(); }
          i += m[0].length;
          continue;
        }
      }
      const c = String.fromCodePoint(text.codePointAt(i));
      i += c.length;
      if (has(SPECIAL, c)) { out += tex && '$_&%#'.includes(c) ? c : SPECIAL[c]; continue; }
      const d = c.normalize('NFD');
      if (d.length === 2 && /[A-Za-z]/.test(d[0]) && has(COMBINING, d[1])) {
        const a = COMBINING[d[1]];
        out += '{\\' + a + (isAlpha(a) ? ' ' : '') + d[0] + '}';
      } else out += c;
    }
    return out + '}'.repeat(open.length);
  }

  // new text for a field that had `raw`: the words it still has are kept as
  // they're written there (their braces, their way with accents), the rest
  // encoded. (The longest run of words in common, in order.)
  const PARA = '\u00b6\u00b6';
  function rewrite(raw, text, rich, lines) {
    const cln = v => clean(v, rich, lines);
    const good = v => balanced(v) && plainer(cln(v)) === plainer(lines ? text : ws(text));
    const split = v => strip(String(v)).replace(/\n\s*\n/g, lines ? ' ' + PARA + ' ' : ' ').split(new RegExp(SP + '+')).filter(Boolean);
    const words = split(text), join = parts => parts.join(' ').split(' ' + PARA + ' ').join('\n\n');
    const whole = join(words.map(w => (w === PARA ? w : encode(w, false))).filter(Boolean));
    // (Tags can run over several words, so rich text is encoded whole.)
    const plain = rich ? ws(encode(join(words), true)) : whole;
    if (!raw) return plain;
    const olds = splitTop(strip(raw).replace(/\n\s*\n/g, lines ? ' ' + PARA + ' ' : ' '), GAP).filter(Boolean)
      .map(r => ({ r, w: r === PARA ? [PARA] : split(clean(r, rich)) }));
    const n = olds.length, m = words.length;
    if (!n || !m || n * m > 4e6) return plain;
    const same = (i, j) => olds[i].w.length > 0 && olds[i].w.every((w, k) => words[j + k] === w);
    const best = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], same(i, j) ? olds[i].w.length + best[i + 1][j + olds[i].w.length] : 0);
    }
    const parts = [];
    let fresh = [];
    const flush = () => { if (fresh.length) parts.push(...(rich ? [encode(fresh.join(' '), true)] : fresh.map(w => (w === PARA ? w : encode(w))))); fresh = []; };
    let i = 0, j = 0;
    while (j < m) {
      if (i < n && same(i, j) && best[i][j] === olds[i].w.length + best[i + 1][j + olds[i].w.length]) { flush(); parts.push(olds[i].r); j += olds[i].w.length; i++; }
      else if (i < n && best[i + 1][j] === best[i][j]) i++;
      else fresh.push(words[j++]);
    }
    flush();
    const mixed = join(parts);
    return good(mixed) ? mixed : plain;
  }
  // (Curly and straight quotes, which LaTeX writes one way, and what else
  // reads the same: not a difference.)
  const plainer = s => ws(s).replace(/[\u2018\u2019]/g, m => (m === '\u2018' ? '`' : "'")).replace(/``|''|[\u201c\u201d]/g, '"').replace(/`/g, "'").replace(/---?/g, m => (m.length === 3 ? '\u2014' : '\u2013'));

  /* a creator, as BibTeX writes a name */
  function nameOf(cr) {
    const enc = s => encode(ws(s), false);
    const guard = s => (/,|(^|\s)and(\s|$)/i.test(s) ? '{' + s + '}' : s);
    if (!ws(cr.lastName)) return '{' + enc(cr.name || cr.firstName) + '}';
    const last = guard(enc(cr.lastName)), jr = /^(.*), ((?:Jr|Sr)\.?|I{2,3}|IV)$/.exec(ws(cr.firstName));
    if (jr) return last + ', ' + jr[2] + ', ' + guard(enc(jr[1]));
    if (ws(cr.firstName)) return last + ', ' + guard(enc(cr.firstName));
    // (One name, as Plato; several words would be read as first and last.)
    return /\s/.test(last) || last[0] === '{' ? last + ', {}' : last;
  }

  // Which .bib field a Zotero field is written in: the first of these the
  // entry has, else the first.
  const BIB_FIELD = { title: ['title'], shortTitle: ['shorttitle', 'short'], abstractNote: ['abstract'], publicationTitle: ['journal', 'journaltitle'],
    journalAbbreviation: ['shortjournal'], bookTitle: ['booktitle'], proceedingsTitle: ['booktitle'], conferenceName: ['eventtitle'],
    volume: ['volume'], issue: ['number', 'issue'], reportNumber: ['number', 'issue'], number: ['number', 'issue'], seriesNumber: ['number', 'issue'],
    pages: ['pages'], DOI: ['doi'], ISSN: ['issn'], ISBN: ['isbn'], url: ['url'], accessDate: ['urldate'], publisher: ['publisher'],
    place: ['address', 'location', 'place'], edition: ['edition'], series: ['series'], seriesTitle: ['series'], university: ['school', 'institution'],
    institution: ['institution', 'organization'], thesisType: ['type'], reportType: ['type'], manuscriptType: ['type'], language: ['language'],
    rights: ['copyright'], numPages: ['numpages', 'pagetotal'], PMID: ['pmid'], PMCID: ['pmcid'],
    // (Only for a new work: the one-way mapping doesn't send these.)
    encyclopediaTitle: ['booktitle'], dictionaryTitle: ['booktitle'], websiteTitle: ['organization'], blogTitle: ['organization'],
    forumTitle: ['organization'], repository: ['howpublished'] };
  const RICH = new Set(['title', 'shortTitle', 'bookTitle']);
  const NEW_TYPE = { journalArticle: 'article', magazineArticle: 'article', newspaperArticle: 'article', book: 'book', bookSection: 'incollection',
    encyclopediaArticle: 'incollection', dictionaryEntry: 'incollection', conferencePaper: 'inproceedings', thesis: 'phdthesis', report: 'techreport',
    manuscript: 'unpublished', preprint: 'unpublished', webpage: 'online', blogPost: 'online', forumPost: 'online' };
  // A work's people, kind by kind, for comparing.
  const people = list => pyJson(CREATOR_FIELDS.map(x => (list || []).filter(cr => cr.creatorType === x[1] && MANAGED_CREATOR_TYPES.has(cr.creatorType) && (ws(cr.lastName) || ws(cr.name) || ws(cr.firstName))).map(creatorSig).map(a => a.map(plainer))));
  const CREATOR_BIB = { author: 'author', editor: 'editor', translator: 'translator', bookAuthor: 'bookauthor', contributor: 'collaborator' };
  const zoteroType = (typ, f) => (typ === 'inbook' && !f.booktitle ? 'book' : has(TYPE_MAP, typ) ? TYPE_MAP[typ] : 'document');

  // The edit that brings what changed in a Zotero item (data, as its API
  // gives it; parsed: its meta.parsedDate) into its .bib entry (old: [type,
  // key, fields], raw; null: a new work, so everything). changed: Zotero
  // field names, and 'itemType', 'creators', 'tags', 'origdate'. Only those
  // are touched. { type, set: { field: value, or null to take it out },
  // item: what the entry would now be in Zotero, lost: those of changed the
  // .bib can't say exactly, moved: others the edit would change too }.
  function buildEntry(data, old, changed, schema, parsed) {
    const f = Object.assign({}, old ? old[2] : {}), set = {}, key = old ? old[1] : data.citationKey || '';
    const oldType = old ? old[0] : null, before = old ? buildItem(oldType, key, f, schema) : null;
    let typ = oldType;
    if (!old) changed = Object.keys(data).filter(k => has(BIB_FIELD, k) && data[k]).concat('itemType', 'date', 'creators', 'tags', 'origdate');
    const want = new Set(changed);
    const put = (name, value) => {
      const v = value || '';
      if (v === (f[name] || '')) return;
      if (v) f[name] = v; else delete f[name];
      set[name] = v || null;
    };
    if (want.has('itemType') && (!old || zoteroType(oldType, f) !== data.itemType)) {
      typ = has(NEW_TYPE, data.itemType) ? NEW_TYPE[data.itemType] : 'misc';
      if (typ === 'phdthesis' && /master|m\.?\s?(a|sc|phil)\b/i.test(data.thesisType || '')) typ = 'mastersthesis';
    }

    // (Cleared ones first: a type changed moves a journal to a booktitle.)
    const fields = Array.from(want).filter(k => has(BIB_FIELD, k)).sort((a, b) => !!data[a] - !!data[b]);
    for (const k of fields) {
      const names = BIB_FIELD[k].concat(k === 'publisher' && /^(inproceedings|conference|book|booklet|manual|proceedings|collection|mvbook)$/.test(typ) ? ['organization'] : []);
      const v = String(data[k] || '');
      // (It says so already, however it's written: left as it is.)
      if (before && typ === oldType && (before.fields[k] || '') === v) continue;
      if (!ws(v)) { names.forEach(n => put(n, '')); continue; }
      const name = names.find(n => f[n]) || names[0], raw = f[name];
      if (k === 'DOI' || k === 'url') put(name, strip(v).replace(/[\\{}]/g, c => encodeURIComponent(c)));
      else if (k === 'accessDate') put(name, isoDate(v) || encode(ws(v)));
      else if (k === 'pages') {
        const one = raw && /[^-]-[^-]/.test(raw) && !/--/.test(raw);
        put(name, encode(ws(v).replace(new RegExp(SP + '*[-\\u2013\\u2014]+' + SP + '*', 'g'), '-')).replace(/-/g, one ? '-' : '--'));
      } else if (k === 'thesisType' && !raw && ws(v) === { phdthesis: 'PhD thesis', mastersthesis: "Master's thesis" }[typ]) { /* what the type says */ }
      else put(name, rewrite(raw, v, RICH.has(k), k === 'abstractNote'));
    }

    if (want.has('date')) {
      const text = ws(data.date), iso = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/.exec(parsed || text);
      let [y, mo] = iso ? [iso[1], iso[2] ? Number(iso[2]) : null] : dateParts(text);
      if (!(mo >= 1 && mo <= 12)) mo = null;
      if (f.date) put('date', iso ? iso[0] : encode(text));
      else {
        const was = dateParts(buildDate(f));
        if (!y || was[0] !== y) put('year', y || encode(text));
        const had = monthNumber(f.month || '');
        if (had !== mo) {
          // (As the entry had it: 6, Jun or June; a new one Jun.)
          const full = /^\d/.test(clean(f.month || '')) ? null : strip(clean(f.month || '')).length > 3;
          const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
          put('month', !mo ? '' : full === null ? String(mo) : full ? M[mo - 1] : M[mo - 1].slice(0, 3));
        }
      }
    }

    if (want.has('creators')) {
      // The names the entry has, as they're written, by what they are in
      // Zotero; those still there are kept, in Zotero's order.
      const types = schema.creatorTypes[zoteroType(typ, f)], pool = [], others = {}, lists = {};
      for (const [name, kind] of CREATOR_FIELDS) {
        if (!f[name]) continue;
        lists[name] = [];
        const ct = types.includes(kind) ? kind : 'contributor';
        for (const part of splitTop(strip(f[name]), AND).map(strip).filter(Boolean)) {
          if (part.toLowerCase() === 'others') others[name] = true;
          else for (const cr of parseNames(part, ct)) pool.push({ name, part: part.replace(/,+$/, ''), sig: pyJson(creatorSig(cr)), kind });
        }
      }
      for (const cr of data.creators || []) {
        if (!MANAGED_CREATOR_TYPES.has(cr.creatorType) || !(ws(cr.lastName) || ws(cr.name) || ws(cr.firstName))) continue;
        const sig = pyJson(creatorSig(cr));
        let at = pool.findIndex(p => p.sig === sig);
        if (at < 0) at = pool.findIndex(p => pyJson(JSON.parse(p.sig).slice(1)) === pyJson(creatorSig(cr).slice(1)) && p.kind === cr.creatorType);
        const got = at < 0 ? null : pool.splice(at, 1)[0], name = got ? got.name : CREATOR_BIB[cr.creatorType];
        (lists[name] = lists[name] || []).push(got ? got.part : nameOf(cr));
      }
      for (const [name, parts] of Object.entries(lists)) put(name, parts.concat(parts.length && others[name] ? ['others'] : []).join(' and '));
    }

    if (want.has('tags')) {
      // (Those still there stay as written, a tag given twice too.)
      const raw = f.keywords || '', sep = (/[;,]\s*/.exec(raw) || ['; '])[0], now = (data.tags || []).map(t => ws(t.tag)).filter(Boolean);
      const had = raw.split(/[;,]/).map(strip).filter(Boolean), stay = had.filter(t => now.includes(clean(t))), there = new Set(had.map(t => clean(t)));
      // (A tag with a comma in it would come back as two: left in Zotero.)
      const more = now.filter((t, i) => !there.has(t) && now.indexOf(t) === i && !/[;,]/.test(t)).map(t => encode(t).replace(/\\&/g, '&'));
      if (stay.length < had.length) put('keywords', stay.concat(more).join(sep));
      else if (more.length) put('keywords', had.length ? raw.replace(/[;,\s]+$/, '') + sep + more.join(sep) : more.join(sep));
    }
    if (want.has('origdate')) {
      const od = /^\s*original date\s*:.*?(\d{4})/im.exec(data.extra || '');
      put(f.origyear && !f.origdate ? 'origyear' : 'origdate', od ? od[1] : '');
    }

    // Proved: made into an item again, it says what Zotero says, and
    // nothing else has changed.
    const item = buildItem(typ, key, f, schema), lost = [], moved = [];
    const val = (it, k) => (it && it.fields[k]) || '';
    for (const k of fields.concat(want.has('date') ? ['date'] : [])) {
      const got = val(item, k), have = k === 'accessDate' ? String(data[k] || '').slice(0, 10) : String(data[k] || '');
      if (k === 'date' ? !(plainer(got) === plainer(have) || (dateParts(got)[0] && (parsed || '') === got)) : !(sameValue(k, got, have) || plainer(got) === plainer(have))) lost.push(k);
    }
    if (want.has('itemType') && item.itemType !== data.itemType) lost.push('itemType');
    const tagsOf = list => pyJson(list.map(ws).filter(Boolean).sort());
    if (want.has('creators') && people(item.creators) !== people(data.creators)) lost.push('creators');
    if (want.has('tags') && tagsOf(item.tags) !== tagsOf((data.tags || []).map(t => t.tag))) lost.push('tags');
    if (old) {
      for (const k of new Set(Object.keys(before.fields).concat(Object.keys(item.fields)))) if (!want.has(k) && val(before, k) !== val(item, k)) moved.push(k);
      if (!want.has('itemType') && item.itemType !== before.itemType) moved.push('itemType');
      if (!want.has('creators') && pyJson(before.creators) !== pyJson(item.creators)) moved.push('creators');
      if (!want.has('tags') && pyJson(before.tags) !== pyJson(item.tags)) moved.push('tags');
    }
    return { type: typ, set, item, lost, moved };
  }

  /* ---- both ways: which side changed (docs/zotero-twoway-plan.md) */
  // What's compared: the fields buildItem makes, the type, the people and
  // the original year (tags on their own, below). ONLY_NEW: those only a
  // new work brings, which the .bib never sends back.
  const ONLY_NEW = new Set(['encyclopediaTitle', 'dictionaryTitle', 'websiteTitle', 'blogTitle', 'forumTitle', 'repository']);
  const TWO_FIELDS = Object.keys(BIB_FIELD).filter(k => !ONLY_NEW.has(k)).concat('date');
  const PARTS = TWO_FIELDS.concat('itemType', 'creators', 'origdate');
  const originalYear = extra => { const m = /^\s*original date\s*:.*?(\d{4})/im.exec(extra || ''); return m ? m[1] : ''; };
  const managedOf = list => (list || []).filter(cr => MANAGED_CREATOR_TYPES.has(cr.creatorType));
  // A side's parts as text: an item of buildItem's, or (data) Zotero's.
  const partsOf = (it, data) => {
    const f = data ? it : it.fields, cr = managedOf(it.creators), out = {};
    for (const k of TWO_FIELDS) out[k] = ws(f[k]);
    out.itemType = it.itemType;
    out.creators = cr.length ? pyJson(cr.map(creatorSig)) : '';
    out.origdate = data ? originalYear(it.extra) : it.origdate || '';
    return out;
  };
  // A short fingerprint of a text: six letters and digits; nothing for none.
  function print(text) {
    if (!text) return '';
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    return ((a >>> 0) % 2176782336).toString(36).padStart(6, '0');
  }
  // What the two sides said when they last agreed, in a link of
  // zotero.json: b, the .bib's prints run together (its fields in order,
  // then the type, people and original year), and o, Zotero's where its own
  // differs ({ part: print, or '' }).
  const REST = ['itemType', 'creators', 'origdate'], NONE = '------';
  const pack = (b, o) => {
    const fields = TWO_FIELDS.filter(k => b[k]).sort(), other = {};
    for (const p of PARTS) if ((o[p] || '') !== (b[p] || '')) other[p] = o[p] || '';
    return Object.assign({ fields: fields.concat('citationKey').sort(), b: fields.concat(REST).map(p => b[p] || NONE).join('') }, Object.keys(other).length ? { o: other } : {});
  };
  const unpack = link => {
    const b = {};
    link.fields.filter(k => k !== 'citationKey').concat(REST).forEach((p, i) => { const v = link.b.substr(i * 6, 6); b[p] = v === NONE ? '' : v; });
    return { b, o: Object.assign({}, b, link.o) };
  };
  // Whether the .bib entry's type is what a Zotero kind comes back as: a
  // preprint is @unpublished here, and stays a preprint there.
  const keepsKind = (kind, typ) => (has(NEW_TYPE, kind) ? NEW_TYPE[kind] : 'misc') === typ;

  // A linked work, compared three ways: what the .bib says (want), what
  // Zotero has (cur, its data) and what they last agreed on (prev, its
  // link; null when linked for the first time, when the .bib's win).
  // unchanged: the .bib's entry is as it was at the last sync (for a link
  // from before both ways, which has no prints). decided: { part: { keep:
  // 'bib' or 'zotero', z: the print of Zotero's value decided on } }.
  // Returns { send (parts of Zotero's to change), incoming, conflicts
  // (parts), prints (of Zotero's values), tags: { add, remove, target,
  // stay }, plan: [want, prev] for planUpdate, settle(after): the link,
  // Zotero having after }.
  function compare(want, cur, prev, unchanged, decided) {
    const w = partsOf(want), c = partsOf(cur, true), base = prev && prev.b ? unpack(prev) : null;
    const old = { b: {}, o: {} }, send = [], incoming = [], conflicts = [], prints = {};
    for (const p of PARTS) {
      const W = print(w[p]), C = print(c[p]);
      let B, O;
      if (base) { B = base.b[p] || ''; O = base.o[p] || ''; }
      else if (prev && unchanged) { B = W; O = W || (prev.fields || []).includes(p) ? W : C; }
      // (Which side changed can't be told: both, unless the .bib's is new.)
      else if (prev && (REST.includes(p) || (prev.fields || []).includes(p))) { B = O = '?'; }
      else { B = W ? '?' : ''; O = C; }
      old.b[p] = B; old.o[p] = O;
      const inBib = W !== B, inZotero = C !== O;
      if (p === 'creators' || p === 'itemType' || p === 'origdate' ? w[p] === c[p] : sameValue(p, w[p], c[p])) {
        // (A month added in Zotero to the .bib's plain year is news, though
        // the year alone counts as the same when it's the .bib that sends.)
        if (!(p === 'date' && base && inZotero && dateParts(w[p])[1] !== dateParts(c[p])[1])) continue;
      }
      if ((inZotero || !prev) && p !== 'date' && (p === 'creators' ? people(want.creators) === people(cur.creators) : plainer(w[p]) === plainer(c[p]))) continue;
      if (!inBib && !inZotero) continue;
      prints[p] = C;
      const d = decided && decided[p] && decided[p].z === C ? decided[p].keep : null;
      if (d === 'zotero') continue;
      if (d === 'bib' || !inZotero) send.push(p);
      else (inBib ? conflicts : incoming).push(p);
    }

    // Tags: one by one, so there's nothing to conflict. Zotero's own (there
    // before, added by a web page, or with a comma in them) stay there.
    const names = list => Array.from(new Set((list || []).map(t => ws(t.tag)).filter(Boolean)));
    const have = names(cur.tags), agreed = (prev && prev.tags) || [];
    const own = new Set(base ? prev.own || [] : have.filter(t => !agreed.includes(t)));
    const byHand = new Set(names((cur.tags || []).filter(t => t.type !== 1)));
    let add = have.filter(t => byHand.has(t) && !agreed.includes(t) && !own.has(t) && !want.tags.includes(t) && !/[;,]/.test(t));
    let remove = want.tags.filter(t => agreed.includes(t) && !have.includes(t));
    const tp = print(have.slice().sort().join('\n')), td = decided && decided.tags && decided.tags.z === tp;
    let stay = want.tags;
    if (td) { if (decided.tags.keep === 'zotero') stay = want.tags.filter(t => !remove.includes(t)); add = []; remove = []; }
    else stay = want.tags.filter(t => !remove.includes(t));
    if (add.length || remove.length) { incoming.push('tags'); prints.tags = tp; }

    // What to send: the .bib's where it's to win, else Zotero's as it is.
    const type = send.includes('itemType') ? want.itemType : cur.itemType, sent = new Set(send), waits = new Set(incoming.concat(conflicts));
    const merged = { itemType: type, fields: { citationKey: want.fields.citationKey }, tags: stay,
      creators: sent.has('creators') ? want.creators : managedOf(cur.creators), origdate: sent.has('origdate') ? want.origdate : c.origdate };
    return { send, incoming, conflicts, prints, tags: { add, remove, target: want.tags.filter(t => !remove.includes(t)).concat(add) },
      plan: schema => {
        const valid = new Set(schema.fields[type]), kinds = schema.creatorTypes[type];
        for (const k of TWO_FIELDS) { const v = sent.has(k) ? want.fields[k] : cur[k]; if (v && valid.has(k)) merged.fields[k] = v; }
        merged.creators = merged.creators.map(cr => (kinds.includes(cr.creatorType) ? cr : Object.assign({}, cr, { creatorType: 'contributor' })));
        return [merged, { fields: send.filter(k => TWO_FIELDS.includes(k) && !want.fields[k]), tags: agreed }];
      },
      settle: after => {
        const a = partsOf(after, true), b = {}, o = {};
        for (const p of PARTS) { b[p] = waits.has(p) ? old.b[p] : print(w[p]); o[p] = waits.has(p) ? old.o[p] : print(a[p]); }
        // (An unknown one, still to be decided: a print nothing has.)
        for (const m of [b, o]) for (const p of PARTS) if (m[p] === '?') m[p] = '??????';
        const mine = names(after.tags).filter(t => !want.tags.includes(t) && !add.includes(t));
        return Object.assign(pack(b, o), { tags: want.tags }, mine.length ? { own: mine } : {});
      } };
  }
  // A part's value, to show: names, a type, or the text.
  const sayPart = (p, it, data) => (p === 'creators' ? managedOf(it.creators).map(cr => [ws(cr.firstName), ws(cr.lastName) || ws(cr.name)].filter(Boolean).join(' ')).join(', ') :
    p === 'itemType' || p === 'origdate' ? partsOf(it, data)[p] : ws((data ? it : it.fields)[p]));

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
    // The library's version now, in one small request.
    async function version() {
      const r = await request('GET', need() + '/items?' + query({ limit: 1, format: 'keys' }));
      if (r.status !== 200) throw new ZoteroError('Zotero couldn\u2019t be read (' + r.status + ').', r.status);
      return Number(r.headers.get('Last-Modified-Version')) || 0;
    }
    // The keys of the items deleted for good since a library version.
    async function deleted(since) {
      const r = await request('GET', need() + '/deleted?' + query({ since }));
      if (r.status !== 200 || !r.json) throw new ZoteroError('What\u2019s deleted in Zotero couldn\u2019t be read (' + r.status + ').', r.status);
      return r.json.items || [];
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
    // The links on items (attachments that are an address), as they are.
    async function linked() {
      const out = [];
      for (let start = 0; ; start += 100) {
        const r = await request('GET', need() + '/items?' + query({ itemType: 'attachment', format: 'json', start, limit: 100 }));
        if (r.status !== 200 || !r.json) throw new ZoteroError('Zotero\u2019s items couldn\u2019t be read (' + r.status + ').', r.status);
        out.push(...r.json.filter(it => it.data.linkMode === 'linked_url'));
        if (r.json.length < 100) return out;
      }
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
    return { request, checkKey, version, items, deleted, byKeys, linked, search, write, schema };
  }

  /* ---- the record of what's in Zotero (zotero.json) */
  // { user: { id, name }, keyInExtra, entries: { citation key: { zkey,
  // hash, fields, tags } }, last: the last sync's report }. The Mac sync's
  // state.json has the same entries and fingerprints: taken over as it is.
  // Both ways, a link also has b, o and own (pack, above), and left: true is
  // a work deleted in Zotero and kept in the .bib; the record has version
  // (Zotero's library's, read up to there), wait (works with something to be
  // decided, or that Zotero refused: looked at again each time, and, their
  // hash being the .bib's now, left alone by an older copy of the app), news (items new in Zotero, waiting) and skip (items
  // only in Zotero that aren't offered).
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
  // Both ways (opts.two): what changed in Zotero isn't written over, but
  // returned: incoming [{ key, title, who, zkey, changes and conflicts:
  // [{ field, bib, zotero, z }], data, parsed }] (buildEntry's data),
  // news [{ zkey, title, who, data, parsed, already: a work in the .bib it
  // looks like }], gone [{ key, title, who, zkey }] (deleted in Zotero) and
  // notBack [{ key, lost }] (what the .bib can't say). opts.decide, what was
  // chosen: { works: { key: compare's decided }, gone: { key: 'keep' },
  // news: { zkey: true } } (brought in, or not wanted). Nothing here writes
  // the .bib. version: the library's, to give back with library.
  const FULL_FETCH_OVER = 25;
  async function sync(entries, opts) {
    const z = opts.client, schema = opts.schema;
    const record = JSON.parse(JSON.stringify(opts.record || newRecord(null)));
    const links = record.entries;
    const limit = opts.limit === undefined ? 100 : opts.limit;
    const report = { when: new Date().toISOString(), dryRun: !!opts.dryRun, held: false, created: [], updated: [], linked: [], failed: [],
      removed: [], trashed: [], dupes: [], unlinked: null, fullFetch: false };
    // (baseline: both ways for the first time, so the whole library's read.)
    const two = !!opts.two, baseline = two && !record.version, decide = opts.decide || {};
    const incoming = [], news = [], gone = [], notBack = [], raw = new Map();
    const waited = new Set(two ? record.wait || [] : []), wait = new Set();

    // What the .bib says.
    const wanted = new Map();
    for (const [typ, key, fields] of entries) {
      if (wanted.has(key)) { report.dupes.push(key); continue; }
      wanted.set(key, buildItem(typ, key, fields, schema));
      raw.set(key, [typ, key, fields]);
    }
    const hashes = new Map();
    for (const [k, w] of wanted) hashes.set(k, await itemHash(w));
    // (Put back from the Trash, its item still deleted in Zotero: left so.)
    if (two) for (const [k, zkey] of Object.entries(decide.left || {})) if (wanted.has(k) && (!links[k] || links[k].zkey === zkey)) links[k] = { zkey, hash: hashes.get(k), fields: Object.keys(wanted.get(k).fields).sort(), tags: wanted.get(k).tags, left: true };

    // Works the .bib changed, or that are new.
    const changed = [], fresh = [];
    for (const k of wanted.keys()) {
      const prev = links[k];
      if (!prev) fresh.push(k);
      else if (opts.full || baseline || waited.has(k) || prev.hash !== hashes.get(k)) changed.push(k);
    }

    // Their items in Zotero: the whole library when there's a lot to
    // match, or everything is to be checked (full: every linked work, and
    // items deleted in Zotero noticed), else just the changed works' items.
    let library = null, version = opts.version || 0, late = null;
    const full = !!opts.full || baseline || !Object.keys(links).length || fresh.length > FULL_FETCH_OVER;
    if (full) {
      report.fullFetch = true;
      library = (two && !version ? null : opts.library) || null;
      if (!library) {
        library = {};
        const got = await z.items(0);
        version = got.version;
        for (const it of got.items) library[it.key] = it;
      }
    }
    if (two && !baseline) {
      // What changed in Zotero since the last sync: looked at as well.
      late = {};
      let lost = [];
      if (full) { for (const it of Object.values(library)) if (it.version > record.version) late[it.key] = it; }
      else {
        const got = await z.items(record.version);
        version = got.version;
        for (const it of got.items) late[it.key] = it;
        lost = await z.deleted(record.version);
      }
      const there = new Set(changed), lostKeys = new Set(lost);
      for (const k of wanted.keys()) if (links[k] && !there.has(k) && (late[links[k].zkey] || lostKeys.has(links[k].zkey) || (full && !library[links[k].zkey]))) changed.push(k);
    }
    const current = full ? library : Object.assign(await z.byKeys(changed.map(k => links[k].zkey).filter(zk => !(late && late[zk]))), late || {});

    // Linked works whose item is gone for good are matched afresh; one in
    // Zotero's trash is left there.
    const taken = new Set(Object.values(links).map(e => e.zkey));
    // (Duplicates merged in Zotero: the one kept names those it replaces.)
    const mergedInto = new Map();
    if (two) for (const it of Object.values(current)) {
      if (!it.data.deleted) for (const uri of [].concat((it.data.relations || {})['dc:replaces'] || [])) mergedInto.set(String(uri).split('/').pop(), it.key || it.data.key);
    }
    for (const k of changed.slice()) {
      let it = current[links[k].zkey];
      if (two && (!it || it.data.deleted)) {
        const to = mergedInto.get(links[k].zkey);
        if (to && !taken.has(to)) { taken.delete(links[k].zkey); taken.add(to); links[k].zkey = to; it = current[to]; }
      }
      if (two && (!it || it.data.deleted)) {
        // (Deleted in Zotero: never sent again; said, until it's decided.)
        changed.splice(changed.indexOf(k), 1);
        if (links[k].left || (decide.gone && decide.gone[k] === 'keep')) Object.assign(links[k], { left: true, hash: hashes.get(k) });
        else { gone.push(k); wait.add(k); }
        continue;
      }
      if (two) delete links[k].left;
      if (!it) { taken.delete(links[k].zkey); delete links[k]; changed.splice(changed.indexOf(k), 1); fresh.push(k); }
      else if (it.data.deleted) { report.trashed.push(k); changed.splice(changed.indexOf(k), 1); }
    }
    // (Links to works the .bib no longer has free their items, so a work
    // renamed in the .bib finds its old item.)
    for (const k of Object.keys(links)) if (!wanted.has(k)) { report.removed.push({ key: k, zkey: links[k].zkey }); taken.delete(links[k].zkey); }

    const creates = [], updates = [];
    const label = k => {
      const w = wanted.get(k), c = w.creators[0], y = /\d{4}/.exec(w.fields.date || '');
      return { key: k, title: String(w.fields.title || '').replace(/<[^>]+>/g, ''),
        who: [c ? c.lastName || c.name || '' : '', y ? y[0] : ''].filter(Boolean).join(' \u00b7 ') };
    };
    // Both ways: a linked work compared, what's Zotero's put aside to be
    // decided, and the update that sends the rest.
    const weigh = (k, zkey, prev, how) => {
      const [typ, , fields] = raw.get(k), it = current[zkey], cur = it.data;
      let want = wanted.get(k);
      if (cur.itemType !== want.itemType && keepsKind(cur.itemType, typ)) want = buildItem(typ, k, fields, schema, cur.itemType);
      const unchanged = !!prev && (prev.b ? false : prev.hash === hashes.get(k)), chosen = Object.assign({}, decide.works && decide.works[k]);
      let v = compare(want, cur, prev, unchanged, chosen);
      const parsed = (it.meta && it.meta.parsedDate) || '';
      const data = Object.assign({}, cur, { tags: v.tags.target.map(tag => ({ tag })) });
      if (v.incoming.length) {
        // (Nothing the .bib can say differently: settled as it is.)
        const e = buildEntry(data, raw.get(k), v.incoming, schema, parsed);
        if (!Object.keys(e.set).length && e.type === typ) {
          for (const p of v.incoming) chosen[p] = { keep: 'zotero', z: v.prints[p] };
          notBack.push({ key: k, lost: v.incoming });
          v = compare(want, cur, prev, unchanged, chosen);
        }
      }
      const say = p => ({ field: p, bib: p === 'tags' ? want.tags.join(', ') : sayPart(p, want), zotero: p === 'tags' ? v.tags.target.join(', ') : sayPart(p, cur, true), z: v.prints[p] });
      if (v.incoming.length || v.conflicts.length) incoming.push(Object.assign(label(k), { zkey, changes: v.incoming.map(say), conflicts: v.conflicts.map(say), data, parsed }));
      const [merged, was] = v.plan(schema), [neu, ch] = planUpdate(merged, cur, was, schema, record.keyInExtra);
      updates.push({ k, zkey, neu, changes: ch, how, merged, was, settle: v.settle, waits: v.incoming.length + v.conflicts.length > 0 });
    };
    const fullMatcher = full ? matcher(Object.entries(library)) : null;
    for (const k of fresh) {
      const want = wanted.get(k);
      // (Added from an item in Zotero: that one, whatever else is like it.)
      const from = two && decide.link && decide.link[k];
      let found = [null, null];
      if (from && !taken.has(from) && !current[from]) Object.assign(current, await z.byKeys([from]));
      if (from && !taken.has(from) && current[from] && !current[from].data.deleted) found = [from, 'added'];
      else if (fullMatcher) found = fullMatcher.find(want, taken);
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
        if (two) {
          // (A work renamed in the .bib: compared as it was linked before.)
          const old = report.removed.find(x => x.zkey === found[0]), prev = old && links[old.key].b ? links[old.key] : null;
          weigh(k, found[0], prev, found[1]);
          continue;
        }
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
      if (two) { weigh(k, links[k].zkey, links[k], null); continue; }
      const [neu, ch] = planUpdate(wanted.get(k), current[links[k].zkey].data, links[k], schema, record.keyInExtra);
      updates.push({ k, zkey: links[k].zkey, neu, changes: ch, how: null });
    }
    if (full) report.unlinked = Object.keys(library).filter(zk => !taken.has(zk) && !library[zk].data.deleted)
      .map(zk => ({ zkey: zk, title: String(library[zk].data.title || '').replace(/<[^>]+>/g, '') }));

    if (two) {
      // Items only in Zotero: those there when this began, or whose work
      // left the .bib, aren't offered; the rest are new.
      const skip = new Set(record.skip || []), only = zk => { const it = current[zk]; return it && !it.data.deleted && !taken.has(zk); };
      if (baseline) for (const zk of Object.keys(library)) if (only(zk)) skip.add(zk);
      for (const x of report.removed) if (!taken.has(x.zkey)) skip.add(x.zkey);
      for (const zk of Object.keys(decide.news || {})) skip.add(zk);
      const waiting = (record.news || []).filter(zk => !current[zk]);
      if (waiting.length) Object.assign(current, await z.byKeys(waiting));
      const at = baseline ? [] : Array.from(new Set((record.news || []).concat(Object.keys(late)))).filter(zk => only(zk) && !skip.has(zk));
      const byDoi = new Map(), byTitle = new Map(), doi = s => strip(String(s || '')).toLowerCase().replace(/^(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)/, '');
      if (at.length) for (const [k, w] of wanted) { if (w.fields.DOI) byDoi.set(doi(w.fields.DOI), k); const t = normTitle(w.fields.title); if (t.length > 11) byTitle.set(t, k); }
      for (const zk of at) {
        const it = current[zk], d = it.data, c = (d.creators || [])[0], parsed = (it.meta && it.meta.parsedDate) || '', y = /\d{4}/.exec(parsed || d.date || '');
        news.push({ zkey: zk, title: String(d.title || '').replace(/<[^>]+>/g, ''), who: [c ? c.lastName || c.name || '' : '', y ? y[0] : ''].filter(Boolean).join(' \u00b7 '),
          data: Object.assign({}, d, { tags: (d.tags || []).filter(t => t.type !== 1) }), parsed, already: (d.DOI && byDoi.get(doi(d.DOI))) || byTitle.get(normTitle(d.title)) || null });
      }
      Object.assign(record, { v: 2, version, news: at, skip: Array.from(skip).filter(zk => !taken.has(zk)) });
      Object.assign(report, { incoming: incoming.length, news: news.length, gone: gone.length });
    }

    // The report, and whether to write.
    const writes = updates.filter(u => u.neu);
    report.created = creates.map(c => label(c.k));
    report.updated = writes.map(u => Object.assign(label(u.k), { changes: u.changes, how: u.how }));
    report.linked = updates.filter(u => !u.neu && u.how).map(u => Object.assign(label(u.k), { how: u.how }));
    report.held = !opts.dryRun && !opts.force && limit !== null && creates.length + writes.length > limit;

    // (u, after: both ways, the update and what Zotero then has.)
    const recordLink = (k, zkey, u, after) => {
      links[k] = { zkey, hash: hashes.get(k), fields: Object.keys(wanted.get(k).fields).sort(), tags: wanted.get(k).tags };
      if (two) Object.assign(links[k], u.settle(after));
      if (two && u.waits) wait.add(k);
    };
    const both = two ? { incoming, news, gone: gone.map(k => Object.assign(label(k), { zkey: links[k].zkey })), notBack, version } : {};
    if (opts.dryRun || report.held) return Object.assign({ record: null, report, library }, both);

    for (const u of updates) if (!u.neu) recordLink(u.k, u.zkey, u, current[u.zkey].data);
    const refusedKey = results => !record.keyInExtra && results.some(r => !r.ok && /citationKey/.test(r.error));
    if (writes.length) {
      let results = await z.write(writes.map(u => u.neu));
      if (refusedKey(results)) {
        // (Zotero won't take the citationKey field: kept in Extra from now on.)
        record.keyInExtra = true;
        for (const u of writes) {
          u.neu = (two ? planUpdate(u.merged, current[u.zkey].data, u.was, schema, true) :
            planUpdate(wanted.get(u.k), current[u.zkey].data, u.how ? null : links[u.k], schema, true))[0] || u.neu;
          delete u.neu.citationKey;
        }
        results = await z.write(writes.map(u => u.neu));
      }
      writes.forEach((u, i) => {
        if (results[i].ok) { recordLink(u.k, u.zkey, u, (results[i].item && results[i].item.data) || u.neu); return; }
        // (Looked at again next time, whichever side it was that changed.)
        if (two && links[u.k]) wait.add(u.k);
        report.failed.push(Object.assign(label(u.k), { error: results[i].error }));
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
        if (results[i].ok && results[i].item) {
          const d = results[i].item.data || c.obj;
          recordLink(c.k, results[i].item.key, two && { settle: compare(wanted.get(c.k), d, null).settle }, d);
        }
        else report.failed.push(Object.assign(label(c.k), { error: results[i].ok ? 'no item came back' : results[i].error }));
      });
    }
    // (What couldn't be sent counts as that, not as added or updated.)
    const notSent = new Set(report.failed.map(f => f.key));
    report.created = report.created.filter(c => !notSent.has(c.key));
    report.updated = report.updated.filter(u => !notSent.has(u.key));
    for (const r of report.removed) delete links[r.key];
    if (two) record.wait = Array.from(wait);
    record.last = Object.assign({}, report, { linked: report.linked.length });
    return Object.assign({ record, report, library }, both);
  }
  // (A title's words for Zotero's search: tags and punctuation dropped, at
  // most ten words, which is plenty to find it.)
  const normTitleWords = t => String(t).replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 10).join(' ');

  return { buildItem, slimSchema, clean, parseNames, isoDate, buildDate, monthNumber, TYPE_MAP,
    itemHash, pyJson, dateParts, sameValue, planUpdate, normTitle, matcher, MAPPING_VERSION,
    encode, buildEntry, compare, print,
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
const ZUI = { st: null, schema: null, library: null, plan: null, busy: false, wired: false, fake: null, open: null, rows: null, stamp: null, gen: 0, err: '', note: '',
  version: 0, wait: null, applying: null, hush: false, doing: false, ownAfter: 0 };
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
// (hand: changes to ask about though it's Automatic; see zotOwn.)
const zotPut = (record, base) => {
  const mine = store.get('zotHand', []);
  if (mine.length) record.hand = Array.from(new Set((record.hand || []).concat(mine))).slice(-300);
  return zotCall('putZotero', record, base).then(r => { if (mine.length) store.set('zotHand', []); return r; });
};
const zotBase = record => Object.keys((record && record.entries) || {});
const ZOT_BUSY_ELSEWHERE = 'Zotero is being synced from another device. Try again in a few minutes.';

// What every sync is given, and what's kept of what it found (below).
const zotOpts = (st, more) => Object.assign({ schema: ZUI.schema, two: !!st.two, decide: store.get('zotDecide', null) || {} }, more);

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
  store.set('zotWas', { connected: true, was: true, user: st.user ? { name: st.user.name } : null, thisLibrary: st.thisLibrary, bibName: st.bibName, two: st.two, auto: st.auto, record: { last: (st.record && st.record.last) || null } });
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
  // (Both ways: being tried, so offered only with ?zotero2, or once it's on.)
  $('#zotTwoRow').hidden = st.thisLibrary === false || !zotBase(st.record).length || !(st.two || /[?&]zotero2\b/.test(location.search));
  $('#zotTwo').checked = !!st.two;
  $('#zotTwo').disabled = off || ZUI.busy || !!st.was;
  $('#zotHowRow').hidden = $('#zotTwoRow').hidden || !st.two;
  $('#zotHow').querySelectorAll('[data-how]').forEach(b => { b.setAttribute('aria-checked', String((b.dataset.how === 'auto') === !!st.auto)); b.disabled = off || ZUI.busy || !!st.was; });
  // (With Dropbox there's no address that opens a file: not offered.)
  $('#zotPdfRow').hidden = !st.pdfs && ($('#zotTwoRow').hidden || dbxKind() === 'dropbox');
  $('#zotPdf').checked = !!st.pdfs;
  $('#zotPdf').disabled = off || ZUI.busy || !!st.was;
  $('#zotHowHint').textContent = st.auto ? 'Edits, new works and deletions are made in your library as they come. Review shows them, to put any back. What\u2019s changed in both places waits for you.' : 'You see each change before it goes into your .bib.';
  const n = st.two ? zotWaitN(st) : 0;
  if (ZUI.st === st && st.connected) zotWaitSet(n);
  const made = zotMadeN();
  $('#zotFromRow').hidden = !n && !made;
  $('#zotFrom').textContent = n ? zotPlural(n, 'change', 'changes') + ' to review' : zotPlural(made, 'change', 'changes') + ' made';
  $('#zotReview').disabled = off || ZUI.busy || !!st.was;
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
  $('#zotReview').addEventListener('click', () => zotReview());
  $('#zotTwo').addEventListener('change', async () => {
    const on = $('#zotTwo').checked;
    $('#zotTwo').disabled = true;
    try {
      await zotCall('setZoteroTwo', on);
      ZUI.st.two = on;
      if (!on) { ZUI.wait = null; store.set('zotDecide', null); }
    } catch (e) { toast('Couldn\u2019t change it: ' + errText(e), 5000); }
    zotRender();
    // (Turned on: Zotero read once, to know what's there already.)
    if (on && ZUI.st.two) zotRun();
  });
  $('#zotPdf').addEventListener('change', async () => {
    const on = $('#zotPdf').checked;
    $('#zotPdf').disabled = true;
    try { await zotCall('setZoteroPdfs', on); ZUI.st.pdfs = on; } catch (e) { toast('Couldn\u2019t change it: ' + errText(e), 5000); zotRender(); return; }
    zotRender();
    zotRun();
  });
  $('#zotHow').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-how]'), st = ZUI.st, on = b && b.dataset.how === 'auto';
    if (!b || !st || !!st.auto === on) return;
    $('#zotHow').querySelectorAll('button').forEach(x => { x.disabled = true; });
    try { await zotCall('setZoteroAuto', on); ZUI.st.auto = on; } catch (e) { toast('Couldn\u2019t change it: ' + errText(e), 5000); }
    zotRender();
    b.focus();
    // (What was waiting, now.)
    if (on && ZUI.st.auto) { if (ZUI.wait) zotByItself(); else if (zotWaitN(ZUI.st)) zotRun(); }
  });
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
      store.set('zotSynced', null); zotWaitSet(0);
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
// Links to PDFs (Settings; docs/zotero-twoway-plan.md): on each work's item
// in Zotero, an attachment that's an address: its first PDF, in Google
// Drive. No file is sent. record.pdfs, in zotero.json: { item's key:
// { k: the link's key, f: the PDF's id } }; x: Zotero refused it. One
// deleted in Zotero isn't made again; another PDF in its place changes the
// link. Turned off, those made here go to Zotero's trash. Returns how many
// were made (or taken out). Kept every ZOT_PDFS, so one cut short goes on
// from there, each time in this device's turn (zotLock).
const ZOT_PDFS = 250;
async function zotPdfLinks(st, z, gen, progress) {
  const had = st.record && st.record.pdfs;
  if (!st.pdfs && !(had && Object.keys(had).length)) return 0;
  const want = () => {
    const pdfs = st.record.pdfs || {}, out = [];
    if (!st.pdfs) { for (const zkey of Object.keys(pdfs)) out.push({ zkey }); return out; }
    for (const [key, l] of Object.entries(st.record.entries)) {
      const e = !l.left && BYKEY.get(key), f = e && readablePdfs(e).find(x => !inDropbox(x.id));
      if (f && (pdfs[l.zkey] || {}).f !== f.id) out.push({ zkey: l.zkey, f });
    }
    return out;
  };
  const all = want().length;
  let done = 0, seen = null;
  if (!all) return 0;
  if (progress) progress(0, all);
  // (A record begun again, after Disconnect: the links there already found.)
  if (st.pdfs && !had) seen = await z.linked();
  for (;;) {
    if (!(await zotLock(st)).ok || gen !== ZUI.gen) return done;
    const base = zotBase(st.record), pdfs = st.record.pdfs = st.record.pdfs || {};
    if (seen) for (const it of seen) {
      const m = /^https:\/\/drive\.google\.com\/file\/d\/([^/]+)\/view$/.exec(it.data.url || '');
      if (m && it.data.parentItem && !pdfs[it.data.parentItem]) pdfs[it.data.parentItem] = { k: it.key, f: decodeURIComponent(m[1]) };
    }
    seen = null;
    const now = want().slice(0, ZOT_PDFS);
    if (!now.length) { await zotPut(st.record, base); return done; }
    const old = now.filter(x => pdfs[x.zkey] && pdfs[x.zkey].k), there = old.length ? await z.byKeys(old.map(x => pdfs[x.zkey].k)) : {}, send = [];
    for (const x of now) {
      const p = pdfs[x.zkey], it = p && p.k && there[p.k], gone = p && p.k && (!it || it.data.deleted);
      if (!st.pdfs) { if (it && !gone && it.data.linkMode === 'linked_url') send.push([x, { key: it.key, version: it.version, deleted: 1 }]); else delete pdfs[x.zkey]; }
      else if (gone) p.f = x.f.id;
      else if (it) send.push([x, { key: it.key, version: it.version, url: FILES.link(x.f) }]);
      else send.push([x, { itemType: 'attachment', linkMode: 'linked_url', parentItem: x.zkey, title: 'PDF in Google Drive', url: FILES.link(x.f), contentType: 'application/pdf', tags: [], relations: {} }]);
    }
    const res = send.length ? await z.write(send.map(s => s[1])) : [];
    let refused = 0;
    send.forEach(([x, o], i) => {
      const r = res[i], p = pdfs[x.zkey];
      if (r.ok) { done++; if (!st.pdfs) delete pdfs[x.zkey]; else pdfs[x.zkey] = { k: (r.item && r.item.key) || o.key, f: x.f.id }; }
      // (Its item in Zotero's trash, say: not tried at every sync. A whole batch refused: later.)
      else if (/^Zotero refused/.test(r.error)) refused++;
      else if (st.pdfs) pdfs[x.zkey] = Object.assign({}, p, { f: x.f.id, x: 1 });
      else delete pdfs[x.zkey];
    });
    await zotPut(st.record, base);
    if (progress) progress(Math.min(done, all), all);
    if (refused) return done;
  }
}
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
    const r = await LLZotero.sync(entries, zotOpts(st, { client: z, record: record || LLZotero.newRecord({ id: who.userID, name: who.username }), dryRun: !record }));
    zotProg('');
    if (!record || r.report.held) {
      const nothing = !r.report.created.length && !r.report.updated.length;
      ZUI.library = r.library; ZUI.version = r.version || 0;
      if (nothing && !record) { await zotSend(entries, z, who, true); zotDone(r.report, entries.length); return; }
      ZUI.plan = { report: r.report, first: !record, entries, z, who, stamp: bib.stamp };
      zotPlanShow();
    } else {
      if (gen !== ZUI.gen) return;
      await zotPut(r.record, zotBase(record));
      st.record = r.record;
      zotSynced(bib.stamp, r.report);
      zotFound(st, r, entries);
      const n = await zotPdfLinks(st, z, gen, (done, all) => zotProg((st.pdfs ? 'Adding links to PDFs: ' : 'Taking the links to PDFs out: ') + zotN(done) + ' of ' + zotN(all), done / all));
      zotProg('');
      if (n) toast(st.pdfs ? zotPlural(n, 'link', 'links') + ' to PDFs added in Zotero' : zotPlural(n, 'link', 'links') + ' moved to Zotero\u2019s trash', 5000);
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
  await zotByItself();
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
    const r = await LLZotero.sync(entries, zotOpts(st, { client: z, library: ZUI.library, version: ZUI.version, force: true,
      record: record || LLZotero.newRecord({ id: who.userID, name: who.username }) }));
    if (gen !== ZUI.gen) return;
    await zotPut(r.record, base);
    st.record = r.record;
    const stamp = p.stamp || ZUI.stamp;
    zotSynced(stamp, r.report);
    zotFound(st, r, entries);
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
// Both ways, Zotero is asked its version too, when Linden opens or comes
// back in front, and as Zotero says so (zotListen): looked: when it last was.
// tried: when it last looked at all, connected or not; mode: 'two' (both
// ways), 'one', or 'off' (not connected), as found then.
const ZOT_AUTO = { again: false, keyWarned: false, timer: 0, held: null, looked: 0, tried: 0, mode: '' };
const ZOT_LOOK = 15 * 1000, ZOT_EVERY = 60 * 1000;
function zotAutoSoon(ms) {
  clearTimeout(ZOT_AUTO.timer);
  ZOT_AUTO.timer = setTimeout(() => zotAuto().then(zotByItself), ms == null ? 3000 : ms);
}
// Zotero's own live feed (its Streaming API): says at once when the library
// has changed, by anyone, so an edit made there is found in a second or
// two. Only while both ways is on; when it's not to be had, Zotero is asked
// each minute instead (ZOT_EVERY). It's only told the key and listened to.
const ZOT_FEED = { ws: null, key: '', live: false, bad: '', tries: 0, timer: 0 };
function zotListen() {
  const st = ZUI.st, key = st && st.connected && st.two && !st.was && st.thisLibrary !== false ? st.key : '';
  const Socket = ZUI.fake ? ZUI.fake.Socket : window.WebSocket;
  if (ZOT_FEED.ws && ZOT_FEED.key === key) return;
  clearTimeout(ZOT_FEED.timer);
  if (ZOT_FEED.ws) { const old = ZOT_FEED.ws; ZOT_FEED.ws = null; ZOT_FEED.live = false; try { old.close(); } catch (e) { /* closed */ } }
  if (!key || key === ZOT_FEED.bad || !Socket || isOffline()) return;
  let ws;
  try { ws = new Socket('wss://stream.zotero.org'); } catch (e) { return; }
  ZOT_FEED.ws = ws; ZOT_FEED.key = key;
  ws.onmessage = ev => {
    let m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (ws !== ZOT_FEED.ws || !m) return;
    if (m.event === 'connected') ws.send(JSON.stringify({ action: 'createSubscriptions', subscriptions: [{ apiKey: key, topics: ['/users/' + (st.user && st.user.id)] }] }));
    else if (m.event === 'subscriptionsCreated') {
      if ((m.errors || []).length) { ZOT_FEED.bad = key; ws.close(); return; }
      ZOT_FEED.live = true; ZOT_FEED.tries = 0;
    } else if (m.event === 'topicUpdated') {
      // (What Linden sent itself comes back so too: its version is known.)
      const rec = ZUI.st && ZUI.st.record;
      if (rec && m.version && m.version <= rec.version) return;
      ZOT_AUTO.looked = 0;
      zotAutoSoon(1500);
    }
  };
  ws.onclose = ev => {
    if (ws !== ZOT_FEED.ws) return;
    ZOT_FEED.ws = null; ZOT_FEED.live = false;
    if (ev && ev.code === 4403) ZOT_FEED.bad = key;
    ZOT_FEED.timer = setTimeout(zotListen, Math.min(300, 10 * 2 ** ZOT_FEED.tries++) * 1000);
  };
}
// (Whether Zotero has changed since the last sync, or something found
// then isn't known here, as after opening the page again.)
async function zotNewThere() {
  if (Date.now() - ZOT_AUTO.looked < ZOT_LOOK) return false;
  ZOT_AUTO.looked = Date.now();
  if (!ZUI.st || !ZUI.st.connected || !ZUI.st.two || !ZUI.st.record) ZUI.st = await zotCall('getZotero');
  const st = ZUI.st, rec = st.record;
  zotListen();
  if (!st.connected || !st.two || !rec) return false;
  if (!rec.version || store.get('zotDecide', null) || (zotWaitN(st) && !ZUI.wait)) return true;
  const z = zotClient(st.key);
  await z.checkKey();
  return (await z.version()) > rec.version;
}
// now: whatever the stamps say (what was decided is to be sent).
async function zotAuto(now) {
  if (!(window.LIBLANDE_PAGES || ZUI.fake) || isOffline()) return;
  if (ZUI.busy) { ZOT_AUTO.again = true; return; }
  let chk;
  ZOT_AUTO.tried = Date.now();
  try { chk = await zotCall('zoteroCheck'); } catch (e) { return; }
  ZOT_AUTO.mode = !chk || !chk.connected || !chk.thisLibrary ? 'off' : chk.two ? 'two' : 'one';
  if (!chk || !chk.connected || !chk.thisLibrary || !chk.two) zotWaitSet(0);
  if (!chk || !chk.connected || !chk.thisLibrary) return;
  if (chk.bibStamp && now !== true) {
    if (ZOT_AUTO.held === chk.bibStamp) return;
    if (store.get('zotSynced', null) === chk.bibStamp) {
      try { if (!chk.two || !(await zotNewThere())) return; } catch (e) { return; }
      if (ZUI.busy) { ZOT_AUTO.again = true; return; }
    }
  }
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
    const r = await LLZotero.sync(bib.entries, zotOpts(st, { client: z, record: st.record, limit: 100 }));
    if (r.report.held) {
      const n = r.report.created.length + r.report.updated.length;
      ZUI.library = r.library; ZUI.version = r.version || 0;
      ZUI.plan = { report: r.report, first: false, entries: bib.entries, z, who, stamp: bib.stamp };
      ZOT_AUTO.held = bib.stamp;
      toast(zotN(n) + ' changes for Zotero are waiting', 15000, [{ label: 'Review', run: () => zotOpen('plan') }]);
      return;
    }
    if (gen !== ZUI.gen) return;
    await zotPut(r.record, base);
    st.record = r.record;
    zotSynced(bib.stamp, r.report);
    zotFound(st, r, bib.entries, true);
    // (Tried again at each change; said again only when what failed differs.)
    const f = r.report.failed.length, failed = r.report.failed.map(x => x.key).sort().join(' ');
    if (f && failed !== store.get('zotFailSeen', '')) toast(zotPlural(f, 'work', 'works') + ' couldn\u2019t be sent to Zotero', 10000, [{ label: 'Report', run: () => zotOpen('report') }]);
    store.set('zotFailSeen', failed);
    await zotPdfLinks(st, z, gen);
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
    zotListen();
    if (zotShown()) { zotRender(); if (ZUI.plan && $('#zotPlan').hidden) zotPlanShow(); }
    if (ZOT_AUTO.again) { ZOT_AUTO.again = false; zotAutoSoon(1000); }
  }
}
// (Not in the tests run in Node, which have no window.)
const zotShown = () => !$('#setup').hidden && !$('#zotSec').hidden && ZUI.wired;
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { zotAutoSoon(5000); if (zotShown()) zotRender(); });
  window.addEventListener('offline', () => { if (zotShown()) zotRender(); });
  // (Back in front, perhaps from Zotero. On a Mac a window behind another
  // isn't hidden, so its focus too, and while it's shown: each minute, or
  // every ten with the live feed on, in case it missed something.)
  // (Each look costs a few requests: so each ten minutes, and never on a
  // timer with Zotero not connected.)
  const look = (ms, timed) => {
    if (document.hidden || !ENTRIES.length || (timed && ZOT_AUTO.mode === 'off')) return;
    const both = ZOT_AUTO.mode === 'two' || !ZOT_AUTO.mode, last = both && !timed ? ZOT_AUTO.looked : Math.max(ZOT_AUTO.looked, ZOT_AUTO.tried);
    if (Date.now() - last > (ZOT_AUTO.mode === 'off' || (timed && !both) ? 10 * ZOT_EVERY : ms)) zotAutoSoon(1500);
  };
  const back = () => { zotByItself(); zotSay(); if (ZUI.st) zotListen(); look(ZOT_LOOK); };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('focus', back);
  setInterval(() => { zotByItself(); zotSay(); look(ZOT_FEED.live ? 10 * ZOT_EVERY : ZOT_EVERY, true); }, 20000);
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

/* ------------------------------------------------------------ Zotero, both ways: the review */
// What a sync found changed in Zotero (docs/zotero-twoway-plan.md; the
// mock-up is _test/mock-zotero-twoway.html), shown before any of it goes
// into the .bib. Each changed field: the .bib's value and Zotero's, the one
// chosen going to both. New works go to the Inbox or stay in Zotero; one
// deleted there is kept or goes to the Trash. Apply writes the .bib in one
// save (with its backup), then syncs with what was decided (zotDecide,
// kept on this device until a sync has taken it). Undo puts the .bib and
// zotero.json back as they were, so the changes wait again.
// ZUI.wait: { incoming, news, gone, raw: the .bib's entries by key }.
const zotWaitN = st => { const l = (st.record && st.record.last) || {}; return (l.incoming || 0) + (l.news || 0) + (l.gone || 0); };
function zotFound(st, r, entries, say) {
  zotListen();
  if (!st.two) return;
  store.set('zotDecide', null);
  ZOT_AUTO.looked = Date.now();
  const n = r.incoming.length + r.news.length + r.gone.length;
  ZUI.wait = n ? { incoming: r.incoming, news: r.news, gone: r.gone, raw: new Map(entries.map(e => [e[1], e])) } : null;
  zotWaitSet(n);
  const seen = r.incoming.map(x => x.zkey + x.changes.concat(x.conflicts).map(c => c.z).join('')).concat(r.news.map(x => x.zkey), r.gone.map(x => '-' + x.zkey)).sort().join(' ');
  // (Said once for the same changes, on this device, and only where it can
  // be seen: not from Sync now, in Settings, nor while the window's hidden.)
  ZUI.unsaid = n && seen !== store.get('zotWaitSeen', '') ? { n, seen } : null;
  if (!n) store.set('zotWaitSeen', '');
  if (ZUI.hush) { store.set('zotWaitSeen', seen); ZUI.unsaid = null; }
  if (say) zotSay();
}
function zotSay() {
  const u = ZUI.unsaid;
  if (!u || document.hidden || sheet || !$('#setup').hidden || ZUI.doing || zotOwn()) return;
  ZUI.unsaid = null;
  store.set('zotWaitSeen', u.seen);
  zotTell(u.n);
}
const zotTell = n => toast(zotPlural(n, 'change', 'changes') + ' from Zotero', 0, [{ label: 'Review', run: () => zotReview() }]);
// Check for changes (the toolbar's, start.js), with both ways on: a sync
// now. Null when it's off; else { n } how many changes wait (said each time
// it's asked, seen before or not), { held } (its own message is up) or
// { failed }.
async function zotLook() {
  if (!(window.LIBLANDE_PAGES || ZUI.fake) || isOffline()) return null;
  try {
    const chk = await zotCall('zoteroCheck');
    if (!chk || !chk.connected || !chk.two || !chk.thisLibrary) return null;
  } catch (e) { return { failed: true }; }
  toast('Checking Zotero for changes\u2026', 0);
  for (let i = 0; i < 150 && ZUI.busy; i++) await new Promise(r => setTimeout(r, 200));
  if (ZUI.busy) return { failed: true };
  const from = Date.now();
  ZUI.hush = true;
  try { await zotAuto(true); } finally { ZUI.hush = false; }
  const st = ZUI.st, last = st && st.record && st.record.last;
  if (ZUI.plan && ZUI.plan.report.held) return { held: true };
  if (await zotByItself() && ZUI.said) return { held: true };
  return last && Date.parse(last.when) >= from ? { n: zotWaitN(st) } : { failed: true };
}
// How many wait, kept on this device for the sidebar's From Zotero (in
// Tools), which stays until they're reviewed.
// (And in memory: a device's storage can be full.)
// What Automatic has made and nobody's looked at yet: said there too.
const zotUnseen = () => { const m = zotMade(); return m.works.concat(m.added, m.trashed).filter(x => !x.seen).length; };
const zotWaiting = () => (ZUI.waits != null ? ZUI.waits : store.get('zotWait', 0));
function zotWaitSet(n) {
  if (n === zotWaiting()) return;
  ZUI.waits = n;
  store.set('zotWait', n);
  renderGroups();
}
const ZOT_NAMES = { publicationTitle: 'Journal', abstractNote: 'Abstract', creators: 'People', itemType: 'Type', origdate: 'Original year', proceedingsTitle: 'Proceedings',
  conferenceName: 'Conference', numPages: 'Number of pages', url: 'URL', accessDate: 'Accessed', journalAbbreviation: 'Journal, short', reportNumber: 'Number', seriesNumber: 'Number' };
const zotName = f => ZOT_NAMES[f] || (/^[A-Z]+$/.test(f) ? f : zotField(f).replace(/^./, c => c.toUpperCase()));
// Two values with the words that differ marked; long ones cut to those
// words and what's round them.
function zotDiff(a, b) {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/);
  let i = 0, j = 0;
  while (i < A.length && i < B.length && A[i] === B[i]) i++;
  while (j < A.length - i && j < B.length - i && A[A.length - 1 - j] === B[B.length - 1 - j]) j++;
  const pre = A.slice(0, i).join(''), post = A.slice(A.length - j).join('');
  const cut = (t, end) => (t.length <= 90 ? t : end ? '\u2026' + t.slice(-60).replace(/^\S*\s/, '') : t.slice(0, 60).replace(/\s\S*$/, '') + '\u2026');
  const mid = t => (t.length <= 600 ? t : t.slice(0, 600).replace(/\s\S*$/, '') + '\u2026');
  const one = X => { const m = X.slice(i, X.length - j).join(''); return !X.join('') ? '<i class="zr-none">empty</i>' : esc(cut(pre, true)) + (m ? '<mark>' + esc(mid(m)) + '</mark>' : '') + esc(cut(post, false)); };
  return [one(A), one(B)];
}
const zotKind = v => String(v || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, c => c.toUpperCase());
async function zotReview() {
  if (sheet) { toast('Save or cancel ' + (sheet.mode === 'edit' ? 'Edit' : 'what\u2019s open') + ' first.', 4000); return; }
  if (isOffline()) { toast('Reviewing Zotero\u2019s changes needs a connection.', 4000); return; }
  const done = async () => { for (let i = 0; i < 480 && ZUI.doing; i++) await new Promise(r => setTimeout(r, 250)); };
  // (Automatic still making them: once they're made. The sync after that
  // isn't waited for: what it finds left to review is put in as it comes.)
  if (ZUI.doing && (ZUI.wait || !zotMadeN())) {
    toast('Making Zotero\u2019s changes\u2026', 0, null, true);
    await done();
    if (sheet) return;
  }
  const made = zotMade(), has = made.works.length + made.added.length + made.trashed.length, early = ZUI.doing;
  if (!early && !ZUI.wait && (!has || zotWaiting())) {
    // (Found before the page was opened again: looked for once more.)
    toast('Reading what changed in Zotero\u2026', 0, null, true);
    await zotAuto(true);
    if (!ZUI.wait && !has) { toast(ZUI.busy || ZUI.err ? 'Couldn\u2019t read Zotero. Try again in a moment.' : 'Nothing to review', 3000); if (zotShown()) zotRender(); return; }
    if (sheet) return;
  }
  $('#toast').classList.remove('show');
  if (!$('#setup').hidden && !$('#setHead').hidden) $('#setClose').click();
  const w = ZUI.wait || { incoming: [], news: [], gone: [], raw: new Map() }, waits = w.incoming.length + w.news.length + w.gone.length;
  if (has) { made.works.concat(made.added, made.trashed).forEach(x => { x.seen = true; }); store.set('zotMade', made); renderGroups(); }
  const cols = '<div class="zr-cols" aria-hidden="true"><span></span><span>In the .bib</span><span>In Zotero</span></div>';
  const head = (x, why) => '<div class="zr-t">' + esc(x.title || x.key || 'Untitled') + '</div><div class="zr-m">' + esc(x.who || x.key || '') + (why ? ' \u00b7 <span class="zr-why">' + esc(why) + '</span>' : '') + '</div>';
  const field = (i, c, both, attr) => {
    const say = c.field === 'itemType' ? [esc(zotKind(c.bib)), esc(zotKind(c.zotero))] : zotDiff(c.bib, c.zotero), name = zotName(c.field);
    const v = (side, label, html, on) => '<button type="button" class="zr-v" role="radio" aria-checked="' + on + '" data-zr="' + side + '"><span class="zr-lab">' + label + '</span><span>' + html + '</span></button>';
    return '<div class="zr-f" role="radiogroup" aria-label="' + esc(name) + '" ' + (attr || 'data-zr-edit') + '="' + i + '" data-field="' + esc(c.field) + '"><span class="zr-n">' + esc(name) + (both ? '<span class="zr-both">Changed in both</span>' : '') + '</span>' +
      v('bib', attr ? 'Before' : '.bib', say[0], both) + v('zotero', 'Zotero', say[1], !both) + '</div>';
  };
  const pick = (attr, i, x, opts, on, why) => '<div class="zr-w zr-line"><div>' + head(x, why) + '</div><div class="seg zr-seg" role="radiogroup" aria-label="' + esc(x.title || x.key || 'Untitled') + '" ' + attr + '="' + i + '">' +
    opts.map(([v, t]) => '<button type="button" role="radio" aria-checked="' + (v === on) + '" data-zr="' + v + '">' + t + '</button>').join('') + '</div></div>';
  showSheet(sheetHead('Changes from Zotero', 'Apply') + '<div class="zr">' +
    (w.incoming.length ? '<div class="zot-lh">Edited in Zotero</div>' + cols +
      w.incoming.map((x, i) => '<div class="zr-w">' + head(x) + x.conflicts.map(c => field(i, c, true)).join('') + x.changes.map(c => field(i, c, false)).join('') + '</div>').join('') : '') +
    (w.news.length ? '<div class="zot-lh">New in Zotero</div>' + w.news.map((x, i) => pick('data-zr-new', i, x, [['inbox', 'To the Inbox'], ['no', 'Leave in Zotero']], x.already || ibHas(zotCand(x)) ? 'no' : 'inbox', x.already ? 'Already in the library' : ibHas(zotCand(x)) ? 'Already in the Inbox' : '')).join('') : '') +
    (w.gone.length ? '<div class="zot-lh">Deleted in Zotero</div>' + w.gone.map((x, i) => pick('data-zr-gone', i, x, [['keep', 'Keep'], ['trash', 'Move to Trash']], 'keep')).join('') : '') +
    // (What Automatic made: as it is now, to switch back.)
    (has ? '<div class="zr-made">' + (waits ? '<h3>Already made</h3>' : '') + '<p class="hint">These are in your library. Switch back any you don\u2019t want, then Apply.</p>' : '') +
    (made.works.length ? '<div class="zot-lh">Edited</div>' + cols.replace('In the .bib', 'Before').replace('In Zotero', 'From Zotero') + made.works.map((x, i) => '<div class="zr-w">' + head(x) + x.changes.map(c => field(i, c, false, 'data-zr-back')).join('') + '</div>').join('') : '') +
    (made.added.length ? '<div class="zot-lh">Added to your library</div>' + made.added.map((x, i) => pick('data-zr-added', i, x, [['keep', 'Keep'], ['trash', 'Move to Trash']], 'keep')).join('') : '') +
    (made.trashed.length ? '<div class="zot-lh">Moved to the Trash</div>' + made.trashed.map((x, i) => pick('data-zr-trashed', i, x, [['keep', 'In the Trash'], ['back', 'Restore']], 'keep')).join('') : '') +
    (has ? '</div>' : '') + '</div>', 'Apply');
  $('#sheet').classList.add('head-mode');
  const mine = sheet = { mode: 'zotrev', wait: w, waits, made };
  if (early) {
    const html = $('#sheetBody').innerHTML;
    await done();
    // (Unless something's been switched, or Apply pressed: the rest stays under From Zotero.)
    if (sheet === mine && ZUI.wait && !mine.applying && $('#sheetBody').innerHTML === html) { closeSheet(); zotReview(); }
  }
}
if (typeof document !== 'undefined' && $('#sheetBody')) $('#sheetBody').addEventListener('click', ev => {
  const b = ev.target.closest('[data-zr]');
  if (b) b.closest('[role="radiogroup"]').querySelectorAll('[data-zr]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
});
// A work of Zotero's as the Inbox takes one.
function zotCand(x) {
  if (x.cand) return x.cand;
  const e = LLZotero.buildEntry(x.data, null, null, ZUI.schema, x.parsed), f = {}, plain = n => LLZotero.clean(e.set[n] || '');
  Object.keys(e.set).forEach(n => { if (e.set[n]) f[n] = plain(n); });
  const cr = x.data.creators || [], who = cr.some(c => c.creatorType === 'author') ? cr.filter(c => c.creatorType === 'author') : cr;
  return (x.cand = { title: x.title || 'Untitled', people: who.map(c => (c.lastName ? c.lastName + (c.firstName ? ', ' + c.firstName : '') : c.name || '')).filter(Boolean), year: (/\d{4}/.exec(f.year || '') || [''])[0],
    venue: f.journal || f.booktitle || f.publisher || f.howpublished || f.organization || '', doi: x.data.DOI || '', type: e.type, abs: String(x.data.abstractNote || ''), url: x.data.url || '', fields: f,
    bib: { type: e.type, fields: Object.fromEntries(Object.entries(e.set).filter(([n, v]) => v && n !== 'abstract')) } });
}
async function zotApply() {
  const s = sheet, w = s.wait, body = $('#sheetBody');
  if (isOffline()) { sheetMsg('Applying these needs a connection.', true); return; }
  const chosen = el => el.querySelector('[data-zr][aria-checked="true"]').dataset.zr;
  const decide = { works: {}, news: {}, gone: {} }, inbox = [], trash = [];
  body.querySelectorAll('[data-zr-edit]').forEach(el => {
    const x = w.incoming[+el.dataset.zrEdit], c = x.changes.concat(x.conflicts).find(y => y.field === el.dataset.field);
    (decide.works[x.key] = decide.works[x.key] || {})[c.field] = { keep: chosen(el), z: c.z };
  });
  body.querySelectorAll('[data-zr-new]').forEach(el => { const x = w.news[+el.dataset.zrNew]; decide.news[x.zkey] = true; if (chosen(el) === 'inbox') inbox.push(x); });
  body.querySelectorAll('[data-zr-gone]').forEach(el => { const x = w.gone[+el.dataset.zrGone]; if (chosen(el) === 'trash') trash.push(x.key); else decide.gone[x.key] = 'keep'; });
  const back = { works: [], added: [], trashed: [] };
  s.made.works.forEach((x, i) => {
    const fields = Array.from(body.querySelectorAll('[data-zr-back="' + i + '"]')).filter(el => chosen(el) === 'bib').map(el => el.dataset.field);
    if (fields.length) back.works.push([x, fields]);
  });
  body.querySelectorAll('[data-zr-added]').forEach(el => { if (chosen(el) === 'trash') back.added.push(s.made.added[+el.dataset.zrAdded]); });
  body.querySelectorAll('[data-zr-trashed]').forEach(el => { if (chosen(el) === 'back') back.trashed.push(s.made.trashed[+el.dataset.zrTrashed]); });
  const any = back.works.length + back.added.length + back.trashed.length;
  if (!any && !s.waits) { closeSheet(); return; }
  s.applying = true;
  sheetBusy(true);
  // (Not while Automatic's own sync is still at work.)
  if (ZUI.doing) {
    sheetMsg('Finishing the sync with Zotero\u2026');
    await ZUI.applying;
    if (sheet !== s) return;
    sheetMsg('');
  }
  let put = null;
  if (any) {
    try { put = await zotPutBack(back); } catch (err) { if (sheet === s) { sheetBusy(false); sheetMsg(errText(err), true); } return; }
    if (!s.waits) {
      if (sheet === s) { sheetBusy(false); closeSheet(); }
      store.set('zotDecide', put.decide);
      const missed = put.missed ? zotPlural(put.missed, 'work', 'works') + ' changed since, left as ' + (put.missed === 1 ? 'it is' : 'they are') : '';
      if (put.bits.length || missed) toast('From Zotero: ' + put.bits.concat(missed || []).join(', '), 8000);
      ZUI.applying = zotAgain();
      return;
    }
  }
  await zotDo(w, decide, inbox, trash, {
    bits: put && put.bits, decide: put && put.decide,
    done: () => { if (sheet === s) { sheetBusy(false); closeSheet(); } },
    failed: err => { if (sheet === s) { sheetBusy(false); sheetMsg(errText(err), true); } else toast('Couldn\u2019t save Zotero\u2019s changes: ' + errText(err), 8000); },
  });
}
// Automatic (Settings): what a sync found, made in the library without
// asking: edits in the .bib, new works added to it, works deleted in Zotero
// to the Trash. Left to review: a work changed in both places, a change that
// came back again once made (hand, kept in zotero.json for every device),
// and more than ZOT_OWN at once, as after a tidy-up there gone wrong. Kept
// (zotMade, on this device, a week) to look over in Review and put back.
const ZOT_OWN = 25, ZOT_KEPT = 7 * 86400000, ZOT_MADE_MAX = 60;
const zotMarks = x => x.changes.map(c => x.zkey + ' ' + c.field + ' ' + c.z);
function zotOwn() {
  const st = ZUI.st, w = ZUI.wait;
  if (!w || !st || !st.two || !st.auto || Date.now() < (ZUI.ownAfter || 0)) return null;
  const hand = new Set(((st.record && st.record.hand) || []).concat(store.get('zotHand', [])));
  const works = w.incoming.filter(x => !x.conflicts.length && !zotMarks(x).some(m => hand.has(m)));
  const news = w.news.filter(x => !hand.has(x.zkey)), gone = w.gone.filter(x => !hand.has('-' + x.zkey) && BYKEY.has(x.key));
  const n = works.length + news.length + gone.length;
  return n && n <= ZOT_OWN ? { works, news, gone, n } : null;
}
// True once it's done something. Not while a sheet's open, the details are
// being typed in, or nobody's looking (so it's seen): then a little later.
async function zotByItself() {
  const own = !ZUI.busy && !ZUI.doing && zotOwn(), a = document.activeElement;
  if (!own || isOffline() || document.hidden || sheet || (a && a.closest('#detail') && a.matches('input, textarea, select, [contenteditable="true"]'))) return false;
  ZUI.doing = true; ZUI.said = true;
  try {
    const w = ZUI.wait, decide = { works: {}, news: {}, gone: {} };
    own.works.forEach(x => { const d = decide.works[x.key] = {}; x.changes.forEach(c => { d[c.field] = { keep: 'zotero', z: c.z }; }); });
    own.news.forEach(x => { decide.news[x.zkey] = true; });
    const add = own.news.filter(x => !x.already), marks = own.works.flatMap(zotMarks);
    const ok = await zotDo(Object.assign({}, w, { incoming: own.works }), decide, [], own.gone.map(x => x.key), {
      auto: true, add, gone: own.gone, had: own.news.length - add.length, left: w.incoming.length + w.news.length + w.gone.length - own.n,
      done: () => {},
      // (Said once, then left to review for a while.)
      failed: err => { ZUI.ownAfter = Date.now() + 10 * 60 * 1000; toast('Couldn\u2019t save Zotero\u2019s changes: ' + errText(err), 8000); },
    });
    if (!ok) return true;
    await ZUI.applying;
    // (Made, and still there: asked about, not made again and again.)
    const w2 = ZUI.wait || { incoming: [], gone: [] };
    const again = w2.incoming.flatMap(zotMarks).filter(m => marks.includes(m)).concat(w2.gone.filter(x => own.gone.some(y => y.zkey === x.zkey)).map(x => '-' + x.zkey));
    if (again.length) store.set('zotHand', Array.from(new Set(store.get('zotHand', []).concat(again))));
    return true;
  } finally { ZUI.doing = false; }
}
// What Automatic made, for a week (seen: looked at in Review): { works: [{ key, title, who, zkey,
// changes, raw: the entry before, set, put, wasType, type, data, parsed }],
// added: [{ key, zkey, title, who }], trashed: [{ id, key, zkey, title, who }] }.
function zotMade() {
  const m = store.get('zotMade', null) || {}, now = x => Date.now() - x.at < ZOT_KEPT;
  return { works: (m.works || []).filter(now), added: (m.added || []).filter(x => now(x) && BYKEY.has(x.key)), trashed: (m.trashed || []).filter(x => now(x) && !BYKEY.has(x.key)) };
}
const zotMadeN = () => { const m = zotMade(); return m.works.length + m.added.length + m.trashed.length; };
// One of works without some of its changes (null: none left). put: what the
// .bib now has where that's been written again.
function zotRest(x, drop, wrote) {
  const rest = x.changes.filter(c => !drop.includes(c.field)), put = {};
  if (!rest.length) return null;
  const e = LLZotero.buildEntry(x.data, x.raw, rest.map(c => c.field), ZUI.schema, x.parsed);
  Object.keys(e.set).forEach(n => { put[n] = wrote && n in wrote ? wrote[n] : n in x.put ? x.put[n] : e.set[n]; });
  return Object.assign({}, x, { changes: rest, set: e.set, put, type: e.type !== x.raw[0] ? e.type : null });
}
// Said of what Automatic has made and nobody's looked at yet, not only the
// last of it (a message soon after another takes its place), but not again
// once its message has been closed (told): one or two by
// name, with the fields edited; more, counted.
function zotNews() {
  const m = zotMade(), un = list => list.filter(x => !x.seen && !x.told), edits = new Map(), added = un(m.added), gone = un(m.trashed);
  un(m.works).forEach(x => { const e = edits.get(x.key) || { title: (BYKEY.get(x.key) || { f: {} }).f.title || x.title, f: new Set() }; x.changes.forEach(c => e.f.add(zotName(c.field).toLowerCase())); edits.set(x.key, e); });
  const name = x => '\u201c' + shortTitle(x.title || x.key || 'Untitled') + '\u201d';
  if (edits.size + added.length + gone.length <= 2) return [...edits.values()].map(e => name(e) + ' edited (' + (e.f.size > 3 ? e.f.size + ' fields' : [...e.f].join(', ')) + ')')
    .concat(added.map(x => name(x) + ' added'), gone.map(x => name(x) + ' to the Trash')).join('; ');
  return [edits.size ? zotPlural(edits.size, 'work', 'works') + ' edited' : '', added.length ? zotN(added.length) + ' added' : '', gone.length ? zotN(gone.length) + ' to the Trash' : ''].filter(Boolean).join(', ');
}
function zotMadePut(m) {
  // (Newest first; a field edited again there: the later edit's.)
  const seen = new Set();
  m.works = m.works.map(x => {
    const again = x.changes.map(c => c.field).filter(f => seen.has(x.key + ' ' + f));
    x.changes.forEach(c => seen.add(x.key + ' ' + c.field));
    return again.length ? zotRest(x, again) : x;
  }).filter(Boolean);
  ['works', 'added', 'trashed'].forEach(k => { m[k] = m[k].slice(0, ZOT_MADE_MAX); });
  store.set('zotMade', m.works.length + m.added.length + m.trashed.length ? m : null);
  renderGroups();
  if (zotShown()) zotRender();
}
// Put back, as switched in Review: fields as the .bib had them (which the
// sync that follows sends to Zotero), a new work to the Trash, a deleted one
// out of it. Returns what's to be told the sync, and what to say.
async function zotPutBack(back) {
  const m = zotMade(), decide = {}, bits = [], items = [];
  let missed = 0;
  if (!ZUI.schema && back.works.length) ZUI.schema = await zotClient('').schema();
  for (const [x, fields] of back.works) {
    const keep = x.changes.map(c => c.field).filter(f => !fields.includes(f));
    const e = keep.length ? LLZotero.buildEntry(x.data, x.raw, keep, ZUI.schema, x.parsed) : { type: x.raw[0], set: {} }, set = {}, was = {};
    for (const n of new Set(Object.keys(x.put).concat(Object.keys(e.set)))) {
      const now = n in x.put ? x.put[n] || null : x.raw[2][n] || null, then = n in e.set ? e.set[n] || null : x.raw[2][n] || null;
      if (n in e.set && n in x.put && e.set[n] === x.set[n]) continue;
      if (now !== then) { set[n] = then; was[n] = now; }
    }
    const type = x.type || x.raw[0], retype = e.type !== type ? { type: e.type, wasType: type } : {};
    if (!Object.keys(set).length && !retype.type) continue;
    // (Edited there twice, and both put back: one change to the entry.)
    const it = items.find(y => y.key === x.key);
    if (it) Object.assign(it, retype, { set: Object.assign(it.set, set), was: Object.assign(was, it.was) });
    else items.push(Object.assign({ key: x.key, set, was }, retype));
  }
  if (items.length) {
    const res = await inTurn(() => zotWrite(items)), n = items.length - res.skipped.length;
    missed = res.skipped.length;
    if (n) bits.push(zotPlural(n, 'work', 'works') + ' put back');
    m.works = m.works.map(x => {
      const b = back.works.find(([y]) => y.key === x.key && y.at === x.at), it = items.find(y => y.key === x.key);
      return !b || res.skipped.some(y => y.key === x.key) ? x : zotRest(x, b[1], it && it.put);
    }).filter(Boolean);
  }
  if (back.added.length) {
    const moved = await trMove(back.added.map(x => x.key));
    m.added = m.added.filter(x => !moved.some(y => y.key === x.key));
    if (moved.length) bits.push(zotN(moved.length) + ' to the Trash');
  }
  let restored = 0;
  if (back.trashed.length) await trLoad(true);
  for (const x of back.trashed) {
    // (Deleted from the Trash meanwhile: nothing to bring back.)
    if (!TRASH.items[x.id]) { missed++; m.trashed = m.trashed.filter(y => y.id !== x.id); continue; }
    await trRestore(x.id, true);
    if (TRASH.items[x.id]) continue;
    restored++;
    m.trashed = m.trashed.filter(y => y !== x && y.id !== x.id);
    (decide.left = decide.left || {})[x.key] = x.zkey;
  }
  if (restored) bits.push(zotN(restored) + ' restored');
  zotMadePut(m);
  return { decide, bits, missed };
}
// What was decided, done: the .bib written in one save, works to the Inbox
// and the Trash, then a sync. ui: done(), failed(err), bits and decide (what
// Review put back, to say and to tell the sync); or auto, with add (new works
// for the library), gone, had (new ones it has already) and left (how many
// still wait).
async function zotDo(w, decide, inbox, trash, ui) {
  const items = [], old = [], edits = [], adds = [], made = zotMade();
  const about = x => ({ key: x.key, zkey: x.zkey, title: x.title, who: x.who, at: Date.now() });
  for (const x of w.incoming) {
    const take = Object.keys(decide.works[x.key]).filter(p => decide.works[x.key][p].keep === 'zotero');
    if (!take.length) continue;
    const raw = w.raw.get(x.key), e = LLZotero.buildEntry(x.data, raw, take, ZUI.schema, x.parsed), was = {};
    Object.keys(e.set).forEach(n => { was[n] = raw[2][n] || null; });
    const type = e.type !== raw[0] ? e.type : null;
    if (!type && !Object.keys(e.set).length) continue;
    items.push(Object.assign({ key: x.key, set: e.set, was, wasType: raw[0] }, type ? { type } : {}));
  }
  const before = ZUI.st && ZUI.st.record ? JSON.stringify(ZUI.st.record) : null;
  let skipped = [], added = [];
  try {
    if (items.length || (ui.add && ui.add.length)) {
      const res = await inTurn(() => {
        // (New ones' cite keys made in their turn, none twice.)
        const keys = new Set();
        for (const x of ui.add || []) {
          const e = LLZotero.buildEntry(x.data, null, null, ZUI.schema, x.parsed), fields = {};
          Object.keys(e.set).forEach(n => { if (e.set[n]) fields[n] = e.set[n]; });
          if (!fields.title) fields.title = x.title || 'Untitled';
          const base = makeCiteKey(fields);
          let key = base;
          for (let i = 1; keys.has(key) || BYKEY.has(key); i++) key = base + String.fromCharCode(97 + i);
          keys.add(key);
          adds.push({ type: e.type, key, fields, x });
        }
        return zotWrite(items, adds);
      });
      added = adds.filter(a => res.hashes[a.key]);
      skipped = res.skipped.map(x => x.key);
      items.filter(x => !skipped.includes(x.key)).forEach(x => edits.push(x));
      // (What it put, as the .bib has it now: a bare & became \&.)
      edits.forEach(x => old.push(Object.assign({ key: x.key, set: x.was, was: x.put, wasType: x.type || x.wasType }, x.type ? { type: x.wasType } : {})));
    }
  } catch (err) {
    ui.failed(err);
    return false;
  }
  added.forEach(a => {
    (decide.link = decide.link || {})[a.key] = a.x.zkey;
    // (In the Inbox too: out of it, unless its PDF is there.)
    const y = ibHas(zotCand(a.x));
    if (y && !(y.pdf && y.pdf.id)) ibAdded(y.id);
  });
  // (Changed in the .bib meanwhile: that work waits, as it was.)
  skipped.forEach(k => { delete decide.works[k]; });
  ui.done();
  inbox.forEach(x => { if (!ibHas(zotCand(x))) ibPut(ibItem(zotCand(x), { src: 'Zotero' })); });
  const moved = trash.length ? await trMove(trash) : [];
  if (ui.decide) Object.assign(decide, ui.decide);
  store.set('zotDecide', decide);
  ZUI.wait = null;
  const bits = [edits.length ? zotPlural(edits.length, 'work', 'works') + ' updated' : '', inbox.length ? zotN(inbox.length) + ' to the Inbox' : '', moved.length ? zotN(moved.length) + ' to the Trash' : ''].filter(Boolean);
  if (ui.auto) {
    if (added.length) bits.splice(edits.length ? 1 : 0, 0, zotN(added.length) + ' added');
    const did = bits.length;
    if (ui.had) bits.push(zotN(ui.had) + ' you already have');
    // (Kept to look over. An abstract and the like, both ways: small enough.)
    if (did) {
      made.works = edits.map(e => { const x = w.incoming.find(y => y.key === e.key); return Object.assign(about(x), { changes: x.changes, raw: w.raw.get(x.key), set: e.set, put: e.put, type: e.type || null, data: x.data, parsed: x.parsed }); }).concat(made.works);
      made.added = added.map(a => Object.assign(about(a.x), { key: a.key })).concat(made.added);
      made.trashed = moved.map(t => Object.assign(about(ui.gone.find(x => x.key === t.key)), { id: t.id })).concat(made.trashed);
      zotMadePut(made);
    }
    const left = ui.left + skipped.length + trash.length - moved.length;
    // (Another window or device had made them already: nothing to say.)
    ZUI.said = !!bits.length;
    const what = did ? [zotNews()].concat(ui.had ? zotN(ui.had) + ' you already have' : []).join('; ') : bits.join('; ');
    if (bits.length && moved.length === trash.length) {
      toast('From Zotero: ' + what + (left ? '; ' + zotN(left) + ' to review' : ''), did || left ? 0 : 8000, did || left ? [{ label: 'Review', run: () => zotReview() }] : null);
      // (It stays until it's closed, or Review pressed.)
      const x = did && $('#toast .t-x');
      if (x) x.addEventListener('click', () => { const m = zotMade(); m.works.concat(m.added, m.trashed).forEach(y => { y.told = true; }); store.set('zotMade', m); });
    }
  } else {
    bits.push(...(ui.bits || []));
    const more = skipped.length ? '; ' + zotPlural(skipped.length, 'work', 'works') + ' changed meanwhile, still to review' : '';
    const can = !ui.bits && edits.length + inbox.length + moved.length;
    if (moved.length === trash.length) toast((bits.length ? 'From Zotero: ' + bits.join(', ') : 'Nothing changed in your .bib') + more, more ? 10000 : 8000,
      can ? [{ label: 'Undo', run: () => zotUndo(old, inbox, moved, before) }] : null);
  }
  ZUI.applying = zotAgain();
  return true;
}
// (A sync now, or once the one running is done. hush: what's still to
// review isn't said, over the message with Undo.)
async function zotAgain() {
  for (let i = 0; i < 240 && ZUI.busy; i++) await new Promise(r => setTimeout(r, 500));
  ZUI.hush = true;
  try { await zotAuto(true); } finally { ZUI.hush = false; }
}
// Fields written in one save, and shown at once.
async function zotWrite(items, adds) {
  const now = bibdeskTime();
  const res = await zotCall('saveEntries', { items, adds: (adds || []).map(a => ({ type: a.type, key: a.key, fields: Object.assign({}, a.fields, { 'date-added': now, 'date-modified': now }) })), modified: now, backupName: fileTime() });
  if (res.stamp) lastBibStamp = res.stamp;
  (adds || []).forEach(a => {
    if (!res.hashes[a.key]) return;
    const e = newEntry(a.type, a.key, a.fields, now, false);
    e.h = res.hashes[a.key];
    DATA.entries.push(e);
  });
  items.forEach(x => {
    if (!res.hashes[x.key]) return;
    x.put = (res.sets && res.sets[x.key]) || x.set;
    const e = BYKEY.get(x.key);
    if (!e) return;
    e.h = res.hashes[x.key];
    if (x.type) e.t = x.type;
    setFields(e, Object.assign({}, x.put, { 'date-modified': now }));
  });
  init(DATA, true);
  afterWrite();
  return res;
}
async function zotUndo(old, inbox, moved, before) {
  toast('Undoing\u2026', 0, null, true);
  try {
    // (Not while the sync that follows Apply is still at work.)
    await ZUI.applying;
    store.set('zotDecide', null);
    if (old.length) {
      const res = await inTurn(() => zotWrite(old));
      if (res.skipped.length) throw new Error(zotPlural(res.skipped.length, 'work has', 'works have') + ' been changed since.');
    }
    inbox.forEach(x => { const y = ibHas(zotCand(x)); if (y) ibPut({ id: y.id, gone: 1, title: y.title, doi: y.doi, year: y.year, people: (y.people || []).slice(0, 1) }); });
    for (const x of moved) await trRestore(x.id, true);
    if (before) { await zotCall('putZotero', JSON.parse(before)); ZUI.st = null; }
    toast('Undone', 2000);
  } catch (err) { toast('Couldn\u2019t undo all of it: ' + errText(err), 8000); }
  store.set('zotWaitSeen', '');
  await zotAgain();
}
