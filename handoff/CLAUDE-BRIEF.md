# Claude brief — wiring The McLaughlin Times into the flipbook

For Claude, working in `/Users/mclaughlin_216/Documents/Skydive/magazine-web-app`.
This folder is additive: nothing outside `handoff/` was changed. Keep it that way unless Doug asks otherwise.

## 1. What the app does (as described by Doug)

- Plain HTML, CSS and JavaScript, no build step, served at `http://127.0.0.1:8000/`.
- `content.js` sets `window.PAGES`: ordered `{ html, cover? }`, one per page face, even count; first is the front cover, last is the back cover.
- `styles.css` has `:root` variables (`--paper`, `--ink`, `--sans`, `--accent`) and layout classes in `cqh`.
- `app.js` rasterises each page's HTML onto the curved 3D page. Therefore:
  1. Images and fonts must be local files (or CORS-enabled). Remote Google Fonts and hotlinked images will not appear on the page face.
  2. Only direct `.mp4`/`.webm` can play on a page face. YouTube, X and Instagram iframes cannot live on the 3D face.
  3. ASCII plates work as plain text in a monospace font.

## 2. Inventory

```
handoff/
  CLAUDE-BRIEF.md                  this file
  fonts/                           11 local .woff2 files (SIL OFL 1.1)
    UnifrakturMaguntia-Regular.woff2
    InstrumentSerif-Regular.woff2, InstrumentSerif-Italic.woff2
    Newsreader-Variable.woff2, Newsreader-Italic-Variable.woff2      (wght 200-800, opsz 6-72)
    Inter-Variable.woff2, Inter-Italic-Variable.woff2                (wght 100-900)
    IBMPlexMono-Light/Regular/Medium/SemiBold.woff2                  (Light = ASCII plates)
  design/
    fonts.css                      @font-face rules, url("../fonts/...")
    tokens.css                     --mt-* tokens, light + Night Watch, plate/ASCII/archive/catalogue classes
    flipbook-theme-bridge.css      maps --mt-* onto --paper/--ink/--sans/--accent, cqh helpers
    design-tokens.json             same tokens as data
    specimen.png, specimen-night.png, specimen-ascii.png, specimen-ascii-night.png
    ascii/                         compass rose, anchor, divider; modern plates as .txt/.svg/*-art.png plus composed
                                   plate-01..03 high-DPI PNGs; compose/ layout scripts
  media/
    images/dragonfly-dragns-install.jpg     NASA/JHU APL, real photograph
    images/lake-magadi-landsat.jpg          NASA Earth Observatory / USGS Landsat
    images/webb-hebe-gnz11.jpg              Webb, 3200x1550 web copy of the original
    images/x-nasa-2132163081526493577-poster.png   local poster for the X embed example
    video/nasa-europa-clipper-mission-animation.mp4 + -poster.jpg   48 s, 1280x720, 4.7 MB (animation)
    video/nasa-perseverance-autonav-drives.mp4 + -poster.jpg        40 s, 1280x720, 5.6 MB
  schema/edition.schema.json
  scripts/validate_edition.py, scripts/ascii_plate.py
  editions/2026-12-21.json         Edition 01, enriched for the flipbook
  docs/brand-and-art-direction.md, designeer-8-study.md, media-sourcing-architecture.md, methodology.md
```

Validate any edition with:

```
cd handoff && python3 scripts/validate_edition.py editions/2026-12-21.json
```

## 3. Fonts and theme

In `index.html`, before `styles.css`:

```html
<link rel="stylesheet" href="handoff/design/fonts.css">
<link rel="stylesheet" href="handoff/design/tokens.css">
<link rel="stylesheet" href="handoff/design/flipbook-theme-bridge.css">
```

- The bridge sets `--paper`, `--ink`, `--sans`, `--accent` from `--mt-*`, adds `--serif`, `--mono`, `--signal`, `--muted`, `--rule`, `--linen`.
- Night Watch: set `data-theme="night"` on `<html>`. Tokens and bridge both switch.
- `cqh`: the bridge gives starting sizes (body 1.75cqh, headline XL 5.2cqh). Tune them to the existing page layout.
- Before rasterising a page, make sure fonts are loaded: `await document.fonts.ready`. Otherwise the first render can fall back to system fonts.
- Roles: UnifrakturMaguntia masthead only; Instrument Serif compact masthead; Newsreader headlines/body; Inter kickers and labels; IBM Plex Mono telemetry and ASCII.

