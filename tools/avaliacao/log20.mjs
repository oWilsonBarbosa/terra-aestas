// Terra Aestas against Worldbuilder's Log 20 (plates as topologies): today's plate boundaries split into ridge, trench
// and transform sections between triple junctions, whether the plates tile the sphere, and how the plates grow and
// shrink — the count of plates through the history, their life spans, and each of today's plates' area over the last
// 100 Myr. Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log20.mjs OUTDIR
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, R = 6371, SPH = 4 * Math.PI * R * R;
const EDGE = Math.PI * R / Math.sqrt(n);
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

const series = [];          // per frame: t, living plates, area per plate
let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f; const t = Math.round(f.time);
        const area = new Map(); let free = 0; for (let w = 0; w < n; w++) { const p = f.owner[w]; if (p < 0) { free++; continue; } area.set(p, (area.get(p) ?? 0) + 1); }
        series.push({ t, plates: [...area.keys()].filter(p => !f.plates[p]?.isBackground && area.get(p) * A >= 0.5e6).length, area: Object.fromEntries([...area.entries()].map(([p, c]) => [p, +(c * A / 1e6).toFixed(1)])), freePct: +(100 * free / n).toFixed(2), overlapPct: +(100 * f.overlap.filter(x => x > 0).length / n).toFixed(2) });
    });
const f = last, T = Math.round(f.time);

// ── A. the boundary graph today: an edge between two cells of different plates belongs to the pair (a,b); a cell whose
// neighbourhood holds three or more plates is a triple junction (clustered within one cell) ──
const pairKind = new Map(), pairCells = new Map();
for (let w = 0; w < n; w++) { const p = f.owner[w]; if (p < 0) continue; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k], q = f.owner[b]; if (q < 0 || q <= p) continue;
    const key = `${p}|${q}`; const c = pairCells.get(key) ?? { ridge: 0, trench: 0, transform: 0, collision: 0, other: 0 };
    const kind = [f.boundary[w], f.boundary[b]].includes(BoundaryKind.RIDGE) ? 'ridge' : [f.boundary[w], f.boundary[b]].some(x => x === BoundaryKind.SUBDUCTING || x === BoundaryKind.OVERRIDING) ? 'trench' : [f.boundary[w], f.boundary[b]].includes(BoundaryKind.TRANSFORM) ? 'transform' : [f.boundary[w], f.boundary[b]].includes(BoundaryKind.COLLISION) ? 'collision' : 'other';
    c[kind]++; pairCells.set(key, c); } }
const pairs = [...pairCells.entries()].map(([k, c]) => { const tot = Object.values(c).reduce((s, x) => s + x, 0); const main = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; return { pair: k, km: Math.round(tot * EDGE * 0.6), main, mix: Object.fromEntries(Object.entries(c).filter(([, x]) => x).map(([kk, x]) => [kk, Math.round(100 * x / tot)])) }; }).sort((a, b) => b.km - a.km);
// junctions: cells touching ≥3 plates, clustered
const jn = new Uint8Array(n); for (let w = 0; w < n; w++) { if (f.owner[w] < 0) continue; const s = new Set([f.owner[w]]); for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const q = f.owner[mesh.adjList[k]]; if (q >= 0) s.add(q); } if (s.size >= 3) jn[w] = 1; }
let junctions = 0; { const seen = new Uint8Array(n); for (let w = 0; w < n; w++) { if (!jn[w] || seen[w]) continue; junctions++; const q = [w]; seen[w] = 1; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (jn[b] && !seen[b]) { seen[b] = 1; q.push(b); } } } }
// lengths by kind, from the cells marked on each side
const kindKm = k => Math.round([...Array(n).keys()].filter(w => f.boundary[w] === k).length * EDGE);
const graph = { plates: series.at(-1).plates, platePairs: pairs.length, tripleJunctions: junctions, ridgeKm: kindKm(BoundaryKind.RIDGE), trenchKm: kindKm(BoundaryKind.SUBDUCTING), transformKm: kindKm(BoundaryKind.TRANSFORM), collisionKm: kindKm(BoundaryKind.COLLISION),
    byMain: Object.fromEntries(['ridge', 'trench', 'transform', 'collision', 'other'].map(k => [k, pairs.filter(p => p.main === k).length])), pairs: pairs.slice(0, 40),
    tiling: { uncoveredPctNow: series.at(-1).freePct, uncoveredMaxPct: Math.max(...series.map(s => s.freePct)), claimedTwicePctNow: series.at(-1).overlapPct, claimedTwiceMedianPct: median(series.map(s => s.overlapPct)) } };

// ── B. plates through time ──
const counts = series.filter(s => s.t % 50 === 0 || s === series.at(-1)).map(s => [s.t, s.plates]);
const life = new Map(); for (const s of series) for (const [p, a] of Object.entries(s.area)) { if (a < 0.5 || f.plates[p]?.isBackground) continue; const l = life.get(p) ?? { first: s.t, last: s.t, max: 0 }; l.last = s.t; l.max = Math.max(l.max, a); life.set(p, l); }
const ended = [...life.values()].filter(l => l.last < T);
const lives = { total: life.size, ended: ended.length, lifeMedianMyr: median(ended.map(l => l.last - l.first)), lifeMaxMyr: Math.max(...ended.map(l => l.last - l.first)), alive: life.size - ended.length };
// today's plates over the last 100 Myr
const now = series.at(-1), past = t => series.find(s => s.t === T - t);
const growth = Object.entries(now.area).filter(([p, a]) => a >= 1 && !f.plates[p]?.isBackground).map(([p, a]) => ({ plate: +p, nowMkm2: a, ...Object.fromEntries([20, 40, 60, 100].map(t => [`ago${t}`, past(t)?.area[p] ?? null])), bornAt: life.get(p)?.first,
    rateMkm2PerMyr: past(40)?.area[p] != null ? +((a - past(40).area[p]) / 40).toFixed(2) : null })).sort((a, b) => b.nowMkm2 - a.nowMkm2);

const res = { seed: SEED, graph, counts, lives, growth };
fs.writeFileSync(`${out}/log20.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, graph: { ...graph, pairs: graph.pairs.slice(0, 12) } }, null, 1));
