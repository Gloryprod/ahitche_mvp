// Prospection des participants aux enquêtes (docs-internes/prospection/CONTRAT.md, corrigé par l'avis de conformité du
// 27/12/2026, docs-internes/conformite/AVIS-prospection-enquete-2026-12-27.md). Le serveur fait foi : il construit les
// messages et applique les exclusions ; ces valeurs guident la saisie, l'aperçu et les boutons proposés.
// Aucun lien avec les comptes clients : l'enquête n'est pas reliée aux comptes (avis, question 3).
import { formaterPrix } from './formules'
import { dateNumerique } from '@/services/espaceClient'

export const API_PROSPECTION = '/api/admin/prospection'

export const LIMITES_PROSPECTION = {
  titre: 80,
  conditions: 300,
  message: 700,
  pourcentage: { min: 1, max: 90 },
  montant: { min: 100, max: 100_000 },
  nomSource: 80,
  texteAccord: 500,
  lignesImport: 500,
}

export type StatutProspect = 'a_contacter' | 'contacte' | 'interesse' | 'client' | 'refus'
export const STATUTS_PROSPECT: { id: StatutProspect; libelle: string; resume: string; classe: string }[] = [
  { id: 'a_contacter', libelle: 'À contacter', resume: 'À contacter', classe: 'bg-or/25 text-noir' },
  { id: 'contacte', libelle: 'Contacté', resume: 'Contactés', classe: 'bg-creme2 text-noir' },
  { id: 'interesse', libelle: 'Intéressé', resume: 'Intéressés', classe: 'bg-savane/15 text-foret' },
  { id: 'client', libelle: 'Client', resume: 'Clients', classe: 'bg-foret text-white' },
  { id: 'refus', libelle: 'Refus', resume: 'Refus', classe: 'bg-noir/10 text-noir' },
]
export const statutProspect = (id: StatutProspect) => STATUTS_PROSPECT.find(s => s.id === id) ?? STATUTS_PROSPECT[0]!

// « Merci d'abord » par défaut ; l'offre directe n'est permise qu'aux personnes qui ont accepté les offres (seconde case
// de l'enquête, ou source dont l'accord couvre les offres)
export type ModeOffre = 'direct' | 'merci_puis_oui'
export const MODES_OFFRE: { id: ModeOffre; libelle: string; aide: string }[] = [
  { id: 'merci_puis_oui', libelle: 'Merci d’abord, offre après un OUI', aide: 'Un seul merci, sans offre ; l’offre part seulement quand la personne a répondu OUI.' },
  { id: 'direct', libelle: 'Offre directe', aide: 'L’offre part dès le premier message, seulement pour les personnes qui ont accepté les offres (case de l’enquête ou source dont l’accord les couvre) ; les autres reçoivent d’abord le merci.' },
]
export const ALERTE_OFFRE_DIRECTE = 'Réservé aux personnes qui ont accepté les offres (case de l’enquête ou source dont l’accord les couvre). Pour les autres, l’offre ne part qu’après un OUI (avis de conformité du 27/12).'

export type TypeMessageProspect = 'merci' | 'offre'
export type TypeAvantage = 'pourcentage' | 'montant'

export interface SourceProspection {
  _id: string
  nom: string
  type: 'enquete_site' | 'import'
  texteAccord: string
  accordOffres: boolean // L'accord donné couvre aussi les offres d'Ahitché (déclaré par l'admin)
  collecteLe: string | null
}

export interface Prospect {
  _id: string
  prenom: string
  telephone: string
  source: Pick<SourceProspection, '_id' | 'nom' | 'type' | 'accordOffres'> | null
  besoins: string
  statut: StatutProspect
  contacteLe: string | null
  interesseLe: string | null // Preuve du OUI
  accordOffresLe: string | null // Offres acceptées sur le formulaire de l'enquête (seconde case) : badge « Offres acceptées »
  messagesEnvoyes: { type: TypeMessageProspect; le: string }[]
}

export interface OffreProspection {
  titre: string
  avantage: { type: TypeAvantage; valeur: number }
  dateFin: string // AAAA-MM-JJ
  conditions: string
  mode: ModeOffre
  messageOffre: string
  messageMerci: string
}

