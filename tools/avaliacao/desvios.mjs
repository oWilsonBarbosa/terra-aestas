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

const series = [], widths = { LARAMIDE: [], HIMALAYAN: [], URAL: [], ANDEAN: [] }, reach = { LARAMIDE: [], HIMALAYAN: [], URAL: [], ANDEAN: [] }, inland = { LARAMIDE: [], HIMALAYAN: [], URAL: [], ANDEAN: [] };
let f = null, first = null; const t0 = Date.now();
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, fr => {
        f = fr; const t = Math.round(fr.time); if (!first) first = { contPct: 0 };
        let ocean = 0, o200 = 0, o300 = 0, y20 = 0, ageSum = 0, cont = 0, arc = 0;
        for (let w = 0; w < n; w++) { if (fr.owner[w] < 0) continue; if (isC(fr, w)) cont++; else if (fr.type[w] === CrustType.ARC) arc++;
            else if (fr.type[w] === CrustType.OCEAN && !fr.plates[fr.owner[w]]?.isBackground) { ocean++; const a = fr.time - fr.formedAt[w]; ageSum += a; if (a < 20) y20++; if (a > 200) o200++; if (a > 300) o300++; } }
        const micro = comps(w => isC(fr, w)).filter(q => q.length * A >= 0.3e6 && !q.some(w => fr.type[w] === CrustType.CRATON)).length;
        series.push({ t, contPct: 100 * cont * A / SPH, arcMkm2: arc * A / 1e6, over200Pct: 100 * o200 / Math.max(1, ocean), over300Pct: 100 * o300 / Math.max(1, ocean), micro, prodMkm2PerMyr: y20 * A / 20 / 1e6, oceanMkm2: ocean * A / 1e6, meanAgeMyr: ageSum / Math.max(1, ocean) });
        if (t % 50 === 0) for (let w = 0; w < n; w++) for (const k of Object.keys(reach)) if (isC(fr, w) && fr.oroType[w] === OrogenyType[k] && fr.time - fr.oroLast[w] <= 10 && fr.beltReach[w] > 0) { reach[k].push(fr.beltReach[w]); inland[k].push(fr.beltU[w] * fr.beltReach[w]); }
        if (t % 50 === 0) for (const k of Object.keys(widths)) for (const q of comps(w => isC(fr, w) && fr.oroType[w] === OrogenyType[k] && fr.time - fr.oroLast[w] <= 10)) if (q.length >= 8) widths[k].push(widthOf(q));
    });
const T = f.time, ev = f.events, S0 = series[0], S1 = series.at(-1);
const inits = ev.filter(e => e.kind === 'subduction-init').map(e => e.data.ageMyr);
const mean = k => series.reduce((s, x) => s + x[k], 0) / series.length;
// where today's old (>200 Myr) sea floor lies: how far from its own plate's continent (across its own plate), in a plate
// of what share of the planet, and how much of the sea is the passive background ocean the old-floor counts leave out
const where = (() => { const d = new Float64Array(n).fill(Infinity), q = []; for (let w = 0; w < n; w++) if (isC(f, w)) { d[w] = 0; q.push(w); }
    for (let i = 0; i < q.length; i++) { const a = q[i]; for (let k = mesh.adjOffset[a]; k < mesh.adjOffset[a + 1]; k++) { const b = mesh.adjList[k]; if (f.owner[b] === f.owner[a] && d[b] > d[a] + EDGE) { d[b] = d[a] + EDGE; q.push(b); } } }
    const e = new Float64Array(n).fill(Infinity), qe = []; for (let w = 0; w < n; w++) { if (f.owner[w] < 0) continue; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (f.owner[mesh.adjList[k]] !== f.owner[w]) { e[w] = 0; qe.push(w); break; } }
    for (let i = 0; i < qe.length; i++) { const a = qe[i]; for (let k = mesh.adjOffset[a]; k < mesh.adjOffset[a + 1]; k++) { const b = mesh.adjList[k]; if (f.owner[b] === f.owner[a] && e[b] > e[a] + EDGE) { e[b] = e[a] + EDGE; qe.push(b); } } }
    let apron = 0, passive = 0, open = 0, enclosed = 0;
    // the plate's ocean in pieces: a piece that never reaches the plate's edge is a sea enclosed by the plate's own land
    const seaOf = w => f.owner[w] >= 0 && !isC(f, w) && f.type[w] !== CrustType.ARC;
    const piece = new Int32Array(n).fill(-1), reaches = []; for (let s0 = 0; s0 < n; s0++) { if (!seaOf(s0) || piece[s0] >= 0) continue; const q = [s0]; piece[s0] = reaches.length; let r = false;
        for (let i = 0; i < q.length; i++) { const a = q[i]; if (e[a] === 0) r = true; for (let k = mesh.adjOffset[a]; k < mesh.adjOffset[a + 1]; k++) { const b = mesh.adjList[k]; if (piece[b] < 0 && seaOf(b) && f.owner[b] === f.owner[a]) { piece[b] = reaches.length; q.push(b); } } } reaches.push(r); }
    const share = new Map(); for (let w = 0; w < n; w++) if (f.owner[w] >= 0) share.set(f.owner[w], (share.get(f.owner[w]) ?? 0) + 1 / n);
    let old = 0, near500 = 0, near1500 = 0, noCont = 0, giant = 0, bg = 0, sea = 0, edge = 0;
    for (let w = 0; w < n; w++) { if (f.owner[w] < 0 || isC(f, w) || f.type[w] !== CrustType.OCEAN) continue; sea++; if (f.plates[f.owner[w]]?.isBackground) { bg++; continue; }
        if (T - f.formedAt[w] <= 200) continue; old++; if (!reaches[piece[w]]) enclosed++; if (d[w] <= 450 && e[w] <= 450 && d[w] + e[w] <= 600) apron++; else if (d[w] <= 1500) passive++; else open++; if (d[w] <= 500) near500++; if (d[w] <= 1500) near1500++; if (d[w] === Infinity) noCont++; if (share.get(f.owner[w]) >= 0.25) giant++;
        for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (f.owner[mesh.adjList[k]] !== f.owner[w]) { edge++; break; } }
    const pc = x => +(100 * x / Math.max(1, old)).toFixed(1);
    return { oldCells: old, enclosedSeaPct: pc(enclosed), apronPct: pc(apron), passiveMarginPct: pc(passive), openOceanPct: pc(open), within500KmOfOwnContinentPct: pc(near500), within1500KmPct: pc(near1500), inPlateWithoutContinentPct: pc(noCont), inGiantPlatePct: pc(giant), onPlateEdgePct: pc(edge), backgroundShareOfSeaPct: +(100 * bg / Math.max(1, sea)).toFixed(1) }; })();
