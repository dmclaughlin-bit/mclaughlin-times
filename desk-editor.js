// The McLaughlin Times · owner camera editor (window.DeskEditor). Rendering workstream.
//
// DeskEditor.mount(host, api) builds the camera editor and the independent comparison selectors
// inside `host` (desk.js's ?arrange panel). It never listens on the canvas: orbit, pan and dolly
// happen on the panel's own pad, sliders and number fields, so book dragging, disk browsing and
// mouse input on the scene are untouched. Keys pressed inside the panel stay inside it.
//
// api (from desk.js):
//   views                 array of view ids (defaults to DeskCameras.VIEWS)
//   current()             the view the desk is showing now
//   go(view)              glide the desk to a view (its default or saved pose)
//   pose(view)            → pose: the saved override for this viewport, else desk.js's default
//   preview(view, pose)   show a temporary pose; desk.js pauses its automatic camera updates
//   commit(view, pose)    the pose was saved (the editor has written DeskCameras already)
//   cancel()              end the preview; desk.js resumes its own camera
//   replay(view)          replay the transition into that view
//   reset(view)?          optional: the override was cleared; re-apply desk.js's default
//   selectors {get(name), set(name, value), options(name)?}
// Returns {el, select(view), refresh(), destroy(), get state()}.
(function (root) {
  "use strict";
  const GROUPS = [
    ["Start", ["welcome", "desk"]],
    ["Magazine", ["magazine", "flipA", "flipB"]],
    ["Library", ["libraryA", "libraryB", "bookInspect", "bookRead"]],
    ["Disks", ["diskA", "diskB", "diskC", "diskD", "diskE", "diskF"]],
    ["Computer", ["insertion", "playback", "ejection"]],
  ];
  const LABEL = {
    welcome: "Welcome", desk: "Desk", magazine: "Reading", flipA: "Flip A", flipB: "Flip B",
    libraryA: "Stack A", libraryB: "Shelf B", bookInspect: "Inspect", bookRead: "Read",
    diskA: "A", diskB: "B", diskC: "C", diskD: "D", diskE: "E", diskF: "F",
    insertion: "Insert", playback: "Play", ejection: "Eject",
  };
  const SELECTORS = [
    { name: "magazineFlip", label: "Magazine flip", options: [["a", "A · whole"], ["b", "B · turn back"]] },
    { name: "library", label: "Library", options: [["a", "A · stack"], ["b", "B · shelf"]] },
    { name: "bookends", label: "Bookends", options: [["mixed", "Mixed"], ["thinkers", "Two Thinkers"], ["sisyphus", "Two Sisyphus"]] },
    { name: "disk", label: "Disk", options: [["a", "A"], ["b", "B"], ["c", "C"], ["d", "D"], ["e", "E"], ["f", "F"]] },
  ];
  const DEG = 180 / Math.PI;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fmt = (x, d) => (Math.abs(x) < 1e-9 ? 0 : x).toFixed(d == null ? 3 : d);

  function mount(host, api) {
    const C = root.DeskCameras;
    if (!C) throw new Error("DeskEditor needs DeskCameras (desk-cameras.js) loaded first");
    if (!host || !api) throw new Error("DeskEditor.mount(host, api)");
    const M = C.math;
    const views = (api.views && api.views.length ? api.views : C.VIEWS).filter((v) => C.VIEWS.includes(v));
    const st = { view: null, cls: C.currentClass(), draft: null, original: null, dirty: false, previewing: false, sessionCls: null };
    const el = document.createElement("section");
    el.className = "desk-editor";
    el.setAttribute("aria-label", "Camera editor");
    el.innerHTML = `
      <div class="desk-editor__head"><strong>Cameras</strong><span class="desk-editor__cls" title="Viewport class this pose is saved for"></span></div>
      <div class="desk-editor__views">${GROUPS.map(([g, vs]) => {
        const own = vs.filter((v) => views.includes(v));
        return own.length ? `<div class="desk-editor__group" role="group" aria-label="${g}"><span class="desk-editor__glabel">${g}</span>${own.map((v) => `<button type="button" data-view="${v}" aria-pressed="false" title="${v}">${LABEL[v] || v}</button>`).join("")}</div>` : "";
      }).join("")}</div>
      <div class="desk-editor__edit">
        <div class="desk-editor__pad" tabindex="0" role="application" aria-label="Orbit pad. Drag to orbit, Shift-drag to pan, scroll to dolly. Arrow keys orbit, Shift plus arrows pan, plus and minus dolly.">
          <span>drag · orbit</span><span>shift-drag · pan</span><span>scroll · dolly</span>
        </div>
        <div class="desk-editor__sliders">
          <label>Orbit <input type="range" data-k="az" min="-180" max="180" step="0.5"><output data-o="az"></output></label>
          <label>Tilt <input type="range" data-k="el" min="-10" max="89.5" step="0.5"><output data-o="el"></output></label>
          <label>Dolly <input type="range" data-k="dist" min="0" max="1000" step="1"><output data-o="dist"></output></label>
          <label>Lens <input type="range" data-k="fov" min="8" max="90" step="0.5"><output data-o="fov"></output></label>
        </div>
        <div class="desk-editor__pan" role="group" aria-label="Pan">
          <span>Pan</span>
          <button type="button" data-pan="-1,0" aria-label="Pan left">←</button><button type="button" data-pan="1,0" aria-label="Pan right">→</button>
          <button type="button" data-pan="0,1" aria-label="Pan up">↑</button><button type="button" data-pan="0,-1" aria-label="Pan down">↓</button>
        </div>
        <div class="desk-editor__nums">
          <span>Eye</span>${[0, 1, 2].map((i) => `<input type="number" step="0.01" data-n="eye" data-i="${i}" aria-label="Eye ${"xyz"[i]}">`).join("")}
          <span>Target</span>${[0, 1, 2].map((i) => `<input type="number" step="0.01" data-n="target" data-i="${i}" aria-label="Target ${"xyz"[i]}">`).join("")}
        </div>
        <div class="desk-editor__btns">
          <button type="button" data-act="save" class="is-primary">Save</button>
          <button type="button" data-act="cancel">Cancel</button>
          <button type="button" data-act="reset" title="Remove the saved pose for this view and viewport (kept in history)">Reset</button>
          <button type="button" data-act="replay">Replay</button>
        </div>
        <div class="desk-editor__hist">
          <label>Earlier <select data-hist aria-label="Earlier presets for this view"></select></label>
          <button type="button" data-act="restore">Restore</button>
        </div>
        <p class="desk-editor__status" role="status" aria-live="polite"></p>
      </div>
      <details class="desk-editor__io">
        <summary>Export / import</summary>
        <textarea spellcheck="false" aria-label="Camera presets JSON" placeholder="Export fills this; paste presets here to import."></textarea>
        <div class="desk-editor__btns">
          <button type="button" data-act="export">Export</button>
          <button type="button" data-act="download">Download</button>
          <button type="button" data-act="import">Import</button>
          <label class="desk-editor__chk"><input type="checkbox" data-replace> replace all</label>
          <label class="desk-editor__file">File… <input type="file" accept="application/json,.json" data-file></label>
        </div>
      </details>
      <fieldset class="desk-editor__sel">
        <legend>Compare</legend>
        ${SELECTORS.map((s) => `<div class="desk-editor__row" role="group" aria-label="${s.label}" data-sel="${s.name}"><span>${s.label}</span><span class="desk-editor__opts"></span></div>`).join("")}
        <div class="desk-editor__row"><span></span><label class="desk-editor__chk"><input type="checkbox" data-swap> Swap sides</label></div>
      </fieldset>`;
    host.appendChild(el);
    const $ = (s) => el.querySelector(s), $$ = (s) => Array.from(el.querySelectorAll(s));
    const status = (t, warn) => { const p = $(".desk-editor__status"); p.textContent = t || ""; p.classList.toggle("is-warn", !!warn); };

    /* ---------- keep input inside the panel ---------- */
    const stopKeys = (e) => {
      if (e.key === "Tab") return;
      e.stopPropagation();
      if (e.key === "Escape" && st.dirty) { e.preventDefault(); doCancel(); }
    };
    el.addEventListener("keydown", stopKeys);
    el.addEventListener("keyup", (e) => e.stopPropagation());
    el.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
    ["pointerdown", "click", "dblclick", "contextmenu"].forEach((t) => el.addEventListener(t, (e) => e.stopPropagation()));

    /* ---------- pose state ---------- */
    const distToSlider = (d) => Math.round((Math.log(Math.max(0.15, Math.min(40, d)) / 0.15) / Math.log(40 / 0.15)) * 1000);
    const sliderToDist = (v) => 0.15 * Math.pow(40 / 0.15, v / 1000);
    function syncFields() {
      const p = st.draft;
      const has = !!p;
      $$(".desk-editor__edit input, .desk-editor__edit button:not([data-act=replay])").forEach((x) => { x.disabled = !has; });
      $(".desk-editor__cls").textContent = st.cls + (st.view ? " · " + st.view : "");
      $$("[data-view]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b.dataset.view === st.view));
        b.classList.toggle("is-saved", C.has(b.dataset.view, st.cls));
      });
      if (!has) return;
      const o = M.toOrbit(p);
      const set = (k, v, out) => { const i = $(`[data-k=${k}]`); if (document.activeElement !== i) i.value = v; $(`[data-o=${k}]`).textContent = out; };
      set("az", (o.az * DEG).toFixed(1), (o.az * DEG).toFixed(0) + "°");
      set("el", (o.el * DEG).toFixed(1), (o.el * DEG).toFixed(0) + "°");
      set("dist", distToSlider(o.dist), fmt(o.dist, 2));
      set("fov", (p.fov * DEG).toFixed(1), (p.fov * DEG).toFixed(0) + "°");
      $$("[data-n]").forEach((i) => { if (document.activeElement !== i) i.value = fmt(p[i.dataset.n][+i.dataset.i]); });
      $("[data-act=save]").disabled = !st.dirty;
      $("[data-act=cancel]").disabled = !st.dirty;
      $("[data-act=reset]").disabled = !C.has(st.view, st.cls) && !st.dirty;
      const hist = C.history(st.view, st.cls), sel = $("[data-hist]");
      sel.innerHTML = hist.length ? hist.map((h, i) => `<option value="${i}">${esc((h.at || "").replace("T", " ").slice(0, 16))} · ${esc(h.why)}</option>`).join("") : `<option value="">none yet</option>`;
      sel.disabled = !hist.length; $("[data-act=restore]").disabled = !hist.length;
    }
    function edit(p) {
      if (!st.view) return;
      const v = C.validatePose(p);
      if (!v.ok) { status("Not applied: " + v.error, true); syncFields(); return; }
      st.draft = v.pose; st.dirty = true; st.previewing = true;
      try { api.preview(st.view, v.pose); } catch (e) { status("Preview failed: " + e.message, true); }
      status("Previewing (not saved).");
      syncFields();
    }
    function load(view, opts) {
      st.view = view; st.cls = C.currentClass();
      let p = null;
      try { p = api.pose(view); } catch (_) { p = null; }
      const v = p && C.validatePose(p);
      st.draft = v && v.ok ? v.pose : null; st.original = st.draft; st.dirty = false;
      if (!st.draft && !(opts && opts.quiet)) status("No pose available for " + view + " yet.", true);
      syncFields();
    }
    function select(view) {
      if (!views.includes(view)) return;
      if (st.dirty || st.previewing) { try { api.cancel(); } catch (_) { /* fine */ } st.previewing = false; }
      try { api.go(view); } catch (_) { /* desk.js may not support every view yet */ }
      load(view);
      status(C.has(view, st.cls) ? "Saved pose for " + st.cls + "." : C.resolve(view, st.cls) ? "Using the " + C.resolve(view, st.cls).cls + " pose." : "Default pose.");
    }
    function doSave() {
      if (!st.draft) return;
      const r = C.set(st.view, st.cls, st.draft);
      if (!r.ok) { status("Not saved: " + r.error, true); return; }
      try { api.commit(st.view, r.pose); } catch (e) { status("Saved, but the desk did not apply it: " + e.message, true); }
      st.original = r.pose; st.dirty = false; st.previewing = false;
      status("Saved for " + st.cls + ". The earlier preset is in history.");
      syncFields();
    }
    function doCancel() {
      try { api.cancel(); } catch (_) { /* fine */ }
      st.previewing = false;
      load(st.view, { quiet: true });
      status("Changes discarded.");
    }
    function doReset() {
      const had = C.clear(st.view, st.cls);
      try { api.cancel(); } catch (_) { /* fine */ }
      st.previewing = false;
      if (typeof api.reset === "function") { try { api.reset(st.view); } catch (_) { /* fine */ } }
      else { try { api.go(st.view); } catch (_) { /* fine */ } }
      load(st.view, { quiet: true });
      status(had ? "Back to the default for " + st.cls + " (previous pose kept in history)." : "Already the default.");
    }

    /* ---------- controls ---------- */
    el.addEventListener("click", (e) => {
      const vb = e.target.closest("[data-view]");
      if (vb) { select(vb.dataset.view); return; }
      const pb = e.target.closest("[data-pan]");
      if (pb && st.draft) {
        const [dx, dy] = pb.dataset.pan.split(",").map(Number), step = M.toOrbit(st.draft).dist * 0.04;
        edit(M.pan(st.draft, dx * step, dy * step)); return;
      }
      const ab = e.target.closest("[data-act]");
      if (!ab) return;
      const act = ab.dataset.act;
      if (act === "save") doSave();
      else if (act === "cancel") doCancel();
      else if (act === "reset") doReset();
      else if (act === "replay") { if (st.view) { try { api.replay(st.view); status("Replaying " + st.view + "."); } catch (err) { status("Replay failed: " + err.message, true); } } }
      else if (act === "restore") {
        const i = +$("[data-hist]").value; const h = C.history(st.view, st.cls)[i];
        if (h) { edit(h.pose); status("Restored into the preview. Save to keep it."); }
      } else if (act === "export") { $(".desk-editor__io textarea").value = C.export(); status("Exported " + C.list().length + " saved poses."); }
      else if (act === "download") {
        const blob = new Blob([C.export()], { type: "application/json" }), a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "desk-cameras.json"; document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
      } else if (act === "import") doImport($(".desk-editor__io textarea").value);
    });
    function doImport(text) {
      const r = C.import(text, { mode: $("[data-replace]").checked ? "replace" : "merge" });
      if (!r.ok) { status("Import refused: " + r.error + (r.rejected && r.rejected.length ? " (" + r.rejected.length + " rejected)" : ""), true); return; }
      status("Imported " + r.imported + " poses" + (r.rejected.length ? "; skipped " + r.rejected.map((x) => x.view + (x.cls ? "/" + x.cls : "") + ": " + x.error).join(", ") : "") + ".", r.rejected.length > 0);
      if (st.view && !st.dirty) { try { api.commit(st.view, api.pose(st.view)); } catch (_) { /* fine */ } load(st.view, { quiet: true }); }
    }
    $("[data-file]").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      if (f.size > 512 * 1024) { status("Import refused: file too large.", true); return; }
      f.text().then((t) => { $(".desk-editor__io textarea").value = t; doImport(t); });
      e.target.value = "";
    });
    el.addEventListener("input", (e) => {
      const t = e.target;
      if (!st.draft) return;
      if (t.dataset.k) {
        const o = M.toOrbit(st.draft), v = +t.value;
        if (t.dataset.k === "fov") edit(M.withFov(st.draft, v / DEG));
        else {
          if (t.dataset.k === "az") o.az = v / DEG; else if (t.dataset.k === "el") o.el = v / DEG; else o.dist = sliderToDist(v);
          edit(M.fromOrbit(st.draft.target, o, st.draft.fov, st.draft.up));
        }
      }
    });
    el.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.n && st.draft) {
        const v = parseFloat(t.value); if (!Number.isFinite(v)) { syncFields(); return; }
        const p = { eye: st.draft.eye.slice(), target: st.draft.target.slice(), up: st.draft.up.slice(), fov: st.draft.fov };
        p[t.dataset.n][+t.dataset.i] = v; edit(p);
      }
      if (t.matches("[data-swap]")) setSel("bookendsSwap", t.checked);
    });

    /* ---------- the pad: orbit / pan / dolly without touching the canvas ---------- */
    const pad = $(".desk-editor__pad");
    let drag = null;
    pad.addEventListener("pointerdown", (e) => {
      if (!st.draft || e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pose: st.draft, pan: e.shiftKey };
      try { pad.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
      pad.focus({ preventScroll: true }); e.preventDefault();
    });
    pad.addEventListener("pointermove", (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.pan) { const s = M.toOrbit(drag.pose).dist * 0.0025; edit(M.pan(drag.pose, -dx * s, dy * s)); }
      else edit(M.orbit(drag.pose, -dx * 0.006, dy * 0.005));
    });
    const endPad = (e) => { if (drag && drag.id === e.pointerId) drag = null; };
    pad.addEventListener("pointerup", endPad); pad.addEventListener("pointercancel", endPad);
    pad.addEventListener("wheel", (e) => { if (!st.draft) return; e.preventDefault(); edit(M.dolly(st.draft, Math.exp((e.deltaY || 0) * 0.0015))); }, { passive: false });
    pad.addEventListener("keydown", (e) => {
      if (!st.draft) return;
      const k = e.key, s = M.toOrbit(st.draft).dist * 0.03; let p = null;
      if (e.shiftKey && k.startsWith("Arrow")) p = M.pan(st.draft, k === "ArrowLeft" ? -s : k === "ArrowRight" ? s : 0, k === "ArrowUp" ? s : k === "ArrowDown" ? -s : 0);
      else if (k === "ArrowLeft") p = M.orbit(st.draft, 0.03, 0);
      else if (k === "ArrowRight") p = M.orbit(st.draft, -0.03, 0);
      else if (k === "ArrowUp") p = M.orbit(st.draft, 0, 0.025);
      else if (k === "ArrowDown") p = M.orbit(st.draft, 0, -0.025);
      else if (k === "+" || k === "=") p = M.dolly(st.draft, 0.94);
      else if (k === "-" || k === "_") p = M.dolly(st.draft, 1 / 0.94);
      if (p) { e.preventDefault(); edit(p); }
    });

    /* ---------- independent selectors ---------- */
    const S = api.selectors || null;
    function optionsFor(s) {
      try { const o = S && S.options && S.options(s.name); if (Array.isArray(o) && o.length) return o.map((x) => (Array.isArray(x) ? x : [x, String(x).toUpperCase()])); } catch (_) { /* fall back */ }
      return s.options;
    }
    function getSel(n) { try { return S ? S.get(n) : undefined; } catch (_) { return undefined; } }
    function setSel(n, v) { if (!S) return; try { S.set(n, v); } catch (e) { status("Could not set " + n + ": " + e.message, true); } syncSelectors(); }
    function buildSelectors() {
      SELECTORS.forEach((s) => {
        const box = $(`[data-sel=${s.name}] .desk-editor__opts`);
        box.innerHTML = optionsFor(s).map(([v, l]) => `<button type="button" data-selv="${esc(v)}" aria-pressed="false">${esc(l)}</button>`).join("");
      });
      $(".desk-editor__sel").disabled = !S;
    }
    function syncSelectors() {
      SELECTORS.forEach((s) => {
        const cur = getSel(s.name);
        $$(`[data-sel=${s.name}] [data-selv]`).forEach((b) => b.setAttribute("aria-pressed", String(String(cur) === b.dataset.selv)));
      });
      $("[data-swap]").checked = !!getSel("bookendsSwap");
    }
    el.querySelector(".desk-editor__sel").addEventListener("click", (e) => {
      const b = e.target.closest("[data-selv]"); if (!b) return;
      setSel(b.closest("[data-sel]").dataset.sel, b.dataset.selv);
    });
    buildSelectors(); syncSelectors();

    // React to a resize that changes the viewport class (the draft belongs to one class).
    const onResize = () => { const c = C.currentClass(); if (c !== st.cls && !st.dirty && st.view) load(st.view, { quiet: true }); };
    root.addEventListener("resize", onResize);
    const unsub = C.subscribe(() => syncFields());

    let start = null;
    try { start = api.current && api.current(); } catch (_) { start = null; }
    load(views.includes(start) ? start : views.includes("desk") ? "desk" : views[0], { quiet: true });
    status("Pick a view; edits preview live and save per viewport class.");

    return {
      el, select,
      refresh() { if (st.view && !st.dirty) load(st.view, { quiet: true }); syncSelectors(); },
      destroy() {
        if (st.previewing) { try { api.cancel(); } catch (_) { /* fine */ } }
        root.removeEventListener("resize", onResize); unsub(); el.remove();
      },
      get state() { return { view: st.view, cls: st.cls, dirty: st.dirty, previewing: st.previewing, draft: st.draft && JSON.parse(JSON.stringify(st.draft)) }; },
    };
  }
  root.DeskEditor = { mount };
})(typeof window !== "undefined" ? window : globalThis);
