"use client";

/**
 * Onglet « Brand Kit » de la fenêtre Préférences (étape 5a, 24/11).
 *
 * - Identité utilisée : préférence de montage `brandKit`, générale ou propre à une vidéo (portée en
 *   cours, scope.tsx). Son logo est posé sur les clips (aperçus et export, lib/brand/logo.ts).
 * - Mes identités (préférences générales seulement) : créer, renommer, logo, place / taille / opacité
 *   du logo, police, couleurs, filigrane, cartons d'introduction et de conclusion, supprimer ; aperçu immédiat sur un clip 9:16, dessiné par
 *   la même fonction que l'export (drawOverlays).
 * Les identités sont gardées par state/brand.ts (navigateur et compte).
 */
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { button } from "@/components/ui/button";
import { IconPlus, IconTrash } from "@/components/ui/icons";
import { onRadioGroupKeyDown, radioTabIndex } from "@/components/ui/radio-group";
import Segmented from "@/components/ui/Segmented";
import { Group, Note, Row } from "@/components/ui/SettingRow";
import { t } from "@/i18n";
import Switch from "@/components/ui/Switch";
import { drawCard } from "@/lib/brand/card";
import {
  BRAND_CARD_SECONDS,
  BRAND_CARD_TEXT_MAX,
  BRAND_CORNERS,
  BRAND_FONTS,
  BRAND_KITS_MAX,
  BRAND_OPACITY_MIN,
  BRAND_SIZES,
  BRAND_WATERMARK_MAX,
  brandCardsOf,
  CARD_ANIMATION,
  type BrandCardSeconds,
  type BrandKit,
  type BrandSize,
} from "@/lib/brand/kit";
import { LOGO_ACCEPT, prepareLogo, type LogoError } from "@/lib/brand/logo";
import type { Clip } from "@/lib/edit-plan";
import { drawOverlays } from "@/lib/video/overlays";
import { createBrandKit, removeBrandKit, updateBrandKit, useBrandKits } from "@/state/brand";
import { useKitMark, useKitOverlay, useOverlayFace } from "@/state/useBrandMark";
import { Scoped } from "./EditingSettings";
import { useEditingScope } from "./scope";

/** Damier sous les logos (on voit la transparence). */
const CHECKER = "bg-[length:12px_12px] bg-[linear-gradient(45deg,rgb(128_128_128/0.18)_25%,transparent_25%,transparent_75%,rgb(128_128_128/0.18)_75%),linear-gradient(45deg,rgb(128_128_128/0.18)_25%,transparent_25%,transparent_75%,rgb(128_128_128/0.18)_75%)] bg-[position:0_0,6px_6px]";

