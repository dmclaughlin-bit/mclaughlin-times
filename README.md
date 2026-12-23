# Magazine page-turn prototype

A dependency-free prototype of a magazine you flip through in the browser: it starts closed,
opens into two facing pages that curve into the spine, and turns sheet by sheet to the back cover.

## View it

From this folder:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000/>. Stop the server with Ctrl+C.

Use the local server rather than double-clicking `index.html`: opened straight from disk, the
browser won't let the page read its own stylesheet, so the turning pages would lose their styling.

## Controls

- **Drag** a page by its corner: the corner follows the pointer; lifting it toward the middle
  bends the sheet more. A quick flick carries it over.
- **Click** the right page to go forward, the left page to go back.
- **← / →** turn pages (also PageUp/PageDown; Space when the video isn't focused).
  Home = front cover, End = back cover.
- **↓ / ↑** step through every video in the magazine, next and previous. Each press turns to
  the video's page, brings it up close and plays it. A sideways video, like the centrefold, also
  turns the magazine so it stands upright. **Esc**, **← / →** or a click outside closes it, and
  **Space** pauses or resumes it.
- **Click a video's play button** to bring it up close the same way.
- **Shorts** play muted and loop in place while their page is open. The tour brings them up too.
- **YouTube videos**: put `<div data-youtube="VIDEO_ID"></div>` inside a `<figure class="video-block" data-no-flip>`.
  While the page is still, the real YouTube player sits over it (fitted to the curve); while it
  turns, the page shows the video's thumbnail. Clicking the player hands the keyboard straight
  back to the magazine, so use the player's own controls by mouse. The video must allow
  embedding, and YouTube may show its own branding or ads.
- The pill beside the page count shows which video is up (for example "Video 3 of 7").
- Hovering near a page's outer edge lifts its corner.
- The URL hash (`#4`) remembers which spread you're on.

The video keeps its native controls, and pressing on the video never turns the page.

## The McLaughlin Times edition

The pages are built from an edition JSON (from Grok's handoff in `handoff/`; brief in
`handoff/CLAUDE-BRIEF.md`) by `edition.js`, styled by `edition.css` with the edition's own
fonts and tokens (`handoff/design/`). If the edition can't be loaded, the placeholder pages in
`content.js` are shown.

- Default edition: `handoff/editions/2026-12-21.json`. Another: `?edition=<address>` (a hosted
  daily edition works if it allows requests from this page; its media paths are relative to the
  folder above `editions/`).
- 24 pages, Arena-style: cover · contents · The Wire · AI desk (plate, story, framing) · World ·
  Ohio (+ framing) · Markets (typographic opener + the numbers) · Intellectual Discovery · sideways
  centrefold video + Watch · From the Feed (cards / official embeds) · reading · sources ·
  colophon · back cover. Long stories flow across pages automatically; a page that would overflow
  shrinks its text slightly (to 76% at most).
- Editorial illustrations (cover, AI, World, Ohio, back cover) are AI-generated images in
  `media/generated/`, labelled "Illustration · AI-generated" on the page.
  The Lens archive plate · ASCII plates · **sideways centrefold video** · Watch (YouTube + local
  clip) · posts as magazine cards · the same posts as official embeds · framing analyses · reading
  list · sources + colophon · back cover.
- **Centrefold**: the video on page 9 fills the page sideways. When it plays (↓ or ▶), the magazine turns 90° so it's upright and large; Esc, ← / →, a click outside it,
  the video ending or a page turn turns it back.
- **Posts, two ways**: page 11 lays X / Instagram posts out in the magazine's style (they curve
  and light like the page); page 12 shows the platforms' official embeds over the page. Embeds
  load X's and Instagram's scripts (with their tracking) only while that page is open, and are
  removed when it turns away.
- **Making flat items look curved**: live items (video, YouTube, embeds) can't be bent, so each
  is fitted onto the curve's corners and gets a light-and-shade wash computed from the page's real
  surface (darker into the spine, glare where the page catches the lamp).
