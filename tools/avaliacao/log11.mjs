// Terra Aestas against Worldbuilder's Log 11 (the first 100 Myr): follows each craton of S1 through the history by its
// tectonic-unit id (the crust's `terrane`), links them to today's continents, and measures the video's two checks —
// continental speeds, and the flow of the first ocean (its width and whether its opening turns abruptly).
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log11.mjs OUTDIR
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
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, xyz = mesh.xyz, R = 6371;
const EDGE = Math.PI * R / Math.sqrt(n);
const deg = r => r * 180 / Math.PI;
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
const centroid = q => { let x = 0, y = 0, z = 0; for (const w of q) { x += xyz[3 * w]; y += xyz[3 * w + 1]; z += xyz[3 * w + 2]; } const L = Math.hypot(x, y, z); return L ? [x / L, y / L, z / L] : null; };
const ll = v => v && [+deg(Math.asin(v[2])).toFixed(1), +deg(Math.atan2(v[1], v[0])).toFixed(1)];
const gc = (a, b) => R * Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
function bearing(a, b) {            // initial compass bearing from a to b
    const la1 = Math.asin(a[2]), lo1 = Math.atan2(a[1], a[0]), la2 = Math.asin(b[2]), lo2 = Math.atan2(b[1], b[0]);
    const y = Math.sin(lo2 - lo1) * Math.cos(la2), x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1);
    return (deg(Math.atan2(y, x)) + 360) % 360;
}

// ── run, keeping per frame: each craton unit's cells' centroid, plate, landmass ──
let units = null;                    // terrane ids of S1's cratons, biggest first
const track = [];                    // per frame: { t, units: [{c, plate, mass}], groups }
const oceanBorn = { first100: 0 };
let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f;
        if (!units) {
            const { res } = comps(w => f.type[w] === CrustType.CRATON);
            units = res.filter(q => q.length * A >= 0.1e6).sort((a, b) => b.length - a.length).map(q => {
                const c = new Map(); for (const w of q) c.set(f.terrane[w], (c.get(f.terrane[w]) ?? 0) + 1);
                const [id, k] = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
                return { terrane: id, purity: +(k / q.length).toFixed(2), areaMkm2: +(q.length * A / 1e6).toFixed(2) };
            });
        }
        const masses = comps(w => isC(f, w)), byU = units.map(() => []);
        const ix = new Map(units.map((u, i) => [u.terrane, i]));
        for (let w = 0; w < n; w++) if (f.type[w] === CrustType.CRATON && ix.has(f.terrane[w])) byU[ix.get(f.terrane[w])].push(w);
        track.push({ t: Math.round(f.time), units: byU.map(q => { if (!q.length) return null; const pc = new Map(), mc = new Map(); for (const w of q) { pc.set(f.owner[w], (pc.get(f.owner[w]) ?? 0) + 1); mc.set(masses.id[w], (mc.get(masses.id[w]) ?? 0) + 1); }
            return { c: centroid(q), cells: q.length, plate: [...pc.entries()].sort((a, b) => b[1] - a[1])[0][0], mass: [...mc.entries()].sort((a, b) => b[1] - a[1])[0][0] }; }) });
    });
const T = last.time;

// ── groups: which cratons share a landmass, at each 10 Myr up to 100 ──
const groupsAt = t => { const fr = track.find(x => x.t === t); if (!fr) return null; const g = new Map(); fr.units.forEach((u, i) => { if (u) g.set(u.mass, [...(g.get(u.mass) ?? []), `K${i + 1}`]); }); return [...g.values()].sort((a, b) => b.length - a.length); };
const groups = Object.fromEntries([0, 10, 20, 30, 50, 70, 100, 200, 500, 990, Math.round(T)].map(t => [t, groupsAt(t)]));

// ── speeds: each craton's centroid displacement, cm/yr (km/Myr ÷ 10), in 50 Myr steps ──
const at = t => track.find(x => x.t === t);
const speed = (i, t0, t1) => { const a = at(t0)?.units[i], b = at(t1)?.units[i]; return a && b ? +(gc(a.c, b.c) / (t1 - t0) / 10).toFixed(2) : null; };
const steps = []; for (let t = 0; t + 50 <= Math.round(T); t += 50) steps.push([t, t + 50]);
const speeds = units.map((u, i) => ({ k: `K${i + 1}`, first: [speed(i, 0, 50), speed(i, 50, 100)], all: steps.map(([a, b]) => speed(i, a, b)) }));
const allSteps = speeds.flatMap(s => s.all).filter(v => v != null).sort((a, b) => a - b);
const pct = (lo, hi) => +(100 * allSteps.filter(v => v >= lo && v < hi).length / allSteps.length).toFixed(0);
const speedStats = { steps: allSteps.length, median: allSteps[allSteps.length >> 1], max: allSteps.at(-1), under1: pct(0, 1), from1to4: pct(1, 4), from4to8: pct(4, 8), over8: pct(8, 1e9),
    fastest: speeds.flatMap(s => s.all.map((v, j) => [v, s.k, steps[j][0]])).filter(x => x[0] != null).sort((a, b) => b[0] - a[0]).slice(0, 5) };
