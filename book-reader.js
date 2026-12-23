/* book-reader.js — The McLaughlin Times · the book reader (window.BookReader)
 * --------------------------------------------------------------------------------------------
 * A DOM overlay for the six desk books. Semantic, selectable text; two pages where the viewport
 * allows, one on narrow screens; page turning (buttons, ← →, PageUp/PageDown, Space), text size,
 * chapter navigation, a bookmark and automatic resume (localStorage), and close/return through a
 * callback so desk.js can put the physical book back.
 *
 * Only the pages on screen are in the DOM: a hidden measurer paginates one chapter at a time
 * (paragraphs split by words where a page ends), and pagination is cached per chapter, size and
 * page box.
 *
 * Texts are included only where verified and permitted (see media/books/*.provenance.json):
 *   iliad          → Samuel Butler's 1898 prose translation (NOT the Fagles translation modelled)
 *   my-inventions  → the six 1919 Electrical Experimenter installments
 * The four in-copyright books open an inspection view (edition facts + source link) and never show
 * pages. BookReader.registerText(id, loader) is the adapter for a future private local copy.
 *
 * API: BookReader.open(id, {onClose, view:'read'|'inspect', base, host}) · close() · isOpen()
 *      · current() · registerText(id, loader) · hasText(id) · bookmark(id) · resume(id)
 * Events: opts.onClose({id, position, bookmark}); document 'bookreader:open' / 'bookreader:close'.
 * -------------------------------------------------------------------------------------------- */
