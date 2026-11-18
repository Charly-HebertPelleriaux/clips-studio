"use client";

/**
 * Préférences de montage ⇄ compte (table editing_preferences ; lib/cloud-preferences.ts).
 *
 * - À la connexion (ou à l'ouverture du site déjà connecté), les préférences du compte sont relues
 *   et remplacent celles du navigateur : le compte fait foi, d'un appareil à l'autre. Compte sans
 *   préférences encore (première connexion) : celles du navigateur y sont envoyées.
 * - Ensuite, chaque changement est envoyé au compte, une seconde après le dernier.
 * - Sans compte : le navigateur seul (comme avant).
 * L'affichage (langue, thème…) reste propre à chaque appareil.
 *
 * Composant sans affichage, placé sous AuthProvider (il a besoin du compte et des préférences).
 */
import { useEffect, useRef, useState } from "react";
import { fetchEditingPreferences, saveEditingPreferences } from "@/lib/cloud-preferences";
import { editingOf, syncOnSignIn } from "@/lib/preferences";
import { useAuth } from "./auth";
import { usePreferences } from "./preferences";

/** Attente après le dernier changement avant l'envoi au compte. */
const SAVE_DELAY_MS = 1000;

export function PreferencesSync() {
  const { status, user } = useAuth();
  const { preferences, applyEditing } = usePreferences();
  const userId = status === "signed-in" ? (user?.id ?? null) : null;
  const editing = JSON.stringify(editingOf(preferences));
  const editingRef = useRef(editing);
  editingRef.current = editing;
  /** Dernière version connue du compte (rien à envoyer tant qu'elle n'a pas changé). */
  const synced = useRef<string | null>(null);
  /** Préférences du compte relues pour ce compte (pas d'envoi avant). */
  const [readyFor, setReadyFor] = useState<string | null>(null);

  // Connexion : lecture du compte.
  useEffect(() => {
    synced.current = null;
    setReadyFor(null);
    if (!userId) return;
    let alive = true;
    fetchEditingPreferences()
      .then(async (remote) => {
        if (!alive) return;
        if (syncOnSignIn(remote) === "apply") {
          applyEditing(remote!);
          // Ce qui sera affiché une fois appliqué : rien à renvoyer.
          synced.current = JSON.stringify({ ...JSON.parse(editingRef.current), ...remote });
        } else {
          await saveEditingPreferences(userId, JSON.parse(editingRef.current));
          synced.current = editingRef.current;
        }
        if (alive) setReadyFor(userId);
      })
      .catch((e) => {
        // Table absente (migration pas encore lancée) ou réseau : le navigateur reste la référence.
        console.warn("Préférences de montage : compte indisponible", e);
      });
    return () => {
      alive = false;
    };
  }, [userId, applyEditing]);

  // Changements : envoyés au compte une seconde après le dernier.
  useEffect(() => {
    if (!userId || readyFor !== userId || editing === synced.current) return;
    const timer = setTimeout(() => {
      saveEditingPreferences(userId, JSON.parse(editing))
        .then(() => {
          synced.current = editing;
        })
        .catch((e) => console.warn("Préférences de montage : envoi impossible", e));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [userId, readyFor, editing]);

  return null;
}

