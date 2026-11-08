/**
 * Tests de la phrase d'accueil : chaque situation donne la bonne phrase.
 * Les dates sont construites en heure locale (new Date(année, mois-1, jour, heure)).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGreeting, salutation } from "../src/lib/greeting";

const DAY = 24 * 60 * 60 * 1000;
// Lundi 9 novembre 2026.
const mondayMorning = new Date(2026, 10, 9, 9, 0);
const history = (visits: number, lastVisit: number | null, clipsExported = 0) => ({
  visits,
  lastVisit,
  clipsExported,
});

test("salutation selon l'heure", () => {
  assert.equal(salutation(new Date(2026, 10, 9, 6, 0)), "Bonjour");
  assert.equal(salutation(new Date(2026, 10, 9, 11, 59)), "Bonjour");
  assert.equal(salutation(new Date(2026, 10, 9, 12, 0)), "Bon après-midi");
  assert.equal(salutation(new Date(2026, 10, 9, 18, 0)), "Bonsoir");
  assert.equal(salutation(new Date(2026, 10, 9, 2, 0)), "Bonsoir");
});

test("première visite : bienvenue", () => {
  const g = buildGreeting({ now: mondayMorning, history: history(0, null) });
  assert.equal(g.title, "Bonjour et bienvenue !");
  assert.match(g.subtitle, /Déposez une vidéo longue/);
  assert.equal(g.action, undefined);
});

test("retour le même jour : « Vous revoilà ! »", () => {
  const earlier = new Date(2026, 10, 9, 7, 30).getTime();
  assert.equal(buildGreeting({ now: mondayMorning, history: history(3, earlier) }).title, "Vous revoilà !");
});

test("retour après quelques jours : « Ravi de vous retrouver »", () => {
  const g = buildGreeting({ now: mondayMorning, history: history(3, mondayMorning.getTime() - 3 * DAY) });
  assert.equal(g.title, "Bonjour ! Ravi de vous retrouver.");
  assert.equal(g.subtitle, "Nouvelle semaine, nouveaux clips.");
});

test("longue absence : « Ça faisait longtemps »", () => {
  const g = buildGreeting({ now: mondayMorning, history: history(5, mondayMorning.getTime() - 20 * DAY) });
  assert.match(g.title, /Ça faisait longtemps/);
});

test("clips déjà créés : on les mentionne, au pluriel correct", () => {
  const tuesday = new Date(2026, 10, 10, 15, 0);
  const last = tuesday.getTime() - 2 * DAY;
  assert.equal(
    buildGreeting({ now: tuesday, history: history(2, last, 1) }).subtitle,
    "Déjà 1 clip créé ici. Prêt pour les suivants ?",
  );
  assert.equal(
    buildGreeting({ now: tuesday, history: history(2, last, 4) }).subtitle,
    "Déjà 4 clips créés ici. Prêt pour les suivants ?",
  );
});

test("vendredi après-midi et nuit", () => {
  const friday = new Date(2026, 10, 13, 16, 0);
  assert.equal(
    buildGreeting({ now: friday, history: history(2, friday.getTime() - 2 * DAY) }).subtitle,
    "Un dernier clip avant le week-end ?",
  );
  const night = new Date(2026, 10, 11, 23, 30);
  assert.match(
    buildGreeting({ now: night, history: history(2, night.getTime() - 2 * DAY) }).subtitle,
    /nocturne/,
  );
});

test("projet ouvert : proposition de reprise avec un lien", () => {
  const g = buildGreeting({
    now: mondayMorning,
    history: history(4, mondayMorning.getTime() - DAY),
    openProject: { name: "interview.mp4", clips: 3 },
  });
  assert.equal(g.title, "Bonjour ! On reprend où vous en étiez ?");
  assert.equal(g.subtitle, "« interview.mp4 » vous attend avec 3 extraits.");
  assert.deepEqual(g.action, { label: "Reprendre le montage", href: "/studio" });
});
