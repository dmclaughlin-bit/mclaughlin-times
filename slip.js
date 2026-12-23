/* slip.js: the printed paper that tells you what the selected disk holds.
 *
 * Three printed layouts share one data pipeline (see docs/discovery-contract.md):
 *   'a'  Floating Editorial Slip      cream sheet, newspaper type, monochrome photo
 *   'b'  Physical Archive             an index card that belongs to its disk (catalogue no., tape echo)
 *   'c'  Cinematic Editorial Preview  a larger sheet led by a big colour photograph
 *
 *   DeskSlip.dims                          {a:{w,l}, b:{w,l}, c:{w,l}} paper sizes in metres
 *   DeskSlip.PX_PER_M                      texture resolution (pixels per metre of paper)
 *   DeskSlip.surface(layout)               → { layout, canvas, width, height, version, currentId,
 *                                              show(item, {index, total}), redraw(), onupdate }
 *                                            an independent printed face; call as often as needed
 *   DeskSlip.brief(item)                   the verified copy printed for an item (see below)
 *   DeskSlip.prefetch(items)               warm the picture cache (no drawing)
 *   DeskSlip.setEdition(json, additions?)  hand over the edition JSON (else it is fetched once)
 *   DeskSlip.stats                         draw timings per layout {last, max, avg, n} in ms
 *
 * Kept for desk.js (legacy, = an 'a' surface):
 *   DeskSlip.canvas, .width, .height, .version, .currentId, .show(item, {index,total}),
 *   .summary(item), .meta(item), .fillFallback(el, item, {index,total}), .stillUrl(item), .onupdate
 *   (.onupdate is called after ANY surface redraws, with (version, surface)).
 *
 * Copy rules: every printed sentence comes from the edition (a video's context or "why" note, a
 * long-form or reading-list note, or the deck of a magazine story that is built on this source) or
 * from the feed item; nothing is generated. Notes about the reader ("Doug's …", "checked against
 * watch history") and production notes ("local direct-play file") are removed. When nothing
 * substantive is on file the page says less. The feed's OCR slip "She " for "The " at the start of
 * a name or note is corrected (only before a capitalised word, a superlative or "case").
 * All feed text is drawn as text (canvas) or set with textContent (fallback); only http(s) images.
 */
