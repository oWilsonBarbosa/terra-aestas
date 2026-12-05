// Terra Aestas against Worldbuilder's Log 16 (continental collisions): the arc rule (accreted area = arc length × age ÷ 2),
// every meeting of craton groups and how fast they closed, land and cratons overlapping, whether united cratons move as
// one, the prolonged collisions (sutures), whether trenches are fed by ridges (the area budget), and the next collisions
// with today's plate motions. Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log16.mjs OUTDIR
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
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371;
const EDGE = Math.PI * R / Math.sqrt(n);
const deg = r => r * 180 / Math.PI;
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
const P = w => [xyz[3 * w], xyz[3 * w + 1], xyz[3 * w + 2]];
const ll = v => [+deg(Math.asin(v[2])).toFixed(1), +deg(Math.atan2(v[1], v[0])).toFixed(1)];
const gc = (a, b) => R * Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
const centroid = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; };
/** longest span of a set of cells (two sweeps) */
function span(q) { let a = q[0], b = a, best = 0; for (let s = 0; s < 2; s++) { const pa = P(a); best = 0; for (const w of q) { const d = gc(pa, P(w)); if (d > best) { best = d; b = w; } } a = b; } return best + EDGE; }
/** a point turned by a plate's Euler vector (rad/Myr) for t Myr */
function turn(p, om, t) { const L = Math.hypot(...om); if (!L) return p; const k = om.map(x => x / L), th = L * t, c = Math.cos(th), s = Math.sin(th), d = k[0] * p[0] + k[1] * p[1] + k[2] * p[2];
    const x = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]]; return [0, 1, 2].map(i => p[i] * c + x[i] * s + k[i] * d * (1 - c)); }

let units = null; const track = []; let last = null; const budget = [];
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f; const t = Math.round(f.time);
        if (!units) units = comps(w => f.type[w] === CrustType.CRATON).res.filter(q => q.length * A >= 0.1e6).sort((a, b) => b.length - a.length).map(q => f.terrane[q[0]]);
        const masses = comps(w => isC(f, w)), ix = new Map(units.map((u, i) => [u, i])), byU = units.map(() => []);
        let landOver = 0, cratonOver = 0;
        for (let w = 0; w < n; w++) { if (f.overlap[w] === 2) { landOver++; if (f.type[w] === CrustType.CRATON) cratonOver++; } if (f.type[w] === CrustType.CRATON && ix.has(f.terrane[w])) byU[ix.get(f.terrane[w])].push(w); }
        track.push({ t, landOverMkm2: landOver * A / 1e6, cratonOverMkm2: cratonOver * A / 1e6, u: byU.map(q => { if (!q.length) return null; const mc = new Map(); for (const w of q) mc.set(masses.id[w], (mc.get(masses.id[w]) ?? 0) + 1); return { c: centroid(q), mass: [...mc.entries()].sort((a, b) => b[1] - a[1])[0][0] }; }) });
        budget.push({ t, ...f.budget });
    });
const f = last, T = Math.round(f.time), ev = f.events, K = i => `K${i + 1}`;

// ── A. the arc rule on today's arcs ──
const contD = (() => { const d = new Int32Array(n).fill(1e9), q = []; for (let w = 0; w < n; w++) if (isC(f, w)) { d[w] = 0; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } } return d; })();
const arcs = comps(w => f.type[w] === CrustType.ARC).res.filter(q => q.length * A >= 0.03e6).map(q => {
    const L = span(q), age = median(q.map(w => f.time - f.formedAt[w])), area = q.length * A;
    return { at: ll(centroid(q)), lengthKm: Math.round(L), ageMyr: Math.round(age), areaMkm2: +(area / 1e6).toFixed(2), ruleMkm2: +(L * age / 2 / 1e6).toFixed(3), ratio: +(area / (L * age / 2)).toFixed(1), widthKm: Math.round(area / L), ruleWidthKm: Math.round(age / 2), kmToLand: Math.round(contD[q[0]] * EDGE) };
}).sort((a, b) => b.areaMkm2 - a.areaMkm2);
const arcRule = { arcs: arcs.length, totalKm: arcs.reduce((s, a) => s + a.lengthKm, 0), areaMkm2: +arcs.reduce((s, a) => s + a.areaMkm2, 0).toFixed(1), ruleMkm2: +arcs.reduce((s, a) => s + a.ruleMkm2, 0).toFixed(1), ratioMedian: median(arcs.map(a => a.ratio)), biggest: arcs.slice(0, 6) };

