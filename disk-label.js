/* disk-label.js: the cream adhesive label printed on each 3.5" floppy disk.
 *
 * The selected front floppy carries the whole decision-making preview (MASTER.md §5): media type,
 * source, duration, the actual headline, a short verified summary and a still, typeset at runtime
 * from DeskSlip.brief(item) (slip.js, the verified-metadata pipeline) onto the disk's label.
 *
 * The label (desk-objects.js floppy(): mesh.label) is 70 × 54 mm, aspect 70:54 = 1.2963. Canvas top
 * is the shutter side (label v = 0), so a label canvas maps onto the label UVs without stretching
 * when its size is W × round(W · 54 / 70).
 *
 *   DiskLabel.LABEL          { mm: {w: 70, h: 54}, aspect }
 *   DiskLabel.SIZES          { hi: {w: 1440, h: 1111}, lo: {w: 512, h: 395} }   (canvas pixels)
 *   DiskLabel.MODES          ['a','b','c','d','e','f']   default 'd'
 *   DiskLabel.draw(target, item, mode, opts) → info
 *       target: a CanvasRenderingContext2D (whole canvas) or {ctx, x, y, w, h} (a cell)
 *       opts:   {index, total, variant: 'full'|'glance'|'tab', onlate(info)}
 *               index/total: 1-based position in the shown list (the catalog mark uses index)
 *               variant: 'full' (front disk), 'glance' (rear disks: type line + headline),
 *                        'tab' (mode F neighbours: short title only). Default 'full'.
 *               onlate: called once if a still arrives after this draw (the caller re-draws only
 *                       if the same item id is still on that label).
 *       info:   {id, mode, variant, overflow, more, pending, ms, full}
 *               overflow: the headline (or headline + summary) did not fit as designed: offer the
 *                         magnified label view; more: some brief text is not printed on the label;
 *               full: the complete text for the magnified view (see fullText).
 *   DiskLabel.drawMagnified(target, item, opts) → info  the label's full text, large, any size
 *   DiskLabel.fullText(item, opts) → {meta, title, byline, date, text, credits, mark}
 *   DiskLabel.summaryText(item, opts) → string   accessible one-paragraph description
 *   DiskLabel.fallbackHTML(item, mode, opts) → string   one disk-shaped preview (escaped text)
 *   DiskLabel.mountFallback(el, item, mode, opts)      fills el (adds the fallback CSS once)
 *   DiskLabel.Pool(opts)     label canvases for desk.js (see the class below)
 *   DiskLabel.stats          draw timings per mode {last, max, avg, n} (ms)
 *   DiskLabel.options        { postStills: false }   X / Instagram media are never printed
 *
 * Rules: every word comes from DeskSlip.brief (verified metadata or a faithful excerpt); missing
 * details are omitted, never invented. All feed text is drawn as canvas text or escaped. Pictures
 * come through DeskSlip.picture (http(s) only, CORS-clean, shared LRU cache).
 */
