import numpy as np, json, sys, cv2
sys.path.insert(0, '.')
from enh import *
from srmodel import load_pth, SR
OUT = 'gputest/'
P = {k: v.astype(np.float16).astype(np.float32) for k, v in load_pth('models/realesr-general-x4v3.pth').items()}
sr = SR(P)
frame = cv2.imread('visage.jpg')[:, :, ::-1].astype(np.float32) / 255
# 1. réseau seul (entrée 8 bits comme dans le navigateur)
net_in = (np.round(frame[100:132, 200:240] * 255) / 255).astype(np.float32)
net_in.tofile(OUT + 'net_in.f32'); json.dump({'w': 40, 'h': 32}, open(OUT + 'net_in.json', 'w'))
sr.run(net_in).astype(np.float32).tofile(OUT + 'net_out.f32')
# 2. chaîne complète
reg = (np.round(frame[60:160, 180:240] * 255) / 255).astype(np.float32)  # 60x100
h, w = reg.shape[:2]; sx, sy, sw, sh = 4.5, 6.0, 50.0, 88.9; W, H = 112, 200
def rs(img, W, H, sx, sy, sw, sh, kern=k_lanczos):
    Wy = weights(img.shape[0], H, kern, sy, sh); Wx = weights(img.shape[1], W, kern, sx, sw)
    return np.einsum('ij,jkc,lk->ilc', Wy, img, Wx, optimize=True)
def ar(up, src, sx, sy, sw, sh, s=0.6):
    H, W = up.shape[:2]; h, w = src.shape[:2]
    ys = np.clip(np.floor(sy + (np.arange(H) + .5) * sh / H - .5).astype(int), 0, h - 1)
    xs = np.clip(np.floor(sx + (np.arange(W) + .5) * sw / W - .5).astype(int), 0, w - 1)
    y1 = np.minimum(ys + 1, h - 1); x1 = np.minimum(xs + 1, w - 1)
    a, b, c, d = src[ys][:, xs], src[ys][:, x1], src[y1][:, xs], src[y1][:, x1]
    mn = np.minimum.reduce([a, b, c, d]); mx = np.maximum.reduce([a, b, c, d])
    return np.clip(up + s * (np.clip(up, mn, mx) - up), 0, 1)
base = ar(rs(reg, W, H, sx, sy, sw, sh), reg, sx, sy, sw, sh)
S = sr.run(reg); Sd = rs(S, W, H, sx * 4, sy * 4, sw * 4, sh * 4)
reg.tofile(OUT + 'proc_in.f32'); json.dump(dict(w=w, h=h, sx=sx, sy=sy, sw=sw, sh=sh, W=W, H=H), open(OUT + 'proc_in.json', 'w'))
np.clip(Sd, 0, 1).astype(np.float32).tofile(OUT + 'proc_out_ai.f32')
o = np.clip(base + 0.75 * (Sd - base), 0, 1)
rw, rh = round(sw), round(sh)
down = rs(o, rw, rh, 0, 0, W, H); lrc = rs(reg, rw, rh, sx, sy, sw, sh)
o2 = np.clip(o + rs(lrc - down, W, H, 0, 0, rw, rh), 0, 1)
o2.astype(np.float32).tofile(OUT + 'proc_out_ai_fidele.f32')
cas(base, 0.5).astype(np.float32).tofile(OUT + 'proc_out_classic.f32')
print('ok')