// ── B. meetings: two craton groups become one landmass ──
const groupsOf = fr => { const g = new Map(); fr.u.forEach((x, i) => { if (x) g.set(x.mass, [...(g.get(x.mass) ?? []), i]); }); return [...g.values()]; };
const meetings = [];
for (let k = 1; k < track.length; k++) {
    const prev = track[k - 1], cur = track[k];
    for (const g of groupsOf(cur)) {
        const before = new Map(); for (const i of g) { const p = prev.u[i]; if (p) before.set(p.mass, [...(before.get(p.mass) ?? []), i]); }
        if (before.size < 2) continue;
        const parts = [...before.values()].sort((a, b) => b.length - a.length);
        // the nearest pair of cratons across the first two parts, and how fast they closed over the 30 Myr before
        let best = null; for (const i of parts[0]) for (const j of parts[1]) { const d = gc(cur.u[i].c, cur.u[j].c); if (!best || d < best.d) best = { i, j, d }; }
        const back = track[Math.max(0, k - 3)];
        const d0 = back.u[best.i] && back.u[best.j] ? gc(back.u[best.i].c, back.u[best.j].c) : null;
        meetings.push({ t: cur.t, a: parts[0].map(K), b: parts[1].map(K), more: parts.length - 2, cratonGapKm: Math.round(best.d), closingCmYr: d0 == null ? null : +((d0 - best.d) / (cur.t - back.t) / 10).toFixed(1) });
    }
}
// only meetings that last 30 Myr or more (a landmass that touches and parts at once is a graze)
const lasting = meetings.filter(m => { const i = units.findIndex((_, k) => K(k) === m.a[0]), j = units.findIndex((_, k) => K(k) === m.b[0]); return track.filter(fr => fr.t >= m.t && fr.t <= m.t + 30).every(fr => fr.u[i] && fr.u[j] && fr.u[i].mass === fr.u[j].mass); });

// ── C. overlap of land on land, and of cratons ──
const peak = track.reduce((b, fr) => fr.landOverMkm2 > b.landOverMkm2 ? fr : b, track[0]);
const crPeak = track.reduce((b, fr) => fr.cratonOverMkm2 > b.cratonOverMkm2 ? fr : b, track[0]);
const overlap = { landPeakMkm2: +peak.landOverMkm2.toFixed(2), landPeakAt: peak.t, landMedianMkm2: +median(track.map(fr => fr.landOverMkm2)).toFixed(2), cratonPeakMkm2: +crPeak.cratonOverMkm2.toFixed(2), cratonPeakAt: crPeak.t, framesWithCratonOver: track.filter(fr => fr.cratonOverMkm2 > 0).length, frames: track.length, nowLandMkm2: +track.at(-1).landOverMkm2.toFixed(2) };

