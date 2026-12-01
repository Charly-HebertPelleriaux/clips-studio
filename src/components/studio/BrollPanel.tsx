"use client";

/**
 * B-Roll du clip ouvert (offres Pro et Ultra) : l'état de la recherche (en cours, échec avec son
 * message et « Réessayer », rien à illustrer), puis chaque passage illustré, dans l'ordre :
 * - vignette (un clic place la lecture sur le passage et le sélectionne), mots-clés, instant ;
 * - ‹ › (déplacer) et − durée + , par pas de 0,5 s ;
 * - Changer : les autres vidéos trouvées pour ce passage (et l'auteur de l'actuelle) ;
 * - × : retirer le passage.
 * Le B-Roll sélectionné dans la timeline est mis en avant dans cette liste (pas de seconde carte).
 * Les vidéos viennent de Pixabay : provenance affichée sous la liste (exigé par Pixabay).
 * Règles des modifications : lib/broll/plan.ts (testées).
 */
import { memo, useEffect, useRef, useState } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconAlert, IconClose, IconSpinner } from "@/components/ui/icons";
import { t } from "@/i18n";
import { adjustBrollSlot, BROLL_STEP, removeBrollSlot, swapBrollMedia } from "@/lib/broll/plan";
import type { BrollMedia, BrollSlot, Clip, ClipBroll } from "@/lib/edit-plan";
import { brollAllowed } from "@/lib/offer";
import { formatTime } from "@/lib/time";
import { useAuth } from "@/state/auth";

const seconds = (n: number) => t.broll.seconds(n.toFixed(1).replace(/\.0$/, "").replace(".", t.units.decimal));

function BrollPanel({
  clip,
  onChange,
  onSeek,
  selected = null,
  onSelect,
}: {
  clip: Clip;
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
  /** B-Roll sélectionné dans la timeline : sa carte est mise en avant. */
  selected?: string | null;
  onSelect?: (id: string | null) => void;
}) {
  const { offer } = useAuth();
  const allowed = brollAllowed(offer);
  const [open, setOpen] = useState<string | null>(null);
  const broll = clip.broll;
  // Clip sans B-Roll et offre qui ne les comprend pas : rien à montrer.
  if (!broll && !allowed) return null;

  const set = (next: ClipBroll) => onChange({ broll: next });
  const request = () => onChange({ broll: { status: "pending", slots: [] } });
  const slots = broll?.status === "ready" ? [...broll.slots].sort((a, b) => a.start - b.start) : [];
  const shown = slots.filter((s) => s.choice).length;

  // Action d'en-tête : ajouter (pas encore demandé), réessayer (échec), relancer (rien trouvé).
  const action =
    !broll && allowed
      ? { label: t.broll.add, run: request }
      : broll?.status === "failed" && allowed
        ? { label: t.broll.retry, run: request }
        : broll?.status === "ready" && slots.length === 0 && allowed
          ? { label: t.broll.rerun, run: request }
          : null;

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        {/* Le titre est porté par l'onglet « B-Roll » du ClipEditor : ici, seulement le décompte. */}
        <p className="text-caption tabular-nums text-subtle">{shown > 0 && t.broll.count(shown)}</p>
        {action && (
          <button type="button" onClick={action.run} className={button("ghost", "sm", "-mr-2")}>
            {action.label}
          </button>
        )}
      </div>

      <div aria-live="polite">
        {broll?.status === "pending" && (
          <p className="mt-1 flex items-center gap-2 text-caption text-muted">
            <IconSpinner className="h-3.5 w-3.5" />
            {t.broll.searching}
          </p>
        )}
        {broll?.status === "failed" && (
          <p role="alert" className="mt-1 flex items-start gap-1.5 text-caption leading-snug text-danger">
            <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
            {allowed ? broll.message || t.broll.failed(0) : t.broll.locked}
          </p>
        )}
        {broll?.status === "ready" && slots.length === 0 && <p className="mt-0.5 text-caption leading-snug text-subtle">{t.broll.none}</p>}
      </div>

      {slots.length > 0 && (
        <ul className="mt-2.5 space-y-2">
          {slots.map((slot) => (
            <SlotItem
              key={slot.id}
              slot={slot}
              clip={clip}
              selected={selected === slot.id}
              open={open === slot.id}
              onToggle={() => setOpen((o) => (o === slot.id ? null : slot.id))}
              onSeek={() => {
                onSeek(slot.start);
                onSelect?.(slot.id);
              }}
              onRemove={() => {
                if (open === slot.id) setOpen(null);
                if (selected === slot.id) onSelect?.(null);
                set(removeBrollSlot(broll!, slot.id));
              }}
              onAdjust={(change) => set(adjustBrollSlot(broll!, clip, slot.id, change))}
              onPick={(media) => set(swapBrollMedia(broll!, slot.id, media.id))}
            />
          ))}
        </ul>
      )}

      {slots.length > 0 && (
        <p className="mt-2 text-micro text-subtle">
          <a href="https://pixabay.com/" target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-fg hover:underline">
            {t.broll.source}
          </a>
        </p>
      )}
    </div>
  );
}

