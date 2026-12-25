// Conditions générales (/conditions-generales) et politique de confidentialité (/confidentialite) : version en vigueur.
// Textes relus par la conformité et validés par le porteur (docs-internes/conformite/, réponses du 13/12/2026).
// Changer un texte demande une nouvelle version, la même valeur côté serveur (acceptation à l'inscription, « J'ai lu »)
// et une nouvelle date : le bandeau « J'ai lu » revient alors dans l'espace client.
import type { InfosSite } from '@/services/valeursSite'

export const VERSION_CONDITIONS = '2' // 2 : packs du site, contenu après la commande, modification « En attente », offre datée
export const EN_VIGUEUR_LE = '2026-12-25' // AAAA-MM-JJ : jour de la mise en ligne (à caler sur le jour de la fusion)
export const EMAIL_CONTACT = 'contact@ahitchebj.com'

// « 16 décembre 2026 »
export const DATE_EN_VIGUEUR = new Date(`${EN_VIGUEUR_LE}T12:00:00Z`)
  .toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

// Projet pas encore immatriculé (C1 à C3) : ni RCCM ni IFU ; la mention suit le nom saisi dans « Site public »
export const editeurAvecMention = (editeur: string) => (editeur ? `${editeur} (projet en cours d'immatriculation)` : '')

// Lignes « Éditeur du site » des mentions légales ; une valeur vide n'est pas affichée
export const lignesEditeur = (infos: Pick<InfosSite, 'editeur' | 'responsablePublication'>) => [
  { libelle: 'Éditeur', valeur: editeurAvecMention(infos.editeur) },
  { libelle: 'Adresse', valeur: 'Cotonou, Bénin' },
  { libelle: 'Responsable de la publication', valeur: infos.responsablePublication },
].filter(l => l.valeur)
