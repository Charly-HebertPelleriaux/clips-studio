import numpy as np, cv2, subprocess, os, sys, json
S = '../../public/samples/'
OUT = 'sets'; os.makedirs(OUT, exist_ok=True)
N = 24

def read_frames(path, start, n, scale=None, fps=None):
    vf = []
    if scale: vf.append(f'scale={scale[0]}:{scale[1]}:flags=area')
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(start), '-i', path] + (['-vf', ','.join(vf)] if vf else []) + ['-frames:v', str(n), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    w, h = scale if scale else (None, None)
    if w is None:
        info = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip().split(',')
        w, h = int(info[0]), int(info[1])
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)

def h264(frames, crf, preset='medium'):
    """Encode/décode en H.264 (yuv420p), comme une vidéo publiée."""
    n, h, w, _ = frames.shape
    enc = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', '30', '-i', '-',
                          '-c:v', 'libx264', '-preset', preset, '-crf', str(crf), '-pix_fmt', 'yuv420p', '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov', '-'],
                         input=frames.tobytes(), capture_output=True, check=True).stdout
    bits = len(enc) * 8
    dec = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'mp4', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], input=enc, capture_output=True, check=True).stdout
    bpp = bits / (n * w * h)
    return np.frombuffer(dec, np.uint8).reshape(n, h, w, 3), bpp

def area(frames, w, h):
    return np.stack([cv2.resize(f, (w, h), interpolation=cv2.INTER_AREA) for f in frames])

def save(name, gt, lr, **meta):
    np.save(f'{OUT}/{name}_gt.npy', gt); np.save(f'{OUT}/{name}_lr.npy', lr)
    meta.update(gt=list(gt.shape[1:3]), lr=list(lr.shape[1:3]), factor=gt.shape[1] / lr.shape[1])
    json.dump(meta, open(f'{OUT}/{name}.json', 'w'))
    print(name, meta)

vis = read_frames(S + 'test_visage.MOV', 8, N + 40)           # 1920x1440
full = area(vis, 1280, 960)                                   # plan de vérité (propre)
X0 = 370                                                      # cadre 9:16 540x960 centré sur le visage
def crop(fr, x, w=540, h=960, y=0): return fr[:, y:y + h, x:x + w]

def scenario(name, frames_full, gt_crop_fn, f, crf, desc, noise=0.0):
    H, W = frames_full.shape[1:3]
    w, h = round(W / f), round(H / f)
    lrfull = area(frames_full, w, h)
    if noise:
        rng = np.random.default_rng(1)
        lrfull = np.clip(lrfull.astype(np.float32) + rng.normal(0, noise, lrfull.shape), 0, 255).astype(np.uint8)
    dec, bpp = h264(lrfull, crf)
    gt = gt_crop_fn(frames_full)
    x = round(X0 / f) if gt.shape[2] == 540 else None
    return dec, gt, bpp, w, h

def std(name, f, crf, desc, frames=full, noise=0.0, x0=X0):
    H, W = frames.shape[1:3]; w, h = round(W / f), round(H / f)
    lrf = area(frames[:N], w, h)
    if noise:
        rng = np.random.default_rng(1)
        lrf = np.clip(lrf.astype(np.float32) + rng.normal(0, noise, lrf.shape), 0, 255).astype(np.uint8)
    dec, bpp = h264(lrf, crf)
    cw, ch = round(540 / f), round(960 / f); cx = round(x0 / f)
    save(name, crop(frames[:N], x0), dec[:, :ch, cx:cx + cw], desc=desc, crf=crf, bpp=round(bpp, 4), source=f'{w}x{h}')

std('A_480p_x4', 4.0, 27, 'Source 480p (×4), compression habituelle')
std('B_720p_x2.67', 960 / 360, 27, 'Source 720p (×2,67), compression habituelle')
std('C_1080p_x1.78', 960 / 540, 20, 'Source 1080p (×1,78), propre')
std('D_720p_forte', 960 / 360, 36, 'Source 720p (×2,67), fortement compressée')
# Gros plan : vérité prise dans la source native 1920x1440 (visage plus grand)
std('E_gros_plan', 960 / 360, 27, 'Gros plan visage, source 720p (×2,67)', frames=vis[:N, 240:1200, 520:1800][:, :, :]*0+vis[:N, 240:1200, 520:1800], x0=370)
# Deux personnes (montage simulé : deux moments de la même vidéo côte à côte)
two = np.concatenate([full[:N, :, 370:640], full[30:30 + N, :, 640:910][:, :, ::-1]], axis=2)
twof = full[:N].copy(); twof[:, :, 370:910] = two
std('F_deux_personnes', 960 / 360, 27, 'Deux personnes (montage simulé), source 720p (×2,67)', frames=twof)
# Mouvement rapide : fenêtre qui balaie l'image (panoramique simulé, 12 px/image à l'échelle 960)
pan = np.stack([full[i, :, 12 * i: 12 * i + 960] for i in range(N)])  # 960x960
std('G_mouvement_rapide', 960 / 360, 27, 'Panoramique rapide (simulé), source 720p (×2,67)', frames=pan, x0=210)
# Faible lumière : image assombrie + bruit de capteur avant compression
dark = (np.clip((full[:N].astype(np.float32) / 255) ** 1.6 * 0.45, 0, 1) * 255).round().astype(np.uint8)
std('H_faible_lumiere', 960 / 360, 27, 'Faible lumière + bruit capteur, source 720p (×2,67)', frames=dark, noise=5.0)
# Beaucoup de détails : fractale + webcam (vidéo de test du direct), 1280x720 -> plan 9:16 404x720
live = read_frames(S + 'test-live-scenes.mp4', 3, N)
live_full = np.zeros((N, 960, 1280 * 960 // 720 // 2 * 2, 3), np.uint8)
lf = np.stack([cv2.resize(f, (1706, 960), interpolation=cv2.INTER_CUBIC) for f in live])  # 960 de haut
std('I_details', 960 / 360, 27, 'Beaucoup de détails (fractale + webcam), source 720p (×2,67)', frames=lf, x0=100)
