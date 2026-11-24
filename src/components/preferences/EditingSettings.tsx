"use client";

/**
 * Réglages de montage de la fenêtre Préférences, rangés par catégorie (Audio, Contenu). Chacun lit
 * et écrit par la portée en cours (scope.tsx) : préférences générales, ou réglages propres à une
 * vidéo. Seul endroit où ces réglages se changent (Paramètres › Montage ouvre cette fenêtre).
 *
 * Effet de chaque réglage (à la création des clips, state/useMomentClips.ts) :
 * - silences et intensité, volume : lib/journey.ts › clipFromMoment, puis useAutoTighten ;
 * - sous-titres et couleur du karaoké : clipFromMoment (style limité à l'offre) ;
 * - accroche affichée et durée : clipFromMoment (`hookPrefs`) ;
 * - B-Roll : clip marqué « à illustrer », puis useAutoBroll (Pro, Ultra) ;
 * - analyse visuelle : accord du compte, lu par l'analyse (state/transcript.tsx) ;
 * - onglet IA (durée, rythme, formats favoris, ton et émojis de l'accroche) : lus par l'analyse des
 *   moments forts (state/transcript.tsx) ; la durée y est imposée, le reste est une indication.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import KaraokeColorPicker from "@/components/ui/KaraokeColorPicker";
import Segmented from "@/components/ui/Segmented";
import { Group, Note, Row, SubRow } from "@/components/ui/SettingRow";
import Switch from "@/components/ui/Switch";
import { t } from "@/i18n";
import { KARAOKE_DEFAULT_COLOR, validHexColor } from "@/lib/edit-plan";
import { brollAllowed, karaokeAllowed, visualAllowed } from "@/lib/offer";
import {
  AI_FORMATS,
  HOOK_TONES,
  type ClipPacePreference,
  type EditingKey,
  type HookDurationPreference,
  type HookTonePreference,
  type VoiceCleanupPreference,
} from "@/lib/preferences";
import type { ClipLength } from "@/lib/edit-plan";
import { useAuth } from "@/state/auth";
import FramingSettings from "./FramingSettings";
import { useEditingScope } from "./scope";

export type PrefsSection = "framing" | "ai" | "brand" | "audio" | "content";

/** « Propre à cette vidéo · Rétablir » sous un réglage changé pour une seule vidéo. */
export function Scoped({ keys }: { keys: EditingKey[] }) {
  const scope = useEditingScope();
  if (!scope.video || !keys.some(scope.changed)) return null;
  return (
    <Note tone="subtle">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
        {t.prefs.changed}
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => keys.forEach(scope.reset)}
          className="font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
        >
          {t.prefs.reset}
        </button>
      </span>
    </Note>
  );
}

const hint = (text: ReactNode, keys: EditingKey[], extra?: ReactNode) => (
  <>
    {text}
    {extra}
    <Scoped keys={keys} />
  </>
);

export default function EditingSettings({ section }: { section: PrefsSection }) {
  if (section === "framing") return <FramingSettings />;
  if (section === "ai") return <AiSettings />;
  return section === "audio" ? (
    <>
      <Group id="prefs-voice" title={t.prefs.groups.voice}>
        <NoiseSetting />
        <SilencesSetting />
      </Group>
      <Group id="prefs-volume" title={t.prefs.groups.volume}>
        <LevelSetting />
      </Group>
    </>
  ) : (
    <>
      <Group id="prefs-subtitles" title={t.prefs.groups.subtitles}>
        <SubtitleSetting />
      </Group>
      <Group id="prefs-hook" title={t.prefs.groups.hook}>
        <HookSetting />
      </Group>
      <Group id="prefs-illustrations" title={t.prefs.groups.illustrations}>
        <BrollSetting />
      </Group>
      <Group id="prefs-analysis" title={t.prefs.groups.analysis}>
        <VisualSetting />
      </Group>
    </>
  );
}

/** Bruits parasites (« Améliorer la voix ») : non par défaut, légère ou normale. */
function NoiseSetting() {
  const s = useEditingScope();
  const p = t.prefs;
  const value = s.get("voiceCleanup");
  return (
    <Row label={p.noise} wide hint={hint(p.noiseHint, ["voiceCleanup"], value !== "off" && <Note tone="subtle">{p.noiseLight}</Note>)}>
      <div className="w-full max-w-sm @2xl:w-72">
        <Segmented<VoiceCleanupPreference>
          label={p.noise}
          options={(["off", "light", "normal"] as const).map((v) => ({ value: v, label: p.noiseOptions[v] }))}
          value={value}
          onChange={(v) => s.set("voiceCleanup", v)}
        />
      </div>
    </Row>
  );
}

