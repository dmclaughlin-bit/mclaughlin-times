// The McLaughlin Times · the welcome (window.MagWelcome). Rendering workstream.
//
// The first minute: the paper's blackletter masthead, quiet dark negative space and one Enter
// button over the desk canvas (which may show through, barely, in warm lamplight). No loading
// screen: Enter works at once. Once per browser session; deep links skip it.
//
//   MagWelcome.shouldShow(loc?, storage?) → boolean   (false for deep links, ?arrange/?compare/?dev,
//                                                       or when already seen this session; ?welcome forces it)
//   MagWelcome.show(opts?)   opts: {backdrop: 0…1 (default 0.84), focus: true}
//   MagWelcome.hide()        → Promise, resolved when the overlay has faded away and left the DOM
//   MagWelcome.onenter       called once on Enter (click, tap, Enter or Space). May return a Promise:
//                            the overlay holds (no spinner) until it settles or 2.5 s pass, then reveals.
//   MagWelcome.isOpen, markSeen(), forget()
// Also dispatches `magwelcome:enter` on window. Plain script; logic loadable in node via vm.
(function (root) {
  "use strict";
  const SEEN = "mag-welcome-seen";
  const SKIP_PARAMS = ["nowelcome", "arrange", "compare", "dev", "paper", "page", "issue", "item", "id", "book", "disk", "view", "transition"];
  let el = null, entering = false, keyHandler = null, lastFocus = null;

  function shouldShow(loc, storage) {
    loc = loc || root.location || { search: "", hash: "" };
    let params;
    try { params = new URLSearchParams(loc.search || ""); } catch (_) { params = { has: () => false }; }
    if (params.has("welcome")) return params.get("welcome") !== "0";   // ?welcome forces it, ?welcome=0 skips it
    for (const k of SKIP_PARAMS) if (params.has(k)) return false;
    const hash = String(loc.hash || "").replace(/^#/, "");
    if (hash && hash !== "0") return false;                                   // a deep link (#page) goes straight there
    const st = storage === undefined ? safeSession() : storage;
    try { if (st && st.getItem(SEEN) === "1") return false; } catch (_) { /* private mode: show */ }
    return true;
  }
  function safeSession() { try { return root.sessionStorage; } catch (_) { return null; } }
  function markSeen() { try { const s = safeSession(); if (s) s.setItem(SEEN, "1"); } catch (_) { /* fine */ } }
  function forget() { try { const s = safeSession(); if (s) s.removeItem(SEEN); } catch (_) { /* fine */ } }
  const reduced = () => !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function show(opts) {
    opts = opts || {};
    if (el) return api;
    const doc = root.document;
    entering = false;
    lastFocus = doc.activeElement;
    el = doc.createElement("div");
    el.className = "mag-welcome";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "mag-welcome-title");
    el.style.setProperty("--mag-welcome-backdrop", String(opts.backdrop == null ? 0.84 : Math.max(0, Math.min(1, opts.backdrop))));
    el.innerHTML = `
      <div class="mag-welcome__inner">
        <h1 class="mag-welcome__mast" id="mag-welcome-title">The McLaughlin Times</h1>
        <button type="button" class="mag-welcome__enter">Enter<span class="mag-welcome__key" aria-hidden="true">↵</span></button>
      </div>`;
    doc.body.appendChild(el);
    doc.body.classList.add("has-welcome");
    const btn = el.querySelector(".mag-welcome__enter");
    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); enter(); });
    // Swallow pointer input so nothing behind reacts; the button handles its own.
    ["pointerdown", "wheel", "touchstart"].forEach((t) => el.addEventListener(t, (e) => { if (!e.target.closest(".mag-welcome__enter")) e.stopPropagation(); }, { passive: true }));
    // Keys: Enter (or Space on the button) enters; Tab stays on the button; nothing reaches the app.
    keyHandler = (e) => {
      if (!el) return;
      const btn = el.querySelector(".mag-welcome__enter");
      const k = e.key;
      if (k === "Tab") { e.preventDefault(); btn.focus(); return; }
      if (k === "Enter" || ((k === " " || k === "Spacebar") && doc.activeElement === btn)) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) enter(); return; }
      if (k === "Escape" || k.startsWith("Arrow") || k === " " || k === "Home" || k === "End" || k === "PageUp" || k === "PageDown") e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (opts.focus !== false) {
      const f = () => { try { btn.focus({ preventScroll: true }); } catch (_) { btn.focus(); } };
      f(); root.requestAnimationFrame ? root.requestAnimationFrame(f) : f();
    }
    // Let the fonts settle before the masthead fades in, so it never flashes a fallback face.
    const reveal = () => el && el.classList.add("is-shown");
    if (doc.fonts && doc.fonts.load) Promise.race([doc.fonts.load('400 64px "UnifrakturMaguntia"'), new Promise((r) => setTimeout(r, 700))]).then(reveal, reveal);
    else reveal();
    return api;
  }

  function enter() {
    if (!el || entering) return;
    entering = true;
    markSeen();
    el.setAttribute("aria-busy", "true");
    let r;
    try { r = typeof api.onenter === "function" ? api.onenter() : null; } catch (e) { console.error("MagWelcome.onenter failed", e); r = null; }
    try { root.dispatchEvent(new root.CustomEvent("magwelcome:enter")); } catch (_) { /* old browsers */ }
    const wait = r && typeof r.then === "function" ? Promise.race([r, new Promise((ok) => setTimeout(ok, 2500))]).catch(() => null) : Promise.resolve();
    return wait.then(() => hide());
  }

  function hide() {
    if (!el) return Promise.resolve();
    const node = el, doc = root.document;
    el = null;
    // While the field fades, a repeated or second Enter/Space must not also act on the desk.
    keyHandler = (e) => { if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") { e.preventDefault(); e.stopImmediatePropagation(); } };
    node.classList.add("is-leaving");
    const ms = reduced() ? 160 : 1100;
    return new Promise((done) => {
      let finished = false;
      const end = () => {
        if (finished) return; finished = true;
        node.remove(); doc.body.classList.remove("has-welcome");
        if (!el) keyHandler = null;
        if (lastFocus && lastFocus.focus && doc.contains(lastFocus) && lastFocus !== doc.body) { try { lastFocus.focus({ preventScroll: true }); } catch (_) { /* fine */ } }
        entering = false;
        done();
      };
      node.addEventListener("transitionend", (e) => { if (e.target === node && e.propertyName === "opacity") end(); });
      setTimeout(end, ms + 120);
    });
  }

  // One capture listener, registered when this script loads: load welcome.js BEFORE desk.js and
  // app.js so it runs ahead of their own capture listeners (it does nothing unless the welcome is up).
  if (root.addEventListener) root.addEventListener("keydown", (e) => { if (keyHandler) keyHandler(e); }, true);

  const api = {
    shouldShow, show, hide, markSeen, forget, onenter: null,
    get isOpen() { return !!el; },
    _enter: enter,
  };
  root.MagWelcome = api;
})(typeof window !== "undefined" ? window : globalThis);
