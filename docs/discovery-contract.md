# Disk discovery: A/B/C contract

Shared interfaces for the three disk-browsing versions (the "floppy disk discovery" brief of
2026-12-22). This builds on `docs/desk-contract.md` (units, frames, anchors, the feed fields). All
three versions use the same scene, the same live feed, the same load/eject path and the same disks;
they differ only in camera, paper size/pose/animation and the printed layout. Nothing here picks a
winner: all three stay switchable until the owner decides.

## Versions

| id | name | camera (disks focus) | paper |
|----|------|----------------------|-------|
| `a` | Floating Editorial Slip | holder left, front disk facing the viewer | one cream sheet, suspended right of the holder, slight curve, newspaper type, mono photo |
| `b` | Physical Archive | slightly elevated three-quarter | the front disk is partly extracted; each disk has its own card that emerges beside it; on navigation the old card leaves and the new one arrives |
| `c` | Cinematic Editorial Preview | holder large on the left | a larger floating sheet on the right, big photograph, strong headline, restrained metadata |

Selection: `?discovery=a|b|c`, else localStorage `mag-desk-discovery`, else `a`. Switching keeps the
selected item.

## The stack: the FRONT disk is the selected disk (all versions)

- Holder slots: `slots[0]` is the front (nearest the viewer, z ≈ −0.016 in holder frame),
  `slots[11]` the back (z ≈ −0.225). 12 slots.
- With items `I[0..N-1]` and selection `cur`, slot `k` (k < min(12, N)) holds item `(cur + k) mod N`.
- Forward (→): the front disk lifts out of slot 0, clears the holder, travels over the stack and
  drops into slot 11; the others each advance one slot (k → k−1). Backward (←) is the reverse: the
  back disk rises out of slot 11, travels over the stack, and drops into slot 0; the others move back.
  When N > 12 the travelling disk's label is swapped while it is hidden at the back (forward: at
  the end of the drop; backward: before it rises) — never in view.
- Rapid navigation: steps queue; desk.js shortens each cycle while more are queued. Content (paper)
  updates as soon as a disk becomes the front disk.

## desk-motion.js (motion agent)

All matrices are WORLD matrices for a disk whose local frame is `DeskObjects.floppy` (as now).

- `stackMatrix(A, pos, front)` — a disk standing in the holder at continuous slot position `pos`
  (0 = front … 11 = back; fractional while advancing). `front` ∈ [0,1] is how far the front disk is
  presented: it is applied only near `pos` 0 (smoothly) and lifts the disk up its slot by
  `A.frontLift` (per version, metres) so its whole tape clears the acrylic front wall
  (`holderDims.frontHeight` 0.11) and is readable from that version's camera.
- `cycleMatrix(A, t, dir)` — the travelling disk, `t` ∈ [0,1] linear (ease inside), `dir` +1
  (front → back) or −1 (back → front). Lifts straight up its slot until its bottom clears the rim and
  the other disks' tops, arcs over the stack (never intersecting the holder walls or other disks),
  and drops into the target slot. Continuous with `stackMatrix` at both ends (including the front
  lift at the front end). A slight tilt along the way is welcome; no spin.
- `CYCLE_SECONDS` (≈ 0.42) — the nominal duration of one cycle.
- `browsePose(A)` — per version, from `A.version` ('a'|'b'|'c') and optional `A.camAdjust`
  `{yaw, pitch, dist, x, y}` (owner tweaks from the editor; radians / metres, all default 0).
- `paperAirMatrix(A)` — per version: the suspended paper's world matrix (paper local frame below),
  beside the front disk, nearly facing the browse camera (≈ 8–15° off square), fully in frame and
  clear of the Mac, the holder and the travelling disk's arc. Respect `A.paperDims` {w, l}.
- `paperRestMatrix(A)` — the paper lying on the desk (as now: `SLIP` in holder frame), face up.
- B only: `A.frontLift` for b is a partial extraction (~40–50 % of the disk height), still held by
  the slot walls.