(function (root) {
  'use strict';
  const doc = root.document;
  const KEY_RESUME = 'mag-book-resume-v1', KEY_MARK = 'mag-book-bookmarks-v1', KEY_SIZE = 'mag-reader-size-v1';
  const SIZES = [15, 17, 19, 21, 24];
  const adapters = Object.create(null);
  const textCache = Object.create(null);
  let state = null;

  const store = {
    get(k) { try { return JSON.parse(root.localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { root.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const book = (id) => (root.DeskLibrary && root.DeskLibrary.BOOK[id]) || null;
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const isbnHyph = (s) => String(s).replace(/^(\d{3})(\d)(\d{2,7})(\d{1,6})(\d)$/, (m, a, b, c, d, e) => `${a}-${b}-${c}-${d}-${e}`);

  function hasText(id) { const b = book(id); return !!(adapters[id] || (b && b.text && b.text.file)); }
  function loadText(id, base) {
    if (textCache[id]) return textCache[id];
    const b = book(id);
    const p = adapters[id] ? Promise.resolve().then(adapters[id])
      : fetch((base || '') + b.text.file, { cache: 'force-cache' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    textCache[id] = p.then(normalise).catch((e) => { delete textCache[id]; throw e; });
    return textCache[id];
  }
  // → {title, author, translator, notice, chapters:[{title, blocks:[{kind:'h'|'arg'|'p'|'sub', text}]}]}
  function normalise(t) {
    const chapters = (t.chapters || []).map((c) => {
      const blocks = [{ kind: 'h', text: c.title }];
      if (c.issue) blocks.push({ kind: 'src', text: c.issue });
      if (c.argument) blocks.push({ kind: 'arg', text: c.argument });
      for (const p of c.paragraphs || []) {
        const sub = p.length < 70 && !/[.!?;:,”"’)]$/.test(p);           // short unpunctuated line: a section subhead
        blocks.push({ kind: sub ? 'sub' : 'p', text: p });
      }
      return { title: c.title, blocks };
    });
    return { title: t.title, subtitle: t.subtitle, author: t.author, translator: t.translator, notice: t.notice, chapters };
  }

  /* ---------------- overlay ---------------- */
  function build(host) {
    const o = el('div', 'bookreader');
    o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-labelledby', 'bookreader-title');
    o.innerHTML = `
      <div class="bookreader__bar">
        <button type="button" class="bookreader__close" data-act="close">← Back to the desk</button>
        <div class="bookreader__id"><span class="bookreader__title" id="bookreader-title"></span><span class="bookreader__ed"></span></div>
        <div class="bookreader__tools">
          <label class="bookreader__chap"><span class="sr">Chapter</span><select data-act="chapter"></select></label>
          <span class="bookreader__size" role="group" aria-label="Text size">
            <button type="button" data-act="smaller" aria-label="Smaller text">A−</button><button type="button" data-act="larger" aria-label="Larger text">A+</button>
          </span>
          <button type="button" data-act="mark" aria-pressed="false">Bookmark</button>
          <button type="button" data-act="gomark" hidden>Go to bookmark</button>
          <button type="button" data-act="inspect">Edition</button>
        </div>
      </div>
      <div class="bookreader__stage">
        <button type="button" class="bookreader__turn bookreader__turn--prev" data-act="prev" aria-label="Previous page">‹</button>
        <div class="bookreader__spread" aria-live="off"></div>
        <button type="button" class="bookreader__turn bookreader__turn--next" data-act="next" aria-label="Next page">›</button>
      </div>
      <div class="bookreader__foot"><span class="bookreader__where" aria-live="polite"></span></div>
      <div class="bookreader__page bookreader__measure" aria-hidden="true"></div>`;
    (host || doc.body).appendChild(o);
    return o;
  }

  function open(id, opts) {
    const b = book(id);
    if (!b) throw new Error('BookReader.open: unknown book ' + id + ' (load desk-library.js first)');
    if (state) close(true);
    opts = opts || {};
    const o = build(opts.host);
    state = {
      id, b, o, opts, base: opts.base || '', text: null, cache: Object.create(null),
      size: SIZES.includes(store.get(KEY_SIZE)) ? store.get(KEY_SIZE) : 17,
      pos: (store.get(KEY_RESUME) || {})[id] || { c: 0, b: 0, w: 0 },
      returnFocus: doc.activeElement,
      q: (s) => o.querySelector(s),
    };
    state.q('.bookreader__title').textContent = b.title;
    state.q('.bookreader__ed').textContent = b.author + (b.translator ? ' · tr. ' + b.translator : '');
    o.addEventListener('click', onClick);
    o.querySelector('select').addEventListener('change', (e) => goTo({ c: +e.target.value, b: 0, w: 0 }));
    root.addEventListener('keydown', onKey, true);
    root.addEventListener('resize', onResize);
    const view = opts.view || (hasText(id) ? 'read' : 'inspect');
    if (view === 'read' && hasText(id)) startReading(); else showInspect();
    state.q('.bookreader__close').focus();
    doc.dispatchEvent(new CustomEvent('bookreader:open', { detail: { id, view } }));
    return state;
  }

  function close(silent) {
    if (!state) return;
    const s = state; state = null;
    root.removeEventListener('keydown', onKey, true);
    root.removeEventListener('resize', onResize);
    s.o.remove();
    if (s.returnFocus && s.returnFocus.focus && doc.contains(s.returnFocus)) { try { s.returnFocus.focus(); } catch (e) {} }
    const detail = { id: s.id, position: s.pos, bookmark: (store.get(KEY_MARK) || {})[s.id] || null };
    if (!silent && typeof s.opts.onClose === 'function') s.opts.onClose(detail);
    doc.dispatchEvent(new CustomEvent('bookreader:close', { detail }));
  }

  /* ---------------- inspection view (every book) ---------------- */
  function showInspect() {
    const s = state, b = s.b, sp = s.q('.bookreader__spread');
    s.mode = 'inspect';
    s.q('.bookreader__ed').textContent = b.author + (b.translator ? ' · tr. ' + b.translator : '') + ' · ' + b.edition.publisher;
    s.o.classList.add('is-inspect'); s.o.classList.remove('is-read');
    sp.textContent = '';
    const card = el('article', 'bookreader__card');
    card.appendChild(el('p', 'bookreader__kicker', 'Edition on the desk'));
    card.appendChild(el('h2', 'bookreader__h', b.title));
    if (b.subtitle) card.appendChild(el('p', 'bookreader__sub', b.subtitle));
    card.appendChild(el('p', 'bookreader__by', b.author));
    if (b.credits || b.translator) card.appendChild(el('p', 'bookreader__credit', b.credits || ('Translated by ' + b.translator)));
    const dl = el('dl', 'bookreader__facts');
    const add = (k, v) => { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v)); };
    add('Publisher', b.edition.publisher); add('Format', b.edition.format);
    add('ISBN', isbnHyph(b.edition.isbn13)); add('Published', String(b.edition.year)); add('Pages', String(b.edition.pages));
    add('Size', `${fmt(b.dims.w.mm)} × ${fmt(b.dims.h.mm)} × ${fmt(b.dims.t.mm)} mm (w × h × spine)`);
    add('Dimension sources', ['w', 'h', 't'].map((k) => `${k}: ${b.dims[k].confidence}`).join(' · '));
    add('Cover', 'Substitute typographic binding made for this desk — not the publisher’s cover art.');
    card.appendChild(dl);
    const links = el('p', 'bookreader__links');
    const a = el('a', null, 'Publisher / catalogue page ↗'); a.href = b.link; a.target = '_blank'; a.rel = 'noopener';
    links.appendChild(a); card.appendChild(links);
    if (hasText(s.id)) {
      const t = b.text || { label: 'Local text', notice: '' };
      const box = el('div', 'bookreader__alt');
      box.appendChild(el('p', 'bookreader__kicker', 'Reading edition'));
      box.appendChild(el('p', 'bookreader__altlabel', t.label));
      if (t.notice) box.appendChild(el('p', 'bookreader__notice', t.notice));
      const go = el('button', 'bookreader__read', 'Read ' + t.label); go.type = 'button'; go.dataset.act = 'read';
      box.appendChild(go); card.appendChild(box);
    } else {
      card.appendChild(el('p', 'bookreader__notice', 'This edition is in copyright, so its text is not included here. Use the catalogue link above to find a copy.'));
    }
    sp.appendChild(card);
    s.q('.bookreader__where').textContent = '';
    toggleReadTools(false);
  }
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
  function toggleReadTools(on) {
    for (const k of ['chapter', 'smaller', 'larger', 'mark', 'prev', 'next']) { const e = state.o.querySelector(`[data-act="${k}"]`); if (e) e.disabled = !on; }
    state.q('[data-act="inspect"]').hidden = !on;
    if (!on) state.q('[data-act="gomark"]').hidden = true;
  }

  /* ---------------- reading view ---------------- */
  function startReading() {
    const s = state;
    s.mode = 'read';
    s.o.classList.add('is-read'); s.o.classList.remove('is-inspect');
    toggleReadTools(true);
    const sp = s.q('.bookreader__spread'); sp.textContent = ''; sp.appendChild(el('p', 'bookreader__loading', 'Opening…'));
    loadText(s.id, s.base).then((t) => {
      if (state !== s) return;
      s.text = t;
      // the header names what is actually being read, never the modelled edition's translator
      s.q('.bookreader__ed').textContent = (t.author || s.b.author) + (t.translator ? ' · reading edition tr. ' + t.translator + ' (not ' + (s.b.translator || 'the desk edition') + ')' : ' · reading text: ' + ((s.b.text && s.b.text.label) || 'local copy'));
      // title page (credits the actual translation before any text) is chapter −1 → stored as c = −1
      const sel = s.q('select'); sel.textContent = '';
      const o0 = el('option', null, 'Title page'); o0.value = '-1'; sel.appendChild(o0);
      t.chapters.forEach((c, i) => { const op = el('option', null, c.title); op.value = String(i); sel.appendChild(op); });
      if (!(s.pos.c >= -1 && s.pos.c < t.chapters.length)) s.pos = { c: -1, b: 0, w: 0 };
      if (!(store.get(KEY_RESUME) || {})[s.id]) s.pos = { c: -1, b: 0, w: 0 };
      render();
    }).catch((e) => {
      if (state !== s) return;
      sp.textContent = ''; sp.appendChild(el('p', 'bookreader__loading', 'The text could not be loaded (' + e.message + ').'));
    });
  }
  function twoUp() { return root.innerWidth >= 900 && root.innerWidth / Math.max(1, root.innerHeight) > 1.05; }
  function pageBox() {
    const W = root.innerWidth, H = root.innerHeight;
    const two = twoUp(), availW = W - (two ? 160 : 72), availH = H - 150;
    let ph = Math.min(availH, 980), pw = Math.min(two ? availW / 2 : availW, ph * 0.68);
    ph = Math.min(ph, pw / 0.62);
    return { two, w: Math.floor(pw), h: Math.floor(ph) };
  }
  // chapter → page list; each page = {from:{b,w}, to:{b,w}} (to exclusive)
  function paginate(ci) {
    const s = state, box = pageBox(), key = [ci, s.size, box.w, box.h].join(':');
    if (s.cache[key]) return s.cache[key];
    const ch = s.text.chapters[ci], m = s.q('.bookreader__measure');
    m.style.width = box.w + 'px'; m.style.height = box.h + 'px';
    const pages = [];
    let b = 0, w = 0;
    // the measurer is laid out exactly like a page: running head, text box, folio
    const inner = el('div', 'bookreader__text'); inner.style.fontSize = s.size + 'px';
    m.textContent = ''; m.appendChild(el('header', 'bookreader__run', 'Running head')); m.appendChild(inner); m.appendChild(el('footer', 'bookreader__folio', '0'));
    // fits: the last block's bottom edge lies inside the text box (inner is position: relative)
    const fits = () => { const l = inner.lastElementChild; return !l || l.offsetTop + l.offsetHeight <= inner.clientHeight - 1; };
    while (b < ch.blocks.length) {
      inner.textContent = '';
      const from = { b, w };
      let placed = 0;
      while (b < ch.blocks.length) {
        const blk = ch.blocks[b], words = blk.text.split(' ');
        const node = blockNode(blk, w > 0, words.slice(w).join(' '));
        inner.appendChild(node);
        if (fits()) { b++; w = 0; placed++; continue; }
        if (blk.kind === 'p' || blk.kind === 'arg') {      // split the paragraph by words
          let lo = 0, hi = words.length - w;
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; node.textContent = words.slice(w, w + mid).join(' '); if (fits()) lo = mid; else hi = mid - 1; }
          if (lo >= 2 || (!placed && lo >= 1)) { node.textContent = words.slice(w, w + lo).join(' '); w += lo; placed++; }
          else inner.removeChild(node);
        } else {
          inner.removeChild(node);
          if (!placed) { inner.appendChild(node); b++; w = 0; placed++; }      // an oversized heading still gets its page
        }
        break;
      }
      if (!placed) { b++; w = 0; }                         // safety: never loop forever
      pages.push({ from, to: { b, w } });
    }
    m.textContent = '';
    s.cache[key] = pages;
    return pages;
  }
  function blockNode(blk, cont, text) {
    const tag = blk.kind === 'h' ? 'h2' : blk.kind === 'sub' ? 'h3' : 'p';
    const n = el(tag, 'bk-' + blk.kind + (cont ? ' is-cont' : ''), text);
    return n;
  }
  function pageIndexOf(pages, pos) {
    for (let i = 0; i < pages.length; i++) { const t = pages[i].to; if (pos.b < t.b || (pos.b === t.b && pos.w < t.w)) return i; }
    return pages.length - 1;
  }
  function titlePage() {
    const s = state, t = s.text, b = s.b, a = el('article', 'bookreader__page bookreader__page--title');
    a.setAttribute('aria-label', 'Title page');
    const inner = el('div', 'bookreader__text');
    inner.appendChild(el('h2', 'bk-title', t.title || b.title));
    if (t.subtitle) inner.appendChild(el('p', 'bk-subtitle', t.subtitle));
    inner.appendChild(el('p', 'bk-author', t.author || b.author));
    if (t.translator) inner.appendChild(el('p', 'bk-trans', 'Translated by ' + t.translator));
    if (t.notice) inner.appendChild(el('p', 'bk-notice', t.notice));
    if (b.text && b.text.provenance) {
      const p = el('p', 'bk-prov'); const ln = el('a', null, 'Text source and licence'); ln.href = s.base + b.text.provenance; ln.target = '_blank'; ln.rel = 'noopener';
      p.appendChild(ln); inner.appendChild(p);
    }
    a.appendChild(inner); return a;
  }
  function pageNode(ci, pages, pi, side) {
    const s = state, ch = s.text.chapters[ci], pg = pages[pi], box = pageBox();
    const a = el('article', 'bookreader__page bookreader__page--' + side);
    a.style.width = box.w + 'px'; a.style.height = box.h + 'px';
    a.setAttribute('aria-label', `${ch.title}, page ${pi + 1} of ${pages.length}`);
    const head = el('header', 'bookreader__run', side === 'left' ? s.b.title : ch.title); a.appendChild(head);
    const inner = el('div', 'bookreader__text'); inner.style.fontSize = s.size + 'px';
    for (let b = pg.from.b; b <= Math.min(pg.to.b, ch.blocks.length - 1); b++) {
      const blk = ch.blocks[b], words = blk.text.split(' ');
      const w0 = b === pg.from.b ? pg.from.w : 0, w1 = b === pg.to.b ? pg.to.w : words.length;
      if (b === pg.to.b && pg.to.w === 0) break;
      if (w1 <= w0) continue;
      inner.appendChild(blockNode(blk, w0 > 0, words.slice(w0, w1).join(' ')));
    }
    a.appendChild(inner);
    a.appendChild(el('footer', 'bookreader__folio', String(pi + 1)));
    return a;
  }
  // The view: a list of "slots" (title page or chapter page), shown one or two at a time.
  function render() {
    const s = state; if (!s || !s.text) return;
    const box = pageBox(), sp = s.q('.bookreader__spread');
    sp.textContent = ''; sp.classList.toggle('is-two', box.two);
    s.o.style.setProperty('--page-w', box.w + 'px'); s.o.style.setProperty('--page-h', box.h + 'px');
    const sel = s.q('select'); sel.value = String(s.pos.c);
    if (s.pos.c < 0) {
      const tp = titlePage(); tp.style.width = box.w + 'px'; tp.style.height = box.h + 'px'; sp.appendChild(tp);
      if (box.two) { const pages = paginate(0); sp.appendChild(pageNode(0, pages, 0, 'right')); s.view = { c: -1, pi: 0, n: 2 }; }
      else s.view = { c: -1, pi: 0, n: 1 };
      s.q('.bookreader__where').textContent = 'Title page';
    } else {
      const pages = paginate(s.pos.c);
      let pi = pageIndexOf(pages, s.pos);
      if (box.two) pi -= pi % 2;                          // spreads start on even pages
      sp.appendChild(pageNode(s.pos.c, pages, pi, box.two ? 'left' : 'single'));
      if (box.two && pi + 1 < pages.length) sp.appendChild(pageNode(s.pos.c, pages, pi + 1, 'right'));
      else if (box.two) { const blank = el('div', 'bookreader__page bookreader__page--right bookreader__page--blank'); blank.style.width = box.w + 'px'; blank.style.height = box.h + 'px'; sp.appendChild(blank); }
      s.view = { c: s.pos.c, pi, n: box.two ? 2 : 1, total: pages.length };
      s.pos = Object.assign({ c: s.pos.c }, pages[pi].from);
      const last = Math.min(pages.length, pi + (box.two ? 2 : 1));
      s.q('.bookreader__where').textContent = `${s.text.chapters[s.pos.c].title} · ${pi + 1 === last ? 'page ' + last : 'pages ' + (pi + 1) + '–' + last} of ${pages.length}`;
    }
    const resume = store.get(KEY_RESUME) || {}; resume[s.id] = s.pos; store.set(KEY_RESUME, resume);
    updateMark();
    s.q('[data-act="prev"]').disabled = s.pos.c < 0;
    s.q('[data-act="next"]').disabled = s.pos.c === s.text.chapters.length - 1 && s.view.pi + s.view.n >= s.view.total;
  }
  function turn(dir) {
    const s = state; if (!s || !s.text || s.mode !== 'read') return;
    const v = s.view, chs = s.text.chapters;
    if (dir > 0) {
      if (v.c < 0) { s.pos = { c: 0, b: 0, w: 0 }; if (pageBox().two) { const pages = paginate(0); s.pos = pages.length > 1 ? Object.assign({ c: 0 }, pages[1].from) : { c: 1, b: 0, w: 0 }; if (s.pos.c >= chs.length) return; } }
      else {
        const pages = paginate(v.c), next = v.pi + v.n;
        if (next < pages.length) s.pos = Object.assign({ c: v.c }, pages[next].from);
        else if (v.c + 1 < chs.length) s.pos = { c: v.c + 1, b: 0, w: 0 };
        else return;
      }
    } else {
      if (v.c < 0) return;
      const prev = v.pi - v.n;
      if (prev >= 0) s.pos = Object.assign({ c: v.c }, paginate(v.c)[prev].from);
      else if (v.c > 0) { const pages = paginate(v.c - 1); let pi = pages.length - 1; if (pageBox().two) pi -= pi % 2; s.pos = Object.assign({ c: v.c - 1 }, pages[pi].from); }
      else s.pos = { c: -1, b: 0, w: 0 };
    }
    render();
  }
  function goTo(pos) { if (!state) return; state.pos = pos; render(); }
  function setSize(d) {
    const s = state, i = clampI(SIZES.indexOf(s.size) + d, 0, SIZES.length - 1);
    if (SIZES[i] === s.size) return; s.size = SIZES[i]; store.set(KEY_SIZE, s.size); render();
  }
  const clampI = (v, a, b) => Math.max(a, Math.min(b, v));
  function updateMark() {
    const s = state, mk = (store.get(KEY_MARK) || {})[s.id];
    const here = mk && mk.c === s.pos.c && mk.b === s.pos.b && mk.w === s.pos.w;
    const btn = s.q('[data-act="mark"]'); btn.setAttribute('aria-pressed', here ? 'true' : 'false'); btn.textContent = here ? 'Bookmarked' : 'Bookmark';
    s.q('[data-act="gomark"]').hidden = !mk || here;
  }
  function toggleMark() {
    const s = state, all = store.get(KEY_MARK) || {}, mk = all[s.id];
    if (mk && mk.c === s.pos.c && mk.b === s.pos.b && mk.w === s.pos.w) delete all[s.id];
    else all[s.id] = Object.assign({ at: new Date().toISOString(), label: s.q('.bookreader__where').textContent }, s.pos);
    store.set(KEY_MARK, all); updateMark();
  }

  /* ---------------- input ---------------- */
  function onClick(e) {
    const t = e.target.closest('[data-act]'); if (!t || !state) return;
    const act = t.dataset.act;
    if (act === 'close') close();
    else if (act === 'next') turn(1);
    else if (act === 'prev') turn(-1);
    else if (act === 'smaller') setSize(-1);
    else if (act === 'larger') setSize(1);
    else if (act === 'mark') toggleMark();
    else if (act === 'gomark') { const mk = (store.get(KEY_MARK) || {})[state.id]; if (mk) goTo({ c: mk.c, b: mk.b, w: mk.w }); }
    else if (act === 'read') startReading();
    else if (act === 'inspect') showInspect();
  }
  function onKey(e) {
    if (!state) return;
    const tag = (e.target && e.target.tagName) || '';
    const inField = tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA';
    let handled = true;
    if (e.key === 'Escape') { if (state.mode === 'read' && state.opts.view === 'inspect') showInspect(); else close(); }
    else if (inField) handled = false;
    else if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey && tag !== 'BUTTON')) turn(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) turn(-1);
    else if (e.key === 'Home' && state.text) goTo({ c: Math.max(0, state.pos.c), b: 0, w: 0 });
    else if (e.key === 'Tab') { handled = false; trapFocus(e); }
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
    else if (!inField && e.key !== 'Tab') e.stopPropagation();         // the desk never sees keys while reading
  }
  function trapFocus(e) {
    const f = [...state.o.querySelectorAll('button:not([disabled]):not([hidden]), select:not([disabled]), a[href]')].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  let rz = 0;
  function onResize() { clearTimeout(rz); rz = setTimeout(() => { if (state && state.mode === 'read') render(); }, 120); }

  root.BookReader = {
    open, close,
    isOpen: () => !!state,
    current: () => (state ? { id: state.id, mode: state.mode, position: Object.assign({}, state.pos), view: state.view ? Object.assign({}, state.view) : null } : null),
    hasText,
    registerText(id, loader) { adapters[id] = loader; delete textCache[id]; },
    bookmark: (id) => (store.get(KEY_MARK) || {})[id] || null,
    resume: (id) => (store.get(KEY_RESUME) || {})[id] || null,
    next: () => turn(1), prev: () => turn(-1),
    goTo, setSize: (px) => { if (state && SIZES.includes(px)) { state.size = px; store.set(KEY_SIZE, px); render(); } },
    SIZES,
  };
})(typeof window !== 'undefined' ? window : globalThis);