(function (root) {
  "use strict";

  var LABEL = { mm: { w: 70, h: 54 }, aspect: 70 / 54 };
  function hFor(w) { return Math.round(w * LABEL.mm.h / LABEL.mm.w); }
  var SIZES = { hi: { w: 1440, h: hFor(1440) }, lo: { w: 512, h: hFor(512) } };
  var MODES = ["a", "b", "c", "d", "e", "f"];
  var PAPER = "#F5F2EB", INK = "#121210", INK2 = "#3B3934", VERMILION = "#D2462B", MARITIME = "#1E3A4C";
  var PLASTIC = "#2d2d2f";          // = desk.js PLASTIC (linear 0.022) in sRGB, for the label's corners
  var PANEL = "#E4DED1", RULE_SOFT = "rgba(18,18,16,0.28)";
  var F = {
    serif: '"Newsreader", Georgia, "Times New Roman", serif',
    ui: '"Inter", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    mono: '"IBM Plex Mono", ui-monospace, Menlo, monospace',
    hand: '"Bradley Hand", "Noteworthy", "Segoe Print", "Comic Neue", cursive',
  };
  // Type sizes at a 1440 px wide label (scaled with the canvas). Readability floor at the D
  // close-up (label projected 480 CSS px wide, i.e. the disk ≈ 617 CSS px wide): headline ≥ 72 px
  // → 24 CSS px, body ≥ 48 px → 16 CSS px, small caps metadata ≥ 44 px → 14.7 CSS px.
  var T = { headMin: 72, bodyMin: 48, meta: 48, small: 44, mark: 54 };
  var options = { postStills: false };

  /* ---------------------------------------------------------------- helpers */
  function str(v) { return v == null ? "" : String(v).replace(/\s+/g, " ").trim(); }
  function pad4(n) { n = String(Math.max(0, Math.round(n))); while (n.length < 4) n = "0" + n; return n; }
  function normMode(m) { m = str(m).toLowerCase(); return MODES.indexOf(m) >= 0 ? m : "d"; }
  function now() { return root.performance && performance.now ? performance.now() : Date.now(); }
  function createCanvas(w, h) {
    if (root.document && document.createElement) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
    throw new Error("DiskLabel: no canvas");
  }
  function lruGet(m, k) { if (!m.has(k)) return undefined; var v = m.get(k); m.delete(k); m.set(k, v); return v; }
  function lruPut(m, k, v, max) { m.delete(k); m.set(k, v); while (m.size > max) m.delete(m.keys().next().value); }
  function setTrack(c, px) { if ("letterSpacing" in c) c.letterSpacing = (px || 0).toFixed(2) + "px"; }
  function S() { return root.DeskSlip; }
  function briefOf(item) { var D = S(); try { return D && D.brief ? D.brief(item) : null; } catch (_) { return null; } }

  function wrap(c, text, maxW) {
    var ws = String(text).split(/\s+/).filter(Boolean), out = [], line = "";
    for (var i = 0; i < ws.length; i++) {
      var t = line ? line + " " + ws[i] : ws[i];
      if (line && c.measureText(t).width > maxW) { out.push(line); line = ws[i]; } else line = t;
      while (c.measureText(line).width > maxW && line.length > 1) {        // one word wider than the column
        var k = line.length - 1;
        while (k > 1 && c.measureText(line.slice(0, k) + "-").width > maxW) k--;
        out.push(line.slice(0, k) + "-"); line = line.slice(k);
      }
    }
    if (line) out.push(line);
    return out;
  }
  // Largest integer size in [min, max] whose wrapped lines fit maxLines and maxH. If none fits,
  // the min size, cut to the lines that fit, with an ellipsis (truncated: true).
  var fitMemo = new Map();
  function fit(c, text, font, maxW, maxH, max, min, lh, maxLines, track) {
    var key = font(10) + "|" + text + "|" + Math.round(maxW) + "|" + Math.round(maxH) + "|" + Math.round(max) + "|" + Math.round(min) + "|" + lh + "|" + maxLines + "|" + (track || 0);
    var hit = lruGet(fitMemo, key);
    if (hit) return hit;
    var ok = function (size) {
      c.font = font(size); setTrack(c, track ? track * size : 0);
      var ls = wrap(c, text, maxW);
      return ls.length <= maxLines && (ls.length - 1) * size * lh + size <= maxH ? ls : null;
    };
    max = Math.max(1, Math.round(max)); min = Math.max(1, Math.min(max, Math.round(min)));
    var r = null, best = ok(max);
    if (best) r = { size: max, lines: best, lh: lh, truncated: false };
    else {
      var lo = min, hi = max - 1, found = null, fs = 0;
      while (lo <= hi) { var mid = (lo + hi) >> 1, got = ok(mid); if (got) { found = got; fs = mid; lo = mid + 1; } else hi = mid - 1; }
      if (found) r = { size: fs, lines: found, lh: lh, truncated: false };
      else {
        c.font = font(min); setTrack(c, track ? track * min : 0);
        var all = wrap(c, text, maxW), n = Math.max(0, Math.min(maxLines, Math.floor((maxH - min) / (min * lh)) + 1));
        var cut = all.length > n;
        if (cut && n > 0) {
          all = all.slice(0, n);
          var last = all[n - 1];
          while (last.length > 1 && c.measureText(last + "\u2026").width > maxW) last = last.replace(/\s*\S+$/, "");
          all[n - 1] = last.replace(/[,;:.\s\u2014-]+$/, "") + "\u2026";
        } else if (cut) all = [];
        r = { size: min, lines: all, lh: lh, truncated: cut };
      }
    }
    setTrack(c, 0);
    lruPut(fitMemo, key, r, 800);
    return r;
  }
  function blockH(f) { return f.lines.length ? (f.lines.length - 1) * f.size * f.lh + f.size : 0; }
  // Draws fitted lines with the first baseline at y + 0.78·size; returns the bottom (y + blockH).
  function lines(c, f, font, x, y, color, track, align, w) {
    c.font = font(f.size); setTrack(c, track ? track * f.size : 0); c.fillStyle = color;
    for (var i = 0; i < f.lines.length; i++) {
      var lx = x;
      if (align === "center") lx = x + (w - c.measureText(f.lines[i]).width) / 2;
      c.fillText(f.lines[i], lx, y + f.size * 0.78 + i * f.size * f.lh);
    }
    setTrack(c, 0);
    return y + blockH(f);
  }
  function capsWidth(c, text, size, weight, track, family) {
    c.font = (weight || 600) + " " + size + "px " + (family || F.ui); setTrack(c, track * size);
    var w = c.measureText(text).width - track * size; setTrack(c, 0); return w;
  }
  function capsFit(c, text, maxW, size, weight, track, family) {
    if (capsWidth(c, text, size, weight, track, family) <= maxW) return text;
    var t = text;
    while (t.length > 2 && capsWidth(c, t + "\u2026", size, weight, track, family) > maxW) t = t.slice(0, -1);
    return t.replace(/[\s\u00b7,/]+$/, "") + "\u2026";
  }
  function caps(c, text, x, y, size, weight, track, color, family, align) {
    var w = capsWidth(c, text, size, weight, track, family);
    c.font = (weight || 600) + " " + size + "px " + (family || F.ui); setTrack(c, track * size);
    c.fillStyle = color;
    c.fillText(text, align === "right" ? x - w : x, y);
    setTrack(c, 0);
    return w;
  }
  function rule(c, x, y, w, h, color) { c.fillStyle = color || INK; c.fillRect(x, Math.round(y), w, Math.max(1, Math.round(h))); }
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath();
  }

  /* ------------------------------------------------- the label stock (paper) */
  // Cream adhesive label with fibre grain and a soft edge, rounded corners on the disk's plastic.
  var stock = new Map();
  function paper(w, h) {
    var key = w + "x" + h, hit = lruGet(stock, key);
    if (hit) return hit;
    var t = createCanvas(w, h), c = t.getContext("2d"), k = w / 1440, r = Math.round(34 * k);
    c.fillStyle = PLASTIC; c.fillRect(0, 0, w, h);
    c.save();
    roundRect(c, 0, 0, w, h, r); c.clip();
    c.fillStyle = PAPER; c.fillRect(0, 0, w, h);
    // a faint warm cast toward the edges (the label is printed stock, not white)
    var g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
    g.addColorStop(0, "rgba(255,252,244,0.0)"); g.addColorStop(1, "rgba(150,120,70,0.10)");
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    var seed = 9173;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0, n = Math.round(w * h / 300); i < n; i++) {           // fibres
      var x = rnd() * w, y = rnd() * h, len = (2 + rnd() * 9) * Math.max(1, k * 1.4), a = rnd() * Math.PI;
      c.strokeStyle = rnd() < 0.55 ? "rgba(96,74,40,0.05)" : "rgba(255,255,250,0.12)";
      c.lineWidth = (0.7 + rnd() * 0.9) * Math.max(1, k);
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); c.stroke();
    }
    for (var j = 0, m = Math.round(w * h / 2600); j < m; j++) {           // tooth
      c.fillStyle = rnd() < 0.5 ? "rgba(80,64,40,0.06)" : "rgba(255,255,255,0.10)";
      var s = (1 + rnd() * 1.6) * Math.max(1, k * 1.5);
      c.fillRect(rnd() * w, rnd() * h, s, s);
    }
    c.restore();
    // the cut edge: a hairline shadow inside the corners and along the sides
    c.save(); roundRect(c, 0.5, 0.5, w - 1, h - 1, r); c.strokeStyle = "rgba(60,48,30,0.22)"; c.lineWidth = Math.max(1, 2 * k); c.stroke(); c.restore();
    lruPut(stock, key, t, 6);
    return t;
  }

  /* -------------------------------------------------------------- pictures */
  function wantsPicture(b) {
    if (!b || !b.still) return false;
    if ((b.kind === "x" || b.kind === "instagram") && !options.postStills) return false;   // never print post media
    return true;
  }
  // 'none' | 'pending' | raw
  function picState(item, b) {
    if (!wantsPicture(b)) return "none";
    var P = S() && S().picture;
    if (!P) return "none";
    var r = P.state(item);
    if (r === undefined) return "pending";
    return r || "none";
  }
  function portrait(item, pic) { return pic && pic !== "pending" && pic !== "none" ? pic.aspect < 0.95 : str(item && item.kind) === "short"; }
  // The current draw's state (pictureBox defers new crops to the next task when it may).
  var cur = null, triedCuts = new Set();
  function pictureBox(c, pic, x, y, w, h, tone, focusY) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    if (pic === "pending" || !pic || pic === "none") {
      c.fillStyle = PANEL; c.fillRect(x, y, w, h);
      return false;
    }
    var P = S().picture, cut = null;
    tone = tone || "mono";
    if (cur && cur.defer && P.hasCut && !P.hasCut(pic, w, h, tone) && !triedCuts.has(pic.url + "|" + w + "x" + h + "|" + tone)) {
      // A new crop costs a few ms of image processing: hold the box, crop it after this draw.
      cur.cuts.push([pic, w, h, tone, focusY]);
      c.fillStyle = PANEL; c.fillRect(x, y, w, h);
      return false;
    }
    try { cut = P.cut(pic, w, h, tone || "mono", focusY); } catch (_) { cut = null; }
    if (!cut) { c.fillStyle = PANEL; c.fillRect(x, y, w, h); return false; }
    c.drawImage(cut, x, y);
    return true;
  }

  /* ---------------------------------------------------------------- copy */
  function timeShort(b) { return str(b.time).replace(/ READ$/, " READ"); }
  function metaParts(b) {
    var p = [];
    if (b.format) p.push(b.format);
    if (b.source) p.push(String(b.source).toUpperCase());
    var t = timeShort(b); if (t) p.push(t);
    return p;
  }
  // TYPE / SOURCE / TIME in vermilion small caps; the source shortens first.
  function metaLine(c, b, x, y, maxW, size, color) {
    var p = metaParts(b), tr = 0.11, sep = "  /  ";
    if (!p.length) return 0;
    var text = p.join(sep);
    if (capsWidth(c, text, size, 700, tr) > maxW && b.source && p.length === 3) {
      var rest = capsWidth(c, p[0] + sep + sep + p[2], size, 700, tr);
      p[1] = capsFit(c, p[1], Math.max(size * 3, maxW - rest), size, 700, tr);
      text = p.join(sep);
    }
    text = capsFit(c, text, maxW, size, 700, tr);
    return caps(c, text, x, y, size, 700, tr, color || VERMILION);
  }
  function summaryOf(b) { return b.description || b.cited || ""; }
  function synopsisOf(b) { return b.synopsis || b.description || b.cited || ""; }
  function bylineOf(b) {
    var who = b.kind === "article" && b.creator && b.creator !== b.publisher ? "By " + b.creator : b.byline || "";
    return str(who);
  }
  function markText(st) { return st.index ? "No. " + pad4(st.index) : ""; }
  function mark(c, st, xRight, yBase, size) {
    var t = markText(st);
    if (!t) return 0;
    c.save();
    c.translate(xRight, yBase); c.rotate(-0.025);
    c.font = "italic 500 " + size + "px " + F.hand; c.fillStyle = "rgba(24,22,20,0.86)";
    var w = c.measureText(t).width;
    c.fillText(t, -w, 0);
    c.restore();
    return w;
  }
  var headFont = function (z) { return "600 " + z + "px " + F.serif; };
  var bodyFont = function (z) { return "400 " + z + "px " + F.serif; };
  var italicFont = function (z) { return "italic 400 " + z + "px " + F.serif; };

  /* ======================================================================
   * D · Editorial (default; art/03-disk.png): TYPE / SOURCE / TIME, a big headline, a still and
   * the summary side by side like a small front page, a handwritten catalog mark.
   * ====================================================================== */
  function drawD(c, W, H, b, st) {
    var k = W / 1440, M = 70 * k, CW = W - 2 * M;
    metaLine(c, b, M, M + 36 * k, CW, T.meta * k);
    rule(c, M, M + 64 * k, CW, 4 * k);
    var top = M + 64 * k + 34 * k;
    var hasMark = !!markText(st), footRule = H - M - 40 * k, bottom = footRule - 30 * k;
    var summary = summaryOf(b), by = bylineOf(b), pic = st.pic;
    var gap = 34 * k, colGap = 46 * k, sep = 2 * gap + 4 * k, bodyMin = T.bodyMin * k;
    // The row under the headline: the summary or, with none on file, who made it (+ date).
    function rowText(w, h, maxLines) {
      if (summary) return { kind: "summary", f: fit(c, summary, bodyFont, w, h, 60 * k, bodyMin, 1.2, maxLines) };
      if (by) return { kind: "byline", f: fit(c, by, italicFont, w, Math.min(h, 3 * 58 * k * 1.18), 58 * k, bodyMin, 1.18, 3) };
      return null;
    }
    var plan = null, hf, rt, rowH;
    // 1. Picture and text side by side (the reference composition).
    if (pic !== "none") {
      var tall = portrait(st.item, pic);
      rowH = Math.round(tall ? 372 * k : 0.25 * CW);
      var pw = tall ? Math.round(rowH * 9 / 16) : Math.round(0.445 * CW);
      hf = fit(c, b.title, headFont, CW, bottom - top - rowH - sep, 150 * k, T.headMin * k, 1.02, 3, -0.012);
      if (!hf.truncated) plan = { t: "pic", hf: hf, rowH: rowH, pw: pw, rt: rowText(CW - pw - colGap - 18 * k, rowH, 8) };
    }
    // 2. Reclaim the picture's space: headline (up to 6 lines), the text row in what is left.
    if (!plan) {
      var oneLine = summary || by ? bodyMin * 1.2 + sep : 0;
      for (var n = 4; n <= 6 && !plan; n++) {
        hf = fit(c, b.title, headFont, CW, bottom - top - oneLine, 150 * k, T.headMin * k, 1.02, n, -0.012);
        if (!hf.truncated || n === 6) {
          var left = bottom - top - blockH(hf) - sep;
          rt = left >= bodyMin ? rowText(CW, left, summary ? 4 : 3) : null;
          if (rt && !rt.f.lines.length) rt = null;
          plan = { t: rt ? "text" : "head", hf: hf, rowH: rt ? blockH(rt.f) : 0, rt: rt };
        }
      }
    }
    lines(c, plan.hf, headFont, M, top, INK, -0.012);
    var rowTop = bottom - plan.rowH;
    if (plan.rowH) rule(c, M, rowTop - gap - 4 * k, CW, 4 * k);
    var tx = M;
    if (plan.t === "pic") {
      pictureBox(c, pic, M, rowTop, plan.pw, plan.rowH, "mono");
      tx = M + plan.pw + colGap;
      rule(c, tx - colGap / 2, rowTop, 3 * k, plan.rowH, INK);
    }
    if (plan.rt) {
      if (plan.rt.kind === "summary") lines(c, plan.rt.f, bodyFont, tx, rowTop, "#24221E");
      else {
        lines(c, plan.rt.f, italicFont, tx, rowTop, MARITIME);
        if (b.date && plan.t === "pic") caps(c, b.date.toUpperCase(), tx, rowTop + plan.rowH - 6 * k, T.small * k, 500, 0.04, INK2, F.mono);
      }
    }
    // Foot: hairline + catalog mark.
    var mw = hasMark ? capsWidth(c, "No. 0000", T.mark * k, 500, 0, F.hand) + 36 * k : 0;
    rule(c, M, footRule, CW - mw, 3 * k, INK);
    mark(c, st, W - M, footRule + 14 * k, T.mark * k);
    var sumShown = !summary || plan.rt && plan.rt.kind === "summary" && !plan.rt.f.truncated;
    return { overflow: plan.hf.truncated || !sumShown, more: !sumShown || synopsisOf(b) !== summary };
  }

  /* ======================================================================
   * A · Face-on: a compact label for fast comparison: type line, a large headline, a small still,
   * byline and mark.
   * ====================================================================== */
  function drawA(c, W, H, b, st) {
    var k = W / 1440, M = 70 * k, CW = W - 2 * M;
    var pic = st.pic, tw = pic !== "none" ? Math.round((portrait(st.item, pic) ? 0.2 : 0.33) * CW) : 0;
    var th = tw ? Math.round(portrait(st.item, pic) ? tw * 16 / 9 * 0.62 : tw * 9 / 16) : 0;
    metaLine(c, b, M, M + 36 * k, CW, T.meta * k);
    rule(c, M, M + 64 * k, CW, 4 * k);
    var top = M + 64 * k + 40 * k, footBase = H - M - 4 * k, by = bylineOf(b);
    var footH = by ? 72 * k : 40 * k;
    var room = footBase - footH - top - 20 * k;
    var hw = tw ? CW - tw - 40 * k : CW;
    var hf = fit(c, b.title, headFont, hw, room, 150 * k, T.headMin * k, 1.0, 4, -0.014);
    if (hf.truncated) { tw = 0; hw = CW; hf = fit(c, b.title, headFont, hw, room, 150 * k, T.headMin * k, 1.0, 6, -0.014); }
    var y = lines(c, hf, headFont, M, top, INK, -0.014);
    if (tw) pictureBox(c, pic, W - M - tw, top + 8 * k, tw, th, "mono");
    var summary = summaryOf(b), sf = null, yS = Math.max(y, tw ? top + th : 0) + 28 * k;
    if (summary && footBase - footH - yS > T.bodyMin * k * 1.1) {
      sf = fit(c, summary, bodyFont, CW, footBase - footH - yS - 8 * k, 52 * k, T.bodyMin * k, 1.2, 2);
      if (sf.lines.length) lines(c, sf, bodyFont, M, yS, "#24221E");
    }
    rule(c, M, footBase - 64 * k, CW, 3 * k, RULE_SOFT);
    var mw = mark(c, st, W - M, footBase, T.mark * k);
    if (by) { c.font = italicFont(50 * k); c.fillStyle = MARITIME; c.fillText(fitPlain(c, by, CW - mw - 40 * k), M, footBase - 4 * k); }
    return { overflow: hf.truncated, more: !!summary && (!sf || sf.truncated || !sf.lines.length) };
  }
  function fitPlain(c, text, maxW) {
    if (c.measureText(text).width <= maxW) return text;
    var t = text; while (t.length > 2 && c.measureText(t + "\u2026").width > maxW) t = t.slice(0, -1);
    return t.trim() + "\u2026";
  }

  /* ======================================================================
   * B · Archive: a filed record: catalog number, double rules, a field grid, source credits with
   * a small still, ruled summary lines.
   * ====================================================================== */
  function drawB(c, W, H, b, st) {
    var k = W / 1440, M = 64 * k, CW = W - 2 * M, y = M + 40 * k;
    var cat = st.index ? "CAT. No. " + pad4(st.index) : "";
    var cw = cat ? caps(c, cat, M, y, T.small * k, 600, 0.04, VERMILION, F.mono) : 0;
    caps(c, capsFit(c, "DISK ARCHIVE", CW - cw - 40 * k, T.small * k, 700, 0.12), W - M, y, T.small * k, 700, 0.12, INK2, F.ui, "right");
    rule(c, M, y + 24 * k, CW, 6 * k); rule(c, M, y + 36 * k, CW, 2 * k);
    var top = y + 66 * k;
    // Field grid (only fields on file).
    var cells = [["FORMAT", b.format], [b.timeLabel || "LENGTH", b.time], ["DATE", b.date ? b.date.toUpperCase() : ""]].filter(function (x) { return x[1]; });
    var gridH = cells.length ? 128 * k : 0;
    var pic = st.pic, credits = (b.credits || []).filter(function (l) { return pic !== "none" || !/^(Still|Thumbnail) \u00b7/.test(l); });
    var credH = 260 * k, summary = summaryOf(b), footH = 0;
    var bottom = H - M;
    var headRoom = bottom - top - gridH - credH - 3 * 30 * k;
    var hf = fit(c, b.title, headFont, CW, headRoom, 124 * k, T.headMin * k, 1.03, 3, -0.01);
    if (hf.truncated) {                                       // drop the credits block for the headline
      credH = 0; headRoom = bottom - top - gridH - 2 * 30 * k;
      hf = fit(c, b.title, headFont, CW, headRoom, 124 * k, T.headMin * k, 1.03, 7, -0.01);
    }
    y = lines(c, hf, headFont, M, top, INK, -0.01) + 30 * k;
    if (cells.length) {
      rule(c, M, y, CW, 3 * k);
      var colW = CW / cells.length;
      cells.forEach(function (cell, i) {
        var cx = M + i * colW + (i ? 24 * k : 0);
        if (i) rule(c, M + i * colW, y + 14 * k, 2 * k, gridH - 28 * k, RULE_SOFT);
        caps(c, cell[0], cx, y + 52 * k, 38 * k, 700, 0.12, MARITIME);
        caps(c, capsFit(c, String(cell[1]).toUpperCase(), colW - 36 * k, 48 * k, 500, 0.02, F.mono), cx, y + 108 * k, 48 * k, 500, 0.02, INK, F.mono);
      });
      y += gridH;
      rule(c, M, y, CW, 3 * k);
    }
    y += 30 * k;
    var credTop = y;
    if (credH) {
      var pw = pic !== "none" ? Math.round((portrait(st.item, pic) ? 0.17 : 0.34) * CW) : 0;
      var ph = Math.round(Math.min(credH, pw ? (portrait(st.item, pic) ? credH : pw * 9 / 16) : 0));
      if (pw) { pictureBox(c, pic, M, y, pw, ph, "mono"); c.strokeStyle = INK; c.lineWidth = 3 * k; c.strokeRect(M + 1.5 * k, y + 1.5 * k, pw - 3 * k, ph - 3 * k); }
      var cx2 = M + (pw ? pw + 40 * k : 0), cw2 = CW - (pw ? pw + 40 * k : 0);
      caps(c, "SOURCE", cx2, y + 34 * k, 38 * k, 700, 0.12, MARITIME);
      var src = str(b.source || b.who);
      if (src) { c.font = "500 " + Math.round(56 * k) + "px " + F.serif; c.fillStyle = INK; c.fillText(fitPlain(c, src, cw2), cx2, y + 100 * k); }
      var cy = y + 156 * k;
      credits.slice(0, 2).forEach(function (line) {
        caps(c, capsFit(c, line, cw2, T.small * k, 500, 0, F.mono), cx2, cy, T.small * k, 500, 0, INK2, F.mono);
        cy += 54 * k;
      });
      y = credTop + Math.max(ph, credH) + 24 * k;
    }
    // Ruled summary in what is left.
    var sf = null;
    if (summary && bottom - y > T.bodyMin * k * 1.3) {
      sf = fit(c, summary, bodyFont, CW, bottom - y, 54 * k, T.bodyMin * k, 1.32, 4);
      for (var i = 0; i < sf.lines.length; i++) rule(c, M, y + sf.size * 0.78 + i * sf.size * sf.lh + 14 * k, CW, 2 * k, "rgba(30,58,76,0.25)");
      lines(c, sf, bodyFont, M, y, "#24221E");
    }
    return { overflow: hf.truncated, more: !!summary && (!sf || sf.truncated || !sf.lines.length) || !credH };
  }

  /* ======================================================================
   * C · Film: a strong monochrome still leads (full bleed), then headline, context, metadata.
   * ====================================================================== */
  function drawC(c, W, H, b, st, clipR) {
    var k = W / 1440, M = 66 * k, CW = W - 2 * M, pic = st.pic;
    var band = Math.round(pic !== "none" ? H * 0.47 : H * 0.30);
    c.save(); roundRect(c, 0, 0, W, H, clipR); c.clip();
    if (pic !== "none") {
      if (portrait(st.item, pic)) {
        c.fillStyle = INK; c.fillRect(0, 0, W, band);
        var pw = Math.round(band * 9 / 16);
        pictureBox(c, pic, (W - pw) / 2, 0, pw, band, "mono", 0.3);
      } else pictureBox(c, pic, 0, 0, W, band, "mono", 0.42);
    } else {
      // No still: an ink nameplate with the maker's name (verified), so the face still leads.
      c.fillStyle = INK; c.fillRect(0, 0, W, band);
      var who = str(b.source || b.who);
      caps(c, b.format || "", M, M + 30 * k, T.small * k, 700, 0.14, "rgba(245,242,235,0.78)");
      if (who) { var nf = fit(c, who, function (z) { return "500 " + z + "px " + F.serif; }, CW, band - 2 * M - 40 * k, 130 * k, 60 * k, 1.0, 2, -0.012); lines(c, nf, function (z) { return "500 " + z + "px " + F.serif; }, M, band - M - blockH(nf), PAPER, -0.012); }
    }
    c.restore();
    var footBase = H - M + 6 * k, metaY = footBase, top = band + 46 * k;
    var room = metaY - 60 * k - top;
    var summary = summaryOf(b);
    var hf = fit(c, b.title, headFont, CW, room - (summary ? T.bodyMin * k * 1.25 + 26 * k : 0), 128 * k, T.headMin * k, 1.02, 3, -0.012);
    if (hf.truncated) hf = fit(c, b.title, headFont, CW, room, 128 * k, T.headMin * k, 1.02, 6, -0.012);
    var y = lines(c, hf, headFont, M, top, INK, -0.012) + 26 * k;
    var sf = null;
    if (summary && metaY - 60 * k - y >= T.bodyMin * k) {
      sf = fit(c, summary, bodyFont, CW, metaY - 64 * k - y, 54 * k, T.bodyMin * k, 1.2, 3);
      lines(c, sf, bodyFont, M, y, "#24221E");
    }
    var mw = markText(st) ? capsWidth(c, "No. 0000", T.mark * k, 500, 0, F.hand) + 40 * k : 0;
    metaLine(c, b, M, metaY, CW - mw, T.meta * k);
    mark(c, st, W - M, metaY, T.mark * k);
    return { overflow: hf.truncated, more: !!summary && (!sf || sf.truncated || !sf.lines.length) };
  }

  /* ======================================================================
   * E · Type only: no picture; the whole label for clean type and a fuller synopsis.
   * ====================================================================== */
  function drawE(c, W, H, b, st) {
    var k = W / 1440, M = 70 * k, CW = W - 2 * M;
    metaLine(c, b, M, M + 36 * k, CW, T.meta * k);
    rule(c, M, M + 64 * k, CW, 4 * k);
    var top = M + 64 * k + 36 * k, footBase = H - M - 2 * k, by = bylineOf(b);
    var text = synopsisOf(b);
    var footTop = footBase - 60 * k;
    var room = footTop - top;
    // Headline gets up to ~45% of the room when there is a synopsis.
    var hf = fit(c, b.title, headFont, CW, text ? room * 0.46 : room - 80 * k, 150 * k, T.headMin * k, 1.02, text ? 3 : 5, -0.012);
    if (hf.truncated) hf = fit(c, b.title, headFont, CW, text ? room * 0.74 : room - 80 * k, 150 * k, T.headMin * k, 1.02, 7, -0.012);
    var y = lines(c, hf, headFont, M, top, INK, -0.012);
    if (by) { y += 22 * k; c.font = italicFont(50 * k); c.fillStyle = MARITIME; c.fillText(fitPlain(c, by, CW), M, y + 40 * k); y += 54 * k; }
    var sf = null;
    if (text) {
      y += 24 * k; rule(c, M, y, Math.min(CW, 260 * k), 4 * k, VERMILION); y += 30 * k;
      if (footTop - 20 * k - y >= T.bodyMin * k) {
        sf = fit(c, text, bodyFont, CW, footTop - 20 * k - y, 60 * k, T.bodyMin * k, 1.24, 12);
        lines(c, sf, bodyFont, M, y, "#24221E");
      }
    }
    rule(c, M, footTop, CW, 3 * k, RULE_SOFT);
    var mw = mark(c, st, W - M, footBase, T.mark * k);
    if (b.date) caps(c, capsFit(c, b.date.toUpperCase(), CW - mw - 40 * k, T.small * k, 500, 0.04, F.mono), M, footBase - 6 * k, T.small * k, 500, 0.04, INK2, F.mono);
    return { overflow: hf.truncated, more: !!text && (!sf || sf.truncated) };
  }

  /* ---------------------------------------------------- reduced variants */
  // Rear disks: the type line and the headline, large enough to read from the queue.
  function drawGlance(c, W, H, b, st, mode, clipR) {
    var k = W / 1440, M = 74 * k, CW = W - 2 * M, top = M;
    if (mode === "c" && st.pic !== "none") {
      var band = Math.round(H * 0.42);
      c.save(); roundRect(c, 0, 0, W, H, clipR); c.clip();
      pictureBox(c, st.pic, 0, 0, W, band, "mono", 0.42);
      c.restore();
      top = band + 40 * k;
    } else {
      metaLine(c, b, M, M + 50 * k, CW, 64 * k);
      rule(c, M, M + 84 * k, CW, 6 * k);
      top = M + 84 * k + 40 * k;
    }
    var hf = fit(c, b.title, headFont, CW, H - M - top, 210 * k, 90 * k, 1.0, 4, -0.014);
    lines(c, hf, headFont, M, top, INK, -0.014);
    return { overflow: hf.truncated, more: true };
  }
  // Mode F neighbours: only a tab: the short title (the item's ≤5-word label) and its type.
  function drawTab(c, W, H, b, st) {
    var k = W / 1440, M = 80 * k, CW = W - 2 * M;
    var t = str(b.label) || b.title;
    caps(c, capsFit(c, b.format || "", CW, 64 * k, 700, 0.12), M, M + 56 * k, 64 * k, 700, 0.12, VERMILION);
    var hf = fit(c, t, headFont, CW, H - 2 * M - 120 * k, 230 * k, 100 * k, 1.0, 3, -0.014);
    lines(c, hf, headFont, M, H - M - blockH(hf), INK, -0.014);
    return { overflow: false, more: true };
  }

  // The back of the queue: only the format and the catalog number, so no other headline competes
  // with the front disk's label.
  function drawBack(c, W, H, b, st) {
    var k = W / 1440, M = 80 * k, CW = W - 2 * M;
    caps(c, capsFit(c, b.format || "", CW, 56 * k, 700, 0.12), M, M + 50 * k, 56 * k, 700, 0.12, VERMILION);
    mark(c, st, W - M, H - M, 110 * k);
    return { overflow: false, more: true };
  }

  var DRAW = { a: drawA, b: drawB, c: drawC, d: drawD, e: drawE, f: drawD };

  /* ---------------------------------------------------------------- draw */
  var stats = {};
  MODES.concat(["glance", "tab", "back", "magnified"]).forEach(function (m) { stats[m] = { last: 0, max: 0, avg: 0, n: 0 }; });
  function record(m, dt) {
    var s = stats[m]; s.last = +dt.toFixed(2); s.max = Math.max(s.max, s.last); s.avg = +((s.avg * s.n + dt) / (s.n + 1)).toFixed(2); s.n++;
  }
  function resolveTarget(target) {
    if (!target) throw new Error("DiskLabel.draw: target required");
    if (target.ctx) return { c: target.ctx, x: target.x || 0, y: target.y || 0, w: target.w, h: target.h };
    var cv = target.canvas;
    return { c: target, x: 0, y: 0, w: cv.width, h: cv.height };
  }
  var lateWaits = new Map();   // still url → [callbacks]
  function draw(target, item, mode, opts) {
    opts = opts || {};
    mode = normMode(mode);
    var t0 = now(), R = resolveTarget(target), c = R.c, W = Math.round(R.w), H = Math.round(R.h);
    var b = item ? briefOf(item) : null;
    var variant = opts.variant === "glance" || opts.variant === "tab" || opts.variant === "back" ? opts.variant : "full";
    if (variant === "tab" && mode !== "f") variant = "glance";
    var st = { item: item, index: Math.max(0, Math.round(Number(opts.index) || 0)), total: Math.max(0, Math.round(Number(opts.total) || 0)), pic: "none",
      defer: typeof opts.onlate === "function", cuts: [] };
    cur = st;
    var useMode = variant === "full" ? mode : variant;
    if (b && mode !== "e" && variant !== "tab" && variant !== "back" && !(variant === "glance" && mode !== "c")) st.pic = picState(item, b);
    c.save();
    c.translate(R.x, R.y);
    c.beginPath(); c.rect(0, 0, W, H); c.clip();
    c.textBaseline = "alphabetic"; c.textAlign = "left";
    c.drawImage(paper(W, H), 0, 0);
    var res = { overflow: false, more: false };
    var clipR = Math.round(34 * W / 1440);
    try {
      if (!b) res = { overflow: false, more: false };
      else if (variant === "glance") res = drawGlance(c, W, H, b, st, mode, clipR);
      else if (variant === "tab") res = drawTab(c, W, H, b, st);
      else if (variant === "back") res = drawBack(c, W, H, b, st);
      else res = DRAW[mode](c, W, H, b, st, clipR) || res;
    } catch (e) { if (root.console) console.warn("DiskLabel draw", mode, e); }
    c.restore();
    cur = null;
    var ms = now() - t0;
    record(useMode, ms);
    var info = { id: item ? str(item.id) : "", mode: mode, variant: variant, overflow: !!res.overflow, more: !!res.more,
      pending: st.pic === "pending", ms: +ms.toFixed(2), full: b ? fullText(item, opts) : null };
    var cb = opts.onlate;
    if (info.pending && typeof cb === "function") {
      S().picture.load(item).then(function () { try { cb(info); } catch (_) { /* caller */ } });
    } else if (st.cuts.length && typeof cb === "function") {
      info.pending = true;
      setTimeout(function () {
        var P = S().picture;
        st.cuts.forEach(function (q) {
          triedCuts.add(q[0].url + "|" + q[1] + "x" + q[2] + "|" + q[3]);
          if (triedCuts.size > 400) triedCuts.clear();
          try { P.cut(q[0], q[1], q[2], q[3], q[4]); } catch (_) { /* unusable: drawn as a panel */ }
        });
        try { cb(info); } catch (_) { /* caller */ }
      }, 0);
    }
    return info;
  }

  /* ---------------------------------------------- full text / magnified */
  function fullText(item, opts) {
    opts = opts || {};
    var b = briefOf(item);
    if (!b) return null;
    return {
      id: b.id, meta: metaParts(b).join(" / "), format: b.format, source: b.source, time: b.time, timeLong: b.timeLong,
      title: b.title, byline: bylineOf(b), date: b.date, text: synopsisOf(b), credits: (b.credits || []).slice(),
      mark: opts.index ? "No. " + pad4(opts.index) : "", action: b.action,
    };
  }
  // The magnified label: the whole headline and synopsis on label stock, sized to the target.
  function drawMagnified(target, item, opts) {
    opts = opts || {};
    var t0 = now(), R = resolveTarget(target), c = R.c, W = Math.round(R.w), H = Math.round(R.h);
    var b = item ? briefOf(item) : null, ft = b ? fullText(item, opts) : null;
    c.save(); c.translate(R.x, R.y);
    c.drawImage(paper(W, H), 0, 0);
    if (b) {
      var k = Math.min(W / 1440, H / 1111), M = 70 * k, CW = W - 2 * M;
      metaLine(c, b, M, M + 36 * k, CW, T.meta * k);
      rule(c, M, M + 64 * k, CW, 4 * k);
      var top = M + 100 * k, foot = H - M - 60 * k, room = foot - top;
      var hf = fit(c, b.title, headFont, CW, room * 0.5, 130 * k, 40 * k, 1.04, 8, -0.01);
      var y = lines(c, hf, headFont, M, top, INK, -0.01) + 24 * k;
      if (ft.byline) { c.font = italicFont(48 * k); c.fillStyle = MARITIME; c.fillText(fitPlain(c, ft.byline + (b.date ? " \u00b7 " + b.date : ""), CW), M, y + 40 * k); y += 70 * k; }
      if (ft.text) { var sf = fit(c, ft.text, bodyFont, CW, foot - y, 56 * k, 30 * k, 1.28, 30); lines(c, sf, bodyFont, M, y, "#24221E"); }
      rule(c, M, foot + 10 * k, CW, 3 * k, RULE_SOFT);
      if (ft.credits.length) caps(c, capsFit(c, ft.credits.join("   \u00b7   "), CW - 300 * k, T.small * k, 500, 0, F.mono), M, H - M, T.small * k, 500, 0, INK2, F.mono);
      mark(c, { index: opts.index }, W - M, H - M, T.mark * k);
    }
    c.restore();
    record("magnified", now() - t0);
    return { id: b ? b.id : "", full: ft };
  }

  /* -------------------------------------- accessible text and the fallback */
  var KIND_WORD = { film: "Film", video: "Video", short: "Short video", x: "Post on X", instagram: "Instagram post", article: "Article" };
  function summaryText(item, opts) {
    opts = opts || {};
    var b = briefOf(item);
    if (!b) return "";
    var parts = [];
    if (opts.index && opts.total) parts.push("Disk " + opts.index + " of " + opts.total + ".");
    var kind = KIND_WORD[b.kind] || (b.format ? b.format.charAt(0) + b.format.slice(1).toLowerCase() : "Item");
    var lead = kind + (b.source ? (b.kind === "article" ? " from " : " by ") + b.source : "") + (b.timeLong ? ", " + b.timeLong : "") + ".";
    parts.push(lead);
    parts.push(b.title.replace(/[.!?]*$/, "") + ".");
    var s = summaryOf(b); if (s) parts.push(s);
    if (b.date) parts.push("Published " + b.date + ".");
    return parts.join(" ");
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function httpUrl(u) {
    u = str(u); if (!u) return "";
    try { var x = new URL(u, root.location ? location.href : undefined); return x.protocol === "http:" || x.protocol === "https:" ? x.href : ""; } catch (_) { return ""; }
  }
  function fallbackHTML(item, mode, opts) {
    opts = opts || {};
    mode = normMode(mode);
    var b = briefOf(item);
    if (!b) return '<div class="dl-fb dl-fb--empty" role="group" aria-label="No disk selected"><p class="dl-fb__title">Choose a disk.</p></div>';
    var meta = metaParts(b).map(function (p) { return "<span>" + esc(p) + "</span>"; }).join('<span aria-hidden="true"> / </span>');
    var still = mode !== "e" && wantsPicture(b) ? httpUrl(b.still) : "";
    var s = mode === "e" ? synopsisOf(b) : summaryOf(b);
    var label = (opts.index && opts.total ? "Disk " + opts.index + " of " + opts.total + ": " : "") + b.title;
    return '<figure class="dl-fb dl-fb--' + mode + '" role="group" aria-label="' + esc(label) + '">' +
      '<div class="dl-fb__shutter" aria-hidden="true"><span></span></div>' +
      '<div class="dl-fb__label">' +
        (meta ? '<p class="dl-fb__meta">' + meta + "</p>" : "") +
        '<h2 class="dl-fb__title">' + esc(b.title) + "</h2>" +
        (still || s ? '<div class="dl-fb__row">' +
          (still ? '<img class="dl-fb__still" src="' + esc(still) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : "") +
          (s ? '<p class="dl-fb__summary">' + esc(s) + "</p>" : "") + "</div>" : "") +
        (opts.index ? '<p class="dl-fb__mark" aria-hidden="true">No. ' + esc(pad4(opts.index)) + "</p>" : "") +
      "</div>" +
      '<figcaption class="dl-fb__sr">' + esc(summaryText(item, opts)) + "</figcaption>" +
      "</figure>";
  }
  var FALLBACK_CSS = [
    ".dl-fb{--dl-paper:#F5F2EB;--dl-ink:#121210;--dl-ver:#D2462B;position:relative;box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:31% minmax(0,1fr);row-gap:5%;width:min(92vw,440px);aspect-ratio:90/94;margin:0;padding:0 34px 26px;background:#1c1c1e;border-radius:12px 12px 12px 12px;color:var(--dl-ink);font:16px/1.3 Newsreader,Georgia,serif}",
    ".dl-fb *{box-sizing:border-box}",
    ".dl-fb__shutter{position:relative;justify-self:center;width:58%;height:100%;background:linear-gradient(90deg,#8f9297,#d7d9dc 42%,#a6a9ad);border-radius:0 0 4px 4px}",
    ".dl-fb__shutter span{position:absolute;right:14%;top:16%;width:22%;height:66%;background:#141416;border-radius:3px}",
    ".dl-fb__label{display:flex;flex-direction:column;gap:.4em;min-height:0;padding:5% 5.5% 3.5%;background:var(--dl-paper);border-radius:10px;overflow:hidden}",
    ".dl-fb__meta{margin:0;padding-bottom:.35em;border-bottom:2px solid var(--dl-ink);font:700 13px/1.2 Inter,system-ui,sans-serif;letter-spacing:.11em;text-transform:uppercase;color:var(--dl-ver);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".dl-fb__title{margin:0;font:600 24px/1.04 Newsreader,Georgia,serif;letter-spacing:-.012em;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}",
    ".dl-fb__row{display:flex;gap:.7em;min-height:0;flex:1;padding-top:.45em;border-top:2px solid var(--dl-ink);overflow:hidden}",
    ".dl-fb__still{width:44%;aspect-ratio:16/9;object-fit:cover;filter:grayscale(1) contrast(1.08) sepia(.12);align-self:flex-start}",
    ".dl-fb--c .dl-fb__row{flex-direction:column}.dl-fb--c .dl-fb__still{width:100%}",
    ".dl-fb__summary{margin:0;font-size:16px;line-height:1.25;overflow:hidden}",
    ".dl-fb__mark{margin:0;align-self:flex-end;font:italic 15px 'Bradley Hand','Noteworthy','Segoe Print',cursive}",
    ".dl-fb__sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}",
  ].join("\n");
  function mountFallback(el, item, mode, opts) {
    if (!el) return;
    if (root.document && !document.getElementById("dl-fb-css")) {
      var s = document.createElement("style"); s.id = "dl-fb-css"; s.textContent = FALLBACK_CSS;
      (document.head || document.documentElement).appendChild(s);
    }
    el.innerHTML = fallbackHTML(item, mode, opts);   // every feed string is escaped above
  }

  /* ======================================================================
   * Pool: label canvases for desk.js.
   *
   *   var pool = new DiskLabel.Pool({ hi: 3, lo: 16 });
   *   pool.onupdate = function (slot) { dirty = true; kick(); };   // a late still or font redraw
   *   var L = pool.request(item, mode, 'hi' | 'lo', { index, total, variant });
   *   //  L = { tex: 'hi0'|'hi1'|…|'lo', canvas, rect: [u0,v0,u1,v1], version, id, overflow, more, pending, full }
   *   //  'hi'  its own 1440 × 1111 canvas (one GL texture per hi slot; rect = [0,0,1,1]);
   *   //  'lo'  a cell of one 4-column atlas of 512 × 395 labels (one GL texture; rect = the cell,
   *   //        inset by the 4 px gutter so mips don't bleed between labels).
   *   //  Re-upload a texture when its version changes: pool.hi[i].version, pool.lo.version.
   *
   * request() is cheap when nothing changed (same id, mode, index, total, variant and the same
   * DeskSlip brief object): it returns the slot without drawing. A slot is reused least recently
   * used first. A late still redraws a slot only if that slot still holds the same key (same id).
   * ====================================================================== */
  function Pool(o) {
    o = o || {};
    var self = this;
    var nHi = Math.max(1, Math.round(o.hi || 3)), nLo = Math.max(1, Math.round(o.lo || 16));
    var hiSize = o.hiSize || SIZES.hi, loSize = o.loSize || SIZES.lo, GUT = 4;
    this.onupdate = null;
    this.hi = [];
    for (var i = 0; i < nHi; i++) this.hi.push({ tex: "hi" + i, canvas: createCanvas(hiSize.w, hiSize.h), version: 0, key: "", id: "", used: 0, brief: null, info: null, rect: [0, 0, 1, 1] });
    var cols = 4, rows = Math.ceil(nLo / cols), cw = loSize.w + 2 * GUT, ch = loSize.h + 2 * GUT;
    var atlas = createCanvas(cols * cw, rows * ch), actx = atlas.getContext("2d");
    actx.fillStyle = PLASTIC; actx.fillRect(0, 0, atlas.width, atlas.height);
    this.lo = { tex: "lo", canvas: atlas, version: 1, cells: [] };
    for (var j = 0; j < nLo; j++) {
      var ox = (j % cols) * cw + GUT, oy = Math.floor(j / cols) * ch + GUT;
      this.lo.cells.push({ tex: "lo", cell: j, x: ox, y: oy, w: loSize.w, h: loSize.h, key: "", id: "", used: 0, brief: null, info: null,
        rect: [ox / atlas.width, oy / atlas.height, (ox + loSize.w) / atlas.width, (oy + loSize.h) / atlas.height] });
    }
    var clock = 0;
    function keyOf(item, mode, q, op) { return [str(item.id), mode, q, op.variant || "full", op.index || 0, op.total || 0].join("|"); }
    function out(slot, isLo) {
      var inf = slot.info || {};
      return { tex: slot.tex, canvas: isLo ? self.lo.canvas : slot.canvas, rect: slot.rect, version: isLo ? self.lo.version : slot.version,
        id: slot.id, overflow: !!inf.overflow, more: !!inf.more, pending: !!inf.pending, full: inf.full || null, cell: isLo ? slot.cell : -1 };
    }
    function paint(slot, isLo, item, mode, op) {
      var tgt = isLo ? { ctx: actx, x: slot.x, y: slot.y, w: slot.w, h: slot.h } : slot.canvas.getContext("2d");
      if (isLo) { actx.fillStyle = PLASTIC; actx.fillRect(slot.x - GUT, slot.y - GUT, slot.w + 2 * GUT, slot.h + 2 * GUT); }
      var key = slot.key;
      slot.info = draw(tgt, item, mode, { index: op.index, total: op.total, variant: op.variant,
        onlate: function () {
          if (slot.key !== key || slot.id !== str(item.id)) return;      // that label now shows another item
          paint(slot, isLo, item, mode, op);
          if (typeof self.onupdate === "function") { try { self.onupdate(out(slot, isLo)); } catch (_) { /* integrator */ } }
        } });
      if (isLo) self.lo.version++; else slot.version++;
    }
    this.request = function (item, mode, quality, op) {
      if (!item) return null;
      op = op || {};
      mode = normMode(mode);
      var isLo = quality === "lo";
      if (isLo && !op.variant) op = { index: op.index, total: op.total, variant: mode === "f" ? "tab" : "glance" };
      var key = keyOf(item, mode, isLo ? "lo" : "hi", op), list = isLo ? self.lo.cells : self.hi, b = briefOf(item);
      clock++;
      var slot = null;
      for (var i = 0; i < list.length; i++) if (list[i].key === key) { slot = list[i]; break; }
      if (slot && slot.brief === b) { slot.used = clock; return out(slot, isLo); }
      if (!slot) {
        slot = list[0];
        for (var j = 1; j < list.length; j++) if (list[j].used < slot.used) slot = list[j];
      }
      slot.key = key; slot.id = str(item.id); slot.used = clock; slot.brief = b;
      paint(slot, isLo, item, mode, op);
      return out(slot, isLo);
    };
    // Keep the slot that holds this key from being recycled (e.g. the front disk while loading).
    this.touch = function (id) { clock++; self.hi.concat(self.lo.cells).forEach(function (s) { if (s.id === id) s.used = clock; }); };
    this.redrawAll = function () {
      self.hi.forEach(function (s) { s.brief = null; }); self.lo.cells.forEach(function (s) { s.brief = null; });
    };
    // Fonts arrive after the first draws: draw again once.
    var D = S();
    if (D && D.whenFonts) D.whenFonts().then(function (changed) {
      if (!changed) return;
      fitMemo.clear(); self.redrawAll();
      if (typeof self.onupdate === "function") { try { self.onupdate(null); } catch (_) { /* integrator */ } }
    });
  }

  root.DiskLabel = {
    LABEL: LABEL, SIZES: SIZES, MODES: MODES, T: T,
    draw: draw, drawMagnified: drawMagnified, fullText: fullText, summaryText: summaryText,
    fallbackHTML: fallbackHTML, mountFallback: mountFallback, FALLBACK_CSS: FALLBACK_CSS,
    Pool: Pool, stats: stats, options: options,
    sizeFor: function (w) { return { w: Math.round(w), h: hFor(w) }; },
    version: "1.0.0",
  };
})(typeof window !== "undefined" ? window : globalThis);
