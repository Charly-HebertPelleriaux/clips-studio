"""Banc « Améliorer la voix » : voix réelle (test-parole) + bruits fabriqués, à 48 kHz.

Chaque cas : clean.f32 (référence), noisy.f32 (entrée), meta.json (bruit, RSB).
Bruits : ventilation, souffle (micro/préampli), vent, fond constant avec ronflement 50 Hz,
parasites légers (clics, craquements), ambiance variable (brouhaha, circulation, vaisselle), et
« aucun » (la voix seule : le traitement ne doit rien abîmer).
"""
import json, os, subprocess, sys
import numpy as np
from scipy import signal

R = 48000
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'test-parole.f32')  # ffmpeg -i public/samples/test-parole.mp4 -ac 1 -ar 48000 -f f32le bench/voice/test-parole.f32
OUT = os.path.join(ROOT, 'sets')
SEG = 12.0

speech = np.fromfile(SRC, dtype=np.float32).astype(np.float64)

def pitch_up(x, semitones=5):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-',
                        '-af', f'rubberband=pitch={2 ** (semitones / 12):.5f}:formant=shifted', '-f', 'f32le', '-'],
                       input=x.astype(np.float32).tobytes(), capture_output=True, check=True)
    y = np.frombuffer(p.stdout, dtype=np.float32).astype(np.float64)
    return y[:len(x)]

def colored(n, rng, slope_db_oct):
    """Bruit au spectre en pente (0 : blanc, -3 : rose, -6 : brun)."""
    w = rng.standard_normal(n)
    X = np.fft.rfft(w)
    f = np.fft.rfftfreq(n, 1 / R)
    f[0] = f[1]
    X *= (f / 1000.0) ** (slope_db_oct / 6.0206)
    y = np.fft.irfft(X, n)
    return y / np.std(y)

def lowpass(x, fc, order=4):
    sos = signal.butter(order, fc, 'low', fs=R, output='sos')
    return signal.sosfilt(sos, x)

def highpass(x, fc, order=2):
    sos = signal.butter(order, fc, 'high', fs=R, output='sos')
    return signal.sosfilt(sos, x)

def smooth_env(n, rng, rate_hz, depth_db, floor_db=-60):
    """Enveloppe aléatoire lente (rafales) en dB."""
    k = max(4, int(n / R * rate_hz) + 4)
    pts = rng.standard_normal(k) * depth_db / 2
    t = np.linspace(0, k - 1, n)
    e = np.interp(t, np.arange(k), pts)
    e = np.convolve(e, np.ones(int(R * 0.15)) / int(R * 0.15), mode='same')
    return 10 ** (np.maximum(e, floor_db) / 20)