function SilencesSetting() {
  const s = useEditingScope();
  const e = t.settings.editing;
  return (
    <Row
      compact
      label={e.silences}
      hint={hint(e.silencesHint, ["removeSilences", "tightenMode"])}
      below={
        s.get("removeSilences") && (
          <SubRow label={e.silencesMode} id="prefs-silences-mode">
            <div className="w-full max-w-sm @2xl:w-72">
              <Segmented
                label={e.silencesMode}
                options={(["light", "balanced", "strong"] as const).map((v) => ({ value: v, label: t.studio.tightenModes[v].label }))}
                value={s.get("tightenMode")}
                onChange={(v) => s.set("tightenMode", v)}
              />
            </div>
          </SubRow>
        )
      }
    >
      <Switch label={e.silences} checked={s.get("removeSilences")} onChange={(on) => s.set("removeSilences", on)} />
    </Row>
  );
}

function LevelSetting() {
  const s = useEditingScope();
  const e = t.settings.editing;
  return (
    <Row compact label={e.level} hint={hint(e.levelHint, ["normalizeAudio"])}>
      <Switch label={e.level} checked={s.get("normalizeAudio")} onChange={(on) => s.set("normalizeAudio", on)} />
    </Row>
  );
}

function SubtitleSetting() {
  const s = useEditingScope();
  const { offer } = useAuth();
  const e = t.settings.editing;
  const allowed = karaokeAllowed(offer);
  const style = allowed ? s.get("subtitleStyle") : "classic";
  const color = validHexColor(s.get("karaokeColor")) ?? KARAOKE_DEFAULT_COLOR;
  return (
    <Row
      label={e.subtitles}
      wide
      hint={hint(e.subtitlesHint, ["subtitleStyle", "karaokeColor"], !allowed && <Note tone="subtle">{e.karaokeLocked}</Note>)}
      below={
        style === "karaoke" && (
          <SubRow label={e.color} hint={e.colorHint} id="prefs-karaoke-color">
            <KaraokeColorPicker
              value={color}
              labelledBy="prefs-karaoke-color"
              offset="ring-offset-surface"
              onChange={(value) => {
                const valid = validHexColor(value);
                if (valid) s.set("karaokeColor", valid);
              }}
            />
          </SubRow>
        )
      }
    >
      <div className="w-full max-w-sm @2xl:w-72">
        <Segmented
          label={e.subtitles}
          options={(["classic", "karaoke", "viral"] as const).map((v) => ({ value: v, label: t.subtitles[v] }))}
          value={style}
          disabled={!allowed}
          onChange={(v) => s.set("subtitleStyle", v)}
        />
      </div>
    </Row>
  );
}

function HookSetting() {
  const s = useEditingScope();
  const p = t.prefs;
  return (
    <Row
      compact
      label={p.hook}
      hint={hint(p.hookHint, ["hookEnabled", "hookDuration"])}
      below={
        s.get("hookEnabled") && (
          <SubRow label={p.hookDuration} id="prefs-hook-duration">
            <div className="w-full max-w-sm @2xl:w-72">
              <Segmented<HookDurationPreference>
                label={p.hookDuration}
                options={(["full", "3", "5"] as const).map((v) => ({ value: v, label: p.hookDurations[v] }))}
                value={s.get("hookDuration")}
                onChange={(v) => s.set("hookDuration", v)}
              />
            </div>
          </SubRow>
        )
      }
    >
      <Switch label={p.hook} checked={s.get("hookEnabled")} onChange={(on) => s.set("hookEnabled", on)} />
    </Row>
  );
}

/** B-Roll automatiques (Pro, Ultra) : jamais activés par défaut. */
function BrollSetting() {
  const s = useEditingScope();
  const { offer } = useAuth();
  const e = t.settings.editing;
  const allowed = brollAllowed(offer);
  return (
    <Row
      compact
      label={e.broll}
      hint={hint(
        e.brollHint,
        ["brollAuto"],
        <>
          <Note tone="subtle">
            <span>
              <span className="font-semibold uppercase tracking-wide text-warning">{t.composer.brollRecommendationLabel}</span>{" "}
              {t.composer.brollRecommendation}
            </span>
          </Note>
          {!allowed && <Note tone="subtle">{e.brollLocked}</Note>}
        </>,
      )}
    >
      <Switch label={e.broll} checked={allowed && s.get("brollAuto")} disabled={!allowed} onChange={(on) => s.set("brollAuto", on)} />
    </Row>
  );
}

