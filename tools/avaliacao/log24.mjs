// Terra Aestas against Worldbuilder's Log 24 (land topography): the highest peaks against the 9.2 km ceiling of a 1 g
// world, the land's heights in the colour ramp's bands (0, 100, 200, 500, 1,000, 1,500, 2,000 m, then every km), each
// belt's height by type and by how long it has been quiet against the video's erosion (a range loses 4.6 m per Myr:
// a 3,000 m plateau is 2,310 m after 150 Myr and flat after ~650), flood basalts (modelled as a plateau worn the same
// way) and the rebound of old ranges (roots poking a few hundred metres above the plain). Heights come from the detailed
// moment in the planet file (its 4096-wide raster, x = 0 at 180°W); belts, basalts and ages from today's frame.
// Usage: OROGEN=../planet_heightmap_generation node --max-old-space-size=12000 tools/avaliacao/log24.mjs terra-aestas.orogen OUTDIR
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, VolcanicType, OrogenyType } = await import(`${G}/tectonics/model/crust.js`);
const { readPlanet } = await import(`${G}/save/planet-file.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [file, out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13), EROSION = Number(process.env.EROSION ?? 4.6);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, xyz = mesh.xyz, R = 6371;
const deg = r => r * 180 / Math.PI, rad = d => d * Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const P = w => [xyz[3 * w], xyz[3 * w + 1], xyz[3 * w + 2]];
const quant = (a, q) => { if (!a.length) return null; const s = Float64Array.from(a).sort(); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))]); };

// ── the detailed moment's heights ──
const planet = await readPlanet(new Blob([fs.readFileSync(file)]));
const m = planet.detail.moment, r = m.raster, W = r.w, H = W >> 1;
const pxArea = new Float64Array(H); for (let y = 0; y < H; y++) pxArea[y] = R * R * (2 * Math.PI / W) * (Math.PI / H) * Math.cos(Math.PI / 2 - (y + 0.5) / H * Math.PI);
const lonOf = x => -180 + (x + 0.5) / W * 360, latOf = y => 90 - (y + 0.5) / H * 180;
// pixel → nearest cell
const lut = new Int32Array(W * H); { let cur = 0;
    const step = (p, c) => { for (;;) { let best = c, bd = dot(P(c), p); for (let k = mesh.adjOffset[c]; k < mesh.adjOffset[c + 1]; k++) { const b = mesh.adjList[k], d = dot(P(b), p); if (d > bd) { bd = d; best = b; } } if (best === c) return c; c = best; } };
    for (let y = 0; y < H; y++) { const lat = rad(latOf(y)); for (let x = 0; x < W; x++) { const lon = rad(lonOf(x)); cur = step([Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)], cur); lut[y * W + x] = cur; } } }
const cellMax = new Float32Array(n).fill(-1e9), cellSum = new Float64Array(n), cellArea = new Float64Array(n);
let landArea = 0, landSum = 0; const BANDS = [0, 100, 200, 500, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000], band = new Float64Array(BANDS.length);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (r.ocean[i]) continue; const h = Math.max(0, r.heightM[i]), a = pxArea[y], c = lut[i];
    landArea += a; landSum += h * a; let b = 0; while (b + 1 < BANDS.length && h >= BANDS[b + 1]) b++; band[b] += a;
    if (h > cellMax[c]) cellMax[c] = h; cellSum[c] += h * a; cellArea[c] += a; }
const hypsometry = BANDS.map((b0, k) => ({ fromM: b0, toM: BANDS[k + 1] ?? null, pct: +(100 * band[k] / landArea).toFixed(1) }));
// peaks: the highest pixels, at least 500 km apart
const order = []; for (let i = 0; i < W * H; i++) if (!r.ocean[i] && r.heightM[i] > 4000) order.push(i);
order.sort((a, b) => r.heightM[b] - r.heightM[a]);
const peaks = []; const unit = i => { const y = (i / W) | 0, x = i - y * W, la = rad(latOf(y)), lo = rad(lonOf(x)); return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]; };
for (const i of order) { const v = unit(i); if (peaks.some(p => R * Math.acos(Math.min(1, dot(p.v, v))) < 500)) continue; peaks.push({ v, i }); if (peaks.length >= 12) break; }

// ── today's frame ──
let f = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, fr => { f = fr; });
const T = f.time;
const TYPE = Object.fromEntries(Object.entries(OrogenyType).map(([k, v]) => [v, k.toLowerCase()]));
const landCell = c => cellArea[c] > 0;
const meanH = c => cellSum[c] / cellArea[c];
const peakRows = peaks.map(({ v, i }) => { const c = lut[i], y = (i / W) | 0; return { heightM: Math.round(r.heightM[i]), at: [+latOf(y).toFixed(1), +lonOf(i - y * W).toFixed(1)], belt: f.oroType[c] ? TYPE[f.oroType[c]] : null, quietMyr: f.oroType[c] ? Math.round(T - f.oroLast[c]) : null, crust: f.type[c] }; });

// ── belts by type and quiet age, against the video's wearing (H0 − 4.6 m/Myr × age) ──
const BINS = [[0, 10, 'ativa'], [10, 150, '10–150'], [150, 300, '150–300'], [300, 500, '300–500'], [500, 800, '500–800'], [800, 1e9, 'mais de 800']];
const belts = [];
for (const [t, name] of Object.entries(TYPE)) { if (!+t) continue; for (const [a, b, label] of BINS) {
    const cs = []; for (let c = 0; c < n; c++) if (landCell(c) && f.oroType[c] === +t) { const q = T - f.oroLast[c]; if (q >= a && q < b) cs.push(c); }
    if (cs.length < 5) continue;
    belts.push({ type: name, quiet: label, cells: cs.length, medianM: quant(cs.map(meanH), 0.5), p90MaxM: quant(cs.map(c => cellMax[c]), 0.9), maxM: quant(cs.map(c => cellMax[c]), 1), videoFrom3000M: a === 0 ? 3000 : Math.max(0, Math.round(3000 - EROSION * (a + Math.min(b, 1200)) / 2)) }); } }
// ── flood basalts on land, by age ──
const lipBins = [[0, 100], [100, 200], [200, 300], [300, 500], [500, 800], [800, 1300]];
const lips = lipBins.map(([a, b]) => { const cs = []; for (let c = 0; c < n; c++) if (landCell(c) && f.volcType[c] === VolcanicType.LIP) { const age = T - f.volcAt[c]; if (age >= a && age < b) cs.push(c); }
    return { ageMyr: `${a}–${b}`, cells: cs.length, medianM: quant(cs.map(meanH), 0.5), p90MaxM: quant(cs.map(c => cellMax[c]), 0.9), videoFrom3500M: Math.max(0, Math.round(3500 - EROSION * (a + b) / 2)) }; }).filter(x => x.cells >= 3);
// ── rebound: belts quiet long enough to be flat by the video, against plain land with no belt and no basalt ──
const plain = [], flatByVideo = [], flatRoots = [];
for (let c = 0; c < n; c++) { if (!landCell(c)) continue; const isCont = f.type[c] === CrustType.CONTINENT || f.type[c] === CrustType.CRATON; if (!isCont) continue;
    if (!f.oroType[c] && f.volcType[c] !== VolcanicType.LIP) plain.push(c);
    else if (f.oroType[c] && T - f.oroLast[c] > 650) { flatByVideo.push(c); if (f.rootKm[c] > 20) flatRoots.push(c); } }
const rebound = { plainMedianM: quant(plain.map(meanH), 0.5), plainP90MaxM: quant(plain.map(c => cellMax[c]), 0.9), oldBeltsCells: flatByVideo.length, oldBeltsMedianM: quant(flatByVideo.map(meanH), 0.5), oldBeltsP90MaxM: quant(flatByVideo.map(c => cellMax[c]), 0.9),
    withDeepRootCells: flatRoots.length, withDeepRootMedianM: quant(flatRoots.map(meanH), 0.5), withDeepRootP90MaxM: quant(flatRoots.map(c => cellMax[c]), 0.9) };

const res = { seed: SEED, gravityG: 1, ceilingKm: 9.2, erosionMPerMyr: EROSION, landMeanM: Math.round(landSum / landArea), earthLandMeanM: 840, peaks: peakRows, hypsometry, belts, lips, rebound,
    ice: { iceKm2: m.stats.iceKm2, iceSheets: m.stats.iceSheets } };
fs.writeFileSync(`${out}/log24.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
