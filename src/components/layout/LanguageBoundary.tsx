"use client";

import { usePathname } from "next/navigation";
import { Fragment, useEffect, type ReactNode } from "react";
import { PRODUCT } from "@/config/product";
import { t } from "@/i18n";
import { usePreferences } from "@/state/preferences";
import { useProject } from "@/state/project";

/**
 * Contenu des pages, redessiné quand la langue change (app/layout.tsx). Placé sous les
 * fournisseurs du compte et du projet : la vidéo ouverte, les clips et les exports terminés
 * restent tels quels. Pendant un export, le changement de langue attend la fin de l'export.
 * Met aussi à jour le titre de l'onglet.
 */
export default function LanguageBoundary({ children }: { children: ReactNode }) {
  const { language, setLanguageLocked } = usePreferences();
  const { busy } = useProject();
  const pathname = usePathname();

  useEffect(() => setLanguageLocked(busy), [busy, setLanguageLocked]);

  useEffect(() => {
    const page = t.meta.pages[pathname.replace(/\/$/, "") || "/"];
    document.title = page ? `${page} — ${PRODUCT.name}` : `${PRODUCT.name} — ${t.meta.tagline}`;
  }, [language, pathname]);

  return <Fragment key={language}>{children}</Fragment>;
}
