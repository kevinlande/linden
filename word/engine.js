// Linden for Word: the citations' text, worked out for the whole
// document at once (APA 7th edition), and the References list. No Word in
// here: given the document's citations and the library, it says what each
// citation reads and what the list holds. Uses app/apa.js (apaCitationOf,
// apaInText, origYear) and app/typed.js (findTyped, matchTyped), loaded
// before it.
//
// A citation: { items: [{ k, page }], form: 'paren' | 'narr' | 'year',
// pre: 'see', own: true if its works were put in an order of one's own }.
'use strict';
(function (root) {
  const NAMES = e => (e.a && e.a.length ? e.a : (e.e || []));
  const nameKey = e => NAMES(e).map(n => norm(n[0] + ' ' + (n[1] || ''))).join('|');
  // (Surnames only, as a citation reads: what letters and order go by.)
  const surKey = e => NAMES(e).map(n => norm(n[0])).join('|');
  const baseYear = e => (origYear(e) ? origYear(e) + '/' : '') + (((e.f.year || '').trim()) || 'n.d.');

  // Pages as APA writes them: "7" -> "p. 7", "20-24" -> "pp. 20-24";
  // "para. 3", "chap. 2", "pp. 4-5" kept as typed.
  function pageText(p) {
    p = String(p || '').trim();
    if (!p) return '';
    if (/^\p{L}/u.test(p)) return p.replace(/(\d)\s*-+\s*(\d)/g, '$1\u2013$2');
    const n = p.replace(/\s*-+\s*/g, '\u2013');
    return (/[\u2013,]/.test(n) ? 'pp. ' : 'p. ') + n;
  }
  // What goes before, with APA's comma after "e.g." and "i.e.".
  function preText(pre) {
    pre = String(pre || '').trim();
    if (!pre) return '';
    return /^(e\.g\.|i\.e\.)$/i.test(pre) ? pre + ', ' : pre + ' ';
  }

  // Year letters (2011a, 2011b) for works with the same authors' surnames
  // and year, in the order of their titles; and the authors' short form for each
  // work, with more names where two "et al." forms would read the same.
  // First authors with the same surname: one person if their initials fit
  // together ("E. J." and "E."), different people if they don't ("E." and
  // "A."). Different people get their initials in every citation, as APA
  // asks: (E. J. Green, 2024; A. Green, 2024). Returns, by work, which
  // person its first author is, and the initials it's cited with.
  function people(entries) {
    const initials = n => String((n && n[1]) || '').split(/[\s.\-]+/).filter(Boolean).map(w => w[0].toUpperCase());
    const fits = (a, b) => { const n = Math.min(a.length, b.length); return a.slice(0, n).join() === b.slice(0, n).join(); };
    const bySur = new Map();
    entries.forEach(e => {
      const n = NAMES(e)[0];
      if (!n) return;
      const sur = norm(n[0]);
      if (!bySur.has(sur)) bySur.set(sur, []);
      bySur.get(sur).push({ e, ini: initials(n) });
    });
    const who = new Map(), shown = new Map();
    bySur.forEach((list, sur) => {
      const groups = [];
      // (The fullest initials first, so "E." joins "E. J." rather than
      // starting a person of its own.)
      list.slice().sort((a, b) => b.ini.length - a.ini.length).forEach(x => {
        const g = groups.find(g => fits(g.ini, x.ini));
        if (g) g.items.push(x); else groups.push({ ini: x.ini, items: [x] });
      });
      groups.forEach((g, i) => g.items.forEach(x => {
        who.set(x.e.k, sur + ':' + i);
        if (groups.length > 1 && g.ini.length) shown.set(x.e.k, g.ini.map(c => c + '.').join(' '));
      }));
    });
    return { who, shown };
  }

  function plan(entries) {
    const P0 = people(entries);
    const groups = new Map();
    entries.forEach(e => {
      if (!NAMES(e).length) return;
      // (By the people, as the citations read: "Green, E. J." and "Green,
      // E." in two entries are one author; "Green, A." another.)
      const g = P0.who.get(e.k) + '|' + NAMES(e).slice(1).map(n => norm(n[0])).join('|') + '#' + baseYear(e);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(e);
    });
    const letter = new Map();
    groups.forEach(list => {
      if (list.length < 2) return;
      list.sort((a, b) => cmpStr(norm(a.f.title || ''), norm(b.f.title || '')));
      list.forEach((e, i) => letter.set(e.k, String.fromCharCode(97 + i)));
    });
    // Short forms: one name, two names, or the first and "et al."; where two
    // different author lists come out the same (with the same year), more
    // names until they differ.
    const shortOf = (e, n) => {
      const L = NAMES(e).map(x => x[0]);
      if (L.length === 1) return [L[0]];
      if (L.length === 2) return [L[0], L[1]];
      return n >= L.length ? L : L.slice(0, n).concat(['et al.']);
    };
    const used = new Map();
    entries.forEach(e => { if (NAMES(e).length) used.set(e.k, 1); });
    for (let round = 0; round < 6; round++) {
      const seen = new Map();
      entries.forEach(e => {
        if (!NAMES(e).length) return;
        const s = shortOf(e, used.get(e.k));
        const key = s.join('|') + '#' + baseYear(e);
        if (!seen.has(key)) seen.set(key, []);
        seen.get(key).push(e);
      });
      let changed = false;
      seen.forEach(list => {
        const kinds = new Set(list.map(nameKey));
        if (kinds.size < 2) return;
        list.forEach(e => { if (NAMES(e).length > used.get(e.k)) { used.set(e.k, used.get(e.k) + 1); changed = true; } });
      });
      if (!changed) break;
    }
    const names = new Map();
    entries.forEach(e => { if (NAMES(e).length) names.set(e.k, shortOf(e, used.get(e.k))); });
    return { letter, names, initials: P0.shown };
  }

  // The authors as they read: "Smith & Lee" in parentheses, "Smith and
  // Lee" in a sentence; "Smith, Lee, & Park" with more names written out.
  function who(e, P, narr) {
    let s = P.names.get(e.k);
    if (!s) {
      // (No authors or editors: the title's first words, as apaInText.)
      const t = apaInText(e).text;
      return t.slice(1, t.lastIndexOf(','));
    }
    const amp = narr ? 'and' : '&';
    // (A first author who shares a surname with another: with initials.)
    if (P.initials && P.initials.has(e.k)) s = [P.initials.get(e.k) + ' ' + s[0]].concat(s.slice(1));
    const etal = s[s.length - 1] === 'et al.';
    const L = etal ? s.slice(0, -1) : s;
    if (etal) return L.length === 1 ? L[0] + ' et al.' : L.join(', ') + ', et al.';
    if (L.length === 1) return L[0];
    if (L.length === 2) return L[0] + ' ' + amp + ' ' + L[1];
    return L.slice(0, -1).join(', ') + ', ' + amp + ' ' + L[L.length - 1];
  }
  const yearOf = (e, P) => baseYear(e) + (P.letter.get(e.k) ? (/n\.d\.$/.test(baseYear(e)) ? '-' : '') + P.letter.get(e.k) : '');

  // APA's order for the works in one citation: by authors, then year.
  function order(items, byKey) {
    const key = it => { const e = byKey.get(it.k); return e ? (surKey(e) || norm(e.f.title || '')) + ' ' + baseYear(e) + ' ' + norm(e.f.title || '') : it.k; };
    return items.slice().sort((a, b) => cmpStr(key(a), key(b)));
  }

  // A work's place in the References list: by surnames, then year (with its
  // letter), then initials and title.
  const refKey = (e, P) => (surKey(e) || norm(e.f.title || '')) + ' ' + yearOf(e, P) + ' ' + nameKey(e) + ' ' + norm(e.f.title || '');

  // The words before each work of a citation ("see also" before the second),
  // in its order: each work's own, the citation's (from before works had
  // their own) the first's. None in a sentence (Author (2011)).
  function itemsOf(c, byKey) {
    const items = (c.own ? c.items : order(c.items, byKey)).filter(it => byKey.has(it.k));
    return items.map((it, i) => ({ k: it.k, page: it.page, pre: c.form === 'narr' ? '' : String(it.pre || (i === 0 ? c.pre || '' : '')).trim() }));
  }
  // One citation's text, given the plan.
  function citeText(c, byKey, P) {
    const items = itemsOf(c, byKey);
    if (!items.length) return '(citation not found)';
    // Works by the same authors, next to each other, share their names:
    // (Kahneman, 2003, 2011); not when words come between them.
    const groups = [];
    items.forEach(it => {
      const e = byKey.get(it.k), w = who(e, P, c.form === 'narr');
      const y = yearOf(e, P) + (pageText(it.page) ? ', ' + pageText(it.page) : '');
      const last = groups[groups.length - 1];
      if (last && last.w === w && !it.pre) last.years.push(y); else groups.push({ w, pre: it.pre, years: [y] });
    });
    if (c.form === 'year') return '(' + groups.map(g => preText(g.pre) + g.years.join(', ')).join('; ') + ')';
    if (c.form === 'narr') {
      const parts = groups.map(g => g.w + ' (' + g.years.join(', ') + ')');
      return parts.length === 1 ? parts[0] : parts.length === 2 ? parts.join(' and ')
        : parts.slice(0, -1).join(', ') + ', and ' + parts[parts.length - 1];
    }
    return '(' + groups.map(g => preText(g.pre) + g.w + ', ' + g.years.join(', ')).join('; ') + ')';
  }

  // Everything: each citation's text (by id), the References list (works
  // in APA's order, each {k, text, html}), and the works not found.
  function render(cites, byKey) {
    const keys = [...new Set(Object.values(cites).flatMap(c => c.items.map(it => it.k)))];
    const entries = keys.map(k => byKey.get(k)).filter(Boolean);
    const missing = keys.filter(k => !byKey.has(k));
    const P = plan(entries);
    const texts = {};
    Object.keys(cites).forEach(id => { texts[id] = citeText(cites[id], byKey, P); });
    const refs = entries.slice()
      .sort((a, b) => cmpStr(refKey(a, P), refKey(b, P)))
      .map(e => {
        const y = yearOf(e, P);
        const shown = y === baseYear(e) ? e : Object.assign({}, e, { f: Object.assign({}, e.f, { year: y.replace(/^\d{4}\//, '') }) });
        const r = apaCitationOf(shown);
        return { k: e.k, text: r.text, html: r.html, parts: r.parts };
      });
    return { texts, refs, missing, letters: P.letter };
  }

  // How many citations each work has in the document.
  function counts(cites) {
    const n = new Map();
    Object.values(cites).forEach(c => c.items.forEach(it => n.set(it.k, (n.get(it.k) || 0) + 1)));
    return n;
  }

  // (Citations typed by hand: app/typed.js's findTyped and matchTyped.)

  // ---- retractions: a work's notices as Crossref has them (its
  // 'updated-by', which carries Retraction Watch's), and what to say when
  // it's cited: 'retracted in 2010', 'given an expression of concern', or
  // '' (nothing, or only a correction). As the app's retractions.js: a
  // reinstatement after a retraction undoes it.
  const RW_OUT = { retraction: 'retracted', partial_retraction: 'partly retracted', withdrawal: 'withdrawn', removal: 'removed' };
  function retracted(ups) {
    const list = (ups || []).map(u => ({ kind: String(u.type || '').replace(/-/g, '_'), year: ((((u.updated || {})['date-parts'] || [[]])[0] || [])[0]) || null }));
    const when = n => n.year ? ' in ' + n.year : '';
    let out = -1, back = -1;
    list.forEach((n, i) => { if (RW_OUT[n.kind]) out = i; if (n.kind === 'reinstatement') back = i; });
    if (out > back) return RW_OUT[list[out].kind] + when(list[out]);
    const c = list.filter(n => n.kind === 'expression_of_concern').pop();
    return c ? 'given an expression of concern' + when(c) : '';
  }
  root.LLWord = { render, citeText, plan, pageText, preText, order, counts, findTyped, matchTyped, retracted };
})(typeof window !== 'undefined' ? window : globalThis);
