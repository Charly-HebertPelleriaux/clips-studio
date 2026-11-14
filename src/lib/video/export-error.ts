/**
 * Erreur prévue de l'export (message affiché tel quel). À part du moteur d'export pour que
 * l'état du projet puisse la reconnaître sans charger tout le moteur au démarrage du site.
 */
export class ExportError extends Error {}
