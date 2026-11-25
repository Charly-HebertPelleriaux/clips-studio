/**
 * Tests de la phrase d'accueil : chaque situation tire sa phrase dans la bonne liste.
 * Les dates sont construites en heure locale (new Date(année, mois-1, jour, heure)).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGreeting, salutation } from "../src/lib/greeting";
import { fr } from "../src/i18n/fr";

const g = fr.greeting;
const DAY = 24 * 60 * 60 * 1000;
// Lundi 9 novembre 2026.
const mondayMorning = new Date(2026, 10, 9, 9, 0);
const history = (visits: number, lastVisit: number | null, clipsExported = 0) => ({ visits, lastVisit, clipsExported });

test("salutation selon l'heure", () => {
  assert.equal(salutation(new Date(2026, 10, 9, 6, 0)), "Bonjour");
  assert.equal(salutation(new Date(2026, 10, 9, 12, 0)), "Bon après-midi");
  assert.equal(salutation(new Date(2026, 10, 9, 18, 0)), "Bonsoir");
  assert.equal(salutation(new Date(2026, 10, 9, 2, 0)), "Bonsoir");
});

test("première visite : bienvenue", () => {
  const r = buildGreeting({ now: mondayMorning, history: history(0, null) });
  assert.equal(r.title, "Bonjour et bienvenue !");
  assert.ok(g.firstVisit.includes(r.subtitle));
});

test("retour le même jour", () => {
  const earlier = new Date(2026, 10, 9, 7, 30).getTime();
  assert.ok(g.again.includes(buildGreeting({ now: mondayMorning, history: history(3, earlier) }).title));
});

test("lundi matin après quelques jours", () => {
  const r = buildGreeting({ now: mondayMorning, history: history(3, mondayMorning.getTime() - 3 * DAY) });
  assert.equal(r.title, "Bonjour ! Ravi de vous retrouver.");
  assert.ok(g.monday.includes(r.subtitle));
});

test("longue absence", () => {
  const r = buildGreeting({ now: mondayMorning, history: history(5, mondayMorning.getTime() - 20 * DAY) });
  assert.match(r.title, /Ça faisait longtemps/);
  assert.ok(g.longAbsence.includes(r.subtitle));
});

test("clips déjà créés : le nombre apparaît, au pluriel correct", () => {
  const tuesday = new Date(2026, 10, 10, 15, 0); // graine 2 + 10 = 12 : paire
  const last = tuesday.getTime() - 2 * DAY;
  assert.match(buildGreeting({ now: tuesday, history: history(2, last, 1) }).subtitle, /\b1 clip\b(?!s)/);
  assert.match(buildGreeting({ now: tuesday, history: history(2, last, 4) }).subtitle, /4 clips/);
});

test("vendredi après-midi, week-end et nuit", () => {
  const friday = new Date(2026, 10, 13, 16, 0);
  assert.ok(g.friday.includes(buildGreeting({ now: friday, history: history(2, friday.getTime() - 2 * DAY) }).subtitle));
  const saturday = new Date(2026, 10, 14, 10, 0);
  assert.ok(g.weekend.includes(buildGreeting({ now: saturday, history: history(2, saturday.getTime() - 2 * DAY) }).subtitle));
  const night = new Date(2026, 10, 11, 23, 30);
  assert.ok(g.night.includes(buildGreeting({ now: night, history: history(2, night.getTime() - 2 * DAY) }).subtitle));
});

test("la phrase varie d'une visite à l'autre, sans changer au rechargement", () => {
  const wed = new Date(2026, 10, 11, 10, 0);
  const last = wed.getTime() - 2 * DAY;
  const subs = new Set([1, 2, 3, 4, 5, 6].map((v) => buildGreeting({ now: wed, history: history(v, last) }).subtitle));
  assert.ok(subs.size > 2);
  assert.equal(buildGreeting({ now: wed, history: history(4, last) }).subtitle, buildGreeting({ now: wed, history: history(4, last) }).subtitle);
});

test("au moins 50 phrases de connivence", () => {
  const lists = [g.again, g.firstVisit, g.night, g.longAbsence, g.exported, g.monday, g.friday, g.weekend, g.default, g.morning, g.midday, g.afternoonTime, g.eveningTime];
  assert.ok(lists.reduce((n, l) => n + l.length, 0) >= 50);
});

test("projet ouvert : il est mentionné", () => {
  const r = buildGreeting({
    now: mondayMorning,
    history: history(4, mondayMorning.getTime() - DAY),
    openProject: { name: "interview.mp4", clips: 3 },
  });
  assert.equal(r.title, "Bonjour ! On reprend où vous en étiez ?");
  assert.equal(r.subtitle, "« interview.mp4 » vous attend avec 3 extraits.");
});
