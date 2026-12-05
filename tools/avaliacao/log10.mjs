// Terra Aestas against Worldbuilder's Log 10 (the first supercontinent): its cratons, the crust around them, its size and
// shape, the rift that breaks it and the failed arms, plus the Log 9 recaps (a plume on a ridge; a plate born at a triple
// junction, ringed by ridges). Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log10.mjs OUTDIR
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, CrustFlag } = await import(`${G}/tectonics/model/crust.js`);
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371, SPH = 4 * Math.PI * R * R;
const EDGE = Math.PI * R / Math.sqrt(n);
const deg = r => r * 180 / Math.PI;
const P = w => [xyz[3 * w], xyz[3 * w + 1], xyz[3 * w + 2]];
const gc = (a, b) => R * Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res: res };
}
function hops(src) { const d = new Int32Array(n).fill(1e9), q = []; for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } } return d; }
const centroid = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; };
const ll = v => [+deg(Math.asin(v[2])).toFixed(1), +deg(Math.atan2(v[1], v[0])).toFixed(1)];
/** length = the longest span (two sweeps for the farthest pair), width = area / length */
function dims(q) { let a = q[0], b = a, best = 0; for (let s = 0; s < 2; s++) { const pa = P(a); best = 0; for (const w of q) { const d = gc(pa, P(w)); if (d > best) { best = d; b = w; } } a = b; } const area = q.length * A; return { lengthKm: Math.round(best + EDGE), widthKm: Math.round(area / (best + EDGE)), areaMkm2: +(area / 1e6).toFixed(2) }; }

const keep = {};
const want = new Set([0, 10, 20, 50, 100]);
const r = await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        const t = Math.round(f.time);
        if (want.has(t) && !keep[t]) keep[t] = { time: f.time, type: f.type.slice(), owner: f.owner.slice(), boundary: f.boundary.slice(), flags: f.flags.slice(), hotspots: f.hotspots, plates: f.plates };
        keep.last = f;
    });
const f0 = keep[0], fl = keep.last, T = fl.time;

// ── S1 and its cratons ──
const lands = comps(w => isC(f0, w)).res.sort((a, b) => b.length - a.length), S1 = lands[0];
const inS1 = new Uint8Array(n); for (const w of S1) inS1[w] = 1;
const cratons = comps(w => f0.type[w] === CrustType.CRATON).res.filter(q => q.length * A >= 0.1e6).sort((a, b) => b.length - a.length)
    .map((q, i) => ({ k: i, cells: q, centre: ll(centroid(q)), inS1: q.some(w => inS1[w]), ...dims(q) }));
let crCells = 0; for (const w of S1) if (f0.type[w] === CrustType.CRATON) crCells++;
// blocks: S1 split by the plates it rode at the start
const plateCells = new Map(); for (const w of S1) plateCells.set(f0.owner[w], (plateCells.get(f0.owner[w]) ?? 0) + 1);
const s1 = { areaMkm2: +(S1.length * A / 1e6).toFixed(1), surfacePct: +(100 * S1.length * A / SPH).toFixed(1), cratonPct: +(100 * crCells / S1.length).toFixed(1),
    centre: ll(centroid(S1)), ...(({ lengthKm, widthKm }) => ({ lengthKm, widthKm }))(dims(S1)), plates: plateCells.size, otherLandMkm2: +(lands.slice(1).reduce((s, q) => s + q.length, 0) * A / 1e6).toFixed(1) };

