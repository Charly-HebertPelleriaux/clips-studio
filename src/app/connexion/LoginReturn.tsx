"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Logo from "@/components/Logo";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconSpinner } from "@/components/ui/icons";
import { authErrorMessage } from "@/lib/auth/client";
import { useAuth } from "@/state/auth";
import { t } from "@/i18n";
import { usePreferences } from "@/state/preferences";

/**
 * Arrivée depuis le lien de connexion. Le client Supabase lit la session dans l'adresse ;
 * si le lien a expiré, l'adresse contient l'erreur (#error=…).
 */
export default function LoginReturn() {
  const { status, user, requireAccount } = useAuth();
  const { theme } = usePreferences();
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
        <p className="flex items-center justify-center gap-2 text-body font-semibold text-danger">
          <IconAlert className="h-4 w-4" /> {linkError}
        </p>
        <button type="button" onClick={() => requireAccount()} className={button("primary", "md", "mt-5")}>
          {t.login.newLink}
        </button>
      </>
    );
  } else if (status === "signed-in") {
    body = (
      <>
        <p className="flex items-center justify-center gap-2 text-body font-semibold text-fg">
          <IconCheck className="h-4 w-4 text-success" /> {t.login.signedIn(user?.email ?? "")}
        </p>
        <p className="mt-2 text-ui text-muted">
          {t.login.backToTab}
        </p>
        <Link href="/" className={button("primary", "md", "mt-5")}>
          {t.login.goHome}
        </Link>
      </>
    );
  } else if (status === "loading") {
    body = (
      <p className="flex items-center justify-center gap-2 text-body text-muted">
        <IconSpinner className="h-4 w-4" /> {t.login.signingIn}
      </p>
    );
  } else {
    body = (
      <>
        <p className="text-body text-muted">{t.login.linkFailed}</p>
        <button type="button" onClick={() => requireAccount()} className={button("primary", "md", "mt-5")}>
          {t.login.newLink}
        </button>
      </>
    );
  }

  return (
    <main data-theme={theme} className="grid min-h-screen place-items-center bg-canvas px-4 text-fg">
      <div className="w-full max-w-md text-center">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        {body}
      </div>
    </main>
  );
}
