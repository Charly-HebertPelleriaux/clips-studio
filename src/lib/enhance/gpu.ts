/**
 * Moteur WebGPU de l'amélioration de la qualité : une zone de la source → la même zone agrandie,
 * nettoyée et (selon le plan choisi) reconstruite par l'IA. Tout se passe sur la carte graphique
 * de l'utilisateur : rien n'est envoyé, aucun coût de serveur.
 *
 * Mémoire d'une image à l'autre (filtre temporel) par « zone » (clé) : la zone suivie garde son
 * historique tant qu'elle ne change pas de taille ; un changement de plan la remet à zéro.
 */
import { antiringWGSL, casWGSL, convWGSL, ingestWGSL, mixWGSL, packWGSL, presentWGSL, resampleWGSL, shuffleWGSL, toBufferWGSL, WG } from "./shaders";
import type { EnhancePlan } from "./analyze";
import { f16, toF16Array } from "./half";
import { BUF, MAP_READ, navigatorGpu, TEXU, type WGBindGroupEntry, type WGBuffer, type WGCanvasContext, type WGDevice, type WGEncoder, type WGPipeline, type WGTexture } from "./wgpu";

type Dev = WGDevice;

/** Lignes de contexte ajoutées en haut et en bas de chaque bande traitée par le réseau. */
const STRIP_PAD = 12;
/**
 * Pixels (source) au plus par bande : chaque envoi à la carte reste court (moins d'une demi-seconde,
 * loin du délai de 2 s au-delà duquel Windows réinitialise la carte). Bandes plus grandes en
 * demi-précision (10 fois plus rapide) : la carte est mieux remplie.
 */
const STRIP_PIXELS_HALF = 160_000;
const STRIP_PIXELS_FULL = 40_000;

export interface Region {
  /** Image de la zone (avec sa marge), à l'échelle 1:1 de la source. */
  image: CanvasImageSource | ImageBitmap | OffscreenCanvas | HTMLCanvasElement | VideoFrame;
  /** Taille de cette image. */
  w: number;
  h: number;
  /** Partie à montrer dans cette image (pixels, peut être fractionnaire). */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Position de l'image dans la source (pour suivre la zone d'une image à l'autre). */
  originX: number;
  originY: number;
}

export interface NetWeights {
  /** Poids f32 rangés pour les shaders (voir weights.ts). */
  data: Float32Array;
}

interface ZoneState {
  w: number;
  h: number;
  ox: number;
  oy: number;
  prev: WGTexture;
  cur: WGTexture;
  lastLuma: number;
}

export async function requestEnhanceDevice(): Promise<{ device: Dev; adapterInfo: string; half: boolean } | null> {
  const gpu = navigatorGpu();
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return null;
    const want = (k: string, v: number) => Math.min(adapter.limits[k], v);
    // Demi-précision (f16) si la carte la propose : calcul du réseau environ 10 fois plus rapide.
    const half = adapter.features.has("shader-f16");
    const device = await adapter.requestDevice({
      requiredFeatures: half ? ["shader-f16"] : [],
      requiredLimits: {
        maxStorageBufferBindingSize: want("maxStorageBufferBindingSize", 256 * 1024 * 1024),
        maxBufferSize: want("maxBufferSize", 256 * 1024 * 1024),
      },
    });
    const info = adapter.info ? [adapter.info.vendor, adapter.info.architecture, adapter.info.description].filter(Boolean).join(" ") : "";
    return { device, adapterInfo: info + (half ? " · f16" : ""), half };
  } catch {
    return null;
  }
}

const TEX_USAGE = TEXU.TEXTURE_BINDING | TEXU.STORAGE_BINDING | TEXU.COPY_SRC | TEXU.COPY_DST;

export class Enhancer {
  private pipes = new Map<string, WGPipeline>();
  private present: WGPipeline | null = null;
  private weights: WGBuffer | null = null;
  private layerInfo: { cin4: number; cout4: number; prelu: boolean; wofs: number; bofs: number }[] = [];
  private zones = new Map<string, ZoneState>();
  private canvas: OffscreenCanvas | null = null;
  private ctx: WGCanvasContext | null = null;
  private pool: WGTexture[] = [];
  private buffers: { a: WGBuffer; b: WGBuffer; size: number } | null = null;
  private uniforms: WGBuffer[] = [];
  private lost = false;

  /** Réseau en demi-précision (carte compatible). */
  readonly half: boolean;

