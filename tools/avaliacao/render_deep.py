import numpy as np, json, sys, glob, os
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap, LinearSegmentedColormap, BoundaryNorm
from matplotlib.patches import Patch
d, out = sys.argv[1], sys.argv[2]
SEED = sys.argv[3] if len(sys.argv) > 3 else '1915'
os.makedirs(out, exist_ok=True)
W, H = 720, 360
EXT = [-180, 180, -90, 90]
S = json.load(open(f'{d}/summary.json'))
SEA_T = (' com o mar +%d m' % round(S['seaKm'] * 1000)) if S['seaKm'] else ''
h = np.fromfile(f'{d}/h.f32', dtype=np.float32).reshape(H, W)
kop = np.fromfile(f'{d}/kop.u8', dtype=np.uint8).reshape(H, W)
dr = np.fromfile(f'{d}/drain.f32', dtype=np.float32).reshape(H, W)
sea = LinearSegmentedColormap.from_list('s', ['#0b2545', '#1d4e89', '#4f86c6', '#a9cce3'])
land = LinearSegmentedColormap.from_list('l', ['#4a7c3a', '#9bb56b', '#d9c58b', '#a0785a', '#7a5a46', '#ffffff'])
rgb = np.where(h[..., None] > 0, land(np.clip(h / 5, 0, 1))[..., :3], sea(np.clip((h + 6) / 6, 0, 1))[..., :3])

def grid(ax):
    for la in (-60, -30, 0, 30, 60): ax.axhline(la, color='k', lw=0.3, alpha=0.4)
    ax.set_xticks(range(-180, 181, 60)); ax.set_yticks(range(-90, 91, 30)); ax.tick_params(labelsize=7)

# 1. relief with rivers and continent labels
fig, ax = plt.subplots(figsize=(16, 8.4))
ax.imshow(rgb, extent=EXT)
riv = np.ma.masked_where(dr < 5e4, np.log10(np.maximum(dr, 1)))
ax.imshow(riv, cmap=LinearSegmentedColormap.from_list('r', ['#6fa8dc', '#073763']), extent=EXT, interpolation='nearest', alpha=0.9)
for c in S['continents']:
    la, lo = c['centre']; ax.text(lo, la, f"C{c['rank']}", fontsize=13, weight='bold', ha='center', va='center', color='white', bbox=dict(fc='#00000080', ec='none', pad=1.5))
    pla, plo = c['peakAt']; ax.plot(plo, pla, '^', color='#c0392b', ms=7, mec='k')
for k, r in enumerate(S['rivers'][:8]):
    la, lo = r['mouth']; ax.plot(lo, la, 'o', color='#0b5394', ms=5, mec='w'); ax.text(lo + 2, la + 2, f"R{k+1}", fontsize=8, color='#0b2545', weight='bold')
grid(ax); ax.set_title(f"Semente {SEED}: relevo{SEA_T}, rios (área de drenagem > 50 mil km²), picos ▲ e fozes R1–R8", fontsize=12)
plt.tight_layout(); plt.savefig(f'{out}/{SEED}-relevo-rios.png', dpi=110); plt.close()

