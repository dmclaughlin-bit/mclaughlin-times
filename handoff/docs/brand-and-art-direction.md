# The McLaughlin Times — Brand & Art Direction

*Creative direction v1.1 · Dec 21, 2026 · grounded in `profile/taste-profile.json` (unified v1, built from Doug's Instagram export and YouTube history)*

Companion files: \`design/design-tokens.json\`, \`design/tokens.css\`, a rendered specimen in \`design/specimen.png\` (light) and \`design/specimen-night.png\` (Night Watch), and the media rules in \`docs/media-sourcing-architecture.md\`.

---

## 1. Editorial identity — who this paper embodies

The profile is evidence of attention, not a personality test. Everything below is tied to a recorded signal; where something is inferred, it says so.

| Strand | What the data shows | What it means for the paper |
|---|---|---|
| **Builder of frontier AI** | About 73 of 236 recent Instagram saves are AI-building posts; Dwarkesh, Karpathy, Lex Fridman, Anthropic/Claude, Bloomberg Originals AI factory tours; a16z followed Oct 2026. | Favour stories that explain *what was actually built or demonstrated*, with primary sources (papers, model cards, filings). Down-rank "comment X for the guide" promotion. Technical detail is welcome; hype is not. |
| **Philosophy, myth, primordial ideas** | Doug named "the great dane" as a notable voice: @the_great_dane469 (Dane MillerHass), whose Substack/Linktree tagline is "Transcendental Primordialism. Embrace the irrational, romanticize everything"; 9 likes, most recent Dec 20, 2026. "The other philosopher" is probably @h_miller76 (Harry Miller), a Barbarian Banter guest and his #2 most-liked account over 12 months (16 likes) — **probable, not confirmed by Doug**. YouTube: Predictive History (21 watches, game theory and Kabbalah series), Medieval Mindset (22), Homer, Orion Philosophy, Alex O'Connor. | Intellectual Discovery leads with ideas: primary texts, myth, ancient history, game theory, big-picture history. Treat these creators as *discovery leads*, never as sources of fact. Following does not imply agreement. |
| **Documentary explainers, geopolitics, economics** | fern (31), Johnny Harris (21), More Perfect Union (19), Good Work (19); Morning Brew (211 likes), finance explainers, OSU investing/trading clubs. | Explainer voice: maps, mechanisms, incentives, "why it happened". Markets covered with institutional rigor and timestamps. |
| **Sculptural visual craft & maritime** | Daniel Arsham (36 likes; eroded objects, plaster), Werner Bronkhorst (15 likes; small figures on textured grounds), Arena Magazine (followed), pastpreserved (historical images). Maritime: SailGP, US Sailing, US Sailing Team, Mentor Harbor YC (127 likes), Armstrong Foils, Landfall sail goods. Space/engineering imagery: SpaceX, NASA, Voyager/Roman telescope posts. | The Lens favours real photography of craft, sea, exploration and space hardware; one maritime/ocean plate per edition alongside space/engineering. Design language borrows plaster neutrality, textured warmth and technical editorial modernism. |
| **Kept separate** | Comedy/creator entertainment is high volume (Almost Friday TV 90 watches) and low editorial weight. | Never lets entertainment volume steer story selection. |

**Synthesis.** The paper is for a reader who builds with AI, reads myth and philosophy for how people and power behave, follows markets and geopolitics through documentary explanation, and looks at the world through craft, sculpture and the sea. The voice is calm, exact and curious: a broadsheet's authority with a maker's attention to how things are made. It should feel like a printed object — plaster, linen, ink — not a feed.

**What we do not claim.** The profile does not establish that Doug races competitively, and it does not confirm the identity of "the other philosopher". The design borrows maritime *cartographic* conventions (coordinates, plate numbers, chart rules) because of his maritime interests, not because of any claimed role.

## 2. The design idea

**Archival Maritime Broadsheet × Arena Modernism × Sculptural Mineral Restraint.**

- **Broadsheet** gives authority: masthead, dateline rules, columns, drop caps, numbered plates.
- **Arena modernism** gives the contemporary editorial edge: small uppercase Inter labels with wide tracking, numbered indices (01, 02, 03), generous negative space, strict alignment.
- **Sculptural mineral restraint** (Arsham's plaster and chalk, Bronkhorst's warm textured grounds) gives the surface: warm plaster paper, linen mats, iron-gall ink, almost no colour.
- **Maritime cartography** gives the instrument layer: monospace coordinates, timestamps, market levels, plate numbers — the precision of a chart legend.

It is deliberately not a New York Times clone: warmer paper, blackletter masthead kept from Edition 01, maritime slate as the structural colour, vermilion rationed to signals, and plates treated like mounted specimens.

## 3. Palette

| Token | Light | Night Watch | Role |
|---|---|---|---|
| Paper / plaster | \`#F5F2EB\` | \`#0F1215\` | Page ground |
| Linen | \`#EDE8DF\` | \`#161B20\` | Plate mats, inset panels, table stripes. Never a floating card. |
| Ink (iron-gall) | \`#121210\` | \`#EAE6DD\` (chalk) | Text, masthead, heavy rules |
| Graphite | \`#4A4B47\` | \`#A6A39B\` | Captions, credits, secondary text |
| Maritime slate | \`#1E3A4C\` | \`#8FB3C7\` | Structural/cartographic accent: kickers, indices, coordinates, links, chart lines |
| Signal vermilion | \`#A6261E\` | \`#E2685C\` | **Only** live wire indices, Tier 1 (primary-source) badges, critical market deltas |
| Hairline | \`#CFCBC2\` | \`#262C33\` | Rules, plate borders |

Contrast on the page ground (WCAG): ink 16.8:1, maritime 10.6:1, graphite 7.9:1, vermilion 6.4:1; Night Watch ink 15.1:1, maritime 8.5:1, graphite 7.5:1, vermilion 5.7:1. All pass AA for normal text.

Rules: vermilion is never decorative, never a heading colour, never a link colour. Maritime slate carries structure. Photography supplies the rest of the colour.

Night Watch activates with \`data-theme="night"\` on \`<html>\`, or follows the OS with \`data-theme="auto"\`. Photographs keep their true colour in both themes; only the mat and rules change.

Continuity: Edition 01 v2 printed on \`#FAF8F4\` with crimson \`#A61C1C\`. The new plaster \`#F5F2EB\` and vermilion \`#A6261E\` are close enough that archived PDFs will not look like a different publication; the PDF renderer can adopt the tokens at its next revision.

## 4. Typography

| Role | Face | Spec |
|---|---|---|
| Masthead (print, PDF, full web masthead) | **UnifrakturMaguntia** | \`clamp(3.25rem, 7vw, 6.5rem)\`, centred, weight 400. Used for the words "The McLaughlin Times" and nothing else. Blackletter is hard to read at small sizes, so never use it for headings, labels or body. |
| Masthead, compact (mobile header, app chrome, flipbook page header under ~480px wide) | **Instrument Serif** (Playfair Display as fallback) | High-contrast display serif, slightly tight tracking. Use when the blackletter would drop below ~40px or when a sticky header needs a quiet wordmark. |
| Headlines, decks, body, captions | **Newsreader** with \`font-optical-sizing: auto\` | Headline XL \`clamp(2.25rem, 4vw, 3.75rem)\`/1.02, weight 500, −0.015em. Deck italic 1.1875rem graphite. Body 1.0625rem/1.55, measure 62ch, hyphenation on, second and later paragraphs indented 1.25em. |
| Drop cap | Newsreader 500 | Three lines deep (\`font-size: 3.6em; line-height: 0.82\`), floated left, \`0.08em\` right padding. Only on the lead paragraph of a section's main story. |
| Kickers, section labels, navigation, buttons | **Inter** | 0.6875rem, weight 600, uppercase, \`letter-spacing: 0.14em\`, maritime slate. |
| Index markers | **IBM Plex Mono** | \`01\`, \`02\`, \`03\` — Arena-style numbering for sections, stories and plates. |
| Telemetry: coordinates, timestamps, market levels, plate credits | **IBM Plex Mono** | 0.75rem, \`font-variant-numeric: tabular-nums\`, slashed zero. Example dateline centre: \`39.96° N · 83.00° W · COLUMBUS\`. |

All five families are installed on the box, so the PDF renderer and headless screenshots match the web.

## 5. Grid, rules and cartographic details

- **12-column grid**, 1.5rem gutters, outer margin \`clamp(1rem, 4vw, 3.5rem)\`, max width 1440px, 4px baseline. Typical broadsheet splits: lead 8 + rail 4; three columns of 4; Lens plate full-bleed across 12 or 8.
- **Dateline rule**: 2px over 0.5px, 2px apart, both in strong ink (\`.mt-dateline-rule\`). Used once under the masthead and once above the footer. Section breaks use a single 0.5px hairline.
- **Numbered indices**: each section opens with an Inter kicker plus a mono index — \`INTELLECTUAL DISCOVERY · 01\`. Stories within a section can carry \`01.1\`.
- **Coordinate line**: the dateline carries the edition's place in mono, e.g. \`39.96° N · 83.00° W · COLUMBUS\`. A story set elsewhere may carry its own coordinates in the kicker line when the location matters.
- **Banned**: rounded cards, drop shadows, gradients, glassmorphism, pill buttons, coloured section backgrounds. Corners are 0, never more than 2px. Separation comes from rules, spacing and type, not boxes.
- **Tables** (markets, wire): mono tabular numerals, hairline row rules, no zebra fills except linen for a highlighted row; deltas in ink, critical moves in vermilion with a sign (\`−1.24%\`).

## 6. Editorial plates — photography and video

Every image and every video is a **plate**: a mounted specimen with a catalogue entry.

- Frame: 0 corners, 0.5px hairline border, optional 0.5rem linen mat. No shadow.
- Footer, under a hairline, three parts in mono: **plate number** (\`PLATE 01\`) · **caption** (Newsreader 0.8125rem) · **verification badge**.
- Badges: \`REAL PHOTOGRAPH\`, \`SATELLITE OBSERVATION\`, \`TELESCOPE OBSERVATION\` (maritime slate outline); \`CONCEPTUAL RENDERING\` / \`ILLUSTRATION\` (graphite, dashed outline, so a rendering can never pass as a photograph); for video, \`PRIMARY CLIP\` (footage from the originating organisation, e.g. ESA's own channel) or \`OFFICIAL EMBED\` (played through the platform's official embed).
- Credit line: agency / creator exactly as the source states it (e.g. \`NASA/Johns Hopkins APL/Ed Whitman\`), plus license short name when required.
- Crops use the image's \`focal_point\`. Never crop out a credit watermark that the license requires.
- X and Instagram embeds render *inside* the plate frame, beneath our own attribution header (creator, handle, date, plate number) and above our footer. The platform's own card stays intact; we do not restyle or clip its chrome, and we do not cover its branding. Portrait Reels are centred with a max width of about 400px.

## 7. Motion and tactile feel

- **Page turn**: one restrained turn, 620ms, \`cubic-bezier(0.22, 0.61, 0.36, 1)\`. A spine shadow (at most 10% ink, fading over 6% of the page width) gives depth; a faint paper sheen may move with the turn. No bounce, no overshoot, no parallax, no sound by default.
- **UI motion**: 160ms for hovers, toggles and focus changes. Nothing animates on load.
- **Reduced motion**: \`prefers-reduced-motion: reduce\` switches pages instantly with no transform.
- **Media lifecycle**: when a page turns away, every video on it pauses and stays muted until the reader presses play. Details are in the media architecture doc.

## 8. Editorial voice

- Lead with what happened and why it matters; then mechanism, uncertainty, and what follows.
- Precise numbers with timestamps and time zones; label unverified claims in print.
- Curious about ideas: a myth, a primary text or a historical puzzle can open Intellectual Discovery, but it is presented as an idea to examine, with its sources.
- No clickbait, no exclamation marks, no invented quotes.

## 9. Using the tokens

\`\`\`html
<link rel="stylesheet" href="design/tokens.css">
<body class="mt-paper">
  <div class="mt-grid">…</div>
</body>
\`\`\`

\`design/specimen.html\` shows the masthead, dateline, kicker with index, headline, drop cap and a plate; \`design/specimen.png\` and \`design/specimen-night.png\` are screenshots of it in both themes.


---

## 10. Image inspiration: @archvform (added Dec 21, 2026)

Doug asked to use https://www.instagram.com/archvform/ as a major image inspiration.

**What Doug's Instagram export shows**
- He followed @archvform on Nov 25, 2026.
- He liked 8 posts, all between Nov 25 and Dec 9, 2026. He saved none, and none are in a saved collection.
- The account is classified in `profile/curation/instagram-account-map.tsv` as "History, science & ideas explainers".

| Liked | Post | Caption subject | Cover image |
|---|---|---|---|
| Nov 25 | [instagram.com/p/Df2GK7-GxlR](https://www.instagram.com/p/Df2GK7-GxlR/) | Human evolution | Night photo of a launch tower with a silhouetted figure, arms raised; bold white uppercase title "THE BEAUTY OF HUMAN EVOLUTION" centred |
| Nov 25 | [instagram.com/p/Df4q41lkWvA](https://www.instagram.com/p/Df4q41lkWvA/) | Curiosity and exploration | Stacked pair: jet breaking the sound barrier over a hooded figure holding a lamp; title "THE PSYCHOLOGY OF EXPLORATION" on the seam |
| Nov 25 | [instagram.com/p/DfmG-4lG6jq](https://www.instagram.com/p/DfmG-4lG6jq/) | Power: Hobbes, Keltner, Acton | Not viewable: oEmbed says the post does not exist or cannot be embedded |
| Nov 25 | [instagram.com/p/Df4dP9qEXIl](https://www.instagram.com/p/Df4dP9qEXIl/) | Childhood wonder about space, Moon landings | Stacked pair of Saturn V / Apollo launch photos with spectators; title "THE FINAL FRONTIER" on the seam |
| Nov 25 | [instagram.com/p/Df6NK7gEat6](https://www.instagram.com/p/Df6NK7gEat6/) | Voyager 1 reaches one light-day | Stacked pair of Voyager spacecraft images; title "VOYAGER 1 IS OFFICIALLY ONE LIGHT DAY AWAY FROM EARTH" on the seam |
| Nov 25 | [instagram.com/p/DgLP0_wk8VD](https://www.instagram.com/p/DgLP0_wk8VD/) | Google drops "Don't be Evil" | Stacked pair: screenshot of the Wikipedia article above a photo of the motto in coloured letters |
| Nov 30 | [instagram.com/p/DgV7azNGTWJ](https://www.instagram.com/p/DgV7azNGTWJ/) | Self-criticism and growth | Stacked pair: cat in snow above a soldier in winter camouflage aiming a rifle |
| Dec 9 | [instagram.com/p/Dgt7b6OEdTM](https://www.instagram.com/p/Dgt7b6OEdTM/) | China's 1965 cavalry charge toward a nuclear test | Archival colour photo of a rider in a gas mask carrying a rifle on horseback |

Cover images were viewed through each post's public embed page. Reference copies and a contact sheet are in `design/inspo/` for internal reference only; they are archvform's posts and are not republished in the paper.

**Visual DNA observed (7 covers seen)**
- Portrait format, 4:5 (1080 × 1350) on most covers.
- Four covers are **stacked pairs**: two photographs meeting at a horizontal seam with no gap, and a **centred, bold, white, uppercase sans-serif title** of one or two lines sitting across the seam.
- One is a single full-bleed night photograph with the same centred title treatment; one is a plain archival photograph with no overlay; one pairs a document screenshot with a photograph.
- Imagery is archival or cinematic: space launches, Voyager, a soldier, a masked cavalry rider, silhouettes of people watching large machines. Tones are mostly muted or dark (slate blues, night scenes, faded colour), with one near-monochrome screenshot.
- Captions are short essay narratives: a historical episode, a scientific milestone, or an idea, told plainly and ending "want more? follow me (@archvform)".

This corrects an earlier assumption in our notes that archvform is about architectural geometry. The posts Doug liked are archival history, space and ideas essays built on photographs.

**How The McLaughlin Times uses it**
- **Archive plate** (`plate_style: "archive_pair"` or `"archive_single"`): a 4:5 full-bleed plate, optionally two images stacked with no seam gap, with a centred bold uppercase Inter title (`overlay_title`) across the middle. Use at most one per edition, as the opener of The Lens or Intellectual Discovery, when two images belong to one idea (for example a historical photograph paired with a present-day one, or a launch paired with its mission).
- Title legibility: white title; if contrast against the image under the title is below 4.5:1, add the flat band `mt-archive-plate__title--banded`. No gradients.
- The plate footer (plate number, caption, credit, badge) stays below the image, so credits are never lost under the overlay.
- Caption voice: archvform's plain narrative captions support our existing rule that captions explain what is shown and why it matters.
- Rights: the treatment is a layout idea. Images in our archive plates must still come from sources we may reuse (section 3 of `docs/media-sourcing-architecture.md`).

CSS: `.mt-archive-plate`, `.mt-archive-plate--pair`, `.mt-archive-plate__title`.

## 11. designeer.xyz: interface inspiration (added Dec 21, 2026)

**What it is (observed Dec 21, 2026).** Designeer describes itself as "a curated catalogue for designers and developers", curated by Dhruv Jaradi. Browsing needs no account; login is only for favourites, folders and tracking submissions.

Observed features:
- **Sections**: Finds, Inspiration, Resources, Tools, Portfolios, plus Folders.
- **Finds**: a masonry-style grid of visual work by independent designers, each tile credited "Find by <creator>", with a favourite control. Tiles have rounded corners.
- **Filters**: category chips (All, Interface, Motion, 3D, "+11 more", which expands to Typography, Branding, Logo, Illustration, Landing page, Mobile app, Dashboard, Icons, Prototype, Generative, Game UI and others), an "All colours" colour filter, and a "Recent" sort. Tools and Resources have their own category and price filters.
- **Motion previews**: the page references many MP4 previews; the Info page says that when motion is essential to understanding a work, a short preview recording shows it.
- **Search, Submit, Favourites, Folders.**
- **Find detail pages** show the creator, a short bio, category, a link to the original post, and related finds.
- **Look**: white ground with a faint graph-paper grid in the margins, mostly black and white UI, Funnel Sans / Funnel Display for text, Geist Mono and a pixel face (Geist Pixel) for small labels.
- **ASCII and texture finds**: find titles on the home feed include "ASCII effects", "full demo of shark ascii", "playing w/ ascii", "ascii motion", "ascii + pixel crush", "Dither, motion & pixels in…", "linen grain" and "dot-matrix dynamic island". These are community posts in the catalogue, not tools built into Designeer. I saw their titles, not the animations themselves.

**Feature specs for the McLaughlin Times UI** (translated, restyled to our tokens; no rounded tiles):

| # | Feature | Spec |
|---|---|---|
| F1 | Archive contact sheet | Past editions and Lens plates as a grid with 1px hairline gutters (`.mt-contact-sheet`), square corners, each tile captioned with edition number and date in mono. |
| F2 | Filter chips | Square uppercase Inter chips (`.mt-chip`, `aria-pressed`) for sections and themes: All, World, Markets, AI & Tech, Ideas & History, Ohio, The Lens, Video. Active chip is inverted ink. Optional "+ more" expander as on Designeer. |
| F3 | Search the archive | Mono underline input (`.mt-search`) searching headlines, captions and sources across archived edition JSON. |
| F4 | Save and folders | "Save" control (`.mt-save`, shows `[save]` / `[saved]`) on stories, plates and videos; saved items collect in folders such as "Read later" or "Philosophy". Stored locally unless Doug adds accounts. Feeds the learning step of the pipeline. |
| F5 | Motion preview on intent | Video plates show the poster; a muted preview may play on hover or focus on pointer devices only, never on touch, never with sound, and never under reduced motion. Click opens the official player. |
| F6 | Detail view | Opening a plate or story shows creator/credit, source tier, original link and related items from earlier editions, like Designeer's find detail page. |
| F7 | Colour filter for The Lens | Optional filter of Lens plates by dominant tone (maritime slate, mineral, night), echoing Designeer's colour filter; low priority. |
| F8 | ASCII / dither experiments | Designeer's ASCII, dither and pixel finds support Doug's wish for our own ASCII art; see section 12. We keep IBM Plex Mono rather than adopting Designeer's pixel face. |

## 12. Editorial ASCII art system (added Dec 21, 2026)

A quiet, engraved layer of text-drawn graphics that ties the broadsheet, maritime chart and archival-photograph strands together. It is an accent, never decoration for its own sake.

**Generator (rebuilt Dec 21, 2026).** `scripts/ascii_plate.py` (Pillow + NumPy). The first version mapped each cell's average brightness onto a luminance ramp, or dithered it, at 72–80 columns. On real photographs that produced grey static, and Doug rejected it. **Naive 72–80 column luminance ramps and raw Floyd–Steinberg dither are banned for published plates.** The `ramp` and `dither` modes remain in the script only for comparison.

The new engine uses the techniques behind today's best ASCII work:
- **6-circle shape matching** (after Alex Harri): each cell is sampled in six circles and matched to the IBM Plex Mono glyph whose shape vector is closest, so glyphs follow strokes and silhouettes rather than average brightness (`--mode shape`).
- **Edge-aware glyphs** (after Acerola's DoG + Sobel shader): cells on a strong edge take `/ \ | - _` from the Sobel edge direction (`--edge`). The Sobel pass is implemented; the DoG pre-pass is not.
- **2×4 Braille stipple** (`--mode braille`, U+2800–U+28FF): eight dots per cell, about twice the detail of glyphs. Rendered with Cascadia Code, because IBM Plex Mono has no Braille glyphs, so Braille plates ship as PNG or SVG.
- **Subject isolation and tone prep** (`--isolate dark|light`, `--iso-threshold`, `--floor`, `--contrast`, `--gamma`, `--braille-gamma`): the subject is cut out of its ground so the ground stays empty or carries only a sparse stipple.
- **Poster extras**: `--bg-chars`/`--bg-density` for a sparse background field and `--hidden-word` for a keyword hidden in it.
- `chafa` 1.14 is installed on the box as a cross-check; its output is tuned for terminals, so plates come from `ascii_plate.py`.
- Looks for PNG/SVG output: `light` (ink #121210 on #F5F2EB), `poster` (chalk #EAE6DD on Maritime Slate #1E3A4C), `night` (chalk, optional maritime #8FB3C7 two-tone, on #0F1215).
- `emblem compass|anchor`, `divider --width N` and `check <files>` are unchanged; `check --allow-braille` accepts Braille plates.

**Specimens** in `design/ascii/`. Source photographs are NASA images with clean, isolated subjects (`media/ascii-src/`), not busy scenes. Each plate has a composed high-DPI page render (`plate-0*.png`, 1600–2000 px wide), and the raw art as `.txt`, `.svg` and an art-only `-art.png`:

| Composed render | Art files | What |
|---|---|---|
| `plate-01-archival-light-saturn-braille.png` | `plate-saturn-light-braille.{txt,svg,-art.png}` | Archival Light: Saturn from Cassini (NASA/JPL/Space Science Institute, PIA05389), Braille at 190 columns, ink on plaster |
| `plate-01b-archival-light-saturn-shape.png` | `plate-saturn-light-shape.{txt,svg,-art.png}` | Archival Light: same Saturn, shape-matched IBM Plex Mono glyphs with Sobel edge glyphs, 170 columns |
| `plate-02-sid-poster-saturn-braille.png` | `plate-saturn-rings-poster-braille.{txt,svg,-art.png}` | Sid-style poster: Saturn with rings edge on (PIA02225), chalk Braille on Maritime Slate, sparse background stipple, hidden keyword SATURN, 110 columns |
| `plate-02b-sid-poster-saturn-shape.png` | — | Sid-style poster in shape-matched glyphs, 150 columns |
| `plate-03-night-watch-jupiter-braille.png` | `plate-jupiter-night-braille.{txt,svg,-art.png}` | Night Watch lab specimen: Jupiter north polar map (PIA07783), chalk + maritime two-tone Braille at 130 columns, leader-line callouts, mono telemetry block |

The hand-drawn `emblem-compass-rose`, `emblem-anchor` and `divider` stay as they were. The rejected Dragonfly and Webb plates are kept in `design/ascii/legacy/` for reference only. The composed plates were laid out with the scripts in `design/ascii/compose/`.

Lessons from testing: a luminance ramp cannot hold edges or fine detail, and a cluttered or low-contrast scene fills the rectangle with static. Plates therefore use shape matching or Braille, an isolated subject with a clear silhouette, and 110–190 columns, and every plate is rendered at 1440 px or wider and checked by eye against the Sid and Skirook references before use.

**Typography and CSS**
- Face: IBM Plex Mono only. Light theme weight 300 in `--mt-ascii-ink: #3A3B37` (10.1:1 on paper); Night Watch weight 400 in `#EAE6DD` (15.1:1 on `#0F1215`).
- `line-height: 1`, `letter-spacing: 0`, ligatures off, `white-space: pre`, `tab-size: 0`.
- No wrapping corruption: art sits in `<pre class="mt-ascii">` inside `.mt-ascii-fit`, which scales the font to the container width from `--mt-ascii-cols` (clamped 6–14px) and scrolls horizontally if needed. Never reflow lines.
- Characters: printable ASCII for shape-matched glyph plates (live `<pre>` text). Braille plates (U+2800–U+28FF) ship as PNG or SVG, because IBM Plex Mono has no Braille glyphs. No box-drawing glyphs.
- Density: feature plates 110–190 columns, never below about 100. On phones, show the high-DPI PNG/SVG plate rather than shrinking live text below 6px; emblems 16–33 columns.

**Accessibility**
- Decorative emblems and dividers: `aria-hidden="true"`.
- ASCII plates: `role="img"` with an `aria-label` (the `alt` field), plus the visible plate footer with caption, credit and badge of the source photograph. An ASCII plate derived from a photo keeps that photo's credit and licence.
- ASCII never carries information that is not also in text.

**Where it lives**
- **Colophon / footer**: compass rose or anchor beside the edition line.
- **Section dividers**: the dotted divider between sections on text-only pages, instead of a plain rule, at most once or twice per edition.
- **Telemetry**: keep mono tables and coordinates; ASCII bar charts are not used for data.
- **ASCII plates**: optional alternate view of one Lens photograph per edition, via a `Photo / ASCII` toggle (`.mt-plate__toggle`). In print, the ASCII version may replace the photo only when it reads clearly.
- **Loading / empty states** in the UI: a small static emblem; no animated ASCII under reduced motion.

Schema: images may carry `ascii` (`text`, `cols`, `rows`, `mode`, `ramp`, `alt`, `file`, `generator`), `plate_style`, `pair_image_id`, `overlay_title`; editions may carry `ascii_ornaments`. All optional.

Specimen page: `design/specimen-ascii.html` with screenshots `design/specimen-ascii.png` and `design/specimen-ascii-night.png`.


---

## 13. Cover System (The Arena Model) (added Dec 21, 2026)

Source: Doug's mood board screenshot of Arena Magazine covers, Issues 001–006 (saved as \`design/inspo/moodboard/1-arena-covers.png\`). Arena Magazine is one of the accounts Doug follows.

**What the six Arena covers show**
- **The masthead never moves.** A giant high-contrast serif "Arena" sits at the top of every cover and runs almost edge to edge. Its colour flips with the art: white on dark covers, black on light covers.
- **Issue line tucked under the masthead.** Small text sits just below it, for example "Issue 003: Machine World" with "Q1 2025", or small "003" and "AUTUMN 2025" at the left and right ends of the masthead band (Issue 002).
- **The art changes completely with each theme:**
  - 006 "Three Martini Lunch": a stark dark studio photograph of three martini glasses, with a small italic script line.
  - 005 "Mission Critical": a glowing wireframe map of US infrastructure (roads, power, data) with small technical insets.
  - 004 "War": a dense pop collage of archival and military imagery, chess pieces and a missile.
  - 003 "Machine World": intricate technical engraving and patent-style line art (armillary sphere, locomotives, cranes, machinery) on light paper, with a binary-digit strip across the top and an italic script subtitle.
  - 002 "America Punk": an Earthrise photograph over the lunar surface on black, with cut-out ransom-note lettering.
  - 001 "The New Needs Friends": a circular pop/risograph collage on cream.

**Our cover system**
1. **Fixed masthead.** "The McLaughlin Times" in UnifrakturMaguntia, set across the top of the cover from margin to margin (edge to edge within the page margins). Same size, same position, every edition. It prints in ink on light covers and chalk on dark covers.
2. **Tucked issue line.** Directly beneath the masthead, a mono line: \`001 · DEC 21 2026\` on the left and the edition theme on the right (for example \`EDITION 01 · THE FRONTIER\`). A 2px dateline rule sits under that line. Nothing else competes with the masthead.
3. **Cover art fills the rest of the cover**, chosen from three rotating modes:

| Mode | Arena reference | Our version | Use when |
|---|---|---|---|
| **A. Stark Dark Photograph** | 006 martinis, 002 Earthrise | One monumental photograph, full-bleed, dark or high-contrast ground; masthead in chalk. A short Newsreader italic theme line may sit low on the image. | The lead story has a strong real photograph (launch, sea, exploration, machine). |
| **B. Technical Engraving / ASCII / Wireframe Plate** | 003 Machine World, 005 Mission Critical | Engraving-style line art, an ASCII or dither plate, or a wireframe/contour map on paper or night ground; optional mono strip (binary, coordinates, plate numbers) along the top edge. | Ideas, technology, infrastructure, science or markets lead the edition. |
| **C. Archival Juxtaposition Plate** | 004 War, 001 collage; also @archvform pairs | Two or more credited archival images set together (stacked pair with a seam title, or a grid), ancient beside modern, human beside machine. | The edition's theme is a contrast or a long view of history. |

4. **Rules**
   - One cover line at most below the art: the lead headline in Newsreader, small.
   - At most one vermilion element on the cover, and only if it is a live-wire or Tier 1 signal.
   - Cover images must be local files with recorded credit and licence, shown in small mono type at the bottom edge.
   - Rotate modes across editions; do not repeat the same mode more than twice in a row.
   - Arena's masthead is a reference for structure only. We keep our blackletter masthead and never reproduce Arena's covers or lettering.

## 14. Photography & Visual Intelligence DNA (added Dec 21, 2026)

Sources: Doug's four mood board screenshots (\`design/inspo/moodboard/\`: Arena covers, Visual Intelligence panel, Photography panel, Industrial Frontier panel) and the eight Designeer finds (\`docs/designeer-8-study.md\`).

### 14.1 What the mood board shows
- **Visual Intelligence panel:** an underwater fish above a dark code/ASCII terminal block; a cobalt radial ASCII vortex labelled "data exploration"; a halftone/dithered head on cobalt ("New way of thinking"); an @Oriku175 pair of X-ray/transparent headphones beside scattered mono type; an @Oriku175 "The Anatomy of Adaptation" specimen grid of duotone animals in flat colour; an Ashmera duotone halftone classical statue in green and magenta; a botanical engraving on light paper with only the flowers in vermilion red, captioned "Small choices create the bigger picture"; a thermal/infrared shepherd and flock overlaid with a fine pixel-grid matrix.
- **Photography panel:** monumental scale and stark contrast. A kinetic silhouette on white; an Arctic soldier on skis; a mountaineer against a sheer peak; stealth jets over naval ships; a polar explorer in a vermilion parka on white ice; SR-71 pilots in gold pressure suits beside the black aircraft; a night rocket launch with a lone silhouetted viewer; a B-2 over a lone horseback rider captioned "THE HUMAN DESIRE TO BE REMEMBERED"; riders in dust on a black slope; classical marble statues overlooking the sea; an overhead view of a J-Class yacht ("J 5") on deep dark blue water.
- **Industrial Frontier panel:** Anduril Industries image grids (Arsenal-2, "Who Dares Strike at Liberty", "The Shipyard is the Weapon", a glowing cutaway/X-ray torpedo schematic, aerospace, naval and industrial manufacturing, welding, shipyards), placed beside Arena covers.

### 14.2 Photography selection rules (for the generation engine)
1. **Monumental scale.** Prefer images where the subject is large in frame or dwarfs a human figure. Avoid busy mid-distance scenes.
2. **Lone human against machine or landscape.** A single figure, rider, explorer or viewer set against a peak, ice, sea, launch or aircraft. This is the strongest recurring motif.
3. **Maritime, aerospace and industrial frontier.** Ships and yachts, naval and aerospace hardware, launches, shipyards, welding and manufacturing. At least one maritime or exploration plate per edition.
4. **Ancient meets modern.** Classical sculpture, engravings or mythic objects beside contemporary machines or data.
5. **Stark ground.** Light images on near-white (ice, sky, studio) or dark images on near-black; strong tonal separation.
6. **One colour punch.** A single saturated accent in the photograph (a vermilion parka, a launch flame) is welcome; otherwise muted or monochrome tones.
7. **Never generic stock.** No staged handshakes, smiling teams at laptops, abstract "technology" backgrounds or watermarked images. Every image is a real photograph or observation from a credited source, or is labelled as a rendering.
8. **ASCII suitability.** If a plate may become an ASCII plate, it must have a clear subject and strong tonal separation (see section 12).

### 14.3 Visual intelligence treatments
| Treatment | From | Specification |
|---|---|---|
| ASCII poster plate with hidden keyword | Build with Sid | Flat ground (linen, maritime or night), single-ink glyph figure, two-line light Newsreader caption in a corner; a keyword written into glyph rows, visible only on close inspection. |
| Lab-specimen plate | Skirook clip 4, "Anatomy of Adaptation" grid | Plate with 1–3 hairline leader lines to small mono labels, plus a mono telemetry block in a corner (plate no. · date · coordinates · source). Cited facts only. |
| Overlapping caption card | Roktim | Paper card overlapping the lower-left corner of a lead plate: caption, one bold takeaway line, mono footer "THE McLAUGHLIN TIMES · ED. 01". |
| Paper grain and registration marks | Roktim, Spoony | Local linen-grain tile at 3–5% opacity on pages and mats; small corner crop marks on plates. |
| X-ray / cutaway schematic plate | Roktim x-rays, Anduril cutaway torpedo, Oriku transparent headphones | Object shown as a line or cutaway drawing on dark or paper ground, with mono part labels. Label as a schematic; never present it as a photograph. |
| Duotone halftone / stipple | Ashmera statue, dithered head, Skirook coin ring | Two-ink halftone using ink plus maritime (or chalk plus maritime at night). |
| Selective-vermilion engraving | Botanical engraving | Engraving in ink line on paper where one element is vermilion. Exception to the vermilion rule applies **inside the image only**, at most one plate per edition; UI text stays under the existing rule. |
| Pixel-grid matrix overlay | Thermal shepherd | Fine mono grid or small glyph matrix over a plate, low opacity, as a data/scan texture. |
| Static dither dissolve band | Andreas | 1-bit Bayer dither strip where a colour panel meets paper; printed, not animated. |
| Dotted maritime route map | Andreas pixel map | Maritime hairline map with a dotted route and small markers for world stories. |
| Tactile paper and minimal controls | Ann | Believable spine and page-edge shadows from the flip engine; a minimal floating control bar and thumbnail contents strip as flat DOM above the canvas, square corners, paper and ink, no glass. |

### 14.4 Guardrails
- Keep the Times palette; do not import cobalt, pink, sky blue, gold or gradients from references.
- No rounded SaaS cards, glassmorphism or pill buttons. Corners stay 0–2px.
- Shadows are allowed only as physical paper cues: the spine shadow and a faint page-edge shadow. Caption cards use a 1px rule, not a drop shadow.
- Mood board and Designeer images are reference only; never republish them.
- Faces are rasterised: motion belongs in flat DOM layers and overlays, not inside page HTML.
