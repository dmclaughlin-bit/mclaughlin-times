# The McLaughlin Times — Designeer 8: Visual & Interaction Study

Prepared 21 Dec 2026 for Claude's flipbook build (`magazine-web-app`, plain HTML/CSS/JS, no build step).
Source material: the 8 designeer.xyz finds Doug picked, plus each find's original X post (read through the X API for the exact caption and the full-resolution media).
Every find was looked at directly: still images at full size, and videos as 6-frame contact sheets plus 1 fps or 6 fps timelines and full-resolution stills.
The Figma mood board is **not** included yet; it will be merged in separately.

Media and extracted frames: `/workspace/mclaughlin-times/design/inspo/designeer-8/` (frames in `frames/`, contact sheets named `*_sheet.png`, timelines `*_timeline.png`).

---

## 0. Inventory

| # | Find | Creator (X) | Caption (exact) | Media | Posted | X likes |
|---|---|---|---|---|---|---|
| 1 | [Build with Sid](https://designeer.xyz/finds/buildwithsid-2111785463396839782) | siddharth @buildwithsid | "playing w/ ascii" | 3 stills, 1080×1350 | 18 Oct 2026 | 1,653 |
| 2 | [Skirook](https://designeer.xyz/finds/skirook-2121958017327591908) | Raunak @Skirook | "ASCII effects I created this week. Which one you like the most?" | 4 videos, 8 s / 5 s / 8 s / 6 s | 15 Nov 2026 | 901 |
| 3 | [Spoony Vu](https://designeer.xyz/finds/spoonyvu-2108868124430987472) | spoony @spoonyvu | "AI models keeps raising the bar and we keep wanting to go above it." | 1 video, 4 s, 16:9 | 10 Oct 2026 | 15 |
| 4 | [Roktim](https://designeer.xyz/finds/roktim-2111141670549143748) | Roktimm @roktim___ | "linen grain / x-ray scans / old gods, new tools concept" | 1 animated GIF, 3.07 s loop, 900×1156 | 16 Oct 2026 | 268 |
| 5 | [Bogdan Qclay](https://designeer.xyz/finds/bogdan-qclay-2122244915946225682) | Bogdan @bogdan_qclay | "Our team having fun with Claude + Meshy + GPT Image 2.6 — Claude → Animations + Dev, Meshy → 3Ds, GPT Image 2.6 → Images + Textures" | 1 video, 33 s | 16 Nov 2026 | 1,794 |
| 6 | [Ann](https://designeer.xyz/finds/ann-nnng-2122283549000712249) | Ann Nguyen @ann_nnng | "some interactive christmas cards i made with claude fable 5.2 and I'm in love with them ☺️" (+ bubbbly.com/christmas-cards) | 1 video, 35 s | 16 Nov 2026 | 497 |
| 7 | [Andreas Kruszaki](https://designeer.xyz/finds/andreaskruszaki-2110707763743703458) | Andreas Kruszakin-Liboska @andreaskruszaki | "My new portfolio is live! Thanks to everyone who helped shape it <3" | 1 video, 28 s, 16:9 | 15 Oct 2026 | 272 |
| 8 | [Basit Designs](https://designeer.xyz/finds/basit-designs-2108867100395843811) | Basit A. Khan @basit_designs | "Design like this minimal should be normalised." | 1 video, 18 s | 10 Oct 2026 | 1,779 |

Tags on Designeer: #1 is a "Find" (still images); #2–#8 are "Motion". #7 also carries "Landing page".
Note: Designeer's CDN did not serve sid's third image or Skirook's clips 2–4 (it returned an HTML page instead), so those were taken from the original X post at full resolution.

Engine constraints this study respects (from Doug):
- `content.js` → `window.PAGES`, an even number of faces; `styles.css` with `:root` vars and `cqh` sizes; `app.js` rasterises each page's HTML onto a curved 3D page.
- Images and fonts must be local; only direct MP4/WebM can move on a face; embeds live in a flat lightbox.
- Anything inside page HTML is a still snapshot unless the engine re-rasterises. Motion, hover and toggles on a face therefore need either a re-render hook or a DOM layer positioned over the face. Toolbars, overlays and lightboxes above the canvas are normal DOM and can animate freely.

---

## 1. Per-find breakdown

### 1. Build with Sid — "playing w/ ascii" (3 still posters)

**What it is.** Three portrait posters where the picture is built entirely from tiny characters.

- **Image 1:** electric cobalt ground (~#1B3DFB) with a classical marble bust seen from behind, built from rows of small pale-yellow glyphs ("a"s, strokes). Bottom-left, large thin white grotesque type set on two lines: "A face is nine / characters deep".
- **Image 2:** warm near-black ground (~#2A2627) with a faint background field of repeated low-contrast characters (a texture of the same glyph). A long-stemmed flower (rose/poppy) is drawn in rust-red characters (~#C4563A), and some rows spell readable words: SEED, PETAL, RED, STEM, FIELD, OX. Large thin off-white type: "remember" at upper left, "in red" at lower right. Bottom-left is a row of six small outlined circles reading L E T T E R S.
- **Image 3:** muted periwinkle ground (~#5865B3) with an octopus built from pale-cream glyphs, its tentacles curling into a loose oval. Bottom-left thin white type on two lines: "Eight arms, / no corners".

**What makes it special.**
- The ASCII is the *subject*, not a filter laid over a photo. The glyphs are small, evenly spaced and the same weight, so tone comes from density and colour rather than from heavy block characters.
- The words hidden inside the image ("PETAL", "STEM", "RED") reward a closer look. That is an editorial joke in typographic form.
- Flat, saturated colour fields (cobalt, near-black, periwinkle) with one ink colour per poster.
- Thin, large, sentence-case grotesque captions sit in generous empty space at the corners, like a gallery label.
- A tiny "LETTERS" mark made of circled letters acts like a maker's stamp.

**Borrow for the Times.**
- **Semantic ASCII plates:** let the generator write a keyword into the glyph rows of an ASCII plate (for example DRAGONFLY, TITAN, WEBB), in a slightly different weight or tone so it reads only on close inspection. Add a `hidden_word` option to `ascii_plate.py`.
- **Poster-plate mode:** one flat ground plus a single-ink glyph figure plus a thin two-line caption. Use it for section openers and the back cover, with grounds from our palette: maritime slate #1E3A4C, night #0F1215, or linen #EDE8DF. Do **not** use Sid's cobalt; keep our colours.
- **Corner caption convention:** a large, light Newsreader caption in a corner, set on two lines, instead of a centred title.
- **Stamp:** a small row of boxed or circled mono letters (e.g. "M · T" or "ED · 01") as a colophon mark next to the compass ornament.

### 2. Skirook — "ASCII effects I created this week" (4 clips)

**What it is.** Four looping motion pieces, all built from characters or dots.

- **Clip 1, "BUTTERFLY" (8 s, 540×616):** pure black ground. A butterfly built from blue-violet and grey glyphs (digits and symbols, halftone-like) flaps slowly, with scanline-like horizontal striping across the wings. A trail of small white glyphs streams diagonally from lower left to upper right, like a flight path or a spark trail. Tiny mono label "BUTTERFLY" sits top-left.
- **Clip 2, galaxy (5 s, vertical 1920×3840):** a painterly spiral galaxy in deep blue, teal and warm cream, with a small lone figure standing on a bright ring at the bottom. The whole image is drawn as fine horizontal rows of tiny glyphs or characters, so it reads as a *textured* illustration rather than obvious ASCII. The motion is subtle shimmer.
- **Clip 3, coin/moon ring (8 s, 1080×1456):** black ground. About twelve discs arranged in a ring, like the phases of the moon or spinning coins seen at different angles (face-on discs, edge-on ellipses). They are rendered as blue-white dithered or stippled dots with a faint scanline texture, and the ring rotates slowly so the phases travel around it.
- **Clip 4, jellyfish specimen (6 s, 1080×1350):** black ground. A jellyfish rendered in fine ASCII or dithered glyphs in cyan, steel blue and magenta, with long tentacles trailing down. It is annotated like a lab specimen: leader lines run to small mono labels reading "PULSE 0.50 Hz", "BELL Ø 37.6 cm", "#22 0.35/1.00", "0.89.0°". Bottom-left has a mono data block: "0:02.50", "DEPTH 415 m", "MEDUSA / VANILLA GLYPH FIELD".

**What makes it special.**
- ASCII is treated as a *living material*: it shimmers, flaps, rotates and trails.
- Black grounds make the glyphs glow, which suits our Night Watch theme exactly.
- **Clip 4 is the strongest match for the Times:** a creature rendered in glyphs with scientific callouts, measurements and a depth/time readout. That is archival natural-history plate meets telemetry.
- The mono annotation typography is tiny, precise and uppercase or numeric, placed at the edges.

**Borrow for the Times.**
- **Specimen annotation plate:** ASCII or photo plate with 1–3 hairline leader lines to mono labels (measurement, coordinates, date, source). For example, Dragonfly: "TITAN · −179 °C", "8 ROTORS", "LAUNCH 2028". Use only facts from the edition's `source_citations`.
- **Night Watch glyph plates:** show ASCII plates on the night ground with chalk or maritime-tinted glyphs; optional two-tone (maritime + chalk) for depth.
- **Data footer block:** a small mono block in a plate corner (plate no., time, coordinates, source tier), like "0:02.50 / DEPTH 415 m".
- **Motion, only where allowed:** a slow glyph shimmer or a character "resolve" on open is possible in the flat lightbox or overlay. On a rasterised face, show the static resolved state.

### 3. Spoony Vu — logo ident (1 clip, 4 s)

**What it is.** A fast brand ident for "OWNIT". It opens on black. A blue curved blade or ribbon form sweeps in. Then a cobalt field (~#2B48C3) carries a large black motion-blurred wordmark sliding across, framed by thin hairline boxes and small registration marks. Next come white smeared light streaks on black. The wordmark then resolves inside a thin rectangle with a four-point sparkle, alternating between black ground with a white mark and cobalt ground with a black mark. It ends on black with the crisp white lockup: a four-point star plus "OWNIT" in a wide geometric sans, with a tiny caption underneath.

**What makes it special.** Motion blur and smear as a transition device, hairline framing boxes and registration marks, and a two-colour inversion (blue/black/white). It is kinetic and brief.

**Borrow for the Times (lightly).**
- This is the least aligned pick: slick brand-ident motion. Take only the **registration marks and hairline framing box** as a static device around plates or the masthead.
- If an opening sequence is ever wanted, a short masthead "resolve" in the flat overlay is fine, but never on a page face, and never with blur that hurts legibility.

### 4. Roktim — "linen grain / x-ray scans / old gods, new tools concept" (3 s GIF loop of ~18 posters)

**What it is.** A rapid montage of poster-style slides for a fictional product, "Tessel", on a pale grey linen-grain paper ground. Each slide is a museum-specimen composition:
- A classical object rendered as an x-ray or scan: Michelangelo/Bernini-style hands (the Creation of Adam) in sepia with circular target overlays; Atlas holding a globe whose surface is drawn as topographic contour lines; Pandora's jar with the lid lifting; Icarus's wing at x-ray; a heart pierced by an arrow; a vase with coloured contents labelled HOPE, CURIOSITY, CHAOS, PLAGUE, ADMIN MODE; the Trojan horse x-rayed to show soldiers inside, labelled "SCRIPT 1/2/3"; Sisyphus pushing a boulder toward a pink dot; a zebra x-ray; a lamp; a peacock feather; keys; an x-ray of a hinged case.
- **Pink accent** (~#F2A0C8) used sparingly: dots, labels, small tags, the logo mark.
- **Telemetry UI:** crosshair lines with small square nodes, concentric target rings, callout labels ("AVIATION 10%", "ALTITUDE 40%"), registration corners.
- **Typography:** small mono or pixel-ish type at the corners ("Give cerberus in. one working app out."), the "Tessel" wordmark with a pink mark top-right, and a **white caption card** overlapping the bottom-left corner of the poster with a 2–3 line explanation, a bolded one-line takeaway ("Permissions, built in.", "Memory, built in.", "Code review, built in.") and a tiny footer "TESSEL · OLD GODS, NEW TOOLS".
- One slide is a terminal block: black box with mono green/white text "I didn't. It hides 3 scripts that ask for your users' emails."

**What makes it special.** It fuses classical sculpture and myth with technical imaging (x-ray, contour, target rings) and a grainy paper surface. The result is archival, tactile and witty. The overlapping caption card gives each plate a clear editorial voice.

**Borrow for the Times (very strong match).**
- **Paper grain:** a subtle linen/paper grain on page grounds and plate mats (CSS noise via a small local PNG tile at 3–5% opacity, or an SVG `feTurbulence` filter baked to PNG). Keep it faint so it survives rasterisation.
- **Contour and scan treatment:** an optional contour-line or topographic overlay on maps and plates (maritime hairlines), plus crosshair/registration marks at plate corners.
- **Overlapping caption card:** a paper-coloured card that overlaps the lower-left corner of a hero plate, holding the caption, a short bold takeaway and a mono footer ("THE McLAUGHLIN TIMES · ED. 01"). This suits the cover lead and The Lens.
- **Single accent discipline:** Roktim uses one accent (pink) the way we use vermilion: only for signals, labels and live indices.

### 5. Bogdan Qclay — fintech landing page "aureon" (33 s scroll-through)

**What it is.** A screen recording of a scrolling landing page for "aureon", framed inside a painted Renaissance/Baroque scene: draped figures, hands, architectural arches around the edges, like a fresco visible around the browser window.
- Hero: white page, two painted hands reaching toward floating gold coins, centred serif headline "Money moves. / The future begins here.", a dark pill button, and a thin row of small partner logos.
- Scroll: coins arc across the page; a large serif headline slides in, partly cropped by the viewport edge.
- A dark dashboard mockup with "$5,526" under the serif heading "A new perspective on how finance works together".
- Split panels with landscape photography and dark UI cards, captions "Multiple currencies. One seamless experience." / "Stay ahead of every market movement".
- A painterly figure holding a card, with two product tiles: "Global Payments" (gold coin) and "Digital Accounts" (gold key), each a 3D gold object on white.
- Tiles "Financial Ledger" (a gold quill) and "Financial Connectivity" (a gold knot), with a large centred serif line "Powering seamless payments, secure transactions, and global money movement through one unified…".
- Ends on a "4M+" stat.

**What makes it special.** Classical painting used as a frame around a modern, minimal white interface; gold 3D objects as sculptural icons; elegant high-contrast serif headlines; lots of white space; oversized type cropped at edges.

**Borrow for the Times.**
- **Classical-meets-modern framing** supports our archival direction. Use engraved or painted archival imagery only as plates or section openers, never as decoration behind text.
- **Cropped oversized serif display type** at a page edge as a section-opener device (Newsreader, large, one word).
- **Object plates:** a single object centred on linen with a serif label, used for The Lens or reading-list features. Keep gold out; use our maritime/ink.
- The smooth scroll choreography is not transferable to a flipbook; the page turn is our motion.

### 6. Ann — interactive Christmas cards (35 s)

**What it is.** A web app showing greeting cards as physical folded cards on a clean white ground, with a soft paper texture and gentle drop shadows. A floating pill toolbar at the bottom holds card thumbnails, an icon to switch view, and a pause button.
- Cards shown: a window with wreath, curtains and gifts; a snowy pink house with snowman and tree; a picnic under a tree at sunset.
- Interaction: the cursor clicks a spot on the card front (a ring shows the click), the card **opens like a real folded card**. The left inside panel holds an illustration (wreath, golden star) and the right panel holds a short handwritten-style message ("Snow outside, warm inside, thinking of you.", "Merry Christmas from our little house to yours."). The card then closes, and the user picks another thumbnail.
- Some cards have sparkle or glow moments on the illustration.

**What makes it special.** It is tactile and paper-like. The card behaves like a real object: it opens, has an inside, and casts a soft shadow. The controls are minimal and float out of the way.

**Borrow for the Times (closest to our medium).**
- **The flipbook already is a folded paper object.** Match Ann's tactility: soft, believable shadows at the spine and page edges, a slight paper tone shift on the inside faces, and no glossy UI.
- **Floating pill control bar:** a minimal bottom-centre toolbar (contents, archive, theme, prev/next) as a flat DOM overlay. Restyle as a paper/ink bar with hairline border, not a glassy white pill.
- **Thumbnail strip:** small page thumbnails in that bar or in a contents overlay for jumping to a face.
- **"Open to reveal"** as an interaction for inserts: a folded plate or letter that opens in the flat overlay (for example, a source letter or the editor's note).

### 7. Andreas Kruszakin-Liboska — portfolio site (28 s)

**What it is.** A portfolio walkthrough in a bright sky-blue and white pixel-art style.
- Hero: a blue sky with blocky, pixelated white clouds, and a large italic high-contrast serif headline "Designer who / ships with vision", with a small paragraph beneath. A small pill nav sits top-left and dark buttons top-right.
- It scrolls to project thumbnails, then a **pixelated world map** fills the screen, with a dotted route line from one flag to another (… → Netherlands) and a small white figure walking along it.
- A solid sky-blue panel "Built to move" has its lower edge **dissolving into pixels**, a dithered blocky boundary between blue and white.
- "Taste notes" section: a serif heading, a small pill button, and a small tilted card.
- An "about" section with the name in large italic serif, a small metadata table (Role, Based in, Working, Play), and a large pixel-art blue animal silhouette.
- A "Beyond work" collage of photos around a bold sans heading.

**What makes it special.** Pixel and dither transitions, a map with a route, italic serif display type against pixel imagery, and playful but controlled colour (one blue).

**Borrow for the Times.**
- **Dithered edges:** a 1-bit or Bayer dither transition at the edge of a colour panel or image, which ties directly to our ASCII/dither system. Use it as a static printed texture (a dithered band), not as animation on the face.
- **Route map:** a maritime-style map with a dotted route and small markers for world stories (Global intelligence page). Use our maritime hairlines on paper.
- **Italic serif display** for pull quotes or the editor's note (Newsreader italic).
- **Metadata table** beside a name: small mono key/value rows, useful for the colophon and source detail view.

### 8. Basit Designs — "Design like this minimal should be normalised." (18 s)

**What it is.** Three tall, rounded white cards side by side on a warm light-grey ground, like three phone or poster panels. Each card is very spacious.
- Left card: small heading "Understand the Bigger Picture" at the top, a large empty middle, body copy near the bottom ("Participate in leading AI research alongside our people and partners."), a dark oxblood rounded button "Read more", and a soft blurred gradient image (blue, pink, orange) filling the bottom.
- Middle card: a small pill label "GOD1 Frontier meets reality" at the top, three circular cropped images in a row that slowly rotate or swap (abstract spheres, red, stone), then body text and a small lavender pill "Trusted by leading Organization".
- Right card: pill label "GOD3 Impact", a large photo of a green tree canopy, "Powered by MONOTIME" with a small dark "Explore" button, a right-aligned column of stats (1.3B, 12M, 1.5), and a small footer line.
- Across the clip the circular images and gradients animate gently while the layout stays still.

**What makes it special.** Extreme restraint: large empty areas, small type, rounded cards, content pushed to top and bottom edges, circular image crops, and one dark button colour. The motion is quiet and ambient.

**Borrow for the Times (with adaptation).**
- Take the **spacing discipline**: content anchored to the top and bottom edges with open space between, and small type.
- Take **circular crops** sparingly, for portraits or small index thumbnails.
- Do **not** take the rounded SaaS cards, soft gradients or pill buttons. Our pages are flat broadsheet columns with hairline rules, not floating cards. Translate "cards" into ruled columns.

---

## 2. Cross-cutting themes: what Doug's eye is gravitating toward

1. **Text and glyphs as image (3 of 8: Sid, Skirook, Andreas).** ASCII, dither, stipple and pixel rendering recur. Two picks are literally ASCII. This confirms the ASCII plate system as a core identity, not a novelty.
2. **Specimen / archival presentation (Roktim, Skirook clip 4, Bogdan).** Objects shown as museum or lab specimens with callouts, measurements, x-ray or contour treatment, and caption cards. This matches Archival Maritime Broadsheet directly.
3. **Paper as a physical object (Ann, Roktim, Bogdan's painted frame).** Folded cards, linen grain, soft shadows, framed artefacts. The flipbook's tactility should follow this.
4. **Restrained palettes with one accent.** Each piece uses 2–3 colours: Sid one ground plus one ink; Roktim grey plus pink; Andreas blue plus white; Basit grey plus oxblood. This supports our ink/paper/maritime plus vermilion-only-for-signal rule.
5. **Small precise metadata typography.** Mono labels, tiny corner captions, data blocks, metadata tables (Skirook 4, Roktim, Andreas, Basit). This matches our IBM Plex Mono telemetry layer.
6. **Editorial serif display.** Italic or high-contrast serif headlines (Andreas, Bogdan) sit comfortably with Newsreader and the blackletter masthead.
7. **Quiet, purposeful motion.** Loops shimmer or rotate slowly; transitions reveal (card opening, pixel dissolve). Nothing is decorative chaos except Spoony's ident.
8. **Minimal chrome.** Floating small toolbars and pill controls (Ann, Andreas, Basit) keep controls out of the content.

Least aligned: Spoony (brand ident) and Basit's rounded SaaS cards. Take only small devices from them.

---

## 3. Concrete specs for Claude

These layer onto the existing handoff (`handoff/CLAUDE-BRIEF.md`, `design/tokens.css`, `design/flipbook-theme-bridge.css`) and Doug's `styles.css` / `app.js` / `content.js`. Nothing here changes the edition schema yet; optional fields are marked.

### 3.1 Engine rule for motion
| Where | Can animate? | Use |
|---|---|---|
| Inside page HTML (rasterised face) | No, it is a snapshot | Static end states only: resolved ASCII, printed dither bands, grain, caption cards |
| DOM layer positioned over a face | Yes | Local MP4 playback, photo/ASCII toggle, hover states |
| Flat overlays above the canvas (toolbar, lightbox, contents, detail view) | Yes | Card-open reveals, glyph resolve, thumbnail strip, transitions |

Always honour `prefers-reduced-motion`: show the final state with no transform.

### 3.2 Layout structures
- **Specimen plate (Skirook 4 + Roktim):** `figure.mt-specimen` = plate (photo or ASCII) + corner registration marks + 1–3 leader lines (`<svg>` hairlines, maritime, 1px) ending in mono labels + mono data block bottom-left (plate no. · date · coordinates · source). Labels carry only cited facts.
- **Poster plate (Sid):** `section.mt-poster-plate` = flat ground (linen, maritime or night) + centred single-ink ASCII figure + two-line light Newsreader caption in a corner (`clamp`, about 3.2cqh). Use for section openers and the back cover.
- **Overlapping caption card (Roktim):** `figcaption.mt-caption-card` = paper background, 1px rule, overlaps the plate's lower-left by about 8% of plate width; caption in Newsreader, one bold takeaway line, mono footer "THE McLAUGHLIN TIMES · ED. 01".
- **Edge-cropped display word (Bogdan):** section opener with one large Newsreader word (about 9–11cqh) bleeding off the outer page edge, with a hairline rule beneath.
- **Ruled columns, not cards (Basit, adapted):** keep content anchored top and bottom with open middle space; separate with hairline rules; no rounded floating cards or gradients.

### 3.3 Texture and print devices
- **Paper grain (Roktim):** local tile `handoff/media/texture/linen-grain.png` (generate once, 256×256), `background-repeat: repeat`, opacity 0.03–0.05 on `.page`, 0.06 on plate mats. Must be a local file so it rasterises.
- **Registration marks:** 6–8 px corner crosses or crop marks in graphite at plate corners, drawn with CSS pseudo-elements or inline SVG.
- **Dither band (Andreas):** a static 1-bit Bayer-dithered strip (PNG or inline SVG pattern) as a transition between a colour panel and paper, for section openers or the back cover.
- **Contour overlay:** optional thin maritime contour lines behind map plates.

### 3.4 ASCII system extensions
- **Semantic hidden word (Sid):** `ascii_plate.py --hidden-word DRAGONFLY` writes the word along glyph rows inside the figure, rendered one tone darker or in maritime. Store as optional `ascii.hidden_word`.
- **Two-tone night glyphs (Skirook):** on `data-theme="night"`, allow a second glyph colour (maritime night #8FB3C7) for mid-tones; keep chalk for highlights.
- **Glyph density over heavy ramps:** prefer small, even glyphs where tone comes from density (Sid). Keep the existing editorial and dither ramps; add a "fine" option only if the raster stays legible at page size.
- **Stamp ornament (Sid):** ASCII or mono boxed letters "M T" / "ED 01" for the colophon.

### 3.5 Typography hierarchy (additions)
- Corner captions: Newsreader Light/Regular, sentence case, two lines, large relative to body (Sid).
- Pull quotes and editor's note: Newsreader Italic (Andreas).
- Metadata: IBM Plex Mono, uppercase, tracked, 1.1–1.3cqh, graphite (Skirook 4, Andreas table, Roktim corners).
- Masthead unchanged (UnifrakturMaguntia).

### 3.6 Micro-interactions (flat DOM only)
- **Floating control bar (Ann):** bottom-centre, paper background, 1px ink/rule border, no blur or glass; items: Contents · Archive · Theme (Light/Night Watch) · ‹ ›. Hide during page turn.
- **Thumbnail strip / contents (Ann):** small page thumbnails with plate numbers; click jumps to that face through `app.js`.
- **Open-to-reveal insert (Ann):** an editor's note or source letter that opens like a folded card inside the detail overlay (CSS 3D `rotateY` on the cover panel, about 600 ms, matching the page-turn easing).
- **Glyph resolve (Skirook):** when an ASCII plate opens in the detail overlay, characters scramble and settle over about 500 ms; static on faces.
- **Photo/ASCII toggle:** keep as specified in the brief; re-render the face if the engine snapshots.

### 3.7 Page mapping (Edition 01, 12 faces)
| Face | Add from this study |
|---|---|
| 1 Cover | Overlapping caption card on the lead plate; paper grain; registration marks |
| 2 Global intelligence | Route map with dotted route and markers (Andreas) |
| 6 Intellectual discovery / section openers | Poster plate or edge-cropped display word |
| 7 The Lens | Specimen annotations on one plate; archive pair unchanged |
| 8 ASCII page | Semantic hidden word; specimen labels; night two-tone |
| 9 Video page | Mono data block on posters |
| 12 Back cover / colophon | Stamp ornament, metadata table, dither band |
| Overlay | Floating control bar, thumbnail contents, open-to-reveal insert |

### 3.8 Do not
- Do not import Sid's cobalt, Roktim's pink, Andreas's sky blue, Bogdan's gold or Basit's gradients; keep the Times palette.
- Do not add rounded SaaS cards, glassmorphism or blurred idents.
- Do not put animation inside rasterised page HTML and expect it to move.
- Do not hotlink any Designeer or X media; these finds are reference only.

---

## 4. Frame index (for review)
- Sid: `frames/sid1.png`, `sid2.png`, `sid3.png`
- Skirook: `frames/skirook1_sheet.png` … `skirook4_sheet.png`, `skirook1_hr.png`, `skirook2_hr.png`, `skirook3_hr.png`
- Spoony: `frames/spoony_sheet.png`, `spoony_timeline.png`
- Roktim: `frames/roktim_sheet.png`, `roktim_timeline.png`, `roktim_hr.png`, `roktim_hr2.png`
- Bogdan: `frames/bogdan_sheet.png`, `bogdan_timeline.png`
- Ann: `frames/ann_sheet.png`, `ann_timeline.png`
- Andreas: `frames/andreas_sheet.png`, `andreas_timeline.png`, `andreas_hr.png`, `andreas_hr2.png`
- Basit: `frames/basit_sheet.png`, `basit_timeline.png`, `basit_hr.png`
