// Messages groupés (docs-internes/admin/CONTRAT-messages-groupes.md), en miroir de
// back/src/controllers/admin/MessageController.js. Le serveur fait foi : ces valeurs guident la saisie et l'aperçu.
// Textes relus par la conformité (avenant du 08/12/2026) : un changement se fait aussi côté serveur.

export const LIMITES_MESSAGE = {
  texte: 2000,
  objet: 120,
  destinataires: 500,
  destinatairesEmail: 100, // Un appel groupé de Resend (et plan gratuit)
}

export const LIGNE_STOP = 'Pour ne plus recevoir ces messages, répondez STOP.'
export const PIED_EMAIL = 'Ahitché, livraison alimentaire à domicile à Cotonou et Abomey-Calavi. Vous recevez cet e-mail parce que vous avez un compte sur ahitchebj.com.'
export const LIEN_DESINSCRIPTION = 'Ne plus recevoir ces messages'
// Réponse à renvoyer sur WhatsApp à un client qui a écrit STOP
export const REPONSE_STOP = 'C\'est noté. Vous ne recevrez plus nos informations ni nos offres. Nous vous écrirons seulement au sujet de vos commandes et de leur renouvellement.'

// Une offre ne part qu'aux clients d'accord (case de l'inscription ou du compte) ou déjà livrés : contrôlé par le serveur
export type TypeMessage = 'information' | 'offre'
export const TYPES_MESSAGE: { id: TypeMessage; libelle: string }[] = [
  { id: 'information', libelle: 'Information' },
  { id: 'offre', libelle: 'Offre' },
]
export const REGLE_OFFRE = 'Un message qui contient une promotion, un nouveau pack ou des compléments est une offre.'
export const SANS_ACCORD_OFFRES = 'Pas d\'accord pour les offres'
// Case facultative de l'inscription et de l'onglet Compte, jamais cochée d'avance
export const CASE_OFFRES = 'Recevoir les offres d\'Ahitché par e-mail et sur WhatsApp. Je peux arrêter à tout moment.'

export type Canal = 'email' | 'whatsapp'
export const CANAUX: { id: Canal; libelle: string }[] = [
  { id: 'email', libelle: 'E-mail' },
  { id: 'whatsapp', libelle: 'WhatsApp' },
]

// GET /api/admin/messages/clients
export interface ClientMessage {
  _id: string
  username: string
  telephone: string | null
  zone: string | null
  vip: boolean
  inscritLe: string
  desinscritLe: string | null
  offres: boolean // Peut recevoir une offre
}

// Cochable : pas désinscrit et, pour une offre, d'accord ou déjà livré (type pas encore choisi : comme une information)
export const peutEtreCoche = (c: Pick<ClientMessage, 'desinscritLe' | 'offres'>, type: TypeMessage | '') =>
  !c.desinscritLe && (type !== 'offre' || c.offres)

export interface FiltresClients {
  zone: string
  commandes: '' | 'avec' | 'sans'
  formule: string
  vip: boolean
  du: string // YYYY-MM-DD
  au: string
  recherche: string
}
export const FILTRES_VIDES: FiltresClients = { zone: '', commandes: '', formule: '', vip: false, du: '', au: '', recherche: '' }

// Paramètres envoyés à l'API : seulement les filtres remplis ; une formule n'a de sens qu'avec « Avec commande »
export function parametresFiltres(f: FiltresClients): Record<string, string> {
  const p: Record<string, string> = {}
  if (f.zone) p.zone = f.zone
  if (f.commandes) p.commandes = f.commandes
  if (f.commandes === 'avec' && f.formule) p.formule = f.formule
  if (f.vip) p.vip = '1'
  if (f.du) p.du = f.du
  if (f.au) p.au = f.au
  const recherche = f.recherche.trim()
  if (recherche) p.recherche = recherche
  return p
}

// GET /api/admin/messages et GET /api/admin/messages/:id
export type EtatEmail = 'envoye' | 'echec' | null
export type EtatWhatsApp = 'a_faire' | 'fait' | null
export interface ResumeEnvoi {
  _id: string
  createdAt: string
  type: TypeMessage
  auteur: string
  canaux: Canal[]
  objet: string
  extrait: string
  compteurs: { destinataires: number; emailEnvoyes: number; emailEchecs: number; whatsappFait: number; whatsappAFaire: number }
}
export interface DestinataireEnvoi {
  user: string
  username: string
  telephone: string | null
  email: EtatEmail
  erreur: string | null
  whatsapp: EtatWhatsApp
  texteWhatsApp: string
}
export interface DetailEnvoi {
  _id: string
  createdAt: string
  type: TypeMessage
  auteur: string
  canaux: Canal[]
  objet: string
  texte: string
  destinataires: DestinataireEnvoi[]
}

// Personnalisation, identique au serveur : {prenom} = premier mot du nom du compte (vide si pas de nom)
export const prenom = (username?: string | null) => (username ?? '').trim().split(/\s+/)[0] ?? ''
export const personnaliser = (texte: string, username?: string | null) => texte.split('{prenom}').join(prenom(username))
export const texteWhatsApp = (texte: string, username?: string | null) => `${personnaliser(texte, username)}\n\n${LIGNE_STOP}`

// Numéro pour wa.me, même règle que normaliserTelephone (back/src/utils/texte.js) : « 97 00 00 00 », « +229 01… »
// -> « 229… ». Un numéro hors de cette règle garde ses seuls chiffres : WhatsApp dira lui-même s'il est invalide.
export function numeroWhatsApp(telephone: string): string {
  const n = telephone.replace(/[\s.()-]/g, '').replace(/^(\+|00)/, '')
  const complet = /^(\d{8}|\d{10})$/.test(n) ? `229${n}` : n
  return /^229(\d{8}|\d{10})$/.test(complet) ? complet : n.replace(/\D/g, '')
}
export const lienWhatsAppClient = (telephone: string, texte: string) =>
  `https://wa.me/${numeroWhatsApp(telephone)}?text=${encodeURIComponent(texte)}`

// « 8 déc. 2026, 14:05 », à l'heure de Cotonou
export const dateHeure = (d: string) => new Date(d).toLocaleString('fr-FR', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Porto-Novo',
})
