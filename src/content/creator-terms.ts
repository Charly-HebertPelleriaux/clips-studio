/**
 * Conditions du programme créateur (page /programme-createur/conditions), en français et en anglais.
 *
 * PROJET rédigé le 24 novembre 2026 à partir du fonctionnement réel du code (migration
 * 20261124180000_programme_createur.sql). À FAIRE RELIRE par un professionnel (avocat,
 * expert-comptable) avant toute ouverture au public, et à compléter : identité de l'éditeur.
 * Les chiffres (réduction, commission, durées, seuil) ne sont pas recopiés : ils viennent de la
 * base (programme_conditions), pour rester toujours exacts.
 *
 * Changer le fond de ces conditions = changer terms_version dans l'administration : les nouveaux
 * créateurs acceptent alors la nouvelle version ; les conditions financières déjà figées ne bougent pas.
 */
import type { UiLanguage } from "@/i18n";

export interface TermsValues {
  discount: string;
  discountMonths: number;
  commission: string;
  commissionMonths: number;
  holdDays: number;
  payoutMin: string;
  version: string;
}

export interface TermsSection {
  h: string;
  p: string[];
}

export const termsUpdated: Record<UiLanguage, string> = { fr: "Version du 24 novembre 2026", en: "Version of 24 November 2026" };

export function creatorTerms(lang: UiLanguage, v: TermsValues): TermsSection[] {
  return lang === "en" ? en(v) : fr(v);
}

