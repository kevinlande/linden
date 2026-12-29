/*
 * Linden on GitHub Pages: changing the .bib, on this device.
 *
 * The same functions as Code.gs (saveEntry, addToMain, attachPdf,
 * createGroup, readingOps, renameKey), every change straight into the .bib
 * (pending edits were dropped on 2026-10-12), with the same checks, done
 * with Drive's web API: the edit is
 * made with Build.gs (build.js) on the text, checked, a backup copy of the
 * file goes to LibLande/Backups, and only then is the file written.
 *
 * Apps Script held a lock while it did this. Here, the file's modified
 * time is noted when it's read and looked at again just before writing:
 * if the file changed in between (another device, or BibDesk), the change
 * is made again on the new text, or, after a few tries, not made at all.
 * On this device, one change runs at a time.
 *
 * makeLiblandeEdits(io): io.builder (its settings, and the files' storage,
 * builder.storage: Google Drive now).
 */
(function (root) {
  'use strict';
  if (root.document) (root.LIBLANDE_PARTS = root.LIBLANDE_PARTS || {}).edits = '2026-12-29.04';
  const READING_FILE = 'reading-list.json',
    INBOX_FOLDER = 'Inbox', INBOX_FILE = 'LibLande inbox.bib', BACKUP_FOLDER = 'Backups';
  const READING_GROUP = '★ Reading List';
  const BUSY = 'Linden is updating your library right now. Try again in a minute.';
  const pad = n => String(n).padStart(2, '0');
  // The time in a backup copy's name ("Library 2026-10-21 175041.bib"),
  // or null for a file that isn't a copy of this one.
  // (" (1)": a second one made in the same second, as Dropbox names it.)
  const backupTime = (name, base) => {
    const x = name.indexOf(base + ' ') === 0 && /^(\d{4})-(\d\d)-(\d\d) (\d\d)(\d\d)(\d\d)(?: \(\d+\))?\.bib$/i.exec(name.slice(base.length + 1));
    return x ? new Date(+x[1], x[2] - 1, +x[3], +x[4], +x[5], +x[6]).getTime() : null;
  };
  // Of copies made at these times (newest first), the indexes of those to
  // let go (see pruneBackups).
  const KEEP_RECENT = 10, KEEP_DAYS = 14, KEEP_WEEKS = 12, DAY = 24 * 60 * 60 * 1000;
  const backupsToTrash = (times, now) => {
    const seen = new Set(), out = [];
    times.forEach((t, i) => {
      if (i < KEEP_RECENT) return;
      const age = Math.max(0, now - t) / DAY;
      let slot = null;
      if (age < KEEP_DAYS + 1) slot = 'd' + new Date(t).toDateString();
      else if (age < KEEP_DAYS + 1 + KEEP_WEEKS * 7) slot = 'w' + Math.floor((age - KEEP_DAYS - 1) / 7);
      if (slot && !seen.has(slot)) { seen.add(slot); return; }
      out.push(i);
    });
    return out;
  };
  const fileTime = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()); };
  const bytesToB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] & 0xff); return btoa(s); };

  /* ------------------------------------------------ the text work */
  // Pure work on the .bib's text, with Build.gs: run in the worker
  // (build-worker.js loads this file too) or on the page. Each returns
  // {text: the new text, or null to leave the file as it is, ...} or
  // throws, saying why nothing was saved.
  const CHANGED = 'Tap Refresh, wait for the library to update, and make your change again.';
  const hashOf = (text, key) => { const loc = locateEntry_(text, key); return entryMark_(text.slice(loc.start, loc.end)); };
  // BibDesk keeps each publication's link a second time, as bdsk-url-1, and
  // stops to convert one with a url and no bdsk- field when it opens the
  // .bib. In a .bib it has written, so, that's added with whatever else is
  // saved, and one the same as the url follows it when it changes.
  const macBib = text => /\n[ \t]*bdsk-(file|url)-\d/.test(text);
  function withMacUrl(fields, set) {
    const had = Object.keys(fields).filter(n => /^bdsk-(url|file)-\d+$/.test(n)).concat(Object.keys(set).filter(n => /^bdsk-(url|file)-\d+$/.test(n)));
    const plain = v => String(v == null ? '' : v).trim().replace(/\\([_%&#~$])/g, '$1');
    const url = plain('url' in set ? set.url : fields.url), was = plain(fields.url), ok = /^[a-z][a-z0-9+.-]*:\/\/[^\s{}\\]+$/i.test(url);
    const more = {};
    if (!had.length) { if (ok) more['bdsk-url-1'] = url; }
    else if ('url' in set && was && url !== was) had.filter(n => /^bdsk-url-/.test(n) && !(n in set) && plain(fields[n]) === was).forEach(n => { more[n] = ok ? url : ''; });
    return Object.keys(more).length ? Object.assign({}, set, more) : set;
  }
  const isAsRead = (text, key, h) => { const loc = locateEntry_(text, key); return markIs_(text.slice(loc.start, loc.end), h); };
  const groupsHashOf = parsed => fingerprint_(groupsComment_(parsed[1]));
  // (Also returns the .bib, read.)
  function checkGroup(text, name, keys, fileName) {
    const before = parseBib_(text);
    if (staticGroups_(before[1]).some(g => g.name === name)) throw new Error('There’s already a static group called “' + name + '”.');
    const inBib = new Set(before[0].map(e => e[1]));
    const missing = keys.find(k => !inBib.has(k));
    if (missing) throw new Error('“' + missing + '” isn’t in ' + fileName + '.');
    return before;
  }

  // (A new group, named with a publication's changes: as createGroup's are,
  // and with its braces balanced, or it would unbalance the .bib's.)
  function newGroup(text, name) {
    checkName(name);
    return ensureStaticGroup_(text, name);
  }
  function checkName(name) {
    if (!name || name.length > 120 || /[\r\n]/.test(name)) throw new Error('Give the group a name: one line, up to 120 characters.');
    let depth = 0;
    for (const c of name) { if (c === '{') depth++; else if (c === '}' && --depth < 0) break; }
    if (depth) throw new Error('The group name “' + name + '” has unbalanced braces { }.');
  }
  // The static groups as they're written: the block's place in the file, and
  // each group's lines in it (with their line's start and end, so one taken
  // out and put back leaves the file as it was).
  function groupDicts(text) {
    const at = text.indexOf('@comment{BibDesk Static Groups{');
    if (at < 0) return null;
    const end = matchBrace_(text, at + '@comment'.length), list = [], re = /[ \t]*<dict>[\s\S]*?<\/dict>[ \t]*(\r?\n)?/g;
    const block = text.slice(at, end);
    let m;
    while ((m = re.exec(block))) {
      const nm = /<key>group name<\/key>\s*<string>([\s\S]*?)<\/string>/.exec(m[0]);
      list.push({ name: nm ? xmlText_(nm[1]) : 'Untitled', start: at + m.index, end: at + m.index + m[0].length, text: m[0] });
    }
    const close = /[ \t]*<\/array>/.exec(block.slice(block.lastIndexOf('\n', block.lastIndexOf('</array>')) + 1));
    return { list, close: close ? at + block.lastIndexOf('\n', block.lastIndexOf('</array>')) + 1 + close.index : -1 };
  }
  // (Checked: the same entries, and the groups just as they should be.)
  function groupsCame(before, edited, want) {
    const after = parseBib_(edited);
    if (after[0].length !== before[0].length || JSON.stringify(staticGroups_(after[1])) !== JSON.stringify(want)) {
      throw new Error('The groups didn’t come out as expected, so Linden didn’t save them.');
    }
    return { text: edited, gh: groupsHashOf(after) };
  }

  const core = {
    hashOf,
    hasKey: (text, key) => parseBib_(text)[0].some(e => e[1] === key),
    // (As Code.gs's saveEntry, between reading the file and writing it.)
    saveEntry(text, req, fileName, stamp) {
      const before = parseBib_(text);
      const clash = !!req.expectHash && !isAsRead(text, req.key, req.expectHash);
      const changingGroups = !!req.groups && ((req.groups.add || []).length + (req.groups.remove || []).length > 0);
      let set = Object.assign({}, req.set || {});
      const mine = before[0].find(e => e[1] === req.key);
      if (Object.keys(set).length && mine && macBib(text)) set = withMacUrl(mine[2], set);
      const retype = !!req.type && (mine || [])[0] !== String(req.type).toLowerCase();
      if (Object.keys(set).length || changingGroups || retype) set['date-modified'] = req.modified;
      let edited = Object.keys(set).length ? editEntry_(text, req.key, set) : text;
      if (retype) edited = setEntryType_(edited, req.key, req.type);
      // (groups.create: those of groups.add that are new.)
      if (req.groups) (req.groups.create || []).forEach(name => { edited = newGroup(edited, name); });
      if (req.groups) edited = editGroups_(edited, req.key, req.groups.add || [], req.groups.remove || []);
      // (Already there exactly, groups too (to its date-modified): made
      // before, its answer lost, and sent again.)
      if (edited === text && (clash || req.expectGroupsHash || req.expectStamp) && (Object.keys(req.set || {}).length || changingGroups)) return { text: null, hash: hashOf(text, req.key), already: true, gh: groupsHashOf(before) };
      if (stamp != null && !req.expectHash && req.expectStamp && stamp !== req.expectStamp) {
        throw new Error(fileName + ' has changed since Linden last read it (perhaps it was saved in another app). ' + CHANGED);
      }
      if (changingGroups && req.expectGroupsHash && groupsHashOf(before) !== req.expectGroupsHash) {
        throw new Error('Your static groups have been changed since Linden last read them (perhaps in another app). ' + CHANGED);
      }
      // Changed since it was read: a clash, unless the change is already
      // there exactly (to its date-modified), as when this edit reached
      // Drive before but its answer was lost, and it's made again.
      if (clash) {
        if (edited === text && Object.keys(set).length) return { text: null, hash: hashOf(text, req.key), already: true };
        throw new Error('This publication has been changed since Linden last read it (perhaps in another app). ' + CHANGED);
      }
      if (edited === text) return { text: null };
      // Checked before writing: same entries, and exactly the requested changes.
      const after = parseBib_(edited);
      if (after[0].length !== before[0].length) throw new Error('The edit would have changed the number of entries, so Linden didn’t save it.');
      const entry = after[0].find(e => e[1] === req.key);
      if (req.type && (!entry || entry[0] !== String(req.type).toLowerCase())) throw new Error('The type didn’t come out as expected, so Linden didn’t save it.');
      Object.keys(set).forEach(n => {
        const want = set[n] == null ? '' : String(set[n]);
        const got = entry && entry[2][n] !== undefined ? entry[2][n] : '';
        if (got !== want) throw new Error('The ' + n + ' field didn’t come out as expected, so Linden didn’t save it.');
      });
      if (req.groups) {
        const groups = staticGroups_(after[1]);
        (req.groups.add || []).concat(req.groups.remove || []).forEach(name => {
          const g = groups.find(x => x.name === name);
          const inIt = !!g && g.keys.indexOf(req.key) >= 0;
          if (!g || inIt !== (req.groups.add || []).indexOf(name) >= 0) {
            throw new Error('The group “' + name + '” didn’t come out as expected, so Linden didn’t save it.');
          }
        });
      }
      return { text: edited, hash: hashOf(edited, req.key), groupsHash: groupsHashOf(after) };
    },
    createGroup(text, name, keys, modified, fileName) {
      const had = staticGroups_(parseBib_(text)[1]).find(g => g.name === name);
      if (had && keys.length && keys.every(k => had.keys.indexOf(k) >= 0)) return { text: null, already: true, gh: groupsHashOf(parseBib_(text)) };
      const before = checkGroup(text, name, keys, fileName);
      let edited = ensureStaticGroup_(text, name);
      keys.forEach(k => {
        if (modified) edited = editEntry_(edited, k, { 'date-modified': modified });
        edited = editGroups_(edited, k, [name], []);
      });
      const after = parseBib_(edited);
      const group = staticGroups_(after[1]).find(g => g.name === name);
      if (after[0].length !== before[0].length || !group || keys.some(k => group.keys.indexOf(k) < 0)) {
        throw new Error('The new group didn’t come out as expected, so Linden didn’t save it.');
      }
      const hashes = {};
      keys.forEach(k => { hashes[k] = hashOf(edited, k); });
      return { text: edited, gh: groupsHashOf(after), hashes };
    },
    // A static group renamed, deleted (its publications stay), or put back
    // as it was (Undo: dict, its lines, and index, its place).
    changeGroup(text, req) {
      const before = parseBib_(text), groups = staticGroups_(before[1]), d = groupDicts(text), name = req.name;
      const i = groups.findIndex(g => g.name === name), it = d && d.list.find(x => x.name === name);
      if (req.op === 'restore') {
        if (i >= 0) throw new Error('There’s already a static group called “' + name + '”.');
        const back = staticGroups_(['BibDesk Static Groups{' + req.dict]);
        if (back.length !== 1 || back[0].name !== name || !d || d.close < 0) throw new Error('Linden couldn’t put the group back.');
        const n = Math.min(req.index, d.list.length), at = n < d.list.length ? d.list[n].start : d.close;
        return groupsCame(before, text.slice(0, at) + req.dict + text.slice(at), groups.slice(0, n).concat(back, groups.slice(n)));
      }
      if (i < 0 || !it) throw new Error('There’s no static group named “' + name + '” now.');
      if (req.op === 'delete') {
        return Object.assign(groupsCame(before, text.slice(0, it.start) + text.slice(it.end), groups.filter((g, j) => j !== i)), { dict: it.text, index: i });
      }
      if (req.op !== 'rename') throw new Error('Unknown change to a group.');
      checkName(req.to);
      if (groups.some(g => g.name === req.to)) throw new Error('There’s already a static group called “' + req.to + '”.');
      const xml = req.to.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const now = it.text.replace(/(<key>group name<\/key>\s*<string>)[\s\S]*?(<\/string>)/, (m, a, b) => a + xml + b);
      return groupsCame(before, text.slice(0, it.start) + now + text.slice(it.end), groups.map((g, j) => (j === i ? { name: req.to, keys: g.keys } : g)));
    },
    readingGroup(text, name, add, remove) {
      const parsed = parseBib_(text);
      const inBib = new Set(parsed[0].map(e => e[1]));
      let edited = ensureStaticGroup_(text, name);
      const current = staticGroups_(parseBib_(edited)[1]).find(g => g.name === name);
      const has = new Set(current ? current.keys : []);
      add.filter(k => inBib.has(k) && !has.has(k)).forEach(k => { edited = editGroups_(edited, k, [name], []); });
      remove.filter(k => has.has(k)).forEach(k => { edited = editGroups_(edited, k, [], [name]); });
      if (edited === text) return { text: null };
      const after = parseBib_(edited);
      const group = staticGroups_(after[1]).find(g => g.name === name);
      if (after[0].length !== parsed[0].length || !group ||
          add.some(k => inBib.has(k) && group.keys.indexOf(k) < 0) || remove.some(k => group.keys.indexOf(k) >= 0)) {
        throw new Error('The reading-list group didn’t come out right, so Linden didn’t save it.');
      }
      return { text: edited, gh: groupsHashOf(after), groupKeys: group.keys };
    },
    // (Made already: an entry with this key and this add's own date-added,
    // as when the answer was lost and it's sent again.)
    addedAlready(text, key, added, title) {
      const e = parseBib_(text)[0].find(x => x[1] === key);
      return !!(e && added && e[2]['date-added'] === added && String(e[2].title || '') === String(title || ''));
    },
    // (groups: static groups it goes in, those there aren't yet made.)
    addToMain(text, type, key, fields, groups) {
      const before = parseBib_(text)[0];
      let next = appendEntry_(text, bibEntryText_(type, key, macBib(text) ? withMacUrl({}, fields) : fields));
      (groups || []).forEach(name => { next = editGroups_(newGroup(next, name), key, [name], []); });
      const parsed = parseBib_(next), after = parsed[0];
      if (after.length !== before.length + 1 || !after.some(e => e[1] === key)) {
        throw new Error('The new entry didn’t come out right, so Linden didn’t save it.');
      }
      if (!groups || !groups.length) return { text: next, hash: hashOf(next, key) };
      const made = staticGroups_(parsed[1]), bad = groups.find(name => !made.some(g => g.name === name && g.keys.indexOf(key) >= 0));
      if (bad) throw new Error('The group “' + bad + '” didn’t come out as expected, so Linden didn’t save it.');
      return { text: next, hash: hashOf(next, key), gh: groupsHashOf(parsed) };
    },
    // Several entries' fields at once (updates from Crossref, say), in one
    // save: each checked against its fingerprint and edited, then the whole
    // checked once. An entry that can't be edited is left out, with why.
    // An item can also go into static groups, or out of them (groups: {add,
    // remove}), which leaves its fields and date be.
    // An item's type can change too (type), and was ({field: its value as
    // it should be now, or null for none}) leaves the entry alone if one of
    // those is something else.
    // (Also new entries added (adds: {type, key, fields}, at the end, so a
    // book comes after the chapters that name it, as BibTeX wants), and
    // entries taken out (removes: {key, expectHash}, as Undo does with
    // ones added so), in the same save.)
    saveMany(text, items, modified, adds, removes) {
      const before = parseBib_(text)[0], mac = macBib(text), fieldsOf = new Map(before.map(e => [e[1], e[2]]));
      let cur = text;
      const applied = [], skipped = [];
      adds = adds || []; removes = removes || [];
      const have = new Set(before.map(e => e[1]));
      adds.forEach(a => {
        if (have.has(a.key)) throw new Error('There\u2019s already a publication with the cite key ' + a.key + ', so Linden didn\u2019t save the changes.');
        have.add(a.key);
        cur = appendEntry_(cur, bibEntryText_(a.type, a.key, mac ? withMacUrl({}, a.fields) : a.fields));
      });
      const grouped = new Set(staticGroups_(parseBib_(text)[1]).flatMap(g => g.keys));
      removes.forEach(r => {
        if (r.expectHash && !isAsRead(cur, r.key, r.expectHash)) throw new Error(r.key + ' has been changed since it was added, so Linden didn\u2019t take it out.');
        if (grouped.has(r.key)) throw new Error(r.key + ' is in a static group, so Linden didn\u2019t take it out.');
        const loc = locateEntry_(cur, r.key);
        let s = loc.start;
        while (s > 0 && /\s/.test(cur[s - 1])) s--;
        cur = cur.slice(0, s) + cur.slice(loc.end);
      });
      for (const it of items) {
        try {
          if (it.expectHash && !isAsRead(cur, it.key, it.expectHash)) throw new Error('It has been changed since Linden last read it (perhaps in another app).');
          if (it.was) {
            const now = before.find(e => e[1] === it.key);
            if (!now) throw new Error('It isn\u2019t in the library any more.');
            if (Object.keys(it.was).some(n => (now[2][n] || '') !== (it.was[n] || '')) || (it.wasType && now[0] !== it.wasType)) throw new Error('It has been changed since Linden last read it (perhaps in another app).');
          }
          const fields = (it.set && Object.keys(it.set).length) || it.type;
          let set = fields ? Object.assign({}, it.set, { 'date-modified': modified }) : {};
          if (fields && mac) set = withMacUrl(fieldsOf.get(it.key) || {}, set);
          const g = it.groups || {}, add = g.add || [], remove = g.remove || [];
          let next = fields ? editEntry_(cur, it.key, set) : cur;
          if (it.type) next = setEntryType_(next, it.key, it.type);
          if (add.length) add.forEach(name => { next = ensureStaticGroup_(next, name); });
          if (add.length || remove.length) next = editGroups_(next, it.key, add, remove);
          cur = next;
          applied.push({ key: it.key, set, add, remove, type: it.type });
        } catch (e) {
          skipped.push({ key: it.key, reason: e.message });
        }
      }
      if (!applied.length && !adds.length && !removes.length) return { text: null, hashes: {}, skipped };
      const after = parseBib_(cur)[0];
      if (after.length !== before.length + adds.length - removes.length) throw new Error('The updates would have changed the number of entries, so Linden didn\u2019t save them.');
      const keysAfter = new Set(after.map(e => e[1]));
      if (adds.some(a => !keysAfter.has(a.key)) || removes.some(r => keysAfter.has(r.key))) throw new Error('The publications added or taken out didn\u2019t come out as expected, so Linden didn\u2019t save the changes.');
      const byKey = new Map(after.map(e => [e[1], e]));
      applied.forEach(a => { if (a.type && byKey.get(a.key)[0] !== a.type) throw new Error('The type of ' + a.key + ' didn\u2019t come out as expected, so Linden didn\u2019t save the updates.'); });
      applied.forEach(a => Object.keys(a.set).forEach(n => {
        const want = a.set[n] == null ? '' : String(a.set[n]), e = byKey.get(a.key);
        const got = e && e[2][n] !== undefined ? e[2][n] : '';
        if (got !== want) throw new Error('The ' + n + ' field of ' + a.key + ' didn\u2019t come out as expected, so Linden didn\u2019t save the updates.');
      }));
      const groups = staticGroups_(parseBib_(cur)[1]);
      applied.forEach(a => {
        const inG = name => { const g = groups.find(x => x.name === name); return !!g && g.keys.indexOf(a.key) >= 0; };
        if (a.add.some(n => !inG(n)) || a.remove.some(n => inG(n))) throw new Error('The groups of ' + a.key + ' didn\u2019t come out as expected, so Linden didn\u2019t save the changes.');
      });
      const hashes = {};
      applied.forEach(a => { hashes[a.key] = hashOf(cur, a.key); });
      adds.forEach(a => { hashes[a.key] = hashOf(cur, a.key); });
      return { text: cur, hashes, skipped, gh: groupsHashOf(parseBib_(cur)) };
    },
    // A publication to the Trash: its entry taken out of the .bib (and out
    // of its static groups), every other byte left as it was, and its text
    // returned as it was written, with its groups, to put back on Restore.
    trashEntry(text, key, expectHash) {
      const before = parseBib_(text);
      if (!before[0].some(e => e[1] === key)) throw new Error(key + ' isn\u2019t in the library any more. ' + CHANGED);
      if (expectHash && !isAsRead(text, key, expectHash)) throw new Error('This publication has been changed since Linden last read it (perhaps in another app). ' + CHANGED);
      const groups = staticGroups_(before[1]).filter(g => g.keys.indexOf(key) >= 0).map(g => g.name);
      const loc0 = locateEntry_(text, key), entry = text.slice(loc0.start, loc0.end);
      let cur = groups.length ? editGroups_(text, key, [], groups) : text;
      const loc = locateEntry_(cur, key);
      let s = loc.start;
      while (s > 0 && /\s/.test(cur[s - 1])) s--;
      // (Only the entry, and the space before it, taken out.)
      const cut = cur.slice(s, loc.end);
      if (cut.trim() !== entry.trim()) throw new Error('Linden couldn\u2019t find just ' + key + '\u2019s entry, so it didn\u2019t take it out.');
      cur = cur.slice(0, s) + cur.slice(loc.end);
      const after = parseBib_(cur);
      if (after[0].length !== before[0].length - 1 || after[0].some(e => e[1] === key)) throw new Error('Taking out ' + key + ' didn\u2019t come out as expected, so Linden didn\u2019t save it.');
      if (staticGroups_(after[1]).some(g => g.keys.indexOf(key) >= 0)) throw new Error(key + ' is still in a group, so Linden didn\u2019t save it.');
      if (staticGroups_(after[1]).length !== staticGroups_(before[1]).length) throw new Error('The groups didn\u2019t come out as expected, so Linden didn\u2019t save it.');
      return { text: cur, entry, groups, gh: groupsHashOf(after) };
    },
    // Back from the Trash: its text at the end, as it was (with a new key,
    // if its own has been used since), and into its groups again.
    restoreEntry(text, entry, key, groups, newKey) {
      const before = parseBib_(text), use = newKey || key;
      if (before[0].some(e => e[1] === use)) {
        const body0 = newKey ? entry.replace(/^(\s*@\w+\s*[{(]\s*)[^,\s]+/, '$1' + newKey) : entry, l = locateEntry_(text, use);
        if (text.slice(l.start, l.end).trim() === body0.trim()) return { text: null, already: true, hash: hashOf(text, use), key: use, gh: groupsHashOf(before) };
      }
      if (before[0].some(e => e[1] === use)) { const e = new Error('Your library has a publication with the cite key ' + use + ' now.'); e.keyTaken = use; throw e; }
      const body = newKey ? entry.replace(/^(\s*@\w+\s*[{(]\s*)[^,\s]+/, '$1' + newKey) : entry;
      let cur = appendEntry_(text, body);
      (groups || []).forEach(name => { cur = ensureStaticGroup_(cur, name); });
      if ((groups || []).length) cur = editGroups_(cur, use, groups, []);
      const after = parseBib_(cur);
      if (after[0].length !== before[0].length + 1 || !after[0].some(e => e[1] === use)) throw new Error('Putting back ' + use + ' didn\u2019t come out as expected, so Linden didn\u2019t save it.');
      const loc = locateEntry_(cur, use);
      if (cur.slice(loc.start, loc.end).trim() !== body.trim()) throw new Error('Putting back ' + use + ' changed its text, so Linden didn\u2019t save it.');
      const gs = staticGroups_(after[1]);
      if ((groups || []).some(name => !gs.some(g => g.name === name && g.keys.indexOf(use) >= 0))) throw new Error('Putting ' + use + ' back in its groups didn\u2019t come out as expected, so Linden didn\u2019t save it.');
      return { text: cur, hash: hashOf(cur, use), key: use, gh: groupsHashOf(after) };
    },
    // A new cite key (renameKey_ and checkRename_ in Build.gs).
    renameKey(text, req) {
      const keys = new Set(parseBib_(text)[0].map(e => e[1])), nk = String(req.newKey || '').trim();
      if (!keys.has(req.key) && nk && keys.has(nk)) {
        // (Only if it's this one: its text with the old key back is what it was.)
        const l = locateEntry_(text, nk), asOld = text.slice(l.start, l.end).replace(nk, req.key);
        if (!req.expectHash || markIs_(asOld, req.expectHash)) return { text: null, already: true, hash: hashOf(text, nk), gh: groupsHashOf(parseBib_(text)) };
      }
      const loc = locateEntry_(text, req.key);
      if (req.expectHash && !markIs_(text.slice(loc.start, loc.end), req.expectHash)) {
        throw new Error('This publication has been changed since Linden last read it (perhaps in another app). Tap Refresh, wait for the library to update, and try again.');
      }
      const newKey = String(req.newKey || '').trim();
      const edited = renameKey_(text, req.key, newKey);
      const after = checkRename_(text, edited, req.key, newKey);
      return { text: edited, hash: hashOf(edited, newKey), gh: groupsHashOf(after) };
    },
    // Copying to another library: an entry's fields (for its PDFs' names)
    // and its linked files; the entry's own text, its links and dates
    // changed; and those texts added to the other .bib, checked.
    entryInfo(text, key) {
      const loc = locateEntry_(text, key);
      const fields = parseBib_(text.slice(loc.start, loc.end))[0][0][2];
      return { fields, files: Object.keys(fields).filter(n => /^bdsk-file-\d+$/.test(n)) };
    },
    copyOut(text, key, set) {
      const loc = locateEntry_(text, key);
      return editEntry_(text.slice(loc.start, loc.end), key, set);
    },
    copyIn(text, raws, keys) {
      const before = parseBib_(text)[0];
      let next = text;
      raws.forEach(r => { next = appendEntry_(next, r); });
      const after = parseBib_(next)[0];
      if (after.length !== before.length + raws.length || keys.some(k => !after.some(e => e[1] === k))) {
        throw new Error('The copied entries didn\u2019t come out right, so Linden didn\u2019t save them.');
      }
      return { text: next };
    },
    // Importing (a Zotero export, say): each entry's linked files (its
    // `file` field), the fields its PDFs' names come from, and whether it
    // has BibDesk's dates. A cite key used twice: only the first.
    importPlan(text) {
      const seen = new Set(), entries = [];
      parseBib_(text)[0].forEach(e => {
        if (seen.has(e[1])) return;
        seen.add(e[1]);
        const f = e[2];
        const year = f.year || ((/\d{4}/.exec(f.date || '') || [''])[0]);
        entries.push({
          key: e[1], paths: f.file ? fileFieldPaths_(f.file) : [],
          fields: { author: f.author || '', editor: f.editor || '', title: f.title || '', year },
          added: !!f['date-added'], modified: !!f['date-modified'],
          // (As they read, to match PDFs to.)
          type: String(e[0] || '').toLowerCase(), title: clean_(latexToUnicode_(f.title || '')), who: parseNames_(f.author || f.editor || '').map(n => n[0]), year, doi: f.doi || '', venue: clean_(latexToUnicode_(f.journal || f.booktitle || '')),
        });
      });
      return { entries };
    },
    // Then each entry's fields changed (sets: key -> {field: value, or ''
    // to remove}), every other byte as it was, and checked.
    importApply(text, sets) {
      const before = parseBib_(text)[0], first = new Map();
      before.forEach((e, i) => { if (!first.has(e[1])) first.set(e[1], i); });
      let next = text;
      for (let i = before.length - 1; i >= 0; i--) {
        const e = before[i], set = sets[e[1]];
        if (!set || first.get(e[1]) !== i) continue;
        next = next.slice(0, e[3]) + editEntry_(next.slice(e[3], e[4]), e[1], set) + next.slice(e[4]);
      }
      const after = parseBib_(next)[0];
      if (after.length !== before.length || after.some((e, i) => e[1] !== before[i][1])) {
        throw new Error('The imported entries didn\u2019t come out right, so Linden didn\u2019t save them.');
      }
      return { text: next };
    },
    // The .bib without its links' bookmarks (slimBib_ in Build.gs), checked:
    // nothing else changed. text: null if it has none. urls: the links
    // BibDesk would stop to convert (withMacUrl) put in too.
    slim(text, urls) {
      const out = slimBib_(text), bare = t => t.replace(/(\n[ \t]*bdsk-file-\d+\s*=\s*\{)[A-Za-z0-9+\/=\s]*\}/gi, '$1}');
      if (bare(out) !== bare(text)) throw new Error('Making the .bib smaller changed something else in it, so it was left as it was.');
      let next = out;
      if (urls && macBib(out)) {
        const list = parseBib_(out)[0];
        list.slice().sort((x, y) => y[3] - x[3]).forEach(([, key, fields, start, end]) => {
          const set = withMacUrl(fields, {});
          if (set['bdsk-url-1']) next = next.slice(0, start) + editEntry_(next.slice(start, end), key, set) + next.slice(end);
        });
        const after = parseBib_(next)[0];
        if (after.length !== list.length || after.some((e, i) => e[1] !== list[i][1] || Object.keys(list[i][2]).some(n => e[2][n] !== list[i][2][n]))) throw new Error('Making the .bib smaller changed something else in it, so it was left as it was.');
      }
      return { text: next === text ? null : next };
    },
    // attachPdf: the entry's fields, and which bdsk-file-N the PDF takes.
    attachPrepare(text, req) {
      const loc = locateEntry_(text, req.key);
      if (req.expectHash && !markIs_(text.slice(loc.start, loc.end), req.expectHash)) {
        throw new Error('This publication has been changed since Linden last read it (perhaps in another app). ' +
          'Tap Refresh, wait for the library to update, and try again.');
      }
      const fields = parseBib_(text.slice(loc.start, loc.end))[0][0][2];
      const nums = Object.keys(fields).map(n => /^bdsk-file-(\d+)$/.exec(n)).filter(Boolean).map(x => Number(x[1])).sort((a, b) => a - b);
      const n = req.replace && nums.length ? nums[0] : (nums.length ? nums[nums.length - 1] + 1 : 1);
      // (Sent again: linked already, if its file is where the link says.)
      const linked = nums.map(k => { try { return plistRelativePath_(Array.from(atob(fields['bdsk-file-' + k].replace(/\s+/g, '')), c => c.charCodeAt(0))); } catch (e) { return null; } });
      return { fields, nums, n, linked, hash: hashOf(text, req.key) };
    },
    attachEdit(text, req, n, value) {
      const set = {};
      set['bdsk-file-' + n] = value;
      set['date-modified'] = req.modified;
      const edited = editEntry_(text, req.key, set);
      const before = parseBib_(text)[0], after = parseBib_(edited)[0];
      const entry = after.find(e => e[1] === req.key);
      if (after.length !== before.length || !entry || entry[2]['bdsk-file-' + n] !== set['bdsk-file-' + n]) {
        throw new Error('The link didn’t come out right, so Linden didn’t save it.');
      }
      return { text: edited, hash: hashOf(edited, req.key) };
    },
  };
  root.liblandeEditCore = core;

  // One change to the reading list (also made on the page while offline).
  function applyReadingOp(d, req, now) {
    const find = k => d.items.find(x => x.key === k);
    if (req.op === 'seed') {
      if (!d.seeded) (req.keys || []).forEach(k => { if (!find(k)) d.items.push({ key: k, list: 'later', added: now }); });
      d.seeded = true;
    } else if (req.op === 'add') {
      const x = find(req.key);
      if (x) x.list = req.list || x.list;
      else d.items.push({ key: req.key, list: req.list || 'next', added: req.added || now });
      if (req.undone) d.done = (d.done || []).filter(y => y.key !== req.key);
    } else if (req.op === 'move') {
      const x = find(req.key);
      if (x) x.list = req.list;
    } else if (req.op === 'remove' || req.op === 'done') {
      d.items = d.items.filter(x => x.key !== req.key);
      if (req.op === 'done') d.done = [{ key: req.key, at: now }].concat(d.done || []).slice(0, 200);
    }
  }
  root.liblandeReadingOp = applyReadingOp;

  function makeEdits(io) {
    const B = io.builder;
    // (Files reached only through the storage: builder.js.)
    const S = B.storage;
    const meta = (id, fields) => B.meta(id, fields);

    // One change at a time on this device.
    let chain = Promise.resolve();
    const serial = fn => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };

    /* -------------------------------------------- files */
    async function subFolder(parentId, name, create) {
      const f = await B.named(parentId, name, 'id,name', true);
      if (f || !create) return f || null;
      return S.mkdir(parentId, name);
    }
    async function settings() { return B.settings(false); }
    const mainBibId = async () => {
      const s = await settings();
      if (!s || !s.bibId) throw new Error('Linden isn’t set up yet.');
      return s.bibId;
    };
    async function inboxFile(create) {
      const folder = await subFolder(await B.dataFolder(), INBOX_FOLDER, create);
      if (!folder) return null;
      const f = await B.named(folder.id, INBOX_FILE, 'id');
      if (f || !create) return f ? f.id : null;
      const made = await B.writeFile(folder.id, INBOX_FILE, '%% LibLande inbox: publications added in Linden.\n' +
        '%% To move them into your library, open this file in your BibTeX app and drag them in.\n\n', 'text/plain');
      return made.id;
    }

    // The .bib's text as it is now, with what's known about the file then.
    // (The text of the last version read or written here is kept, so it
    // isn't downloaded again.)
    async function read(id) {
      const m = await meta(id, 'id,name,modifiedTime,mimeType,size,parents');
      const text = await B.textAt(id, m.modifiedTime);
      if (B.notUtf8 && B.notUtf8(id)) throw new Error(m.name + ' isn\u2019t saved as UTF-8 (Unicode), so Linden didn\u2019t change it: its accented letters would have been garbled. Save it as Unicode (UTF-8) in the app you edit it in, then try again.');
      return { m, text };
    }
    // A copy in LibLande/Backups named with the time. Throws if the copy
    // fails, so nothing is written without a backup. Returns the folder,
    // for pruneBackups once the change is written.
    async function backup(m, when) {
      const folder = await subFolder(await B.dataFolder(), BACKUP_FOLDER, true);
      const base = m.name.replace(/\.bib$/i, '');
      const copy = await S.copy(m.id, folder.id, base + ' ' + (when || fileTime()) + '.bib', 'id,size');
      if (!copy || String(copy.size) !== String(m.size)) throw new Error('Linden couldn’t make a backup copy, so it didn’t save.');
      return Object.assign({}, folder, { copyId: copy.id });
    }
    // Which copies of the file are kept: the newest KEEP_RECENT, then the
    // newest of each day for KEEP_DAYS days, then of each week for
    // KEEP_WEEKS weeks (at most about 36 copies, reaching back some three
    // months); the rest go to Drive's trash. Ages are from the time in each
    // copy's name. (Only its own copies: "Test Library 2026-..." is a copy
    // of Test Library, "Test Library 2 2026-..." isn't.)
    async function pruneBackups(m, folder, now) {
      const base = m.name.replace(/\.bib$/i, '');
      const all = (await S.children(folder.id, { nameContains: base, fields: 'id,name', order: 'createdTime desc' }))
        .map(f => ({ f, when: backupTime(f.name, base) })).filter(x => x.when != null).sort((a, b) => b.when - a.when);
      const old = backupsToTrash(all.map(x => x.when), now || Date.now());
      for (const i of old) await S.trash(all[i].f.id);
    }
    async function writeText(m, text) {
      // (The time it was read at: a storage that can, Dropbox, refuses it
      // (412) if the file changed since, however soon before.)
      const saved = await S.replace(m.id, new Blob([text]), (m.mimeType || 'text/plain') + '; charset=UTF-8', 'id,modifiedTime,size', m.modifiedTime);
      B.remember(m.id, saved.modifiedTime, text);
      return saved;
    }
    // Change a file: change(text, m) returns {text, ...} (or null to leave
    // the file be), and optionally undo() for what it did besides. If the
    // file changed while this ran, its side effects are undone and it runs
    // again on the new text; after 3 tries, nothing is saved.
    // step(what), if given, hears each step as it starts.
    // (early: the backup is made while the change is worked out, for one that
    // does nothing but that; let go again if there's nothing to save.)
    async function changeFile(id, change, when, step, early) {
      step = step || (() => {});
      for (let attempt = 0; attempt < 3; attempt++) {
        step('Reading your .bib file');
        const { m, text } = await read(id);
        step('Making the changes');
        const copying = early ? backup(m, when).then(folder => ({ folder }), error => ({ error })) : null;
        const unused = () => { if (copying) copying.then(c => c.folder && S.trash(c.folder.copyId)).catch(() => {}); };
        let out;
        try { out = await change(text, m); } catch (e) { unused(); throw e; }
        if (!out || out.text == null || out.text === text) unused();
        if (!out || out.text == null || out.text === text) return Object.assign({ m }, out || {});
        // (Kept small, if that's chosen: whatever bookmarks another app put
        // back taken out as this is saved.)
        try {
          const st = await settings();
          if (st && st.smallBib && st.bibId === id) { const slim = await run('slim', out.text); if (slim.text) out.text = slim.text; }
        } catch (e) { console.warn('Keeping the .bib small:', e.message); }
        // (The backup first, then the check right before writing, so a
        // change made meanwhile, as by BibDesk, has as little time as can
        // be to slip in between and be overwritten.)
        let folder;
        try {
          step('Making a backup copy');
          if (copying) { const c = await copying; if (c.error) throw c.error; folder = c.folder; } else folder = await backup(m, when);
        } catch (e) {
          if (out.undo) await out.undo();
          throw e;
        }
        step('Checking it wasn\u2019t changed meanwhile');
        const now = await meta(id, 'modifiedTime');
        if (now.modifiedTime !== m.modifiedTime) { if (out.undo) await out.undo(); continue; }
        let saved;
        try {
          step('Saving to Google Drive');
          saved = await writeText(m, out.text);
        } catch (e) {
          // (Changed since it was read, as the storage found: done again.)
          if (e.status === 412) { if (out.undo) await out.undo(); continue; }
          // (No answer, or a server's error: perhaps it was saved all the
          // same. The file read again: if it's now just this text, it was.
          // If that can't be told, nothing's undone (a PDF filed with no
          // entry linking it is harmless; an entry linking a PDF put back
          // isn't), and the error says it's unsure.)
          const unclear = e.offline || e.noAnswer || (e.status >= 500) || (e && e.name === 'TypeError');
          if (!unclear) { if (out.undo) await out.undo(); throw e; }
          let made = null, known = false;
          try {
            const after = await meta(id, 'id,modifiedTime,size');
            known = true;
            if (after.modifiedTime !== m.modifiedTime && await B.text(id) === out.text) made = after;
          } catch (e2) { known = false; }
          if (!made) {
            if (known) { if (out.undo) await out.undo(); throw e; }
            const u = new Error('Google Drive didn\u2019t answer, so Linden can\u2019t tell whether your change was saved. Tap Refresh in a moment to see.');
            u.unsure = true; u.offline = true;
            throw u;
          }
          B.remember(m.id, made.modifiedTime, out.text);
          saved = made;
        }
        // (Not waited for: the save is done, and the first pruning under
        // the new rule can move many copies to the trash.)
        pruneBackups(m, folder).catch(e => console.warn('Pruning backups:', e.message));
        return Object.assign(out, { m, saved, stamp: Date.parse(saved.modifiedTime) });
      }
      throw new Error(BUSY);
    }
    // The same for Linden's own JSON files (the reading
    // list): change(value) changes it in place, or returns false to leave it.
    async function changeJson(name, blank, change) {
      const folder = await B.dataFolder();
      for (let attempt = 0; attempt < 3; attempt++) {
        const f = await B.named(folder, name, 'id,modifiedTime');
        let value = blank();
        // (A file that can't be read stops the change: written over, it
        // would lose what's in it. Only one that isn't JSON counts as blank.)
        if (f) { const raw = await B.text(f.id); try { value = Object.assign(blank(), JSON.parse(raw)); } catch (e) { /* as blank */ } }
        const result = await change(value);
        if (result === false) return value;
        if (f) {
          const now = await meta(f.id, 'modifiedTime');
          if (now.modifiedTime !== f.modifiedTime) continue;
        }
        await B.writeFile(folder, name, JSON.stringify(value), 'application/json');
        return value;
      }
      throw new Error(BUSY);
    }
    const blankReading = () => ({ items: [], done: [], seeded: false, syncedKeys: null });
    const readingOut = d => ({ items: d.items || [], done: d.done || [], seeded: !!d.seeded, syncedKeys: d.syncedKeys || null });

    /* -------------------------------------------- PDFs */
    // Move an uploaded PDF into the papers folder under the name AutoFile
    // would give it (as Code.gs's filePdf_). Returns {relPath, info, undo}.
    // avoid: folders the .bib names that Linden can't see (paths from
    // the .bib's folder; limited access), never made again.
    async function filePdf(bibMeta, uploadId, fields, prefix, avoid) {
      const segs = String(prefix || 'Papers').split('/').filter(Boolean);
      if (segs.some(s => s === '..' || s === '.')) throw new Error('Linden can only file PDFs in a folder inside the one that holds your .bib file.');
      let rootId = bibMeta.parents && bibMeta.parents[0];
      if (!rootId) throw new Error('Linden can’t see the folder that holds your .bib file.');
      for (const s of segs) rootId = (await subFolder(rootId, s, true)).id;
      const name = autoFileName_(fields);
      const blocked = (avoid || []).some(p => {
        const parts = String(p).split('/'), last = parts.pop();
        return parts.join('/') === segs.join('/') && folderKey(last) === folderKey(name.folder);
      });
      const folder = await authorFolder(rootId, name.folder, blocked);
      const taken = {};
      const there = await S.children(folder.id, { fields: 'id,name' });
      there.forEach(f => { if (f.id !== uploadId) taken[f.name.normalize('NFC')] = true; });
      const file = await meta(uploadId, 'id,name,parents');
      const ext = ((/\.[A-Za-z0-9]{1,5}$/.exec(file.name) || ['.pdf'])[0]).toLowerCase();
      let fileName = null;
      for (let k = 0; k < 100 && !fileName; k++) {
        const candidate = name.base + ', ' + (k < 10 ? '0' : '') + k + ext;
        if (!taken[candidate.normalize('NFC')]) fileName = candidate;
      }
      if (!fileName) throw new Error('The folder ' + folder.name + ' already has 100 files named “' + name.base + '”.');
      const oldParent = file.parents && file.parents[0], oldName = file.name;
      // (There already: filed before, and the link not made.)
      if (oldParent !== folder.id || oldName !== fileName) await S.move(file.id, folder.id, oldParent, fileName);
      const relPath = segs.concat([folder.name, fileName]).join('/');
      return {
        relPath,
        info: { n: fileName, p: relPath, id: file.id },
        folderPath: segs.concat([folder.name]).join('/'),
        folderId: folder.id,
        undo: async () => {
          try { await S.move(file.id, oldParent || null, oldParent ? folder.id : null, oldName); } catch (e) { /* leave it filed */ }
        },
      };
    }
    // The author folder, reusing one whose name differs only in accents or
    // punctuation (BibDesk sometimes wrote "Ogmen.H" for "Öǧmen.H").
    // (Folder names compared without accents or punctuation: BibDesk
    // sometimes wrote "Ogmen.H" for a name with accents.)
    const folderKey = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9.-]/g, '').toLowerCase();
    // The author folder, reusing one whose name differs only in accents or
    // punctuation. blocked: one with that name is there but Linden can't
    // see it (limited access, a folder BibDesk made later): not made a
    // second time; it says so, and which (e.unseenFolder).
    async function authorFolder(parentId, name, blocked) {
      const exact = await B.named(parentId, name, 'id,name', true);
      if (exact) return exact;
      const want = folderKey(name);
      const hit = (await S.children(parentId, { folders: true, fields: 'id,name' })).find(f => folderKey(f.name) === want);
      if (hit) return hit;
      if (blocked) {
        const e = new Error('Your papers folder has a folder \u201c' + name + '\u201d that Linden hasn\u2019t been given yet (made later, by another app). Add papers, choose that folder, then try again.');
        e.unseenFolder = name;
        throw e;
      }
      return subFolder(parentId, name, true);
    }
    const bdskValue = relPath => bytesToB64(bdskFileBytes_(relPath));

    // The text work (reading the .bib, editing, checking): in the worker
    // (build-worker.js), so the page doesn't freeze, or here without one.
    let worker = null, seq = 0, lastSent = null;
    const WORKER_WAIT = 60 * 1000;
    const calls = {};
    function run(name, ...args) {
      if (typeof Worker === 'function' && root.LIBLANDE_BUILD_WORKER !== false) {
        try {
          if (!worker) {
            worker = new Worker('build-worker.js');
            worker.onmessage = ev => {
              const c = calls[ev.data.id];
              if (!c) return;
              delete calls[ev.data.id];
              if (ev.data.error) { lastSent = null; c.reject(new Error(ev.data.error)); return; }
              const res = ev.data.result;
              // (What the worker keeps now, if no other call has gone to it
              // since: see build-worker.js.)
              if (res && typeof res.text === 'string' && !Object.keys(calls).length) lastSent = res.text;
              else if (Object.keys(calls).length) lastSent = null;
              c.resolve(res);
            };
            worker.onerror = ev => {
              Object.keys(calls).forEach(k => { calls[k].reject(new Error(ev.message || 'Linden couldn’t read the .bib file.')); delete calls[k]; });
              worker = null; lastSent = null;
            };
          }
          const id = ++seq, w = worker;
          return new Promise((resolve, reject) => {
            // (A worker that never answers, as one can when an iPad puts
            // Linden to sleep: given up, and the work done here instead.)
            const timer = setTimeout(() => {
              if (!calls[id]) return;
              delete calls[id];
              if (worker === w) { try { w.terminate(); } catch (e) { /* gone */ } worker = null; lastSent = null; }
              Promise.resolve().then(() => core[name](...args)).then(resolve, reject);
            }, WORKER_WAIT);
            calls[id] = { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } };
            // (The text the worker has already: not sent again.)
            const same = typeof args[0] === 'string' && args[0] === lastSent;
            if (!same && typeof args[0] === 'string') lastSent = args[0];
            w.postMessage(same ? { id, call: name, args: [null].concat(args.slice(1)), same: true } : { id, call: name, args });
          });
        } catch (e) { /* no worker: here */ }
      }
      return Promise.resolve().then(() => core[name](...args));
    }

    /* -------------------------------------------- the functions */
    const F = {};

    // The .bib downloaded ahead (while a PDF uploads, say), so the change
    // that follows needn't wait for it.
    F.prefetch = async () => { await read(await mainBibId()); };

    // Save changes to one entry (as Code.gs's saveEntry).
    // An ampersand in a text field written as BibTeX wants it, \& (a bare
    // & stops LaTeX: "Misplaced alignment tab"), as BibDesk writes it, and
    // shows it, as &. Not in links, DOIs, file paths and such. One already
    // escaped (\& or BibDesk's \{&}) is left as it is.
    const TEX_TEXT = /^(title|subtitle|shorttitle|booktitle|journal|publisher|series|school|institution|organization|address|abstract|annote|note|howpublished|edition|type)$/i;
    const texSafe = fields => {
      Object.keys(fields || {}).forEach(n => {
        if (TEX_TEXT.test(n) && typeof fields[n] === 'string') fields[n] = fields[n].replace(/(?<!\\)(?<!\\\{)&/g, '\\&');
      });
      return fields;
    };

    F.saveEntry = req => serial(async () => {
      req = Object.assign({}, req, { set: texSafe(Object.assign({}, req.set || {})) });
      const id = req.where === 'inbox' ? await inboxFile(false) : await mainBibId();
      if (!id) throw new Error('Linden couldn’t find the file to edit.');
      const out = await changeFile(id, async (text, m) => run('saveEntry', text, req, m.name, req.where !== 'inbox' ? Date.parse(m.modifiedTime) : null), req.backupName, null, true);
      if (!out.text) return { stamp: Date.parse(out.m.modifiedTime), unchanged: true, hash: out.hash, already: !!out.already };
      return { stamp: out.stamp, hash: out.hash, groupsHash: out.groupsHash };
    });

    // A filed PDF, told to the build, so it needn't look for it in Drive.
    const noteFiled = filed => { try { B.noteFile(filed.relPath, filed.info.id, filed.folderPath, filed.folderId); } catch (e) { /* found by the build */ } };

    // Add a publication to the main .bib, filing its PDF first (as
    // Code.gs's addToMain).
    F.addToMain = req => serial(async () => {
      let filed = null;
      const out = await changeFile(await mainBibId(), async (text, m) => {
        if (await run('hasKey', text, req.key)) {
          if (await run('addedAlready', text, req.key, req.now, texSafe(Object.assign({}, req.fields)).title)) return { text: null, already: true, hash: await run('hashOf', text, req.key) };
          throw new Error('Your library already has a publication with the cite key ' + req.key + '.');
        }
        const fields = texSafe(Object.assign({}, req.fields));
        fields['date-added'] = fields['date-modified'] = req.now;
        filed = req.uploadId ? await filePdf(m, req.uploadId, fields, req.prefix, req.avoid) : null;
        try {
          if (filed) fields['bdsk-file-1'] = bdskValue(filed.relPath);
          return Object.assign(await run('addToMain', text, req.type, req.key, fields, req.groups || []), { undo: filed ? filed.undo : null });
        } catch (e) {
          if (filed) await filed.undo();
          throw e;
        }
      }, req.backupName, null, true);
      if (filed) noteFiled(filed);
      return { key: req.key, hash: out.hash, gh: out.gh || null, file: filed && filed.info, already: !!out.already };
    });

    // Link an uploaded PDF to a publication in the main .bib (as Code.gs's
    // attachPdf). With replace, it takes the place of the first linked
    // file, which goes to the Drive trash.
    F.attachPdf = req => serial(async () => {
      let filed = null, nums = [], already = null;
      const out = await changeFile(await mainBibId(), async (text, m) => {
        const pre = await run('attachPrepare', text, req);
        nums = pre.nums;
        // (Perhaps done before, its answer lost: not filed or linked twice.)
        if (req.again) {
          const f = await meta(req.uploadId, 'id,name');
          const rel = pre.linked.find(p => p && p.split('/').pop().normalize('NFC') === f.name.normalize('NFC'));
          if (rel) { already = { n: f.name, p: rel, id: f.id }; return { text: null, hash: pre.hash }; }
        }
        filed = await filePdf(m, req.uploadId, pre.fields, req.prefix, req.avoid);
        try {
          return Object.assign(await run('attachEdit', text, req, pre.n, bdskValue(filed.relPath)), { undo: filed.undo });
        } catch (e) {
          await filed.undo();
          throw e;
        }
      }, req.backupName, null, true);
      if (filed) noteFiled(filed);
      let trash = null;
      if (req.replace && req.replaceId) {
        try {
          const d = already && await B.readJson(await B.dataFolder(), TRASH_FILE);
          if (d && Object.values(d.items || {}).some(x => (x.files || []).some(g => g.id === req.replaceId))) return { hash: out.hash, file: already, replaced: true, trash: d };
          const f = await toTrash(req.replaceId);
          trash = await trashNote({ id: trashId(), kind: 'pdf', key: req.key, files: [f], title: req.title || f.n, who: req.who || '', year: req.year || '', deletedAt: Date.now() });
        } catch (e) { try { await S.trash(req.replaceId); } catch (e2) { /* already gone */ } }
      }
      return { hash: out.hash, file: already || filed.info, replaced: !!(req.replace && nums.length), trash };
    });
    // The .bib made smaller now (slimBib_ in Build.gs), backed up first as
    // for any change. Answers with its size before and after.
    F.slimBib = req => serial(async () => {
      const out = await changeFile(await mainBibId(), text => run('slim', text, true), req && req.backupName);
      const was = Number(out.m.size) || 0;
      return { was, now: out.saved ? Number(out.saved.size) || 0 : was, stamp: out.stamp || null };
    });

    /* -------------------------------------------- the Trash */
    // What's deleted in Linden (a publication, an Inbox item, a PDF
    // replaced by Attach) is kept 45 days: its files moved to
    // LibLande/Trash, a note of it in LibLande/trash.json ({items: {id:
    // {id, kind, deletedAt, title, who, year, ...}}}), so it can be put
    // back. After 45 days (looked at when Linden opens), its files go to
    // Drive's own trash and the note goes.
    const TRASH_FILE = 'trash.json', TRASH_FOLDER = 'Trash', TRASH_DAYS = 45;
    const blankTrash = () => ({ v: 1, items: {} });
    const trashFolder = async () => subFolder(await B.dataFolder(), TRASH_FOLDER, true);
    const trashId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    // (A file into the Trash folder, its folder noted to put it back.)
    async function toTrash(fileId) {
      const f = await meta(fileId, 'id,name,parents');
      const tf = await trashFolder(), from = (f.parents || [])[0] || null;
      if (from !== tf.id) await S.move(fileId, tf.id, from, f.name);
      return { id: fileId, n: f.name, from };
    }
    async function fromTrash(file, to) {
      const tf = await trashFolder();
      const dest = to || file.from;
      if (!dest) throw new Error('Linden doesn\u2019t know where ' + file.n + ' was.');
      await S.move(file.id, dest, tf.id, file.n);
    }
    async function trashNote(item) {
      const d = await changeJson(TRASH_FILE, blankTrash, d => { d.items = d.items || {}; d.items[item.id] = item; });
      return d;
    }
    async function trashForget(ids) {
      return changeJson(TRASH_FILE, blankTrash, d => { d.items = d.items || {}; let n = 0; ids.forEach(id => { if (d.items[id]) { delete d.items[id]; n++; } }); if (!n) return false; });
    }
    // The Trash, with what's been there 45 days let go first.
    F.getTrash = () => serial(async () => {
      const folder = await B.dataFolder();
      const d = (folder && await B.readJson(folder, TRASH_FILE)) || blankTrash();
      // (Not one with no time noted; and a day's margin, for a device's clock running ahead.)
      const old = Object.values(d.items || {}).filter(x => x.deletedAt > 0 && Date.now() - x.deletedAt > (TRASH_DAYS + 1) * 86400000);
      if (!old.length) return d;
      for (const x of old) for (const f of x.files || []) { try { await S.trash(f.id); } catch (e) { /* gone already */ } }
      return trashForget(old.map(x => x.id));
    });
    // A publication to the Trash: out of the .bib and the reading list, its
    // PDFs into LibLande/Trash.
    // (Its note, with the entry as written, goes into trash.json first: if
    // anything after fails, it's still there to restore. Taken out again if
    // the .bib isn't written.)
    F.trashEntry = req => serial(async () => {
      const bibId = await mainBibId();
      const pre = await run('trashEntry', await B.text(bibId), req.key, req.expectHash || null);
      const item = { id: trashId(), kind: 'pub', key: req.key, entry: pre.entry, groups: pre.groups || [], rl: null, files: [],
        title: req.title || '', who: req.who || '', year: req.year || '', deletedAt: Date.now(), dev: req.dev || '' };
      await trashNote(item);
      let out;
      try {
        out = await changeFile(bibId, text => run('trashEntry', text, req.key, req.expectHash || null), req.backupName);
      } catch (e) { if (!e.unsure) { try { await trashForget([item.id]); } catch (e2) { /* left: it can be deleted */ } } throw e; }
      // (As written now, in case it changed between the two reads.)
      if (out.entry) { item.entry = out.entry; item.groups = out.groups || []; }
      let reading = null;
      try {
        reading = await changeJson(READING_FILE, blankReading, d => {
          const i = d.items.findIndex(x => x.key === req.key);
          if (i < 0) return false;
          item.rl = d.items.splice(i, 1)[0];
        });
      } catch (e) { /* stays on the list: dropped there when it's not found */ }
      for (const f of req.files || []) { if (!f.id) continue; try { item.files.push(Object.assign(await toTrash(f.id), { p: f.p || '' })); } catch (e) { /* left where it is */ } }
      let trash = null;
      try { trash = await trashNote(item); } catch (e) { /* the first note stands */ }
      return { item, trash, stamp: out.stamp || null, gh: out.gh || null, reading: reading ? readingOut(reading) : null };
    });
    // Back from the Trash: the entry (with newKey, if its key's taken),
    // its groups, its place on the reading list, its PDFs where they were.
    F.restoreEntry = req => serial(async () => {
      const d = (await B.readJson(await B.dataFolder(), TRASH_FILE)) || blankTrash();
      const item = (d.items || {})[req.id];
      if (!item || item.kind !== 'pub') throw new Error('That isn\u2019t in the Trash any more.');
      const out = await changeFile(await mainBibId(), text => run('restoreEntry', text, item.entry, item.key, item.groups || [], req.newKey || null), req.backupName);
      const stuck = [];
      for (const f of item.files || []) { try { await fromTrash(f); } catch (e) { stuck.push(f); } }
      let reading = null;
      try {
        if (item.rl) reading = await changeJson(READING_FILE, blankReading, r => { if (r.items.some(x => x.key === out.key)) return false; r.items.push(Object.assign({}, item.rl, { key: out.key })); });
      } catch (e) { /* not back on the list */ }
      let trash = null;
      try {
        trash = stuck.length
          ? await trashNote(Object.assign({}, item, { kind: 'pdf', key: out.key, files: stuck, entry: undefined, groups: undefined, rl: undefined, title: (item.title || '') + ' (its PDF)' }))
          : await trashForget([item.id]);
      } catch (e) { trash = null; }
      return { key: out.key, hash: out.hash, gh: out.gh || null, stamp: out.stamp || null, item, trash, stuck: stuck.length, reading: reading ? readingOut(reading) : null };
    });
    // Something else to the Trash (an Inbox item, with its PDF; a replaced
    // PDF): its file moved, and noted.
    F.trashThing = req => serial(async () => {
      const files = [];
      for (const f of req.files || []) { if (!f.id) continue; try { files.push(await toTrash(f.id)); } catch (e) { /* left */ } }
      const item = Object.assign({}, req.item || {}, { id: trashId(), kind: req.kind, files, deletedAt: Date.now() });
      return { item, trash: await trashNote(item) };
    });
    // Its files back (to where they were, or to `to`), and its note gone.
    F.untrashThing = req => serial(async () => {
      const d = (await B.readJson(await B.dataFolder(), TRASH_FILE)) || blankTrash();
      const item = (d.items || {})[req.id];
      if (!item) throw new Error('That isn\u2019t in the Trash any more.');
      for (const f of item.files || []) await fromTrash(f, req.to || null);
      return { item, trash: req.keepNote ? d : await trashForget([item.id]) };
    });
    F.forgetTrash = req => serial(async () => trashForget(req.ids || []));
    // The Inbox (LibLande/inbox.json): each item kept at its latest change;
    // written only if the file hasn't changed since it was read (else read
    // again), so two devices adding at once both stay.
    const INBOX_JSON = 'inbox.json', blankInbox = () => ({ v: 1, items: {} });
    // (With its stamp, given back next time: not changed since, only the
    // stamp comes, and the file isn't fetched.)
    const readIfNew = async (name, blank, stamp) => {
      const f = await B.named(await B.dataFolder(), name, 'id,modifiedTime');
      if (!f) return blank();
      const now = f.modifiedTime ? f.id + ' ' + f.modifiedTime : '';
      if (now && now === stamp) return { stamp };
      const raw = await B.text(f.id);
      let v = null;
      try { v = JSON.parse(raw); } catch (e) { /* as blank */ }
      return Object.assign(v && typeof v === 'object' ? v : blank(), { stamp: now });
    };
    F.getInbox = stamp => readIfNew(INBOX_JSON, blankInbox, stamp);
    F.putInbox = req => serial(async () => changeJson(INBOX_JSON, blankInbox, d => {
      d.items = d.items || {};
      let n = 0;
      Object.entries((req && req.items) || {}).forEach(([id, x]) => { if (x && (!d.items[id] || (d.items[id].at || 0) < (x.at || 0))) { d.items[id] = x; n++; } });
      if (!n) return false;
      d.at = Date.now();
    }));
    // Reviews (LibLande/reviews.json: drafts you review, see app/reviews.js):
    // each draft and each group kept at its latest change, as the Inbox.
    const REVIEWS_JSON = 'reviews.json', blankReviews = () => ({ v: 1, items: {}, groups: {} });
    F.getReviews = stamp => readIfNew(REVIEWS_JSON, blankReviews, stamp);
    F.putReviews = req => serial(async () => changeJson(REVIEWS_JSON, blankReviews, d => {
      let n = 0;
      ['items', 'groups', 'prefs'].forEach(k => {
        if (!req || !req[k]) return;
        d[k] = d[k] || {};
        Object.entries((req && req[k]) || {}).forEach(([id, x]) => { if (x && (!d[k][id] || (d[k][id].at || 0) < (x.at || 0))) { d[k][id] = x; n++; } });
      });
      if (!n) return false;
      d.at = Date.now();
    }));
    // Deleted for good: its files to Drive's trash, its note gone.
    F.deleteFromTrash = req => serial(async () => {
      const d = (await B.readJson(await B.dataFolder(), TRASH_FILE)) || blankTrash();
      // (Only what was shown and asked about: not anything added since, elsewhere.)
      const ids = (req.ids || []).filter(id => (d.items || {})[id]);
      for (const id of ids) for (const f of ((d.items || {})[id] || {}).files || []) { try { await S.trash(f.id); } catch (e) { /* gone */ } }
      return trashForget(ids);
    });

    // A new static group, made in the sidebar (as Code.gs's createGroup).
    F.createGroup = req => serial(async () => {
      const name = String((req && req.name) || '').trim();
      if (!name || name.length > 120 || /[\r\n]/.test(name)) throw new Error('Give the group a name: one line, up to 120 characters.');
      const keys = (Array.isArray(req.keys) ? req.keys : req.key ? [req.key] : []).map(String).filter((k, i, a) => a.indexOf(k) === i);
      const id = await mainBibId();
      const out = await changeFile(id, (text, m) => run('createGroup', text, name, keys, req.modified || null, m.name), req.backupName);
      return { gh: out.gh, stamp: out.stamp, hashes: out.hashes };
    });

    // One renamed, deleted or put back, from its ⋯ in the sidebar.
    F.changeGroup = req => serial(async () => {
      const out = await changeFile(await mainBibId(), text => run('changeGroup', text, req), req.backupName);
      return { gh: out.gh, stamp: out.stamp, dict: out.dict, index: out.index };
    });

    /* -------------------------------------------- the reading list */
    // Several reading-list changes at once (as Code.gs's readingOps):
    // papers added or taken off also go into, or out of, the BibDesk group
    // "★ Reading List", in the .bib.
    F.readingOps = req => serial(async () => {
      let add = [], remove = [];
      const now = Date.now();
      let d = await changeJson(READING_FILE, blankReading, d => {
        const before = new Set(d.items.map(x => x.key));
        (req.ops || []).forEach(op => applyReadingOp(d, op, now));
        const after = new Set(d.items.map(x => x.key));
        add = Array.from(after).filter(k => !before.has(k)).concat(req.push || []);
        remove = Array.from(before).filter(k => !after.has(k)).concat(req.pull || []);
        // (A change before whose group step didn't happen (the connection
        // lost between): kept here until it's done, then done with this.
        // Only its own keys: what BibDesk changes isn't touched.)
        const was = d.groupPending || { add: [], remove: [] };
        add = add.concat(was.add.filter(k => after.has(k) && add.indexOf(k) < 0 && remove.indexOf(k) < 0));
        remove = remove.concat(was.remove.filter(k => !after.has(k) && remove.indexOf(k) < 0 && add.indexOf(k) < 0));
        d.groupPending = add.length || remove.length ? { add, remove } : null;
      });
      const out = add.length || remove.length ? await syncReadingGroup(add, remove, req) : {};
      d = await changeJson(READING_FILE, blankReading, x => { if (out.groupKeys) x.syncedKeys = out.groupKeys; if (!x.groupPending && !out.groupKeys) return false; x.groupPending = null; });
      out.reading = readingOut(d);
      return out;
    });
    async function syncReadingGroup(add, remove, req) {
      const name = (await settings()).readingGroup || READING_GROUP;
      const out = await changeFile(await mainBibId(), text => run('readingGroup', text, name, add, remove), req.backupName);
      if (!out.text) return {};
      return { gh: out.gh, groupKeys: out.groupKeys, group: name };
    }
    // After each build: changes made to the group in BibDesk come into the
    // list (as Code.gs's reconcileReading_).
    F.reconcileReading = groups => serial(async () => {
      const g = groups.find(x => x.name === READING_GROUP) || groups.find(x => /reading list/i.test(x.name));
      if (!g) return;
      if ((await settings()).readingGroup !== g.name) await B.updateSettings(s => { s.readingGroup = g.name; });
      await changeJson(READING_FILE, blankReading, d => {
        const inGroup = new Set(g.keys), synced = new Set(d.syncedKeys || []), first = !d.syncedKeys;
        let changed = false;
        const now = Date.now();
        const finished = new Set(first ? (d.done || []).map(x => x.key) : []);
        g.keys.forEach(k => {
          if (!synced.has(k) && !finished.has(k) && !d.items.some(x => x.key === k)) { d.items.push({ key: k, list: 'later', added: now }); changed = true; }
        });
        if (!first) {
          const before = d.items.length;
          d.items = d.items.filter(x => inGroup.has(x.key) || !synced.has(x.key));
          changed = changed || d.items.length !== before;
        }
        if (!(changed || first || String(d.syncedKeys) !== String(g.keys))) return false;
        d.syncedKeys = g.keys;
        d.seeded = true;
      });
    });

    // Several entries changed in one save (core.saveMany): one backup, one
    // upload.
    F.saveEntries = req => {
      const step = typeof req.onStep === 'function' ? req.onStep : () => {};
      step('Waiting for an earlier change to finish');
      return serial(async () => {
      const items = (req.items || []).map(x => Object.assign({}, x, x.set ? { set: texSafe(Object.assign({}, x.set)) } : {}));
      const adds = (req.adds || []).map(a => Object.assign({}, a, { fields: texSafe(Object.assign({}, a.fields)) }));
      const out = await changeFile(await mainBibId(), text => run('saveMany', text, items, req.modified, adds, req.removes || []), req.backupName, step, true);
      // (sets: the fields as they were written, a bare & made \&.)
      return { stamp: out.stamp || null, hashes: out.hashes || {}, skipped: out.skipped || [], gh: out.gh || null, sets: Object.fromEntries(items.filter(x => x.set).map(x => [x.key, x.set])) };
      });
    };

    // A new cite key (as Code.gs's renameKey): in the .bib, then the
    // reading list.
    F.renameKey = req => serial(async () => {
      const out = await changeFile(await mainBibId(), text => run('renameKey', text, req), req.backupName);
      const nk = String(req.newKey).trim(), swap = k => (k === req.key ? nk : k);
      const d = await changeJson(READING_FILE, blankReading, d => {
        d.items.forEach(x => { x.key = swap(x.key); });
        (d.done || []).forEach(x => { x.key = swap(x.key); });
        if (d.syncedKeys) d.syncedKeys = d.syncedKeys.map(swap);
      });
      return { hash: out.hash, gh: out.gh, stamp: out.stamp, reading: readingOut(d) };
    });

    /* -------------------------------------------- libraries */
    // Another library: its .bib (and papers folder) go in settings.json,
    // with the ones used before, to switch back to. Each library keeps its
    // own reading list: the one in use is put aside (reading-list <bib
    // id>.json) and the other's comes back. The library built from the old
    // .bib goes to the trash, to be built again from the new one.
    const shelved = id => 'reading-list ' + id + '.json';
    F.useLibrary = req => serial(async () => {
      const bibId = req.bibId, papersId = req.papersId || '';
      const bib = await meta(bibId, 'id,name');
      const s = (await B.settings(true)) || {};
      const folder = await B.dataFolder(true);
      const other = s.bibId && s.bibId !== bibId;
      let oldName = '';
      if (other) {
        const cur = await B.readJson(folder, READING_FILE);
        if (cur) await B.writeFile(folder, shelved(s.bibId), JSON.stringify(cur), 'application/json');
        const back = await B.readJson(folder, shelved(bibId));
        await B.writeFile(folder, READING_FILE, JSON.stringify(back || blankReading()), 'application/json');
        try { oldName = (await meta(s.bibId, 'name')).name; } catch (e) { oldName = ((s.libraries || []).find(l => l.bibId === s.bibId) || {}).name || ''; }
      }
      // (In a steady order: the first time, the one in use, then new ones
      // at the end. Switching doesn't move them.)
      await B.updateSettings(x => {
        const list = (x.libraries || []).slice();
        const put = l => { const i = list.findIndex(y => y.bibId === l.bibId); if (i < 0) list.push(l); else list[i] = Object.assign({}, list[i], l); };
        if (other) put(Object.assign({ bibId: x.bibId, papersId: x.papersId || '' }, oldName ? { name: oldName } : {}));
        put({ bibId, papersId, name: bib.name });
        x.libraries = list.slice(0, 20);
        if (other) x.readingGroup = '';
        x.bibId = bibId;
        x.papersId = papersId;
      });
      if (other || (s.papersId || '') !== papersId) {
        const old = await B.named(folder, 'library.json.gz', 'id');
        if (old) await S.trash(old.id);
      }
      return { name: bib.name };
    });
    // A library taken off the list (not the one open). Its folder and
    // files stay in Google Drive, and its reading list, put aside, comes
    // back if it's added again.
    F.forgetLibrary = req => serial(async () => {
      const s = (await B.settings(true)) || {};
      if (!req.bibId || req.bibId === s.bibId) throw new Error('That\u2019s the library you have open. Switch to another first.');
      await B.updateSettings(x => { x.libraries = (x.libraries || []).filter(l => l.bibId !== req.bibId); });
      return {};
    });
    // A new library: a folder in My Drive (named as asked, or with a number
    // if that's taken) with an empty .bib in it, BibDesk's way, then used.
    // parent: the folder it goes in (chosen at setup); none, the top.
    async function libraryFolder(asked, parent) {
      const base = String(asked || '').replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'New library';
      const at = parent || S.root;
      let name = base, n = 2;
      while (await B.named(at, name, 'id', true)) name = base + ' ' + n++;
      const folder = await S.mkdir(at, name);
      const text = '%% This BibTeX bibliography file was created using Linden.\n%% Created ' + new Date().toISOString().slice(0, 10) + '\n\n%% Saved with string encoding Unicode (UTF-8) \n\n';
      const bib = await B.writeFile(folder.id, name + '.bib', text, 'text/plain');
      // (Its papers in a folder of their own, beside the .bib.)
      const papers = await subFolder(folder.id, 'Papers', true);
      return { name, folderId: folder.id, bibId: bib.id, papersId: papers.id };
    }
    F.createLibrary = async req => {
      const made = await libraryFolder(req.name, req.parent);
      await F.useLibrary({ bibId: made.bibId, papersId: made.papersId });
      return made;
    };
    // A new library from another program's .bib (Zotero's export, with its
    // files): a folder as above, each linked file uploaded and filed in
    // Papers the way AutoFile would, the entries linked to them BibDesk's
    // way (bdsk-file-N, in place of `file`) and given today's date added if
    // they have none; then used. Everything made goes to the Drive trash if
    // it fails partway.
    // req: {name, bibText, files: [{path (from the .bib's folder), file}],
    // now (BibDesk's time), onProgress(done, total)}.
    // Or, with PDFs matched to its references (app/pdfmatch.js): links,
    // [{key, file, name}], what goes with what, in place of its own links;
    // and adds, [{type, key, fields}], works to put in with them.
    F.importPlan = text => run('importPlan', text);
    F.importLibrary = async req => {
      let text = String(req.bibText || '').replace(/^\uFEFF/, '');
      if (!/@\w+\s*\{/.test(text)) throw new Error('That .bib has no publications in it.');
      for (const a of req.adds || []) text = (await run('addToMain', text, a.type, a.key, texSafe(Object.assign({}, a.fields)), [])).text;
      const plan = await run('importPlan', text);
      const norm = p => String(p || '').replace(/\\/g, '/').replace(/^(\.\/)+/, '').normalize('NFC');
      const byPath = new Map(), byName = new Map();
      (req.files || []).forEach(x => {
        const p = norm(x.path), n = p.split('/').pop();
        byPath.set(p, x);
        byName.set(n, byName.has(n) ? null : x);
      });
      // (By its path from the .bib, or else by its name alone, if no other
      // file has it. Web-page snapshots are left out.)
      const local = p => byPath.get(norm(p)) || byName.get(norm(p).split('/').pop()) || null;
      const jobs = [];
      let missing = 0;
      if (req.links) {
        const byKey = new Map(plan.entries.map(e => [e.key, e]));
        req.links.forEach((l, i) => { const e = byKey.get(l.key); if (e) jobs.push({ e, i, x: { path: l.name, file: l.file } }); });
      } else plan.entries.forEach(e => e.paths.forEach((p, i) => {
        if (/\.html?$/i.test(p)) return;
        const x = local(p);
        if (x) jobs.push({ e, i, x }); else missing++;
      }));
      const made = await libraryFolder(req.name, req.parent);
      try {
        const bibMeta = await meta(made.bibId, 'id,name,parents');
        const sets = {};
        plan.entries.forEach(e => {
          const set = {};
          if (!e.added) set['date-added'] = req.now;
          if (!e.modified) set['date-modified'] = req.now;
          if (Object.keys(set).length) sets[e.key] = set;
        });
        // Uploaded three at a time; filed one at a time (as names in a
        // folder are chosen from what's there).
        const queue = jobs.slice(), filedAs = new Map();
        let done = 0, filing = Promise.resolve();
        const fileOne = (id, fields) => { const f = filing.then(() => filePdf(bibMeta, id, fields, 'Papers')); filing = f.catch(() => {}); return f; };
        const progress = () => { try { if (req.onProgress) req.onProgress(done, jobs.length); } catch (e) { /* the page's */ } };
        progress();
        await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
          while (queue.length) {
            const j = queue.shift();
            // (One failed: the others stop too, as it all goes to the trash.)
            try { await uploadOne(j); } catch (e) { queue.length = 0; throw e; }
          }
        }));
        async function uploadOne(j) {
          const name = j.x.file.name || norm(j.x.path).split('/').pop();
          const type = j.x.file.type || (/\.pdf$/i.test(name) ? 'application/pdf' : 'application/octet-stream');
          const up = await S.create(made.folderId, name, j.x.file, type, { mimeType: type, fields: 'id' });
          const filed = await fileOne(up.id, j.e.fields);
          filedAs.set(j, filed.relPath);
          done++;
          progress();
        }
        // (In the order the .bib lists them.)
        jobs.forEach(j => {
          const set = sets[j.e.key] || (sets[j.e.key] = {});
          set.file = '';
          const n = Object.keys(set).filter(k => /^bdsk-file-/.test(k)).length + 1;
          set['bdsk-file-' + n] = bdskValue(filedAs.get(j));
        });
        const out = await run('importApply', text, sets);
        await B.writeFile(made.folderId, made.name + '.bib', out.text, 'text/plain');
        await F.useLibrary({ bibId: made.bibId, papersId: made.papersId });
        return Object.assign(made, { entries: plan.entries.length, files: jobs.length, missing });
      } catch (e) {
        try { await S.trash(made.folderId); } catch (err) { /* left */ }
        throw e;
      }
    };
    // Publications copied from the library in use to another one: their
    // entries as they are (the same cite keys), with today's dates, and
    // their PDFs copied into the other library's papers folder under the
    // names AutoFile would give them. One already there (by cite key) is
    // left out. The copies made are put in the trash if saving fails.
    F.copyToLibrary = req => serial(async () => {
      const s = await settings();
      if (!req.bibId || req.bibId === s.bibId) throw new Error('That\u2019s the library you have open.');
      const src = (await read(s.bibId)).text;
      const tbib = await meta(req.bibId, 'id,name,parents,trashed');
      if (tbib.trashed || !(tbib.parents && tbib.parents[0])) throw new Error('Linden can\u2019t open that library\u2019s .bib file.');
      // (Where its PDFs go: its papers folder, if that's beside the .bib;
      // otherwise Papers there, as AutoFile would.)
      let prefix = 'Papers';
      if (req.papersId) {
        try { const pf = await meta(req.papersId, 'id,name,parents'); if (pf.parents && pf.parents[0] === tbib.parents[0]) prefix = pf.name; } catch (e) { /* Papers */ }
      }
      const there = (await read(req.bibId)).text;
      const skipped = [], ready = [], copies = [];
      try {
        for (const it of req.items || []) {
          if (!(await run('hasKey', src, it.key))) { skipped.push({ key: it.key, reason: 'not in this library' }); continue; }
          if (await run('hasKey', there, it.key)) { skipped.push({ key: it.key, reason: 'already there' }); continue; }
          const info = await run('entryInfo', src, it.key);
          const set = { 'date-added': req.now, 'date-modified': req.now };
          info.files.forEach(n => { set[n] = null; });
          let n = 1;
          for (const id of it.fileIds || []) {
            const c = await S.copy(id, tbib.parents[0], null, 'id');
            copies.push(c.id);
            const filed = await filePdf(tbib, c.id, info.fields, prefix);
            set['bdsk-file-' + n++] = bdskValue(filed.relPath);
          }
          ready.push({ key: it.key, raw: await run('copyOut', src, it.key, set) });
        }
        if (ready.length) {
          await changeFile(req.bibId, async text => {
            const go = [];
            for (const r of ready) if (!(await run('hasKey', text, r.key))) go.push(r);
            return go.length ? run('copyIn', text, go.map(r => r.raw), go.map(r => r.key)) : null;
          }, req.backupName);
        }
      } catch (e) {
        for (const id of copies) { try { await S.trash(id); } catch (err) { /* gone */ } }
        throw e;
      }
      return { copied: ready.map(r => r.key), skipped, files: copies.length };
    });


    // (For the tests.)
    F.backupsToTrash = backupsToTrash;
    return F;
  }

  root.makeLiblandeEdits = makeEdits;
})(typeof self !== 'undefined' ? self : this);