## 4. Edition JSON loader

Load `handoff/editions/2026-12-21.json` with `fetch` (same origin), then build `window.PAGES`.

Paths in the JSON (`file`, `direct_media_url`, `poster_file`, `ascii.file`) are **relative to `handoff/`**. Prefix them with `handoff/` when writing `src`.

Suggested page order (12 faces, even):

| Face | Content | Source fields |
|---|---|---|
| 1 | Front cover: masthead, dateline, lead plate | `metadata`, lead image |
| 2 | Global intelligence + wire | `global_intelligence`, `wire` |
| 3 | Business, science & tech + Ohio desk | `business_science_tech`, `ohio_desk` |
| 4–5 | Financial markets briefing | `financial_markets` |
| 6 | Intellectual discovery | `intellectual_discovery` |
| 7 | The Lens: plates, archive-plate pair | `human_achievement_and_nature.images` |
| 8 | ASCII plate page: modern Saturn/Jupiter plates (Braille PNG/SVG, shape-matched text), ornaments | `images[].ascii`, `ascii_ornaments` |
| 9 | Video page: local MP4 plates + X/Instagram poster plates | `human_achievement_and_nature.videos` |
| 10 | Framing analyses | `bias_analyses` |
| 11 | Reading list, long-form diet, book tracker | `reading_list`, `long_form_diet`, `book_tracker` |
| 12 | Back cover / colophon with compass rose | `metadata`, `ascii_ornaments` |

Rules:
- Keep the count even; if content overflows, add two faces, not one.
- Escape text from JSON before inserting into HTML (`&`, `<`, `>`, quotes). Inline markup in the JSON: `*text*` is italic, `[label](url)` is a link.
- Every story's facts point to `source_citations` by id; render source footnotes from there.

## 5. Video on the 3D page engine

Each video has `embed_strategy`.

### `direct_mp4` — plays on the page face
- Use `direct_media_url` (local file) and `poster_file`.
- Markup: `<video src="handoff/..." poster="handoff/..." muted playsinline loop controls preload="metadata">`.
- Muted autoplay is allowed by browsers; never autoplay with sound.
- Because the page face is a rasterised image, a `<video>` inside the page HTML will not show motion there. Place the real `<video>` element in a DOM layer positioned over the page face (same rectangle as its placeholder in the page), or play it in the lightbox described below. Check how `app.js` exposes page geometry before choosing; if it cannot position an overlay, use the lightbox.
- On page turn: pause every video and reset to the poster.

### `youtube_embed`, `x_embed`, `instagram_embed` — poster plate on the face, player in a flat lightbox
- On the 3D face render an **Editorial Video Plate poster**: local poster image (`poster_file` if present, otherwise a linen placeholder with the creator name), a play glyph, platform and handle, plate number, and attribution footer with badge `OFFICIAL EMBED` or `PRIMARY CLIP`.
- On click/tap, open a **flat DOM lightbox above the 3D canvas** (not inside the page HTML) and mount the official embed:
  - YouTube: `<iframe src="https://www.youtube-nocookie.com/embed/<embed_id>?enablejsapi=1">`.
  - X: fetch `https://publish.x.com/oembed?url=<post_url>&omit_script=1&dnt=1`, insert the returned `html` blockquote, then load `https://platform.twitter.com/widgets.js` once and call `twttr.widgets.load(container)`. If the fetch fails (offline), show the poster and a "Watch on X" link to `fallback_url`.
  - Instagram: insert `<blockquote class="instagram-media" data-instgrm-permalink="<post_url>"></blockquote>` and load `https://www.instagram.com/embed.js`, then call `instgrm.Embeds.process()`. Or iframe `https://www.instagram.com/<p|reel>/<embed_id>/embed/`. Do not mount inside a Shadow DOM.
