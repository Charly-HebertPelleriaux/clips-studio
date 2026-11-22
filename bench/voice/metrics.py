"""Mesures objectives du banc « Améliorer la voix ».

Pour chaque cas et chaque méthode (out-*.f32) :
- STOI (intelligibilité, Taal 2011, réimplémentée) et son gain sur l'entrée bruitée ;
- SI-SDR (dB) ;
- NR : baisse du bruit dans les pauses (dB) ;
- voix : variation d'énergie sur les passages parlés propres (moyenne et 5e centile = pires
  tranches → « coupures ») ;
- consonnes : variation d'énergie 4–10 kHz sur les tranches de consonnes sifflantes (moyenne et p5) ;
- intonation : écart de hauteur (cents, médiane) et part de tranches à plus de 50 cents ;
- bruit musical (« métallique ») : rapport de kurtosis log (Uemura) du bruit restant dans les pauses ;
- LSD : distance log-spectrale sur la parole (dB).
"""
import glob, json, os, sys
import numpy as np
from scipy import signal

R = 48000
ROOT = os.path.dirname(os.path.abspath(__file__))

def load(p):
    return np.fromfile(p, dtype=np.float32).astype(np.float64)

# ---------- STOI ----------
def thirdoct(fs, nfft, num_bands, min_freq):
    f = np.linspace(0, fs, nfft + 1)[:nfft // 2 + 1]
    k = np.arange(num_bands)
    cf = 2 ** (k / 3) * min_freq
    fl = np.sqrt((2 ** (k / 3) * min_freq) * 2 ** ((k - 1) / 3) * min_freq)
    fr = np.sqrt((2 ** (k / 3) * min_freq) * 2 ** ((k + 1) / 3) * min_freq)
    A = np.zeros((num_bands, len(f)))
    for i in range(num_bands):
        l = np.argmin((f - fl[i]) ** 2); r = np.argmin((f - fr[i]) ** 2)
        A[i, l:r] = 1
    return A

def stft_frames(x, n, hop, nfft):
    w = np.hanning(n + 2)[1:-1]
    frames = [np.fft.rfft(x[i:i + n] * w, nfft) for i in range(0, len(x) - n, hop)]
    return np.array(frames).T

def remove_silent(x, y, rng=40, n=256, hop=128):
    w = np.hanning(n + 2)[1:-1]
    idx = range(0, len(x) - n, hop)
    xf = np.array([w * x[i:i + n] for i in idx]); yf = np.array([w * y[i:i + n] for i in idx])
    e = 20 * np.log10(np.linalg.norm(xf, axis=1) + 1e-12)
    keep = (np.max(e) - rng - e) < 0
    xf, yf = xf[keep], yf[keep]
    def ola(f):
        out = np.zeros((len(f) - 1) * hop + n)
        for i, fr in enumerate(f): out[i * hop:i * hop + n] += fr
        return out
    return ola(xf), ola(yf)

def stoi(clean, proc, fs):
    x = signal.resample_poly(clean, 10000, fs); y = signal.resample_poly(proc, 10000, fs)
    x, y = remove_silent(x, y)
    A = thirdoct(10000, 512, 15, 150)
    X = np.sqrt(A @ np.abs(stft_frames(x, 256, 128, 512)) ** 2)
    Y = np.sqrt(A @ np.abs(stft_frames(y, 256, 128, 512)) ** 2)
    N = 30; beta = 10 ** (15 / 20)
    d = []
    for m in range(N, X.shape[1] + 1):
        xs = X[:, m - N:m]; ys = Y[:, m - N:m]
        alpha = np.sqrt(np.sum(xs ** 2, 1, keepdims=True) / (np.sum(ys ** 2, 1, keepdims=True) + 1e-12))
        yp = np.minimum(ys * alpha, xs * (1 + beta))
        xc = xs - xs.mean(1, keepdims=True); yc = yp - yp.mean(1, keepdims=True)
        d.append(np.sum(xc * yc, 1) / (np.linalg.norm(xc, axis=1) * np.linalg.norm(yc, axis=1) + 1e-12))
    return float(np.mean(d))

def si_sdr(ref, est):
    a = np.dot(est, ref) / np.dot(ref, ref)
    t = a * ref
    return 10 * np.log10(np.sum(t ** 2) / np.sum((est - t) ** 2) + 1e-20)

# ---------- tranches ----------
F = 1024; HOP = 512
def frames_power(x):
    m = (len(x) - F) // HOP
    w = np.hanning(F)
    S = np.array([np.fft.rfft(x[i * HOP:i * HOP + F] * w) for i in range(m)])
    return np.abs(S) ** 2
freqs = np.fft.rfftfreq(F, 1 / R)

def f0_track(x):
    """Hauteur par autocorrélation normalisée (tranches de 40 ms, pas de 10 ms), 70–500 Hz."""
    x = signal.sosfilt(signal.butter(4, 1000, 'low', fs=R, output='sos'), x)
    x = x[::4]; fs = R // 4
    n = int(0.04 * fs); hop = int(0.01 * fs)
    lo, hi = int(fs / 500), int(fs / 70)
    out = []
    for i in range(0, len(x) - n - hi, hop):
        a = x[i:i + n]; best, bl = 0, 0
        e0 = np.dot(a, a)
        if e0 < 1e-9: out.append((0, 0)); continue
        c = [np.dot(a, x[i + l:i + l + n]) / np.sqrt(e0 * np.dot(x[i + l:i + l + n], x[i + l:i + l + n]) + 1e-12) for l in range(lo, hi)]
        c = np.array(c); l = int(np.argmax(c))
        if 0 < l < len(c) - 1:
            d = (c[l - 1] - c[l + 1]) / (2 * (c[l - 1] - 2 * c[l] + c[l + 1]) + 1e-12)
        else: d = 0
        out.append((fs / (lo + l + d), c[l]))
    return np.array(out)

def kurt(P):
    """Kurtosis de la puissance, chaque fréquence ramenée à sa moyenne : seules les fluctuations
    dans le temps comptent (le bruit musical), pas la forme du spectre."""
    v = (P / (P.mean(0, keepdims=True) + 1e-30)).ravel()
    return np.mean(v ** 2) / (np.mean(v) ** 2 + 1e-30)

def evaluate(case, method, cache):
    d = os.path.join(ROOT, 'sets', case)
    clean = load(os.path.join(d, 'clean.f32')); noisy = load(os.path.join(d, 'noisy.f32'))
    out = noisy.copy() if method == 'entree' else load(os.path.join(d, f'out-{method}.f32'))
    # Retard éventuel de la méthode (FFmpeg) : recalé sur l'entrée par corrélation.
    seg = slice(R, R + 4 * R)
    best, lag = -1, 0
    c = signal.correlate(out[R - 4096:R + 4 * R + 4096], noisy[seg], mode='valid')
    lag = int(np.argmax(c)) - 4096
    if lag > 0: out = out[lag:]
    elif lag < 0: out = np.concatenate([np.zeros(-lag), out])
    out = out[:len(clean)]
    if len(out) < len(clean): out = np.pad(out, (0, len(clean) - len(out)))
    noise = noisy - clean
    if 'C' not in cache:
        Pc = frames_power(clean); Pn = frames_power(noise); Pi = frames_power(noisy)
        ec = Pc.sum(1); en = Pn.sum(1)
        act = ec > ec.max() * 10 ** (-25 / 10)
        clean_speech = act & ((ec > 30 * en) | ~np.any(noise))  # parole nettement au-dessus du bruit (+15 dB)
        pause = (ec < np.percentile(ec, 20) * 2) & (en > ec * 3)  # pauses : la voix se tait, le bruit domine
        hf = (freqs >= 4000) & (freqs <= 10000)
        fric = act & (Pc[:, hf].sum(1) > 0.4 * ec) & (Pc[:, hf].sum(1) > 4 * Pn[:, hf].sum(1))
        f0c = f0_track(clean)
        cache.update(C=(Pc, Pi, act, clean_speech, pause, hf, fric, f0c), stoi_in=stoi(clean, noisy, R), sdr_in=si_sdr(clean, noisy) if np.any(noise) else 99.0, has_noise=bool(np.any(noise)))
    Pc, Pi, act, clean_speech, pause, hf, fric, f0c = cache['C']
    Po = frames_power(out)
    m = min(len(Po), len(Pc))
    r = {}
    r['stoi'] = stoi(clean, out, R); r['dstoi'] = r['stoi'] - cache['stoi_in']
    r['sisdr'] = si_sdr(clean, out); r['dsdr'] = r['sisdr'] - cache['sdr_in']
    # Écart à l'entrée (dB) : très grand = son laissé presque intact.
    r['delta'] = float(10 * np.log10(np.sum(noisy ** 2) / (np.sum((out - noisy) ** 2) + 1e-20)))
    if pause[:m].sum() > 5 and cache.get('has_noise'):
        r['nr'] = 10 * np.log10(Pi[:m][pause[:m]].sum() / (Po[:m][pause[:m]].sum() + 1e-30))
        kin = kurt(Pi[:m][pause[:m]][:, (freqs > 100) & (freqs < 8000)]); kout = kurt(Po[:m][pause[:m]][:, (freqs > 100) & (freqs < 8000)])
        r['lkr'] = float(np.log(kout / kin))
    cs = clean_speech[:m]
    if cs.sum() > 5:
        dv = 10 * np.log10(Po[:m][cs].sum(1) / Pi[:m][cs].sum(1))
        r['voice'] = float(np.mean(dv)); r['voice_p5'] = float(np.percentile(dv, 5))
    fr = fric[:m]
    if fr.sum() > 3:
        dc = 10 * np.log10(Po[:m][fr][:, hf].sum(1) / Pc[:m][fr][:, hf].sum(1))
        r['cons'] = float(np.mean(dc)); r['cons_p5'] = float(np.percentile(dc, 5))
    a = act[:m]
    lc = 10 * np.log10(Pc[:m][a][:, (freqs > 60) & (freqs < 10000)] + 1e-12); lo = 10 * np.log10(Po[:m][a][:, (freqs > 60) & (freqs < 10000)] + 1e-12)
    r['lsd'] = float(np.mean(np.sqrt(np.mean((lc - lo) ** 2, 1))))
    f0o = f0_track(out)
    k = min(len(f0o), len(f0c))
    v = (f0c[:k, 1] > 0.8) & (f0o[:k, 1] > 0.5)
    if v.sum() > 10:
        cents = 1200 * np.abs(np.log2(f0o[:k][v, 0] / f0c[:k][v, 0]))
        r['f0_cents'] = float(np.median(cents)); r['f0_gross'] = float(np.mean(cents > 50) * 100)
        r['voiced_kept'] = float(v.sum() / max(1, (f0c[:k, 1] > 0.8).sum()) * 100)
    return r

if __name__ == '__main__':
    methods = sys.argv[1].split(',') if len(sys.argv) > 1 else ['voix-light', 'voix-normal', 'afftdn', 'afftdn-tn', 'anlmdn']
    filt = sys.argv[2] if len(sys.argv) > 2 else ''
    res = {}
    for d in sorted(glob.glob(os.path.join(ROOT, 'sets', '*'))):
        case = os.path.basename(d)
        if filt and filt not in case: continue
        cache = {}
        meta = json.load(open(os.path.join(d, 'meta.json')))
        res[case] = {'meta': meta}
        for mth in methods:
            if mth == 'entree' or os.path.exists(os.path.join(d, f'out-{mth}.f32')):
                res[case][mth] = evaluate(case, mth, cache)
        res[case]['lag'] = None
        res[case]['in'] = {'stoi': cache.get('stoi_in'), 'sisdr': cache.get('sdr_in')}
        print(case, flush=True, file=sys.stderr)
    json.dump(res, open(os.path.join(ROOT, 'metrics.json' if not filt else f'metrics-{filt}.json'), 'w'), indent=1)
