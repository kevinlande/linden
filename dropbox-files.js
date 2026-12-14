/*
 * Linden on GitHub Pages: a paper in Dropbox, asked for as one in Google
 * Drive is (docs/dropbox-plan.md, stage 6).
 *
 * The app's requests for papers (app/files.js) and the offline worker
 * (sw.js), which keeps papers on the device as they're fetched, both work
 * with Drive's plain requests: a GET for a paper's bytes or its details, a
 * PATCH for new bytes. Dropbox's are POSTs, with what's wanted in a
 * header, which a cache can't keep by address. So a paper in Dropbox has
 * an address of Linden's own, in Drive's form:
 *
 *   <site>/_dbx/files/<id>?alt=media        its bytes (a Range for part)
 *   <site>/_dbx/files/<id>?fields=...       its details
 *   <site>/_dbx/upload/<id>  (PATCH)        new bytes
 *
 * and liblandeDropboxAsDrive(url, init) makes Dropbox's request for one
 * and answers as Drive would: the bytes, or JSON with id, name, size (a
 * string) and md5Checksum (Dropbox's content_hash: like Drive's md5, it
 * changes when, and only when, the bytes do), 404 for a file that isn't
 * there. init carries the Authorization (and, for a team's space,
 * Dropbox-API-Path-Root) to send on. These addresses never leave the
 * device: sw.js answers them, or the page calls this itself.
 */
(function (root) {
  'use strict';
  const API = 'https://api.dropboxapi.com/2/', CONTENT = 'https://content.dropboxapi.com/2/';
  const headerJson = v => JSON.stringify(v).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  // (Dropbox's errors as Drive's: a file not there, 404.)
  const asError = async res => {
    let j = {};
    try { j = await res.json(); } catch (e) { /* not JSON */ }
    const summary = j.error_summary || '';
    return json({ error: { message: 'Dropbox: ' + (summary || res.status) } }, res.status === 409 && /not_found/.test(summary) ? 404 : res.status);
  };
  const details = md => ({ id: md.id, name: md.name, size: String(md.size || 0), md5Checksum: md.content_hash || null, version: md.rev, modifiedTime: md.server_modified });

  // What an address asks for: { kind: 'media'|'meta'|'upload', id }, or null.
  function dropboxAddress(url) {
    const m = /\/_dbx\/(files|upload)\/([^/?#]+)(\?[^#]*)?$/.exec(String(url));
    if (!m) return null;
    const id = decodeURIComponent(m[2]), q = new URLSearchParams(m[3] || '');
    if (!/^id:/.test(id)) return null;
    if (m[1] === 'upload') return { kind: 'upload', id };
    return q.get('alt') === 'media' ? { kind: 'media', id } : { kind: 'meta', id };
  }

  async function dropboxAsDrive(url, init) {
    const a = dropboxAddress(url);
    if (!a) return json({ error: { message: 'Not a paper’s address' } }, 400);
    init = init || {};
    const given = new Headers(init.headers || {});
    const headers = { Authorization: given.get('Authorization') || '' };
    if (given.get('Dropbox-API-Path-Root')) headers['Dropbox-API-Path-Root'] = given.get('Dropbox-API-Path-Root');
    const signal = init.signal;
    if (a.kind === 'media') {
      headers['Dropbox-API-Arg'] = headerJson({ path: a.id });
      if (given.get('Range')) headers.Range = given.get('Range');
      const res = await fetch(CONTENT + 'files/download', { method: 'POST', headers, signal });
      if (!res.ok && res.status !== 206) return asError(res);
      let md = {};
      try { md = JSON.parse(res.headers.get('Dropbox-API-Result') || '{}'); } catch (e) { /* none */ }
      const out = new Headers({ 'Content-Type': 'application/pdf' });
      if (res.headers.get('Content-Length')) out.set('Content-Length', res.headers.get('Content-Length'));
      else if (md.size != null && res.status === 200) out.set('Content-Length', String(md.size));
      if (res.headers.get('Content-Range')) out.set('Content-Range', res.headers.get('Content-Range'));
      // (The version these bytes are: kept with them by sw.js.)
      if (md.content_hash) out.set('X-LibLande-Sum', md.content_hash);   // keep-name
      return new Response(res.body, { status: res.status, headers: out });
    }
    if (a.kind === 'meta') {
      headers['Content-Type'] = 'application/json';
      const res = await fetch(API + 'files/get_metadata', { method: 'POST', headers, body: JSON.stringify({ path: a.id }), signal });
      if (!res.ok) return asError(res);
      const md = await res.json();
      if (md['.tag'] !== 'file') return json({ error: { message: 'Dropbox: not a file' } }, 404);
      return json(details(md));
    }
    // New bytes, written in place (its ID kept). (Whether it changed
    // elsewhere first is the app's check, as with Drive: md5Checksum.)
    headers['Dropbox-API-Arg'] = headerJson({ path: a.id, mode: 'overwrite', autorename: false, mute: true });
    headers['Content-Type'] = 'application/octet-stream';
    // (The body may come as a promise of it: sw.js reads it from the request.)
    const res = await fetch(CONTENT + 'files/upload', { method: 'POST', headers, body: await init.body, signal });
    if (!res.ok) return asError(res);
    return json(details(await res.json()));
  }

  root.liblandeDropboxAddress = dropboxAddress;
  root.liblandeDropboxAsDrive = dropboxAsDrive;
})(typeof self !== 'undefined' ? self : this);