function fr(v: TermsValues): TermsSection[] {
  return [
    {
      h: "1. Objet",
      p: [
        "Le programme créateur permet aux abonnés Ultra de Clips Studio de recommander le service avec un code personnel. Les nouveaux clients qui utilisent ce code obtiennent une réduction ; le créateur perçoit une commission sur les sommes réellement encaissées grâce à eux.",
        "Ces conditions forment le contrat entre le créateur et l'éditeur de Clips Studio. Elles complètent les conditions générales d'utilisation du site.",
        "Éditeur : [identité, statut, numéro SIREN et adresse à compléter avant l'ouverture du programme].",
      ],
    },
    {
      h: "2. Qui peut participer",
      p: [
        "Il faut être majeur, avoir un abonnement Ultra actif au moment de la création du code et accepter ces conditions. Le statut Ultra est vérifié par nos serveurs, pas par votre navigateur.",
        "Pour recevoir des versements, le créateur ouvre un compte de versement auprès de Stripe, notre prestataire de paiement, qui vérifie son identité et ses coordonnées bancaires. Clips Studio n'a jamais accès à ces coordonnées.",
      ],
    },
    {
      h: "3. Le code créateur",
      p: [
        "Chaque créateur choisit un seul code, de 4 à 16 lettres ou chiffres, unique et définitif. Sont refusés : le nom du site, les rôles officiels (administrateur, support…), les mots promotionnels génériques et les codes déjà pris ou réservés.",
        "Le créateur ne doit pas choisir un code reprenant une marque, un nom ou un pseudonyme sur lequel il n'a pas de droit, ni un code trompeur. L'éditeur peut désactiver un code qui ne respecte pas ces règles, après vérification.",
        "Si l'abonnement Ultra du créateur prend fin, le code est mis en pause : il n'accepte plus de nouveaux clients. Les commissions acquises et celles des clients déjà apportés restent dues. Le code reprend automatiquement si l'abonnement Ultra reprend.",
      ],
    },
    {
      h: "4. Avantage pour les nouveaux clients",
      p: [
        `Le code donne ${v.discount} de réduction pendant ${v.discountMonths} mois sur un abonnement éligible, aux nouveaux clients seulement : comptes n'ayant jamais payé d'abonnement Clips Studio et pas encore rattachés à un créateur.`,
        "Un seul code par commande et par client. Un créateur ne peut pas utiliser son propre code. La réduction est vérifiée et appliquée par nos serveurs au moment du paiement.",
      ],
    },
    {
      h: "5. Attribution",
      p: [
        "Un client est rattaché au créateur lorsqu'il paie son premier abonnement éligible avec le code. Ce rattachement est définitif : il ne change ni avec un autre navigateur, ni avec une nouvelle connexion, ni avec un autre code.",
        "Le lien de partage préremplit simplement le code ; seul un paiement fait avec le code crée le rattachement.",
      ],
    },
    {
      h: "6. Commission",
      p: [
        `Le créateur perçoit ${v.commission} du montant hors taxes réellement encaissé, après réduction, sur chaque paiement du client apporté pendant les ${v.commissionMonths} mois qui suivent son premier paiement, renouvellements et changements de formule compris.`,
        "Aucune commission n'est due sur une somme non encaissée : paiement échoué, période gratuite, avoir, remboursement ou contestation bancaire. Les montants sont arrondis au centime inférieur.",
        "Le taux et la durée sont fixés au moment où le client est apporté : un changement ultérieur des conditions ne modifie jamais rétroactivement une commission.",
        "Les commissions s'entendent toutes taxes éventuelles comprises : le créateur reste seul responsable de ses propres obligations fiscales et sociales.",
      ],
    },
    {
      h: "7. Validation et disponibilité",
      p: [
        `Chaque commission reste en attente pendant ${v.holdDays} jours après le paiement (période de sécurité), puis elle est validée. Elle devient disponible au versement dès que le compte de versement du créateur est vérifié par Stripe.`,
        "En cas de remboursement ou de contestation, la commission est recalculée ou annulée. Si elle a déjà été versée, la différence est déduite des commissions suivantes (régularisation).",
      ],
    },
    {
      h: "8. Versements",
      p: [
        `Le créateur peut demander un versement dès ${v.payoutMin} disponibles. Le virement est effectué par Stripe vers son compte bancaire ; les frais de versement sont à la charge de l'éditeur. Un historique complet est consultable dans Paramètres › Programme créateur.`,
        "Un versement refusé par Stripe ne fait perdre aucune commission : elles redeviennent disponibles. Certains versements peuvent être vérifiés manuellement avant d'être effectués.",
      ],
    },
    {
      h: "9. Engagements du créateur",
      p: [
        "Le créateur présente Clips Studio de façon loyale, sans promesse inexacte, et signale clairement le caractère commercial de ses contenus, par exemple avec la mention « Publicité » ou « Collaboration commerciale », comme l'exige la loi n° 2023-451 du 9 juin 2023 sur l'influence commerciale.",
        "Sont interdits : utiliser son propre code ou celui d'un proche pour soi, créer plusieurs comptes, envoyer des messages non sollicités, acheter des annonces sur le nom Clips Studio, publier le code sur des sites de codes promotionnels en le présentant comme officiel, et toute manœuvre visant à obtenir une commission sans vraie recommandation.",
      ],
    },
    {
      h: "10. Prévention de la fraude et suspension",
      p: [
        "Nos serveurs repèrent automatiquement certains signaux (même carte bancaire, comptes liés, afflux inhabituel). Un signal place la commission concernée en vérification ; il n'entraîne jamais seul une sanction.",
        "Après vérification par l'équipe, l'éditeur peut refuser une commission obtenue de façon irrégulière, suspendre les versements pendant l'examen, désactiver un code ou exclure un créateur. Le créateur peut présenter ses explications avant toute décision définitive.",
      ],
    },
    {
      h: "11. Fiscalité et déclarations",
      p: [
        "Les commissions sont des revenus que le créateur doit déclarer. Une activité régulière peut nécessiter un statut professionnel (par exemple micro-entrepreneur). L'éditeur peut être tenu de déclarer aux autorités fiscales les sommes versées (déclaration des honoraires et commissions) et demander pour cela les informations nécessaires.",
      ],
    },
    {
      h: "12. Données personnelles",
      p: [
        "Pour le programme, l'éditeur traite : le code, les montants des ventes et des commissions, l'état du compte de versement, et des empreintes techniques (adresse IP salée, empreinte de carte fournie par Stripe) servant uniquement à prévenir la fraude. Le créateur ne voit jamais l'identité de ses clients : seulement l'offre et le montant de chaque vente.",
        "Les données financières sont conservées dix ans (obligations comptables). L'identité et les coordonnées bancaires sont traitées par Stripe selon sa propre politique de confidentialité.",
      ],
    },
    {
      h: "13. Modification et fin",
      p: [
        "L'éditeur peut modifier ces conditions ; la nouvelle version s'applique aux nouveaux clients apportés après son acceptation, jamais rétroactivement. Le créateur peut quitter le programme à tout moment en demandant la désactivation de son code.",
        "En cas de fin du programme ou d'exclusion pour un motif autre que la fraude, les commissions acquises restent versées selon ces conditions.",
      ],
    },
    {
      h: "14. Revenus non garantis",
      p: ["Le programme ne garantit aucun revenu : les commissions dépendent uniquement des abonnements réellement payés et conservés par les clients apportés."],
    },
    {
      h: "15. Droit applicable",
      p: ["Ces conditions sont soumises au droit français. En cas de désaccord, une solution amiable est recherchée en priorité."],
    },
  ];
}

