import { HORAIRES_CRENEAUX, type StatutCommande } from '@/config/commandes'
import { estAchatLibre, formaterFcfa, type DemandeLibre, type LigneAchatLibre } from '@/config/vip'
import type { StatutBonus, TypeBonus } from '@/config/bonus'

// Espace client : calculs de l'Accueil (commandes en cours, prochain renouvellement, résumé), filtres de l'historique
// et liste des bonus. Fonctions pures, testées dans __tests__/espaceClient.spec.ts ; dates lues à l'heure de Cotonou.

// Commande telle que renvoyée par GET /api/auth/my-orders
export interface CommandeClient {
  _id: string
  reference?: string
  formule: string
  formuleSlug?: string
  typeCommande?: 'pack' | 'achat-libre'
  total: number
  remise?: number // Remise validée par l'admin, déjà déduite du total ; 0 sinon
  modePaiement?: string
  statut: StatutCommande
  creneau?: { date: string | null; periode: 'Matin' | 'Après-midi' | null }
  dateLivraison?: string | null
  paiement?: { statut: string; date: string | null; reference: string }
  createdAt: string
  modifiable?: boolean // Pack que le client peut encore changer lui-même (serveur : « En attente », pas encore composé)
  // Achat libre VIP : lignes au prix VIP et demandes libres (chiffrées, à chiffrer ou retirées)
  lignes?: LigneAchatLibre[]
  demandesLibres?: DemandeLibre[]
}

// Formule active (GET /api/auth/formules)
export interface FormuleClient {
  _id: string
  slug: string
  nom: string
  emoji: string
  prixActuel: number | null // Vide : prix à définir
  prixCommercial?: number | null
  bientotDisponible?: boolean
  cible: string
  cycleJours?: number | null
}

// Bonus du compte (GET /api/auth/bonus), saisi par l'admin ; les bonus annulés n'arrivent jamais au client
export interface BonusClient {
  id: string
  type: TypeBonus
  libelle: string
  montant: number | null
  statut: Exclude<StatutBonus, 'Annulé'>
  commandeReference: string | null
  date: string
  remisLe: string | null
}

const FUSEAU = 'Africa/Porto-Novo'
const JOUR_MS = 86_400_000

// Prix de vente affiché et facturé : prix commercial fixé par l'admin, sinon prix officiel
export const prixDeVente = (formule: FormuleClient) => formule.prixCommercial ?? formule.prixActuel ?? null

// Référence CMD-xxx ; les anciennes commandes sans référence gardent la forme tirée de l'identifiant
export const referenceCommande = (c: Pick<CommandeClient, '_id' | 'reference'>) =>
  c.reference || `#CMD-${c._id.substring(c._id.length - 4).toUpperCase()}`

export const dateCourte = (d: string | Date) =>
  new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: FUSEAU }) // « 30 nov. 2026 »
export const jourMois = (d: string | Date) =>
  new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: FUSEAU }) // « 30/11 »
export const dateNumerique = (d: string | Date) =>
  new Date(d).toLocaleDateString('fr-FR', { timeZone: FUSEAU }) // « 30/11/2026 »
const jourCotonou = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: FUSEAU }) // « 2026-11-30 », comparable

// --- Commandes en cours et frise de suivi ---
export const STATUTS_EN_COURS: StatutCommande[] = ['En attente', 'Confirmée', 'En préparation', 'En livraison']
export const ETAPES_SUIVI: StatutCommande[] = ['Confirmée', 'En préparation', 'En livraison', 'Livrée']

export const commandesEnCours = (commandes: CommandeClient[]) => commandes.filter(c => STATUTS_EN_COURS.includes(c.statut))
// Rang de l'étape atteinte dans la frise ; -1 : en attente de confirmation
export const etapeAtteinte = (statut: StatutCommande) => ETAPES_SUIVI.indexOf(statut)

// « mardi 2 décembre, matin (8 h – 13 h) » ; vide sans date de créneau
export function texteCreneau(creneau?: CommandeClient['creneau']): string {
  if (!creneau?.date) return ''
  const jour = new Date(creneau.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: FUSEAU })
  return creneau.periode ? `${jour}, ${creneau.periode.toLowerCase()} (${HORAIRES_CRENEAUX[creneau.periode]})` : jour
}

// --- Livraisons et renouvellement ---
// Date de livraison ; création pour une ancienne commande livrée sans date de livraison
const dateLivree = (c: CommandeClient) => new Date(c.dateLivraison ?? c.createdAt)

export const derniereLivree = (commandes: CommandeClient[]): CommandeClient | null =>
  commandes.filter(c => c.statut === 'Livrée').sort((a, b) => dateLivree(b).getTime() - dateLivree(a).getTime())[0] ?? null

