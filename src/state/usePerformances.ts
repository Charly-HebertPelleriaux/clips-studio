"use client";

/**
 * Relevés de performances du compte connecté (page Performances) : chargement, enregistrement,
 * suppression. Sans compte, rien n'est lu ni gardé.
 *
 * Les moments analysés de chaque vidéo de l'historique sont relus dans ce navigateur (gardés avec
 * la transcription, lib/storage/transcripts.ts) : ils donnent la note et les critères de chaque
 * clip au moment de la saisie. Vidéo jamais analysée ici : le relevé est gardé sans note.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Moment } from "@/lib/ai/moments";
import { deletePerformance, fetchPerformances, savePerformance } from "@/lib/cloud-performances";
import { entryKey, upsertEntry, type PerformanceEntry } from "@/lib/performance";
import type { ProjectRecord } from "@/lib/project-history";
import { loadValue, transcriptKey } from "@/lib/storage/transcripts";
import { useAuth } from "./auth";

export type PerformanceStatus = "loading" | "ready" | "error";

export function usePerformances(history: ProjectRecord[]) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [entries, setEntries] = useState<PerformanceEntry[]>([]);
  const [status, setStatus] = useState<PerformanceStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const reload = useCallback(() => {
    if (!userId) {
      setEntries([]);
      setStatus("ready");
      return () => {};
    }
    let cancelled = false;
    setStatus("loading");
    setError(null);
    fetchPerformances()
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
        setStatus("ready");
      })
      .catch((e: unknown) => {
        console.error(e);
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => reload(), [reload]);

  /** Enregistre un relevé (affiché tout de suite ; annulé à l'écran si l'envoi échoue). */
  const save = useCallback(
    async (entry: PerformanceEntry) => {
      if (!userId) return;
      const before = entriesRef.current;
      setEntries(upsertEntry(before, entry));
      try {
        await savePerformance(userId, entry);
      } catch (e) {
        setEntries(before);
        throw e;
      }
    },
    [userId],
  );

  const remove = useCallback(
    async (entry: PerformanceEntry) => {
      if (!userId) return;
      const before = entriesRef.current;
      setEntries(before.filter((e) => entryKey(e) !== entryKey(entry)));
      try {
        await deletePerformance(entry);
      } catch (e) {
        setEntries(before);
        throw e;
      }
    },
    [userId],
  );

  // Moments de chaque vidéo de l'historique (gardés dans ce navigateur), par identifiant de projet.
  const [moments, setMoments] = useState<Record<string, Moment[]>>({});
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      history.map(async (p) => {
        try {
          const saved = await loadValue<{ moments?: Moment[] }>(`${transcriptKey(p, p.duration)}|moments`);
          return [p.id, Array.isArray(saved?.moments) ? saved.moments : []] as const;
        } catch {
          return [p.id, [] as Moment[]] as const;
        }
      }),
    ).then((pairs) => {
      if (!cancelled) setMoments(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, [history]);

  return { entries, status, error, reload, save, remove, moments };
}
