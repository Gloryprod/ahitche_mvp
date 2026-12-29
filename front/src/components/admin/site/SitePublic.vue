<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import { RouterLink, onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useMediaQuery } from '@vueuse/core'
import { useToast } from 'vue-toastification'
import Swal, { type SweetAlertOptions } from 'sweetalert2'
import {
  ArrowLeft, CircleCheck, ExternalLink, Eye, History, Info, LayoutGrid, PanelsTopLeft, PenLine, RotateCcw, Send, ShieldCheck, TriangleAlert, X,
} from 'lucide-vue-next'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { appliquerInfos } from '@/config/contact'
import { PRODUITS_INCLUS, appliquerFormules } from '@/config/formules'
import { appliquerFaq } from '@/config/faq'
import { appliquerActualites } from '@/config/actualites'
import { appliquerPhotos } from '@/config/photos'
import { appliquerTemoignages } from '@/config/temoignages'
import { messageErreur } from '@/services/erreurs'
import { usePacks } from '@/composables/usePacks'
import BandeauAnnonce from '@/components/layout/BandeauAnnonce.vue'
import OngletFormules from './OngletFormules.vue'
import OngletFaq from './OngletFaq.vue'
import OngletActualites from './OngletActualites.vue'
import OngletPhotos from './OngletPhotos.vue'
import OngletTemoignages from './OngletTemoignages.vue'
import HistoriqueVersions from './HistoriqueVersions.vue'
import CadreApercu from './CadreApercu.vue'
import ApercuDansCadre from './ApercuDansCadre.vue'
import ApercuInfos from './ApercuInfos.vue'
import VueEnsembleSite from './VueEnsembleSite.vue'
import PastilleEtat from './PastilleEtat.vue'
import EncadreRegle from './EncadreRegle.vue'
import SqueletteSite from './SqueletteSite.vue'
import { PARTIES, alertesSite, estCleContenu, etatPartie, heureCourte, texteModifications, type ResumePartie } from './etatSite'
import { brouillonLisible, ecrireBrouillon, effacerBrouillon, jeterBrouillons, lireBrouillon, type Brouillon } from './brouillonsSite'
import {
  JOURS_SEMAINE, annonceLivraison, formaterNumero, lienBandeauValide, valeursVariables, type BandeauSite,
  type CarteActualite, type EmplacementFrise, type InfosSite, type PhotosSite, type QuestionFaq, type TemoignageSite, type TextesFormules,
} from '@/services/valeursSite'
import {
  CHAMPS_BANDEAU, CHAMPS_INFOS, CLE_APERCU, PACKS_DU_CODE, champsFormules, formulesEnFormulaire, STYLE_SWAL, TITRES_CONTENUS, actualitesAEnvoyer, actualitesEnFormulaire, actualitesPubliees,
  bandeauAEnvoyer, bandeauPublie, cartesAutoCompletes, champDeLErreur, changements, controlerActualites, controlerFaq, controlerFormules, dateHeure, ecartsActualites,
  ecartsFaq, faqAEnvoyer, faqEnFormulaire, faqPubliee, formulesAEnvoyer, formulesApresEnvoi, formulesPubliees, infosAEnvoyer, infosPubliees, lignesActualites, lignesFaq,
  lireReponseSite, periodeBandeau,
  controlerPhotos, controlerTemoignages, copierPhotos, copierTemoignages, ecartsPhotos, ecartsTemoignages, lignesPhotos, lignesTemoignages,
  photosAEnvoyer, photosPubliees, temoignagesAEnvoyer, temoignagesPublies, ecartsValeurs, versionPrecedente,
  type CarteFormulaire, type Changement, type CleContenu, type ContenuEcran, type ContenusSite, type EcartsVersion, type LigneVersion,
  type QuestionFormulaire, type ReponseSite, type TailleApercu, type Version,
} from './champsSite'

// « Site public » (docs-internes/admin/CONTRAT-site-public-A.md à -D.md), section « site » : lecture admin et
// coordinateur, publication admin seulement (le serveur fait foi). Lot A : infos pratiques et bandeau d'annonce ;
// lot B : cartes des formules, une par pack de la base (le prix, lui, se modifie dans « Formules et prix ») ; lot C : questions
// fréquentes et actualités ; lot D : photos de la frise de l'accueil et témoignages. Chaque onglet :
// formulaire prérempli (valeurs publiées, sinon celles du code), aperçu en direct, publication confirmée et
// historique des 10 dernières versions. Plan v2 (docs-internes/admin/PLAN-site-public-v2.md), lots 1 et 2 : vue
// d'ensemble « Votre site » (état et alertes de chaque partie), partie ouverte lue dans l'adresse (?onglet=…), barre
// de publication, brouillon gardé dans le navigateur, encadré après publication, historique avec ses changements.

const toast = useToast()
const queryClient = useQueryClient()
const auth = useAuthStore()
const ecriture = computed(() => peutEcrire(auth.role.value, 'site'))

const CLE_REQUETE = ['site-public']
const { data, isLoading, isError } = useQuery({
  queryKey: CLE_REQUETE,
  queryFn: async (): Promise<ReponseSite> => lireReponseSite((await api.get('/api/admin/site')).data),
})
const contenusSite = computed(() => data.value?.contenus)
const prixBase = computed(() => lireReponseSite(data.value).prix) // Prix de vente de la base (lecture seule)
const cartesAuto = computed(() => data.value?.cartesAuto ?? {}) // Packs ouverts à la commande sans carte publiée

// Partie ouverte : « ?onglet=formules » (lien de « Formules et prix », bouton précédent du navigateur), sinon la vue
// d'ensemble « Votre site »
const route = useRoute()
const partie = computed<CleContenu | null>(() => {
  const demande = route.query.onglet
  return estCleContenu(demande) ? demande : null
})
const CLES = PARTIES.map(p => p.cle)
// Carte ouverte dans l'éditeur des Formules : « ?onglet=formules&carte=<slug> » (bouton précédent du navigateur)
const router = useRouter()
const carteOuverte = computed({
  get: () => (partie.value === 'formules' && typeof route.query.carte === 'string' ? route.query.carte : ''),
  set: (slug: string) => { void router.push({ query: { onglet: 'formules', ...(slug ? { carte: slug } : {}) } }) },
})

// Aperçu (lot 4), rendu dans l'iframe de CadreApercu : sous 1280 px, « Modifier | Aperçu » montre l'un ou l'autre (rien
// n'est démonté, la saisie reste) ; dès 1280 px, l'aperçu est à côté du formulaire
type VuePartie = 'modifier' | 'apercu'
const vue = ref<VuePartie>('modifier')
const taille = ref<TailleApercu>('telephone')
// Dès 1280 px, la barre « Modifier | Aperçu » est masquée : le formulaire et le cadre ne sont plus des onglets
const large = useMediaQuery('(min-width: 1280px)')
const corpsApercu = ref<HTMLElement | null>(null)
provide(CLE_APERCU, cle => (partie.value === cle ? corpsApercu.value : null))
watch(partie, () => { vue.value = 'modifier' })
const onglets = ref<HTMLElement | null>(null)
let positionFormulaire = 0 // Retour à « Modifier » : le formulaire reprend là où il était
async function choisirVue(v: VuePartie) {
  if (v === vue.value) return
  if (v === 'apercu') positionFormulaire = scrollY
  vue.value = v
  await nextTick()
  if (v === 'modifier') return scrollTo({ top: positionFormulaire, behavior: 'instant' })
  // L'aperçu commence juste sous les onglets
  const haut = document.getElementById('cadre-apercu')?.getBoundingClientRect().top
  const bas = onglets.value?.getBoundingClientRect().bottom ?? 0
  if (haut !== undefined && (haut < bas || haut > innerHeight / 2)) scrollBy({ top: haut - bas - 8, behavior: 'instant' })
}

// Packs de la base : une carte chacun dans l'onglet Formules (rempli seulement avec la liste, pour n'en oublier aucun)
const { packs, chargementPacks, erreurPacks } = usePacks()
const packsPrets = computed(() => !chargementPacks.value && !erreurPacks.value && packs.value.length > 0)
const packsCartes = computed(() => (packs.value.length ? packs.value : PACKS_DU_CODE))

// --- Formulaires : remplis une fois au chargement, puis après chaque publication ---
const infos = reactive<InfosSite>(infosPubliees(undefined))
const bandeau = reactive<BandeauSite>(bandeauPublie(undefined))
const formules = ref<TextesFormules>(formulesEnFormulaire(formulesPubliees(undefined)))
const faq = ref<QuestionFormulaire[]>([])
const actualites = ref<CarteFormulaire[]>([])
const photos = reactive<PhotosSite>(photosPubliees(undefined))
const temoignages = ref<TemoignageSite[]>([])
const televersement = ref<EmplacementFrise | ''>('') // Photo en cours d'envoi : publication des photos impossible
const rempli = reactive<Record<CleContenu, boolean>>({
  infos: false, bandeau: false, formules: false, faq: false, actualites: false, photos: false, temoignages: false,
})
// Infos pratiques du site : variables de la FAQ et des actualités, réseaux de la carte « Suivez-nous » du code
const infosDuSite = computed(() => infosPubliees(contenusSite.value?.infos))
const variables = computed(() => valeursVariables(infosDuSite.value, PRODUITS_INCLUS.length))

const formulaire = (cle: CleContenu): unknown => ({
  infos, bandeau, formules: formules.value, faq: faq.value, actualites: actualites.value, photos, temoignages: temoignages.value,
}[cle])
// Point de départ des modifications de chaque partie : le formulaire tel que rempli et la version en ligne d'alors
const depart = reactive(Object.fromEntries(CLES.map(c => [c, { formulaire: '', version: null }])) as Record<CleContenu, { formulaire: string; version: string | null }>)
// Modifiée dans cet écran (saisie, brouillon repris) ; une partie non touchée suit la version en ligne
const touchee = (cle: CleContenu) => rempli[cle] && JSON.stringify(formulaire(cle)) !== depart[cle].formulaire

