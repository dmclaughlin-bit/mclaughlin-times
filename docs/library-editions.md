# Library editions, dimensions and text provenance

The desk library models six specific editions. `desk-library.js` (`DeskLibrary.BOOKS`) is the
canonical record; this page explains where each number came from and how sure we are.

**These are edition specifications from publishers and retailers, not measurements of the owner's
copies.** Nothing here was measured from a physical book. If the owner measures a copy, replace the
value in `BOOKS[i].dims` and set its `confidence` to `measured`.

Scene scale: 1 scene unit = 281.25 mm (`DeskLibrary.MM = 0.32 / 90`). Book frame: height along x,
width along z (spine at +z), thickness along y.

Confidence words used in the code:

| word | meaning |
|---|---|
| `publisher` | the publisher's own page (trim or product dimensions), fetched |
| `retail` | a retailer listing that was fetched, usually rounded to 0.1 in or 0.05 in |
| `catalog, unverified` | the brief's register or a search snippet whose page could not be fetched |

## The six books

| id | edition | ISBN-13 | binding | W × H × T (mm) | W | H | T |
|---|---|---|---|---|---|---|---|
| `into-the-wild` | Jon Krakauer, *Into the Wild*, Anchor Books / Vintage (PRH), trade paperback, 1997, 240 pp | 978-0-385-48680-4 | paperback | 131.8 × 203.2 × 15.2 | publisher | publisher | retail |
| `fahrenheit-451` | Ray Bradbury, *Fahrenheit 451*, Simon & Schuster 60th-anniversary trade paperback, 2012, 256 pp | 978-1-4516-7331-9 | paperback | 139.7 × 214.3 × 20.3 | catalog, unverified | catalog, unverified | retail |
| `nineteen-eighty-four` | George Orwell, *1984*, Signet Classics (PRH) mass-market paperback, 352 pp | 978-0-451-52493-5 | paperback | 106.4 × 190.5 × 22.9 | publisher | publisher | catalog, unverified |
| `elon-musk` | Walter Isaacson, *Elon Musk*, Simon & Schuster hardcover with dust jacket, 2023, 688 pp | 978-1-9821-8128-4 | hardcover | 155.7 × 235.0 × 39.4 | retail | retail | retail |
| `iliad` | Homer, *The Iliad*, translated by Robert Fagles, introduction and notes by Bernard Knox, Penguin Classics Deluxe Edition, 1998, 704 pp | 978-0-14-027536-0 | paperback, French flaps, deckle edge | 145 × 214 × 44 | publisher | publisher | publisher |
| `my-inventions` | Nikola Tesla, *My Inventions*, Waking Lion Press paperback, 2008, 124 pp | 978-1-60096-468-8 | paperback | 139.7 × 215.9 × 7.4 | retail | retail | catalog, unverified |

### Sources and disagreements

- **Into the Wild.** W and H are the PRH trim, 5-3/16 × 8 in
  (penguinrandomhouse.com/books/95440). T = 0.6 in from the Target listing (A-52591233) and a
  Bookshop.org snippet. Target and Bookshop list the width as 5.6 in, a rounded retail figure; the
  publisher trim is used.
- **Fahrenheit 451.** The Simon & Schuster and Bookshop.org pages refused automated fetches (403),
  so W and H (5.5 × 8.44 in) come from the brief's register and a Bookshop.org search snippet.
  Christianbook (fetched) gives 5.5 × 8.4 in; Target (fetched) gives 5.4 × 8.2 in. T = 0.8 in from
  Target. Christianbook's 0.5 in is an outlier and is not used; a bookstores.com snippet gives
  0.75 in.
- **1984.** W and H are the PRH trim, 4-3/16 × 7-1/2 in. T = 0.9 in from the register and retailer
  snippets (0.8 to 0.9 in). Target (fetched) rounds it to 1 in.
- **Elon Musk.** All three from Target (A-88683072, fetched): 6.13 × 9.25 × 1.55 in. A
  Bookshop.org snippet agrees on W and H (155.6 × 234.9 mm) but gives 48.3 mm for the thickness.
  That figure is not used; biblio.com (snippet) also gives 1.55 in.
- **The Iliad (Fagles).** penguin.co.uk/books/24486 and the Portobello Bookshop (both fetched)
  list 214 × 145 × 44 mm. The PRH US trim is 5-5/8 × 8-7/16 in (142.9 × 214.3 mm); the
  French-flap cover overhangs the trim, so the modelled cover is 145 mm and the page block is
  slightly narrower. QBD (snippet) gives 46 mm and Target (snippet) 1.9 in for the thickness.
