#!/usr/bin/env node
/* tools/split-peripherals.mjs
 * Reads media/models/mac.json + mac.bin (the old compact Mac with its keyboard, mouse and cables)
 * and writes media/models/peripherals.json + peripherals.bin in the SAME format, keeping only the
 * keyboard, the mouse and the mouse cable (with its plug). The old Mac body and the keyboard's
 * coiled cord (which snaked under where the new widescreen chassis stands) are dropped.
 *
 * Vertex positions, normals and uvs are copied bit-for-bit: the peripherals keep their places.
 * Classification is per connected component (triangles sharing a welded vertex position):
 *   keyboard  bbox z_lo > 0.40 and x_hi < 0.25          (case, keys, legends; not the coil cord)
 *   mouse     bbox x_lo > 0.30 and z_lo > 0.20          (body, button, cable end at the mouse)
 *   cable     bbox y_hi < 0.12 and (z_lo < −0.80 or z_hi < −0.50)   (the run behind the Mac + plug)
 *
 * Usage: node tools/split-peripherals.mjs   (from the project root; no npm packages)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "media/models/mac");
const DST = path.join(ROOT, "media/models/peripherals");

const meta = JSON.parse(fs.readFileSync(SRC + ".json", "utf8"));
const raw = fs.readFileSync(SRC + ".bin");
const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const L = meta.layout;
const P = new Float32Array(ab, L.position[0], L.position[1]);
const N = new Int8Array(ab, L.normal[0], L.normal[1]);
const U = new Uint16Array(ab, L.uv[0], L.uv[1]);
const I = new Uint32Array(ab, L.index[0], L.index[1]);
const nv = P.length / 3;

// ---- Connected components (welded by exact-ish position so split seams stay together) ----
const parent = new Int32Array(nv);
for (let i = 0; i < nv; i++) parent[i] = i;
const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[b] = a; };
const weld = new Map();
for (let v = 0; v < nv; v++) {
  const k = P[3 * v].toFixed(5) + "," + P[3 * v + 1].toFixed(5) + "," + P[3 * v + 2].toFixed(5);
  if (weld.has(k)) join(weld.get(k), v); else weld.set(k, v);
}
for (let t = 0; t < I.length; t += 3) { join(I[t], I[t + 1]); join(I[t], I[t + 2]); }

const box = new Map();   // root → { lo, hi }
for (let v = 0; v < nv; v++) {
  const r = find(v);
  let b = box.get(r);
  if (!b) box.set(r, (b = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }));
  for (let a = 0; a < 3; a++) { b.lo[a] = Math.min(b.lo[a], P[3 * v + a]); b.hi[a] = Math.max(b.hi[a], P[3 * v + a]); }
}
function classify(b) {
  if (b.lo[2] > 0.40 && b.hi[0] < 0.25) return "keyboard";
  if (b.lo[0] > 0.30 && b.lo[2] > 0.20) return "mouse";
  if (b.hi[1] < 0.12 && (b.lo[2] < -0.80 || b.hi[2] < -0.50)) return "cable";
  return null;
}
const kind = new Map();
for (const [r, b] of box) kind.set(r, classify(b));

// ---- Keep triangles, compact vertices, preserve draw (material) order ----
const remap = new Int32Array(nv).fill(-1);
const keepV = [];
const outIdx = [];
const draws = [];
const tally = { keyboard: 0, mouse: 0, cable: 0, dropped: 0 };
for (const d of meta.draws) {
  const first = outIdx.length;
  for (let t = d.first; t < d.first + d.count; t += 3) {
    const k = kind.get(find(I[t]));
    if (!k) { tally.dropped++; continue; }
    tally[k]++;
    for (let j = 0; j < 3; j++) {
      const v = I[t + j];
      if (remap[v] < 0) { remap[v] = keepV.length; keepV.push(v); }
      outIdx.push(remap[v]);
    }
  }
  if (outIdx.length > first) draws.push({ material: d.material, first, count: outIdx.length - first });
}

const n = keepV.length;
const pos = new Float32Array(n * 3), nor = new Int8Array(n * 3), uv = new Uint16Array(n * 2);
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
keepV.forEach((v, i) => {
  for (let a = 0; a < 3; a++) {
    pos[3 * i + a] = P[3 * v + a]; nor[3 * i + a] = N[3 * v + a];
    lo[a] = Math.min(lo[a], pos[3 * i + a]); hi[a] = Math.max(hi[a], pos[3 * i + a]);
  }
  uv[2 * i] = U[2 * v]; uv[2 * i + 1] = U[2 * v + 1];
});
const idx = new Uint32Array(outIdx);

// Same layout semantics as mac.json: [byteOffset, elementCount]; each block 4-byte aligned.
const align4 = (x) => (x + 3) & ~3;
const oPos = 0, oNor = align4(oPos + pos.byteLength), oUv = align4(oNor + nor.byteLength), oIdx = align4(oUv + uv.byteLength);
const out = new Uint8Array(oIdx + idx.byteLength);
out.set(new Uint8Array(pos.buffer), oPos);
out.set(new Uint8Array(nor.buffer), oNor);
out.set(new Uint8Array(uv.buffer), oUv);
out.set(new Uint8Array(idx.buffer), oIdx);

const json = {
  source: meta.source + " — peripherals only (keyboard, mouse, mouse cable), split by tools/split-peripherals.mjs",
  vertices: n,
  triangles: idx.length / 3,
  layout: { position: [oPos, pos.length], normal: [oNor, nor.length], uv: [oUv, uv.length], index: [oIdx, idx.length] },
  draws,
  materials: meta.materials,
  bounds: [lo, hi],
  parts: { keyboard: tally.keyboard, mouse: tally.mouse, cable: tally.cable },
};
fs.writeFileSync(DST + ".bin", out);
fs.writeFileSync(DST + ".json", JSON.stringify(json, null, 1));
console.log(`peripherals: ${n} vertices, ${idx.length / 3} triangles ` +
  `(keyboard ${tally.keyboard}, mouse ${tally.mouse}, cable ${tally.cable}; dropped ${tally.dropped} of ${I.length / 3})`);
console.log("bounds", lo.map((x) => x.toFixed(3)).join(" "), "…", hi.map((x) => x.toFixed(3)).join(" "));
console.log("draws", draws.map((d) => `m${d.material}:${d.count / 3}`).join(" "));
