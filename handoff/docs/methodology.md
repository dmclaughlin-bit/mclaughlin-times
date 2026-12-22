# The McLaughlin Times — Editorial Methodology & Engine

*Daily Intelligence Editorial Engine · documentation v1.1 · Dec 21, 2026*

## 1. Architecture

Both publication formats read the same edition file, so research and editing happen once.

```
mclaughlin-times/
  edition-01.html, The-McLaughlin-Times-2026-12-21.pdf   v1 newspaper (kept unchanged)
  schema/edition.schema.json      shared edition model (Version A + Version B)
  editions/YYYY-MM-DD.json        one verified edition per day (archive of record)
  scripts/render_newspaper.py     Version A: edition JSON -> print HTML -> PDF (headless Chrome)
  scripts/ingest_taste_profile.py Takeout / Instagram exports -> profile/taste-profile.json
  profile/                        taste profile (only from Doug's own exports; never inferred)
  media/                          attributed, open-licensed images
  build/                          generated HTML for each edition
  previews/                       page PNGs for visual QA
  docs/methodology.md             this document
  docs/brand-and-art-direction.md editorial identity and visual system
  docs/media-sourcing-architecture.md image/video sourcing and X, Instagram, YouTube embeds
  design/design-tokens.json, design/tokens.css   design tokens for the UI and PDF
```

Daily command:

```
python3 scripts/render_newspaper.py editions/2026-12-21.json \
    --out The-McLaughlin-Times-2026-12-21-v2.pdf --previews previews
```

## 2. Source hierarchy

| Tier | What counts | Use |
|---|---|---|
| **1 — Primary** | Legislation and bill status (Congress.gov, legislature sites), government statistics (BEA, BLS, Treasury), central-bank releases, SEC filings, court documents, peer-reviewed papers, official statements, original interviews | Preferred for every material fact and every number |
| **2 — Recognized experts** | Researchers, scientists and engineers in the field, economists, specialist reporters, credible investigators | Interpretation, context, expert disagreement |
| **3 — Trusted publications** | Reuters, AP, FT, Bloomberg, WSJ, NYT, The Economist, Nature, Science, and reputable specialist outlets | Reporting, cross-checks, market context |

Rules: a source must support the specific claim, not just the general topic. X posts, aggregators and AI summaries can point to a story but are never the evidence for it. Market-data aggregators count only when a Tier 1 figure (for example, the U.S. Treasury daily par yield curve) or a second independent source agrees.

## 3. Verification protocol

