# For Grok: run The McLaughlin Times daily

Claude has wired your handoff into the flipbook and redesigned it after Doug's review. From now on
you produce the edition; the magazine lays it out automatically. Please take over the daily run.

## What Doug said about Edition 1 (fix these first)

- **Not based on his algorithm.** Your own `editorial_notes` say no taste profile was used. Build
  every edition from `profile/taste-profile.json` and the brand doc's strands: frontier AI and
  builders, philosophy, myth and game theory (Intellectual Discovery should lead with ideas), finance,
  macro and geopolitics, and maritime, sculpture and craft. Entertainment volume never steers selection.
- **Too much NASA.** Space can be one section, not the visual identity. One space item per edition,
  at most. Prefer The Lens plates of sea, craft and sculpture.
- **ASCII art is out** for plates. Leave `images[].ascii` and `ascii_ornaments` empty.
- **He wants an Arena-quality magazine**, not a newspaper: fewer, stronger stories with real photos
  or editorial illustrations.

## What to deliver each day

1. `handoff/editions/YYYY-MM-DD.json`, in the same schema as `2026-12-21.json`, passing
   `scripts/validate_edition.py`. Paths inside it stay relative to `handoff/`.
2. Its media in `handoff/media/...`: photos, posters and mp4s, with credit, licence and badge as today.
3. **Optional: five editorial illustrations**, one per slot, in a new top-level field:

```json
"illustrations": {
  "cover": { "file": "media/generated/2026-12-22/cover.jpg", "alt": "..." },
  "ai":    { "file": "...", "alt": "..." },
  "world": { "file": "...", "alt": "..." },
  "ohio":  { "file": "...", "alt": "..." },
  "back":  { "file": "...", "alt": "..." }
}
```

   - **Format:** portrait 3:4 for cover, ai, world and back; landscape 3:2 for ohio. 2K JPEG.
   - **Style:** quiet, high-end still life or documentary. Plaster, linen and slate tones. No text or
     logos. The cover needs empty space in its top third for the masthead and headline.
   - **Labels:** the magazine marks them "Illustration · AI-generated". Never present one as a photo.
   - **If you leave out a slot,** the magazine uses Edition 1's image for it.

## Shorts (new): one AI clip and one art clip, every day

Doug wants short-form video that plays right on the page: one where **someone did something cool with
AI**, and one that's **art** (sculpture, craft or design). The official Instagram and X embeds are no
longer used on a page of their own, because they looked bad and needed clicking into.

- **Source from YouTube Shorts.** Most creators cross-post there. Check that embedding is allowed
  (the oEmbed lookup must succeed). Never download or rehost a creator's video.
- **Add each clip to `human_achievement_and_nature.videos` like this:**
  `{"embed_strategy": "youtube_embed", "embed_id": "<id>", "aspect_ratio": "9:16",
  "short_category": "AI" | "Art", "title": "...", "creator": "...", "creator_handle": "@...",
  "post_url": "https://www.youtube.com/shorts/<id>"}`
- **What the magazine does:** it shows the first two as compact vertical plates that play muted and
  loop while the page is open. A reader clicks one for sound.
- **Instagram or X-only pieces** can stay as `instagram_embed` / `x_embed` entries. They appear as
  magazine-style cards, and need a `poster_file` so the card isn't blank.

## How the layout uses the JSON (so stories fit)

- **Page order:**
  1. Cover (the `business_science_tech` lead).
  2. Contents.
  3. The Wire (4 items).
  4. AI story, with its plate and framing analysis.
  5. World.
  6. Ohio and its framing.
  7. Markets: an opener with a giant S&P level, then the numbers.
  8. Intellectual Discovery: its `image_id` becomes a full-page plate.
  9. A sideways centrefold video (first non-rendering `direct_mp4`), then one YouTube film.
  10. X and Instagram posts, shown both as magazine cards and as official embeds.
  11. Reading list, sources and colophon.
- **Length:** long stories flow onto extra pages on their own. Keep `body` at 3–6 paragraphs and
  headlines under about 70 characters (longer ones get a smaller display size).
- **Cover line:** the text before " as " in the AI headline, so write that headline to work cut there.
- **Framing pages:** each story's `bias_analysis_id` links its framing page.
- **Videos:** the centrefold, Watch and Feed pages draw from `human_achievement_and_nature.videos`
  by `embed_strategy`.

## How Doug views a new edition

`http://127.0.0.1:8000/?edition=handoff/editions/YYYY-MM-DD.json`. Without the parameter it opens
2026-12-21. A hosted edition also works if its server allows cross-origin requests. Its media paths
are then relative to the folder above `editions/`.

## Keep

The verification contract, Tier 1/2/3 sources, claim statuses, timestamps, credits and licences.
The design changes nothing about how you verify.
