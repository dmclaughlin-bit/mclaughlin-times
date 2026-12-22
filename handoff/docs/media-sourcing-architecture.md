# The McLaughlin Times — Media Sourcing & Embedding Architecture

*Images and video for Version A (PDF) and Version B (flipbook) · v1 · Dec 21, 2026*

Every technical claim marked **checked** was tested from the box on Dec 21, 2026. Claims marked **docs** come from the platform's own documentation. Anything not verified is labelled as such.

---

## 1. Principles

1. **Official display paths only.** X, Instagram and YouTube content is shown through each platform's official embed. We do not scrape, download or re-host their media, and we do not work around access controls or embeds an account has disabled.
2. **Direct files only where the publisher offers them for reuse**: NASA, ESA, NOAA, USGS and openly licensed Commons files, downloaded into \`media/\` with credit and license recorded.
3. **A post is a lead, not evidence.** An X or Instagram video can illustrate or point to a story; the story's facts still need Tier 1–3 sources (\`docs/methodology.md\`).
4. **Every asset is honest about what it is**: real photograph, observation, rendering, or clip, shown with its badge and credit.
5. **Every plate has a fallback**: poster plus link to the original, so a blocked or deleted embed never leaves a hole.

## 2. The media contract (schema)

Videos live in \`human_achievement_and_nature.videos[]\`. The existing fields (\`id\`, \`title\`, \`url\`, \`creator\`, \`duration\`, \`context\`, plus optional \`platform\`, \`duration_seconds\`, \`published\`, \`embed_allowed\`, \`poster_image_id\`, \`license_note\`) are unchanged, so Edition 01 still validates. New **optional** fields:

| Field | Values / type | Meaning |
|---|---|---|
| \`source_platform\` | \`x\` · \`instagram\` · \`youtube\` · \`nasa_esa_direct\` | Normalised platform. \`platform\` stays a free string for legacy values such as \`"YouTube"\`. |
| \`embed_strategy\` | \`direct_mp4\` · \`youtube_embed\` · \`x_embed\` · \`instagram_embed\` · \`link_only\` | Which renderer the Editorial Video Plate uses. |
| \`post_url\` | URL | Canonical post URL on the platform (\`https://x.com/<handle>/status/<id>\`, \`https://www.instagram.com/reel/<shortcode>/\`, \`https://www.youtube.com/watch?v=<id>\`). \`url\` remains required and may be the same. |
| \`embed_id\` | string | YouTube video ID, X post ID, or Instagram shortcode. |
| \`poster_url\` | URL | Poster frame. For X this can be the API \`preview_image_url\`; for YouTube the oEmbed thumbnail; otherwise a locally stored frame we are allowed to use. |
| \`direct_media_url\` | URL | Only for \`direct_mp4\`: a file the publisher offers for reuse. Never an X or Instagram CDN URL. |
| \`creator\` | string (already required) | Channel, account or agency name. |
| \`creator_handle\` | string | \`@handle\` on X or Instagram. |
| \`attribution\` | string | Credit line as printed under the plate. |
| \`license\` | string | License or usage terms. |
| \`fallback_url\` | URL | Where "Watch on X / Instagram / YouTube" goes if the embed fails. Defaults to \`post_url\`. |
| \`aspect_ratio\` | string | e.g. \`16:9\`, \`9:16\`. Portrait Reels get the portrait plate layout. |
| \`verification_badge\` | \`PRIMARY CLIP\` · \`OFFICIAL EMBED\` · \`ARCHIVAL CLIP\` | Badge printed in the plate footer. |
| \`media_nature\` | same enum as images | \`real_photograph\` is not used for video; use \`rendering\`/\`illustration\` for animated explainers, otherwise omit. |
| \`discovered_via\` | string | e.g. \`x_connector:search_posts_all\`, \`taste_profile:instagram_saves\`, \`esa_youtube\`. |
| \`checked_at\` | string | When the embed/post was last confirmed live. |

Images gain optional \`plate_number\`, \`agency\`, \`verification_badge\` (\`REAL PHOTOGRAPH\`, \`SATELLITE OBSERVATION\`, \`TELESCOPE OBSERVATION\`, \`CONCEPTUAL RENDERING\`, \`ILLUSTRATION\`), \`license_url\` and \`retrieved_at\`. \`media_nature\` and \`verified_real\` already distinguish real photographs from conceptual renderings; a rendering must have \`verified_real: false\`.

## 3. Photography

| Source | Endpoint / access | License & credit | Notes |
|---|---|---|---|
| **NASA Image and Video Library** | \`https://images-api.nasa.gov/search?q=<terms>&media_type=image\` then \`https://images-api.nasa.gov/asset/<nasa_id>\` for file sizes (\`~orig\`, \`~large\`, \`~medium\`). No key. **Checked**: both returned 200 JSON. | NASA content is "generally not subject to copyright in the United States" (NASA Images and Media Usage Guidelines, **checked**); credit the centre/photographer as given (e.g. \`NASA/JPL-Caltech\`). NASA insignia and logotype are protected — do not use them as decoration. | Third-party material inside NASA collections may carry other rights; read each item's credit line. |
| **ESA Multimedia** | \`https://www.esa.int/ESA_Multimedia/Images\` (browse; no public JSON API verified). | ESA terms (**checked**): editorial, educational and informational use allowed; some items are CC BY-SA 3.0 IGO; some are owned by third parties "as indicated in the copyright notice". No commercial use. Credit the notice exactly, e.g. \`ESA/Webb, NASA & CSA\`. | Record the item's copyright notice per image. Share-alike applies to adaptations of CC BY-SA items. |
| **NOAA Digital Photo Collection** | \`https://www.noaa.gov/noaa-collections/photo-library\` (the old \`photolib.noaa.gov\` redirects to NOAA). | NOAA works produced by federal employees are generally public domain; credit \`NOAA\` or the named photographer. | **Not checked**: NOAA served a CAPTCHA / 403 to automated requests. Browse manually or use NOAA's Flickr collections, and record the license shown on the item. |
| **USGS Earth as Art / Landsat** | \`https://eros.usgs.gov/earth-as-art\`. Landsat scenes are also available through USGS EarthExplorer. | Landsat imagery is public domain; credit \`USGS/NASA Landsat\`. | Edition 01's Lake Magadi plate came from Landsat. Good for maritime, lake and coastal plates. |
| **Wikimedia Commons** | \`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=<terms>&gsrnamespace=6&prop=imageinfo&iiprop=url\|extmetadata&format=json\`. **Checked**: 200 JSON. | Use only files whose \`extmetadata.LicenseShortName\` is CC0, public domain, CC BY or CC BY-SA. Credit author + license, and link the file page. | Maritime and historical plates (ships, harbours, Lake Erie) are well covered, including historical public-domain art. |

**Selection rules.** Prefer the originating agency. Minimum 2000px on the long edge for a full-width plate, 1200px for a column plate. Download into \`media/\`; the validator checks that each image \`file\` exists. Set \`media_nature\` from the source description: a photograph is \`real_photograph\`; Landsat/satellite is \`satellite_observation\`; Webb/Hubble is \`telescope_observation\`; artist concepts are \`rendering\` with \`verified_real: false\`. AI-generated images are not used as editorial imagery.

## 4. Video from X

### 4.1 Discovery (X connector, read-only)

The X connector exposes \`searchPostsAll\`, \`getPostsById(s)\`, \`getUsersPosts\`, \`getUsersByUsername(s)\` and \`searchNews\`. **Checked**: \`searchPostsAll\` with \`query: "from:NASA has:videos -is:retweet"\` returned video posts with media metadata.

Request shape that returns everything the plate needs:

\`\`\`
searchPostsAll({
  query: "from:NASA has:videos -is:retweet -is:reply",
  expansions: ["attachments.media_keys", "author_id"],
  "media.fields": ["type", "duration_ms", "preview_image_url", "variants", "width", "height", "media_key"],
  "post.fields": ["created_at", "public_metrics", "attachments", "possibly_sensitive"],
  "user.fields": ["username", "name", "verified", "verified_type"]
})
\`\`\`

What comes back (**checked** on NASA posts from Dec 11 and 13, 2026): post \`id\`, \`url\` (\`https://x.com/NASA/status/<id>\`), \`created_at\`, \`public_metrics\` (likes, reposts, replies, quotes, bookmarks, impressions), \`attachments.media_keys\`; media \`type: "video"\`, \`duration_ms\`, \`preview_image_url\` (poster), \`width\`/\`height\`, and \`variants\` listing MP4 renditions with \`bit_rate\` plus an HLS \`application/x-mpegURL\` playlist; author \`username\`, \`verified\`, \`verified_type\` (e.g. \`government\`).

Useful query operators: \`has:videos\`, \`from:<handle>\`, \`-is:retweet\`, \`-is:reply\`, \`lang:en\`. Note that \`has:media\` also matches photos.

### 4.2 Candidate selection

1. **Source list first.** Search within a curated handle list: agencies and institutions (NASA, ESA, NOAA, USGS, observatories, universities), companies publishing their own work, named researchers and engineers, and maritime organisations (e.g. race organisers). Open keyword searches are only for finding leads.
2. **Filter**: \`type == "video"\`; not \`possibly_sensitive\`; duration usually 15s–4min; posted within the edition window.
3. **Substance over engagement.** Rank by primary-source value (is the poster the originator of the footage or claim?), clarity, and relevance to the edition. Use engagement only as a weak tiebreak, normalised by impressions (e.g. bookmarks + quotes per impression), so viral clips do not win by volume.
4. **Verify**: open the post, confirm the footage is what the caption says, find a Tier 1–3 source for any factual claim, and record \`checked_at\`.
5. **Dedupe**: skip anything already used in an earlier edition.

### 4.3 Rendering tiers

**Tier A — official embed (default).**
- X oEmbed: \`GET https://publish.x.com/oembed?url=<post url>&omit_script=1&dnt=1\`. **Checked**: 200 JSON with \`html\` (a \`<blockquote class="twitter-tweet">\`), \`author_name\`, \`width\`. No authentication required (**docs**). \`publish.twitter.com/oembed\` 301-redirects to \`publish.x.com\` (**checked**).
- Put the blockquote inside the plate and load the widget script \`https://platform.twitter.com/widgets.js\` once per page (**checked**: 200; \`platform.x.com/widgets.js\` redirects). It converts the blockquote into an iframe that plays the video with X's own controls.
- \`react-tweet\` is a community React component that renders posts from X's public embed data without the widget script. It is not an official X product, and its video support should be tested in Doug's UI before relying on it. Treat it as an optional styling convenience, with the official widget as fallback.
- Our plate adds its own header (plate number, creator, \`@handle\`, date) and footer (context sentence, badge \`OFFICIAL EMBED\`, "Watch on X" link). The X card itself is left intact.

**Tier B — direct MP4/HLS in our own \`<video>\`.**
- Technically, the API \`variants\` URLs are publicly reachable: **checked**, a 640×360 MP4 returned 200 \`video/mp4\` with \`access-control-allow-origin: *\`, so a browser \`<video>\` can play it.
- But those URLs are delivery links for X's player, not a license to republish. X's developer terms govern how API content may be displayed, and direct playback strips X's attribution and controls. **Recommendation: do not use Tier B for X.** Use it only if Doug confirms the usage is permitted, or for media the rights holder supplies directly.
- If it is ever used: browsers only allow autoplay when the video is muted (\`muted playsinline\`); HLS needs \`hls.js\` outside Safari; variant URLs can change or disappear, so always keep the poster + link fallback.

**Fallback.** If the embed fails (deleted, protected, withheld, script blocked), the plate shows \`poster_url\` with a "Watch on X" link to \`fallback_url\`.

## 5. Video from Instagram (Reels)

### 5.1 Discovery

There is no sanctioned search API for arbitrary public Reels, and we do not scrape Instagram. Candidates come from:
1. **Doug's own creator graph** in \`profile/taste-profile.json\`: public accounts he follows or engages with in maritime (SailGP, US Sailing, Mentor Harbor YC, Armstrong Foils), art and design (Daniel Arsham, Werner Bronkhorst, Arena Magazine), history (pastpreserved) and science/space.
2. **A curated discovery pool** of official institutional accounts (space agencies, museums, observatories, race organisers).
3. Public Reel URLs found through ordinary web search or linked from Tier 1–3 coverage.

Record the creator, URL and why it was chosen; verify the content the same way as X.

### 5.2 Rendering

- **Official oEmbed**: \`GET https://graph.facebook.com/v27.0/instagram_oembed?url=<post url>\`. Returns \`html\`, a \`<blockquote class="instagram-media" data-instgrm-permalink=…>\` (**docs**, **checked**). **Checked**: on Dec 21, 2026 this returned embed HTML for two public Reels from the box **without an access token**. Meta's Graph API reference examples include an access token and list token/permission errors (190 invalid token, 200 permissions error), and Meta has required tokens for oEmbed in the past. So: build it so a token can be supplied (a Meta app with the oEmbed permission), call it server-side, and treat tokenless success as something that may stop working.
- **Official embed code without the API**: the same blockquote markup copied from a public post's "Embed" option, plus \`<script async src="https://www.instagram.com/embed.js"><\/script>\`. The script turns the blockquote into the rendered embed (**docs**). With \`omitscript=true\`, call \`instgrm.Embeds.process()\` after loading. This needs no token.
- **Iframe alternative**: \`https://www.instagram.com/reel/<shortcode>/embed/\` loads the embed page directly (**checked**: 200 for public Reels). It is the same official embed in an iframe; test it in the target browsers.
- Parameters: \`hidecaption=true\` hides the caption; \`maxwidth\` 320–658 (**docs**).
- Limits (**docs**): private, inactive or age-restricted accounts and accounts that disabled embeds are not supported; Stories are not supported; **Shadow DOM is not supported**, so do not mount the embed inside a shadow root; 1,000 oEmbed requests per hour; oEmbed output is only for front-end display, not for extracting or storing metadata or media.

**Why not \`<video src>\`.** Instagram media files sit on \`cdninstagram.com\` with signed URLs. **Checked**: the embed page for a public Reel contains a \`video_url\` whose query includes a signature (\`oh\`) and an expiry (\`oe\`); that expiry decoded to Dec 22, 2026 15:18 UTC, about a day after retrieval. A hotlinked file would break within about a day, and pulling it out of the embed is exactly the extraction Meta prohibits. So Instagram video always plays inside the official embed.

**Fallback.** Poster (a frame we are allowed to show, or a plain linen plate with the creator's name) plus "Watch on Instagram" to \`fallback_url\`.

## 6. YouTube and direct agency video

- **YouTube**: \`youtube_embed\`. Use \`https://www.youtube-nocookie.com/embed/<id>?enablejsapi=1\` so the page can pause playback through the IFrame API. oEmbed \`https://www.youtube.com/oembed?url=<watch url>&format=json\` gives title, channel and thumbnail (**checked**: 200 for the ESA Aram Chaos video in Edition 01). Respect \`embed_allowed\`; if false, use \`link_only\`.
- **NASA / ESA direct**: \`direct_mp4\` (or HLS) when the agency publishes a downloadable file with reuse permission. NASA's asset endpoint lists video files for \`media_type=video\` items. ESA often distributes video through its YouTube channel, in which case use \`youtube_embed\`. Direct files can be self-hosted in \`media/\` for the flipbook and linked in the PDF.

## 7. The Editorial Video Plate (one component, four strategies)

\`\`\`
┌ PLATE 04 ─────────────────────────────── @creator · 13 DEC 2026 ┐
│  header: mono plate no. · Inter kicker · creator / handle       │
│ ┌───────────────────────────────────────────────────────────┐ │
│ │ poster + play  →  direct_mp4 | youtube_embed              │ │
│ │                   | x_embed | instagram_embed             │ │
│ └───────────────────────────────────────────────────────────┘ │
│  footer: context sentence · credit · badge · Watch on <source> │
└───────────────────────────────────────────────────────────────┘
\`\`\`

| \`embed_strategy\` | Player | Poster | Our control over playback | Notes |
|---|---|---|---|---|
| \`direct_mp4\` | native \`<video controls playsinline preload="metadata">\` | \`poster\` attribute | Full: pause, mute | NASA/ESA/NOAA files only |
| \`youtube_embed\` | nocookie iframe with \`enablejsapi=1\` | YouTube thumbnail or our frame, click-to-load | Pause via IFrame API \`pauseVideo\` | Load iframe only on click to keep pages light |
| \`x_embed\` | oEmbed blockquote + widgets.js | \`preview_image_url\` before load | None reliable inside X's iframe | Pause = unmount/replace with poster when leaving the page |
| \`instagram_embed\` | blockquote + embed.js, or \`/embed/\` iframe | Linen placeholder or permitted frame | None inside Instagram's frame | No Shadow DOM; portrait layout |

**Lifecycle rules**
1. **Poster first.** Every plate starts as a poster with a play affordance; the third-party player loads only when the reader presses play (or when the page is in view, if Doug prefers). This avoids loading X/Instagram/YouTube scripts on every page.
2. **Never autoplay with sound.** If a direct video autoplays, it is muted and \`playsinline\`. Embeds are not autoplayed.
3. **On page turn**: pause \`direct_mp4\` and YouTube; for X and Instagram, unmount the embed and restore the poster, which stops playback. Returning to the page shows the poster again.
4. **On failure** (script blocked, post deleted, embed disabled, timeout ~8s): show poster + "Watch on …" link to \`fallback_url\`.
5. **Print / PDF**: show the poster with a QR code or short link to the post.
6. **Attribution footer** is identical across all four strategies: plate number, context, creator credit, badge, link.

## 8. Pre-publication media checklist

- [ ] Image file exists in \`media/\`; credit, license and \`source_url\` recorded; \`media_nature\` and \`verified_real\` agree with the badge.
- [ ] Video \`post_url\` opens and shows the expected content; \`checked_at\` recorded.
- [ ] \`embed_strategy\` matches \`source_platform\`; \`embed_id\` present for embeds.
- [ ] No \`direct_media_url\` points at X or Instagram CDNs.
- [ ] Factual claims in the clip's context are backed by \`source_citations\`.
- [ ] \`python3 scripts/validate_edition.py editions/<date>.json\` passes.
