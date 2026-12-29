// Linden: Features (everything Linden does, in one list) and the tour (played through the app itself).
// (One of the app's scripts, which share one scope, loaded in order by
// index.html: files, library, apa, csl, marks, reader, figures, save, contents, bookmarks, pdflib, editing, cite, ownstyle, notes, citecheck, newpapers, ocr, split, addpages, outline, findpdf, titlesearch, typed, keywords, chapters, related, marksindex, inbox, trash, reviews, citecard, citein, commentsview, abstract, pdfmatch, tour, tryit, start.)
'use strict';
(self.LIBLANDE_PARTS = self.LIBLANDE_PARTS || {})['app/tour.js'] = '2026-12-29.04';
/* -------------------------------------------------------------- features */
// What Linden does, by area: each feature, what it's for, where to find
// it, its icon (see featIcon), and other words it's found by (as "tag"
// for keywords). Shown from the sidebar's foot (Features), with a box to find
// one, and the tour (Take the tour) from its top. Keep it up to date as
// features come and go.
const FEATURES = [
  { area: 'Getting started', items: [
    ['Your BibTeX library, anywhere', 'Your .bib and its PDFs on Google Drive or Dropbox, on any device. Changes go back into the .bib, so it stays an ordinary BibTeX file your other apps open as before.', 'Sign in with Google or Dropbox, then choose your .bib', 'path:M7.5 18.5h9.8a3.7 3.7 0 0 0 .6-7.35A5.6 5.6 0 0 0 7.2 9.6a4.45 4.45 0 0 0 .3 8.9z', 'setup sign in bibtex drive dropbox import'],
    ['Limited access', 'Give Linden only your library: the .bib, its folders and its PDFs, chosen in Google\u2019s picker. The rest of your Google Drive stays out of reach, and Google shows no warning. Or full access, which finds every PDF itself.', 'Chosen at the first sign-in; Settings \u203a Library \u203a Google account', 'path:M7 10.5V8a5 5 0 0 1 10 0v2.5M5.5 10.5h13v9.5h-13zM12 14v2.5', 'drive.file permission privacy picker unverified warning'],
    ['Your earlier folder', 'Used full access before? With limited access, give Linden the folder it made in your Drive before (its Linden or LibLande folder), and your settings, reading list and preferences come back.', 'Settings \u203a Library \u203a Google account \u203a Drive folder', 'path:M3.5 6.5h6l2 2h9v10h-17zM9 14l2 2 4-4', 'limited access adopt reading list settings missing second folder'],
    ['Add papers', 'With limited access: PDFs (and author folders) added since, by another app, are counted, and Linden offers to add them; choose them in Google\u2019s picker and they\u2019re linked.', 'Settings \u203a Library \u203a Add papers; the message when the library opens', 'path:M5.5 3.5h9l4 4v13h-13zM14.5 3.5v4h4M12 10.5v6M9 13.5h6', 'limited access link pdfs new folder grant'],
    ['From Zotero, another app, or nothing', 'Bring in a Zotero export with its files, or another app\u2019s .bib and a folder of PDFs, matched up for you, as a new library in your Google Drive or Dropbox. Or start with an empty one.', 'At setup; later, Settings \u203a Library \u203a Add an existing library', 'path:M5 5.5h14L5 18.5h14', 'zotero mendeley endnote import export match pdfs folder new empty start'],
    ['Zotero, kept matching', 'Keep a Zotero library matching your .bib: works you add or edit reach Zotero on their own, from any device. Nothing in Zotero is deleted.', 'Settings \u203a Extensions \u203a Zotero', 'path:M20 11a8 8 0 0 0-14.3-4.5L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.5L20 15.5M20 20v-4.5h-4.5', 'zotero sync copy mirror'],
    ['Sign out', 'Sign out of one device: its sign-in, settings, saved library and offline papers are forgotten there. Nothing in your library changes, and other devices stay signed in.', 'Settings \u203a Library', 'path:M14 4.5h4.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h10', 'log out logout account switch account'],
    ['Install it', 'Add Linden to your Dock or Home Screen, to open it like an app.', 'Safari\u2019s Share menu: Add to Dock, or Add to Home Screen', 'path:M4.5 4.5h15v15h-15zM12 8v8M8 12h8', 'app web app home screen'],
    ['iPad and iPhone', 'Made for touch and the Apple Pencil: write with the Pencil, scroll with a finger.', '', 'path:M6.5 3h11a1.5 1.5 0 0 1 1.5 1.5v15a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3zM11 18h2', 'pencil touch mobile'],
    ['Works offline', 'The library and the papers you\u2019ve read stay on the device, and marks made offline are saved when you\u2019re back. Settings \u203a This device chooses what\u2019s kept.', 'The cloud in the toolbar: tap it for what\u2019s waiting (a red dot: something couldn\u2019t be made: Try again, Copy or Discard)', '#netBadge', 'offline sync waiting queue reading list group download kept cloud tick reload'],
    ['Saved as you go', 'Marks are saved into the PDF itself, so other apps show them: two minutes after your last change, and when you leave the paper. Changed elsewhere meanwhile? Combine merges your marks in.', '', 'path:M7.5 18.5h9.8a3.7 3.7 0 0 0 .6-7.35A5.6 5.6 0 0 0 7.2 9.6a4.45 4.45 0 0 0 .3 8.9zM9.4 13.6l1.9 1.9 3.4-3.6', 'save autosave conflict'],
    ['Backups', 'A copy of the .bib before each change (the last 10, then daily for two weeks, weekly for three months); a PDF\u2019s copy before its first save each day, kept 60 days.', 'Settings \u203a Library; the copies in Drive, in Backups (in the app\u2019s folder)', 'path:M4.5 7.5h15v12h-15zM3.5 4.5h17v3h-17zM10 11h4', 'restore history'],
    ['Check for changes', 'Pick up changes made to the .bib in another app or on another device. Linden also looks when it opens.', 'The circling arrow in the toolbar; on an iPad or iPhone, pull down on the list', '#refreshBtn', 'reload refresh sync'],
    ['Your settings everywhere', 'Preferences, groups\u2019 order, your place in each paper and your reading progress follow you from device to device; choose which.', 'Settings \u203a This device', '#settingsBtn', 'sync devices'],
  ] },
  { area: 'Finding and organising', items: [
    ['Search', 'Find publications by any words in them; choose which fields to search; save a search as a group.', '\u2318F or /, or the magnifier', '#searchBtn', 'find filter smart group saved search'],
    ['Sort and columns', 'Sort by any column, either way; choose the columns; drag the line between the list and the details to make room. The reading list keeps its own sort and columns.', 'The sort menu at the foot of the list; the column headings', 'path:M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3', 'order columns'],
    ['Groups in the sidebar', 'Library, Recently viewed, Inbox (works you\u2019re considering, not in your library yet), Possible duplicates, Forthcoming; your saved searches, static groups, keywords and publication types. Drag to reorder; fold a section by its heading.', 'The sidebar (the button at the top left)', '#sideToggle', 'lists collections smart groups inbox fold arrange'],
    ['Groups as tabs', 'The first tab is your library, by its name; its arrow (or resting the pointer on it) switches it to the Reading list, the Inbox or Recently viewed. Each group you open stays as a tab after it; close one with its \u00d7. The open one is green. On an iPhone, one button lists them.', 'The tabs in the toolbar', '#tabs', 'tabs lists bibliography home recently viewed history'],
    ['Reader and Library', 'The switch at the top left says which side of Linden you\u2019re on: the reader, with your open papers (its count lists them), or the library, back at the list you were on. As you switch, that side\u2019s tabs (its papers, or your lists) slide in beside it.', 'Reader | Library, at the top left', '#readerPair', 'switch mode reader library'],
    ['Static groups', 'Make a group with +, and drag publications onto it (on an iPad, hold one and drag). Its \u22ef renames or deletes it; the publications stay.', 'Static groups in the sidebar', 'ICON:folder', 'collection folder group'],
    ['Several libraries', 'Add an existing library (a BibTeX .bib or a Zotero export) or make a new one, switch between them, and drag publications onto another to copy them with their PDFs.', 'Libraries in the sidebar; + beside it; Settings \u203a Library', 'ICON:lib', 'library switch copy add'],
    ['Select several', 'Give several publications keywords and groups at once, add them to your reading list, join versions, share them, or copy their citations; their PDFs show beside them.', 'Select in the toolbar, or \u2318-click and \u21e7-click', '#selectBtn', 'multiple batch bulk'],
    ['Share', 'The selected publications as a .bib and an .rtf of citations, with their PDFs as they are, clean, or none: to Google Drive or Dropbox, this device, or another app (Mail, AirDrop).', 'Select several, then Share', 'path:M12 3v12M8 11l4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2', 'export bibtex rtf zip share airdrop mail'],
    ['Reading list', 'Papers to read: up next, later, or done; one list for each library. Each shows how far you\u2019ve read (in the details, tap the figure to start counting again). Done and taking one off can be undone.', 'The first tab\u2019s arrow; the bookmark in the details or the reader', '#vRL', 'queue to read progress'],
    ['Inbox', 'Works you\u2019re considering, kept apart from your library, each with where you found it. Read one to decide: Add to library files it with its PDF; Remove lets it go.', 'The arrow on the first tab, or the reader\u2019s new tab', '#tabs .tab.pinned', 'inbox later consider candidates maybe find pdf remove add to library'],
    ['Trash', 'What you delete goes to the Trash for 45 days, its PDFs with it; Restore puts it back as it was.', 'More \u203a Move to Trash\u2026; the Trash at the foot of the sidebar\u2019s Library', '[data-g="trash"]', 'delete remove restore undo bin publication pdf inbox item 45 days'],
    ['Reviews', 'Drafts you comment on, kept apart from your library: peer reviews, manuscripts you handle as editor, feedback and supervision. Each has a due date, your notes and a report to send.', 'Settings \u203a Library \u203a Reviews, then Reviews on the switch', 'path:M6 3h8.5L19 7.5V21H6zM14.5 3v4.5H19M9 14l2.2 2.2L16 11.5', 'reviews referee peer review editor manuscript draft supervision feedback decision due groups report cite references pdf anonymous reviewer annotated marks search google drive undo referees referee reports decision letter editor archive copy for the editor recommendation feedback supervision colleague student'],
    ['A draft into your library', 'A student\u2019s or colleague\u2019s draft added as an unpublished work, to cite, with its PDF, your marks and your notes. A later version updates it.', 'Reviews: the draft\u2019s More \u203a Add to library\u2026', 'ICON:lib', 'draft unpublished manuscript cite library reviews add supervision feedback'],
    ['Rounds and versions', 'Drafts of one manuscript joined as rounds or versions: drag one onto another, or use More \u25be in its details. Reading a later round, your last report is there to check off.', 'Drag a draft onto another, or its details\u2019 More \u25be; in the reader, the tab\u2019s Round \u25be', 'ICON:versions', 'rounds round versions version revision resubmission revised draft join line drag earlier addressed new round join take out tab menu'],
    ['Search notes and highlights', 'Search, in Notes & highlights: your notes and every PDF\u2019s highlights, each publication found showing where. The highlights are read once, on a Mac, and kept with your library for your other devices.', 'The search box\u2019s menu \u203a Notes & highlights', 'ICON:search', 'annotations notes highlights search'],
    ['Possible duplicates', 'Publications that look like the same one, to join as versions of one or mark as different.', 'Possible duplicates in the sidebar', 'ICON:dups', 'duplicate merge versions'],
  ] },
  { area: 'Adding and editing', items: [
    ['Add a publication', 'Search by title and author, or give a DOI, ISBN or arXiv ID, or paste BibTeX; or take a photo of a paper\u2019s first page or a book\u2019s cover, its DOI or ISBN looked up.', '+ in the toolbar; on an iPad or iPhone, hold + to paste or take a photo', '#addBtn', 'import new doi isbn arxiv photo camera bibtex'],
    ['Adding from the web', 'One click on a paper\u2019s page opens Add, filled in, with Find PDF ready: a Safari button (Safari 27 or later), or a bookmark for other browsers.', 'Settings \u203a Extensions', 'ICON:link', 'browser extension bookmarklet import'],
    ['Find a PDF', 'Its free copy (via OpenAlex and Unpaywall), or the article through your library\u2019s proxy, in a new tab; save it, then drop it on the publication. Paywalled articles need a proxy.', 'Find PDF in the details; proxies in Settings \u203a Library', 'path:M7 3.5h7l4 4V13M14 3.5v4h4M7 3.5a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h4M16.5 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18.7 19.2l2 2', 'download open access proxy ezproxy'],
    ['Add PDFs', 'A folder of PDFs, or several at once: each is attached to its publication, or looked up and added as a new one, in your library or the Inbox. You check them first.', 'The arrow beside +, or drop several on the list', '#addMore', 'import folder bulk many drop match batch pdfs'],
    ['Attach a PDF', 'Drop a PDF on a publication, or use Attach. A book\u2019s PDF is read for its ISBN. Several PDFs form a carousel beside the details.', 'The details pane', 'ICON:clip', 'file attachment link'],
    ['Edit the details', 'Every field, from authors to rating; or click the title or a piece of the citation line to change it in place. In the reader, Edit opens beside the paper.', 'Edit, in the details or the reader\u2019s Citation tab', 'ICON:pencil', 'fields cite key rating'],
    ['Find an abstract', 'For a publication without one: read from its PDF, or looked up online. You check and correct it before it\u2019s saved.', '+ Find abstract in the details; Find, beside Abstract in Add and Edit', 'ICON:search', 'summary missing abstract pdf openalex'],
    ['Suggested keywords', 'Keywords from the publications most like it, and new ones from OpenAlex; tap one to add it.', 'Under the keywords, in Add, Edit and the details', 'ICON:tag', 'tags'],
    ['Original year', 'For a reprint or translation, the year it first came out (origdate), beside the year: APA then cites (Freud, 1900/1953).', 'Beside Year in Add and Edit (books and chapters)', 'ICON:clock', 'reprint translation origdate'],
    ['Books and their chapters', 'A book\u2019s chapters show under it (\u25b8). Add chapter fills in the book\u2019s details; Attach gives a chapter its PDF; Read in book opens the book\u2019s at it. Drag one onto its book to link it.', 'Add chapter in a book\u2019s details; the \u25b8 beside a book', 'ICON:lib', 'crossref incollection chapter book attach pdf pages read in book'],
    ['Link chapters to books', 'Links chapters already here to their books, adding a book where several chapters share one. You check the matches first; Undo reverses it.', 'Tools \u203a Link chapters', 'ICON:addChapter', 'crossref'],
  ] },
  { area: 'Reading', items: [
    ['Papers in tabs', 'Several papers open at once; going back to the library keeps them open. Reader, in the library\u2019s toolbar, goes back to them; its count lists them, with a picture of each first page, as the count beside Reader does in the reader.', 'Reader, in the library\u2019s toolbar; the tabs along the top of the reader', 'path:M3.5 9h17v10.5h-17zM3.5 9V6a1 1 0 0 1 1-1H10l1.5 4M11.5 9V6a1 1 0 0 1 1-1H18l1.5 4', 'tabs open'],
    ['A start page', 'With no paper open, the reader lists the papers you closed lately, those read lately on your other devices (where you got to there), and your reading list. + opens a new tab to it.', 'Reader, with no paper open; + beside the paper tabs', '#vNewTab', 'new tab empty start safari recently closed reopen history'],
    ['Search in the paper', 'Find words in the paper, in your highlights and the PDF\u2019s notes, or in your notes, in a panel at the right; each result shows the words around it.', '\u2318F, or the magnifier at the right end of the bar', '#vFindBtn', 'find text search notes highlights annotations marks matches'],
    ['Zoom and fit', 'Pinch, double-tap, or + and \u2212. Page and zoom also fits the whole page or its width, and goes to a page by its number.', 'Page and zoom, in the reader\u2019s toolbar', 'path:M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.2-4.2M11 8.5v5M8.5 11h5', 'size width fit percentage page number go to jump'],
    ['Page tone', 'Light, sepia, dark or dark sepia pages, and a Warmth slider; the PDF isn\u2019t changed. A tap on the moon switches between your last two.', 'The moon in the reader\u2019s toolbar: rest the pointer on it (on an iPad or iPhone, hold it)', '#vDarkBtn', 'dark mode night sepia warmth'],
    ['Split screen', 'A second view of the paper below, to scroll on its own (to the references, say).', 'The split button in the reader\u2019s toolbar', '#vSplitBtn', 'two views'],
    ['Links inside the paper', 'Go to a reference or figure, or look at it in a panel without losing your place; Back to page n brings you back.', 'Click or tap a link', '#vBackGo', 'references figures'],
    ['Add a work it cites', 'Select a reference in the paper: Add to library looks it up and opens Add, filled in; one already in your library opens. Cited here lists every work the paper cites (for papers OpenAlex knows), yours marked, the others each with +.', 'Select a reference; or the reader\u2019s sidebar \u203a Related', 'path:M4.5 15a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14.4 6a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M17.1 15.5a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M2.8 5.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0M11 11.9l4.3-4.1M12.5 15.2h4.6M7.3 11.2L5.2 7.1', 'references bibliography cited add crossref openalex'],
    ['A citation\u2019s card', 'Rest the pointer on a citation in a paper, or tap it: a card shows the work, in your library or found online, to read, add or copy.', 'Hover over a citation in the reader; Settings \u203a Appearance \u203a Citation and note cards', 'path:M4 5h16v11H9l-5 4zM8 9h8M8 12.5h5', 'citation hover card reference abstract popup preview footnote endnote note number reference list split screen'],
    ['Related works', 'Works in your library like the paper or the page you\u2019re on, those it cites or that cite it, and similar work not in your library, to add with +.', 'The reader\u2019s sidebar \u203a Related', 'path:M4.5 15a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14.4 6a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M17.1 15.5a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M2.8 5.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0M11 11.9l4.3-4.1M12.5 15.2h4.6M7.3 11.2L5.2 7.1', 'similar recommendations related openalex passage highlight cited here cites cited by'],
    ['Where you left off', 'Each paper opens where you last were, on any device. One still open here keeps its own place, and a button offers to go to the other device\u2019s.', 'The button at the foot of the reader', 'ICON:history', 'position resume sync'],
    ['Share a copy', 'The PDF as it is or clean (without your marks), to any app with its citation as the message, downloaded, or opened in Google Drive or Dropbox. A Feedback or Supervision draft goes with your report.', 'The share button in the reader (\u2325M, or \u2325S to download; add \u21e7 for clean); Share in the details', '#vShare summary', 'email mail send download clean'],
    ['Print or export', 'Download, share or print a paper or a draft, clean or with your marks: all of it, some pages or a chapter, with comments written out in the margin.', 'Print or export\u2026 in the reader\u2019s Share menu or the details\u2019 (\u2318P; \u2325\u21e7P for the page you\u2019re on)', '#vShare summary', 'print export pages range excerpt chapter extract part comments margin notes report pdf'],
  ] },
  { area: 'Marking up', items: [
    ['Highlight', 'Drag over the words, or select a passage and choose a colour. Drag from a highlight to lengthen it. Hold the highlighter for its colours and freehand.', 'The highlighter (H) in the markup toolbar; the colours beside a passage you select', '#vpMarkup', 'annotate mark color freehand colours lengthen'],
    ['Colour names', 'Give each highlighter colour a meaning (Claim, Objection): shown on its highlights, as a filter in Annotations and in what you copy. One set, on every device.', 'Settings \u203a Appearance, or Name colours in the highlighter\u2019s colours', '#vpMarkup', 'meaning label tag category colours highlight claim objection'],
    ['Proof corrections', 'Mark corrections on proofs or drafts: drag over words to replace or delete them, or tap between words to insert. Red and numbered; listed in Annotations.', 'The Proof button (R)', '[data-tool="proof"]', 'proofread copy-edit copyedit typo caret insert replace delete corrections editor typesetter'],
    ['Underline and strike through', 'Real underlines and strike-throughs, as other apps show them. With a passage selected, the underline button underlines it (strike-through, if that\u2019s the kind it\u2019s on), and you go on reading.', 'The underline button (U); hold it for its colours and strike-through', '#vpLines', 'annotate'],
    ['Pen and text boxes', 'Draw or write by hand on the page, each word a drawing to move, turn, recolour or erase; hold still at the end of a stroke to straighten it. Or type in a text box.', 'Pen (P) and Text box (T) in the markup toolbar; hold one for its colours and sizes', '#vPalette [data-tool="pen"]', 'draw ink text box sticky note comment pin handwriting straighten shape line oval arrow star pencil pressure'],
    ['Comments beside the page', 'All of a paper\u2019s comments open in its margin, each level with its words; click one to read it whole, change it or cite in it. On a phone, arrows go from one comment to the next.', 'Comments, in the reader\u2019s toolbar', '#vCmBtn', 'review margin sidebar google docs word all open next previous'],
    ['Comments', 'A comment on any highlight, shown when you click or tap it; or pinned to a spot on the page. With a passage selected, Comment (N) puts one on those words, highlighted. Add to notes, in a comment, puts it in your notes: under a quotation of its highlight, or with its page.', 'Click or tap a highlight; Comment (N) in the markup toolbar', '#vPalette [data-tool="comment"]', 'annotation'],
    ['Eraser', 'Rub out marks, or just part of a highlight.', 'The eraser (E) in the markup toolbar', '#vPalette [data-tool="eraser"]', 'delete remove'],
    ['Undo and redo', 'Step back and forward through your changes.', 'Undo, in the markup toolbar: hold it for Redo', '#vpUndo'],
    ['Copy a region', 'Tap a figure or table, or drag a box, to add a picture of it to your notes, with its page, or to copy or share the picture or copy its text.', 'Select marks (V) in the markup toolbar', '#vPalette [data-tool="select"]', 'screenshot snapshot figure table marquee box crop caption'],
    ['A toolbar that moves', 'Drag the markup toolbar to the left, right or bottom of the page, or up into the top bar. Click or tap its handle to tuck it away.', 'The dots at its end', '#vpGrip', 'palette grip handle move dock hide'],
    ['Annotations', 'Every highlight and comment in a paper, by colour: go to one, copy them with the citation (Summary), or add them to your notes.', 'Annotations, in the reader\u2019s sidebar', '#vSide [data-vtab="marks"]', 'highlights marks export comments summary for ai claude to notes to report'],
  ] },
  { area: 'Notes', items: [
    ['Notes', 'Your notes on a publication, formatted as you type and kept in the .bib as Markdown. Beside the paper as you read, Add to notes quotes a passage with its page.', 'Details \u203a Notes; the reader\u2019s Notes tab (\u2325N)', '#vNotesBtn', 'annote markdown writing lists numbered insert highlights comments pop out'],
    ['Cite as you write', 'In your notes and a report, Cite (\u2303\u2318C, or type (() finds a work in your library or online and puts its citation where you\u2019re typing. Rest on a citation for its card.', 'Cite in the notes\u2019 and the report\u2019s toolbars, or \u2303\u2318C', 'path:M4 6h16M4 12h10M4 18h6', 'citation insert reference link selection find online chip replace topic references'],
  ] },
  { area: 'Pages and outlines', items: [
    ['Outline', 'The paper\u2019s table of contents, to jump to a chapter. Edit it, or make one from the printed Contents or the headings; saved into the PDF.', 'Outline, in the reader\u2019s sidebar', '#vSide [data-vtab="outline"]', 'table of contents toc chapters'],
    ['Bookmarks', 'Mark pages to come back to.', 'Click or tap a page\u2019s top right corner twice, or B; Bookmarks in the reader\u2019s sidebar', '#vSide [data-vtab="bookmarks"]'],
    ['Make a scan searchable', 'Reads a scanned PDF on your device (OCR) and adds its words as hidden text, to search, select and highlight.', 'The notice on a scan, or Search in it', '#vOcr', 'ocr text recognition'],
    ['Rotate pages', 'Turn one page, or all of them; saved into the PDF.', 'Pages, in the reader\u2019s sidebar', 'path:M19.5 9.5A8 8 0 1 0 18 16.5M20 4.5v5h-5'],
    ['Add pages', 'Put another PDF\u2019s pages, or a blank page, into the paper you\u2019re reading: all or some, at the start, the end or after a page. Or drop a PDF among the thumbnails.', 'The + in Pages, in the reader\u2019s sidebar', 'path:M12 5v14M5 12h14', 'merge combine join insert append supplement appendix'],
    ['Split two-page scans', 'A scan of an open book, two pages to each, cut into single pages; one or all at once.', 'Pages, in the reader\u2019s sidebar', '#vCut'],
  ] },
  { area: 'Citing and writing', items: [
    ['Copy a citation', 'APA, APA in text, BibTeX or the cite key, for one publication or several.', 'Copy, in the details; \u2325A for APA, \u21e7\u2325A in text', 'ICON:quote', 'reference bibtex cite key'],
    ['Quote a passage', 'Select a passage and copy it as a quotation with its printed page and citation; a long one as a block quotation. Comment, beside it, highlights the passage and opens a comment on it.', 'Quote, beside the text you select; or \u2325C', 'ICON:quote', 'quotation'],
    ['Citation styles', 'Any of Zotero\u2019s 10,000 styles for Copy, Quote, the QR code, Share and Cite Check; APA by default. Kept for offline use, and with your account. The Copy menu\u2019s Style row changes it for one copy.', 'Settings \u203a Citing', 'ICON:quote', 'csl chicago mla harvard style'],
    ['Your own citation style', 'Start from APA, Chicago, MLA, Harvard or IEEE and change it: drag the parts of a reference about, and set how each looks and the punctuation around it.', 'Settings \u203a Citing \u203a Make your own style', 'ICON:quote', 'custom csl make edit format reference bibliography chips'],
    ['Linden in Word', 'A panel in Word for Mac: search your library, insert citations, find and add works online, and keep a References list in APA, Chicago, MLA or Harvard.', 'Install once: Settings \u203a Extensions \u203a Word', '#settingsBtn', 'microsoft word add-in plugin cite while you write zotero online add book quote notes highlights typed citations'],
    ['Cite Check', 'Checks a manuscript (a Google Doc or a file) against your library: citations without references, references never cited, details that differ. Fixes the References in a Google Doc.', 'Tools \u203a Cite Check', 'ICON:citecheck', 'manuscript references bibliography check'],
    ['QR code of references', 'A QR code that shows the reference (or up to about 15) on a phone, to copy or open by DOI. Save it for a slide or handout.', 'Copy \u203a QR code\u2026', 'path:M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2', 'slides talk'],
    ['Copy for AI', 'A prompt for Claude: outline this paper, weighing your highlights and notes, with its text and citation. Copied, not sent.', 'The reader\u2019s Annotations tab \u203a For AI; Copy \u203a For AI in the details', 'ICON:ai', 'claude summary ai'],
  ] },
  { area: 'Keeping up', items: [
    ['New papers', 'New work citing yours, by authors you follow, like papers you choose, and in your journals; checked daily, the best first. + adds one, the bookmark adds it to your reading list, \u00d7 dismisses it (with Undo); tap a title for its abstract. Follow some authors or journals first.', 'Tools \u203a New papers', 'ICON:bell', 'alerts follow recommendations'],
    ['Forthcoming', 'Papers listed as forthcoming, checked for whether they\u2019ve been published since.', 'Forthcoming in the sidebar', 'ICON:forth', 'in press'],
    ['Corrected & retracted', 'Works in your library that were retracted, withdrawn or corrected, from Retraction Watch\u2019s data in Crossref. Marked in the list, with the notice in their details.', 'Tools \u203a Corrected & retracted', 'ICON:rw', 'retracted retraction watch withdrawn expression of concern correction erratum'],
    ['Tidy keywords', 'Merge spellings of the same keyword, deal with one-offs, and add likely missing ones. Nothing changes until you apply.', 'Tools \u203a Tidy keywords', 'ICON:tag', 'tags clean up merge'],
  ] },
  { area: 'Appearance', items: [
    ['Light or dark', 'Light, dark, or as the device is.', 'Settings \u203a Appearance', 'path:M12 3.5a8.5 8.5 0 1 0 0 17zM12 3.5a8.5 8.5 0 0 1 0 17', 'dark mode theme'],
    ['Themes and glass', 'Four themes (Linden, Apple, Graphite, Sepia), each solid or glass: translucent bars, sidebar, menus and panels. Kept with your account.', 'Settings \u203a Appearance', 'ICON:copy', 'theme colours translucent'],
    ['Book covers', 'Covers for your books, from Open Library.', 'Settings \u203a Appearance', 'path:M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6zM6 3.5v17M9.5 8h6M9.5 11h4'],
    ['Keyboard shortcuts', 'Shortcuts for most things, and you can change them.', 'Keyboard shortcuts at the foot of the sidebar, or ?', 'path:M3.5 7h17v10h-17zM7 10.5h.01M10 10.5h.01M13 10.5h.01M16 10.5h.01M8 14h8', 'keys hotkeys'],
  ] },
];
// A feature's icon: the one on its button in Linden (copied from the
// page: "#id" or another selector), one of the app's own (ICON:name), or
// drawn here (path:...), so each looks as it does in the app.
function featIcon(spec) {
  if (!spec) return '';
  if (spec.startsWith('ICON:')) return ICON[spec.slice(5)] || '';
  if (spec.startsWith('path:')) return `<svg class="i" viewBox="0 0 24 24"><path d="${spec.slice(5)}"/></svg>`;
  const el = document.querySelector(spec), svg = el && (el.matches('svg') ? el : el.querySelector('svg'));
  if (!svg) return '';
  const c = svg.cloneNode(true);
  c.removeAttribute('id');
  c.setAttribute('class', 'i');
  return c.outerHTML;
}
/* ------------------------------------------------------------- what's new */
// The main changes, listed once on each device, the first time Linden opens
// after an update that has them (and from Settings, beside Version).
// Rewritten for each promotion to the public site, never for a beta alone:
// a new id, and seven items at most, a sentence or two each.
const NEWS = { id: '2026-12-29', items: [
  ['Figures and tables', 'With the select tool, tap one to box it, then add it to your notes, with its page, or copy or share it.', 'path:M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 15l3-4 2 2.5 1.5-1.5L17 15z'],
  ['Add pages to a PDF', 'Put in another PDF\u2019s pages, or a blank one, with the + in the sidebar\u2019s Pages, or by dropping a PDF there.', 'path:M7 3.5h7l4 4V20H7zM14 3.5v4h4M12.5 11v6M9.5 14h6'],
  ['Your open papers', 'Press the number on Reader to see them all, which are kept on this device, and to find one.', 'path:M8 4h11v13H8zM5 7v13h11M11 8h5M11 11h5'],
  ['Comments in two columns', 'On a page in two columns, each comment\u2019s bubble is beside its own column, clear of the scroll bar and the toolbar.', 'path:M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z'],
  ['Word on the web', 'The add-in for Word now works in a browser too, with your citations and a list of references.', 'path:M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17'],
] };
function openNews() {
  store.set('newsSeen', NEWS.id);
  sheet = { mode: 'help', news: true };
  showSheet('<div class="sheet-head"><h2>What\u2019s new in Linden</h2><button type="submit" class="btn primary">Done</button></div><ul class="news-list">' +
    NEWS.items.map(([name, what, icon]) => `<li><span class="feat-ic" aria-hidden="true">${featIcon(icon)}</span><div><b>${esc(name)}</b><span>${esc(what)}</span></div></li>`).join('') +
    '</ul><p class="news-foot"><span>You can find this list again in Settings.</span><button type="button" class="linkish" data-news-all>All features</button></p>', 'Done');
  $('#sheet').classList.add('head-mode', 'news-mode');
  $('#sheetBody .sheet-head .btn').focus({ preventScroll: true });
}
// (used: Linden was here before, on this device. If not, there's no "new" to
// tell, and the tour's offered instead.)
function newsSoon(used) {
  if (window.LIBLANDE_TRY || store.get('newsSeen', '') === NEWS.id) return;
  if (!used) { store.set('newsSeen', NEWS.id); return; }
  // (Once nothing else is in the way, and never while something's typed.)
  const clear = () => {
    const a = document.activeElement;
    return !document.hidden && $('#loading').hidden && !sheet && $('#setup').hidden && !window.LIBLANDE_UPDATE && !window.LIBLANDE_UPDATING &&
      !document.querySelector('dialog[open], .access-wrap, .tour:not([hidden])') && !(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)));
  };
  const when = setInterval(() => {
    if (store.get('newsSeen', '') === NEWS.id) { clearInterval(when); return; }
    if (clear()) { clearInterval(when); openNews(); }
  }, 700);
}
// (Escape closes it alone, not Settings or a paper under it.)
window.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && sheet && sheet.news) { ev.preventDefault(); ev.stopImmediatePropagation(); closeSheet(); }
}, true);
$('#sheetBody').addEventListener('click', ev => {
  if (sheet && sheet.news && ev.target.closest('[data-news-all]')) { closeSheet(); $('#setup').hidden = true; openFeatures(); }
});
$('#newsBtn').addEventListener('click', openNews);
function openFeatures() {
  sheet = { mode: 'help', features: true };
  const n = FEATURES.reduce((k, a) => k + a.items.length, 0);
  showSheet(`<h2>What Linden does</h2>` +
    `<div class="feat-top"><input type="search" class="feat-find" id="featFind" placeholder="Find a feature (${n})" aria-label="Find a feature" autocomplete="off"><button type="button" class="btn primary" data-tour-start>Take the tour</button></div>` +
    FEATURES.map(a => `<section class="feat-area"><h3>${esc(a.area)}</h3><ul>` + a.items.map(([name, what, where, icon, words]) =>
      `<li data-words="${esc(words || '')}"><span class="feat-ic" aria-hidden="true">${featIcon(icon)}</span><div><b>${esc(name)}</b> <span class="feat-what">${esc(what)}</span>${where ? `<span class="feat-where">${esc(where)}</span>` : ''}</div></li>`).join('') + `</ul></section>`).join('') +
    `<p class="feat-none" hidden>No feature matches.</p>`, 'Done');
  $('#sheetCancel').hidden = true;
}
$('#sheetBody').addEventListener('input', ev => {
  if (!sheet || !sheet.features || ev.target.id !== 'featFind') return;
  const words = ev.target.value.toLowerCase().split(/\s+/).filter(Boolean);
  let any = false;
  $('#sheetBody').querySelectorAll('.feat-area').forEach(sec => {
    let shown = 0;
    sec.querySelectorAll('li').forEach(li => { const hay = (li.textContent + ' ' + (li.dataset.words || '')).toLowerCase(), ok = words.every(w => hay.includes(w)); li.hidden = !ok; if (ok) shown++; });
    sec.hidden = !shown;
    if (shown) any = true;
  });
  $('#sheetBody .feat-none').hidden = any;
});
$('#sheetBody').addEventListener('click', ev => {
  if (!sheet || !sheet.features || !ev.target.closest('[data-tour-start]')) return;
  closeSheet();
  startTour();
});
$('#featuresBtn').addEventListener('click', () => { if (phoneMQ.matches) closeSidebarIfOverlay(); openFeatures(); });
$('#tourBtn').addEventListener('click', () => { if (phoneMQ.matches) closeSidebarIfOverlay(); startTour(); });
// (On a phone the sidebar is a screen of its own, and on an iPad a drawer
// over the list: put away, to show the rest.)
function closeSidebarIfOverlay() {
  if (phoneMQ.matches) { if (app.dataset.view === 'groups') go('list'); }
  else if (tabletMQ.matches) closeDrawer();
}

