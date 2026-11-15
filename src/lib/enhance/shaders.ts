/**
 * Shaders WebGPU (WGSL) du moteur « Amélioration de la qualité ».
 *
 * Images : textures rgba16float (couleurs 0..1, espace du canevas). Réseau : tampons de vec4 f32,
 * 64 canaux = 16 vec4 par pixel. Même calcul que la référence Python (bench/upscale/enh.py) :
 * - filtre temporel adapté au mouvement (sur l'image source, avant tout agrandissement) ;
 * - Real-ESRGAN compact (realesr-general-x4v3, 34 convolutions 3×3 + PReLU, ×4) ;
 * - rééchantillonnage Lanczos-3 séparable (agrandir ou réduire), bride anti-halo, netteté CAS ;
 * - mélange fidèle et rétroprojection (l'image finale, réduite, redonne la source).
 */

export const WG = 8;

/** Filtre temporel + passage en rgba16float. Décalage : le cadre a pu bouger (cadrage qui suit le sujet). */
export const ingestWGSL = /* wgsl */ `
struct P { w: u32, h: u32, dx: i32, dy: i32, hasPrev: u32, sigma: f32, kmin: f32, a: f32, b: f32, pw: u32, ph: u32, _p: u32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var prev: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> p: P;

fn cur(x: i32, y: i32) -> vec3<f32> {
  return textureLoad(src, vec2<i32>(clamp(x, 0, i32(p.w) - 1), clamp(y, 0, i32(p.h) - 1)), 0).rgb;
}
fn old(x: i32, y: i32) -> vec4<f32> {
  let px = x + p.dx; let py = y + p.dy;
  if (px < 0 || py < 0 || px >= i32(p.pw) || py >= i32(p.ph)) { return vec4<f32>(0.0, 0.0, 0.0, -1.0); }
  return vec4<f32>(textureLoad(prev, vec2<i32>(px, py), 0).rgb, 1.0);
}

@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  if (g.x >= p.w || g.y >= p.h) { return; }
  let x = i32(g.x); let y = i32(g.y);
  let c = cur(x, y);
  var outc = c;
  if (p.hasPrev == 1u) {
    let o = old(x, y);
    if (o.a > 0.0) {
      // Écart moyen (3×3) entre l'image et la mémoire : petit = immobile (on moyenne), grand = mouvement.
      var d = 0.0; var n = 0.0;
      for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
          let q = old(x + i, y + j);
          if (q.a > 0.0) { let e = abs(cur(x + i, y + j) - q.rgb); d += (e.r + e.g + e.b) / 3.0; n += 1.0; }
        }
      }
      d = d / max(n, 1.0);
      let k = clamp((d - p.a * p.sigma) / (p.b * p.sigma), p.kmin, 1.0);
      outc = o.rgb + k * (c - o.rgb);
    }
  }
  textureStore(dst, vec2<i32>(x, y), vec4<f32>(outc, 1.0));
}
`;

/** Image → tampon d'entrée du réseau (bande de lignes [r0, r0 + h)). */
export const toBufferWGSL = (half: boolean) => /* wgsl */ `${half ? "enable f16;" : ""}
struct P { w: u32, h: u32, r0: u32, _p: u32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> dst: array<vec4<${half ? "f16" : "f32"}>>;
@group(0) @binding(2) var<uniform> p: P;
@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  if (g.x >= p.w || g.y >= p.h) { return; }
  let c = textureLoad(src, vec2<u32>(g.x, g.y + p.r0), 0);
  dst[g.y * p.w + g.x] = vec4<${half ? "f16" : "f32"}>(vec4<f32>(c.rgb, 0.0));
}
`;

/**
 * Convolution 3×3 (remplissage par des zéros, comme PyTorch) + PReLU facultative.
 * Un groupe de travail = 16 × 8 pixels ; chaque fil calcule 2 pixels × 16 canaux de sortie.
 * Les entrées passent par la mémoire partagée, 16 canaux à la fois. En demi-précision (`half`,
 * si la carte le permet : calcul et stockage en f16, comme l'inférence officielle de Real-ESRGAN),
 * le réseau va environ 10 fois plus vite (mesure du 15/11 sur Intel Xe-LPG : 42 → 460 GMAC/s).
 */
