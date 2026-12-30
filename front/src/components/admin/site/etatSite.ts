// Écran « Site public », vue d'ensemble « Votre site » (docs-internes/admin/PLAN-site-public-v2.md, lots 1 et 2) :
// parties du site, état de chacune et alertes, calculés dans le navigateur d'après GET /api/admin/site et les packs.
// Les alertes décrivent le site tel que les visiteurs le voient (contenu publié, sinon contenu par défaut).
import { PHOTOS, TITRES_FRISE } from '@/config/photos'
import { textesManquants, type Pack } from '@/services/packs'
import { formaterPrix, FORMULES_DU_CODE } from '@/config/formules'
import { EMPLACEMENTS_FRISE, jourCotonou, type PrixSite } from '@/services/valeursSite'
import {
  NOMS_TEXTES_CARTE, TITRES_CONTENUS, actualitesPubliees, bandeauPublie, dateLisible, faqPubliee, formulesPubliees, infosPubliees, nomCourt,
  photosPubliees, temoignagesPublies, type CartesAuto, type CleContenu, type ContenusSite,
} from './champsSite'

export interface Partie { cle: CleContenu; titre: string; description: string; ancre: string }

// Ordre de la vue d'ensemble et du menu ; `ancre` : page publique ouverte par « Voir sur le site »
export const PARTIES: Partie[] = [
  { cle: 'infos', description: 'WhatsApp, horaires, livraison, paiement, réseaux et mentions légales.', ancre: '/#contact' },
  { cle: 'bandeau', description: 'Le message en bas des pages du site, avec ses dates.', ancre: '/' },
  { cle: 'formules', description: 'Les cartes des packs sur l\'accueil.', ancre: '/#formules' },
  { cle: 'faq', description: 'Les réponses aux questions des visiteurs.', ancre: '/#faq' },
  { cle: 'actualites', description: 'Les nouvelles d\'Ahitché sur l\'accueil.', ancre: '/#actualites' },
  { cle: 'photos', description: 'Les 5 photos « De la ferme à votre porte ».', ancre: '/#ferme' },
  { cle: 'temoignages', description: 'Les avis de clients ajoutés par l\'équipe.', ancre: '/#temoignages' },
].map(p => ({ ...p, cle: p.cle as CleContenu, titre: TITRES_CONTENUS[p.cle as CleContenu] }))

export const estCleContenu = (v: unknown): v is CleContenu => typeof v === 'string' && Object.keys(TITRES_CONTENUS).includes(v)

export type EtatPartie = 'enLigne' | 'brouillon' | 'defaut'
// Carte de la vue d'ensemble et entrée du menu : `publication` en clair (« Publié le … par … »)
export interface ResumePartie extends Partie { etat: EtatPartie; publication: string; alertes: string[] }
export const LIBELLES_ETAT: Record<EtatPartie, string> = {
  enLigne: 'En ligne',
  brouillon: 'Modifications non publiées',
  defaut: 'Contenu par défaut',
}

// Brouillon (formulaire modifié ou brouillon gardé sur l'appareil) d'abord, puis publié ou jamais publié
export const etatPartie = (publie: boolean, modifie: boolean): EtatPartie => (modifie ? 'brouillon' : publie ? 'enLigne' : 'defaut')

// « 1 modification non publiée », « 3 modifications non publiées »
export const texteModifications = (n: number) => `${n} modification${n > 1 ? 's' : ''} non publiée${n > 1 ? 's' : ''}`

// « 14 h 32 », heure de Cotonou
export const heureCourte = (d: string) => new Date(d)
  .toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Porto-Novo' })
  .replace(':', ' h ')

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const enListe = (mots: string[]) => (mots.length > 1 ? `${mots.slice(0, -1).join(', ')} et ${mots[mots.length - 1]}` : mots[0] ?? '')

interface DonneesAlertes { contenus: ContenusSite; cartesAuto: CartesAuto; packs: readonly Pack[]; prix: PrixSite; aujourdhui?: string }

