// Écran « Site public » : modifications non publiées gardées dans le navigateur (localStorage), par compte et par
// contenu, jusqu'à la publication (choix du porteur : rien sur le serveur). Le stockage peut manquer (navigation privée,
// espace plein, accès refusé) : chaque lecture et écriture est protégée, l'écran continue alors sans brouillon.
import { CARTE_NOUVELLE, estObjet } from '@/services/valeursSite'
import type { CleContenu } from './champsSite'

const FORMAT = 1 // À augmenter si la forme d'un formulaire change : les anciens brouillons sont alors ignorés

// `base` : identifiant de la version en ligne dont partent les modifications (null : contenu jamais publié)
export interface Brouillon { valeurs: unknown; modifieLe: string; base: string | null }

// Onglet de ce chargement de page : chacun écrit et efface son propre brouillon, sans toucher à celui d'un autre
// onglet ouvert sur la même partie (publier dans l'un ne fait pas perdre la saisie de l'autre)
const ONGLET = Math.random().toString(36).slice(2, 10)
const prefixe = (compte: string, cle: CleContenu) => `ahitche-site-brouillon:${compte}:${cle}:`
export const cleBrouillon = (compte: string, cle: CleContenu, onglet = ONGLET) => prefixe(compte, cle) + onglet

function supprimer(cles: string[]): void {
  try {
    for (const c of cles) localStorage.removeItem(c)
  } catch { /* stockage indisponible : rien à effacer */ }
}
function clesDe(compte: string, cle: CleContenu): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter(c => c.startsWith(prefixe(compte, cle)))
  } catch {
    return []
  }
}

// Brouillon de cet onglet (publié, annulé, ou formulaire revenu au contenu du site)
export const effacerBrouillon = (compte: string, cle: CleContenu): void => supprimer([cleBrouillon(compte, cle)])
// Tous les brouillons de la partie, de chaque onglet (« Reprendre » ou « Effacer » : le choix est fait)
export const jeterBrouillons = (compte: string, cle: CleContenu): void => supprimer(clesDe(compte, cle))

function lire(c: string): Brouillon | null {
  try {
    const b: unknown = JSON.parse(localStorage.getItem(c) ?? '')
    if (estObjet(b) && b.format === FORMAT && 'valeurs' in b && typeof b.modifieLe === 'string' && (b.base === null || typeof b.base === 'string')) {
      return { valeurs: b.valeurs, modifieLe: b.modifieLe, base: b.base }
    }
  } catch { /* JSON illisible ou stockage indisponible */ }
  supprimer([c])
  return null
}

// Brouillon le plus récent de la partie (de cet onglet ou d'un autre) qui passe `utile`, ou null. Les plus récents qui
// ne le passent pas (identiques au site, format changé), illisibles ou d'un ancien format sont effacés ; pas les plus anciens
export function lireBrouillon(compte: string, cle: CleContenu, utile: (b: Brouillon) => boolean = () => true): Brouillon | null {
  const lus = clesDe(compte, cle).map(c => ({ c, b: lire(c) })).filter((l): l is { c: string; b: Brouillon } => !!l.b)
  for (const { c, b } of lus.sort((x, y) => y.b.modifieLe.localeCompare(x.b.modifieLe))) {
    if (utile(b)) return b
    supprimer([c])
  }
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