export default function BrandSettings() {
  const s = useEditingScope();
  const kits = useBrandKits();
  const b = t.prefs.brand;
  const chosen = s.get("brandKit");
  const selected = kits.some((k) => k.id === chosen) ? chosen : "";
  const [editId, setEditId] = useState<string | null>(null);
  const editing = s.video ? null : (kits.find((k) => k.id === (editId ?? selected)) ?? kits[0] ?? null);

  const create = () => {
    const kit = createBrandKit(b.defaultName(kits.length + 1));
    if (!kit) return;
    setEditId(kit.id);
    // Première identité : utilisée d'office pour les vidéos.
    if (!kits.length) s.set("brandKit", kit.id);
  };

  const remove = (kit: BrandKit) => {
    if (selected === kit.id) s.set("brandKit", "");
    removeBrandKit(kit.id);
    setEditId(null);
  };

  const options: { id: string; kit: BrandKit | null }[] = [{ id: "", kit: null }, ...kits.map((kit) => ({ id: kit.id, kit }))];

  return (
    <>
      <p className="mt-5 max-w-xl text-[13px] leading-relaxed text-muted">{b.intro}</p>

      <Group id="prefs-brand-use">
        <Row label={b.use} stack hint={<>{b.useHint}<Scoped keys={["brandKit"]} /></>}>
          <div role="radiogroup" aria-label={b.use} onKeyDown={onRadioGroupKeyDown} className="flex flex-wrap gap-2">
            {options.map(({ id, kit }, i) => {
              const on = selected === id;
              return (
                <button
                  key={id || "none"}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={radioTabIndex(on, i, true)}
                  onClick={() => s.set("brandKit", id)}
                  className={`flex w-[7.5rem] flex-col items-stretch gap-1.5 rounded-xl border p-1.5 text-left transition-colors ${
                    on ? "border-accent bg-accent/[0.08]" : "border-line-strong hover:border-fg/30"
                  }`}
                >
                  <span className={`grid h-14 place-items-center overflow-hidden rounded-lg bg-raised ${kit?.logo ? CHECKER : ""}`}>
                    {kit?.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={kit.logo} alt="" className="max-h-11 max-w-[85%] object-contain" />
                    ) : (
                      <span className="text-[11.5px] text-subtle">{kit ? b.noLogo : "—"}</span>
                    )}
                  </span>
                  <span className={`truncate px-1 text-[12.5px] font-medium ${on ? "text-fg" : "text-muted"}`}>{kit ? kit.name || b.defaultName(i) : b.none}</span>
                </button>
              );
            })}
          </div>
        </Row>
      </Group>

      {s.video ? (
        <p className="mt-4 text-[12.5px] leading-relaxed text-subtle">{b.videoNote}</p>
      ) : (
        <Group id="prefs-brand-mine" title={b.mine}>
          <div className="flex flex-wrap items-center gap-2 py-4">
            {kits.map((kit, i) => (
              <button
                key={kit.id}
                type="button"
                aria-pressed={editing?.id === kit.id}
                onClick={() => setEditId(kit.id)}
                className={`inline-flex h-8 max-w-[12rem] items-center rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
                  editing?.id === kit.id ? "border-fg/40 bg-raised text-fg" : "border-line-strong text-muted hover:border-fg/30 hover:text-fg"
                }`}
              >
                <span className="truncate">{kit.name || b.defaultName(i + 1)}</span>
              </button>
            ))}
            <button type="button" onClick={create} disabled={kits.length >= BRAND_KITS_MAX} className={button("secondary", "sm", "gap-1.5")}>
              <IconPlus className="h-3.5 w-3.5" />
              {b.create}
            </button>
            {kits.length >= BRAND_KITS_MAX && <span className="text-[12px] text-subtle">{b.limit(BRAND_KITS_MAX)}</span>}
          </div>
          {editing && <KitEditor key={editing.id} kit={editing} onRemove={() => remove(editing)} />}
        </Group>
      )}
      <p className="mt-6 text-[12px] leading-relaxed text-subtle">{b.savedNote}</p>
    </>
  );
}