- On close or page turn: remove the iframe/blockquote from the lightbox so playback stops.
- Always show a "Watch on …" link to `fallback_url`.

Honest constraints:
- X: the X API can return direct MP4 `variants` for public X videos. If Doug wants an X video to play directly on the page face, download the MP4 into `handoff/media/video/` and set `direct_media_url`. Only do this where the rights allow it; otherwise keep the official embed in the lightbox.
- Instagram: media file URLs on Instagram's CDN are signed and expire (about a day), so do not cache or hotlink them. The official embed in the flat lightbox is the durable path.
- The X and Instagram entries in this edition (`vid-example-x-nasa`, `vid-example-instagram-reel`) are **test examples** for the lightbox, not editorial picks.
- The Edition 01 YouTube videos are official ESA/NASA JPL channel videos marked "link or embed only"; play them through the YouTube embed, do not download them.
- The two local MP4s are excerpts from NASA's Image and Video Library (NASA/JPL-Caltech). The Clipper clip is an animation, so label it as a rendering.

## 6. ASCII plates and archive plates

ASCII:
```html
<figure class="mt-plate">
  <div class="mt-ascii-fit" style="--mt-ascii-cols: 170">
    <pre class="mt-ascii" role="img" aria-label="Shape-matched ASCII plate of Saturn and its rings, Cassini, March 2004">…images[].ascii.text…</pre>
  </div>
  <figcaption class="mt-plate__footer">…plate number · caption · credit · badge…</figcaption>
</figure>
```
- Use the local IBM Plex Mono Light; `line-height: 1`; `white-space: pre`; never wrap.
- Photo / ASCII toggle (`.mt-plate__toggle`): swaps the `<img>` and the `<pre>`. Because the face is rasterised, re-render the page after toggling if the engine snapshots HTML.
- Ornaments: `ascii_ornaments[]` for colophon and dividers; mark decorative ones `aria-hidden="true"`.
- **Modern ASCII plates only (updated Dec 21, 2026).** The old 72–80 column luminance-ramp and dither plates (Dragonfly, Webb) were rejected by Doug and are removed. Use the plates in `design/ascii/`:
  - Shape-matched glyph plates (`plate-saturn-light-shape.txt`): printable ASCII, live in `<pre class="mt-ascii">` in IBM Plex Mono Light; set `--mt-ascii-cols` to the plate's column count (164–170).
  - Braille plates (`*-braille.txt`, U+2800–U+28FF): **do not put these in a `<pre>` with IBM Plex Mono**, which has no Braille glyphs. Use the matching `.svg` or `-art.png` as an `<img>`, or the composed `plate-0N-*.png` for a full designed plate.
  - Composed plates: `plate-01-archival-light-saturn-braille.png` (ink on plaster), `plate-01b-archival-light-saturn-shape.png`, `plate-02-sid-poster-saturn-braille.png` (chalk on Maritime Slate, hidden keyword), `plate-02b-sid-poster-saturn-shape.png`, `plate-03-night-watch-jupiter-braille.png` (Night Watch with callouts and telemetry). All are 1600–2000 px wide.
  - Generator: `scripts/ascii_plate.py` (6-circle shape matching, Sobel edge glyphs, 2×4 Braille, subject isolation). See `docs/brand-and-art-direction.md` section 12.

Archive plate (after @archvform):
- `plate_style: "archive_pair"` with `pair_image_id` and `overlay_title`: 4:5 plate, two images stacked without a gap, centred bold uppercase Inter title on the seam. `"archive_single"` is one image with the same title.
- Classes: `.mt-archive-plate`, `.mt-archive-plate--pair`, `.mt-archive-plate__title`; add `.mt-archive-plate__title--banded` if the title lacks contrast.
- Edition 01 example: `img-dragonfly` paired with `img-magadi`.

## 7. Designeer-inspired features (vanilla JS)

