// Terra Aestas against Worldbuilder's Log 15 (new trenches and accreted terranes): the seafloor's age and where the
// oldest lies, the age at which trenches found, whether a new trench turns the plates near it, how fast trenches close,
// short-lived oceanic plates (the video's plate 301), ridges near a trench, island arcs about to dock, and how much of
// each continent is accreted crust. Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log15.mjs OUTDIR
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
const { Margin } = await import(`${G}/tectonics/measure.js`);
const { surfaceVelocity } = await import(`${G}/tectonics/step/kinematics.js`);
const { CM_PER_YR_TO_RAD_PER_MYR } = await import(`${G}/tectonics/config.js`);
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
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const pctile = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
const share = (a, ok) => a.length ? Math.round(100 * a.filter(ok).length / a.length) : null;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
/** multi-source BFS: hops to the nearest source, and which source */
function hops(src) { const d = new Int32Array(n).fill(1e9), from = new Int32Array(n).fill(-1), q = []; for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; from[w] = w; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; from[b] = from[w]; q.push(b); } } } return { d, from }; }
const centroid = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; };
const vel = (f, p, v) => { const pl = f.plates[p]; return pl ? surfaceVelocity(pl.omega, v[0], v[1], v[2]).map(x => x / CM_PER_YR_TO_RAD_PER_MYR) : [0, 0, 0]; };
const angle = (a, b) => { const la = Math.hypot(...a), lb = Math.hypot(...b); if (!la || !lb) return null; return deg(Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / la / lb)))); };

const omegas = [];                    // per frame: t, omega of each living plate
const life = new Map();               // plate id → { first, last, maxCells, land }
let last = null, startUnits = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f; const t = Math.round(f.time);
        if (!startUnits) { startUnits = new Set(); for (let w = 0; w < n; w++) if (f.owner[w] >= 0 && isC(f, w)) startUnits.add(f.terrane[w]); }
        omegas.push({ t, om: f.plates.map(p => p && p.alive && !p.isBackground ? p.omega.slice() : null) });
        for (const p of f.plates) if (p && p.alive && !p.isBackground) { const l = life.get(p.id) ?? { first: t, last: t, maxCells: 0, land: 0 }; l.last = t; l.maxCells = Math.max(l.maxCells, p.cells); l.land = Math.max(l.land, p.landCells); life.set(p.id, l); }
    });
const f = last, T = Math.round(f.time), ev = f.events;

// ── A. the seafloor today ──
const ocean = []; for (let w = 0; w < n; w++) if (f.owner[w] >= 0 && !f.plates[f.owner[w]]?.isBackground && f.type[w] === CrustType.OCEAN) ocean.push(w);
const age = w => f.time - f.formedAt[w];
const ages = ocean.map(age);
const coast = hops(w => isC(f, w) && f.margin[w] !== 0);
const oldOcean = ocean.filter(w => age(w) > 200);
const marginOf = w => { const c = coast.from[w]; if (c < 0) return 'none'; const m = f.margin[c] & Margin.TYPE; return m === Margin.PASSIVE ? 'passive' : m === Margin.ACTIVE ? 'active' : 'other'; };
const nearOld = oldOcean.filter(w => coast.d[w] * EDGE <= 1000);
const trenchCells = []; for (let w = 0; w < n; w++) if (f.boundary[w] === BoundaryKind.SUBDUCTING) trenchCells.push(w);
const seafloor = { meanMyr: Math.round(ages.reduce((s, a) => s + a, 0) / ages.length), medianMyr: Math.round(median(ages)), maxMyr: Math.round(Math.max(...ages)),
    over150Pct: share(ages, a => a > 150), over200Pct: share(ages, a => a > 200), over300Pct: share(ages, a => a > 300),
    over200Within1000kmOfCoastPct: share(oldOcean, w => coast.d[w] * EDGE <= 1000),
    over200NearCoastBy: { passive: share(nearOld, w => marginOf(w) === 'passive'), active: share(nearOld, w => marginOf(w) === 'active'), other: share(nearOld, w => marginOf(w) === 'other') },
    enteringTrenchesMedianMyr: Math.round(median(trenchCells.filter(w => f.type[w] === CrustType.OCEAN).map(age))) };

