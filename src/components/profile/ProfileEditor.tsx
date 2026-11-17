"use client";

/**
 * Modification du profil, à la place de l'en-tête de la page Profil.
 *
 * L'aperçu en haut suit chaque frappe ; rien n'est envoyé avant « Enregistrer ». La photo choisie
 * est préparée dans le navigateur (carré 256 × 256) et n'est déposée qu'à l'enregistrement.
 * La disponibilité du pseudo est vérifiée par la base pendant la saisie (après une courte pause) ;
 * la base revérifie tout à l'enregistrement (lib/cloud-profile.ts).
 */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { button } from "@/components/ui/button";
import { IconCamera, IconCheck, IconSpinner } from "@/components/ui/icons";
import { onRadioGroupKeyDown, radioTabIndex } from "@/components/ui/radio-group";
import { t } from "@/i18n";
import {
  checkUsername,
  fetchProfile,
  prepareAvatar,
  ProfileError,
  removeAvatar,
  resetProfile,
  saveProfile,
  uploadAvatar,
  type UsernameAvailability,
} from "@/lib/cloud-profile";
import {
  ACCENTS,
  BIO_MAX,
  cleanProfileText,
  DISPLAY_NAME_MAX,
  normalizeUsername,
  profileInitial,
  profileLabel,
  usernameIssue,
  USERNAME_MAX,
  type AccentId,
  type Profile,
} from "@/lib/profile";
import Avatar from "./Avatar";

/** Pause de frappe avant de vérifier la disponibilité du pseudo. */
const CHECK_DELAY_MS = 400;
/** Délai avant que « Réinitialiser » réponde (pas de confirmation par un double clic). */
const CONFIRM_ARM_MS = 400;

type PhotoChange = { kind: "keep" } | { kind: "remove" } | { kind: "new"; blob: Blob; url: string };