export interface ResumeProspection {
  parStatut: Record<StatutProspect, number>
  commandesOffreEnquete: number // Commandes dont la remise validée a le motif « Offre enquête » (sans lien avec les participants)
  offre: { active: boolean; dateFin: string | null }
}

export interface MessageProspect { type: TypeMessageProspect; texte: string; lien: string }
export interface LigneImportProspect { prenom: string; telephone: string; besoins: string }
export interface ReponseImportProspects { nouveaux: number; doublons: number; exclus: number; invalides: { ligne: number; motif: string }[] }

// --- Messages : mêmes règles que le serveur ---
export const LIGNE_STOP_PROSPECTION = 'Répondez STOP pour ne plus recevoir nos messages.'
export const RAPPEL_REMISE = 'La remise s’applique à la commande par l’admin, motif « Offre enquête ».'
export const AIDE_MERCI = 'Le merci ne contient ni prix, ni remise, ni date limite : sinon c’est déjà une offre.'

export const VARIABLES_PROSPECTION = [
  { nom: 'prenom', description: 'prénom du participant ; sans prénom, « Bonjour {prenom}, » devient « Bonjour, »' },
  { nom: 'besoins', description: 'ce qu’il avait demandé dans l’enquête ; dans le merci seulement ; sans besoins, la phrase qui les cite est retirée' },
  { nom: 'avantage', description: 'la remise, par exemple « -10 % » ou « -2 000 F » ; dans l’offre seulement' },
  { nom: 'date_fin', description: 'dernier jour de l’offre, par exemple « 31/01/2027 » ; dans l’offre seulement' },
  { nom: 'conditions', description: 'conditions de l’offre ; dans l’offre seulement' },
] as const
export type NomVariableProspection = (typeof VARIABLES_PROSPECTION)[number]['nom']
export type ValeursMessageProspect = Record<NomVariableProspection, string>
const NOMS_VARIABLES: readonly string[] = VARIABLES_PROSPECTION.map(v => v.nom)
// Le merci ne contient pas l'offre ; l'offre est la même pour tous (sans les réponses à l'enquête)
export const VARIABLES_MERCI: readonly string[] = ['prenom', 'besoins']
export const VARIABLES_OFFRE: readonly string[] = ['prenom', 'avantage', 'date_fin', 'conditions']

// « -10 % » ou « -2 000 F »
export const formaterAvantage = (a: OffreProspection['avantage']) =>
  a.type === 'pourcentage' ? `-${a.valeur} %` : `-${formaterPrix(a.valeur)} F`
// « 2027-01-31 » ou la date du serveur (jour à 0 h UTC) -> « 31/01/2027 »
export const formaterJour = (jour: string) => jour.slice(0, 10).split('-').reverse().join('/')

// Message reçu par le participant : variables remplies, puis la ligne STOP, toujours ajoutée. Le serveur retire aussi la
// phrase de {besoins} quand ils sont vides : sans effet ici, le participant de l'aperçu en a toujours.
export function remplirMessage(modele: string, valeurs: ValeursMessageProspect): string {
  const sansPrenom = valeurs.prenom ? modele : modele.replace(/[ \t]*\{prenom\}/g, '')
  const texte = sansPrenom.replace(/\{([a-z_]+)\}/g, (tout: string, nom: string) =>
    NOMS_VARIABLES.includes(nom) ? valeurs[nom as NomVariableProspection] : tout)
  return `${texte.trim()}\n\n${LIGNE_STOP_PROSPECTION}`
}

// Première variable non permise dans ce message (« {prix} », « {avantage} » dans le merci…), sinon null
export const variableInconnue = (texte: string, permises = NOMS_VARIABLES) =>
  [...texte.matchAll(/\{([^{}]*)\}/g)].find(m => !permises.includes(m[1] ?? ''))?.[0] ?? null
// Repère des modèles à remplacer avant l'enregistrement (« [CE QUI A CHANGÉ] »), sinon null
export const repereARemplacer = (texte: string) => texte.match(/\[[^\]]*\]/)?.[0] ?? null

