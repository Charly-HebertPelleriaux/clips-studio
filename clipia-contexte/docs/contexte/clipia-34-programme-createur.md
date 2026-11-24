# Clips Studio (ClipIA) — Paiement Stripe et programme créateur

Écrit le 24 novembre 2026. Paiement des abonnements Pro et Ultra (Stripe) et programme créateur
(codes, réduction, commissions, versements par Stripe Connect). **Rien n'est actif tant que le
porteur n'a pas fait les étapes de mise en place** (`clipia-03-a-faire.md`) : sans elles, le site
marche exactement comme avant. Chiffres des offres : `clipia-30-offres-et-couts.md`.

## Point de départ (constaté dans le code le 24/11)
- **Aucun paiement n'existait** : offres activées à la main en base, aucune ligne Stripe, Paddle ou
  Lemon Squeezy. Le « parcours de paiement existant » demandé n'existait donc pas : il a été créé.
- Site 100 % statique (Cloudflare Pages), logique serveur dans les fonctions Supabase (Deno),
  base Supabase avec RLS, offres dans la table `plans`, offre du compte dans `profiles.plan`.
- Aucune administration : elle a été créée (`/admin`, comptes de la table `program_admins`).

## Choix d'architecture (et pourquoi)
- **Stripe Billing + Checkout** pour les abonnements : page de paiement hébergée par Stripe (la
  carte ne passe jamais par Clips Studio), mode test gratuit et immédiat, et c'est le seul
  prestataire qui permet ensuite de **verser** les commissions avec **Stripe Connect** (demandé).
  Lemon Squeezy / Paddle (prévus dans `clipia-41`) gèrent la TVA mais ne permettent pas de payer
  des créateurs depuis la plateforme selon nos règles (Ultra seulement, codes choisis, 12 mois) :
  écartés. **Validé par le porteur le 24/11.**
- **Stripe Connect Express** pour les versements : Stripe vérifie l'identité (KYC) et garde l'IBAN ;
  Clips Studio ne stocke que l'identifiant du compte (`acct_…`). Pas de système de paiement maison.
- **Aucune dépendance ajoutée** : appels à l'API Stripe par `fetch`, signature des webhooks vérifiée
  avec WebCrypto (`supabase/functions/_shared/stripe-core.ts`, testé). Version d'API figée
  (`2024-06-20`) pour que la forme des objets ne change pas sans nous.
- **La base décide de tout ce qui compte** : fonctions SQL `security definer`, tables fermées au site
  (RLS sans règle + droits retirés). Le site ne lit que des résumés par fonctions qui filtrent
  sur `auth.uid()`.
- **Interrupteur public** `NEXT_PUBLIC_BILLING_ENABLED` (site) + garde-fous serveur « argent réel »
  (`BILLING_LIVE_ENABLED`, `CREATOR_PAYOUTS_LIVE_ENABLED`) : avec une clé de production, rien ne
  se paie ni ne se verse tant que ces secrets ne valent pas `true`.

## Fichiers
- Migration `supabase/migrations/20261124180000_programme_createur.sql` : 16 tables, fonctions,
  droits ; suppression du compte refusée si un abonnement payant est actif (sinon Stripe
  continuerait à prélever).
- Essai SQL `supabase/tester-programme-createur.sql` : 51 vérifications dans un bloc annulé.
- Fonctions serveur : `billing` (paiement, espace client), `creator` (Connect, versements,
  approbation admin), `stripe-webhook` (événements Stripe) ; `_shared/stripe.ts`, `_shared/stripe-core.ts`.
