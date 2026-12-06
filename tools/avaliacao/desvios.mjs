// The generator's worst deviations from the Worldbuilding Pasta (Part Va), measured on one seed's whole history, to try
// fixes against a baseline: old seafloor and late trenches (deviation 5), narrow Laramide / Himalayan belts (2), arcs and
// how fast continents grow (9), microcontinents (7). CFG='{"key":value,…}' overrides the generator's TECTONICS config for
// this run (nested groups like belts are merged one level deep). Usage:
//   OROGEN=../planet_heightmap_generation SEED=9001 [CFG='{…}'] node tools/avaliacao/desvios.mjs OUT.json
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, OrogenyType } = await import(`${G}/tectonics/model/crust.js`);
const { TECTONICS } = await import(`${G}/tectonics/config.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13), CFG = JSON.parse(process.env.CFG ?? '{}');
for (const [k, v] of Object.entries(CFG)) TECTONICS[k] = v && typeof v === 'object' && !Array.isArray(v) && TECTONICS[k] && typeof TECTONICS[k] === 'object' ? { ...TECTONICS[k], ...Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk, vv && typeof vv === 'object' && !Array.isArray(vv) ? { ...TECTONICS[k][kk], ...vv } : vv])) } : v;
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, R = 6371, SPH = 4 * Math.PI * R * R, EDGE = Math.PI * R / Math.sqrt(n);
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const isC = (f, w) => f.owner[w] >= 0 && (f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON);
function comps(inSet) { const id = new Int32Array(n).fill(-1), res = []; for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); } return res; }
const widthOf = q => { let edge = 0; const inQ = new Set(q); for (const w of q) for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (!inQ.has(mesh.adjList[k])) edge++; return q.length * A / (edge * EDGE / 2); };

const series = [], widths = { LARAMIDE: [], HIMALAYAN: [], URAL: [], ANDEAN: [] };
let f = null, first = null; const t0 = Date.now();
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, fr => {
        f = fr; const t = Math.round(fr.time); if (!first) first = { contPct: 0 };
        let ocean = 0, o200 = 0, o300 = 0, cont = 0, arc = 0;
        for (let w = 0; w < n; w++) { if (fr.owner[w] < 0) continue; if (isC(fr, w)) cont++; else if (fr.type[w] === CrustType.ARC) arc++;
            else if (fr.type[w] === CrustType.OCEAN && !fr.plates[fr.owner[w]]?.isBackground) { ocean++; const a = fr.time - fr.formedAt[w]; if (a > 200) o200++; if (a > 300) o300++; } }
        const micro = comps(w => isC(fr, w)).filter(q => q.length * A >= 0.3e6 && !q.some(w => fr.type[w] === CrustType.CRATON)).length;
        series.push({ t, contPct: 100 * cont * A / SPH, arcMkm2: arc * A / 1e6, over200Pct: 100 * o200 / Math.max(1, ocean), over300Pct: 100 * o300 / Math.max(1, ocean), micro });
        if (t % 50 === 0) for (const k of Object.keys(widths)) for (const q of comps(w => isC(fr, w) && fr.oroType[w] === OrogenyType[k] && fr.time - fr.oroLast[w] <= 10)) if (q.length >= 8) widths[k].push(widthOf(q));
    });
const T = f.time, ev = f.events, S0 = series[0], S1 = series.at(-1);
const inits = ev.filter(e => e.kind === 'subduction-init').map(e => e.data.ageMyr);
const mean = k => series.reduce((s, x) => s + x[k], 0) / series.length;
const res = { seed: SEED, cfg: CFG, secs: Math.round((Date.now() - t0) / 1000), endMyr: Math.round(T),
    d5: { over200NowPct: +S1.over200Pct.toFixed(1), over300NowPct: +S1.over300Pct.toFixed(1), over200MeanPct: +mean('over200Pct').toFixed(1), trenchInits: inits.length, trenchInitAgeMedianMyr: Math.round(median(inits) ?? 0) },
    d2: Object.fromEntries(Object.entries(widths).map(([k, a]) => [k, { belts: a.length, medianKm: Math.round(median(a) ?? 0), p90Km: Math.round([...a].sort((x, y) => x - y)[Math.floor(0.9 * a.length)] ?? 0) }])),
    d9: { contStartPct: +S0.contPct.toFixed(1), contEndPct: +S1.contPct.toFixed(1), growthKm2PerMyr: Math.round((S1.contPct - S0.contPct) / 100 * SPH / T), arcNowMkm2: +S1.arcMkm2.toFixed(1), arcMeanMkm2: +mean('arcMkm2').toFixed(1) },
    d7: { microMax: Math.max(...series.map(s => s.micro)), microMean: +mean('micro').toFixed(2), framesWithMicroPct: Math.round(100 * series.filter(s => s.micro > 0).length / series.length), microNow: S1.micro },
    cycle: ev.filter(e => e.kind === 'supercontinent' || e.kind === 'dispersed').map(e => [e.kind[0], Math.round(e.time)]),
    events: Object.fromEntries(['rift', 'collision', 'suture', 'subduction-init', 'slab-flat', 'backarc-open', 'dock', 'arc-collapse', 'fragment', 'microplate'].map(k => [k, ev.filter(e => e.kind === k).length])) };
fs.writeFileSync(out, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res));
