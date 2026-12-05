// Run Evolution's history (the 'cycle' scene, as evolution.html does) for some seeds, end each as "dispersed",
// and measure the final world against the Worldbuilder's Log / Worldbuilding Pasta rules.
// Usage: node score.mjs OUTDIR seed1 seed2 ...
import fs from 'node:fs';
import { resolve } from 'node:path';
const OROGEN = resolve(process.env.OROGEN ?? '../planet_heightmap_generation');   // a World Orogen checkout (v3.0.1)
const G = `${OROGEN}/v2/js`;
const { default: Delaunator } = await import(`${OROGEN}/node_modules/delaunator/index.js`);
(await import(`${OROGEN}/js/sphere-mesh.js`)).setDelaunator(Delaunator);
const { buildSimMesh } = await import(`${G}/core/sim-mesh.js`);
const { TERRAIN_SCENES } = await import(`${G}/tectonics/scenarios/terrain-scenes.js`);
const { runHistory } = await import(`${G}/app/history-runner.js`);
const { CrustType, OrogenyType } = await import(`${G}/tectonics/model/crust.js`);
const { EventKind } = await import(`${G}/tectonics/model/world.js`);
const { Margin } = await import(`${G}/tectonics/measure.js`);
const { synthesizeTerrain } = await import(`${G}/terrain/synthesize.js`);
const { terrainMesh } = await import(`${G}/terrain/terrain-mesh.js`);
const { planetClimate } = await import(`${G}/climate/climate.js`);
const { KOPPEN_CLASSES } = await import(`${G}/climate/koppen.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out, ...seedArgs] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const SCENE = TERRAIN_SCENES.find(s => s.id === 'cycle');
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, SPH = 4 * Math.PI * 6371 ** 2;
const tm = terrainMesh(160000);

function comps(inSet, m = mesh) {
    const N = m.numCells, id = new Int32Array(N).fill(-1), res = [];
    for (let s = 0; s < N; s++) {
        if (!inSet(s) || id[s] >= 0) continue;
        const q = [s]; id[s] = res.length;
        for (let i = 0; i < q.length; i++) for (let k = m.adjOffset[q[i]]; k < m.adjOffset[q[i] + 1]; k++) { const b = m.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } }
        res.push(q);
    }
    return res.sort((a, b) => b.length - a.length);
}
function hops(src) {           // BFS hop distance from cells where src
    const d = new Int32Array(n).fill(1e9), q = [];
    for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; q.push(w); }
    for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } }
    return d;
}
const EDGE_KM = Math.PI * 6371 / Math.sqrt(n) * 1.1;

for (const sa of seedArgs) {
    const seed = seedOf(sa), t0 = performance.now();
    let last = null, events = null, maxHim = 0, maxLar = 0, frames = 0;
    const r = await runHistory({ list: 'terrain', scene: SCENE, ending: 'dispersed', start: { continentalFraction: Number(process.env.CONT ?? 0.30) }, lengthMyr: 1200, collect: false },
        mesh, seed, 10, () => {}, f => {
            frames++; last = f;
            let h = 0, l = 0; for (let w = 0; w < n; w++) { if (f.oroType[w] === OrogenyType.HIMALAYAN) h++; else if (f.oroType[w] === OrogenyType.LARAMIDE) l++; }
            maxHim = Math.max(maxHim, h * A); maxLar = Math.max(maxLar, l * A);
        });
    const f = last, T = f.time;
    events = f.events ?? [];
    const isCont = w => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
    let cont = 0, arc = 0; for (let w = 0; w < n; w++) { if (isCont(w)) cont++; if (f.type[w] === CrustType.ARC) arc++; }
    const masses = comps(isCont).map(c => c.length * A).filter(a => a >= 1e6);
    const cratons = comps(w => f.type[w] === CrustType.CRATON).filter(c => c.length * A >= 0.3e6).length;
    // belts on continental crust, by type, active (last ≤ 10 Myr ago) or old
    const belt = {}; let oldBelt = 0, ancientBelt = 0;
    for (let w = 0; w < n; w++) {
        if (!isCont(w)) continue;
        const t = f.oroType[w]; if (t) belt[t] = (belt[t] ?? 0) + A;
        const ages = [];
        if (t && t !== OrogenyType.RIFT) ages.push(T - f.oroLast[w]);
        if (f.prevType[w] && f.prevType[w] !== OrogenyType.RIFT) ages.push(T - f.prevLast[w]);
        if (ages.some(a => a > 300)) oldBelt += A;
        if (ages.some(a => a > 600)) ancientBelt += A;
    }
    // coasts: leading coasts with a trench
    let lead = 0, leadActive = 0, coast = 0, active = 0;
    for (let w = 0; w < n; w++) { const m = f.margin[w]; if (!m) continue; coast++; const ty = m & Margin.TYPE; if (ty === Margin.ACTIVE) active++; if (m & Margin.LEADING) { lead++; if (ty === Margin.ACTIVE) leadActive++; } }
    // open-ocean arc crust far (>1500 km) from continents
    const dc = hops(isCont); let farArc = 0; for (let w = 0; w < n; w++) if (f.type[w] === CrustType.ARC && dc[w] * EDGE_KM > 1500) farArc += A;
    // plates
    const pc = new Map(); for (let w = 0; w < n; w++) if (f.owner[w] >= 0) pc.set(f.owner[w], (pc.get(f.owner[w]) ?? 0) + 1);
    const plateShares = [...pc.values()].map(c => c / n).sort((a, b) => b - a);
    // the history
    const kinds = {}; for (const e of events) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
    const supers = events.filter(e => e.kind === EventKind.SUPERCONTINENT).map(e => Math.round(e.time));
    // terrain
    const H = synthesizeTerrain(f, mesh, tm, { seed, carve: true }).heightKm;
    { const SEA = Number(process.env.SEA ?? 0); if (SEA) for (let i = 0; i < H.length; i++) H[i] -= SEA; }
    const CL = planetClimate({ xyz: tm.xyz, elevKm: H, axes: 'z-up' }), KC = CL.cell.koppen;
    const kg = { A: 0, B: 0, C: 0, D: 0, E: 0 }; let kl = 0; for (let i = 0; i < KC.length; i++) if (KC[i]) { kl++; kg[KOPPEN_CLASSES[KC[i]].code[0]]++; }
    for (const g in kg) kg[g] = +(kg[g] / kl).toFixed(3);
    const kopG = new Uint8Array(360 * 180);
    let land = 0, above2 = 0, above1 = 0; for (let i = 0; i < H.length; i++) if (H[i] > 0) { land++; if (H[i] > 2) above2++; if (H[i] > 1) above1++; }
    // a 360x180 height grid (nearest terrain cell) for the maps
    const grid = new Float32Array(360 * 180), crustG = new Uint8Array(360 * 180), oroG = new Uint8Array(360 * 180);
    { const N = tm.numCells, cell = new Int32Array(360 * 180).fill(-1), best = new Float32Array(360 * 180).fill(-2);
      for (let i = 0; i < N; i++) {
          const x = tm.xyz[3 * i], y = tm.xyz[3 * i + 1], z = tm.xyz[3 * i + 2];
          const lat = Math.asin(Math.max(-1, Math.min(1, z))), lon = Math.atan2(y, x);
          const r = Math.min(179, Math.floor((Math.PI / 2 - lat) / Math.PI * 180)), c = Math.min(359, Math.floor((lon + Math.PI) / (2 * Math.PI) * 360));
          cell[r * 360 + c] = i;
      }
      // fill gaps by nearest via brute angular search on a coarse level: use sim mesh nearest for crust, terrain for height
      for (let r = 0; r < 180; r++) for (let c = 0; c < 360; c++) {
          const lat = Math.PI / 2 - (r + 0.5) / 180 * Math.PI, lon = (c + 0.5) / 360 * 2 * Math.PI - Math.PI;
          const p = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
          let bi = cell[r * 360 + c];
          if (bi < 0) { let bd = -2; for (let dr = -2; dr <= 2; dr++) for (let dcc = -3; dcc <= 3; dcc++) { const rr = r + dr, cc = (c + dcc + 360) % 360; if (rr < 0 || rr > 179) continue; const j = cell[rr * 360 + cc]; if (j < 0) continue; const d = p[0] * tm.xyz[3 * j] + p[1] * tm.xyz[3 * j + 1] + p[2] * tm.xyz[3 * j + 2]; if (d > bd) { bd = d; bi = j; } } }
          grid[r * 360 + c] = bi >= 0 ? H[bi] : 0; kopG[r * 360 + c] = bi >= 0 ? KC[bi] : 0;
          // sim cell nearest (coarse brute force over sim mesh is too slow; walk greedily)
          let s = 0, sd = -2; for (let it = 0; it < 400; it++) { let moved = false; for (let k = mesh.adjOffset[s]; k < mesh.adjOffset[s + 1]; k++) { const b = mesh.adjList[k]; const d = p[0] * mesh.xyz[3 * b] + p[1] * mesh.xyz[3 * b + 1] + p[2] * mesh.xyz[3 * b + 2]; if (d > sd) { sd = d; s = b; moved = true; } } if (!moved) break; }
          crustG[r * 360 + c] = f.type[s]; oroG[r * 360 + c] = f.oroType[s];
      } }
    fs.writeFileSync(`${out}/${sa}_h.f32`, Buffer.from(grid.buffer)); fs.writeFileSync(`${out}/${sa}_crust.u8`, Buffer.from(crustG.buffer)); fs.writeFileSync(`${out}/${sa}_oro.u8`, Buffer.from(oroG.buffer)); fs.writeFileSync(`${out}/${sa}_kop.u8`, Buffer.from(kopG.buffer));
    const res = { koppen: kg,
        seed: sa, secs: Math.round((performance.now() - t0) / 1000), endMyr: Math.round(T), reached: r.stopped,
        landShare: land / H.length, above2OfLand: above2 / land, above1OfLand: above1 / land,
        contCrustShare: cont * A / SPH, landmasses: masses.length, landmassMkm2: masses.map(a => +(a / 1e6).toFixed(1)),
        largestShareOfCont: masses[0] / (cont * A), cratons,
        beltMkm2: Object.fromEntries(Object.entries(belt).map(([k, v]) => [Object.keys(OrogenyType).find(x => OrogenyType[x] == k), +(v / 1e6).toFixed(2)])),
        oldBeltShare: oldBelt / (cont * A), ancientBeltShare: ancientBelt / (cont * A),
        maxHimalayanMkm2: +(maxHim / 1e6).toFixed(2), maxLaramideMkm2: +(maxLar / 1e6).toFixed(2),
        leadingActiveShare: lead ? leadActive / lead : 0, activeCoastShare: coast ? active / coast : 0,
        farArcMkm2: +(farArc / 1e6).toFixed(2), plates: plateShares.filter(s => s >= 0.01).length, largestPlate: plateShares[0],
        supercontinents: supers, rifts: kinds[EventKind.RIFT] ?? 0, sutures: kinds[EventKind.SUTURE] ?? 0, docks: kinds[EventKind.DOCK] ?? 0,
        lips: kinds[EventKind.LIP] ?? 0, flatSlabs: kinds[EventKind.SLAB_FLAT] ?? 0,
    };
    fs.writeFileSync(`${out}/${sa}.json`, JSON.stringify(res, null, 1));
    console.log(JSON.stringify(res));
}
