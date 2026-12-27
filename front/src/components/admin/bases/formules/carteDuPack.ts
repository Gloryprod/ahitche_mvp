// Textes de la carte du site d'un pack créé dans l'admin : saisis à la création (POST /api/admin/formulas) ou dans
// « Formules et prix » (PATCH /api/admin/formulas/:type/carte). La carte automatique du site les reprend dès que le
// pack est ouvert à la commande. Mêmes règles que le serveur, qui refait tout (400 avec un message).
import type { FormuleVitrine } from '@/config/formules'
import { emojiValide } from '@/services/valeursSite'
import type { Formule } from '@/type'

type Nombre = number | '' // Champ numérique (v-model.number), vide : ''
export interface SaisieCarte {
  emoji: string
  cible: string
  accroche: string
  repasDe: Nombre
  repasA: Nombre
  heuresDe: Nombre
  heuresA: Nombre
}
export const saisieVide = (): SaisieCarte => ({ emoji: '', cible: '', accroche: '', repasDe: '', repasA: '', heuresDe: '', heuresA: '' })

// Valeurs du pack, pour modifier sa carte
export const saisieDuPack = (f: Pick<Formule, 'emoji' | 'cible' | 'phraseAccroche' | 'estimationRepas' | 'heuresEconomisees'>): SaisieCarte => ({
  emoji: f.emoji ?? '', cible: f.cible ?? '', accroche: f.phraseAccroche ?? '',
  repasDe: f.estimationRepas?.min ?? '', repasA: f.estimationRepas?.max ?? '',
  heuresDe: f.heuresEconomisees?.min ?? '', heuresA: f.heuresEconomisees?.max ?? '',
})

export const MAX_REPAS = 999
export const MAX_HEURES = 99
// Fourchette « de … à … » : une seule borne vaut pour les deux (« 20 ») ; null si les deux sont vides, undefined si
// elle est refusée (entiers de 1 à `max`, « de » au plus égal à « à »)
function fourchette(de: Nombre, a: Nombre, max: number): { min: number; max: number } | null | undefined {
  if (de === '' && a === '') return null
  const bas = de === '' ? a : de
  const haut = a === '' ? de : a
  const borne = (n: Nombre): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= max
  return borne(bas) && borne(haut) && bas <= haut ? { min: bas, max: haut } : undefined
}
// « 20 » ou « 20–30 », comme la carte automatique du serveur
const enTexte = (f: { min: number; max: number } | null | undefined, unite = '') =>
  (f ? `${f.min === f.max ? f.min : `${f.min}–${f.max}`}${unite}` : '')

// Premier problème de la saisie, ou ''
export function erreurSaisie(s: SaisieCarte): string {
  if (s.emoji.trim() && !emojiValide(s.emoji)) return 'Emoji : 1 à 8 caractères (ex. 🎓).'
  if (/[<>]/.test(s.cible + s.accroche)) return 'Cible et accroche : les caractères < et > ne sont pas acceptés.'
  if (fourchette(s.repasDe, s.repasA, MAX_REPAS) === undefined) return `Repas par mois : nombres entiers de 1 à ${MAX_REPAS}, « de » au plus égal à « à ».`
  if (fourchette(s.heuresDe, s.heuresA, MAX_HEURES) === undefined) return `Heures gagnées par mois : nombres entiers de 1 à ${MAX_HEURES}, « de » au plus égal à « à ».`
  return ''
}

// Champs envoyés : seulement ceux qui sont remplis (un champ vide ne change rien) ; la cible si `avecCible`
export function corpsCarte(s: SaisieCarte, avecCible: boolean) {
  const repas = fourchette(s.repasDe, s.repasA, MAX_REPAS)
  const heures = fourchette(s.heuresDe, s.heuresA, MAX_HEURES)
  return {
    ...(s.emoji.trim() ? { emoji: s.emoji.trim() } : {}),
    ...(avecCible && s.cible.trim() ? { cible: s.cible.trim() } : {}),
    ...(s.accroche.trim() ? { accroche: s.accroche.trim() } : {}),
    ...(repas ? { repas } : {}),
    ...(heures ? { heures } : {}),
  }
}

// Textes qui manquent encore à la carte (sans eux, elle n'apparaît pas sur l'accueil)
export function textesAbsents(s: SaisieCarte): string[] {
  const textes = {
    cible: s.cible.trim(), accroche: s.accroche.trim(),
    repas: enTexte(fourchette(s.repasDe, s.repasA, MAX_REPAS)), heures: enTexte(fourchette(s.heuresDe, s.heuresA, MAX_HEURES)),
  }
  return Object.entries(textes).filter(([, t]) => !t).map(([champ]) => champ)
}

// Aperçu : la carte automatique du site (savane, niveau 1, emoji 🌾 par défaut)
export function apercuCarte(nom: string, s: SaisieCarte, prix: number | null): FormuleVitrine {
  return {
    slug: 'apercu', nom: nom.trim().toLocaleUpperCase('fr-FR') || '…', emoji: s.emoji.trim() || '🌾', couleur: 'savane', niveau: 1, ordre: 99,
    cible: s.cible.trim() || '…', accroche: s.accroche.trim() || '…',
    repas: enTexte(fourchette(s.repasDe, s.repasA, MAX_REPAS)) || '…', heures: enTexte(fourchette(s.heuresDe, s.heuresA, MAX_HEURES), 'h') || '…',
    foyer: '', recommandee: false, prix: prix ?? 0,
  }
}
