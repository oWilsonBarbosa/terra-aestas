// Terra Aestas against Worldbuilder's Log 12 (trenches, island arcs and a new rift): trenches on the leading coasts,
// how soon trenches and arcs follow a rift, how far arcs sit from their trench and how old they are, how much land the
// accreted pieces added, and whether new rifts reopen old weak lines.
// Usage: OROGEN=../planet_heightmap_generation node tools/avaliacao/log12.mjs OUTDIR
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
const { BoundaryKind } = await import(`${G}/tectonics/model/world.js`);
const { Margin } = await import(`${G}/tectonics/measure.js`);
const { seedOf } = await import(`${G}/core/seed.js`);

const [out] = process.argv.slice(2);
const SEED = process.env.SEED ?? '9001', CONT = Number(process.env.CONT ?? 0.13);
fs.mkdirSync(out, { recursive: true });
const mesh = buildSimMesh(40000, 12345), n = mesh.numCells, A = mesh.cellAreaKm2, R = 6371, SPH = 4 * Math.PI * R * R;
const EDGE = Math.PI * R / Math.sqrt(n);
const isC = (f, w) => f.type[w] === CrustType.CONTINENT || f.type[w] === CrustType.CRATON;
function comps(inSet) {
    const id = new Int32Array(n).fill(-1), res = [];
    for (let s = 0; s < n; s++) { if (!inSet(s) || id[s] >= 0) continue; const q = [s]; id[s] = res.length; for (let i = 0; i < q.length; i++) for (let k = mesh.adjOffset[q[i]]; k < mesh.adjOffset[q[i] + 1]; k++) { const b = mesh.adjList[k]; if (inSet(b) && id[b] < 0) { id[b] = res.length; q.push(b); } } res.push(q); }
    return { id, res };
}
function hops(src) { const d = new Int32Array(n).fill(1e9), q = []; for (let w = 0; w < n; w++) if (src(w)) { d[w] = 0; q.push(w); } for (let i = 0; i < q.length; i++) { const w = q[i]; for (let k = mesh.adjOffset[w]; k < mesh.adjOffset[w + 1]; k++) { const b = mesh.adjList[k]; if (d[b] > d[w] + 1) { d[b] = d[w] + 1; q.push(b); } } } return d; }
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

/** coasts of a frame: share of trench coasts that lead, and of leading coasts that have a trench, per landmass ≥ 5 Mkm² */
function coasts(f) {
    const masses = comps(w => isC(f, w)).res.sort((a, b) => b.length - a.length).filter(q => q.length * A >= 5e6);
    let act = 0, actLead = 0;
    const per = masses.map((q, i) => { let lead = 0, leadAct = 0, a = 0, aLead = 0; for (const w of q) { const m = f.margin[w]; if (!m) continue; const ty = m & Margin.TYPE; if (ty === Margin.ACTIVE) { a++; if (m & Margin.LEADING) aLead++; } if (m & Margin.LEADING) { lead++; if (ty === Margin.ACTIVE) leadAct++; } }
        act += a; actLead += aLead; return { mass: i + 1, areaMkm2: +(q.length * A / 1e6).toFixed(1), trenchCoastLeadingPct: a ? Math.round(100 * aLead / a) : null, leadingWithTrenchPct: lead ? Math.round(100 * leadAct / lead) : null }; });
    return { trenchCoastLeadingPct: act ? Math.round(100 * actLead / act) : null, per };
}
/** arcs: distance of arc crust to the nearest trench (the upper plate's edge), and its age */
function arcs(f) {
    const dT = hops(w => f.boundary[w] === BoundaryKind.OVERRIDING || f.trench[w] > 0);
    const dCont = hops(w => isC(f, w));
    const free = [], all = []; const ages = [];
    for (let w = 0; w < n; w++) if (f.type[w] === CrustType.ARC) { const km = dT[w] * EDGE; all.push(km); if (dCont[w] * EDGE > 300) free.push(km); ages.push(f.time - f.formedAt[w]); }
    const band = a => ({ under100: Math.round(100 * a.filter(x => x < 100).length / a.length), from100to300: Math.round(100 * a.filter(x => x >= 100 && x <= 300).length / a.length), over300: Math.round(100 * a.filter(x => x > 300).length / a.length) });
    return { arcMkm2: +(all.length * A / 1e6).toFixed(1), medianKmToTrench: Math.round(median(all)), bands: band(all), openSea: { arcMkm2: +(free.length * A / 1e6).toFixed(1), medianKmToTrench: Math.round(median(free) ?? 0), bands: free.length ? band(free) : null },
        ageMyr: { median: Math.round(median(ages)), under50: Math.round(100 * ages.filter(a => a < 50).length / ages.length), from50to150: Math.round(100 * ages.filter(a => a >= 50 && a < 150).length / ages.length), over150: Math.round(100 * ages.filter(a => a >= 150).length / ages.length) } };
}