function SlotItem({
  slot,
  clip,
  selected,
  open,
  onToggle,
  onSeek,
  onRemove,
  onAdjust,
  onPick,
}: {
  slot: BrollSlot;
  clip: Clip;
  selected: boolean;
  open: boolean;
  onToggle: () => void;
  onSeek: () => void;
  onRemove: () => void;
  onAdjust: (change: { start?: number; end?: number }) => void;
  onPick: (media: BrollMedia) => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  // Sélectionné dans la timeline : la carte vient à l'écran.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);
  const media = slot.choice;
  const altId = `broll-alt-${slot.id}`;
  const step =
    "grid h-7 w-7 place-items-center rounded-full text-ui font-semibold text-muted transition-colors hover:bg-surface hover:text-fg disabled:pointer-events-none disabled:opacity-30";
  const pill = "flex items-center rounded-full bg-raised/80 p-0.5";

  return (
    <li
      ref={ref}
      className={`rounded-card border p-2 transition-colors ${selected ? "border-accent/70 bg-accent/[0.06]" : "border-line bg-raised/20 hover:border-line-strong"}`}
    >
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onSeek}
          aria-label={t.broll.seek(slot.query)}
          title={t.broll.seek(slot.query)}
          className={`relative h-[68px] w-12 shrink-0 overflow-hidden rounded-field bg-canvas transition ${selected ? "ring-2 ring-accent" : "ring-1 ring-line hover:ring-fg/40"}`}
        >
          {media ? (
            <img src={media.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          ) : (
            <IconAlert className="mx-auto h-4 w-4 text-subtle" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-ui font-semibold text-fg" title={slot.query}>
              {slot.query}
            </p>
            <span className="text-caption tabular-nums text-subtle">{formatTime(slot.start - clip.start, false)}</span>
            <button type="button" onClick={onRemove} aria-label={t.broll.remove(slot.query)} title={t.broll.remove(slot.query)} className={iconButton("sm", "-my-1 -mr-1")}>
              <IconClose className="h-3.5 w-3.5" />
            </button>
          </div>
          {!media && <p className="text-caption leading-snug text-muted">{t.broll.noMatch}</p>}
          <div className="mt-2 flex items-center gap-1.5">
            <div className={pill}>
              <button type="button" onClick={() => onAdjust({ start: slot.start - BROLL_STEP })} disabled={slot.start <= clip.start} aria-label={t.broll.earlier} title={t.broll.earlier} className={step}>
                ‹
              </button>
              <button type="button" onClick={() => onAdjust({ start: slot.start + BROLL_STEP })} disabled={slot.end >= clip.end} aria-label={t.broll.later} title={t.broll.later} className={step}>
                ›
              </button>
            </div>
            <div className={pill}>
              <button type="button" onClick={() => onAdjust({ end: slot.end - BROLL_STEP })} aria-label={t.broll.shorter} title={t.broll.shorter} className={step}>
                −
              </button>
              <span className="min-w-[2.5rem] text-center text-caption font-semibold tabular-nums text-fg">{seconds(slot.end - slot.start)}</span>
              <button type="button" onClick={() => onAdjust({ end: slot.end + BROLL_STEP })} aria-label={t.broll.longer} title={t.broll.longer} className={step}>
                +
              </button>
            </div>
            {(slot.alternatives.length > 0 || media) && (
              <button
                type="button"
                onClick={onToggle}
                aria-expanded={open}
                aria-controls={altId}
                className="ml-auto h-7 rounded-full px-2.5 text-caption font-semibold text-muted transition-colors hover:bg-raised hover:text-fg"
              >
                {open ? t.broll.close : t.broll.change}
              </button>
            )}
          </div>
        </div>
      </div>

      {open && (
        <div id={altId} className="mt-2.5 animate-fade-in">
          {slot.alternatives.length === 0 ? (
            <p className="text-caption text-muted">{t.broll.noAlternatives}</p>
          ) : (
            <div role="group" aria-label={t.broll.alternatives(slot.query)} className="grid grid-cols-5 gap-1.5">
              {slot.alternatives.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onPick(m)}
                  aria-label={t.broll.pick(m.author)}
                  title={t.broll.pick(m.author)}
                  className="relative aspect-[9/14] overflow-hidden rounded-control bg-canvas ring-1 ring-line transition hover:ring-2 hover:ring-accent"
                >
                  <img src={m.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  {m.hd.height > m.hd.width && (
                    <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[10px] font-semibold text-white">9:16</span>
                  )}
                </button>
              ))}
            </div>
          )}
          {media && (
            <p className="mt-1.5 truncate text-micro text-subtle">
              <a href={media.page} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-fg hover:underline">
                {t.broll.by(media.author)}
              </a>
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/** Mémorisé : ne dépend pas de la position de lecture (le studio se redessine à chaque image). */
export default memo(BrollPanel);