/** Analyse visuelle : accord donné une fois pour le compte (jamais pour une seule vidéo). */
function VisualSetting() {
  const s = useEditingScope();
  const { offer } = useAuth();
  const e = t.settings.editing;
  const allowed = visualAllowed(offer);
  return (
    <Row
      compact
      label={e.visual}
      hint={
        <>
          {e.visualHint}{" "}
          <Link href="/aide#analyse-visuelle" className="text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg">
            {t.composer.visualConsentMore}
          </Link>
          {!allowed && <Note tone="subtle">{e.visualLocked}</Note>}
          {s.video && <Note tone="subtle">{t.prefs.accountOnly}</Note>}
        </>
      }
    >
      {/* Accord explicite : « on » seulement quand l'utilisateur l'active (jamais par défaut). */}
      <Switch
        label={e.visual}
        checked={allowed && s.get("visualAnalysis") === "on"}
        disabled={!allowed || s.video}
        onChange={(on) => s.set("visualAnalysis", on ? "on" : "off")}
      />
    </Row>
  );
}

/**
 * Onglet IA : ce que l'analyse des moments forts doit privilégier. Durée : obligatoire (les passages
 * sont ramenés à ces bornes). Rythme, formats favoris, ton de l'accroche : indications envoyées dans
 * le même appel à l'IA (aucun appel en plus). Émojis : retirés par le site si désactivés.
 */
function AiSettings() {
  const s = useEditingScope();
  const a = t.prefs.ai;
  const favorites = s.get("favoriteFormats");
  const pace = s.get("clipPace");
  const toggleFormat = (id: (typeof AI_FORMATS)[number]) =>
    s.set("favoriteFormats", favorites.includes(id) ? favorites.filter((f) => f !== id) : AI_FORMATS.filter((f) => f === id || favorites.includes(f)));
  return (
    <>
      <p className="mt-5 max-w-xl text-[13px] leading-relaxed text-muted">{a.intro}</p>
      <Group id="prefs-ai-moments" title={a.moments}>
        <Row label={a.length} wide hint={hint(a.lengthHint, ["clipLength"])}>
          <div className="w-full max-w-md">
            <Segmented<ClipLength>
              label={a.length}
              columns={4}
              options={(["auto", "short", "long", "xlong"] as const).map((v) => ({ value: v, label: a.lengths[v].label, hint: a.lengths[v].hint }))}
              value={s.get("clipLength")}
              onChange={(v) => s.set("clipLength", v)}
            />
          </div>
        </Row>
        <Row label={a.pace} wide hint={hint(<>{a.paceHint} <span className="text-fg/80">{a.paceHints[pace]}</span></>, ["clipPace"])}>
          <div className="w-full max-w-sm @2xl:w-72">
            <Segmented<ClipPacePreference>
              label={a.pace}
              options={(["auto", "calm", "dynamic"] as const).map((v) => ({ value: v, label: a.paces[v] }))}
              value={pace}
              onChange={(v) => s.set("clipPace", v)}
            />
          </div>
        </Row>
        <Row label={a.formats} wide hint={hint(<>{a.formatsHint} <span className="text-fg/80">{a.formatsCount(favorites.length)}.</span></>, ["favoriteFormats"])}>
          <div role="group" aria-label={a.formats} className="flex w-full max-w-md flex-wrap gap-1.5">
            {AI_FORMATS.map((id) => {
              const on = favorites.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  title={t.formats[id].hint}
                  onClick={() => toggleFormat(id)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
                    on ? "border-accent bg-accent/[0.12] text-accent" : "border-line-strong text-muted hover:border-fg/30 hover:text-fg"
                  }`}
                >
                  {on && <span aria-hidden="true">✓</span>}
                  {t.formats[id].label}
                </button>
              );
            })}
          </div>
        </Row>
      </Group>
      <Group id="prefs-ai-hook" title={a.hook}>
        <Row label={a.tone} wide hint={hint(a.toneHint, ["hookTone"])}>
          <div className="w-full max-w-md">
            <Segmented<HookTonePreference>
              label={a.tone}
              columns={3}
              options={HOOK_TONES.map((v) => ({ value: v, label: a.tones[v] }))}
              value={s.get("hookTone")}
              onChange={(v) => s.set("hookTone", v)}
            />
          </div>
        </Row>
        <Row compact label={a.emojis} hint={hint(a.emojisHint, ["hookEmojis"])}>
          <Switch label={a.emojis} checked={s.get("hookEmojis")} onChange={(on) => s.set("hookEmojis", on)} />
        </Row>
      </Group>
      <Note tone="subtle">{a.nextAnalyses}</Note>
    </>
  );
}
