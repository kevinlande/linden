/*
 * Linden on GitHub Pages: a library's files in Dropbox.
 *
 * makeLiblandeDropboxStorage(dropbox): the same storage as Google Drive's
 * (makeDriveStorage in builder.js: what the builder, edits.js and
 * server.js call), over Dropbox's HTTP API (docs/dropbox-plan.md, stage
 * 4). dropbox(url, init) is an authorised request to Dropbox: it gives
 * back the response whatever its status (having waited out a 429 itself),
 * and throws, with .offline, only when Dropbox couldn't be reached.
 *
 * How Drive's records are kept here:
 * - IDs are Dropbox's ("id:..."), which stay with a file when it's moved
 *   or renamed; 'root' is the top of the Dropbox. A folder's path is
 *   looked up when one's needed (a folder renamed meanwhile is found where
 *   it is now, never made again where it was).
 * - parents: the folder's ID (one call more, only when asked for).
 * - modifiedTime: when Dropbox last saved it, with the version's last
 *   digits as its thousandths of a second, so that any change, even in
 *   the same second, changes it (edits.js compares them before writing).
 *   createdTime: the same (Dropbox doesn't keep when a file was made; the
 *   files this is asked about, backups, are never changed once made).
 * - properties and appProperties: kept in a small hidden file,
 *   .linden-properties.json, in the file's folder (a folder's own, in it).
 * - trashed: Dropbox's deleted files, kept by Dropbox to restore.
 * - A replace given the modifiedTime it was read at is refused (an error
 *   with status 412) if the file changed since: Dropbox's own check.
 */