- **Night / Day** button (bottom bar): the edition's Night Watch theme (`?theme=night` too).
- Not built yet from the brief's feature list: archive contact sheet, filter chips, search,
  saved items, motion previews, detail view, colour filter, photo / ASCII toggle.

## How the sheet is modelled

- **Paper that bends without stretching.** Each sheet is a mesh folded along straight lines
  ("rulings"), as real paper is. Near the spine they run vertically; beyond it they fan
  out and slant toward the corner being turned, which gives the angled fold. The sheet is folded
  a little about each ruling in turn from the spine outward, so a bend anywhere moves the whole
  rest of the sheet with it.
- **Turn motion.** The spine edge lifts, a curl travels across the sheet with the held edge
  leading, and the outer part trails as the sheet lands. Covers are stiffer. Reversing mid-turn
  eases the curl round to the new direction.
- **Open spread.** Each lying page is one continuous curve: steepest where it leaves the spine,
  easing out gradually toward the outer edge, with no flat part and no seam. Top and bottom edges
  follow it through real perspective, and the gutter darkens as it curves away. As a sheet lifts
  off, its curve relaxes only as its spine edge actually rises, so it never sinks into the page
  beneath it.
- **Content on the surface.** Every page, at rest and while turning, is drawn entirely from its
  captured texture mapped onto the curved sheet, so text and images follow the surface everywhere.
  The one live element is the video: while its page is still, the real video (native controls plus
  a speed badge) sits over the page, warped so its four corners land on the video's spot on the
  curved page.
- **Light.** Shading and glare are computed per pixel from the sheet's surface normal, a lamp at
  the upper left and the viewer's position. A turning sheet casts a soft shadow, projected from
  its actual shape, onto the pages below.
- **Stacking.** All sheets share one 3D scene with a depth buffer, so a turning sheet is always
  correctly in front of or behind the others.

## Approximations and limitations

- The bending pattern comes from a hand-turn model, not a physics simulation of paper stiffness,
  air or gravity.
- Gutter darkening uses a simple ambient-occlusion term; the cast shadow is a soft projection
  (several offset copies), not ray-traced, and a sheet doesn't shadow itself.
- Pages are drawn from captured images (at up to 2× screen resolution), not live HTML, so text is
  slightly softer than native browser text, and page text can't be selected.
- The live video is fitted with a flat perspective warp onto its four corners. Over the
  video's width the page curve is gentle, so the warp lands within about a pixel of the curved
  surface, but it's not bent with the page. While the page moves, its frames are painted into
  the page image instead.
- Several pages in motion at once are kept in stacking order: a page can't overtake the one
  ahead of it, and each moving page's shape is held on the correct side of its neighbours. A page
  pushed this way follows its neighbour's shape a hair apart rather than bending on its own.
- When a fold slants, the far edge of the sheet rides slightly above the page beneath. This keeps
  the sheet from ever dipping through that page.
- Capturing HTML as a texture relies on SVG `<foreignObject>`. Chromium-based browsers support
  this; if a browser refuses it, or WebGL is unavailable, the magazine falls back to flat
  pages that switch instantly, and a console warning explains why.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | Page shell: stage, WebGL canvas, navigation bar |
| `styles.css` | Stage, controls and placeholder page styles (page content sizes in `cqh`, so it scales with the page) |
| `edition.js` / `edition.css` | Builds and styles the pages from the edition JSON |
| `handoff/` | Grok's handoff: edition, schema, fonts, tokens, media, ASCII, docs |
| `content.js` | `window.PAGES`: the placeholder pages, in reading order (even count; first and last are covers) |
| `app.js` | The engine: sheet model, turn motion, WebGL rendering and lighting, page capture, input, the A/B last-page transitions |
| `desk.js` / `desk.css` | The desk scene: magazine, disks, holder, Mac, camera |
| `desk-objects.js` | Floppy disk and acrylic holder meshes, the tape-label atlas |
| `screen.js` / `screen.css` | What the Mac's screen shows: players, posts, article cards |
| `media/cover/` | The Ridgeline cover module and artwork |
| (page 10) | A sample YouTube video (`<div data-youtube="VIDEO_ID">` inside a `figure.video-block`) |
| `media/sample-video.mp4` | 8-second labelled sample clip (generated locally with ffmpeg), on page 8 |

