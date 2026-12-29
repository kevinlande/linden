// Linden: where the library's files are (Google Drive): every request the app makes for one, and the addresses its copies are kept under on this device.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/files.js'] = '2026-12-29.04';
/* ---- the files, in Google Drive */
// Everything the app itself asks of the storage the PDFs are in, here in
// one place (docs/storage-plan.md, stage 1), so that another storage
// (Dropbox, OneDrive) is another FILES, not changes all through the app.
// The server's side (the .bib, the library, the Linden folder) has its own:
// the storage in pages/builder.js. Requests answer as fetch does (a
// Response), each caller checking it as before. Google Docs, for Cite
// Check, stay Google's (citecheck.js).
const DRIVE_API = 'https:\/\/www.googleapis.com/drive/v3/', DRIVE_UPLOAD = 'https:\/\/www.googleapis.com/upload/drive/v3/';
/* ---- or in Dropbox (docs/dropbox-plan.md, stage 6) */
// A paper in Dropbox (its ID "id:...", never like Drive's) has an address
// of Linden's own in Drive's form, kept on this device as Drive's are,
// and answered as Drive's would be: by sw.js, or, with no sw.js that knows
// them, here (pages/dropbox-files.js). Never sent to the site itself.
const inDropbox = id => /^id:/.test(String(id));
const DBX_FILES = new URL('_dbx/files/', location.href).href, DBX_UPLOAD = new URL('_dbx/upload/', location.href).href;
const dbxStore = () => window.LIBLANDE_STORE || null;
const dbxKind = () => (dbxStore() && dbxStore().kind()) || 'google';
// (Whether the offline worker running knows Dropbox's addresses: one from
// before them wouldn't, and would send one on to the site.)
let dbxSw = null;
function dbxViaSw() {
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!sw || !window.MessageChannel) return Promise.resolve(false);
  if (dbxSw && dbxSw.sw === sw) return dbxSw.yes;
  const ch = new MessageChannel();
  const yes = new Promise(done => { ch.port1.onmessage = ev => done(!!(ev.data && ev.data.dropbox)); setTimeout(() => done(false), 1500); });
  sw.postMessage({ type: 'dropbox?' }, [ch.port2]);
  dbxSw = { sw, yes };
  return yes;
}
// A request for a paper in Dropbox: with this device's sign-in (renewed if
// it's run out) or a token given; given up after ms with no answer.
async function dbxFetch(url, opts = {}, ms, token) {
  const send = (await dbxViaSw()) ? fetch : (u, o) => window.liblandeDropboxAsDrive(u, o);
  const go = async t => {
    const headers = Object.assign({}, opts.headers, { Authorization: 'Bearer ' + t });
    const rootNs = dbxStore() && dbxStore().root();
    if (rootNs) headers['Dropbox-API-Path-Root'] = JSON.stringify({ '.tag': 'root', root: rootNs });
    const o = Object.assign({}, opts, { headers });
    if (!ms || !window.AbortController) return send(url, o);
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
    try {
      const r = await send(url, Object.assign(o, { signal: stop.signal }));
      return new Response(await r.arrayBuffer(), { status: r.status, statusText: r.statusText, headers: r.headers });
    } catch (err) {
      if (stop.signal.aborted) { const e = new Error('Dropbox can\u2019t be reached just now (no answer).'); e.noAnswer = true; throw e; }
      throw err;
    } finally { clearTimeout(timer); }
  };
  let r = await go(token || await driveToken());
  if (r.status === 401 && !token) r = await go(await driveToken(true));
  if (!r.headers.get('X-LibLande-Kept')) {   // keep-name
    window.LIBLANDE_NET_OK_AT = Date.now();
    if (window.LIBLANDE_REACHABLE === false) window.dispatchEvent(new CustomEvent('liblande-net-ok'));
  }
  return r;
}
// Dropbox's changes, as Drive's (FILES.changesStart, FILES.changes): a
// cursor on the whole Dropbox. One that's no good any more (or Drive's,
// from before): a new one, with no changes.
const dbxJson = v => new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } });
async function dbxRpc(ep, arg) {
  return dbxStore().dropbox('https:\/\/api.dropboxapi.com/2/' + ep, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(arg) });
}
async function dbxChangesStart() {
  const r = await dbxRpc('files/list_folder/get_latest_cursor', { path: '', recursive: true, include_deleted: true });
  return r.ok ? dbxJson({ startPageToken: 'dbx:' + (await r.json()).cursor }) : r;
}
async function dbxChanges(tok) {
  if (!/^dbx:/.test(tok)) return dbxChangesStart().then(async r => (r.ok ? dbxJson({ changes: [], newStartPageToken: (await r.json()).startPageToken }) : r));
  const r = await dbxRpc('files/list_folder/continue', { cursor: tok.slice(4) });
  if (r.status === 409) return dbxChanges('');
  if (!r.ok) return r;
  const j = await r.json(), next = 'dbx:' + j.cursor;
  // (A file deleted has no ID in Dropbox's list: one never read again
  // either way, and the library's next build lets it go.)
  return dbxJson({ changes: (j.entries || []).filter(e => e.id).map(e => ({ fileId: e.id })), nextPageToken: j.has_more ? next : undefined, newStartPageToken: j.has_more ? undefined : next });
}
// The storage's name, in what Linden says (the Features and the tour
// aside: they're about Linden, not this device's sign-in).
// (A PDF or a document picked from Google Drive: not with Dropbox, nor
// when trying Linden out.)
const driveHere = () => dbxKind() !== 'dropbox' && !window.LIBLANDE_TRY;
const STORE_NAME = () => (dbxKind() === 'dropbox' ? 'Dropbox' : 'Google Drive');
const STORE_SHORT = () => (dbxKind() === 'dropbox' ? 'Dropbox' : 'Drive');
const STORE_TRASH = () => (dbxKind() === 'dropbox' ? 'Dropbox\u2019s deleted files' : 'Google Drive\u2019s trash');
const FILES = {
  // Kept on this device. A paper's copy is kept under the address it came
  // from (sw.js keeps it on its way: the two must agree), its checksum
  // beside it, and Linden's own notes (the choice of how many, the
  // papers kept for lists) under made-up names in the same place.
  key: id => (inDropbox(id) ? DBX_FILES : DRIVE_API + 'files/') + encodeURIComponent(id) + '?alt=media',
  sumKey: id => (inDropbox(id) ? DBX_FILES : DRIVE_API + 'files/') + encodeURIComponent(id) + '?fields=md5Checksum',
  noteKey: name => DRIVE_API + 'files/__' + name + '__',
  // (A key's file id; '' for one that isn't a paper's.)
  idOfKey(url) { const m = /\/files\/([^/?]+)\?alt=media/.exec(url); return m ? decodeURIComponent(m[1]) : ''; },
  // A PDF: with this device's token, renewed if it's run out (googleFetch);
  // or with a token given, as it is.
  get: (id, opts, ms) => (inDropbox(id) ? dbxFetch(FILES.key(id), opts || {}, ms) : googleFetch(FILES.key(id), opts || {}, ms)),
  getWith: (id, token, opts) => (inDropbox(id) ? dbxFetch(FILES.key(id), opts || {}, 0, token)
    : fetch(FILES.key(id), Object.assign({}, opts, { headers: Object.assign({}, opts && opts.headers, { Authorization: 'Bearer ' + token }) }))),
  // Its details (Drive's fields: size, md5Checksum; Dropbox's, as Drive's).
  meta: (id, fields, ms) => (inDropbox(id) ? dbxFetch(DBX_FILES + encodeURIComponent(id) + '?fields=' + fields, {}, ms)
    : googleFetch(DRIVE_API + 'files/' + encodeURIComponent(id) + '?fields=' + fields, {}, ms)),
  metaWith: (id, fields, token) => (inDropbox(id) ? dbxFetch(DBX_FILES + encodeURIComponent(id) + '?fields=' + fields, {}, 0, token)
    : fetch(DRIVE_API + 'files/' + encodeURIComponent(id) + '?fields=' + fields, { headers: { Authorization: 'Bearer ' + token } })),
  // A PDF written over with new bytes (its marks); answers with its new md5Checksum.
  replace: (id, bytes, ms) => (inDropbox(id)
    ? dbxFetch(DBX_UPLOAD + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/pdf' }, body: bytes }, ms)
    : googleFetch(DRIVE_UPLOAD + 'files/' + encodeURIComponent(id) + '?uploadType=media&fields=md5Checksum',
      { method: 'PATCH', headers: { 'Content-Type': 'application/pdf' }, body: bytes }, ms)),
  // A new PDF in a folder; answers with its id. (In Dropbox: through the
  // storage, as setup's files are; one of the same name already there
  // gets "name (1)".)
  create(folderId, name, file, token, signal) {
    if (dbxKind() === 'dropbox') return dbxStore().files().create(folderId, name, file, 'application/pdf').then(f => dbxJson({ id: f.id }));
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name, parents: [folderId], mimeType: 'application/pdf' })], { type: 'application/json' }));
    form.append('file', file);
    return fetch(DRIVE_UPLOAD + 'files?uploadType=multipart&fields=id',
      Object.assign({ method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form }, signal ? { signal } : {}));
  },
  // The newest file of this name in a folder, made since `since` (one
  // that arrived though its answer didn't); answers with files(id,createdTime).
  madeSince(folderId, name, since, token, ms) {
    if (dbxKind() === 'dropbox') return dbxStore().files().named(folderId, name, 'id,createdTime').then(f => dbxJson({ files: f && f.createdTime > since ? [{ id: f.id, createdTime: f.createdTime }] : [] }));
    const q = `'${folderId}' in parents and name = '${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and trashed = false and createdTime > '${since}'`;
    return fetchWithin(DRIVE_API + 'files?q=' + encodeURIComponent(q) + '&fields=files(id,createdTime)&orderBy=createdTime desc', { headers: { Authorization: 'Bearer ' + token } }, ms);
  },
  // A copy, in a folder, named so.
  copy: (id, name, folderId, token) => (dbxKind() === 'dropbox' ? dbxStore().files().copy(id, folderId, name).then(f => dbxJson({ id: f.id })) : fetch(DRIVE_API + 'files/' + encodeURIComponent(id) + '/copy?fields=id', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, parents: [folderId] }),
  })),
  // What's changed since a token (Drive's changes): the first token, then
  // pages of changes(fileId), each with nextPageToken or newStartPageToken.
  changesStart: () => (dbxKind() === 'dropbox' ? dbxChangesStart() : googleFetch(DRIVE_API + 'changes/startPageToken')),
  changes: tok => (dbxKind() === 'dropbox' ? dbxChanges(tok) : googleFetch(DRIVE_API + 'changes?pageSize=1000&fields=nextPageToken,newStartPageToken,changes(fileId)&pageToken=' + encodeURIComponent(tok))),
  // An address of the storage's own, asked to see if it can be reached
  // (any answer will do; it isn't signed).
  get reachUrl() { return dbxKind() === 'dropbox' ? 'https:\/\/api.dropboxapi.com/2/check/app' : DRIVE_API + 'about?fields=kind'; },
  // A file opened in Drive's own page (or, with no id, looked for there).
  // (In Dropbox: its own pages, where the file is found by name.)
  link: f => inDropbox(f.id) || (!f.id && dbxKind() === 'dropbox') ? 'https:\/\/www.dropbox.com/search/personal?query=' + encodeURIComponent((f.n || '').split('/').pop().replace(/\.[^.]+$/, ''))
    : f.id
    ? 'https:\/\/drive.google.com/file/d/' + encodeURIComponent(f.id) + '/view'
    : 'https:\/\/drive.google.com/drive/search?q=' + encodeURIComponent('"' + f.n.replace(/\.[^.]+$/, '').replace(/[\s,]+\d*\s*$/, '') + '"'),
};
