// Linden: citations typed by hand, "(Burge, 2010)" or "Burge (2010)", found in text and matched to the works in the library: for citing from words selected in your notes or a report, and their cards.
// (Also loaded on its own by Linden for Word, whose engine.js uses it:
// pages/word/index.html gives it norm and cmpStr.)
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/typed.js'] = '2026-12-29.04';
// (A work's names: its authors, else its editors.)
const tyWho = e => (e.a && e.a.length ? e.a : (e.e || []));
/* ---- citations typed by hand, found in a paragraph's text */
// "(Allen, 2024; see also Kellman, 2002, p. 4)", "(Allen 2024)",
// "Stanovich (1999)", "Tversky and Kahneman (1974)", "Evans et al.
// (2016)". Each: { text, at, form, parts: [{ text, pre, names, etal,
// years: [{ y, letter }], page }] }. Parentheses that don't read as
// citations (no year, or a name that isn't one) are passed over.
const TY_YEAR = '(?:\\d{4}[a-z]?|n\\.d\\.(?:-[a-z])?)';
const TY_PARTICLES = /^(van|von|de|der|den|du|la|le|di|da|del|dos|das|ten|ter)$/;
function tySplitYears(s) {
  return s.split(/\s*,\s*/).map(y => { const m = /^(\d{4}|n\.d\.)-?([a-z]?)$/.exec(y); return m ? { y: m[1], letter: m[2] || '' } : null; });
}
function tyNamesOf(s) {
  let etal = false;
  s = s.trim().replace(/,?\s+et al\.?$/, () => { etal = true; return ''; });
  const names = s.split(/\s*,\s*&\s*|\s*&\s*|\s*,\s*and\s+|\s+and\s+|\s*,\s*/u).map(n => n.replace(/^(\p{Lu}\.\s*)+/u, '').trim());
  const ok = names.length && names.length <= 6 && names.every(n => n && n.length < 40 && !/\d/.test(n) && n.split(/\s+/).length <= 3 &&
    /\p{Lu}/u.test(n.split(/\s+/).filter(w => !TY_PARTICLES.test(w))[0] || ''));
  return ok ? { names, etal } : null;
}
function tyPart(part) {
  const m = new RegExp('^(.*?),?\\s+(' + TY_YEAR + '(?:,\\s*' + TY_YEAR + ')*)(?:,\\s*(.+))?$', 'u').exec(part.trim());
  if (!m) return null;
  // (The words before: lowercase ones ahead of the first name, "see
  // also", "e.g.,", "for a review, see"; "van" or "de" go with the name.)
  const words = m[1].split(/\s+/);
  let i = 0;
  while (i < words.length - 1 && /^[a-z]/.test(words[i])) i++;
  while (i > 0 && TY_PARTICLES.test(words[i - 1])) i--;
  const pre = words.slice(0, i).join(' ').replace(/[,;]$/, ''), who = tyNamesOf(words.slice(i).join(' '));
  const years = tySplitYears(m[2]);
  if (!who || years.some(y => !y)) return null;
  return { text: part.trim(), pre, names: who.names, etal: who.etal, years, page: (m[3] || '').trim() };
}
function findTyped(text) {
  const out = [];
  const paren = /\(([^()]{4,250})\)/g;
  let m;
  while ((m = paren.exec(text))) {
    const parts = m[1].split(/\s*;\s*/).map(tyPart);
    if (parts.length && parts.every(Boolean)) out.push({ text: m[0], at: m.index, form: 'paren', parts });
  }
  const narr = new RegExp('((?:(?:' + TY_PARTICLES.source.slice(2, -2) + ')\\s+)?\\p{Lu}[\\p{L}\'\\u2019-]+(?:\\s+(?:and|&)\\s+\\p{Lu}[\\p{L}\'\\u2019-]+|\\s+et al\\.)?)\\s+\\((' + TY_YEAR + '(?:,\\s*' + TY_YEAR + ')*)(?:,\\s*([^()]{1,40}))?\\)', 'gu');
  while ((m = narr.exec(text))) {
    const start = m.index, end = m.index + m[0].length;
    if (out.some(o => o.form === 'paren' && start < o.at + o.text.length && o.at < end)) continue;
    const who = tyNamesOf(m[1]), years = tySplitYears(m[2]);
    if (!who || years.some(y => !y)) continue;
    out.push({ text: m[0], at: start, form: 'narr', parts: [{ text: m[0], pre: '', names: who.names, etal: who.etal, years, page: (m[3] || '').trim() }] });
  }
  return out.sort((a, b) => a.at - b.at);
}
// The works a typed part could be, for each of its years: by the first
// author's surname and the year, then the other names (and "et al."),
// and a year's letter (2011b) as the References would letter them.
// [{ cands: [entry], pick: entry|null, sure }].
function matchTyped(part, entries) {
  const sur = n => norm(String(n || '').replace(/[{}\\]/g, '')).replace(/[\u2019']/g, '');
  const want = part.names.map(sur);
  return part.years.map(yr => {
    let cands = entries.filter(e => {
      const L = tyWho(e);
      if (!L.length || sur(L[0][0]) !== want[0]) return false;
      if (((e.f.year || '').trim() || 'n.d.') !== yr.y && !((e.f.year || '').includes(yr.y) && yr.y !== 'n.d.')) return false;
      if (part.etal) return L.length > want.length && want.every((w, i) => sur(L[i][0]) === w);
      if (want.length > 1) return L.length === want.length && want.every((w, i) => sur(L[i][0]) === w);
      return true;
    });
    // (One author named: those with that one author first.)
    if (!part.etal && want.length === 1 && cands.some(e => tyWho(e).length === 1)) cands = cands.filter(e => tyWho(e).length === 1);
    cands.sort((a, b) => cmpStr(norm(a.f.title || ''), norm(b.f.title || '')));
    let pick = cands[0] || null, sure = cands.length === 1;
    if (yr.letter && cands.length > 1) {
      const i = yr.letter.charCodeAt(0) - 97;
      if (cands[i]) { pick = cands[i]; sure = true; }
    }
    return { cands, pick, sure };
  });
}
