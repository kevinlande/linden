// Linden: trying it out (?try, pages/try.js): the bar that says so, Start over, Sign in, and what needs a Drive of your own.
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/tryit.js'] = '2026-12-29.04';
/* ------------------------------------------------------------ trying it out */
// With a sample library, in this page's memory (docs/try-it-plan.md): one
// bar under the toolbar in the library, the reader and Reviews, always
// there, as it's the only sign that this isn't a library of your own.
// Nothing here runs otherwise.
if (window.LIBLANDE_TRY) {
  document.documentElement.dataset.try = '';
  // (To Linden as ever: your library if you're signed in on this device,
  // or else the page to sign in on.)
  const signIn = () => { location.href = location.pathname; };
  const ask = document.createElement('dialog');
  ask.className = 'ask-box';
  ask.id = 'tryAsk';
  ask.setAttribute('aria-labelledby', 'tryAskTitle');
  ask.innerHTML = '<h2 id="tryAskTitle">Start over with the sample library?</h2><p>What you\u2019ve changed here goes.</p>' +
    '<div class="ask-acts"><button type="button" class="btn" data-try-no>Cancel</button><button type="button" class="btn primary" data-try-yes>Start over</button></div>';
  document.body.append(ask);
  const bar = after => {
    const el = document.createElement('div');
    el.className = 'try-bar';
    el.setAttribute('role', 'note');
    el.setAttribute('aria-label', 'Sample library');
    el.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 15h9"/></svg>' +
      '<div class="try-msg"><b>Sample library<span>.</span></b> <span>Nothing you do here is saved.</span></div>' +
      '<button type="button" class="btn quiet" data-try-over>Start over</button><button type="button" class="btn primary" data-try-in>Sign in</button>';
    after.after(el);
  };
  bar(document.querySelector('.main > .toolbar'));
  // (The papers' tabs are in the reader's toolbar when it's wide.)
  const tabs = document.querySelector('#viewer .v-tabs-wrap');
  bar(tabs.closest('.v-bar') || tabs);
  bar(document.querySelector('#reviews .rv-bar'));
  // Settings: in place of what needs a Drive (left out: see style.css).
  const sec = (tab, title, text, over) => {
    const el = document.createElement('section');
    el.className = 'set-sec try-sec';
    el.dataset.stab = tab;
    el.innerHTML = '<h3>' + title + '</h3><div class="set-group"><p class="hint">' + text + '</p><div class="try-acts">' +
      (over ? '<button type="button" class="btn" data-try-over>Start over\u2026</button>' : '') + '<button type="button" class="btn primary" data-try-in>Sign in</button></div></div>';
    return el;
  };
  const first = tab => document.querySelector('#setupEdit .set-sec[data-stab="' + tab + '"]');
  first('library').before(sec('library', 'Sample library', 'Nothing you do here is saved. Sign in to use your own library, in your Google Drive or Dropbox.', true));
  first('sync').before(sec('sync', 'Your own library', 'Sign in to keep papers on this device for reading offline, and to have your place, tabs and settings on all your devices.'));
  first('ext').before(sec('ext', 'Your own library', 'Sign in to cite from your library in Word, keep Zotero matching it, and add papers from the web in one click.'));
  document.addEventListener('click', ev => {
    const t = ev.target.closest && ev.target.closest('[data-try-in], [data-try-over], [data-try-yes], [data-try-no], [data-new-lib], a[href*="//drive.google.com"], a[href*="//docs.google.com"]');
    if (!t) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (t.matches('[data-try-in]')) signIn();
    else if (t.matches('[data-try-over]')) ask.showModal();
    else if (t.matches('[data-try-no]')) ask.close();
    else if (t.matches('[data-try-yes]')) location.replace(location.pathname + '?try');
    else toast('Sign in to use your own library.', 6000, { label: 'Sign in', run: signIn });
  }, true);
  // The tour's end: on to a library of their own.
  TOUR_STEPS.find(s => s.sel === '#settingsBtn').text = 'Library, Appearance, Citing, This device and Extensions; each change takes effect at once. Help, this tour and Features are at the foot of the sidebar.';
  Object.assign(TOUR_STEPS[TOUR_STEPS.length - 1], { text: 'Look round for as long as you like: nothing here is saved. To use your own papers, sign in with Google or Dropbox; your library stays in your own account.' });
  // (?try=tour, from the page to sign in on: the tour, once the library is in.)
  if (new URLSearchParams(location.search).get('try') === 'tour') {
    history.replaceState(history.state, '', location.pathname + '?try');
    const when = setInterval(() => {
      if (!$('#loading').hidden || !document.querySelector('#rows .row')) return;
      clearInterval(when);
      setTimeout(startTour, 400);
    }, 150);
  }
}
