"use client";

import Link from "next/link";
import { PRODUCT } from "@/config/product";
import { t } from "@/i18n";

/**
 * Logo provisoire : un pictogramme (image découpée) + le nom défini dans src/config/product.ts.
 * Les couleurs suivent le thème de la page (jetons fg / canvas).
 */
export default function Logo({ small = false }: { small?: boolean }) {
  const box = small ? "h-6 w-6 rounded-[7px]" : "h-7 w-7 rounded-control";
  return (
    <Link
      href="/"
      aria-label={`${PRODUCT.name}, ${t.common.home.toLowerCase()}`}
      className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-control font-display font-extrabold tracking-tight text-fg"
    >
      <span aria-hidden="true" className={`grid place-items-center bg-fg text-canvas ${box}`}>
        <svg viewBox="0 0 24 24" className={small ? "h-3.5 w-3.5" : "h-4 w-4"} fill="currentColor">
          {/* Une image (lecture) dont un morceau est extrait : l'idée du clip. */}
          <path d="M8 5.6v12.8a.9.9 0 0 0 1.36.77l9.9-6.4a.9.9 0 0 0 0-1.54l-9.9-6.4A.9.9 0 0 0 8 5.6z" />
          <rect x="3" y="5" width="2.4" height="14" rx="1.2" fill="var(--color-accent)" />
        </svg>
      </span>
      <span className={small ? "text-[15px]" : "text-[17px]"}>
        {PRODUCT.name}
        <span className="text-accent">.</span>
      </span>
    </Link>
  );
}
