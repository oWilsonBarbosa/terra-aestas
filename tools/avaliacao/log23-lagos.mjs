// Terra Aestas against Worldbuilder's Log 23, the lakes: the land mask counts lakes as land, so the lakes come from the
// detailed moment in the planet file (its water raster: fresh, salt, dry pan). Each lake body: area, kind, where.
// Usage: OROGEN=../planet_heightmap_generation node --max-old-space-size=12000 tools/avaliacao/log23-lagos.mjs terra-aestas.orogen OUTDIR
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');
const { readPlanet } = await import(`${OROGEN}/v2/js/save/planet-file.js`);
const { Water } = await import(`${OROGEN}/v2/js/finish/finish-hydro.js`);
const [file, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const planet = await readPlanet(new Blob([fs.readFileSync(file)]));
const m = planet.detail.moment, r = m.raster, W = r.w, H = W >> 1, R = 6371;
const pxArea = y => R * R * (2 * Math.PI / W) * (Math.PI / H) * Math.cos(Math.PI / 2 - (y + 0.5) / H * Math.PI);
// the raster's longitude origin: x = 0 taken as 180°W; ORIGIN_CHECK=mask.png (centred on 9°W) reports how well its sea
// lines up with the exported mask at that origin
const seen = new Uint8Array(W * H), lakes = [];
for (let s = 0; s < W * H; s++) { if (!r.water[s] || seen[s]) continue; const q = [s]; seen[s] = 1; let area = 0, sy = 0, sx = 0, sxc = 0, sxs = 0; const kinds = [0, 0, 0, 0];
    for (let i = 0; i < q.length; i++) { const p = q[i], y = (p / W) | 0, x = p - y * W, a = pxArea(y); area += a; kinds[r.water[p]] += a; sy += y * a; const lon = (x + 0.5) / W * 2 * Math.PI; sxc += Math.cos(lon) * a; sxs += Math.sin(lon) * a;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const yy = y + dy; if (yy < 0 || yy >= H) continue; const j = yy * W + (x + dx + W) % W; if (r.water[j] && !seen[j]) { seen[j] = 1; q.push(j); } } }
    const kind = kinds.indexOf(Math.max(...kinds));
    lakes.push({ areaKm2: Math.round(area), kind: { [Water.FRESH]: 'doce', [Water.SALT]: 'salgado', [Water.PAN]: 'salar seco' }[kind], lat: +(90 - (sy / area + 0.5) / H * 180).toFixed(1), lon: +((((Math.atan2(sxs, sxc) * 180 / Math.PI) - 180) % 360 + 540) % 360 - 180).toFixed(1) }); }
lakes.sort((a, b) => b.areaKm2 - a.areaKm2);
const sum = k => Math.round(lakes.filter(l => !k || l.kind === k).reduce((s, l) => s + l.areaKm2, 0));
let originCheck = null;
if (process.env.ORIGIN_CHECK) { const zlib = await import('node:zlib'); const b = fs.readFileSync(process.env.ORIGIN_CHECK); let o = 8; const idat = []; let MW = 0, MH = 0;
    while (o < b.length) { const len = b.readUInt32BE(o), t = b.toString('ascii', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + len); if (t === 'IHDR') { MW = d.readUInt32BE(0); MH = d.readUInt32BE(4); } if (t === 'IDAT') idat.push(d); o += 12 + len; }
    const raw = zlib.inflateSync(Buffer.concat(idat)); // rows with filter 0 assumed only where it matters: compare the filter-free value sign roughly
    const shift = Math.round((171 - 180 + 360) % 360 / 360 * W) % W;   // mask x = 0 is 171°E (centred on 9°W); raster x = 0 is 180°W
    let agree = 0, tot = 0; for (let y = 0; y < H; y += 8) { if (raw[y * (MW + 1)] !== 0) continue; for (let x = 0; x < W; x += 8) { const mx = (x - shift + W) % W, land = raw[y * (MW + 1) + 1 + mx] > 127; agree += (land === !r.ocean[y * W + x]) ? 1 : 0; tot++; } }
    originCheck = { agreePct: +(100 * agree / Math.max(1, tot)).toFixed(1), samples: tot }; }
const res = { rasterWidth: W, originCheck, engineStats: { water: m.stats.water, closedBasins: m.stats.closedBasins }, lakes: lakes.length, totalKm2: sum(), freshKm2: sum('doce'), saltKm2: sum('salgado'), panKm2: sum('salar seco'), over10kKm2: lakes.filter(l => l.areaKm2 >= 1e4).length, over100kKm2: lakes.filter(l => l.areaKm2 >= 1e5).length, caspianKm2: 371000, biggest: lakes.slice(0, 15) };
fs.writeFileSync(`${out}/log23-lagos.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