/** Réglages d'une identité, avec l'aperçu sur un clip 9:16 à côté. */
function KitEditor({ kit, onRemove }: { kit: BrandKit; onRemove: () => void }) {
  const b = t.prefs.brand;
  const ids = useId();
  const file = useRef<HTMLInputElement>(null);
  const [logoError, setLogoError] = useState<LogoError | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const set = (change: Parameters<typeof updateBrandKit>[1]) => updateBrandKit(kit.id, change);

  // Double clic pour supprimer : la confirmation s'efface au bout de quelques secondes.
  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(false), 4000);
    return () => clearTimeout(timer);
  }, [confirm]);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusy(true);
    setLogoError(null);
    const r = await prepareLogo(f);
    setBusy(false);
    if ("error" in r) setLogoError(r.error);
    else set({ logo: r.logo });
  };

  return (
    <div className="flex flex-col gap-6 border-t-0 pb-2 @xl:flex-row-reverse @xl:items-start">
      <figure className="shrink-0 @xl:sticky @xl:top-2">
        <BrandPreview kit={kit} />
        <figcaption className="mt-2 text-center text-[11.5px] text-subtle">{b.preview}</figcaption>
        {(kit.cards.intro.enabled || kit.cards.outro.enabled) && (
          <div className="mt-3 flex justify-center gap-1.5">
            {kit.cards.intro.enabled && <CardPreview kit={kit} which="intro" />}
            {kit.cards.outro.enabled && <CardPreview kit={kit} which="outro" />}
          </div>
        )}
      </figure>

      <div className="min-w-0 flex-1 divide-y divide-line">
        <Row label={b.name} wide>
          <input
            type="text"
            value={kit.name}
            maxLength={40}
            aria-label={b.name}
            onChange={(e) => set({ name: e.target.value })}
            className="h-9 w-full rounded-lg border border-line-strong bg-transparent px-3 text-sm text-fg outline-none transition-colors focus:border-accent @2xl:w-56"
          />
        </Row>

        <Row
          label={b.logo}
          stack
          hint={
            <>
              {b.logoHint}
              {logoError && <Note tone="danger">{b.logoErrors[logoError]}</Note>}
            </>
          }
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className={`grid h-16 w-24 place-items-center overflow-hidden rounded-lg border border-line bg-raised ${kit.logo ? CHECKER : ""}`}>
              {kit.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={kit.logo} alt={b.logo} className="max-h-12 max-w-[85%] object-contain" />
              ) : (
                <span className="text-[11.5px] text-subtle">{b.noLogo}</span>
              )}
            </span>
            <input ref={file} type="file" accept={LOGO_ACCEPT} onChange={onFile} className="sr-only" tabIndex={-1} aria-hidden="true" />
            <button type="button" disabled={busy} onClick={() => file.current?.click()} className={button("secondary", "sm")}>
              {kit.logo ? b.replaceLogo : b.chooseLogo}
            </button>
            {kit.logo && (
              <button type="button" onClick={() => set({ logo: null })} className={button("ghost", "sm")}>
                {b.removeLogo}
              </button>
            )}
          </div>
        </Row>

        <Row label={b.place} wide>
          <CornerPicker value={kit.logoCorner} onChange={(logoCorner) => set({ logoCorner })} />
        </Row>

        <Row label={b.size} wide>
          <div className="w-full max-w-xs @2xl:w-64">
            <Segmented<BrandSize> label={b.size} options={BRAND_SIZES.map((v) => ({ value: v, label: b.sizes[v] }))} value={kit.logoSize} onChange={(logoSize) => set({ logoSize })} />
          </div>
        </Row>

        <Row label={b.opacity} wide>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={BRAND_OPACITY_MIN * 100}
              max={100}
              step={5}
              value={Math.round(kit.logoOpacity * 100)}
              aria-label={b.opacity}
              onChange={(e) => set({ logoOpacity: Number(e.target.value) / 100 })}
              className="w-40 accent-[var(--color-accent)]"
            />
            <span className="w-10 text-right text-[13px] tabular-nums text-muted">{Math.round(kit.logoOpacity * 100)} %</span>
          </div>
        </Row>

        <Row label={b.font} stack hint={b.fontHint}>
          <div role="radiogroup" aria-label={b.font} onKeyDown={onRadioGroupKeyDown} className="grid grid-cols-2 gap-1.5 @md:grid-cols-4">
            {BRAND_FONTS.map((font, i) => {
              const on = kit.font === font.id;
              return (
                <button
                  key={font.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={radioTabIndex(on, i, true)}
                  onClick={() => set({ font: font.id })}
                  className={`flex h-14 flex-col items-center justify-center gap-0.5 rounded-lg border px-2 transition-colors ${
                    on ? "border-accent bg-accent/[0.08]" : "border-line-strong hover:border-fg/30"
                  }`}
                >
                  <span aria-hidden="true" className="text-[17px] leading-none text-fg" style={{ fontFamily: `var(${font.cssVar})`, fontWeight: font.weight }}>
                    Abc 123
                  </span>
                  <span className={`text-[11px] ${on ? "text-fg" : "text-subtle"}`}>{font.label}</span>
                </button>
              );
            })}
          </div>
        </Row>

        <Row
          label={b.watermark}
          wide
          hint={b.watermarkHint}
          below={
            kit.watermark.enabled ? (
              <input
                type="text"
                value={kit.watermark.text}
                maxLength={BRAND_WATERMARK_MAX}
                aria-label={b.watermarkText}
                placeholder={b.watermarkPlaceholder}
                onChange={(e) => set({ watermark: { ...kit.watermark, text: e.target.value } })}
                className="mt-3 h-9 w-full rounded-lg border border-line-strong bg-transparent px-3 text-sm text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent @2xl:w-56"
              />
            ) : undefined
          }
        >
          <Switch label={b.watermark} checked={kit.watermark.enabled} onChange={(enabled) => set({ watermark: { ...kit.watermark, enabled } })} />
        </Row>

        <Row label={b.colors} wide hint={b.colorsHint}>
          <div className="flex items-center gap-4">
            {(["primary", "secondary"] as const).map((k) => (
              <label key={k} htmlFor={`${ids}-${k}`} className="flex items-center gap-2 text-[13px] text-muted">
                <input
                  id={`${ids}-${k}`}
                  type="color"
                  value={kit.colors[k]}
                  onChange={(e) => set({ colors: { ...kit.colors, [k]: e.target.value.toLowerCase() } })}
                  className="h-8 w-10 cursor-pointer rounded-md border border-line-strong bg-transparent p-0.5"
                />
                {b[k]}
              </label>
            ))}
          </div>
        </Row>

        <Row label={b.cards} stack hint={b.cardsHint}>
          <div className="flex flex-col gap-4">
            <CardSettings kit={kit} which="intro" />
            <CardSettings kit={kit} which="outro" />
            {(kit.cards.intro.enabled || kit.cards.outro.enabled) && (
              <div className="flex flex-col gap-2 @2xl:flex-row @2xl:items-center @2xl:justify-between">
                <span className="text-[13px] font-medium text-fg">{b.cardSeconds}</span>
                <div className="w-full max-w-xs @2xl:w-64">
                  <Segmented<string>
                    label={b.cardSeconds}
                    options={BRAND_CARD_SECONDS.map((v) => ({ value: String(v), label: b.seconds(v) }))}
                    value={String(kit.cards.seconds)}
                    onChange={(v) => set({ cards: { ...kit.cards, seconds: Number(v) as BrandCardSeconds } })}
                  />
                </div>
              </div>
            )}
          </div>
        </Row>

        <div className="py-4">
          <button type="button" onClick={() => (confirm ? onRemove() : setConfirm(true))} className={button("danger", "sm", "gap-1.5")}>
            <IconTrash className="h-3.5 w-3.5" />
            {confirm ? b.removeConfirm : b.remove}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Choix du coin : un petit cadre 9:16 avec un bouton dans chaque coin. */
function CornerPicker({ value, onChange }: { value: BrandKit["logoCorner"]; onChange: (v: BrandKit["logoCorner"]) => void }) {
  const b = t.prefs.brand;
  return (
    <div role="radiogroup" aria-label={b.place} onKeyDown={onRadioGroupKeyDown} className="grid h-[4.5rem] w-[2.75rem] grid-cols-2 grid-rows-2 gap-0.5 rounded-md border border-line-strong p-1">
      {BRAND_CORNERS.map((c, i) => {
        const on = value === c;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={b.corners[c]}
            title={b.corners[c]}
            tabIndex={radioTabIndex(on, i, true)}
            onClick={() => onChange(c)}
            className={`grid rounded-sm transition-colors ${c[0] === "t" ? "items-start" : "items-end"} ${c[1] === "l" ? "justify-items-start" : "justify-items-end"} hover:bg-raised`}
          >
            <span className={`h-2.5 w-3 rounded-[2px] ${on ? "bg-accent" : "bg-line-strong"}`} />
          </button>
        );
      })}
    </div>
  );
}