const res = { seed: SEED, cfg: CFG, secs: Math.round((Date.now() - t0) / 1000), endMyr: Math.round(T),
    d5: { over200NowPct: +S1.over200Pct.toFixed(1), over300NowPct: +S1.over300Pct.toFixed(1), over200MeanPct: +mean('over200Pct').toFixed(1), trenchInits: inits.length, trenchInitAgeMedianMyr: Math.round(median(inits) ?? 0), meanAgeNowMyr: Math.round(S1.meanAgeMyr), meanAgeMeanMyr: Math.round(mean('meanAgeMyr')), prodMkm2PerMyr: +mean('prodMkm2PerMyr').toFixed(2), oceanMkm2: Math.round(mean('oceanMkm2')), oldFloor: where },
    d2: Object.fromEntries(Object.entries(widths).map(([k, a]) => [k, { belts: a.length, medianKm: Math.round(median(a) ?? 0), p90Km: Math.round([...a].sort((x, y) => x - y)[Math.floor(0.9 * a.length)] ?? 0), reachMedianKm: Math.round(median(reach[k]) ?? 0), inlandP90Km: Math.round([...inland[k]].sort((x, y) => x - y)[Math.floor(0.9 * inland[k].length)] ?? 0), inlandMaxKm: Math.round(Math.max(0, ...inland[k])) }])),
    d9: { contStartPct: +S0.contPct.toFixed(1), contEndPct: +S1.contPct.toFixed(1), growthKm2PerMyr: Math.round((S1.contPct - S0.contPct) / 100 * SPH / T), arcNowMkm2: +S1.arcMkm2.toFixed(1), arcMeanMkm2: +mean('arcMkm2').toFixed(1) },
    d7: { microMax: Math.max(...series.map(s => s.micro)), microMean: +mean('micro').toFixed(2), framesWithMicroPct: Math.round(100 * series.filter(s => s.micro > 0).length / series.length), microNow: S1.micro },
    cycle: ev.filter(e => e.kind === 'supercontinent' || e.kind === 'dispersed').map(e => [e.kind[0], Math.round(e.time)]),
    events: Object.fromEntries(['rift', 'collision', 'suture', 'subduction-init', 'slab-flat', 'backarc-open', 'dock', 'arc-collapse', 'fragment', 'microplate'].map(k => [k, ev.filter(e => e.kind === k).length])) };
fs.writeFileSync(out, JSON.stringify(res, null, 1));
if (globalThis.__fd) console.error("founder", JSON.stringify(globalThis.__fd));
console.log(JSON.stringify(res));
