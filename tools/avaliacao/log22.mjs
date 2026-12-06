// Terra Aestas against Worldbuilder's Log 22 (detailing island arcs and hotspots): each of today's hotspots classed
// slow / mid / fast by its plate's pace (km between the 10 Myr marks on its track), and the islands it actually has
// (over the hotspot, along the track) against the video's rule (slow: big island and a long chain; fast: a small island,
// no chain); each arc of today with its trench length, age, crust area and the islands on it (fore-arc, main arc,
// back-arc, as in Sumatra), and land where a ridge is being subducted; and the share of land against Earth's 29%.
// Land comes from the exported land mask (mapas/mascara-terra.png, 4096 × 2048, centred on 9°W).
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log22.mjs OUTDIR [MASK.png]
import fs from 'node:fs';
import zlib from 'node:zlib';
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

const [out, maskPng = 'mapas/mascara-terra.png'] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13), CENTER = Number(process.env.CENTER ?? -9);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371, SPH = 4 * Math.PI * R * R;
const EDGE = Math.PI * R / Math.sqrt(n);
const deg = r => r * 180 / Math.PI, rad = d => d * Math.PI / 180;
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const gc = (a, b) => R * Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
const P = w => [xyz[3 * w], xyz[3 * w + 1], xyz[3 * w + 2]];
const ll = v => [+deg(Math.asin(v[2])).toFixed(1), +deg(Math.atan2(v[1], v[0])).toFixed(1)];
function hops(src) { const d = new Int32Array(n).fill(1e9), q = []; for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } } return d; }

// ── the land mask: an 8-bit grey PNG ──
function readGrayPng(file) {
    const b = fs.readFileSync(file); let o = 8, W = 0, H = 0; const idat = [];
    while (o < b.length) { const len = b.readUInt32BE(o), t = b.toString('ascii', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + len); if (t === 'IHDR') { W = d.readUInt32BE(0); H = d.readUInt32BE(4); if (d[8] !== 8 || d[9] !== 0) throw new Error('expects 8-bit grey'); } if (t === 'IDAT') idat.push(d); o += 12 + len; }
    const raw = zlib.inflateSync(Buffer.concat(idat)), px = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { const f = raw[y * (W + 1)], r = raw.subarray(y * (W + 1) + 1, (y + 1) * (W + 1)), cur = px.subarray(y * W, (y + 1) * W), up = y ? px.subarray((y - 1) * W, y * W) : new Uint8Array(W);
        for (let x = 0; x < W; x++) { const a = x ? cur[x - 1] : 0, c = x && y ? up[x - 1] : 0, u = up[x]; let p = 0;
            if (f === 1) p = a; else if (f === 2) p = u; else if (f === 3) p = (a + u) >> 1; else if (f === 4) { const pp = a + u - c, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
            cur[x] = (r[x] + p) & 255; } }
    return { W, H, px };
}
const { W, H, px } = readGrayPng(maskPng);
const land = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) land[i] = px[i] > 127 ? 1 : 0;
const pxArea = new Float64Array(H); for (let y = 0; y < H; y++) { const lat = Math.PI / 2 - (y + 0.5) / H * Math.PI; pxArea[y] = R * R * (2 * Math.PI / W) * (Math.PI / H) * Math.cos(lat); }
// pixel → nearest cell (as log19.mjs)
const lut = new Int32Array(W * H); { let cur = 0;
    const step = (p, c) => { for (;;) { let best = c, bd = dot(P(c), p); for (let k = mesh.adjOffset[c]; k < mesh.adjOffset[c + 1]; k++) { const b = mesh.adjList[k], d = dot(P(b), p); if (d > bd) { bd = d; best = b; } } if (best === c) return c; c = best; } };
    for (let y = 0; y < H; y++) { const lat = Math.PI / 2 - (y + 0.5) / H * Math.PI; for (let x = 0; x < W; x++) { const lon = rad(CENTER - 180 + (x + 0.5) / W * 360); cur = step([Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)], cur); lut[y * W + x] = cur; } } }
// land components in pixels (8-neighbour, wrapping in x)
const comp = new Int32Array(W * H).fill(-1), lands = [];
for (let s = 0; s < W * H; s++) { if (!land[s] || comp[s] >= 0) continue; const id = lands.length, q = [s]; comp[s] = id; let area = 0, x0 = 0, y0 = 0, z0 = 0; const cells = new Map();
    for (let i = 0; i < q.length; i++) { const p = q[i], y = (p / W) | 0, x = p - y * W; area += pxArea[y]; const c = lut[p]; cells.set(c, (cells.get(c) ?? 0) + pxArea[y]); const v = P(c); x0 += v[0] * pxArea[y]; y0 += v[1] * pxArea[y]; z0 += v[2] * pxArea[y];
        for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -1; dx <= 1; dx++) { const xx = (x + dx + W) % W, j = yy * W + xx; if (land[j] && comp[j] < 0) { comp[j] = id; q.push(j); } } } }
    const L = Math.hypot(x0, y0, z0); lands.push({ id, areaKm2: area, cells, c: [x0 / L, y0 / L, z0 / L] }); }