export function convWGSL(cin4: number, cout4: number, prelu: boolean, half = false): string {
  const ng = cout4 / 4;
  const qc = Math.min(cin4, 4);
  const PX = 2;
  const tx = 16 / PX;
  const threads = tx * 8 * ng;
  const T = half ? "f16" : "f32";
  const V = `vec4<${T}>`;
  const loads = Array.from({ length: PX }, (_, k) => `let v${k} = tile[(row + ${k}u) * QC + c];`).join(" ");
  const fmas = Array.from({ length: PX }, (_, k) => [0, 1, 2, 3].map((j) => `acc[${k * 4 + j}] += w${j} * v${k}[comp];`).join(" ")).join("\n            ");
  return /* wgsl */ `${half ? "enable f16;" : ""}
const CIN4: u32 = ${cin4}u;
const COUT4: u32 = ${cout4}u;
const QC: u32 = ${qc}u;
struct P { w: u32, h: u32, wofs: u32, bofs: u32 };
@group(0) @binding(0) var<storage, read> src: array<${V}>;
@group(0) @binding(1) var<storage, read> wt: array<${V}>;
@group(0) @binding(2) var<storage, read_write> dst: array<${V}>;
@group(0) @binding(3) var<uniform> p: P;
var<workgroup> tile: array<${V}, ${18 * 10 * qc}>;

@compute @workgroup_size(${tx}, 8, ${ng})
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_id) l: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let ox = wg.x * 16u;
  let oy = wg.y * 8u;
  let g = l.z;
  var acc: array<${V}, ${PX * 4}>;
  for (var j = 0u; j < 4u; j++) {
    let b = wt[p.bofs + g * 4u + j];
    for (var k = 0u; k < ${PX}u; k++) { acc[k * 4u + j] = b; }
  }
  for (var q = 0u; q < CIN4; q += QC) {
    workgroupBarrier();
    for (var i = li; i < ${18 * 10 * qc}u; i += ${threads}u) {
      let pix = i / QC;
      let c = i % QC;
      let sx = i32(ox + pix % 18u) - 1;
      let sy = i32(oy + pix / 18u) - 1;
      var v = ${V}(0.0);
      if (sx >= 0 && sy >= 0 && sx < i32(p.w) && sy < i32(p.h)) {
        v = src[(u32(sy) * p.w + u32(sx)) * CIN4 + q + c];
      }
      tile[i] = v;
    }
    workgroupBarrier();
    for (var tap = 0u; tap < 9u; tap++) {
      let row = (l.y + tap / 3u) * 18u + l.x * ${PX}u + tap % 3u;
      for (var c = 0u; c < QC; c++) {
        ${loads}
        for (var comp = 0u; comp < 4u; comp++) {
          let base = p.wofs + (tap * CIN4 * 4u + (q + c) * 4u + comp) * COUT4 + g * 4u;
          let w0 = wt[base]; let w1 = wt[base + 1u]; let w2 = wt[base + 2u]; let w3 = wt[base + 3u];
          ${fmas}
        }
      }
    }
  }
  let y = oy + l.y;
  if (y >= p.h) { return; }
  for (var k = 0u; k < ${PX}u; k++) {
    let x = ox + l.x * ${PX}u + k;
    if (x < p.w) {
      for (var j = 0u; j < 4u; j++) {
        var r = acc[k * 4u + j];
        ${prelu ? `let s = wt[p.bofs + COUT4 + g * 4u + j]; r = select(r * s, r, r >= ${V}(0.0));` : ""}
        dst[(y * p.w + x) * COUT4 + g * 4u + j] = r;
      }
    }
  }
}
`;
}

