"use client";

/**
 * Textes de publication d'un clip : titre, description et hashtags, une version par réseau
 * (TikTok, Reels, Shorts), à copier champ par champ ou d'un coup.
 * Les textes viennent de l'analyse déjà faite (aucun appel à l'IA ici) : voir lib/ai/publish.ts.
 */
import { useEffect, useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { IconCheck } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { copyText } from "@/lib/clipboard";
import { PLATFORMS, publishBlock, type Platform, type PublishTexts } from "@/lib/ai/publish";

type Field = "title" | "description" | "hashtags" | "all";

export default function PublishPanel({ texts }: { texts: PublishTexts }) {
  const [platform, setPlatform] = useState<Platform>("tiktok");
  const [copied, setCopied] = useState<Field | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const text = texts[platform];
  const values: Record<Exclude<Field, "all">, string> = {
    title: text.title,
    description: text.description,
    hashtags: text.hashtags.join(" "),
  };
  const all = publishBlock(text);

  const copy = async (field: Field) => {
    const value = field === "all" ? all : values[field];
    if (!value) return;
    const ok = await copyText(value);
    setFailed(!ok);
    setCopied(ok ? field : null);
    if (timer.current) clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(null), 1600);
  };

  return (
    <div className="flex flex-col gap-2.5">
      <Segmented
        label={t.publish.platform}
        options={PLATFORMS.map((p) => ({ value: p, label: t.publish.platforms[p] }))}
        value={platform}
        onChange={(p) => {
          setPlatform(p);
          setCopied(null);
        }}
      />
      {(["title", "description", "hashtags"] as const).map((field) => (
        <div key={field} className="rounded-xl border border-line bg-raised/30 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{t.publish.fields[field]}</span>
            <button
              type="button"
              onClick={() => copy(field)}
              disabled={!values[field]}
              aria-label={t.publish.copyField(t.publish.fields[field])}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-muted transition-colors hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-40"
            >
              {copied === field && <IconCheck className="h-3 w-3 text-success" />}
              {copied === field ? t.publish.copied : t.publish.copy}
            </button>
          </div>
          <p className={`mt-0.5 select-text whitespace-pre-wrap break-words text-[13px] leading-snug ${values[field] ? "text-fg" : "text-subtle"}`}>
            {values[field] || t.publish.none}
          </p>
        </div>
      ))}
      <button type="button" onClick={() => copy("all")} disabled={!all} className={button("secondary", "sm", "w-full")}>
        {copied === "all" && <IconCheck className="h-3.5 w-3.5 text-success" />}
        {copied === "all" ? t.publish.copiedAll : t.publish.copyAll}
      </button>
      <p className="text-[11px] leading-snug text-subtle" aria-live="polite">
        {failed ? <span className="text-danger">{t.publish.copyFailed}</span> : t.publish.note}
      </p>
    </div>
  );
}