// Alertes de chaque partie : ce qui ne s'affiche pas comme prévu, ou ce qui manque
export function alertesSite({ contenus, cartesAuto, packs, prix, aujourdhui = jourCotonou() }: DonneesAlertes): Record<CleContenu, string[]> {
  const infos = infosPubliees(contenus.infos)
  const mentions = [
    !infos.editeur && 'l\'éditeur du site',
    !infos.responsablePublication && 'le responsable de la publication',
    !infos.responsableDonnees && 'le responsable des données',
  ].filter((m): m is string => !!m)

  const bandeau = bandeauPublie(contenus.bandeau)
  const alertesBandeau: string[] = []
  if (bandeau.actif && bandeau.fin && bandeau.fin < aujourdhui) {
    alertesBandeau.push(`Bandeau terminé : son dernier jour était le ${dateLisible(bandeau.fin)}. Il ne s'affiche plus sur le site.`)
  } else if (bandeau.actif && bandeau.debut && bandeau.debut > aujourdhui) {
    alertesBandeau.push(`Bandeau à venir : il s'affichera à partir du ${dateLisible(bandeau.debut)}.`)
  }

  // Formules : pack ouvert sans carte (texte manquant), carte du code affichée sans prix de vente en base
  const nomDe = (slug: string) => packs.find(p => p.slug === slug)?.nom ?? slug
  const alertesFormules = Object.entries(cartesAuto)
    .filter(([, a]) => !a.carte && a.manquants.length)
    .map(([slug, a]) => `${nomDe(slug)} est ouvert à la commande, mais sa carte n'apparaît pas : il manque ${textesManquants(a.manquants, NOMS_TEXTES_CARTE)}.`)
  const cartes = formulesPubliees(contenus.formules, packs.length ? packs : undefined, cartesAuto)
  for (const f of FORMULES_DU_CODE) {
    const pack = packs.find(p => p.slug === f.slug)
    if (cartes[f.slug]?.afficher && pack?.statut === 'actif' && !pack.bientotDisponible && prix[f.slug] === null) {
      alertesFormules.push(`${nomCourt(pack.nom)} : pas de prix de vente dans « Formules et prix ». Le site affiche le prix de secours, ${formaterPrix(f.prix)} FCFA.`)
    }
  }

  const masquees = faqPubliee(contenus.faq).filter(q => !q.visible)
  const alertesFaq = masquees.length === 1
    ? [`1 question masquée : « ${masquees[0]!.question} » n'apparaît pas sur le site.`]
    : masquees.length ? [`${pluriel(masquees.length, 'question')} masquées : elles n'apparaissent pas sur le site.`] : []

  const alertesActualites = actualitesPubliees(contenus.actualites, infos).length
    ? []
    : ['Aucune actualité : la section n\'apparaît pas sur l\'accueil.']

  const photos = photosPubliees(contenus.photos)
  const alertesPhotos = EMPLACEMENTS_FRISE
    .filter(cle => !photos[cle].url && !(PHOTOS[cle] as { fichier?: string }).fichier)
    .map(cle => `Étape « ${TITRES_FRISE[cle]} » : pas encore de photo, le site affiche « Photo à fournir ».`)

  const alertesTemoignages = temoignagesPublies(contenus.temoignages)
    .filter(t => !t.accordLe)
    .map(t => `Témoignage de ${t.prenom} : sans date d'accord. Si la personne a accepté par écrit, ajoutez la date ; sinon, supprimez ce témoignage et publiez.`)

  return {
    infos: mentions.length ? [`Mentions légales incomplètes : ${enListe(mentions)} ${mentions.length > 1 ? 'manquent' : 'manque'}.`] : [],
    bandeau: alertesBandeau,
    formules: alertesFormules,
    faq: alertesFaq,
    actualites: alertesActualites,
    photos: alertesPhotos,
    temoignages: alertesTemoignages,
  }
}