// ── B. trenches: when they founder, at what age; the trench line today ──
const inits = ev.filter(e => e.kind === 'subduction-init').map(e => ({ t: +e.time.toFixed(0), ageMyr: Math.round(e.data.ageMyr), lengthKm: Math.round(e.data.lengthKm), upper: e.data.upper, lower: e.data.lower }));
const trenchToday = { cells: trenchCells.length, lengthKm: Math.round(trenchCells.length * EDGE), alongContinentPct: share(trenchCells, w => { for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (f.owner[b] !== f.owner[w] && isC(f, b)) return true; } return false; }) };
const founding = { count: inits.length, ageMedianMyr: median(inits.map(i => i.ageMyr)), ageMinMyr: Math.min(...inits.map(i => i.ageMyr)), ageMaxMyr: Math.max(...inits.map(i => i.ageMyr)),
    over300: inits.filter(i => i.ageMyr >= 300).length, lengthMedianKm: median(inits.map(i => i.lengthKm)), lastAt: Math.max(...inits.map(i => i.t)), list: inits };

// ── C. does a new trench turn the plates? Euler-vector turn over the 20 Myr around each founding vs. any 20 Myr ──
const om = t => omegas.find(o => o.t === t)?.om;
const turn = (p, t0, t1) => { const a = om(t0)?.[p], b = om(t1)?.[p]; return a && b ? angle(a, b) : null; };
const around = inits.flatMap(i => { const t0 = Math.floor(i.t / 10) * 10, t1 = t0 + 20; return [i.upper, i.lower].map(p => turn(p, t0, t1)).filter(x => x != null); });
const base = []; for (const o of omegas) { if (o.t % 10 || !om(o.t + 20)) continue; o.om.forEach((a, p) => { const x = turn(p, o.t, o.t + 20); if (x != null) base.push(x); }); }
const turns = { aroundFounding: { n: around.length, medianDeg: Math.round(median(around)), over30Pct: share(around, x => x > 30) }, anyTime: { n: base.length, medianDeg: Math.round(median(base)), over30Pct: share(base, x => x > 30) } };

// ── D. how fast trenches close today: the lower plate's velocity against the upper's, across the trench ──
const close = [];
for (const w of trenchCells) {
    let up = -1; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (f.owner[b] >= 0 && f.owner[b] !== f.owner[w]) { up = b; break; } }
    if (up < 0) continue;
    const p = P(w), vl = vel(f, f.owner[w], p), vu = vel(f, f.owner[up], p), q = P(up);
    const dir = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...dir);
    close.push(((vl[0] - vu[0]) * dir[0] + (vl[1] - vu[1]) * dir[1] + (vl[2] - vu[2]) * dir[2]) / L);
}
const closing = { medianCmYr: +median(close).toFixed(1), p90CmYr: +pctile(close, 0.9).toFixed(1), maxCmYr: +Math.max(...close).toFixed(1), atLeast8Pct: share(close, x => x >= 8) };