/** PixelShuffle ×4 + image de base agrandie au plus proche (sortie du réseau), lignes [k0, k1) de la bande. */
export const shuffleWGSL = (half: boolean) => /* wgsl */ `${half ? "enable f16;" : ""}
struct P { w: u32, h: u32, r0: u32, k0: u32, k1: u32, _a: u32, _b: u32, _c: u32 };
@group(0) @binding(0) var<storage, read> src: array<vec4<${half ? "f16" : "f32"}>>;
@group(0) @binding(1) var base: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> p: P;
@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  let X = g.x; let Y = g.y + p.k0 * 4u;
  if (X >= p.w * 4u || Y >= p.k1 * 4u) { return; }
  let x = X / 4u; let ly = Y / 4u; let i = Y % 4u; let j = X % 4u;
  let o = ((ly - p.r0) * p.w + x) * 12u;
  let r = f32(src[o + 0u + i][j]);
  let gg = f32(src[o + 4u + i][j]);
  let b = f32(src[o + 8u + i][j]);
  let c = textureLoad(base, vec2<u32>(x, ly), 0).rgb + vec3<f32>(r, gg, b);
  textureStore(dst, vec2<u32>(X, Y), vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0));
}
`;

/**
 * Rééchantillonnage séparable sur un axe (Lanczos-3, étiré en réduction pour éviter le crénelage).
 * Sortie(i) <- entrée autour de ofs + (i + 0,5) × len / n − 0,5.
 */
export const resampleWGSL = /* wgsl */ `
struct P { inW: u32, inH: u32, outW: u32, outH: u32, axis: u32, n: u32, ofs: f32, len: f32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> p: P;
const PI: f32 = 3.14159265;
fn lanczos(x: f32) -> f32 {
  let a = abs(x);
  if (a < 1e-5) { return 1.0; }
  if (a >= 3.0) { return 0.0; }
  return 3.0 * sin(PI * a) * sin(PI * a / 3.0) / (PI * PI * a * a);
}
@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  if (g.x >= p.outW || g.y >= p.outH) { return; }
  let i = select(g.y, g.x, p.axis == 0u);
  let r = f32(p.n) / p.len;
  let sc = min(1.0, r);
  let c = p.ofs + (f32(i) + 0.5) / r - 0.5;
  let rad = 3.0 / sc;
  let lo = i32(floor(c - rad));
  let hi = i32(ceil(c + rad));
  let lim = i32(select(p.inH, p.inW, p.axis == 0u)) - 1;
  var acc = vec4<f32>(0.0); var sw = 0.0;
  for (var k = lo; k <= hi; k++) {
    let w = lanczos((f32(k) - c) * sc);
    let kk = clamp(k, 0, lim);
    let q = select(vec2<i32>(i32(g.x), kk), vec2<i32>(kk, i32(g.y)), p.axis == 0u);
    acc += w * textureLoad(src, q, 0);
    sw += w;
  }
  textureStore(dst, vec2<u32>(g.x, g.y), acc / sw);
}
`;

/** Bride anti-halo : l'agrandissement reste entre le min et le max des 2×2 pixels source voisins. */
export const antiringWGSL = /* wgsl */ `
struct P { w: u32, h: u32, sw: u32, sh: u32, ox: f32, oy: f32, kx: f32, ky: f32, strength: f32, _a: u32, _b: u32, _c: u32 };
@group(0) @binding(0) var up: texture_2d<f32>;
@group(0) @binding(1) var lr: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> p: P;
@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  if (g.x >= p.w || g.y >= p.h) { return; }
  let sx = clamp(i32(floor(p.ox + (f32(g.x) + 0.5) * p.kx - 0.5)), 0, i32(p.sw) - 1);
  let sy = clamp(i32(floor(p.oy + (f32(g.y) + 0.5) * p.ky - 0.5)), 0, i32(p.sh) - 1);
  let x1 = min(sx + 1, i32(p.sw) - 1); let y1 = min(sy + 1, i32(p.sh) - 1);
  let a = textureLoad(lr, vec2<i32>(sx, sy), 0); let b = textureLoad(lr, vec2<i32>(x1, sy), 0);
  let c = textureLoad(lr, vec2<i32>(sx, y1), 0); let d = textureLoad(lr, vec2<i32>(x1, y1), 0);
  let mn = min(min(a, b), min(c, d)); let mx = max(max(a, b), max(c, d));
  let u = textureLoad(up, vec2<u32>(g.x, g.y), 0);
  let o = u + p.strength * (clamp(u, mn, mx) - u);
  textureStore(dst, vec2<u32>(g.x, g.y), vec4<f32>(clamp(o.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0));
}
`;

