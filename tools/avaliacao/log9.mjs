// Terra Aestas against Worldbuilder's Log 9 (tectonics overview): plates and crust, boundary types, the four orogenies,
// the supercontinent cycle, breakup by plumes and failed rifts, and the plate patterns of each continent's coasts.
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log9.mjs OUTDIR [DEEPDIR (deep.mjs output, for rivers)]
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, OrogenyType, CrustFlag } = await import(`${G}/tectonics/model/crust.js`);
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { Margin } = await import(`${G}/tectonics/measure.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out, deep] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz;
const EDGE = Math.PI * 6371 / Math.sqrt(n);
const hopsFor = km => Math.max(1, Math.round(km / EDGE));
const deg = r => r * 180 / Math.PI, latOf = w => deg(Math.asin(xyz[3 * w + 2])), lonOf = w => deg(Math.atan2(xyz[3 * w + 1], xyz[3 * w]));
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
function hops(src) { const d = new Int32Array(n).fill(1e9), q = []; for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } } return d; }
const centroid = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; };
const ll = v => [+deg(Math.asin(v[2])).toFixed(1), +deg(Math.atan2(v[1], v[0])).toFixed(1)];
const ang = (a, b) => +deg(Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))).toFixed(0);

// ── the history: the largest landmass at each supercontinent ──
const snaps = {};
const r = await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        const big = comps(w => isC(f, w)).res.sort((a, b) => b.length - a.length)[0];
        snaps[Math.round(f.time)] = { centre: centroid(big), areaMkm2: big.length * A / 1e6 };
        snaps.last = f;
    });
const f = snaps.last, T = f.time, events = f.events;
const supers = events.filter(e => e.kind === 'supercontinent').map(e => ({ t: Math.round(e.time), share: +e.data.share.toFixed(2), areaMkm2: +e.data.areaMkm2.toFixed(0), centre: ll(snaps[Math.round(e.time)].centre), up: e.data.up, periodMyr: Math.round(e.data.periodMyr) }));
const dispersals = events.filter(e => e.kind === 'dispersed').map(e => Math.round(e.time));
const cycle = { supers, dispersals, gapMyr: supers.length > 1 ? supers[1].t - supers[0].t : null,
    centreAngle: supers.length > 1 ? ang(snaps[supers[0].t].centre, snaps[supers[1].t].centre) : null,
    upwellingAngle: supers.length > 1 ? ang(supers[0].up, supers[1].up) : null,
    presentToS2: supers.length > 1 ? null : null };

// ── breakups: rifts and flood basalts around each ──
const rifts = events.filter(e => e.kind === 'rift').map(e => ({ t: +e.time.toFixed(0), cause: e.data?.cause, plume: e.data?.hotspot ?? null, lengthKm: Math.round(e.data?.lengthKm ?? 0), failedArmKm: Math.round(e.data?.failedArmKm ?? 0), weakKm: Math.round(e.data?.weakKm ?? 0) }));
const lips = events.filter(e => e.kind === 'lip').map(e => ({ t: +e.time.toFixed(0), onLand: !!e.data?.onLand, areaMkm2: +(e.data?.areaMkm2 ?? 0).toFixed(2), name: e.data?.name }));
const breakups = supers.map((s, i) => { const end = dispersals.find(d => d > s.t) ?? T; return { from: s.t, to: end,
    rifts: rifts.filter(x => x.t >= s.t && x.t <= end), lipsOnLand: lips.filter(x => x.onLand && x.t >= s.t - 50 && x.t <= end).length }; });

// ── plates and crust ──
const plates = f.plates.filter(p => p && p.alive && p.cells > 0).map(p => {
    const land = p.landCells / p.cells, c = p.centre, om = p.omega;
    // motion at the centre: ω × r, as a compass bearing
    const v = [om[1] * c[2] - om[2] * c[1], om[2] * c[0] - om[0] * c[2], om[0] * c[1] - om[1] * c[0]];
    const lat = Math.asin(c[2]), lon = Math.atan2(c[1], c[0]);
    const e = [-Math.sin(lon), Math.cos(lon), 0], nn = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    const bearing = (deg(Math.atan2(v[0] * e[0] + v[1] * e[1] + v[2] * e[2], v[0] * nn[0] + v[1] * nn[1] + v[2] * nn[2])) + 360) % 360;
    return { id: p.id, areaMkm2: +(p.cells * A / 1e6).toFixed(1), landShare: +land.toFixed(2), speedCmYr: +p.speedCmYr.toFixed(2), bearing: Math.round(bearing), centre: ll(c) };
}).filter(p => p.areaMkm2 >= 1).sort((a, b) => b.areaMkm2 - a.areaMkm2);
const compass = b => ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(b / 45) % 8];
plates.forEach(p => { p.toward = compass(p.bearing); });
let ocean = 0, oldest = 0; const ages = [];
for (let w = 0; w < n; w++) if (f.owner[w] >= 0 && f.type[w] === CrustType.OCEAN) { ocean++; const a = T - f.formedAt[w]; ages.push(a); oldest = Math.max(oldest, a); }
ages.sort((a, b) => a - b);
let cc = 0, cr = 0, ar = 0; for (let w = 0; w < n; w++) { if (f.type[w] === CrustType.CONTINENT) cc++; if (f.type[w] === CrustType.CRATON) cr++; if (f.type[w] === CrustType.ARC) ar++; }
const crust = { continentPct: +(100 * cc / (cc + cr + ar)).toFixed(1), cratonPct: +(100 * cr / (cc + cr + ar)).toFixed(1), arcPct: +(100 * ar / (cc + cr + ar)).toFixed(1),
    seafloorMedianMyr: Math.round(ages[ages.length >> 1]), seafloorOldestMyr: Math.round(oldest), seafloorOver200Pct: +(100 * ages.filter(a => a > 200).length / ages.length).toFixed(1), seafloorP99Myr: Math.round(ages[Math.floor(ages.length * 0.99)]) };
const contPlates = plates.filter(p => p.landShare >= 0.15), oceanPlates = plates.filter(p => p.landShare < 0.15);

// ── boundaries, by the video's subtypes ──
const dCont = hops(w => isC(f, w)), near = hopsFor(400);
const B = { oceanUnderContinent: 0, oceanUnderOcean: 0, collision: 0, ridgeOceanic: 0, riftContinental: 0, transformSea: 0, transformCoast: 0 };
for (let w = 0; w < n; w++) {
    const k = f.boundary[w];
    if (k === BoundaryKind.OVERRIDING) (dCont[w] <= near ? B.oceanUnderContinent++ : B.oceanUnderOcean++);
    else if (k === BoundaryKind.COLLISION) B.collision++;
    else if (k === BoundaryKind.RIDGE) (isC(f, w) ? B.riftContinental++ : B.ridgeOceanic++);
    else if (k === BoundaryKind.TRANSFORM) (dCont[w] <= 1 ? B.transformCoast++ : B.transformSea++);
}
const activeRiftLand = (() => { let a = 0; for (let w = 0; w < n; w++) if (isC(f, w) && f.oroType[w] === OrogenyType.RIFT && T - f.oroLast[w] <= 10) a++; return +(a * A / 1e6).toFixed(2); })();

// ── orogenies: today's belts by type, active or worn, and how wide ──
const ONAME = Object.fromEntries(Object.entries(OrogenyType).map(([k, v]) => [v, k]));
let contCells = 0; const belts = {};
for (let w = 0; w < n; w++) {
    if (!isC(f, w)) continue; contCells++;
    const t = f.oroType[w]; if (!t) continue;
    const b = belts[ONAME[t]] ??= { cells: 0, active: 0, ages: [] };
    b.cells++; const age = T - f.oroLast[w]; if (age <= 10) b.active++; b.ages.push(age);
}
for (const [k, b] of Object.entries(belts)) {
    const t = OrogenyType[k], { res } = comps(w => isC(f, w) && f.oroType[w] === t && T - f.oroLast[w] <= 10);
    // width of each active belt ≈ area / length, length ≈ half its outline
    const widths = res.filter(q => q.length >= 8).map(q => { let edge = 0; const inQ = new Set(q); for (const w of q) for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (!inQ.has(mesh.adjList[k])) edge++; return Math.round(q.length * A / (edge * EDGE / 2)); });
    b.ages.sort((a, c) => a - c);
    belts[k] = { landPct: +(100 * b.cells / contCells).toFixed(1), activePct: +(100 * b.active / contCells).toFixed(1), medianAgeMyr: Math.round(b.ages[b.ages.length >> 1]), activeBelts: widths.length, activeWidthKm: widths.sort((a, c) => a - c) };
}
let oldRoots = 0; for (let w = 0; w < n; w++) if (isC(f, w) && f.prevType[w] && f.prevType[w] !== OrogenyType.RIFT && T - f.prevLast[w] > 300) oldRoots++;

// ── continents: failed rifts and the plate patterns of their coasts ──
const masses = comps(w => isC(f, w)).res.sort((a, b) => b.length - a.length).filter(q => q.length * A >= 5e6);
let riv = null;
if (deep) { const W = 720, H = 360; riv = { W, H, dr: new Float32Array(fs.readFileSync(`${deep}/drain.f32`).buffer.slice(0)) }; }
const drainNear = (c, km) => {     // the largest drainage area (Mkm²) within km of a point, on deep.mjs's grid
    if (!riv) return null; let best = 0; const { W, H, dr } = riv, cosMax = Math.cos(km / 6371);
    for (let r0 = 0; r0 < H; r0++) { const la = Math.PI / 2 - (r0 + 0.5) / H * Math.PI; for (let c0 = 0; c0 < W; c0++) { const lo = (c0 + 0.5) / W * 2 * Math.PI - Math.PI; const d = Math.cos(la) * Math.cos(lo) * c[0] + Math.cos(la) * Math.sin(lo) * c[1] + Math.sin(la) * c[2]; if (d >= cosMax) best = Math.max(best, dr[r0 * W + c0]); } }
    return +(best / 1e6).toFixed(2);
};
const continents = masses.map((q, i) => {
    const inQ = new Set(q), pc = new Map(); for (const w of q) pc.set(f.owner[w], (pc.get(f.owner[w]) ?? 0) + 1);
    const plate = [...pc.entries()].sort((a, b) => b[1] - a[1])[0][0], P = plates.find(p => p.id === plate);
    const cnt = { lead: 0, leadActive: 0, trail: 0, trailPassive: 0, coast: 0, active: 0 };
    for (const w of q) { const m = f.margin[w]; if (!m) continue; cnt.coast++; const ty = m & Margin.TYPE; if (ty === Margin.ACTIVE) cnt.active++; if (m & Margin.LEADING) { cnt.lead++; if (ty === Margin.ACTIVE) cnt.leadActive++; } if (m & Margin.TRAILING) { cnt.trail++; if (ty === Margin.PASSIVE) cnt.trailPassive++; } }
    const failed = comps(w => inQ.has(w) && (f.flags[w] & CrustFlag.FAILED_RIFT)).res.filter(x => x.length >= 3).sort((a, b) => b.length - a.length)
        .map(x => { const c = centroid(x); return { centre: ll(c), cells: x.length, drainNearMkm2: drainNear(c, 300) }; });
    return { rank: i + 1, areaMkm2: +(q.length * A / 1e6).toFixed(1), centre: ll(centroid(q)), plate, plateSpeedCmYr: P?.speedCmYr, toward: P?.toward,
        coastActivePct: Math.round(100 * cnt.active / cnt.coast), leadingActivePct: cnt.lead ? Math.round(100 * cnt.leadActive / cnt.lead) : null, trailingPassivePct: cnt.trail ? Math.round(100 * cnt.trailPassive / cnt.trail) : null, failedRifts: failed };
});

const res = { seed: SEED, endMyr: Math.round(T), plates: { count: plates.length, continental: contPlates.length, contSpeed: contPlates.map(p => p.speedCmYr), oceanSpeed: oceanPlates.map(p => p.speedCmYr), list: plates }, crust,
    boundaryCells: B, activeRiftLandMkm2: activeRiftLand, belts, oldRootsPct: +(100 * oldRoots / contCells).toFixed(1), cycle, breakups, lipsTotal: lips.length, lipsOnLand: lips.filter(l => l.onLand).length, continents };
fs.writeFileSync(`${out}/log9.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
