# Clips Studio (ClipIA) — Préparer l'ouverture au public

Démarches avant d'ouvrir le site à de vrais utilisateurs, avec leurs coûts vérifiés le 10 novembre
2026 (à revérifier au moment d'agir) ; complété le 17/11. Rien n'est engagé : chaque dépense demande
l'accord du porteur. Claude n'est ni juriste ni comptable : faire valider les points juridiques et
fiscaux par un professionnel (CCI, expert-comptable, avocat).

## Ordre conseillé
1. Nom → 2. Statut juridique → 3. Domaine et e-mails → 4. Textes légaux → 5. IA en version payante → 6. Paiement → 7. Ouverture.
Le nom vient d'abord : il sert au domaine, aux e-mails, à la marque et aux textes légaux.

## 1. Nom et marque (INPI)
- Recherche à l'identique sur data.inpi.fr : gratuite. Recherche de similitudes par l'INPI : 50 €.
- Dépôt en ligne : 190 € pour 1 classe, + 40 € par classe ; protection 10 ans. Non remboursé en cas de refus.
- Classes probables : 9 (logiciel) et 42 (SaaS) → 230 €, à confirmer. Aide possible : « SME Fund » de l'UE (50 % remboursés, à demander AVANT le dépôt).
- Budget : ≈ 280 €. Le nom affiché se change dans un seul fichier (`src/config/product.ts`).

## 2. Statut juridique
- Micro-entreprise : création gratuite (guichet unique de l'INPI) ; cotisations proportionnelles au chiffre d'affaires (2026 : 21,2 % en BIC services ou 23,2 % en BNC + 0,2–0,3 %), donc 0 € sans revenus ; plafond 83 600 €/an ; compatible avec le statut étudiant (vérifier pour une bourse). Classement BIC ou BNC d'un SaaS à faire confirmer.
- Société (SASU, EURL) : plus protectrice, mais plusieurs centaines d'euros par an. Plus tard.

## 3. Domaine et envoi d'e-mails
- Domaine .fr ou .com : ≈ 10 à 15 €/an (après le choix du nom). Le site peut rester sur Cloudflare Pages gratuit.
- Service d'envoi relié au domaine pour les liens de connexion (l'e-mail intégré de Supabase est réservé aux tests) : Resend gratuit (3 000 e-mails/mois, 100/jour), puis 20 $/mois.

## 4. Textes légaux (obligatoires)
- Mentions légales (éditeur, hébergeurs Cloudflare et Supabase, contact).
- Politique de confidentialité (RGPD) : adresses e-mail, profil (pseudo, photo, biographie), historique des projets, relevés de performances, son envoyé à Groq, texte et images choisies envoyés à Google Gemini, durées de conservation, droits (dont suppression du compte, déjà possible depuis `/profil`), sous-traitants hors UE, région d'hébergement Supabase. La page Transparence (`/transparence`) sert de base.
- CGU / CGV avant tout paiement.
- Stockage dans le navigateur (préférences, historique, transcriptions) : vérifier les règles de la CNIL sur les traceurs.
- 0 € en les rédigeant soi-même à partir de modèles, ou quelques centaines d'euros avec un professionnel.
- Il n'existe encore aucune adresse de contact (l'aide du site n'en propose pas).

## 5. IA en version payante (obligatoire)
- Gemini payant obligatoire pour des utilisateurs de l'EEE (carte bancaire) ; sur l'offre gratuite, Google peut utiliser les contenus envoyés (texte et images de l'analyse visuelle). Coûts par fonction : `clipia-30-offres-et-couts.md`.
- Groq payant pour lever les limites : 0,04 $ par heure de son (0,111 $ en haute précision).
- Supabase Pro (25 $/mois) quand il y aura des utilisateurs réguliers (le gratuit se met en pause après une semaine sans activité).

## 6. Paiement (après le statut juridique)
- Prestataire qui gère TVA et factures : Lemon Squeezy ou Paddle (commission par vente). Y brancher Pro et Ultra (aujourd'hui activés à la main en base).
- **24/11 : Stripe (Billing + Connect) branché dans le code**, à la place de Lemon Squeezy / Paddle, pour pouvoir verser les commissions du programme créateur (validé le 24/11). Stripe ne gère pas la TVA à notre place (Stripe Tax en option, 0,5 %) ; en franchise de TVA, rien à collecter. Mise en place et points juridiques : `clipia-34-programme-createur.md`.

## 7. Ouverture (réglages techniques)
- ~~Retirer la non-indexation~~ : fait le 25/11/2026 (`public/robots.txt` ouvert avec le plan du site, ligne `X-Robots-Tag` retirée de `public/_headers`). Les écrans de travail gardent leur propre « noindex ».
- Ajouter l'adresse du domaine dans Supabase (Redirect URLs, secret `ALLOWED_ORIGINS`) et Cloudflare.
- Revoir les limites et quotas des offres (`clipia-30-offres-et-couts.md`) et le garde-fou de 30 analyses par compte sur 24 h.
- Ajouter un captcha (comptes gratuits multiples, comptes supprimés puis recréés).
- Rendre la CSP bloquante (`public/_headers`).
- Ajouter l'adresse de contact dans l'aide et les mentions légales.

## Budget de départ estimé
- Au lancement : ≈ 280 € (marque) + ≈ 12 €/an (domaine) ; micro-entreprise gratuite.
- Mensuel au début : 0 € possible (Cloudflare, Resend, Supabase gratuits) + IA à l'usage.
- Plus tard : Supabase Pro 25 $/mois, Resend Pro 20 $/mois selon la croissance.

Sources (consultées en octobre-novembre 2026) : tarifs INPI 2026 (legalplace.fr, weblex.fr), taux micro-entreprise 2026 (swim.legal), resend.com/pricing, tarifs Gemini (morphllm.com).
