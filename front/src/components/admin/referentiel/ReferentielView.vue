<script setup lang="ts">
// Écran « Référentiel » (section referentiel : lecture admin, comptable, coordinateur ; écriture admin, comptable) :
// le référentiel des packs vit ici et non plus dans l'Excel. Grille produits (feuilles 1 et 2 : prix unitaire et quantité
// par pack, modifiables dans la cellule), synthèse coût et marge par pack (feuille 3), historique (feuille 5), export CSV.
// Enregistrement : simulation du serveur, aperçu ligne par ligne, puis application (tout ou rien, journalisé).
import { ref, computed, nextTick, watch } from 'vue'
import { onBeforeRouteLeave, useRoute } from 'vue-router'
import axios from 'axios'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import { Download, FileSpreadsheet, Search, Undo2 } from 'lucide-vue-next'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { normaliser } from '@/config/menuAdmin'
import { messageErreur } from '@/services/erreurs'
import { libelleCourt } from '@/services/packs'
import { peutAppliquerReferentiel, type ReponseReferentiel } from '@/services/importReferentiel'
import { cleCellule, cleConversion, cleUnite, etatSaisies, texteNombre, type DonneesReferentiel, type ProduitReferentiel, type Saisies } from '@/services/referentielCalcul'
import SyntheseReferentiel from './SyntheseReferentiel.vue'
import HistoriqueReferentiel from './HistoriqueReferentiel.vue'
import ApercuReferentiel from './ApercuReferentiel.vue'

const auth = useAuthStore()
const toast = useToast()
const queryClient = useQueryClient()
const ecriture = computed(() => peutEcrire(auth.role.value, 'referentiel'))
const estAdmin = computed(() => auth.role.value === 'admin')
const onglet = ref<'grille' | 'historique'>('grille')

const { data, isLoading, isError } = useQuery({
  queryKey: ['referentiel'],
  queryFn: async () => (await api.get<DonneesReferentiel>('/api/admin/referentiel')).data,
  refetchOnWindowFocus: false, // Pas de rechargement sous les cellules en cours de saisie
})
const packs = computed(() => data.value?.packs ?? []) // Ordre de l'API
const produits = computed(() => data.value?.produits ?? [])
const types = computed(() => packs.value.map(p => p.type))

// --- Saisie dans la grille ---
const saisies = ref<Saisies>({})
const etat = computed(() => etatSaisies(produits.value, saisies.value, types.value))
const nbChangements = computed(() => etat.value.modifiees.size)
const nbErreurs = computed(() => Object.keys(etat.value.erreurs).length)
const libelleChangements = computed(() => {
  const n = nbChangements.value
  return n === 0 ? 'Aucun changement non enregistré' : `${n} changement${n > 1 ? 's' : ''} non enregistré${n > 1 ? 's' : ''}`
})

// Valeurs affichées : saisies, sinon calculées (prix proposé et quantités converties après un changement d'unité)
const effectifs = computed(() => new Map(etat.value.produits.map(p => [p.id, p])))
const effectif = (p: ProduitReferentiel) => effectifs.value.get(p.id) ?? p
const texteCellule = (p: ProduitReferentiel, type?: string) => {
  const s = saisies.value[p.id]
  const saisi = type === undefined ? s?.prix : s?.quantites?.[type]
  return saisi ?? texteNombre(type === undefined ? effectif(p).prix : effectif(p).quantites[type])
}
function saisir(p: ProduitReferentiel, champ: 'prix' | 'unite' | 'conversion', evenement: Event) {
  const s = (saisies.value[p.id] ??= {})
  s[champ] = (evenement.target as HTMLInputElement).value
}
function saisirQuantite(p: ProduitReferentiel, type: string, evenement: Event) {
  const s = (saisies.value[p.id] ??= {})
  s.quantites = { ...s.quantites, [type]: (evenement.target as HTMLInputElement).value }
}
// Sans référence (P01, V19…), le serveur ne reconnaît pas la ligne : à compléter d'abord dans Produits
const modifiable = (p: ProduitReferentiel) => ecriture.value && !!p.reference

