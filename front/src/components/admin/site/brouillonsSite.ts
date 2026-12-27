// Écran « Site public » : modifications non publiées gardées dans le navigateur (localStorage), par compte et par
// contenu, jusqu'à la publication (choix du porteur : rien sur le serveur). Le stockage peut manquer (navigation privée,
// espace plein, accès refusé) : chaque lecture et écriture est protégée, l'écran continue alors sans brouillon.
import { CARTE_NOUVELLE, estObjet } from '@/services/valeursSite'
import type { CleContenu } from './champsSite'

const FORMAT = 1 // À augmenter si la forme d'un formulaire change : les anciens brouillons sont alors ignorés

// `base` : identifiant de la version en ligne quand le brouillon a été écrit (null : contenu jamais publié)
export interface Brouillon { valeurs: unknown; modifieLe: string; base: string | null }

export const cleBrouillon = (compte: string, cle: CleContenu) => `ahitche-site-brouillon:${compte}:${cle}`

export function effacerBrouillon(compte: string, cle: CleContenu): void {
  try {
    localStorage.removeItem(cleBrouillon(compte, cle))
  } catch { /* stockage indisponible : rien à effacer */ }
}

// Brouillon gardé, ou null (aucun, illisible ou d'un ancien format : il est alors effacé)
export function lireBrouillon(compte: string, cle: CleContenu): Brouillon | null {
  let texte: string | null
  try {
    texte = localStorage.getItem(cleBrouillon(compte, cle))
  } catch {
    return null
  }
  if (!texte) return null
  try {
    const b: unknown = JSON.parse(texte)
    if (estObjet(b) && b.format === FORMAT && 'valeurs' in b && typeof b.modifieLe === 'string' && (b.base === null || typeof b.base === 'string')) {
      return { valeurs: b.valeurs, modifieLe: b.modifieLe, base: b.base }
    }
  } catch { /* JSON illisible */ }
  effacerBrouillon(compte, cle)
  return null
}

// true si le brouillon est gardé ; false si le navigateur refuse (le formulaire garde quand même les modifications)
export function ecrireBrouillon(compte: string, cle: CleContenu, valeurs: unknown, base: string | null, maintenant = new Date()): boolean {
  try {
    localStorage.setItem(cleBrouillon(compte, cle), JSON.stringify({ format: FORMAT, valeurs, modifieLe: maintenant.toISOString(), base }))
    return true
  } catch {
    return false
  }
}

// Même forme que le modèle : mêmes clés, mêmes types, récursivement ; les éléments d'un tableau suivent le premier du modèle
export function memeForme(modele: unknown, valeur: unknown): boolean {
  if (Array.isArray(modele)) return Array.isArray(valeur) && (!modele.length || valeur.every(v => memeForme(modele[0], v)))
  if (estObjet(modele)) {
    if (!estObjet(valeur)) return false
    const cles = Object.keys(modele)
    return Object.keys(valeur).length === cles.length && cles.every(k => memeForme(modele[k], valeur[k]))
  }
  return typeof valeur === typeof modele
}

// Éléments des listes (formulaires des onglets), pour lire un brouillon même quand la liste publiée est vide
const LIEN = { texte: '', vers: '' }
const ELEMENTS: Partial<Record<CleContenu, unknown[]>> = {
  faq: [{ id: '', question: '', reponse: '', visible: true, lien: LIEN }],
  actualites: [{ id: '', categorie: '', icone: '', titre: '', resume: '', lien: LIEN }],
  temoignages: [{ id: '', prenom: '', quartier: '', note: 0, texte: '', accordLe: '', visible: true }],
}

// Brouillon utilisable par le formulaire actuel (`actuel`) ; les cartes des formules se vérifient une à une (les packs
// peuvent avoir changé depuis : SitePublic.vue ne reprend que celles des packs actuels)
export function brouillonLisible(cle: CleContenu, valeurs: unknown, actuel: unknown): boolean {
  if (cle === 'formules') return estObjet(valeurs) && Object.values(valeurs).every(t => memeForme(CARTE_NOUVELLE, t))
  return memeForme(ELEMENTS[cle] ?? actuel, valeurs)
}