function remplir(cle: CleContenu, contenus: ContenusSite) {
  if (cle === 'infos') Object.assign(infos, infosPubliees(contenus.infos))
  else if (cle === 'bandeau') Object.assign(bandeau, bandeauPublie(contenus.bandeau))
  else if (cle === 'formules') formules.value = formulesEnFormulaire(formulesPubliees(contenus.formules, packsCartes.value, cartesAuto.value))
  else if (cle === 'faq') faq.value = faqEnFormulaire(faqPubliee(contenus.faq))
  else if (cle === 'photos') Object.assign(photos, copierPhotos(photosPubliees(contenus.photos)))
  else if (cle === 'temoignages') temoignages.value = copierTemoignages(temoignagesPublies(contenus.temoignages))
  else actualites.value = actualitesEnFormulaire(actualitesPubliees(contenus.actualites, infosPubliees(contenus.infos)))
  rempli[cle] = true
  depart[cle] = { formulaire: JSON.stringify(formulaire(cle)), version: contenus[cle]?.versions?.[0]?._id ?? null }
}

const jamaisPublie = (cle: CleContenu) => !!contenusSite.value && !contenusSite.value[cle]
const versions = (cle: CleContenu): Version[] => contenusSite.value?.[cle]?.versions ?? []

// --- Ce qui change par rapport au site ---
const envoiInfos = computed(() => infosAEnvoyer(infos))
const envoiBandeau = computed(() => bandeauAEnvoyer(bandeau))
const formulesDuSite = computed(() => formulesPubliees(contenusSite.value?.formules, packsCartes.value, cartesAuto.value))
const envoiFormules = computed(() => formulesAEnvoyer(formules.value, cartesAuto.value, formulesDuSite.value))
const changementsInfos = computed(() => changements(CHAMPS_INFOS, infosPubliees(contenusSite.value?.infos), envoiInfos.value))
const changementsBandeau = computed(() => changements(CHAMPS_BANDEAU, bandeauPublie(contenusSite.value?.bandeau), envoiBandeau.value))
const changementsFormules = computed(() => changements(
  champsFormules(packsCartes.value), formulesDuSite.value, formulesApresEnvoi(envoiFormules.value, formulesDuSite.value, cartesAuto.value),
))
const envoiFaq = computed(() => faqAEnvoyer(faq.value))
const envoiActualites = computed(() => actualitesAEnvoyer(actualites.value))
const changementsFaq = computed(() => ecartsFaq(faqPubliee(contenusSite.value?.faq), envoiFaq.value))
const changementsActualites = computed(() => ecartsActualites(actualitesPubliees(contenusSite.value?.actualites, infosDuSite.value), envoiActualites.value))
const photosDuSite = computed(() => photosPubliees(contenusSite.value?.photos))
const envoiPhotos = computed(() => photosAEnvoyer(photos))
const envoiTemoignages = computed(() => temoignagesAEnvoyer(temoignages.value))
const changementsPhotos = computed(() => ecartsPhotos(photosAEnvoyer(photosDuSite.value), envoiPhotos.value))
const changementsTemoignages = computed(() => ecartsTemoignages(temoignagesPublies(contenusSite.value?.temoignages), envoiTemoignages.value))
const listeChangementsDe = (cle: CleContenu) => ({
  infos: changementsInfos, bandeau: changementsBandeau, formules: changementsFormules, faq: changementsFaq, actualites: changementsActualites,
  photos: changementsPhotos, temoignages: changementsTemoignages,
}[cle].value)
const aChange = (cle: CleContenu) => listeChangementsDe(cle).length > 0

// --- Aperçu en direct ---
const apercuNumero = computed(() => formaterNumero(envoiInfos.value.whatsappNumero))
const numeroValide = computed(() => /^229(\d{8}|\d{10})$/.test(envoiInfos.value.whatsappNumero))
const apercuBandeau = computed<BandeauSite>(() => ({
  ...envoiBandeau.value,
  message: envoiBandeau.value.message || 'Votre message apparaîtra ici.',
  lien: envoiBandeau.value.texteLien ? envoiBandeau.value.lien : '',
}))
const MESSAGES = [
  { cle: 'commande', libelle: 'Commander un pack', aide: 'Boutons « Commander » du menu, du haut de l\'accueil et du bouton flottant.' },
  { cle: 'premiereCommande', libelle: 'Première commande', aide: 'Section « Comment ça marche ».' },
  { cle: 'complements', libelle: 'Compléments de la semaine', aide: 'Section « Disponible cette semaine ».' },
  { cle: 'fondateur', libelle: 'Client fondateur', aide: 'Section des témoignages.' },
] as const
// Libellés identiques à ceux de CHAMPS_INFOS (messages d'erreur du serveur)
const CHAMPS_MENTIONS = [
  { id: 'editeur', libelle: 'Éditeur du site', exemple: 'Nom du porteur du projet', aide: 'Nom et prénoms complets du porteur. Affiché dans les Mentions légales et les CG ; « (projet en cours d\'immatriculation) » s\'ajoute seul.' },
  { id: 'responsablePublication', libelle: 'Responsable de la publication', exemple: 'Nom et fonction', aide: 'Mentions légales.' },
  { id: 'responsableDonnees', libelle: 'Responsable des données', exemple: 'Nom ou entité', aide: 'Politique de confidentialité.' },
] as const

// --- Erreurs : à côté du champ nommé par le serveur, sinon en haut du formulaire ---
const erreurs = reactive<Record<CleContenu, { champ: string; message: string }>>({
  infos: { champ: '', message: '' },
  bandeau: { champ: '', message: '' },
  formules: { champ: '', message: '' },
  faq: { champ: '', message: '' },
  actualites: { champ: '', message: '' },
  photos: { champ: '', message: '' },
  temoignages: { champ: '', message: '' },
})
const idChamp = (id: string) => `champ-site-${id.replace(/\./g, '-')}`
const erreurDe = (cle: CleContenu, champ: string) => (erreurs[cle].champ === champ ? erreurs[cle].message : '')
const attributsErreur = (cle: CleContenu, champ: string) => (erreurDe(cle, champ)
  ? { 'aria-invalid': 'true' as const, 'aria-describedby': `${idChamp(champ)}-erreur` }
  : {})

// Identifiants des éléments du formulaire, pour retrouver le champ d'une erreur « Question 3 : … »
const idsDe = (cle: CleContenu) => (cle === 'faq' ? faq.value : cle === 'actualites' ? actualites.value : cle === 'temoignages' ? temoignages.value : [])
  .map(e => e.id)

async function signaler(cle: CleContenu, message: string, champ = champDeLErreur(cle, message, idsDe(cle), packsCartes.value)) {
  erreurs[cle] = { champ, message }
  vue.value = 'modifier' // Sous 1280 px, depuis « Aperçu » : le champ en faute est dans l'autre vue
  await nextTick()
  const cible = champ ? document.getElementById(idChamp(champ)) : document.getElementById(`erreur-haut-${cle}`)
  cible?.focus()
  cible?.scrollIntoView({ block: 'center' })
}

// Contrôles simples avant l'envoi (le serveur refait tout)
function controler(cle: CleContenu): { champ: string; message: string } | null {
  if (cle === 'infos') {
    if (!numeroValide.value) return { champ: 'whatsappNumero', message: 'Numéro WhatsApp : 229 suivi de 8 ou 10 chiffres (ex. +229 01 23 45 67 89).' }
    if (!infos.horaires.jours.length) return { champ: 'horaires.jours', message: 'Jours d\'ouverture : choisissez au moins un jour.' }
    if (infos.horaires.ouverture >= infos.horaires.fermeture) return { champ: 'horaires.fermeture', message: 'Horaires : l\'heure d\'ouverture doit précéder l\'heure de fermeture.' }
    return null
  }
  if (cle === 'formules') return controlerFormules(envoiFormules.value, packsCartes.value)
  if (cle === 'faq') return controlerFaq(envoiFaq.value)
  if (cle === 'actualites') return controlerActualites(envoiActualites.value)
  if (cle === 'photos') return controlerPhotos(envoiPhotos.value)
  if (cle === 'temoignages') return controlerTemoignages(envoiTemoignages.value)
  const b = envoiBandeau.value
  if (b.lien && !lienBandeauValide(b.lien)) return { champ: 'lien', message: 'Lien du bandeau : une page du site (ex. /blog) ou une adresse https://wa.me/…' }
  if (b.debut && b.fin && b.fin < b.debut) return { champ: 'fin', message: 'Fin du bandeau : ne peut pas précéder le début.' }
  return null
}

// --- Confirmation : la liste de ce qui change ---
const echapper = (texte: string) => texte.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]!))
const listeChangements = (liste: Changement[]) => `<ul style="text-align:left;font-size:.875rem;line-height:1.45;margin:0;padding:0;list-style:none">${liste
  .map(c => `<li style="padding:.5rem 0;border-top:1px solid var(--color-creme2)"><strong>${echapper(c.libelle)}</strong><br><span style="color:var(--color-gris)">Avant : ${echapper(c.avant)}</span><br>Après : ${echapper(c.apres)}</li>`)
  .join('')}</ul>`

// Dernière publication faite ici, par partie : encadré affiché jusqu'à la modification suivante. Cache public du
// serveur (60 s, puis 300 s de reprise) : le site affiche la nouvelle version d'ici 5 minutes.
const publication = reactive<Record<CleContenu, Version | null>>({
  infos: null, bandeau: null, formules: null, faq: null, actualites: null, photos: null, temoignages: null,
})
const annonceSucces = ref('')
const boiteSucces = ref<HTMLElement | null>(null)
const auteur = (v: Version) => v.publiePar.nom || 'un administrateur'
const texteSucces = (v: Version) => `Publié à ${heureCourte(v.publieLe)} par ${auteur(v)}.`

// Met à jour l'écran (et le site de cet onglet) avec la réponse du serveur ; le message du serveur est affiché tel quel
type ContenuRecu = ContenuEcran<InfosSite> | ContenuEcran<BandeauSite> | ContenuEcran<TextesFormules> | ContenuEcran<QuestionFaq[]>
  | ContenuEcran<CarteActualite[]> | ContenuEcran<PhotosSite> | ContenuEcran<TemoignageSite[]> | null