// ── E. short-lived oceanic plates (the video's 301) ──
const plateCells = new Map(), plateRidge = new Map(), plateTrench = new Map(), plateAge = new Map();
for (let w = 0; w < n; w++) { const p = f.owner[w]; if (p < 0) continue; plateCells.set(p, (plateCells.get(p) ?? 0) + 1); if (f.boundary[w] === BoundaryKind.RIDGE) plateRidge.set(p, (plateRidge.get(p) ?? 0) + 1); if (f.boundary[w] === BoundaryKind.SUBDUCTING) plateTrench.set(p, (plateTrench.get(p) ?? 0) + 1); if (f.type[w] === CrustType.OCEAN) (plateAge.get(p) ?? plateAge.set(p, []).get(p)).push(age(w)); }
const platesToday = [...plateCells.entries()].map(([p, c]) => ({ plate: p, areaMkm2: +(c * A / 1e6).toFixed(1), landPct: Math.round(100 * (f.plates[p]?.landCells ?? 0) / c), ridgeKm: Math.round((plateRidge.get(p) ?? 0) * EDGE), trenchKm: Math.round((plateTrench.get(p) ?? 0) * EDGE),
    oceanAgeMedianMyr: Math.round(median(plateAge.get(p) ?? [0])), speedCmYr: +(f.plates[p]?.speedCmYr ?? 0).toFixed(1), bornAt: life.get(p)?.first })).sort((a, b) => b.areaMkm2 - a.areaMkm2);
const lives = [...life.entries()].filter(([, l]) => l.land === 0).map(([p, l]) => ({ plate: p, bornAt: l.first, diedAt: l.last < T ? l.last : null, lifeMyr: (l.last < T ? l.last : T) - l.first, maxMkm2: +(l.maxCells * A / 1e6).toFixed(1) }));
const dead = lives.filter(l => l.diedAt != null);
const oceanPlates = { everOceanOnly: lives.length, died: dead.length, lifeMedianMyr: median(dead.map(l => l.lifeMyr)), diedUnder100Myr: dead.filter(l => l.lifeMyr < 100).length, diedUnder100MyrMaxMkm2: dead.filter(l => l.lifeMyr < 100).map(l => l.maxMkm2).sort((a, b) => b - a).slice(0, 8) };

// ── F. ridges near a trench of one of their own plates ──
const tr = hops(w => f.boundary[w] === BoundaryKind.SUBDUCTING);
const ridgeCells = []; for (let w = 0; w < n; w++) if (f.boundary[w] === BoundaryKind.RIDGE) ridgeCells.push(w);
const ridgeOwn = ridgeCells.filter(w => { const t = tr.from[w]; if (t < 0) return false; const lower = f.owner[t]; if (lower === f.owner[w]) return true; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (f.owner[mesh.adjList[k]] === lower) return true; return false; });
const landC = comps(w => isC(f, w)), bigLand = new Uint8Array(n); for (const q of landC.res) if (q.length * A >= 1e6) for (const w of q) bigLand[w] = 1;
const nearCont = hops(w => bigLand[w]);   // landmasses of 1 Mkm² or more
const ridges = { lengthKm: Math.round(ridgeCells.length * EDGE), within500kmOfOwnTrenchPct: share(ridgeCells, w => ridgeOwn.includes(w) && tr.d[w] * EDGE <= 500), within1000kmPct: share(ridgeCells, w => ridgeOwn.includes(w) && tr.d[w] * EDGE <= 1000),
    within1000kmAndTrenchOnContinentKm: Math.round(ridgeOwn.filter(w => tr.d[w] * EDGE <= 1000 && nearCont.d[tr.from[w]] * EDGE <= 200).length * EDGE),
    flatSlabEvents: ev.filter(e => e.kind === 'slab-flat').length, flatSlabLast200: ev.filter(e => e.kind === 'slab-flat' && e.time >= T - 200).length };

