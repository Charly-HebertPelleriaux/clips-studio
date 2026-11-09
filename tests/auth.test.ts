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