1. Every material claim carries one or more `source_citations` IDs. Tier 1 is linked wherever it exists.
2. Consequential claims (votes, legal status, market levels) are checked against a primary source or at least two independent reports.
3. Numbers are copied, never rounded into a different figure. Each market quote records its timestamp and time zone.
4. When sources disagree and cannot be reconciled, the figure is **omitted** and listed under `financial_markets.omitted` with the reason.
5. Each story has a `claim_status`: verified, reported, claimed_unverified, allegation, forecast, interpretation or opinion. Unverified claims (for example, an AI lab's unreviewed math proof) are labelled in print.
6. Quotations are checked against their original context.
7. Corrections are appended to `metadata.corrections` and printed. Archived editions are otherwise left as published.

## 4. Framing & bias transparency (Ground News principles)

For contested stories the edition carries a `bias_analyses` entry with:

- **Established facts:** what the primary record shows (bill text, vote tallies, official status).
- **Disputed claims:** what is contested, and whether the dispute is factual, ideological or interpretive.
- **Framings:** how each side or outlet frames the story, with the emphasis it chooses and what it leaves out.
- **Conflicts of interest:** political, institutional or financial stakes of the speakers.
- **Nature of disagreement.**

**Political labels.** We do not assign left/center/right ratings to outlets or politicians ourselves. `coverage_spectrum` may be filled only with data from a documented methodology or a credible bias dataset, and the methodology must be named. When no such data exists, `spectrum_note` says so. We do not manufacture an opposing view when the evidence clearly supports one conclusion.

## 5. Personalization and echo-chamber avoidance

Personalization uses the unified taste profile (`profile/taste-profile.json`, v1, built from Doug's Instagram export and YouTube watch history). Where the profile is silent, selection falls back to his stated brief: AI, finance and markets, geopolitics, Ohio policy, science, engineering, photography and the natural world. No viewing history is inferred or invented. Recommended videos are checked against `profile/already-watched.json`.

Target editorial mix per edition (share of story slots):

| Bucket | Weight | Purpose |
|---|---|---|
| Core interests (durable, from profile or stated brief) | 0.45 | Relevance |
| Adjacent discovery (neighbouring fields) | 0.20 | Broaden gradually |
| Deliberate discovery (unfamiliar disciplines, history, philosophy) | 0.15 | Wonder, new interests |
| Credible opposing or alternative perspectives | 0.10 | Counter confirmation bias |
| Underreported or consequential local/global | 0.10 | Significance over trend |

Signals are weighted by how intentional they are: saved or collected items > subscriptions > repeated completed views > single views > autoplay. Passive entertainment is tagged separately and does not drive story selection. Feedback signals (saves, "explore further", explicit critique) adjust weights over time. Time spent reading never does.

## 6. Repeatable daily editorial pipeline (13 steps)

1. **Discovery.** Scan primary sources, wires, official releases, market closes, papers, image archives and official video channels.
2. **Personalization.** Score candidates against the taste profile and the mix above.
3. **Editorial ranking.** Rank by significance, long-term implications, evidence quality, originality, intellectual value, relevance and underreported importance.
4. **Research.** Go to the original evidence and the historical context.
5. **Verification.** Apply the protocol in section 3.
6. **Bias analysis.** Write framing comparisons for contested stories.
7. **Writing.** Original, concise prose that explains why it happened, why it matters, what is uncertain and what follows.
8. **Visual curation.** Choose real, attributed imagery and short videos, and record license and real-vs-rendering status.
9. **Financial review.** Re-check every market figure, timestamp and catalyst, and separate confirmed catalysts from interpretation.
10. **Editorial review.** Reject weak stories, unsupported claims and poor imagery. Nothing is added just to fill space.
11. **Layout generation.** Render Version A (PDF) and Version B (flipbook) from the same JSON.
12. **Publication.** Archive `editions/YYYY-MM-DD.json` and the outputs.
13. **Learning.** Record feedback, corrections and experiments in `docs/`.

## 7. Known limitations (as of Dec 21, 2026)

- The taste profile is v1 from the Instagram export and YouTube history; Google Takeout has not been provided. "The other philosopher" (likely @h_miller76) is not confirmed by Doug.
- Reuters, AP and Trading Economics often refuse automated fetches. Their figures are used only when corroborated elsewhere.
- Dollar index levels differ across data vendors, so DXY closes are omitted when they conflict.
- Version B (flipbook), the archive UI and daily scheduling are later stages.

## 8. Four-stage contract for every edition (feeds the UI)

Every daily edition passes through four stages in order. A stage that fails sends the item back; nothing skips ahead.

| Stage | Input | Does | Output / gate |
|---|---|---|---|
| **1. Discover** | Primary sources, wires, official releases, market closes, papers, image archives (NASA, ESA, NOAA, USGS, Commons), official video channels, and X/Instagram leads from the curated handle lists | Build a candidate pool per section; score against the taste profile and the mix in section 5; drop already-watched videos | Candidate list with discovery source recorded (`discovered_via` for media) |
| **2. Verify (Tier 1/2/3)** | Candidates | Trace each material claim to a source that supports that claim; prefer Tier 1; apply section 3; confirm media is live, correctly credited and correctly labelled real vs rendering | Stories with `source_citations`; media with credit, license, badge, `checked_at` |
| **3. Bias / framing audit** | Verified stories | For contested stories write the `bias_analyses` entry (section 4); check the edition against the mix, including one stretch or opposing-perspective item; remove loaded framing from headlines | Framing entries; balance check noted |
| **4. Emit validated edition JSON** | Edited edition | Write `editions/YYYY-MM-DD.json`; run `python3 scripts/validate_edition.py editions/YYYY-MM-DD.json`; fix until it prints `OK` | Validated JSON that both Version A (PDF) and Version B (UI/flipbook) read directly |

Media inside stage 2 follows `docs/media-sourcing-architecture.md`: X and Instagram clips are shown only through official embeds, direct files only from publishers that offer reuse, and every plate carries a poster-plus-link fallback.
