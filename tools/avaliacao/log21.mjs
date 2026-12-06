// Terra Aestas against Worldbuilder's Log 21 (the tectonic portrait): the history in steps (rifts warm, collisions cool),
// today's continents followed back through the history (when each pair last shared a landmass: the Americas and
// Australia analogues), seas trapped between continents, land at the poles, and how the next supercontinent is shaping.
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log21.mjs OUTDIR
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
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371, SPH = 4 * Math.PI * R * R;
const deg = r => r * 180 / Math.PI;
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
const ll = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [+deg(Math.asin(z / L)).toFixed(1), +deg(Math.atan2(y, x)).toFixed(1)]; };

// per frame: which landmass each craton unit sits on, the continental share of the surface, land near the poles
let units = null; const track = []; let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f; const t = Math.round(f.time);
        if (!units) units = comps(w => f.type[w] === CrustType.CRATON).res.filter(q => q.length * A >= 0.1e6).sort((a, b) => b.length - a.length).map(q => f.terrane[q[0]]);
        const masses = comps(w => isC(f, w)), ix = new Map(units.map((u, i) => [u, i])), cnt = units.map(() => new Map());
        let c = 0, polar = 0; for (let w = 0; w < n; w++) { if (!isC(f, w)) continue; c++; if (Math.abs(xyz[3 * w + 2]) > Math.sin(60 * Math.PI / 180)) polar++; if (f.type[w] === CrustType.CRATON && ix.has(f.terrane[w])) { const m = cnt[ix.get(f.terrane[w])]; m.set(masses.id[w], (m.get(masses.id[w]) ?? 0) + 1); } }
        track.push({ t, mass: cnt.map(m => m.size ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : -1), contPct: +(100 * c * A / SPH).toFixed(1), polarLandPct: +(100 * polar / Math.max(1, c)).toFixed(1) });
    });
const f = last, T = Math.round(f.time), ev = f.events;

// today's continents (≥ 5 Mkm²) and their cratons
const lands = comps(w => isC(f, w)), big = lands.res.map((q, i) => [q, i]).filter(([q]) => q.length * A >= 5e6).sort((a, b) => b[0].length - a[0].length);
const contOfMass = new Map(big.map(([, i], k) => [i, k]));
const cratonsOf = big.map(() => []);
track.at(-1).mass.forEach((m, u) => { if (contOfMass.has(m)) cratonsOf[contOfMass.get(m)].push(u); });
const C = k => `C${k + 1}`, K = u => `K${u + 1}`;
const continents = big.map(([q], k) => ({ c: C(k), areaMkm2: +(q.length * A / 1e6).toFixed(1), centre: ll(q), cratons: cratonsOf[k].map(K) }));
// for each pair of today's continents: the spans of time they shared a landmass (any of their cratons)
const together = (fr, a, b) => cratonsOf[a].some(i => cratonsOf[b].some(j => fr.mass[i] >= 0 && fr.mass[i] === fr.mass[j]));
const pairs = [];
for (let a = 0; a < big.length; a++) for (let b = a + 1; b < big.length; b++) {
    const spans = []; let s = null;
    for (const fr of track) { const on = together(fr, a, b); if (on && s == null) s = fr.t; if (!on && s != null) { spans.push([s, fr.t]); s = null; } }
    if (s != null) spans.push([s, null]);
    const long = spans.filter(([x, y]) => (y ?? T) - x >= 20);
    pairs.push({ pair: `${C(a)}|${C(b)}`, spans: long, lastParted: long.length ? long.at(-1)[1] : null, apartMyr: long.length && long.at(-1)[1] != null ? T - long.at(-1)[1] : null });
}
// how long each continent has been alone (no other of today's continents on its landmass)
const alone = big.map((_, a) => { let since = null; for (let k = track.length - 1; k >= 0; k--) { const fr = track[k]; if (big.some((__, b) => b !== a && together(fr, a, b))) { since = track[k + 1]?.t ?? T; break; } } return { c: C(a), aloneSince: since, aloneMyr: since == null ? T : T - since }; });
// cratons that changed continent: started in one group and end up away from their old neighbours
// ── seas trapped by land: ocean crust today in pockets not joined to the world ocean, or with a narrow outlet ──
const oceanC = comps(w => f.owner[w] >= 0 && !isC(f, w)), world = oceanC.res.reduce((a, b) => (b.length > a.length ? b : a));
const pockets = oceanC.res.filter(q => q !== world && q.length * A >= 0.1e6).map(q => ({ areaMkm2: +(q.length * A / 1e6).toFixed(2), at: ll(q), oceanCrustPct: Math.round(100 * q.filter(w => f.type[w] === CrustType.OCEAN).length / q.length), ageMedianMyr: Math.round([...q.filter(w => f.type[w] === CrustType.OCEAN).map(w => f.time - f.formedAt[w])].sort((x, y) => x - y)[q.length >> 2] ?? 0) })).sort((a, b) => b.areaMkm2 - a.areaMkm2);
// ── the history in 100 Myr steps: rifts warm, collisions cool (the video's rule), flood basalts ──
const steps = []; for (let t = 0; t < T; t += 100) {
    const inn = e => e.time >= t && e.time < t + 100, cnt = k => ev.filter(e => e.kind === k && inn(e)).length;
    const rifts = cnt('rift'), cols = cnt('collision') + cnt('suture'), lips = ev.filter(e => e.kind === 'lip' && inn(e));
    const fr = track.find(x => x.t === t + 50) ?? track.find(x => x.t === t);
    steps.push({ from: t, to: t + 100, rifts, collisionsAndSutures: cols, tilt: rifts > cols ? 'aquece' : cols > rifts ? 'esfria' : 'neutro', lips: lips.length, bigLipMkm2: +Math.max(0, ...lips.map(e => e.data?.areaMkm2 ?? 0)).toFixed(1), masses: new Set(fr.mass.filter(m => m >= 0)).size, contPct: fr.contPct });
}
const cycle = ev.filter(e => e.kind === 'supercontinent' || e.kind === 'dispersed').map(e => ({ t: Math.round(e.time), kind: e.kind, share: +(e.data?.share ?? 0).toFixed(2), periodMyr: e.data?.periodMyr ? Math.round(e.data.periodMyr) : undefined }));
const crust = track.filter(x => x.t % 100 === 0 || x === track.at(-1)).map(x => [x.t, x.contPct, x.polarLandPct]);

const res = { seed: SEED, continents, pairs, alone, pockets, steps, cycle, crust, cycleNow: f.cycle ? { state: f.cycle.state, since: Math.round(f.cycle.since ?? 0), share: +(f.cycle.share ?? 0).toFixed(2), landmasses: f.cycle.landmasses } : null };
fs.writeFileSync(`${out}/log21.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
