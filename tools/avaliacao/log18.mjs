// Terra Aestas against Worldbuilder's Log 18 (large igneous provinces and hotspots): how often flood basalts come, how
// big, whether they sit on rifts and supercontinent breakups, what is left of them on land and how worn; hotspots' life
// spans, where they rise (the supercontinent's middle or its antipode, rifts, ridges, near a flood basalt) and whether
// their tracks age with distance as the plate's speed predicts.
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log18.mjs OUTDIR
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
const { speedCmYrAt } = await import(`${G}/tectonics/step/kinematics.js`);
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
const nearestCell = p => { let best = 0, bd = -2; for (let w = 0; w < n; w++) { const d = xyz[3 * w] * p[0] + xyz[3 * w + 1] * p[1] + xyz[3 * w + 2] * p[2]; if (d > bd) { bd = d; best = w; } } return best; };
function hops(src) { const d = new Int32Array(n).fill(1e9), q = []; for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } } return d; }

const born = new Map();   // hotspot id → where and in what world it rose
let last = null, prevIds = new Set();
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f;
        const fresh = (f.hotspots ?? []).filter(h => !born.has(h.id));
        if (fresh.length) {
            const dRidge = hops(w => f.boundary[w] === BoundaryKind.RIDGE), dLand = hops(w => isC(f, w));
            for (const h of fresh) {
                const w = nearestCell(h.xyz), up = f.cycle?.up, down = f.cycle?.down;
                born.set(h.id, { id: h.id, name: h.name, t: Math.round(f.time), at: ll(h.xyz), kmToRidge: Math.round(dRidge[w] * EDGE), onLand: isC(f, w), kmToLand: Math.round(dLand[w] * EDGE),
                    degFromUpwelling: up ? Math.round(deg(Math.acos(Math.max(-1, Math.min(1, h.xyz[0] * up[0] + h.xyz[1] * up[1] + h.xyz[2] * up[2]))))) : null, cycle: f.cycle?.state ?? null });
            }
        }
    });
const f = last, T = Math.round(f.time), ev = f.events;

// ── A. flood basalts ──
const lips = ev.filter(e => e.kind === 'lip').map(e => ({ t: +e.time.toFixed(0), onLand: !!e.data?.onLand, areaMkm2: +(e.data?.areaMkm2 ?? 0).toFixed(2), name: e.data?.name, hotspot: e.data?.hotspot }));
const gaps = lips.slice(1).map((l, i) => l.t - lips[i].t);
const rifts = ev.filter(e => e.kind === 'rift'), breakups = ev.filter(e => e.kind === 'dispersed' || (e.kind === 'rift' && false));
const nearRift = l => rifts.some(r => Math.abs(r.time - l.t) <= 15);
const sc = ev.filter(e => e.kind === 'supercontinent').map(e => e.time), disp = ev.filter(e => e.kind === 'dispersed').map(e => e.time);
const lipStats = { count: lips.length, onLand: lips.filter(l => l.onLand).length, perBillionYears: Math.round(lips.length / T * 1000), gapMedianMyr: median(gaps), gapMaxMyr: Math.max(...gaps),
    areaMedianMkm2: median(lips.map(l => l.areaMkm2)), areaMaxMkm2: Math.max(...lips.map(l => l.areaMkm2)), within15MyrOfRiftPct: Math.round(100 * lips.filter(nearRift).length / lips.length),
    first100Myr: lips.filter(l => l.t <= 100).length, supercontinentAt: sc.map(Math.round), dispersedAt: disp.map(Math.round), list: lips };