/** Netteté adaptative AMD FidelityFX CAS (licence MIT), variante « netteté seule ». */
export const casWGSL = /* wgsl */ `
struct P { w: u32, h: u32, sharp: f32, _p: u32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> p: P;
fn L(x: i32, y: i32) -> vec3<f32> {
  return textureLoad(src, vec2<i32>(clamp(x, 0, i32(p.w) - 1), clamp(y, 0, i32(p.h) - 1)), 0).rgb;
}
@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  if (g.x >= p.w || g.y >= p.h) { return; }
  let x = i32(g.x); let y = i32(g.y);
  let a = L(x - 1, y - 1); let b = L(x, y - 1); let c = L(x + 1, y - 1);
  let d = L(x - 1, y); let e = L(x, y); let f = L(x + 1, y);
  let gg = L(x - 1, y + 1); let h = L(x, y + 1); let i = L(x + 1, y + 1);
  var mn = min(min(min(d, e), min(f, b)), h); mn = mn + min(mn, min(min(a, c), min(gg, i)));
  var mx = max(max(max(d, e), max(f, b)), h); mx = mx + max(mx, max(max(a, c), max(gg, i)));
  let amp = sqrt(clamp(min(mn, vec3<f32>(2.0) - mx) / max(mx, vec3<f32>(1e-5)), vec3<f32>(0.0), vec3<f32>(1.0)));
  let w = amp * (-1.0 / (8.0 - 3.0 * p.sharp));
  let o = (b * w + d * w + f * w + h * w + e) / (vec3<f32>(1.0) + 4.0 * w);
  textureStore(dst, vec2<u32>(g.x, g.y), vec4<f32>(clamp(o, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0));
}
`;

/** a + k × (b − a) (k = 1 : b ; mélange fidèle de l'IA), ou a + b (mode = 1 : rétroprojection), ou a − b (mode = 2). */
export const mixWGSL = /* wgsl */ `
struct P { w: u32, h: u32, k: f32, mode: u32 };
@group(0) @binding(0) var ta: texture_2d<f32>;
@group(0) @binding(1) var tb: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> p: P;
@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  if (g.x >= p.w || g.y >= p.h) { return; }
  let a = textureLoad(ta, vec2<u32>(g.x, g.y), 0).rgb;
  let b = textureLoad(tb, vec2<u32>(g.x, g.y), 0).rgb;
  var o: vec3<f32>;
  if (p.mode == 0u) { o = clamp(a + p.k * (b - a), vec3<f32>(0.0), vec3<f32>(1.0)); }
  else if (p.mode == 1u) { o = clamp(a + b, vec3<f32>(0.0), vec3<f32>(1.0)); }
  else { o = a - b; }
  textureStore(dst, vec2<u32>(g.x, g.y), vec4<f32>(o, 1.0));
}
`;

/** Affichage : la texture finale sur le canevas WebGPU (triangle plein écran). */
export const presentWGSL = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
  let x = f32((i << 1u) & 2u) * 2.0 - 1.0;
  let y = f32(i & 2u) * 2.0 - 1.0;
  return vec4<f32>(x, y, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  return vec4<f32>(textureLoad(src, vec2<i32>(i32(pos.x), i32(pos.y)), 0).rgb, 1.0);
}
`;

/** Lecture par le processeur (si le canevas WebGPU ne peut pas être copié) : rgba8 tassé, ligne par ligne. */
export const packWGSL = /* wgsl */ `
struct P { w: u32, h: u32, _a: u32, _b: u32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> dst: array<u32>;
@group(0) @binding(2) var<uniform> p: P;
@compute @workgroup_size(${WG}, ${WG})
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  if (g.x >= p.w || g.y >= p.h) { return; }
  let c = textureLoad(src, vec2<u32>(g.x, g.y), 0);
  dst[g.y * p.w + g.x] = pack4x8unorm(vec4<f32>(clamp(c.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0));
}
`;