/* ------------------------------------------------------------------ tour */
// The tour: a spotlight on one part of Linden at a time, with what it's
// for, going through the library and then a paper (the one you have open,
// or else the first with a PDF, opened for it and closed again after).
// Back and Next (or the arrow keys), Play to go on by itself, Esc to stop.
// Nothing is changed: it only opens the sidebar, the details and a paper.
const TOUR = { on: false, i: 0, steps: [], passed: new Set(), playing: false, timer: 0, opened: null, wasReader: false, wasSide: null, el: null, follow: 0 };
const showLibSide = () => {
  if (phoneMQ.matches) go('groups');
  else if (tabletMQ.matches) app.classList.add('side-open');
  else if (app.classList.contains('side-collapsed')) $('#sideToggle').click();
};
const toLibrary = async () => { if (!$('#viewer').hidden) { $('#vClose').click(); await tourWait(400); } };
const tourWait = ms => new Promise(r => setTimeout(r, ms));
// To a paper: the one open, or the first in the list with a PDF.
async function toReader() {
  if (!$('#viewer').hidden && V.doc) return true;
  if (PTABS.list.length) { showViewer(); }
  else {
    const read = $('#rows [aria-label="Read the PDF"], #rows [title="Read the PDF"]');
    if (!read) return false;
    read.click();
    TOUR.opened = true;
  }
  for (let k = 0; k < 60 && !(V.doc && !$('#viewer').hidden && $('#vPages .page')); k++) await tourWait(200);
  await tourWait(500);
  return !!V.doc;
}
const readerSide = async (tab) => { if (!sideOpen()) toggleSide(true); showSideTab(tab); await tourWait(500); };
const TOUR_STEPS = [
  { title: 'Welcome to Linden', text: 'A quick look round: your library, then reading and marking up a paper. Next and Back (or the arrow keys), or Play to go on by itself.' },
  { lib: true, sel: '#list', title: 'The publications', text: 'Sort by any column, choose the columns, and type letters to jump. Return or a double-click opens the PDF.', before: async () => { closeSidebarIfOverlay(); await tourWait(300); } },
  { lib: true, sel: '#searchBtn', title: 'Search', text: 'Find publications by any words in them (\u2318F or /), choose the fields (Notes & highlights searches your notes and the PDFs\u2019 highlights), and save a search as a group.' },
  { lib: true, sel: '#addBtn', title: 'Add a publication', text: 'A title, DOI, ISBN or arXiv ID, BibTeX, or a photo of the paper. Drop a PDF on a publication to attach it; Find PDF looks for a free copy.' },
  { lib: true, sel: '#detail', title: 'The details', text: 'Read the PDF, copy a citation, add it to your reading list, rate it, or Edit it. Click or tap a keyword to see everything with it; suggested ones are a tap away.', before: async () => {
    if (phoneMQ.matches) return 'skip';
    if (!state.selKey) { const r = $('#rows .row'); if (r) r.click(); await tourWait(400); }
  } },
  { lib: true, sel: '#groups', title: 'Your groups', text: 'Your library and its groups: saved searches, static groups, keywords and types. Libraries switches libraries; Tools has Cite Check, New papers and Tidy keywords. What you delete waits in the Trash.', before: async () => { showLibSide(); await tourWait(300); } },
  { lib: true, sel: '#settingsBtn', title: 'Settings', text: 'Library, Appearance, Citing, This device and Extensions; each change takes effect at once. Linden in Word installs from Extensions. Help, this tour and Features are at the foot of the sidebar.', before: async () => { showLibSide(); await tourWait(200); }, after: () => closeSidebarIfOverlay() },
  { lib: true, sel: '#tabs', title: 'Your lists as tabs', text: 'The first tab is your library; its arrow switches to the Reading list or the Inbox. Groups you open stay as tabs after it. Reader | Library, at the left, goes between the reader and the library.', before: async () => { closeSidebarIfOverlay(); await tourWait(350); } },
  { lib: true, sel: '#reviewsBtn', title: 'Reviews', text: 'Drafts you\u2019re asked to comment on, apart from your library: peer reviews, editorial, feedback and supervision, each with its due date. Read one in the reader, with your notes and the report you\u2019ll send.' },
  { lib: true, sel: '#selectBtn', title: 'Select several', text: 'Give several publications keywords and groups at once, add them to your reading list, or share them with their PDFs.' },
  { lib: true, sel: '#refreshBtn', title: 'Saving and syncing', text: 'Changes go into your .bib. Check for changes picks up those made in other apps and on your other devices; a cloud shows what\u2019s waiting while you\u2019re offline. A new version of Linden is offered with Reload, once your marks are saved.' },
  { sel: '#vTop', title: 'Reading a paper', text: 'Papers open in tabs; + opens a new one, at a start page of papers closed lately, read on your other devices, or on your reading list. Library goes back and keeps them open; Reader, in the library, returns to them. The count beside Reader lists them.', before: async () => (await toReader()) ? null : 'skip-reader' },
  { sel: '#vPalette', title: 'Marking up', text: 'Highlight (H), underline (U), draw or write by hand (P), text box (T), comment (N), eraser (E). Proof (R) marks corrections: words to replace, delete or insert. With a passage selected, the highlighter marks it at once. All saved into the PDF.' },
  { sel: '#vSide', title: 'Annotations', text: 'Every highlight and note in the paper, by colour: go to one. Summary copies them with the citation, For AI as a prompt for Claude, To notes adds them to your notes.', before: () => readerSide('marks') },
  { sel: '#vSide', title: 'Your notes', text: 'Your notes on the paper, beside it (\u2325N), the same as in its details. Add to notes puts a passage or a comment here with its page; Cite (\u2303\u2318C) cites a work where you\u2019re typing.', before: () => readerSide('notes') },
  { sel: '#vSide', title: 'Quote and cite', text: 'Select a passage: Quote (\u2325C) copies it with its page and citation; a colour highlights it; Add to notes quotes it in your notes; Comment opens a comment on it. The Citation tab copies the paper\u2019s citation.', before: () => readerSide('info') },
  { sel: '#vSide', title: 'Cited here and related', text: 'Every work the paper cites, yours marked, the others to add with +; and works like it, in your library and not. Rest the pointer on a citation for its card.', before: () => readerSide('related') },
  { sel: '#vTools, .v-tools', title: 'Reading view', text: 'Search (\u2318F): the paper\u2019s text, highlights and your notes, in a panel on the right, with \u2039 \u203a to step through them. Page tone, split screen, and Page and zoom: go to a page, or fit it.' },
  { sel: '#vSide', title: 'Outline, pages and bookmarks', text: 'Jump by chapter; edit the outline, or make one from the Contents. Pages turns or splits pages; Bookmarks lists pages you\u2019ve marked.', before: () => readerSide('outline') },
  { sel: '#vShare', title: 'Share', text: 'Send the PDF to Mail or any app with its citation, or download it; Clean leaves out your marks. Print or export\u2026 (\u2318P) does some pages, a chapter, or comments written out.' },
  { title: 'That\u2019s the tour', text: 'Start by adding a paper with + (or drop a PDF on it), and open one with Read. To cite in Word (and add works found online as you write), install the add-in from Settings \u203a Extensions. Everything else is in Features, at the foot of the sidebar.' },
];
function startTour() {
  if (TOUR.on) return;
  Object.assign(TOUR, { on: true, i: 0, steps: TOUR_STEPS, passed: new Set(), playing: false, opened: null, wasReader: !$('#viewer').hidden, wasSide: sideOpen(), wasTab: SIDE.tab,
    wasView: app.dataset.view, wasCollapsed: app.classList.contains('side-collapsed') });
  const el = document.createElement('div');
  el.className = 'tour';
  el.id = 'tour';
  el.innerHTML = `<div class="tour-dim"></div><div class="tour-spot"></div><div class="tour-card" role="dialog" aria-live="polite" aria-label="Tour">` +
    `<div class="tour-count"></div><h3 class="tour-title"></h3><p class="tour-text"></p><div class="tour-bar"><i></i></div>` +
    `<div class="tour-acts"><button type="button" class="btn" data-tour="back">Back</button><button type="button" class="btn" data-tour="play"></button><span></span>` +
    `<button type="button" class="btn primary" data-tour="next">Next</button></div>` +
    `<button type="button" class="tour-x" data-tour="end" aria-label="End the tour" title="End the tour (Esc)"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
  document.body.appendChild(el);
  TOUR.el = el;
  tourPlayLabel();
  el.addEventListener('click', ev => {
    const b = ev.target.closest('[data-tour]');
    if (!b) return;
    const a = b.dataset.tour;
    if (a === 'next') tourGo(TOUR.i + 1, 1);
    else if (a === 'back') tourGo(TOUR.i - 1, -1);
    else if (a === 'play') tourPlay(!TOUR.playing);
    else endTour();
  });
  // (Kept in place as things move: the sidebar sliding in, the page laid out.)
  TOUR.follow = setInterval(tourPlace, 250);
  window.addEventListener('resize', tourPlace);
  tourGo(0, 1);
}
// A step: what it needs done first, then the spotlight on it. A step whose
// part isn't there (not shown on this screen) is passed over.
async function tourGo(i, dir) {
  if (!TOUR.on) return;
  clearTimeout(TOUR.timer);
  const steps = TOUR.steps;
  if (i < 0) i = 0;
  if (i >= steps.length) { endTour(); return; }
  const prev = steps[TOUR.i];
  if (prev && prev.after && i !== TOUR.i) prev.after();
  TOUR.i = i;
  const s = steps[i];
  TOUR.el.classList.add('moving');
  // (The library's steps in the library: a paper open, or opening, as
  // after Safari reloads the page, is put aside.)
  if (s.lib) await toLibrary();
  let r = s.before ? await s.before() : null;
  if (!TOUR.on) return;
  // (No paper to open: past the reader's steps.)
  if (r === 'skip-reader') { const end = steps.length - 1; TOUR.i = end; return tourGo(end, 1); }
  const target = s.sel ? document.querySelector(s.sel) : null;
  // (On the screen, and not covered by something else, as the library by
  // a paper.)
  const shown = el => {
    if (!el) return false;
    const b = el.getBoundingClientRect();
    if (!(b.width > 4 && b.height > 4 && b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth) || el.closest('[hidden]')) return false;
    const x = Math.min(innerWidth - 2, Math.max(1, b.left + Math.min(b.width / 2, 40))), y = Math.min(innerHeight - 2, Math.max(1, b.top + Math.min(b.height / 2, 30)));
    TOUR.el.style.visibility = 'hidden';
    const hit = document.elementFromPoint(x, y);
    TOUR.el.style.visibility = '';
    return !!hit && (el.contains(hit) || hit.contains(el));
  };
  if (r === 'skip' || (s.sel && !shown(target))) { TOUR.passed.add(i); tourGo(i + dir, dir); return; }
  TOUR.passed.delete(i);
  TOUR.target = target;
  const card = TOUR.el.querySelector('.tour-card');
  // (Counting only the steps shown here: those passed over, as the
  // details' on a phone, left out.)
  const before = [...TOUR.passed].filter(x => x < i).length;
  card.querySelector('.tour-count').textContent = (i + 1 - before) + ' of ' + (steps.length - TOUR.passed.size);
  card.querySelector('.tour-title').textContent = s.title;
  card.querySelector('.tour-text').textContent = s.text;
  card.querySelector('[data-tour="back"]').disabled = i === 0;
  card.querySelector('[data-tour="next"]').textContent = i === steps.length - 1 ? 'Done' : 'Next';
  TOUR.el.classList.remove('moving');
  tourPlace();
  if (TOUR.playing) tourTimer();
}
function tourPlace() {
  if (!TOUR.on) return;
  const spot = TOUR.el.querySelector('.tour-spot'), card = TOUR.el.querySelector('.tour-card'), dim = TOUR.el.querySelector('.tour-dim');
  // (The page dimmed all round the spotlight: a hole cut in the dimming.)
  const hole = (l, t, r, b) => { dim.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`; };
  // (Drawn afresh meanwhile, as the sidebar's lists are: found again.)
  if (TOUR.target && !TOUR.target.isConnected) { const s = TOUR.steps[TOUR.i]; TOUR.target = (s && s.sel && document.querySelector(s.sel)) || null; }
  const t = TOUR.target && TOUR.target.isConnected ? TOUR.target : null;
  TOUR.el.classList.toggle('centred', !t);
  const W = innerWidth, H = innerHeight, cw = card.offsetWidth, ch = card.offsetHeight, gap = 12;
  if (!t) {
    Object.assign(spot.style, { left: W / 2 + 'px', top: H / 2 + 'px', width: '0px', height: '0px' });
    hole(W / 2, H / 2, W / 2, H / 2);
    Object.assign(card.style, { left: Math.max(8, (W - cw) / 2) + 'px', top: Math.max(8, (H - ch) / 2) + 'px' });
    return;
  }
  let b = t.getBoundingClientRect();
  const pad = 6, tb = t.querySelector('.try-bar');
  // (Trying Linden out: its bar, at the foot of the reader's toolbar, not lit.)
  if (tb) b = { left: b.left, right: b.right, top: b.top, width: b.width, bottom: tb.getBoundingClientRect().top - pad, height: b.height - tb.offsetHeight - pad };
  const r = { left: Math.max(4, b.left - pad), top: Math.max(4, b.top - pad), right: Math.min(W - 4, b.right + pad), bottom: Math.min(H - 4, b.bottom + pad) };
  Object.assign(spot.style, { left: r.left + 'px', top: r.top + 'px', width: (r.right - r.left) + 'px', height: (r.bottom - r.top) + 'px' });
  hole(r.left, r.top, r.right, r.bottom);
  // The card: below the spotlight, or above, or beside it, or else over
  // its lower part; never off the screen.
  let x, y;
  if (H - r.bottom >= ch + gap * 2) { y = r.bottom + gap; x = b.left + b.width / 2 - cw / 2; }
  else if (r.top >= ch + gap * 2) { y = r.top - ch - gap; x = b.left + b.width / 2 - cw / 2; }
  else if (W - r.right >= cw + gap * 2) { x = r.right + gap; y = b.top + b.height / 2 - ch / 2; }
  else if (r.left >= cw + gap * 2) { x = r.left - cw - gap; y = b.top + b.height / 2 - ch / 2; }
  else { x = (W - cw) / 2; y = H - ch - 24; }
  Object.assign(card.style, { left: Math.max(8, Math.min(W - cw - 8, x)) + 'px', top: Math.max(8, Math.min(H - ch - 8, y)) + 'px' });
}
// Play: on to the next step when there's been time to read this one.
function tourPlay(on) {
  TOUR.playing = on;
  TOUR.el.classList.toggle('playing', on);
  clearTimeout(TOUR.timer);
  if (on) tourTimer();
  tourPlayLabel();
}
function tourPlayLabel() {
  const b = TOUR.el && TOUR.el.querySelector('[data-tour="play"]');
  if (b) b.innerHTML = TOUR.playing
    ? '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg><span>Pause</span>'
    : '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z"/></svg><span>Play</span>';
}
function tourTimer() {
  const s = TOUR.steps[TOUR.i], ms = Math.max(4500, Math.min(11000, 2500 + (s.text.length + s.title.length) * 45));
  const bar = TOUR.el.querySelector('.tour-bar i');
  bar.style.transition = 'none'; bar.style.width = '0';
  requestAnimationFrame(() => { bar.style.transition = `width ${ms}ms linear`; bar.style.width = '100%'; });
  TOUR.timer = setTimeout(() => { if (TOUR.on && TOUR.playing) tourGo(TOUR.i + 1, 1); }, ms);
}
// The end: everything as it was (the paper it opened closed again, the
// sidebars as they were).
async function endTour() {
  if (!TOUR.on) return;
  TOUR.on = false;
  clearTimeout(TOUR.timer);
  clearInterval(TOUR.follow);
  window.removeEventListener('resize', tourPlace);
  if (TOUR.el) TOUR.el.remove();
  TOUR.el = null;
  if (!$('#viewer').hidden) {
    if (sideOpen() !== TOUR.wasSide) toggleSide(TOUR.wasSide);
    if (TOUR.wasSide && TOUR.wasTab && SIDE.tab !== TOUR.wasTab) showSideTab(TOUR.wasTab);
  }
  if (TOUR.opened && V.file) {
    const i = PTABS.list.findIndex(t => t.fileId === V.file.id);
    // (The paper it opened closed; back in the library, unless you were
    // reading, rather than on the reader's start page.)
    if (i >= 0) closePaperTab(i).then(() => { if (!TOUR.wasReader && !$('#viewer').hidden) $('#vClose').click(); });
  } else if (!TOUR.wasReader && !$('#viewer').hidden) $('#vClose').click();
  // (The library's sidebar as it was.)
  if (phoneMQ.matches) { if (TOUR.wasView && app.dataset.view !== TOUR.wasView) go(TOUR.wasView); }
  else if (tabletMQ.matches) closeDrawer();
  else if (TOUR.wasCollapsed && !app.classList.contains('side-collapsed')) $('#sideToggle').click();
}
// The keys: arrows, space (play or pause) and Esc, before anything else
// sees them.
document.addEventListener('keydown', ev => {
  if (!TOUR.on) return;
  const k = ev.key;
  if (k === 'Escape') endTour();
  else if (k === 'ArrowRight' || k === 'Enter') tourGo(TOUR.i + 1, 1);
  else if (k === 'ArrowLeft') tourGo(TOUR.i - 1, -1);
  else if (k === ' ') tourPlay(!TOUR.playing);
  else return;
  ev.preventDefault();
  ev.stopImmediatePropagation();
}, true);
