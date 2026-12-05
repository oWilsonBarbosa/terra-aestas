// Draws Terra Aestas's maps again from its planet file, centred on another longitude (the Export panel's centre).
// Usage: CENTER=-9 node --max-old-space-size=12000 tools/export-maps.mjs ORGEN_DIR terra-aestas.orogen OUTDIR
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const [P, FILE, OUT] = process.argv.slice(2);
const G = `${P}/v2/js`, imp = f => import(path.resolve(f));
const { readPlanet } = await imp(`${G}/save/planet-file.js`);
const { CATALOGUE, produceMap } = await imp(`${G}/evolution/export.js`);
const { heightLutOf } = await imp(`${G}/evolution/looks.js`);
globalThis.Path2D ??= class { moveTo() {} lineTo() {} };
globalThis.ImageData ??= class { constructor(a, b, c) { if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(4 * a * b); } else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; } } };
const CENTER = Number(process.env.CENTER ?? 0), WIDTH = Number(process.env.WIDTH ?? 4096), t0 = performance.now(), secs = () => `${((performance.now() - t0) / 1000).toFixed(0)} s`;
const planet = await readPlanet(new Blob([fs.readFileSync(FILE)]));
const fin = planet.detail.moment, seed = planet.manifest.settings.seed;
fs.mkdirSync(`${OUT}/maps`, { recursive: true });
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
const look = { lut: heightLutOf('relief'), exaggeration: 20, water: false, riverQ: 40, byRegime: false, shaded: true, centerLon: CENTER, deposit: 'all', seed };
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
