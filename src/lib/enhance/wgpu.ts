/**
 * Types minimaux de WebGPU utilisés par le moteur (TypeScript 5.9 ne les fournit pas encore ; des
 * noms à part évitent tout conflit quand une version plus récente les ajoutera).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type WGDescriptor = Record<string, any>;

export interface WGTexture {
  readonly width: number;
  readonly height: number;
  createView(): unknown;
  destroy(): void;
}
export interface WGBuffer {
  readonly size: number;
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}
export interface WGPipeline {
  getBindGroupLayout(i: number): unknown;
}
export interface WGPass {
  setPipeline(p: WGPipeline): void;
  setBindGroup(i: number, g: unknown): void;
  dispatchWorkgroups(x: number, y?: number, z?: number): void;
  draw(n: number): void;
  end(): void;
}
export interface WGEncoder {
  beginComputePass(): WGPass;
  beginRenderPass(d: WGDescriptor): WGPass;
  copyBufferToBuffer(a: WGBuffer, ao: number, b: WGBuffer, bo: number, size: number): void;
  copyTextureToBuffer(src: WGDescriptor, dst: WGDescriptor, size: number[]): void;
  finish(): unknown;
}
export interface WGQueue {
  submit(cmds: unknown[]): void;
  writeBuffer(b: WGBuffer, offset: number, data: ArrayBuffer, dataOffset?: number, size?: number): void;
  writeTexture(dst: WGDescriptor, data: ArrayBuffer, layout: WGDescriptor, size: number[]): void;
  copyExternalImageToTexture(src: WGDescriptor, dst: WGDescriptor, size: number[]): void;
  onSubmittedWorkDone(): Promise<void>;
}
export interface WGDevice {
  readonly queue: WGQueue;
  readonly lost: Promise<unknown>;
  createBuffer(d: WGDescriptor): WGBuffer;
  createTexture(d: WGDescriptor): WGTexture;
  createShaderModule(d: WGDescriptor): unknown;
  createComputePipeline(d: WGDescriptor): WGPipeline;
  createRenderPipeline(d: WGDescriptor): WGPipeline;
  createBindGroup(d: WGDescriptor): unknown;
  createCommandEncoder(): WGEncoder;
  destroy(): void;
}
export interface WGCanvasContext {
  configure(d: WGDescriptor): void;
  getCurrentTexture(): WGTexture;
}
interface WGAdapter {
  readonly limits: Record<string, number>;
  readonly features: { has(name: string): boolean };
  readonly info?: { vendor?: string; architecture?: string; description?: string };
  requestDevice(d?: WGDescriptor): Promise<WGDevice>;
}
export interface WGNavigatorGpu {
  requestAdapter(o?: WGDescriptor): Promise<WGAdapter | null>;
}
export type WGBindGroupEntry = { binding: number; resource: unknown };

/** navigator.gpu, s'il existe. */
export function navigatorGpu(): WGNavigatorGpu | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as unknown as { gpu?: WGNavigatorGpu }).gpu ?? null;
}

export const BUF = { MAP_READ: 0x1, COPY_SRC: 0x4, COPY_DST: 0x8, UNIFORM: 0x40, STORAGE: 0x80 } as const;
export const TEXU = { COPY_SRC: 0x1, COPY_DST: 0x2, TEXTURE_BINDING: 0x4, STORAGE_BINDING: 0x8, RENDER_ATTACHMENT: 0x10 } as const;
export const MAP_READ = 0x1;
