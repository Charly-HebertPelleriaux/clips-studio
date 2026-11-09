"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Logo from "@/components/Logo";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconSpinner } from "@/components/ui/icons";
import { authErrorMessage } from "@/lib/auth/client";
import { useAuth } from "@/state/auth";

/**
 * Arrivée depuis le lien de connexion. Le client Supabase lit la session dans l'adresse ;
 * si le lien a expiré, l'adresse contient l'erreur (#error=…).
 */
export default function LoginReturn() {
  const { status, user, requireAccount } = useAuth();
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search.slice(1));
    const code = params.get("error_code") ?? params.get("error");
    if (code) setLinkError(authErrorMessage({ code, message: params.get("error_description") ?? "" }));
  }, []);

  let body;
  if (linkError && status !== "signed-in") {
    body = (
      <>
        <p className="flex items-center justify-center gap-2 text-sm font-semibold text-danger">
          <IconAlert className="h-4 w-4" /> {linkError}
        </p>
        <button type="button" onClick={() => requireAccount()} className={button("primary", "md", "mt-5")}>
          Recevoir un nouveau lien
        </button>
      </>
    );
  } else if (status === "signed-in") {
    body = (
      <>
        <p className="flex items-center justify-center gap-2 text-sm font-semibold text-fg">
          <IconCheck className="h-4 w-4 text-success" /> Vous êtes connecté{user?.email ? ` (${user.email})` : ""}.
        </p>
        <p className="mt-2 text-[13px] text-muted">
          Si votre projet est ouvert dans un autre onglet, revenez-y : il est connecté lui aussi. Sinon :
        </p>
        <Link href="/" className={button("primary", "md", "mt-5")}>
          Aller à l&apos;accueil
        </Link>
      </>
    );
  } else if (status === "loading") {
    body = (
      <p className="flex items-center justify-center gap-2 text-sm text-muted">
        <IconSpinner className="h-4 w-4" /> Connexion en cours…
      </p>
    );
  } else {
    body = (
      <>
        <p className="text-sm text-muted">Ce lien n&apos;a pas permis de vous connecter.</p>
        <button type="button" onClick={() => requireAccount()} className={button("primary", "md", "mt-5")}>
          Recevoir un nouveau lien
        </button>
      </>
    );
  }

  return (
    <main data-theme="dark" className="grid min-h-screen place-items-center bg-canvas px-4 text-fg">
      <div className="w-full max-w-md text-center">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        {body}
      </div>
    </main>
  );
}
