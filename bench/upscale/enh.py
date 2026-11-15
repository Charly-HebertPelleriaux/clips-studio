"""Référence Python du moteur « Amélioration » (même calcul que les shaders WebGPU).
Images : float32 HxWx3 RGB 0..1 (espace gamma, comme le canevas du navigateur)."""
import numpy as np, cv2, math

# ---------- noyaux de rééchantillonnage ----------
def k_lanczos(x, a=3):
    x = np.abs(x); out = np.where(x < 1e-8, 1.0, a * np.sin(np.pi * x) * np.sin(np.pi * x / a) / (np.pi ** 2 * x ** 2 + 1e-12))
    return np.where(x < a, out, 0.0)
def k_mitchell(x, B=1/3, C=1/3):
    x = np.abs(x)
    a = ((12 - 9*B - 6*C)*x**3 + (-18 + 12*B + 6*C)*x**2 + (6 - 2*B)) / 6
    b = ((-B - 6*C)*x**3 + (6*B + 30*C)*x**2 + (-12*B - 48*C)*x + (8*B + 24*C)) / 6
    return np.where(x < 1, a, np.where(x < 2, b, 0.0))
def k_linear(x): return np.clip(1 - np.abs(x), 0, None)
SUPPORT = {k_lanczos: 3, k_mitchell: 2, k_linear: 1}

def weights(n_in, n_out, kern, src0=0.0, src_len=None):
    """Matrice n_out x n_in : sortie i <- entrée, avec la zone [src0, src0+src_len) de l'entrée."""
    src_len = n_in if src_len is None else src_len
    r = n_out / src_len; R = SUPPORT[kern]
    sc = min(1.0, r)  # réduction : noyau étiré (anticrénelage)
    M = np.zeros((n_out, n_in), np.float64)
    for i in range(n_out):
        c = src0 + (i + 0.5) / r - 0.5
        lo, hi = int(math.floor(c - R / sc)), int(math.ceil(c + R / sc))
        js = np.arange(lo, hi + 1); w = kern((js - c) * sc)
        js = np.clip(js, 0, n_in - 1)
        np.add.at(M[i], js, w)
        M[i] /= M[i].sum()
    return M.astype(np.float32)

def resize(img, W, H, kern=k_lanczos):
    h, w = img.shape[:2]
    Wy, Wx = weights(h, H, kern), weights(w, W, kern)
    return np.einsum('ij,jkc,lk->ilc', Wy, img, Wx, optimize=True)

def antiring(up, src, W, H, strength=0.6):
    """Bride l'agrandissement Lanczos entre min et max des 2x2 pixels source voisins."""
    h, w = src.shape[:2]
    mn = np.minimum.reduce([src, np.roll(src, -1, 0), np.roll(src, -1, 1), np.roll(np.roll(src, -1, 0), -1, 1)])
    mx = np.maximum.reduce([src, np.roll(src, -1, 0), np.roll(src, -1, 1), np.roll(np.roll(src, -1, 0), -1, 1)])
    ys = np.clip(np.floor((np.arange(H) + 0.5) * h / H - 0.5).astype(int), 0, h - 1)
    xs = np.clip(np.floor((np.arange(W) + 0.5) * w / W - 0.5).astype(int), 0, w - 1)
    lo, hi = mn[ys][:, xs], mx[ys][:, xs]
    return up + strength * (np.clip(up, lo, hi) - up)

def upscale_classic(src, W, H, ar=0.6):
    return np.clip(antiring(resize(src, W, H, k_lanczos), src, W, H, ar), 0, 1)

# ---------- netteté adaptative (AMD FidelityFX CAS, licence MIT) ----------
def cas(img, sharp=0.5):
    p = np.pad(img, ((1, 1), (1, 1), (0, 0)), mode='edge')
    g = lambda dy, dx: p[1 + dy:1 + dy + img.shape[0], 1 + dx:1 + dx + img.shape[1]]
    a, b, c, d, e, f, gg, h, i = g(-1,-1), g(-1,0), g(-1,1), g(0,-1), g(0,0), g(0,1), g(1,-1), g(1,0), g(1,1)
    mn = np.minimum.reduce([d, e, f, b, h]); mn = mn + np.minimum.reduce([mn, a, c, gg, i])
    mx = np.maximum.reduce([d, e, f, b, h]); mx = mx + np.maximum.reduce([mx, a, c, gg, i])
    amp = np.sqrt(np.clip(np.minimum(mn, 2.0 - mx) / np.maximum(mx, 1e-5), 0, 1))
    w = amp * (-1.0 / (8.0 - 3.0 * sharp))
    return np.clip((b * w + d * w + f * w + h * w + e) / (1 + 4 * w), 0, 1)