// Participant d'exemple de l'aperçu
export const PARTICIPANT_EXEMPLE = { prenom: 'Awa', besoins: 'Formule : Équilibré ; En plus : Riz local ; Souhaité : légumes frais' }

// Modèles de l'avis de conformité (partie 7), proposés tant qu'aucune offre n'est enregistrée. La ligne STOP est ajoutée
// par le serveur. « [CE QUI A CHANGÉ] » : un changement qui vient vraiment des enquêtes, à écrire une fois.
export const OFFRE_EXEMPLE: OffreProspection = {
  titre: 'Offre aux participants de l’enquête',
  avantage: { type: 'pourcentage', valeur: 10 },
  dateFin: '',
  conditions: 'une seule fois par numéro, sur un pack AHI Essentiel, Équilibré ou Confort, non cumulable avec une autre remise',
  mode: 'merci_puis_oui',
  messageMerci: [
    'Bonjour {prenom}, ici Ahitché. Vous avez répondu à notre enquête et accepté que nous vous recontactions : merci ! Vous nous aviez signalé : {besoins}. Vos réponses nous ont aidés à [CE QUI A CHANGÉ].',
    'Voulez-vous recevoir sur WhatsApp les offres d\'Ahitché ? Répondez OUI. Sans réponse, nous ne vous écrirons plus à ce sujet.',
    'Ce n\'est pas vous ? Dites-le-nous : nous effaçons ce numéro. Vos données : ahitchebj.com/confidentialite',
  ].join('\n'),
  messageOffre: [
    // Ouverture de l'avis pour une source dont l'accord couvre les offres : elle convient aussi après un OUI (une seule offre pour tous)
    'Bonjour {prenom}, ici Ahitché. Merci d\'avoir répondu à notre enquête ! Voici l\'offre réservée à ses participants : {avantage} sur le prix affiché d\'un pack, pour une commande passée jusqu\'au {date_fin} inclus.',
    'Conditions : {conditions}.',
    'Livraison dans nos zones de Cotonou et d\'Abomey-Calavi, paiement à la livraison. Pour commander, répondez à ce message : notre équipe applique la remise en confirmant votre commande.',
  ].join('\n'),
}

// Premier problème de l'offre avant l'enregistrement, sinon '' (mêmes contrôles que lireCorpsOffre du serveur, qui les refait)
export function controlerOffre(o: OffreProspection, aujourdhui: string): string {
  const L = LIMITES_PROSPECTION
  const borne = o.avantage.type === 'pourcentage' ? L.pourcentage : L.montant
  if (!o.titre.trim()) return 'Écrivez le titre de l’offre.'
  if (!Number.isInteger(o.avantage.valeur) || o.avantage.valeur < borne.min || o.avantage.valeur > borne.max) {
    return o.avantage.type === 'pourcentage'
      ? `La remise va de ${borne.min} à ${borne.max} %.`
      : `La remise va de ${formaterPrix(borne.min)} à ${formaterPrix(borne.max)} F.`
  }
  if (!o.dateFin) return 'Choisissez la date de fin de l’offre.'
  if (o.dateFin < aujourdhui) return 'La date de fin est passée : choisissez aujourd’hui ou plus tard.'
  // Les deux messages, dans les deux modes : le merci part aussi en mode direct aux sources sans accord pour les offres
  if (!o.messageMerci.trim() || !o.messageOffre.trim()) return 'Écrivez le merci et le message de l’offre.'
  for (const [libelle, texte, permises] of [['Merci', o.messageMerci, VARIABLES_MERCI], ['Message de l’offre', o.messageOffre, VARIABLES_OFFRE]] as const) {
    const variable = variableInconnue(texte, permises)
    if (variable) return `${libelle} : la variable ${variable} n’est pas permise dans ce message.`
    const repere = repereARemplacer(texte)
    if (repere) return `${libelle} : remplacez le repère ${repere} avant d’enregistrer.`
    if (!/ahitché/i.test(texte)) return `${libelle} : nommez Ahitché dans le message.`
  }
  return ''
}

