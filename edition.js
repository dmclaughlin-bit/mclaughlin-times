/*
 * Edition loader: turns an edition JSON (handoff/schema/edition.schema.json) into magazine pages,
 * then starts the page-flip engine (app.js).
 *
 * Which edition: ?edition=<address of an edition JSON>, else handoff/editions/2026-12-21.json.
 * Paths inside the edition (images, video, posters) are relative to the folder above editions/
 * (handoff/ for the local copy), so a hosted edition can use the same layout.
 * If the edition can't be loaded, the placeholder pages from content.js are shown instead.
 *
 * Because app.js draws each page as an image, everything a page needs must be embedded:
 *   - images are loaded, scaled to page size and inlined as data URLs;
 *   - the edition's fonts are loaded, and a copy of their @font-face rules with the font files
 *     inlined is handed to app.js (window.MAG_FONT_CSS) for drawing pages.
 * Text from the edition is always escaped; only http(s) addresses are used for links and embeds.
 */
/* MAG-SOURCES:BEGIN
 * What the Mac screen shows: the ORIGINAL outside items behind an edition (the articles, videos and
 * posts it was built from), never the magazine's own copy. Pure functions, no page access, so they
 * can be tested on their own (window.MagSources).
 *
 * Where the outside items live in an edition:
 *   - human_achievement_and_nature.videos[]  local films (direct_mp4), YouTube videos and Shorts,
 *                                             X and Instagram posts (x_embed / instagram_embed)
 *   - long_form_diet.items[]                  long videos (title, channel, url, duration, minutes, why)
 *   - reading_list.items[]                    articles and X posts (kind, title, outlet, url, minutes)
 *   - source_citations[]                      every source (id, title, publisher, url, source_type)
 *   - each section's primary_source, links[] and sources[] point at those citations
 *
 * Citations kept: news, analysis and essay (readable articles), video, x_post, and any citation whose
 * address is an X or Instagram post (e.g. official statements posted on X). Left out on purpose:
 * government pages and forecasts, legislation and bill text, central-bank releases, market data,
 * scientific papers, primary documents and imagery pages; they are reference material, not reading.
 */