const classeCellule = (cle: string, colonneChoisie = false) => {
  const { erreurs, modifiees, converties } = etat.value
  return erreurs[cle] ? 'bg-red-50' : modifiees.has(cle) ? 'bg-or/15' : converties.has(cle) ? 'bg-savane/10' : colonneChoisie ? 'bg-foret/5' : ''
}
const classeChamp = (cle: string) => {
  const { erreurs, modifiees, converties } = etat.value
  return erreurs[cle] ? 'border-red-500' : modifiees.has(cle) ? 'border-or-deep font-bold' : converties.has(cle) ? 'border-savane' : 'border-creme2'
}
// Texte lu sous un champ : son erreur, sinon « convertie »
const decritPar = (cle: string) => (etat.value.erreurs[cle] ? `erreur-${cle}` : etat.value.converties.has(cle) ? `convertie-${cle}` : undefined)

async function annulerChangements() {
  const { isConfirmed } = await Swal.fire({
    title: 'Annuler les changements ?',
    text: `${libelleChangements.value} : la grille reprend les valeurs enregistrées.`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Oui, annuler',
    cancelButtonText: 'Garder ma saisie',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (!isConfirmed) return
  saisies.value = {}
  apercu.value = null
  envoiVerifie.value = null
  erreur.value = ''
}

// --- Filtres ---
const filtre = ref<'tous' | 'base fixe' | 'extra'>('tous')
const recherche = ref('')
const FILTRES = [{ id: 'tous', libelle: 'Tous' }, { id: 'base fixe', libelle: 'Fixes' }, { id: 'extra', libelle: 'Variables' }] as const
// Composer un pack : pack choisi (ou ?pack=<type> dans l'adresse, lien de « Créer un pack »), colonne mise en avant,
// produits dans le pack ou hors du pack selon les valeurs enregistrées (une ligne ne disparaît pas pendant la saisie)
const route = useRoute()
const packChoisi = ref(typeof route.query.pack === 'string' ? route.query.pack : '')
const packActif = computed(() => (types.value.includes(packChoisi.value) ? packChoisi.value : ''))
const presence = ref<'tous' | 'dans' | 'hors'>('tous')
const PRESENCES = [{ id: 'tous', libelle: 'Tous' }, { id: 'dans', libelle: 'Dans le pack' }, { id: 'hors', libelle: 'Hors du pack' }] as const
const visibles = computed(() => {
  const mots = normaliser(recherche.value)
  const pack = packActif.value
  return produits.value.filter(p => (filtre.value === 'tous' || p.type === filtre.value)
    && (!pack || presence.value === 'tous' || (presence.value === 'dans') === ((p.quantites[pack] ?? 0) > 0))
    && (!mots || normaliser(`${p.reference ?? ''} ${p.nom}`).includes(mots)))
})
// Sur téléphone, la colonne du pack choisi est amenée à côté de la colonne Produit
const zoneGrille = ref<HTMLElement | null>(null)
watch(packActif, async (pack) => {
  await nextTick()
  const colonne = pack ? document.getElementById(`colonne-${pack}`) : null
  if (colonne && zoneGrille.value) zoneGrille.value.scrollLeft = colonne.offsetLeft - (zoneGrille.value.querySelector('th')?.offsetWidth ?? 0)
}, { immediate: true })

// --- Vérification (simulation) puis enregistrement ---
const apercu = ref<ReponseReferentiel | null>(null)
const envoiVerifie = ref<string | null>(null) // Lignes de la dernière vérification
const erreur = ref('')
const enCours = ref(false)
const zoneApercu = ref<HTMLElement | null>(null)
const corps = computed(() => JSON.stringify(etat.value.lignes))
const applicable = computed(() => peutAppliquerReferentiel(apercu.value, corps.value, envoiVerifie.value))
const modifieDepuis = computed(() => envoiVerifie.value !== null && corps.value !== envoiVerifie.value)

async function envoyer(appliquer: boolean) {
  if (nbErreurs.value || !etat.value.lignes.length) return // Bouton désactivé : cellules en rouge à corriger d'abord
  const envoi = corps.value
  enCours.value = true
  erreur.value = ''
  try {
    const { data: reponse } = await api.post<ReponseReferentiel>('/api/admin/referentiel/enregistrer', { lignes: etat.value.lignes, appliquer })
    if (appliquer) {
      await queryClient.invalidateQueries({ queryKey: ['referentiel'] }) // Grille, synthèse et historique
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['packDetails'] })
      saisies.value = {}
      apercu.value = null
      envoiVerifie.value = null
      toast.success(reponse.message)
      return
    }
    apercu.value = reponse
    envoiVerifie.value = envoi
  } catch (err) {
    // Refus ligne par ligne (tout ou rien) : l'aperçu montre les lignes en cause ; sinon erreur du corps
    const corpsErreur = axios.isAxiosError<Partial<ReponseReferentiel>>(err) ? err.response?.data : undefined
    if (Array.isArray(corpsErreur?.lignes) && corpsErreur.resume) {
      apercu.value = corpsErreur as ReponseReferentiel
      envoiVerifie.value = envoi
    } else {
      apercu.value = null
      envoiVerifie.value = null
    }
    erreur.value = messageErreur(err, "L'enregistrement du référentiel a échoué. Réessayez dans un instant.")
  } finally {
    enCours.value = false
  }
  await nextTick()
  zoneApercu.value?.focus() // L'aperçu (ou le message) est sous la grille : on y mène l'utilisateur
}

