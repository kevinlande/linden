/*
 * Linden on GitHub Pages: its server, in the browser.
 *
 * The page (index.html) talks to its server through google.script.run, as
 * it did when Apps Script served it (until 2026-10-04; Code.gs is kept in
 * the repo as a record). Here that's answered in the browser,
 * with Google Drive's web API and a Drive sign-in: the status, settings
 * (LibLande/settings.json) and preferences (prefs.json), the library's
 * download, PDF backups, thumbnails, DOI lookups (from Crossref) and
 * exports; the library is built here (builder.js) when the .bib or the
 * inbox has changed, on opening and on Refresh; and adding and editing
 * entries, groups and the reading list change the .bib here
 * (edits.js), with the same checks and backups as Code.gs had.
 */
(() => {
  'use strict';
  window.LIBLANDE_PAGES = true;
  // (Which version each part of the app is from: index.html checks they
  // match. build.py fills it in.)
  (window.LIBLANDE_PARTS = window.LIBLANDE_PARTS || {}).server = '2026-12-29.04';
  const CLIENT_ID = '789682218462-98mjugngb46ttd01ucp9dcj71ufspjgn.apps.googleusercontent.com';
  // Google Drive, in one of two ways (docs/drive-file-plan.md):
  // full: all of Drive (your .bib, papers and LibLande folder wherever
  //   they are); Google warns that Linden isn't verified.
  // limited: only files Linden made and files picked in Google's picker;
  //   no warning.
  const SCOPES = { full: 'https://www.googleapis.com/auth/drive', limited: 'https://www.googleapis.com/auth/drive.file' };
  // Google's picker: the project's key (build.py fills it in from
  // pages/picker-key.txt) and number.
  const PICKER_KEY = 'AIzaSyCJ4i0w4SpEo6DS9Y9OjMUWgPYzeUIIg7g', APP_ID = CLIENT_ID.split('-')[0];
  const API = 'https://www.googleapis.com/drive/v3/';
  const FOLDER = 'application/vnd.google-apps.folder';
  // As in Code.gs.
  const DATA_FOLDER = 'LibLande', LIBRARY_FILE = 'library.json.gz',   // keep-name: the folder in Drive
    READING_FILE = 'reading-list.json', BACKUP_FOLDER = 'Backups', PDF_BACKUP_DAYS = 60, ZOTERO_FILE = 'zotero.json';
  // Online: as the browser says, and as the page's check finds (a request
  // to Google answering: see REACH in library.js). The browser says it's
  // online on Wi-Fi with no internet.
  const online = () => navigator.onLine && window.LIBLANDE_REACHABLE !== false;
  // A token is renewed on a tap after 50 minutes (it lasts an hour).
  const RENEW_AFTER = 50 * 60 * 1000;

  const store = {
    get(k, d) { try { const v = localStorage.getItem('liblande.pages.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('liblande.pages.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  /* ------------------------------------------------------------ which storage */
  // Google Drive or Dropbox (docs/dropbox-plan.md, stage 5): chosen at
  // the first sign-in on a device and kept on it; Sign out forgets it. A
  // device signed in to Google before there was a choice: Google.
  let provider = store.get('provider', null);
  if (!provider && (store.get('token', null) || store.get('email', '') || store.get('access', null))) { provider = 'google'; store.set('provider', provider); }
  const isDropbox = () => provider === 'dropbox';
  const WHERE = () => (isDropbox() ? 'Dropbox' : 'Google Drive');

  /* ------------------------------------------------------------ sign-in */
  // Google only opens its sign-in window straight after a tap, so a token
  // that's missing or has run out waits for one: a bar asks for it, and any
  // tap will do. A token kept from last time is used while it lasts.
  let token = store.get('token', null);   // {value, at, expiresIn, scope}
  // Which access this device uses. (A device signed in before there was a
  // choice has full access; one never signed in asks, at sign-in.)
  let access = store.get('access', null);
  // (Its token may have gone; a remembered email says it signed in.)
  if (!access && ((token && token.scope === SCOPES.full) || store.get('email', ''))) { access = 'full'; store.set('access', access); }
  const scope = () => SCOPES[access || 'full'];
  // (One asked for with other permissions is asked for again.)
  if (token && token.scope !== scope()) token = null;
  let email = store.get('email', '');
  let client = null, asking = false, waiters = [];
  const age = () => (token ? Date.now() - token.at : Infinity);
  const valid = () => !!token && age() < token.expiresIn * 1000 - 60 * 1000;

  function makeClient() {
    if (client || !window.google || !google.accounts || !google.accounts.oauth2) return;
    client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: scope(),
      // (Limited: not the full access this account may have given Linden
      // before, only the limited one.)
      include_granted_scopes: access !== 'limited',
      callback: resp => {
        asking = false;
        if (resp.error) { bar('Google didn’t sign you in (' + resp.error + '). Tap to try again.'); return; }
        token = { value: resp.access_token, at: Date.now(), expiresIn: +resp.expires_in || 3600, scope: scope() };
        store.set('token', token);
        bar(null);
        window.LIBLANDE_SIGNIN_WAIT = 0;
        // (Changes kept meanwhile: sent now.)
        setTimeout(() => { flushOutbox().catch(() => {}); }, 1500);
        const w = waiters; waiters = [];
        w.forEach(f => f(token.value));
        if (!email) whoAmI();
      },
      error_callback: err => {
        asking = false;
        bar(!navigator.onLine ? OFFLINE_BAR() : (err && err.type === 'popup_closed' ? 'Sign-in was closed' : 'Sign-in didn’t finish') + '. Tap to try again.');
      },
    });
  }
  // (Offline, Google's window can't open: it would only show Safari's
  // "not connected" page. Back online, a tap asks again.)
  const OFFLINE_BAR = () => 'You\u2019re offline. Linden will reconnect to ' + WHERE() + ' when you\u2019re back online.';
  function ask() {
    if (!online()) { bar(OFFLINE_BAR()); return; }
    // (Never signed in on this device: where the library is, then, for
    // Google, full or limited access.)
    if (!provider || (!isDropbox() && !access)) { chooser(); return; }
    if (isDropbox()) { dropboxSignIn(); return; }
    makeClient();
    if (!client || asking) return;
    asking = true;
    const opts = { prompt: email ? '' : 'consent' };
    if (email) opts.login_hint = email;
    try { client.requestAccessToken(opts); } catch (e) { asking = false; }
  }
  async function whoAmI() {
    try {
      const stop = window.AbortController ? new AbortController() : null;
      if (stop) setTimeout(() => stop.abort(), 20000);
      const r = await fetch(API + 'about?fields=user(emailAddress,displayName)', Object.assign({ headers: { Authorization: 'Bearer ' + token.value } }, stop ? { signal: stop.signal } : {}));
      const j = await r.json();
      if (j.user && j.user.emailAddress) { email = j.user.emailAddress; store.set('email', email); }
      // (Your name, to sign your comments on a student's or colleague's draft.)
      if (j.user && j.user.displayName) store.set('userName', j.user.displayName);
    } catch (e) { /* only a hint for next time */ }
  }
  // (How long a request waits for a sign-in before going ahead without it.)
  const SIGNIN_WAIT_MS = window.LIBLANDE_SIGNIN_WAIT_MS || 10 * 1000;
  function getToken(fresh) {
    if (isDropbox()) return dropboxToken(fresh);
    if (fresh) token = null;
    // (One got meanwhile, by another tab: used here too.)
    if (!valid()) { const st = store.get('token', null), was = token; if (st) { token = st; if (!valid()) token = was; } }
    if (valid()) { window.LIBLANDE_SIGNIN_WAIT = 0; return Promise.resolve(token.value); }
    // Offline, Google can't be asked: the old token goes along (Drive won't
    // be reached, and papers kept on this device answer instead).
    if (!online()) {
      if (token || store.get('token', null)) return Promise.resolve((token || store.get('token', null)).value);
      return Promise.reject(new Error('You\u2019re offline, and Linden hasn\u2019t signed in to Google on this device yet.'));
    }
    return new Promise(resolve => {
      waiters.push(resolve);
      if (!provider || !access) chooser();
      else bar(email ? TAP_RECONNECT() : 'Sign in with Google to open your library');
      // (Not forever: after a while, what waits goes ahead with the old
      // token, as when offline, so a paper kept here opens, marks are kept
      // on this device and changes wait to be sent; the bar still asks.
      // On Wi-Fi with no internet, or an iPad just woken, Google's window
      // can't help.)
      const old = token || store.get('token', null);
      if (old) {
        window.LIBLANDE_SIGNIN_WAIT = window.LIBLANDE_SIGNIN_WAIT || Date.now();
        setTimeout(() => { const i = waiters.indexOf(resolve); if (i >= 0) { waiters.splice(i, 1); resolve(old.value); } }, SIGNIN_WAIT_MS);
      }
    });
  }
  // A tap renews a token that's missing, old or run out. (Not taps on a
  // page of a paper, where Google's window would interrupt a stroke; the
  // bar, or a tap anywhere else, does it then.)
  function onTap(ev) {
    if (asking || !online() || !access || isDropbox()) return;
    const onPage = ev.target && ev.target.closest && ev.target.closest('#vPages, #vPeekPages');
    if (waiters.length || (!onPage && token && age() > RENEW_AFTER)) ask();
  }
  document.addEventListener('click', onTap, true);
  document.addEventListener('keydown', onTap, true);
  // Gone offline while waiting to sign in: what's waiting goes ahead with
  // the old token (and finds itself offline, so what's kept on this device
  // answers), and the bar says why. Back online: asked for again if needed.
  window.addEventListener('offline', () => {
    const old = token || store.get('token', null);
    if (waiters.length && old) { const w = waiters; waiters = []; w.forEach(f => f(old.value)); }
    if (barEl && !barEl.hidden) bar(waiters.length ? OFFLINE_BAR() : null);
  });
  // (Google found not to answer, though the browser says online, as an
  // iPad in airplane mode can at first: the same as going offline.)
  window.addEventListener('liblande-reach', ev => {
    if (!ev.detail || ev.detail.ok) return;
    const old = token || store.get('token', null);
    if (waiters.length && old) { const w = waiters; waiters = []; w.forEach(f => f(old.value)); }
    if (barEl && !barEl.hidden) bar(OFFLINE_BAR());
  });
  window.addEventListener('online', () => {
    if (waiters.length && !valid()) bar(email ? TAP_RECONNECT() : 'Sign in with Google to open your library');
    else if (barEl && !barEl.hidden && barEl.textContent === OFFLINE_BAR()) bar(!valid() ? (email ? TAP_RECONNECT() : 'Sign in with Google to open your library') : null);
  });

  // (A tap anywhere reconnects, as it's needed often; on a Mac, a click.)
  const TAP_RECONNECT = () => ((window.matchMedia && matchMedia('(pointer: fine)').matches && !matchMedia('(any-pointer: coarse)').matches) ? 'Click' : 'Tap') + ' anywhere to reconnect to Google Drive';
  // The bar: what's needed, at the top of the screen.
  let barEl = null;
  function bar(text) {
    if (!text) { if (barEl) barEl.hidden = true; return; }
    if (!barEl) {
      barEl = document.createElement('button');
      barEl.type = 'button';
      barEl.id = 'pagesSignIn';
      barEl.className = 'reconnect-bar';
      barEl.addEventListener('click', ask);
      (document.body || document.documentElement).appendChild(barEl);
    }
    barEl.textContent = text;
    barEl.hidden = false;
  }

  // The first sign-in on a device: where the library is (Google Drive or
  // Dropbox), then, for Google, full or limited access. A card in the
  // middle of the screen; choosing signs in (the tap opens Google's
  // window, or goes to Dropbox's page and back).
  let chooserEl = null;
  function chooser() {
    bar(null);
    if (!chooserEl) {
      // (Its look in app/style.css, as the rest of Linden: the theme's
      // colours, light or dark.)
      chooserEl = document.createElement('div');
      chooserEl.id = 'pagesAccess';
      chooserEl.className = 'access-wrap';
      chooserEl.setAttribute('role', 'dialog');
      chooserEl.setAttribute('aria-modal', 'true');
      chooserEl.setAttribute('aria-labelledby', 'accessTitle');
      chooserEl.addEventListener('click', ev => {
        const w = ev.target.closest('[data-where]'), b = ev.target.closest('[data-access]');
        if (w && w.dataset.where === 'dropbox') { w.disabled = true; dropboxSignIn(); return; }
        if (w) { chooserCard('google'); return; }
        if (ev.target.closest('[data-access-back]')) { chooserCard('where'); return; }
        if (!b) return;
        chooserEl.hidden = true;
        splashStop();
        provider = 'google'; store.set('provider', provider);
        setAccess(b.dataset.access);
        ask();
      });
      (document.body || document.documentElement).appendChild(chooserEl);
    }
    chooserEl.hidden = false;
    chooserCard('where');
  }
  function chooserCard(step) {
    const opt = (attr, key, title, sub, who) => '<button type="button" class="access-opt" ' + attr + '="' + key + '"><b>' + title + '</b><span>' + sub + '</span>' + (who ? '<span class="access-for">' + who + '</span>' : '') + '</button>';
    const links = '<div class="access-links"><a href="https://www.kevinlande.com/linden/start.html" target="_blank" rel="noopener">Getting started</a><a href="privacy.html#access" target="_blank" rel="noopener">' + (step === 'where' ? 'Privacy Policy' : 'What each allows') + '</a></div>';
    // (The first step, where the library is: the splash, the whole window,
    // what Linden is and a look at it, then Google or Dropbox.)
    chooserEl.className = step === 'where' ? 'access-wrap splash-wrap' : 'access-wrap';
    if (step === 'where') { chooserEl.innerHTML = SPLASH; splashWire(chooserEl); const h = chooserEl.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } return; }
    splashStop();
    chooserEl.innerHTML = '<div class="access-card" tabindex="-1">' + (
        '<b class="access-title" id="accessTitle">Sign in with Google</b>' +
        '<p>Linden keeps your references and their PDFs in your own Google Drive. How much of it may Linden reach?</p>' +
        opt('data-access', 'full', 'Full access', 'Linden finds your PDFs itself. Google will warn that Linden isn\u2019t verified.', 'For an existing library') +
        opt('data-access', 'limited', 'Limited access', 'Only the files you choose: your .bib and its PDFs, picked once.', 'For a new library, or one from Zotero') +
        '<button type="button" class="linkish access-back" data-access-back>\u2039 Back</button>' + links) +
      '</div>';
    // (The keyboard's place: in it.)
    const card = chooserEl.querySelector('.access-card');
    if (card) card.focus({ preventScroll: true });
  }
  // The splash (mockup: _test/mock-splash-3.html; its look in app/style.css,
  // .splash-wrap). The drawing on the right is the library, the reader and
  // Reviews in turn, every 5 s: paused by its pause button, by a tap on
  // the switch, while the pointer or focus is on it, and while the page is
  // hidden; never turning with Reduce motion.
  const SPLASH = '<div class="sp-wrap"><main class="sp-main"><img class="sp-icon" src="icon.png" onerror="this.style.visibility=\'hidden\'" alt=""><h1 id="accessTitle">Linden</h1><p class="sp-lede">Organize, annotate and cite your papers, all in one place. Built for academics.</p><ul class="sp-feat"><li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h6l2 2h8v12H4z"/></svg><div><b>Your library stays yours</b><span>A plain BibTeX file and a folder of PDFs in your Google Drive or Dropbox, which other apps can open too.</span></div></li><li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM9 12h7M9 16h5"/><path d="M8.5 8.5h4" stroke-width="3" opacity=".45"/></svg><div><b>Marks saved in the PDF itself</b><span>Highlights, comments and handwriting go into the PDF, so other PDF apps show them too.</span></div></li><li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H6.5A1.5 1.5 0 0 0 5 5.5v14A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-14A1.5 1.5 0 0 0 17.5 4H15"/><rect x="9" y="2.5" width="6" height="3" rx="1"/><path d="M8.5 13l2.5 2.5 4.5-5"/></svg><div><b>Built for giving feedback</b><span>Organize the manuscripts and drafts you&rsquo;re reviewing, and streamline your referee reports and feedback.</span></div></li><li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/></svg><div><b>Cite as you write</b><span>From your library, in your notes and in Word.</span></div></li><li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg><div><b>Nothing to install</b><span>It runs in your browser on a Mac, an iPad or a phone, and offline with the papers you&rsquo;ve opened.</span></div></li></ul><button class="sp-go" type="button" data-where="google"><span class="sp-g"><svg width="14" height="14" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4 7.1-10 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z"/></svg></span>Sign in with Google</button><button class="sp-go" type="button" data-where="dropbox"><span class="sp-g"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="#0061FF" d="M6 2 0 5.8l6 3.8 6-3.8zM18 2l-6 3.8 6 3.8 6-3.8zM0 13.4l6 3.8 6-3.8-6-3.8zM18 9.6l-6 3.8 6 3.8 6-3.8zM6 18.4l6 3.8 6-3.8-6-3.8z"/></svg></span>Sign in with Dropbox</button><p class="sp-try">Or look round first, without signing in:<br><a href="?try">Try it with a sample library</a><a href="?try=tour">Take the tour</a></p><p class="sp-alt">New to Linden? <a href="https://www.kevinlande.com/linden/start.html" target="_blank" rel="noopener">How it works</a></p></main><section class="sp-look" aria-label="A look at Linden"><div class="sp-look-head"><div class="sp-sw" role="group" aria-label="Show"><button type="button" aria-pressed="false" data-v="rd">Reader</button><button type="button" aria-pressed="true" data-v="lib">Library</button><button type="button" aria-pressed="false" data-v="rv">Reviews</button></div><button type="button" class="sp-pause" aria-label="Pause" title="Pause"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1"/><rect x="9.5" y="2" width="3.5" height="12" rx="1"/></svg></button></div><div class="sp-win" role="img" aria-label="A simple drawing of Linden: the library\'s list of papers, a paper open with highlights and notes beside it, and drafts under review with a report."><div aria-hidden="true"><div class="sp-bar"><i></i><i></i><i></i><span>Linden</span></div><div class="sp-view sp-lib sp-on" data-view="lib"><div class="sp-side"><small>Library</small><div>All</div><div>Reading list</div><div>Inbox</div><small>Groups</small><div class="sp-on">Perception</div><div>Attention</div><div>Teaching</div></div><div class="sp-list"><div class="sp-row sp-h"><span></span><span>Author</span><span>Year</span><span>Title</span></div><div class="sp-row"><span class="sp-pdf sp-kept"></span><span>Alder</span><span>2019</span><span>Seeing as and seeing that</span></div><div class="sp-row sp-sel"><span class="sp-pdf sp-kept"></span><span>Birch &amp; Rowan</span><span>2021</span><span>Colour constancy and the visual field</span></div><div class="sp-row"><span class="sp-pdf"></span><span>Cedar</span><span>2016</span><span>What the eye tells the mind</span></div><div class="sp-row"><span class="sp-pdf"></span><span>Elm et al.</span><span>2023</span><span>Ensemble perception</span></div><div class="sp-row"><span class="sp-pdf sp-kept"></span><span>Hazel</span><span>2018</span><span>Attention without awareness</span></div><div class="sp-det"><b>Colour constancy and the visual field</b><span>Birch, A. &amp; Rowan, K. (2021). <i>Journal of Perception</i>, 12(3), 201&ndash;230.</span></div></div></div><div class="sp-view sp-rd" data-view="rd"><div><div class="sp-page"><div class="sp-t"></div><div class="sp-l"></div><div class="sp-l" style="width:92%"></div><div class="sp-l sp-hl"></div><div class="sp-l sp-hl" style="width:70%"></div><div class="sp-l"></div><div class="sp-l sp-u" style="width:85%"></div><div class="sp-l"></div><div class="sp-l" style="width:60%"></div><div class="sp-l"></div><div class="sp-l" style="width:88%"></div><span class="sp-pin"></span><svg class="sp-ink" viewBox="0 0 80 26"><path d="M3 18c8-12 12 6 20-4s10 8 18-2 12 6 18-4 10 4 18 0" fill="none" stroke="#2f6fd0" stroke-width="2" stroke-linecap="round"/></svg></div></div><div class="sp-notes"><small>Notes</small><blockquote>&ldquo;A surface can look the same colour in shadow and in sunlight&rdquo; (p. 204)</blockquote><p>Compare <span class="sp-cite">Alder (2019)</span> on seeing as.</p></div></div><div class="sp-view sp-rv" data-view="rv"><div class="sp-list"><div class="sp-row sp-h"><span></span><span>Title</span><span>Name</span><span>Kind</span><span>Due</span></div><div class="sp-row sp-sel"><span class="sp-pdf sp-kept"></span><span>Chapter 3: Seeing in the dark</span><span>R. Ash</span><span class="sp-kind">Supervision</span><span class="sp-due sp-soon">in 2 days</span></div><div class="sp-row"><span class="sp-pdf"></span><span>Looking and seeing</span><span>Mind &amp; Language</span><span class="sp-kind sp-pr">Peer review</span><span class="sp-due">Feb 3</span></div><div class="sp-row"><span class="sp-pdf"></span><span>Draft for the workshop</span><span>J. Oak</span><span class="sp-kind">Feedback</span><span class="sp-due">Mar 10</span></div><div class="sp-rep"><h4>Main comments</h4><p>1. Section 2 would be easier to follow with a short overview of the argument. <span class="sp-pg">p. 12</span></p><p>2. The objection here deserves a reply, or a note on why it&rsquo;s set aside. <span class="sp-pg">p. 15</span></p></div></div></div></div></div><p class="sp-cap">Your references, grouped and searchable.</p></section><footer class="sp-foot">Free and open source, with no server: your files stay in your Drive or Dropbox. <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a></footer></div>';
  const SPLASH_CAP = { lib: 'Your references, grouped and searchable, with a reading list and an inbox.', rd: 'Highlights, comments and handwriting on the page; your notes beside it.', rv: 'Drafts you\u2019re reviewing, when each is due, and your report.' };
  let splashTimer = 0;
  function splashStop() { clearInterval(splashTimer); splashTimer = 0; }
  function splashWire(root) {
    splashStop();
    const order = ['rd', 'lib', 'rv'], look = root.querySelector('.sp-look'), pause = root.querySelector('.sp-pause');
    if (!look || !pause) return;
    let at = 1, held = false, stopped = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const PAUSE = pause.innerHTML, PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>';
    const show = v => {
      root.querySelectorAll('.sp-view').forEach(x => x.classList.toggle('sp-on', x.dataset.view === v));
      root.querySelectorAll('.sp-sw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
      root.querySelector('.sp-cap').textContent = SPLASH_CAP[v];
      at = order.indexOf(v);
    };
    const setStopped = on => { stopped = on; pause.innerHTML = on ? PLAY : PAUSE; pause.setAttribute('aria-label', on ? 'Play' : 'Pause'); pause.title = on ? 'Play' : 'Pause'; };
    setStopped(stopped);
    show('lib');
    splashTimer = setInterval(() => { if (root.hidden || !root.isConnected) { splashStop(); return; } if (!stopped && !held && !document.hidden) show(order[(at + 1) % 3]); }, 5000);
    root.querySelector('.sp-sw').addEventListener('click', ev => { const b = ev.target.closest('[data-v]'); if (!b) return; setStopped(true); show(b.dataset.v); });
    pause.addEventListener('click', () => setStopped(!stopped));
    look.addEventListener('pointerenter', ev => { if (ev.pointerType === 'mouse') held = true; });
    look.addEventListener('pointerleave', () => { held = false; });
    look.addEventListener('focusin', () => { held = true; });
    look.addEventListener('focusout', () => { held = false; });
  }
  // Full or limited access from now on, on this device: signed in again
  // with that, on the next tap.
  function setAccess(mode) {
    if (!SCOPES[mode]) return;
    const changed = mode !== access;
    access = mode;
    store.set('access', mode);
    if (changed) { token = null; store.set('token', null); client = null; }
  }

  /* ------------------------------------------------------------ Dropbox sign-in */
  // OAuth with PKCE and no secret, as tried in stage 3 (in this window,
  // on the Mac and the iPad, in their Dock and Home Screen apps too).
  // Signing in leaves for Dropbox's page, which comes back here with a
  // code; from then on the refresh token renews the sign-in by itself, so
  // no tap is ever needed for it.
  const DBX_KEY = 'zbliw00bvrvh5du';
  const DBX_API = 'https://api.dropboxapi.com/2/';
  const HERE = location.origin + location.pathname;
  const dbx = { access: store.get('dbx.access', null), expires: store.get('dbx.expires', 0), refresh: store.get('dbx.refresh', null), root: store.get('dbx.root', null) };
  const b64url = buf => btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function dropboxSignIn() {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48))), state = b64url(crypto.getRandomValues(new Uint8Array(12)));
    store.set('dbx.verifier', verifier);
    store.set('dbx.state', state);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    location.href = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: DBX_KEY, response_type: 'code',
      code_challenge: challenge, code_challenge_method: 'S256', redirect_uri: HERE, token_access_type: 'offline', state });
  }
  // A token from Dropbox (for a code, or renewed), kept on this device.
  async function dbxTokenCall(params) {
    let r;
    try { r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams(Object.assign({ client_id: DBX_KEY }, params)) }); } catch (e) {
      const err = new Error('Dropbox can\u2019t be reached just now.'); err.offline = true; throw err;
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error('Dropbox didn\u2019t sign you in (' + (j.error_description || j.error || r.status) + ').');
      err.status = r.status; err.signedOut = j.error === 'invalid_grant';
      throw err;
    }
    dbx.access = j.access_token;
    dbx.expires = Date.now() + (+j.expires_in || 14400) * 1000;
    store.set('dbx.access', dbx.access);
    store.set('dbx.expires', dbx.expires);
    if (j.refresh_token) { dbx.refresh = j.refresh_token; store.set('dbx.refresh', dbx.refresh); }
    return dbx.access;
  }
  // Who's signed in (for Settings), and a team's shared space: Dropbox
  // Business's team folders are seen only with its root named in each
  // request.
  async function dbxAccount() {
    try {
      const r = await fetch(DBX_API + 'users/get_current_account', { method: 'POST', headers: { Authorization: 'Bearer ' + dbx.access, 'Content-Type': 'application/json' }, body: 'null' });
      if (!r.ok) return;
      const j = await r.json();
      if (j.email) { email = j.email; store.set('email', email); }
      if (j.name && j.name.display_name) store.set('userName', j.name.display_name);
      const ri = j.root_info || {};
      dbx.root = ri.root_namespace_id && ri.root_namespace_id !== ri.home_namespace_id ? ri.root_namespace_id : null;
      store.set('dbx.root', dbx.root);
    } catch (e) { /* only for Settings, and found again next time */ }
  }
  // Back from Dropbox's page: the code (or why not) in the address, taken
  // out of it at once, so the app never sees it.
  let dbxBack = null;
  (() => {
    const q = new URLSearchParams(location.search);
    const code = q.get('code'), state = q.get('state'), err = q.get('error_description') || q.get('error');
    if ((!code && !err) || !state || state !== store.get('dbx.state', null)) return;
    store.set('dbx.state', null);
    history.replaceState(null, '', HERE);
    if (err) { setTimeout(() => bar('Dropbox didn\u2019t sign you in (' + err + '). Tap to try again.'), 0); provider = null; store.set('provider', null); return; }
    provider = 'dropbox';
    store.set('provider', provider);
    dbxBack = dbxTokenCall({ code, grant_type: 'authorization_code', code_verifier: store.get('dbx.verifier', ''), redirect_uri: HERE })
      .then(() => { store.set('dbx.verifier', null); return dbxAccount(); })
      .catch(e => { setTimeout(() => bar(e.message + ' Tap to try again.'), 0); })
      .finally(() => { dbxBack = null; });
  })();
  const dbxValid = () => !!dbx.access && dbx.expires > Date.now() + 60 * 1000;
  let dbxRenewing = null;
  async function dropboxToken(fresh) {
    if (dbxBack) await dbxBack;
    // (One got meanwhile, by another tab: used here too.)
    const kept = store.get('dbx.access', null), keptAt = store.get('dbx.expires', 0);
    if (kept && kept !== dbx.access && keptAt > dbx.expires) { dbx.access = kept; dbx.expires = keptAt; dbx.refresh = store.get('dbx.refresh', dbx.refresh); }
    if (!fresh && dbxValid()) { window.LIBLANDE_SIGNIN_WAIT = 0; return dbx.access; }
    // Offline: the old token goes along (Dropbox won't be reached, and
    // what's kept on this device answers instead).
    if (!online()) {
      if (dbx.access) return dbx.access;
      throw new Error('You\u2019re offline, and Linden hasn\u2019t signed in to Dropbox on this device yet.');
    }
    // Never signed in, or Dropbox has let the sign-in go: a tap on the bar
    // goes to Dropbox's page.
    const signIn = text => new Promise(resolve => { waiters.push(resolve); if (!provider) chooser(); else bar(text); });
    if (!dbx.refresh) return signIn('Sign in with Dropbox to open your library');
    if (!dbxRenewing) dbxRenewing = dbxTokenCall({ grant_type: 'refresh_token', refresh_token: dbx.refresh }).finally(() => { dbxRenewing = null; });
    try { return await dbxRenewing; } catch (e) {
      if (e.signedOut) { dbx.refresh = null; store.set('dbx.refresh', null); return signIn('Dropbox has signed Linden out. Tap to sign in again.'); }
      if (dbx.access) return dbx.access;
      throw e;
    }
  }
  // An authorised request to Dropbox, for the storage (store-dropbox.js):
  // any answer given back as it is, after a 401 (sign-in renewed) and 429s
  // (waited out, as Dropbox asks); a request with no answer is given up
  // after a while; one that can't reach Dropbox throws, with .offline.
  const DBX_READS = /files\/(list_folder|get_metadata|download|get_temporary_link|get_thumbnail)/;
  async function dropbox(url, init = {}) {
    const go = async t => {
      const headers = Object.assign({}, init.headers, { Authorization: 'Bearer ' + t });
      if (dbx.root) headers['Dropbox-API-Path-Root'] = JSON.stringify({ '.tag': 'root', root: dbx.root });
      const stop = window.AbortController ? new AbortController() : null;
      const big = init.body && typeof init.body !== 'string';
      let timer = stop && setTimeout(() => stop.abort(), big ? STALL_SENDING : STALL);
      try {
        const r = await fetch(url, Object.assign({}, init, { headers }, stop ? { signal: stop.signal } : {}));
        if (stop) { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALL_READING); }
        window.LIBLANDE_NET_OK_AT = Date.now();
        if (window.LIBLANDE_REACHABLE === false) { try { window.dispatchEvent(new CustomEvent('liblande-net-ok')); } catch (e2) { /* old browsers */ } }
        return r;
      } catch (e) {
        if (timer) clearTimeout(timer);
        try { window.dispatchEvent(new CustomEvent('liblande-net-failed')); } catch (e2) { /* old browsers */ }
        const err = new Error(!navigator.onLine ? 'You\u2019re offline.' : stop && stop.signal.aborted ? 'Dropbox didn\u2019t answer. Try again.' : 'Dropbox can\u2019t be reached just now.');
        err.offline = true;
        throw err;
      }
    };
    for (let tries = 0; ; tries++) {
      let r = await go(await getToken());
      if (r.status === 401) r = await go(await getToken(true));
      // (Too many at once: Dropbox says how long to wait.)
      if (r.status === 429 && tries < 4) { await new Promise(done => setTimeout(done, Math.min(60, +r.headers.get('Retry-After') || 2 ** tries) * 1000)); continue; }
      // (A passing trouble, for a request that changes nothing: asked again.)
      if (r.status >= 500 && tries < 3 && DBX_READS.test(url)) { await new Promise(done => setTimeout(done, DRIVE_WAITS[tries])); continue; }
      return r;
    }
  }

  // For the app's requests for papers (app/files.js): which storage, a
  // team's space, and requests to Dropbox with the sign-in.
  // (files: the storage itself, for what the app makes in Dropbox: a new
  // PDF, a copy.)
  window.LIBLANDE_STORE = { kind: () => provider || 'google', root: () => dbx.root, dropbox: (url, init) => dropbox(url, init), files: () => storage() };

  /* ------------------------------------------------------------ Dropbox: choosing files */
  // Dropbox has no picker like Google's: Linden's own small browser of
  // its folders, for setup (the .bib, the papers folder) and Reviews (a
  // draft's PDF). what: as pick()'s. Answers [{id, name, mimeType,
  // parentId}], or [] if cancelled.
  const FOLDER_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.5h6l2 2h9v10h-17z"/></svg>';
  const FILE_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8.5L19 7.5V21H6zM14.5 3v4.5H19"/></svg>';
  const escHtml = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function dbxPick(opts = {}) {
    const what = opts.what || 'files';
    const many = what === 'pdfs' || what === 'folders' || what === 'files' || what === 'all';
    const wantFolders = what === 'folder' || what === 'folders' || what === 'all';
    const fits = f => f.mimeType === FOLDER ? what === 'folders' || what === 'all'
      : what === 'bib' ? /\.bib$/i.test(f.name) : what === 'pdfs' ? /\.pdf$/i.test(f.name) : what !== 'folder' && what !== 'folders';
    return new Promise(resolve => {
      const wrap = document.createElement('div');
      wrap.className = 'access-wrap dbx-pick';
      wrap.setAttribute('role', 'dialog');
      wrap.setAttribute('aria-modal', 'true');
      wrap.setAttribute('aria-labelledby', 'dbxPickTitle');
      const trail = [{ id: 'root', name: 'Dropbox' }];
      const chosen = new Map();
      let rows = [], token = 0;
      const done = list => { wrap.remove(); document.removeEventListener('keydown', onKey, true); resolve(list); };
      const here = () => trail[trail.length - 1];
      const go = async (folder, at) => {
        if (at != null) trail.length = at + 1; else if (folder) trail.push(folder);
        const mine = ++token;
        paint(null);
        try {
          const kids = await storage().children(here().id, { fields: 'id,name,mimeType' });
          if (mine !== token) return;
          rows = kids.filter(f => f.mimeType === FOLDER || fits(f))
            .sort((a, b) => (b.mimeType === FOLDER) - (a.mimeType === FOLDER) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
          paint(rows);
        } catch (e) { if (mine === token) paint([], e.message || String(e)); }
      };
      const paint = (list, err) => {
        const crumbs = trail.map((f, i) => i === trail.length - 1 ? '<b>' + escHtml(f.name) + '</b>' : '<button type="button" class="linkish" data-at="' + i + '">' + escHtml(f.name) + '</button>').join('<span aria-hidden="true">\u203a</span>');
        const body = err ? '<p class="dbx-msg">' + escHtml(err) + '</p>' : !list ? '<p class="dbx-msg">Opening\u2026</p>'
          : !list.length ? '<p class="dbx-msg">Nothing here' + (what === 'bib' ? ' but folders: no .bib files' : what === 'pdfs' ? ': no PDFs' : '') + '.</p>'
            : '<ul class="dbx-list" role="listbox"' + (many ? ' aria-multiselectable="true"' : '') + '>' + list.map((f, i) => {
              const folder = f.mimeType === FOLDER, pickable = fits(f);
              return '<li><button type="button" class="dbx-row' + (chosen.has(f.id) ? ' on' : '') + '" data-i="' + i + '" role="option" aria-selected="' + chosen.has(f.id) + '">' +
                (many && pickable ? '<span class="dbx-tick" aria-hidden="true"></span>' : '') + (folder ? FOLDER_ICON : FILE_ICON) + '<span>' + escHtml(f.name) + '</span>' +
                (folder ? '<span class="dbx-open" data-open="' + i + '" aria-label="Open ' + escHtml(f.name) + '">\u203a</span>' : '') + '</button></li>';
            }).join('') + '</ul>';
        const n = chosen.size;
        wrap.innerHTML = '<div class="access-card dbx-card" tabindex="-1"><b class="access-title" id="dbxPickTitle">' + escHtml(opts.title || 'Choose in Dropbox') + '</b>' +
          '<div class="dbx-trail">' + crumbs + '</div>' + body +
          '<div class="dbx-acts"><button type="button" class="btn" data-pick-cancel>Cancel</button>' +
          (what === 'folder' ? '<button type="button" class="btn primary" data-pick-here' + (here().id === 'root' ? ' disabled' : '') + '>Choose \u201c' + escHtml(here().name) + '\u201d</button>'
            : many ? '<button type="button" class="btn primary" data-pick-many' + (n ? '' : ' disabled') + '>Select' + (n ? ' (' + n + ')' : '') + '</button>' : '') + '</div></div>';
        const card = wrap.querySelector('.dbx-card');
        if (card && !wrap.contains(document.activeElement)) card.focus({ preventScroll: true });
      };
      wrap.addEventListener('click', ev => {
        const t = ev.target;
        if (t.closest('[data-pick-cancel]') || t === wrap) { done([]); return; }
        const at = t.closest('[data-at]');
        if (at) { go(null, +at.dataset.at); return; }
        const parent = here().id === 'root' ? '' : here().id;
        if (t.closest('[data-pick-here]')) { done([{ id: here().id, name: here().name, mimeType: FOLDER, parentId: trail.length > 1 ? trail[trail.length - 2].id : '' }]); return; }
        if (t.closest('[data-pick-many]')) { done([...chosen.values()]); return; }
        const row = t.closest('[data-i]');
        if (!row) return;
        const f = rows[+row.dataset.i];
        if (!f) return;
        const folder = f.mimeType === FOLDER;
        // (A folder opens, unless folders are what's chosen: then its arrow does.)
        if (folder && (!wantFolders || what === 'folder' || t.closest('[data-open]'))) { go({ id: f.id, name: f.name }); return; }
        if (!fits(f)) return;
        const doc = { id: f.id, name: f.name, mimeType: f.mimeType, parentId: parent };
        if (!many) { done([doc]); return; }
        if (chosen.has(f.id)) chosen.delete(f.id); else chosen.set(f.id, doc);
        paint(rows);
      });
      const onKey = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done([]); } };
      document.addEventListener('keydown', onKey, true);
      (document.body || document.documentElement).appendChild(wrap);
      // (Opened in a folder given, as Google's picker is: its folders above
      // it in the trail.)
      (async () => {
        if (opts.parent && opts.parent !== 'root') {
          try {
            const chain = [];
            for (let id = opts.parent, n = 0; id && id !== 'root' && n < 20; n++) {
              const m = await storage().meta(id, 'id,name,parents');
              chain.unshift({ id: m.id, name: m.name });
              id = (m.parents || [])[0];
            }
            trail.push(...chain);
          } catch (e) { trail.length = 1; }
        }
        go(null, trail.length - 1);
      })();
    });
  }

  /* ------------------------------------------------------------ Google's picker */
  // Picking files or folders in Google's own picker: with limited access,
  // how Linden is given them. what: 'bib' (one .bib), 'pdfs' (several
  // PDFs), 'folders' (several folders), 'folder' (one), 'files' (several
  // of any kind), 'all' (files and folders). parent: a folder to start in. query: a search to start
  // with. Answers [{id, name, mimeType}], or [] if cancelled.
  let pickerReady = null;
  function loadPicker() {
    return pickerReady || (pickerReady = new Promise((ok, no) => {
      const done = () => window.gapi.load('picker', { callback: ok, onerror: () => no(new Error('Google\u2019s picker didn\u2019t load.')) });
      if (window.gapi && window.gapi.load) { done(); return; }
      const s = document.createElement('script');
      s.src = 'https://apis.google.com/js/api.js';
      s.onload = done;
      s.onerror = () => no(new Error('Google\u2019s picker didn\u2019t load. Are you online?'));
      document.head.appendChild(s);
    }).catch(e => { pickerReady = null; throw e; }));
  }
  async function pick(opts = {}) {
    if (window.LIBLANDE_TRY) throw new Error('Sign in to use your own library.');
    if (!PICKER_KEY || PICKER_KEY.indexOf('__') === 0) throw new Error('Google\u2019s picker isn\u2019t set up in this copy of Linden.');
    const what = opts.what || 'files';
    const [t] = await Promise.all([getToken(), loadPicker()]);
    const P = window.google.picker;
    const folders = what === 'folders' || what === 'folder', all = what === 'all';
    // (One .bib or one folder: My Drive's folders, to go down through, not
    // every file at once; unless it starts with a search.)
    const browse = (what === 'bib' || what === 'folder') && !opts.query;
    const view = new P.DocsView(folders ? P.ViewId.FOLDERS : P.ViewId.DOCS)
      .setMode(P.DocsViewMode.LIST)
      .setIncludeFolders(folders || all || browse || !!opts.parent)
      .setSelectFolderEnabled(folders || all);
    if (folders) view.setMimeTypes(FOLDER);
    else if (what === 'pdfs') view.setMimeTypes('application/pdf');
    if (opts.parent || browse) view.setParent(opts.parent || 'root');
    if (opts.query) view.setQuery(opts.query);
    const pb = new P.PickerBuilder()
      .addView(view)
      .setOAuthToken(t)
      .setDeveloperKey(PICKER_KEY)
      .setAppId(APP_ID)
      .setTitle(opts.title || (what === 'bib' ? 'Choose your .bib file' : folders ? 'Choose folders' : what === 'pdfs' ? 'Choose PDFs' : 'Choose files'));
    if (what !== 'bib' && what !== 'folder') pb.enableFeature(P.Feature.MULTISELECT_ENABLED).setMaxItems(5000);
    return new Promise(ok => {
      pb.setCallback(d => {
        if (d.action === P.Action.PICKED) ok((d.docs || []).map(x => ({ id: x.id, name: x.name, mimeType: x.mimeType, parentId: x.parentId || '' })));
        else if (d.action === P.Action.CANCEL) ok([]);
      });
      pb.build().setVisible(true);
    });
  }
  // Files just picked can take a moment to be Linden's: each one not
  // found is tried again, for up to half a minute. Answers {ok, missing}
  // (ids).
  async function settle(ids) {
    const ok = [], waits = [0, 2000, 4000, 8000, 16000];
    let left = ids.slice();
    for (const w of waits) {
      if (!left.length) break;
      if (w) await new Promise(r => setTimeout(r, w));
      const still = [];
      const queue = left.slice();
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (queue.length) {
          const id = queue.shift();
          try { await drive('files/' + encodeURIComponent(id) + '?fields=id&supportsAllDrives=true'); ok.push(id); }
          catch (e) { still.push(id); }
        }
      }));
      left = still;
    }
    return { ok, missing: left };
  }

  /* ------------------------------------------------------------ Drive */
  // (A request with no answer is given up after a while: on an iPad, one
  // under way when Linden goes to the background can be left with none,
  // ever, and changes to the .bib wait their turn behind it.)
  const STALL = 45 * 1000, STALL_SENDING = 5 * 60 * 1000, STALL_READING = 5 * 60 * 1000;
  const DRIVE_WAITS = [500, 2000, 5000];
  async function passing(r) {
    if (r.status === 429 || r.status >= 500) return true;
    if (r.status !== 403) return false;
    try { return /rateLimitExceeded|userRateLimitExceeded/.test(JSON.stringify((await r.clone().json()).error)); } catch (e) { return false; }
  }
  async function drive(path, opts = {}, base = API) {
    const go = async t => {
      const stop = window.AbortController ? new AbortController() : null;
      const big = opts.body && typeof opts.body !== 'string';
      let timer = stop && setTimeout(() => stop.abort(), big ? STALL_SENDING : STALL);
      try {
        const r = await fetch(base + path, Object.assign({}, opts, { headers: Object.assign({}, opts.headers, { Authorization: 'Bearer ' + t }) },
          stop ? { signal: stop.signal } : {}));
        // (Then a while longer for what it sends.)
        if (stop) { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALL_READING); }
        window.LIBLANDE_NET_OK_AT = Date.now();
        if (window.LIBLANDE_REACHABLE === false) { try { window.dispatchEvent(new CustomEvent('liblande-net-ok')); } catch (e2) { /* old browsers */ } }
        return r;
      } catch (e) {
        if (timer) clearTimeout(timer);
        try { window.dispatchEvent(new CustomEvent('liblande-net-failed')); } catch (e2) { /* old browsers */ }
        const err = new Error(!navigator.onLine ? 'You\u2019re offline.' : stop && stop.signal.aborted
          ? 'Google Drive didn\u2019t answer. Try again.' : 'Google Drive can\u2019t be reached just now.');
        err.offline = true;
        throw err;
      }
    };
    // (Drive's passing troubles, 429, a 5xx, or a 403 for asking too fast:
    // a request that changes nothing is asked again, up to three times,
    // after a moment. One that changes something isn't, as whether it was
    // made can't be told.)
    const again = !opts.method || opts.method === 'GET';
    let r;
    for (let tries = 0; ; tries++) {
      r = await go(await getToken());
      if (r.status === 401) r = await go(await getToken(true));
      if (r.ok || !again || tries >= 3 || !(await passing(r))) break;
      await new Promise(done => setTimeout(done, DRIVE_WAITS[tries]));
    }
    if (!r.ok) {
      let msg = '';
      try { msg = (await r.json()).error.message; } catch (e) { /* none */ }
      const err = new Error('Google Drive answered ' + r.status + (msg ? ': ' + msg : ''));
      err.status = r.status;
      throw err;
    }
    return r;
  }
  // The files' storage (Google Drive now): the builder's, made below.
  // Files are reached only through it; drive() is for sign-in, the picker
  // and what's Drive's alone.
  const storage = () => builder.storage;
  const textOf = async id => new TextDecoder().decode(await storage().bytes(id));
  const fileIn = (folderId, name) => storage().named(folderId, name, 'id,name,modifiedTime,createdTime,size,mimeType');
  // Reviews' folders, by kind (see getReviewUploadInfo).
  const REVIEW_FOLDERS = { peer: 'Peer reviews', editorial: 'Editorial', colleague: 'Drafts', student: 'Drafts' };
  const REVIEW_FOLDERS_ALL = ['Drafts', 'Peer reviews', 'Editorial'];
  async function reviewFolder(kind) {
    const reviews = await subFolder(await dataFolder(), 'Reviews', true);
    return subFolder(reviews.id, REVIEW_FOLDERS[kind] || 'Drafts', true);
  }
  async function subFolder(parentId, name, create) {
    const f = await storage().named(parentId, name, 'id,name', true);
    if (f || !create) return f || null;
    return storage().mkdir(parentId, name);
  }
  async function readJson(folderId, name) {
    const f = await fileIn(folderId, name);
    if (!f) return null;
    // (As builder.readJson: a file that can't be read throws.)
    const raw = await textOf(f.id);
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  // Linden's folder in My Drive: as the builder finds it (the same one
  // for preferences and PDF backups here as for .bib backups and the
  // inbox there).
  const dataFolder = () => builder.dataFolder();
  const day = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };

  /* ------------------------------------------------------------ the server */
  const SERVER = {
    // What the page needs to know, from Drive (as Code.gs's getStatus):
    // the settings, the library, the reading list and your
    // preferences. Meanwhile, a look at whether the library needs
    // building, which then starts here.
    async getStatus() {
      // (Asked again while a build is under way, as the page does every
      // few seconds: answered as soon as it's done.)
      const running = buildRun;
      // (Changes kept from a time offline go to Drive first.)
      if (freshOutbox().length && online()) { try { await flushOutbox(); } catch (e) { /* tried */ } }
      const w = await builder.look({ daily: true });
      if (!w.configured) return { configured: false };
      const started = startBuild(w);
      // (The reading list as last known if it can't be read just now:
      // never an empty list in its place.)
      // (Said in the status, with when they were last read, so the page
      // can say it's showing an older copy.)
      let stale = false;
      const known = value => err => { console.warn(err); stale = true; return value(); };
      const [reading, prefs, papersName, token] = await Promise.all([
        builder.readJson(w.folder, READING_FILE).catch(known(() => offlineLists.known.reading)), loadPrefs(w.s),
        folderName(w.s.papersId || (w.bib.parents && w.bib.parents[0])), getToken()]);
      if (running) await Promise.race([running, new Promise(r => setTimeout(r, 60 * 1000))]);
      const r = reading || {};
      const st = {
        configured: true,
        bibName: w.bib.name,
        papersName,
        bibId: w.s.bibId, papersId: w.s.papersId || '',
        libraries: (w.s.libraries || []).filter(l => l.bibId !== w.s.bibId),
        allLibraries: w.s.libraries || [],
        stamp: w.lib ? Date.parse(w.lib.modifiedTime) : null,
        libraryId: w.lib ? w.lib.id : null,
        token,
        building: (started && !running) || !!buildRun,
        error: null,
        reading: { items: r.items || [], done: r.done || [], seeded: !!r.seeded, syncedKeys: r.syncedKeys || null },
        direct: true,
        smallBib: !!w.s.smallBib,
        prefs,
      };
      if (buildErr) { st.error = buildErr; buildErr = null; }
      // (The reading list says when it's from, if it's an older copy.)
      if (stale) st.reading = Object.assign({}, st.reading, { staleAt: offlineLists.at || 0 });
      else offlineLists.update(st);
      // The library just built here.
      if (lastBuilt && !(st.stamp > lastBuilt.stamp)) { st.stamp = lastBuilt.stamp; st.libraryId = lastBuilt.id; }
      return st;
    },
    // Refresh: a look at the .bib and the inbox, and a build here if
    // either changed (the page waits for it, asking getStatus).
    // (Your preferences read again, as another device may have changed
    // them.)
    refreshNow() { prefsMemo = null; return SERVER.getStatus(); },
    // Full or limited access to Google Drive, on this device (see above).
    getAccess() { return { access: isDropbox() ? 'full' : access || 'full', email, provider: provider || 'google' }; },
    // The sign-in, if there's a good one, never asking for one (for work
    // done in the background: lists kept offline); null if not.
    quietToken() {
      if (!valid()) { const st = store.get('token', null), was = token; if (st) { token = st; if (!valid()) token = was; } }
      return valid() ? token.value : null;
    },
    // The app's folder in Drive, as it's named there ("Linden" or "Linden").
    async driveFolder() { return { name: await builder.dataFolderName() }; },
    setAccess(mode) { if (!isDropbox()) setAccess(mode); return { access }; },
    // Google's picker, then waiting for what was picked to be Linden's.
    async pickFiles(opts) {
      if (isDropbox()) return { docs: await dbxPick(opts), missing: [] };
      const docs = await pick(opts);
      if (!docs.length || opts.settle === false) return { docs, missing: [] };
      const s = await settle(docs.map(d => d.id));
      return { docs: docs.filter(d => s.ok.includes(d.id)), missing: docs.filter(d => s.missing.includes(d.id)) };
    },
    // With limited access: PDFs given to Linden in Google's picker, then
    // the papers folder listed again (a build) so they're linked. The page
    // waits for the build, as for any other.
    // opts.folders: folders the .bib names that Linden can't see (from
    // the build), asked for first.
    async addPapers(opts) {
      const want = (opts && opts.folders) || [];
      let folders = [];
      if (want.length) {
        const s = await builder.settings();
        const names = want.map(p => String(p).split('/').pop());
        folders = await pick({ what: 'folders', parent: (s && s.papersId) || undefined,
          title: 'Select ' + (names.length === 1 ? 'the folder ' + names[0] : 'the new folders (' + names.slice(0, 3).join(', ') + (names.length > 3 ? ', \u2026' : '') + ')') + ', then Select' });
      }
      const docs = await pick({ what: 'pdfs', title: 'Select your PDFs, then Select' });
      if (!docs.length && !folders.length) return { added: 0, folders: 0 };
      // (A moment for Google to pass them on; one not passed on yet is
      // found at the next listing.)
      await new Promise(r => setTimeout(r, 3000));
      if (buildRun) await buildRun;
      startBuild(await builder.look({ force: true }), { force: true });
      return { added: docs.length, folders: folders.length };
    },
    // Limited access: the LibLande folder used before (settings, reading
    // list, preferences, backups) given to Linden and used from now on.
    // The folder, then everything in it, then what's in its Inbox. Answers
    // {adopted}; the page then reloads.
    async adoptDataFolder() {
      // (The ones Linden sees already are those it made itself.)
      const mine = new Set([].concat(...await Promise.all(['Linden', DATA_FOLDER].map(name => storage().children(storage().root, { name, folders: true, fields: 'id' })))).map(f => f.id));
      const [folder] = await pick({ what: 'folder', title: 'Select your earlier folder (in My Drive: Linden, or the LibLande folder, with Backups, Inbox and Exports in it), then Select' });
      if (!folder) return { adopted: false };
      if (folder.name !== DATA_FOLDER && folder.name !== 'Linden') throw new Error('That folder is \u201c' + folder.name + '\u201d. Choose the one named LibLande (or Linden), in My Drive.');   // keep-name
      if (mine.has(folder.id)) throw new Error('That\u2019s the folder made with limited access. Choose the other one, the earlier one.');
      const inside = await pick({ what: 'all', parent: folder.id, title: 'Select everything in it (\u2318A), then Select' });
      if (!inside.length) return { adopted: false };
      const inbox = inside.find(f => f.name === 'Inbox' && f.mimeType === FOLDER);
      const more = inbox ? await pick({ what: 'all', parent: inbox.id, title: 'And everything in Inbox (\u2318A), then Select' }) : [];
      await settle([folder.id].concat(inside.map(f => f.id), more.map(f => f.id)));
      const r = await builder.adoptDataFolder(folder.id);
      if (!r.ok) throw new Error('Linden can\u2019t see the library or settings in that folder. Choose it again, and select everything in it (\u2318A).');
      return { adopted: true, renamed: r.renamed };
    },
    async getPrefs() { prefsMemo = null; return loadPrefs(null); },
    // Zotero (docs/zotero-plan.md; app/zotero.js): the key in
    // settings.json (zotero: { key, userID, username, bibId, bibName },
    // for every device), and what's linked in LibLande/zotero.json.
    async getZotero() {
      const s = await builder.settings(true);
      const z = s && s.zotero;
      if (!z || !z.key) return { connected: false };
      const folder = await dataFolder();
      const record = folder ? await builder.readJson(folder, ZOTERO_FILE) : null;
      return { connected: true, key: z.key, user: { id: z.userID, name: z.username || '' }, bibName: z.bibName || '',
        two: !!z.two, auto: !!z.auto, pdfs: !!z.pdfs, thisLibrary: !z.bibId || z.bibId === s.bibId, record: record && record.entries ? record : null };
    },
    // The key saved for the open library ({ key, userID, username }), or
    // removed (null), and with it what was linked.
    async setZoteroKey(z) {
      let bibName = '';
      if (z) { try { const w = await builder.look({}); bibName = w.bib ? w.bib.name : ''; } catch (e) { /* its name is a nicety */ } }
      await builder.updateSettings(s => {
        if (z) s.zotero = { key: String(z.key), userID: z.userID, username: z.username || '', bibId: s.bibId, bibName };
        else delete s.zotero;
      });
      if (!z) {
        const folder = await dataFolder();
        if (folder && await fileIn(folder, ZOTERO_FILE)) await builder.writeFile(folder, ZOTERO_FILE, JSON.stringify({ v: 1, entries: {} }), 'application/json');
      }
      return { ok: true };
    },
    // Changes brought in from Zotero too, or not: for every device.
    async setZoteroTwo(on) {
      await builder.updateSettings(s => { if (s.zotero) { if (on) s.zotero.two = true; else delete s.zotero.two; } });
      return { ok: true };
    },
    // Those changes made in the .bib without asking, or reviewed first.
    async setZoteroAuto(on) {
      await builder.updateSettings(s => { if (s.zotero) { if (on) s.zotero.auto = true; else delete s.zotero.auto; } });
      return { ok: true };
    },
    // A link to each work's PDF put on its item in Zotero, or not.
    async setZoteroPdfs(on) {
      await builder.updateSettings(s => { if (s.zotero) { if (on) s.zotero.pdfs = true; else delete s.zotero.pdfs; } });
      return { ok: true };
    },
    // base: the keys the sync started from; links another device made
    // meanwhile (not among them, and not in this record) are kept.
    async putZotero(record, base) {
      const folder = await builder.dataFolder(true);
      const now = Array.isArray(base) ? await builder.readJson(folder, ZOTERO_FILE) : null;
      if (now && now.entries && record.entries) {
        const had = new Set(base);
        for (const k of Object.keys(now.entries)) if (!(k in record.entries) && !had.has(k)) record.entries[k] = now.entries[k];
      }
      delete record.lock;
      await builder.writeFile(folder, ZOTERO_FILE, JSON.stringify(record), 'application/json');
      return { ok: true };
    },
    // A device's turn to sync, taken in zotero.json (for 5 minutes, or
    // until its putZotero), with the record as it is now; { busy: true }
    // while another device has it.
    async zoteroLock(device) {
      const folder = await dataFolder();
      const rec = folder ? await builder.readJson(folder, ZOTERO_FILE) : null;
      if (!rec || !rec.entries) return { record: null };
      const l = rec.lock;
      if (l && l.device !== device && Date.now() - l.at < 5 * 60 * 1000) return { busy: true };
      rec.lock = { device, at: Date.now() };
      await builder.writeFile(folder, ZOTERO_FILE, JSON.stringify(rec), 'application/json');
      delete rec.lock;
      return { record: rec };
    },
    // The open library's works, read from its .bib, for a sync, with the
    // .bib's stamp (which zoteroCheck compares).
    async zoteroBib() {
      // (With the edits just made.)
      if (freshOutbox().length && online() && !signInWanted()) { try { await flushOutbox(); } catch (e) { /* tried */ } }
      const w = await builder.look({});
      if (!w.configured) throw new Error('No library is set up.');
      return { name: w.bib.name, stamp: w.bib.modifiedTime, entries: parseBib_(await builder.textAt(w.bib.id, w.bib.modifiedTime))[0] };
    },
    // Cheaply, before a sync on its own: connected, for the open library,
    // and the .bib's stamp now.
    async zoteroCheck() {
      const s = await builder.settings(true);
      const z = s && s.zotero;
      if (!z || !z.key) return { connected: false };
      const thisLibrary = !z.bibId || z.bibId === s.bibId;
      const bib = thisLibrary ? await builder.meta(s.bibId, 'id,modifiedTime') : null;
      return { connected: true, two: !!z.two, thisLibrary, bibStamp: bib ? bib.modifiedTime : null };
    },
    // The PDFs' highlights, indexed for searching (LibLande/marks.json:
    // see marksindex.js): read whole; written as changes onto what's there.
    // The Inbox (LibLande/inbox.json: see inbox.js): read whole; written as
    // changes onto what's there, each item kept at its latest change.
    getInbox(stamp) { return edits.getInbox(stamp); },
    putInbox(changes) { return edits.putInbox(changes); },
    // Reviews (LibLande/reviews.json: see reviews.js), and where their PDFs
    // are kept: LibLande/Reviews/Drafts (students' and colleagues'),
    // Reviews/Peer reviews, Reviews/Editorial.
    getReviews(stamp) { return edits.getReviews(stamp); },
    putReviews(changes) { return edits.putReviews(changes); },
    async getReviewUploadInfo(req) {
      return { folderId: (await reviewFolder(req && req.kind)).id, token: await getToken() };
    },
    // A draft's PDF moved to its kind's folder (its kind changed); only one
    // already in LibLande/Reviews.
    async moveReviewFile(req) {
      const reviews = await subFolder(await dataFolder(), 'Reviews', true);
      const to = await reviewFolder(req.kind);
      const f = await storage().meta(req.id, 'parents');
      const from = (f.parents || [])[0];
      if (from === to.id) return { ok: true };
      const kids = await Promise.all(REVIEW_FOLDERS_ALL.map(n => subFolder(reviews.id, n, false)));
      if (!kids.some(k => k && k.id === from)) throw new Error('That PDF isn\u2019t in your Reviews folder.');
      await storage().move(req.id, to.id, from);
      return { ok: true };
    },
    // An Inbox PDF let go: to Drive's trash (only one in LibLande/Inbox/Papers).
    // Files' sizes and SHA-256 sums, as Google Drive has them (to tell
    // whether a PDF is the one a publication has): {id: {size, sha256}}.
    async fileSums(ids) {
      const out = {}, queue = (ids || []).slice();
      await Promise.all(Array.from({ length: 5 }, async () => {
        while (queue.length) {
          const id = queue.shift();
          try { const f = await storage().meta(id, 'size,sha256Checksum'); out[id] = { size: f.size, sha256: f.sha256Checksum || '' }; } catch (e) { /* not told */ }
        }
      }));
      return out;
    },
    async trashInboxFile(req) {
      const inbox = await subFolder(await dataFolder(), 'Inbox', true);
      const papers = await subFolder(inbox.id, 'Papers', true);
      const f = await storage().meta(req.id, 'parents');
      if (!(f.parents || []).includes(papers.id)) throw new Error('That file isn\u2019t in your Inbox.');
      await storage().trash(req.id);
      return { ok: true };
    },
    async getMarksIndex() { const folder = await dataFolder(); marksMemo = (folder && await builder.readJson(folder, MARKS_FILE)) || null; return marksMemo; },
    async putMarksIndex(changes) {
      const folder = await dataFolder();
      if (!folder) throw new Error('No LibLande folder to keep the index in.');
      // (A fresh copy: another Mac may have written since. Each file kept at
      // its newest reading; one changed since a reading, let go.)
      const now = (await builder.readJson(folder, MARKS_FILE)) || { v: 1, files: {} };
      now.files = now.files || {};
      Object.entries((changes && changes.files) || {}).forEach(([id, r]) => { if (!now.files[id] || (now.files[id].at || 0) <= (r.at || 0)) now.files[id] = r; });
      ((changes && changes.gone) || []).forEach(g => { const x = now.files[g.id]; if (x && (x.at || 0) <= g.at) delete now.files[g.id]; });
      delete now.token;
      now.at = Date.now();
      await builder.writeFile(folder, MARKS_FILE, JSON.stringify(now), 'application/json');
      marksMemo = now;
      return { n: Object.keys(now.files).length };
    },
    // New settings, from the files picked (or links pasted) in Settings (as Code.gs's
    // saveSettings): the .bib and, if given, the papers folder, checked and
    // kept in settings.json. A library built from other ones goes to the
    // Drive trash, and is built again.
    async saveSettings(bibLink, papersLink) {
      await allSaved();
      const bibId = idFromLink(bibLink);
      if (!bibId) throw new Error('Paste the link to your .bib file. In Google Drive, right-click the file and choose Share, then Copy link.');
      let bib;
      try { bib = await builder.meta(bibId, 'id,name,parents,trashed'); } catch (e) {
        throw new Error('Linden couldn\u2019t open that file. Check that the link is to a file you can open in Google Drive.');
      }
      if (!/\.bib$/i.test(bib.name)) throw new Error('\u201c' + bib.name + '\u201d isn\u2019t a .bib file. Choose your BibTeX library.');
      let papersId = '';
      if (papersLink && String(papersLink).trim()) {
        papersId = idFromLink(papersLink);
        let ok = false;
        try { ok = !!papersId && (await builder.meta(papersId, 'mimeType')).mimeType === FOLDER; } catch (e) { ok = false; }
        if (!ok) throw new Error('Linden couldn\u2019t open that papers folder. Choose a folder, or leave it out.');
      } else if (!(bib.parents && bib.parents[0])) {
        throw new Error('Linden can\u2019t see the folder that holds this .bib file. Choose your papers folder too.');
      }
      await edits.useLibrary({ bibId, papersId });
      lastBuilt = null; window.LIBLANDE_BUILT = null;
      return SERVER.getStatus();
    },
    // A new, empty library (a folder in My Drive with a .bib in it), used
    // from now on; or one used before, back again (edits.js).
    // (parent: the folder it goes in; none, the top of My Drive or Dropbox.)
    async createLibrary(name, parent) {
      await allSaved();
      const made = await edits.createLibrary({ name, parent });
      lastBuilt = null; window.LIBLANDE_BUILT = null;
      return Object.assign(await SERVER.getStatus(), { created: made });
    },
    // A new library from a Zotero export (or another .bib): its PDFs
    // uploaded and filed, its entries linked to them (edits.js).
    async importLibrary(req) {
      await allSaved();
      const made = await edits.importLibrary(req);
      lastBuilt = null; window.LIBLANDE_BUILT = null;
      return Object.assign(await SERVER.getStatus(), { imported: made });
    },
    // What's in a .bib, to match PDFs to (pdfmatch.js).
    importPlan(text) { return edits.importPlan(text); },
    copyToLibrary: inOrder(req => edits.copyToLibrary(req)),
    // The Trash (edits.js): LibLande/trash.json and LibLande/Trash.
    getTrash() { return edits.getTrash(); },
    trashEntry: inOrder(req => edits.trashEntry(req)),
    restoreEntry: inOrder(req => edits.restoreEntry(req)),
    trashThing(req) { return edits.trashThing(req); },
    untrashThing(req) { return edits.untrashThing(req); },
    forgetTrash(req) { return edits.forgetTrash(req); },
    deleteFromTrash(req) { return edits.deleteFromTrash(req); },
    // Sign out of this device: changes kept here for Drive go first (or
    // it stops, saying so); then Google's permission is given back and
    // what this file keeps on the device (sign-in, access, kept lists) is
    // forgotten. The page clears its own part, then reloads.
    async signOut() {
      if (freshOutbox().length) {
        await flushOutbox().catch(() => {});
        if (freshOutbox().length) throw new Error('Changes you made offline haven\u2019t reached Google Drive yet. Connect to the internet, let them save, then sign out.');
      }
      const t = token || store.get('token', null);
      if (isDropbox()) {
        // (Dropbox's permission given back: the refresh token too.)
        if (dbx.access && online()) { try { await fetch(DBX_API + 'auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + dbx.access } }); } catch (e) { /* forgotten here anyway */ } }
      } else if (t && t.value && window.google && google.accounts && google.accounts.oauth2) {
        try { google.accounts.oauth2.revoke(t.value, () => {}); } catch (e) { /* forgotten here anyway */ }
      }
      try {
        // (Not the changes that couldn't be made: the only copy of them.
        // Nor whether Dropbox is offered here.)
        Object.keys(localStorage).filter(k => k.indexOf('liblande.pages.') === 0 && k !== 'liblande.pages.outboxStuck').forEach(k => localStorage.removeItem(k));
      } catch (e) { /* private mode */ }
      token = null; client = null; access = null; email = ''; provider = null;
      Object.assign(dbx, { access: null, expires: 0, refresh: null, root: null });
      return { ok: true };
    },
    async forgetLibrary(bibId) { await edits.forgetLibrary({ bibId }); return SERVER.getStatus(); },
    async switchLibrary(bibId, papersId) {
      await allSaved();
      try { await edits.useLibrary({ bibId, papersId }); } catch (e) {
        // (Limited access: a library whose .bib Linden wasn't given.)
        if (access === 'limited' && (e.status === 404 || e.status === 403)) throw new Error('Linden hasn\u2019t been given that library\u2019s .bib. Add it with Add an existing library, in Settings \u203a Library.');
        throw e;
      }
      lastBuilt = null; window.LIBLANDE_BUILT = null;
      return SERVER.getStatus();
    },
    // Changing the .bib, the inbox and the reading list:
    // edits.js, here.
    // (These four are kept on this device while offline: see below.)
    saveEntry: later('saveEntry', () => ({ queued: true })),
    // (A PDF has to be uploaded first: with one, adding needs a connection.)
    addToMain: later('addToMain', req => {
      if (req.uploadId) { const e = new Error('You\u2019re offline.'); e.offline = true; throw e; }
      return { queued: true, key: req.key, hash: null, file: null };
    }),
    // (The publication it's for first, if that was only just added.)
    attachPdf: inOrder(req => edits.attachPdf(req), true),
    allSaved: () => allSaved(),
    // The .bib kept small, without the bookmarks a Mac app adds to its
    // links (slimBib_ in Build.gs), or not. On: made smaller now.
    async setSmallBib(on, req) {
      if (!on) { await builder.updateSettings(s => { delete s.smallBib; }); return { on: false }; }
      await allSaved();
      const res = await edits.slimBib(req || {});
      await builder.updateSettings(s => { s.smallBib = true; });
      return Object.assign({ on: true }, res);
    },
    createGroup: later('createGroup', () => ({ queued: true })),
    readingOps: later('readingOps', req => ({ queued: true, reading: offlineLists.reading(req) })),
    renameKey: later('renameKey', req => ({ queued: true, hash: null, gh: null, reading: offlineLists.renameKey(req.key, String(req.newKey).trim()) })),
    saveEntries: inOrder(req => edits.saveEntries(req)),
    changeGroup: inOrder(req => edits.changeGroup(req), true),
    // Details for a DOI, from Crossref (as Code.gs's lookupDoi).
    lookupDoi(input) { return lookupDoi(input); },
    // An export's folder, LibLande/Exports/<name>, with references.bib and
    // references.rtf; the page then adds the PDFs (as Code.gs's).
    async createExport(req) {
      const exportsFolder = await subFolder(await dataFolder(), 'Exports', true);
      const base = String(req.name || '').replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'Linden export ' + day();
      let name = base, n = 2;
      while (await builder.named(exportsFolder.id, name, 'id', true)) name = base + ' (' + n++ + ')';
      const folder = await storage().mkdir(exportsFolder.id, name);
      // (Left out when not wanted: null.)
      if (req.bib != null) await builder.writeFile(folder.id, 'references.bib', req.bib, 'text/plain');
      if (req.rtf != null) await builder.writeFile(folder.id, 'references.rtf', req.rtf, 'application/rtf');
      // (Dropbox's page for a folder is by its path.)
      const url = isDropbox() ? 'https://www.dropbox.com/home' + String(folder.pathLower || '').split('/').map(encodeURIComponent).join('/')
        : 'https://drive.google.com/drive/folders/' + folder.id;
      return { folderId: folder.id, url, name, token: await getToken() };
    },
    // Where a new publication's PDF is uploaded: LibLande/Inbox/Papers.
    // (The .bib starts downloading meanwhile, for the change that follows.)
    async getInboxUploadInfo() {
      edits.prefetch().catch(() => {});
      const inbox = await subFolder(await dataFolder(), 'Inbox', true);
      const papers = await subFolder(inbox.id, 'Papers', true);
      return { folderId: papers.id, token: await getToken() };
    },
    async getLibraryInfo() {
      const folder = await dataFolder();
      const lib = folder && await fileIn(folder, LIBRARY_FILE);
      if (!lib) throw new Error('The library hasn\u2019t been built yet. Tap Refresh to build it.');
      return { id: lib.id, stamp: Date.parse(lib.modifiedTime), token: await getToken() };
    },
    getToken(fresh) { return getToken(!!fresh); },
    // The library, when the page's own download of it failed: through the
    // storage here (drive(), which waits and asks again). (Handed over as
    // it is: Apps Script had to send it as base64 text.)
    async getLibrary() {
      const info = await SERVER.getLibraryInfo();
      const gz = new Uint8Array(await storage().bytes(info.id));
      return { stamp: info.stamp, gz };
    },
    // Your preferences (theme, tools, recently viewed...), in
    // LibLande/prefs.json, so they follow you across devices.
    savePrefs(changes) { return savePrefs(changes); },
    // As in Code.gs: before the first save of the day to a PDF, a copy goes
    // to LibLande/Backups/PDFs; copies older than 60 days are removed.
    async backupPdf(fileId) {
      const backups = await subFolder(await dataFolder(), BACKUP_FOLDER, true);
      const folder = await subFolder(backups.id, 'PDFs', true);
      const file = await storage().meta(fileId, 'name,size');
      const name = day() + ' ' + file.name.replace(/[.]pdf$/i, '') + ' (' + fileId.slice(-6) + ').pdf';
      if (!(await fileIn(folder.id, name))) {
        const copy = await storage().copy(fileId, folder.id, name, 'id,size');
        if (!copy || copy.size !== file.size) throw new Error('Linden couldn’t make a backup copy of the PDF, so it didn’t save your markup.');
      }
      if (store.get('pdfBackupsPruned', '') !== day()) {
        const cutoff = new Date(Date.now() - PDF_BACKUP_DAYS * 24 * 60 * 60 * 1000).toISOString();
        const old = await storage().children(folder.id, { createdBefore: cutoff, fields: 'id' });
        for (const f of old) await storage().trash(f.id);
        store.set('pdfBackupsPruned', day());
      }
      return true;
    },
    async getThumbnails(ids) {
      const out = {};
      await Promise.all((ids || []).slice(0, 8).map(async id => {
        out[id] = null;
        try {
          const meta = await storage().meta(id, 'thumbnailLink');
          if (!meta.thumbnailLink) return;
          const url = meta.thumbnailLink.replace(/=s\d+$/, '=s400');
          try {
            const r = await fetch(url, { headers: { Authorization: 'Bearer ' + await getToken() } });
            out[id] = r.ok ? URL.createObjectURL(await r.blob()) : url;
          } catch (e) { out[id] = url; }
        } catch (e) { /* no such file, or no access */ }
      }));
      return out;
    },
  };
  // Anything else the page asks for isn't in this version.
  const missing = name => () => Promise.reject(new Error('Linden on GitHub Pages can\u2019t do this (' + name + ').'));
  // A Drive file or folder ID from a pasted link, or a bare ID (as
  // Code.gs's idFromLink_).
  function idFromLink(s) {
    s = String(s || '').trim();
    if (/^id:[\w-]+$/.test(s)) return s;
    const m = /\/d\/([\w-]{20,})/.exec(s) || /[?&]id=([\w-]{20,})/.exec(s) || /\/folders\/([\w-]{20,})/.exec(s) || /^([\w-]{20,})$/.exec(s);
    return m ? m[1] : null;
  }

  /* ------------------------------------------------------------ offline */
  // Changes made with no connection (to entries and the
  // reading list) wait here, on this device, in the order made; when it's
  // back, they're made in Drive in that order (flushOutbox). Meanwhile the
  // page shows them (index.html's overlayOffline reads
  // window.liblandeOutbox), and asks with the answers given here: what the
  // reading list comes to with them.
  // (Kept in this browser's storage, shared by every Linden tab, and
  // read from it afresh before each use: two tabs open don't each keep a
  // copy of their own and write over the other's.)
  let outbox = store.get('outbox', []);
  const freshOutbox = () => (outbox = store.get('outbox', []));
  window.addEventListener('storage', ev => {
    if (ev.key !== 'liblande.pages.outbox') return;
    freshOutbox();
    window.dispatchEvent(new CustomEvent('liblande-waiting', { detail: { waiting: outbox.length } }));
  });
  window.liblandeOutbox = () => freshOutbox().slice();
  // (A 401 after asking for a new token: not signed in just now. Kept for
  // later, as offline.)
  const isOffline = e => !online() || !!(e && (e.offline || e.status === 401));
  // Troubles that pass (Drive busy or asked too fast, its server's errors,
  // the library being changed just then): the change waits, to be tried
  // again, rather than dropped.
  const passingTrouble = e => isOffline(e) || !!(e && (e.status === 429 || e.status >= 500 || e.noAnswer)) ||
    /updating your library right now|try again in a minute|rate ?limit|backend ?error|didn\u2019t answer/i.test(String(e && e.message));
  // One that can't be made (changed elsewhere meanwhile, say): kept, with
  // why, in a list of its own, never just dropped (liblandeStuck).
  window.liblandeStuck = () => store.get('outboxStuck', []).slice();
  // (The list put back as given: a change cut down to some of its fields,
  // or ones let go, from the Not saved sheet.)
  window.liblandeSetStuck = list => { store.set('outboxStuck', list); window.dispatchEvent(new CustomEvent('liblande-waiting', {})); };
  // (One tried again: back in the queue, at its end, and sent; or let go.)
  // (anyway: a change to a publication changed since (in BibDesk, say)
  // made over it: its own fields set, the others left as they are now.)
  window.liblandeRetryStuck = (id, anyway) => {
    const all = store.get('outboxStuck', []), item = all.find(x => x.id === id);
    if (!item) return Promise.resolve(false);
    store.set('outboxStuck', all.filter(x => x.id !== id));
    const back = JSON.parse(JSON.stringify(item)); delete back.reason; delete back.stuckAt;
    if (anyway && back.name === 'saveEntry' && back.args && back.args[0]) { delete back.args[0].expectHash; delete back.args[0].expectGroupsHash; delete back.args[0].expectStamp; }
    store.set('outbox', freshOutbox().concat([back]));
    outbox = store.get('outbox', []);
    window.dispatchEvent(new CustomEvent('liblande-waiting', { detail: { waiting: outbox.length } }));
    return flushOutbox().then(() => true, () => true);
  };
  window.liblandeDiscardStuck = id => { store.set('outboxStuck', store.get('outboxStuck', []).filter(x => x.id !== id)); window.dispatchEvent(new CustomEvent('liblande-waiting', {})); return true; };
  window.liblandeSendNow = () => { laterAt = 0; return flushOutbox(); };
  // Edits saved at once (soon): kept here first, shown as made, and sent a
  // moment later, what's made meanwhile with them, in one save. The tab
  // that made one sends it (another only after a minute), as it's the one
  // that must hear what the publication became.
  // (The same tab still when the page is loaded again.)
  const TAB = (() => {
    const make = Math.random().toString(36).slice(2, 10);
    try { const was = sessionStorage.getItem('liblande.pages.tab'); if (!was) sessionStorage.setItem('liblande.pages.tab', make); return was || make; } catch (e) { return make; }
  })();
  const SOON = 1000, FRESH = 60 * 1000;
  const inHand = x => !!x.soon && Date.now() - x.at < FRESH;
  let soonTimer = 0;
  const sendSoon = () => {
    clearTimeout(soonTimer);
    // (One made just as a send was ending: sent after it.)
    soonTimer = setTimeout(() => {
      soonTimer = 0;
      flushOutbox().catch(() => {}).then(() => { if (!soonTimer && online() && !signInWanted() && Date.now() >= laterAt && freshOutbox().some(x => x.soon && x.tab === TAB)) sendSoon(); });
    }, SOON);
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden && soonTimer && freshOutbox().some(x => x.tab === TAB)) flushOutbox().catch(() => {}); });
  // What this page's own saves made of a publication (its fingerprint
  // before: after), so a change made before the page heard is checked
  // against what the last one left. Under '', the static groups'. (For
  // this page only: one opened again may show the library as it was.)
  const moved = new Map();
  let movedN = 0;
  // (Publications this page added: what each was when it was made.)
  const born = new Map();
  const became = (key, from, to) => { if (from && to && from !== to) moved.set(key + '\n' + from, { to, n: ++movedN }); };
  const forward = (key, h) => {
    for (let n = 0; h;) { const m = moved.get(key + '\n' + h); if (!m || m.n <= n) break; h = m.to; n = m.n; }
    return h;
  };
  const forwardReq = req => {
    if (!req || typeof req !== 'object') return req;
    const one = r => (r && r.key && r.expectHash ? Object.assign({}, r, { expectHash: forward(r.key, r.expectHash) }) : r);
    const out = one(req) === req ? Object.assign({}, req) : one(req);
    if (out.expectGroupsHash) out.expectGroupsHash = forward('', out.expectGroupsHash);
    ['items', 'removes'].forEach(k => { if (Array.isArray(out[k])) out[k] = out[k].map(one); });
    return out;
  };
  // Everything else that reads or changes the .bib: after the edits kept.
  // must: not at all while some are still waiting (another library opened,
  // say, which they aren't for).
  function inOrder(fn, must) {
    return async (...args) => {
      if (freshOutbox().length && online() && !signInWanted()) { try { await flushOutbox(); } catch (e) { /* tried */ } }
      if (must && freshOutbox().length) throw new Error('Changes to your library are still being saved. Try again in a moment.');
      return fn(...(args.length ? [forwardReq(args[0])].concat(args.slice(1)) : args));
    };
  }
  const allSaved = inOrder(() => null, true);
  function keepForLater(name, args, soon) {
    freshOutbox().push(Object.assign({ name, args, at: Date.now(), id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }, soon ? { soon: true, tab: TAB } : {}));
    store.set('outbox', outbox);
    // (Not kept: this device's storage is full. Said, not left to seem saved.)
    if (!store.get('outbox', []).some(x => x.id === outbox[outbox.length - 1].id)) {
      freshOutbox();
      const e = new Error('This device\u2019s storage for Linden is full, so the change couldn\u2019t be kept to send later. Connect to the internet and try again.');
      e.storageFull = true;
      throw e;
    }
    window.dispatchEvent(new CustomEvent('liblande-waiting', { detail: { waiting: outbox.length } }));
    return outbox[outbox.length - 1].id;
  }
  // (Made in Drive first: anything kept from before, so the order holds.)
  // (A sign-in wanted and not come: as offline, for changes.)
  const signInWanted = () => !!window.LIBLANDE_SIGNIN_WAIT;
  function later(name, offline) {
    return async (...args) => {
      // (An edit to be saved at once: soon, from the page.)
      if (args[0] && args[0].soon) {
        const req = Object.assign({}, args[0]);
        delete req.soon;
        args = [req].concat(args.slice(1));
        // (One to a publication just added has nothing to be checked
        // against till that's made: see onto, below.)
        if (name === 'saveEntry' && !req.expectHash && born.has(req.key)) req.expectHash = born.get(req.key);
        const adding = freshOutbox().some(x => x.name === 'addToMain' && x.args[0].key === req.key);
        if (online() && !signInWanted() && req.where !== 'inbox' && (name === 'addToMain' ? !req.uploadId : req.expectHash || adding)) {
          try { const id = keepForLater(name, args, true); sendSoon(); return { queued: true, soon: true, id }; } catch (e) { /* no room for it here: saved now, as below */ }
        }
      }
      if (online() && !signInWanted() && freshOutbox().length) { try { await flushOutbox(); } catch (e) { /* tried */ } }
      // (The answer first: a change that can't be kept offline says so,
      // and isn't kept.)
      const keep = () => {
        const was = JSON.stringify(offlineLists.known), res = offline(...args);
        try { keepForLater(name, args); } catch (e) { offlineLists.known = JSON.parse(was); store.set('lists', offlineLists.known); throw e; }
        return res;
      };
      if (!online() || signInWanted() || freshOutbox().length) return keep();
      try {
        const res = await edits[name](...[forwardReq(args[0])].concat(args.slice(1)));
        offlineLists.update(res);
        return res;
      } catch (e) {
        if (!(isOffline(e) || e.status === 429 || /updating your library right now/i.test(String(e && e.message)))) throw e;
        // (Perhaps made: a change that can't wait offline (one with a PDF)
        // says so; the others wait, and sent again they find it made.)
        if (e.unsure && name === 'addToMain' && args[0] && args[0].uploadId) throw e;
        return keep();
      }
    };
  }
  // The reading list as last known (from the status, or an answer), with
  // the changes kept here made to it.
  const offlineLists = {
    known: store.get('lists', { reading: { items: [], done: [], seeded: false, syncedKeys: null } }),
    // (When they were last read from Drive.)
    at: store.get('listsAt', null),
    update(res) {
      if (!res) return;
      if (res.reading) this.known.reading = res.reading;
      store.set('lists', this.known);
      this.at = Date.now();
      store.set('listsAt', this.at);
    },
    renameKey(from, to) {
      const swap = k => (k === from ? to : k), d = this.known.reading;
      (d.items || []).forEach(x => { x.key = swap(x.key); });
      (d.done || []).forEach(x => { x.key = swap(x.key); });
      if (d.syncedKeys) d.syncedKeys = d.syncedKeys.map(swap);
      store.set('lists', this.known);
      return JSON.parse(JSON.stringify(d));
    },
    reading(req) {
      const d = this.known.reading, now = Date.now();
      (req.ops || []).forEach(op => window.liblandeReadingOp(d, op, now));
      store.set('lists', this.known);
      return JSON.parse(JSON.stringify(d));
    },
  };
  // The lists as last known, for the page to show before Drive answers
  // (or when it can't): an older copy, with when it's from.
  window.liblandeKnownLists = () => JSON.parse(JSON.stringify({ reading: offlineLists.known.reading, at: offlineLists.at }));
  // Back online: the kept changes made in Drive, in order. Two edits to the
  // same publication were both checked against how it was before either;
  // the second is checked against what the first made it. One that can't
  // be made (the publication was changed elsewhere meanwhile, say) is left
  // out, with why. The page hears how it went (the event liblande-outbox).
  // (One tab at a time, with the browser's lock where it has one, so two
  // tabs don't both make the same change.)
  let flushing = null;
  function flushOutbox() {
    if (flushing) return flushing;
    if (!freshOutbox().length || !online() || signInWanted()) return Promise.resolve();
    if (outbox.every(x => inHand(x) && x.tab !== TAB)) return Promise.resolve();
    clearTimeout(soonTimer); soonTimer = 0;
    const work = async () => {
      let saved = 0, late = 0, stamp = null, groupsNow = null;
      const failed = [], hashes = {}, done = [], alone = new Set();
      const idsOf = x => x.ids || [x.id];
      const isDone = x => { const n = idsOf(x).length; saved += n; if (!inHand(x)) late += n; done.push(...idsOf(x)); };
      // (Edits to fields only, one after another: sent as one save.)
      const plain = x => {
        const r = x.name === 'saveEntry' && x.args && x.args[0], g = (r && r.groups) || {};
        return !!r && !!x.id && r.where !== 'inbox' && !!r.expectHash && !(g.add || []).length && !(g.remove || []).length && !(g.create || []).length && !alone.has(x.id);
      };
      // Those at the front of the queue, the ones to the same publication
      // made one: kept so in the queue before they're sent, so that a send
      // cut short finds them made when it's tried again.
      const together = () => {
        const run = [];
        for (const x of outbox) { if (!plain(x)) break; run.push(x); }
        if (run.length < 2) return null;
        const by = new Map(), last = run[run.length - 1].args[0];
        let n = 0;
        for (const x of run) {
          const r = x.args[0], was = by.get(r.key), h = forward(r.key, r.expectHash);
          if (was && was.args[0].expectHash !== h) break;
          n++;
          const req = Object.assign({}, was ? was.args[0] : {}, r, { expectHash: h, set: Object.assign({}, was ? was.args[0].set : {}, r.set) });
          if (was && was.args[0].type && !r.type) req.type = was.args[0].type;
          by.set(r.key, Object.assign({}, was || x, { args: [req], ids: (was ? was.ids : []).concat(idsOf(x)), soon: x.soon && (!was || was.soon) }));
        }
        const list = [...by.values()];
        list.forEach(x => { x.args[0].modified = last.modified; });
        store.set('outbox', list.concat(outbox.slice(n)));
        freshOutbox();
        return list.length > 1 && outbox.length >= list.length ? list : null;
      };
      // (The static groups as well: changes kept here were each made on
      // what the ones before made, but each says the groups were as last
      // read, before them all. So once one is made, the groups it left are
      // what the next expects. Only a change to the groups starts or moves
      // this on -- one that checked them, or a new group, whose next
      // change's expectation is taken as from before it -- not an edit
      // elsewhere that only reports them. Kept with the queue, so a flush
      // cut short goes on from it.)
      let gh = store.get('outboxGh', null);
      // (The edits still to go to the same publication: checked against
      // what this one made, kept so, should the flush be cut short. One
      // to a publication added here has none to check against till then.)
      const onto = x => {
        const r = x.args && x.args[0], h = r && typeof r === 'object' && r.key && x.name === 'saveEntry' && r.where !== 'inbox' && hashes[r.key];
        if (!h) return x;
        const to = r.expectHash ? forward(r.key, r.expectHash) : h;
        if (to === r.expectHash) return x;
        const c = JSON.parse(JSON.stringify(x));
        c.args[0].expectHash = to;
        return c;
      };
      while (freshOutbox().length) {
        const list = together();
        if (list) {
          try {
            const last = list[list.length - 1].args[0];
            const res = await edits.saveEntries({ items: list.map(x => { const r = x.args[0]; return Object.assign({ key: r.key, set: r.set, expectHash: r.expectHash }, r.type ? { type: r.type } : {}); }),
              modified: last.modified, backupName: last.backupName });
            const made = new Set();
            list.forEach(x => {
              const r = x.args[0], to = res.hashes[r.key];
              // (Not made: sent by itself, which finds it made before, or says why.)
              if (!to) { alone.add(x.id); return; }
              made.add(x.id); isDone(x);
              became(r.key, r.expectHash, to); hashes[r.key] = to;
            });
            if (res.stamp) stamp = res.stamp;
            store.set('outbox', freshOutbox().filter(x => !made.has(x.id)).map(onto));
            freshOutbox();
          } catch (e) {
            if (passingTrouble(e)) { tryLater(); break; }
            list.forEach(x => alone.add(x.id));
          }
          continue;
        }
        const item = outbox[0], req = item.args[0];
        const asked = req && typeof req === 'object' ? req.expectGroupsHash || null : null;
        if (req && typeof req === 'object' && req.key && req.expectHash) req.expectHash = forward(req.key, req.expectHash);
        if (asked && gh) {
          if (gh.from == null) gh.from = asked;
          if (asked === gh.from) req.expectGroupsHash = gh.to;
        }
        try {
          const res = await edits[item.name](...item.args);
          offlineLists.update(res);
          if (/^(saveEntry|addToMain)$/.test(item.name) && res && res.hash && req.where !== 'inbox') { became(req.key, req.expectHash, res.hash); hashes[req.key] = res.hash; if (item.name === 'addToMain') born.set(req.key, res.hash); }
          if (res && res.stamp && req.where !== 'inbox') stamp = res.stamp;
          const now = res && (res.groupsHash || res.gh);
          if (now && (asked || /group/i.test(item.name))) { gh = gh ? Object.assign(gh, { to: now }) : { from: asked, to: now }; store.set('outboxGh', gh); became('', asked, now); groupsNow = now; }
          isDone(item);
        } catch (e) {
          if (passingTrouble(e)) { tryLater(); break; }
          failed.push({ name: item.name, key: req && req.key || (typeof req === 'string' ? req : ''), reason: e.message, ids: idsOf(item) });
          store.set('outboxStuck', store.get('outboxStuck', []).concat([Object.assign({}, item, { reason: e.message, stuckAt: Date.now() })]).slice(-50));
        }
        // (Taken off as itself: the list as it is now, which another tab
        // may have added to meanwhile.)
        const same = x => (item.id ? x.id === item.id : x.at === item.at && x.name === item.name);
        store.set('outbox', freshOutbox().filter(x => !same(x)).map(onto));
        outbox = store.get('outbox', []);
      }
      if (!outbox.length) store.set('outboxGh', null);
      if (saved || failed.length) window.dispatchEvent(new CustomEvent('liblande-outbox', { detail: { saved, failed, waiting: outbox.length, late, done, hashes, stamp, gh: groupsNow } }));
    };
    const locked = navigator.locks && navigator.locks.request ? navigator.locks.request('liblande-outbox', work) : work();
    flushing = Promise.resolve(locked).finally(() => { flushing = null; });
    return flushing;
  }
  // (After a passing trouble: tried again, a little later each time.)
  let laterWait = 0, laterTimer = 0, laterAt = 0;
  function tryLater() {
    laterWait = Math.min(laterWait ? laterWait * 2 : 20 * 1000, 10 * 60 * 1000);
    clearTimeout(laterTimer);
    const ms = laterWait + Math.random() * 3000;
    laterAt = Date.now() + ms;
    laterTimer = setTimeout(() => { flushOutbox().catch(() => {}); }, ms);
  }
  window.addEventListener('liblande-outbox', ev => { if (ev.detail && ev.detail.saved && !ev.detail.waiting) { laterWait = 0; laterAt = 0; } });
  window.addEventListener('online', () => setTimeout(() => { flushOutbox().catch(() => {}); }, 1500));
  // (For the tests.)
  window.liblandeFlushOutbox = () => flushOutbox();
  // (Safari often doesn't say it's back online, as when Linden comes
  // back to the screen with a connection already: so also then, and every
  // half minute while changes wait, with the page on screen.)
  const flushSoon = () => { if (freshOutbox().length && online() && !document.hidden && Date.now() >= laterAt) flushOutbox().catch(() => {}); };
  // (Google answering again: what waits goes now.)
  window.addEventListener('liblande-reach', ev => { if (ev.detail && ev.detail.ok) { laterAt = 0; setTimeout(flushSoon, 500); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(flushSoon, 1500); });
  setInterval(flushSoon, 30 * 1000);

  /* ------------------------------------------------------------ preferences */
  // LibLande/prefs.json; the first time, those in settings.json (copied
  // from Apps Script's when Linden moved). Changes are gathered for a moment, then written onto a
  // fresh copy of the file, so another device's changes to other
  // preferences aren't lost.
  const PREFS_FILE = 'prefs.json', MARKS_FILE = 'marks.json';
  let marksMemo = null;
  let prefsMemo = null, prefsWaiting = {}, prefsTimer = null;
  async function loadPrefs(settings) {
    if (prefsMemo) return Object.assign({}, prefsMemo, prefsWaiting);
    // (Not readable just now: none this time, and asked again next time,
    // rather than the old ones in settings.json taken for them.)
    let saved;
    try { saved = await readPrefs(); } catch (e) { console.warn('Preferences:', e.message); return Object.assign({}, prefsWaiting); }
    prefsMemo = saved || (settings && settings.prefs) || {};
    return Object.assign({}, prefsMemo, prefsWaiting);
  }
  // (Kept paper by paper when saved: see savePrefs. The numbers are how
  // many papers are kept, as the page keeps.)
  const BY_PAPER = { positions: 150, progress: 300 };
  // prefs.json read and written by its ID once known (2 requests, not 5).
  let prefsId = null;
  async function readPrefs() {
    if (prefsId) {
      try { return JSON.parse(await textOf(prefsId)); } catch (e) {
        if (e.offline) throw e;
        prefsId = null;
      }
    }
    const folder = await dataFolder();
    const f = folder && await builder.named(folder, PREFS_FILE, 'id');
    if (!f) return null;
    prefsId = f.id;
    return builder.readJson(folder, PREFS_FILE);
  }
  async function writePrefs(value) {
    if (prefsId) {
      try {
        await storage().replace(prefsId, JSON.stringify(value), 'application/json', 'id');
        return;
      } catch (e) { if (e.offline) throw e; prefsId = null; }
    }
    const made = await builder.writeFile(await dataFolder(), PREFS_FILE, JSON.stringify(value), 'application/json');
    prefsId = made && made.id;
  }
  // Changes gathered for a moment and saved as one: every caller in the
  // batch hears when it's done.
  let prefsBatch = null;
  function savePrefs(changes) {
    Object.assign(prefsWaiting, changes || {});
    clearTimeout(prefsTimer);
    if (!prefsBatch) { let done; prefsBatch = { promise: new Promise(r => { done = r; }) }; prefsBatch.done = done; }
    const batch = prefsBatch;
    const resolve = v => batch.done(v);
    prefsTimer = setTimeout(async () => {
      // (Changes asked for from now on are the next batch's, heard when
      // that one is saved.)
      if (prefsBatch === batch) prefsBatch = null;
      {
        const these = prefsWaiting;
        prefsWaiting = {};
        try {
          const was = (await readPrefs()) || prefsMemo || {};
          const now = Object.assign({}, was, these);
          // (Places in papers and reading progress: paper by paper, the
          // later of this device's and what another device saved, so one
          // device doesn't undo another's.)
          // (The page can say how two of one kind are made one, as the
          // pages read on both devices: window.LIBLANDE_MERGE.)
          Object.entries(BY_PAPER).forEach(([k, most]) => {
            if (!these[k] || !was[k] || typeof was[k] !== 'object') return;
            const all = Object.assign({}, was[k]), both = window.LIBLANDE_MERGE && window.LIBLANDE_MERGE[k];
            Object.entries(these[k]).forEach(([id, v]) => {
              if (both) { try { all[id] = both(v, all[id]); return; } catch (e) { /* as below */ } }
              if (!all[id] || ((v && v.at) || 0) >= ((all[id] && all[id].at) || 0)) all[id] = v;
            });
            now[k] = Object.fromEntries(Object.entries(all).sort((x, y) => ((y[1] && y[1].at) || 0) - ((x[1] && x[1].at) || 0)).slice(0, most));
          });
          await writePrefs(now);
          prefsMemo = now;
        } catch (e) {
          prefsWaiting = Object.assign(these, prefsWaiting);
          console.warn('Preferences:', e.message);
        }
        resolve(Object.assign({}, prefsMemo, prefsWaiting));
      }
    }, 1500);
    return batch.promise;
  }
  const names = {};
  async function folderName(id) {
    if (!id) return '';
    if (!(id in names)) {
      try { names[id] = (await storage().meta(id, 'name')).name; } catch (e) { return ''; }
    }
    return names[id];
  }

  /* ------------------------------------------------------------ DOI lookup */
  // (lookup.js: shared with Linden for Word.)
  const lookupDoi = input => window.liblandeLookup.lookupDoi(input);

  /* ------------------------------------------------------------ building */
  // builder.js builds the library here when the .bib or inbox changed; one
  // build at a time. A failed build's reason is passed on once, with the
  // next status.
  // (With Dropbox, the files' storage is Dropbox's: store-dropbox.js.)
  const builder = window.makeLiblandeBuilder(Object.assign({ drive, reconcile: groups => edits.reconcileReading(groups), limited: () => access === 'limited' && !isDropbox() },
    isDropbox() && window.makeLiblandeDropboxStorage ? { storage: window.makeLiblandeDropboxStorage(dropbox) } : {}));
  const edits = window.makeLiblandeEdits({ drive, builder, getToken });
  let buildRun = null, buildErr = null, lastBuilt = null;
  // w: what builder.look found. True if a build is under way.
  function startBuild(w, o) {
    if (buildRun) return true;
    if (!w.configured || !w.needed || !online()) return false;
    buildErr = null;
    buildRun = builder.build(Object.assign({ daily: true }, o), w)
      .then(r => {
        // Handed to the page (LIBLANDE_BUILT), which then needn't download
        // the library it was just sent to Drive.
        if (r && r.built) { lastBuilt = r; window.LIBLANDE_BUILT = { id: r.id, stamp: r.stamp, gz: r.gz }; }
      })
      .catch(e => { buildErr = (e && e.message) || String(e); console.warn('Linden build:', buildErr); })
      .finally(() => { buildRun = null; });
    return true;
  }

  // google.script.run, as the page uses it.
  const runner = (ok, fail) => new Proxy({}, {
    get(_, k) {
      if (k === 'withSuccessHandler') return f => runner(f, fail);
      if (k === 'withFailureHandler') return f => runner(ok, f);
      if (k === 'withUserObject') return () => runner(ok, fail);
      if (typeof k !== 'string') return undefined;
      const fn = SERVER[k] || missing(k);
      return (...args) => {
        Promise.resolve().then(() => fn(...args)).then(v => ok && ok(v), e => {
          if (fail) fail(e instanceof Error ? e : new Error(String(e)));
          else console.warn('Linden (' + k + '):', e);
        });
      };
    },
  });
  const run = runner(null, null);
  const scriptApi = { run };
  // Google's sign-in script adds google.accounts to whatever window.google
  // is; google.script stays put.
  window.google = window.google || {};
  window.google.script = scriptApi;
  window.addEventListener('load', () => {
    if (!window.google.script) window.google.script = scriptApi;
    if (!isDropbox()) makeClient();
  });
  // (Going offline and back: see the listeners near the top.)

  /* ------------------------------------------------------------ offline */
  // sw.js keeps the app, PDF.js and recently opened papers on this device,
  // so Linden opens (and opens those papers) with no connection. Storage
  // marked persistent isn't cleared by Safari to make room.
  // (None when trying it out: try.js.)
  if (navigator.serviceWorker && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // A new version: looked for on opening and on coming back to the
    // front; when it has installed whole, the page is told
    // (liblande-update) and decides when to switch (see start.js).
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      const ready = w => { window.LIBLANDE_UPDATE = w; window.dispatchEvent(new CustomEvent('liblande-update')); };
      if (reg.waiting && navigator.serviceWorker.controller) ready(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ready(w); });
      });
      // (The window's focus too: on a Mac one behind another window isn't
      // hidden, so an app left open never looked. And each half hour.)
      let looked = Date.now();
      const look = ms => { if (document.hidden || !navigator.onLine || Date.now() - looked < ms) return; looked = Date.now(); reg.update().catch(() => {}); };
      document.addEventListener('visibilitychange', () => look(10000));
      window.addEventListener('focus', () => look(60000));
      setInterval(() => look(30 * 60000), 60000);
    }).catch(e => console.warn('Offline support didn\u2019t start:', e));
    // (Switched: the page opened again, once, from the new version.)
    let switched = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (window.LIBLANDE_UPDATING) { if (!switched) { switched = true; location.reload(); } return; }
      // (Switched by another window: this one's told, to reload.)
      if (window.LIBLANDE_HAD_CONTROLLER) window.dispatchEvent(new CustomEvent('liblande-switched'));
    });
    window.LIBLANDE_HAD_CONTROLLER = !!navigator.serviceWorker.controller;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  document.addEventListener('DOMContentLoaded', () => {
    const gis = document.getElementById('gis');
    if (gis) gis.addEventListener('load', makeClient);
  });
})();
