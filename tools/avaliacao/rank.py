import json, glob, sys
d = sys.argv[1]
# (key, low, high, scale): penalty = distance outside [low, high] / scale
BANDS = [
    ('landShare', 0.22, 0.25, 0.02),          # Earth 0.29
    ('above2OfLand', 0.08, 0.14, 0.03),       # Earth ~0.11 (Log 9)
    ('landmasses', 4, 7, 1),                  # continents of 1 Mkm2 or more
    ('largestShareOfCont', 0.0, 0.50, 0.1),   # dispersed, like Earth today
    ('ancientBeltShare', 0.03, 1.0, 0.02),    # roots older than 600 Myr survive (Grenville-like)
    ('maxHimalayanMkm2', 1, 1e9, 1),          # at least one Himalaya in the history
    ('maxLaramideMkm2', 1, 1e9, 1),           # at least one Laramide
    ('leadingActiveShare', 0.6, 1.0, 0.1),    # trenches on the leading coasts (Log 12)
    ('farArcMkm2', 0, 5, 2),                  # open-ocean arcs stay chains
    ('largestPlate', 0, 0.5, 0.1),
    ('plates', 7, 15, 2),
]
rows = []
for f in glob.glob(f'{d}/[0-9]*.json'):
    r = json.load(open(f))
    pen = {}
    for k, lo, hi, s in BANDS:
        v = r[k]
        p = (lo - v) / s if v < lo else (v - hi) / s if v > hi else 0
        if p: pen[k] = round(p, 2)
    if len(r['supercontinents']) < 2: pen['supercontinents'] = 2
    if not r['reached']: pen['ending'] = 3
    r['penalty'] = round(sum(pen.values()), 2); r['pen'] = pen
    rows.append(r)
rows.sort(key=lambda r: r['penalty'])
for r in rows:
    print(f"{r['seed']:>6} pen {r['penalty']:5.2f} land {r['landShare']:.2f} >2km {r['above2OfLand']:.2f} masses {r['landmassMkm2']} largest {r['largestShareOfCont']:.2f} "
          f"anc {r['ancientBeltShare']:.2f} him {r['maxHimalayanMkm2']} lar {r['maxLaramideMkm2']} lead {r['leadingActiveShare']:.2f} arc {r['farArcMkm2']} plates {r['plates']}/{r['largestPlate']:.2f} "
          f"supers {r['supercontinents']} end {r['endMyr']} | {r['pen']}")
json.dump(rows, open(f'{d}/ranking.json', 'w'), indent=1)