| # | Feature | Implementation sketch |
|---|---|---|
| F1 | Archive contact sheet | Grid of edition covers/plates with 1px gutters (`.mt-contact-sheet`); click opens that edition. |
| F2 | Filter chips | `.mt-chip` buttons with `aria-pressed`; filter archive tiles or jump to a section face. |
| F3 | Archive search | `.mt-search` input; search headlines, captions and sources across loaded edition JSON. |
| F4 | Save and folders | `.mt-save` toggle; store saved item ids and folder names in `localStorage`. |
| F5 | Motion preview on intent | Muted preview only on hover/focus with a pointer; off on touch and under reduced motion. |
| F6 | Detail view | Flat overlay with credit, source tier, original link, related items. |
| F7 | Colour filter for The Lens | Optional, low priority. |
| F8 | ASCII / dither | Photo / ASCII toggle above. |

These live outside the page faces (toolbars, overlays), so they are normal DOM and are not constrained by rasterisation.

## 8. Checklist

- [ ] Fonts load locally; `document.fonts.ready` awaited before first raster.
- [ ] All image/video `src` values start with `handoff/` and load from `127.0.0.1:8000`.
- [ ] `window.PAGES` has an even count; covers first and last.
- [ ] Local MP4s play muted; everything pauses on page turn.
- [ ] X/Instagram/YouTube open in the flat lightbox and unmount on close.
- [ ] ASCII lines do not wrap at any page size.
- [ ] Night Watch works with `data-theme="night"`.
- [ ] `python3 handoff/scripts/validate_edition.py handoff/editions/2026-12-21.json` prints OK.

## 9. Front cover: the Arena model (added Dec 21, 2026)

Full reasoning is in `docs/brand-and-art-direction.md` sections 13–14 and `docs/designeer-8-study.md`. This section is the build spec.

**Fixed structure (same on every edition)**
- `.mt-cover__masthead`: "The McLaughlin Times", UnifrakturMaguntia, top of the cover, spanning margin to margin. Identical size and position every edition. Chalk (`--mt-paper`) on dark art, ink on light art.
- `.mt-cover__issue`: mono line tucked directly beneath: `001 · DEC 21 2026` left, edition theme right (for example `THE FRONTIER`). Then a 2px dateline rule.
- `.mt-cover__art`: fills the remaining cover height.
- `.mt-cover__credit`: small mono credit/licence line on the bottom edge.

**Three rotating art modes** (`cover_mode`, chosen by the edition generator)

| Mode | Class | Content |
|---|---|---|
| A. Stark dark photograph | `.mt-cover--photo` | One monumental full-bleed photograph, dark or high-contrast ground, masthead in chalk; optional short Newsreader italic theme line low on the image. |
| B. Technical engraving / ASCII / wireframe plate | `.mt-cover--technical` | Engraving-style line art, ASCII/dither plate (`<pre class="mt-ascii">`) or wireframe/contour map on paper or night ground; optional mono strip (binary, coordinates, plate numbers) along the top of the art. |
| C. Archival juxtaposition plate | `.mt-cover--archive` | Two or more credited images set together (stacked pair with a seam title, or a grid): ancient beside modern, human beside machine. |

- The cover is a normal page face, so everything on it is static and local. No animation on the cover.
- At most one vermilion element, only for a live-wire or Tier 1 signal.
- Suggested optional JSON: `metadata.cover_mode` (`photo` | `technical` | `archive`) and `metadata.issue_number`. If absent, infer the mode from the lead image and use the edition index for the issue number.

## 10. Designeer 8 + mood board component specs (added Dec 21, 2026)

All page-face components are static HTML/CSS and must survive rasterisation: local images and fonts only, no hover states, no CSS animation required to look right.

