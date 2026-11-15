import numpy as np, json, glob, os, sys, cv2
sys.path.insert(0, '.')
from enh import *
SETS = 'sets'; CACHE = 'cache'
def sob(y): return np.hypot(cv2.Sobel(y, cv2.CV_32F, 1, 0), cv2.Sobel(y, cv2.CV_32F, 0, 1))
def metrics(out, gt):
    r = {k: [] for k in ('psnr', 'ssim', 'gmsd', 'terr', 'edge')}
    for t in range(len(gt)):
        yo, yg = luma(out[t]), luma(gt[t])
        r['psnr'].append(psnr(yo, yg)); r['ssim'].append(ssim(yo, yg)); r['gmsd'].append(gmsd(yo, yg))
        go, gg = sob(yo), sob(yg); m = gg > np.percentile(gg, 85)
        r['edge'].append(go[m].mean() / gg[m].mean())
        if t: r['terr'].append(float(np.abs((yo - luma(out[t-1])) - (yg - luma(gt[t-1]))).mean() * 255))
    return {k: round(float(np.mean(v)), 4) for k, v in r.items()}
rows = {}
names = sorted(os.path.basename(p)[:-5] for p in glob.glob(f'{SETS}/*.json') if not p.endswith('results.json'))
for name in names:
    if not os.path.exists(f'{CACHE}/{name}_a0.6_p1.npy.json'): continue
    meta = json.load(open(f'{SETS}/{name}.json'))
    gt = np.load(f'{SETS}/{name}_gt.npy').astype(np.float32) / 255
    lr = np.load(f'{SETS}/{name}_lr.npy').astype(np.float32) / 255
    H, W = gt.shape[1:3]; f = meta['factor']
    very = meta['bpp'] < 0.025
    sigma = 1 + (1.5 if very else 0)
    sharp = min(0.6, max(0.25, 0.25 + 0.15 * (f - 1)))
    tf = Temporal(sigma); pre = [tf(x) for x in lr]
    R = {}
    R['actuel'] = metrics(np.stack([np.clip(resize(x, W, H, k_mitchell), 0, 1) for x in lr]), gt)
    lzp = [upscale_classic(x, W, H) for x in pre]
    R['rapide'] = metrics(np.stack([cas(u, sharp) for u in lzp]), gt)
    S = np.load(f'{CACHE}/{name}_a1_p0.npy').astype(np.float32)
    R['ia_brute'] = metrics(np.stack([np.clip(resize(s, W, H), 0, 1) for s in S]), gt)
    alpha, beta = 0.6, 0.75
    S2 = np.load(f'{CACHE}/{name}_a{alpha}_p1.npy').astype(np.float32)
    outs = [np.clip(b + beta * (np.clip(resize(s, W, H), 0, 1) - b), 0, 1) for s, b in zip(S2, lzp)]
    R['ia_clips'] = metrics(np.stack(outs), gt)
    rows[name] = {'meta': meta, 'm': R, 'sr_s_per_frame_cpu': json.load(open(f'{CACHE}/{name}_a1_p0.npy.json'))['sec_per_frame']}
    print(name, json.dumps(R), flush=True)
json.dump(rows, open('resultats.json', 'w'), indent=1)