// Cycle de la formule (écran Formules de l'admin) ; sans valeur : 30 jours (packs mensuels), 7 pour Fraîcheur,
// comme le tableau de bord de l'admin
const CYCLES_PAR_DEFAUT: Record<string, number> = { 'ahi-fraicheur': 7 }
export const cycleJours = (slug: string, formules: FormuleClient[]) =>
  formules.find(f => f.slug === slug)?.cycleJours ?? CYCLES_PAR_DEFAUT[slug] ?? 30

export interface Renouvellement {
  date: Date
  depasse: boolean
  formule: string
  formuleSlug: string
  livreeLe: Date
  dejaCommande: boolean // Une commande de pack est déjà en cours : pas de nouveau bouton « Commander »
}

// Dernière commande de pack livrée + cycle de sa formule ; achats libres VIP exclus (ni formule ni cycle)
export function prochainRenouvellement(commandes: CommandeClient[], formules: FormuleClient[], maintenant = new Date()): Renouvellement | null {
  const packs = commandes.filter(c => !estAchatLibre(c))
  const derniere = derniereLivree(packs)
  if (!derniere) return null
  const slug = derniere.formuleSlug ?? ''
  const livreeLe = dateLivree(derniere)
  const date = new Date(livreeLe.getTime() + cycleJours(slug, formules) * JOUR_MS)
  return {
    date,
    depasse: jourCotonou(date) < jourCotonou(maintenant),
    formule: derniere.formule,
    formuleSlug: slug,
    livreeLe,
    dejaCommande: packs.some(c => STATUTS_EN_COURS.includes(c.statut)),
  }
}

// --- Résumé chiffré ---
// « Client depuis » : la plus ancienne date connue (première commande ou création du compte)
export function resumeClient(commandes: CommandeClient[], compteCreeLe?: string | null) {
  const livrees = commandes.filter(c => c.statut === 'Livrée')
  const dates = [...commandes.map(c => c.createdAt), compteCreeLe]
    .map(d => (d ? new Date(d).getTime() : NaN))
    .filter(t => !Number.isNaN(t))
  return {
    livrees: livrees.length,
    totalPaye: livrees.reduce((somme, c) => somme + (Number(c.total) || 0), 0),
    clientDepuis: dates.length ? new Date(Math.min(...dates)) : null,
  }
}

// --- Filtres de l'historique ---
export type FiltreCommandes = 'en-cours' | 'livrees' | 'arretees' | 'toutes'
export const FILTRES_COMMANDES: { id: FiltreCommandes; libelle: string; statuts: StatutCommande[] | null }[] = [
  { id: 'en-cours', libelle: 'En cours', statuts: STATUTS_EN_COURS },
  { id: 'livrees', libelle: 'Livrées', statuts: ['Livrée'] },
  { id: 'arretees', libelle: 'Annulées ou échouées', statuts: ['Annulée', 'Échec'] },
  { id: 'toutes', libelle: 'Toutes', statuts: null },
]
export function filtrerCommandes(commandes: CommandeClient[], filtre: FiltreCommandes) {
  const statuts = FILTRES_COMMANDES.find(f => f.id === filtre)?.statuts
  return statuts ? commandes.filter(c => statuts.includes(c.statut)) : commandes
}

// --- Bonus : bonus saisis par l'admin et remises validées des commandes, du plus récent au plus ancien ---
export interface ElementBonus {
  cle: string
  type: string
  texte: string
  montant: string | null
  commande: string | null
  etat: string
  recu: boolean
  date: string
}

export function listeBonus(bonus: BonusClient[], commandes: CommandeClient[]): ElementBonus[] {
  const saisis = bonus
    .filter(b => b.statut === 'À remettre' || b.statut === 'Remis')
    .map<ElementBonus>(b => ({
      cle: `bonus-${b.id}`,
      type: b.type,
      texte: b.libelle,
      montant: b.montant && b.montant > 0 ? `${b.type === 'Réduction' ? '−' : ''}${formaterFcfa(b.montant)}` : null,
      commande: b.commandeReference,
      etat: b.statut === 'Remis' ? (b.remisLe ? `Reçu le ${jourMois(b.remisLe)}` : 'Reçu') : 'À recevoir',
      recu: b.statut === 'Remis',
      date: b.date,
    }))
  // Une remise validée est déjà déduite du total de la commande ; celle d'une commande annulée n'a jamais servi
  const remises = commandes
    .filter(c => (c.remise ?? 0) > 0 && c.statut !== 'Annulée')
    .map<ElementBonus>(c => ({
      cle: `remise-${c._id}`,
      type: 'Remise',
      texte: `Remise sur la commande ${referenceCommande(c)} : −${formaterFcfa(c.remise ?? 0)}`,
      montant: null,
      commande: null,
      etat: 'Déduite du total',
      recu: true,
      date: c.createdAt,
    }))
  return [...saisis, ...remises].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
}