const landKm2 = lands.reduce((s, l) => s + l.areaKm2, 0);

// ── the history ──
let f = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, fr => { f = fr; });
const T = f.time;
const isC = w => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
const nearestCell = p => { let best = 0, bd = -2; for (let w = 0; w < n; w++) { const d = dot(P(w), p); if (d > bd) { bd = d; best = w; } } return best; };
const dTrench = hops(w => f.boundary[w] === BoundaryKind.SUBDUCTING), dRidge = hops(w => f.boundary[w] === BoundaryKind.RIDGE);
// each landmass: what crust it stands on (by area)
for (const l of lands) { const by = { continent: 0, arc: 0, ocean: 0 }; for (const [c, a] of l.cells) by[isC(c) ? 'continent' : f.type[c] === CrustType.ARC ? 'arc' : 'ocean'] += a; l.on = Object.entries(by).sort((a, b) => b[1] - a[1])[0][0]; l.onPct = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(100 * v / l.areaKm2)])); }
const BIG = 2e6, islands = lands.filter(l => l.areaKm2 < BIG && l.areaKm2 >= 200);

// ── A. hotspots: pace, class, islands ──
const hs = (f.hotspots ?? []).map(h => {
    const w = nearestCell(h.xyz), plate = f.owner[w], cm = plate >= 0 ? speedCmYrAt(f.plates[plate].omega, h.xyz[0], h.xyz[1], h.xyz[2]) : 0;
    const track = new Set(); for (let c = 0; c < n; c++) if (f.volcType[c] === VolcanicType.TRACK && f.volcSource[c] === h.id + 1) track.add(c);
    const over = lands.filter(l => gc(l.c, h.xyz) <= 300 || [...l.cells.keys()].some(c => c === w));
    const chain = islands.filter(l => !over.includes(l) && [...l.cells.keys()].some(c => track.has(c)));
    return { name: h.name, at: ll(h.xyz), ageMyr: Math.round(T - h.bornAt), plateCmYr: +cm.toFixed(1), paceKm: Math.round(cm * 100), onLand: isC(w), kmToRidge: Math.round(dRidge[w] * EDGE),
        overKm2: Math.round(over.reduce((s, l) => s + (l.areaKm2 < BIG ? l.areaKm2 : 0), 0)), overContinent: over.some(l => l.areaKm2 >= BIG),
        chainIslands: chain.length, chainKm2: Math.round(chain.reduce((s, l) => s + l.areaKm2, 0)), chainKm: chain.length ? Math.round(Math.max(...chain.map(l => gc(l.c, h.xyz)))) : 0, trackCells: track.size };
});
const paces = hs.map(h => h.paceKm), lo = Math.min(...paces), hi = Math.max(...paces), third = (hi - lo) / 3;
const klass = (p, a, b) => p < a + (b - a) / 3 ? 'lenta' : p < a + 2 * (b - a) / 3 ? 'média' : 'rápida';
for (const h of hs) { h.classWorld = klass(h.paceKm, lo, hi); h.classVideo = klass(h.paceKm, 70, 700);
    const want = { lenta: 'ilha grande + cadeia longa (4–6 ilhas)', média: 'intermediário', rápida: 'ilha pequena, sem cadeia' }[h.classVideo];
    h.videoExpects = want; }

// ── B. arcs today: arc crust components ──
const arcId = new Int32Array(n).fill(-1), arcs = [];
for (let s = 0; s < n; s++) { if (f.owner[s] < 0 || f.type[s] !== CrustType.ARC || arcId[s] >= 0) continue; const q = [s]; arcId[s] = arcs.length;
    for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (f.owner[b] >= 0 && f.type[b] === CrustType.ARC && arcId[b] < 0) { arcId[b] = arcs.length; q.push(b); } }
    arcs.push(q); }
