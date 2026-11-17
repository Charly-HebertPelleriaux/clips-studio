"use client";

/**
 * B-Roll du clip ouvert (offres Pro et Ultra) : l'état de la recherche (en cours, échec avec son
 * message et « Réessayer », rien à illustrer), puis chaque passage illustré, dans l'ordre :
 * - vignette (un clic place la lecture sur le passage), mots-clés, instant et durée, pourquoi ;
 * - Plus tôt / Plus tard (déplacer) et Raccourcir / Rallonger (durée), par pas de 0,5 s ;
 * - Changer : les autres vidéos trouvées pour ce passage, une d'un clic ;
 * - × : retirer le passage.
 * Les vidéos viennent de Pixabay : provenance et auteur affichés (exigé par Pixabay).
 * Règles des modifications : lib/broll/plan.ts (testées).
 */
import { memo, useState } from "react";
import { button, fieldLabel, iconButton } from "@/components/ui/button";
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
}: {
  clip: Clip;
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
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
        <p className={fieldLabel}>
          {t.broll.title}
          {shown > 0 && <span className="ml-2 text-xs font-normal tabular-nums text-subtle">{shown}</span>}
        </p>
        {action && (
          <button type="button" onClick={action.run} className={button("ghost", "sm", "-mr-2")}>
            {action.label}
          </button>
        )}
      </div>

      <div aria-live="polite">
        {!broll && <p className="mt-0.5 text-xs leading-snug text-subtle">{t.broll.addHint}</p>}
        {broll?.status === "pending" && (
          <p className="mt-1 flex items-center gap-2 text-xs text-muted">
            <IconSpinner className="h-3.5 w-3.5" />
            {t.broll.searching}
          </p>
        )}
        {broll?.status === "failed" && (
          <p role="alert" className="mt-1 flex items-start gap-1.5 text-xs leading-snug text-danger">
            <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
            {allowed ? broll.message || t.broll.failed(0) : t.broll.locked}
          </p>
        )}
        {broll?.status === "ready" && slots.length === 0 && <p className="mt-0.5 text-xs leading-snug text-subtle">{t.broll.none}</p>}
      </div>

      {slots.length > 0 && (
        <ul className="mt-2.5 space-y-2">
          {slots.map((slot) => (
            <SlotItem
              key={slot.id}
              slot={slot}
              clip={clip}
              open={open === slot.id}
              onToggle={() => setOpen((o) => (o === slot.id ? null : slot.id))}
              onSeek={() => onSeek(slot.start)}
              onRemove={() => {
                if (open === slot.id) setOpen(null);
                set(removeBrollSlot(broll!, slot.id));
              }}
              onAdjust={(change) => set(adjustBrollSlot(broll!, clip, slot.id, change))}
              onPick={(media) => set(swapBrollMedia(broll!, slot.id, media.id))}
            />
          ))}
        </ul>
      )}

      {slots.length > 0 && (
        <p className="mt-2 text-[11px] text-subtle">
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
  open,
  onToggle,
  onSeek,
  onRemove,
  onAdjust,
  onPick,
}: {
  slot: BrollSlot;
  clip: Clip;
  open: boolean;
  onToggle: () => void;
  onSeek: () => void;
  onRemove: () => void;
  onAdjust: (change: { start?: number; end?: number }) => void;
  onPick: (media: BrollMedia) => void;
}) {
  const media = slot.choice;
  const length = slot.end - slot.start;
  const altId = `broll-alt-${slot.id}`;
  const small = "h-7 rounded-full px-2.5 text-xs font-semibold text-muted transition-colors hover:bg-raised hover:text-fg disabled:opacity-40";

  return (
    <li className="rounded-xl border border-line bg-raised/30 p-2">
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={onSeek}
          aria-label={t.broll.seek(slot.query)}
          title={t.broll.seek(slot.query)}
          className="relative h-14 w-10 shrink-0 overflow-hidden rounded-lg bg-canvas ring-1 ring-line transition hover:ring-fg/40"
        >
          {media ? (
            <img src={media.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          ) : (
            <IconAlert className="mx-auto h-4 w-4 text-subtle" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-fg" title={slot.query}>
            {slot.query}
          </p>
          <p className="text-[11.5px] tabular-nums text-subtle">{t.broll.at(formatTime(slot.start - clip.start, false), seconds(length))}</p>
          {media ? (
            slot.why && <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-muted">{slot.why}</p>
          ) : (
            <p className="mt-0.5 text-[11.5px] leading-snug text-muted">{t.broll.noMatch}</p>
          )}
        </div>
        <button type="button" onClick={onRemove} aria-label={t.broll.remove(slot.query)} title={t.broll.remove(slot.query)} className={iconButton("sm", "-mr-0.5 -mt-0.5")}>
          <IconClose className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-1">
        <button type="button" onClick={() => onAdjust({ start: slot.start - BROLL_STEP })} disabled={slot.start <= clip.start} className={small}>
          ‹ {t.broll.earlier}
        </button>
        <button type="button" onClick={() => onAdjust({ start: slot.start + BROLL_STEP })} disabled={slot.end >= clip.end} className={small}>
          {t.broll.later} ›
        </button>
        <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
        <span className="text-xs text-subtle">{t.broll.duration}</span>
        <button type="button" onClick={() => onAdjust({ end: slot.end - BROLL_STEP })} aria-label={t.broll.shorter} title={t.broll.shorter} className={`${small} w-7 px-0`}>
          −
        </button>
        <button type="button" onClick={() => onAdjust({ end: slot.end + BROLL_STEP })} aria-label={t.broll.longer} title={t.broll.longer} className={`${small} w-7 px-0`}>
          +
        </button>
        {(slot.alternatives.length > 0 || media) && (
          <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={altId} className={`${small} ml-auto`}>
            {open ? t.broll.close : t.broll.change}
          </button>
        )}
      </div>

      {open && (
        <div id={altId} className="mt-2 animate-fade-in">
          <p className="mb-1.5 text-[11.5px] text-subtle">{t.broll.alternatives(slot.query)}</p>
          {slot.alternatives.length === 0 ? (
            <p className="text-[11.5px] text-muted">{t.broll.noAlternatives}</p>
          ) : (
            <div role="group" aria-label={t.broll.alternatives(slot.query)} className="grid grid-cols-4 gap-1.5">
              {slot.alternatives.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onPick(m)}
                  aria-label={t.broll.pick(m.author)}
                  title={t.broll.pick(m.author)}
                  className="relative aspect-[9/14] overflow-hidden rounded-lg bg-canvas ring-1 ring-line transition hover:ring-2 hover:ring-accent"
                >
                  <img src={m.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  {m.hd.height > m.hd.width && (
                    <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[9.5px] font-semibold text-white">9:16</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {media && (
        <p className="mt-1.5 truncate text-[11px] text-subtle">
          <a href={media.page} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-fg hover:underline">
            {t.broll.by(media.author)}
          </a>
        </p>
      )}
    </li>
  );
}

/** Mémorisé : ne dépend pas de la position de lecture (le studio se redessine à chaque image). */
export default memo(BrollPanel);