# ---------- filtre temporel adaptatif au mouvement (sur l'image source) ----------
class Temporal:
    def __init__(self, sigma, kmin=0.2, a=1.0, b=2.5):
        self.prev = None; self.sigma = max(sigma, 0.5) / 255; self.kmin, self.a, self.b = kmin, a, b
    def reset(self): self.prev = None
    def __call__(self, L):
        if self.prev is None or self.prev.shape != L.shape: self.prev = L.copy(); return L
        d = np.abs(L - self.prev).mean(2)
        d = cv2.blur(d, (3, 3))
        k = np.clip((d - self.a * self.sigma) / (self.b * self.sigma), self.kmin, 1.0)[..., None]
        self.prev = self.prev + k * (L - self.prev)
        return self.prev

def backproject(out, lr, W, H):
    h, w = lr.shape[:2]
    down = resize(out, w, h, k_lanczos)
    return np.clip(out + resize(lr - down, W, H, k_lanczos), 0, 1)

# ---------- mesures de qualité de la source (analyse) ----------
def luma(img): return 0.299 * img[..., 0] + 0.587 * img[..., 1] + 0.114 * img[..., 2]
def noise_sigma(Y255):
    """Immerkær (1996), sur 0..255, zones sans contour seulement."""
    M = np.array([[1, -2, 1], [-2, 4, -2], [1, -2, 1]], np.float32)
    r = np.abs(cv2.filter2D(Y255, -1, M))[1:-1, 1:-1]
    gx = cv2.Sobel(Y255, cv2.CV_32F, 1, 0); gy = cv2.Sobel(Y255, cv2.CV_32F, 0, 1)
    g = np.hypot(gx, gy)[1:-1, 1:-1]
    mask = g < np.percentile(g, 60)
    return float(math.sqrt(math.pi / 2) / 6 * r[mask].mean()) if mask.any() else 0.0
def blockiness(Y255):
    dx = np.abs(np.diff(Y255, axis=1))
    cols = np.arange(dx.shape[1])
    at = dx[:, (cols % 8) == 7].mean(); other = dx[:, (cols % 8) != 7].mean()
    return float(at / max(other, 1e-3))
def blur_metric(Y255):
    """Crété-Roffet (2007) : 0 = net, 1 = très flou."""
    Bv = cv2.blur(Y255, (1, 9)); Bh = cv2.blur(Y255, (9, 1))
    D_Fv = np.abs(np.diff(Y255, axis=0)); D_Fh = np.abs(np.diff(Y255, axis=1))
    D_Bv = np.abs(np.diff(Bv, axis=0)); D_Bh = np.abs(np.diff(Bh, axis=1))
    Vv = np.maximum(0, D_Fv - D_Bv); Vh = np.maximum(0, D_Fh - D_Bh)
    sFv, sFh = D_Fv.sum(), D_Fh.sum()
    bv = (sFv - Vv.sum()) / max(sFv, 1e-6); bh = (sFh - Vh.sum()) / max(sFh, 1e-6)
    return float(max(bv, bh))

# ---------- métriques ----------
def psnr(a, b): return float(10 * np.log10(1.0 / max(np.mean((a - b) ** 2), 1e-12)))
def ssim(a, b):
    C1, C2 = 0.01 ** 2, 0.03 ** 2
    g = lambda x: cv2.GaussianBlur(x, (11, 11), 1.5)
    mu1, mu2 = g(a), g(b); s1 = g(a * a) - mu1 ** 2; s2 = g(b * b) - mu2 ** 2; s12 = g(a * b) - mu1 * mu2
    m = ((2 * mu1 * mu2 + C1) * (2 * s12 + C2)) / ((mu1 ** 2 + mu2 ** 2 + C1) * (s1 + s2 + C2))
    return float(m.mean())
def gmsd(a, b):
    """Gradient Magnitude Similarity Deviation (Xue 2014), plus bas = mieux. Images 0..1."""
    a = cv2.blur(a, (2, 2))[::2, ::2] * 255; b = cv2.blur(b, (2, 2))[::2, ::2] * 255
    k = np.array([[1, 0, -1], [1, 0, -1], [1, 0, -1]], np.float32) / 3
    ga = np.hypot(cv2.filter2D(a, -1, k), cv2.filter2D(a, -1, k.T)); gb = np.hypot(cv2.filter2D(b, -1, k), cv2.filter2D(b, -1, k.T))
    c = 170.0; s = (2 * ga * gb + c) / (ga ** 2 + gb ** 2 + c)
    return float(s.std())