function enregistrerReponse(cle: CleContenu, contenu: ContenuRecu, message: string) {
  const avant = versions(cle)[0]?._id
  const publiee = !!contenu?.versions?.[0] && contenu.versions[0]._id !== avant
  const actuel = lireReponseSite(data.value)
  // Actualités jamais publiées : la carte « Suivez-nous » du code suit les réseaux publiés, sans brouillon perdu
  const suivreReseaux = cle === 'infos' && !actuel.contenus.actualites && !modifiee('actualites')
  const contenus = { ...actuel.contenus, [cle]: contenu } as ContenusSite
  // Une carte publiée n'est plus automatique
  const publiees = cle === 'formules' && contenu ? (contenu.valeurs as TextesFormules) : {}
  const restantes = Object.fromEntries(Object.entries(actuel.cartesAuto).filter(([slug]) => !(slug in publiees)))
  queryClient.setQueryData<ReponseSite>(CLE_REQUETE, { contenus, prix: actuel.prix, cartesAuto: restantes })
  remplir(cle, contenus)
  if (suivreReseaux) remplir('actualites', contenus)
  if (cle === 'infos' && contenus.infos) appliquerInfos(contenus.infos.valeurs)
  // Site de cet onglet : cartes des packs actifs, cartes automatiques restantes comprises, comme le serveur
  const nomsActifs = packs.value.length ? Object.fromEntries(packs.value.filter(p => p.statut === 'actif').map(p => [p.slug, p.nom])) : undefined
  if (cle === 'formules' && contenus.formules) {
    appliquerFormules({ ...cartesAutoCompletes(restantes), ...contenus.formules.valeurs }, actuel.prix, nomsActifs)
  }
  if (cle === 'faq' && contenus.faq) appliquerFaq(contenus.faq.valeurs)
  if (cle === 'actualites' && contenus.actualites) appliquerActualites(contenus.actualites.valeurs)
  if (cle === 'photos' && contenus.photos) appliquerPhotos(contenus.photos.valeurs)
  if (cle === 'temoignages' && contenus.temoignages) appliquerTemoignages(contenus.temoignages.valeurs)
  if (publiee) {
    publication[cle] = contenu!.versions[0]!
    annonceSucces.value = `${TITRES_CONTENUS[cle]} : ${texteSucces(contenu!.versions[0]!)} Le site se met à jour d'ici 5 minutes.`
    // Publié depuis la barre du bas ou l'historique : l'encadré, en haut de la partie, doit se voir (saut direct : un
    // défilement doux est interrompu quand la barre disparaît)
    void nextTick(() => boiteSucces.value?.scrollIntoView({ block: 'start', behavior: 'instant' }))
  } else {
    toast.info(message) // « Aucun changement : rien n'a été publié. », « Cette version est déjà celle du site… »
  }
}

const envoi = ref<CleContenu | ''>('')
const OBJETS_PUBLICATION: Record<CleContenu, string> = {
  infos: 'les infos pratiques', bandeau: 'le bandeau d\'annonce', formules: 'les cartes des packs', faq: 'les questions fréquentes', actualites: 'les actualités',
  photos: 'les photos de la frise', temoignages: 'les témoignages',
}

// Confirmation avant un envoi : SweetAlert2 rend le focus à l'élément d'avant (le bouton « Publier ») un instant après
// sa fermeture. `fermee` attend ce moment : un refus du serveur arrivé très vite met ensuite le focus sur le champ en faute.
async function confirmer(options: SweetAlertOptions) {
  let fin = () => {}
  const fermeture = new Promise<void>(r => { fin = r })
  const { isConfirmed } = await Swal.fire({ ...STYLE_SWAL, ...options, didClose: () => fin() })
  // 1 s au plus : une autre fenêtre ouverte entre-temps annule ce retour du focus, et `didClose` avec lui
  const fermee = Promise.race([fermeture, new Promise<void>(r => setTimeout(r, 1000))])
  return { isConfirmed, fermee }
}

