"""Résumé du banc : moyennes par bruit et par méthode (metrics-*.json → resultats.txt / .json)."""
import glob, json, os, sys
import numpy as np
ROOT = os.path.dirname(os.path.abspath(__file__))
res = {}
for f in sorted(glob.glob(os.path.join(ROOT, 'metrics-*-.json'))) or [os.path.join(ROOT, 'metrics.json')]:
    res.update(json.load(open(f)))
methods = sys.argv[1].split(',') if len(sys.argv) > 1 else ['voix-light', 'voix-normal', 'afftdn', 'afftdn-tn', 'anlmdn']
keys = [('dstoi', 'ΔSTOI', 3), ('dsdr', 'ΔSI-SDR', 1), ('nr', 'bruit -dB', 1), ('voice', 'voix dB', 2), ('voice_p5', 'voix p5', 1),
        ('cons', 'conson. dB', 2), ('cons_p5', 'cons. p5', 1), ('f0_cents', 'F0 cents', 1), ('f0_gross', 'F0>50c %', 1), ('lkr', 'musical', 2), ('lsd', 'LSD', 2), ('delta', 'écart dB', 1)]
groups = {}
for case, v in res.items():
    g = v['meta']['kind']
    groups.setdefault(g, []).append(v)
    groups.setdefault('TOUS (avec bruit)' if g != 'aucun' else '_', []).append(v)
lines = []
summary = {}
for g in ['aucun', 'ventilation', 'souffle', 'fond', 'vent', 'parasites', 'ambiance', 'TOUS (avec bruit)']:
    if g not in groups: continue
    lines.append(f'\n== {g} ({len(groups[g])} cas) ==')
    lines.append('méthode'.ljust(13) + ''.join(k[1].rjust(11) for k in keys))
    for m in methods:
        row = m.ljust(13)
        summary.setdefault(g, {})[m] = {}
        for k, _, d in keys:
            vals = [c[m][k] for c in groups[g] if m in c and k in c[m] and c[m][k] is not None]
            if vals:
                val = float(np.mean(vals)); summary[g][m][k] = val
                row += f'{val:11.{d}f}'
            else:
                row += '          -'
        lines.append(row)
txt = '\n'.join(lines)
print(txt)
open(os.path.join(ROOT, 'resultats.txt'), 'w').write(txt + '\n')
json.dump(summary, open(os.path.join(ROOT, 'resultats.json'), 'w'), indent=1)