Mark any extra interactive region with `data-no-flip` to stop presses on it from turning pages.

## Tuning

At the top of `app.js`: `REST_ANGLE` / `REST_POWER` (how steeply, and how close to the spine, an open page curves), `CURL_MAX` / `CURL_HALF`
(how much and how widely the sheet bends), `FAN_SLANT` (angle of the fold), `LEAD` (how far the
held edge leads), `COVER_STIFF`, `STIFFNESS` (turn speed), `PERSPECTIVE`, `LIGHT` (lamp direction).

## One desk: the paper, the disks and the Mac

The paper and the Macintosh lie on the same desk in one WebGL2 scene (`desk.js`). While you read,
the desk is drawn beneath the page engine from the reader's own camera, straight down over the
magazine. The reader pans its book and the desk pans its camera to match, so the magazine never
moves. When the camera pulls back, the same magazine lies beside the Mac, the disk holder between
them. Layout, in model units (the Mac is 1.0 tall): the closed magazine spans x −2.46…−1.84 (spine on
the left, so it opens away from everything), the acrylic holder spans −1.20…−0.84, and the Mac body
−0.76…0.22. The reading camera never sees the holder or the Mac.

**The last page.** On the back cover, one more **→** (or the › button) starts the selected
transition. Both end with the same upright front cover and the same camera move to the Mac.

- **A · Turn the magazine over**: the whole closed issue turns on its spine as one block. Every leaf
  moves together on a heavier spring, a few ms apart, so the free edges fan and settle a hair behind
  the cover.
- **B · Flip back through the pages**: the leaves race back one after another, each with the engine's
  own curl, the stacks trading thickness, until the front cover settles.

**Comparing them (development only).** Open `http://127.0.0.1:8000/?dev`. The bar at the top picks
A or B (saved in the browser), **Last page** lays the book closed at its back cover, and **Replay ▶**
does that and then runs the transition. `?transition=a` or `?transition=b` forces one variant for
that load. Nothing is chosen permanently.

**The desk is home.** Once the 3D desk has built, the paper is put down and the camera shows the
whole desk: the books, the magazine, the disk holder, the Mac, its keyboard and mouse, and the lamp. Click any of them (or use
the header links Desk · Paper · Books · Disks · Mac) to go there. Esc always comes back to the whole desk; in
the reader, Esc or **Desk** closes the paper and returns to it. Leaving the Mac keeps the disk in
the drive and pauses it; choosing another disk puts the first back in its slot. `?paper` keeps the
paper open on load.

**The owner panel.** `http://127.0.0.1:8000/?compare` opens a panel on the desk. It holds the
disk modes **A–F** (D Editorial is the default), the camera editor (pick a view, orbit, tilt,
dolly, lens and pan with a live preview; **Save** keeps it for this viewport class, with earlier
saves under **Earlier**; **Export / Import** move them as JSON) and the independent selectors:
magazine transition A/B, library A (stack) / B (shelf), bookends (Mixed, Two Thinkers, Two
Sisyphus, Swap) and disk mode. `?disk=a…f`, `?library=a|b` and `?bookends=mixed|thinkers|sisyphus`
pick one for a load. The shared interfaces are in `docs/reader-desk-contract.md`.

**Arranging the desk (development only).** `http://127.0.0.1:8000/?arrange` goes straight to the
desk with an overhead view. Drag the magazine, the disk holder or the Mac (it carries its keyboard
and mouse) to move it; Shift-drag or Q / E turns it; the arrow keys nudge the selected one. A dashed
line marks where the magazine lies open, and the panel warns about overlaps or anything the reading
view would catch. **Try it out** runs the desk normally with the new layout. The arrangement is saved
in that browser (and used on every visit) until **Reset to default**; **Copy layout** gives the
numbers to fix in `desk.js`.