const snaps = {}, contSeries = [];
let last = null;
await runHistory({ list: 'terrain', scene: TERRAIN_SCENES.find(s => s.id === 'cycle'), ending: 'dispersed', start: { continentalFraction: CONT }, lengthMyr: 1200, collect: false },
    mesh, seedOf(SEED), 10, () => {}, f => {
        last = f; const t = Math.round(f.time);
        let c = 0, a = 0; for (let w = 0; w < n; w++) { if (isC(f, w)) c++; else if (f.type[w] === CrustType.ARC) a++; }
        contSeries.push([t, +(100 * c * A / SPH).toFixed(1), +(100 * a * A / SPH).toFixed(1)]);
        if ([10, 30, 50, 70, 100].includes(t) && !snaps[t]) snaps[t] = { coasts: coasts(f), arcs: arcs(f) };
    });
const T = last.time, ev = last.events;

// trenches and arcs after the first break: first subduction start, first dock / arc scrape
const kinds = k => ev.filter(e => e.kind === k);
const firstOf = (k, after = 0) => { const e = ev.find(x => x.kind === k && x.time >= after); return e ? +e.time.toFixed(0) : null; };
const afterBreak = { firstRift: firstOf('rift'), firstSubductionInit: firstOf('subduction-init'), firstBackarc: firstOf('backarc-open'), firstArcCollapse: firstOf('arc-collapse'), firstDock: firstOf('dock'), firstArcScrape: firstOf('arc-scrape'),
    subductionInitsFirst100: kinds('subduction-init').filter(e => e.time <= 100).map(e => ({ t: +e.time.toFixed(0), lengthKm: Math.round(e.data?.lengthKm ?? 0), ageMyr: Math.round(e.data?.ageMyr ?? 0) })) };
// land added by accretion
const sum = k => +kinds(k).reduce((s, e) => s + (e.data?.areaMkm2 ?? (e.data?.areaKm2 ?? 0) / 1e6), 0).toFixed(1);
const growth = { start: contSeries[0], end: contSeries.at(-1), dockMkm2: sum('dock'), docks: kinds('dock').length, arcScrapeMkm2: sum('arc-scrape'), arcCollapseMkm2: sum('arc-collapse'), isleMergeMkm2: sum('isle-merge'), fragmentMkm2: sum('fragment') };
// rifts reopening weak lines (old sutures, failed arms, rifted margins)
const rifts = kinds('rift').map(e => ({ t: +e.time.toFixed(0), cause: e.data?.cause, lengthKm: Math.round(e.data?.lengthKm ?? 0), weakPct: e.data?.lengthKm ? Math.round(100 * (e.data?.weakKm ?? 0) / e.data.lengthKm) : null, failedArmKm: Math.round(e.data?.failedArmKm ?? 0), fresh: e.data?.fresh ?? null }));

const res = { seed: SEED, now: { coasts: coasts(last), arcs: arcs(last) }, early: snaps, afterBreak, growth, rifts, riftsWeakMedianPct: median(rifts.map(r => r.weakPct).filter(x => x != null)) };
fs.writeFileSync(`${out}/log12.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
