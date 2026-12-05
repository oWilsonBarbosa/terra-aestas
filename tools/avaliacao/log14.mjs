// Terra Aestas against Worldbuilder's Log 14 (microcontinents): pieces of continental crust with no craton, adrift on
// their own. Per frame, every such landmass ≥ 0.3 Mkm²; each is named by its tectonic unit (the craton whose crust it
// was), and its journey followed: when it leaves, when it docks again, how far it gets, how fast it moves.
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log14.mjs OUTDIR
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType } = await import(`${G}/tectonics/model/crust.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13), MIN = Number(process.env.MIN_MKM2 ?? 0.3) * 1e6;
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371;
const EDGE = Math.PI * R / Math.sqrt(n);
const deg = r => r * 180 / Math.PI;
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
function hops(src) { const d = new Int32Array(n).fill(1e9), q = []; for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } } return d; }
const centroid = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; };
const ll = v => [+deg(Math.asin(v[2])).toFixed(1), +deg(Math.atan2(v[1], v[0])).toFixed(1)];
const gc = (a, b) => R * Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

let cratonOf = null;                  // terrane id → K number, from the first frame
const frames = [];                    // per frame: micro list
let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f;
        if (!cratonOf) { cratonOf = new Map(); comps(w => f.type[w] === CrustType.CRATON).res.filter(q => q.length * A >= 0.1e6).sort((a, b) => b.length - a.length).forEach((q, i) => cratonOf.set(f.terrane[q[0]], `K${i + 1}`)); }
        const { res } = comps(w => isC(f, w));
        const big = res.filter(q => q.some(w => f.type[w] === CrustType.CRATON));
        const inBig = new Uint8Array(n); for (const q of big) for (const w of q) inBig[w] = 1;
        const dBig = hops(w => inBig[w]);
        const micro = res.filter(q => q.length * A >= MIN && !q.some(w => f.type[w] === CrustType.CRATON)).map(q => {
            const tc = new Map(), pc = new Map(); for (const w of q) { tc.set(f.terrane[w], (tc.get(f.terrane[w]) ?? 0) + 1); pc.set(f.owner[w], (pc.get(f.owner[w]) ?? 0) + 1); }
            const [ter, k] = [...tc.entries()].sort((a, b) => b[1] - a[1])[0];
            return { terrane: ter, from: cratonOf.get(ter) ?? (ter ? `u${ter}` : 'sem unidade'), purity: +(k / q.length).toFixed(2), areaMkm2: +(q.length * A / 1e6).toFixed(2), c: centroid(q),
                kmToContinent: Math.round(Math.min(...q.map(w => dBig[w])) * EDGE), plate: [...pc.entries()].sort((a, b) => b[1] - a[1])[0][0] };
        });
        frames.push({ t: Math.round(f.time), micro });
    });

// journeys: by tectonic unit, each run of consecutive frames adrift
const journeys = [];
const open = new Map();
for (const fr of frames) {
    const seen = new Set();
    for (const m of fr.micro) {
        if (m.terrane === 0) continue;
        seen.add(m.terrane);
        const j = open.get(m.terrane) ?? { unit: m.from, terrane: m.terrane, leaves: fr.t, path: [] };
        j.path.push({ t: fr.t, c: m.c, area: m.areaMkm2, km: m.kmToContinent, plate: m.plate }); open.set(m.terrane, j);
    }
    for (const [ter, j] of open) if (!seen.has(ter)) { j.docks = fr.t; journeys.push(j); open.delete(ter); }
}
for (const j of open.values()) { j.docks = null; journeys.push(j); }
const summary = journeys.filter(j => j.path.length >= 2).map(j => {
    let walk = 0; const v = [];
    for (let k = 1; k < j.path.length; k++) { const d = gc(j.path[k - 1].c, j.path[k].c); walk += d; v.push(d / (j.path[k].t - j.path[k - 1].t) / 10); }
    v.sort((a, b) => a - b);
    return { unit: j.unit, leaves: j.leaves, docks: j.docks, adriftMyr: (j.docks ?? Math.round(last.time)) - j.leaves, maxAreaMkm2: Math.max(...j.path.map(p => p.area)), maxKmFromContinent: Math.max(...j.path.map(p => p.km)),
        pathKm: Math.round(walk), medianCmYr: +v[v.length >> 1].toFixed(1), maxCmYr: +v.at(-1).toFixed(1), at: ll(j.path.at(-1).c) };
}).sort((a, b) => b.maxAreaMkm2 * b.adriftMyr - a.maxAreaMkm2 * a.adriftMyr);
const counts = frames.filter(fr => fr.t % 100 === 0 || fr === frames.at(-1)).map(fr => [fr.t, fr.micro.length, +fr.micro.reduce((s, m) => s + m.areaMkm2, 0).toFixed(1)]);
const today = frames.at(-1).micro.map(({ c, ...m }) => ({ ...m, at: ll(c) })).sort((a, b) => b.areaMkm2 - a.areaMkm2);
const ev = last.events;
const docks = ev.filter(e => e.kind === 'dock'), contDocks = docks.filter(e => !e.data?.arc);
const events = { docks: docks.length, continentalDocks: contDocks.length, continentalDockMkm2: +contDocks.reduce((s, e) => s + (e.data?.areaMkm2 ?? 0), 0).toFixed(1),
    biggestContinentalDocks: contDocks.map(e => ({ t: +e.time.toFixed(0), areaMkm2: +(e.data?.areaMkm2 ?? 0).toFixed(2) })).sort((a, b) => b.areaMkm2 - a.areaMkm2).slice(0, 8),
    fragments: ev.filter(e => e.kind === 'fragment').length, microplates: ev.filter(e => e.kind === 'microplate').length };
const res = { seed: SEED, minMkm2: MIN / 1e6, counts, journeys: summary, today, events };
fs.writeFileSync(`${out}/log14${MIN === 0.3e6 ? '' : '-' + MIN / 1e6}.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, journeys: summary.slice(0, 20) }, null, 1));