**Welcome.** The first visit in a session opens on the blackletter masthead and one **Enter**
(`welcome.js`) over the dimmed desk. `?welcome` shows it again; `?welcome=0` skips it.

**At the desk.** Every item in the edition's feed (films, YouTube videos and Shorts, X posts,
articles) gets its own 3.5" disk (`desk-objects.js`), and the front disk carries the whole preview
on its printed label (`disk-label.js`: format line, headline, still, credit, catalog number). There
is no separate paper slip. Disks further back show only their format and number. Missing data is
reported (`window.MAG_SCREEN_MISSING`), never made up.

- **← / →**, a swipe, the wheel, or **‹ ›** sift the disks, one disk per gesture. The counter and
  **Load Disk** sit at the bottom centre.
- **Enter / ↓ / Space** or **Load Disk** loads it: the disk lifts over the holder's lip and travels
  shutter first above the keyboard into the slot while the screen powers on. **Esc / ↑ / Eject**,
  or **Power** while loaded, ejects the same disk back to the front of the holder; **Esc** again
  returns to the whole desk.
- **The hardware works.** The keyboard's keys travel and do what the real key does here (click a
  cap, or watch it go down as you type); the mouse can be dragged and its cable follows; the
  Edison lamp turns on and off from its rotary switch or bulb; the Mac has separate **Power** and
  **Eject** buttons (Power alone wakes or sleeps an empty screen).

**The library.** Six books at their real trim sizes stand at the rear left: Into the Wild,
Fahrenheit 451, 1984, Elon Musk, The Iliad and My Inventions (`desk-library.js`). Layout A is a
stack you can rearrange: drag a book to move it, Shift-drag to carry the books above it, Q / E or
the wheel to turn it while held; spots that won't hold a book (off the desk, on a bookend, an
unstable overhang) send it back. **Undo**, **Reset** and the arrangement are kept in the browser.
Layout B is a walnut shelf. The bookends are bronze: Rodin's Thinker (after the Cleveland Museum
of Art cast, accession 1917.42) and a Sisyphus. Click a book (or ← / → then **Enter**) to inspect its
spine; **Read** opens the reader (`book-reader.js`: page turns, text size, chapters, bookmarks)
where a public-domain text is on file, and an edition card otherwise. See `docs/library-editions.md`
for what is and isn't included.
- **All · Watch · Read · Posts** (or **1–4**) filter the disks.
- On the screen (`screen.js`), videos use our own controls (play, ±10 s, seek, speed, volume,
  captions where the provider offers them, fullscreen, Expand). X posts use X's embed with a direct
  link and a reason when it fails. Articles show a card with the publisher's link, which opens in a
  new tab so your place is kept.

**The cover.** The Ridgeline cover (`media/cover/ridgeline.js`, `great-basin.png`) is the front
cover. One animation runs it, while the settled cover is in view, in the reader or on the desk.
Turning pages and the camera move show a still of the same canvas. It pauses when hidden, in a
hidden tab, or when you pause it, and honours reduced motion. Add `?cover=edition` to show the
edition's own cover instead.

**Tests.** `sh tests/run.sh` runs the headless unit suites (Node only): cameras, desk objects,
disk modes, library, motion, screen and welcome.

**Rendering cost.** Frames are drawn only when something changes: the reader's camera, a camera
move, a disk in motion, or a new cover frame while the cover is visible. Objects outside the view
are skipped. There are no reflections from the reading camera, and the canvas resolution steps
down if frames run long.

The Mac is `media/models/mac.bin` + `mac.json`, converted from `Mac.blend` with `tools/blend_export.py`
(`python3 -I tools/blend_export.py ~/Downloads/Mac.blend media/models`).
