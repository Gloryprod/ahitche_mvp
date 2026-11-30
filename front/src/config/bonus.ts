// Bonus des clients, en miroir de back/src/models/bonus.js et back/src/controllers/admin/BonusController.js.
// Le serveur fait foi : ces valeurs guident seulement la saisie et l'affichage.
// Un bonus est une information pour le client : il ne change jamais le prix d'une commande (une réduction passe par
// la remise de la commande).

export const TYPES_BONUS = ['Produit offert', 'Réduction', 'Remplacement', 'Autre'] as const
export type TypeBonus = (typeof TYPES_BONUS)[number]

// À remettre -> Remis ou Annulé (motif interne) ; Remis -> À remettre ; un bonus remis ne s'annule pas directement
export type StatutBonus = 'À remettre' | 'Remis' | 'Annulé'

export const LIBELLE_BONUS = { min: 3, max: 160 } // Texte visible du client
export const MOTIF_ANNULATION = { min: 3, max: 300 }
export const MONTANT_BONUS_MAX = 1000000 // FCFA, entier ; 1 au moins pour une réduction

// Longueur comptée comme le serveur : espaces et retours à la ligne ramenés à un seul espace
export const longueurTexte = (texte: string) => texte.replace(/\s+/g, ' ').trim().length
