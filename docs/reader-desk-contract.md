# The reader's desk — shared contract (feature/reader-desk-library)

Brief: MASTER.md (outside the repo, `Codex/2026-12-21/.../outputs/Studio/MASTER.md`). Baseline: PR #2
merged to `main` at `5ce00a9`; this branch starts there. The redesign stays unmerged for review.

## Plan (integrator)

1. Contracts and ownership (this file). Shaders moved to `desk-shaders.js` so rendering can own them.
2. Parallel workstreams (below), each in its own files, no pushes or merges by agents.
3. Integrator: welcome → desk → disk (D editorial, front disk carries the whole preview) → load →
   play/read → eject → desk loop first; then library A/B + bookends + reader; then hardware (keys,
   mouse, lamp switch, power/eject buttons); then camera editor and selectors; then polish.
4. Remove the loose paper/floating sheet from every live path (A/B/C paper versions stay in git
   history only, `5ce00a9`).
5. Independent QA, fixes, captures, morning review.

## World units and layout

- 1 scene unit = 281.25 mm (a 90 mm disk is 0.32 units). `MM = 0.32 / 90`. y up, desk top at y = 0,
  the viewer at +z. Matrices are column-major Float32Array(16) (`m4.pose(t, yaw, pitch)` =
  translate·rotY·rotX; positive yaw turns +x toward −z).
- Existing anchors: Mac (chassis) at origin, its anchors from `MacChassis.build()` (screen,
  slot, lamp, bounds); holder, magazine, disks per `docs/desk-contract.md`. Layout objects are
  movable in `?arrange` and saved (`mag-desk-layout-v2`; the integrator bumps the key when new
  objects join: `library`, `lamp`).
- Composition target (art/01-stack.png): dark satin walnut desk; books rear-left; magazine front-left
  with room to open two pages; acrylic disk case left of the computer; ivory widescreen computer
  slightly right of centre with its keyboard and wired mouse; Edison lamp to the right; a quiet gap
  between books and case; nothing hides an interactive neighbour. The desk may be widened.

## Ownership (files)

| Workstream | Owns (may edit/create) | Delivers |
|---|---|---|
| Rendering & spatial | `desk-shaders.js`, `desk-cameras.js` (new), `desk-editor.js` + `desk-editor.css` (new), `welcome.js` + `welcome.css` (new) | walnut desk + lighting + materials, camera preset store + owner editor UI, the welcome screen |
| Library | `desk-library.js` (new), `book-reader.js` + `book-reader.css` (new), `media/books/**` (new), `docs/library-editions.md` (new) | six books, stack A + shelf B logic, Thinker + Sisyphus bookends, the reader |
| Media | `disk-label.js` (new), `desk-objects.js` (floppy label recess + UVs only), `slip.js` (data: `brief()`), `screen.js` + `screen.css` | on-disk previews for modes A–F, consumption fixes, identity regression check |
| Hardware & motion | `desk-motion.js`, `desk-hardware.js` (new), `mac-chassis.js`, `tools/split-peripherals.mjs`, `media/models/**` | disk modes A–F poses and cycles, safe load path, keyboard (per key), mouse + cable, Edison lamp + rotary switch, power/eject buttons, no rainbow badge |
| Integrator | `desk.js`, `app.js`, `index.html`, `desk.css`, `styles.css`, docs | wiring, routing, state, GL resources, picking, review |
| QA | scratch only | reports |

Agents never push, merge or edit outside their files. Tests and captures go in the scratchpad
(`/private/tmp/claude-501/s/557242352972/scratchpad/<workstream>/`). Headless browsers only.

## Module conventions

Plain browser JS, IIFE, one `window.<Name>` global, no dependencies, no build step, loadable in node
via `vm` for tests. Meshes use the existing format:
`{pos: Float32Array, nor: Float32Array, uv: Float32Array, idx: Uint32Array, parts: [{name, first, count}]}`
(parts also keyed by name is fine). desk.js uploads with `meshVAO`, draws parts with `setSurface`
(`{color (linear), rough, spec, metal, mode, rect, alpha, emit, lit}`; mode 0 lit, 2 printed texture
(uRect sub-rect of the bound texture), 3 page edges, 4 acrylic, 5 screen glass). New material modes
are added in `desk-shaders.js` (rendering) and announced here.

## Stable IDs and state (integrator owns persistence)

- Views (camera presets): `welcome, desk, magazine, flipA, flipB, libraryA, libraryB, bookInspect,
  bookRead, diskA … diskF, insertion, playback, ejection`.
- Selectors (independent, all persisted): `magazineFlip: 'a'|'b'`, `library: 'a'|'b'`,
  `bookends: 'mixed'|'thinkers'|'sisyphus'`, `bookendsSwap: bool`, `disk: 'a'…'f'` (default `'d'`).
- Book ids: `into-the-wild, fahrenheit-451, nineteen-eighty-four, elon-musk, iliad, my-inventions`.
- Media ids: the feed item `id` (one stable selected id drives the front mesh, label print, counter,
  action, loaded content).

## Interfaces (to be confirmed by each workstream's report)

- `DeskCameras`: `get(view, viewportClass) → pose|null` (owner override), `set/clear/export/import`,
  `viewportClass(w, h)`. A pose is `{eye:[x,y,z], target:[x,y,z], up:[0,1,0], fov (rad)}`; desk.js
  falls back to its computed default when no override exists. `DeskEditor.mount(host, api)`; api
  from desk.js: `{views, current(), preview(view), pose(view), setPose(view, pose), replay(view),
  selectors: {get, set}}`.
- `MagWelcome`: `show()`, `hide()`, `onenter`; masthead = the project's exact blackletter.
- `DeskLibrary`: `BOOKS` (specs with dims + source + confidence), `bookMesh(id)` (+ cover canvas
  or atlas), `shelfMesh()`, `sculptureMesh('thinker'|'sisyphus')`, `Stack` / `Shelf` state machines
  (`pick, moveTo, drop → valid/rejected, settle, undo, reset, serialize`), poses as world matrices.
  `BookReader.open(bookId, opts) / close()`, texts only where verified and permitted.
- `DiskLabel`: `draw(ctx2d|cell, item, mode, {index,total})`, label aspect and the floppy label
  rect (uv) it prints into; readable at the D close-up (headline ≥ 24 CSS px, body ≥ 16 px).
- `DeskMotion` additions: `diskPose(A, mode, pos, front)`, `diskCycle(A, mode, t, dir)`,
  `diskCamera(A, mode)`, a load path that clears the keyboard/case/books/lamp/magazine with swept
  corner checks forward and back; existing functions keep working.
- `DeskHardware`: `keyboard()` (per-key meshes or one mesh with per-key parts + key rects for
  picking + a legend atlas from a real US layout), `mouse()`, `cable(points)`, `lamp()` (bulb glass,
  filament emit, brass socket, wood base, cable, rotary switch part), plus anchors for each.