| Component | Class (suggested) | Spec |
|---|---|---|
| Overlapping caption card | `.mt-caption-card` | Paper (`--mt-paper`) card overlapping the lower-left corner of a lead plate by about 8–12% of plate width; 1px hairline border; caption in Newsreader, one bold takeaway line, mono footer `THE McLAUGHLIN TIMES · ED. 01`. Lead plate only, at most one per spread. |
| Specimen plate | `.mt-specimen` | Plate with 1–3 hairline leader lines (CSS borders or inline SVG) ending in small mono labels; corner mono telemetry block: `PLATE 04 · DEC 21 2026 · 39.96° N · 83.00° W · SOURCE`. Labels only from cited facts in the edition JSON. |
| Linen grain | `.mt-page--grain` | Local tiling grain (inline SVG `feTurbulence` data URI or small local PNG) at 3–5% opacity over page ground and plate mats. Keep it faint enough that text contrast is unchanged. |
| Registration marks | `.mt-regmark` | Small hairline crop/plus marks in the page corners, graphite, about 1cqh; decorative, `aria-hidden`. |
| Static dither bands | `.mt-dither-band` | 1-bit Bayer dither strip (local PNG or CSS) at the seam where a colour panel meets paper. Printed, not animated. |
| ASCII poster plate | `.mt-ascii-poster` | Flat ground, single-ink glyph figure, two-line light Newsreader caption in a corner; optional hidden keyword in glyph rows. Glyph plates use printable ASCII; Braille plates ship as SVG/PNG. |
| X-ray / cutaway schematic plate | `.mt-schematic` | Line or cutaway drawing with mono part labels; badge "SCHEMATIC". |
| Duotone halftone / selective-vermilion engraving | `.mt-halftone`, `.mt-engraving` | Prepared as local image files by the pipeline; the UI only frames them as plates with footer and badge. |
| Dotted maritime route map | `.mt-route-map` | Inline SVG: maritime hairline coastlines, dotted route, small markers, mono labels. |

**Flat DOM above the canvas (normal DOM, may animate)**

| Component | Class (suggested) | Spec |
|---|---|---|
| Floating control bar | `.mt-controlbar` | Minimal bar centred at the bottom of the viewport: previous, contents, next, theme, save. Square corners, paper ground, 1px ink/hairline border, mono/Inter labels. No glass, no pills, no blur. |
| Thumbnail contents strip | `.mt-contents-strip` | Opens from the control bar: horizontal strip of page thumbnails (use page posters or numbers), current page marked with an ink underline; click jumps to that spread. Keyboard accessible, Escape closes. |
| Open-to-reveal overlay insert | `.mt-insert` | Detail overlay that opens like a folded insert: the panel unfolds (scaleY/rotateX from a centre fold, about 400–500ms) to reveal credit, source tier, original link, related items, or an embedded video. Under reduced motion it appears without animation. |

Tactile paper: spine and page-edge shadows come from the flip engine; add only a faint edge shadow. Caption cards and bars use 1px rules, not drop shadows.

## 11. Do not (strict guardrails)

- Do not change files outside `handoff/` unless Doug asks.
- Do not change the fixed masthead position, size or wording between editions.
- Do not use remote fonts, hotlinked images, or iframes on 3D page faces.
- Do not put hover, toggle or animation effects inside page HTML and expect them to show on the curved page; put them in flat DOM layers or overlays.
- Do not add rounded cards, pill buttons, glassmorphism, blur, gradients or extra accent colours (no cobalt, pink, sky blue, gold) from the references.
- Do not use vermilion decoratively in UI text; it stays for wire indices, Tier 1 badges and critical deltas. The only exception is a selective-vermilion engraving image, at most one per edition.
- Do not use drop shadows on cards; shadows only as physical paper cues (spine, page edge).
- Do not republish images from Arena, the mood board, @archvform or Designeer; they are references.
- Do not present schematics, ASCII or renderings as photographs; badge them.
- Do not autoplay video with sound; pause or unmount media when its page turns away.
- Do not let ASCII lines wrap.
- Do not use naive 72–80 column luminance-ramp or raw dither ASCII, and do not regenerate plates with `--mode ramp` or `--mode dither`. Use the modern shape-matched or Braille plates.
- Do not render Braille plates as live text in IBM Plex Mono; use their SVG or PNG.

## 12. Checklist additions

- [ ] Cover masthead identical across editions; issue line reads `001 · DEC 21 2026`.
- [ ] Cover uses one of the three modes and shows a credit line.
- [ ] Grain stays at 3–5% and text contrast is unchanged.
- [ ] Control bar, contents strip and overlay insert work by keyboard and respect reduced motion.
- [ ] No rounded corners above 2px, gradients or glass effects.