- Site : `lib/creator-program.ts` (règles d'affichage), `lib/cloud-creator.ts` (appels),
  `components/billing/CheckoutDialog.tsx`, `components/creator/CreatorProgram.tsx` et
  `CreatorTerms.tsx`, `components/admin/CreatorAdmin.tsx`, `content/creator-terms.ts`,
  pages `/admin` et `/programme-createur/conditions`, Paramètres › Programme créateur (`#createur`)
  et › Offre et utilisation › Gérer mon abonnement, page Offres (bouton de paiement, `?code=`).
- Tests `tests/creator-program.test.ts` (15 tests).

## Règles du programme (réglages de départ validés le 24/11 ; modifiables dans `/admin`, tracés, jamais rétroactifs)
| Réglage | Valeur de départ |
| --- | --- |
| Réduction du nouveau client | 5 % pendant 12 mois (coupon Stripe `repeating`) |
| Commission | 15 % du HT encaissé après réduction, pendant 12 mois après le 1er paiement |
| Offres éligibles | Pro et Ultra (mensuel et annuel) |
| Période de sécurité | 30 jours (remboursements, contestations) |
| Seuil de versement | 50 € |
| Codes validés à la main / versements validés à la main | non / non |

- Seuls les comptes **Ultra** (ou développeur) créent un code : vérifié par la base. Un code par
  compte, 4 à 16 lettres ou chiffres, normalisé (`Léa-Clips` → `LEACLIPS`), définitif, unique.
  Refusés : nom du site, rôles officiels, mots promotionnels, codes réservés par l'admin.
- Ultra terminé → code « en pause » automatiquement (déclencheur sur `profiles`) ; Ultra repris →
  code réactivé. Commissions acquises et clients déjà apportés conservés.
- **Commande préparée par la base AVANT le paiement** (`billing_preparer_commande`) : prix lu dans
  `plans`, code vérifié, créateur, réduction et commission **figés sur la commande**. Le navigateur
  n'envoie que l'offre, la période et le texte du code.
- Refus : propre code (même compte ou même adresse e-mail normalisée, alias Gmail compris), client
  déjà rattaché, client ayant déjà payé un abonnement, déjà abonné, code inactif, offre non éligible.
- **Attribution** au premier paiement réel (`invoice.paid`, `subscription_create`) avec la commande
  du serveur : un seul créateur par client, pour toujours (index unique), jamais écrasée.
- **Commission** = `floor(base HT × taux)`, base HT = montant encaissé − taxe au prorata. Une
  commission par facture (index unique) ; renouvellements dans la fenêtre de 12 mois figée.
- **États** : en attente → validée (après 30 j, sauf « à vérifier ») → disponible (compte Connect
  vérifié) → versée ; annulée (remboursement total, contestation, refus admin).
- **Remboursements / contestations** : montants cumulés relus chez Stripe → recalcul. Pas encore
  versée : montant réduit ou annulé. Déjà versée : ligne de régularisation négative déduite des
  versements suivants. Contestation gagnée : la commission reprend.
- **Versements** : sur demande dès le seuil ; la base réserve les lignes sous verrou (un seul
  versement en cours), la fonction `creator` fait un virement Stripe (`transfer`) avec clé
  d'idempotence et `transfer_group` (jamais deux virements) ; échec → commissions de nouveau
  disponibles. Frais Connect à la charge de Clips Studio.

## Sécurité et fraude
- Webhooks : signature vérifiée (2 secrets : compte et Connect), refus des messages de plus de 5 min,
  objet **relu chez Stripe** (montants à jour), événement appliqué **une seule fois** dans la même
  transaction que ses effets (`stripe_events`), mode test/production séparés.
- Signaux automatiques (sans sanction) : carte du créateur utilisée par le « nouveau » client,
  carte déjà vue sur un autre compte payant, même adresse IP (empreinte salée), plus de 20 clients
  en 24 h, contestation bancaire. Signal grave → commission « en vérification » et versement soumis à
  l'admin. L'admin accepte/refuse, suspend les versements, désactive un code ; tout est tracé.
- Limites : vérification de code 60/h, aperçu 20/h, création 10/h, paiement avec code 20/h,
  demandes de versement 5/h (en base, toutes instances) + limites par minute des fonctions.
- Journal `program_audit` et grand livre : ni modification ni suppression possibles (déclencheurs).
- Confidentialité : un créateur ne voit jamais l'identité de ses clients (offre et montant seulement).

## Viabilité économique (calcul du 24/11, script dans la conversation)
Hypothèses : frais Stripe 1,5 % + 0,25 € + Billing 0,7 % ; Connect ≈ 2 € par mois de versement +
0,25 % + 0,10 € par versement (amorti sur 50 €) ; cotisations micro-entreprise 23,2 % du CA
(non déductibles : la commission ne les réduit pas) ; IA typique = 50 % du quota, pire cas = quota
plein avec analyse visuelle et recherches IA. Marge mensuelle par abonné :

| Cas | Sans code | Avec code (12 premiers mois) |
| --- | --- | --- |
| Ultra mensuel, franchise TVA, typique | 17,31 € | 11,91 € |
| Ultra mensuel, TVA 20 %, typique | 13,60 € | 9,11 € |
| Ultra annuel, TVA 20 %, typique | 10,84 € | 7,10 € |
| Pro mensuel, TVA 20 %, typique | 6,89 € | 5,03 € |
| Ultra annuel, TVA 20 %, **pire cas** | −3,98 € | −7,73 € |

- Viable en usage normal : un client apporté reste rentable dès le 1er mois ; coût d'acquisition
  ≈ 4,50 €/mois pendant 12 mois pour un Ultra mensuel (≈ 54 €), puis marge pleine.
- **Le pire cas Ultra était déjà négatif avant le programme** (analyse visuelle + recherches IA au
  maximum) : le programme l'aggrave de ≈ 3,7 €/mois. À traiter dans les quotas Ultra
  (`clipia-30`), pas dans le programme. Pistes : commission 10 %, réduction sur 1 mois seulement,
  ou offres éligibles limitées à Ultra mensuel (réglables dans `/admin` sans toucher au code).

## Points juridiques et fiscaux (France, vérifiés en ligne le 24/11 ; à faire valider)
- **Structure obligatoire avant tout paiement réel** (micro-entreprise au minimum) : Stripe exige
  une entreprise pour activer le compte et Connect ; CGV et mentions légales nécessaires.
- **Influence commerciale** (loi n° 2023-451 du 9 juin 2023) : les créateurs doivent signaler le
  caractère commercial (« Publicité » / « Collaboration commerciale ») ; **contrat écrit obligatoire
  au-delà de 1 000 € HT par an et par créateur** depuis le 1er janvier 2026 (décret de novembre
  2025) — les conditions du programme jouent ce rôle mais leur contenu obligatoire doit être
  vérifié par un avocat.
- **DAS2** : commissions de plus de **2 400 € TTC par an et par bénéficiaire** à déclarer (seuil
  relevé depuis 2024 ; micro-entrepreneurs concernés). L'admin donne les totaux par créateur ;
  l'identité exacte est chez Stripe.
- **TVA** : en franchise (micro-entreprise), aucune TVA facturée (mention « TVA non applicable,
  art. 293 B du CGI » sur les factures) ; au-delà, activer Stripe Tax (`STRIPE_AUTOMATIC_TAX`,
  0,5 %/transaction) — les prix restent affichés TTC. Commissions proposées « toutes taxes
  comprises » (le créateur gère ses obligations) : choix du porteur (24/11), à confirmer avec un
  expert-comptable avant l'ouverture (alternative : autofacturation avec mandat).
- **Revenus des créateurs** : imposables ; activité régulière = statut professionnel. Programme
  réservé aux majeurs (Stripe vérifie l'âge).
- **RGPD** : nouveau traitement (affiliation, prévention de la fraude) à ajouter à la politique de
  confidentialité et à la page Transparence ; conservation 10 ans des données comptables.
- Les revenus ne sont jamais présentés comme garantis (page, conditions).

## Limites connues
- Code non modifiable par le créateur (évite la revente et le détournement d'un nom) ; un créateur
  qui veut en changer doit passer par l'admin (désactiver, puis réserver l'ancien).
- Comptes Connect créés en France (`country: FR`) ; un créateur hors de France demandera une
  adaptation.
- Paiement des abonnements en euros seulement ; changements de formule via l'espace client Stripe
  (à configurer dans le tableau de bord Stripe).
- Le solde de la plateforme Stripe doit couvrir les virements (en test : carte 4000 0000 0000 0077,
  qui crédite le solde immédiatement).