- Keep `loadMatrix` / `loadCamera` / `watchPose` working, now starting from the front-slot
  `stackMatrix(A, 0, 1)` pose (the selected disk is always slot 0).

## desk-paper.js (paper agent) — `window.DeskPaper`

Paper local frame: face +y, top of the printed page toward −z, centred; size `w` (x) × `l` (z).

- `DeskPaper.create({w, l, cols, rows, thickness})` → mesh
  `{pos, nor, uv, idx, parts:{face, back, edge}, count, update(params) → bool}`. `update` rewrites
  `pos`/`nor` in place for the deformation and returns whether anything changed (so desk.js
  re-uploads only then). Grid ≈ 24 × 32; thickness ≈ 0.0006 (edges visible, very thin).
  uv (0,0)…(1,1) over the face, v = 0 at the top of the page (−z).
- Deformation params: `{bend, lead, curl, sag}` — `bend` a gentle cylindrical bow across the page,
  `lead` the leading-edge-first lift (the edge nearest the holder rises first, the rest follows with
  lag), `curl` a slight lift of the corners, `sag` gravity droop while suspended. All 0 → flat.
- `DeskPaper.lift(restM, airM, t, vel)` → `{M, params, shadow:{x, z, a, w, l, soft, alpha}}` — the
  pose and shape for lift progress `t` ∈ [0,1] (0 resting on the desk, 1 suspended), using `vel`
  (dt/dt from the spring) for lag/inertia. Leading edge rises first; the page follows with slight
  resistance, develops a natural bend, rotates toward the viewer and settles. `shadow` describes the
  soft shadow it casts on the desk (desk.js draws it in the floor shader as a box shadow).
- `DeskPaper.Spring` — a small critically-damped-ish spring (`{x, v}`, `step(target, dt)`) tuned
  so the lift takes ~300–500 ms with at most ~2–3 % overshoot, no continuous floating.
- B: `DeskPaper.swap(airM, t, dir, role)` → `{M, params, shadow}` for `role` 'out' (the old card
  leaving, following its disk's direction) or 'in' (the new card arriving), t ∈ [0,1].

## slip.js (editorial agent) — `window.DeskSlip`

- `DeskSlip.surface(layout)` → an independent printed surface `{canvas, version, show(item, ctx),
  currentId}` for layout 'a' | 'b' | 'c'. Canvas aspect = that layout's paper `w:l`; resolution
  ≈ 4000 px per metre (A ≈ 1080 × 1440, B ≈ 960 × 1200, C ≈ 1600 × 2080).
  `ctx` = `{index, total}`. Late images are drawn only if `currentId` is still the item.
- `DeskSlip.dims` = `{a:{w,l}, b:{w,l}, c:{w,l}}` paper sizes in metres (proposed: a 0.27 × 0.36,
  b 0.24 × 0.30, c 0.40 × 0.52; the editorial agent may adjust for the layouts and tell desk.js).
- Content hierarchy (all layouts): a meaningful original thumbnail/photo (monochrome in A), a
  readable headline, a 20–40-word substantive description of what the item discusses and why it may
  be worth it, creator/publisher, format, duration or reading time, publication date when known,
  and how to load ("↵ or click the disk to load"). Use only verified, existing metadata; never
  invent facts. When there is no substantive text, say less, not filler.
- Keep `DeskSlip.show`, `summary`, `fillFallback`, `canvas`, `version` working (desk.js uses them
  today) until desk.js moves to `surface()`.

## desk.js (integrator)

Owns the ring ordering, queued cycling, the version switch, the paper objects in the scene
(meshes, textures with anisotropic filtering, the floor shadow), per-version camera adjustments
saved in localStorage `mag-desk-discovery-cams-v1` ({a:{yaw,pitch,dist,x,y}, b:…, c:…}), the
comparison controls in the `?arrange` editor (version A/B/C, camera sliders, save/reset, replay the
paper entrance), and the load/eject path from the front slot.
