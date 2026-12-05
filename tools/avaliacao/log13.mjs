// Terra Aestas against Worldbuilder's Log 13 (the second break): for every pair of cratons that were neighbours in S1,
// when they part (no longer one landmass) and whether they meet again; and, for each parting, the video's flow-line
// tests on the pair: opening rate over the first 50 and 100 Myr, the sharpest turn of the opening in 10 Myr, and whether
// the gap ever closes in that time. Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log13.mjs OUTDIR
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
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13), NEAR_KM = Number(process.env.NEAR_KM ?? 1200);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371;
const deg = r => r * 180 / Math.PI;
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
const P = w => [xyz[3 * w], xyz[3 * w + 1], xyz[3 * w + 2]];
const centroid = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return [x / L, y / L, z / L]; };
const gc = (a, b) => R * Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
function bearing(a, b) { const la1 = Math.asin(a[2]), lo1 = Math.atan2(a[1], a[0]), la2 = Math.asin(b[2]), lo2 = Math.atan2(b[1], b[0]); const y = Math.sin(lo2 - lo1) * Math.cos(la2), x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1); return (deg(Math.atan2(y, x)) + 360) % 360; }

let units = null, nearPairs = null; const track = []; let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f;
        if (!units) {
            const { res } = comps(w => f.type[w] === CrustType.CRATON);
            const qs = res.filter(q => q.length * A >= 0.1e6).sort((a, b) => b.length - a.length);
            units = qs.map(q => f.terrane[q[0]]);
            // neighbours in S1: the cratons' nearest cells within NEAR_KM
            nearPairs = [];
            for (let i = 0; i < qs.length; i++) for (let j = i + 1; j < qs.length; j++) {
                let best = 1e9; for (const a of qs[i]) { const pa = P(a); for (const b of qs[j]) { const d = gc(pa, P(b)); if (d < best) best = d; } }
                if (best <= NEAR_KM) nearPairs.push([i, j, Math.round(best)]);
            }
        }
        const masses = comps(w => isC(f, w)), ix = new Map(units.map((u, i) => [u, i])), byU = units.map(() => []);
        for (let w = 0; w < n; w++) if (f.type[w] === CrustType.CRATON && ix.has(f.terrane[w])) byU[ix.get(f.terrane[w])].push(w);
        track.push({ t: Math.round(f.time), u: byU.map(q => { if (!q.length) return null; const mc = new Map(); for (const w of q) mc.set(masses.id[w], (mc.get(masses.id[w]) ?? 0) + 1); return { c: centroid(q), mass: [...mc.entries()].sort((a, b) => b[1] - a[1])[0][0] }; }) });
    });
const K = i => `K${i + 1}`;
const pairs = nearPairs.map(([i, j, km]) => {
    const together = track.map(fr => fr.u[i] && fr.u[j] && fr.u[i].mass === fr.u[j].mass);
    const k0 = together.indexOf(false); if (k0 < 0) return { pair: `${K(i)}|${K(j)}`, s1GapKm: km, parts: null };
    const back = together.indexOf(true, k0); const t0 = track[k0].t;
    // the opening after parting: 10 Myr samples over 100 Myr
    const s = track.filter(fr => fr.t >= t0 - 10 && fr.t <= t0 + 100 && fr.u[i] && fr.u[j]).map(fr => ({ t: fr.t, d: gc(fr.u[i].c, fr.u[j].c), b: bearing(fr.u[i].c, fr.u[j].c) }));
    let maxTurn = 0, closes = false; for (let k = 1; k < s.length; k++) { maxTurn = Math.max(maxTurn, Math.abs(((s[k].b - s[k - 1].b + 540) % 360) - 180)); if (s[k].d < s[k - 1].d - 50) closes = true; }
    const rate = dt => { const a = s[0], b = s.filter(x => x.t <= t0 + dt).at(-1); return b && b.t > a.t ? +((b.d - a.d) / (b.t - a.t) / 10).toFixed(1) : null; };
    return { pair: `${K(i)}|${K(j)}`, s1GapKm: km, parts: t0, meetsAgain: back >= 0 ? track[back].t : null, open50: rate(50), open100: rate(100), maxTurn10: Math.round(maxTurn), closesWithin100: closes };
}).sort((a, b) => (a.parts ?? 1e9) - (b.parts ?? 1e9));
// group counts through the first 200 Myr
const groupCount = track.filter(fr => fr.t <= 200 && fr.t % 10 === 0).map(fr => [fr.t, new Set(fr.u.filter(Boolean).map(u => u.mass)).size]);
const rifts = last.events.filter(e => e.kind === 'rift' && e.time <= 200).map(e => ({ t: +e.time.toFixed(0), cause: e.data?.cause, lengthKm: Math.round(e.data?.lengthKm ?? 0), plate: e.data?.plate, fresh: e.data?.fresh }));
const res = { seed: SEED, nearKm: NEAR_KM, pairs, groupCount, rifts };
fs.writeFileSync(`${out}/log13.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
