"use client";

import { button } from "@/components/ui/button";
import { useAuth } from "@/state/auth";
import { t } from "@/i18n";

/**
 * Remplace une fonction réservée aux comptes (IA) quand on n'est pas connecté.
 * Pendant la vérification de la session (quelques millisecondes), rien n'est affiché.
 */
export default function SignInPrompt({ text, reason }: { text: string; reason: string }) {
  const { status, requireAccount } = useAuth();
  if (status === "loading") return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="text-[13px] text-subtle">{text}</p>
      <button type="button" onClick={() => requireAccount(reason)} className={button("secondary", "sm")}>
        {t.common.signIn}
      </button>
    </div>
  );
}