def noise(kind, n, rng):
    t = np.arange(n) / R
    if kind == 'ventilation':
        x = lowpass(colored(n, rng, -4.5), 5000, 2)
        x += 0.15 * np.sin(2 * np.pi * 118 * t) + 0.08 * np.sin(2 * np.pi * 236 * t + 1)
        x *= 1 + 0.08 * np.sin(2 * np.pi * 0.4 * t)
    elif kind == 'souffle':
        x = highpass(colored(n, rng, 0), 300)
    elif kind == 'vent':
        base = lowpass(colored(n, rng, -6), 400, 2)
        gust = smooth_env(n, rng, 2.5, 26)
        x = base * gust
        # quelques claquements (bouffées dans la capsule), saturés
        for _ in range(int(n / R * 0.6)):
            c = rng.integers(0, n - R // 4)
            L = int(R * rng.uniform(0.05, 0.2))
            x[c:c + L] += 4 * np.hanning(L) * lowpass(rng.standard_normal(L), 150, 2)
        x = np.tanh(x / 3) * 3
    elif kind == 'fond':
        x = lowpass(colored(n, rng, -3), 8000, 2)
        x += 0.5 * np.sin(2 * np.pi * 50 * t) + 0.3 * np.sin(2 * np.pi * 100 * t + .5) + 0.2 * np.sin(2 * np.pi * 150 * t + 1)
    elif kind == 'parasites':
        x = 0.05 * highpass(colored(n, rng, -3), 200)
        k = int(n / R * 6)
        pos = rng.integers(0, n - 200, k)
        for p in pos:
            L = int(rng.integers(8, 60))
            amp = rng.uniform(3, 15) * rng.choice([-1, 1])
            x[p:p + L] += amp * np.exp(-np.arange(L) / (L / 4)) * np.sign(rng.standard_normal(L) + 0.6)
    elif kind == 'ambiance':
        # brouhaha : la même voix, à l'envers, décalée 4 fois (inintelligible), + circulation + vaisselle
        b = np.zeros(n)
        for j in range(4):
            s0 = int(rng.integers(0, len(speech) - n - 1))
            b += speech[s0:s0 + n][::-1] * rng.uniform(0.6, 1)
        b = lowpass(b, 6000, 2) / np.std(b)
        traffic = lowpass(colored(n, rng, -6), 300, 2) * smooth_env(n, rng, 0.4, 14)
        x = 0.8 * b + 0.8 * traffic / np.std(traffic)
        for _ in range(int(n / R * 0.8)):
            c = int(rng.integers(0, n - R // 5))
            L = int(R * rng.uniform(0.02, 0.08))
            x[c:c + L] += 3 * np.exp(-np.arange(L) / (L / 5)) * highpass(rng.standard_normal(L), 2500)
    else:
        raise ValueError(kind)
    return x

def active_power(x):
    """Puissance des passages parlés (P.56 simplifié : tranches de 20 ms au-dessus de -35 dB du max)."""
    f = int(R * 0.02)
    m = len(x) // f
    e = (x[:m * f].reshape(m, f) ** 2).mean(1)
    thr = e.max() * 10 ** (-35 / 10)
    return e[e > thr].mean()

NOISES = [('aucun', None), ('ventilation', [5, 10, 20]), ('souffle', [10, 20]), ('vent', [5, 10]),
          ('fond', [10, 20]), ('parasites', [15]), ('ambiance', [5, 10])]

def main():
    starts = [5, 30, 55, 80, 105, 130, 155, 180]
    cases = []
    for si, st in enumerate(starts):
        clean = speech[int(st * R):int((st + SEG) * R)].copy()
        voice = 'grave'
        if si % 2 == 1:
            clean = pitch_up(clean)
            voice = 'aigue'
        clean *= 10 ** ((-26 - 10 * np.log10(active_power(clean))) / 20)
        for kind, snrs in NOISES:
            for snr in (snrs or [None]):
                rng = np.random.default_rng(1000 * si + sum(map(ord, kind)) * 7 + (snr or 0))
                name = f'{si:02d}-{voice}-{kind}' + (f'-{snr}dB' if snr is not None else '')
                d = os.path.join(OUT, name)
                os.makedirs(d, exist_ok=True)
                if snr is None:
                    noisy = clean.copy()
                    nz = np.zeros_like(clean)
                else:
                    nz = noise(kind, len(clean), rng)
                    nz *= np.sqrt(active_power(clean) / np.mean(nz ** 2) / 10 ** (snr / 10))
                    noisy = clean + nz
                peak = np.abs(noisy).max()
                if peak > 0.99:
                    g = 0.99 / peak
                    noisy *= g; clean *= 1; nz *= g
                clean.astype(np.float32).tofile(os.path.join(d, 'clean.f32'))
                noisy.astype(np.float32).tofile(os.path.join(d, 'noisy.f32'))
                nz.astype(np.float32).tofile(os.path.join(d, 'noise.f32'))
                json.dump({'name': name, 'kind': kind, 'snr': snr, 'voice': voice, 'start': st}, open(os.path.join(d, 'meta.json'), 'w'))
                cases.append(name)
    print(len(cases), 'cas')

main()
