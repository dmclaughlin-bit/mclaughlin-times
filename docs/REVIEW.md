# Morning review: the reader desk

Branch `feature/reader-desk-library`. **Not merged, not deployed.** It waits for your review.

## Where things are

| What | Where |
| --- | --- |
| Baseline (merged to `main` first, PR #2) | https://github.com/dmclaughlin-bit/mclaughlin-times/commit/5ce00a9200428e4b43849c2e5ccd1041facd0836 (`5ce00a9`) |
| Feature branch | https://github.com/dmclaughlin-bit/mclaughlin-times/tree/feature/reader-desk-library |
| Everything that changed | https://github.com/dmclaughlin-bit/mclaughlin-times/compare/main...feature/reader-desk-library |
| Review screenshots (kept outside the repo) | `~/Documents/Skydive/mclaughlin-times-review-2026-12-23/` |

## Run it

```sh
git fetch origin && git switch feature/reader-desk-library
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open:

| URL | What it opens |
| --- | --- |
| <http://127.0.0.1:8000/> | The welcome, then the desk |
| <http://127.0.0.1:8000/?compare> | The owner panel: disk modes, camera editor, selectors |
| <http://127.0.0.1:8000/?arrange> | Moves the objects on the desk |
| <http://127.0.0.1:8000/?welcome> | Shows the welcome again |
| <http://127.0.0.1:8000/?disk=b> | Disk mode B, for this load (any of `a`–`f`) |
| <http://127.0.0.1:8000/?library=b&bookends=thinkers> | The shelf, with two Thinkers |

After switching branches, reload once with the cache bypassed (Shift-reload).

## What to look at, in order

1. **Welcome → desk.**
   - The masthead and **Enter** sit over the dimmed desk. It shows once per browser session.
   - The overview frames everything: the books at the rear left, the magazine in front of them, the disk holder, the ivory widescreen Mac slightly right of centre with its keyboard and wired mouse, and the Edison lamp on the right.
2. **Disks** (header link, or click the holder).
   - The front disk carries the whole preview on its printed label. There is no paper slip anywhere.
   - Disks behind it show only their format and catalog number.
   - One gesture moves one disk.
   - The counter and **Load Disk** sit at the bottom centre.
3. **Load.**
   - **Enter** or **Load Disk** sends the disk over the holder's lip and across above the keyboard. It goes into the slot shutter first.
   - At the same time the screen powers on, with a phosphor line.
4. **Play.** Videos use our own controls. Posts and articles get a card with a direct link.
5. **Eject.** Esc, ↑, the Eject button, the chassis Eject or **Power** each send the same disk back to the front of the holder. A second Esc returns to the desk.
6. **The hardware.**
   - Click a keycap; physical keys move their caps too.
   - Drag the mouse and its cable follows.
   - The lamp's rotary switch (or its bulb) turns the lamp on and off.
   - Power with no disk wakes or sleeps the screen.
7. **Books.**
   - Click a book to frame its spine.
   - **Read** opens the reader: page turns, A− / A+, chapters, bookmarks.
   - Drag a book onto the stack or the desk. A spot that won't hold it sends it back.
   - Shift-drag carries the books above it.
   - **Undo** and **Reset** work, and the arrangement survives a reload.
8. **`?compare`.**
   - Disk modes A–F, all on the same item. D Editorial is the default.
   - The camera editor covers all 18 views and saves per viewport class, with earlier saves kept.
   - The selectors are independent: magazine transition A/B, library A/B, bookends Mixed / Two Thinkers / Two Sisyphus plus Swap, and disk mode.

## Controls

| Where | Keys and pointer |
| --- | --- |
| Anywhere | Header: Desk · Paper · Books · Disks · Mac. **Esc** steps back one level. |
| Disks | **← / →**, swipe, wheel, or **‹ ›** sift. **Enter / ↓ / Space** or **Load Disk** loads. **1–4** or All · Watch · Read · Posts filter. |
| Mac (loaded) | The player's own keys. **↑**, **Esc**, **Eject** or **Power** ejects. **Expand** goes full size. |
| Books | **← / →** choose a book, **Enter** inspects then reads, **Esc** goes back. Hold a book with **M** or by dragging, then use the arrows to move it, **Q / E** or the wheel to turn it, **Enter** to drop it, **Esc** to cancel. **⌘Z** undoes. |
| Reader | **← / →** turn pages, A− / A+, the chapter menu, Bookmark, Edition. **Esc** closes. |

## Tests

`sh tests/run.sh` runs seven headless suites (Node only, no browser). All pass:

| Suite | Result |
| --- | --- |
| cameras | 130 assertions |
| desk objects | all checks |
| disk modes | all pass |
| library | 129 passed |
| motion | load path, sweep, power line |
| screen | content shape |
| welcome | 9 |

Headless-browser checks used a hidden, muted Chrome; no windows were opened. They covered:

- the welcome;
- navigation and the Esc ladders;
- disk identity after rapid sifting and through a load and eject (selected = front = label = mounted);
- all six disk modes on one item;
- long title, missing image, X post, article and Short;
- load, play and eject;
- Power and Eject;
- keyboard, mouse and lamp;
- library drops (rejected, onto a bookend, valid);
- the shelf and bookend pairs;
- the reader;
- the owner panel;
- 1440×900, 1280×720, 390×844 and 844×390, plus reduced motion.

## Performance

At 1440×900 on the GPU (headless Chrome), the frame time is 16.7 ms median and at p90 while sifting. A camera move peaks at 33.3 ms. Frames are drawn only when something changes.

A software-renderer number was not obtained: the measurement timed out.

## Independent QA

A separate QA agent ran the list above and found 12 defects. The branch fixes these:

- the welcome being skipped on a first visit;
- clicks down the exact centre of the screen pressing Power;
- Esc leaving the disk in the drive;
- a second disk's headline showing under the front disk;
- rejected book drops landing on the pile, and drops onto a bookend being accepted;
- the lamp switch not being clickable;
- phone portrait laying out at 509 px wide;
- the phone-landscape header being clipped;
- the screen's kind badge overflowing;
- the welcome losing keyboard focus;
- the library bar showing through the reader.

## Still open

- **Mode F, Browse by touch.** The tab of the next disk still shows its headline, because tabs are what F is about. Tapping a tab to jump to that disk is not wired separately yet.
- **Mid-sift in mode C.** A rear disk could hover over a readable seated label. Rear labels are now format and number only, which should cover this, but I haven't re-checked it mid-sift.
- **Phone portrait.** The overview fits the width, so the objects are small. Every view works.
- **Book inspection** frames thin neighbouring books (Iliad, My Inventions, 1984) almost identically.
- **Drops onto the computer** are untested in the browser: the computer is out of frame in the Books camera. The unit tests and the obstacle list cover it.
- **Low-end GPUs.** Lamp light and reflection cost are unprofiled there.
- **Older items.** `python3 -m http.server` has no Range support, so long videos seek coarsely. Captions appear only where the provider offers them.

## Rights and assets not available

- **The Iliad (Fagles).** Robert Fagles's translation is in copyright. The physical book on the desk is the Fagles edition (Penguin Classics). The reader holds Samuel Butler's public-domain prose translation and says so ("not Robert Fagles").
- **Into the Wild, Fahrenheit 451, 1984 and Elon Musk** are in copyright, so they get edition cards only, with no text.
- **My Inventions** (Tesla, 1919) is the full public-domain text from Wikisource, all six installments.
- **The Thinker** is an original procedural sculpture. It follows the pose of the Cleveland Museum of Art's cast (accession 1917.42, CC0 record) and is a desk-scale interpretation, not a scan or replica. **Sisyphus** is original.
- Provenance for every text and dimension is in `docs/library-editions.md` and `media/books/*.provenance.json`.

## Who did what

| Contributor | Work |
| --- | --- |
| Integrator (me) | Plan and shared contract (`docs/reader-desk-contract.md`), all wiring in `desk.js`, the paperless change, label pool, library, hardware, welcome and editor integration, every QA fix, the tests in `tests/`, git and GitHub. |
| Media agent | `disk-label.js` (printed labels, modes A–F); the label recess in `desk-objects.js`; the content brief in `slip.js`; `screen.js` fixes for posts, Shorts and unavailable embeds. |
| Library agent | `desk-library.js` (books at real sizes, stack physics, shelf, bookends); `book-reader.js`; the public-domain texts and provenance; `docs/library-editions.md`. |
| Rendering agent | `desk-shaders.js` (walnut, Fresnel reflections, lamp light, CRT, glass, bronze, steel, cloth, ABS); `desk-cameras.js`; `desk-editor.js`; `welcome.js`. |
| Hardware agent | Power and Eject buttons in `mac-chassis.js`, with the rainbow badge removed; `desk-hardware.js` (keyboard, mouse and cable, lamp); the load plan, swept-volume checks and power curve in `desk-motion.js`. |
| QA agent | An independent run of the acceptance list, which found the 12 defects above. |

No agent pushed or merged anything.

## Confirmed

- `main` is at the baseline `5ce00a9`.
- `feature/reader-desk-library` is pushed and **unmerged**.
- Nothing was deployed.