function en(v: TermsValues): TermsSection[] {
  return [
    {
      h: "1. Purpose",
      p: [
        "The creator program lets Clips Studio Ultra subscribers recommend the service with a personal code. New customers who use the code get a discount; the creator earns a commission on the amounts actually collected thanks to them.",
        "These terms form the contract between the creator and the publisher of Clips Studio. They supplement the site's general terms of use. The French version prevails.",
        "Publisher: [identity, legal status, SIREN number and address to be completed before the program opens].",
      ],
    },
    {
      h: "2. Who can take part",
      p: [
        "You must be an adult, have an active Ultra subscription when creating the code and accept these terms. Ultra status is checked by our servers, not by your browser.",
        "To receive payouts, the creator opens a payout account with Stripe, our payment provider, which verifies their identity and bank details. Clips Studio never has access to those details.",
      ],
    },
    {
      h: "3. The creator code",
      p: [
        "Each creator chooses a single code, 4 to 16 letters or digits, unique and permanent. Refused: the site's name, official roles (admin, support…), generic promotional words and codes already taken or reserved.",
        "Creators must not use a brand, name or alias they have no rights to, nor a misleading code. The publisher may disable a code that breaks these rules, after review.",
        "If the creator's Ultra subscription ends, the code is paused: it no longer accepts new customers. Commissions earned and those of customers already referred are still owed. The code resumes automatically if the Ultra subscription resumes.",
      ],
    },
    {
      h: "4. Benefit for new customers",
      p: [
        `The code gives ${v.discount} off for ${v.discountMonths} months on an eligible subscription, to new customers only: accounts that have never paid for a Clips Studio subscription and are not yet linked to a creator.`,
        "One code per order and per customer. Creators can't use their own code. The discount is checked and applied by our servers at payment.",
      ],
    },
    {
      h: "5. Attribution",
      p: [
        "A customer is linked to the creator when they pay their first eligible subscription with the code. This link is permanent: it doesn't change with another browser, a new sign-in or another code.",
        "The share link only pre-fills the code; only a payment made with the code creates the link.",
      ],
    },
    {
      h: "6. Commission",
      p: [
        `The creator earns ${v.commission} of the amount actually collected, excluding tax and after discount, on each payment made by the referred customer during the ${v.commissionMonths} months following their first payment, renewals and plan changes included.`,
        "No commission is due on money not collected: failed payment, free period, credit, refund or chargeback. Amounts are rounded down to the cent.",
        "The rate and duration are fixed when the customer is referred: later changes to the terms never apply retroactively.",
        "Commissions are inclusive of any taxes: creators remain solely responsible for their own tax and social obligations.",
      ],
    },
    {
      h: "7. Confirmation and availability",
      p: [
        `Each commission stays pending for ${v.holdDays} days after the payment (safety period), then it is confirmed. It becomes available for payout once Stripe has verified the creator's payout account.`,
        "If a payment is refunded or disputed, the commission is recalculated or cancelled. If it has already been paid out, the difference is deducted from the following commissions (adjustment).",
      ],
    },
    {
      h: "8. Payouts",
      p: [
        `Creators can request a payout once ${v.payoutMin} is available. Stripe transfers it to their bank account; payout fees are paid by the publisher. A full history is available in Settings › Creator program.`,
        "A payout refused by Stripe loses no commission: it becomes available again. Some payouts may be reviewed manually before being made.",
      ],
    },
    {
      h: "9. Creator commitments",
      p: [
        "Creators present Clips Studio fairly, without inaccurate promises, and clearly disclose the commercial nature of their content (for example “Ad” or “Paid partnership”), as required by French law no. 2023-451 of 9 June 2023 on commercial influence.",
        "Forbidden: using one's own code or a relative's for oneself, creating several accounts, unsolicited messages, buying ads on the Clips Studio name, posting the code on coupon sites as if it were official, and any trick to earn a commission without a genuine recommendation.",
      ],
    },
    {
      h: "10. Fraud prevention and suspension",
      p: [
        "Our servers automatically detect some signals (same card, linked accounts, unusual surge). A signal puts the commission concerned under review; it never leads to a sanction on its own.",
        "After review by the team, the publisher may refuse an improperly obtained commission, pause payouts during the review, disable a code or exclude a creator. The creator can give their explanation before any final decision.",
      ],
    },
    {
      h: "11. Tax and reporting",
      p: [
        "Commissions are income the creator must declare. Regular activity may require a professional status. The publisher may be required to report amounts paid to the tax authorities and may ask for the information needed.",
      ],
    },
    {
      h: "12. Personal data",
      p: [
        "For the program, the publisher processes: the code, sale and commission amounts, payout account status, and technical fingerprints (salted IP address, card fingerprint provided by Stripe) used only to prevent fraud. Creators never see their customers' identity: only the plan and amount of each sale.",
        "Financial data is kept for ten years (accounting obligations). Identity and bank details are processed by Stripe under its own privacy policy.",
      ],
    },
    {
      h: "13. Changes and termination",
      p: [
        "The publisher may change these terms; the new version applies to customers referred after it is accepted, never retroactively. Creators can leave the program at any time by asking for their code to be disabled.",
        "If the program ends, or a creator is excluded for a reason other than fraud, commissions earned are still paid under these terms.",
      ],
    },
    {
      h: "14. No guaranteed income",
      p: ["The program guarantees no income: commissions depend only on subscriptions actually paid and kept by referred customers."],
    },
    {
      h: "15. Governing law",
      p: ["These terms are governed by French law. In case of disagreement, an amicable solution is sought first."],
    },
  ];
}