// ten-Myr speeds too (the video's kinematics tool reads instants, not 50 Myr means)
const tenMyr = []; for (let i = 0; i < units.length; i++) for (let t = 0; t + 10 <= Math.round(T); t += 10) { const v = speed(i, t, t + 10); if (v != null) tenMyr.push(v); }
tenMyr.sort((a, b) => a - b);
speedStats.tenMyr = { median: tenMyr[tenMyr.length >> 1], p95: tenMyr[Math.floor(tenMyr.length * 0.95)], max: tenMyr.at(-1) };

// ── the first ocean: the two groups apart at 50 Myr whose cratons were nearest in S1 ──
const g50 = at(50).units, g0 = at(0).units;
let pair = null, best = 1e9;
for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) { if (!g50[i] || !g50[j] || g50[i].mass === g50[j].mass) continue; const d = gc(g0[i].c, g0[j].c); if (d < best) { best = d; pair = [i, j]; } }
const flow = [];
if (pair) {
    const [i, j] = pair; let prevB = null;
    for (const fr of track) {
        if (fr.t > 150) break;
        const a = fr.units[i], b = fr.units[j]; if (!a || !b) continue;
        const d = gc(a.c, b.c), br = bearing(a.c, b.c);
        flow.push({ t: fr.t, kmApart: Math.round(d), bearing: Math.round(br), turn: prevB == null ? 0 : Math.round(Math.abs(((br - prevB + 540) % 360) - 180)) });
        prevB = br;
    }
}
// opening rate in cm/yr per 10 Myr
for (let k = 1; k < flow.length; k++) flow[k].openCmYr = +((flow[k].kmApart - flow[k - 1].kmApart) / (flow[k].t - flow[k - 1].t) / 10).toFixed(2);

// ── the cratons today: continent and plate ──
const landsNow = comps(w => isC(last, w)).res.sort((a, b) => b.length - a.length).filter(q => q.length * A >= 5e6);
const contOf = new Int32Array(n); landsNow.forEach((q, i) => { for (const w of q) contOf[w] = i + 1; });
const today = units.map((u, i) => {
    const fr = track.at(-1).units[i]; if (!fr) return { k: `K${i + 1}`, gone: true };
    const ws = []; for (let w = 0; w < n; w++) if (last.type[w] === CrustType.CRATON && last.terrane[w] === u.terrane) ws.push(w);
    const cc = new Map(); for (const w of ws) cc.set(contOf[w], (cc.get(contOf[w]) ?? 0) + 1);
    return { k: `K${i + 1}`, terrane: u.terrane, startArea: u.areaMkm2, areaNow: +(ws.length * A / 1e6).toFixed(2), at: ll(fr.c), continent: `C${[...cc.entries()].sort((a, b) => b[1] - a[1])[0][0]}`, plate: fr.plate };
});
// plate numbers: 100 per continent (by today's rank), +10 per craton by size inside it
const byCont = {}; today.forEach(t => { if (!t.gone) (byCont[t.continent] ??= []).push(t); });
for (const [c, list] of Object.entries(byCont)) list.sort((a, b) => b.startArea - a.startArea).forEach((t, j) => { t.gplates = 100 * Number(c.slice(1)) + 10 * j; });

// ── the ocean of the first 100 Myr still there today ──
let ocean = 0, early = 0; for (let w = 0; w < n; w++) if (last.owner[w] >= 0 && last.type[w] === CrustType.OCEAN) { ocean++; if (last.formedAt[w] >= 0 && last.formedAt[w] <= 100) early++; }

const res = { seed: SEED, units: units.map((u, i) => ({ k: `K${i + 1}`, ...u })), groups, speeds, speedStats, flowPair: pair && pair.map(i => `K${i + 1}`), flow, today,
    oceanFrom0to100Pct: +(100 * early / ocean).toFixed(1) };
fs.writeFileSync(`${out}/log11.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, speeds: res.speeds.map(s => ({ k: s.k, first: s.first })) }, null, 1));
