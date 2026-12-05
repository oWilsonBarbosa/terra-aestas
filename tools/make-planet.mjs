// Terra Aestas: builds the world in World Orogen's Evolution engine, headless, and saves it as a planet file (.orogen,
// opens in evolution.html with Load planet…) plus the main maps as equirectangular PNGs.
//
// Usage (from a World Orogen checkout at v3.0.1, with `npm install --no-save delaunator`):
//   node --max-old-space-size=12000 tools/make-planet.mjs /path/to/planet_heightmap_generation OUTDIR
// Env: SEED (9001), CONT (0.13), LEN (1200), ENDING (dispersed), SIM (40000), CELLS (2500000), WIDTH (4096)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [P, OUT] = process.argv.slice(2);
if (!P || !OUT) { console.error('usage: make-planet.mjs ORGEN_DIR OUTDIR'); process.exit(1); }
const G = `${P}/v2/js`, imp = f => import(path.resolve(f));
const { default: Delaunator } = await imp(`${P}/node_modules/delaunator/index.js`);
(await imp(`${P}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await imp(`${G}/core/sim-mesh.js`);
const { runHistory } = await imp(`${G}/app/history-runner.js`);
const { TERRAIN_SCENES } = await imp(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { TerrainPool, FRAME_FIELDS } = await imp(`${G}/terrain/terrain-pool.js`);
const { finishPlanet, finishRaster } = await imp(`${G}/finish/finish.js`);
const { GEO_FRAME_FIELDS, GEOLOGY_READS } = await imp(`${G}/tectonics/model/geology.js`);
const { savePlanet } = await imp(`${G}/save/planet-file.js`);
const { CATALOGUE, produceMap } = await imp(`${G}/evolution/export.js`);
const { heightLutOf } = await imp(`${G}/evolution/looks.js`);
const { seedOf } = await imp(`${G}/core/seed.js`);
globalThis.Path2D ??= class { moveTo() {} lineTo() {} };
globalThis.ImageData ??= class { constructor(a, b, c) { if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(4 * a * b); } else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; } } };

const env = (k, d) => process.env[k] ?? d;
const SEED_TEXT = env('SEED', '9001'), CONT = Number(env('CONT', 0.13)), LEN = Number(env('LEN', 1200)), ENDING = env('ENDING', 'dispersed');
const SIM = Number(env('SIM', 40000)), CELLS = Number(env('CELLS', 2500000)), WIDTH = Number(env('WIDTH', 4096));
const seed = seedOf(SEED_TEXT), t0 = performance.now(), secs = () => `${((performance.now() - t0) / 1000).toFixed(0)} s`;
fs.mkdirSync(`${OUT}/maps`, { recursive: true });

// ── the history (the 'cycle' scene, as evolution.html builds it) ──
const simMesh = buildSimMesh(SIM, 12345), scene = TERRAIN_SCENES.find(s => s.id === 'cycle');
const run = await runHistory({ list: 'terrain', scene, ending: ENDING, start: { continentalFraction: CONT }, lengthMyr: LEN }, simMesh, seed, 10);
const frames = run.frames, last = frames.at(-1);
console.log(`history: ${frames.length} frames to ${last.time.toFixed(0)} Myr (stopped: ${run.stopped}) (${secs()})`);

// ── the present in detail (as the page's Add detail does) ──
const slim = Object.fromEntries([...FRAME_FIELDS, ...GEO_FRAME_FIELDS, ...GEOLOGY_READS].map(k => [k, last[k]]));
slim.plates = last.plates.map(p => p && { quat: p.quat });
const pool = await TerrainPool.create(simMesh);
const out = await finishPlanet({ frame: slim, simMesh, seed, cells: CELLS, pool, closePool: true, climateOptions: {}, onStage: s => console.log(`  ${s} (${secs()})`) });
const raster = finishRaster(out.mesh, out.z, out.ocean, WIDTH, null, out.lake, out.lakeLevel, out.climate.cell, out.geology, out.farming);
const climate = { ...out.climate.page, raster: raster.climate };
delete raster.climate;
raster.drivers = out.drivers;
const fin = { cells: CELLS, raster, rivers: out.rivers, climate, stats: out.stats, secs: (performance.now() - t0) / 1000, climateKey: '0|0' };
console.log(`detail: ${CELLS} cells, ${WIDTH} px (${secs()})`, out.stats);

// ── the planet file ──
const settings = { seed, ...(String(seed) !== SEED_TEXT ? { seedText: SEED_TEXT } : {}), cont: Math.round(CONT * 100), len: LEN, ending: ENDING, sim: SIM, terrain: 160000, greenhouse: 0, rain: 0, more: 0 };
const { blob, bytes } = await savePlanet({ settings, history: { frames, simMesh, simMyr: run.time, steps: run.steps, stopped: run.stopped, snapshotMyr: 10 }, detail: { frame: last, fin } });
fs.writeFileSync(`${OUT}/terra-aestas.orogen`, Buffer.from(await blob.arrayBuffer()));
console.log(`planet file: ${(blob.size / 2 ** 20).toFixed(0)} MB (${(bytes / 2 ** 20).toFixed(0)} MB before compression) (${secs()})`);

// ── the maps, as the Export panel draws them (equirectangular, centred on 0°) ──
function png({ kind, W, H, data }) {
    const ch = kind === 'rgba' ? 4 : 1, depth = kind === 'gray16' ? 16 : 8, bpp = ch * depth / 8, row = W * bpp, raw = Buffer.alloc((row + 1) * H);
    for (let y = 0; y < H; y++) {
        const o = y * (row + 1) + 1;
        if (depth === 16) for (let x = 0; x < W; x++) raw.writeUInt16BE(data[y * W + x], o + 2 * x);
        else raw.set(data.subarray(y * row, (y + 1) * row), o);
    }
    const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
    const crc = b => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
    const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = depth; ihdr[9] = ch === 4 ? 6 : 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
const look = { lut: heightLutOf('relief'), exaggeration: 20, water: false, riverQ: 40, byRegime: false, shaded: true, centerLon: 0, deposit: 'all', frame: last, seed };
const rowOf = id => CATALOGUE.flatMap(g => g.rows).find(r => r.id === id);
const jobs = [
    ['relevo-cor', 'color', { variant: 'colour' }],
    ['satelite', 'satellite', { variant: 'colour', season: 'year' }],
    ['koppen', 'koppen', { variant: 'colour' }],
    ['koppen-indice', 'koppen', { variant: 'data', file: rowOf('koppen').data[0] }],
    ['altura-16bit', 'heightmap', { variant: 'data', file: rowOf('heightmap').data[0] }],
    ['terra-altura-16bit', 'landheightmap', { variant: 'data', file: rowOf('landheightmap').data[0] }],
    ['mascara-terra', 'landmask', { variant: 'data', file: rowOf('landmask').data[0] }],
];
for (const [name, id, job] of jobs) {
    try { const r = produceMap(fin, WIDTH, look, { ...job, row: rowOf(id) }); fs.writeFileSync(`${OUT}/maps/${name}.png`, png(r)); console.log(`map ${name} (${secs()})`); }
    catch (e) { console.log(`map ${name} failed: ${e.message}`); }
}
fs.writeFileSync(`${OUT}/stats.json`, JSON.stringify({ seed: SEED_TEXT, cont: CONT, len: LEN, ending: ENDING, sim: SIM, cells: CELLS, width: WIDTH, endMyr: last.time, stopped: run.stopped, stats: out.stats }, null, 1));
console.log(`done (${secs()})`);
