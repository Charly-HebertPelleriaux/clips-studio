# Clips Studio (ClipIA) — À faire (porteur)

Liste unique des actions en attente, mise à jour le 17 novembre 2026 (soir). Elle remplace les
sections « À faire » qui étaient dispersées dans les docs de fonctionnalité. Cocher (ou demander à
Claude de retirer) chaque ligne faite.

**Code** : tout est enregistré et envoyé sur GitHub (commit du 17/11, 18 h 12). Les lignes
« sauvegarder.sh » des anciens docs sont donc faites. **Base Supabase** : Claude ne peut pas voir
quelles migrations ont été lancées ; celles marquées « à confirmer » ont peut-être déjà été faites
(le 17/11 vers 14 h, la migration de la recherche IA a été tentée, et a révélé que celle du 15/11
manquait). Toutes les migrations se relancent sans danger : en cas de doute, les relancer dans l'ordre.

## 0 quindecies. Audit des projets concurrents (1/12)
1. Essai dans le studio connecté : onglet Exportation › « Image de couverture » → un JPEG 1080 × 1920 se télécharge (visage expressif, accroche, logo du Brand Kit s'il y en a un).
2. Essai sur une interview : un clip qui finissait sur la question suivante de l'intervieweur doit maintenant s'arrêter avant elle (nouvelle analyse nécessaire). Sous-titres d'un nouveau clip : aucune page ne finit sur « de », « la », « à ».
3. Décider : export accéléré (1,1× à 1,5×) et correction des sources sombres, proposés mais non intégrés (`clipia-43-audit-concurrents.md`).
4. `npm test`, puis `bash scripts/sauvegarder.sh "Audit des concurrents : bornes, sous-titres, couverture"`. Aucun déploiement de fonction serveur.

## 0 quaterdecies. Audit SupoClip : bornes et bandes noires (29/11)
1. Essai : analyser une vidéo parlée où une question est suivie de sa réponse ; le clip doit finir sur la réponse. Importer un extrait de film (bandes noires en haut et en bas) : le studio ne doit plus montrer de bandes (les montages existants sont recalculés une fois, moteur 20).
2. Essai de la partie à analyser : sur une vidéo parlée longue, accueil › « Toute la vidéo » sous son nom → Début 10:00, Fin 20:00 → Analyser. Les clips doivent tous être entre 10:00 et 20:00, Résultats affiche « Partie analysée », et Profil n'a décompté que 10 minutes.
3. `npm test`, puis `bash scripts/sauvegarder.sh "Audit SupoClip : bornes, bandes noires, partie à analyser"`. Aucun déploiement de fonction serveur.

## 0 terdecies. Réflexion, durées max, partage, voix (26/11, soir)
1. SQL Editor : `supabase/migrations/20261126090000_duree_max_pro_ultra.sql` (dernière ligne : pro 90, ultra 180). Sans elle, la base garde les anciennes durées (3 h / 3 h 30).
2. `bash scripts/deployer-fonctions.sh` (`analyze` et `vision` acceptent « Analyse approfondie » ; `analyze` écrit les textes de publication sans description). Peut se faire en même temps que la ligne 3 de « 0 undecies ».
3. Essais : studio › onglet Son › Améliorer la voix, lancer la lecture (le son traité doit s'entendre, sans décalage) ; exporter un clip : la fenêtre de partage s'ouvre ; sur ordinateur, « Télécharger et ouvrir TikTok » ; reprendre un projet depuis l'historique : la page Résultats s'ouvre.
4. `npm test`, puis `bash scripts/sauvegarder.sh "Réflexion, saisie vocale, studio en onglets, partage"` (une seule sauvegarde enregistre aussi « 0 undecies » et « 0 duodecies »).

## 0 duodecies. Analyse des vidéos longues en tranches (26/11)
1. ~~Déployer `analyze`~~ : fait le 26/11 (version 31).
2. Relancer la vidéo de 31 min : dans les journaux de `analyze`, une ligne « analyze tranches 4 … → retenus » doit apparaître, en moins de 130 s.
3. `npm test`, puis `bash scripts/sauvegarder.sh "Analyse des vidéos longues en tranches"`.

## 0 undecies. Accroche : placement et cas sans accroche (26/11)
1. Essayer dans le studio sur un vrai live (Gameplay, Screen Share, clip qui change souvent de cadrage) : l'accroche doit rester fixe, sur la jonction, ou être masquée avec l'explication dans l'onglet Texte.
2. `npm test`, puis `bash scripts/sauvegarder.sh "Accroche : placement intelligent et cas sans accroche"`.
3. `bash scripts/deployer-fonctions.sh` (seule `analyze` change : l'IA peut dire qu'une accroche n'apporte rien). Sans ce déploiement, tout le reste marche ; l'IA propose simplement toujours une accroche.

## 0 decies. Corrections de l'audit (25/11)
Code enregistré. Côté Supabase, deux actions (gratuites) pour qu'elles prennent effet :
1. SQL Editor : `supabase/migrations/20261125090000_broll_reservation.sql` (dernière ligne : `executable_par_le_site = false`).
2. `bash scripts/deployer-fonctions.sh` (analyze, search, broll et vision changent). **Dans cet ordre** : la nouvelle fonction broll a besoin de la migration.

## 0 nonies. Paiement Stripe et programme créateur (24/11) — pas encore enregistré
Détail : `clipia-34-programme-createur.md`. Tout se fait en **mode test Stripe** (gratuit, sans carte
bancaire, aucun argent réel). Tant que ces étapes ne sont pas faites, le site reste comme avant.
1. `npm test`, puis `bash scripts/sauvegarder.sh "Paiement Stripe et programme créateur"` (le site publié ne change pas : l'interrupteur est éteint).
2. SQL Editor : `supabase/migrations/20261124180000_programme_createur.sql` (dernières lignes : 16 tables, `rls_active = true`, `regles = 0`).
3. SQL Editor : `supabase/tester-programme-createur.sql` → 51 lignes « OK » (rien n'est gardé).
4. SQL Editor, avec TON adresse (dans l'éditeur seulement, pas dans un fichier) : `insert into public.program_admins (user_id) select id from auth.users where email = 'ton.adresse@…';` → lien « Administration » dans le menu du compte.
5. Créer un compte Stripe (dashboard.stripe.com, gratuit) et rester en **mode test**. Developers › API keys : copier la clé secrète **de test** (`sk_test_…`) dans Supabase › Edge Functions › Secrets sous `STRIPE_SECRET_KEY` (jamais dans le chat ni dans un fichier).
6. Stripe (test) › Connect › « Get started » : choisir « Plateforme », comptes Express (gratuit en test).
7. Stripe (test) › Settings › Billing › Customer portal : activer le lien de test et autoriser résiliation, changement de carte, factures (et changement de formule si voulu).
8. `bash scripts/deployer-fonctions.sh` (envoie aussi `billing`, `creator`, `stripe-webhook`).
9. Stripe (test) › Developers › Webhooks › « Add endpoint » : adresse `https://<projet>.supabase.co/functions/v1/stripe-webhook`, événements `checkout.session.completed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `charge.refund.updated`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `transfer.created`, `transfer.reversed`. Copier le « Signing secret » (`whsec_…`) dans le secret `STRIPE_WEBHOOK_SECRET`. Puis un 2e point de terminaison, même adresse, « Events on Connected accounts », événement `account.updated` → secret `STRIPE_CONNECT_WEBHOOK_SECRET`.
10. `.env.local` : ajouter `NEXT_PUBLIC_BILLING_ENABLED=true` (sur ton PC seulement), relancer `npm run dev`.
11. Essais (compte A en Ultra, compte B gratuit, dans deux navigateurs) : A crée son code (Paramètres › Programme créateur) ; B ouvre `/offres?code=…`, choisit Ultra, voit −5 %, paie avec la carte de test `4242 4242 4242 4242` → B passe Ultra, A voit une vente « En attente ». Rembourser dans Stripe → commission annulée. Rejouer un événement (Stripe › Webhooks › Resend) → aucune double commission. Admin : réduire la période de sécurité à 0 jour, A configure ses versements (données de test Stripe), paie une fois avec la carte `4000 0000 0000 0077` (crédite le solde de test), demande un versement.
12. **Avant tout argent réel** : statut juridique (micro-entreprise), activation du compte Stripe, CGV, mentions légales, conditions du programme relues par un professionnel (identité de l'éditeur à compléter), politique de confidentialité et page Transparence (« Aucun paiement n'est encore possible » à retirer), puis clé `sk_live_…` avec `BILLING_LIVE_ENABLED=true` et `CREATOR_PAYOUTS_LIVE_ENABLED=true`, et `NEXT_PUBLIC_BILLING_ENABLED=true` dans Cloudflare.

## 0. À vérifier connecté (enregistré le 17/11 sans cette vérification)
1. Accueil : importer une vidéo, écrire une consigne, lancer l'analyse ; importer un vrai lien MEGA (parcours non essayés par Claude, faute de compte dans son navigateur de test).
2. Paramètres › Compte et Offre et utilisation.

## 0 ter. Préférences de montage, étape 1 (18/11) — pas encore enregistrée
1. SQL Editor : `supabase/migrations/20261118090000_preferences_montage.sql` (aucun prérequis ; dernière ligne : `rls_active = true`, `regles = 3`).
2. Essai connecté : changer une préférence (bouton **Préférences** de l'accueil), recharger la page, se déconnecter puis se reconnecter : elle est gardée. Ajouter une vidéo, onglet **Cette vidéo**, changer un réglage : les préférences générales ne bougent pas, et les clips de cette vidéo suivent le réglage.
3. `bash scripts/sauvegarder.sh "Préférences de montage : étape 1"`.

## 0 quater. Préférences de montage, étape 2 : cadrage (18/11) — pas encore enregistrée
1. Essai, connecté : **Préférences › Cadrage**, exclure un style puis analyser une vidéo de podcast à deux (ou trois, quatre) personnes : le style exclu n'apparaît jamais ; en automatique, Split / Three / Four sont proposés quand le plan montre ces personnes. Vérifier l'aperçu et l'export d'un clip en Split.
2. Les montages automatiques déjà faits sont recalculés une fois (moteur 16) à l'ouverture du projet.
3. `bash scripts/sauvegarder.sh "Préférences de montage : étape 2 (cadrage)"`.

## 0 quinquies. Préférences de montage, étape 3 : audio (22/11) — pas encore enregistrée
1. **Écouter** : studio › onglet Son › Améliorer la voix › Réglages › Écouter avant / après, sur une vidéo bruyante (ventilation, vent). Puis décider : le garder désactivé par défaut, ou l'activer par défaut (Légère) ?
2. `bash scripts/sauvegarder.sh "Préférences de montage : étape 3 (audio)"`.
3. Ensuite, le dossier `en-attente/ameliorer-la-voix/` peut être supprimé (tout est intégré et dans Git).

## 0 septies. Préférences de montage, étape 4 : analyse IA (24/11) — pas encore enregistrée
1. `bash scripts/deployer-fonctions.sh` : la fonction `analyze` reçoit maintenant les préférences IA. Sans redéploiement, le site marche comme avant (l'ancienne fonction ignore le champ `hints`), mais seules la durée et le retrait des émojis s'appliquent.
2. Essai connecté : Préférences › IA, choisir Courts + Dynamique + un format + un ton + sans émoji ; analyser une vidéo parlée : clips de 15 à 30 s, accroches sans émoji, ton visible dans la première accroche. Puis changer le rythme : Résultats propose « Relancer avec mes préférences ».
3. Essayer « Très longs (45–90 s) » jusqu'à l'export (première fois que des clips dépassent 45 s).

## 0 octies. Brand Kit, étape 5a (24/11) — pas encore enregistrée
1. SQL Editor : `supabase/migrations/20261124120000_brand_kit.sql` (aucun prérequis ; dernière ligne : `rls_active = true`, `regles = 4`). Sans elle, le Brand Kit marche mais reste dans le navigateur.
2. Essai connecté : Préférences › Brand Kit, créer une identité avec ton logo ; la retrouver sur un autre navigateur (ou après déconnexion / reconnexion) ; ouvrir un projet : logo dans l'aperçu du studio et de Résultats, puis exporter un clip. Essayer aussi « Cette vidéo » › une autre identité ou « Aucune ».
3. Valider la place du logo (tailles Petit / Moyen / Grand, marges, coins du bas avec les sous-titres).
4. **Étape 5b** (police, couleurs, filigrane) : sur un vrai projet, choisir une police et une couleur principale, activer le filigrane avec ton @pseudo ; vérifier l'aperçu du studio (et le déplacement de l'accroche à la souris : le cadre doit coller au texte), puis exporter. Valider la liste des 8 polices et la place du filigrane.
5. **Étape 5c** (cartons) : activer la conclusion (et, si voulu, l'introduction), exporter un clip et le lire sur ton téléphone puis le publier en brouillon sur TikTok (vidéo un peu plus longue, silence pendant les cartons). Valider l'aspect et la durée par défaut (1,5 s).

## 0 sexies. Cadrage : huit styles et personne qui parle, moteurs 17 et 18 (24/11) — pas encore enregistré
1. Essai connecté, dans le studio : sur un live avec webcam, choisir Screen Share puis Gameplay pour un plan (aperçu et export) ; sur un podcast à 2 ou 3 personnes, vérifier que Split / Three sont proposés et que Four est grisé avec sa raison.
2. **Une vraie vidéo à plusieurs personnes** à ajouter aux vidéos d'essai (`public/samples/`) : aucune n'en montre, Deux / Trois / Quatre ne sont vérifiés que par les tests.
3. Valider les proportions : Gameplay 35 % webcam / 65 % jeu ; Screen Share 55 % écran / 45 % personne (`SPLIT_SHARE`, `SCREEN_CAM_SHARE` dans `src/lib/montage/geometry.ts`), et le nom « Square ».
4. Les montages automatiques déjà faits sont recalculés une fois (moteur 18) à l'ouverture du projet.
5. **Personne qui parle** (moteur 18, fait le 24/11) : sur un vrai podcast à deux, Préférences › Cadrage › Fill préféré, puis vérifier que le plein écran passe sur celle qui parle (coupe nette) et ne saute pas sur un « hm ». Si le repérage se trompe : seuils `talkMotion` et `talkLead` dans `src/lib/montage/people.ts`.
6. `bash scripts/sauvegarder.sh "Cadrage : huit styles et personne qui parle (moteur 18)"`.

## 0 bis. B-Roll automatiques, étape 4 (18/11) — pas encore enregistrée
1. Si ce n'est pas déjà fait depuis l'étape 3 : SQL Editor → relancer `supabase/migrations/20261117230000_broll.sql` (dernière ligne : `colonne_clips = true`), vérifier le secret `PIXABAY_API_KEY`, puis `bash scripts/deployer-fonctions.sh`.
2. Essai complet, connecté (Pro, Ultra ou développeur) : option activée, vidéo de podcast ou de narration, B-Roll visibles dans l'aperçu du studio, puis **exporter** un clip et vérifier les B-Roll dans le fichier.
3. Relever le coût réel dans Supabase › Edge Functions › broll › Logs (ligne « broll … coût $ »).
4. `bash scripts/sauvegarder.sh "B-Roll automatiques : étape 4 (export)"`.

## A. Maintenant : finir le rangement du dossier (17/11)
1. Git Bash, dans `clips-studio` : `bash ranger-le-dossier.sh --essai` (montre ce qui sera fait), puis `bash ranger-le-dossier.sh` (range, vérifie les types et les tests, puis se retire ; compte rendu dans `logs/rangement-2026-11-17.txt`).
2. `bash scripts/sauvegarder.sh "Rangement du dossier"`.

## B. Supabase (dans cet ordre)
1. SQL Editor — migrations, une par une (à confirmer pour chacune) :
   - `20261115120000_offres_gratuit_pro_ultra.sql` (offres Gratuit/Pro/Ultra, réservations sous verrou ; **prérequis** des suivantes)
   - `20261117090000_performances.sql` (table `clip_performances`)
   - `20261117150000_recherche_ia.sql` (s'arrête avec un message clair si la précédente des offres manque)
   - `20261117180000_analyse_visuelle.sql`
   - `20261117200000_profil.sql`
2. Storage › `modeles` › Upload : `public/models/realesr-general-x4v3.f16.bin` (sans lui, Pro/Ultra ont la netteté HD à la place de l'IA).
3. `bash scripts/deployer-fonctions.sh` (envoie les 4 fonctions : `transcribe`, `analyze`, `search`, `vision`).
4. SQL Editor : `supabase/verifier-rls.sql` → les 27 lignes « OK ».
5. `bash scripts/tester-protection.sh` → code 403 pour chaque fonction appelée depuis un site inconnu.

## C. Essais dans le studio connecté (`npm run dev`, compte développeur)
Fonctions jamais vérifiées par le porteur sur une vraie vidéo :
- **Parcours complet** sur une vraie vidéo parlée longue ; puis Safari/iPhone et Android.
- **Montage intelligent** : nouveau panneau (vignettes, cadrages, boutons du 14/11 au soir) ; vidéo « JE RÉAGIS À VOS FONDS D'ÉCRAN BIZARRES ».
- **Sous-titres viraux** et couleur du karaoké avec la police TikTok Sans.
- **Export SRT** : clic dans le studio et import dans un logiciel de montage (Premiere, CapCut, DaVinci).
- **Prises ratées** sur une vidéo avec de vraies prises ratées.
- **Volume harmonisé** : export réel dans Chrome et écoute de l'aperçu.
- **Amélioration de la qualité** : interrupteur, diagnostic, comparaison avant/après, export.
- **Réactions visibles** : ajuster les seuils avec `/diagnostic` › « Réactions visibles » ; mesurer le temps réel (≈ 30 s au plus prévu).
- **Recherche IA** : sur une vidéo déjà analysée ; regarder les jetons dans Supabase › Edge Functions › search › Logs.
- **Analyse visuelle** : l'activer (accueil ou Paramètres › Montage), analyser une vidéo, puis `/diagnostic` › banc avant/après sur 2 vidéos par catégorie (podcast, gaming, live, interview, éducatif) ; coûts réels avec `supabase/couts-vision.sql`.
- **Performances** et **Profil** : aspect des pages, saisie, enregistrement.
- **Clavier** (audit du 16/11) : Studio (clic sur la timeline puis Espace ; clic sur l'aperçu ; ←/→ après un clic sur Lecture), Résultats (lancer deux aperçus), connexion (Tab, Échap), Paramètres › Compte › Effacer (double clic).
- **Partage depuis un téléphone** (adresse https du site de test) : liste détaillée dans `clipia-25-partage-telephone.md`. En profiter pour vérifier si l'**export marche dans Safari** (l'aide dit le contraire, jamais vérifié).
- Mesurer les jetons réels de Gemini dans Google AI Studio après quelques analyses (les coûts des offres reposent sur des hypothèses).

## D. Décisions à prendre
Liste dans `clipia-02-decisions-et-methode.md` › Questions ouvertes. La plus urgente : intégrer ou non
« Améliorer la voix » (paquet dans `en-attente/ameliorer-la-voix/`, à fusionner par Claude : ne pas le
copier tel quel, voir `clipia-23-ameliorer-la-voix.md`).

## E. Plus tard
- Rendre la CSP bloquante (`public/_headers`) quand la console n'affiche plus d'écart.
- Nettoyer le projet Google Cloud `clips-studio` de l'API YouTube (plus utilisée), si souhaité.
- Avant l'ouverture au public : `clipia-41-ouverture-au-public.md` (nom, statut, textes légaux, Gemini payant, e-mails, captcha, paiement).