// ── D. united cratons: does the gap between them stay put while they share a landmass? ──
const rigid = [];
for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
    let run = [];
    const flush = () => { if (run.length >= 6) { const ds = run.map(fr => gc(fr.u[i].c, fr.u[j].c)); rigid.push({ pair: `${K(i)}|${K(j)}`, from: run[0].t, to: run.at(-1).t, driftKm: Math.round(Math.max(...ds) - Math.min(...ds)), startKm: Math.round(ds[0]) }); } run = []; };
    for (const fr of track) { if (fr.u[i] && fr.u[j] && fr.u[i].mass === fr.u[j].mass) run.push(fr); else flush(); }
    flush();
}
const inS = (r, a, b) => r.from < b && r.to > a;
const rigidity = { pairsTogether50: rigid.length, driftMedianKm: median(rigid.map(r => r.driftKm)), driftMaxKm: Math.max(...rigid.map(r => r.driftKm)),
    S1: { median: median(rigid.filter(r => inS(r, 0, 90)).map(r => r.driftKm)), max: Math.max(...rigid.filter(r => inS(r, 0, 90)).map(r => r.driftKm)) },
    S2: { median: median(rigid.filter(r => inS(r, 990, 1130)).map(r => r.driftKm)), max: Math.max(...rigid.filter(r => inS(r, 990, 1130)).map(r => r.driftKm)) },
    largest: rigid.sort((a, b) => b.driftKm - a.driftKm).slice(0, 6) };

// ── E. prolonged collisions: the sutures ──
const sutures = ev.filter(e => e.kind === 'suture').map(e => ({ t: +e.time.toFixed(0), afterMyr: Math.round(e.data.afterMyr), frontKm: Math.round(e.data.frontKm), shorteningKm: Math.round(e.data.shorteningKm), maxIndentKm: Math.round(e.data.maxIndentKm), gapMkm2: +(e.data.gapKm2 / 1e6).toFixed(2), why: e.data.why }));
const collisions = ev.filter(e => e.kind === 'collision').length;

// ── F. are trenches fed? the area budget over the last 100 Myr, and plates without a ridge ──
const b0 = budget.find(b => b.t === T - 100), b1 = budget.at(-1);
const feed = { createdMkm2PerMyr: +((b1.created - b0.created) * A / 1e6 / (b1.t - b0.t)).toFixed(2), consumedMkm2PerMyr: +((b1.consumed - b0.consumed) * A / 1e6 / (b1.t - b0.t)).toFixed(2) };
const ridgeOf = new Map(), trenchOf = new Map(), cellsOf = new Map();
for (let w = 0; w < n; w++) { const p = f.owner[w]; if (p < 0) continue; cellsOf.set(p, (cellsOf.get(p) ?? 0) + 1); if (f.boundary[w] === BoundaryKind.RIDGE) ridgeOf.set(p, 1); if (f.boundary[w] === BoundaryKind.SUBDUCTING) trenchOf.set(p, 1); }
feed.platesWithTrenchNoRidge = [...trenchOf.keys()].filter(p => !ridgeOf.has(p) && cellsOf.get(p) * A >= 1e6);

// ── G. the next collisions: every continental cell turned with its plate's Euler vector ──
const lands = comps(w => isC(f, w)).res.filter(q => q.length * A >= 5e6).sort((a, b) => b.length - a.length);
const edge = lands.map(q => { const inQ = new Set(q); return q.filter(w => { for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (!inQ.has(mesh.adjList[k])) return true; return false; }); });
const next = [];
for (let a = 0; a < lands.length; a++) for (let b = a + 1; b < lands.length; b++) {
    const series = [];
    for (let t = 0; t <= 150; t += 5) {
        const pa = edge[a].map(w => turn(P(w), f.plates[f.owner[w]].omega, t)), pb = edge[b].map(w => turn(P(w), f.plates[f.owner[w]].omega, t));
        let best = 1e9, at = null; for (const x of pa) for (const y of pb) { const d = gc(x, y); if (d < best) { best = d; at = x; } }
        series.push({ t, km: Math.round(best), at: ll(at) });
    }
    const meet = series.find(s => s.km <= 150);
    next.push({ pair: `C${a + 1}|C${b + 1}`, nowKm: series[0].km, meetsInMyr: meet?.t ?? null, at: meet?.at ?? null, minKm: Math.min(...series.map(s => s.km)), minAt: series.reduce((x, y) => y.km < x.km ? y : x).t, at150Km: series.at(-1).km });
}

const res = { seed: SEED, arcRule, meetings: lasting, allMeetings: meetings.length, overlap, rigidity, collisions, sutures, feed, next };
fs.writeFileSync(`${out}/log16.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
