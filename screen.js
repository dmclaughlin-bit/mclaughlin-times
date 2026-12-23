/* screen.js: what shows on the Mac's CRT once an item is loaded from a floppy disk.
 *
 *   var ctl = MacScreen.mount(host, item, { onEnded, onExpandRequest, onStatus });
 *   ctl = { kind, play(), pause(), toggle(), seekBy(sec), dispose(), setExpanded(bool), handleKey(e) -> bool }
 *
 * Kinds:
 *   video / short  YouTube IFrame Player API (youtube-nocookie host) + our own control bar below it.
 *   film           local mp4 in an HTML5 <video> + the same control bar.
 *   x / instagram  the platforms' official embeds, with failure diagnosis and a Times fallback card.
 *   article        a source card for the ORIGINAL external article (never magazine copy) that opens
 *                  the publisher's page in a new tab.
 *
 * Layout on the 16:9 glass (host ≈ 1000 × 562):
 *   - YouTube (a protected provider player): the title band, the player and our control bar are
 *     stacked; nothing of ours covers the iframe (no click layer, no band over its title strip).
 *   - Our own film file: the controls float over the picture and fade while it plays.
 *   - Vertical video (Shorts, portrait films): pillarboxed at full height, the title in the left
 *     pillar and the controls in the right one. Films take their real aspect from the file.
 *   - X / Instagram: the post's details and the direct-source action in a left column, the
 *     official embed in a scrolling right column, zoomed to fit (never wider than the column).
 *   - Articles: the original source's card. Copy comes from DeskSlip.brief (the item's own verified
 *     notes only, never the magazine's own summary of it), else the item's title alone.
 * Sound: a loaded item starts playing with sound only after a user gesture on the page (the Load
 *   press); otherwise (no activation yet, opts.autoplay === false, hidden tab) it waits on Play.
 * Identity: the root carries data-item-id = item.id (the one selected id that was loaded).
 * Keys forwarded by the integrator: video kinds as before; posts and articles scroll with
 *   PageUp / PageDown / Space / Shift+Space / ArrowDown / Home / End (ArrowUp is the desk's Eject).
 *
 * Plain browser JS, no modules, no libraries. All item text goes in through textContent; links are
 * accepted only when they are http(s). No inline handlers, no global key handlers (the integrator
 * forwards keys through handleKey). Styles live in screen.css, scoped under .mac-screen.
 */