// ── the break: new ridges inside S1's crust by 10 and 20 Myr, their distance to cratons ──
const dCr0 = hops(w => f0.type[w] === CrustType.CRATON);
const breaks = [10, 20, 50].filter(t => keep[t]).map(t => {
    const f = keep[t], dCr = hops(w => f.type[w] === CrustType.CRATON);
    const rid = []; for (let w = 0; w < n; w++) if (f.boundary[w] === BoundaryKind.RIDGE && isC(f, w)) rid.push(w);
    const { res } = comps(w => f.boundary[w] === BoundaryKind.RIDGE && isC(f, w));
    const failed = comps(w => isC(f, w) && (f.flags[w] & CrustFlag.FAILED_RIFT)).res.filter(q => q.length >= 2);
    const onCraton = failed.filter(q => q.some(w => f.type[w] === CrustType.CRATON)).length;
    return { t, riftCells: rid.length, riftSegments: res.filter(q => q.length >= 3).length, riftKm: Math.round(rid.length * EDGE),
        minKmToCraton: rid.length ? Math.round(Math.min(...rid.map(w => dCr[w])) * EDGE) : null, onCraton: rid.filter(w => f.type[w] === CrustType.CRATON).length,
        failedArms: failed.length, failedArmKm: failed.map(q => Math.round(dims(q).lengthKm)).sort((a, b) => b - a), failedOnCraton: onCraton };
});
const ev = fl.events;
const firstRifts = ev.filter(e => e.kind === 'rift' && e.time <= 90).map(e => ({ t: +e.time.toFixed(0), cause: e.data?.cause, lengthKm: Math.round(e.data?.lengthKm ?? 0), failedArmKm: Math.round(e.data?.failedArmKm ?? 0), weakKm: Math.round(e.data?.weakKm ?? 0) }));
const plumesAtStart = (f0.hotspots ?? []).map(h => { const p = h.xyz; let best = 1e9, under = false; for (const w of S1) { const d = gc(p, P(w)); if (d < best) best = d; if (d < EDGE) under = true; } return { name: h.name, kmToS1: under ? 0 : Math.round(best) }; });
const lipsEarly = ev.filter(e => e.kind === 'lip' && e.time <= 90).map(e => ({ t: +e.time.toFixed(0), onLand: !!e.data?.onLand, areaMkm2: +(e.data?.areaMkm2 ?? 0).toFixed(2) }));

// ── Log 9 recaps on today's world ──
const ridge = []; for (let w = 0; w < n; w++) if (fl.boundary[w] === BoundaryKind.RIDGE) ridge.push(w);
const plumesNow = (fl.hotspots ?? []).map(h => { let best = 1e9; for (const w of ridge) best = Math.min(best, gc(h.xyz, P(w))); return { name: h.name, at: ll(h.xyz), kmToRidge: Math.round(best) }; }).sort((a, b) => a.kmToRidge - b.kmToRidge);
const trenchOf = new Map(), cellsOf = new Map();
for (let w = 0; w < n; w++) { const p = fl.owner[w]; if (p < 0) continue; cellsOf.set(p, (cellsOf.get(p) ?? 0) + 1); const k = fl.boundary[w]; if (k === BoundaryKind.SUBDUCTING || k === BoundaryKind.OVERRIDING) trenchOf.set(p, (trenchOf.get(p) ?? 0) + 1); }
const ringedByRidges = [...cellsOf.entries()].filter(([p, c]) => c * A >= 1e6 && !trenchOf.get(p)).map(([p, c]) => ({ plate: p, areaMkm2: +(c * A / 1e6).toFixed(1) }));

// ── where S1's cratons are today ──
const crNow = comps(w => fl.type[w] === CrustType.CRATON).res.filter(q => q.length * A >= 0.1e6).sort((a, b) => b.length - a.length).map(q => ({ centre: ll(centroid(q)), ...dims(q) }));
const landsNow = comps(w => isC(fl, w)).res.sort((a, b) => b.length - a.length).filter(q => q.length * A >= 5e6);
const contOf = new Int32Array(n).fill(0); landsNow.forEach((q, i) => { for (const w of q) contOf[w] = i + 1; });
const cratonsNow = comps(w => fl.type[w] === CrustType.CRATON).res.filter(q => q.length * A >= 0.1e6).map(q => { const c = new Map(); for (const w of q) c.set(contOf[w], (c.get(contOf[w]) ?? 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0]; });
const perContinent = {}; cratonsNow.forEach(c => { perContinent[`C${c}`] = (perContinent[`C${c}`] ?? 0) + 1; });

const res = { seed: SEED, cratons: cratons.map(({ cells, ...c }) => c), cratonCount: cratons.length, s1, breaks, firstRifts, plumesAtStart, lipsEarly,
    recap: { plumesNow, ringedByRidges }, cratonsToday: { count: crNow.length, perContinent, sizes: crNow.map(c => [c.lengthKm, c.widthKm, c.areaMkm2]) } };
fs.writeFileSync(`${out}/log10.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
