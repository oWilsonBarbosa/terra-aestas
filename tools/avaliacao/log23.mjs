// Terra Aestas against Worldbuilder's Log 23 (the coastlines): the continental shelf, the sea over continental crust in
// front of each coast, measured from the exported land mask — thin on active margins, wide on passive ones (80 km on
// average on Earth, 1,500 km at the most), narrower behind flood basalts and old ranges, wider at failed rifts; the shelf
// still missing under the island arcs; and the lakes and inland seas.
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log23.mjs OUTDIR [MASK.png]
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
const { CrustType, VolcanicType, CrustFlag } = await import(`${G}/tectonics/model/crust.js`);
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out, maskPng = 'mapas/mascara-terra.png'] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13), CENTER = Number(process.env.CENTER ?? -9);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371, SPH = 4 * Math.PI * R * R;
const EDGE = Math.PI * R / Math.sqrt(n);
const deg = r => r * 180 / Math.PI, rad = d => d * Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const P = w => [xyz[3 * w], xyz[3 * w + 1], xyz[3 * w + 2]];
const ll = v => [+deg(Math.asin(v[2])).toFixed(1), +deg(Math.atan2(v[1], v[0])).toFixed(1)];
const quant = (a, q) => { if (!a.length) return null; const s = Float64Array.from(a).sort(); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))]); };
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

// ── the history: today's frame ──
let f = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, fr => { f = fr; });
const T = f.time;
const isC = w => f.owner[w] >= 0 && (f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON);
const isArc = w => f.owner[w] >= 0 && f.type[w] === CrustType.ARC;
const atBoundary = w => { for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) if (f.owner[mesh.adjList[k]] !== f.owner[w]) return true; return false; };
const dPlate = hops(atBoundary), dConv = hops(w => [BoundaryKind.SUBDUCTING, BoundaryKind.OVERRIDING, BoundaryKind.COLLISION].includes(f.boundary[w]));
const dLip = hops(w => f.volcType[w] === VolcanicType.LIP), dOld = hops(w => f.oroType[w] > 0 && T - f.oroLast[w] > 50), dRift = hops(w => (f.flags[w] & CrustFlag.FAILED_RIFT) !== 0);
const NEAR = Math.max(1, Math.round(300 / EDGE));

// ── distance from every pixel to the nearest "deep" pixel: sea over crust that is not continental (chamfer, km) ──
const deep = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) deep[i] = !land[i] && !isC(lut[i]) ? 1 : 0;
const D = new Float32Array(W * H); for (let i = 0; i < W * H; i++) D[i] = deep[i] ? 0 : 1e9;
const PX = 2 * Math.PI * R / W, dxAt = new Float64Array(H); for (let y = 0; y < H; y++) dxAt[y] = PX * Math.max(0.02, Math.cos(Math.PI / 2 - (y + 0.5) / H * Math.PI));
for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { const dx = dxAt[y], dg = Math.hypot(dx, PX); for (let x = 0; x < W; x++) { const i = y * W + x; let v = D[i]; const l = y * W + (x + W - 1) % W; v = Math.min(v, D[l] + dx);
        if (y) { const u = i - W, ul = (y - 1) * W + (x + W - 1) % W, ur = (y - 1) * W + (x + 1) % W; v = Math.min(v, D[u] + PX, D[ul] + dg, D[ur] + dg); } D[i] = v; } }
    for (let y = H - 1; y >= 0; y--) { const dx = dxAt[y], dg = Math.hypot(dx, PX); for (let x = W - 1; x >= 0; x--) { const i = y * W + x; let v = D[i]; const r = y * W + (x + 1) % W; v = Math.min(v, D[r] + dx);
        if (y < H - 1) { const d = i + W, dl = (y + 1) * W + (x + W - 1) % W, dr = (y + 1) * W + (x + 1) % W; v = Math.min(v, D[d] + PX, D[dl] + dg, D[dr] + dg); } D[i] = v; } }
}