/** Clip d'essai de l'aperçu : une accroche et une ligne de sous-titres en karaoké (2e mot prononcé). */
function previewClip(hook: string, caption: string): Clip {
  const words = caption.split(" ").map((text, i) => ({ start: i * 2, end: i * 2 + 2, text }));
  return {
    id: "brand-preview",
    start: 0,
    end: 10,
    aspect: "9:16",
    framing: { mode: "manual", x: 0.5, y: 0.5 },
    hook: { text: hook, duration: null },
    subtitles: { style: "karaoke", cues: [{ start: 0, end: 10, text: caption, words }] },
  };
}

/**
 * Aperçu immédiat : un clip 9:16 schématique (une personne), avec le logo, l'accroche, les
 * sous-titres et le filigrane dessinés par la même fonction que l'export, dans la police choisie.
 */
function BrandPreview({ kit }: { kit: BrandKit }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const overlay = useKitOverlay(kit);
  const face = useOverlayFace(kit);
  const b = t.prefs.brand;
  const W = 432;
  const H = 768;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !face) return;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#3a3f4b");
    g.addColorStop(1, "#16181d");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,255,255,0.10)";
    ctx.beginPath();
    ctx.arc(W / 2, H * 0.45, W * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.86, W * 0.34, H * 0.2, 0, Math.PI, 0);
    ctx.fill();
    drawOverlays(ctx, W, H, previewClip(b.previewHook, b.previewCaption), 3, face, overlay);
  }, [overlay, face, b.previewHook, b.previewCaption]);
  return <canvas ref={ref} width={W} height={H} aria-hidden="true" className="h-56 w-[7.875rem] rounded-xl border border-line shadow-sm" />;
}

