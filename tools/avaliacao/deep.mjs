// A closer look at one Evolution world: its history frame by frame, paleo maps, and the present at finer detail with a
// higher sea, its climate, continents and rivers.  Usage: CONT=0.25 SEA=0.25 CELLS=640000 node deep.mjs OUTDIR SEED
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');   // a World Orogen checkout (v3.0.1)
const P = OROGEN, G = `${P}/v2/js`;
const { default: Delaunator } = await import(`${P}/node_modules/delaunator/index.js`);
(await import(`${P}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, OrogenyType } = await import(`${G}/tectonics/model/crust.js`);
const { EventKind } = await import(`${G}/tectonics/model/world.js`);
const { synthesizeTerrain } = await import(`${G}/terrain/synthesize.js`);
const { terrainMesh } = await import(`${G}/terrain/terrain-mesh.js`);
const { planetClimate } = await import(`${G}/climate/climate.js`);
const { KOPPEN_CLASSES } = await import(`${G}/climate/koppen.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out, sa] = process.argv.slice(2);
const CONT = Number(process.env.CONT ?? 0.25), SEA = Number(process.env.SEA ?? 0.25), CELLS = Number(process.env.CELLS ?? 640000);
fs.mkdirSync(out, { recursive: true });
const seed = seedOf(sa), SCENE = TERRAIN_SCENES.find(s => s.id === 'cycle');
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2;
const W = 720, H = 360;
const dot = (p, xyz, i) => p[0] * xyz[3 * i] + p[1] * xyz[3 * i + 1] + p[2] * xyz[3 * i + 2];
const pix = (r, c) => { const lat = Math.PI / 2 - (r + 0.5) / H * Math.PI, lon = (c + 0.5) / W * 2 * Math.PI - Math.PI; return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]; };
function nearestMap(m) {      // each pixel's nearest cell, by a greedy walk from the previous pixel's
    const map = new Int32Array(W * H); let s = 0;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
        const p = pix(r, c); let sd = dot(p, m.xyz, s);
        for (let it = 0; it < 5000; it++) { let moved = false; for (let k = m.adjOffset[s]; k < m.adjOffset[s + 1]; k++) { const b = m.adjList[k], d = dot(p, m.xyz, b); if (d > sd) { sd = d; s = b; moved = true; } } if (!moved) break; }
        map[r * W + c] = s;
    }
    return map;
}
const simMap = nearestMap(mesh);
const comps = (N, adjO, adjL, inSet) => {
    const id = new Int32Array(N).fill(-1), res = [];
    for (let s = 0; s < N; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = adjO[q[i]]; k < adjO[q[i] + 1]; k++) { const b = adjL[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
};

// ── the history ──
const SNAP = new Set([0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100]);
const series = [], paleo = {};
let last = null; const t0 = performance.now();
const r = await runHistory({ list: 'terrain', scene: SCENE, ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seed, 10, () => {}, f => {
        last = f;
        const isC = w => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
        const { res } = comps(n, mesh.adjOffset, mesh.adjList, isC);
        const sizes = res.map(q => q.length * A).sort((a, b) => b - a), tot = sizes.reduce((a, b) => a + b, 0);
        let act = {}; for (let w = 0; w < n; w++) if (isC(w) && f.oroType[w] && f.time - f.oroLast[w] <= 10) act[f.oroType[w]] = (act[f.oroType[w]] ?? 0) + A;
        series.push({ t: Math.round(f.time), largest: +(sizes[0] / tot).toFixed(3), masses: sizes.filter(a => a >= 1e6).length, contMkm2: +(tot / 1e6).toFixed(1),
            activeMkm2: Object.fromEntries(Object.entries(act).map(([k, v]) => [Object.keys(OrogenyType).find(x => OrogenyType[x] == k), +(v / 1e6).toFixed(2)])) });
        const tr = Math.round(f.time);
        if (SNAP.has(tr) && !paleo[tr]) { const g = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { const w = simMap[i]; g[i] = f.type[w] + (f.oroType[w] && f.time - f.oroLast[w] <= 10 ? 10 * f.oroType[w] : 0); } paleo[tr] = g; }
    });
const f = last, T = f.time, histSecs = (performance.now() - t0) / 1000;
for (const [t, g] of Object.entries(paleo)) fs.writeFileSync(`${out}/paleo_${t}.u8`, Buffer.from(g.buffer));
{ const g = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { const w = simMap[i]; g[i] = f.type[w] + (f.oroType[w] && T - f.oroLast[w] <= 10 ? 10 * f.oroType[w] : 0); } fs.writeFileSync(`${out}/paleo_${Math.round(T)}.u8`, Buffer.from(g.buffer)); }
const events = (f.events ?? []).map(e => ({ ...e, time: +e.time.toFixed(1) }));
fs.writeFileSync(`${out}/events.json`, JSON.stringify(events));
fs.writeFileSync(`${out}/series.json`, JSON.stringify(series));

// ── the present ──
const tm = terrainMesh(CELLS), N = tm.numCells, TA = 4 * Math.PI * 6371 ** 2 / N;
const S = synthesizeTerrain(f, mesh, tm, { seed, carve: true, seaKm: SEA });
const Hk = S.heightKm, drain = S.drainage, recv = S.receivers;
const CL = planetClimate({ xyz: tm.xyz, elevKm: Hk, axes: 'z-up' }), KC = CL.cell.koppen;
const grp = i => KOPPEN_CLASSES[KC[i]].code[0];
// the continents: land components on the terrain mesh
const { id: cid, res: lands } = comps(N, tm.adjOffset, tm.adjList, i => Hk[i] > 0);
const order = lands.map((q, k) => [k, q.length]).sort((a, b) => b[1] - a[1]);
const latOf = i => Math.asin(tm.xyz[3 * i + 2]) * 180 / Math.PI, lonOf = i => Math.atan2(tm.xyz[3 * i + 1], tm.xyz[3 * i]) * 180 / Math.PI;
const conts = [];
for (const [k, len] of order) {
    if (len * TA < 0.5e6) break;
    const q = lands[k]; let sx = 0, sy = 0, sz = 0, lo = 90, hi = -90, top = -1, sumH = 0, kg = { A: 0, B: 0, C: 0, D: 0, E: 0 }, a2 = 0;
    for (const i of q) { sx += tm.xyz[3 * i]; sy += tm.xyz[3 * i + 1]; sz += tm.xyz[3 * i + 2]; const la = latOf(i); lo = Math.min(lo, la); hi = Math.max(hi, la); if (top < 0 || Hk[i] > Hk[top]) top = i; sumH += Hk[i]; if (KC[i]) kg[grp(i)]++; if (Hk[i] > 2) a2++; }
    const L = Math.hypot(sx, sy, sz);
    for (const g in kg) kg[g] = +(kg[g] / q.length).toFixed(3);
    conts.push({ rank: conts.length + 1, areaMkm2: +(len * TA / 1e6).toFixed(2), centre: [+(Math.asin(sz / L) * 180 / Math.PI).toFixed(1), +(Math.atan2(sy, sx) * 180 / Math.PI).toFixed(1)],
        latRange: [+lo.toFixed(1), +hi.toFixed(1)], meanKm: +(sumH / q.length).toFixed(2), peakKm: +Hk[top].toFixed(2), peakAt: [+latOf(top).toFixed(1), +lonOf(top).toFixed(1)], above2: +(a2 / q.length).toFixed(3), koppen: kg });
}
// the rivers: mouths (a land cell draining into the sea) by drainage area
const mouths = [];
for (let i = 0; i < N; i++) if (Hk[i] > 0 && recv[i] < 0) mouths.push(i);
mouths.sort((a, b) => drain[b] - drain[a]);
const rivers = mouths.slice(0, 12).map(i => ({ mouth: [+latOf(i).toFixed(1), +lonOf(i).toFixed(1)], drainageMkm2: +(drain[i] / 1e6).toFixed(2), continent: conts.findIndex(c => lands[order[c.rank - 1][0]].includes?.(i)) }));
// for each river, its continent (by component id)
for (const rv of rivers) { const i = mouths[rivers.indexOf(rv)]; const k = cid[i]; rv.continent = order.findIndex(o => o[0] === k) + 1; }
// grids
const tmap = nearestMap(tm);
const hg = new Float32Array(W * H), kgd = new Uint8Array(W * H), dg = new Float32Array(W * H);
for (let p = 0; p < W * H; p++) { const i = tmap[p]; hg[p] = Hk[i]; kgd[p] = KC[i]; dg[p] = Hk[i] > 0 ? drain[i] : 0; }
fs.writeFileSync(`${out}/h.f32`, Buffer.from(hg.buffer)); fs.writeFileSync(`${out}/kop.u8`, Buffer.from(kgd.buffer)); fs.writeFileSync(`${out}/drain.f32`, Buffer.from(dg.buffer));
let land = 0, a2 = 0; const kgAll = { A: 0, B: 0, C: 0, D: 0, E: 0 };
for (let i = 0; i < N; i++) if (Hk[i] > 0) { land++; if (Hk[i] > 2) a2++; if (KC[i]) kgAll[grp(i)]++; }
for (const g in kgAll) kgAll[g] = +(kgAll[g] / land).toFixed(3);
const kinds = {}; for (const e of events) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
const summary = { seed: sa, cont: CONT, seaKm: SEA, cells: CELLS, endMyr: Math.round(T), histSecs: Math.round(histSecs), landShare: +(land / N).toFixed(3), above2OfLand: +(a2 / land).toFixed(3), koppen: kgAll, continents: conts, rivers, eventCounts: kinds };
fs.writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary));