(function () {
  "use strict";

  var PX_PER_M = 4000;
  var DIMS = { a: { w: 0.27, l: 0.36 }, b: { w: 0.24, l: 0.30 }, c: { w: 0.40, l: 0.52 } };
  var PAPER = "#F5F2EB", INK = "#121210", INK2 = "#3B3934", MARITIME = "#1E3A4C", VERMILION = "#D2462B";
  var PANEL = "#E6E0D3", RULE = "rgba(30,58,76,0.22)";
  var F = {
    mast: '"UnifrakturMaguntia", "Newsreader", Georgia, serif',
    serif: '"Newsreader", Georgia, "Times New Roman", serif',
    ui: '"Inter", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    mono: '"IBM Plex Mono", ui-monospace, Menlo, monospace',
  };
  var DEFAULT_EDITION = "handoff/editions/2026-12-21-issue-02.json";   // = edition.js DEFAULT_EDITION
  var RAW_MAX = 32, CUT_MAX = 72;

  /* =====================================================================================
   * Small helpers
   * ===================================================================================== */
  function str(v) { return v == null ? "" : String(v).replace(/\s+/g, " ").trim(); }
  function httpUrl(u, base) {
    u = str(u); if (!u) return "";
    try { var x = base ? new URL(u, base) : new URL(u); return x.protocol === "http:" || x.protocol === "https:" ? x.href : ""; } catch (_) { return ""; }
  }
  function domainOf(u) { try { return new URL(u).hostname.replace(/^www\./i, ""); } catch (_) { return ""; } }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function words(s) { return s ? s.split(/\s+/).filter(Boolean).length : 0; }
  function kindOf(item) { return str(item && item.kind).toLowerCase(); }
  function canon(u) {
    var M = window.MagSources;
    if (M && M.canonicalUrl) { try { return M.canonicalUrl(u); } catch (_) { /* below */ } }
    var h = httpUrl(u); if (!h) return "";
    var x = new URL(h); x.hash = "";
    x.hostname = x.hostname.toLowerCase().replace(/^www\./, "").replace(/^(mobile\.)?twitter\.com$/, "x.com");
    if (/(^|\.)youtube\.com$/.test(x.hostname)) { var v = x.searchParams.get("v"); x.search = v ? "?v=" + v : ""; }
    else if (x.hostname === "x.com" || x.hostname === "instagram.com") x.search = "";
    x.pathname = x.pathname.replace(/\/+$/, "") || "/";
    return x.href.replace(/\/$/, "");
  }
  function ytId(u) {
    var M = window.MagSources;
    if (M && M.youtubeId) { try { return M.youtubeId(u); } catch (_) { return ""; } }
    var m = /(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})/.exec(str(u));
    return m ? m[1] : "";
  }

  // The feed's OCR slip: "She Next Web", "She strongest objections", "She case against …".
  function fixThe(s) {
    return str(s).replace(/(^|[:“"‘(]\s*)She (?=[A-Z0-9]|[a-z]+est\b|case\b)/g, "$1The ");
  }

  /* =====================================================================================
   * The edition index: what the magazine itself says about each outside item
   * ===================================================================================== */
  var SECTION_NAME = { business_science_tech: "Business, Science & Tech", wire: "The Wire", global_intelligence: "Global Intelligence",
    ohio_desk: "Ohio Desk", intellectual_discovery: "Intellectual Discovery" };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var ed = { state: "none", year: 0, month: 0, recs: new Map(), stories: new Map(), cited: new Map() };

  function rec(key) {
    if (!key) return null;
    var r = ed.recs.get(key);
    if (!r) { r = { notes: [], date: "", category: "", handle: "" }; ed.recs.set(key, r); }
    return r;
  }
  function keysFor(o) {
    var ks = [];
    if (o.sid) ks.push("sid:" + o.sid);
    (o.urls || []).forEach(function (u) { var y = ytId(u); if (y) ks.push("yt:" + y); var c = canon(u); if (c) ks.push("url:" + c); });
    if (o.yt) ks.push("yt:" + o.yt);
    return ks.filter(function (k, i, a) { return a.indexOf(k) === i; });
  }
  function noteOn(ks, field, text, from) {
    text = str(text); if (!text) return;
    ks.forEach(function (k) {
      var r = rec(k);
      if (!r.notes.some(function (n) { return n.text === text; })) r.notes.push({ field: field, text: text, from: from });
    });
  }
  function setOn(ks, prop, value) { value = str(value); if (!value) return; ks.forEach(function (k) { var r = rec(k); if (!r[prop]) r[prop] = value; }); }
  // "Dec 21" / "2026-12-21" / "Dec 21, 2026" → "Dec 21, 2026" (year from the edition when missing).
  // Relative dates ("3w ago") are not printed: they would drift from the day they describe.
  function dateText(s) {
    s = str(s);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) return MONTHS[+m[2] - 1] + " " + (+m[3]) + ", " + m[1];
    m = /^([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})(?:, (\d{4}))?$/.exec(s);
    if (m && MONTHS.indexOf(m[1]) >= 0) {
      var y = m[3] ? +m[3] : ed.year ? (MONTHS.indexOf(m[1]) + 1 > ed.month ? ed.year - 1 : ed.year) : 0;
      return m[1] + " " + (+m[2]) + (y ? ", " + y : "");
    }
    return "";
  }
  function trailingDate(label) {
    var parts = str(label).split(/\s+·\s+/);
    return parts.length > 1 ? dateText(parts[parts.length - 1]) : "";
  }
  function list(x) { return Array.isArray(x) ? x : []; }

  function indexEdition(d, additions) {
    ed.recs = new Map(); ed.stories = new Map(); ed.cited = new Map();
    var md = /^(\d{4})-(\d{2})/.exec(str(d && d.metadata && d.metadata.edition_date));
    ed.year = md ? +md[1] : 0; ed.month = md ? +md[2] : 0;
    var cites = new Map();
    list(d && d.source_citations).forEach(function (c) { if (c && c.id) cites.set(str(c.id), c); });

    // Videos and posts (plus local additions): context, why, published, category.
    var hv = d && d.human_achievement_and_nature;
    list(hv && hv.videos).concat(list(additions)).forEach(function (v) {
      if (!v || typeof v !== "object") return;
      var yt = /^[\w-]{11}$/.test(str(v.embed_id)) && str(v.embed_strategy) === "youtube_embed" ? str(v.embed_id) : "";
      var ks = keysFor({ sid: str(v.source_id), urls: [v.url, v.post_url, v.fallback_url], yt: yt });
      noteOn(ks, "context", v.context, "videos[" + str(v.id || v.title) + "].context");
      noteOn(ks, "why", v.why, "videos[" + str(v.id || v.title) + "].why");
      setOn(ks, "date", dateText(v.published));
      setOn(ks, "category", v.short_category);
      setOn(ks, "handle", v.creator_handle);
    });
    list(d && d.long_form_diet && d.long_form_diet.items).forEach(function (r, i) {
      if (!r) return;
      var ks = keysFor({ urls: [r.url] });
      noteOn(ks, "why", r.why, "long_form_diet.items[" + i + "].why");
      setOn(ks, "date", dateText(r.published));
    });
    list(d && d.reading_list && d.reading_list.items).forEach(function (r, i) {
      if (!r) return;
      var ks = keysFor({ urls: [r.url] });
      noteOn(ks, "note", r.note, "reading_list.items[" + i + "].note");
      setOn(ks, "date", trailingDate(r.outlet));
    });

    // Stories: which outside sources each one is built on, and how.
    var SECTIONS = ["business_science_tech", "wire", "global_intelligence", "ohio_desk", "intellectual_discovery"];
    SECTIONS.forEach(function (sec) {
      var arr = Array.isArray(d && d[sec]) ? d[sec] : d && d[sec] ? [d[sec]] : [];
      arr.forEach(function (s, i) {
        if (!s || typeof s !== "object") return;
        var story = { id: str(s.id) || sec + "[" + i + "]", section: SECTION_NAME[sec] || sec, headline: fixThe(stripMd(s.headline)),
          deck: fixThe(stripMd(s.deck || s.text)), where: sec + "[" + i + "]." + (s.deck ? "deck" : "text") };
        // Every distinct source this story rests on (by citation id or address).
        var refs = [];
        var seen = new Set();
        function addRef(sid, url, role, label) {
          sid = str(sid); var c = sid && cites.get(sid);
          var u = url || (c && c.url) || "";
          var key = sid ? "sid:" + sid : "url:" + canon(u);
          if (key === "url:" || seen.has(key)) {
            if (role === "primary") refs.forEach(function (r) { if (r.key === key) r.role = "primary"; });
            return;
          }
          seen.add(key);
          refs.push({ key: key, sid: sid, url: u, role: role, label: label || "" });
        }
        if (s.primary_source) addRef(s.primary_source.source_id, s.primary_source.url, "primary", s.primary_source.label);
        list(s.links).forEach(function (l) { if (l) addRef(l.source_id, l.url, "link", l.label); });
        list(s.sources).forEach(function (sid) { addRef(sid, "", "source", ""); });
        // A link given only by address may be the same source as a listed id: fold it in.
        var bySidUrl = new Map();
        refs.forEach(function (r) { if (r.sid && r.url) bySidUrl.set(canon(r.url), r); });
        refs = refs.filter(function (r) {
          if (r.sid) return true;
          var twin = bySidUrl.get(canon(r.url));
          if (twin) { if (r.role === "primary") twin.role = "primary"; if (!twin.label) twin.label = r.label; return false; }
          return true;
        });
        // Only sources the screen could show count towards "sole source" (a story on a bill and a
        // news report is still the report's only readable source when the other is legislation).
        story.n = refs.length;
        refs.forEach(function (r) {
          var c = r.sid && cites.get(r.sid);
          var ks = keysFor({ sid: r.sid, urls: [r.url, c && c.url] });
          var link = { story: story, role: r.role, sole: refs.length === 1 };
          ks.forEach(function (k) {
            var l = ed.cited.get(k) || [];
            if (!l.some(function (x) { return x.story === story; })) l.push(link);
            ed.cited.set(k, l);
          });
          setOn(ks, "date", trailingDate(r.label));
        });
      });
    });
    ed.state = "ready";
  }
  // Typographer's quotes for printing (presentation only; the words are unchanged).
  function typo(s) {
    return str(s).replace(/(^|[\s(\[\u201c\u2014\u2013-])'(?=\S)/g, "$1\u2018").replace(/'/g, "\u2019")
      .replace(/(^|[\s(\[\u2014\u2013-])"(?=\S)/g, "$1\u201c").replace(/"/g, "\u201d");
  }
  function stripMd(s) { return str(s).replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1").replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, "$1"); }

  function itemKeys(item) {
    var ks = [];
    if (item.sourceId) ks.push("sid:" + str(item.sourceId));
    if (item.youtube) ks.push("yt:" + str(item.youtube));
    var c = canon(item.url); if (c) ks.push("url:" + c);
    var y = ytId(item.url); if (y) ks.push("yt:" + y);
    return ks;
  }
  function lookup(item) {
    var out = { notes: [], date: "", category: "", handle: "", stories: [] };
    itemKeys(item).forEach(function (k) {
      var r = ed.recs.get(k);
      if (r) {
        r.notes.forEach(function (n) { if (!out.notes.some(function (x) { return x.text === n.text; })) out.notes.push(n); });
        ["date", "category", "handle"].forEach(function (p) { if (!out[p] && r[p]) out[p] = r[p]; });
      }
      (ed.cited.get(k) || []).forEach(function (l) { if (!out.stories.some(function (x) { return x.story === l.story; })) out.stories.push(l); });
    });
    return out;
  }

  /* Loading the edition: the same file edition.js opened (or ?edition=, or the default). */
  var listeners = [];
  function editionUrl() {
    try {
      var q = new URLSearchParams(location.search).get("edition");
      if (q) { var u = new URL(q, location.href); if (/^https?:$/.test(u.protocol)) return u.href; }
    } catch (_) { /* below */ }
    try {
      var res = performance.getEntriesByType ? performance.getEntriesByType("resource") : [];
      for (var i = res.length - 1; i >= 0; i--) if (/\/editions\/[^/?#]+\.json(?:[?#]|$)/.test(res[i].name)) return res[i].name;
    } catch (_) { /* below */ }
    return new URL(DEFAULT_EDITION, location.href).href;
  }
  function ensureEdition() {
    if (ed.state !== "none") return;
    ed.state = "loading";
    setTimeout(function () {
      if (ed.state !== "loading") return;                      // setEdition() came first
      var get = function (u) { return fetch(u).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
      Promise.all([get(editionUrl()), get(new URL("local-additions.json", location.href).href)]).then(function (got) {
        if (ed.state !== "loading") return;
        if (!got[0]) { ed.state = "failed"; return; }
        try { indexEdition(got[0], got[1] && got[1].videos); } catch (e) { ed.state = "failed"; return; }
        briefCache.clear();
        listeners.forEach(function (f) { f(); });
      });
    }, 0);
  }
  function setEdition(data, additions) {
    try { indexEdition(data || {}, additions); } catch (_) { ed.state = "failed"; }
    briefCache.clear();
    listeners.forEach(function (f) { f(); });
  }

  /* =====================================================================================
   * Copy: the brief for one item
   * ===================================================================================== */
  // Notes about the reader or the production, never printed.
  var READER = /\b(Doug|Doug's|watch history|already-watched|channel \S+ follows|usual subjects|for the \w+ strand|interests|discovery pick|editorial pick|you|your)\b/i;
  var PRODUCTION = /\b(direct-play|page face|centrefold|centerfold|loader|lightbox|embed example|included so|label it as|used as the|can be tested)\b/i;
  var RELATIVE = /\b(this morning|today|yesterday|tonight|this week)\b/i;

  function sentences(s) { return str(s).match(/[^.!?]+(?:[.!?]+["”’)]*|$)/g) || []; }
  // One note → clean sentences about the subject.
  function cleanNote(text) {
    var out = [];
    sentences(fixThe(text)).forEach(function (sn) {
      sn = sn.trim(); if (!sn) return;
      // "Short: …", "Echo-chamber check: …", "Deliberate discovery pick …: …" → what follows the label.
      var colon = sn.indexOf(": ");
      if (colon > 0 && colon < 60 && (words(sn.slice(0, colon)) <= 3 || READER.test(sn.slice(0, colon)))) sn = sn.slice(colon + 2);
      sn = sn.replace(/\s*\(about [^)]*of the source\)/i, "").replace(/^Local\s+(?=[A-Z])/, "");
      if (PRODUCTION.test(sn) && !/,/.test(sn)) return;
      var end = (/[.!?]["”’)]*$/.exec(sn) || [""])[0];
      var body = sn.slice(0, sn.length - end.length);
      var parts = body.split(/,\s+|\s+[\u2014\u2013]\s+|\s+-\s+/);
      var kept = parts.filter(function (p) { return p && !READER.test(p) && !PRODUCTION.test(p) && !RELATIVE.test(p); });
      if (!kept.length) return;
      var t = kept.join(", ").trim();
      if (words(t) < 3) return;
      t = t.charAt(0).toUpperCase() + t.slice(1);
      out.push(t + (end && /[.!?]/.test(end) ? end.replace(/["”’)]+$/, "") : "."));
    });
    return out;
  }
  // Mostly the title's own words? Then it adds nothing.
  function echoes(sentence, title) {
    var tw = new Set(str(title).toLowerCase().match(/[a-z0-9]+/g) || []);
    var sw = (sentence.toLowerCase().match(/[a-z0-9]+/g) || []).filter(function (w) { return w.length > 3; });
    if (!sw.length) return true;
    var hit = sw.filter(function (w) { return tw.has(w) || tw.has(w.replace(/ing$|s$|ed$/, "")); }).length;
    return hit / sw.length >= 0.6;
  }
  function similar(a, b) {
    var A = new Set((a.toLowerCase().match(/[a-z]{4,}/g) || [])), B = (b.toLowerCase().match(/[a-z]{4,}/g) || []);
    if (!A.size || !B.length) return false;
    var hit = B.filter(function (w) { return A.has(w); }).length;
    return hit / Math.min(A.size, B.length) >= 0.5;
  }
  function clip(text, maxWords) {
    var w = text.split(/\s+/);
    if (w.length <= maxWords) return text;
    return w.slice(0, maxWords - 1).join(" ").replace(/[,;:.\s]+$/, "") + "\u2026";
  }

  function seconds(item) {
    var d = str(item && item.duration), m = d.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if (!m) return 0;
    return m[3] != null ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
  }
  function minutes(item) {
    var n = Number(item && item.minutes);
    if (item && item.minutes !== "" && item.minutes != null && isFinite(n) && n > 0) return Math.round(n);
    var s = seconds(item);
    return s >= 60 ? Math.round(s / 60) : 0;
  }
  function timeOf(item) {
    var kind = kindOf(item), s = seconds(item), m = s ? Math.round(s / 60) : minutes(item);
    if (s > 0 && s < 60) return { short: s + " SEC", long: s + " seconds", label: "LENGTH" };
    if (m > 0) {
      var t = m >= 60 ? Math.floor(m / 60) + " HR" + (m % 60 ? " " + (m % 60) + " MIN" : "") : m + " MIN";
      if (kind === "article") return { short: t + " READ", long: m + "-minute read", label: "READING TIME" };
      if (kind === "x" || kind === "instagram") return { short: t, long: "about " + m + " min", label: s ? "LENGTH" : "TIME" };
      return { short: t, long: m + " minutes", label: "LENGTH" };
    }
    if (kind === "short") return { short: "UNDER 3 MIN", long: "under 3 minutes", label: "LENGTH" };   // YouTube's limit for Shorts
    return { short: "", long: "", label: "" };
  }
  var FORMAT = { film: "FILM", video: "VIDEO", short: "SHORT", x: "POST ON X", instagram: "INSTAGRAM POST", article: "ARTICLE" };
  var ACTION = { film: "WATCH", video: "WATCH", short: "WATCH", x: "VIEW", instagram: "VIEW", article: "READ" };

  var briefCache = new Map();
  function brief(item) {
    if (!item) return null;
    var key = str(item.id) + "|" + ed.state;
    var hit = briefCache.get(key);
    if (hit && hit.item === item) return hit;
    var kind = kindOf(item), L = lookup(item);
    var title = fixThe(item.title).replace(/(\s*#\w+)+\s*$/, "").replace(/\s*\((?:[\w .]+ )?video\)$/i, "");
    var creator = fixThe(str(item.creator).replace(/^by\s+/i, "")), publisher = fixThe(item.publisher);
    // X titles from the reading list read "@user: what the post says".
    var hm = /^(@[A-Za-z0-9_]{1,15}):\s+(.+)$/.exec(title);
    if (hm) { title = hm[2]; if (!creator) creator = hm[1]; }
    if (!title) title = creator || domainOf(item.url) || "Untitled";
    var site = domainOf(item.url);
    var handle = L.handle || (/^@/.test(creator) ? creator : "");
    var platform = /^(YouTube|X|Instagram|Vimeo|TikTok)$/i.test(publisher) ? publisher : "";
    var who = creator && creator !== publisher ? creator : publisher || site;
    var where = platform && who !== platform ? platform : creator && publisher && creator !== publisher ? publisher : "";

    // Description: the item's own notes first, then the story built on it.
    var own = L.notes.slice();
    if (str(item.description) && !own.some(function (n) { return str(n.text) === str(item.description); })) own.push({ text: item.description, from: "item.description" });
    // The fuller note leads.
    own.sort(function (a, b) { return words(cleanNote(b.text).join(" ")) - words(cleanNote(a.text).join(" ")); });
    var stories = L.stories.slice().sort(function (a, b) { return (b.role === "primary") - (a.role === "primary"); });
    var lead = stories.filter(function (l) { return l.role === "primary" || l.sole; })[0];
    var useDeck = !!(lead && stories.length === 1 && lead.story.deck);
    var cited = !useDeck && stories.length ? stories.slice(0, 2).map(function (l) { return l.story; }) : null;
    // ownMax: words of the item's own notes; totalMax: with the story's deck (same rules, longer
    // budgets for the type-only label's synopsis and the magnified label view).
    function gather(ownMax, totalMax) {
      var parts = [], from = [];
      function take(sn, src) {
        if (!sn || echoes(sn, title) || parts.some(function (p) { return similar(p, sn); })) return false;
        parts.push(sn); from.push(src); return true;
      }
      own.forEach(function (n) { cleanNote(n.text).forEach(function (sn) { if (words(parts.join(" ")) < ownMax) take(sn, n.from); }); });
      var nOwn = parts.length;
      if (useDeck) {
        sentences(lead.story.deck).forEach(function (sn) {
          sn = sn.trim();
          if (words(parts.join(" ") + " " + sn) <= totalMax) take(sn, lead.story.where);
        });
      }
      return { parts: parts, from: from, own: parts.slice(0, nOwn).join(" ") };
    }
    var g = gather(30, 44), parts = g.parts, from = g.from;
    var description = parts.join(" ");
    if (words(description) > 44) description = clip(description, 42);
    var gl = gather(80, 110), synopsis = gl.parts.join(" ");
    if (words(synopsis) > 110) synopsis = clip(synopsis, 108);
    var inIssue = stories.length ? { headline: stories[0].story.headline, section: stories[0].story.section, count: stories.length } : null;
    // A source the magazine cites but describes only in passing: say where it is used.
    var citedLine = "";
    if (cited && words(description) < 20) {
      citedLine = cited.length === 1 ? "Cited in this issue\u2019s \u201c" + cited[0].headline + ".\u201d"
        : "Cited in this issue\u2019s \u201c" + cited[0].headline + "\u201d and \u201c" + cited[1].headline + ".\u201d";
      citedLine = citedLine.replace(/([.!?])\.\u201d$/, "$1\u201d");
    }
    var t = timeOf(item);
    var b = {
      item: item, id: str(item.id), kind: kind,
      format: (kind === "x" && seconds(item) ? "VIDEO POST ON X" : FORMAT[kind]) || str(item.type).toUpperCase() || "ITEM",
      action: ACTION[kind] || "OPEN",
      title: typo(title), label: fixThe(item.label),
      creator: creator, publisher: publisher, who: who, where: where, handle: handle, site: site,
      byline: who ? (where ? who + " \u00b7 " + where : who) : site,
      time: t.short, timeLong: t.long, timeLabel: t.label,
      date: L.date,
      category: fixThe(L.category),
      description: typo(description), descriptionFrom: from,
      cited: typo(citedLine), inIssue: inIssue,
      still: stillUrl(item), stillCredit: stillCredit(item, who),
      // Added for the on-disk labels (disk-label.js) and the screen:
      //   source        who made it, for the label's TYPE / SOURCE / TIME line (creator before platform)
      //   synopsis      a fuller version of description (≤ ~110 words, same provenance rules)
      //   synopsisFrom  where each synopsis sentence came from
      //   descriptionOwn only the item's own notes (never the deck of a magazine story built on it):
      //                 what the screen may show beside the original source
      //   credits       short provenance lines (still, address, where this issue uses it)
      source: "",
      synopsis: typo(synopsis), synopsisFrom: gl.from,
      descriptionOwn: typo(words(g.own) > 44 ? clip(g.own, 42) : g.own),
      credits: [],
    };
    b.source = labelSource(b);
    b.credits = [b.stillCredit, site ? "Source \u00b7 " + site : "",
      inIssue ? "In this issue \u00b7 " + inIssue.section + (inIssue.count > 1 ? " (" + inIssue.count + " stories)" : "") : ""].filter(Boolean);
    briefCache.set(key, b);
    if (briefCache.size > 200) briefCache.delete(briefCache.keys().next().value);
    return b;
  }
  // The SOURCE on a disk label: the maker of a video (not "YouTube"), the publisher of an article,
  // the account of a post.
  function labelSource(b) {
    if (b.kind === "x" || b.kind === "instagram") return b.handle || b.who || b.site;
    if (b.kind === "article") return b.publisher || b.site || b.who;
    var w = b.creator && !/^(YouTube|X|Instagram|Vimeo|TikTok)$/i.test(b.creator) ? b.creator : "";
    return w || (b.publisher && !/^(YouTube|X|Instagram|Vimeo|TikTok)$/i.test(b.publisher) ? b.publisher : "") || b.who || b.site;
  }
  function stillCredit(item, who) {
    if (httpUrl(item.poster, location.href)) return "Still \u00b7 " + (who || "source");
    if (ytId(item.url) || item.youtube) return "Thumbnail \u00b7 YouTube";
    return "";
  }

  /* Legacy copy helpers (desk.js fallback panel, older callers). */
  function meta(item) {
    var b = brief(item);
    if (!b) return { format: "", time: "", publisher: "" };
    return { format: b.format, time: b.time, publisher: (b.who || "").toUpperCase() };
  }
  function summary(item) {
    var b = brief(item);
    if (!b) return "";
    if (b.description) return b.description;
    if (b.cited) return b.cited;
    return "";
  }

  /* =====================================================================================
   * Pictures: raw images (LRU) → processed cut-outs per size and tone (LRU)
   * ===================================================================================== */
  function stillUrl(item) {
    if (!item) return "";
    var p = httpUrl(item.poster, location.href);
    if (p) return p;
    var id = str(item.youtube); if (!/^[\w-]{11}$/.test(id)) id = ytId(item.url);
    return id ? "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" : "";
  }
  function stillCandidates(item) {
    var p = httpUrl(item.poster, location.href);
    if (p) return [p];
    var id = str(item.youtube); if (!/^[\w-]{11}$/.test(id)) id = ytId(item.url);
    if (!id) return [];
    var b = "https://i.ytimg.com/vi/" + id + "/";
    return [b + "maxresdefault.jpg", b + "sddefault.jpg", b + "hqdefault.jpg"];
  }
  var raw = new Map(), rawPending = new Map();       // first candidate url → {img, crop, w, h} | null
  function lruGet(m, k) { if (!m.has(k)) return undefined; var v = m.get(k); m.delete(k); m.set(k, v); return v; }
  function lruPut(m, k, v, max) { m.delete(k); m.set(k, v); while (m.size > max) m.delete(m.keys().next().value); }
  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.decoding = "async";
      im.onload = function () {
        // YouTube answers a missing maxres with a tiny grey placeholder.
        if ((im.naturalWidth || 0) <= 130) reject(new Error("placeholder")); else resolve(im);
      };
      im.onerror = function () { reject(new Error("image")); };
      im.src = url;
    });
  }
  // Letterbox / pillar bars (YouTube thumbnails of Shorts and 4:3 frames), found on a small copy.
  function findCrop(im) {
    var iw = im.naturalWidth, ih = im.naturalHeight, sw = Math.min(200, iw), sh = Math.max(1, Math.round(ih * sw / iw));
    var c = document.createElement("canvas"); c.width = sw; c.height = sh;
    var x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(im, 0, 0, sw, sh);
    var d = x.getImageData(0, 0, sw, sh).data;                    // throws if the image is not CORS-clean
    function dark(i0, step, n) { var s = 0, mx = 0; for (var k = 0; k < n; k++) { var i = i0 + k * step, l = d[i] + d[i + 1] + d[i + 2]; s += l; if (l > mx) mx = l; } return s / n < 45 && mx < 150; }
    var t = 0, b = sh - 1, l = 0, r = sw - 1;
    while (t < sh * 0.3 && dark(t * sw * 4, 4, sw)) t++;
    while (b > sh * 0.7 && dark(b * sw * 4, 4, sw)) b--;
    while (l < sw * 0.4 && dark(l * 4, sw * 4, sh)) l++;
    while (r > sw * 0.6 && dark(r * 4, sw * 4, sh)) r--;
    var k = iw / sw;
    return { x: l * k, y: t * k, w: Math.max(1, (r - l + 1) * k), h: Math.max(1, (b - t + 1) * k) };
  }
  function getRaw(item) {
    var cands = stillCandidates(item);
    if (!cands.length) return Promise.resolve(null);
    var key = cands[0], hit = lruGet(raw, key), vertical = kindOf(item) === "short";
    if (hit !== undefined) return Promise.resolve(hit);
    if (rawPending.has(key)) return rawPending.get(key);
    var p = (function next(i) {
      if (i >= cands.length) return Promise.resolve(null);
      return loadImage(cands[i]).then(function (im) {
        try {
          var crop = findCrop(im);
          if (vertical && crop.w / crop.h > 0.8) { var vw = crop.h * 9 / 16; crop = { x: crop.x + (crop.w - vw) / 2, y: crop.y, w: vw, h: crop.h }; }
          return { img: im, crop: crop, aspect: crop.w / crop.h, url: cands[i] };
        }
        catch (_) { return null; }                                // tainted: not usable on a texture
      }, function () { return next(i + 1); });
    })(0).then(function (r) { lruPut(raw, key, r, RAW_MAX); rawPending.delete(key); return r; });
    rawPending.set(key, p);
    return p;
  }
  function rawState(item) {            // undefined = not loaded yet, null = none, object = ready
    var cands = stillCandidates(item);
    if (!cands.length) return null;
    return lruGet(raw, cands[0]);
  }
  // Paper-toned monochrome (A, B) or lightly graded colour (C), cropped to w×h, cached.
  var cuts = new Map(), grainTile = null;
  function grain() {
    if (grainTile) return grainTile;
    var t = document.createElement("canvas"); t.width = t.height = 256;
    var c = t.getContext("2d"), img = c.createImageData(256, 256), d = img.data, seed = 12345;
    for (var i = 0; i < d.length; i += 4) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      var v = 128 + ((seed / 0x7fffffff) - 0.5) * 70;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    grainTile = t; return t;
  }
  function cut(r, w, h, tone, focusY) {
    var key = r.url + "|" + w + "x" + h + "|" + tone;
    var hit = lruGet(cuts, key);
    if (hit) return hit;
    var out = document.createElement("canvas"); out.width = w; out.height = h;
    var c = out.getContext("2d"), cr = r.crop;
    var s = Math.max(w / cr.w, h / cr.h), dw = cr.w * s, dh = cr.h * s;
    c.imageSmoothingQuality = "high";
    if (tone === "mono") c.filter = "grayscale(1) contrast(1.08) brightness(1.02)";
    else c.filter = "saturate(0.9) contrast(1.04)";
    c.drawImage(r.img, cr.x, cr.y, cr.w, cr.h, (w - dw) / 2, (h - dh) * (focusY == null ? 0.42 : focusY), dw, dh);
    c.filter = "none";
    if (tone === "mono") {
      // Map black→warm ink and white→paper: multiply by paper, then lift the blacks to ink.
      c.globalCompositeOperation = "multiply"; c.fillStyle = "#EFE8DA"; c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "lighten"; c.fillStyle = "#211F1B"; c.fillRect(0, 0, w, h);
    }
    c.globalCompositeOperation = "overlay"; c.globalAlpha = tone === "mono" ? 0.16 : 0.08;
    var g = grain();
    for (var gy = 0; gy < h; gy += 256) for (var gx = 0; gx < w; gx += 256) c.drawImage(g, gx, gy);
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    lruPut(cuts, key, out, CUT_MAX);
    return out;
  }
  function prefetch(items) {
    list(items).forEach(function (it) { if (it) getRaw(it); });
  }

  /* =====================================================================================
   * Canvas type helpers
   * ===================================================================================== */
  function wrap(c, text, maxW) {
    var ws = String(text).split(/\s+/).filter(Boolean), lines = [], line = "";
    for (var i = 0; i < ws.length; i++) {
      var t = line ? line + " " + ws[i] : ws[i];
      if (line && c.measureText(t).width > maxW) { lines.push(line); line = ws[i]; } else line = t;
      while (c.measureText(line).width > maxW && line.length > 1) {
        var k = line.length - 1;
        while (k > 1 && c.measureText(line.slice(0, k) + "-").width > maxW) k--;
        lines.push(line.slice(0, k) + "-"); line = line.slice(k);
      }
    }
    if (line) lines.push(line);
    return lines;
  }
  // Largest size in max..min (step) whose lines fit maxLines and maxH; else min size, ellipsised.
  var fitMemo = new Map();
  function fit(c, text, fontAt, maxW, maxH, max, min, lh, maxLines, track) {
    var mk = fontAt(10) + "|" + text + "|" + maxW + "|" + Math.round(maxH) + "|" + max + "|" + min + "|" + lh + "|" + maxLines + "|" + (track || 0);
    var hit = fitMemo.get(mk);
    if (hit) return hit;
    var r = fitRaw(c, text, fontAt, maxW, maxH, max, min, lh, maxLines, track);
    fitMemo.set(mk, r);
    if (fitMemo.size > 600) fitMemo.delete(fitMemo.keys().next().value);
    return r;
  }
  function fitRaw(c, text, fontAt, maxW, maxH, max, min, lh, maxLines, track) {
    // Binary search for the largest size that fits (fewer lines as the size drops).
    var ok = function (size) {
      c.font = fontAt(size); setTrack(c, track ? track * size : 0);
      var ls = wrap(c, text, maxW);
      return ls.length <= maxLines && ls.length * size * lh <= maxH + size * (lh - 1) ? ls : null;
    };
    var best = ok(max);
    if (best) return { size: max, lines: best, lh: lh };
    var lo = min, hi = max - 1, found = null, fs = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1, got = ok(mid);
      if (got) { found = got; fs = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (found) return { size: fs, lines: found, lh: lh };
    c.font = fontAt(min); setTrack(c, track ? track * min : 0);
    var all = wrap(c, text, maxW), n = Math.max(1, Math.min(maxLines, Math.floor((maxH + min * (lh - 1)) / (min * lh))));
    if (all.length > n) {
      all = all.slice(0, n);
      var last = all[n - 1];
      while (last.length > 1 && c.measureText(last + "\u2026").width > maxW) last = last.replace(/\s*\S+$/, "");
      all[n - 1] = last.replace(/[,;:.\s\u2014-]+$/, "") + "\u2026";
    }
    return { size: min, lines: all, lh: lh };
  }
  function setTrack(c, px) { if ("letterSpacing" in c) c.letterSpacing = (px || 0).toFixed(2) + "px"; }
  function lines(c, f, fontAt, x, y, track) {
    c.font = fontAt(f.size); setTrack(c, track ? track * f.size : 0);
    for (var i = 0; i < f.lines.length; i++) c.fillText(f.lines[i], x, y + i * f.size * f.lh);
    setTrack(c, 0);
    return y + (f.lines.length - 1) * f.size * f.lh;               // baseline of the last line
  }
  // Letter-spaced caps; returns the width.
  function caps(c, text, x, y, size, weight, track, color, align, family) {
    c.font = (weight || 600) + " " + size + "px " + (family || F.ui);
    setTrack(c, track);
    var w = c.measureText(text).width - (track || 0);
    if (color) c.fillStyle = color;
    c.fillText(text, align === "right" ? x - w : align === "center" ? x - w / 2 : x, y);
    setTrack(c, 0);
    return w;
  }
  function capsWidth(c, text, size, weight, track, family) {
    c.font = (weight || 600) + " " + size + "px " + (family || F.ui); setTrack(c, track);
    var w = c.measureText(text).width - (track || 0); setTrack(c, 0); return w;
  }
  // Shorten a caps string with an ellipsis until it fits.
  function capsFit(c, text, maxW, size, weight, track, family) {
    if (capsWidth(c, text, size, weight, track, family) <= maxW) return text;
    var t = text;
    while (t.length > 2 && capsWidth(c, t + "\u2026", size, weight, track, family) > maxW) t = t.slice(0, -1);
    return t.replace(/[\s·,]+$/, "") + "\u2026";
  }
  function rule(c, x, y, w, h, color) { c.fillStyle = color || INK; c.fillRect(x, Math.round(y), w, h); }
  // The ↵ key, drawn as a small keycap (stroke ≥ 3 px).
  function keycap(c, x, y, size, color) {
    var w = size * 1.5, h = size * 1.2;
    c.strokeStyle = color; c.lineWidth = Math.max(3, size * 0.09);
    c.strokeRect(x, y - h * 0.82, w, h);
    c.fillStyle = color; c.font = "600 " + Math.round(size * 0.82) + "px " + F.ui;
    var gw = c.measureText("\u21B5").width;
    c.fillText("\u21B5", x + (w - gw) / 2, y - h * 0.15);
    return w;
  }
  function paperTile(w, h) {
    var key = w + "x" + h;
    if (paperTiles[key]) return paperTiles[key];
    var t = document.createElement("canvas"); t.width = w; t.height = h;
    var c = t.getContext("2d");
    c.fillStyle = PAPER; c.fillRect(0, 0, w, h);
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0, n = Math.round(w * h / 380); i < n; i++) {
      var x = rnd() * w, y = rnd() * h, len = 3 + rnd() * 10, a = rnd() * Math.PI;
      c.strokeStyle = rnd() < 0.5 ? "rgba(90,72,40,0.045)" : "rgba(255,255,250,0.10)";
      c.lineWidth = 0.8 + rnd() * 0.8;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); c.stroke();
    }
    paperTiles[key] = t;
    return t;
  }
  var paperTiles = {};

  /* The panel used when there is no picture: the source named large, like a nameplate. */
  function noPicture(c, b, x, y, w, h, opt) {
    opt = opt || {};
    var dark = opt.dark, s = opt.scale || 1;
    c.fillStyle = dark ? MARITIME : PANEL; c.fillRect(x, y, w, h);
    var fg = dark ? PAPER : INK, sub = dark ? "rgba(245,242,235,0.84)" : MARITIME;
    var pad = Math.round(40 * s), bottom = opt.bottomPad || pad;
    var name, lead;
    if (b.kind === "article") { name = b.publisher || b.who || b.site; lead = "AN ARTICLE FROM"; }
    else if (b.kind === "x" || b.kind === "instagram") { name = b.handle || b.who; lead = b.kind === "x" ? "A POST ON X BY" : "A POST ON INSTAGRAM BY"; }
    else { name = b.who || b.publisher; lead = (b.kind === "short" ? "A SHORT BY" : b.kind === "film" ? "A FILM BY" : "A VIDEO BY"); }
    caps(c, lead, x + pad, y + pad + 22 * s, Math.round(24 * s), 700, 4 * s, sub);
    var tag = b.kind === "article" || b.kind === "x" || b.kind === "instagram" ? b.site.toUpperCase() : b.publisher && b.publisher !== name ? "ON " + b.publisher.toUpperCase() : "";
    if (tag) caps(c, tag, x + w - pad, y + pad + 22 * s, Math.round(22 * s), 600, 3 * s, sub, "right");
    c.fillStyle = fg;
    var font = function (z) { return "500 " + z + "px " + F.serif; };
    var f = fit(c, name || "Unknown source", font, w - 2 * pad, h - pad - bottom - 60 * s, Math.round(Math.min(156 * s, h * 0.42)), Math.round(40 * s), 1.0, 2, -0.015);
    lines(c, f, font, x + pad, y + h - bottom - (f.lines.length - 1) * f.size * f.lh - f.size * 0.18, -0.015);
  }
  function pendingPanel(c, x, y, w, h, dark) { c.fillStyle = dark ? MARITIME : PANEL; c.fillRect(x, y, w, h); }
  // Picture box. A vertical source (Shorts) sits at full height on the left (or centred on a dark
  // field) and the rest of the band carries type. Uses a cached cut only when allowed (show() never
  // processes pictures itself; it schedules that for the next task). Returns false if pending.
  function photo(c, b, r, x, y, w, h, tone, st, opts) {
    opts = opts || {};
    if (r.aspect < 0.95) {
      var pw = Math.round(Math.min(w * 0.45, h * Math.max(r.aspect, 0.5625)));
      var px = opts.center ? Math.round(x + (w - pw) / 2) : x;
      var k = cutIf(r, pw, h, tone, st, 0.3);
      if (!k) { pendingPanel(c, x, y, w, h, opts.dark); return false; }
      if (opts.center) { c.fillStyle = INK; c.fillRect(x, y, w, h); }
      c.drawImage(k, px, y);
      if (!opts.center) sideCaption(c, b, { x: x + pw, y: y, w: w - pw, h: h }, opts.k || 1);
      return true;
    }
    var k2 = cutIf(r, w, h, tone, st);
    if (!k2) { pendingPanel(c, x, y, w, h, opts.dark); return false; }
    c.drawImage(k2, x, y);
    return true;
  }
  function cutIf(r, w, h, tone, st, focusY) {
    var key = r.url + "|" + w + "x" + h + "|" + tone;
    if (cuts.has(key) || st.allowCut) return cut(r, w, h, tone, focusY);
    st.needCut = true;
    return null;
  }
  // Type set beside a vertical still: the format, the category, the creator.
  function sideCaption(c, b, s, k) {
    var pad = Math.round(36 * k), x = s.x + pad, w = s.w - 2 * pad;
    c.fillStyle = PANEL; c.fillRect(s.x, s.y, s.w, s.h);
    caps(c, b.kind === "short" ? "VERTICAL SHORT" : "VERTICAL VIDEO", x, s.y + pad + 22 * k, Math.round(22 * k), 700, 3.5 * k, MARITIME);
    c.fillStyle = INK;
    var big = b.category || b.who || "";
    var font = function (z) { return "500 " + z + "px " + F.serif; };
    if (big) {
      var f = fit(c, big, font, w, s.h * 0.5, Math.round(76 * k), Math.round(38 * k), 1.04, 3, -0.01);
      lines(c, f, font, x, s.y + pad + 48 * k + f.size, -0.01);
    }
    if (b.who && b.category) {
      caps(c, "BY", x, s.y + s.h - pad - 50 * k, Math.round(20 * k), 700, 3 * k, MARITIME);
      c.fillStyle = INK; c.font = "italic 500 " + Math.round(34 * k) + "px " + F.serif;
      c.fillText(fitPlain(c, b.who, w), x, s.y + s.h - pad);
    }
  }
  function fitPlain(c, text, maxW) {
    if (c.measureText(text).width <= maxW) return text;
    var t = text; while (t.length > 2 && c.measureText(t + "\u2026").width > maxW) t = t.slice(0, -1);
    return t.trim() + "\u2026";
  }
  // Label-over-value cells across a row; values shorten with an ellipsis if needed.
  function fields(c, cells, x, y, w, o) {
    var n = cells.length, gap = o.gap, cw = (w - gap * (n - 1)) / n;
    cells.forEach(function (cell, i) {
      var cx = x + i * (cw + gap);
      if (i) { c.fillStyle = RULE; c.fillRect(cx - gap / 2 - 1.5, y - 24, 3, o.value + o.label + 32); }
      caps(c, cell[0], cx, y, o.label, 700, 3, MARITIME);
      var v = capsFit(c, String(cell[1]).toUpperCase(), cw, o.value, 600, 1);
      caps(c, v, cx, y + o.value + 14, o.value, 600, 1, INK);
    });
  }
  // Headline + byline + description, measured for a given height. Returns {h, draw(x,y)}.
  function copyBlock(c, b, w, room, o) {
    var desc = b.description || b.cited;
    var dFont = function (z) { return (b.description ? "400 " : "italic 400 ") + z + "px " + F.serif; };
    var hFont = function (z) { return "600 " + z + "px " + F.serif; };
    var sf = desc ? fit(c, desc, dFont, o.descW || w, o.descLines * o.descMax * 1.32, o.descMax, o.descMin, 1.32, o.descLines) : null;
    var sH = sf ? (sf.lines.length - 1) * sf.size * sf.lh + sf.size * 1.05 : 0;
    var byH = o.byline && b.byline ? o.bySize * 1.9 : 0;
    var hRoom = room - sH - (sf ? o.gap : 0) - byH;
    var hf = fit(c, b.title, hFont, w, hRoom, o.headMax, o.headMin, o.headLh, o.headLines, o.headTrack);
    var hH = (hf.lines.length - 1) * hf.size * hf.lh + hf.size * 1.0;
    return {
      h: hH + byH + (sf ? o.gap + sH : 0), head: hf,
      draw: function (x, y) {
        c.fillStyle = INK;
        var last = lines(c, hf, hFont, x, y + hf.size * 0.8, o.headTrack);
        var yy = last + hf.size * 0.2;
        if (byH) {
          c.fillStyle = MARITIME; c.font = "italic 500 " + o.bySize + "px " + F.serif;
          c.fillText(fitPlain(c, (b.kind === "article" && b.creator && b.creator !== b.publisher ? "By " : "") + b.byline, w), x, yy + o.bySize * 1.45);
          yy += byH;
        }
        if (sf) {
          yy += o.gap;
          if (o.ruled) for (var i = 0; i < sf.lines.length; i++) rule(c, x, yy + sf.size + i * sf.size * sf.lh + 11, w, 3, RULE);
          c.fillStyle = b.description ? "#24221E" : INK2;
          lines(c, sf, dFont, x, yy + sf.size);
        }
      },
    };
  }
  function sourceOf(b) {
    if (b.kind === "x" || b.kind === "instagram") return b.handle || b.who;
    if (b.kind === "article") return b.publisher || b.site || b.who;
    return b.where || b.publisher || b.who || b.site;
  }

  /* =====================================================================================
   * Layout A: the Floating Editorial Slip (1080 × 1440)
   * ===================================================================================== */
  function drawA(c, W, H, b, st) {
    var M = 72, CW = W - 2 * M;
    c.fillStyle = INK; c.font = "50px " + F.mast; c.fillText("The McLaughlin Times", M, M + 40);
    if (st.total) {
      var dw = caps(c, "DISK " + pad2(st.index) + " / " + pad2(st.total), W - M, M + 38, 28, 500, 1.5, INK, "right", F.mono);
      c.fillStyle = VERMILION; c.fillRect(W - M - dw - 30, M + 18, 16, 16);
    }
    rule(c, M, M + 66, CW, 5);
    if (!b) { c.fillStyle = INK; c.font = "italic 400 64px " + F.serif; c.fillText("Choose a disk.", M, M + 260); return; }
    var ky = M + 120;
    var kick = b.action + " \u00b7 " + b.format + (b.category ? " \u00b7 " + b.category.toUpperCase() : "");
    var dateW = b.date ? capsWidth(c, b.date.toUpperCase(), 26, 600, 3) : 0;
    caps(c, capsFit(c, kick, CW - dateW - 40, 26, 700, 4), M, ky, 26, 700, 4, MARITIME);
    if (b.date) caps(c, b.date.toUpperCase(), W - M, ky, 26, 600, 3, INK2, "right");
    // Foot: format / length / date-or-source, then the load line
    var foot = H - M - 168;
    rule(c, M, foot, CW, 4);
    fields(c, [["FORMAT", b.format], [b.timeLabel || "LENGTH", b.time || "NOT LISTED"], ["SOURCE", sourceOf(b) || "\u2014"]],
      M, foot + 44, CW, { label: 20, value: 30, gap: 36 });
    rule(c, M, H - M - 58, CW, 3, RULE);
    var kx = M + keycap(c, M, H - M - 6, 32, INK) + 18;
    caps(c, "ENTER OR CLICK THE DISK TO " + b.action, kx, H - M - 10, 24, 700, 3.5, INK);
    // Picture height follows the copy: the copy gets what it needs, the picture the rest.
    var py = ky + 30, credit = st.raw && b.stillCredit ? 46 : 0, gapTop = 52, bottomGap = 40;
    var avail = foot - bottomGap - py - credit - gapTop;
    var hasPic = st.raw !== null;
    var minP = hasPic ? 380 : 250, maxP = hasPic ? (st.raw && st.raw.aspect < 0.95 ? 700 : 600) : 460;
    var O = { headMax: 84, headMin: 46, headLh: 1.05, headLines: 4, headTrack: -0.012, byline: true, bySize: 34,
      descMax: 38, descMin: 30, descLines: 6, gap: 22 };
    var blk = copyBlock(c, b, CW, avail - minP, O);
    var ph = Math.max(minP, Math.min(maxP, avail - blk.h));
    blk = copyBlock(c, b, CW, avail - ph, O);
    if (st.raw) photo(c, b, st.raw, M, py, CW, ph, "mono", st);
    else if (st.raw === null) noPicture(c, b, M, py, CW, ph, { scale: 0.9 });
    else pendingPanel(c, M, py, CW, ph);
    if (credit) caps(c, b.stillCredit.toUpperCase(), W - M, py + ph + 34, 20, 600, 2.5, INK2, "right");
    blk.draw(M, py + ph + credit + gapTop);
  }

  /* =====================================================================================
   * Layout B: the Physical Archive index card (960 × 1200)
   * ===================================================================================== */
  function drawB(c, W, H, b, st) {
    var M = 56, CW = W - 2 * M;
    caps(c, "THE McLAUGHLIN TIMES", M, M + 22, 22, 700, 3.5, MARITIME);
    caps(c, "DISK ARCHIVE \u00b7 INDEX CARD", M, M + 56, 22, 600, 3.5, INK2);
    var cat = st.total ? pad2(st.index) : "\u2014";
    c.fillStyle = VERMILION; c.font = "600 92px " + F.mono;
    var cw = c.measureText(cat).width;
    c.fillText(cat, W - M - cw, M + 74);
    caps(c, "CAT. NO.", W - M - cw - 14, M + 24, 20, 600, 3, INK2, "right");
    if (st.total) caps(c, "OF " + pad2(st.total), W - M - cw - 14, M + 72, 20, 600, 3, INK2, "right");
    rule(c, M, M + 100, CW, 5, VERMILION);
    if (!b) { c.fillStyle = INK; c.font = "italic 400 58px " + F.serif; c.fillText("Choose a disk.", M, M + 260); return; }
    // The tape title, echoed from the disk's label
    var ty = M + 158;
    caps(c, "TAPE", M, ty, 20, 700, 3, MARITIME);
    c.fillStyle = INK; c.font = "500 36px " + F.mono;
    c.fillText(fitPlain(c, "\u201c" + (b.label || b.title).toUpperCase() + "\u201d", CW - 110), M + 96, ty + 4);
    rule(c, M, ty + 26, CW, 3, RULE);
    // Foot: field grid and the load line
    var foot = H - M - 74, gridTop = foot - 196;
    rule(c, M, gridTop, CW, 4, INK);
    var colW = CW / 2;
    var cells = [["FORMAT", b.format], [b.timeLabel || "LENGTH", b.time || "NOT LISTED"], ["SOURCE", sourceOf(b) || "\u2014"], ["DATE", b.date || "NOT LISTED"]];
    cells.forEach(function (cell, i) {
      var cx = M + (i % 2) * colW + (i % 2 ? 24 : 0), cy = gridTop + 44 + Math.floor(i / 2) * 96, w = colW - 24 - (i % 2 ? 0 : 8);
      caps(c, cell[0], cx, cy, 19, 700, 3, MARITIME);
      c.fillStyle = INK; c.font = "500 30px " + F.mono;
      var v = String(cell[1]);
      c.fillText(fitPlain(c, i === 2 ? v : v.toUpperCase(), w), cx, cy + 42);
    });
    rule(c, M, gridTop + 98, CW, 3, RULE);
    c.fillStyle = RULE; c.fillRect(M + colW - 1.5, gridTop + 14, 3, 170);
    rule(c, M, foot, CW, 4, INK);
    var kx = M + keycap(c, M, H - M - 4, 30, INK) + 16;
    caps(c, "TO LOAD: ENTER, OR CLICK DISK " + (st.total ? pad2(st.index) : ""), kx, H - M - 8, 23, 700, 3, INK);
    // Picture and copy share the middle
    var py = ty + 50, gapTop = 34, avail = gridTop - 34 - py - gapTop;
    var hasPic = st.raw !== null;
    var minP = hasPic ? 300 : 190, maxP = hasPic ? 480 : 320;
    var O = { headMax: 60, headMin: 36, headLh: 1.06, headLines: 4, headTrack: -0.01, byline: true, bySize: 29,
      descMax: 31, descMin: 26, descLines: 5, gap: 14, ruled: true };
    var blk = copyBlock(c, b, CW, avail - minP, O);
    var ph = Math.max(minP, Math.min(maxP, avail - blk.h));
    blk = copyBlock(c, b, CW, avail - ph, O);
    if (st.raw) {
      photo(c, b, st.raw, M, py, CW, ph, "mono", st, { k: 0.85 });
      c.strokeStyle = INK; c.lineWidth = 3; c.strokeRect(M + 1.5, py + 1.5, CW - 3, ph - 3);
    } else if (st.raw === null) noPicture(c, b, M, py, CW, ph, { scale: 0.75 });
    else pendingPanel(c, M, py, CW, ph);
    blk.draw(M, py + ph + gapTop);
  }

  /* =====================================================================================
   * Layout C: the Cinematic Editorial Preview (1600 × 2080)
   * ===================================================================================== */
  function drawC(c, W, H, b, st) {
    var M = 104, CW = W - 2 * M;
    if (!b) {
      c.fillStyle = MARITIME; c.fillRect(0, 0, W, 940);
      c.fillStyle = INK; c.font = "italic 400 90px " + F.serif; c.fillText("Choose a disk.", M, 1160); return;
    }
    var foot = H - M - 70;
    rule(c, M, foot, CW, 4);
    var kx = M + keycap(c, M, H - M + 4, 38, INK) + 22;
    caps(c, "ENTER OR CLICK THE DISK TO " + b.action, kx, H - M - 2, 30, 700, 4, INK);
    c.fillStyle = INK; c.font = "44px " + F.mast;
    var mw = c.measureText("The McLaughlin Times").width;
    c.fillText("The McLaughlin Times", W - M - mw, H - M + 2);
    // The copy first (it decides how tall the photograph can be)
    var top = 130 + 44, avail = foot - 70 - top;                // below the picture: source line + copy
    var hasPic = st.raw !== null;
    var minP = hasPic ? 860 : 640, maxP = hasPic ? (st.raw && st.raw.aspect < 0.95 ? 1300 : 1000) : 1100;
    var O = { headMax: 136, headMin: 68, headLh: 1.02, headLines: 4, headTrack: -0.018, byline: false,
      descMax: 50, descMin: 38, descLines: 5, gap: 40, descW: Math.min(CW, 1320) };
    var blk = copyBlock(c, b, CW, avail - minP, O);
    var ph = Math.max(minP, Math.min(maxP, avail - blk.h));
    blk = copyBlock(c, b, CW, avail - ph, O);
    if (st.raw) photo(c, b, st.raw, 0, 0, W, ph, "color", st, { center: true, dark: true });
    else if (st.raw === null) noPicture(c, b, 0, 0, W, ph, { dark: true, scale: 1.6, bottomPad: 120 });
    else pendingPanel(c, 0, 0, W, ph, true);
    // Badges on the picture's lower edge: format and length (vermilion), disk number (ink)
    var badge = (b.kind === "article" ? "" : "\u25B6 ") + b.format + (b.time ? "  \u00b7  " + b.time : "");
    var bw = capsWidth(c, badge, 34, 700, 4) + 56;
    c.fillStyle = VERMILION; c.fillRect(M - 28, ph - 44, bw, 88);
    caps(c, badge, M, ph + 12, 34, 700, 4, PAPER);
    if (st.total) {
      var nb = "DISK " + pad2(st.index) + " / " + pad2(st.total), nw = capsWidth(c, nb, 32, 500, 2, F.mono) + 48;
      c.fillStyle = INK; c.fillRect(W - M - nw + 24, ph - 44, nw, 88);
      caps(c, nb, W - M, ph + 12, 32, 500, 2, PAPER, "right", F.mono);
    }
    var y = ph + 130;
    var src = (b.byline || b.site || "").toUpperCase() + (b.date ? "  \u00b7  " + b.date.toUpperCase() : "");
    caps(c, capsFit(c, src, CW, 32, 700, 4), M, y, 32, 700, 4, MARITIME);
    blk.draw(M, y + 44);
  }

  var DRAW = { a: drawA, b: drawB, c: drawC };

  /* =====================================================================================
   * Surfaces
   * ===================================================================================== */
  var stats = { a: { last: 0, max: 0, avg: 0, n: 0 }, b: { last: 0, max: 0, avg: 0, n: 0 }, c: { last: 0, max: 0, avg: 0, n: 0 } };
  var live = [];                     // surfaces to redraw when the edition or fonts arrive

  function makeSurface(layout) {
    layout = DRAW[layout] ? layout : "a";
    var W = Math.round(DIMS[layout].w * PX_PER_M), H = Math.round(DIMS[layout].l * PX_PER_M);
    var canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
    var c = canvas.getContext("2d");
    var st = { item: null, index: 0, total: 0, raw: undefined, token: 0 };
    var s = {
      layout: layout, canvas: canvas, width: W, height: H, version: 0, currentId: null, onupdate: null,
      dims: DIMS[layout],
      show: function (item, opts) {
        opts = opts || {};
        var token = ++st.token;
        st.item = item || null;
        st.index = Math.max(0, Math.round(Number(opts.index) || 0));
        st.total = Math.max(0, Math.round(Number(opts.total) || 0));
        s.currentId = item ? item.id : null;
        if (item) ensureEdition();
        st.raw = item ? rawState(item) : null;
        draw(false, true);
        whenFonts().then(function (changed) { if (changed && token === st.token) draw(true); });
        if (item && st.raw === undefined) {
          getRaw(item).then(function (r) {
            // Late picture: only if this surface still shows the same item.
            if (token !== st.token || !st.item || st.item.id !== item.id) return;
            st.raw = r; draw(true);
          });
        }
      },
      redraw: function () { draw(true); },
    };
    // allowCut: may process a picture now (never inside show(): that is deferred to the next task).
    function draw(allowCut, timed) {
      var t0 = performance.now();
      st.allowCut = !!allowCut; st.needCut = false;
      c.save();
      c.textBaseline = "alphabetic"; c.textAlign = "left";
      c.drawImage(paperTile(W, H), 0, 0);
      try { DRAW[layout](c, W, H, st.item ? brief(st.item) : null, st); }
      catch (e) { if (window.console) console.warn("DeskSlip draw", layout, e); }
      c.restore();
      if (timed) {
        var dt = performance.now() - t0, S = stats[layout];
        S.last = +dt.toFixed(2); S.max = Math.max(S.max, S.last); S.avg = +((S.avg * S.n + dt) / (S.n + 1)).toFixed(2); S.n++;
      }
      s.version++;
      if (st.needCut) {
        var token = st.token;
        setTimeout(function () { if (token === st.token) draw(true); }, 0);
      }
      if (typeof s.onupdate === "function") { try { s.onupdate(s.version, s); } catch (_) { /* caller */ } }
      if (api && typeof api.onupdate === "function") { try { api.onupdate(s.version, s); } catch (_) { /* integrator */ } }
    }
    live.push(s);
    if (live.length > 16) live.shift();
    draw(true);
    return s;
  }
  listeners.push(function () { live.forEach(function (s) { if (s.currentId != null) s.redraw(); }); });

  /* Fonts: draw now, redraw once the faces are ready. */
  var fontsReady = null;
  function whenFonts() {
    if (fontsReady) return fontsReady;
    if (!document.fonts || !document.fonts.load) return (fontsReady = Promise.resolve(false));
    var specs = ["50px UnifrakturMaguntia", "600 60px Newsreader", "400 30px Newsreader", "italic 500 30px Newsreader", "500 60px Newsreader",
      "600 20px Inter", "700 20px Inter", "500 20px \"IBM Plex Mono\"", "600 20px \"IBM Plex Mono\""];
    var all = specs.every(function (sp) { try { return document.fonts.check(sp); } catch (_) { return true; } });
    if (all) return (fontsReady = Promise.resolve(false));
    fontsReady = Promise.all(specs.map(function (sp) { return document.fonts.load(sp).catch(function () {}); })).then(function () { return true; });
    return fontsReady;
  }

  /* Fallback text panel (DOM, lower-left) */
  function fillFallback(el, item, opts) {
    if (!el) return;
    el.classList.add("desk-slipfb");
    if (!item) { el.replaceChildren(); el.hidden = true; return; }
    el.hidden = false;
    opts = opts || {};
    var b = brief(item);
    var kick = document.createElement("p");
    kick.className = "desk-slipfb__kicker";
    kick.textContent = [b.format, b.time, b.who, b.date].filter(Boolean).join(" \u00b7 ");
    var title = document.createElement("h2");
    title.className = "desk-slipfb__title";
    title.textContent = b.title;
    var nodes = [kick, title];
    var s = b.description || b.cited;
    if (s) {
      var p = document.createElement("p");
      p.className = "desk-slipfb__summary";
      p.textContent = s;
      nodes.push(p);
    }
    var hint = document.createElement("p");
    hint.className = "desk-slipfb__hint";
    hint.textContent = "\u21B5 Enter or click the disk to " + b.action.toLowerCase();
    nodes.push(hint);
    if (opts.total) el.setAttribute("aria-label", "Disk " + (opts.index || 1) + " of " + opts.total + ": " + b.title);
    el.replaceChildren.apply(el, nodes);
  }

  /* The legacy single slip (desk.js today) is an 'a' surface. */
  var legacy = makeSurface("a");
  var api = {
    PX_PER_M: PX_PER_M,
    dims: DIMS,
    surface: makeSurface,
    brief: brief,
    prefetch: prefetch,
    setEdition: setEdition,
    stats: stats,
    canvas: legacy.canvas,
    width: legacy.width,
    height: legacy.height,
    onupdate: null,
    show: function (item, opts) { legacy.show(item, opts); },
    summary: summary,
    meta: meta,
    fillFallback: fillFallback,
    stillUrl: stillUrl,
    // Pictures, shared with disk-label.js (one cache for every printed face):
    //   state(item) → undefined (not loaded yet) | null (none / unusable) | raw {img, crop, aspect, url}
    //   load(item)  → Promise<raw|null>   (cached, de-duplicated, CORS-clean or null)
    //   cut(raw, w, h, 'mono'|'color', focusY) → canvas (cached, paper-toned for 'mono')
    //   hasCut(raw, w, h, tone) → is that crop already processed (cheap to draw now)?
    picture: { state: rawState, load: getRaw, cut: cut,
      hasCut: function (r, w, h, tone) { return !!r && cuts.has(r.url + "|" + w + "x" + h + "|" + tone); } },
    whenFonts: whenFonts,
    _fixThe: fixThe, _cleanNote: cleanNote,
  };
  Object.defineProperty(api, "version", { get: function () { return legacy.version; }, enumerable: true });
  Object.defineProperty(api, "currentId", { get: function () { return legacy.currentId; }, enumerable: true });
  window.DeskSlip = api;
})();
