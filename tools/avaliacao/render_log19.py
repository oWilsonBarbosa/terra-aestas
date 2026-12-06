"""Renders tools/avaliacao/log19.mjs's dump: the ocean-age heat map of today (4096×2048, centred on 9°W, coasts from
mapas/mascara-terra.png) and the film of the whole history (1024×512, a frame every 10 Myr).
Usage: python3 tools/avaliacao/render_log19.py DUMPDIR OUTDIR [MASK.png]"""
import json, subprocess, sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

dump, out = sys.argv[1], sys.argv[2]
mask_png = sys.argv[3] if len(sys.argv) > 3 else None
os.makedirs(out, exist_ok=True)
meta = json.load(open(f'{dump}/meta.json'))
n, F = meta['n'], meta['frames']
types = np.fromfile(f'{dump}/types.bin', np.uint8).reshape(F, n)
ages = np.fromfile(f'{dump}/ages.bin', np.uint16).reshape(F, n)
bounds = np.fromfile(f'{dump}/bounds.bin', np.uint8).reshape(F, n)
track = np.fromfile(f'{dump}/track.bin', np.int16)
FONT = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'
FONTB = '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf'

# the age colours: young red → old blue (as Earth's age grids), 0…200 Myr; older than 200 a deep violet
cmap = plt.get_cmap('Spectral')
AMAX = 200
def age_rgb(a):
    t = np.clip(a / AMAX, 0, 1)
    rgb = (cmap(t)[..., :3] * 255).astype(np.uint8)
    rgb[a > AMAX] = (58, 38, 104)
    return rgb
LAND = {1: (196, 189, 174), 2: (150, 141, 126), 3: (214, 196, 160)}   # continent, craton, arc
NOPLATE = (40, 40, 48)
SHELF = (168, 174, 186)   # sea over crust that is not oceanic: drowned continent, arc platforms

def blur(a, r):
    """box blur, separable, r pixels, wrapping in x"""
    k = 2 * r + 1
    c = np.cumsum(np.concatenate([a[:, -r - 1:], a, a[:, :r]], axis=1), axis=1)
    a = (c[:, k:] - c[:, :-k]) / k
    p = np.concatenate([np.repeat(a[:1], r + 1, 0), a, np.repeat(a[-1:], r, 0)], axis=0)
    c = np.cumsum(p, axis=0)
    return (c[k:] - c[:-k]) / k

def frame_rgb(i, lut, W, H, smooth=0, land_mask=None):
    ty, ag = types[i][lut].reshape(H, W), ages[i][lut].reshape(H, W).astype(np.float32)
    ocean = ag != 65535
    shelf = None
    if land_mask is not None: shelf = ~ocean & ~land_mask; ocean = ocean & ~land_mask
    if smooth:
        m = ocean.astype(np.float32)
        a = blur(np.where(ocean, ag, 0), smooth) / np.maximum(blur(m, smooth), 1e-6)
        ag = np.where(ocean, a, ag)
    img = np.zeros((H, W, 3), np.uint8); img[:] = NOPLATE
    img[ocean] = age_rgb(ag[ocean])
    if shelf is not None: img[shelf] = SHELF
    land = ~ocean & (ty != 255) if land_mask is None else land_mask
    for t, c in LAND.items():
        sel = land & (ty == t) if land_mask is None else land & ((ty == t) | ((ty == 0) & (t == 1)))
        img[sel] = c
    return img, ty

# ── the heat map of today ──
W, H = 4096, 2048
lut = np.fromfile(f'{dump}/lut{W}.bin', np.int32)
lm = None
if mask_png:
    lm = np.array(Image.open(mask_png).convert('L').resize((W, H), Image.NEAREST)) > 127
img, ty = frame_rgb(F - 1, lut, W, H, smooth=14, land_mask=lm)
# hotspot tracks and hotspots
tr = track[lut].reshape(H, W)
img[(tr >= 0) & ~(lm if lm is not None else np.zeros_like(tr, bool))] = (25, 25, 25)
pil = Image.fromarray(img)
d = ImageDraw.Draw(pil)
fnt = ImageFont.truetype(FONTB, 34)
for h in meta['hotspots']:
    x = ((h['lon'] - (meta['center'] - 180)) % 360) / 360 * W; y = (90 - h['lat']) / 180 * H
    d.ellipse([x - 14, y - 14, x + 14, y + 14], fill=(255, 255, 255), outline=(0, 0, 0), width=5)
    d.text((x + 22, y - 20), h['name'], font=fnt, fill=(15, 15, 15), stroke_width=4, stroke_fill=(255, 255, 255))
pil.save(f'{out}/idade-do-oceano-hoje.png', optimize=True)
# a legend strip
fig, ax = plt.subplots(figsize=(7, 0.9), dpi=150)
grad = np.linspace(0, AMAX, 400)[None, :]
ax.imshow(age_rgb(grad[0])[None, :, :], aspect='auto', extent=[0, AMAX, 0, 1])
ax.set_yticks([]); ax.set_xticks(range(0, AMAX + 1, 25)); ax.set_xlabel('idade do fundo do mar (Ma; violeta escuro: mais de 200; cinza-azulado: mar sobre crosta continental ou de arco)', fontsize=8)
fig.tight_layout(); fig.savefig(f'{out}/idade-do-oceano-legenda.png'); plt.close(fig)

# ── the film: every frame at 1024×512 ──
W, H = 1024, 512
lut = np.fromfile(f'{dump}/lut{W}.bin', np.int32)
fdir = f'{out}/_quadros'; os.makedirs(fdir, exist_ok=True)
fnt = ImageFont.truetype(FONTB, 22); fs = ImageFont.truetype(FONT, 14)
for i, t in enumerate(meta['times']):
    img, _ = frame_rgb(i, lut, W, H)
    b = bounds[i][lut].reshape(H, W)
    img[b == 1] = (250, 250, 250); img[b == 2] = (20, 20, 20)
    canvas = Image.new('RGB', (W, H + 40), (248, 247, 244)); canvas.paste(Image.fromarray(img), (0, 0))
    d = ImageDraw.Draw(canvas)
    d.text((12, H + 8), f'{t} Ma da história   ·   {1200 - t} Ma atrás', font=fnt, fill=(30, 30, 30))
    d.text((W - 410, H + 13), 'vermelho: mar novo · azul: velho · dorsal branca · fossa preta', font=fs, fill=(80, 80, 80))
    canvas.save(f'{fdir}/q{i:04d}.png')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '8', '-i', f'{fdir}/q%04d.png', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', f'{out}/historia-idade-do-oceano.mp4'], check=True)
for t in (0, 300, 600, 900):
    i = meta['times'].index(t); Image.open(f'{fdir}/q{i:04d}.png').save(f'{out}/oceano-{t:04d}.png')
print('ok')
