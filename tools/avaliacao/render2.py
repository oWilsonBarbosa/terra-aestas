import numpy as np, sys, json
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.patches import Patch
sys.path.insert(0, '.')
# Köppen classes (the generator's koppen.js order and colours)
import subprocess
K = [[c['code'], c['color']] for c in json.load(open(__import__('os').path.join(__import__('os').path.dirname(__file__), 'koppen_classes.json')))]
cols = np.array([c[1] for c in K]); cols[0] = [0.82, 0.88, 0.95]
sea = LinearSegmentedColormap.from_list('s', ['#0b2545', '#1d4e89', '#4f86c6', '#a9cce3'])
land = LinearSegmentedColormap.from_list('l', ['#4a7c3a', '#9bb56b', '#d9c58b', '#a0785a', '#7a5a46', '#ffffff'])
items = [a.split(':') for a in sys.argv[2:]]   # dir:seed:title
fig, axes = plt.subplots(len(items), 2, figsize=(16, 4.2 * len(items))); axes = np.atleast_2d(axes)
for i, (d, s, t) in enumerate(items):
    h = np.fromfile(f'{d}/{s}_h.f32', dtype=np.float32).reshape(180, 360)
    k = np.fromfile(f'{d}/{s}_kop.u8', dtype=np.uint8).reshape(180, 360)
    k = np.where(h > 0, k, 0)
    rgb = np.where(h[..., None] > 0, land(np.clip(h / 5, 0, 1))[..., :3], sea(np.clip((h + 6) / 6, 0, 1))[..., :3])
    r = json.load(open(f'{d}/{s}.json')); kg = r['koppen']
    axes[i, 0].imshow(rgb, extent=[-180, 180, -90, 90]); axes[i, 0].set_title(f'{t}: relevo, terra {100*r["landShare"]:.0f} %')
    axes[i, 1].imshow(cols[k], extent=[-180, 180, -90, 90], interpolation='nearest')
    axes[i, 1].set_title(f'{t}: Köppen  A {100*kg["A"]:.0f} · B {100*kg["B"]:.0f} · C {100*kg["C"]:.0f} · D {100*kg["D"]:.0f} · E {100*kg["E"]:.0f} %')
    for a in axes[i]: a.set_xticks(range(-180, 181, 60)); a.set_yticks(range(-90, 91, 30)); a.grid(alpha=.25)
used = sorted(set(np.unique(np.concatenate([np.fromfile(f'{d}/{s}_kop.u8', dtype=np.uint8) for d, s, t in items]))) - {0})
fig.legend(handles=[Patch(color=cols[u], label=K[u][0]) for u in used], loc='lower center', ncol=min(15, len(used)))
plt.tight_layout(rect=[0, 0.04, 1, 1]); plt.savefig(sys.argv[1], dpi=85)
