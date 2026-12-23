# Desk contract: shared state, anchors and module interfaces

Owner: the integrator (desk.js, desk.css, index.html, app.js, this file). Each specialist owns only
the files listed for them. Nobody edits a file they don't own; ask the integrator for a change.

## Units and frames
- Model units; the old compact Mac was 1.0 tall. Desk surface y = 0, y up, viewer at +z.
- `m4.pose(t, yaw, pitch)` = translate · rotateY(yaw) · rotateX(pitch), column-major Float32Array(16).
  Positive yaw turns +x toward −z (counter-clockwise seen from above).
- World placements (desk.js constants; the user may move them with ?arrange, so never hard-code
  world positions: always go through the anchor functions):
  - `MAC = {x:0, z:0, a:0}`: the chassis frame. Chassis local = world when MAC is at the origin.
  - `HOLDER = {x:-1.6, z:0.36, a:0.2}`: holder origin = bottom-front-centre; disks stand along −z.
  - `MAG = {x:-2.75, z:0.6, a:0.06, w:0.62, l:0.805, t:0.016}`: closed magazine centre; it opens to −x
    (spread footprint x from MAG.x−1.5w to MAG.x+0.5w). Cameras must never pass through it.
- Disk: `DISK = {w:0.32, l:0.334, t:0.0085}`. Disk local frame: centred, lying flat, label face +y,
  shutter edge at −z (the edge that enters the drive first), width along x.

## The widescreen chassis (mac-chassis.js) — anchors in chassis-local units
| anchor | value |
|---|---|
| enclosure bounds | x −0.88…0.34, y 0…0.99, z −0.46…0.33 (centre x −0.27, matching the old keyboard) |
| `screen` (usable 16:9 glass) | x0 −0.75, x1 0.21, y0 0.30, y1 0.84, z 0.300 (0.96 × 0.54) |
| `slot` (drive opening centre) | x 0.02, y 0.16, z 0.318; opening 0.345 wide × 0.022 high; disk goes in flat, label up, shutter first, along −z |
| `lamp` (amber power lamp) | x 0.235, y 0.16, z 0.318 |
| `badge` | x −0.66, y 0.17, z 0.318 |
The peripherals (keyboard, mouse, cable) keep their existing positions and dimensions from
media/models/mac.bin (keyboard z ≈ 0.46…0.80 around x −0.27; mouse near x 0.75).

## Shared selection state (desk.js owns it)
- `items[]` (filtered feed), `cur` (selected index), `selectedId = items[cur].id`.
- Every visual that shows the selection (tape label, slip, fallback caption, raised disk, loaded
  disk, screen) is keyed by the SAME `id`. Async work (images) must check that the id is still
  current when it resolves and drop the result otherwise.
- Feed item fields (window.MAG_SCREEN, from edition.js): `id, kind (film|video|short|x|instagram|article),
  group, title, label, creator, publisher, url, youtube, src, poster, duration, minutes, description, sourceId`.
- Camera/scene modes: `reading → arrive → desk ⇄ browse → load (s 0→1) → watch → eject (s 1→0) → browse`;
  `desk/browse → return → reading`. While `desk`/`browse`, the Mac is OFF (dark glass, no preview,
  no decoding). Power comes on only when a load starts.
- Since the overview change (desk.js): at the desk the camera is at one of three places, `view.to` ∈
  `overview` (desk.js's overviewPose, fitted to every object) · `disks` (browsePose) · `screen`
  (watchPose). Moves between places mix from a snapshot of the current pose. deskPose is unused.
  The loaded disk stays in the drive when the camera leaves the screen.

## Module interfaces (globals, plain scripts, no build step)
### window.MacChassis (mac-chassis.js — 3D artist)
`MacChassis.build(opts?) → { pos:Float32Array, nor:Float32Array, uv:Float32Array, idx:Uint32Array,
  parts:{ shell, bezel, glass, vents, drive, badge, lamp, feet, ... : {first, count} },
  anchors:{ screen:{x0,x1,y0,y1,z}, slot:{x,y,z,w,h}, lamp:{x,y,z}, badge:{x,y,z} }, bounds:[[lo],[hi]] }`
Triangles, indices into pos. `glass` uv spans the usable 16:9 area 0…1 (u right, v up).
### window.DeskMotion (desk-motion.js — motion engineer). Pure functions, no state, no DOM.
`A` (anchors passed in by desk.js): `{ m4, holderM(), macM(), slots[k] → {y,z,tilt}, slot (chassis-local),
  screen (chassis-local), DISK, MAG, magPrint() → 4 world [x,z] corners of the open spread, aspect }`.
- Cameras return `{eye, target, up, fov, shift:[sx,sy]}`: `deskPose(A)`, `browsePose(A)`, `watchPose(A)`,
  `loadCamera(A, s)` (browse → widened to see the drive → watch, continuous in s).
- Disks return a model matrix (Float32Array 16): `slotMatrix(A, k, raise)` (raise 0…1, 1 = lifted enough
  to read the tape, still supported by the holder), `loadMatrix(A, k, s)` (s 0 = raised in slot k,
  1 = seated in the drive; lift clear, roll label-up, align, slide in shutter first), and
  `SIFT_SECONDS` (≈0.2), `LOAD_SECONDS`, `EJECT_SECONDS`.
### window.DeskSlip (slip.js — editorial UI engineer)
`DeskSlip.canvas` (2D canvas, the slip's printed face), `DeskSlip.version` (bumps on every redraw),
`DeskSlip.show(item, {index, total})` (redraws now; fetches the source still asynchronously, cached,
drops late results), `DeskSlip.summary(item)` (15–30 words grounded in item metadata, or ""),
`DeskSlip.fillFallback(el, item, {index,total})` (the lower-left text panel used when the slip is too small).
### window.MacScreen (screen.js — editorial UI engineer)
Existing `MacScreen.mount(host, item, {onEnded, onExpandRequest, onStatus})`; the host is now 16:9.

## Paper slip and label geometry
The slip lies FLAT on the desk (card local frame like the disk's: printed face +y, width w along x,
length l along z, the TOP of the printed page toward −z). It is placed in the holder's frame at about
x +0.40, z +0.14 (to the right of and slightly in front of the stack), turned a little toward the
browse camera; size w 0.27 × l 0.36. Cameras and disk paths must keep it in view (browse) and pass
above it (y > 0.25 when crossing its footprint).
`window.DeskObjects` (desk-objects.js — 3D artist) gains `slip({w, l})` (a thin card mesh, parts
`face` uv 0…1 and `edge`), and the tape label art in `LabelAtlas.draw()` becomes torn paper tape
with handwriting: "TYPE / One to five words".