- **My Inventions.** W and H from the Barnes & Noble description, "5.5-by-8.5-inch format"
  (fetched), and booklender.com (fetched), with 124 pages. T = 0.29 in from the register (the B&N
  product-details table was empty when fetched); that agrees with 124 pages at about 0.11 mm a leaf
  plus the cover. The brief lists this edition as large print; that is not confirmed by any page
  fetched, so the code does not claim it.

### Covers

Every cover is a **substitute typographic binding** drawn at runtime (`coverCanvas`): title,
author, translator where applicable, and on the back the edition facts plus the line "Substitute
typographic binding made for this desk. Not the publisher's cover art." There are no publisher
logos, blurbs, barcodes or imitation cover art. `DeskLibrary.setArt(id, hook)` is the hook for
licensed or owner-supplied art later.

## Readable texts

Only two texts are included, both public domain in the United States, each with a provenance file
beside it. The other four books are in copyright; the reader shows their edition card and a link,
never pages.

| book | included text | file | provenance |
|---|---|---|---|
| `iliad` | **Samuel Butler's prose translation (1898)** — a separate public-domain reading edition. **It is not the Robert Fagles translation modelled on the desk**; the reader says so on its header, the inspection card and the title page. | `media/books/iliad-butler.json` (24 books, 1,113 paragraphs, 817 KB) | `media/books/iliad-butler.provenance.json` |
| `my-inventions` | Nikola Tesla, *My Inventions*, the six installments in *Electrical Experimenter*, February–June and October 1919 | `media/books/my-inventions.json` (6 chapters, 146 KB) | `media/books/my-inventions.provenance.json` |

**Iliad.** Project Gutenberg eBook #2199, fetched from
`https://www.gutenberg.org/cache/epub/2199/pg2199.txt`, retrieved 2026-12-22. Produced by Jim
Tinsley, revised by Richard Tonsing. The Project Gutenberg header, licence and footer were removed
and the Project Gutenberg trademark is not used, as the licence allows for public-domain texts
redistributed without the trademark. Book arguments are kept as italic summaries.

**My Inventions.** Transcribed from Wikisource ("My Inventions"; PD-US, published 1919), retrieved
2026-12-22, and cross-checked against independent transcriptions: 132 of 137 long-paragraph
openings and all six installment closings match. Each chapter carries its issue citation:

| installment | issue | pages |
|---|---|---|
| I. My Early Life | February 1919, Vol. 6, No. 10 | 696–697, 743–747 |
| II. My First Efforts at Invention | March 1919, Vol. 6, No. 11 | 776–777, 839–841, 843 |
| III. My Later Endeavors | April 1919, Vol. 6, No. 12 | 864–865, 905, 907–909 |
| IV. The Discovery of the Tesla Coil and Transformer | May 1919, Vol. 7, No. 1 | 16–17, 64–65, 89 |
| V. The Magnifying Transmitter | June 1919, Vol. 7, No. 2 | 112–113, 148, 173, 176–178 |
| VI. The Art of Telautomatics | October 1919, Vol. 7, No. 6 | 506–508, 552, 554, 556, 600–601, 603 |

Figures and captions from the magazine are omitted; no page is invented.

## Bookends

Two original procedural sculptures, built from signed-distance functions in `desk-library.js`; no
scans, photographs or third-party meshes.

**The Thinker** follows the pose of the Cleveland Museum of Art's cast (accession **1917.42**;
Auguste Rodin, 1880–81, bronze, 182.9 × 98.4 × 142.2 cm; gift of Ralph King; record CC0, open
access API, retrieved 2026-12-22). The record notes the signature "A. Rodin" on the base near the
sinister foot and that fewer than ten enlarged casts were made in Rodin's lifetime. The museum's cast
sits outside the south entrance with its base still torn from the 1970 bombing; the bookend's rock
has a broken, curled lower flange in reference to it. Pose: forward hunch, **right elbow on the
left knee**, the back of the right hand at the mouth, left forearm resting on the left thigh with
the wrist hanging, on an irregular rock, with a separate discreet support foot under the
overhang. It is a desk-scale interpretation, not a replica.

**Sisyphus** is an original figure: an inclined torso pushing a boulder up a slope that rises
toward the books, braced arms on the stone, a bent front leg and a driving rear leg.

Both stand on weighted 110 × 110 × 12 mm bases with a thin 2.5 mm inner plate that slides under the
end book. The right-hand bookend is the same mesh **rotated** by π about y, never mirrored.

Sizes: shelf 440 × 185 mm, standing surface 30 mm above the desk, walnut with a recessed plinth and
a low back rail, open at both ends.
