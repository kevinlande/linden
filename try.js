/*
 * Try it: Linden with a sample library, without signing in
 * (docs/try-it-plan.md). Does nothing unless the address has ?try.
 *
 * The first script on the page. With ?try, before anything else runs:
 *
 * - Google Drive is a stand-in, held in this page's memory: fetch answers
 *   Drive's web API from it, so server.js, builder.js and edits.js work as
 *   they always do, on files that exist only here. Requests to Google's
 *   and Dropbox's own APIs never leave the page.
 * - The browser's storage is a stand-in too: localStorage and caches in
 *   memory, no IndexedDB, no offline worker. Someone who uses Linden in
 *   this browser finds their settings, papers and waiting changes as they
 *   were. (sessionStorage is left: it's this tab's already, and start.js
 *   needs it to outlive a reload.)
 *
 * So everything done here goes when the page does. window.LIBLANDE_TRY
 * says it's on.
 */
(() => {
  'use strict';
  if (!new URLSearchParams(location.search).has('try')) return;

  /* ------------------------------------------------------------ the browser's storage */
  const kept = new Map();
  const memoryStorage = new Proxy({
    getItem: k => (kept.has(String(k)) ? kept.get(String(k)) : null),
    setItem: (k, v) => { kept.set(String(k), String(v)); },
    removeItem: k => { kept.delete(String(k)); },
    clear: () => kept.clear(),
    key: i => Array.from(kept.keys())[i] ?? null,
    get length() { return kept.size; },
  }, {
    // (Its keys are what's kept, as Object.keys(localStorage) gives them.)
    ownKeys: () => Array.from(kept.keys()),
    getOwnPropertyDescriptor: (t, k) => (kept.has(k) ? { value: kept.get(k), writable: true, enumerable: true, configurable: true } : undefined),
  });
  const urlOf = r => new URL(typeof r === 'string' ? r : r.url || String(r), location.href).href;
  class MemoryCache {
    constructor() { this.held = new Map(); }
    async match(r, o) {
      const url = urlOf(r), bare = u => u.split('?')[0];
      const hit = this.held.get(url) || (o && o.ignoreSearch ? (Array.from(this.held).find(([u]) => bare(u) === bare(url)) || [])[1] : null);
      return hit ? hit.clone() : undefined;
    }
    async put(r, res) { this.held.set(urlOf(r), new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers })); }
    async add(r) { const res = await fetch(r); if (!res.ok) throw new TypeError('Request failed'); return this.put(r, res); }
    async addAll(list) { await Promise.all(list.map(r => this.add(r))); }
    async delete(r) { return this.held.delete(urlOf(r)); }
    async keys() { return Array.from(this.held.keys()).map(u => new Request(u)); }
  }
  // (The one thing of the browser's own still reached: Linden's copies of
  // its libraries, which an offline worker from an ordinary visit serves
  // here too. One gone bad is let go, or no paper would ever open here;
  // see dropPdfJsCopies in reader.js. Never papers, or anything else.)
  const realCaches = window.caches;
  async function dropLibraries(which) {
    let n = 0;
    for (const k of await realCaches.keys()) {
      if (!k.startsWith('liblande-libs')) continue;
      const c = await realCaches.open(k);
      for (const req of await c.keys()) if (which.test(new URL(req.url).pathname) && await c.delete(req)) n++;
    }
    return n;
  }
  const cachesHeld = new Map();
  const memoryCaches = {
    async open(n) { if (!cachesHeld.has(n)) cachesHeld.set(n, new MemoryCache()); return cachesHeld.get(n); },
    async has(n) { return cachesHeld.has(n); },
    async delete(n) { return cachesHeld.delete(n); },
    async keys() { return Array.from(cachesHeld.keys()); },
    async match(r, o) {
      for (const [n, c] of cachesHeld) {
        if (o && o.cacheName && o.cacheName !== n) continue;
        const hit = await c.match(r, o);
        if (hit) return hit;
      }
      return undefined;
    },
  };
  // (Its uses all manage without: a paper's marks kept between saves, and
  // the library's copy for opening at once.)
  const noDatabase = () => { throw new DOMException('Nothing is kept on this device here.', 'InvalidStateError'); };
  const noDatabases = { open: noDatabase, deleteDatabase: noDatabase };

  const swap = (on, name, value) => {
    try { Object.defineProperty(on, name, { value, configurable: true, writable: true }); } catch (e) { /* checked below */ }
    return on[name] === value;
  };
  // (All, or not at all: with the browser's own storage still in reach, this
  // could write to a real library's. Then Linden opens as usual instead.)
  if (!(swap(window, 'localStorage', memoryStorage) && swap(window, 'indexedDB', noDatabases) && swap(window, 'caches', memoryCaches)
    && swap(navigator, 'serviceWorker', undefined) && swap(navigator, 'locks', undefined))) {
    location.replace(location.pathname);
    return;
  }

  /* ------------------------------------------------------------ Google Drive, in memory */
  const FOLDER = 'application/vnd.google-apps.folder';
  const items = new Map();   // id -> {id, name, mimeType, parents, createdTime, modifiedTime, trashed, properties, appProperties, bytes, version}
  let made = 0, clock = 0;
  // (Each change later than the last, as the app tells versions by it.)
  const now = () => new Date(clock = Math.max(Date.now(), clock + 1)).toISOString();
  // (As long as Drive's, which some of the app looks for.)
  const newId = () => 'try' + String(++made).padStart(22, '0');
  function add(o, bytes) {
    const at = now(), it = Object.assign({ id: newId(), name: 'Untitled', parents: ['root'], mimeType: 'application/octet-stream', createdTime: at, modifiedTime: at, trashed: false, properties: {}, appProperties: {} }, o);
    if (it.mimeType !== FOLDER) { if (!it.from) it.bytes = bytes || new Uint8Array(0); it.version = 1; }
    items.set(it.id, it);
    return it;
  }
  add({ id: 'root', name: 'My Drive', mimeType: FOLDER, parents: [] });
  const inTrash = it => { for (let n = 0; it && n < 64; n++, it = items.get(it.parents[0])) if (it.trashed) return true; return false; };
  // (Its checksum only ever compared with itself: a new one for each
  // version will do.)
  const record = it => Object.assign({
    id: it.id, name: it.name, mimeType: it.mimeType, parents: it.parents.slice(), createdTime: it.createdTime, modifiedTime: it.modifiedTime,
    trashed: inTrash(it), properties: Object.assign({}, it.properties), appProperties: Object.assign({}, it.appProperties),
  }, it.from ? { thumbnailLink: new URL(it.from.replace('.pdf', '.jpg'), location.href).href } : {}, it.version ? { size: String(it.bytes ? it.bytes.length : it.size), md5Checksum: it.id + '-' + it.version } : {});
  // What's in it. (A sample paper's PDF: fetched the first time.)
  async function content(it) {
    if (it.from && !it.bytes) {
      const r = await realFetch(it.from).catch(() => null);
      if (!r || !r.ok) throw new DriveError(503, 'This paper couldn\u2019t be loaded.');
      const bytes = new Uint8Array(await r.arrayBuffer());
      // (Unless it was saved over meanwhile.)
      if (!it.bytes) it.bytes = bytes;
    }
    return it.bytes;
  }
  class DriveError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const need = id => { const it = items.get(id); if (!it) throw new DriveError(404, 'File not found: ' + id + '.'); return it; };
  function change(it, meta) {
    if (meta.name != null && meta.name !== it.name) { it.name = meta.name; it.modifiedTime = now(); }
    if (meta.mimeType) it.mimeType = meta.mimeType;
    if (meta.trashed != null) it.trashed = !!meta.trashed;
    // (A property set to null goes, as in Drive.)
    ['properties', 'appProperties'].forEach(k => Object.entries(meta[k] || {}).forEach(([n, v]) => { if (v == null) delete it[k][n]; else it[k][n] = String(v); }));
  }
  const write = (it, bytes) => { it.bytes = bytes; it.version++; it.modifiedTime = now(); };

  // Drive's search (q): the terms the app uses, joined by "and", with "or"
  // inside brackets. One not known fails, rather than matching wrongly.
  function matcher(q) {
    const terms = q.match(/\([^()]*\)|(?:'(?:\\.|[^'\\])*'|[^'\s()]+)/g) || [];
    const text = s => s.slice(1, -1).replace(/\\(.)/g, '$1');
    const any = [];
    for (let i = 0; i < terms.length;) {
      if (terms[i] === 'and') { i++; continue; }
      if (terms[i][0] === '(') {
        const either = terms[i].slice(1, -1).split(/\s+or\s+/).map(matcher);
        any.push(it => either.some(f => f(it)));
        i++; continue;
      }
      const [a, op, b] = terms.slice(i, i + 3);
      i += 3;
      if (op === 'in' && b === 'parents') { const id = text(a); any.push(it => it.parents.includes(id)); }
      else if (a === 'trashed' && op === '=') any.push(it => inTrash(it) === (b === 'true'));
      else if ((a === 'name' || a === 'mimeType') && op === '=') { const v = text(b); any.push(it => it[a] === v); }
      else if (a === 'mimeType' && op === '!=') { const v = text(b); any.push(it => it.mimeType !== v); }
      else if (a === 'name' && op === 'contains') { const v = text(b).toLowerCase(); any.push(it => it.name.toLowerCase().includes(v)); }
      else if (a === 'createdTime' && (op === '<' || op === '>')) { const v = Date.parse(text(b)); any.push(it => (op === '<' ? Date.parse(it.createdTime) < v : Date.parse(it.createdTime) > v)); }
      else throw new DriveError(400, 'Invalid Value (' + q + ')');
    }
    return it => any.every(f => f(it));
  }

  const bytesOf = async body => new Uint8Array(await new Response(body == null ? '' : body).arrayBuffer());
  // An upload's two parts, its record and its content: a form, or
  // multipart/related as builder.js writes it.
  async function parts(body, type) {
    if (body instanceof FormData) return { meta: JSON.parse(await new Response(body.get('metadata')).text()), bytes: await bytesOf(body.get('file')) };
    const all = await bytesOf(body), mark = '--' + (/boundary=([^;]+)/.exec(type) || [])[1];
    // (As one character a byte, so places in the text are places in the bytes.)
    let s = '';
    for (let i = 0; i < all.length; i += 8192) s += String.fromCharCode.apply(null, all.subarray(i, i + 8192));
    const first = s.indexOf('\r\n\r\n') + 4, second = s.indexOf('\r\n' + mark, first), start = s.indexOf('\r\n\r\n', second) + 4, end = s.lastIndexOf('\r\n' + mark + '--');
    return { meta: JSON.parse(new TextDecoder().decode(all.subarray(first, second))), bytes: all.slice(start, end) };
  }
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  async function drive(u, init) {
    await ready();
    const upload = u.pathname.startsWith('/upload/'), path = u.pathname.replace(/^\/(upload\/)?drive\/v3\//, '').split('/').map(decodeURIComponent);
    const method = String(init.method || 'GET').toUpperCase(), type = new Headers(init.headers || {}).get('Content-Type') || '', ask = u.searchParams;
    if (path[0] === 'about') return json({ kind: 'drive#about', user: { displayName: '', emailAddress: '' } });
    // (No other device changes this Drive.)
    if (path[0] === 'changes') return json(path[1] ? { startPageToken: '1' } : { changes: [], newStartPageToken: '1' });
    if (path[0] !== 'files') throw new DriveError(404, 'Not found: ' + u.pathname);
    if (path.length === 1 && method === 'GET') {
      const list = Array.from(items.values()).filter(it => it.id !== 'root').filter(matcher(ask.get('q') || ''));
      const [by, way] = (ask.get('orderBy') || 'modifiedTime desc').split(' ');
      list.sort((a, b) => String(a[by]).localeCompare(String(b[by])) * (way === 'desc' ? -1 : 1));
      return json({ files: list.map(record) });
    }
    const multipart = upload && ask.get('uploadType') === 'multipart';
    if (path.length === 1 && method === 'POST') {
      const sent = multipart ? await parts(init.body, type) : { meta: JSON.parse(await new Response(init.body).text()) };
      const parent = (sent.meta.parents || ['root'])[0];
      need(parent);
      const it = add({ parents: [parent] }, sent.bytes);
      if (sent.meta.mimeType === FOLDER) { delete it.bytes; delete it.version; }
      change(it, sent.meta);
      return json(record(it));
    }
    const it = need(path[1]);
    if (path[2] === 'copy' && method === 'POST') {
      const meta = JSON.parse(await new Response(init.body).text());
      return json(record(add({ name: meta.name || it.name, mimeType: it.mimeType, parents: meta.parents || it.parents.slice() }, await content(it))));
    }
    if (method === 'GET' && ask.get('alt') === 'media') { const b = await content(it); return new Response(b, { headers: { 'Content-Type': it.mimeType, 'Content-Length': String(b.length) } }); }
    if (method === 'GET') return json(record(it));
    if (method === 'DELETE') { items.delete(it.id); return new Response(null, { status: 204 }); }
    if (method !== 'PATCH') throw new DriveError(405, 'Method not allowed');
    if (upload && !multipart) { write(it, await bytesOf(init.body)); return json(record(it)); }
    const sent = multipart ? await parts(init.body, type) : { meta: JSON.parse((await new Response(init.body).text()) || '{}') };
    change(it, sent.meta);
    if (sent.bytes) write(it, sent.bytes);
    if (ask.get('addParents')) { need(ask.get('addParents')); it.parents = [ask.get('addParents')]; }
    else if (ask.get('removeParents')) it.parents = it.parents.filter(p => p !== ask.get('removeParents'));
    return json(record(it));
  }

  // fetch: Drive's API answered here; Google's and Dropbox's others
  // refused; everything else (the app's own files, looking works up
  // online) as ever.
  const realFetch = window.fetch.bind(window);
  const DRIVES = /^(?:[\w.-]+\.)?(?:googleapis\.com|google\.com|googleusercontent\.com|dropboxapi\.com|dropbox\.com|dropboxusercontent\.com)$/;
  window.fetch = async (input, init) => {
    const u = new URL(urlOf(input));
    if (!DRIVES.test(u.hostname)) return realFetch(input, init);
    const o = input instanceof Request ? { method: input.method, headers: input.headers, body: /^(GET|HEAD)$/.test(input.method) ? undefined : await input.arrayBuffer() } : init || {};
    if (o.signal && o.signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    try {
      if (u.hostname === 'www.googleapis.com' && /^\/(upload\/)?drive\/v3\//.test(u.pathname)) return await drive(u, o);
      throw new DriveError(403, 'Sign in to use your own library.');
    } catch (e) {
      if (!(e instanceof DriveError)) console.warn('Linden, trying it out:', e);
      return json({ error: { code: e.status || 500, message: e.message } }, e.status || 500);
    }
  };

  /* ------------------------------------------------------------ what's in it */
  // The sample library: sample/sample.json (its .bib, lists and papers'
  // names, made by pages/sample-src/make.mjs), asked for once; its PDFs
  // each when first opened. Its times are so many days ago, whenever it's
  // opened.
  const utf8 = s => new TextEncoder().encode(s), daysAgo = n => Math.round(Date.now() - n * 86400000);
  const folder = (name, parent, o) => add(Object.assign({ name, mimeType: FOLDER, parents: [parent] }, o)).id;
  function stock(s) {
    const home = folder('Sample library', 'root'), papers = folder('Papers', home), dirs = {};
    const bib = add({ name: 'Sample library.bib', parents: [home], mimeType: 'text/plain' }, utf8(s.bib)).id;
    s.papers.forEach(p => {
      dirs[p.folder] = dirs[p.folder] || folder(p.folder, papers);
      add({ id: p.id, name: p.name, parents: [dirs[p.folder]], mimeType: 'application/pdf', from: 'sample/' + p.file, size: p.size });
    });
    const data = folder('Linden', 'root', { appProperties: { liblande: 'data' } });
    const put = (name, v) => add({ name, parents: [data], mimeType: 'application/json' }, utf8(JSON.stringify(v)));
    const byId = list => Object.fromEntries(list.map(x => [x.id, x])), at = Date.now(), pl = s.place, tr = s.trashed;
    put('settings.json', { bibId: bib, papersId: papers, readingGroup: '\u2605 Reading List', prefs: {}, libraries: [{ bibId: bib, papersId: papers, name: 'Sample library.bib' }] });
    put('reading-list.json', { items: s.reading.map(([key, list, ago]) => ({ key, list, added: daysAgo(ago) })), done: s.done.map(([key, ago]) => ({ key, at: daysAgo(ago) })), seeded: true, syncedKeys: s.reading.map(x => x[0]) });
    put('prefs.json', { reviews: true, positions: { [pl.id]: { page: pl.page, at: daysAgo(pl.ago), dev: 'sample', name: 'iPad' } }, progress: { [pl.key]: { p: pl.read, pages: pl.pages, n: pl.of, at: daysAgo(pl.ago) } } });
    put('inbox.json', { v: 1, items: byId(s.inbox.map(({ ago, ...x }) => Object.assign(x, { at: daysAgo(ago), added: daysAgo(ago) }))) });
    put('trash.json', { v: 1, items: byId([{ id: 'sample-trash', kind: 'pub', key: tr.key, entry: tr.entry, groups: [], rl: null, files: [], title: tr.title, who: tr.who, year: tr.year, deletedAt: daysAgo(tr.ago), dev: '' }]) });
    // (Reviews: its drafts' PDFs in their folders; due so many days from now.)
    const rv = s.reviews, reviews = folder('Reviews', data), rvDirs = {};
    const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    rv.files.forEach(p => {
      rvDirs[p.folder] = rvDirs[p.folder] || folder(p.folder, reviews);
      add({ id: p.id, name: p.name, parents: [rvDirs[p.folder]], mimeType: 'application/pdf', from: 'sample/' + p.file, size: p.size });
    });
    put('reviews.json', { v: 1, prefs: {}, groups: byId(rv.groups.map((g, i) => Object.assign({ at: daysAgo(90), order: i }, g))),
      items: byId(rv.items.map(x => Object.assign({ decision: '', groups: [], ms: '', round: '' }, x, { at: daysAgo(x.done || 0) - 60000, added: daysAgo(x.added), done: x.done ? daysAgo(x.done) : null, due: day(x.due) }))) });
    put('marks.json', { v: 1, files: Object.fromEntries(Object.entries(s.marks).map(([id, m]) => [id, { k: m.k, at, h: m.h }])), token: '1' });
  }
  let stocked = null;
  const ready = () => stocked || (stocked = (async () => {
    const r = await realFetch('sample/sample.json?v=2026-12-22.09');
    if (!r.ok) throw new DriveError(503, 'The sample library couldn\u2019t be loaded (' + r.status + ').');
    stock(await r.json());
  })().catch(e => { stocked = null; throw e instanceof DriveError ? e : new DriveError(503, 'The sample library couldn\u2019t be loaded: ' + e.message); }));
  // Signed in, as far as server.js can tell, for as long as the page is open.
  [['provider', 'google'], ['access', 'full'], ['token', { value: 'try', at: Date.now(), expiresIn: 1e9, scope: 'https://www.googleapis.com/auth/drive' }]]
    .forEach(([k, v]) => memoryStorage.setItem('liblande.pages.' + k, JSON.stringify(v)));
  // Reviews on from the start (as prefs.json has it), so it isn't announced as new.
  memoryStorage.setItem('landelib.reviewsOn', 'true');

  window.LIBLANDE_TRY = { files: () => Array.from(items.values()).map(record), dropLibraries };
})();
