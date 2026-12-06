// Terra Aestas against Worldbuilder's Log 17 (orogenies): the mountain belts on today's land by type, how long each
// stayed active, how high they stand by how long they have been quiet (active → ancient → old, flat by ~450 Myr), the
// old roots and the belts left by the supercontinents, trenches "from behind" (both plates the same way, the lower one
// faster) and rifts reopening sutures. Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log17.mjs OUTDIR
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, CrustFlag, OrogenyType } = await import(`${G}/tectonics/model/crust.js`);
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { surfaceVelocity } = await import(`${G}/tectonics/step/kinematics.js`);
const { CM_PER_YR_TO_RAD_PER_MYR } = await import(`${G}/tectonics/config.js`);
const { TERRAIN } = await import(`${G}/terrain/terrain-config.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371;
const EDGE = Math.PI * R / Math.sqrt(n);
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
const P = w => [xyz[3 * w], xyz[3 * w + 1], xyz[3 * w + 2]];
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const share = (a, ok) => a.length ? Math.round(100 * a.filter(ok).length / a.length) : null;
const NAME = Object.fromEntries(Object.entries(OrogenyType).map(([k, v]) => [v, k]));
const iso = root => (TERRAIN.isoMaxKm ?? 6) * (1 - Math.exp(-root / (TERRAIN.isoScaleKm ?? 30)));

let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => { last = f; });
const f = last, T = f.time, ev = f.events;
const land = []; for (let w = 0; w < n; w++) if (f.owner[w] >= 0 && isC(f, w)) land.push(w);
// the belt's relief, as the heights step reads it: evolved uplift + base + the root's isostatic lift (km, no sea)
const relief = w => Math.max(0, f.upliftKm[w]) + f.baseKm[w] + iso(f.rootKm[w]);

// ── A. belts on land by type ──
const types = {};
for (const w of land) { const t = f.oroType[w]; if (!t) continue; (types[NAME[t]] ??= []).push(w); }
const byType = Object.fromEntries(Object.entries(types).map(([k, ws]) => [k, {
    landPct: +(100 * ws.length / land.length).toFixed(1), activeNowPct: share(ws, w => T - f.oroLast[w] <= 10),
    activeSpanMedianMyr: Math.round(median(ws.map(w => f.oroLast[w] - f.oroStart[w]))), instantPct: share(ws, w => f.oroLast[w] - f.oroStart[w] <= 10), over50MyrPct: share(ws, w => f.oroLast[w] - f.oroStart[w] > 50),
    quietMedianMyr: Math.round(median(ws.map(w => T - f.oroLast[w]))), withOlderBeltPct: share(ws, w => f.prevType[w] !== 0) }]));
const beltLand = land.filter(w => f.oroType[w]);
const belts = { onBeltPct: Math.round(100 * beltLand.length / land.length), withOlderBeltPct: Math.round(100 * land.filter(w => f.prevType[w]).length / land.length), byType };

// ── B. relief by quiet time (collision belts: URAL + HIMALAYAN) ──
const bins = [[0, 10, 'ativo'], [10, 50, '10–50'], [50, 150, '50–150'], [150, 300, '150–300'], [300, 450, '300–450'], [450, 2000, '>450']];
const col = land.filter(w => f.oroType[w] === OrogenyType.URAL || f.oroType[w] === OrogenyType.HIMALAYAN);
const reliefByQuiet = bins.map(([a, b, k]) => { const ws = col.filter(w => T - f.oroLast[w] >= a && T - f.oroLast[w] < b); return { quietMyr: k, cells: ws.length, reliefMedianKm: ws.length ? +median(ws.map(relief)).toFixed(2) : null, reliefP90Km: ws.length ? +[...ws.map(relief)].sort((x, y) => x - y)[Math.floor(ws.length * 0.9)].toFixed(2) : null }; });
const noBelt = land.filter(w => !f.oroType[w] && !f.prevType[w]);
const plainReliefKm = +median(noBelt.map(relief)).toFixed(2);

// ── C. old roots: last active more than 450 Myr ago (the belt on top, or the one beneath) ──
const lastOf = w => Math.max(f.oroType[w] ? f.oroLast[w] : -1e9, f.prevType[w] ? f.prevLast[w] : -1e9);
const anyBelt = land.filter(w => f.oroType[w] || f.prevType[w]);
const oldTop = land.filter(w => f.oroType[w] && T - f.oroLast[w] > 450), oldUnder = land.filter(w => f.prevType[w] && T - f.prevLast[w] > 450);
const oldest = Math.min(...land.filter(w => f.oroType[w]).map(w => f.oroLast[w]), ...land.filter(w => f.prevType[w]).map(w => f.prevLast[w]));
const startedIn = (a, b) => land.filter(w => f.oroType[w] && f.oroStart[w] >= a && f.oroStart[w] < b).length;
const roots = { oldOnTopMkm2: +(oldTop.length * A / 1e6).toFixed(1), oldBeneathMkm2: +(oldUnder.length * A / 1e6).toFixed(1), oldAnyPctOfLand: Math.round(100 * land.filter(w => (f.oroType[w] && T - f.oroLast[w] > 450) || (f.prevType[w] && T - f.prevLast[w] > 450)).length / land.length),
    oldestLastActiveMyrAgo: Math.round(T - oldest), beltsStartedDuringS2AssemblyMkm2: +(startedIn(780, 1000) * A / 1e6).toFixed(1), beltsStartedBefore400Mkm2: +(startedIn(0, 400) * A / 1e6).toFixed(1),
    startHistogramMkm2: Array.from({ length: 12 }, (_, i) => [i * 100, +(startedIn(i * 100, i * 100 + 100) * A / 1e6).toFixed(1)]) };
const himalayan = land.filter(w => f.oroType[w] === OrogenyType.HIMALAYAN || f.prevType[w] === OrogenyType.HIMALAYAN);
const tallest = [...beltLand].sort((a, b) => relief(b) - relief(a)).slice(0, 1).map(w => ({ reliefKm: +relief(w).toFixed(2), type: NAME[f.oroType[w]], startedMyrAgo: Math.round(T - f.oroStart[w]), lastMyrAgo: Math.round(T - f.oroLast[w]), under: NAME[f.prevType[w]] }));

// ── D. trenches from behind ──
const vel = (p, v) => surfaceVelocity(f.plates[p].omega, v[0], v[1], v[2]).map(x => x / CM_PER_YR_TO_RAD_PER_MYR);
const kinds = { headOn: 0, behind: 0, reverse: 0 }, lowerSpd = { headOn: [], behind: [] }, upperSpd = { headOn: [], behind: [] }, behindPairs = new Map();
for (let w = 0; w < n; w++) {
    if (f.boundary[w] !== BoundaryKind.SUBDUCTING) continue;
    let up = -1; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (f.owner[b] >= 0 && f.owner[b] !== f.owner[w]) { up = b; break; } }
    if (up < 0) continue;
    const p = P(w), q = P(up), d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d);
    const vl = vel(f.owner[w], p), vu = vel(f.owner[up], p);
    const l = (vl[0] * d[0] + vl[1] * d[1] + vl[2] * d[2]) / L, u = (vu[0] * d[0] + vu[1] * d[1] + vu[2] * d[2]) / L;   // + = toward the upper plate's side
    if (l > 0 && u <= 0) { kinds.headOn++; lowerSpd.headOn.push(l); upperSpd.headOn.push(-u); }
    else if (l > 0 && u > 0) { kinds.behind++; lowerSpd.behind.push(l); upperSpd.behind.push(u); const k = `${f.owner[w]}→${f.owner[up]}${isC(f, up) ? ' (continente)' : ''}`; behindPairs.set(k, (behindPairs.get(k) ?? 0) + 1); }
    else kinds.reverse++;
}
const tot = kinds.headOn + kinds.behind + kinds.reverse;
const fromBehind = { headOnPct: Math.round(100 * kinds.headOn / tot), behindPct: Math.round(100 * kinds.behind / tot), reversePct: Math.round(100 * kinds.reverse / tot),
    headOn: { lowerCmYr: +median(lowerSpd.headOn).toFixed(1), upperTowardCmYr: +median(upperSpd.headOn).toFixed(1) }, behind: { lowerCmYr: +median(lowerSpd.behind).toFixed(1), upperAwayCmYr: +median(upperSpd.behind).toFixed(1) },
    biggestBehind: [...behindPairs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, c]) => [k, Math.round(c * EDGE)]) };

// ── E. rifts and sutures: do rifted margins and failed arms sit on old sutures more than land at large? ──
const has = (w, fl) => (f.flags[w] & fl) !== 0;
const nearFlag = (w, fl) => { if (has(w, fl)) return true; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (has(mesh.adjList[k], fl)) return true; return false; };
const riftMargin = land.filter(w => has(w, CrustFlag.RIFT_MARGIN)), failed = land.filter(w => has(w, CrustFlag.FAILED_RIFT));
const sutures = { sutureLandPct: share(land, w => has(w, CrustFlag.SUTURE)), landNearSuturePct: share(land, w => nearFlag(w, CrustFlag.SUTURE)),
    riftMarginNearSuturePct: share(riftMargin, w => nearFlag(w, CrustFlag.SUTURE)), failedArmNearSuturePct: share(failed, w => nearFlag(w, CrustFlag.SUTURE)),
    riftMarginMkm2: +(riftMargin.length * A / 1e6).toFixed(1), failedArmMkm2: +(failed.length * A / 1e6).toFixed(1),
    riftsWeakMedianPct: median(ev.filter(e => e.kind === 'rift' && e.data?.lengthKm).map(e => Math.round(100 * (e.data.weakKm ?? 0) / e.data.lengthKm))) };
// time between a suture and the next rift (any): how long welded land stays together before it breaks again
const sut = ev.filter(e => e.kind === 'suture').map(e => e.time), rifts = ev.filter(e => e.kind === 'rift').map(e => e.time);
sutures.myrFromSutureToNextRift = sut.map(t => { const r = rifts.find(x => x > t); return r == null ? null : Math.round(r - t); });

const res = { seed: SEED, belts, reliefByQuiet, plainReliefKm, roots, himalayanMkm2: +(himalayan.length * A / 1e6).toFixed(1), tallest, fromBehind, sutures,
    events: { slabFlat: ev.filter(e => e.kind === 'slab-flat').length, collisions: ev.filter(e => e.kind === 'collision').length, sutures: sut.length } };
fs.writeFileSync(`${out}/log17.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
