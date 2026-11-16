import assert from "node:assert/strict";
import { test } from "node:test";
import { authErrorMessage, isEmail } from "../src/lib/auth/messages";

test("adresse e-mail : vérification simple avant l'envoi du lien", () => {
  assert.ok(isEmail("charly@exemple.fr"));
  assert.ok(isEmail("  a.b+c@sous.domaine.com "));
  assert.ok(!isEmail("charly@exemple"));
  assert.ok(!isEmail("charly exemple.fr"));
  assert.ok(!isEmail(""));
});

test("erreurs de connexion traduites en messages clairs", () => {
  assert.match(authErrorMessage({ status: 429, message: "email rate limit exceeded" }), /Trop de demandes/);
  assert.match(authErrorMessage({ message: "Email address not authorized" }), /équipe du projet/);
  assert.match(authErrorMessage({ code: "otp_expired", message: "Email link is invalid or has expired" }), /expiré/);
  assert.match(authErrorMessage({ message: "Failed to fetch" }), /Connexion impossible/);
  assert.match(authErrorMessage(null), /a échoué/);
});

test("adresse refusée par le service : message d'adresse invalide", () => {
  assert.match(authErrorMessage({ code: "email_address_invalid", message: "Email address \"x\" is invalid" }), /pas valide/);
});

test("offre : crédits et durée maximale vérifiés avant de lancer la transcription", async () => {
  const { offerFromRow, transcriptionBlocker, usedMinutes } = await import("../src/lib/offer");
  const free = offerFromRow({
    plan: "free", plan_name: "Gratuit", monthly_minutes: 60, used_seconds: 1500, max_video_minutes: 30,
    moments_per_analysis: 1, auto_framing: false, resets_at: "2026-12-01T00:00:00+01:00",
  });
  assert.equal(usedMinutes(free), 25);
  assert.equal(transcriptionBlocker(free, 20 * 60), null);
  assert.match(transcriptionBlocker(free, 31 * 60) ?? "", /trop longue.*30 min/);
  assert.equal(transcriptionBlocker(free, 29 * 60), null); // 35 min restantes
  assert.match(transcriptionBlocker({ ...free, usedSeconds: 3000 }, 20 * 60) ?? "", /reste 10 min.*demande 20/);
  assert.match(transcriptionBlocker({ ...free, usedSeconds: 3600 }, 60) ?? "", /épuisées/);
  assert.match(transcriptionBlocker({ ...free, usedSeconds: 3600 }, 10) ?? "", /épuisées/, "plus rien : refusé même pour 10 s");
});
