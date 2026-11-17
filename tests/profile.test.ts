/**
 * Profil : règles du pseudo et des textes (les mêmes que la base), lecture des statistiques
 * renvoyées par mes_statistiques, niveaux, temps gagné et chronologie.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accentColor,
  ACCENTS,
  BADGES,
  cleanProfileText,
  levelFor,
  momentsPerAnalysis,
  normalizeUsername,
  profileFromRow,
  profileInitial,
  profileLabel,
  statsFromJson,
  timelineFor,
  timeSavedSeconds,
  usernameIssue,
} from "../src/lib/profile";

test("pseudo : normalisé puis validé comme dans la base", () => {
  assert.equal(normalizeUsername("  @Alice_42 "), "alice_42");
  assert.equal(usernameIssue("alice_42"), null);
  assert.equal(usernameIssue("a.b"), null);
  assert.equal(usernameIssue("ab"), "short");
  assert.equal(usernameIssue("a".repeat(25)), "long");
  assert.equal(usernameIssue("élodie"), "chars");
  assert.equal(usernameIssue("ali ce"), "chars");
  assert.equal(usernameIssue("_alice"), "edges");
  assert.equal(usernameIssue("alice."), "edges");
  assert.equal(usernameIssue("a..b"), "double");
  assert.equal(usernameIssue("a._b"), "double");
  assert.equal(usernameIssue("admin"), "reserved");
  assert.equal(usernameIssue("clips.studio"), "reserved");
});

test("textes : contrôles retirés, espaces regroupés", () => {
  assert.equal(cleanProfileText("  Créatrice\n de  vidéos\t vélo "), "Créatrice de vidéos vélo");
  assert.equal(cleanProfileText("a\u0000b"), "a b");
  assert.equal(cleanProfileText("   "), "");
});

test("profil : ligne de la base, nom montré et initiale", () => {
  const p = profileFromRow({ username: "alice_42", display_name: "Alice", bio: "", accent: "violet", avatar_updated_at: "2026-11-17T10:00:00Z", created_at: "2026-11-01T10:00:00Z" });
  assert.equal(p.username, "alice_42");
  assert.equal(p.bio, null);
  assert.equal(p.accent, "violet");
  assert.equal(p.avatarUpdatedAt, Date.parse("2026-11-17T10:00:00Z"));
  assert.equal(profileFromRow({ accent: "noir" }).accent, null);
  assert.equal(profileLabel(p, "a@ex.fr"), "Alice");
  assert.equal(profileLabel({ displayName: null, username: "alice_42" }, "a@ex.fr"), "@alice_42");
  assert.equal(profileLabel(null, "a@ex.fr"), "a@ex.fr");
  assert.equal(profileInitial({ displayName: "élodie", username: null }, "a@ex.fr"), "É");
  assert.equal(profileInitial(null, "bob@ex.fr"), "B");
});

test("couleurs : orange de la marque par défaut", () => {
  assert.equal(accentColor(null), ACCENTS[0].color);
  assert.equal(accentColor("inconnue"), ACCENTS[0].color);
  assert.equal(accentColor("bleu"), "#60a5fa");
});

/** Réponse type de mes_statistiques (forme vérifiée sur une base de test le 17/11/2026). */
const SAMPLE = {
  member_since: "2026-09-30T10:00:00+02:00",
  analyses: 3,
  analyses_measured: 2,
  moments: 10,
  transcribed_seconds: 36200,
  searches: 1,
  visual_analyses: 0,
  guided_analyses: 1,
  active_days: 4,
  longest_streak: 3,
  current_streak: 0,
  first_analysis_at: "2026-10-01T10:05:00+02:00",
  last_activity_at: "2026-11-10T09:00:00+01:00",
  best_analysis: { moments: 7, at: "2026-10-03T23:30:00+02:00" },
  longest_video: { seconds: 7200, at: "2026-10-03T23:30:00+02:00" },
  best_month: { month: "2026-10", analyses: 3 },
  badges: [
    { id: "premier_clap", threshold: 1, value: 3, achieved_at: "2026-10-01T10:05:00+02:00" },
    { id: "marathon", threshold: 36000, value: 36200, achieved_at: "2026-10-03T23:20:00+02:00" },
    { id: "lancee", threshold: 3, value: 3, achieved_at: "2026-10-03T12:00:00+02:00" },
    { id: "pepites", threshold: 50, value: 10, achieved_at: null },
  ],
};

test("statistiques : lecture défensive de la réponse de la base", () => {
  const s = statsFromJson(SAMPLE)!;
  assert.equal(s.analyses, 3);
  assert.equal(s.moments, 10);
  assert.deepEqual(s.bestMonth, { month: "2026-10", analyses: 3 });
  assert.equal(s.bestAnalysis?.moments, 7);
  // Toutes les distinctions sont présentes, dans l'ordre attendu, même absentes de la réponse.
  assert.deepEqual(s.badges.map((b) => b.id), [...BADGES]);
  assert.equal(s.badges.find((b) => b.id === "habitue")?.achievedAt, null);
  assert.equal(s.badges.filter((b) => b.achievedAt !== null).length, 3);
  assert.equal(statsFromJson(null), null);
  assert.equal(statsFromJson([1, 2]), null);
  const empty = statsFromJson({ analyses: "0", best_month: { month: "oups", analyses: 2 }, best_analysis: { moments: 0 } })!;
  assert.equal(empty.analyses, 0);
  assert.equal(empty.bestMonth, null);
  assert.equal(empty.bestAnalysis, null);
});

test("temps gagné et rythme : estimation expliquée, rien sans donnée", () => {
  assert.equal(timeSavedSeconds({ transcribedSeconds: 3600, moments: 6 }), 3600 + 6 * 5 * 60);
  assert.equal(timeSavedSeconds({ transcribedSeconds: -5, moments: -1 }), 0);
  assert.equal(momentsPerAnalysis({ moments: 10, analysesMeasured: 3 }), 3.3);
  assert.equal(momentsPerAnalysis({ moments: 0, analysesMeasured: 0 }), null);
});

test("niveaux : le nombre de distinctions obtenues", () => {
  assert.deepEqual(levelFor(0), { number: 1, id: "spectateur", earned: 0, next: { id: "stagiaire", missing: 1 }, progress: 0 });
  const l = levelFor(4);
  assert.equal(l.id, "assistant");
  assert.equal(l.number, 3);
  assert.deepEqual(l.next, { id: "monteur", missing: 1 });
  assert.equal(l.progress, 0.5);
  const top = levelFor(10);
  assert.equal(top.id, "realisateur");
  assert.equal(top.next, null);
  assert.equal(top.progress, 1);
});

test("chronologie : du plus récent au plus ancien, sans doublon de la première analyse", () => {
  const s = statsFromJson(SAMPLE)!;
  const events = timelineFor(s, Date.parse("2026-09-30T10:00:00+02:00"));
  assert.deepEqual(
    events.map((e) => (e.kind === "badge" ? e.badge : e.kind)),
    ["marathon", "lancee", "first-analysis", "joined"],
  );
});