export default function ProfileEditor({
  userId,
  email,
  profile,
  avatarUrl,
  onDone,
}: {
  userId: string;
  email: string;
  profile: Profile;
  avatarUrl: string | null;
  /** Fin de la modification : profil enregistré (et nouvelle photo éventuelle), ou null si annulé. */
  onDone: (saved: { profile: Profile; avatarUrl: string | null; message: string } | null) => void;
}) {
  const tp = t.profile;
  const ids = useId();
  const [username, setUsername] = useState(profile.username ?? "");
  const [displayName, setDisplayName] = useState(profile.displayName ?? "");
  const [bio, setBio] = useState(profile.bio ?? "");
  const [accent, setAccent] = useState<AccentId>(profile.accent ?? "orange");
  const [photo, setPhoto] = useState<PhotoChange>({ kind: "keep" });
  const [availability, setAvailability] = useState<UsernameAvailability | "checking" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const resetShownAt = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => firstField.current?.focus({ preventScroll: true }), []);

  // Lien local de la photo choisie : libéré quand on en choisit une autre ou qu'on quitte sans enregistrer.
  const photoUrl = photo.kind === "new" ? photo.url : null;
  const keepUrl = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (photoUrl && keepUrl.current !== photoUrl) URL.revokeObjectURL(photoUrl);
    },
    [photoUrl],
  );

  // ---------- Pseudo : règles locales, puis disponibilité auprès de la base ----------
  const normalized = normalizeUsername(username);
  const issue = normalized ? usernameIssue(normalized) : null;
  const unchangedUsername = normalized === (profile.username ?? "");
  useEffect(() => {
    if (!normalized || issue || unchangedUsername) {
      setAvailability(null);
      return;
    }
    setAvailability("checking");
    let cancelled = false;
    const timer = setTimeout(() => {
      checkUsername(normalized)
        .then((a) => !cancelled && setAvailability(a))
        .catch(() => !cancelled && setAvailability(null));
    }, CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [normalized, issue, unchangedUsername]);

  const usernameBlocked = Boolean(issue) || availability === "checking" || availability === "pris" || availability === "reserve" || availability === "invalide";

  const cleanName = cleanProfileText(displayName);
  const cleanBio = cleanProfileText(bio);
  const changed =
    !unchangedUsername ||
    cleanName !== (profile.displayName ?? "") ||
    cleanBio !== (profile.bio ?? "") ||
    accent !== (profile.accent ?? "orange") ||
    photo.kind !== "keep";

  const previewUrl = photo.kind === "new" ? photo.url : photo.kind === "remove" ? null : avatarUrl;
  const preview = { displayName: cleanName || null, username: normalized && !issue ? normalized : null };

  const choosePhoto = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const blob = await prepareAvatar(file);
      setPhoto({ kind: "new", blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setError(e instanceof Error ? e.message : tp.errors.generic);
    }
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (saving || !changed || usernameBlocked) return;
    setSaving(true);
    setError(null);
    try {
      await saveProfile({ username: normalized, displayName: cleanName, bio: cleanBio, accent: accent === "orange" ? null : accent });
      let nextAvatar = avatarUrl;
      if (photo.kind === "new") {
        await uploadAvatar(userId, photo.blob);
        keepUrl.current = photo.url; // la page garde ce lien : il ne doit pas être libéré ici
        nextAvatar = photo.url;
      } else if (photo.kind === "remove") {
        await removeAvatar(userId);
        nextAvatar = null;
      }
      // Valeurs telles que la base les a enregistrées (nettoyées par elle).
      const saved = await fetchProfile();
      onDone({ profile: saved, avatarUrl: nextAvatar, message: tp.saved });
    } catch (err) {
      setError(err instanceof ProfileError ? err.message : tp.errors.generic);
      setSaving(false);
    }
  };

  const reset = async () => {
    if (performance.now() - resetShownAt.current < CONFIRM_ARM_MS) return;
    setSaving(true);
    setError(null);
    try {
      await resetProfile(userId);
      const saved = await fetchProfile();
      onDone({ profile: saved, avatarUrl: null, message: tp.resetDone });
    } catch (err) {
      setError(err instanceof ProfileError ? err.message : tp.errors.generic);
      setSaving(false);
      setConfirmReset(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Escape" && !saving) {
      e.preventDefault();
      e.stopPropagation();
      onDone(null);
    }
  };

  const usernameStatus = (() => {
    if (!normalized) return null;
    if (issue) return { tone: "text-danger", text: tp.username.issues[issue] };
    if (unchangedUsername) return null;
    switch (availability) {
      case "checking":
        return { tone: "text-subtle", text: tp.username.checking, spin: true };
      case "libre":
        return { tone: "text-success", text: tp.username.free, ok: true };
      case "actuel":
        return { tone: "text-subtle", text: tp.username.current };
      case "pris":
        return { tone: "text-danger", text: tp.username.taken };
      case "reserve":
      case "invalide":
        return { tone: "text-danger", text: tp.username.reserved };
      default:
        return null;
    }
  })();

  const input =
    "h-10 w-full rounded-xl border border-line-strong bg-canvas px-3 text-[14px] text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent";

  return (
    <form onSubmit={(e) => void submit(e)} onKeyDown={onKey} aria-labelledby={`${ids}-title`} className="animate-fade-in">
      <h1 id={`${ids}-title`} className="sr-only">
        {tp.edit}
      </h1>

      {/* Aperçu : il suit chaque modification. */}
      <div className="flex items-center gap-4">
        <Avatar url={previewUrl} initial={profileInitial(preview, email)} accent={accent} ring className="h-16 w-16 text-xl" />
        <div className="min-w-0">
          <p className="truncate font-display text-xl font-bold tracking-tight">{profileLabel(preview, email)}</p>
          {preview.username && preview.displayName && <p className="truncate text-[13px] text-muted">@{preview.username}</p>}
          {cleanBio && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{cleanBio}</p>}
        </div>
      </div>

      <div className="mt-6 divide-y divide-line border-y border-line">
        {/* Photo */}
        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-fg">{tp.fields.photo}</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{tp.fields.photoHint}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                void choosePhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button type="button" disabled={saving} onClick={() => fileInput.current?.click()} className={button("secondary", "sm")}>
              <IconCamera className="h-3.5 w-3.5" />
              {previewUrl ? tp.fields.changePhoto : tp.fields.addPhoto}
            </button>
            {previewUrl && (
              <button type="button" disabled={saving} onClick={() => setPhoto(avatarUrl ? { kind: "remove" } : { kind: "keep" })} className={button("ghost", "sm")}>
                {tp.fields.removePhoto}
              </button>
            )}
          </div>
        </div>

        {/* Pseudo */}
        <div className="py-4">
          <label htmlFor={`${ids}-username`} className="text-sm font-semibold text-fg">
            {tp.fields.username}
          </label>
          <div className="relative mt-2 max-w-sm">
            <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] text-subtle">
              @
            </span>
            <input
              ref={firstField}
              id={`${ids}-username`}
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/\s/g, ""))}
              maxLength={USERNAME_MAX + 1}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={`${ids}-username-hint ${ids}-username-status`}
              aria-invalid={Boolean(issue) || availability === "pris" || undefined}
              className={`${input} pl-7`}
            />
          </div>
          <p id={`${ids}-username-status`} role="status" className={`mt-1.5 flex min-h-[18px] items-center gap-1.5 text-[12.5px] ${usernameStatus?.tone ?? ""}`}>
            {usernameStatus?.spin && <IconSpinner className="h-3 w-3" />}
            {usernameStatus?.ok && <IconCheck className="h-3.5 w-3.5" />}
            {usernameStatus?.text}
          </p>
          <p id={`${ids}-username-hint`} className="text-[12.5px] leading-relaxed text-subtle">
            {tp.fields.usernameHint} {tp.fields.usernameKeep}
          </p>
        </div>

        {/* Nom affiché */}
        <div className="py-4">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={`${ids}-name`} className="text-sm font-semibold text-fg">
              {tp.fields.displayName}
            </label>
            <span className="text-[12px] tabular-nums text-subtle">{tp.fields.counter(cleanName.length, DISPLAY_NAME_MAX)}</span>
          </div>
          <input
            id={`${ids}-name`}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={DISPLAY_NAME_MAX + 10}
            autoComplete="nickname"
            aria-describedby={`${ids}-name-hint`}
            aria-invalid={cleanName.length > DISPLAY_NAME_MAX || undefined}
            className={`${input} mt-2 max-w-sm`}
          />
          <p id={`${ids}-name-hint`} className="mt-1.5 text-[12.5px] text-subtle">
            {tp.fields.displayNameHint}
          </p>
        </div>

        {/* Biographie */}
        <div className="py-4">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={`${ids}-bio`} className="text-sm font-semibold text-fg">
              {tp.fields.bio}
            </label>
            <span className={`text-[12px] tabular-nums ${cleanBio.length > BIO_MAX ? "text-danger" : "text-subtle"}`}>
              {tp.fields.counter(cleanBio.length, BIO_MAX)}
            </span>
          </div>
          <textarea
            id={`${ids}-bio`}
            value={bio}
            onChange={(e) => setBio(e.target.value.replace(/\n/g, " "))}
            maxLength={BIO_MAX + 20}
            rows={2}
            placeholder={tp.fields.bioPlaceholder}
            aria-invalid={cleanBio.length > BIO_MAX || undefined}
            className="mt-2 block w-full max-w-xl resize-none rounded-xl border border-line-strong bg-canvas px-3 py-2.5 text-[14px] leading-relaxed text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent"
          />
        </div>

        {/* Couleur */}
        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p id={`${ids}-accent`} className="text-sm font-semibold text-fg">
              {tp.fields.accent}
            </p>
            <p className="mt-0.5 text-[13px] text-muted">{tp.fields.accentHint}</p>
          </div>
          <div role="radiogroup" aria-labelledby={`${ids}-accent`} onKeyDown={onRadioGroupKeyDown} className="flex shrink-0 flex-wrap gap-2">
            {ACCENTS.map((a, i) => {
              const selected = accent === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={tp.accents[a.id]}
                  title={tp.accents[a.id]}
                  tabIndex={radioTabIndex(selected, i, true)}
                  onClick={() => setAccent(a.id)}
                  className="grid h-8 w-8 place-items-center rounded-full transition-transform active:scale-95"
                  style={{
                    background: a.color,
                    boxShadow: selected ? `0 0 0 2px var(--canvas), 0 0 0 4px ${a.color}` : undefined,
                  }}
                >
                  {selected && <IconCheck className="h-4 w-4 text-on-accent" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-[13px] text-danger">
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-h-8">
          {confirmReset ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] text-muted">{tp.resetHint}</span>
              <button type="button" autoFocus onClick={() => setConfirmReset(false)} className={button("ghost", "sm")}>
                {tp.cancel}
              </button>
              <button type="button" disabled={saving} onClick={() => void reset()} className={button("secondary", "sm", "text-danger")}>
                {tp.resetConfirm}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                resetShownAt.current = performance.now();
                setConfirmReset(true);
              }}
              className="text-[13px] font-medium text-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg disabled:opacity-50"
            >
              {tp.reset}
            </button>
          )}
        </div>
        <div className="flex gap-2 sm:justify-end">
          <button type="button" disabled={saving} onClick={() => onDone(null)} className={button("ghost", "md")}>
            {tp.cancel}
          </button>
          <button type="submit" disabled={saving || !changed || usernameBlocked || cleanName.length > DISPLAY_NAME_MAX || cleanBio.length > BIO_MAX} className={button("primary", "md")}>
            {saving && <IconSpinner className="h-3.5 w-3.5" />}
            {saving ? tp.saving : tp.save}
          </button>
        </div>
      </div>
    </form>
  );
}