const arcRows = arcs.map((q, i) => {
    const inArc = new Set(q), near = hops(w => inArc.has(w));
    let trenchCells = 0; for (let w = 0; w < n; w++) if (f.boundary[w] === BoundaryKind.SUBDUCTING && near[w] <= 3) trenchCells++;
    const ages = q.map(w => T - f.formedAt[w]), c = (() => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; })();
    const span = 2 * Math.max(...q.map(w => gc(P(w), c)));
    const isl = islands.filter(l => { let a = 0; for (const [cc, ar] of l.cells) if (inArc.has(cc)) a += ar; return a > l.areaKm2 / 2; });
    const zone = l => { const d = dTrench[nearestCell(l.c)] * EDGE; return d < 150 ? 'ante' : d < 400 ? 'principal' : 'retro'; };
    const zones = { ante: 0, principal: 0, retro: 0 }; for (const l of isl) zones[zone(l)]++;
    const landOn = (() => { let a = 0; for (const l of lands) for (const [cc, ar] of l.cells) if (inArc.has(cc)) a += ar; return a; })();
    return { arc: `A${i + 1}`, at: ll(c), crustKm2: Math.round(q.length * A), trenchKm: Math.round(trenchCells * EDGE), spanKm: Math.round(span), oldestMyr: Math.round(Math.max(...ages)), medianAgeMyr: Math.round(median(ages)),
        widthKm: trenchCells ? Math.round(q.length * A / (trenchCells * EDGE)) : null, landKm2: Math.round(landOn), landPct: Math.round(100 * landOn / (q.length * A)), islands: isl.length, biggestIslandKm2: isl.length ? Math.round(Math.max(...isl.map(l => l.areaKm2))) : 0, zones,
        touchesContinent: q.some(w => { for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (isC(mesh.adjList[k])) return true; return false; }) };
}).filter(a => a.crustKm2 >= 0.05e6).sort((a, b) => b.crustKm2 - a.crustKm2);
// does crust grow with length × age, as the video's spreadsheet assumes?
const rank = a => { const s = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = new Array(a.length); s.forEach(([, i], k) => { r[i] = k; }); return r; };
const spearman = (a, b) => { const ra = rank(a), rb = rank(b), m = a.length, d2 = ra.reduce((s, r, i) => s + (r - rb[i]) ** 2, 0); return +(1 - 6 * d2 / (m * (m * m - 1))).toFixed(2); };
const withTrench = arcRows.filter(a => a.trenchKm > 0);
const arcStats = { arcs: arcRows.length, crustMkm2: +(arcRows.reduce((s, a) => s + a.crustKm2, 0) / 1e6).toFixed(1), landMkm2: +(arcRows.reduce((s, a) => s + a.landKm2, 0) / 1e6).toFixed(2), withTrench: withTrench.length,
    rhoAreaVsLengthTimesAge: withTrench.length > 2 ? spearman(withTrench.map(a => a.crustKm2), withTrench.map(a => a.trenchKm * a.oldestMyr)) : null,
    rhoWidthVsAge: withTrench.length > 2 ? spearman(withTrench.map(a => a.widthKm), withTrench.map(a => a.oldestMyr)) : null,
    zones: arcRows.reduce((s, a) => { for (const k in a.zones) s[k] += a.zones[k]; return s; }, { ante: 0, principal: 0, retro: 0 }) };

// ── C. ridges being subducted: trench cells within two hops of a ridge, clustered; land within 500 km ──
const rs = new Uint8Array(n); for (let w = 0; w < n; w++) if (f.boundary[w] === BoundaryKind.SUBDUCTING && dRidge[w] <= 2) rs[w] = 1;
const ridgeSub = []; { const seen = new Uint8Array(n); for (let s = 0; s < n; s++) { if (!rs[s] || seen[s]) continue; const q = [s]; seen[s] = 1; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (rs[b] && !seen[b]) { seen[b] = 1; q.push(b); } }
    let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z), c = [x / L, y / L, z / L];
    const nearLand = lands.filter(l => [...l.cells.keys()].some(cc => gc(P(cc), c) <= 500));
    ridgeSub.push({ at: ll(c), km: Math.round(q.length * EDGE), islandKm2Within500: Math.round(nearLand.filter(l => l.areaKm2 < BIG).reduce((s, l) => s + l.areaKm2, 0)), continentWithin500: nearLand.some(l => l.areaKm2 >= BIG) }); } }
ridgeSub.sort((a, b) => b.km - a.km);

// ── D. land share ──
const contCells = [...Array(n).keys()].filter(w => f.owner[w] >= 0 && isC(w)).length;
const landShare = { landPct: +(100 * landKm2 / SPH).toFixed(1), earthPct: 29.2, continentalCrustPct: +(100 * contCells * A / SPH).toFixed(1),
    bigLandmasses: lands.filter(l => l.areaKm2 >= BIG).sort((a, b) => b.areaKm2 - a.areaKm2).map(l => ({ at: ll(l.c), areaMkm2: +(l.areaKm2 / 1e6).toFixed(1), onPct: l.onPct })),
    islands: { count: islands.length, areaMkm2: +(islands.reduce((s, l) => s + l.areaKm2, 0) / 1e6).toFixed(2), byCrust: islands.reduce((s, l) => { s[l.on] = (s[l.on] ?? 0) + 1; return s; }, {}),
        byCrustMkm2: Object.fromEntries(['continent', 'arc', 'ocean'].map(k => [k, +(islands.filter(l => l.on === k).reduce((s, l) => s + l.areaKm2, 0) / 1e6).toFixed(2)])) } };

const res = { seed: SEED, hotspots: { paceRangeKm: [lo, hi], rows: hs }, arcs: { ...arcStats, rows: arcRows }, ridgeSubduction: ridgeSub, land: landShare };
fs.writeFileSync(`${out}/log22.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