(function () {
  "use strict";
  const list = (x) => (Array.isArray(x) ? x : []);
  const str = (x) => (x == null ? "" : String(x).trim());
  const httpUrl = (u) => {
    try { const x = new URL(str(u)); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (_) { return ""; }
  };

  // One address per item: lower-case host without "www.", no hash, no tracking parameters, no
  // trailing slash. twitter.com becomes x.com. Returns "" for anything that isn't http(s).
  const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|igsh|ref_src|ref_url|cmpid|ocid|smid|cmp)$/i;
  function canonicalUrl(u) {
    const h = httpUrl(u);
    if (!h) return "";
    const x = new URL(h);
    x.hash = "";
    x.hostname = x.hostname.toLowerCase().replace(/^www\./, "").replace(/^(mobile\.)?twitter\.com$/, "x.com").replace(/^mobile\.x\.com$/, "x.com");
    const host = x.hostname;
    for (const k of Array.from(x.searchParams.keys())) {
      // YouTube: only v= matters. X and Instagram: no parameter matters. Elsewhere: drop tracking only.
      const drop = /(^|\.)youtube\.com$/.test(host) ? k !== "v" : host === "x.com" || host === "instagram.com" ? true : TRACKING.test(k);
      if (drop) x.searchParams.delete(k);
    }
    x.searchParams.sort();
    x.pathname = x.pathname.replace(/\/+$/, "") || "/";
    let out = x.href;
    if (x.pathname === "/" && !x.search) out = out.replace(/\/$/, "");
    return out;
  }

  // The 11-character YouTube id from watch?v=, youtu.be/, /shorts/, /embed/ or /live/ addresses ("" otherwise).
  function youtubeId(u) {
    const h = httpUrl(u);
    if (!h) return "";
    const x = new URL(h), host = x.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, "");
    let id = "";
    if (host === "youtu.be") id = x.pathname.split("/")[1] || "";
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = x.searchParams.get("v") || (x.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/) || [])[1] || "";
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
  }
  // X posts: x.com/<user>/status/<digits>. Instagram posts: instagram.com/(p|reel|tv)/<code>.
  const xPost = (u) => { const m = /^https:\/\/x\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})(?:$|[/?])/.exec(canonicalUrl(u)); return m ? { user: m[1], url: `https://x.com/${m[1]}/status/${m[2]}` } : null; };
  const igPost = (u) => { const m = /^https:\/\/instagram\.com\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/.exec(canonicalUrl(u)); return m ? { url: `https://www.instagram.com/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/` } : null; };

  // A short handwritten-tape title (1–5 words) from the original title.
  const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "vs", "with"]);
  function tapeLabel(title) {
    const toWords = (t) => t.replace(/[“”"‘’]/g, (c) => (c === "’" || c === "‘" ? "'" : "")).split(/\s+/)
      .map((x) => x.replace(/^'(.+)'([^\w]*)$/, "$1$2").replace(/^'(?=\w)/, "").replace(x.includes(".", 1) && /\w\.\w/.test(x) ? /[^\w.%']+$/ : /[^\w%']+$/, "").replace(/^[^\w@]+/, ""))
      .map((x) => (/^\w+'$/.test(x) && !/s'$/i.test(x) ? x.slice(0, -1) : x)).filter(Boolean);
    // Keep the part before ":", " — ", " | " or "("; if that is a single word (a handle or a tag like
    // "Portal:"), use the part after the colon instead.
    const t = str(title).replace(/#\w+/g, " ");
    const head = t.split(/:\s|\s[—–|]\s|\s-\s|\(/)[0];
    let w = toWords(head);
    const afterColon = t.slice(head.length).startsWith(": ") ? t.slice(head.length + 2).split(/:\s|\s[—–|]\s|\s-\s|\(/)[0] : "";
    if (w.length <= 1 && toWords(afterColon).length > 1) w = toWords(afterColon);
    while (w.length > 1 && /^(the|a|an)$/i.test(w[0])) w.shift();
    w = w.slice(0, 5);
    while (w.length > 1 && (SMALL.has(w[w.length - 1].toLowerCase()) || /^(is|are|was|were|that|its|this)$/i.test(w[w.length - 1]))) w.pop();
    return w.map((x, i) => (x.startsWith("@") || /[A-Z].*[A-Z]|\d/.test(x) ? x
      : i > 0 && SMALL.has(x.toLowerCase()) ? x.toLowerCase() : x.charAt(0).toUpperCase() + x.slice(1))).join(" ");
  }
  // "1:05:24" or "4:54" → minutes (rounded up); "" if not a clock time.
  function minutesOf(duration) {
    const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(str(duration));
    return m ? Math.max(1, Math.ceil(((+m[1] || 0) * 3600 + +m[2] * 60 + +m[3]) / 60)) : null;
  }
  // "Aeon · Peter Sahlins · Dec 21" → publisher Aeon, creator Peter Sahlins (dates dropped).
  function splitOutlet(outlet) {
    const parts = str(outlet).split(/\s+·\s+/).filter((p) => p && !/^[A-Z][a-z]{2,8}\.? \d{1,2}(, \d{4})?$/.test(p));
    return { publisher: parts[0] || "", creator: parts.slice(1).join(", ") };
  }
  // "Old Ships Company (YouTube)" → creator Old Ships Company, publisher YouTube; "X · @user" → X, @user.
  function splitPublisher(p) {
    const s = str(p);
    let m = /^(.*?)\s*\((YouTube|X|Instagram)\)$/.exec(s);
    if (m) return { publisher: m[2], creator: m[1] };
    m = /^(X|Instagram)\s*·\s*(.+)$/.exec(s);
    if (m) return { publisher: m[1], creator: m[2] };
    return { publisher: s, creator: "" };
  }

  const TYPE = { article: "READ", video: "VIDEO", short: "SHORT", film: "FILM", x: "POST", instagram: "POST" };
  const GROUP = { article: "read", video: "watch", short: "watch", film: "watch", x: "posts", instagram: "posts" };
  const READABLE = new Set(["news", "analysis", "essay"]);

  /*
   * buildScreenItems(edition, { assetUrl, additions }) → { items, missing, excluded }
   *   assetUrl(path): turns an edition-relative media path into an address (default: unchanged).
   *   additions: extra videos (local-additions.json "videos"); the page merges these before calling,
   *              so this is only for tests.
   */
  function buildScreenItems(ed, opts = {}) {
    const d = ed || {};
    const asset = typeof opts.assetUrl === "function" ? opts.assetUrl : (p) => str(p);
    const missing = [], excluded = [];
    const miss = (where, id, problem) => missing.push({ where, id: str(id), problem });
    const items = [];
    const byKey = new Map(); // "sid:S3", "yt:<id>", "url:<canonical>" → entry

    const keysOf = (e) => [e.sourceId && "sid:" + e.sourceId, e.youtube && "yt:" + e.youtube, e._canon && "url:" + e._canon].filter(Boolean);
    const RANK = { film: 4, short: 3, video: 2, x: 2, instagram: 2, article: 1 };
    // Add an item, or merge it into one already seen (same source id, YouTube id or address).
    function add(e) {
      e._canon = canonicalUrl(e.url);
      const hit = keysOf(e).map((k) => byKey.get(k)).find(Boolean);
      if (!hit) {
        items.push(e);
        keysOf(e).forEach((k) => byKey.set(k, e));
        return e;
      }
      // Merge: keep what the first record had, fill the blanks from this one; the more specific kind wins.
      for (const k of Object.keys(e)) {
        if (k === "kind" || k === "_order") continue;
        if ((hit[k] === "" || hit[k] == null) && e[k] !== "" && e[k] != null) hit[k] = e[k];
      }
      if ((RANK[e.kind] || 0) > (RANK[hit.kind] || 0)) hit.kind = e.kind;
      keysOf(hit).forEach((k) => byKey.set(k, hit));
      return hit;
    }
    const blank = (o) => Object.assign({ id: "", kind: "", group: "", type: "", title: "", label: "", creator: "", publisher: "",
      url: "", youtube: "", src: "", poster: "", duration: "", minutes: null, description: "", sourceId: "" }, o);

    const cites = new Map(list(d.source_citations).map((c) => [str(c && c.id), c]));
    const citeByUrl = new Map();
    for (const c of cites.values()) { const k = canonicalUrl(c && c.url); if (k && !citeByUrl.has(k)) citeByUrl.set(k, c); }

    // 1. The feed's videos and posts (plus local additions).
    const videos = list(d.human_achievement_and_nature && d.human_achievement_and_nature.videos).concat(list(opts.additions));
    videos.forEach((v, i) => {
      if (!v || typeof v !== "object") return;
      const where = `human_achievement_and_nature.videos[${i}]`;
      const es = str(v.embed_strategy), dur = str(v.duration) === "unknown" ? "" : str(v.duration);
      const base = { title: str(v.title), creator: str(v.creator), publisher: str(v.platform), poster: v.poster_file ? asset(v.poster_file) : "",
        duration: dur, minutes: minutesOf(dur), sourceId: str(v.source_id) };
      if (es === "direct_mp4") {
        if (!str(v.direct_media_url)) return miss(where, v.id, "direct_mp4 without direct_media_url");
        add(blank({ ...base, kind: "film", url: httpUrl(v.url) || httpUrl(v.fallback_url), src: asset(v.direct_media_url) }));
      } else if (es === "youtube_embed") {
        const id = youtubeId(v.post_url) || youtubeId(v.url) || (/^[A-Za-z0-9_-]{11}$/.test(str(v.embed_id)) ? str(v.embed_id) : "");
        if (!id) return miss(where, v.id || v.title, "YouTube video without a usable video id");
        const short = String(v.aspect_ratio || "") === "9:16" || v.format === "short" || /\/shorts\//.test(str(v.post_url) + str(v.url));
        add(blank({ ...base, kind: short ? "short" : "video", youtube: id,
          url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`, publisher: base.publisher || "YouTube" }));
      } else if (es === "x_embed" || es === "instagram_embed") {
        const isX = es === "x_embed";
        const p = isX ? xPost(v.post_url) || xPost(v.url) : igPost(v.post_url) || igPost(v.url);
        if (!p) return miss(where, v.id || v.title, `${isX ? "X" : "Instagram"} post without a valid post address (post_url ${JSON.stringify(str(v.post_url))})`);
        add(blank({ ...base, kind: isX ? "x" : "instagram", url: p.url, publisher: isX ? "X" : "Instagram",
          creator: base.creator || (p.user ? "@" + p.user : "") }));
      } else miss(where, v.id || v.title, `unknown embed_strategy ${JSON.stringify(es)}`);
    });

    // 2. Long-form diet: long videos.
    list(d.long_form_diet && d.long_form_diet.items).forEach((r, i) => {
      if (!r) return;
      const where = `long_form_diet.items[${i}]`, url = httpUrl(r.url);
      if (!url) return miss(where, r.title, "no usable http(s) url");
      const id = youtubeId(url), dur = str(r.duration);
      add(blank({ kind: "video", title: str(r.title), creator: str(r.channel), publisher: id ? "YouTube" : splitOutlet(r.channel).publisher,
        url: id ? `https://www.youtube.com/watch?v=${id}` : url, youtube: id, duration: dur,
        minutes: Number.isFinite(+r.minutes) && r.minutes !== "" ? +r.minutes : minutesOf(dur), description: str(r.why) }));
    });

    // 3. Reading list: articles, X posts and videos.
    list(d.reading_list && d.reading_list.items).forEach((r, i) => {
      if (!r) return;
      const where = `reading_list.items[${i}]`, url = httpUrl(r.url), kind = str(r.kind) || "article";
      if (!url) return miss(where, r.title, "no usable http(s) url");
      const mins = Number.isFinite(+r.minutes) && r.minutes !== "" ? +r.minutes : null;
      const o = splitOutlet(r.outlet);
      const xp = xPost(url), ig = igPost(url), yt = youtubeId(url);
      if (kind === "x_post" || xp || ig) {
        if (!xp && !ig) return miss(where, r.title, `x_post with an invalid post address ${JSON.stringify(url)}`);
        add(blank({ kind: xp ? "x" : "instagram", title: str(r.title), url: (xp || ig).url, publisher: xp ? "X" : "Instagram",
          creator: o.creator || o.publisher || (xp ? "@" + xp.user : ""), minutes: mins }));
      } else if (kind === "video" || yt) {
        add(blank({ kind: "video", title: str(r.title), url: yt ? `https://www.youtube.com/watch?v=${yt}` : url, youtube: yt,
          publisher: yt ? "YouTube" : o.publisher, creator: o.creator, minutes: mins }));
      } else if (kind === "article") {
        add(blank({ kind: "article", title: str(r.title), url, publisher: o.publisher, creator: o.creator, minutes: mins }));
      } else excluded.push({ where, id: str(r.title), reason: `reading-list kind ${kind}` });
    });

    // 4. Citations: readable articles, videos and posts. Their titles and publishers are the originals.
    for (const c of cites.values()) {
      if (!c) continue;
      const where = `source_citations[${str(c.id)}]`, url = httpUrl(c.url), type = str(c.source_type);
      if (!url) { miss(where, c.id, "no usable http(s) url"); continue; }
      const sp = splitPublisher(c.publisher), xp = xPost(url), ig = igPost(url), yt = youtubeId(url);
      const common = { title: str(c.title), sourceId: str(c.id), creator: str(c.author) || sp.creator, publisher: sp.publisher };
      if (xp || ig) {
        add(blank({ ...common, kind: xp ? "x" : "instagram", url: (xp || ig).url, publisher: xp ? "X" : "Instagram",
          creator: common.creator || (xp ? "@" + xp.user : "") }));
      } else if (type === "x_post") {
        miss(where, c.id, `x_post citation with an invalid post address ${JSON.stringify(url)}`);
      } else if (type === "video") {
        const short = /\/shorts\//.test(url);
        add(blank({ ...common, kind: yt ? (short ? "short" : "video") : "video", youtube: yt, publisher: yt ? "YouTube" : sp.publisher,
          url: yt ? (short ? `https://www.youtube.com/shorts/${yt}` : `https://www.youtube.com/watch?v=${yt}`) : url }));
      } else if (READABLE.has(type)) {
        add(blank({ ...common, kind: "article", url }));
      } else excluded.push({ where, id: str(c.id), reason: `source_type ${type || "(none)"}: ${str(c.title)}` });
    }

    // 5. What the sections point at: every source id must resolve; links are matched to citations by
    //    id or address. Unlisted X / Instagram links are still real posts and are kept; any other
    //    unlisted link has no original title or publisher, so it is reported, not invented.
    const SECTIONS = ["business_science_tech", "wire", "global_intelligence", "ohio_desk", "intellectual_discovery"];
    const sectionList = SECTIONS.flatMap((k) => (Array.isArray(d[k]) ? d[k].map((s, i) => [`${k}[${i}]`, s]) : d[k] ? [[k, d[k]]] : []));
    if (d.financial_markets) sectionList.push(["financial_markets", d.financial_markets]);
    for (const [where, s] of sectionList) {
      if (!s || typeof s !== "object") continue;
      for (const id of list(s.sources)) if (!cites.has(str(id))) miss(`${where}.sources`, id, "source id not found in source_citations");
      const refs = (s.primary_source ? [["primary_source", s.primary_source]] : []).concat(list(s.links).map((l, i) => [`links[${i}]`, l]));
      for (const [w, ref] of refs) {
        if (!ref || typeof ref !== "object") continue;
        const sid = str(ref.source_id), url = httpUrl(ref.url);
        if (sid && !cites.has(sid)) { miss(`${where}.${w}`, sid, "source_id not found in source_citations"); continue; }
        if (sid || citeByUrl.has(canonicalUrl(url))) continue; // resolved; handled with the citations above
        if (!url) { miss(`${where}.${w}`, ref.label, "link without a usable http(s) url"); continue; }
        const xp = xPost(url), ig = igPost(url);
        if (xp || ig) {
          add(blank({ kind: xp ? "x" : "instagram", title: str(ref.label), url: (xp || ig).url, publisher: xp ? "X" : "Instagram",
            creator: xp ? "@" + xp.user : "" }));
        } else miss(`${where}.${w}`, url, "link not listed in source_citations (no original title or publisher); left out");
      }
    }

    // Finish each entry: stable id, type, group, label; drop anything without an address or id.
    const out = [];
    for (const e of items) {
      if (!e.url && !e.youtube && !e.src) { miss("screen", e.title, "no usable url, YouTube id or local file"); continue; }
      e.url = e.url || "";
      e.id = e.sourceId || (e.youtube ? "yt:" + e.youtube : "url:" + (e._canon || canonicalUrl(e.url) || e.src));
      e.type = TYPE[e.kind]; e.group = GROUP[e.kind];
      if (!e.title) e.title = e.creator || e.url;
      e.label = tapeLabel(e.title) || tapeLabel(e.creator);
      delete e._canon;
      out.push(e);
    }
    // Default order: watch (films, long videos, Shorts), then read, then posts.
    const ORDER = { film: 0, video: 1, short: 2, article: 3, x: 4, instagram: 4 };
    out.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]); // stable: keeps feed order inside each kind
    return { items: out, missing, excluded };
  }

  window.MagSources = { buildScreenItems, canonicalUrl, youtubeId, tapeLabel };
})();
/* MAG-SOURCES:END */

(function () {
  "use strict";

  const ARCHIVE_EDITIONS = [
    { file: "handoff/editions/2026-12-21-issue-02.json", label: "002" },
    { file: "handoff/editions/2026-12-21.json", label: "001" },
  ];
  const DEFAULT_EDITION = ARCHIVE_EDITIONS[0].file;
  const IMG_MAX = 1800; // longest side of embedded images, in pixels

  /* ---------- Small helpers ---------- */
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Inline markup from the edition: *italic* and [label](url). Links are shown as text (the page is
  // an image), so only their label is kept.
  const md = (s) => esc(s)
    .replace(/\[([^\]]+)\]\((?:[^)\s]+)\)/g, '<span class="ed-link">$1</span>')
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  const httpUrl = (u) => {
    try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (_) { return ""; }
  };
  const list = (x) => (Array.isArray(x) ? x : []);
  const ytIdOk = (id) => /^[A-Za-z0-9_-]{6,20}$/.test(String(id || ""));

  let base = location.href; // folder that edition paths are relative to
  const assetUrl = (p) => { try { return new URL(String(p), base).href; } catch (_) { return ""; } };

  // Load an image and return it scaled down and inlined as a data URL ("" if it can't be loaded).
  const imgCache = new Map();
  function inlineImage(path) {
    if (!path) return Promise.resolve("");
    const url = assetUrl(path);
    if (!imgCache.has(url)) {
      imgCache.set(url, new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        const draw = (img) => {
            const k = Math.min(1, IMG_MAX / Math.max(img.naturalWidth, img.naturalHeight));
            const cv = document.createElement("canvas");
            cv.width = Math.max(1, Math.round(img.naturalWidth * k));
            cv.height = Math.max(1, Math.round(img.naturalHeight * k));
            cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
            return /\.png$/i.test(url) ? cv.toDataURL("image/png") : cv.toDataURL("image/jpeg", 0.86);
        };
        img.onload = () => { try { resolve(draw(img)); } catch (_) { resolve(""); } };
        img.onerror = async () => {
          // Some browsers cancel a direct <img> request for certain files (net::ERR_ABORTED).
          // Retry through fetch + a blob URL before giving up.
          try {
            const r = await fetch(url, { cache: "no-store" });
            if (!r.ok) throw new Error("status " + r.status);
            const b = await r.blob();
            const bu = URL.createObjectURL(b);
            const im2 = new Image();
            im2.onload = () => { try { resolve(draw(im2)); } catch (_) { resolve(""); } finally { URL.revokeObjectURL(bu); } };
            im2.onerror = () => { URL.revokeObjectURL(bu); resolve(""); };
            im2.src = bu;
          } catch (_) { resolve(""); }
        };
        img.src = url;
      }));
    }
    return imgCache.get(url);
  }

  /* ---------- Fonts for page drawing ---------- */
  // Only the faces the pages use are embedded (keeps each page image smaller).
  const FONT_LOADS = [
    '400 1em "UnifrakturMaguntia"', '400 1em "Instrument Serif"', 'italic 400 1em "Instrument Serif"',
    '300 1em "Newsreader"', '400 1em "Newsreader"', '500 1em "Newsreader"', '600 1em "Newsreader"', 'italic 400 1em "Newsreader"',
    '400 1em "Inter"', '600 1em "Inter"', '300 1em "IBM Plex Mono"', '400 1em "IBM Plex Mono"',
  ];
  const SKIP_FONT_FILES = /Inter-Italic|IBMPlexMono-(Medium|SemiBold)/;
  async function prepareFonts() {
    try { await Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))); } catch (_) { /* fall back */ }
    try { await document.fonts.ready; } catch (_) { /* ignore */ }
    const rules = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let cssRules;
      try { cssRules = sheet.cssRules; } catch (_) { continue; }
      for (const rule of Array.from(cssRules)) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        const src = rule.style.getPropertyValue("src");
        const m = /url\(["']?([^"')]+)["']?\)/.exec(src);
        if (!m || SKIP_FONT_FILES.test(m[1])) continue;
        const fileUrl = new URL(m[1], sheet.href || location.href).href;
        rules.push(fetch(fileUrl).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => new Promise((res) => {
          const fr = new FileReader();
          fr.onload = () => res(rule.cssText.replace(m[0], `url("${fr.result}")`));
          fr.onerror = () => res("");
          fr.readAsDataURL(b);
        })).catch(() => ""));
      }
    }
    const css = (await Promise.all(rules)).filter(Boolean).join("\n");
    if (css) window.MAG_FONT_CSS = css;
  }

  /* ---------- Page pieces ---------- */
  let cites = new Map(), title = "The McLaughlin Times", dateline = "";
  const ILLU = "Illustration · AI-generated";
  const kicker = (k) => (k ? `<div class="ed-kicker">${esc(k)}</div>` : "");
  const index = (n, label, right) => `<div class="ed-index"><b>${esc(n)}</b><span>${esc(label)}</span>${right ? `<span>${esc(right)}</span>` : ""}</div>`;
  function sourcesLine(ids) {
    const names = [];
    for (const id of list(ids)) {
      const key = typeof id === "string" ? id : id && id.source_id;
      const c = cites.get(key);
      if (c && !names.includes(c.publisher)) names.push(c.publisher);
    }
    return names.length ? `<div class="ed-sources">Sources · ${names.map(esc).join(" · ")}</div>` : "";
  }
  const STATUS_LABEL = { claimed_unverified: "Claimed · unverified", verified: "Verified", reported: "Reported" };
  const status = (s) => {
    const st = STATUS_LABEL[s.claim_status];
    return st ? `<span class="ed-status">${esc(st)}${s.status_note ? ` — ${esc(s.status_note)}` : ""}</span>` : "";
  };
  const hedCls = (h) => (String(h || "").length > 64 ? "ed-hed ed-hed--l" : "ed-hed");
  const shortSection = (k) => String(k || "").split("·")[0].trim();
  const firstSentence = (t) => { const m = /^(.{40,220}?[.!?])(\s|$)/.exec(String(t || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")); return m ? m[1] : ""; };
  const bleedCap = (text, badge, isRender) => `<div class="ed-bleed__cap"><span>${md(text)}</span>${badge ? `<span class="ed-badge ${isRender ? "is-render" : ""}">${esc(badge)}</span>` : ""}</div>`;

  /* Measuring: pages are laid out in cqh, so a 770 × 1000 px test page behaves like the real one. */
  let meas = null;
  function overflows(html) {
    if (!meas) {
      meas = document.createElement("div");
      meas.className = "page-box";
      meas.setAttribute("aria-hidden", "true");
      meas.style.cssText = "position:fixed;left:-10000px;top:0;width:770px;height:1000px;visibility:hidden;pointer-events:none;";
      document.body.appendChild(meas);
    }
    meas.innerHTML = html;
    const ed = meas.firstElementChild;
    const fl = ed.querySelector(".ed-flow");
    if (fl && fl.scrollHeight > fl.clientHeight + 1) return true;
    return ed.scrollHeight > ed.clientHeight + 1;
  }
  // Words of a paragraph, keeping [label](url) links whole so a split never breaks one.
  const words = (t) => String(t).match(/\[[^\]]*\]\([^)]*\)\S*|\S+/g) || [];

  // A video plate. Local files become <video> (played over the page); YouTube becomes a player.
  async function videoFigure(v, opts = {}) {
    const poster = v.poster_file ? await inlineImage(v.poster_file) : "";
    const badge = v.media_nature === "rendering" ? "RENDERING" : v.verification_badge || "";
    let media = "";
    if (v.embed_strategy === "direct_mp4" && v.direct_media_url) {
      media = `<video src="${esc(assetUrl(v.direct_media_url))}" ${v.poster_file ? `poster="${esc(assetUrl(v.poster_file))}"` : ""} ${poster ? `data-poster="${poster}"` : ""} controls playsinline preload="metadata"></video>`;
    } else if (v.embed_strategy === "youtube_embed" && ytIdOk(v.embed_id)) {
      media = `<div data-youtube="${esc(v.embed_id)}" role="img" aria-label="${esc(v.title)}"></div>`;
    } else {
      media = poster ? `<div class="vph" style="background:url('${poster}') center/cover"></div>` : `<div class="vph"></div>`;
    }
    const inner = `<span class="video-badge">${esc(v.platform || "Video")}</span>${media}`;
    return `
      <figure class="video-block ed-video ${opts.sideways ? "sideways" : ""}" data-no-flip>
        ${opts.sideways ? `<div class="sideways-inner">${inner}</div>` : inner}
        <figcaption class="ed-video__cap">
          <strong>${md(v.title)}</strong>
          <span>${esc(v.creator || "")}${v.duration && v.duration !== "unknown" ? ` · ${esc(v.duration)}` : ""}${badge ? ` · ${esc(badge)}` : ""}</span>
        </figcaption>
      </figure>`;
  }

  // X / Instagram post laid out in the magazine's own style.
  async function postCard(v) {
    const poster = v.poster_file ? await inlineImage(v.poster_file) : "";
    const isX = v.embed_strategy === "x_embed";
    const handle = (httpUrl(v.post_url).match(/(?:x|instagram)\.com\/([^/]+)\//) || [])[1];
    return `
      <article class="ed-post ${isX ? "is-x" : "is-ig"}" data-post data-url="${esc(httpUrl(v.post_url))}">
        <header class="ed-post__head">
          <span class="ed-post__avatar">${esc((v.creator || "?").trim().charAt(0))}</span>
          <span class="ed-post__who"><strong>${esc(v.creator || "")}</strong><span>${handle && !/^(reel|p)$/.test(handle) ? "@" + esc(handle) : esc(v.platform || "")}</span></span>
          <span class="ed-post__mark">${isX ? "X" : "Instagram"}</span>
        </header>
        <div class="ed-post__media ${isX ? "" : "is-tall"}" ${poster ? `style="background-image:url('${poster}')"` : ""}>${poster ? "" : `<span>${isX ? "Video post" : "Reel"}</span>`}</div>
        <p class="ed-post__text">${md(v.title)}</p>
        <footer class="ed-post__foot">${v.duration && v.duration !== "unknown" ? esc(v.duration) + " · " : ""}${esc(httpUrl(v.post_url).replace(/^https?:\/\/(www\.)?/, ""))}</footer>
        ${httpUrl(v.post_url) ? `<a class="ed-post__open" href="${esc(httpUrl(v.post_url))}" target="_blank" rel="noopener">Open the post on ${isX ? "X" : "Instagram"} ↗</a>` : ""}
      </article>`;
  }
  // The official embed slot: the page shows a placeholder; the real embed is placed over it.
  function embedSlot(v) {
    const url = httpUrl(v.post_url);
    const kind = v.embed_strategy === "x_embed" ? "x" : "instagram";
    return `
      <figure class="ed-embed" data-no-flip>
        <div class="ed-embed__label">${kind === "x" ? "X" : "Instagram"} · official embed</div>
        <div class="ed-embed__slot" data-embed="${kind}" data-url="${esc(url)}">
          <div class="ed-embed__wait">${esc(v.creator || "")}<br><span>${esc(url.replace(/^https?:\/\/(www\.)?/, ""))}</span></div>
        </div>
      </figure>`;
  }

  /* ---------- Pages ---------- */
  async function buildPages(d) {
    const meta = d.metadata || {};
    title = meta.publication || title;
    dateline = meta.dateline || meta.edition_date || "";
    cites = new Map(list(d.source_citations).map((c) => [c.id, c]));
    const H = d.human_achievement_and_nature || {};
    const images = list(H.images), videos = list(H.videos);
    const byId = new Map(images.map((im) => [im.id, im]));
    const world = list(d.global_intelligence)[0], ai = list(d.business_science_tech)[0], ohio = list(d.ohio_desk)[0];
    const disc = list(d.intellectual_discovery)[0];
    const fm = d.financial_markets || {};
    const W = d.weather || {};
    const bias = list(d.bias_analyses);
    const biasFor = (s) => s && bias.find((b) => b.id === s.bias_analysis_id);
    // Editorial illustrations (generated for this edition, labelled as such on the page).
    const art = {};
    // An edition may name its own (edition-relative path in illustrations.<slot>.file); otherwise the
    // local defaults in media/generated/ are used.
    const ill = d.illustrations || {};
    await Promise.all(["cover", "ai", "world", "ohio", "back"].map(async (k) => {
      const own = ill[k] && ill[k].file ? await inlineImage(ill[k].file) : "";
      art[k] = own || await inlineImage(new URL(`media/generated/${k}.jpg`, location.href).href);
    }));

    // What the Mac shows: the original outside articles, videos and posts behind this edition (never
    // the magazine's own copy). Raw data; the screen escapes it. See MagSources at the top of this file.
    const screen = window.MagSources.buildScreenItems(d, { assetUrl });
    window.MAG_SCREEN = screen.items;
    window.MAG_SCREEN_MISSING = screen.missing;
    if (screen.missing.length) console.warn(`Mac screen: ${screen.missing.length} source reference(s) couldn't be used; see window.MAG_SCREEN_MISSING.`);
    window.MAG_COVER = { image: art.cover, title, dateline, lead: ai ? String(ai.headline).split(/\s+as\s+/i)[0] : "" };
    const pages = [], toc = [];
    const sideOfNext = () => (pages.length % 2 ? "left" : "right"); // index 1 is page 2, a left page
    const folio = (n, sec) => `<div class="ed-folio ${n % 2 ? "is-right" : ""}"><span>${n}</span><span>${esc(sec || title)}</span></div>`;
    const wrap = (cls, inner, sec, k) => `<div class="ed ${cls}"${k && k < 1 ? ` style="--k:${k.toFixed(2)}"` : ""}>${inner}${sec === false ? "" : folio(pages.length + 1, sec)}</div>`;
    // Add a page; unless told not to, shrink its text a little (down to 76%) if it would overflow.
    function page(cls, inner, opts = {}) {
      let k = 1;
      if (opts.fit !== false) while (k > 0.76 && overflows(wrap(cls, inner, opts.sec, k))) k -= 0.04;
      if (k <= 0.76 && overflows(wrap(cls, inner, opts.sec, k))) console.warn(`Page ${pages.length + 1} overflows even at 76% text size.`);
      pages.push({ cover: !!opts.cover, html: wrap(cls, inner, opts.sec, k) });
    }
    // Make the next page fall on the given side, adding a quiet filler page if needed.
    function startOn(side, quote, label) {
      if (sideOfNext() === side) return;
      if (quote) page("ed-col ed-quotepage", `${index("—", label || "", "Ahead")}<blockquote class="ed-bigquote ed-push">${esc(quote)}</blockquote><div class="ed-push"></div>`, { sec: label || "" });
      else page("ed-filler", `<p>${esc(meta.motto || title)}</p>`, { sec: "", fit: false });
    }
    // A story set over as many pages as it needs: mkFirst / mkCont return page HTML around the
    // <div class="ed-flow"> that receives the text; paragraphs split between pages at a word.
    function flow(paras, mkFirst, mkCont, cls, sec) {
      // Try full-size type first; if the story would end with a near-empty page, tighten slightly.
      for (const k of [1, 0.95, 0.9, 0.86, 0.82]) {
        const out = flowAt(paras, mkFirst, mkCont, cls, sec, k);
        const last = out[out.length - 1];
        if (out.length === 1 || last.words >= 120 || k === 0.82) { for (const pg of out) pages.push({ html: pg.html }); return; }
      }
    }
    function flowAt(paras, mkFirst, mkCont, cls, sec, kk) {
      const out = [];
      let queue = list(paras).map((t, i) => ({ t: String(t), c: i === 0 ? "ed-dropcap" : "" }));
      let mk = mkFirst, nth = 0;
      const folioN = () => pages.length + out.length + 1;
      const html = (items) => `<div class="ed ed-col ${cls}"${kk < 1 ? ` style="--k:${kk}"` : ""}>${mk(items.map((p) => `<p class="${p.c}">${md(p.t)}</p>`).join(""), nth)}${sec === false ? "" : folio(folioN(), sec)}</div>`;
      while (queue.length) {
        const take = [];
        while (queue.length) {
          const next = queue[0];
          if (!overflows(html([...take, next]))) { take.push(queue.shift()); continue; }
          const w = words(next.t);
          let lo = 0, hi = w.length - 1; // most words of this paragraph that still fit
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (overflows(html([...take, { ...next, t: w.slice(0, mid).join(" ") }]))) hi = mid - 1; else lo = mid; }
          if (lo >= 4) { take.push({ ...next, t: w.slice(0, lo).join(" ") }); queue[0] = { t: w.slice(lo).join(" "), c: "ed-cont" }; }
          else if (!take.length) take.push(queue.shift()); // never loop forever
          break;
        }
        out.push({ html: html(take), words: take.reduce((n, p) => n + words(p.t).length, 0) });
        mk = mkCont; nth++;
      }
      return out;
    }
    const mark = (n, label, s) => toc.push({ n, label, title: s, page: pages.length + 1 });

    // 1 — Front cover. Editions that carry design.cover get the Arena-model cover: a real
    // full-bleed plate, the fixed masthead, registration marks and an overlapping caption card.
    const coverMain = ai ? String(ai.headline).split(/\s+as\s+/i)[0] : "";
    const dz = d.design || {};
    const marks = `<i class="ed-reg ed-reg--tl"></i><i class="ed-reg ed-reg--tr"></i><i class="ed-reg ed-reg--bl"></i><i class="ed-reg ed-reg--br"></i>`;
    // The approved Ridgeline cover (media/cover/): a native button holding the original image,
    // mounted by app.js with media/cover/ridgeline.js. ?cover=edition shows the edition's own cover.
    const ridgeline = new URLSearchParams(location.search).get("cover") !== "edition";
    if (ridgeline) {
      page("ed-cover ed-cover--ridgeline", `
      <div class="ed-ridgeline" data-ridgeline>
        <button class="ridgeline" type="button" disabled aria-describedby="ridgeline-desc">
          <img src="media/cover/great-basin.png" width="1086" height="1448" alt="The McLaughlin Times, issue 003, Long Horizon.">
        </button>
        <p class="ed-ridgeline__desc" id="ridgeline-desc">The McLaughlin Times, issue 003, December 22, 2026. Long Horizon. A rider watches a stealth bomber form from moving characters above the Great Basin.</p>
      </div>`, { cover: true, sec: false, fit: false });
    } else if (dz.cover) {
      const ci = byId.get(dz.cover.image_id);
      const cimg = ci ? await inlineImage(ci.file) : art.cover;
      const issue = dz.cover.issue_line || String(meta.edition_number || "").padStart(3, "0");
      page("ed-cover ed-cover--arena", `
      <div class="ed-bleed__img" style="background-image:url('${cimg}');background-position:${esc((ci && ci.focal_point) || "50% 50%")}" role="img" aria-label="${esc(ci ? ci.title : "")}"></div>
      <div class="ed-cover__shade"></div>
      ${marks}
      <div class="ed-cover__top">
        <h1 class="ed-masthead">${esc(title)}</h1>
        <div class="ed-ears"><span>${esc(meta.volume_line || "")}</span><span>${esc(issue)}</span><span>${esc(meta.price_line || "")}</span></div>
      </div>
      <div class="ed-cover__card">
        <div class="ed-kicker">${esc(shortSection(ai && ai.kicker))}${ai && ai.claim_status === "claimed_unverified" ? " · Claimed, not yet verified" : ai && ai.claim_status === "reported" ? " · Reported" : ""}</div>
        <p class="ed-cover__main">${md(coverMain)}</p>
        ${ai && ai.deck ? `<p class="ed-cover__deck">${md(ai.deck)}</p>` : ""}
        ${ci ? `<p class="ed-cover__cardplate"><span>${esc(dz.cover.caption_label || "Cover plate")}</span> ${esc(ci.title)} · ${esc(ci.credit || "")}</p>` : ""}
      </div>
      <div class="ed-cover__plate">
        <span>${esc(dz.cover.caption_label || "Cover plate")}</span>
        <span>${ci ? `${esc(ci.title)} · ${esc(ci.credit || "")}` : ""}</span>
        ${ci && ci.verification_badge ? `<span class="ed-badge">${esc(ci.verification_badge)}</span>` : ""}
      </div>
      <div class="ed-cover__lines">
        <div class="ed-cover__more">
          ${world ? `<div><b>02 · World</b>${md(world.headline)}</div>` : ""}
          ${ohio ? `<div><b>03 · Ohio</b>${md(ohio.headline)}</div>` : ""}
          ${fm.headline ? `<div><b>04 · Markets</b>${md(String(fm.headline).split(";")[0])}</div>` : ""}
        </div>
      </div>`, { cover: true, sec: false, fit: false });
    } else
    page("ed-cover", `
      <div class="ed-bleed__img" style="background-image:url('${art.cover}')" role="img" aria-label="Plaster sculpture of a computer chip, eroded to reveal crystal (illustration)"></div>
      <div class="ed-cover__top">
        <h1 class="ed-masthead">${esc(title)}</h1>
        <div class="ed-ears"><span>${esc(meta.volume_line || "")}</span><span>${esc(dateline)}</span><span>${esc(meta.price_line || "")}</span></div>
      </div>
      <div class="ed-cover__lead">
        <div class="ed-kicker">${esc(shortSection(ai && ai.kicker))} · Claimed, not yet verified</div>
        <p class="ed-cover__main">${md(coverMain)}</p>
      </div>
      <div class="ed-cover__lines">
        <span class="ed-badge is-render ed-cover__credit">Cover · ${ILLU}</span>
        <div class="ed-cover__more">
          ${world ? `<div><b>02 · World</b>${md(world.headline)}</div>` : ""}
          ${ohio ? `<div><b>03 · Ohio</b>${md(ohio.headline)}</div>` : ""}
          ${fm.headline ? `<div><b>04 · Markets</b>${md(String(fm.headline).split(";")[0])}</div>` : ""}
        </div>
      </div>`, { cover: true, sec: false, fit: false });

    // 2 — Contents (filled in at the end, once page numbers are known)
    const tocAt = pages.length;
    pages.push(null);

    // 3 — The Wire
    mark("00", "The Wire", "Four signals from the AI week");
    page("ed-col", `
      ${index("00", "The Wire", dateline)}
      <h2 class="ed-hed" style="margin:5cqh 0 3.4cqh;font-size:4.2em">Signals</h2>
      ${list(d.wire).map((w) => `
        <div class="ed-wire__item"><span class="ed-wire__n">${esc(w.n)}</span>
          <div>${kicker(w.label)}<h3>${md(w.headline)}</h3><p>${md(w.text)}</p></div></div>`).join("")}`, { sec: "The Wire" });

    // 4–5+ — AI desk: plate on the left, story opening on the right
    if (ai) {
      startOn("left");
      mark("01", shortSection(ai.kicker), ai.headline);
      page("ed-bleed", `<div class="ed-bleed__img" style="background-image:url('${art.ai}')" role="img" aria-label="${esc((dz.plates && dz.plates.ai && dz.plates.ai.alt) || "A stack of manuscript pages before a chalkboard of equations (illustration)")}"></div>
        ${bleedCap((dz.plates && dz.plates.ai && dz.plates.ai.caption) || "The proof is said to run to about 900 pages. It has not yet been checked by mathematicians.", ILLU, true)}`, { sec: false, fit: false });
      const pull = firstSentence(list(ai.body)[1]);
      flow(ai.body,
        (body) => `${index("01", shortSection(ai.kicker), (ai.kicker || "").split("·")[1] || "")}
          <h2 class="${hedCls(ai.headline)}">${md(ai.headline)}</h2>
          ${ai.deck ? `<p class="ed-dek">${md(ai.deck)}</p>` : ""}
          <div class="ed-byline">${status(ai)}</div>
          <div class="ed-flow">${body}</div>`,
        (body, nth) => `${index("01", shortSection(ai.kicker), "continued")}
          ${pull && nth === 1 ? `<blockquote class="ed-pull">${esc(pull)}</blockquote>` : ""}
          <div class="ed-flow">${body}</div>${sourcesLine(ai.sources)}`,
        "ed-open", shortSection(ai.kicker));
      const b = biasFor(ai);
      if (b) framingPage(b, "01", shortSection(ai.kicker));
    }

    // World: story on the left, plate on the right
    if (world) {
      startOn("left", firstSentence(list(world.body)[0]), shortSection(world.kicker));
      mark("02", shortSection(world.kicker), world.headline);
      flow(world.body,
        (body) => `${index("02", shortSection(world.kicker), (world.kicker || "").split("·")[1] || "")}
          <h2 class="${hedCls(world.headline)}">${md(world.headline)}</h2>
          ${world.deck ? `<p class="ed-dek">${md(world.deck)}</p>` : ""}
          <div class="ed-byline">${status(world)}</div>
          <div class="ed-flow">${body}</div>${sourcesLine(world.sources)}`,
        (body) => `${index("02", shortSection(world.kicker), "continued")}<div class="ed-flow">${body}</div>${sourcesLine(world.sources)}`,
        "ed-open", shortSection(world.kicker));
      if (sideOfNext() === "right") page("ed-bleed", `<div class="ed-bleed__img" style="background-image:url('${art.world}')" role="img" aria-label="${esc((dz.plates && dz.plates.world && dz.plates.world.alt) || "A single candle in the window of a damaged apartment block at dusk (illustration)")}"></div>
        ${bleedCap((dz.plates && dz.plates.world && dz.plates.world.caption) || "Three holiday pauses: Dec. 24–26, New Year, and Jan. 6–8.", ILLU, true)}`, { sec: false, fit: false });
    }

    // Ohio: plate across the top, then the story; its framing analysis opposite
    if (ohio) {
      startOn("left", firstSentence(list(ohio.body)[0]), shortSection(ohio.kicker));
      mark("03", shortSection(ohio.kicker), ohio.headline);
      flow(ohio.body,
        (body) => `<div class="ed-topplate" style="background-image:url('${art.ohio}')" role="img" aria-label="A data center on frozen Ohio farmland at dusk (illustration)">${bleedCap((dz.plates && dz.plates.ohio && dz.plates.ohio.caption) || "HB 176 awaits Gov. DeWine.", ILLU, true)}</div>
          ${index("03", shortSection(ohio.kicker), (ohio.kicker || "").split("·")[1] || "")}
          <h2 class="ed-hed ed-hed--l" style="margin-top:2.6cqh">${md(ohio.headline)}</h2>
          ${ohio.deck ? `<p class="ed-dek">${md(ohio.deck)}</p>` : ""}
          <div class="ed-byline" style="margin:1.6cqh 0">${status(ohio)}</div>
          <div class="ed-flow">${body}</div>${sourcesLine(ohio.sources)}`,
        (body) => `${index("03", shortSection(ohio.kicker), "continued")}<div class="ed-flow">${body}</div>${sourcesLine(ohio.sources)}`,
        "", shortSection(ohio.kicker));
      const b = biasFor(ohio);
      if (b) framingPage(b, "03", shortSection(ohio.kicker));
    }

    // Markets: a typographic opener and the numbers opposite
    if (fm.headline) {
      startOn("left", firstSentence(list(fm.summary)[0]), "Financial Markets");
      mark("04", "Financial Markets", fm.headline);
      const quotes = list(fm.quotes);
      const spx = quotes[0] || {};
      const why = fm.why_it_moved || {};
      const bl = (head, items, fn) => (list(items).length ? `<section class="ed-block">${kicker(head)}${list(items).map(fn).join("")}</section>` : "");
      page("ed-col", `
        ${index("04", "Financial Markets", fm.as_of ? String(fm.as_of).split(";")[0] : "")}
        <div class="ed-hero">${esc(spx.level_display || spx.level || "")}</div>
        <div class="ed-hero-sub"><span>${esc(spx.name || "")}</span><span>${esc(spx.change_display || "")} on the day</span>${spx.week_display ? `<span>${esc(spx.week_display)} on the week</span>` : ""}</div>
        <h2 class="ed-hed ed-hed--l" style="margin:2.6cqh 0 1.6cqh">${md(fm.headline)}</h2>
        ${list(fm.summary).map((p) => `<p>${md(p)}</p>`).join("")}
        ${bl("Policy", fm.policy, (p) => `<p><strong>${esc(p.label)}.</strong> ${md(p.text)}</p>`)}
        ${sourcesLine(fm.sources)}`, { sec: "Financial Markets" });
      const spark = (s) => {
        const v = list(s).filter((x) => typeof x === "number");
        if (v.length < 2) return "";
        const mx = Math.max(...v.map(Math.abs), 0.01);
        return `<svg class="ed-spark" viewBox="0 0 ${v.length * 6} 20" preserveAspectRatio="none" aria-hidden="true">${v.map((x, k) =>
          `<rect x="${k * 6 + 1}" y="${x >= 0 ? 10 - (x / mx) * 9 : 10}" width="4" height="${Math.max(0.6, (Math.abs(x) / mx) * 9)}" class="${x >= 0 ? "up" : "down"}"/>`).join("")}<line x1="0" y1="10" x2="${v.length * 6}" y2="10"/></svg>`;
      };
      const isDown = (s) => /^[-−]/.test(String(s || ""));
      page("ed-col", `
        ${index("04", "The Numbers", "Friday close")}
        <table class="ed-quotes">
          <thead><tr><th>Market</th><th>Level</th><th>Day</th><th>Week</th><th></th></tr></thead>
          <tbody>${quotes.map((q) => `<tr><td>${esc(q.name || q.symbol)}</td><td>${esc(q.level_display || q.level || "")}</td>
            <td class="${isDown(q.change_display) ? "down" : ""}">${esc(q.change_display || "")}</td>
            <td>${esc(q.week_display || "")}</td><td>${spark(q.series)}</td></tr>`).join("")}</tbody>
        </table>
        ${bl("Why it moved · confirmed", why.confirmed, (t) => `<p>${md(t)}</p>`)}
        ${bl("Interpretation", why.interpretation, (t) => `<p class="ed-interp">${md(t)}</p>`)}
        ${bl("Week ahead", fm.week_ahead, (w) => `<div class="ed-cal"><span>${esc(w.day)}</span><span>${esc(w.time_et || "")}</span><span>${md(w.event)}</span></div>`)}
        `, { sec: "Financial Markets" });
    }

    // Ideas: the telescope plate on the left, the story on the right
    if (disc) {
      startOn("left", firstSentence(list(disc.body)[0]), shortSection(disc.kicker));
      mark("05", shortSection(disc.kicker), disc.headline);
      const im = byId.get(disc.image_id);
      const data = im ? await inlineImage(im.file) : "";
      const sp = dz.specimen;
      if (sp && im) {
        const calls = list(sp.callouts).map((c) => {
          const left = c.side === "left";
          const lx = left ? 4 : 96;
          return `<line x1="${lx}" y1="${c.y}" x2="${c.x}" y2="${c.y}"/><circle cx="${c.x}" cy="${c.y}" r="1.1"/>
            <text x="${left ? lx : lx}" y="${c.y - 2.2}" text-anchor="${left ? "start" : "end"}" class="lab">${esc(c.label)}</text>
            <text x="${lx}" y="${c.y + 3.4}" text-anchor="${left ? "start" : "end"}" class="sub">${esc(c.sub || "")}</text>`;
        }).join("");
        page("ed-specimen", `
          <div class="ed-specimen__img" style="background-image:url('${data}');background-position:${esc(im.focal_point || "50% 50%")}" role="img" aria-label="${esc(im.title)}"></div>
          <div class="ed-specimen__grid"></div>
          ${marks}
          <div class="ed-specimen__head"><span>${esc(im.plate_number || "PLATE")} · LAB SPECIMEN</span><span>${esc(title)} · NO. ${esc(meta.edition_number || "")}</span></div>
          ${list(sp.callouts).map((c) => `<div class="ed-specimen__call is-${c.side === "left" ? "left" : "right"}" style="top:${c.y}%;${c.side === "left" ? `left:4%;width:${Math.max(2, c.x - 4)}%` : `left:${c.x}%;right:4%`}"><i></i><b>${esc(c.label)}</b><span>${esc(c.sub || "")}</span></div>`).join("")}
          <div class="ed-specimen__foot">
            <div><p class="ed-specimen__title">${esc(sp.title || im.title)}</p><p class="ed-specimen__cap">${md(im.caption || "")}</p><p class="ed-specimen__credit">${esc(im.credit || "")} · ${esc(im.verification_badge || "")}</p></div>
            <div class="ed-specimen__tele">${list(sp.telemetry).map((t) => `<span>${esc(t)}</span>`).join("")}</div>
          </div>`, { sec: false, fit: false });
      } else
      page("ed-bleed", `<div class="ed-bleed__img" style="background-image:url('${data}');background-position:${esc((im && im.focal_point) || "50% 50%")}" role="img" aria-label="${esc(im ? im.title : "")}"></div>
        ${im ? bleedCap(`${esc(im.title)} — ${esc(im.credit || "")}`, im.verification_badge, /render/i.test(im.media_nature || "")) : ""}`, { sec: false, fit: false });
      flow(disc.body,
        (body) => `${index("05", shortSection(disc.kicker), (disc.kicker || "").split("·")[1] || "")}
          <h2 class="${hedCls(disc.headline)}">${md(disc.headline)}</h2>
          ${disc.deck ? `<p class="ed-dek">${md(disc.deck)}</p>` : ""}
          <div class="ed-byline">${status(disc)}</div>
          <div class="ed-flow">${body}</div>${sourcesLine(disc.sources)}`,
        (body) => `${index("05", shortSection(disc.kicker), "continued")}<div class="ed-flow">${body}</div>${sourcesLine(disc.sources)}`,
        "ed-open", shortSection(disc.kicker));
    }

    // The Lens: stacked archive pair (after @archvform) with a centred overlay title
    if (dz.archive_pair) {
      const a = byId.get(dz.archive_pair.top), b2 = byId.get(dz.archive_pair.bottom);
      if (a && b2) {
        startOn("left");
        const [da, db] = await Promise.all([inlineImage(a.file), inlineImage(b2.file)]);
        mark("", "The Lens", (a.overlay_title || a.title));
        page("ed-archive", `
          <div class="ed-archive__stack">
            <div class="ed-archive__half" style="background-image:url('${da}')" role="img" aria-label="${esc(a.title)}"><span class="ed-archive__tag">${esc(a.plate_number || "")} · ${esc(a.capture_date || "")}</span></div>
            <div class="ed-archive__half" style="background-image:url('${db}')" role="img" aria-label="${esc(b2.title)}"><span class="ed-archive__tag">${esc(b2.plate_number || "")} · ${esc(b2.capture_date || "")}</span></div>
            <div class="ed-archive__title">${esc(a.overlay_title || a.title)}</div>
          </div>
          <div class="ed-archive__foot"><span>${md(a.caption || "")}</span><span>${md(b2.caption || "")} — ${esc(b2.credit || "")}</span></div>`, { sec: false, fit: false });
      }
    }

    // Centrefold video (left) and Watch (right)
    const direct = videos.filter((v) => v.embed_strategy === "direct_mp4" && v.direct_media_url);
    const centre = direct.find((v) => v.media_nature !== "rendering") || direct[0];
    const isShort = (v) => v.embed_strategy === "youtube_embed" && ytIdOk(v.embed_id) &&
      (String(v.aspect_ratio || "") === "9:16" || v.format === "short" || /\/shorts\//.test(String(v.post_url || "")));
    const shorts = videos.filter(isShort);
    const yts = videos.filter((v) => v.embed_strategy === "youtube_embed" && ytIdOk(v.embed_id) && !isShort(v));
    if (centre || yts.length) {
      startOn("left");
      mark("06", "Watch", "Centrefold and one film");
      if (centre) page("ed-centre", `${await videoFigure(centre, { sideways: true })}
        <div class="ed-centre__hint">Centrefold · press ↓ or ▶ — the magazine turns</div>`, { sec: false, fit: false });
      const pick = yts.find((v) => /gaia|stars/i.test(v.title)) || yts[0];
      if (pick) page("ed-col", `
        ${index("06", "Watch", pick.creator || "")}
        <h2 class="ed-hed ed-hed--l" style="margin:4cqh 0 3cqh">${md(pick.title)}</h2>
        ${await videoFigure(pick)}
        ${pick.why ? `<p style="margin-top:1.6cqh">${md(pick.why)}</p>` : ""}
        <div class="ed-watch__also">${kicker("Also in this edition's queue")}${videos.filter((v) => v !== pick && v !== centre && !isShort(v) && (v.embed_strategy === "youtube_embed" || v.embed_strategy === "direct_mp4")).map((v) =>
          `<p>${md(v.title)} <span>· ${esc(v.creator || "")}${v.media_nature === "rendering" ? " · rendering" : ""}</span></p>`).join("")}</div>`, { sec: "Watch", fit: false });
    }

    // From the feed: the same posts two ways — magazine cards (left), official embeds (right)
    const posts = videos.filter((v) => v.embed_strategy === "x_embed" || v.embed_strategy === "instagram_embed");
    if (posts.length || shorts.length) {
      startOn("left");
      mark("07", "From the Feed", shorts.length ? "Posts and Shorts" : "Posts from the feed");
      if (posts.length) page("ed-col", `
        ${index("07", "From the Feed", "Magazine cards")}
        <h2 class="ed-hed ed-hed--l" style="margin:4cqh 0 0">From the feed</h2>
        <div class="ed-posts">${(await Promise.all(posts.map(postCard))).join("")}</div>`, { sec: "From the Feed" });
      if (shorts.length) page("ed-col", `
        ${index("07", "Shorts", "Playing now · muted")}
        <h2 class="ed-hed ed-hed--l" style="margin:4cqh 0 0">Shorts</h2>
        <div class="ed-shorts">${shorts.slice(0, 2).map((v) => `
          <figure class="video-block ed-short" data-no-flip>
            ${kicker(v.short_category || v.category || "Short")}
            <div data-youtube="${esc(v.embed_id)}" data-short role="img" aria-label="${esc(v.title)}"></div>
            <figcaption class="ed-video__cap"><strong>${md(v.title)}</strong><span>${esc(v.creator || "")}${v.creator_handle ? " · " + esc(v.creator_handle) : ""}</span></figcaption>
          </figure>`).join("")}</div>
        <p class="ed-meta ed-push">They play by themselves, muted, while this page is open. Click one for sound.</p>`, { sec: "From the Feed", fit: false });
    }

    // Reading list, long-form diet, book tracker
    const RL = d.reading_list || {}, LF = d.long_form_diet || {}, BT = d.book_tracker || {};
    mark("08", "Reading", "Reading list, long-form diet, book tracker");
    page("ed-col", `
      ${index("08", "Reading List", RL.total_minutes ? `${RL.total_minutes} minutes` : "")}
      ${list(RL.items).map((r) => `<div class="ed-read"><span class="ed-read__min">${esc(r.minutes || "")}′</span><div><strong>${md(r.title)}</strong><span>${esc(r.outlet || "")}</span></div></div>`).join("")}
      <div class="ed-kicker ed-subhead">Long-form diet</div>
      ${list(LF.items).map((r) => `<div class="ed-read"><span class="ed-read__min">${esc(r.minutes || "")}′</span><div><strong>${md(r.title)}</strong><span>${esc(r.channel || "")}${r.duration ? " · " + esc(r.duration) : ""}</span></div></div>`).join("")}
      ${BT.title ? `<div class="ed-kicker ed-subhead">Book tracker</div><div class="ed-read"><span class="ed-read__min">—</span><div><strong>${esc(BT.title)}</strong><span>${esc(BT.status || "")}${BT.note ? " · " + esc(BT.note) : ""}</span></div></div>` : ""}`, { sec: "Reading" });

    // Sources & colophon
    const allCites = list(d.source_citations), half = Math.ceil(allCites.length / 2);
    const citeList = (cs) => `<ol class="ed-cites">${cs.map((c) => `<li><span>${esc(c.id)}</span> ${esc(c.publisher || "")} — ${esc(c.title || "")}${c.tier === 1 ? ' <span class="ed-tier1">Tier 1</span>' : ""}</li>`).join("")}</ol>`;
    page("ed-col", `${index("09", "Sources", `${allCites.length} cited · 1 of 2`)}${citeList(allCites.slice(0, half))}`, { sec: "Sources" });
    page("ed-col", `
      ${index("09", "Sources", "2 of 2")}
      ${citeList(allCites.slice(half))}`, { sec: "Sources" });
    page("ed-col", `
      ${index("10", "Colophon", "How this edition was made")}
      <h2 class="ed-hed ed-hed--l" style="margin:5cqh 0 3cqh">About this edition</h2>
      <p>${esc(list(meta.editorial_notes)[1] || "")}</p>
      <p>Stories, sources and framing analyses were selected and verified by the edition pipeline; this paper was designed and set from that edition.</p>
      <div class="ed-dither ed-push" aria-hidden="true"></div>
      <table class="ed-colo-table">
        <tbody>
          <tr><th>Edition</th><td>${esc(meta.volume_line || "")} · No. ${String(meta.edition_number || "").padStart(3, "0")}</td></tr>
          <tr><th>Dateline</th><td>${esc(dateline)}</td></tr>
          <tr><th>Prepared</th><td>${esc(meta.prepared_at || "")}</td></tr>
          <tr><th>Weather</th><td>${esc(W.location || "")}${list(W.forecast)[0] ? ` · ${esc(W.forecast[0].summary)}, high ${esc(W.forecast[0].high_f)}°F` : ""}${list(W.forecast)[1] ? `; ${esc(W.forecast[1].day)} ${esc(W.forecast[1].summary).toLowerCase()}, high ${esc(W.forecast[1].high_f)}°F` : ""}</td></tr>
          <tr><th>Markets</th><td>${esc(fm.as_of || "")}</td></tr>
          <tr><th>Sources</th><td>${allCites.length} cited · Tier 1 sources marked in the list</td></tr>
          <tr><th>Plates</th><td>${images.length} credited images · ${videos.length} video entries</td></tr>
        </tbody>
      </table>
      <div class="ed-colophon">
        <p>Set in Newsreader, Inter and IBM Plex Mono; masthead in UnifrakturMaguntia.</p>
        <p>${dz.cover ? "Cover plate and photography are credited where they appear. Illustrations marked “" + ILLU + "” are editorial illustrations made with an image model; they are not photographs." : `Illustrations marked “${ILLU}” (cover, AI, World, Ohio and back cover) are editorial illustrations made with an image model; they are not photographs. Photographs and video are credited where they appear.`}</p>
      </div>`, { sec: "Colophon" });

    // Back cover (must be the last, left-hand page)
    startOn("left");
    const backIm = dz.back_image_id ? byId.get(dz.back_image_id) : null;
    const backImg = backIm ? await inlineImage(backIm.file) : art.back;
    page("ed-back", `
      <div class="ed-bleed__img" style="background-image:url('${backImg}');background-position:${dz.back_image_id ? "50% 50%" : "50% 70%"}" role="img" aria-label="${dz.back_image_id ? esc((byId.get(dz.back_image_id) || {}).title || "") : "Plaster sculpture of a sailboat on linen (illustration)"}"></div>
      ${dz.back_image_id ? marks : ""}
      <div class="ed-back__top"><div class="ed-masthead">${esc(title)}</div><p class="ed-back__motto">${esc(meta.motto || "")}</p></div>
      <div class="ed-back__line"><span>${esc(meta.volume_line || "")}</span>${dz.back_image_id ? `<span>${esc((byId.get(dz.back_image_id) || {}).credit || "")}</span>` : `<span class="ed-badge is-render">${ILLU}</span>`}<span>${esc(dateline)}</span></div>`, { cover: true, sec: false, fit: false });

    // Contents, now that page numbers are known
    pages.length; // (keep order)
    const tocHtml = (k) => `<div class="ed ed-col"${k < 1 ? ` style="--k:${k.toFixed(2)}"` : ""}>
      ${index("No. " + (meta.edition_number || 1), "In this edition", dateline)}
      <h2 class="ed-toc__title">Contents</h2>
      ${toc.map((t) => `<div class="ed-toc__row"><b>${esc(t.n)}</b><div>${kicker(t.label)}${md(t.title)}</div><span>${t.page}</span></div>`).join("")}
      <div class="ed-toc__foot ed-push ed-meta"><span>${esc(W.location || "")}${W.observed ? ` · ${esc(W.observed.temp_f)}°F, ${esc(W.observed.summary)}` : (list(W.forecast)[0] ? ` · ${esc(list(W.forecast)[0].day || "Today")}: ${esc(list(W.forecast)[0].summary)}, high ${esc(list(W.forecast)[0].high_f)}°F` : "")}</span><span>${esc(meta.motto || "")}</span></div>
      <div class="ed-folio"><span>2</span><span>Contents</span></div></div>`;
    let k = 1;
    while (k > 0.76 && overflows(tocHtml(k))) k -= 0.04;
    pages[tocAt] = { html: tocHtml(k) };
    if (meas) meas.remove();
    return pages;

    function framingPage(b, n, sec) {
      page("ed-col", `
        ${index(n, "How it's framed", "Framing analysis")}
        <h2 class="ed-hed ed-hed--m" style="margin:3cqh 0 0.4cqh">${md(b.topic)}</h2>
        <div class="ed-frame__grid">
          <div>${kicker("Established")}${list(b.established_facts).map((t) => `<p>${md(t)}</p>`).join("")}</div>
          <div>${kicker("Disputed")}${list(b.disputed_claims).map((t) => `<p>${md(t)}</p>`).join("")}</div>
        </div>
        ${list(b.framings).map((f) => `<p class="ed-framing"><strong>${esc(f.side)}</strong> <span>(${esc(f.outlet)})</span> ${md(f.emphasis)}${f.omission ? ` <em>Leaves out: ${md(f.omission)}</em>` : ""}</p>`).join("")}
        ${b.spectrum_note ? `<p class="ed-spectrum">${md(b.spectrum_note)}</p>` : ""}`, { sec });
    }
  }


  /* ---------- Flat UI above the 3D canvas: edition switcher and contents strip ---------- */
  function buildChrome() {
    const here = new URLSearchParams(location.search).get("edition") || DEFAULT_EDITION;
    const nav = document.querySelector(".controls");
    if (nav && !document.getElementById("edSwitch")) {
      const sw = document.createElement("span");
      sw.id = "edSwitch";
      sw.className = "ed-switch";
      sw.setAttribute("aria-label", "Edition");
      sw.innerHTML = ARCHIVE_EDITIONS.map((e) => {
        const on = here.endsWith(e.file.replace(/^handoff\//, "")) || here === e.file;
        return `<a href="?edition=${encodeURIComponent(e.file)}${document.documentElement.getAttribute("data-theme") === "night" ? "&theme=night" : ""}" class="${on ? "is-on" : ""}" ${on ? 'aria-current="page"' : ""} title="Issue ${e.label}">${e.label}</a>`;
      }).join("");
      nav.insertBefore(sw, nav.firstChild);
      const cb = document.createElement("button");
      cb.id = "btnContents";
      cb.className = "voice-btn";
      cb.type = "button";
      cb.textContent = "Contents";
      cb.title = "Contents strip";
      cb.setAttribute("aria-pressed", "false");
      nav.appendChild(cb);
      const strip = document.createElement("div");
      strip.id = "edStrip";
      strip.className = "ed-strip";
      strip.hidden = true;
      strip.setAttribute("aria-label", "Pages");
      document.body.appendChild(strip);
      const fill = () => {
        const srcs = Array.from(document.querySelectorAll(".page-content, .page .content, [data-page-index]"));
        const pages = Array.isArray(window.PAGES) ? window.PAGES : [];
        if (strip.childElementCount === pages.length && pages.length) return;
        strip.innerHTML = pages.map((pg, i) => `<button type="button" class="ed-strip__item" data-goto="${i}" data-no-flip><span class="ed-strip__thumb">${pg.html}</span><b>${i === 0 ? "Cover" : i === pages.length - 1 ? "Back" : i + 1}</b></button>`).join("");
      };
      cb.addEventListener("click", () => {
        fill();
        strip.hidden = !strip.hidden;
        cb.setAttribute("aria-pressed", String(!strip.hidden));
      });
      strip.addEventListener("click", (e) => {
        const b = e.target.closest("[data-goto]");
        if (!b) return;
        const want = +b.dataset.goto;
        const pages = window.PAGES || [];
        // Target spread: 0 = closed front cover; spreads show pages 2k-1 and 2k (1-based).
        const target = want <= 0 ? 0 : want >= pages.length - 1 ? Math.ceil((pages.length - 1) / 2) : Math.ceil(want / 2);
        const key = (k) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k, bubbles: true }));
        const spread = () => { const n = parseInt((location.hash || "").slice(1), 10); return Number.isFinite(n) ? n : 0; };
        let guard = 0;
        const step = () => {
          const c = spread();
          if (c === target || guard++ > 60) { strip.hidden = true; cb.setAttribute("aria-pressed", "false"); return; }
          key(c < target ? "ArrowRight" : "ArrowLeft");
          setTimeout(step, 1100);
        };
        step();
      });
    }
  }

  function startMagazine() {
    const s = document.createElement("script");
    s.src = "app.js?v=" + Date.now(); // always the newest engine (a hard reload can miss injected scripts)
    s.onload = () => setTimeout(buildChrome, 300);
    document.body.appendChild(s);
  }

  async function main() {
    const params = new URLSearchParams(location.search);
    if (params.get("theme") === "night") document.documentElement.setAttribute("data-theme", "night");
    const src = params.get("edition") || DEFAULT_EDITION;
    try {
      const url = new URL(src, location.href);
      if (!/^https?:$/.test(url.protocol)) throw new Error("unsupported address");
      base = new URL("../", url).href;
      const r = await fetch(url.href, { cache: "no-store" });
      if (!r.ok) throw new Error(`edition answered ${r.status}`);
      const data = await r.json();
      // Optional local additions (local-additions.json next to index.html), e.g. Shorts to try out.
      try {
        const extra = await fetch("local-additions.json", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null));
        if (extra && Array.isArray(extra.videos)) {
          data.human_achievement_and_nature = data.human_achievement_and_nature || {};
          const vids = Array.isArray(data.human_achievement_and_nature.videos) ? data.human_achievement_and_nature.videos : [];
          const have = new Set(vids.map((v) => v.embed_id).filter(Boolean));
          data.human_achievement_and_nature.videos = vids.concat(extra.videos.filter((v) => v && !have.has(v.embed_id)));
        }
      } catch (_) { /* no additions */ }
      // Fonts first: pages are measured while they're built (text flows across pages).
      try { await Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))); await document.fonts.ready; } catch (_) { /* measure anyway */ }
      const pages = await buildPages(data);
      await prepareFonts();
      window.PAGES = pages;
      document.title = `${title} — ${dateline}`;
    } catch (err) {
      console.warn("Couldn't load the edition; showing placeholder pages.", err);
    }
    startMagazine();
  }
  main();
})();