async function enregistrer() {
  const r = apercu.value?.resume
  if (!r) return
  const conversions = etat.value.lignes.filter(l => l.conversion).length
  const { isConfirmed } = await Swal.fire({
    title: 'Enregistrer le référentiel ?',
    text: `${r.modifications} produit(s) modifié(s) dans le catalogue. Les packs suivent ces prix et ces quantités ; chaque changement est inscrit au journal.`
      + (conversions ? ` ${conversions} changement(s) d'unité : le stock, les mouvements et les bons de ces produits seront convertis.` : ''),
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Oui, enregistrer',
    cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (isConfirmed) await envoyer(true)
}

// Saisie non enregistrée : on prévient avant de quitter l'écran (sauf session expirée, renvoyée vers la connexion)
onBeforeRouteLeave(async (to) => {
  if (!nbChangements.value || to.name === 'login') return true
  const { isConfirmed } = await Swal.fire({
    title: 'Quitter sans enregistrer ?',
    text: `${libelleChangements.value} seront perdus.`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Quitter',
    cancelButtonText: 'Rester',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  return isConfirmed
})

// --- Export CSV (Excel) ---
const telechargement = ref(false)
async function telecharger() {
  telechargement.value = true
  try {
    const reponse = await api.get('/api/admin/referentiel/export', { responseType: 'blob' })
    // Nom donné par le serveur ; illisible sans « Access-Control-Expose-Headers » (API sur un autre domaine)
    const nom = /filename="?([^";]+)"?/.exec(String(reponse.headers['content-disposition'] ?? ''))?.[1]
      ?? `referentiel-${new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10)}.csv`
    const url = URL.createObjectURL(reponse.data)
    Object.assign(document.createElement('a'), { href: url, download: nom }).click()
    URL.revokeObjectURL(url)
  } catch {
    toast.error('Téléchargement impossible. Réessayez dans un instant.')
  } finally {
    telechargement.value = false
  }
}

const boutonOnglet = (actif: boolean) => [
  'cursor-pointer min-h-11 px-4 rounded-full text-xs font-bold whitespace-nowrap border',
  actif ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2',
]
const champBase = 'scroll-mt-24 scroll-mb-44 px-2 rounded-lg border bg-white text-noir focus:outline-none focus-visible:ring-2 focus-visible:ring-foret disabled:bg-creme disabled:text-gris disabled:cursor-not-allowed'
const champCellule = `${champBase} w-20 min-h-10 text-right`
</script>

<template>
  <div class="space-y-4 text-sm text-gris">
    <!-- En-tête -->
    <div class="bg-white p-4 rounded-2xl flex flex-wrap items-start gap-3">
      <div class="mr-auto min-w-0">
        <h1 class="font-display font-bold text-xl text-noir flex items-center gap-2"><FileSpreadsheet class="w-5 h-5 text-foret" aria-hidden="true" /> Référentiel</h1>
        <p class="text-xs mt-1">
          Prix unitaires et quantités par pack des produits vendus, coût et marge de chaque pack.
          <template v-if="!ecriture"> Lecture seule.</template>
        </p>
      </div>
      <button type="button" :disabled="telechargement" @click="telecharger" class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-4 rounded-xl border border-creme2 bg-white text-xs font-bold text-noir hover:bg-creme disabled:opacity-60">
        <Download class="w-4 h-4" aria-hidden="true" /> {{ telechargement ? 'Téléchargement…' : 'Télécharger pour Excel' }}
      </button>
    </div>

    <!-- Onglets -->
    <div v-onglets class="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Référentiel">
      <button id="onglet-grille" type="button" role="tab" :aria-selected="onglet === 'grille'" aria-controls="panneau-grille" :class="boutonOnglet(onglet === 'grille')" @click="onglet = 'grille'">Grille</button>
      <button id="onglet-historique" type="button" role="tab" :aria-selected="onglet === 'historique'" aria-controls="panneau-historique" :class="boutonOnglet(onglet === 'historique')" @click="onglet = 'historique'">Historique</button>
    </div>

    <p v-if="isLoading" class="bg-white rounded-2xl p-6 text-center">Chargement du référentiel…</p>
    <p v-else-if="isError || !data" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center">Le référentiel n'a pas pu être chargé. Réessayez dans un instant.</p>
    <template v-else>
      <!-- GRILLE -->
      <section v-show="onglet === 'grille'" id="panneau-grille" role="tabpanel" aria-labelledby="onglet-grille" class="space-y-4">
        <SyntheseReferentiel :produits="etat.produits" :packs="packs" :parametres="data.parametres" :est-admin="estAdmin" />

        <section aria-labelledby="grille-titre" class="bg-white rounded-2xl p-4 space-y-3">
          <h2 id="grille-titre" class="font-display font-bold text-lg text-noir">Produits</h2>
          <p class="text-xs">
            Prix en FCFA par unité ; quantité par pack dans l'unité du produit. Cellule vide : absent du pack.
            Un produit variable entre dans un pack dès qu'il y a une quantité, et reste vendu à part.
            Unité changée : indiquez combien de nouvelles unités font une ancienne ; le prix et les quantités suivent.
          </p>

          <div class="flex flex-wrap items-end gap-3">
            <div class="flex gap-2" role="group" aria-label="Type de produit">
              <button
                v-for="f in FILTRES" :key="f.id" type="button" :aria-pressed="filtre === f.id" @click="filtre = f.id"
                :class="['cursor-pointer min-h-10 px-3 rounded-full text-xs font-bold border', filtre === f.id ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2']"
              >
                {{ f.libelle }}
              </button>
            </div>
            <label class="block text-xs font-bold text-noir">
              Pack
              <select v-model="packChoisi" class="mt-1 block min-h-10 px-3 rounded-xl border border-creme2 bg-creme text-sm font-normal text-noir focus:outline-none focus-visible:ring-2 focus-visible:ring-foret">
                <option value="">Choisir…</option>
                <option v-for="pk in packs" :key="pk.type" :value="pk.type">{{ libelleCourt(pk.nom) }}</option>
              </select>
            </label>
            <div v-if="packActif" class="flex gap-2" role="group" aria-label="Présence dans le pack">
              <button
                v-for="f in PRESENCES" :key="f.id" type="button" :aria-pressed="presence === f.id" @click="presence = f.id"
                :class="['cursor-pointer min-h-10 px-3 rounded-full text-xs font-bold border whitespace-nowrap', presence === f.id ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2']"
              >
                {{ f.libelle }}
              </button>
            </div>
            <label class="block w-full sm:w-auto sm:ml-auto text-xs font-bold text-noir">
              Rechercher
              <span class="relative mt-1 block">
                <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gris" aria-hidden="true" />
                <input v-model="recherche" type="search" placeholder="Nom ou référence" class="w-full sm:w-64 min-h-10 pl-9 pr-3 rounded-xl border border-creme2 bg-creme text-sm font-normal text-noir focus:outline-none focus-visible:ring-2 focus-visible:ring-foret" />
              </span>
            </label>
          </div>

          <p v-if="!visibles.length" class="text-center py-6">Aucun produit ne correspond.</p>
          <div v-else ref="zoneGrille" v-defilable="'Grille du référentiel'" class="overflow-x-auto border border-creme2 rounded-xl">
            <table class="min-w-full text-left text-xs border-separate border-spacing-0">
              <thead>
                <tr class="text-[10px] font-bold uppercase tracking-wider text-gris">
                  <!-- Produit figé à gauche : il reste visible quand les colonnes des packs défilent -->
                  <th scope="col" class="sticky left-0 z-10 bg-creme py-2 px-3 border-b border-r border-creme2 min-w-[8.5rem]">Produit</th>
                  <th scope="col" class="bg-creme py-2 px-3 border-b border-creme2">Unité</th>
                  <th scope="col" class="bg-creme py-2 px-3 border-b border-creme2 whitespace-nowrap">Prix unitaire</th>
                  <th
                    v-for="pk in packs" :key="pk.type" :id="`colonne-${pk.type}`" scope="col"
                    :class="['relative py-2 px-3 border-b border-creme2 whitespace-nowrap', pk.type === packActif ? 'bg-foret text-white' : 'bg-creme']"
                  >
                    {{ libelleCourt(pk.nom) }}<span v-if="pk.type === packActif" class="sr-only"> (pack choisi)</span>
                    <span v-if="pk.bientotDisponible || pk.statut === 'inactif'" class="block normal-case font-semibold tracking-normal">{{ pk.statut === 'inactif' ? 'inactif' : 'bientôt' }}</span>
                  </th>
                </tr>
              </thead>
              <tbody class="text-noir">
                <tr v-for="p in visibles" :key="p.id" class="align-top">
                  <th scope="row" class="sticky left-0 z-10 bg-white py-2 px-3 border-b border-r border-creme2 font-normal max-w-[10rem]">
                    <span class="block font-bold break-words">{{ p.nom }}</span>
                    <span class="block text-[10px] text-gris"><span class="font-mono">{{ p.reference ?? 'sans réf.' }}</span> · {{ p.type === 'extra' ? 'variable' : 'fixe' }}</span>
                  </th>
                  <!-- Unité : un vrai changement (pas seulement l'écriture) demande la conversion, juste dessous -->
                  <td class="py-2 px-3 border-b border-creme2" :class="classeCellule(cleUnite(p.id))">
                    <input
                      type="text" autocomplete="off" maxlength="40" :value="saisies[p.id]?.unite ?? p.unite" :disabled="!modifiable(p)"
                      :aria-label="`Unité de ${p.nom}`"
                      :aria-invalid="!!etat.erreurs[cleUnite(p.id)]" :aria-describedby="decritPar(cleUnite(p.id))"
                      :class="[champBase, 'w-24 min-h-10', classeChamp(cleUnite(p.id))]"
                      @input="saisir(p, 'unite', $event)"
                    />
                    <p v-if="etat.erreurs[cleUnite(p.id)]" :id="`erreur-${cleUnite(p.id)}`" class="mt-0.5 max-w-[6rem] text-[10px] font-semibold text-red-700">{{ etat.erreurs[cleUnite(p.id)] }}</p>
                    <div v-if="etat.unitesChangees.has(p.id)" class="mt-1 w-36 text-[10px] text-noir">
                      <span class="font-bold">Conversion :</span>
                      <span class="mt-0.5 flex flex-wrap items-center gap-1">
                        <span class="whitespace-nowrap">1 {{ p.unite }} =</span>
                        <input
                          type="text" inputmode="decimal" autocomplete="off" :value="saisies[p.id]?.conversion ?? ''"
                          :aria-label="`Conversion de ${p.nom} : nombre de ${effectif(p).unite} dans 1 ${p.unite} (obligatoire, 1 000 au plus)`"
                          :aria-invalid="!!etat.erreurs[cleConversion(p.id)]" :aria-describedby="decritPar(cleConversion(p.id))"
                          :class="[champBase, 'w-14 min-h-9 text-right', etat.erreurs[cleConversion(p.id)] ? 'border-red-500' : 'border-or-deep font-bold']"
                          @input="saisir(p, 'conversion', $event)"
                        />
                        <span class="break-words">{{ effectif(p).unite }}</span>
                      </span>
                      <p v-if="etat.erreurs[cleConversion(p.id)]" :id="`erreur-${cleConversion(p.id)}`" class="mt-0.5 font-semibold text-red-700">{{ etat.erreurs[cleConversion(p.id)] }}</p>
                    </div>
                  </td>
                  <td class="py-2 px-3 border-b border-creme2" :class="classeCellule(cleCellule(p.id))">
                    <input
                      type="text" inputmode="decimal" autocomplete="off" :value="texteCellule(p)" :disabled="!modifiable(p)"
                      :aria-label="`Prix unitaire de ${p.nom} (FCFA par ${effectif(p).unite})`"
                      :aria-invalid="!!etat.erreurs[cleCellule(p.id)]" :aria-describedby="decritPar(cleCellule(p.id))"
                      :class="[champCellule, classeChamp(cleCellule(p.id))]"
                      @input="saisir(p, 'prix', $event)"
                    />
                    <p v-if="etat.erreurs[cleCellule(p.id)]" :id="`erreur-${cleCellule(p.id)}`" class="mt-0.5 max-w-[5rem] text-[10px] font-semibold text-red-700">{{ etat.erreurs[cleCellule(p.id)] }}</p>
                  </td>
                  <td v-for="pk in packs" :key="pk.type" class="py-2 px-3 border-b border-creme2" :class="classeCellule(cleCellule(p.id, pk.type), pk.type === packActif)">
                    <input
                      type="text" inputmode="decimal" autocomplete="off" :value="texteCellule(p, pk.type)" :disabled="!modifiable(p)"
                      :aria-label="`Quantité de ${p.nom} dans ${pk.nom} (${effectif(p).unite})`"
                      :aria-invalid="!!etat.erreurs[cleCellule(p.id, pk.type)]" :aria-describedby="decritPar(cleCellule(p.id, pk.type))"
                      :class="[champCellule, classeChamp(cleCellule(p.id, pk.type))]"
                      @input="saisirQuantite(p, pk.type, $event)"
                    />
                    <p v-if="etat.erreurs[cleCellule(p.id, pk.type)]" :id="`erreur-${cleCellule(p.id, pk.type)}`" class="mt-0.5 max-w-[5rem] text-[10px] font-semibold text-red-700">{{ etat.erreurs[cleCellule(p.id, pk.type)] }}</p>
                    <p v-else-if="etat.converties.has(cleCellule(p.id, pk.type))" :id="`convertie-${cleCellule(p.id, pk.type)}`" class="mt-0.5 text-[10px] font-semibold text-savane">convertie</p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Aperçu de la vérification, puis enregistrement -->
        <section v-if="ecriture && (apercu || erreur)" ref="zoneApercu" tabindex="-1" :aria-labelledby="apercu ? 'referentiel-apercu-titre' : undefined" aria-label="Vérification" class="bg-white rounded-2xl p-4 space-y-3 focus:outline-none">
          <p v-if="erreur" role="alert" class="p-3 rounded-xl border bg-red-50 text-red-700 border-red-200 text-xs font-semibold">{{ erreur }}</p>
          <template v-if="apercu">
            <ApercuReferentiel :apercu="apercu" :numeros="false" />
            <p v-if="modifieDepuis" class="p-2 rounded-lg bg-or/15 text-noir text-[11px]">La grille a changé depuis la vérification : cliquez de nouveau sur « Vérifier et enregistrer ».</p>
            <p v-else-if="apercu.resume.erreurs" class="p-2 rounded-lg bg-red-50 text-red-800 text-[11px]">Corrigez les lignes en erreur, puis vérifiez de nouveau. Rien n'est enregistré tant qu'une ligne est en erreur.</p>
            <button type="button" :disabled="!applicable || enCours" @click="enregistrer" class="cursor-pointer w-full min-h-11 bg-foret text-white text-xs font-bold rounded-xl hover:bg-savane shadow-sm disabled:opacity-50 disabled:cursor-not-allowed">
              {{ enCours ? 'Enregistrement…' : 'Enregistrer' }}
            </button>
          </template>
        </section>

        <!-- Barre d'actions : collée en bas de l'écran (au-dessus de la barre du téléphone) dès qu'une cellule change -->
        <div
          v-if="ecriture"
          class="z-30 bg-white border border-creme2 rounded-2xl p-3 flex flex-wrap items-center gap-2"
          :class="nbChangements ? 'sticky bottom-[calc(4.5rem_+_env(safe-area-inset-bottom))] lg:bottom-2 shadow-lg' : ''"
        >
          <p role="status" aria-live="polite" class="w-full sm:w-auto sm:mr-auto text-xs font-bold" :class="nbChangements ? 'text-noir' : 'text-gris'">
            {{ libelleChangements }}<span v-if="nbErreurs" class="text-red-700"> · {{ nbErreurs }} à corriger</span>
          </p>
          <button type="button" :disabled="!nbChangements || enCours" @click="annulerChangements" class="cursor-pointer flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl border border-creme2 text-xs font-bold text-noir hover:bg-creme disabled:opacity-50 disabled:cursor-not-allowed">
            <Undo2 class="w-4 h-4 shrink-0" aria-hidden="true" /> Annuler les changements
          </button>
          <button type="button" :disabled="!etat.lignes.length || !!nbErreurs || enCours" @click="envoyer(false)" class="cursor-pointer flex-1 sm:flex-none min-h-11 px-4 rounded-xl bg-foret text-white text-xs font-bold hover:bg-savane disabled:opacity-50 disabled:cursor-not-allowed">
            {{ enCours ? 'Vérification…' : 'Vérifier et enregistrer' }}
          </button>
        </div>
      </section>

      <!-- HISTORIQUE (chargé à l'ouverture de l'onglet) -->
      <section v-show="onglet === 'historique'" id="panneau-historique" role="tabpanel" aria-labelledby="onglet-historique">
        <HistoriqueReferentiel v-if="onglet === 'historique'" :produits="produits" />
      </section>
    </template>
  </div>
</template>
