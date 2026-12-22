/*
 * Linden on GitHub Pages: building the library on this device.
 *
 * The same steps as runBuild_ in Code.gs (Apps Script's, until Linden
 * moved), with Drive's web API: look at the .bib and the inbox; if either
 * changed (or once a day, to catch new and renamed PDFs), list the papers
 * folder, read the .bib, parse it with Build.gs (served here as build.js)
 * and save library.json.gz in the LibLande folder.
 *
 * What the last build was made from goes on library.json.gz itself, as
 * Drive file properties (bibStamp, inboxStamp, signature, buildVersion,
 * lastFull): a device that finds them current leaves the library be.
 *
 * makeBuilder(io): io.drive(path, opts, base) is an authorised Drive
 * request that throws unless it worked (or io.storage, the files' storage:
 * makeDriveStorage); io.reconcile(groups) brings the
 * reading list in line with the "Reading List" group after a build. The
 * parsing runs in a worker (build-worker.js) when there is one, so the
 * page doesn't freeze; otherwise here.
 */
(function (root) {
  'use strict';
  if (root.document) (root.LIBLANDE_PARTS = root.LIBLANDE_PARTS || {}).builder = '2026-12-22.05';
  const FOLDER = 'application/vnd.google-apps.folder';
  // (The folder in Drive: "Linden" for a library made since the rename
  // (2026-11-24), "LibLande" for one made before, which keeps its name;   // keep-name
  // either is found.)
  const NEW_DATA_FOLDER = 'Linden';
  const DATA_FOLDER = 'LibLande', LIBRARY_FILE = 'library.json.gz', INDEX_FILE = 'file-index.json',   // keep-name: the folder in Drive
    SETTINGS_FILE = 'settings.json', INBOX_FOLDER = 'Inbox', INBOX_FILE = 'LibLande inbox.bib';
  // As in Code.gs.
  const FULL_CHECK_MS = 24 * 60 * 60 * 1000, MAX_FILES = 40000, MAX_LOOKUPS = 40,
    PARALLEL_BATCH = 10, PARALLEL_REQUESTS = 30;
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/';

  const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  const indexHash = files => fingerprint_(JSON.stringify(Object.keys(files).sort().map(k => [k, files[k]])));
  // (The papers folder's index: its files, and those known only by name.)
  const indexHashOf = index => indexHash(index.loose ? Object.assign({}, index.files, ...Object.keys(index.loose).map(n => ({ ['?' + n]: index.loose[n] }))) : index.files);
  const b64ToBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const gzip = async s => new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());

  // Inbox entries join the library, except ones already in the main .bib
  // (same cite key or DOI).
  function mergeInbox(data, extra) {
    const keys = new Set(data.entries.map(e => e.k));
    const dois = new Set(data.entries.map(e => (e.f.doi || '').toLowerCase()).filter(Boolean));
    const fresh = extra.entries.filter(e => !keys.has(e.k) && !(e.f.doi && dois.has(e.f.doi.toLowerCase())));
    fresh.forEach(e => { e.ib = 1; });
    data.entries = data.entries.concat(fresh);
    data.inbox = { file: INBOX_FILE, folder: DATA_FOLDER + '/' + INBOX_FOLDER, count: fresh.length };
  }
  // The library from the .bib and the inbox, parsed, put together and
  // gzipped: in the worker (build-worker.js), or here without one. When
  // a linked file wasn't found, the parts come back instead, to be looked
  // up in Drive first. job: {main, inbox} as {text, ids, opts}.
  async function assemble(job) {
    const one = j => buildLibrary_(j.text, j.ids, Object.assign({ base64Decode: b64ToBytes }, j.opts)).data;
    const data = one(job.main), extra = job.inbox ? one(job.inbox) : null;
    const out = { entries: data.entries.length, groups: data.groups || [] };
    if (job.keep || data.entries.some(e => (e.files || []).some(f => f.x))) return Object.assign(out, { data, extra });
    if (extra) mergeInbox(data, extra);
    out.entries = data.entries.length;
    out.gz = await gzip(JSON.stringify(data));
    return out;
  }
  root.liblandeAssemble = assemble;

  /* ------------------------------------------------------------ storage */
  // Where a library's files are: Google Drive (and later Dropbox, with the
  // same calls: docs/dropbox-plan.md). The builder, edits.js and server.js
  // reach files only through this. drive(path, opts, base) is an
  // authorised Drive request that throws unless it worked.
  // File records look like Drive's: {id, name, mimeType, parents,
  // modifiedTime, createdTime, size, trashed, md5Checksum, properties};
  // `fields` names the ones wanted (another storage may give more).
  // Folders' children are asked for with o: folders (true: folders only),
  // name, nameContains, createdBefore (ISO time), fields, order.
  function makeDriveStorage(drive) {
    const enc = encodeURIComponent;
    const json = async (path, opts, base) => (await drive(path, opts, base)).json();
    // All the files matching a query (every page of the answer).
    async function search(query, fields, order) {
      const out = [];
      let page = null;
      do {
        const j = await json('files?q=' + enc(query) + '&pageSize=1000' +
          '&fields=' + enc('nextPageToken,files(' + fields + ')') +
          (order ? '&orderBy=' + enc(order) : '') + (page ? '&pageToken=' + enc(page) : ''));
        (j.files || []).forEach(f => out.push(f));
        page = j.nextPageToken;
      } while (page);
      return out;
    }
    // (Always in this order: name, parent, the rest, trashed last.)
    const query = (parentIds, o) => (o.name != null ? 'name = ' + q(o.name) + ' and ' : '') +
      (parentIds.length > 1 ? '(' + parentIds.map(id => q(id) + ' in parents').join(' or ') + ')' : q(parentIds[0]) + ' in parents') +
      (o.nameContains ? ' and name contains ' + q(o.nameContains) : '') +
      (o.createdBefore ? " and createdTime < '" + o.createdBefore + "'" : '') +
      (o.folders ? " and mimeType = '" + FOLDER + "'" : '') + ' and trashed = false';
    const multipart = (metadata, body, type) => {
      const boundary = 'liblande' + Math.random().toString(36).slice(2);
      return new Blob(['--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) +
        '\r\n--' + boundary + '\r\nContent-Type: ' + type + '\r\n\r\n', body, '\r\n--' + boundary + '--'], { type: 'multipart/related; boundary=' + boundary });
    };
    const S = {
      kind: 'drive',
      root: 'root',
      meta: (id, fields) => json('files/' + enc(id) + '?fields=' + enc(fields)),
      children: (parentId, o = {}) => search(query([parentId], o), o.fields || 'id,name', o.order),
      // The newest one with that name (or null).
      named: async (parentId, name, fields, folder) =>
        (await search(query([parentId], { name, folders: folder }), fields || 'id,name,modifiedTime', 'modifiedTime desc'))[0] || null,
      // Every file (or, folders: true, every folder) Linden can see.
      everything: o => search("mimeType " + (o.folders ? '=' : '!=') + " '" + FOLDER + "' and trashed = false", o.fields || 'id,name'),
      bytes: async id => (await drive('files/' + enc(id) + '?alt=media')).arrayBuffer(),
      mkdir: (parentId, name) => json('files?fields=id,name', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }) }),
      // A new file. o: fields, properties, mimeType (in its record).
      create: (parentId, name, body, type, o = {}) => {
        const metadata = { name, parents: [parentId] };
        if (o.mimeType) metadata.mimeType = o.mimeType;
        if (o.properties) metadata.properties = o.properties;
        const blob = multipart(metadata, body, type);
        return json('files?uploadType=multipart&fields=' + enc(o.fields || 'id,modifiedTime'), { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob }, UPLOAD);
      },
      // A file's content replaced (the same file, its ID kept). (The time
      // it was read at, a fifth argument: Drive doesn't check it.)
      replace: (id, body, type, fields) => json('files/' + enc(id) + '?uploadType=media&fields=' + enc(fields || 'id,modifiedTime'),
        { method: 'PATCH', headers: { 'Content-Type': type }, body }, UPLOAD),
      // A file in a folder by name, written in place (keeping its ID) or
      // made, with properties if given.
      async writeFile(folderId, name, body, type, properties) {
        const old = await S.named(folderId, name, 'id');
        const metadata = old ? {} : { name, parents: [folderId] };
        if (properties) metadata.properties = properties;
        const blob = multipart(metadata, body, type);
        const path = (old ? 'files/' + enc(old.id) : 'files') + '?uploadType=multipart&fields=id,modifiedTime';
        return json(path, { method: old ? 'PATCH' : 'POST', headers: { 'Content-Type': blob.type }, body: blob }, UPLOAD);
      },
      // Its record changed: name, properties, trashed.
      update: (id, changes) => json('files/' + enc(id) + '?fields=id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes || {}) }),
      // Moved from one folder to another (either may be left out), and
      // renamed if a name is given.
      move: (id, toId, fromId, name) => json('files/' + enc(id) + '?fields=id' + (toId ? '&addParents=' + enc(toId) : '') + (fromId ? '&removeParents=' + enc(fromId) : ''),
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(name != null ? { name } : {}) }),
      trash: id => S.update(id, { trashed: true }),
      copy: (id, parentId, name, fields) => json('files/' + enc(id) + '/copy?fields=' + enc(fields || 'id'), { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(name != null ? { name, parents: [parentId] } : { parents: [parentId] }) }),
      // Every file and folder under a folder, with paths from `prefix`;
      // many folders asked about at once.
      async tree(rootId, prefix) {
        const rootKey = prefix || '';
        const files = {}, folders = {};
        folders[rootKey] = rootId;
        let frontier = [{ id: rootId, path: rootKey }], count = 0;
        while (frontier.length) {
          const next = [], chunks = [];
          for (let i = 0; i < frontier.length; i += PARALLEL_BATCH) chunks.push(frontier.slice(i, i + PARALLEL_BATCH));
          for (let c = 0; c < chunks.length; c += PARALLEL_REQUESTS) {
            const group = chunks.slice(c, c + PARALLEL_REQUESTS);
            const answers = await Promise.all(group.map(chunk => search(query(chunk.map(f => f.id), {}), 'id,name,parents,mimeType')));
            answers.forEach((items, g) => {
              const pathById = {};
              group[g].forEach(f => { pathById[f.id] = f.path; });
              items.forEach(f => {
                const parent = (f.parents || []).find(p => p in pathById);
                if (parent === undefined) return;
                const path = (pathById[parent] ? pathById[parent] + '/' : '') + f.name;
                if (f.mimeType === FOLDER) { folders[path] = f.id; next.push({ id: f.id, path }); } else files[path] = f.id;
                if (++count > MAX_FILES) throw new Error('The papers folder holds more than ' + MAX_FILES + ' files. Choose the folder that holds just your papers.');
              });
            });
          }
          frontier = next;
        }
        return { files, folders };
      },
    };
    return S;
  }
  root.makeLiblandeDriveStorage = makeDriveStorage;

  function makeBuilder(io) {
    const S = io.storage || makeDriveStorage(io.drive);
    const meta = (id, fields) => S.meta(id, fields);
    const named = (parentId, name, fields, folder) => S.named(parentId, name, fields, folder);
    // (A file that isn't UTF-8 is read as well as it can be, and noted:
    // edits refuse to write it back, which would garble its accented
    // letters. A \ufffd written in the file itself is fine.)
    const notUtf8 = new Set();
    const text = async id => {
      const buf = await S.bytes(id);
      try { const t = new TextDecoder('utf-8', { fatal: true }).decode(buf); notUtf8.delete(id); return t; } catch (e) {
        notUtf8.add(id);
        return new TextDecoder('utf-8').decode(buf);
      }
    };
    // The last text of each file read or written here, by modified time:
    // a build after an edit made here needn't download the .bib again.
    const kept = {};
    function remember(id, modifiedTime, value) { kept[id] = { modifiedTime, value }; }
    // PDFs filed here since the last build (paths and IDs), added to the
    // papers folder's index then, so it needn't look for them in Drive.
    const filed = { files: {}, folders: {} };
    function noteFile(path, id, folderPath, folderId) {
      filed.files[path] = id;
      if (folderPath && folderId) filed.folders[folderPath] = folderId;
    }
    async function textAt(id, modifiedTime) {
      if (kept[id] && kept[id].modifiedTime === modifiedTime) return kept[id].value;
      const value = await text(id);
      remember(id, modifiedTime, value);
      return value;
    }

    // Linden's folder in My Drive: the one holding the library (made,
    // with create, when there's none).
    // (Remembered, and checked again after ten minutes: one moved to the
    // trash, or deleted, while Linden is open is looked for again.)
    let dataId = null, dataChecked = 0, dataName = DATA_FOLDER;
    async function dataFolder(create) {
      if (dataId && Date.now() - dataChecked < 10 * 60 * 1000) return dataId;
      if (dataId) {
        try {
          const f = await meta(dataId, 'id,trashed');
          if (f && f.id && !f.trashed) { dataChecked = Date.now(); return dataId; }
        } catch (e) {
          // (Offline: as it was. Gone: looked for again.)
          if (e.offline) return dataId;
        }
        dataId = null;
      }
      dataChecked = Date.now();
      // (The oldest first: with limited access a second LibLande folder can
      // be made beside one it can't see, and full access keeps to the
      // first.)
      const folders = (await dataFolders('id,name,createdTime,appProperties'))
        .sort((a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')));
      for (const f of folders) {
        if (await named(f.id, LIBRARY_FILE, 'id') || await named(f.id, SETTINGS_FILE, 'id')) { dataName = f.name; return (dataId = f.id); }
      }
      // (Empty: a "Linden" one, or a "Linden" one this app made, never a
      // folder of yours that happens to be called Linden.)
      const ours = folders.filter(madeHere);
      if (ours.length) { dataName = ours[0].name; return (dataId = ours[0].id); }
      if (!create) return null;
      const made = await S.mkdir(S.root, NEW_DATA_FOLDER);
      await S.update(made.id, { appProperties: { liblande: 'data' } }).catch(() => {});
      dataName = NEW_DATA_FOLDER;
      return (dataId = made.id);
    }
    const madeHere = f => f.name === DATA_FOLDER || !!(f.appProperties && f.appProperties.liblande === 'data');
    // (My Drive's folders by either name.)
    async function dataFolders(fields) {
      const out = [];
      for (const name of [NEW_DATA_FOLDER, DATA_FOLDER]) out.push(...(await S.children(S.root, { name, folders: true, fields })).map(f => Object.assign({ name }, f)));
      return out;
    }

    // Write a file in the LibLande folder (in place, keeping its ID), with
    // properties if given.
    const writeFile = (folderId, name, body, type, properties) => S.writeFile(folderId, name, body, type, properties);

    async function writeIndex(folder, index) {
      const body = JSON.stringify(index), w = await writeFile(folder, INDEX_FILE, body, 'application/json');
      if (w && w.id && w.modifiedTime) remember(w.id, w.modifiedTime, body);
    }

    /* -------------------------------------------- settings */
    // Which .bib and papers folder (and the libraries you've used):
    // LibLande/settings.json. fresh: read the file again.
    let known = null;
    async function readSettings() {
      const folder = await dataFolder();
      const f = folder && await named(folder, SETTINGS_FILE, 'id');
      if (!f) return null;
      // (Only a file that isn't JSON counts as none: one that couldn't be
      // read (offline, Drive busy) is an error, not a blank to write over.)
      const raw = await text(f.id);
      try { const s = JSON.parse(raw); return s && s.bibId ? s : null; } catch (e) { return null; }
    }
    async function settings(fresh) {
      if (known && !fresh) return known;
      return (known = await readSettings());
    }
    // Change settings.json: fn(settings) changes it in place, on a fresh
    // copy of the file (or a new one).
    async function updateSettings(fn) {
      const s = (await readSettings()) || { bibId: '', papersId: '', readingGroup: '', prefs: {} };
      fn(s);
      await writeFile(await dataFolder(true), SETTINGS_FILE, JSON.stringify(s, null, 1), 'application/json');
      known = s;
      return s;
    }

    /* -------------------------------------------- the papers folder */
    // The path from folder `from` to folder `to` ("Papers", "../Papers"),
    // '' for the same folder, null when they share no ancestor.
    async function relativePath(fromId, toId) {
      if (!fromId) return null;
      if (fromId === toId) return '';
      // (A folder Linden may not open, as with limited access: the chain
      // stops there, with just its ID.)
      const chain = async id => {
        const out = [];
        for (let i = 0; id && i < 64; i++) {
          let f;
          try { f = await meta(id, 'id,name,parents'); } catch (e) {
            if (e.status !== 403 && e.status !== 404) throw e;
            out.push({ id, name: '', parents: [] });
            break;
          }
          out.push(f);
          id = f.parents && f.parents[0];
        }
        return out;
      };
      const [a, b] = await Promise.all([chain(fromId), chain(toId)]);
      const aIds = a.map(f => f.id);
      for (let j = 0; j < b.length; j++) {
        const i = aIds.indexOf(b[j].id);
        if (i >= 0) return Array(i).fill('..').concat(b.slice(0, j).reverse().map(f => f.name)).join('/');
      }
      return null;
    }

    // Every file and folder under a folder, with paths from `prefix`.
    const listTree = (rootId, prefix) => S.tree(rootId, prefix);

    // With limited access: every file Linden has been given, listed (a
    // folder it wasn't given hides what's in it from listTree). One in a
    // folder it knows gets its path there; the rest are kept by name (null
    // for a name two have), for the .bib's links that end in that name.
    // Not ones under `away` (folder IDs: the LibLande folder, other
    // libraries'), which hold copies with the same names.
    async function looseFiles(tree, away) {
      const known = new Set(Object.values(tree.files)), pathOf = {}, loose = {}, up = {};
      Object.keys(tree.folders).forEach(p => { pathOf[tree.folders[p]] = p; });
      const [all, dirs] = await Promise.all([
        S.everything({ fields: 'id,name,parents,mimeType' }),
        away.size ? S.everything({ folders: true, fields: 'id,parents' }) : [],
      ]);
      dirs.forEach(d => { up[d.id] = (d.parents || [])[0]; });
      // (Up through the folders Linden can see.)
      const under = id => { for (let i = 0; id && i < 64; i++, id = up[id]) if (away.has(id)) return true; return false; };
      all.forEach(f => {
        if (known.has(f.id) || /^application\/vnd\.google-apps\./.test(f.mimeType || '')) return;
        if (under((f.parents || [])[0])) return;
        const parent = (f.parents || []).find(p => p in pathOf);
        if (parent !== undefined) { tree.files[(pathOf[parent] ? pathOf[parent] + '/' : '') + f.name] = f.id; return; }
        const n = f.name.normalize('NFC');
        loose[n] = n in loose ? null : f.id;
      });
      return loose;
    }
    // Where copies of this library's PDFs can be, with the same names: the
    // LibLande folder (Exports, the inbox) and the other libraries' papers
    // folders (Copy to another library). Never this library's own.
    async function awayFolders(s, folder, bib, papersId) {
      const away = new Set(folder ? [folder] : []);
      for (const l of s.libraries || []) {
        if (l.bibId === s.bibId) continue;
        if (l.papersId) { away.add(l.papersId); continue; }
        try { const p = (await meta(l.bibId, 'parents')).parents; if (p && p[0]) away.add(p[0]); } catch (e) { /* gone, or not Linden's */ }
      }
      away.delete(papersId);
      if (bib.parents) away.delete(bib.parents[0]);
      return away;
    }
    // With limited access: the folders under the papers folder that
    // Linden can't see but knows are there (a PDF in one was found by its
    // name), as paths from the .bib's folder. (BibDesk made them after
    // setup: they're to be given to Linden, and never made a second
    // time. One merely named in the .bib may not exist: not counted.)
    function unseenFolders(data, index, prefix) {
      const out = new Set();
      data.entries.forEach(e => (e.files || []).forEach(f => {
        const dir = String(f.p || '').split('/').slice(0, -1).join('/');
        if (!f.id || !dir || dir.split('/').indexOf('..') >= 0 || index.folders[dir]) return;
        if (prefix && dir.indexOf(prefix + '/') !== 0) return;
        out.add(dir);
      }));
      return Array.from(out).sort();
    }
    // Linked files not found by path, matched by name to those.
    function resolveLoose(data, loose) {
      let n = 0;
      data.entries.forEach(e => (e.files || []).forEach(f => {
        if (f.id || !f.x) return;
        const id = loose[String(f.p || '').split('/').pop().normalize('NFC')];
        if (id) { f.id = id; delete f.x; n++; }
      }));
      return n;
    }

    // A child of a folder by name, comparing names in the same Unicode
    // form (macOS and Drive can store accented letters differently).
    async function childNamed(parentId, name, folder) {
      const want = name.normalize('NFC');
      const kids = await S.children(parentId, { folders: folder, fields: 'id,name' });
      const hit = kids.find(f => f.name.normalize('NFC') === want);
      return hit ? hit.id : null;
    }
    async function lookupPath(path, index) {
      const parts = path.split('/'), name = parts.pop();
      let i = parts.length, dirId = null;
      for (; i >= 0; i--) {
        const key = parts.slice(0, i).join('/');
        if (index.folders[key]) { dirId = index.folders[key]; break; }
      }
      if (!dirId) return null;
      for (let j = i; j < parts.length; j++) {
        dirId = await childNamed(dirId, parts[j], true);
        if (!dirId) return null;
        index.folders[parts.slice(0, j + 1).join('/')] = dirId;
      }
      return childNamed(dirId, name, false);
    }
    // Linked files the index doesn't have yet (new PDFs, or ones AutoFile
    // renamed): looked up directly, up to MAX_LOOKUPS a build.
    async function resolveMissing(data, index) {
      let looked = 0, found = 0;
      for (const e of data.entries) {
        for (const f of e.files || []) {
          if (f.id || !f.x || looked >= MAX_LOOKUPS) continue;
          looked++;
          const id = await lookupPath(f.p, index);
          if (id) { f.id = id; delete f.x; index.files[f.p] = id; found++; }
        }
      }
      return { looked, found };
    }

    /* -------------------------------------------- parsing */
    let worker = null;
    const PARSE_WAIT = 2 * 60 * 1000;
    function parse(job) {
      if (typeof Worker === 'function' && root.LIBLANDE_BUILD_WORKER !== false) {
        try {
          if (!worker) worker = new Worker('build-worker.js');
          const w = worker;
          return new Promise((resolve, reject) => {
            const off = () => { clearTimeout(timer); w.removeEventListener('message', done); w.removeEventListener('error', fail); };
            const done = ev => { off(); ev.data.error ? reject(new Error(ev.data.error)) : resolve(ev.data.result); };
            const fail = ev => { off(); if (worker === w) worker = null; reject(new Error(ev.message || 'The library couldn\u2019t be read.')); };
            // (A worker that never answers, as one can when an iPad puts
            // Linden to sleep: given up, and the work done here instead,
            // or every later build would wait for it.)
            const timer = setTimeout(() => {
              off();
              if (worker === w) { try { w.terminate(); } catch (e) { /* gone */ } worker = null; }
              Promise.resolve().then(() => assemble(job)).then(resolve, reject);
            }, PARSE_WAIT);
            w.addEventListener('message', done);
            w.addEventListener('error', fail);
            w.postMessage({ job });
          });
        } catch (e) { /* no worker: parse here */ }
      }
      return assemble(job);
    }

    /* -------------------------------------------- the build */
    // Whether the library needs building, and what from. o.force: build
    // anyway; o.daily: list the papers folder again when a day has passed.
    async function look(o) {
      const s = await settings(false);
      if (!s) return { configured: false };
      const folder = await dataFolder();
      // (Asked together.)
      const [bib, inboxFolder, lib] = await Promise.all([
        meta(s.bibId, 'id,name,modifiedTime,parents,trashed'),
        folder ? named(folder, INBOX_FOLDER, 'id', true) : null,
        folder ? named(folder, LIBRARY_FILE, 'id,modifiedTime,properties') : null,
      ]);
      if (bib.trashed) throw new Error('Your .bib file is in the Drive trash.');
      const inbox = inboxFolder && await named(inboxFolder.id, INBOX_FILE, 'id,modifiedTime');
      const lp = (lib && lib.properties) || {};
      const bibStamp = String(Date.parse(bib.modifiedTime));
      const inboxStamp = inbox ? String(Date.parse(inbox.modifiedTime)) : '';
      const fullDue = !!o.daily && Date.now() - Number(lp.lastFull || 0) > FULL_CHECK_MS;
      // (A library built with the other access, full or limited, is built
      // again: a full one links PDFs limited access can't open, a limited
      // one misses some full access can. One LibLande folder used by both
      // kinds of device: built again at each change of kind.)
      const limited = !!(io.limited && io.limited());
      const current = lp.buildVersion === String(BUILD_VERSION) && (lp.limited || '') === (limited ? '1' : '');
      const needed = !!o.force || !lib || fullDue || !current || lp.bibStamp !== bibStamp || (lp.inboxStamp || '') !== inboxStamp;
      return { configured: true, needed, s, folder, bib, inboxFolder, inbox, lib, lp, bibStamp, inboxStamp, fullDue, current, limited };
    }

    async function build(o, w) {
      const started = Date.now(), times = [];
      let last = started;
      const mark = label => { times.push(label + ' ' + ((Date.now() - last) / 1000).toFixed(1) + ' s'); last = Date.now(); };
      w = w || await look(o);
      if (!w.configured || !w.needed) return false;
      const { s, folder, bib, inboxFolder, inbox, lib, lp, bibStamp, inboxStamp, fullDue, current } = w;
      const limited = !!w.limited;
      // The .bib (11 MB, say) starts downloading now, alongside the rest,
      // when it changed (not for the daily look at the papers folder,
      // which may find nothing new).
      const changed = !!o.force || !lib || !current || lp.bibStamp !== bibStamp || (lp.inboxStamp || '') !== inboxStamp;
      let texts = null;
      const readTexts = () => texts || (texts = Promise.all([textAt(bib.id, bib.modifiedTime), inbox ? textAt(inbox.id, inbox.modifiedTime) : Promise.resolve(null)]));
      if (changed) readTexts().catch(() => {});
      const papersId = s.papersId || (bib.parents && bib.parents[0]);
      if (!papersId) throw new Error('Linden can’t see the folder that holds your .bib file. Choose your papers folder in Settings.');
      const prefix = await relativePath(bib.parents && bib.parents[0], papersId);

      // The papers folder's index: the saved one, unless it's for another
      // folder, or a day old, or a full build was asked for.
      // (Kept from the last time it was read or written, while unchanged:
      // not downloaded for every build.)
      const indexFile = await named(folder, INDEX_FILE, 'id,modifiedTime');
      let index = null;
      if (indexFile && !o.force) {
        try {
          const saved = JSON.parse(await textAt(indexFile.id, indexFile.modifiedTime));
          // (Not one listed with the other access.)
          if (saved.papersId === papersId && saved.prefix === prefix && saved.files && saved.folders && !!saved.limited === limited) index = saved;
        } catch (e) { /* list it again */ }
      }
      const fullListing = !index || fullDue;
      let lastFull = lp.lastFull || '';
      if (fullListing) {
        const tree = await listTree(papersId, prefix);
        const loose = io.limited && io.limited() ? await looseFiles(tree, await awayFolders(s, folder, bib, papersId)) : null;
        index = { papersId, prefix, files: tree.files, folders: tree.folders };
        if (loose) index.loose = loose;
        if (limited) index.limited = true;
        index.hash = indexHashOf(index);
        await writeIndex(folder, index);
        lastFull = String(Date.now());
      }
      if (!fullListing && Object.keys(filed.files).length) {
        Object.assign(index.files, filed.files);
        Object.assign(index.folders, filed.folders);
        index.hash = indexHashOf(index);
        await writeIndex(folder, index);
      }
      filed.files = {}; filed.folders = {};
      mark(fullListing ? 'listed papers folder' : 'read saved index');
      const inboxPaths = inbox ? (await listTree(inboxFolder.id, '')).files : {};
      // (Listed while the .bib downloads: see readTexts.)
      const inboxHash = indexHash(inboxPaths);
      const signature = fingerprint_(bibStamp + ':' + inboxStamp + ':' + papersId + ':' + index.hash + ':' + inboxHash);
      // (null: the mark taken off a library built again with full access.)
      const props = { bibStamp, inboxStamp, signature, buildVersion: String(BUILD_VERSION), lastFull, limited: limited ? '1' : null };
      // Nothing that matters changed (the daily listing found no new
      // files): note what was checked, and leave the library as it is.
      if (!o.force && lib && current && lp.signature === signature) {
        await S.update(lib.id, { properties: props });
        return false;
      }

      const [bibText, inboxText] = await readTexts();
      mark('read .bib');
      const job = { main: { text: bibText, ids: index.files, opts: { built: Date.parse(bib.modifiedTime), source: bib.name, papersPrefix: prefix } } };
      if (inboxText != null) job.inbox = { text: inboxText, ids: inboxPaths, opts: { built: 0, source: INBOX_FILE, papersPrefix: '' } };
      // (Limited access: the library's parts always back, for the folders
      // Linden can't see.)
      if (limited) job.keep = true;
      const out = await parse(job);
      mark('parsed');
      // (A .bib with publications in it that none could be read from. One
      // with only groups left, an @comment, is empty, not garbled.)
      if (!out.entries && /@(?!(?:comment|string|preamble)\b)\w+\s*[{(]/i.test(bibText)) throw new Error('Linden couldn\u2019t read any publications in ' + bib.name + '.');
      // Linked files the index doesn't have yet: looked up, then the
      // library put together here.
      if (out.data) {
        if (index.loose) {
          const n = resolveLoose(out.data, index.loose);
          if (n) mark('matched ' + n + ' file' + (n === 1 ? '' : 's') + ' by name');
        }
        if (!fullListing) {
          const found = await resolveMissing(out.data, index);
          if (found.looked) {
            index.hash = indexHashOf(index);
            await writeIndex(folder, index);
            props.signature = fingerprint_(bibStamp + ':' + inboxStamp + ':' + papersId + ':' + index.hash + ':' + inboxHash);
            mark('looked up ' + found.looked + ' new file' + (found.looked === 1 ? '' : 's') + ' (' + found.found + ' found)');
          }
        }
        if (limited) out.data.unseen = unseenFolders(out.data, index, prefix);
        if (out.extra) mergeInbox(out.data, out.extra);
        out.entries = out.data.entries.length;
        out.gz = await gzip(JSON.stringify(out.data));
      }
      const saved = await writeFile(folder, LIBRARY_FILE, out.gz, 'application/gzip', props);
      mark('saved');
      // The reading list follows the "Reading List" group: not waited for.
      if (io.reconcile) io.reconcile(out.groups).catch(e => console.warn('Reading list:', e.message));
      console.log('Linden build (on this device): ' + times.join(', ') + '; total ' + ((Date.now() - started) / 1000).toFixed(1) + ' s');
      // (gz: the library itself, so the page needn't download it again.)
      return { built: true, id: saved.id, stamp: Date.parse(saved.modifiedTime), entries: out.entries, gz: out.gz };
    }

    // (null: no such file, or one that isn't JSON. One that's there but
    // can't be read throws, so it's never taken for an empty one.)
    async function readJson(folderId, name) {
      const f = await named(folderId, name, 'id');
      if (!f) return null;
      const raw = await text(f.id);
      try { return JSON.parse(raw); } catch (e) { return null; }
    }

    // (Looked for again: a LibLande folder just given, with limited access.)
    function forgetDataFolder() { dataId = null; dataChecked = 0; known = null; }
    // With limited access: the LibLande folder made before (by full access,
    // or the Apps Script version), given in Google's picker with what's in
    // it, used from now on. id: the folder picked. The one limited access
    // made beside it is renamed "LibLande (unused)" (nothing deleted).
    // Answers {ok, renamed}.
    async function adoptDataFolder(id) {
      forgetDataFolder();
      const found = await dataFolder();
      if (found !== id) return { ok: false };
      const others = (await dataFolders('id,name,appProperties')).filter(f => f.id !== id && madeHere(f));
      for (const f of others) await S.update(f.id, { name: (f.name || DATA_FOLDER) + ' (unused)' });
      forgetDataFolder();
      return { ok: true, renamed: others.length };
    }
    // (Its name: "Linden" or "Linden".)
    const dataFolderName = async () => (await dataFolder()) ? dataName : null;
    return { storage: S, look, build, settings, updateSettings, dataFolder, dataFolderName, adoptDataFolder, named, meta, text, textAt, remember, noteFile, readJson, writeFile, notUtf8: id => notUtf8.has(id) };
  }

  root.makeLiblandeBuilder = makeBuilder;
})(typeof self !== 'undefined' ? self : this);
