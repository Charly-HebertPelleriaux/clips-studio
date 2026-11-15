import numpy as np, json, glob, os, sys, time, cv2
from enh import *
from srmodel import load_pth, dni, SR
SETS = 'sets'; CACHE = 'cache'; os.makedirs(CACHE, exist_ok=True)
P = load_pth('models/realesr-general-x4v3.pth'); Q = load_pth('models/realesr-general-wdn-x4v3.pth')
_models = {}
def model(alpha):
    if alpha not in _models: _models[alpha] = SR(P if alpha == 1 else dni(P, Q, alpha))
    return _models[alpha]

def Y(x): return luma(x)
def metrics(out, gt):
    r = {'psnr': [], 'ssim': [], 'gmsd': [], 'terr': []}
    for t in range(len(gt)):
        yo, yg = Y(out[t]), Y(gt[t])
        r['psnr'].append(psnr(yo, yg)); r['ssim'].append(ssim(yo, yg)); r['gmsd'].append(gmsd(yo, yg))
        if t: r['terr'].append(float(np.abs((yo - Y(out[t - 1])) - (yg - Y(gt[t - 1]))).mean() * 255))
    return {k: round(float(np.mean(v)), 4) for k, v in r.items()}

def sr_frames(name, lr, alpha, pre, sigma):
    key = f'{CACHE}/{name}_a{alpha}_p{int(pre)}.npy'
    if os.path.exists(key): return np.load(key).astype(np.float32)
    tf = Temporal(sigma) if pre else None
    outs = []; t0 = time.time()
    for f in lr:
        x = tf(f) if tf else f
        outs.append(model(alpha).run(x))
    dt = (time.time() - t0) / len(lr)
    np.save(key, np.stack(outs).astype(np.float16))
    json.dump({'sec_per_frame': dt, 'lr': list(lr.shape[1:3])}, open(key + '.json', 'w'))
    return np.stack(outs)

def run(name):
    meta = json.load(open(f'{SETS}/{name}.json'))
    gt = np.load(f'{SETS}/{name}_gt.npy').astype(np.float32) / 255
    lr = np.load(f'{SETS}/{name}_lr.npy').astype(np.float32) / 255
    H, W = gt.shape[1:3]
    Y0 = Y(lr[0]) * 255
    sigma = noise_sigma(Y0); blk = blockiness(Y0); blur = blur_metric(Y0)
    seff = float(np.clip(sigma + 1.5 * max(0, blk - 1) * 4, 1.0, 12.0))
    res = {'meta': meta, 'analysis': {'sigma': round(sigma, 3), 'blockiness': round(blk, 3), 'blur': round(blur, 3), 'sigma_eff': round(seff, 3)}, 'methods': {}}
    M = res['methods']
    def keep(tag, outs): M[tag] = metrics(outs, gt); return outs
    keep('navigateur_mitchell', np.stack([np.clip(resize(f, W, H, k_mitchell), 0, 1) for f in lr]))
    keep('bilineaire', np.stack([np.clip(resize(f, W, H, k_linear), 0, 1) for f in lr]))
    lz = keep('lanczos_ar', np.stack([upscale_classic(f, W, H) for f in lr]))
    for s in (0.3, 0.6, 0.9):
        keep(f'lanczos_cas{s}', np.stack([cas(u, s) for u in lz]))
    tf = Temporal(seff); pre = np.stack([tf(f) for f in lr])
    lzp = np.stack([upscale_classic(f, W, H) for f in pre])
    keep('temporel_lanczos', lzp)
    for s in (0.3, 0.6):
        keep(f'temporel_lanczos_cas{s}', np.stack([cas(u, s) for u in lzp]))
    # IA
    for alpha, pref in ((1, False), (1, True), (0.6, True)):
        S = sr_frames(name, lr, alpha, pref, seff)
        Sd = np.stack([np.clip(resize(s, W, H, k_lanczos), 0, 1) for s in S])
        base = lzp if pref else lz
        src = pre if pref else lr
        tag = f'ia_a{alpha}' + ('_temporel' if pref else '')
        keep(tag, Sd)
        for beta in (0.75,):
            keep(tag + f'_b{beta}', np.clip(base + beta * (Sd - base), 0, 1))
        keep(tag + '_retroproj', np.stack([backproject(o, s, W, H) for o, s in zip(Sd, src)]))
        keep(tag + '_b0.75_retroproj', np.stack([backproject(np.clip(b + 0.75 * (o - b), 0, 1), s, W, H) for o, b, s in zip(Sd, base, src)]))
        res.setdefault('sr_sec_per_frame', {})[tag] = json.load(open(f'{CACHE}/{name}_a{alpha}_p{int(pref)}.npy.json'))['sec_per_frame']
    json.dump(res, open(f'{SETS}/{name}.results.json', 'w'), indent=1)
    print(name, 'done', res['analysis'], flush=True)

names = sys.argv[1:] or sorted(os.path.basename(p)[:-5] for p in glob.glob(f'{SETS}/*.json') if not p.endswith('results.json'))
for n in names: run(n)
