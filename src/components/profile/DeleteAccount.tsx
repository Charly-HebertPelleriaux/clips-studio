"use client";

/**
 * Suppression définitive du compte (page Profil › Compte).
 *
 * Deux gestes délibérés : ouvrir la confirmation, puis saisir son adresse e-mail en toutes
 * lettres. La base revérifie l'adresse et ne supprime que le compte connecté
 * (supprimer_mon_compte). Ensuite : données de ce navigateur effacées, déconnexion, retour à l'accueil.
 * Bloqué pendant un export (comme la déconnexion).
 */
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconSpinner } from "@/components/ui/icons";
import { t } from "@/i18n";
import { deleteAccount, ProfileError } from "@/lib/cloud-profile";
import { clearValues } from "@/lib/storage/transcripts";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";

export default function DeleteAccount({ userId, email }: { userId: string; email: string }) {
  const ta = t.profile.account;
  const ids = useId();
  const router = useRouter();
  const { signOut } = useAuth();
  const { busy } = useProject();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matches = typed.trim().toLowerCase() === email.trim().toLowerCase() && email.length > 0;

  const close = () => {
    if (deleting) return;
    setOpen(false);
    setTyped("");
    setError(null);
  };

  const confirm = async () => {
    if (!matches || deleting || busy) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteAccount(userId, typed.trim());
    } catch (e) {
      setError(e instanceof ProfileError ? e.message : t.profile.errors.generic);
      setDeleting(false);
      return;
    }
    // Le compte n'existe plus : on nettoie ce navigateur, puis on quitte la page.
    await clearValues();
    await signOut("local");
    router.replace("/");
  };

  return (
    <div className="py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-fg">{ta.delete}</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{ta.deleteHint}</p>
        </div>
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className={button("danger", "sm", "shrink-0 border border-danger/40")}>
            {ta.delete}
          </button>
        )}
      </div>

      {open && (
        <div
          role="region"
          aria-labelledby={`${ids}-title`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
          }}
          className="mt-4 rounded-2xl border border-danger/35 bg-danger/[0.06] p-5 animate-fade-in"
        >
          <p id={`${ids}-title`} className="flex items-center gap-2 font-display text-base font-bold tracking-tight text-fg">
            <IconAlert className="h-4 w-4 text-danger" />
            {ta.deleteTitle}
          </p>
          <ul className="mt-3 space-y-1 text-[13.5px] leading-relaxed text-muted">
            {ta.deleteList.map((item) => (
              <li key={item} className="flex gap-2.5">
                <span aria-hidden="true" className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-danger/70" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13.5px] leading-relaxed text-muted">{ta.deleteKeep}</p>
          <p className="mt-2 text-[13.5px] font-semibold text-fg">{ta.deleteNoUndo}</p>

          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void confirm();
            }}
          >
            <label htmlFor={`${ids}-email`} className="text-[13px] text-muted">
              {ta.deleteType} (<span className="text-fg">{email}</span>)
            </label>
            <input
              id={`${ids}-email`}
              type="email"
              value={typed}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value)}
              className="mt-2 h-10 w-full max-w-sm rounded-xl border border-line-strong bg-canvas px-3 text-[14px] text-fg outline-none transition-colors focus:border-danger"
            />
            {error && (
              <p role="alert" className="mt-2 text-[13px] text-danger">
                {error}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={close} disabled={deleting} className={button("ghost", "sm")}>
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={!matches || deleting || busy}
                className={button("danger", "sm", "border border-danger/50 hover:border-danger")}
              >
                {deleting && <IconSpinner className="h-3.5 w-3.5" />}
                {deleting ? ta.deleting : ta.deleteConfirm}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