// Prochain message à ouvrir dans WhatsApp, null s'il n'y a rien à envoyer (mêmes règles que prochainMessage du serveur,
// qui fait foi, offrePermise) : l'offre après le OUI noté, ou d'emblée en mode direct pour une personne qui a accepté les
// offres (case de l'enquête ou source dont l'accord les couvre), sinon le merci ; chacun une seule fois, jamais de
// relance. Une offre terminée est refusée par le serveur (409).
export function prochainMessage(p: Pick<Prospect, 'statut' | 'messagesEnvoyes' | 'source' | 'accordOffresLe'>, mode: ModeOffre | null): TypeMessageProspect | null {
  if (!mode || p.statut === 'client' || p.statut === 'refus') return null
  const type = p.statut === 'interesse' || (mode === 'direct' && (p.source?.accordOffres === true || !!p.accordOffresLe)) ? 'offre' : 'merci'
  // Après l'offre, plus rien : ni seconde offre, ni merci (même si l'admin a changé de mode)
  return p.messagesEnvoyes.some(m => m.type === type || m.type === 'offre') ? null : type
}
// « A dit OUI » : seulement après le merci, une fois
export const peutDireOui = (p: Pick<Prospect, 'statut' | 'messagesEnvoyes'>) =>
  p.statut === 'contacte' && p.messagesEnvoyes.some(m => m.type === 'merci')

// --- Import par collage ---
const EN_TETES = [/pr[ée]nom/i, /t[ée]l[ée]phone|num[ée]ro|whatsapp/i, /besoin/i]
const decouper = (ligne: string) => {
  if (ligne.includes('\t')) return ligne.split('\t') // Copié d'un tableur
  const t = ligne.trim()
  return t.startsWith('|') ? t.replace(/^\||\|$/g, '').split('|') : t.split(';') // Markdown, sinon « ; »
}

// Tableau collé -> lignes de l'import. Colonnes prénom, téléphone, besoins dans cet ordre, ou reconnues par la ligne
// d'en-tête ; lignes vides et séparateur Markdown ignorés. `numeros` : numéro de chaque ligne dans le texte collé.
export function lireTableau(texte: string): { lignes: LigneImportProspect[]; numeros: number[] } {
  const lignes: LigneImportProspect[] = []
  const numeros: number[] = []
  let colonnes: number[] | null = null
  for (const [i, brute] of texte.split(/\r?\n/).entries()) {
    if (!brute.trim() || /^[\s|:-]+$/.test(brute)) continue
    const cellules = decouper(brute).map(c => c.trim())
    if (!colonnes) {
      const trouvees = EN_TETES.map(motif => cellules.findIndex(c => motif.test(c)))
      const enTete = trouvees.some(n => n >= 0) && !cellules.some(c => /\d{6}/.test(c.replace(/\D/g, '')))
      colonnes = enTete ? trouvees : [0, 1, 2]
      if (enTete) continue
    }
    const cellule = (n: number | undefined) => (n !== undefined && n >= 0 ? cellules[n] ?? '' : '')
    lignes.push({ prenom: cellule(colonnes[0]), telephone: cellule(colonnes[1]), besoins: cellule(colonnes[2]) })
    numeros.push(i + 1)
  }
  return { lignes, numeros }
}

export const nombre = (n: number, singulier: string, pluriel = `${singulier}s`) => `${n} ${n > 1 ? pluriel : singulier}`

// Étapes datées d'un participant, à l'heure de Cotonou : « Merci envoyé le 27/12/2026 », « OUI le … », « Offre envoyée le … »
export function etapesProspect(p: Pick<Prospect, 'messagesEnvoyes' | 'interesseLe'>): string[] {
  const le = (type: TypeMessageProspect) => p.messagesEnvoyes.find(m => m.type === type)?.le
  const merci = le('merci')
  const offre = le('offre')
  return [
    merci && `Merci envoyé le ${dateNumerique(merci)}`,
    p.interesseLe && `OUI le ${dateNumerique(p.interesseLe)}`,
    offre && `Offre envoyée le ${dateNumerique(offre)}`,
  ].filter((e): e is string => !!e)
}