(function (root) {
  'use strict';
  const FOLDER = 'application/vnd.google-apps.folder';
  const API = 'https://api.dropboxapi.com/2/', CONTENT = 'https://content.dropboxapi.com/2/';
  const PROPS = '.linden-properties.json';
  const MAX_FILES = 40000;
  const TYPES = { pdf: 'application/pdf', bib: 'text/plain', txt: 'text/plain', json: 'application/json', gz: 'application/gzip', md: 'text/markdown', html: 'text/html' };
  const typeOf = name => TYPES[((/\.([^.]+)$/.exec(name) || [])[1] || '').toLowerCase()] || 'application/octet-stream';
  const dirOf = p => p.slice(0, p.lastIndexOf('/'));
  const nameKey = s => String(s).normalize('NFC').toLowerCase();
  // (Dropbox-API-Arg is a header: ASCII only, the rest escaped.)
  const headerJson = v => JSON.stringify(v).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  // (A version's last digits as thousandths of a second: see above.)
  const stamp = md => md.server_modified ? md.server_modified.replace(/(\.\d+)?Z$/, '') + '.' + String(parseInt(String(md.rev || '0').slice(-6), 16) % 1000).padStart(3, '0') + 'Z' : undefined;

  function makeDropboxStorage(dropbox) {
    // An error as Drive's are: status (404 for a file that isn't there,
    // 412 for one changed since), and Dropbox's own words.
    const fail = async (res, what) => {
      let summary = '';
      try { const j = await res.json(); summary = j.error_summary || ''; } catch (e) { /* not JSON */ }
      const err = new Error('Dropbox: ' + what + ' failed (' + res.status + (summary ? ': ' + summary : '') + ')');
      err.status = res.status === 409 && /not_found/.test(summary) ? 404 : res.status === 409 && /conflict/.test(summary) ? 412 : res.status;
      err.summary = summary;
      throw err;
    };
    const rpc = async (ep, arg) => {
      const res = await dropbox(API + ep, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(arg) });
      if (!res.ok) await fail(res, ep);
      return res.json();
    };
    const content = async (ep, arg, body) => {
      const headers = { 'Dropbox-API-Arg': headerJson(arg) };
      if (body !== undefined) headers['Content-Type'] = 'application/octet-stream';
      const res = await dropbox(CONTENT + ep, { method: 'POST', headers, body });
      if (!res.ok) await fail(res, ep);
      return res;
    };
    const at = id => (id === 'root' ? '' : id);

    // Files' versions as last seen, by ID: a replace checks against it.
    const seen = {};
    const record = (md, parentId) => {
      const folder = md['.tag'] === 'folder';
      const r = { id: md.id, name: md.name, mimeType: folder ? FOLDER : typeOf(md.name), trashed: md['.tag'] === 'deleted' };
      if (!folder && md.server_modified) {
        r.modifiedTime = r.createdTime = stamp(md);
        r.size = String(md.size || 0);
        r.md5Checksum = md.content_hash;
        r.version = md.rev;
        seen[md.id] = { modifiedTime: r.modifiedTime, rev: md.rev };
      }
      if (parentId) r.parents = [parentId];
      Object.defineProperty(r, 'pathLower', { value: md.path_lower, enumerable: false });
      return r;
    };

    // A folder's path now (lower case: Dropbox's paths are case-blind).
    async function folderPath(id) {
      if (id === 'root' || !id) return '';
      const md = await rpc('files/get_metadata', { path: id });
      if (md['.tag'] !== 'folder') { const e = new Error('Dropbox: not a folder'); e.status = 400; throw e; }
      return md.path_lower;
    }
    async function parentOf(pathLower) {
      const up = dirOf(pathLower);
      return up ? (await rpc('files/get_metadata', { path: up })).id : 'root';
    }

    // Every entry of a folder (and all below it, if recursive).
    async function list(id, recursive) {
      const out = [];
      let j;
      try { j = await rpc('files/list_folder', { path: at(id), recursive: !!recursive, limit: 2000 }); } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
      for (;;) {
        j.entries.forEach(m => out.push(m));
        if (!j.has_more) break;
        j = await rpc('files/list_folder/continue', { cursor: j.cursor });
      }
      return out;
    }

    /* ---- properties (the hidden file) */
    const propsIn = async folderId => {
      const f = await rpc('files/get_metadata', { path: (await folderPath(folderId)) + '/' + PROPS }).catch(e => { if (e.status === 404) return null; throw e; });
      if (!f) return {};
      try { return JSON.parse(new TextDecoder().decode(await (await content('files/download', { path: f.id })).arrayBuffer())) || {}; } catch (e) {
        if (e.status) throw e;
        return {};
      }
    };
    // (A file's, in its folder; a folder's own, in it, under '.'.)
    const propsHome = async (id, pathLower, folder) => (folder ? [id, '.'] : [await parentOf(pathLower), id]);
    async function readProps(r) {
      const [home, key] = await propsHome(r.id, r.pathLower, r.mimeType === FOLDER);
      return (await propsIn(home))[key] || {};
    }
    async function writeProps(id, pathLower, folder, changes) {
      const [home, key] = await propsHome(id, pathLower, folder);
      const all = await propsIn(home), mine = all[key] = all[key] || {};
      for (const k of ['properties', 'appProperties']) {
        if (!changes[k]) continue;
        mine[k] = Object.assign({}, mine[k] || {}, changes[k]);
        // (As Drive: null takes one away.)
        Object.keys(mine[k]).forEach(p => { if (mine[k][p] == null) delete mine[k][p]; });
      }
      await content('files/upload', { path: (await folderPath(home)) + '/' + PROPS, mode: 'overwrite', mute: true }, new Blob([JSON.stringify(all)]));
    }
    const wantsProps = fields => /(^|,)\s*(app)?[pP]roperties/.test(fields || '');
    async function withProps(list_, fields, home) {
      if (!wantsProps(fields) || !list_.length) return list_;
      const shared = home ? await propsIn(home) : null;
      for (const r of list_) {
        const p = r.mimeType === FOLDER ? await readProps(r) : shared ? shared[r.id] || {} : await readProps(r);
        if (p.properties) r.properties = p.properties;
        if (p.appProperties) r.appProperties = p.appProperties;
      }
      return list_;
    }

    const S = {
      kind: 'dropbox',
      root: 'root',
      async meta(id, fields) {
        if (id === 'root') return { id: 'root', name: '', mimeType: FOLDER, parents: [], trashed: false };
        let md;
        try { md = await rpc('files/get_metadata', { path: id }); } catch (e) {
          // (One deleted: as Drive's trash.)
          if (e.status === 404 && /trashed/.test(fields || '') && seen[id]) return { id, trashed: true };
          throw e;
        }
        const r = record(md);
        if (/parents/.test(fields || '')) r.parents = [await parentOf(md.path_lower)];
        return (await withProps([r], fields))[0];
      },
      async children(parentId, o = {}) {
        const all = await list(parentId);
        if (!all) return [];
        const want = o.name != null ? nameKey(o.name) : null, part = o.nameContains ? nameKey(o.nameContains) : null;
        let out = all.filter(m => m['.tag'] !== 'deleted' && m.name !== PROPS).map(m => record(m, parentId))
          .filter(r => (!o.folders || r.mimeType === FOLDER) && (want == null || nameKey(r.name) === want) &&
            (!part || nameKey(r.name).includes(part)) && (!o.createdBefore || (r.createdTime && r.createdTime < o.createdBefore)));
        const order = /^(\w+)( desc)?$/.exec(o.order || '');
        if (order) out.sort((a, b) => String(a[order[1]] || '').localeCompare(String(b[order[1]] || '')) * (order[2] ? -1 : 1));
        return withProps(out, o.fields, parentId);
      },
      // The newest one with that name (or null).
      named: async (parentId, name, fields, folder) =>
        (await S.children(parentId, { name, folders: folder, fields, order: 'modifiedTime desc' }))[0] || null,
      // Every file (or folder) in the Dropbox (Drive's limited access only
      // needs this; here, for the same answer).
      async everything(o = {}) {
        const t = await S.tree('root', '');
        const ids = o.folders ? Object.values(t.folders).filter(id => id !== 'root') : Object.values(t.files);
        return ids.map(id => Object.assign({ id, name: t.names[id] }, t.up[id] ? { parents: [t.up[id]] } : {}, o.folders ? { mimeType: FOLDER } : {}));
      },
      bytes: async id => (await content('files/download', { path: id })).arrayBuffer(),
      async mkdir(parentId, name) {
        const path = (await folderPath(parentId)) + '/' + name;
        try { return record((await rpc('files/create_folder_v2', { path, autorename: false })).metadata, parentId); } catch (e) {
          // (There already: that one, as a second of the same name can't be.)
          if (e.status !== 412) throw e;
          const md = await rpc('files/get_metadata', { path });
          if (md['.tag'] !== 'folder') throw e;
          return record(md, parentId);
        }
      },
      // A new file (beside one of the same name: "name (1)", as Dropbox
      // can't hold two).
      async create(parentId, name, body, type, o = {}) {
        const res = await content('files/upload', { path: (await folderPath(parentId)) + '/' + name, mode: 'add', autorename: true, mute: true }, body);
        const r = record(await res.json(), parentId);
        if (o.properties) await writeProps(r.id, r.pathLower, false, { properties: o.properties });
        return r;
      },
      // A file's content replaced (its ID kept). ifModified: the
      // modifiedTime it was read at; refused (412) if it changed since.
      async replace(id, body, type, fields, ifModified) {
        const was = seen[id];
        const mode = ifModified && was && was.modifiedTime === ifModified ? { '.tag': 'update', update: was.rev } : 'overwrite';
        if (ifModified && mode === 'overwrite') {
          // (Not seen at that time here: looked at now.)
          const now = await S.meta(id, 'modifiedTime');
          if (now.modifiedTime !== ifModified) { const e = new Error('Dropbox: the file changed since it was read'); e.status = 412; throw e; }
          return S.replace(id, body, type, fields, ifModified);
        }
        const res = await content('files/upload', { path: id, mode, autorename: false, mute: true }, body);
        return record(await res.json());
      },
      // A file in a folder by name, written in place (keeping its ID) or
      // made, with properties if given.
      async writeFile(folderId, name, body, type, properties) {
        const res = await content('files/upload', { path: (await folderPath(folderId)) + '/' + name, mode: 'overwrite', autorename: false, mute: true }, body);
        const r = record(await res.json(), folderId);
        if (properties) await writeProps(r.id, r.pathLower, false, { properties });
        return r;
      },
      // Its record changed: name, properties, appProperties, trashed.
      async update(id, changes = {}) {
        const md = await rpc('files/get_metadata', { path: id });
        if (changes.properties || changes.appProperties) await writeProps(id, md.path_lower, md['.tag'] === 'folder', changes);
        if (changes.name != null && changes.name !== md.name) await rpc('files/move_v2', { from_path: id, to_path: dirOf(md.path_lower) + '/' + changes.name, autorename: false });
        if (changes.trashed) await rpc('files/delete_v2', { path: id });
        return { id };
      },
      // Moved to another folder (to: null for the one it's in), and
      // renamed if a name is given. (from: Drive's; not needed here.)
      async move(id, toId, fromId, name) {
        const md = await rpc('files/get_metadata', { path: id });
        const dir = toId ? await folderPath(toId) : dirOf(md.path_lower), to = dir + '/' + (name != null ? name : md.name);
        if (to.toLowerCase() === md.path_lower && (name == null || name === md.name)) return { id };
        await rpc('files/move_v2', { from_path: id, to_path: to, autorename: false });
        return { id };
      },
      trash: id => rpc('files/delete_v2', { path: id }).then(() => ({ id })),
      async copy(id, parentId, name, fields) {
        const from = name != null ? null : await rpc('files/get_metadata', { path: id });
        const to = (await folderPath(parentId)) + '/' + (name != null ? name : from.name);
        return record((await rpc('files/copy_v2', { from_path: id, to_path: to, autorename: true })).metadata, parentId);
      },
      // Every file and folder under a folder, with paths from `prefix`
      // (names as written; one listing, a page per 2,000).
      async tree(rootId, prefix) {
        const rootKey = prefix || '';
        const base = rootId === 'root' ? '' : await folderPath(rootId);
        const all = (await list(rootId, true)) || [];
        const files = {}, folders = {}, names = {}, up = {};
        folders[rootKey] = rootId;
        const pathOf = { [base]: rootKey }, idOf = { [base]: rootId };
        // (Folders before what's in them.)
        const live = all.filter(m => m['.tag'] !== 'deleted' && m.path_lower !== base && m.name !== PROPS)
          .sort((a, b) => a.path_lower.split('/').length - b.path_lower.split('/').length);
        if (live.length > MAX_FILES) throw new Error('The papers folder holds more than ' + MAX_FILES + ' files. Choose the folder that holds just your papers.');
        for (const m of live) {
          const parent = dirOf(m.path_lower);
          if (!(parent in pathOf)) continue;
          const path = (pathOf[parent] ? pathOf[parent] + '/' : '') + m.name;
          names[m.id] = m.name; up[m.id] = idOf[parent];
          if (m['.tag'] === 'folder') { folders[path] = m.id; pathOf[m.path_lower] = path; idOf[m.path_lower] = m.id; } else files[path] = m.id;
        }
        return Object.defineProperties({ files, folders }, { names: { value: names }, up: { value: up } });
      },
    };
    return S;
  }
  root.makeLiblandeDropboxStorage = makeDropboxStorage;
})(typeof self !== 'undefined' ? self : globalThis);