// ── the coasts: land pixels on continental crust with a sea pixel beside them; the shelf width there is D ──
const groups = { active: [], passive: [], convergent: [], passiveLip: [], passiveOldRange: [], passiveFailedRift: [], passivePlain: [] }, byLand = new Map();
for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!land[i]) continue; const c = lut[i]; if (!isC(c)) continue;
    if (land[i - W] && land[i + W] && land[y * W + (x + 1) % W] && land[y * W + (x + W - 1) % W]) continue;
    const w = D[i]; if (w > 5000) continue;
    const act = dPlate[c] <= NEAR; (act ? groups.active : groups.passive).push(w); if (dConv[c] <= NEAR) groups.convergent.push(w);
    if (!act) { if (dLip[c] <= 1) groups.passiveLip.push(w); if (dOld[c] <= 1) groups.passiveOldRange.push(w); if (dRift[c] <= 2) groups.passiveFailedRift.push(w); if (dLip[c] > 1 && dOld[c] > 1 && dRift[c] > 2) groups.passivePlain.push(w); }
    const L = lands[comp[i]]; if (L.areaKm2 >= 2e6) { const k = L.id; const a = byLand.get(k) ?? { land: L, w: [] }; a.w.push(w); byLand.set(k, a); } }
const stat = a => ({ coastPx: a.length, medianKm: quant(a, 0.5), meanKm: a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : null, p90Km: quant(a, 0.9), maxKm: quant(a, 1), under20KmPct: a.length ? Math.round(100 * a.filter(v => v < 20).length / a.length) : null });
const shelf = Object.fromEntries(Object.entries(groups).map(([k, a]) => [k, stat(a)]));
const all = [...groups.active, ...groups.passive]; shelf.all = stat(all);
shelf.byLandmass = [...byLand.values()].sort((a, b) => b.land.areaKm2 - a.land.areaKm2).map(({ land: L, w }) => ({ at: ll(L.c), areaMkm2: +(L.areaKm2 / 1e6).toFixed(1), ...stat(w) }));

// ── sea over continental crust and over arc crust (the shelves), and land on crust that is not continental ──
let seaCont = 0, seaArc = 0, landNonCont = 0, landTotal = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, c = lut[i], a = pxArea[y]; if (land[i]) { landTotal += a; if (!isC(c)) landNonCont += a; } else if (isC(c)) seaCont += a; else if (isArc(c)) seaArc += a; }
let contCrust = 0, arcCrust = 0; for (let w = 0; w < n; w++) { if (isC(w)) contCrust += A; else if (isArc(w)) arcCrust += A; }
const areas = { landMkm2: +(landTotal / 1e6).toFixed(1), landPct: +(100 * landTotal / SPH).toFixed(1), continentalCrustMkm2: +(contCrust / 1e6).toFixed(1), seaOverContinentalCrustMkm2: +(seaCont / 1e6).toFixed(1), seaOverContinentalCrustPct: Math.round(100 * seaCont / contCrust),
    arcCrustMkm2: +(arcCrust / 1e6).toFixed(1), seaOverArcCrustMkm2: +(seaArc / 1e6).toFixed(1), landOffContinentalCrustMkm2: +(landNonCont / 1e6).toFixed(1) };

// ── lakes and inland seas: water bodies of the mask not joined to the world ocean ──
const wc = new Int32Array(W * H).fill(-1), waters = [];
for (let s = 0; s < W * H; s++) { if (land[s] || wc[s] >= 0) continue; const id = waters.length, q = [s]; wc[s] = id; let area = 0, x0 = 0, y0 = 0, z0 = 0, cont = 0;
    for (let i = 0; i < q.length; i++) { const p = q[i], y = (p / W) | 0, x = p - y * W; area += pxArea[y]; const c = lut[p], v = P(c); x0 += v[0] * pxArea[y]; y0 += v[1] * pxArea[y]; z0 += v[2] * pxArea[y]; if (isC(c)) cont += pxArea[y];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const yy = y + dy; if (yy < 0 || yy >= H) continue; const j = yy * W + (x + dx + W) % W; if (!land[j] && wc[j] < 0) { wc[j] = id; q.push(j); } } }
    const L = Math.hypot(x0, y0, z0); waters.push({ areaKm2: area, at: ll([x0 / L, y0 / L, z0 / L]), onContinentPct: Math.round(100 * cont / area) }); }
waters.sort((a, b) => b.areaKm2 - a.areaKm2);
const inland = waters.slice(1).filter(w => w.areaKm2 >= 1000);
const lakes = { count: inland.length, over10kKm2: inland.filter(w => w.areaKm2 >= 1e4).length, biggest: inland.slice(0, 12).map(w => ({ ...w, areaKm2: Math.round(w.areaKm2) })), caspianKm2: 371000 };

const res = { seed: SEED, activeWithinKm: Math.round(NEAR * EDGE), shelf, areas, lakes };
fs.writeFileSync(`${out}/log23.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