# 2. Köppen
import importlib.util
KC = json.load(open(__import__('os').path.join(__import__('os').path.dirname(__file__), 'koppen_classes.json')))
cols = [(0,0,0)] + [tuple(c['color']) for c in KC[1:]]
fig, ax = plt.subplots(figsize=(16, 8.4))
ax.imshow(np.where(h[..., None] > 0, 1.0, 0.0) * 0 + np.array([0.85, 0.9, 0.95]), extent=EXT)
km = np.ma.masked_where(h <= 0, kop)
ax.imshow(km, cmap=ListedColormap(cols), norm=BoundaryNorm(np.arange(-0.5, len(cols) + 0.5), len(cols)), extent=EXT, interpolation='nearest')
present = sorted(set(np.unique(kop[h > 0])) - {0})
ax.legend(handles=[Patch(color=cols[k], label=KC[k]['code']) for k in present], loc='lower left', ncol=max(1, len(present) // 4 + 1), fontsize=7, framealpha=0.85)
grid(ax); ax.set_title(f'Semente {SEED}: Köppen-Geiger simulado (presente{SEA_T.replace(" com o", ",")})', fontsize=12)
plt.tight_layout(); plt.savefig(f'{out}/{SEED}-koppen.png', dpi=110); plt.close()

# 3. paleo maps
ORO = ['#c0392b', '#e67e22', '#8e44ad', '#f1c40f', '#16a085', '#95a5a6', '#d35400', '#7f8c8d']
ONAMES = ['andina', 'Laramide', 'Ural', 'Himalaia', 'arco', 'rifte', 'transpressão', 'intraplaca']
files = sorted(glob.glob(f'{d}/paleo_*.u8'), key=lambda f: int(f.split('_')[-1][:-3]))
nc = 3; nr = (len(files) + nc - 1) // nc
fig, axes = plt.subplots(nr, nc, figsize=(18, 3.2 * nr)); axes = axes.ravel()
for ax, f in zip(axes, files):
    g = np.fromfile(f, dtype=np.uint8).reshape(H, W); ct = g % 10; ot = g // 10
    base = np.where(ct == 2, 0.45, np.where(ct == 1, 0.7, np.where(ct == 3, 0.8, 1.0)))
    ax.imshow(np.dstack([0.72 * (base == 1) + base * (base < 1)] * 3) * 0 + np.where(base[..., None] == 1, [0.78, 0.86, 0.94], np.dstack([base] * 3)), extent=EXT)
    ax.imshow(np.ma.masked_where(ot == 0, ot), cmap=ListedColormap(ORO), norm=BoundaryNorm(np.arange(0.5, 9.5), 8), extent=EXT, interpolation='nearest')
    t = int(f.split('_')[-1][:-3]); ax.set_title(f'{t} Ma após o início ({S["endMyr"] - t} Ma atrás)' if t != S['endMyr'] else f'{t} Ma: presente', fontsize=9)
    ax.set_xticks([]); ax.set_yticks([])
for ax in axes[len(files):]: ax.axis('off')
fig.legend(handles=[Patch(color=ORO[k], label=ONAMES[k] + ' (ativa)') for k in range(8)] + [Patch(color='#737373', label='cráton'), Patch(color='#b3b3b3', label='continente')], loc='lower center', ncol=10, fontsize=8)
plt.tight_layout(rect=[0, 0.03, 1, 1]); plt.savefig(f'{out}/{SEED}-paleomapas.png', dpi=90); plt.close()

# 4. series
ser = json.load(open(f'{d}/series.json')); ev = json.load(open(f'{d}/events.json'))
t = [s['t'] for s in ser]
fig, (a1, a2) = plt.subplots(2, 1, figsize=(14, 7), sharex=True)
a1.plot(t, [s['largest'] for s in ser], color='#1d4e89', label='maior massa / crosta continental')
a1.axhline(0.45, ls='--', color='gray', lw=0.8); a1.set_ylabel('fração'); a1.set_ylim(0, 1.05)
a1b = a1.twinx(); a1b.step(t, [s['masses'] for s in ser], color='#c0392b', where='post', label='massas ≥ 1 Mkm²'); a1b.set_ylabel('massas ≥ 1 Mkm²', color='#c0392b')
sup = [e['time'] for e in ev if e.get('kind') in ('supercontinent', 'SUPERCONTINENT') or str(e.get('kind')).lower().startswith('super')]
for x in sup: a1.axvline(x, color='#8e44ad', lw=2, alpha=0.5)
a1.legend(loc='upper left', fontsize=8); a1.set_title('Ciclo de Wilson: unidade dos continentes (roxo = supercontinente registrado)')
keys = ['ANDEAN', 'LARAMIDE', 'URAL', 'HIMALAYAN', 'ARC', 'RIFT', 'TRANSPRESSION', 'INTRAPLATE']
for k, c, nm in zip(keys, ORO, ONAMES):
    a2.plot(t, [s['activeMkm2'].get(k, 0) for s in ser], color=c, label=nm)
a2.set_ylabel('Mkm² ativos em crosta continental'); a2.set_xlabel('Ma desde o início'); a2.legend(ncol=8, fontsize=8)
plt.tight_layout(); plt.savefig(f'{out}/{SEED}-historia.png', dpi=100); plt.close()
print('ok')
