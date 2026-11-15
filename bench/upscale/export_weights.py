"""Poids Real-ESRGAN compact (realesr-general-x4v3 et wdn) en float16, déjà rangés pour les shaders :
par couche : W[tap 9][ic CINp][oc COUTp], biais[COUTp], pente PReLU[COUTp] (si activation)."""
import numpy as np, struct, sys
sys.path.insert(0, '.')
from srmodel import load_pth, layers
def pack(params):
    out = []
    for (w, b, a) in layers(params):
        cout, cin = w.shape[:2]
        cinp = (cin + 3) // 4 * 4; coutp = (cout + 3) // 4 * 4
        W = np.zeros((9, cinp, coutp), np.float32)
        W[:, :cin, :cout] = w.transpose(2, 3, 1, 0).reshape(9, cin, cout)
        B = np.zeros(coutp, np.float32); B[:cout] = b
        out += [W.ravel(), B]
        if a is not None:
            A = np.zeros(coutp, np.float32); A[:cout] = a; out.append(A)
    return np.concatenate(out).astype(np.float16)
g = pack(load_pth('models/realesr-general-x4v3.pth'))
d = pack(load_pth('models/realesr-general-wdn-x4v3.pth'))
assert g.size == d.size
hdr = b'CSR1' + struct.pack('<II', 2, g.size)
open('../../public/models/realesr-general-x4v3.f16.bin', 'wb').write(hdr + g.tobytes() + d.tobytes())
print(g.size, (len(hdr) + g.nbytes * 2) / 1e6, 'Mo', 'max abs', float(np.abs(g.astype(np.float32)).max()))
# erreur f16
from srmodel import layers as L
