/*
 * Placeholder magazine content.
 *
 * PAGES is an ordered list of page faces. It must have an even length:
 * each pair (2i, 2i+1) becomes the front and back of one physical leaf.
 *   - PAGES[0]                 front cover (shown alone, magazine closed)
 *   - PAGES[odd]               left-hand pages once open
 *   - PAGES[even > 0]          right-hand pages
 *   - PAGES[PAGES.length - 1]  back cover (shown alone at the end)
 *
 * Each entry: { html, cover?: true }. Swap these out freely while iterating.
 */
(function () {
  const lorem = [
    "The door opens at thirteen thousand feet and the cabin fills with a roar that is less a sound than a pressure. Below, the patchwork of fields sits perfectly still, as if waiting. Placeholder copy stands in here for the real story, set long enough to show how body text flows across columns.",
    "Every jumper remembers the first exit: the moment the slipstream takes hold and the horizon tilts away. Instructors talk about relaxing into the wind, arching, finding a neutral body position. It sounds simple on the ground. In the air it takes a few hundred jumps to feel easy.",
    "This paragraph is sample text. It exists to test line length, hyphenation and the rhythm of a justified column at different screen sizes. Replace it with the article when the content pipeline is ready.",
    "At the landing area the wind sock swings lazily. Canopies drift down in a loose stack, each pilot setting up a pattern, turning onto final, flaring at the last second. The best landings look effortless, the result of hundreds of careful repetitions.",
    "The community is small enough that people know each other by first name across three countries. They share rides, gear, couches and stories, and they turn up at each other's boogies year after year.",
  ];
  const P = (i) => `<p>${lorem[i % lorem.length]}</p>`;
  const folio = (n, light) => `<div class="folio${light ? " light" : ""}">${n} &nbsp;·&nbsp; Placeholder Issue</div>`;

  window.PAGES = [
    /* 0 — Front cover */
    {
      cover: true,
      html: `
      <div class="cover">
        <div class="photo"><div class="jumper" style="left:58%;top:44%;transform:rotate(-18deg) scale(1.4)"></div></div>
        <div class="masthead">SKYDIVE</div>
        <div class="issue">Placeholder Issue · No. 01 · Winter</div>
        <div class="lines">
          <div class="big">Above the Clouds</div>
          <div class="sm">The year in freefall</div>
          <div class="sm">Gear guide: 6 new rigs</div>
          <div class="sm">Where to jump this season</div>
        </div>
        <div class="barcode"></div>
      </div>`,
    },

    /* 1 — Inside front cover (left): ad */
    {
      html: `
      <div class="ad" style="background:linear-gradient(160deg,#111 0%,#2c2c34 100%)">
        <div class="tag">ADVERTISEMENT</div>
        <div class="brand">ALTI<br/>TUDE</div>
        <div class="line">Placeholder ad. Sponsor artwork goes here.</div>
      </div>`,
    },

    /* 2 — Contents (right) */
    {
      html: `
      <div class="pg">
        <div class="kicker">Inside this issue</div>
        <h2>Contents</h2>
        <div class="toc-item"><div class="n">03</div><div><div class="t">Editor's Letter</div><div class="d">Why we jump, and why we wrote it down</div></div></div>
        <div class="toc-item"><div class="n">04</div><div><div class="t">Briefing</div><div class="d">News, records and notes from the drop zones</div></div></div>
        <div class="toc-item"><div class="n">05</div><div><div class="t">Above the Clouds</div><div class="d">Our cover feature: a season at altitude</div></div></div>
        <div class="toc-item"><div class="n">11</div><div><div class="t">Gear Guide</div><div class="d">Six rigs, tested and rated</div></div></div>
        <div class="toc-item"><div class="n">14</div><div><div class="t">Calendar</div><div class="d">Boogies and events for the months ahead</div></div></div>
        ${folio(2)}
      </div>`,
    },

    /* 3 — Editor's letter (left) */
    {
      html: `
      <div class="pg">
        <div class="kicker">Editor's Letter</div>
        <h2>Why we jump</h2>
        <p class="dek">A short welcome from the editor. Placeholder text sets the tone for the issue.</p>
        <p class="dropcap">${lorem[0]}</p>
        ${P(2)}${P(4)}
        <p style="font-style:italic;margin-top:3cqh">— The Editor</p>
        ${folio(3)}
      </div>`,
    },

    /* 4 — Briefing (right) */
    {
      html: `
      <div class="pg">
        <div class="kicker">Briefing</div>
        <h2>From the drop zones</h2>
        <div class="photo cloud" data-label="Photo placeholder" style="height:20cqh;margin-bottom:1.5cqh"></div>
        <div class="brief"><b>Record</b><br/>A placeholder headline about a new formation record set over the summer.</div>
        <div class="brief"><b>Safety</b><br/>Short news item. Updated guidance on canopy-pattern etiquette at busy drop zones.</div>
        <div class="brief"><b>People</b><br/>A profile teaser for a long-time instructor celebrating a milestone jump.</div>
        ${folio(4)}
      </div>`,
    },

    /* 5 — Feature opener, left half of a two-page photo */
    {
      html: `
      <div class="bleed photo dusk spread-l" data-label="Two-page photo placeholder">
        <div class="jumper" style="left:70%;top:30%;transform:rotate(12deg) scale(1.2)"></div>
      </div>
      <div class="spread-title">
        <div class="kicker">Cover Feature</div>
        <h2>Above the Clouds</h2>
        <p class="dek">One season, four drop zones and a few thousand feet of open sky. A placeholder standfirst for the feature.</p>
      </div>
      ${folio(5, true)}`,
    },

    /* 6 — Feature opener, right half */
    {
      html: `
      <div class="bleed photo dusk spread-r">
        <div class="jumper" style="left:22%;top:38%;transform:rotate(-10deg)"></div>
        <div class="jumper" style="left:36%;top:52%;transform:rotate(25deg) scale(0.8)"></div>
      </div>
      ${folio(6, true)}`,
    },

    /* 7 — Feature body (left) */
    {
      html: `
      <div class="pg">
        <div class="kicker">Above the Clouds</div>
        <div class="cols">
          <p class="dropcap">${lorem[0]}</p>
          ${P(1)}${P(2)}${P(3)}${P(4)}${P(1)}
        </div>
        ${folio(7)}
      </div>`,
    },

    /* 8 — Feature body with an embedded video and pull quote (right).
       Anything marked data-no-flip (here the whole figure) never starts a page turn,
       so the video's own controls work normally. */
    {
      html: `
      <div class="pg">
        <figure class="video-block" data-no-flip>
          <span class="video-badge">Sample video</span>
          <video src="media/sample-video.mp4" controls playsinline preload="auto"
                 aria-label="Sample video: placeholder clip"></video>
          <figcaption>Placeholder clip generated for testing · 0:08 · with sound</figcaption>
        </figure>
        <div class="pullquote">“It sounds simple on the ground. In the air it takes a few hundred jumps to feel easy.”</div>
        <div class="cols">${P(3)}${P(4)}</div>
        ${folio(8)}
      </div>`,
    },

    /* 9 — Full-page photo (left) */
    {
      html: `
      <div class="bleed photo ground" data-label="Full-page photo placeholder">
        <div class="jumper" style="left:45%;top:18%;transform:scale(1.6)"></div>
      </div>
      ${folio(9, true)}`,
    },

    /* 10 — YouTube sample + feature continued + sidebar (right) */
    {
      html: `
      <div class="pg">
        <figure class="video-block" data-no-flip>
          <span class="video-badge">YouTube</span>
          <div data-youtube="PMTZHYPtGxE" role="img" aria-label="YouTube video"></div>
          <figcaption>Sample YouTube video: the physical-magazine page-turn reference.</figcaption>
        </figure>
        <div class="cols">${P(2)}</div>
        <div class="sidebar">
          <h3>Getting started</h3>
          <p>Placeholder sidebar. A short box of practical tips: where to do a first tandem, what training paths exist, and roughly what it costs.</p>
        </div>
        ${folio(10)}
      </div>`,
    },

    /* 11 — Gear guide (left) */
    {
      html: `
      <div class="pg">
        <div class="kicker">Gear Guide</div>
        <h2>Six rigs, tested</h2>
        <div class="grid2">
          <div class="gear"><div class="photo cloud"></div><div class="name">Rig One</div><div class="stars">★★★★☆</div><div class="price">Placeholder · $—</div></div>
          <div class="gear"><div class="photo"></div><div class="name">Rig Two</div><div class="stars">★★★★★</div><div class="price">Placeholder · $—</div></div>
          <div class="gear"><div class="photo dusk"></div><div class="name">Rig Three</div><div class="stars">★★★☆☆</div><div class="price">Placeholder · $—</div></div>
          <div class="gear"><div class="photo ground"></div><div class="name">Rig Four</div><div class="stars">★★★★☆</div><div class="price">Placeholder · $—</div></div>
        </div>
        ${folio(11)}
      </div>`,
    },

    /* 12 — Gear guide continued (right) */
    {
      html: `
      <div class="pg">
        <div class="grid2">
          <div class="gear"><div class="photo"></div><div class="name">Rig Five</div><div class="stars">★★★★☆</div><div class="price">Placeholder · $—</div></div>
          <div class="gear"><div class="photo cloud"></div><div class="name">Rig Six</div><div class="stars">★★★★★</div><div class="price">Placeholder · $—</div></div>
        </div>
        <h3>How we tested</h3>
        <div class="cols">${P(2)}${P(4)}</div>
        ${folio(12)}
      </div>`,
    },

    /* 13 — Ad (left) */
    {
      html: `
      <div class="ad" style="background:linear-gradient(200deg,#e4572e 0%,#8f2d14 100%)">
        <div class="tag">ADVERTISEMENT</div>
        <div class="brand">OPEN<br/>SKY</div>
        <div class="line">Placeholder ad. Book your next jump trip.</div>
      </div>`,
    },

    /* 14 — Calendar (right) */
    {
      html: `
      <div class="pg">
        <div class="kicker">Calendar</div>
        <h2>Where to jump</h2>
        <div class="event"><div class="date"><div class="m">JAN</div><div class="d">12</div></div><div><div class="t">Winter Boogie</div><div class="p">Placeholder drop zone · Three days</div></div></div>
        <div class="event"><div class="date"><div class="m">FEB</div><div class="d">03</div></div><div><div class="t">Canopy Course</div><div class="p">Placeholder location · Weekend</div></div></div>
        <div class="event"><div class="date"><div class="m">MAR</div><div class="d">21</div></div><div><div class="t">Formation Camp</div><div class="p">Placeholder location · Five days</div></div></div>
        <div class="event"><div class="date"><div class="m">APR</div><div class="d">09</div></div><div><div class="t">Season Opener</div><div class="p">Placeholder location · One day</div></div></div>
        ${folio(14)}
      </div>`,
    },

    /* 15 — Back cover */
    {
      cover: true,
      html: `
      <div class="backcover" style="background:linear-gradient(to bottom,#0f3b6e,#183a5c 60%,#0b1a2b)">
        <div class="brand">SKYDIVE</div>
        <div class="line">Placeholder back cover · Next issue in spring</div>
      </div>`,
    },
  ];
})();
