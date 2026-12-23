// Runs MagSources.buildScreenItems (extracted from edition.js) on both editions + local additions.
const fs = require("fs"), path = require("path"), vm = require("vm");
const APP = require("path").join(__dirname, "..");
const src = fs.readFileSync(path.join(APP, "edition.js"), "utf8");
const block = src.slice(src.indexOf("/* MAG-SOURCES:BEGIN"), src.indexOf("/* MAG-SOURCES:END */"));
const ctx = { window: {}, URL }; vm.createContext(ctx); vm.runInContext(block, ctx);
const M = ctx.window.MagSources;
const additions = JSON.parse(fs.readFileSync(path.join(APP, "local-additions.json"), "utf8")).videos;
// unit checks
const assert = require("assert");
for (const u of ["https://www.youtube.com/watch?v=AVPQb9Gk4Ms&t=4s", "https://youtu.be/AVPQb9Gk4Ms", "https://youtube.com/shorts/AVPQb9Gk4Ms?feature=share"]) assert.strictEqual(M.youtubeId(u), "AVPQb9Gk4Ms");
assert.strictEqual(M.canonicalUrl("https://WWW.Example.com/a/b/?utm_source=x&id=2#frag"), "https://example.com/a/b?id=2");
assert.strictEqual(M.canonicalUrl("https://twitter.com/NASA/status/123456?s=20"), "https://x.com/NASA/status/123456");
console.log("unit checks ok");
for (const f of ["2026-12-21-issue-02.json", "2026-12-21.json"]) {
  const ed = JSON.parse(fs.readFileSync(path.join(APP, "handoff/editions", f), "utf8"));
  const r = M.buildScreenItems(ed, { additions, assetUrl: (p) => "http://127.0.0.1:8000/handoff/" + p });
  console.log(`\n===== ${f}: ${r.items.length} items, ${r.missing.length} missing, ${r.excluded.length} excluded`);
  for (const it of r.items) console.log(`${it.group.padEnd(5)} ${it.kind.padEnd(9)} ${it.id.padEnd(16).slice(0,40)} [${it.label}] | ${it.publisher} | ${it.creator} | ${it.url || it.src}${it.youtube ? " yt=" + it.youtube : ""}${it.minutes ? " " + it.minutes + "m" : ""}`);
  const ids = r.items.map((i) => i.id); assert.strictEqual(new Set(ids).size, ids.length, "duplicate ids");
  const urls = r.items.map((i) => M.canonicalUrl(i.url)).filter(Boolean); assert.strictEqual(new Set(urls).size, urls.length, "duplicate urls");
  for (const it of r.items) { assert(it.label.split(" ").length <= 5 && it.label, "label " + it.title); if (it.group === "posts") assert(/^https:\/\/(x\.com\/\w+\/status\/\d+|www\.instagram\.com\/(p|reel|tv)\/)/.test(it.url), it.url); }
  console.log("-- missing:"); r.missing.forEach((m) => console.log("  ", JSON.stringify(m)));
  console.log("-- excluded:"); r.excluded.forEach((m) => console.log("  ", m.where, "·", m.reason));
}
console.log("\nshape:", Object.keys(M.buildScreenItems(JSON.parse(fs.readFileSync(path.join(APP, "handoff/editions/2026-12-21.json")))).items[0]).join(", "));