/** Un carton (introduction ou conclusion) : interrupteur, puis son texte. */
function CardSettings({ kit, which }: { kit: BrandKit; which: "intro" | "outro" }) {
  const b = t.prefs.brand;
  const card = kit.cards[which];
  const label = which === "intro" ? b.introCard : b.outroCard;
  const set = (change: Partial<BrandKit["cards"]["intro"]>) => updateBrandKit(kit.id, { cards: { ...kit.cards, [which]: { ...card, ...change } } });
  return (
    <div className="rounded-xl bg-raised/50 px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] font-medium text-fg">{label}</span>
        <Switch label={label} checked={card.enabled} onChange={(enabled) => set({ enabled })} />
      </div>
      {card.enabled && (
        <>
          {which === "intro" && <p className="mt-1.5 text-[12.5px] leading-relaxed text-warning">{b.introWarning}</p>}
          <input
            type="text"
            value={card.text}
            maxLength={BRAND_CARD_TEXT_MAX}
            aria-label={`${label} · ${b.cardText}`}
            placeholder={which === "intro" ? b.introPlaceholder : b.outroPlaceholder}
            onChange={(e) => set({ text: e.target.value })}
            className="mt-2.5 h-9 w-full rounded-lg border border-line-strong bg-transparent px-3 text-sm text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent"
          />
        </>
      )}
    </div>
  );
}

/** Aperçu d'un carton, tel qu'à l'export une fois l'animation finie. */
function CardPreview({ kit, which }: { kit: BrandKit; which: "intro" | "outro" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mark = useKitMark(kit);
  const face = useOverlayFace(kit);
  const b = t.prefs.brand;
  const card = brandCardsOf(kit)?.[which] ?? null;
  const W = 432;
  const H = 768;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !face || !card) return;
    drawCard(ctx, W, H, card, mark, CARD_ANIMATION, face);
  }, [card?.text, card?.background, card?.color, mark, face]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      role="img"
      aria-label={which === "intro" ? b.introCard : b.outroCard}
      title={which === "intro" ? b.introCard : b.outroCard}
      className="h-[6.75rem] w-[3.8rem] rounded-lg border border-line shadow-sm"
    />
  );
}