const hops1 = hops(w => isC(f, w));
// ── G. island arcs at sea today, and those closing on a continent ──
const arcsAtSea = comps(w => f.type[w] === CrustType.ARC).res.filter(q => q.length * A >= 0.03e6).map(q => {
    let best = null; for (const w of q) if (!best || nearCont.d[w] < nearCont.d[best]) best = w;
    const kmTo = nearCont.d[best] * EDGE, c = nearCont.from[best], arcPlate = f.owner[best], contPlate = f.owner[c];
    const kmToAnyLand = Math.round(hops1.d[best] * EDGE), pc = P(best), pq = P(c), dir = [pq[0] - pc[0], pq[1] - pc[1], pq[2] - pc[2]], L = Math.hypot(...dir) || 1;
    const va = vel(f, arcPlate, pc), vc = vel(f, contPlate, pc);
    const closingCmYr = ((va[0] - vc[0]) * dir[0] + (va[1] - vc[1]) * dir[1] + (va[2] - vc[2]) * dir[2]) / L;
    const ages = q.map(w => f.time - f.formedAt[w]);
    return { areaMkm2: +(q.length * A / 1e6).toFixed(2), kmToContinent: Math.round(kmTo), kmToAnyLand, samePlate: arcPlate === contPlate, closingCmYr: +closingCmYr.toFixed(1), docksInMyr: arcPlate !== contPlate && closingCmYr > 0.3 ? Math.round(kmTo / closingCmYr / 10) : null, ageMyr: Math.round(median(ages)), at: ll(centroid(q)), continentMkm2: +(landC.res[landC.id[c]].length * A / 1e6).toFixed(1) };
}).filter(a => a.kmToContinent > 0).sort((a, b) => (a.docksInMyr ?? 1e9) - (b.docksInMyr ?? 1e9));

// ── H. accretion: docks through the history, and accreted crust in each continent today ──
const docks = ev.filter(e => e.kind === 'dock');
const sumA = es => +es.reduce((s, e) => s + (e.data?.areaMkm2 ?? (e.data?.areaKm2 ?? 0) / 1e6), 0).toFixed(1);
const accretion = { docks: docks.length, arcDocks: docks.filter(e => e.data?.arc).length, arcDockMkm2: sumA(docks.filter(e => e.data?.arc)), contDockMkm2: sumA(docks.filter(e => !e.data?.arc)),
    arcDockMedianMkm2: +median(docks.filter(e => e.data?.arc).map(e => e.data.areaMkm2)).toFixed(2), arcDockMaxMkm2: +Math.max(...docks.filter(e => e.data?.arc).map(e => e.data.areaMkm2)).toFixed(2),
    arcScrapeMkm2: sumA(ev.filter(e => e.kind === 'arc-scrape')), arcCollapseMkm2: sumA(ev.filter(e => e.kind === 'arc-collapse')), isleMergeMkm2: sumA(ev.filter(e => e.kind === 'isle-merge')) };
// arc crust on land today and the share of each continent's crust in units born after the start (arc and island terranes)
const masses = landC.res.filter(q => q.length * A >= 5e6).sort((a, b) => b.length - a.length);
const dOld = hops(w => isC(f, w) && startUnits.has(f.terrane[w]));   // how far accreted crust reaches from the start's crust
const continents = masses.map((q, i) => { const wide = q.filter(w => !startUnits.has(f.terrane[w])).map(w => dOld.d[w] * EDGE); const all = q.length; let arc = 0, young = 0; for (const w of q) { if (f.type[w] === CrustType.ARC) arc++; if (!startUnits.has(f.terrane[w])) young++; } return { c: `C${i + 1}`, areaMkm2: +(all * A / 1e6).toFixed(1), arcPct: Math.round(100 * arc / all), laterUnitsPct: Math.round(100 * young / all), accretedWidthKm: { median: Math.round(median(wide) ?? 0), p90: Math.round(pctile(wide, 0.9) ?? 0), max: Math.round(Math.max(0, ...wide)) } }; });
let arcOnLand = 0, arcAll = 0; for (let w = 0; w < n; w++) if (f.type[w] === CrustType.ARC) { arcAll++; if (nearCont.d[w] * EDGE <= 200) arcOnLand++; }

const res = { seed: SEED, seafloor, founding, trenchToday, turns, closing, platesToday, background: platesToday.filter(p => f.plates[p.plate]?.isBackground).map(p => p.plate), oceanPlates, ridges, arcsAtSea, accretion, continents, arcNearContinentPct: Math.round(100 * arcOnLand / arcAll) };
fs.writeFileSync(`${out}/log15.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, founding: { ...founding, list: undefined } }, null, 1));
