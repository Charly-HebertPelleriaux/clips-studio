"""Real-ESRGAN SRVGGNetCompact (realesr-general-x4v3) sans PyTorch :
- lecture du .pth (zip + pickle) avec un dépickleur minimal ;
- construction d'un modèle ONNX à la main (protobuf écrit octet par octet) ;
- exécution avec onnxruntime (CPU) : sert de référence et de mesure « serveur CPU ».
"""
import io, pickle, struct, zipfile
import numpy as np

# ---------- lecture .pth ----------
class _Storage:
    def __init__(self, dtype, key): self.dtype, self.key = dtype, key

def load_pth(path):
    z = zipfile.ZipFile(path)
    prefix = z.namelist()[0].split('/')[0]
    dtypes = {'FloatStorage': np.float32, 'HalfStorage': np.float16}
    class U(pickle.Unpickler):
        def find_class(self, mod, name):
            if name in dtypes: return dtypes[name]
            if name == '_rebuild_tensor_v2':
                def rebuild(storage, offset, size, stride, *a):
                    raw = np.frombuffer(z.read(f'{prefix}/data/{storage.key}'), dtype=storage.dtype)
                    n = int(np.prod(size)) if size else 1
                    arr = raw[offset:offset + n] if n else raw[:0]
                    return arr.reshape(size).astype(np.float32) if size else arr.astype(np.float32)
                return rebuild
            if name == 'OrderedDict':
                import collections; return collections.OrderedDict
            if mod.startswith('torch'):
                return lambda *a, **k: None
            return super().find_class(mod, name)
        def persistent_load(self, pid):
            _, stype, key, loc, numel = pid
            return _Storage(stype if isinstance(stype, type) else np.float32, key)
    obj = U(io.BytesIO(z.read(f'{prefix}/data.pkl'))).load()
    return obj.get('params', obj.get('params_ema', obj))

def dni(a, b, alpha):
    """Interpolation des poids (deep network interpolation) : alpha*a + (1-alpha)*b."""
    return {k: alpha * a[k] + (1 - alpha) * b[k] for k in a}

def layers(params):
    """Liste ordonnée [(w, b, prelu|None)] des 34 convolutions."""
    idx = sorted({int(k.split('.')[1]) for k in params})
    out = []
    for i in idx:
        w = params.get(f'body.{i}.weight')
        if w is None or w.ndim != 4: continue
        act = params.get(f'body.{i+1}.weight')
        out.append((w, params[f'body.{i}.bias'], act if (act is not None and act.ndim == 1) else None))
    return out

# ---------- protobuf minimal ----------
def _varint(n):
    out = bytearray()
    while True:
        b = n & 0x7f; n >>= 7
        if n: out.append(b | 0x80)
        else: out.append(b); return bytes(out)
def _key(f, wt): return _varint((f << 3) | wt)
def _ld(f, data): return _key(f, 2) + _varint(len(data)) + data
def _int(f, v): return _key(f, 0) + _varint(v)
def _str(f, s): return _ld(f, s.encode())

def _tensor(name, arr):
    arr = np.ascontiguousarray(arr, dtype=np.float32)
    b = b''.join(_int(1, d) for d in arr.shape) + _int(2, 1) + _str(8, name) + _ld(9, arr.tobytes())
    return b
def _attr_ints(name, vals): return _str(1, name) + b''.join(_int(8, v) for v in vals) + _int(20, 7)
def _attr_int(name, v): return _str(1, name) + _int(3, v) + _int(20, 2)
def _attr_str(name, s): return _str(1, name) + _ld(4, s.encode()) + _int(20, 3)
def _node(op, ins, outs, attrs=()):
    return b''.join(_str(1, i) for i in ins) + b''.join(_str(2, o) for o in outs) + _str(4, op) + b''.join(_ld(5, a) for a in attrs)
def _vinfo(name, dims):
    dim = b''.join(_ld(1, _str(2, d) if isinstance(d, str) else _int(1, d)) for d in dims)
    return _str(1, name) + _ld(2, _ld(1, _int(1, 1) + _ld(2, dim)))

def build_onnx(params, scale=4):
    L = layers(params)
    nodes, inits = [], []
    x = 'input'
    for i, (w, b, a) in enumerate(L):
        inits += [_tensor(f'w{i}', w), _tensor(f'b{i}', b)]
        y = f'c{i}'
        nodes.append(_node('Conv', [x, f'w{i}', f'b{i}'], [y], [_attr_ints('kernel_shape', [3, 3]), _attr_ints('pads', [1, 1, 1, 1])]))
        x = y
        if a is not None:
            inits.append(_tensor(f'a{i}', a.reshape(-1, 1, 1)))
            y = f'p{i}'; nodes.append(_node('PRelu', [x, f'a{i}'], [y])); x = y
    nodes.append(_node('DepthToSpace', [x], ['output'], [_attr_int('blocksize', scale), _attr_str('mode', 'CRD')]))
    graph = b''.join(_ld(1, n) for n in nodes) + _str(2, 'srvgg') + b''.join(_ld(5, t) for t in inits)
    graph += _ld(11, _vinfo('input', [1, 3, 'h', 'w'])) + _ld(12, _vinfo('output', [1, 3, 'H', 'W']))
    return _int(1, 8) + _ld(8, _str(1, '') + _int(2, 13)) + _ld(7, graph)

class SR:
    """Modèle ×4 ; run(img float32 HxWx3 RGB 0..1) -> 4H x 4W x 3."""
    def __init__(self, params, threads=2):
        import onnxruntime as ort
        so = ort.SessionOptions(); so.intra_op_num_threads = threads
        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        self.sess = ort.InferenceSession(build_onnx(params), so, providers=['CPUExecutionProvider'])
    def run(self, img):
        x = np.ascontiguousarray(img.transpose(2, 0, 1)[None], dtype=np.float32)
        out = self.sess.run(None, {'input': x})[0][0]
        base = np.repeat(np.repeat(x[0], 4, 1), 4, 2)
        return np.clip((out + base).transpose(1, 2, 0), 0, 1)