// what remains on land today
const lipLand = []; for (let w = 0; w < n; w++) if (f.owner[w] >= 0 && isC(f, w) && f.volcType[w] === VolcanicType.LIP) lipLand.push(w);
const bySrc = new Map(); for (const w of lipLand) { const k = Math.round(f.volcAt[w]); (bySrc.get(k) ?? bySrc.set(k, []).get(k)).push(w); }
const remains = [...bySrc.entries()].map(([t, ws]) => ({ eruptedMyrAgo: T - t, areaMkm2: +(ws.length * A / 1e6).toFixed(2), wornKmMedian: +median(ws.map(w => f.volcWornKm[w])).toFixed(2), thickKmMedian: +median(ws.map(w => f.volcKm[w])).toFixed(2), at: ll((() => { let x = 0, y = 0, z = 0; for (const w of ws) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; })()) }))
    .filter(r => r.areaMkm2 >= 0.05).sort((a, b) => a.eruptedMyrAgo - b.eruptedMyrAgo);
const landCells = (() => { let c = 0; for (let w = 0; w < n; w++) if (f.owner[w] >= 0 && isC(f, w)) c++; return c; })();

// ── B. hotspots ──
const deaths = ev.filter(e => e.kind === 'plume-death').map(e => e.data.lifeMyr);
const rises = ev.filter(e => e.kind === 'plume-rise');
const plumes = { risen: rises.length, withHead: rises.filter(e => e.data?.head).length, died: deaths.length, lifeMedianMyr: Math.round(median(deaths)), lifeMaxMyr: Math.round(Math.max(...deaths)), over200: deaths.filter(x => x > 200).length };
const bornList = [...born.values()].filter(b => b.t > 0);
plumes.birthplace = { n: bornList.length, onLandPct: Math.round(100 * bornList.filter(b => b.onLand).length / bornList.length), within500kmOfRidgePct: Math.round(100 * bornList.filter(b => b.kmToRidge <= 500).length / bornList.length),
    degFromUpwellingMedian: median(bornList.map(b => b.degFromUpwelling).filter(x => x != null)), within45DegOfUpwellingPct: Math.round(100 * bornList.filter(b => b.degFromUpwelling != null && b.degFromUpwelling <= 45).length / bornList.length),
    beyond135DegPct: Math.round(100 * bornList.filter(b => b.degFromUpwelling != null && b.degFromUpwelling >= 135).length / bornList.length) };
// today's hotspots, their ridge distance and their tracks: does age grow with distance as the plate speed predicts?
const dRidge = hops(w => f.boundary[w] === BoundaryKind.RIDGE);
const today = (f.hotspots ?? []).map(h => {
    const w = nearestCell(h.xyz), plate = f.owner[w], spd = plate >= 0 ? speedCmYrAt(f.plates[plate].omega, h.xyz[0], h.xyz[1], h.xyz[2]) : null;
    const track = []; for (let c = 0; c < n; c++) if (f.volcType[c] === VolcanicType.TRACK && f.volcSource[c] === h.id + 1) track.push({ km: gc(h.xyz, P(c)), age: f.time - f.volcAt[c] });
    // least-squares slope of age on distance through the origin → implied speed (km/Myr ÷ 10 = cm/yr)
    const sxy = track.reduce((s, p) => s + p.km * p.age, 0), sxx = track.reduce((s, p) => s + p.km * p.km, 0);
    const implied = sxy > 0 ? +((sxx / sxy) / 10).toFixed(1) : null;
    return { name: h.name, at: ll(h.xyz), ageMyr: Math.round(f.time - h.bornAt), onLand: isC(f, w), kmToRidge: Math.round(dRidge[w] * EDGE), plateCmYr: spd == null ? null : +spd.toFixed(1),
        trackCells: track.length, trackKm: track.length ? Math.round(Math.max(...track.map(p => p.km))) : 0, trackOldestMyr: track.length ? Math.round(Math.max(...track.map(p => p.age))) : 0, impliedCmYr: implied };
}).sort((a, b) => b.ageMyr - a.ageMyr);

const res = { seed: SEED, lips: lipStats, lipRemains: remains, lipLandPct: +(100 * lipLand.length / landCells).toFixed(1), plumes, hotspotsToday: today, hotspotsBorn: bornList };
fs.writeFileSync(`${out}/log18.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, lips: { ...lipStats, list: undefined }, hotspotsBorn: undefined }, null, 1));