async function publier(cle: CleContenu) {
  if (!ecriture.value || envoi.value || (cle === 'photos' && televersement.value) || (cle === 'formules' && !packsPrets.value)) return
  erreurs[cle] = { champ: '', message: '' }
  const probleme = controler(cle)
  if (probleme) return signaler(cle, probleme.message, probleme.champ)
  const liste = listeChangementsDe(cle)
  if (!liste.length) return toast.info('Aucun changement par rapport au site.')
  const choix = await confirmer({
    title: `Publier ${OBJETS_PUBLICATION[cle]} ?`,
    html: `<p style="font-size:.875rem;margin-bottom:.5rem">Le site change dès la publication. Ce qui change :</p>${listeChangements(liste)}`,
    showCancelButton: true, confirmButtonText: 'Publier', cancelButtonText: 'Annuler', focusCancel: true,
  })
  if (!choix.isConfirmed) return
  envoi.value = cle
  try {
    const valeurs = {
      infos: envoiInfos, bandeau: envoiBandeau, formules: envoiFormules, faq: envoiFaq, actualites: envoiActualites, photos: envoiPhotos,
      temoignages: envoiTemoignages,
    }[cle].value
    const { data: r } = await api.put(`/api/admin/site/${cle}`, { valeurs })
    enregistrerReponse(cle, r.contenu, r.message)
  } catch (err) {
    await choix.fermee
    await signaler(cle, messageErreur(err, 'La publication a échoué. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

// --- Historique : voir une version, y revenir ---
interface VersionDetaillee {
  valeurs: InfosSite | BandeauSite | TextesFormules | QuestionFaq[] | CarteActualite[] | PhotosSite | TemoignageSite[]
  publieLe: string
  publiePar: { nom: string }
}
const cacheVersions = new Map<string, VersionDetaillee>()
async function chargerVersion(cle: CleContenu, id: string): Promise<VersionDetaillee> {
  const cleCache = `${cle}:${id}`
  const connue = cacheVersions.get(cleCache)
  if (connue) return connue
  const { data: v } = await api.get(`/api/admin/site/${cle}/versions/${id}`)
  cacheVersions.set(cleCache, v)
  return v
}

// Une version lue comme le site la lirait : ses lignes (« Voir »)
function enContenu<T>(valeurs: unknown): ContenuEcran<T> {
  return { valeurs: valeurs as T, updatedAt: '', versions: [] }
}
function lignesVersion(cle: CleContenu, valeurs: VersionDetaillee['valeurs']): LigneVersion[] {
  if (cle === 'photos') return lignesPhotos(photosPubliees(enContenu<PhotosSite>(valeurs)))
  if (cle === 'temoignages') return lignesTemoignages(temoignagesPublies(enContenu<TemoignageSite[]>(valeurs)))
  if (cle === 'faq') return lignesFaq(faqPubliee(enContenu<QuestionFaq[]>(valeurs)))
  if (cle === 'actualites') return lignesActualites(actualitesPubliees(enContenu<CarteActualite[]>(valeurs), infosDuSite.value))
  if (cle === 'infos') {
    const v = infosPubliees(enContenu<InfosSite>(valeurs))
    return CHAMPS_INFOS.map(c => ({ libelle: c.libelle, valeur: c.lire(v) }))
  }
  if (cle === 'bandeau') {
    const v = bandeauPublie(enContenu<BandeauSite>(valeurs))
    return CHAMPS_BANDEAU.map(c => ({ libelle: c.libelle, valeur: c.lire(v) }))
  }
  const v = formulesPubliees(enContenu<TextesFormules>(valeurs), packsCartes.value, cartesAuto.value)
  return champsFormules(packsCartes.value).map(c => ({ libelle: c.libelle, valeur: c.lire(v) }))
}
const contexteEcarts = () => ({ packs: packsCartes.value, cartesAuto: cartesAuto.value, infos: infosDuSite.value })
// Ce qui change si l'on revient à cette version (par rapport au site actuel)
const ecartsAvecLeSite = (cle: CleContenu, valeurs: VersionDetaillee['valeurs']): Changement[] =>
  ecartsValeurs(cle, contenusSite.value?.[cle]?.valeurs, valeurs, contexteEcarts())

// Ce qu'une version a changé : par rapport à la précédente (deux contenus chargés à l'ouverture), ou au contenu par défaut
async function ecartsVersion(cle: CleContenu, version: Version): Promise<EcartsVersion> {
  const { precedente, reference } = versionPrecedente(versions(cle), version._id)
  if (reference === 'inconnue') return { liste: [], reference }
  const [actuelle, avant] = await Promise.all([chargerVersion(cle, version._id), precedente ? chargerVersion(cle, precedente._id) : null])
  return { liste: ecartsValeurs(cle, avant?.valeurs, actuelle.valeurs, contexteEcarts()), reference }
}

const fenetre = reactive({ ouverte: false, cle: 'infos' as CleContenu, version: null as Version | null, chargement: false, erreur: '', lignes: [] as LigneVersion[] })
let declencheur: HTMLElement | null = null
const boutonFermer = ref<HTMLButtonElement | null>(null)

async function voir(cle: CleContenu, version: Version) {
  declencheur = document.activeElement instanceof HTMLElement ? document.activeElement : null
  Object.assign(fenetre, { ouverte: true, cle, version, chargement: true, erreur: '', lignes: [] })
  await nextTick()
  boutonFermer.value?.focus()
  try {
    const v = await chargerVersion(cle, version._id)
    fenetre.lignes = lignesVersion(cle, v.valeurs)
  } catch (err) {
    fenetre.erreur = messageErreur(err, 'Cette version n\'a pas pu être chargée.')
  } finally {
    fenetre.chargement = false
  }
}
function fermerFenetre() {
  fenetre.ouverte = false
  declencheur?.focus()
  declencheur = null
}

const estEnLigne = (cle: CleContenu, version: Version) => versions(cle)[0]?._id === version._id

async function revenir(cle: CleContenu, version: Version) {
  if (!ecriture.value || envoi.value) return
  erreurs[cle] = { champ: '', message: '' }
  let v: VersionDetaillee
  try {
    v = await chargerVersion(cle, version._id)
  } catch (err) {
    return toast.error(messageErreur(err, 'Cette version n\'a pas pu être chargée.'))
  }
  const liste = ecartsAvecLeSite(cle, v.valeurs)
  const brouillon = modifiee(cle)
  const choix = await confirmer({
    title: `Revenir à la version du ${dateHeure(version.publieLe)} ?`,
    html: `<p style="font-size:.875rem;margin-bottom:.5rem">Elle remplace tout de suite le contenu du site.${brouillon ? ' Vos modifications non publiées seront effacées.' : ''}</p>${liste.length ? listeChangements(liste) : '<p style="font-size:.875rem">Aucune différence avec le site actuel.</p>'}`,
    showCancelButton: true, confirmButtonText: 'Revenir à cette version', cancelButtonText: 'Annuler', focusCancel: true,
  })
  if (!choix.isConfirmed) return
  if (fenetre.ouverte) fermerFenetre()
  envoi.value = cle
  try {
    const { data: r } = await api.post(`/api/admin/site/${cle}/versions/${version._id}/restaurer`)
    enregistrerReponse(cle, r.contenu, r.message)
  } catch (err) {
    await choix.fermee
    await signaler(cle, messageErreur(err, 'Le retour à cette version a échoué.'), '')
  } finally {
    envoi.value = ''
  }
}

// --- Brouillons : modifications gardées dans ce navigateur, par compte et par partie, jusqu'à la publication ---
// (lecture seule : ni brouillon ni barre de publication)
const compte = computed(() => auth.user.value?.id ?? '')
const brouillonTrouve = reactive<Record<CleContenu, Brouillon | null>>({
  infos: null, bandeau: null, formules: null, faq: null, actualites: null, photos: null, temoignages: null,
}) // Brouillon d'une visite précédente, en attente de « Reprendre » ou « Effacer » : rien n'est écrit par-dessus
const brouillonRefuse = ref(false) // Le navigateur refuse de garder les brouillons (navigation privée, stockage plein)
// Aucun brouillon possible (navigateur qui refuse, compte inconnu) : la barre et l'avertissement le disent
const sansBrouillon = computed(() => brouillonRefuse.value || !compte.value)
const versionEnLigne = (cle: CleContenu) => versions(cle)[0] ?? null
const modifiee = (cle: CleContenu) => touchee(cle) && aChange(cle)
// Brouillon en attente de « Reprendre » ou « Effacer » : champs bloqués, pour que rien ne soit saisi sans être gardé
const figee = (cle: CleContenu) => !ecriture.value || !!brouillonTrouve[cle]
// Partie modifiée ici alors que quelqu'un a publié depuis (autre poste, autre onglet)
const depassee = (cle: CleContenu) => !brouillonTrouve[cle] && touchee(cle) && depart[cle].version !== (versionEnLigne(cle)?._id ?? null)

function chercherBrouillon(cle: CleContenu) {
  if (!ecriture.value || !compte.value) return
  // Illisible pour ce formulaire (format changé) ou identique au site : rien à reprendre
  brouillonTrouve[cle] = lireBrouillon(compte.value, cle, b => brouillonLisible(cle, b.valeurs, formulaire(cle))
    && JSON.stringify(b.valeurs) !== JSON.stringify(formulaire(cle)))
}
function garderBrouillon(cle: CleContenu) {
  if (!ecriture.value || !compte.value || !rempli[cle] || brouillonTrouve[cle]) return
  if (modifiee(cle)) brouillonRefuse.value = !ecrireBrouillon(compte.value, cle, formulaire(cle), depart[cle].version)
  else effacerBrouillon(compte.value, cle) // Seulement celui de cet onglet
}
function reprendre(cle: CleContenu) {
  const b = brouillonTrouve[cle]
  if (!b) return
  jeterBrouillons(compte.value, cle) // Repris par cet onglet, qui le réécrit à son nom
  if (cle === 'infos') Object.assign(infos, b.valeurs as InfosSite)
  else if (cle === 'bandeau') Object.assign(bandeau, b.valeurs as BandeauSite)
  else if (cle === 'photos') Object.assign(photos, b.valeurs as PhotosSite)
  else if (cle === 'faq') faq.value = b.valeurs as QuestionFormulaire[]
  else if (cle === 'actualites') actualites.value = b.valeurs as CarteFormulaire[]
  else if (cle === 'temoignages') temoignages.value = b.valeurs as TemoignageSite[]
  else {
    // Cartes des packs actuels seulement (un pack a pu être créé depuis) ; les autres gardent leurs réglages
    const d = b.valeurs as TextesFormules
    formules.value = formulesEnFormulaire(Object.fromEntries(Object.entries(formules.value).map(([slug, t]) => [slug, d[slug] ?? t])))
  }
  depart[cle].version = b.base // « Version plus ancienne » tant que quelqu'un a publié depuis
  brouillonTrouve[cle] = null
}
function jeter(cle: CleContenu) {
  jeterBrouillons(compte.value, cle)
  brouillonTrouve[cle] = null
}

// Chaque modification : erreur effacée (elle reviendra à la prochaine publication si besoin), brouillon mis à jour,
// encadré « Publié » retiré
for (const cle of CLES) {
  watch(() => JSON.stringify(formulaire(cle)), () => {
    erreurs[cle] = { champ: '', message: '' }
    garderBrouillon(cle)
  })
  // Publiée, annulée ou revenue au site sans que le formulaire change : brouillon de cet onglet effacé aussi
  watch(() => modifiee(cle), m => { if (m) publication[cle] = null; else garderBrouillon(cle) })
}

// Formulaires remplis au chargement (les formules avec la liste des packs), puis brouillon éventuel. Chaque nouvelle
// réponse (retour sur l'écran après le cache, publication ailleurs, pack créé) remet la version en ligne dans les
// parties non modifiées ; une partie modifiée garde sa saisie (avertissement « version plus ancienne »).
watch([contenusSite, packsPrets, packsCartes, cartesAuto], ([contenus]) => {
  if (!contenus) return
  for (const cle of CLES) {
    if (cle === 'formules' && !packsPrets.value) continue
    if (!rempli[cle]) {
      remplir(cle, contenus)
      chercherBrouillon(cle)
    } else if (!touchee(cle)) remplir(cle, contenus)
  }
}, { immediate: true })

// --- Vue d'ensemble : état, dernière publication et alertes de chaque partie ---
const alertes = computed(() => alertesSite({ contenus: lireReponseSite(data.value).contenus, cartesAuto: cartesAuto.value, packs: packs.value, prix: prixBase.value }))
const etat = (cle: CleContenu) => etatPartie(!jamaisPublie(cle), modifiee(cle) || !!brouillonTrouve[cle])
function lignePublication(cle: CleContenu): string {
  const v = versionEnLigne(cle)
  return v ? `Publié le ${dateHeure(v.publieLe)} par ${auteur(v)}.` : 'Jamais publié depuis cet écran.'
}
const resumes = computed<ResumePartie[]>(() => PARTIES.map(p => ({
  ...p, etat: etat(p.cle), publication: lignePublication(p.cle), alertes: alertes.value[p.cle],
})))
const titrePartie = ref<HTMLElement | null>(null)
const titreVueEnsemble = ref<HTMLElement | null>(null)
// Changement de partie : haut de page, et le titre reçoit le focus (lecteurs d'écran, clavier)
watch(partie, async (p) => {
  await nextTick()
  window.scrollTo({ top: 0 })
  ;(p ? titrePartie.value : titreVueEnsemble.value)?.focus({ preventScroll: true })
})

// --- Barre de publication de la partie ouverte ---
const nbModifications = computed(() => (partie.value && ecriture.value && modifiee(partie.value) ? listeChangementsDe(partie.value).length : 0))
const annonceBarre = computed(() => (nbModifications.value ? texteModifications(nbModifications.value) : ''))
const bloquee = computed(() => envoi.value !== '' || (partie.value === 'photos' && televersement.value !== '')
  || (partie.value === 'formules' && !packsPrets.value))
const noteBarre = computed(() => {
  if (partie.value === 'photos' && televersement.value) return 'Envoi d\'une photo en cours…'
  if (sansBrouillon.value) return 'Ce navigateur ne garde pas vos modifications : publiez avant de fermer la page.'
  return 'Gardées sur cet appareil jusqu\'à la publication.'
})

// Élément qui a le focus (saisie, Tab) caché par la barre, ou barre apparue sur le champ en cours : ramené au milieu
const barre = ref<HTMLElement | null>(null)
// Focus donné à la souris ou au doigt : pas de défilement entre l'appui et le relâchement, sinon le clic est perdu
let focusPointeur = false
const appuiPointeur = () => { focusPointeur = true }
// Écouté sur la fenêtre : après un clic sur un simple texte, le focus est sur le body, hors de ce bloc, et Tab part de là
const appuiClavier = () => { focusPointeur = false }
const surFocus = () => { if (!focusPointeur) garderChampVisible() }

function garderChampVisible() {
  const el = document.activeElement
  if (!(el instanceof HTMLElement) || el === document.body || barre.value?.contains(el) || onglets.value?.contains(el)) return
  const r = el.getBoundingClientRect()
  const o = onglets.value?.getBoundingClientRect()
  const sousBarre = !!barre.value && r.bottom > barre.value.getBoundingClientRect().top
  const sousOnglets = !!o && o.height > 0 && r.bottom > o.top && r.top < o.bottom
  if (sousBarre || sousOnglets) el.scrollIntoView({ block: 'center' })
}

async function annulerModifications(cle: CleContenu) {
  if (!ecriture.value || bloquee.value || !contenusSite.value) return
  const n = listeChangementsDe(cle).length
  const choix = await Swal.fire({
    ...STYLE_SWAL,
    icon: 'warning',
    title: 'Effacer les modifications ?',
    text: `${TITRES_CONTENUS[cle]} : ${texteModifications(n)} ${n > 1 ? 'seront effacées' : 'sera effacée'}. Vous retrouverez ${jamaisPublie(cle) ? 'le contenu par défaut' : 'la version en ligne'}.`,
    showCancelButton: true, confirmButtonText: 'Effacer', cancelButtonText: 'Garder', focusCancel: true,
  })
  if (choix.isConfirmed && contenusSite.value) remplir(cle, contenusSite.value) // Formulaire = site : brouillon effacé
}

// --- Avertissement avant de quitter une partie, l'écran ou la page avec des modifications non publiées ---
async function confirmerDepart(cles: CleContenu[]): Promise<boolean> {
  const liste = cles.filter(c => ecriture.value && modifiee(c))
  if (!liste.length) return true
  const noms = liste.map(c => `« ${TITRES_CONTENUS[c]} »`).join(', ')
  const { isConfirmed } = await Swal.fire({
    ...STYLE_SWAL,
    icon: 'warning',
    title: 'Modifications non publiées',
    text: `${noms} : le site ne change qu'après « Publier ». ${sansBrouillon.value
      ? 'Ce navigateur ne garde pas vos modifications : elles seront perdues.'
      : 'Vos modifications restent gardées sur cet appareil.'}`,
    showCancelButton: true, confirmButtonText: 'Quitter quand même', cancelButtonText: 'Rester', focusCancel: true,
  })
  return isConfirmed
}
onBeforeRouteUpdate((to, from) => {
  const quittee = estCleContenu(from.query.onglet) ? from.query.onglet : null
  return !quittee || to.query.onglet === quittee || confirmerDepart([quittee])
})
// Session expirée, déconnexion ou inactivité : départ sans question (session déjà coupée ; le brouillon reste gardé)
onBeforeRouteLeave(to => to.name === 'login' || !auth.user.value || confirmerDepart(CLES))
function avertirAvantFermeture(e: BeforeUnloadEvent) {
  if (!CLES.some(c => ecriture.value && modifiee(c))) return
  e.preventDefault()
  e.returnValue = '' // Anciens navigateurs
}
onMounted(() => {
  window.addEventListener('beforeunload', avertirAvantFermeture)
  window.addEventListener('keydown', appuiClavier, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', avertirAvantFermeture)
  window.removeEventListener('keydown', appuiClavier, true)
})

// Messages sur une seule ligne : Entrée ne crée pas de retour à la ligne (le serveur les refuse)
const sansRetourLigne = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault() }

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal disabled:opacity-80 aria-invalid:border-red-400'
const etiquette = 'block text-sm font-bold text-noir'
const lienMenu = (actif: boolean) => [
  'flex items-center gap-2 min-h-11 px-2.5 rounded-xl text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-foret',
  actif ? 'bg-foret/10 text-foret' : 'text-noir hover:bg-creme',
]
const erreurChamp = 'mt-1 text-sm font-semibold text-red-700'
</script>

<template>
  <div :class="['text-sm text-gris', partie ? '' : 'xl:grid xl:grid-cols-[13rem_minmax(0,1fr)] xl:gap-4 xl:items-start']" @pointerdown.capture="appuiPointeur" @focusin="surFocus">
    <!-- Annonces des lecteurs d'écran : toujours présentes, leur texte change -->
    <p class="sr-only" role="status">{{ annonceBarre }}</p>
    <p class="sr-only" role="status">{{ annonceSucces }}</p>

    <!-- Ordinateur : menu des parties, chacune avec sa pastille d'état. Une partie ouverte, il se masque : la place va
         au formulaire et à l'aperçu, et « Votre site » ramène au menu -->
    <nav aria-label="Parties du site" :class="[partie ? 'hidden' : 'hidden xl:block', 'sticky top-8 bg-white rounded-2xl p-2']">
      <ul class="space-y-0.5">
        <li>
          <RouterLink v-slot="{ href, navigate }" :to="{ query: {} }" custom>
            <a :href="href" :class="lienMenu(!partie)" :aria-current="!partie ? 'page' : undefined" @click="navigate">
              <LayoutGrid class="w-5 h-5 shrink-0 text-foret" aria-hidden="true" /> Votre site
            </a>
          </RouterLink>
        </li>
        <li v-for="p in resumes" :key="p.cle">
          <RouterLink v-slot="{ href, navigate }" :to="{ query: { onglet: p.cle } }" custom>
            <a :href="href" :class="lienMenu(partie === p.cle)" :aria-current="partie === p.cle ? 'page' : undefined" @click="navigate">
              <PastilleEtat :etat="p.etat" />
              <span class="flex-1 min-w-0">{{ p.titre }}</span>
              <span v-if="p.alertes.length" class="shrink-0 inline-flex items-center gap-0.5 text-sm font-bold text-amber-800" :title="`${p.alertes.length} alerte${p.alertes.length > 1 ? 's' : ''}`">
                <TriangleAlert class="w-3.5 h-3.5" aria-hidden="true" />{{ p.alertes.length }}<span class="sr-only"> alerte{{ p.alertes.length > 1 ? 's' : '' }}</span>
              </span>
            </a>
          </RouterLink>
        </li>
      </ul>
    </nav>

    <div class="space-y-4 min-w-0">
      <div class="bg-white p-4 rounded-2xl space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="mr-auto font-display font-bold text-xl text-noir flex items-center gap-2"><PanelsTopLeft class="w-5 h-5 text-foret" aria-hidden="true" /> Site public</h1>
          <span v-if="!ecriture" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-creme2 text-noir text-sm font-bold">
            <Eye class="w-4 h-4" aria-hidden="true" /> Lecture seule
          </span>
        </div>
        <p v-if="!partie">
          Les textes et photos du site, à modifier ici. Chaque publication est gardée : vous pouvez revenir à l'une des 10 dernières.
          <template v-if="!ecriture"> Seul l'administrateur publie.</template>
        </p>
      </div>

      <SqueletteSite v-if="isLoading" libelle="Chargement des contenus du site…" cartes :nombre="4" />
      <p v-else-if="isError" role="alert" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center">Les contenus du site n'ont pas pu être chargés.</p>

      <template v-else>
        <!-- ============ VUE D'ENSEMBLE « VOTRE SITE » ============ -->
        <section v-if="!partie" aria-labelledby="titre-vue-ensemble" class="space-y-3">
          <h2 id="titre-vue-ensemble" ref="titreVueEnsemble" tabindex="-1" class="font-display font-bold text-lg text-noir focus:outline-none">Votre site</h2>
          <VueEnsembleSite :parties="resumes" :ecriture="ecriture" />
        </section>

        <!-- ============ EN-TÊTE DE LA PARTIE OUVERTE ============ -->
        <template v-else>
          <RouterLink v-slot="{ href, navigate }" :to="{ query: {} }" custom>
            <a :href="href" class="inline-flex items-center gap-1.5 min-h-11 px-1 text-sm font-bold text-foret hover:text-savane focus-visible:outline-2 focus-visible:outline-foret rounded-lg" @click="navigate">
              <ArrowLeft class="w-4 h-4" aria-hidden="true" /> Votre site
            </a>
          </RouterLink>
          <div class="bg-white rounded-2xl p-4 space-y-2">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 id="titre-partie" ref="titrePartie" tabindex="-1" class="mr-auto font-display font-bold text-lg text-noir focus:outline-none">{{ TITRES_CONTENUS[partie] }}</h2>
              <PastilleEtat :etat="etat(partie)" texte />
            </div>
            <p>{{ lignePublication(partie) }}</p>
            <a :href="PARTIES.find(p => p.cle === partie)!.ancre" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 min-h-11 text-sm font-bold text-foret underline underline-offset-2 hover:text-savane">
              Voir sur le site <ExternalLink class="w-4 h-4" aria-hidden="true" /><span class="sr-only"> (nouvel onglet)</span>
            </a>
            <ul v-if="alertes[partie].length" class="rounded-xl border border-amber-200 bg-amber-50 p-2.5 space-y-1.5 text-amber-900">
              <li v-for="a in alertes[partie]" :key="a" class="flex items-start gap-2">
                <TriangleAlert class="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                <span class="min-w-0 break-words"><span class="sr-only">Alerte : </span>{{ a }}</span>
              </li>
            </ul>
          </div>

          <!-- Après une publication : jusqu'à la modification suivante -->
          <div v-if="publication[partie]" ref="boiteSucces" class="scroll-mt-20 flex items-start gap-3 rounded-2xl border border-green-200 bg-green-50 p-4 text-green-800">
            <CircleCheck class="w-5 h-5 shrink-0 mt-0.5 text-green-700" aria-hidden="true" />
            <div class="min-w-0">
              <p class="font-bold">{{ texteSucces(publication[partie]!) }} Le site se met à jour d'ici 5 minutes.</p>
              <a :href="PARTIES.find(p => p.cle === partie)!.ancre" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 min-h-11 font-bold text-foret underline underline-offset-2 hover:text-savane">
                Voir sur le site <ExternalLink class="w-4 h-4" aria-hidden="true" /><span class="sr-only"> (nouvel onglet)</span>
              </a>
            </div>
          </div>

          <!-- Brouillon d'une visite précédente -->
          <div v-if="ecriture && brouillonTrouve[partie]" class="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-amber-900">
            <p class="flex items-start gap-2 font-bold">
              <History class="w-5 h-5 shrink-0" aria-hidden="true" /> Modifications retrouvées (du {{ dateHeure(brouillonTrouve[partie]!.modifieLe) }})
            </p>
            <p v-if="brouillonTrouve[partie]!.base !== (versionEnLigne(partie)?._id ?? null)">
              Quelqu'un a publié cette partie pendant que vous la modifiiez<template v-if="versionEnLigne(partie)"> (le {{ dateHeure(versionEnLigne(partie)!.publieLe) }} par {{ auteur(versionEnLigne(partie)!) }})</template>.
              Si vous publiez, votre version remplacera la sienne : relisez la liste des changements.
            </p>
            <p v-else>Vos modifications non publiées de la dernière fois, gardées sur cet appareil.</p>
            <p class="font-semibold">Choisissez Reprendre ou Effacer pour pouvoir modifier.</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="cursor-pointer inline-flex items-center justify-center min-h-11 px-4 rounded-xl bg-foret text-white font-bold hover:bg-savane focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foret" @click="reprendre(partie)">Reprendre</button>
              <button type="button" class="cursor-pointer inline-flex items-center justify-center min-h-11 px-4 rounded-xl border border-amber-300 bg-white text-noir font-bold hover:bg-creme focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foret" @click="jeter(partie)">Effacer</button>
            </div>
          </div>
          <!-- Modifiée ici pendant que quelqu'un publiait -->
          <p v-if="ecriture && depassee(partie)" class="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
            <TriangleAlert class="w-5 h-5 shrink-0 text-amber-700" aria-hidden="true" />
            <span class="min-w-0">
              Quelqu'un a publié cette partie pendant que vous la modifiiez<template v-if="versionEnLigne(partie)"> (le {{ dateHeure(versionEnLigne(partie)!.publieLe) }} par {{ auteur(versionEnLigne(partie)!) }})</template>.
              Si vous publiez, votre version remplacera la sienne : relisez la liste des changements.
            </span>
          </p>

          <!-- Téléphone et tablette : un geste pour passer du formulaire à l'aperçu ; collés en haut de l'écran -->
          <div ref="onglets" v-onglets role="tablist" aria-label="Vue de la partie" class="xl:hidden sticky top-15 lg:top-0 z-20 grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white border border-creme2 shadow-sm">
            <button
              v-for="o in ([{ cle: 'modifier', libelle: ecriture ? 'Modifier' : 'Contenu', icone: PenLine }, { cle: 'apercu', libelle: 'Aperçu', icone: Eye }] as const)"
              :id="`onglet-${o.cle}`" :key="o.cle" type="button" role="tab" :aria-selected="vue === o.cle" :aria-controls="o.cle === 'modifier' ? 'vue-modifier' : 'cadre-apercu'"
              :class="['cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 rounded-xl text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foret', vue === o.cle ? 'bg-foret text-white' : 'text-foret hover:bg-creme']"
              @click="choisirVue(o.cle)"
            >
              <component :is="o.icone" class="w-4 h-4" aria-hidden="true" /> {{ o.libelle }}
            </button>
          </div>
        </template>

        <!-- Formulaire de la partie et son aperçu : côte à côte dès 1280 px (l'aperçu « Ordinateur » passe au-dessus) -->
        <div :class="['relative xl:grid xl:gap-4 xl:items-start', taille === 'telephone' ? 'xl:grid-cols-[minmax(0,1fr)_auto]' : '']">
          <div id="vue-modifier" :role="partie && !large ? 'tabpanel' : undefined" :aria-labelledby="partie && !large ? 'onglet-modifier' : undefined" :class="['min-w-0 space-y-4', vue === 'apercu' ? 'max-xl:hidden' : '']">
        <!-- ============ INFOS PRATIQUES ============ -->
        <section v-show="partie === 'infos'" id="panneau-infos" aria-labelledby="titre-partie" class="space-y-4">
          <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-partie" @submit.prevent="publier('infos')">
            <EncadreRegle :icone="ShieldCheck">Pas de promesse de santé ni de prix non validé. Le site change dès la publication.</EncadreRegle>
            <p v-if="erreurs.infos.message && !erreurs.infos.champ" id="erreur-haut-infos" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurs.infos.message }}</p>

            <fieldset :disabled="figee('infos')" class="space-y-5 min-w-0">
              <legend class="sr-only">Infos pratiques du site</legend>

              <!-- WhatsApp -->
              <div class="space-y-3">
                <h3 class="text-xs font-bold text-foret uppercase tracking-wider">WhatsApp</h3>
                <div>
                  <label :for="idChamp('whatsappNumero')" :class="etiquette">Numéro WhatsApp *</label>
                  <input :id="idChamp('whatsappNumero')" v-model="infos.whatsappNumero" type="tel" inputmode="tel" autocomplete="off" required maxlength="20" :class="champ" aria-describedby="aide-numero" v-bind="attributsErreur('infos', 'whatsappNumero')" />
                  <p id="aide-numero" class="mt-1 text-sm">229 suivi de 8 ou 10 chiffres ; espaces et « + » acceptés. Affiché : <strong class="text-noir">{{ apercuNumero || '—' }}</strong></p>
                  <p v-if="erreurDe('infos', 'whatsappNumero')" :id="`${idChamp('whatsappNumero')}-erreur`" :class="erreurChamp">{{ erreurDe('infos', 'whatsappNumero') }}</p>
                </div>
                <div v-for="m in MESSAGES" :key="m.cle">
                  <label :for="idChamp(`messages.${m.cle}`)" :class="etiquette">Message prêt à envoyer « {{ m.libelle }} » *</label>
                  <textarea :id="idChamp(`messages.${m.cle}`)" v-model="infos.messages[m.cle]" rows="2" required maxlength="300" :class="[champ, 'resize-y']" :aria-describedby="`aide-${m.cle}`" v-bind="attributsErreur('infos', `messages.${m.cle}`)" @keydown="sansRetourLigne"></textarea>
                  <p :id="`aide-${m.cle}`" class="mt-1 text-sm flex justify-between gap-2"><span>{{ m.aide }}</span><span class="shrink-0">{{ infos.messages[m.cle].length }}/300</span></p>
                  <p v-if="erreurDe('infos', `messages.${m.cle}`)" :id="`${idChamp(`messages.${m.cle}`)}-erreur`" :class="erreurChamp">{{ erreurDe('infos', `messages.${m.cle}`) }}</p>
                </div>
              </div>

              <!-- Réseaux -->
              <div class="space-y-3">
                <h3 class="text-xs font-bold text-foret uppercase tracking-wider">Réseaux sociaux</h3>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div v-for="r in ([{ id: 'facebook', nom: 'Facebook', exemple: 'https://www.facebook.com/…' }, { id: 'tiktok', nom: 'TikTok', exemple: 'https://www.tiktok.com/@…' }] as const)" :key="r.id" class="min-w-0">
                    <label :for="idChamp(r.id)" :class="etiquette">{{ r.nom }}</label>
                    <input :id="idChamp(r.id)" v-model="infos[r.id]" type="url" inputmode="url" autocomplete="off" maxlength="300" :placeholder="r.exemple" :class="champ" :aria-describedby="`aide-${r.id}`" v-bind="attributsErreur('infos', r.id)" />
                    <p :id="`aide-${r.id}`" class="mt-1 text-sm">Vide : le lien n'apparaît plus sur le site.</p>
                    <p v-if="erreurDe('infos', r.id)" :id="`${idChamp(r.id)}-erreur`" :class="erreurChamp">{{ erreurDe('infos', r.id) }}</p>
                  </div>
                </div>
              </div>

              <!-- Horaires -->
              <div class="space-y-3">
                <h3 class="text-xs font-bold text-foret uppercase tracking-wider">Horaires d'ouverture</h3>
                <fieldset :id="idChamp('horaires.jours')" tabindex="-1" :aria-describedby="erreurDe('infos', 'horaires.jours') ? `${idChamp('horaires.jours')}-erreur` : undefined">
                  <legend :class="etiquette">Jours d'ouverture *</legend>
                  <div class="mt-1 flex flex-wrap gap-2">
                    <label v-for="j in JOURS_SEMAINE" :key="j" class="inline-flex items-center gap-2 min-h-11 px-3 rounded-xl border cursor-pointer text-sm text-noir capitalize" :class="infos.horaires.jours.includes(j) ? 'border-foret bg-foret/5' : 'border-creme2'">
                      <input v-model="infos.horaires.jours" type="checkbox" :value="j" class="w-4 h-4 accent-foret" />
                      {{ j }}
                    </label>
                  </div>
                  <p v-if="erreurDe('infos', 'horaires.jours')" :id="`${idChamp('horaires.jours')}-erreur`" :class="erreurChamp">{{ erreurDe('infos', 'horaires.jours') }}</p>
                </fieldset>
                <div class="grid grid-cols-2 gap-3 max-w-sm">
                  <div>
                    <label :for="idChamp('horaires.ouverture')" :class="etiquette">Ouverture *</label>
                    <input :id="idChamp('horaires.ouverture')" v-model="infos.horaires.ouverture" type="time" required :class="champ" v-bind="attributsErreur('infos', 'horaires.ouverture')" />
                  </div>
                  <div>
                    <label :for="idChamp('horaires.fermeture')" :class="etiquette">Fermeture *</label>
                    <input :id="idChamp('horaires.fermeture')" v-model="infos.horaires.fermeture" type="time" required :class="champ" v-bind="attributsErreur('infos', 'horaires.fermeture')" />
                  </div>
                </div>
                <p v-if="erreurDe('infos', 'horaires.ouverture')" :id="`${idChamp('horaires.ouverture')}-erreur`" :class="erreurChamp">{{ erreurDe('infos', 'horaires.ouverture') }}</p>
                <p v-if="erreurDe('infos', 'horaires.fermeture')" :id="`${idChamp('horaires.fermeture')}-erreur`" :class="erreurChamp">{{ erreurDe('infos', 'horaires.fermeture') }}</p>
              </div>

              <!-- Livraison et paiement -->
              <div class="space-y-3">
                <h3 class="text-xs font-bold text-foret uppercase tracking-wider">Livraison et paiement</h3>
                <div>
                  <label :for="idChamp('joursLivraison')" :class="etiquette">Jours de livraison</label>
                  <input :id="idChamp('joursLivraison')" v-model="infos.joursLivraison" type="text" maxlength="80" autocomplete="off" placeholder="le mardi et le samedi" :class="champ" aria-describedby="aide-livraison" v-bind="attributsErreur('infos', 'joursLivraison')" />
                  <p id="aide-livraison" class="mt-1 text-sm">Affiché : « {{ annonceLivraison(envoiInfos.joursLivraison) }} ». Vide tant que les jours ne sont pas confirmés.</p>
                  <p v-if="erreurDe('infos', 'joursLivraison')" :id="`${idChamp('joursLivraison')}-erreur`" :class="erreurChamp">{{ erreurDe('infos', 'joursLivraison') }}</p>
                </div>
                <div>
                  <label :for="idChamp('paiement')" :class="etiquette">Moyens de paiement *</label>
                  <input :id="idChamp('paiement')" v-model="infos.paiement" type="text" required maxlength="120" autocomplete="off" :class="champ" aria-describedby="aide-paiement" v-bind="attributsErreur('infos', 'paiement')" />
                  <p id="aide-paiement" class="mt-1 text-sm">Repris dans « Vous payez à la livraison », « Comment ça marche » et la FAQ.</p>
                  <p v-if="erreurDe('infos', 'paiement')" :id="`${idChamp('paiement')}-erreur`" :class="erreurChamp">{{ erreurDe('infos', 'paiement') }}</p>
                </div>
              </div>

              <!-- Mentions légales : champs facultatifs, une ligne vide n'est pas affichée sur le site -->
              <div class="space-y-3">
                <h3 class="text-xs font-bold text-foret uppercase tracking-wider">Mentions légales</h3>
                <div v-for="r in CHAMPS_MENTIONS" :key="r.id">
                  <label :for="idChamp(r.id)" :class="etiquette">{{ r.libelle }}</label>
                  <input :id="idChamp(r.id)" v-model="infos[r.id]" type="text" maxlength="120" autocomplete="off" :placeholder="r.exemple" :class="champ" :aria-describedby="`aide-${r.id}`" v-bind="attributsErreur('infos', r.id)" />
                  <p :id="`aide-${r.id}`" class="mt-1 text-sm">{{ r.aide }} À remplir : vide, la ligne manque sur le site.</p>
                  <p v-if="erreurDe('infos', r.id)" :id="`${idChamp(r.id)}-erreur`" :class="erreurChamp">{{ erreurDe('infos', r.id) }}</p>
                </div>
              </div>
            </fieldset>

          </form>

          <!-- Aperçu : les vrais blocs du site (boutons WhatsApp, pied de page), dans le cadre -->
          <ApercuDansCadre cle="infos">
            <ApercuInfos :infos="envoiInfos" :numero-valide="numeroValide" />
          </ApercuDansCadre>

          <!-- Historique -->
          <HistoriqueVersions cle="infos" :versions="versions('infos')" :ecriture="ecriture" :occupe="envoi !== ''" :ecarts="v => ecartsVersion('infos', v)" @voir="voir('infos', $event)" @revenir="revenir('infos', $event)" />
        </section>

        <!-- ============ BANDEAU D'ANNONCE ============ -->
        <section v-show="partie === 'bandeau'" id="panneau-bandeau" aria-labelledby="titre-partie" class="space-y-4">
          <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-partie" @submit.prevent="publier('bandeau')">
            <p>Barre en bas de l'écran, sur les pages publiques seulement ; le visiteur peut la fermer.</p>
            <EncadreRegle :icone="ShieldCheck">Pas de promesse de santé. Prix : ceux du site, au mois, jamais par jour. Promotion ou date de livraison : seulement si elle est confirmée. Le site change dès la publication.</EncadreRegle>
            <p v-if="erreurs.bandeau.message && !erreurs.bandeau.champ" id="erreur-haut-bandeau" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurs.bandeau.message }}</p>

            <fieldset :disabled="figee('bandeau')" class="space-y-4 min-w-0">
              <legend class="sr-only">Bandeau d'annonce du site</legend>
              <label :for="idChamp('actif')" class="flex items-center gap-3 min-h-11 p-3 rounded-xl border cursor-pointer" :class="bandeau.actif ? 'border-foret bg-foret/5' : 'border-creme2'">
                <input :id="idChamp('actif')" v-model="bandeau.actif" type="checkbox" class="w-5 h-5 accent-foret" />
                <span><strong class="text-noir">Afficher le bandeau</strong><span class="block text-sm">{{ periodeBandeau(envoiBandeau) }}</span></span>
              </label>

              <div>
                <label :for="idChamp('message')" :class="etiquette">Message{{ bandeau.actif ? ' *' : '' }}</label>
                <textarea :id="idChamp('message')" v-model="bandeau.message" rows="2" maxlength="160" :required="bandeau.actif" :class="[champ, 'resize-y']" aria-describedby="aide-message-bandeau" placeholder="Livraisons du 24 décembre : commandez avant le 20." v-bind="attributsErreur('bandeau', 'message')" @keydown="sansRetourLigne"></textarea>
                <p id="aide-message-bandeau" class="mt-1 text-sm flex justify-between gap-2"><span>Court et clair, sans promesse non validée.</span><span class="shrink-0">{{ bandeau.message.length }}/160</span></p>
                <p v-if="erreurDe('bandeau', 'message')" :id="`${idChamp('message')}-erreur`" :class="erreurChamp">{{ erreurDe('bandeau', 'message') }}</p>
              </div>

              <fieldset :id="idChamp('ton')" tabindex="-1">
                <legend :class="etiquette">Couleur</legend>
                <div class="mt-1 grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
                  <label class="flex items-center gap-2 min-h-11 p-3 rounded-xl border cursor-pointer" :class="bandeau.ton === 'info' ? 'border-foret bg-foret/5' : 'border-creme2'">
                    <input v-model="bandeau.ton" type="radio" value="info" name="ton-bandeau" class="w-4 h-4 accent-foret" />
                    <span class="w-4 h-4 rounded-full bg-foret shrink-0" aria-hidden="true"></span>
                    <span><strong class="text-noir">Info</strong><span class="block text-sm">Fond vert foncé</span></span>
                  </label>
                  <label class="flex items-center gap-2 min-h-11 p-3 rounded-xl border cursor-pointer" :class="bandeau.ton === 'important' ? 'border-foret bg-foret/5' : 'border-creme2'">
                    <input v-model="bandeau.ton" type="radio" value="important" name="ton-bandeau" class="w-4 h-4 accent-foret" />
                    <span class="w-4 h-4 rounded-full bg-or shrink-0" aria-hidden="true"></span>
                    <span><strong class="text-noir">Important</strong><span class="block text-sm">Fond or</span></span>
                  </label>
                </div>
                <p v-if="erreurDe('bandeau', 'ton')" :id="`${idChamp('ton')}-erreur`" :class="erreurChamp">{{ erreurDe('bandeau', 'ton') }}</p>
              </fieldset>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="min-w-0">
                  <label :for="idChamp('lien')" :class="etiquette">Lien</label>
                  <input :id="idChamp('lien')" v-model="bandeau.lien" type="text" inputmode="url" maxlength="300" autocomplete="off" placeholder="/blog ou https://wa.me/229…" :class="champ" aria-describedby="aide-lien-bandeau" v-bind="attributsErreur('bandeau', 'lien')" />
                  <p id="aide-lien-bandeau" class="mt-1 text-sm">Facultatif : une page du site (commence par /) ou une adresse https://wa.me/…</p>
                  <p v-if="erreurDe('bandeau', 'lien')" :id="`${idChamp('lien')}-erreur`" :class="erreurChamp">{{ erreurDe('bandeau', 'lien') }}</p>
                </div>
                <div class="min-w-0">
                  <label :for="idChamp('texteLien')" :class="etiquette">Texte du lien{{ bandeau.lien ? ' *' : '' }}</label>
                  <input :id="idChamp('texteLien')" v-model="bandeau.texteLien" type="text" maxlength="40" autocomplete="off" :required="!!bandeau.lien" placeholder="En savoir plus" :class="champ" v-bind="attributsErreur('bandeau', 'texteLien')" />
                  <p v-if="erreurDe('bandeau', 'texteLien')" :id="`${idChamp('texteLien')}-erreur`" :class="erreurChamp">{{ erreurDe('bandeau', 'texteLien') }}</p>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3 max-w-sm">
                <div>
                  <label :for="idChamp('debut')" :class="etiquette">Début</label>
                  <input :id="idChamp('debut')" v-model="bandeau.debut" type="date" :max="bandeau.fin || undefined" :class="champ" v-bind="attributsErreur('bandeau', 'debut')" />
                </div>
                <div>
                  <label :for="idChamp('fin')" :class="etiquette">Fin</label>
                  <input :id="idChamp('fin')" v-model="bandeau.fin" type="date" :min="bandeau.debut || undefined" :class="champ" v-bind="attributsErreur('bandeau', 'fin')" />
                </div>
              </div>
              <p class="text-sm -mt-2">Facultatives, jours inclus, heure de Cotonou.</p>
              <p v-if="erreurDe('bandeau', 'debut')" :id="`${idChamp('debut')}-erreur`" :class="erreurChamp">{{ erreurDe('bandeau', 'debut') }}</p>
              <p v-if="erreurDe('bandeau', 'fin')" :id="`${idChamp('fin')}-erreur`" :class="erreurChamp">{{ erreurDe('bandeau', 'fin') }}</p>
            </fieldset>

          </form>

          <ApercuDansCadre cle="bandeau">
            <div class="p-4 space-y-3 text-sm text-gris">
              <p>Barre en bas de l'écran, sur les pages publiques :</p>
              <BandeauAnnonce :bandeau="apercuBandeau" apercu />
              <p>{{ periodeBandeau(envoiBandeau) }}</p>
            </div>
          </ApercuDansCadre>

          <HistoriqueVersions cle="bandeau" :versions="versions('bandeau')" :ecriture="ecriture" :occupe="envoi !== ''" :ecarts="v => ecartsVersion('bandeau', v)" @voir="voir('bandeau', $event)" @revenir="revenir('bandeau', $event)" />
        </section>

        <!-- ============ FORMULES ============ -->
        <section v-show="partie === 'formules'" id="panneau-formules" aria-labelledby="titre-partie" class="space-y-4">
          <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-partie" @submit.prevent="publier('formules')">
            <EncadreRegle :icone="ShieldCheck">Repas et heures économisées : des estimations prudentes, tirées du contenu du pack. Pas de promesse de santé.</EncadreRegle>
            <p v-if="erreurs.formules.message && !erreurs.formules.champ" id="erreur-haut-formules" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurs.formules.message }}</p>

            <p v-if="erreurPacks" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">La liste des packs n'a pas pu être chargée : rechargez la page avant de modifier les cartes.</p>
            <SqueletteSite v-else-if="!packsPrets" libelle="Chargement des packs…" />
            <OngletFormules
              v-else v-model:textes="formules" v-model:carte="carteOuverte" :packs="packsCartes" :prix="prixBase" :cartes-auto="cartesAuto"
              :site="formulesDuSite" :erreur="erreurs.formules" :lecture-seule="figee('formules')"
            />

          </form>

          <HistoriqueVersions cle="formules" :versions="versions('formules')" :ecriture="ecriture" :occupe="envoi !== ''" :ecarts="v => ecartsVersion('formules', v)" @voir="voir('formules', $event)" @revenir="revenir('formules', $event)" />
        </section>
        <!-- ============ QUESTIONS FRÉQUENTES ============ -->
        <section v-show="partie === 'faq'" id="panneau-faq" aria-labelledby="titre-partie" class="space-y-4">
          <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-partie" @submit.prevent="publier('faq')">
            <p>Section « Vous vous demandez… » de l'accueil, reprise pour Google. Touchez une question pour {{ ecriture ? 'la modifier' : 'la lire' }}.</p>
            <EncadreRegle :icone="ShieldCheck">Uniquement des faits vérifiés, sans date inventée ni promesse de santé ou de prix.</EncadreRegle>
            <p v-if="erreurs.faq.message && !erreurs.faq.champ" id="erreur-haut-faq" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurs.faq.message }}</p>

            <OngletFaq v-model:questions="faq" :erreur="erreurs.faq" :lecture-seule="figee('faq')" :valeurs="variables" />

          </form>

          <HistoriqueVersions cle="faq" :versions="versions('faq')" :ecriture="ecriture" :occupe="envoi !== ''" :ecarts="v => ecartsVersion('faq', v)" @voir="voir('faq', $event)" @revenir="revenir('faq', $event)" />
        </section>

        <!-- ============ ACTUALITÉS ============ -->
        <section v-show="partie === 'actualites'" id="panneau-actualites" aria-labelledby="titre-partie" class="space-y-4">
          <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-partie" @submit.prevent="publier('actualites')">
            <p>Section « Ahitché en ce moment » de l'accueil : trois cartes au plus.<template v-if="jamaisPublie('actualites')"> Avant la première publication, la carte « Suivez-nous » reprend les liens Facebook et TikTok des Infos pratiques. Ensuite, elle garde ce qui est écrit ici.</template></p>
            <EncadreRegle :icone="ShieldCheck">Uniquement des faits vérifiés, sans date inventée ni promesse de santé ou de prix.</EncadreRegle>
            <p v-if="erreurs.actualites.message && !erreurs.actualites.champ" id="erreur-haut-actualites" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurs.actualites.message }}</p>

            <OngletActualites v-model:cartes="actualites" :erreur="erreurs.actualites" :lecture-seule="figee('actualites')" :valeurs="variables" />

          </form>

          <HistoriqueVersions cle="actualites" :versions="versions('actualites')" :ecriture="ecriture" :occupe="envoi !== ''" :ecarts="v => ecartsVersion('actualites', v)" @voir="voir('actualites', $event)" @revenir="revenir('actualites', $event)" />
        </section>

        <!-- ============ PHOTOS DE LA FRISE ============ -->
        <section v-show="partie === 'photos'" id="panneau-photos" aria-labelledby="titre-partie" class="space-y-4">
          <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-partie" @submit.prevent="publier('photos')">
            <p>Les 5 photos de la section « De la ferme à votre porte » de l'accueil. La grande photo du haut de l'accueil ne se change pas ici.</p>
            <EncadreRegle :icone="ShieldCheck">Uniquement des photos prises par l'équipe Ahitché, ou dont l'auteur a donné son accord écrit (ou sous licence vérifiable). Dans tous les cas, chaque personne visible doit avoir donné son accord écrit (ses parents pour un enfant). Gardez ces accords.</EncadreRegle>
            <EncadreRegle :icone="Info">Une photo envoyée ne change pas le site : il faut ensuite la décrire, cocher la case des droits et publier.</EncadreRegle>
            <p v-if="erreurs.photos.message && !erreurs.photos.champ" id="erreur-haut-photos" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurs.photos.message }}</p>

            <OngletPhotos v-model:photos="photos" v-model:televersement="televersement" :publiees="photosDuSite" :erreur="erreurs.photos" :lecture-seule="figee('photos')" />

          </form>

          <HistoriqueVersions cle="photos" :versions="versions('photos')" :ecriture="ecriture" :occupe="envoi !== '' || televersement !== ''" :ecarts="v => ecartsVersion('photos', v)" @voir="voir('photos', $event)" @revenir="revenir('photos', $event)" />
        </section>

        <!-- ============ TÉMOIGNAGES ============ -->
        <section v-show="partie === 'temoignages'" id="panneau-temoignages" aria-labelledby="titre-partie" class="space-y-4">
          <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-partie" @submit.prevent="publier('temoignages')">
            <p>Section « Ce que disent nos clients » de l'accueil : ces témoignages s'affichent après les avis publiés depuis les espaces clients. Six au plus.</p>
            <EncadreRegle :icone="ShieldCheck">
              Uniquement des avis réels. La personne a validé le texte et accepté sa publication par écrit (un message WhatsApp suffit) :
              gardez ce message, sa date est obligatoire. Si elle demande le retrait, supprimez le témoignage et publiez.
              Les avis laissés par les clients se gèrent dans
              <RouterLink to="/dashboard/admin/avis" class="inline-flex items-center min-h-11 font-bold text-savane underline underline-offset-2 hover:text-foret">« Avis clients »</RouterLink>.
            </EncadreRegle>
            <p v-if="erreurs.temoignages.message && !erreurs.temoignages.champ" id="erreur-haut-temoignages" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurs.temoignages.message }}</p>

            <OngletTemoignages v-model:temoignages="temoignages" :erreur="erreurs.temoignages" :lecture-seule="figee('temoignages')" />
          </form>

          <HistoriqueVersions cle="temoignages" :versions="versions('temoignages')" :ecriture="ecriture" :occupe="envoi !== ''" :ecarts="v => ecartsVersion('temoignages', v)" @voir="voir('temoignages', $event)" @revenir="revenir('temoignages', $event)" />
        </section>

          </div>

          <!-- Aperçu. Vue « Modifier » : le cadre reste mis en page, invisible, pour garder sa hauteur (pas de saut à l'ouverture) -->
          <CadreApercu
            v-if="partie"
            id="cadre-apercu"
            v-model:taille="taille"
            :role="large ? undefined : 'tabpanel'"
            :aria-labelledby="large ? undefined : 'onglet-apercu'"
            :titre="`Aperçu : ${TITRES_CONTENUS[partie]}`"
            :class="['scroll-mt-32', vue === 'modifier' ? 'max-xl:invisible max-xl:absolute max-xl:inset-x-0 max-xl:top-0 max-xl:h-0 max-xl:overflow-hidden' : '', taille === 'ordinateur' ? 'xl:order-first' : '']"
            @pret="corpsApercu = $event"
          />
        </div>

        <!-- ============ BARRE DE PUBLICATION ============ -->
        <!-- Collée en bas de l'écran, au-dessus de la barre du bas de l'admin sur téléphone ; à la fin de la page, elle
             se range sous le dernier champ au lieu de le couvrir -->
        <Transition
          enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
          enter-from-class="opacity-0 translate-y-2"
          leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
          leave-to-class="opacity-0 translate-y-2"
          @after-enter="garderChampVisible"
        >
          <div v-if="partie && nbModifications" ref="barre" class="sticky z-30 bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4">
            <div class="bg-foret text-white rounded-2xl shadow-lg p-3 flex flex-wrap items-center gap-2" role="region" aria-label="Publication">
              <p class="basis-full sm:basis-auto sm:flex-1 min-w-0">
                <span class="flex items-center gap-2 font-bold"><PenLine class="w-4 h-4 shrink-0" aria-hidden="true" /> {{ annonceBarre }}</span>
                <span class="block text-white/85">{{ noteBarre }}</span>
              </p>
              <button
                type="button" :disabled="bloquee"
                class="cursor-pointer flex-1 sm:flex-none inline-flex items-center justify-center min-h-11 px-4 rounded-xl border border-white/50 font-bold hover:bg-white/10 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-or"
                @click="annulerModifications(partie)"
              >
                Effacer
              </button>
              <button
                type="button" :disabled="bloquee"
                class="cursor-pointer flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-11 px-5 rounded-xl bg-or text-noir font-bold hover:bg-or-deep disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                @click="publier(partie)"
              >
                <Send class="w-4 h-4" aria-hidden="true" /> {{ envoi === partie ? 'Publication…' : 'Publier' }}
              </button>
            </div>
          </div>
        </Transition>
      </template>
    </div>

    <!-- Une ancienne version -->
    <div v-if="fenetre.ouverte" class="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4 font-body" @click.self="fermerFenetre" @keydown.esc="fermerFenetre">
      <div role="dialog" aria-modal="true" aria-labelledby="titre-version" class="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-5 space-y-4 text-sm text-gris">
        <div class="flex items-start justify-between gap-2">
          <h2 id="titre-version" class="font-display font-bold text-lg text-noir">
            {{ TITRES_CONTENUS[fenetre.cle] }} du {{ fenetre.version ? dateHeure(fenetre.version.publieLe) : '' }}
          </h2>
          <button ref="boutonFermer" type="button" class="cursor-pointer w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-lg bg-creme" aria-label="Fermer" @click="fermerFenetre"><X class="w-4 h-4" aria-hidden="true" /></button>
        </div>
        <p class="text-sm">Publiée par {{ fenetre.version?.publiePar.nom || 'un administrateur' }}.</p>
        <SqueletteSite v-if="fenetre.chargement" libelle="Chargement de la version…" />
        <p v-else-if="fenetre.erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ fenetre.erreur }}</p>
        <dl v-else class="divide-y divide-creme2">
          <div v-for="l in fenetre.lignes" :key="l.libelle" class="py-2">
            <dt class="text-sm font-bold text-noir">{{ l.libelle }}</dt>
            <dd class="text-noir break-words">
              <img v-if="l.image" :src="l.image" alt="" width="160" height="120" loading="lazy" decoding="async" class="mb-1.5 w-40 aspect-[4/3] rounded-xl object-cover bg-creme2" />
              {{ l.valeur }}
            </dd>
          </div>
        </dl>
        <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" class="cursor-pointer min-h-11 px-4 rounded-xl border border-creme2 font-bold" @click="fermerFenetre">Fermer</button>
          <button
            v-if="ecriture && fenetre.version && !estEnLigne(fenetre.cle, fenetre.version) && !fenetre.erreur"
            type="button" :disabled="fenetre.chargement || envoi !== ''"
            class="cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-5 rounded-xl bg-foret text-white font-bold hover:bg-savane disabled:opacity-60"
            @click="revenir(fenetre.cle, fenetre.version)"
          >
            <RotateCcw class="w-4 h-4" aria-hidden="true" /> Revenir à cette version
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