  constructor(
    private device: Dev,
    readonly plan: EnhancePlan,
    weights: NetWeights | null,
    options: { half?: boolean } = {},
  ) {
    this.half = Boolean(options.half);
    device.lost.then(() => (this.lost = true)).catch(() => (this.lost = true));
    if (weights && plan.method === "ai") this.setupNetwork(weights);
  }

  get isLost() {
    return this.lost;
  }

  // ---------- préparation ----------

  private pipe(key: string, code: string): WGPipeline {
    let p = this.pipes.get(key);
    if (!p) {
      p = this.device.createComputePipeline({ layout: "auto", compute: { module: this.device.createShaderModule({ code }), entryPoint: "main" } });
      this.pipes.set(key, p);
    }
    return p;
  }

  private setupNetwork(w: NetWeights) {
    const data = this.half ? toF16Array(w.data) : w.data;
    const buf = this.device.createBuffer({ size: data.byteLength, usage: BUF.STORAGE | BUF.COPY_DST });
    this.device.queue.writeBuffer(buf, 0, data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
    this.weights = buf;
    // 34 couches : 3→64, 32 × 64→64 (PReLU), 64→48. Décalages en vec4.
    let ofs = 0;
    const add = (cin4: number, cout4: number, prelu: boolean) => {
      const wsz = 9 * cin4 * 4 * cout4;
      this.layerInfo.push({ cin4, cout4, prelu, wofs: ofs, bofs: ofs + wsz });
      ofs += wsz + cout4 * (prelu ? 2 : 1);
    };
    add(1, 16, true);
    for (let i = 0; i < 32; i++) add(16, 16, true);
    add(16, 12, false);
    if (ofs * 4 !== w.data.length) throw new Error(`Poids inattendus (${w.data.length} au lieu de ${ofs * 4}).`);
  }

  private tex(w: number, h: number): WGTexture {
    const i = this.pool.findIndex((t) => t.width === w && t.height === h);
    if (i >= 0) return this.pool.splice(i, 1)[0];
    return this.device.createTexture({ size: [w, h], format: "rgba16float", usage: TEX_USAGE });
  }
  private release(...ts: WGTexture[]) {
    for (const t of ts) this.pool.push(t);
    // Réserve bornée : les tailles changent rarement (une par zone).
    while (this.pool.length > 12) this.pool.shift()!.destroy();
  }

  private uniform(data: ArrayBuffer): WGBuffer {
    const b = this.device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 16) * 16), usage: BUF.UNIFORM | BUF.COPY_DST });
    this.device.queue.writeBuffer(b, 0, data);
    this.uniforms.push(b);
    return b;
  }
  private flushUniforms() {
    const list = this.uniforms;
    this.uniforms = [];
    return () => list.forEach((b) => b.destroy());
  }

  private run(enc: WGEncoder, key: string, code: string, entries: WGBindGroupEntry[], x: number, y: number, z = 1) {
    const p = this.pipe(key, code);
    const pass = enc.beginComputePass();
    pass.setPipeline(p);
    pass.setBindGroup(0, this.device.createBindGroup({ layout: p.getBindGroupLayout(0), entries }));
    pass.dispatchWorkgroups(x, y, z);
    pass.end();
  }

  private u32f32(fields: (["u", number] | ["i", number] | ["f", number])[]): ArrayBuffer {
    const n = Math.ceil(fields.length / 4) * 4;
    const buf = new ArrayBuffer(n * 4);
    const dv = new DataView(buf);
    fields.forEach(([t, v], i) => {
      if (t === "u") dv.setUint32(i * 4, v >>> 0, true);
      else if (t === "i") dv.setInt32(i * 4, v | 0, true);
      else dv.setFloat32(i * 4, v, true);
    });
    return buf;
  }

  // ---------- étapes ----------

  private resample(enc: WGEncoder, src: WGTexture, outW: number, outH: number, ofsX: number, lenX: number, ofsY: number, lenY: number): WGTexture {
    const mid = this.tex(outW, src.height);
    this.run(enc, "resample", resampleWGSL, [
      { binding: 0, resource: src.createView() },
      { binding: 1, resource: mid.createView() },
      { binding: 2, resource: { buffer: this.uniform(this.u32f32([["u", src.width], ["u", src.height], ["u", outW], ["u", src.height], ["u", 0], ["u", outW], ["f", ofsX], ["f", lenX]])) } },
    ], Math.ceil(outW / WG), Math.ceil(src.height / WG));
    const out = this.tex(outW, outH);
    this.run(enc, "resample", resampleWGSL, [
      { binding: 0, resource: mid.createView() },
      { binding: 1, resource: out.createView() },
      { binding: 2, resource: { buffer: this.uniform(this.u32f32([["u", outW], ["u", src.height], ["u", outW], ["u", outH], ["u", 1], ["u", outH], ["f", ofsY], ["f", lenY]])) } },
    ], Math.ceil(outW / WG), Math.ceil(outH / WG));
    this.later.push(mid);
    return out;
  }

  private later: WGTexture[] = [];

  private classicUp(enc: WGEncoder, lr: WGTexture, r: Region, W: number, H: number): WGTexture {
    const up = this.resample(enc, lr, W, H, r.sx, r.sw, r.sy, r.sh);
    const out = this.tex(W, H);
    this.run(enc, "antiring", antiringWGSL, [
      { binding: 0, resource: up.createView() },
      { binding: 1, resource: lr.createView() },
      { binding: 2, resource: out.createView() },
      { binding: 3, resource: { buffer: this.uniform(this.u32f32([["u", W], ["u", H], ["u", lr.width], ["u", lr.height], ["f", r.sx], ["f", r.sy], ["f", r.sw / W], ["f", r.sh / H], ["f", 0.6], ["u", 0], ["u", 0], ["u", 0]])) } },
    ], Math.ceil(W / WG), Math.ceil(H / WG));
    this.later.push(up);
    return out;
  }

  private mix(enc: WGEncoder, a: WGTexture, b: WGTexture, k: number, mode: 0 | 1 | 2): WGTexture {
    const out = this.tex(a.width, a.height);
    this.run(enc, "mix", mixWGSL, [
      { binding: 0, resource: a.createView() },
      { binding: 1, resource: b.createView() },
      { binding: 2, resource: out.createView() },
      { binding: 3, resource: { buffer: this.uniform(this.u32f32([["u", a.width], ["u", a.height], ["f", k], ["u", mode]])) } },
    ], Math.ceil(a.width / WG), Math.ceil(a.height / WG));
    return out;
  }

  private cas(enc: WGEncoder, src: WGTexture, sharp: number): WGTexture {
    const out = this.tex(src.width, src.height);
    this.run(enc, "cas", casWGSL, [
      { binding: 0, resource: src.createView() },
      { binding: 1, resource: out.createView() },
      { binding: 2, resource: { buffer: this.uniform(this.u32f32([["u", src.width], ["u", src.height], ["f", sharp], ["u", 0]])) } },
    ], Math.ceil(src.width / WG), Math.ceil(src.height / WG));
    return out;
  }

  private convBuffers(pixels: number) {
    const size = pixels * 16 * (this.half ? 8 : 16);
    if (!this.buffers || this.buffers.size < size) {
      this.buffers?.a.destroy();
      this.buffers?.b.destroy();
      const mk = () => this.device.createBuffer({ size, usage: BUF.STORAGE });
      this.buffers = { a: mk(), b: mk(), size };
    }
    return this.buffers;
  }

  /** Réseau ×4 sur l'image (déjà filtrée) : bande par bande, chacune envoyée à part. */
  private network(lr: WGTexture): WGTexture {
    const w = lr.width;
    const h = lr.height;
    const hr = this.device.createTexture({ size: [w * 4, h * 4], format: "rgba16float", usage: TEX_USAGE });
    const rows = Math.max(8, Math.floor((this.half ? STRIP_PIXELS_HALF : STRIP_PIXELS_FULL) / w) - 2 * STRIP_PAD);
    const { a, b } = this.convBuffers((rows + 2 * STRIP_PAD) * w);
    for (let k0 = 0; k0 < h; k0 += rows) {
      const k1 = Math.min(h, k0 + rows);
      const r0 = Math.max(0, k0 - STRIP_PAD);
      const r1 = Math.min(h, k1 + STRIP_PAD);
      const sh = r1 - r0;
      const enc = this.device.createCommandEncoder();
      this.run(enc, `tobuf${this.half}`, toBufferWGSL(this.half), [
        { binding: 0, resource: lr.createView() },
        { binding: 1, resource: { buffer: a } },
        { binding: 2, resource: { buffer: this.uniform(this.u32f32([["u", w], ["u", sh], ["u", r0], ["u", 0]])) } },
      ], Math.ceil(w / WG), Math.ceil(sh / WG));
      let src = a;
      let dst = b;
      const dims = this.uniform(new Uint32Array([w, sh, 0, 0]).buffer);
      for (const L of this.layerInfo) {
        const key = `conv${L.cin4}_${L.cout4}_${L.prelu}_${this.half}`;
        this.run(enc, key, convWGSL(L.cin4, L.cout4, L.prelu, this.half), [
          { binding: 0, resource: { buffer: src } },
          { binding: 1, resource: { buffer: this.weights! } },
          { binding: 2, resource: { buffer: dst } },
          { binding: 3, resource: { buffer: this.uniform(new Uint32Array([w, sh, L.wofs, L.bofs]).buffer) } },
        ], Math.ceil(w / 16), Math.ceil(sh / 8), 1);
        [src, dst] = [dst, src];
      }
      void dims;
      this.run(enc, `shuffle${this.half}`, shuffleWGSL(this.half), [
        { binding: 0, resource: { buffer: src } },
        { binding: 1, resource: lr.createView() },
        { binding: 2, resource: hr.createView() },
        { binding: 3, resource: { buffer: this.uniform(new Uint32Array([w, h, r0, k0, k1, 0, 0, 0]).buffer) } },
      ], Math.ceil((w * 4) / WG), Math.ceil(((k1 - k0) * 4) / WG));
      this.device.queue.submit([enc.finish()]);
    }
    return hr;
  }

  // ---------- traitement d'une zone ----------

  /**
   * Zone de la source → image agrandie à W × H (ImageBitmap prête à dessiner).
   * `key` identifie la zone d'une image à l'autre (mémoire du filtre temporel). `classicOnly` : petite
   * zone peu agrandie, l'agrandissement classique suffit.
   */
  async process(r: Region, W: number, H: number, key: string, classicOnly = false): Promise<ImageBitmap> {
    const d = this.device;
    const input = d.createTexture({ size: [r.w, r.h], format: "rgba8unorm", usage: TEXU.TEXTURE_BINDING | TEXU.COPY_DST | TEXU.RENDER_ATTACHMENT });
    d.queue.copyExternalImageToTexture({ source: r.image }, { texture: input }, [r.w, r.h]);

    // Mémoire de la zone : même taille → on garde (décalage suivi), sinon on repart de zéro.
    let z = this.zones.get(key);
    if (z && (z.w !== r.w || z.h !== r.h)) {
      z.prev.destroy();
      z.cur.destroy();
      z = undefined;
    }
    const hasPrev = Boolean(z) && this.plan.temporal;
    if (!z) {
      z = {
        w: r.w,
        h: r.h,
        ox: r.originX,
        oy: r.originY,
        prev: d.createTexture({ size: [r.w, r.h], format: "rgba16float", usage: TEX_USAGE }),
        cur: d.createTexture({ size: [r.w, r.h], format: "rgba16float", usage: TEX_USAGE }),
        lastLuma: 0,
      };
      this.zones.set(key, z);
    }
    const enc = d.createCommandEncoder();
    this.run(enc, "ingest", ingestWGSL, [
      { binding: 0, resource: input.createView() },
      { binding: 1, resource: z.prev.createView() },
      { binding: 2, resource: z.cur.createView() },
      { binding: 3, resource: { buffer: this.uniform(this.u32f32([
        ["u", r.w], ["u", r.h], ["i", r.originX - z.ox], ["i", r.originY - z.oy], ["u", hasPrev ? 1 : 0],
        ["f", this.plan.sigma / 255], ["f", 0.2], ["f", 1.0], ["f", 2.5], ["u", z.w], ["u", z.h], ["u", 0],
      ])) } },
    ], Math.ceil(r.w / WG), Math.ceil(r.h / WG));
    d.queue.submit([enc.finish()]);
    const lr = z.cur;
    // Échange : l'image filtrée devient la mémoire de l'image suivante.
    [z.prev, z.cur] = [z.cur, z.prev];
    z.ox = r.originX;
    z.oy = r.originY;

    let final: WGTexture;
    const enc2 = d.createCommandEncoder();
    const base = this.classicUp(enc2, lr, r, W, H);
    if (this.plan.method === "ai" && this.weights && !classicOnly) {
      d.queue.submit([enc2.finish()]);
      const hr = this.network(lr);
      const enc3 = d.createCommandEncoder();
      const sr = this.resample(enc3, hr, W, H, r.sx * 4, r.sw * 4, r.sy * 4, r.sh * 4);
      // Fidélité : on garde une part de l'agrandissement classique (β), puis rétroprojection :
      // l'image finale, réduite à la taille de la source, doit redonner la source.
      let o = this.mix(enc3, base, sr, this.plan.beta, 0);
      if (this.plan.backproject) {
        const down = this.resample(enc3, o, Math.round(r.sw), Math.round(r.sh), 0, W, 0, H);
        const lrCrop = this.resample(enc3, lr, Math.round(r.sw), Math.round(r.sh), r.sx, r.sw, r.sy, r.sh);
        const diff = this.mix(enc3, lrCrop, down, 0, 2);
        const upd = this.resample(enc3, diff, W, H, 0, Math.round(r.sw), 0, Math.round(r.sh));
        const o2 = this.mix(enc3, o, upd, 0, 1);
        this.later.push(o, down, lrCrop, diff, upd);
        o = o2;
      }
      final = this.plan.sharpen > 0 ? this.cas(enc3, o, this.plan.sharpen) : o;
      if (final !== o) this.later.push(o);
      this.later.push(sr, base);
      if (this.output === "canvas") this.render(enc3, final);
      d.queue.submit([enc3.finish()]);
      hr.destroy();
    } else {
      final = this.plan.sharpen > 0 ? this.cas(enc2, base, this.plan.sharpen) : base;
      if (final !== base) this.later.push(base);
      if (this.output === "canvas") this.render(enc2, final);
      d.queue.submit([enc2.finish()]);
    }
    let bitmap: ImageBitmap;
    const done = this.flushUniforms();
    if (this.output === "canvas") {
      // L'image se récupère dans la même tâche que l'envoi (la texture du canevas expire ensuite).
      bitmap = this.canvas!.transferToImageBitmap();
      await d.queue.onSubmittedWorkDone();
    } else {
      bitmap = await this.readback(final);
    }
    done();
    input.destroy();
    const used = this.later;
    this.later = [];
    this.release(...used, final);
    if (this.lost) {
      bitmap.close();
      throw new Error("GPU perdu");
    }
    return bitmap;
  }

  /**
   * Sortie : copie directe du canevas WebGPU si le navigateur la permet (vérifié une fois sur une
   * image de couleur connue), sinon lecture par le processeur (un peu plus lente, toujours exacte).
   */
  private output: "canvas" | "readback" = "readback";
  private checked = false;
  async checkOutput(): Promise<"canvas" | "readback"> {
    if (this.checked) return this.output;
    this.checked = true;
    try {
      const enc = this.device.createCommandEncoder();
      const probe = this.device.createTexture({ size: [4, 4], format: "rgba16float", usage: TEX_USAGE });
      this.device.queue.writeTexture({ texture: probe }, new Uint16Array(16 * 4).fill(0x3800 /* 0,5 */).buffer, { bytesPerRow: 4 * 8 }, [4, 4]);
      this.render(enc, probe);
      this.device.queue.submit([enc.finish()]);
      const bmp = this.canvas!.transferToImageBitmap();
      await this.device.queue.onSubmittedWorkDone();
      const c = new OffscreenCanvas(4, 4);
      const x = c.getContext("2d", { willReadFrequently: true })!;
      x.drawImage(bmp, 0, 0);
      const px = x.getImageData(1, 1, 1, 1).data;
      bmp.close();
      probe.destroy();
      this.flushUniforms()();
      this.output = Math.abs(px[0] - 128) <= 3 && Math.abs(px[1] - 128) <= 3 && px[3] === 255 ? "canvas" : "readback";
    } catch {
      this.output = "readback";
    }
    return this.output;
  }

  private async readback(t: WGTexture): Promise<ImageBitmap> {
    const W = t.width;
    const H = t.height;
    const size = W * H * 4;
    const buf = this.device.createBuffer({ size, usage: BUF.STORAGE | BUF.COPY_SRC });
    const read = this.device.createBuffer({ size, usage: BUF.COPY_DST | BUF.MAP_READ });
    const enc = this.device.createCommandEncoder();
    this.run(enc, "pack", packWGSL, [
      { binding: 0, resource: t.createView() },
      { binding: 1, resource: { buffer: buf } },
      { binding: 2, resource: { buffer: this.uniform(new Uint32Array([W, H, 0, 0]).buffer) } },
    ], Math.ceil(W / WG), Math.ceil(H / WG));
    enc.copyBufferToBuffer(buf, 0, read, 0, size);
    this.device.queue.submit([enc.finish()]);
    await read.mapAsync(MAP_READ);
    const data = new Uint8ClampedArray(size);
    data.set(new Uint8Array(read.getMappedRange()));
    read.unmap();
    read.destroy();
    buf.destroy();
    this.flushUniforms()();
    return createImageBitmap(new ImageData(data, W, H));
  }

  private render(enc: WGEncoder, src: WGTexture) {
    const W = src.width;
    const H = src.height;
    if (!this.canvas) {
      this.canvas = new OffscreenCanvas(W, H);
      this.ctx = this.canvas.getContext("webgpu" as "2d") as unknown as WGCanvasContext;
    }
    if (this.canvas.width !== W || this.canvas.height !== H || !this.configured) {
      this.canvas.width = W;
      this.canvas.height = H;
      this.ctx!.configure({ device: this.device, format: "rgba8unorm", alphaMode: "opaque" });
      this.configured = true;
    }
    this.present ??= this.device.createRenderPipeline({
      layout: "auto",
      vertex: { module: this.device.createShaderModule({ code: presentWGSL }), entryPoint: "vs" },
      fragment: { module: this.device.createShaderModule({ code: presentWGSL }), entryPoint: "fs", targets: [{ format: "rgba8unorm" }] },
      primitive: { topology: "triangle-list" },
    });
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx!.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
    });
    pass.setPipeline(this.present);
    pass.setBindGroup(0, this.device.createBindGroup({ layout: this.present.getBindGroupLayout(0), entries: [{ binding: 0, resource: src.createView() }] }));
    pass.draw(3);
    pass.end();
  }
  private configured = false;

  /** Oublie la mémoire des zones (changement de plan, nouvelle image de comparaison…). */
  resetZones() {
    for (const z of this.zones.values()) {
      z.prev.destroy();
      z.cur.destroy();
    }
    this.zones.clear();
  }

  /** Débit mesuré du réseau (pixels source par seconde), sur une petite image. */
  async benchmark(size = 96, rounds = 2): Promise<number> {
    if (!this.weights) return Infinity;
    const lr = this.device.createTexture({ size: [size, size], format: "rgba16float", usage: TEX_USAGE });
    // Une passe à vide (compilation des shaders), puis la mesure.
    this.network(lr).destroy();
    await this.device.queue.onSubmittedWorkDone();
    const t0 = performance.now();
    for (let i = 0; i < rounds; i++) this.network(lr).destroy();
    await this.device.queue.onSubmittedWorkDone();
    const dt = (performance.now() - t0) / 1000;
    lr.destroy();
    this.flushUniforms()();
    return (size * size * rounds) / Math.max(dt, 1e-6);
  }

  /** Accès de test : réseau seul sur une image (Float32 RGBA 0..1), sortie ×4 lue sur le processeur. */
  async debugNetwork(rgba: Float32Array, w: number, h: number): Promise<Float32Array> {
    const lr = this.device.createTexture({ size: [w, h], format: "rgba32float", usage: TEXU.TEXTURE_BINDING | TEXU.COPY_DST });
    this.device.queue.writeTexture({ texture: lr }, rgba.buffer as ArrayBuffer, { bytesPerRow: w * 16 }, [w, h]);
    const hr = this.network(lr);
    const out = await this.readTexture(hr);
    hr.destroy();
    lr.destroy();
    return out;
  }

  /** Lecture d'une texture rgba16float (tests). */
  async readTexture(t: WGTexture): Promise<Float32Array> {
    const bpr = Math.ceil((t.width * 8) / 256) * 256;
    const buf = this.device.createBuffer({ size: bpr * t.height, usage: BUF.COPY_DST | BUF.MAP_READ });
    const enc = this.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: t }, { buffer: buf, bytesPerRow: bpr }, [t.width, t.height]);
    this.device.queue.submit([enc.finish()]);
    await buf.mapAsync(MAP_READ);
    const u16 = new Uint16Array(buf.getMappedRange());
    const out = new Float32Array(t.width * t.height * 4);
    for (let y = 0; y < t.height; y++) for (let x = 0; x < t.width * 4; x++) out[y * t.width * 4 + x] = f16(u16[(y * bpr) / 2 + x]);
    buf.unmap();
    buf.destroy();
    return out;
  }

  dispose() {
    this.resetZones();
    for (const t of this.pool) t.destroy();
    this.pool = [];
    this.buffers?.a.destroy();
    this.buffers?.b.destroy();
    this.weights?.destroy();
    this.flushUniforms()();
  }
}
