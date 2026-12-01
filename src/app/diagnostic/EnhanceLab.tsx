"use client";

/**
 * Banc d'essai de l'amélioration de la qualité (WebGPU) : carte graphique vue par le navigateur,
 * sortie utilisée (copie directe ou lecture), vitesse du réseau IA et temps par image des deux
 * traitements, sur une image fabriquée. Lancé seulement sur demande (bouton).
 */
import { useState } from "react";
import { button } from "@/components/ui/button";
import type { EnhancePlan } from "@/lib/enhance/analyze";

type Line = { test: string; result: string };

function testImage(w: number, h: number): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#c08060");
  g.addColorStop(1, "#203040");
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) {
    x.fillStyle = `hsl(${(i * 37) % 360} 60% 50%)`;
    x.fillRect((i * 97) % w, (i * 53) % h, 6, 3);
  }
  return c;
}

async function run(onLine: (l: Line) => void) {
  const { gpuDevice, createEnhancer } = await import("@/lib/enhance/session");
  type Engine = NonNullable<Awaited<ReturnType<typeof createEnhancer>>>;
  const d = await gpuDevice();
  onLine({ test: "WebGPU", result: d ? d.adapterInfo || "oui" : "non disponible" });
  if (!d) return;
  const base: EnhancePlan = { method: "ai", scale: 2.67, sigma: 2, temporal: true, sharpen: 0, beta: 0.75, backproject: false, denoise: 0.6, reasons: [], degraded: false };
  const ai = await createEnhancer(base);
  if (!ai) return;
  onLine({ test: "Sortie", result: await ai.checkOutput() });
  // Demi-précision : même résultat que le calcul en f32 (écart mesuré sur une image fabriquée).
  if (d.half) {
    const { Enhancer } = await import("@/lib/enhance/gpu");
    const { loadWeights } = await import("@/lib/enhance/weights");
    const weights = await loadWeights(0.6);
    const full = new Enhancer(d.device, base, weights, { half: false });
    const w = 96;
    const h = 80;
    const rgba = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        rgba.set([0.5 + 0.4 * Math.sin(x / 5) * Math.cos(y / 7), 0.4 + 0.3 * Math.sin((x + y) / 4), ((x >> 3) + (y >> 3)) % 2 ? 0.8 : 0.2, 1], i);
      }
    const a = await full.debugNetwork(rgba, w, h);
    const b = await ai.debugNetwork(rgba, w, h);
    let se = 0;
    let n = 0;
    for (let i = 0; i < a.length; i++) if (i % 4 !== 3) (se += (a[i] - b[i]) ** 2), n++;
    onLine({ test: "Écart f16 / f32", result: `PSNR ${(10 * Math.log10(n / se)).toFixed(1)} dB` });
    onLine({ test: "Réseau IA en f32", result: `${Math.round(await full.benchmark(256, 1)).toLocaleString("fr-FR")} pixels source / s` });
    full.dispose();
  }
  const pps = await ai.benchmark(256, 3);
  onLine({ test: "Réseau IA", result: `${Math.round(pps).toLocaleString("fr-FR")} pixels source / s` });
  const cases: [string, EnhancePlan, number, number][] = [
    ["Netteté HD, 720p → 1080 × 1920", { ...base, method: "classic", sharpen: 0.5 }, 405, 720],
    ["IA, 480p → 1080 × 1920", base, 270, 480],
    ["IA, 720p → 1080 × 1920", base, 405, 720],
  ];
  for (const [name, plan, w, h] of cases) {
    const e: Engine | null = plan.method === "ai" ? ai : await createEnhancer(plan);
    if (!e) continue;
    const img = testImage(w + 16, h + 16);
    const times: number[] = [];
    for (let i = 0; i < 4; i++) {
      const t0 = performance.now();
      const bmp = await e.process({ image: img, w: w + 16, h: h + 16, sx: 8, sy: 8, sw: w, sh: h, originX: 0, originY: 0 }, 1080, 1920, "bench");
      times.push(performance.now() - t0);
      bmp.close();
    }
    const med = [...times.slice(1)].sort((a, b) => a - b)[1];
    const minute = (med / 1000) * 30 * 60;
    onLine({ test: name, result: `${Math.round(med)} ms / image → ${minute < 120 ? `${Math.round(minute)} s` : `${(minute / 60).toFixed(1)} min`} pour 1 min de clip à 30 i/s` });
    if (e !== ai) e.dispose();
  }
  ai.dispose();
}

export default function EnhanceLab() {
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const start = () => {
    setState("busy");
    const acc: Line[] = [];
    run((l) => {
      acc.push(l);
      setLines([...acc]);
    })
      .catch((e) => {
        acc.push({ test: "Erreur", result: String((e as Error)?.message ?? e) });
        setLines([...acc]);
      })
      .finally(() => setState("done"));
  };
  return (
    <section className="mt-10" data-testid="enhance-lab">
      <h2 className="font-display text-heading-sm font-semibold tracking-tight">Amélioration de la qualité : banc d&apos;essai</h2>
      <p className="mt-1 text-body text-muted">Vitesse de la carte graphique de cet appareil (WebGPU). Rien n&apos;est envoyé.</p>
      <button type="button" onClick={start} disabled={state === "busy"} className={button("secondary", "md", "mt-4")}>
        {state === "busy" ? "Mesure en cours…" : "Lancer la mesure"}
      </button>
      <table className="mt-4 w-full text-left text-ui">
        <tbody>
          {lines.map((l) => (
            <tr key={l.test} className="border-b border-line align-top">
              <td className="py-1.5 pr-4 text-muted">{l.test}</td>
              <td className="py-1.5 font-medium">{l.result}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