(function () {
  "use strict";

  var YT_API = "https://www.youtube.com/iframe_api";
  var YT_HOST = "https://www.youtube-nocookie.com";
  var X_WIDGETS = "https://platform.twitter.com/widgets.js";
  var IG_EMBED = "https://www.instagram.com/embed.js";
  var EMBED_TIMEOUT = 8000;
  var TICK_MS = 250;
  var HTML5_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

  /* ---------- Small helpers ---------- */
  function str(v) { return v == null ? "" : String(v).trim(); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null && text !== "") n.textContent = String(text);
    return n;
  }

  // Absolute http(s) URL only (external links). Returns "" otherwise.
  function httpUrl(u) {
    u = str(u);
    if (!u) return "";
    try {
      var x = new URL(u);
      return x.protocol === "http:" || x.protocol === "https:" ? x.href : "";
    } catch (_) { return ""; }
  }
  // Same-origin-relative or absolute http(s) URL (local media such as item.src / item.poster).
  function mediaUrl(u) {
    u = str(u);
    if (!u) return "";
    try {
      var x = new URL(u, location.href);
      return x.protocol === "http:" || x.protocol === "https:" ? x.href : "";
    } catch (_) { return ""; }
  }
  function domainOf(u) {
    try { return new URL(u).hostname.replace(/^www\./i, ""); } catch (_) { return ""; }
  }

  function validYouTubeId(id) { id = str(id); return /^[\w-]{11}$/.test(id) ? id : ""; }
  function youTubeIdFromUrl(u) {
    u = httpUrl(u);
    if (!u) return "";
    try {
      var x = new URL(u), h = x.hostname.replace(/^(www\.|m\.|music\.)/, ""), m;
      if (h === "youtu.be") return validYouTubeId(x.pathname.slice(1, 12));
      if (h === "youtube.com" || h === "youtube-nocookie.com") {
        if (x.searchParams.get("v")) return validYouTubeId(x.searchParams.get("v"));
        m = x.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
        if (m) return m[1];
      }
    } catch (_) { /* not a URL */ }
    return "";
  }
  function xStatus(u) {
    u = httpUrl(u);
    var m = u && u.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15}|i\/web|i)\/status(?:es)?\/(\d{1,25})/i);
    return m ? { user: /^i/.test(m[1]) ? "" : m[1], id: m[2] } : null;
  }
  function instagramPermalink(u) {
    u = httpUrl(u);
    var m = u && u.match(/^https?:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/([\w-]+)/i);
    if (!m) return "";
    return "https://www.instagram.com/" + (m[1].toLowerCase() === "reels" ? "reel" : m[1].toLowerCase()) + "/" + m[2] + "/";
  }

  function fmtTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    var mm = h ? (m < 10 ? "0" + m : "" + m) : "" + m;
    return (h ? h + ":" : "") + mm + ":" + (sec < 10 ? "0" : "") + sec;
  }
  function spokenTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60, out = [];
    if (h) out.push(h + (h === 1 ? " hour" : " hours"));
    if (m) out.push(m + (m === 1 ? " minute" : " minutes"));
    out.push(sec + (sec === 1 ? " second" : " seconds"));
    return out.join(" ");
  }
  function fmtRate(r) { return (Math.round(r * 100) / 100) + "\u00d7"; }

  // Static icons (no item data), 24 x 24 viewBox, drawn in currentColor.
  var ICONS = {
    play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
    pause: '<path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" fill="currentColor"/>',
    back: '<path d="M11 6.5 5.5 12l5.5 5.5M5.5 12H19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
    fwd: '<path d="M13 6.5 18.5 12 13 17.5M18.5 12H5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
    vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="m15.5 9.5 5 5m0-5-5 5" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    fs: '<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
    fsExit: '<path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
  };
  function icon(name) {
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    s.innerHTML = ICONS[name]; // static markup above, never item text
    return s;
  }
  function setIcon(btn, name) {
    var old = btn.querySelector("svg");
    var s = icon(name);
    if (old) btn.replaceChild(s, old); else btn.insertBefore(s, btn.firstChild);
  }

  function extLink(href, text, cls) {
    var a = el("a", cls || "ms-cta", text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  /* ---------- Guarded script loader ----------
     One <script> per URL; a failed load is forgotten so the next mount can retry. `ready` is a
     check for the script's global (used when another part of the page already loaded it). */
  var scriptCache = {};
  function loadScript(src, ready, timeoutMs) {
    if (ready && ready()) return Promise.resolve();
    if (scriptCache[src]) return scriptCache[src];
    var p = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + src + '"]');
      var sc = existing || document.createElement("script");
      var done = false, poll = 0;
      var timer = setTimeout(function () { finish(new Error("timeout")); }, timeoutMs || 10000);
      function finish(err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(poll);
        sc.removeEventListener("load", onLoad);
        sc.removeEventListener("error", onError);
        if (err) {
          if (!existing && sc.parentNode) sc.parentNode.removeChild(sc);
          reject(err);
        } else resolve();
      }
      function onLoad() { finish(null); }
      function onError() { finish(new Error("error")); }
      sc.addEventListener("load", onLoad);
      sc.addEventListener("error", onError);
      if (existing) {
        // It may already have loaded (no load event will come): watch for its global instead.
        if (ready) poll = setInterval(function () { if (ready()) finish(null); }, 150);
      } else {
        sc.src = src;
        sc.async = true;
        document.head.appendChild(sc);
      }
    });
    scriptCache[src] = p;
    p.catch(function () { if (scriptCache[src] === p) delete scriptCache[src]; });
    return p;
  }

  // YouTube IFrame API: chains any existing onYouTubeIframeAPIReady and also polls for YT.Player
  // (another loader on the page may have consumed the callback).
  var ytPromise = null;
  function loadYouTubeAPI() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytPromise) return ytPromise;
    ytPromise = new Promise(function (resolve, reject) {
      var prev = window.onYouTubeIframeAPIReady, poll = 0, tries = 0;
      function ok() { clearInterval(poll); resolve(window.YT); }
      window.onYouTubeIframeAPIReady = function () {
        try { if (typeof prev === "function") prev(); } catch (_) { /* their callback */ }
        ok();
      };
      poll = setInterval(function () {
        if (window.YT && window.YT.Player) ok();
        else if (++tries > 100) { clearInterval(poll); reject(new Error("timeout")); }
      }, 150);
      loadScript(YT_API, null, 12000).catch(function (e) { clearInterval(poll); reject(e); });
    });
    ytPromise.catch(function () { ytPromise = null; });
    return ytPromise;
  }

  /* ---------- Fullscreen (with webkit prefixes) ---------- */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsEnabled() { return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled); }
  function requestFs(node) {
    try {
      if (node.requestFullscreen) { const p = node.requestFullscreen(); if (p && p.catch) p.catch(() => { /* refused (not allowed here) */ }); return p; }
      if (node.webkitRequestFullscreen) return node.webkitRequestFullscreen();
    } catch (_) { /* refused */ }
  }
  function exitFs() {
    try {
      if (document.exitFullscreen) return document.exitFullscreen();
      if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
    } catch (_) { /* not fullscreen */ }
  }

  /* =====================================================================
     mount
     ===================================================================== */
  function mount(host, item, opts) {
    if (!host || !host.appendChild) throw new Error("MacScreen.mount: host element required");
    item = item || {};
    opts = opts || {};
    var disposed = false;
    var lastStatus = null;
    var ac = typeof AbortController === "function" ? new AbortController() : null;
    var timers = [];
    var cleanups = [];

    function on(target, type, fn, options) {
      var o = options || {};
      if (ac) { o.signal = ac.signal; target.addEventListener(type, fn, o); }
      else { target.addEventListener(type, fn, o); cleanups.push(function () { target.removeEventListener(type, fn, o); }); }
    }
    function later(fn, ms) {
      var t = setTimeout(function () { if (!disposed) fn(); }, ms);
      timers.push({ t: t, i: false });
      return t;
    }
    function every(fn, ms) {
      var t = setInterval(function () { if (!disposed) fn(); }, ms);
      timers.push({ t: t, i: true });
      return t;
    }
    function status(state, reason) {
      lastStatus = { state: state, reason: reason || "" };
      if (typeof opts.onStatus === "function") { try { opts.onStatus({ state: state, reason: reason || "" }); } catch (_) { /* integrator */ } }
    }

    var kind = str(item.kind).toLowerCase();
    var brief = null;
    try { brief = window.DeskSlip && window.DeskSlip.brief ? window.DeskSlip.brief(item) : null; } catch (_) { brief = null; }
    var title = str(brief && brief.title) || str(item.title);
    var creator = str(item.creator);
    var publisher = str(item.publisher);
    var url = httpUrl(item.url);
    // Only the item's own verified notes (cleaned of reader/production notes). Never the deck of a
    // magazine story built on this source: the screen shows the source, not our summary of it.
    var description = brief ? str(brief.descriptionOwn) : "";
    var dateText = str(brief && brief.date);
    var wantSound = opts.autoplay !== false && !(navigator.userActivation && navigator.userActivation.hasBeenActive === false) &&
      !(document.visibilityState === "hidden");

    var root = el("div", "mac-screen");
    root.setAttribute("data-kind", kind || "unknown");
    if (item.id != null) root.setAttribute("data-item-id", String(item.id));
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", (title ? title + " \u2014 " : "") + "on the Mac");
    host.replaceChildren(root);

    var api = null; // the kind-specific part: { play, pause, toggle, seekBy, key(e), dispose }
    var scrollTarget = null; // posts and articles: the element the forwarded keys scroll

    // Zoom the platform embed (≈550 px wide, 15 px type) to the column, never wider than it, and
    // show a "more below" cue while the post continues under the fold.
    function fitEmbed(scroller, embed, hint) {
      function measure() {
        if (disposed) return;
        var w = scroller.clientWidth;
        if (w > 0) embed.style.setProperty("--ms-embed-zoom", Math.max(0.6, Math.min(1.25, (w - 28) / 560)).toFixed(3));
        hint.classList.toggle("is-on", scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 8);
      }
      on(scroller, "scroll", measure, { passive: true });
      if (typeof ResizeObserver === "function") {
        var ro = new ResizeObserver(measure);
        ro.observe(scroller); ro.observe(embed);
        cleanups.push(function () { ro.disconnect(); });
      } else every(measure, 500);
      later(measure, 0);
    }
    function scrollKey(e) {
      if (!scrollTarget || !e || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return false;
      var t = e.target;
      if (t && t.closest && t.closest("input, textarea, select, [contenteditable=true]")) return false;
      if ((e.key === " " || e.key === "Spacebar") && t && t.closest && t.closest("button, a") && root.contains(t)) return false;
      var h = scrollTarget.clientHeight, dy = null;
      switch (e.key) {
        case "PageDown": dy = h * 0.85; break;
        case "PageUp": dy = -h * 0.85; break;
        case " ": case "Spacebar": dy = (e.shiftKey ? -1 : 1) * h * 0.85; break;
        case "ArrowDown": dy = 80; break;
        case "Home": dy = -scrollTarget.scrollHeight; break;
        case "End": dy = scrollTarget.scrollHeight; break;
        default: return false;
      }
      scrollTarget.scrollBy({ top: dy, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      if (e.preventDefault) e.preventDefault();
      return true;
    }

    // Pick the renderer. Video kinds fall back to each other's source if theirs is missing.
    var ytId = validYouTubeId(item.youtube) || ((kind === "video" || kind === "short") ? youTubeIdFromUrl(item.url) : "");
    var filmSrc = mediaUrl(item.src);
    if (kind === "video" || kind === "short") {
      if (ytId) api = mountYouTube(ytId, kind === "short");
      else if (filmSrc) api = mountFilm(filmSrc, kind === "short");
      else if (url) {
        // Hosted elsewhere (Aeon, Vimeo…): no player of ours can play it here, so say where it plays.
        var siteName = domainOf(url);   // (not "host": that would shadow the mount host element)
        api = mountVideoError("This video plays at " + (siteName || "its publisher"), "It is hosted on " + (siteName || "another site") + ", which the screen can\u2019t play directly. It opens in a new tab; your place here is kept.", url);
      }
      else api = mountVideoError("No playable video in this edition\u2019s feed", "The item has no valid YouTube id, local file or source link.", "");
    } else if (kind === "film") {
      if (filmSrc) api = mountFilm(filmSrc, false);
      else if (ytId) api = mountYouTube(ytId, false);
      else api = mountVideoError("No film file in this edition\u2019s feed", "The item has no local video source.", url);
    } else if (kind === "x" || kind === "instagram") {
      api = mountPost(kind);
    } else {
      api = mountArticle();
    }

    /* ---------------- Article: source card for the original external article ---------------- */
    function mountArticle() {
      root.classList.add("ms-article");
      var domain = url ? domainOf(url) : "";
      var pub = publisher || domain || "the publisher";
      var card = el("article", "ms-card");
      card.setAttribute("aria-label", "Source: " + (title || pub));

      var top = el("div", "ms-card-top");
      var kick = el("div", "ms-kicker ms-label");
      kick.appendChild(el("span", "ms-index", "Src"));
      kick.appendChild(el("span", "ms-kicker-text", publisher || domain || "Original article"));
      top.appendChild(kick);
      top.appendChild(el("span", "ms-status", "Original article"));
      card.appendChild(top);

      card.appendChild(el("h1", "ms-headline", title || "Untitled article"));
      if (creator) card.appendChild(el("div", "ms-byline", "By " + creator.replace(/^by\s+/i, "")));
      if (description) card.appendChild(el("p", "ms-deck", description));

      // Foot: the meta and the note on the left, the call to action on the right (16:9 glass).
      var foot = el("div", "ms-card-foot");
      var footL = el("div", "ms-card-foot-l");
      var meta = el("div", "ms-meta");
      var mins = Math.round(Number(item.minutes) || 0);
      if (mins > 0) meta.appendChild(el("span", "", mins + " min read"));
      if (dateText) meta.appendChild(el("span", "", dateText));
      if (domain) meta.appendChild(el("span", "", domain));
      if (meta.childNodes.length) footL.appendChild(meta);

      var actions = el("div", "ms-actions");
      if (url) {
        var a = extLink(url, "Read at " + pub + " \u2197", "ms-cta");
        a.setAttribute("aria-label", "Read at " + pub + " (opens in a new tab)");
        actions.appendChild(a);
        footL.appendChild(el("p", "ms-note", "Opens the publisher\u2019s page in a new tab. Your place on the Mac is kept."));
        status("ready", "source card");
      } else {
        var miss = el("div", "ms-missing", "Source link missing from this edition\u2019s feed");
        miss.setAttribute("role", "status");
        actions.appendChild(miss);
        status("missing", "item.url is empty or not http(s)");
      }
      foot.appendChild(footL);
      foot.appendChild(actions);
      card.appendChild(foot);
      root.appendChild(card);
      scrollTarget = root;
      return {};
    }

    /* ---------------- X / Instagram official embeds ---------------- */
    function mountPost(which) {
      var isX = which === "x";
      var label = isX ? "X" : "Instagram";
      var openText = isX ? "Open the post on X \u2197" : "Open on Instagram \u2197";
      root.classList.add("ms-post");

      // Left column: who posted it, when, the embed's state and the direct-source action (always
      // there, so the post is one click away whatever the embed does). Right column: the embed.
      var head = el("div", "ms-post-head");
      var left = el("div", "ms-post-head-l");
      var kick = el("div", "ms-kicker ms-label");
      kick.appendChild(el("span", "ms-index", isX ? "X" : "IG"));
      var xs = isX ? xStatus(url) : null;
      var handle = (brief && brief.handle) || (/^@/.test(creator) ? creator : "") || (xs && xs.user ? "@" + xs.user : "");
      var who = creator && creator !== handle && !/^(X|Instagram)$/i.test(creator) ? creator : "";
      kick.appendChild(el("span", "ms-kicker-text", "Post on " + label));
      left.appendChild(kick);
      if (who) left.appendChild(el("div", "ms-post-who", who));
      if (handle) left.appendChild(el("div", "ms-post-handle", handle));
      if (dateText) left.appendChild(el("div", "ms-post-date ms-mono", dateText));
      var line = el("div", "ms-status", label + " \u00b7 loading embed");
      line.setAttribute("role", "status");
      line.setAttribute("aria-live", "polite");
      left.appendChild(line);
      head.appendChild(left);
      if (url) {
        var open = extLink(url, openText, "ms-cta ms-cta--small ms-post-open");
        open.setAttribute("aria-label", openText.replace(" \u2197", "") + " (opens in a new tab)");
        head.appendChild(open);
        head.appendChild(el("p", "ms-note", "Opens " + (domainOf(url) || label) + " in a new tab. Your place on the Mac is kept."));
      }
      root.appendChild(head);

      var scroller = el("div", "ms-post-scroll");
      scroller.tabIndex = 0; // keyboard scrolling
      scroller.setAttribute("aria-label", label + " post" + (handle ? " by " + handle : ""));
      var embed = el("div", "ms-embed");
      var loading = el("div", "ms-loading", "Loading the " + label + " embed\u2026");
      scroller.appendChild(loading);
      scroller.appendChild(embed);
      var moreHint = el("div", "ms-more", "More below \u2193");
      moreHint.setAttribute("aria-hidden", "true");
      var postCol = el("div", "ms-post-col");
      postCol.appendChild(scroller);
      postCol.appendChild(moreHint);
      root.appendChild(postCol);
      fitEmbed(scroller, embed, moreHint);
      scrollTarget = scroller;

      var settled = false;
      function setLine(text, bad) {
        line.textContent = label + " \u00b7 " + text;
        if (bad) line.setAttribute("data-tone", "bad"); else line.removeAttribute("data-tone");
      }
      function succeed() {
        if (settled || disposed) return;
        settled = true;
        if (loading.parentNode) loading.parentNode.removeChild(loading);
        setLine("live embed");
        status("ready", label + " embed rendered");
      }
      // state: missing | invalid | blocked | empty
      function fail(state, reason) {
        if (settled || disposed) return;
        settled = true;
        embed.replaceChildren();
        if (loading.parentNode) loading.parentNode.removeChild(loading);
        setLine("failed: " + reason, true);
        status(state, reason);
        var card = el("div", "ms-fallback");
        card.setAttribute("role", "group");
        card.setAttribute("aria-label", "Post details");
        if (handle) card.appendChild(el("div", "ms-fallback-handle", handle));
        card.appendChild(el("p", "ms-fallback-text", title || (isX ? "A post on X" : "A post on Instagram")));
        if (description && description !== title) card.appendChild(el("p", "ms-fallback-desc", description));
        var why = el("div", "ms-status", reason);
        why.setAttribute("data-tone", "bad");
        card.appendChild(why);
        if (url) {
          var a = extLink(url, openText, "ms-cta");
          a.setAttribute("aria-label", openText.replace(" \u2197", "") + " (opens in a new tab)");
          card.appendChild(a);
        } else {
          card.appendChild(el("div", "ms-missing", "Post link missing from this edition\u2019s feed"));
        }
        scroller.appendChild(card);
      }

      // (a) missing url
      if (!str(item.url)) { fail("missing", "missing url"); return {}; }
      if (!url) { fail("invalid", "invalid url (not http/https)"); return {}; }

      if (isX) {
        // (b) invalid / unsupported url: no status id
        if (!xs) { fail("invalid", "unsupported url (no status id)"); return {}; }
        status("loading", "loading X widgets.js");
        var xTimer = later(function () { fail("empty", "embed timed out after 8 s (deleted, protected or blocked post?)"); }, EMBED_TIMEOUT);
        loadScript(X_WIDGETS, function () { return !!(window.twttr && window.twttr.widgets && window.twttr.widgets.createTweet); }, EMBED_TIMEOUT)
          .then(function () {
            if (disposed || settled) return;
            var go = function () {
              if (disposed || settled) return;
              var tw = window.twttr;
              if (!tw || !tw.widgets || typeof tw.widgets.createTweet !== "function") {
                clearTimeout(xTimer);
                fail("blocked", "script loaded but the X widget API is missing (blocked by an extension?)");
                return;
              }
              tw.widgets.createTweet(xs.id, embed, { theme: "light", dnt: true, align: "center", width: 550, conversation: "none" })
                .then(function (node) {
                  clearTimeout(xTimer);
                  if (node) succeed();
                  else fail("empty", "embed returned nothing (deleted or protected post)");
                }, function () {
                  clearTimeout(xTimer);
                  fail("empty", "embed returned an error");
                });
            };
            if (window.twttr && typeof window.twttr.ready === "function") window.twttr.ready(go); else go();
          }, function (e) {
            clearTimeout(xTimer);
            fail("blocked", e && e.message === "timeout"
              ? "script load timed out (network or extension)"
              : "script load failed (blocked by network or extension)");
          });
      } else {
        var permalink = instagramPermalink(url);
        if (!permalink) { fail("invalid", "unsupported url (not a post, reel or tv link)"); return {}; }
        status("loading", "loading Instagram embed.js");
        var bq = el("blockquote", "instagram-media");
        bq.setAttribute("data-instgrm-permalink", permalink + "?utm_source=ig_embed");
        bq.setAttribute("data-instgrm-version", "14");
        bq.style.background = "#FFF";
        bq.style.border = "0";
        bq.style.margin = "0 auto";
        bq.style.maxWidth = "540px";
        bq.style.minWidth = "326px";
        bq.style.width = "100%";
        var bqa = el("a", "", "View this post on Instagram");
        bqa.href = permalink;
        bqa.target = "_blank";
        bqa.rel = "noopener noreferrer";
        bq.appendChild(bqa);
        embed.appendChild(bq);

        var igTimer = later(function () { fail("empty", "embed timed out after 8 s (deleted, private or blocked post?)"); }, EMBED_TIMEOUT);
        // embed.js inserts a hidden, zero-height iframe next to the blockquote and only reveals it
        // (gives it a height and drops the blockquote) once the post inside has measured itself. A
        // missing post never gets there, so success = the iframe is revealed; otherwise the 8 s
        // timeout reports it. (An iframe "load" alone is not enough: it fires for missing posts too.)
        var watchIframe = function () {
          var f = embed.querySelector("iframe");
          if (!f) return false;
          if (f.getAttribute("data-ms-watch")) return true;
          f.setAttribute("data-ms-watch", "1");
          f.setAttribute("title", "Instagram post" + (handle ? " by " + handle : ""));
          var shown = every(function () {
            var revealed = f.offsetHeight > 40 || !embed.querySelector("blockquote");
            if (revealed) { clearInterval(shown); clearTimeout(igTimer); succeed(); }
            if (settled) clearInterval(shown);
          }, 250);
          return true;
        };
        var mo = new MutationObserver(function () { if (watchIframe() && mo) { mo.disconnect(); } });
        mo.observe(embed, { childList: true, subtree: true });
        cleanups.push(function () { mo.disconnect(); });
        loadScript(IG_EMBED, function () { return !!(window.instgrm && window.instgrm.Embeds); }, EMBED_TIMEOUT)
          .then(function () {
            if (disposed || settled) return;
            if (!window.instgrm || !window.instgrm.Embeds || typeof window.instgrm.Embeds.process !== "function") {
              clearTimeout(igTimer);
              fail("blocked", "script loaded but the Instagram embed API is missing (blocked by an extension?)");
              return;
            }
            try { window.instgrm.Embeds.process(); } catch (_) { /* reported by the timeout */ }
          }, function (e) {
            clearTimeout(igTimer);
            fail("blocked", e && e.message === "timeout"
              ? "script load timed out (network or extension)"
              : "script load failed (blocked by network or extension)");
          });
      }
      return {};
    }

    /* ---------------- Video shell: header, stage, control bar ---------------- */
    // protectedPlayer: a provider's player (YouTube). Nothing of ours may cover it, so the title
    // band and the control bar sit beside it instead of over it, and there is no click layer.
    function videoShell(isShort, badge, protectedPlayer, sourceLink, sourceText) {
      root.classList.add("ms-video");
      if (isShort) root.classList.add("ms-short");
      if (protectedPlayer) root.classList.add("ms-protected");
      var head = el("div", "ms-vhead");
      head.appendChild(el("span", "ms-index", badge));
      head.appendChild(el("div", "ms-vhead-title", title || "Untitled"));
      var by = creator || publisher;
      if (by) head.appendChild(el("div", "ms-vhead-by ms-label", by));
      if (sourceLink) {
        var sl = extLink(sourceLink, sourceText, "ms-vhead-src");
        sl.setAttribute("aria-label", sourceText.replace(" \u2197", "") + " (opens in a new tab)");
        head.appendChild(sl);
      }
      root.appendChild(head);
      var stage = el("div", "ms-stage");
      var frame = el("div", "ms-frame");
      stage.appendChild(frame);
      if (!protectedPlayer) {
        // Our own file only: a transparent layer over the picture takes clicks (play/pause) and
        // pointer movement (wakes the hidden controls). The same actions are real buttons.
        var hit = el("div", "ms-hit");
        hit.setAttribute("aria-hidden", "true");
        on(hit, "click", function () { ctl.toggle(); });
        on(hit, "dblclick", function () { if (fsEnabled()) { if (fsElement() === root) exitFs(); else requestFs(root); } });
        stage.appendChild(hit);
      }
      root.insertBefore(stage, head);
      return { stage: stage, frame: frame };
    }

    // Covers the whole glass (not just the stage, which is narrow for vertical video).
    function showVideoMessage(stage, heading, detail, link, linkText) {
      var old = root.querySelector(".ms-vmsg");
      if (old) old.parentNode.removeChild(old);
      var box = el("div", "ms-vmsg");
      box.setAttribute("role", "alert");
      box.appendChild(el("span", "ms-index", "!"));
      box.appendChild(el("h2", "", heading));
      if (detail) box.appendChild(el("p", "", detail));
      if (link) {
        var a = extLink(link, linkText, "ms-cta");
        a.setAttribute("aria-label", linkText.replace(" \u2197", "") + " (opens in a new tab)");
        box.appendChild(a);
        box.appendChild(el("p", "ms-note", "Opens in a new tab. Your place on the Mac is kept."));
      }
      root.appendChild(box);
    }

    function mountVideoError(heading, detail, link) {
      var shell = videoShell(kind === "short", kind === "film" ? "Film" : kind === "short" ? "Short" : "Video");
      showVideoMessage(shell.stage, heading, detail, link, "Open the source \u2197");
      status("missing", detail);
      return {};
    }

    /* Control bar. `ad` is a small adapter over the provider:
       { isReady, isPaused, play, pause, time, duration, buffered (0..1), seek(t), rates, rate, setRate,
         volume (0..100), setVolume, isMuted, setMuted, ccAvailable, ccOn, setCC, fullscreenFallback? } */
    function controlBar(ad) {
      var bar = el("div", "ms-bar");
      bar.setAttribute("role", "group");
      bar.setAttribute("aria-label", "Video controls");
      bar.setAttribute("aria-disabled", "true");

      var seekRow = el("div", "ms-seekrow");
      var tCur = el("span", "ms-time", "0:00");
      tCur.setAttribute("aria-hidden", "true");
      var seek = el("input", "ms-range ms-range--seek");
      seek.type = "range"; seek.min = "0"; seek.max = "1000"; seek.step = "1"; seek.value = "0";
      seek.setAttribute("aria-label", "Seek");
      seek.setAttribute("aria-valuetext", "0 seconds of unknown length");
      var tDur = el("span", "ms-time", "0:00");
      tDur.setAttribute("aria-hidden", "true");
      seekRow.appendChild(tCur); seekRow.appendChild(seek); seekRow.appendChild(tDur);

      function btn(cls, labelText, iconName, text) {
        var b = el("button", "ms-btn " + (cls || ""));
        b.type = "button";
        b.setAttribute("aria-label", labelText);
        if (iconName) b.appendChild(icon(iconName));
        if (text) b.appendChild(el("span", "", text));
        return b;
      }
      var row = el("div", "ms-btnrow");
      var bPlay = btn("ms-btn--play", "Play", "play");
      var bBack = btn("", "Back 10 seconds", "back", "10");
      var bFwd = btn("", "Forward 10 seconds", "fwd", "10");
      var bRate = btn("ms-btn--rate", "Playback speed 1\u00d7", null, "1\u00d7");
      var bMute = btn("", "Mute", "vol");
      bMute.setAttribute("aria-pressed", "false");
      var vol = el("input", "ms-range ms-range--vol");
      vol.type = "range"; vol.min = "0"; vol.max = "100"; vol.step = "1"; vol.value = "100";
      vol.setAttribute("aria-label", "Volume");
      vol.setAttribute("aria-valuetext", "100%");
      var bCC = btn("", "Captions", null, "CC");
      bCC.setAttribute("aria-pressed", "false");
      bCC.hidden = true; // shown only once the provider is ready and says captions may exist
      var bFs = btn("", "Full screen", "fs");
      bFs.setAttribute("aria-pressed", "false");
      var bExp = btn("ms-btn--expand", "Expand", null, "Expand");
      bExp.setAttribute("aria-pressed", "false");
      if (typeof opts.onExpandRequest !== "function") bExp.hidden = true;

      [bPlay, bBack, bFwd, bRate].forEach(function (b) { row.appendChild(b); });
      row.appendChild(el("span", "ms-spacer"));
      [bMute, vol, bCC, bFs, bExp].forEach(function (b) { row.appendChild(b); });
      bar.appendChild(seekRow);
      bar.appendChild(row);

      var scrubbing = false;
      on(bPlay, "click", function () { ctl.toggle(); });
      on(bBack, "click", function () { ctl.seekBy(-10); });
      on(bFwd, "click", function () { ctl.seekBy(10); });
      on(bRate, "click", function () {
        var rs = ad.rates(); if (!rs || !rs.length) return;
        var cur = ad.rate(), i = rs.indexOf(cur);
        if (i < 0) { i = 0; while (i < rs.length - 1 && rs[i] <= cur) i++; i--; }
        ad.setRate(rs[(i + 1) % rs.length]);
        later(update, 60);
      });
      on(bMute, "click", function () { toggleMute(); });
      on(vol, "input", function () {
        var v = Number(vol.value);
        ad.setVolume(v);
        if (v > 0 && ad.isMuted()) ad.setMuted(false);
        if (v === 0) ad.setMuted(true);
        update();
      });
      on(bCC, "click", function () { toggleCC(); });
      on(bFs, "click", function () { toggleFs(); });
      on(bExp, "click", function () { try { opts.onExpandRequest(); } catch (_) { /* integrator */ } });
      on(seek, "pointerdown", function () { scrubbing = true; });
      on(seek, "input", function () {
        scrubbing = true;
        var d = ad.duration();
        var t = d * Number(seek.value) / 1000;
        tCur.textContent = fmtTime(t);
        seek.style.setProperty("--ms-prog", (Number(seek.value) / 10) + "%");
      });
      on(seek, "change", function () {
        var d = ad.duration();
        if (d > 0) ad.seek(d * Number(seek.value) / 1000);
        scrubbing = false;
        later(update, 80);
      });
      on(seek, "pointerup", function () { later(function () { scrubbing = false; }, 120); });
      on(seek, "blur", function () { scrubbing = false; });
      on(root, "fullscreenchange", update);
      on(root, "webkitfullscreenchange", update);

      // Controls sit over the picture inside the glass's safe area and fade out while playing;
      // any pointer movement, focus or forwarded key brings them back.
      var idleTimer = 0;
      function wake() {
        root.classList.remove("ms-idle");
        clearTimeout(idleTimer);
        idleTimer = later(goIdle, 2800);
      }
      function goIdle() {
        var a = document.activeElement;
        if (!ad.isReady() || ad.isPaused() || scrubbing) return;
        if (a && a !== document.body && root.contains(a) && a.closest && a.closest(".ms-bar")) { idleTimer = later(goIdle, 2800); return; }
        root.classList.add("ms-idle");
      }
      on(root, "pointermove", wake);
      on(root, "pointerdown", wake);
      on(root, "focusin", wake);
      wake();

      function toggleMute() { ad.setMuted(!ad.isMuted()); if (!ad.isMuted() && ad.volume() === 0) ad.setVolume(60); later(update, 40); update(); }
      function toggleCC() { if (bCC.hidden) return false; ad.setCC(!ad.ccOn()); later(update, 60); update(); return true; }
      function toggleFs() {
        if (fsElement() === root) exitFs();
        else if (fsEnabled()) requestFs(root);
        else if (ad.fullscreenFallback) ad.fullscreenFallback();
        later(update, 120);
      }

      function update() {
        if (disposed) return;
        var ready = ad.isReady();
        bar.setAttribute("aria-disabled", ready ? "false" : "true");
        var paused = ad.isPaused();
        if (paused && root.classList.contains("ms-idle")) root.classList.remove("ms-idle");
        bPlay.setAttribute("aria-label", paused ? "Play" : "Pause");
        setIcon(bPlay, paused ? "play" : "pause");
        var d = ad.duration(), t = ad.time();
        if (!scrubbing) {
          var p = d > 0 ? Math.min(1, t / d) : 0;
          seek.value = String(Math.round(p * 1000));
          seek.style.setProperty("--ms-prog", (p * 100).toFixed(2) + "%");
          tCur.textContent = fmtTime(t);
        }
        seek.style.setProperty("--ms-buf", (Math.max(0, Math.min(1, ad.buffered())) * 100).toFixed(2) + "%");
        tDur.textContent = d > 0 ? fmtTime(d) : "--:--";
        seek.setAttribute("aria-valuetext", spokenTime(t) + (d > 0 ? " of " + spokenTime(d) : ""));
        var r = ad.rate();
        bRate.lastChild.textContent = fmtRate(r);
        bRate.setAttribute("aria-label", "Playback speed " + fmtRate(r) + ", change speed");
        var rs = ad.rates();
        bRate.hidden = !rs || rs.length < 2;
        var muted = ad.isMuted(), v = muted ? 0 : Math.round(ad.volume());
        bMute.setAttribute("aria-pressed", muted ? "true" : "false");
        bMute.setAttribute("aria-label", muted ? "Unmute" : "Mute");
        setIcon(bMute, muted ? "mute" : "vol");
        if (document.activeElement !== vol) vol.value = String(v);
        vol.setAttribute("aria-valuetext", (muted ? "Muted, " : "") + Math.round(ad.volume()) + "%");
        bCC.hidden = !(ready && ad.ccAvailable());
        bCC.setAttribute("aria-pressed", ad.ccOn() ? "true" : "false");
        bCC.setAttribute("aria-label", ad.ccOn() ? "Captions on" : "Captions off");
        var fs = fsElement() === root;
        bFs.setAttribute("aria-pressed", fs ? "true" : "false");
        bFs.setAttribute("aria-label", fs ? "Exit full screen" : "Full screen");
        setIcon(bFs, fs ? "fsExit" : "fs");
        bFs.hidden = !fsEnabled() && !ad.fullscreenFallback;
        var ex = root.classList.contains("is-expanded");
        bExp.setAttribute("aria-pressed", ex ? "true" : "false");
        bExp.lastChild.textContent = ex ? "Collapse" : "Expand";
        bExp.setAttribute("aria-label", ex ? "Collapse the screen" : "Expand the screen");
      }

      // Keys forwarded by the integrator (video kinds only).
      function key(e) {
        if (!e || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return false;
        var tgt = e.target;
        // Leave text fields alone; leave Space/Enter to a focused button so it isn't toggled twice.
        if (tgt && tgt.closest && tgt.closest("input[type=text], input[type=search], textarea, [contenteditable=true], select")) return false;
        var k = e.key, lower = k && k.length === 1 ? k.toLowerCase() : k;
        if ((k === " " || k === "Spacebar") && tgt && tgt.closest && tgt.closest("button, a") && root.contains(tgt)) return false;
        if (tgt === seek && (k === "ArrowLeft" || k === "ArrowRight")) { /* fall through: our ±10 s */ }
        var done = true;
        switch (lower) {
          case " ": case "Spacebar": case "k": ctl.toggle(); break;
          case "j": case "ArrowLeft": ctl.seekBy(-10); break;
          case "l": case "ArrowRight": ctl.seekBy(10); break;
          case "f": toggleFs(); break;
          case "c": done = toggleCC(); break;
          case "m": toggleMute(); break;
          default: done = false;
        }
        if (done && e.preventDefault) e.preventDefault();
        if (done) wake();
        return done;
      }

      return { el: bar, update: update, key: key };
    }

    // The "press Play" cue. Over our own film it sits on the picture; beside a provider's player
    // (YouTube) it goes in the title band / left pillar, never over the iframe.
    function bigPlay(stage, onClick) {
      var prot = root.classList.contains("ms-protected");
      var b = el("button", prot ? "ms-bigplay ms-bigplay--inline" : "ms-bigplay");
      b.type = "button";
      b.setAttribute("aria-label", "Play video");
      b.appendChild(icon("play"));
      b.appendChild(el("span", "ms-label", "Play"));
      b.hidden = true;
      on(b, "click", onClick);
      var head = prot && root.querySelector(".ms-vhead");
      if (head) head.insertBefore(b, head.querySelector(".ms-vhead-src")); else stage.appendChild(b);
      return b;
    }

    /* ---------------- YouTube (IFrame Player API) ---------------- */
    function mountYouTube(id, isShort) {
      var watchUrl = "https://www.youtube.com/" + (isShort ? "shorts/" : "watch?v=") + id;
      var shell = videoShell(isShort, isShort ? "Short" : "Video", true, watchUrl, "YouTube \u2197");
      var poster = mediaUrl(item.poster) || "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
      var posterEl = el("div", "ms-frame-poster");
      posterEl.style.backgroundImage = "url(\"" + poster.replace(/["\\\n\r]/g, "") + "\")";
      shell.frame.appendChild(posterEl);
      var loadingEl = el("div", "ms-vloading", "Loading video\u2026");
      shell.stage.appendChild(loadingEl);

      var player = null, ready = false, failed = false, endedFired = false;
      var ccWanted = false, ccLoaded = false, ccKnownEmpty = false, startedOnce = false;
      function P(fn, dflt) { try { return player && typeof player[fn] === "function" ? player[fn]() : dflt; } catch (_) { return dflt; } }
      function state() { return P("getPlayerState", -1); }

      var ad = {
        isReady: function () { return ready && !failed; },
        isPaused: function () { var s = state(); return !(s === 1 || s === 3); },
        play: function () { if (ready) { try { player.playVideo(); } catch (_) {} } },
        pause: function () { if (ready) { try { player.pauseVideo(); } catch (_) {} } },
        time: function () { return Number(P("getCurrentTime", 0)) || 0; },
        duration: function () { return Number(P("getDuration", 0)) || Number(item.duration) || 0; },
        buffered: function () { return Number(P("getVideoLoadedFraction", 0)) || 0; },
        seek: function (t) { if (ready) { try { player.seekTo(Math.max(0, t), true); } catch (_) {} } },
        rates: function () { var r = P("getAvailablePlaybackRates", null); return r && r.length ? r : [1]; },
        rate: function () { return Number(P("getPlaybackRate", 1)) || 1; },
        setRate: function (r) { if (ready) { try { player.setPlaybackRate(r); } catch (_) {} } },
        volume: function () { return Number(P("getVolume", 100)); },
        setVolume: function (v) { if (ready) { try { player.setVolume(Math.max(0, Math.min(100, v))); } catch (_) {} } },
        isMuted: function () { return !!P("isMuted", false); },
        setMuted: function (m) { if (ready) { try { if (m) player.mute(); else player.unMute(); } catch (_) {} } },
        ccAvailable: function () { return ready && !ccKnownEmpty; },
        ccOn: function () { return ccWanted && ccLoaded; },
        setCC: function (onOff) { setCaptions(onOff); },
      };

      /* Captions. NOTE: this uses the IFrame player's captions module (loadModule / setOption /
         getOption / unloadModule). It is NOT part of YouTube's documented IFrame API and may change
         or stop working without notice; every call is wrapped so a change only hides the button. */
      function captionTracks() {
        try { var t = player.getOption("captions", "tracklist"); return Array.isArray(t) ? t : null; } catch (_) { return null; }
      }
      function setCaptions(onOff) {
        if (!ready || failed) return;
        ccWanted = !!onOff;
        try {
          if (ccWanted) {
            player.loadModule("captions");
            ccLoaded = true;
            player.setOption("captions", "track", { languageCode: "en" });
            later(function () {
              var list = captionTracks();
              if (list && list.length === 0) {
                // The module loaded but the video has no caption tracks: hide the button.
                ccKnownEmpty = true; ccWanted = false; ccLoaded = false;
                try { player.unloadModule("captions"); } catch (_) {}
              } else if (list && list.length && !list.some(function (t) { return t && t.languageCode === "en"; })) {
                // No English track: fall back to the first one offered.
                try { player.setOption("captions", "track", { languageCode: list[0].languageCode }); } catch (_) {}
              }
              bar.update();
            }, 1500);
          } else {
            player.unloadModule("captions");
            ccLoaded = false;
          }
        } catch (_) {
          ccKnownEmpty = true; ccWanted = false; ccLoaded = false;
        }
        bar.update();
      }

      var bp = bigPlay(shell.stage, function () { bp.hidden = true; ad.setMuted(false); ad.play(); });
      var bar = controlBar(ad);
      root.appendChild(bar.el);

      function fail(code) {
        failed = true;
        var detail;
        switch (code) {
          case 2: detail = "The video id in this edition\u2019s feed was rejected by YouTube."; break;
          case 5: detail = "The YouTube player hit a playback error."; break;
          case 100: detail = "This video was removed or made private."; break;
          case 101: case 150: detail = "The owner doesn\u2019t allow this video to play outside YouTube."; break;
          case 153: detail = "YouTube refused the embed (the page\u2019s referrer was not sent)."; break;
          case "script": detail = "The YouTube player could not load (blocked by network or an extension)."; break;
          default: detail = "YouTube reported an error" + (code != null ? " (" + code + ")" : "") + ".";
        }
        bp.hidden = true;
        if (loadingEl.parentNode) loadingEl.parentNode.removeChild(loadingEl);
        showVideoMessage(shell.stage, "This video can\u2019t play on the Mac", detail, watchUrl, "Watch on YouTube \u2197");
        bar.el.hidden = true;
        status("error", detail);
      }

      status("loading", "loading the YouTube IFrame API");
      loadYouTubeAPI().then(function (YT) {
        if (disposed) return;
        var target = el("div");
        shell.frame.appendChild(target);
        player = new YT.Player(target, {
          host: YT_HOST,
          videoId: id,
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: wantSound ? 1 : 0,
            controls: 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            iv_load_policy: 3,
            cc_load_policy: 0,
            enablejsapi: 1,
            origin: location.origin,
          },
          events: {
            onReady: function () {
              if (disposed) return;
              ready = true;
              if (loadingEl.parentNode) loadingEl.parentNode.removeChild(loadingEl);
              try {
                var f = player.getIframe();
                f.setAttribute("title", "YouTube video player" + (title ? ": " + title : ""));
                f.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
              } catch (_) {}
              // Loaded by a user gesture (the Load press): start with sound. Without one (a direct
              // link, a hidden tab) nothing plays until Play. If the browser blocks it anyway, the
              // state never reaches playing and the big play button appears.
              if (!wantSound) { bp.hidden = false; status("ready", "waiting for play"); bar.update(); return; }
              try { player.unMute(); player.setVolume(100); player.playVideo(); } catch (_) {}
              later(function () {
                if (failed) return;
                var s = state();
                if (s !== 1 && s !== 3 && s !== 0) { bp.hidden = false; status("ready", "autoplay blocked; waiting for play"); }
              }, 2500);
              status("ready", "YouTube player ready");
              bar.update();
            },
            onStateChange: function (e) {
              if (disposed) return;
              var s = e && e.data;
              if (s === 1) {
                bp.hidden = true;
                endedFired = false;
                if (posterEl.parentNode) posterEl.parentNode.removeChild(posterEl);
                if (!startedOnce) { startedOnce = true; status("playing", ""); }
              }
              if (s === 0 && !endedFired) {
                endedFired = true;
                if (typeof opts.onEnded === "function") { try { opts.onEnded(); } catch (_) {} }
              }
              bar.update();
            },
            onPlaybackRateChange: function () { bar.update(); },
            onError: function (e) { if (!disposed) fail(e && e.data); },
          },
        });
      }, function () { if (!disposed) fail("script"); });

      every(bar.update, TICK_MS);
      bar.update();

      return {
        play: function () { bp.hidden = true; ad.play(); },
        pause: function () { ad.pause(); },
        toggle: function () { if (ad.isPaused()) { bp.hidden = true; ad.play(); } else ad.pause(); },
        seekBy: function (s) { var d = ad.duration(), t = ad.time() + s; ad.seek(d > 0 ? Math.min(t, d - 0.25) : t); later(bar.update, 60); },
        key: function (e) { return failed ? false : bar.key(e); },
        dispose: function () {
          try { if (player && typeof player.stopVideo === "function") player.stopVideo(); } catch (_) {}
          try { if (player && typeof player.destroy === "function") player.destroy(); } catch (_) {}
          player = null;
        },
      };
    }

    /* ---------------- Film: local mp4 in HTML5 <video> ---------------- */
    function mountFilm(src, isShort) {
      var shell = videoShell(isShort, isShort ? "Short" : "Film", false, url, "Source \u2197");
      var v = document.createElement("video");
      v.preload = "auto";
      v.playsInline = true;
      v.setAttribute("playsinline", "");
      v.setAttribute("aria-label", title ? "Film: " + title : "Film");
      var poster = mediaUrl(item.poster);
      if (poster) v.poster = poster;
      v.src = src;
      // Optional same-origin WebVTT captions (item.captions); the CC button appears only if a
      // subtitles/captions track exists.
      var capSrc = mediaUrl(item.captions);
      if (capSrc && /\.vtt(\?|#|$)/i.test(capSrc)) {
        var tr = document.createElement("track");
        tr.kind = "captions"; tr.srclang = str(item.captionsLang) || "en"; tr.label = "Captions"; tr.src = capSrc;
        v.appendChild(tr);
      }
      shell.frame.appendChild(v);

      var failed = false, metaReady = false, endedFired = false;
      function track() {
        var tt = v.textTracks, best = null;
        if (!tt || !tt.length) return null;
        for (var i = 0; i < tt.length; i++) {
          var t = tt[i];
          if (t.kind !== "subtitles" && t.kind !== "captions") continue;
          if (!best || (/^en/i.test(t.language) && !/^en/i.test(best.language))) best = t;
        }
        return best;
      }
      var ad = {
        isReady: function () { return metaReady && !failed; },
        isPaused: function () { return v.paused || v.ended; },
        play: function () {
          var p = v.play();
          if (p && p.catch) p.catch(function () { if (!disposed) bp.hidden = false; });
        },
        pause: function () { v.pause(); },
        time: function () { return v.currentTime || 0; },
        duration: function () { return isFinite(v.duration) ? v.duration : (Number(item.duration) || 0); },
        buffered: function () {
          var b = v.buffered, d = v.duration;
          if (!b || !b.length || !(d > 0)) return 0;
          for (var i = 0; i < b.length; i++) if (b.start(i) <= v.currentTime + 0.5 && b.end(i) >= v.currentTime) return b.end(i) / d;
          return b.end(b.length - 1) / d;
        },
        seek: function (t) { try { v.currentTime = Math.max(0, t); } catch (_) {} },
        rates: function () { return HTML5_RATES; },
        rate: function () { return v.playbackRate || 1; },
        setRate: function (r) { v.playbackRate = r; },
        volume: function () { return Math.round(v.volume * 100); },
        setVolume: function (x) { v.volume = Math.max(0, Math.min(100, x)) / 100; },
        isMuted: function () { return v.muted; },
        setMuted: function (m) { v.muted = !!m; },
        ccAvailable: function () { return !!track(); },
        ccOn: function () { var t = track(); return !!t && t.mode === "showing"; },
        setCC: function (onOff) {
          var tt = v.textTracks, want = track();
          for (var i = 0; tt && i < tt.length; i++) tt[i].mode = "disabled";
          if (onOff && want) want.mode = "showing";
        },
        // iOS Safari has no element fullscreen: fall back to the video's native fullscreen.
        fullscreenFallback: typeof v.webkitEnterFullscreen === "function" ? function () { try { v.webkitEnterFullscreen(); } catch (_) {} } : null,
      };
      var bp = bigPlay(shell.stage, function () { bp.hidden = true; ad.play(); });
      var bar = controlBar(ad);
      root.appendChild(bar.el);

      on(v, "loadedmetadata", function () {
        metaReady = true;
        // The file's own aspect ratio (portrait films are pillarboxed like Shorts).
        if (v.videoWidth > 0 && v.videoHeight > 0) {
          var ar = v.videoWidth / v.videoHeight;
          shell.frame.style.setProperty("--ms-ar", ar.toFixed(4));
          root.classList.toggle("ms-short", ar < 0.9);
        }
        status("ready", "film ready"); bar.update();
      });
      on(v, "play", function () { bp.hidden = true; endedFired = false; bar.update(); });
      on(v, "pause", bar.update);
      on(v, "ratechange", bar.update);
      on(v, "volumechange", bar.update);
      on(v, "ended", function () {
        bar.update();
        if (!endedFired) { endedFired = true; if (typeof opts.onEnded === "function") { try { opts.onEnded(); } catch (_) {} } }
      });
      on(v, "error", function () {
        if (disposed) return;
        failed = true;
        bp.hidden = true;
        bar.el.hidden = true;
        var err = v.error, code = err && err.code;
        var detail = code === 4 ? "The film file is missing or in a format this browser can\u2019t play." :
          code === 2 ? "A network error stopped the film from loading." :
          code === 3 ? "The film file is damaged and could not be decoded." : "The film could not be played.";
        showVideoMessage(shell.stage, "This film can\u2019t play on the Mac", detail, url, "Open the source \u2197");
        status("error", detail);
      });

      status("loading", "loading film");
      if (wantSound) ad.play(); else bp.hidden = false;
      every(bar.update, TICK_MS);
      bar.update();

      return {
        play: function () { bp.hidden = true; ad.play(); },
        pause: function () { v.pause(); },
        toggle: function () { if (ad.isPaused()) { bp.hidden = true; ad.play(); } else v.pause(); },
        seekBy: function (s) { var d = ad.duration(), t = v.currentTime + s; ad.seek(d > 0 ? Math.min(t, d) : t); bar.update(); },
        key: function (e) { return failed ? false : bar.key(e); },
        dispose: function () {
          try { v.pause(); } catch (_) {}
          v.removeAttribute("src");
          try { v.load(); } catch (_) {}
        },
      };
    }

    /* ---------------- Controller ---------------- */
    var ctl = {
      kind: kind,
      play: function () { if (!disposed && api.play) api.play(); },
      pause: function () { if (!disposed && api.pause) api.pause(); },
      toggle: function () { if (!disposed && api.toggle) api.toggle(); },
      seekBy: function (sec) { if (!disposed && api.seekBy) api.seekBy(Number(sec) || 0); },
      setExpanded: function (b) {
        if (disposed) return;
        root.classList.toggle("is-expanded", !!b);
      },
      handleKey: function (e) {
        if (disposed) return false;
        if (api.key) return !!api.key(e);
        return scrollKey(e);
      },
      status: function () { return lastStatus; },
      dispose: function () {
        if (disposed) return;
        if (fsElement() === root) exitFs();
        try { if (api.dispose) api.dispose(); } catch (_) {}
        disposed = true;
        timers.forEach(function (t) { if (t.i) clearInterval(t.t); else clearTimeout(t.t); });
        timers.length = 0;
        if (ac) ac.abort();
        cleanups.forEach(function (fn) { try { fn(); } catch (_) {} });
        cleanups.length = 0;
        host.replaceChildren();
      },
    };
    return ctl;
  }

  window.MacScreen = { mount: mount, version: "1.0.0" };
})();
