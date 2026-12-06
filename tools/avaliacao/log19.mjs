// Terra Aestas against Worldbuilder's Log 19 (hotspot tracks, the ocean-age heat map, exporting): dumps, for every 10 Myr
// frame, each cell's crust type and seafloor age, plus today's hotspots and their track cells, and a pixel → cell lookup
// for an equirectangular picture centred on CENTER (default −9°). tools/avaliacao/render_log19.py turns it into the
// heat map of today and the film of the whole history. Usage:
//   OROGEN=../planet_heightmap_generation node tools/avaliacao/log19.mjs OUTDIR
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, VolcanicType } = await import(`${G}/tectonics/model/crust.js`);
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13), CENTER = Number(process.env.CENTER ?? -9);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, xyz = mesh.xyz;
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

/** pixel → nearest cell for a W×H equirectangular picture centred on CENTER: a greedy walk from the previous pixel's cell */
function lookup(W, H) {
    const lut = new Int32Array(W * H); let cur = 0;
    const step = (p, c) => { for (;;) { let best = c, bd = xyz[3 * c] * p[0] + xyz[3 * c + 1] * p[1] + xyz[3 * c + 2] * p[2]; for (let k = mesh.adjOffset[c]; k < mesh.adjOffset[c + 1]; k++) { const b = mesh.adjList[k], d = xyz[3 * b] * p[0] + xyz[3 * b + 1] * p[1] + xyz[3 * b + 2] * p[2]; if (d > bd) { bd = d; best = b; } } if (best === c) return c; c = best; } };
    for (let y = 0; y < H; y++) { const lat = Math.PI / 2 - (y + 0.5) / H * Math.PI; for (let x = 0; x < W; x++) { const lon = (CENTER - 180 + (x + 0.5) / W * 360) * Math.PI / 180;
        const p = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]; cur = step(p, cur); lut[y * W + x] = cur; } }
    return lut;
}
for (const [W, H] of [[1024, 512], [4096, 2048]]) fs.writeFileSync(`${out}/lut${W}.bin`, Buffer.from(lookup(W, H).buffer));

// per frame: type (u8), seafloor age in Myr (u16; 65535 = not ocean / no plate), ridge or trench (u8)
const types = [], ages = [], bounds = [], times = [], stats = [];
let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f; const t = Math.round(f.time); if (times.includes(t)) return;
        const ty = new Uint8Array(n), ag = new Uint16Array(n).fill(65535), bd = new Uint8Array(n), oa = [];
        for (let w = 0; w < n; w++) {
            ty[w] = f.owner[w] < 0 ? 255 : f.type[w];
            if (f.owner[w] >= 0 && f.type[w] === CrustType.OCEAN && !f.plates[f.owner[w]]?.isBackground) { const a = Math.max(0, f.time - f.formedAt[w]); ag[w] = Math.min(65534, Math.round(a)); oa.push(a); }
            bd[w] = f.boundary[w] === BoundaryKind.RIDGE ? 1 : f.boundary[w] === BoundaryKind.SUBDUCTING ? 2 : 0;
        }
        types.push(ty); ages.push(ag); bounds.push(bd); times.push(t);
        stats.push({ t, meanMyr: Math.round(oa.reduce((s, a) => s + a, 0) / oa.length), medianMyr: Math.round(median(oa)), over180Pct: +(100 * oa.filter(a => a > 180).length / oa.length).toFixed(1) });
    });
const cat = arrs => Buffer.concat(arrs.map(a => Buffer.from(a.buffer)));
fs.writeFileSync(`${out}/types.bin`, cat(types)); fs.writeFileSync(`${out}/ages.bin`, cat(ages)); fs.writeFileSync(`${out}/bounds.bin`, cat(bounds));
// today's hotspots and their tracks (cells with the hotspot's id + 1 as source)
const f = last;
const track = new Int16Array(n).fill(-1), trackAge = new Uint16Array(n);
for (let w = 0; w < n; w++) if (f.volcType[w] === VolcanicType.TRACK && f.volcSource[w] > 0) { track[w] = f.volcSource[w] - 1; trackAge[w] = Math.round(f.time - f.volcAt[w]); }
fs.writeFileSync(`${out}/track.bin`, Buffer.from(track.buffer)); fs.writeFileSync(`${out}/trackAge.bin`, Buffer.from(trackAge.buffer));
// today's age histogram (10 Myr bins up to 300, then one bin for older)
const now = ages.at(-1), hist = new Array(31).fill(0); let total = 0;
for (let w = 0; w < n; w++) if (now[w] !== 65535) { hist[Math.min(30, Math.floor(now[w] / 10))]++; total++; }
const meta = { seed: SEED, n, center: CENTER, frames: times.length, times, hotspots: (f.hotspots ?? []).map(h => ({ id: h.id, name: h.name, lat: Math.asin(h.xyz[2]) * 180 / Math.PI, lon: Math.atan2(h.xyz[1], h.xyz[0]) * 180 / Math.PI, ageMyr: Math.round(f.time - h.bornAt) })),
    ageHistogramPct: hist.map((c, i) => [i * 10, +(100 * c / total).toFixed(1)]), oceanAgeThroughTime: stats.filter(s => s.t % 100 === 0 || s === stats.at(-1)) };
fs.writeFileSync(`${out}/meta.json`, JSON.stringify(meta, null, 1));
console.log(JSON.stringify({ ...meta, times: undefined }, null, 1));
