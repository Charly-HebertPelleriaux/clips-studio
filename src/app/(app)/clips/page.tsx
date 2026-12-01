"use client";

/**
 * Ancienne page « Exporter » (supprimée le 12 novembre 2026 : chaque clip s'exporte depuis les
 * Résultats ou depuis le studio). Les anciens liens mènent aux Résultats.
 * Ce dossier peut être supprimé quand plus aucun lien n'y mène.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { t } from "@/i18n";

export default function OldClipsPage() {
  const router = useRouter();
  useEffect(() => router.replace("/resultats"), [router]);
  return (
    <main className="grid flex-1 place-items-center p-8 text-body text-muted">
      <Link href="/resultats" className="underline underline-offset-4">
        {t.clipsPage.seeDetected}
      </Link>
    </main>
  );
}
