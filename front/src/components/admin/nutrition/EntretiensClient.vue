<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import { Plus, Save, CheckCircle2, ShieldCheck, Trash2, X } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import {
  CODES_GROUPES_SCA, FAMILLES, LIBELLES_GROUPES_SCA, LIBELLES_RAPPEL, MAX_LIGNES_RAPPEL, MOMENTS_RAPPEL, MOYENS_ENTRETIEN,
  POSITIONS_SCA, RAPPEL_NUTRITIONNISTE, SANS_SEUILS,
  type AccordEntretiens, type CodeFamille, type LigneRappel, type MomentRappel, type PositionSca, type Sca,
} from '@/config/nutrition'

// Entretiens nutritionnels (étape 2) dans la fiche d'un client suivi : outil de la nutritionniste (section nutrition :
// admin et nutritionniste). Elle corrige ou complète les réponses du client, classe chaque aliment du rappel de 24 h dans
// une famille de la FAO, indique le moyen et la date, puis valide. Scores calculés par le serveur à la lecture et
// affichés ici seulement, avec une seule couleur neutre pour toutes les positions. Seuils du score vides tant que la
// nutritionniste ne les a pas réglés d'après sa source.
const props = defineProps<{ userId: string; ecriture: boolean }>()

type Moyen = (typeof MOYENS_ENTRETIEN)[number]
interface Ligne extends LigneRappel { famille: CodeFamille | null }
interface Entretien {
  _id: string; statut: 'Brouillon' | 'Envoyé' | 'Validé'; sca: Sca; rappel24h: Ligne[]; momentsVides: MomentRappel[]
  moyen: Moyen | null; dateEntretien: string | null; validePar: { _id: string; username: string } | null; valideLe: string | null
  reponsesLe: string; supprimerLe: string; createdAt: string; updatedAt: string
  scores: { sca: number | null; diversite: number; position: PositionSca | null }
}
interface Seuils { seuil1: number | null; seuil2: number | null; source: string }
interface Reponse { accord: AccordEntretiens; seuils: Seuils; entretiens: Entretien[] }

const toast = useToast()
const queryClient = useQueryClient()
const CLE = ['nutrition', 'entretiens', computed(() => props.userId)]
const { data, isLoading, isError } = useQuery({
  queryKey: CLE,
  queryFn: async (): Promise<Reponse> => (await api.get(`/api/admin/nutrition/clients/${props.userId}/entretiens`)).data,
  retry: false,
})
const recharger = () => queryClient.invalidateQueries({ queryKey: ['nutrition', 'entretiens'] })
const accordActif = computed(() => data.value?.accord.actif === true)
const envoi = ref<'' | 'ouvrir' | 'enregistrer' | 'valider' | 'supprimer' | 'seuils'>('')
const erreur = ref('')

// --- Affichage ---
const dateFr = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Porto-Novo' })
const nombre = (n: number) => n.toLocaleString('fr-FR')
const seuilsRegles = computed(() => {
  const s = data.value?.seuils
  return s && s.seuil1 !== null && s.seuil2 !== null && s.source ? { seuil1: s.seuil1, seuil2: s.seuil2, source: s.source } : null
})
// « Score 28 · Entre les deux seuils (21 et 35 · source : …) » ; seuil ou source manquant : « Seuils non réglés »
function ligneScore(e: Entretien) {
  if (e.scores.sca === null) {
    const n = CODES_GROUPES_SCA.filter(c => e.sca[c] === null).length
    return `Score non calculé : ${n} groupe${n > 1 ? 's' : ''} sans réponse`
  }
  const s = seuilsRegles.value
  return e.scores.position && s
    ? `Score ${nombre(e.scores.sca)} · ${POSITIONS_SCA[e.scores.position]} (${nombre(s.seuil1)} et ${nombre(s.seuil2)} · source : ${s.source})`
    : `Score ${nombre(e.scores.sca)} · ${SANS_SEUILS}`
}
// Diversité : familles distinctes du rappel, « Divers » (condiments, sel, boissons) non comptée, comme au serveur
const FAMILLES_COMPTEES = FAMILLES.filter(f => f.code !== 'divers').length
function ligneDiversite(e: Entretien) {
  const aClasser = e.rappel24h.filter(l => !l.famille).length
  return `${e.scores.diversite} famille${e.scores.diversite > 1 ? 's' : ''} sur ${FAMILLES_COMPTEES}`
    + (aClasser ? ` · ${aClasser} aliment${aClasser > 1 ? 's' : ''} à classer` : '')
}
const lignesDates = (e: Entretien) => [
  `Réponses du ${dateFr(e.reponsesLe)}`,
  e.dateEntretien ? `entretien du ${dateFr(e.dateEntretien)}` : 'date de l’entretien à indiquer',
  e.moyen ?? 'moyen à indiquer',
  e.validePar && e.valideLe ? `validé par ${e.validePar.username} le ${dateFr(e.valideLe)}` : '',
  `effacement prévu le ${dateFr(e.supprimerLe)}`,
].filter(Boolean).join(' · ')
const CLASSES_STATUT: Record<Entretien['statut'], string> = {
  Brouillon: 'bg-creme2 text-gris',
  Envoyé: 'bg-or/20 text-noir',
  Validé: 'bg-foret/10 text-foret',
}

// --- Formulaire de correction : un entretien à la fois ---
interface LigneSaisie extends Ligne { cle: number }
let compteur = 0
const nouvelleLigne = (l?: Ligne): LigneSaisie => ({ cle: ++compteur, moment: l?.moment ?? 'Midi', aliment: l?.aliment ?? '', quantite: l?.quantite ?? '', famille: l?.famille ?? null })
// Date du jour à Cotonou (AAAA-MM-JJ), comme le champ date
const jourCotonou = (d: Date | string) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Africa/Porto-Novo' })
const aujourdhui = jourCotonou(new Date())
const edition = ref<string | null>(null)
const form = reactive({ sca: {} as Sca, lignes: [] as LigneSaisie[], momentsVides: [] as MomentRappel[], moyen: '' as Moyen | '', date: '' })

function editer(e: Entretien) {
  Object.assign(form, {
    sca: { ...e.sca }, lignes: e.rappel24h.map(nouvelleLigne), momentsVides: [...e.momentsVides],
    moyen: e.moyen ?? '', date: e.dateEntretien ? jourCotonou(e.dateEntretien) : '',
  })
  edition.value = e._id
  erreur.value = ''
}
function ajouterLigne() {
  if (form.lignes.length < MAX_LIGNES_RAPPEL) form.lignes.push(nouvelleLigne())
}
const retirerLigne = (l: LigneSaisie) => { form.lignes = form.lignes.filter(x => x.cle !== l.cle) }
// Corps du PUT : lignes laissées vides retirées, dans l'ordre de la journée ; moyen et date vides ignorés par le serveur
const corps = () => ({
  sca: { ...form.sca },
  rappel24h: MOMENTS_RAPPEL.flatMap(m => form.lignes.filter(l => l.moment === m))
    .map(l => ({ moment: l.moment, aliment: l.aliment.trim(), quantite: l.quantite.trim(), famille: l.famille }))
    .filter(l => l.aliment || l.quantite),
  momentsVides: form.momentsVides,
  moyen: form.moyen || null,
  dateEntretien: form.date || null,
})

// 409 (modifié entre-temps, accord retiré) : message et fiche relue
async function enErreur(err: unknown, parDefaut: string) {
  erreur.value = messageErreur(err, parDefaut)
  await recharger()
}

async function ouvrir() {
  if (envoi.value || !accordActif.value) return
  envoi.value = 'ouvrir'
  erreur.value = ''
  try {
    const { data: r } = await api.post(`/api/admin/nutrition/clients/${props.userId}/entretiens`)
    toast.success(r.message)
    await recharger()
    editer(r.entretien)
  } catch (err) {
    await enErreur(err, "L'entretien n'a pas pu être ouvert. Réessayez.")
  } finally {
    envoi.value = ''
  }
}

async function enregistrer() {
  if (envoi.value || !edition.value) return
  envoi.value = 'enregistrer'
  erreur.value = ''
  try {
    const { data: r } = await api.put(`/api/admin/nutrition/entretiens/${edition.value}`, corps())
    toast.success(r.message)
    await recharger()
    editer(r.entretien)
  } catch (err) {
    await enErreur(err, "L'entretien n'a pas pu être enregistré. Réessayez.")
  } finally {
    envoi.value = ''
  }
}

// Valider enregistre d'abord la saisie ; un refus (400) dit ce qui manque, et le formulaire reste ouvert
async function valider() {
  if (envoi.value || !edition.value) return
  envoi.value = 'valider'
  erreur.value = ''
  const id = edition.value
  try {
    await api.put(`/api/admin/nutrition/entretiens/${id}`, corps())
    const { data: r } = await api.post(`/api/admin/nutrition/entretiens/${id}/validation`, {})
    toast.success(r.message)
    edition.value = null
    await recharger()
  } catch (err) {
    await enErreur(err, "L'entretien n'a pas pu être validé. Réessayez.")
  } finally {
    envoi.value = ''
  }
}

async function supprimer(e: Entretien) {
  if (envoi.value) return
  const choix = await Swal.fire({
    title: 'Supprimer cet entretien ?', text: 'Ses réponses et son classement sont effacés définitivement.',
    icon: 'warning', showCancelButton: true, focusCancel: true, confirmButtonText: 'Supprimer', cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)', cancelButtonColor: 'var(--color-gris)', customClass: { popup: 'rounded-2xl font-body' },
  })
  if (!choix.isConfirmed) return
  envoi.value = 'supprimer'
  erreur.value = ''
  try {
    const { data: r } = await api.delete(`/api/admin/nutrition/entretiens/${e._id}`)
    toast.success(r.message)
    if (edition.value === e._id) edition.value = null
    await recharger()
  } catch (err) {
    await enErreur(err, "L'entretien n'a pas pu être supprimé. Réessayez.")
  } finally {
    envoi.value = ''
  }
}

// --- Seuils du score (communs à tous les clients) : les trois vides les retirent ---
const seuils = reactive({ seuil1: '', seuil2: '', source: '' })
const enTexte = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))
watch(() => data.value?.seuils, (s) => {
  if (s) Object.assign(seuils, { seuil1: enTexte(s.seuil1), seuil2: enTexte(s.seuil2), source: s.source })
}, { immediate: true })
const erreurSeuils = ref('')
async function enregistrerSeuils() {
  if (envoi.value) return
  envoi.value = 'seuils'
  erreurSeuils.value = ''
  try {
    const { data: r } = await api.put('/api/admin/nutrition/seuils-sca', { ...seuils })
    toast.success(r.message)
    await recharger()
  } catch (err) {
    erreurSeuils.value = messageErreur(err, 'Les seuils n’ont pas pu être enregistrés. Réessayez.')
  } finally {
    envoi.value = ''
  }
}

const champ = 'mt-1 block w-full min-h-11 px-3 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
const etiquette = 'block min-w-0 text-xs font-bold text-noir'
const boutonPrincipal = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl bg-foret text-white text-xs font-bold hover:bg-savane disabled:opacity-60 disabled:cursor-not-allowed'
const boutonSecondaire = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl border border-foret/30 text-foret text-xs font-bold hover:bg-foret/5 disabled:opacity-60 disabled:cursor-not-allowed'
</script>

<template>
  <section class="space-y-3" aria-labelledby="titre-entretiens-client">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 id="titre-entretiens-client" class="font-bold text-sm">Entretiens</h3>
      <button v-if="ecriture && accordActif" type="button" :disabled="envoi !== ''" :class="boutonPrincipal" @click="ouvrir">
        <Plus class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'ouvrir' ? 'Ouverture…' : 'Ouvrir un entretien' }}
      </button>
    </div>

    <p class="flex items-start gap-2 rounded-xl border-l-4 border-or bg-or/10 p-3 text-xs text-noir leading-relaxed">
      <ShieldCheck class="w-4 h-4 shrink-0 mt-0.5 text-or-deep" aria-hidden="true" />
      <span><strong>À rappeler à chaque entretien :</strong> {{ RAPPEL_NUTRITIONNISTE }}</span>
    </p>

    <p v-if="isLoading" role="status" class="text-xs text-gris">Chargement des entretiens…</p>
    <p v-else-if="isError" role="alert" class="text-xs text-red-700">Les entretiens n'ont pas pu être chargés.</p>
    <template v-else-if="data">
      <p class="text-xs">
        <template v-if="accordActif">Accord du client aux entretiens : donné le {{ data.accord.date ? dateFr(data.accord.date) : '—' }} (version {{ data.accord.version }}).</template>
        <template v-else>Le client n'a pas donné son accord aux entretiens : aucun entretien ne peut être ouvert ni modifié.</template>
      </p>

      <!-- Seuils du score -->
      <details class="rounded-xl border border-creme2 px-3">
        <summary class="cursor-pointer min-h-11 flex items-center text-xs font-bold">
          Seuils du score : {{ seuilsRegles ? `${nombre(seuilsRegles.seuil1)} et ${nombre(seuilsRegles.seuil2)} (source : ${seuilsRegles.source})` : 'non réglés' }}
        </summary>
        <form class="space-y-3 pb-3" novalidate @submit.prevent="enregistrerSeuils">
          <p class="text-xs text-gris">
            Les seuils sont vides tant que la nutritionniste ne les a pas réglés d'après sa source. Sans eux, le score s'affiche seul,
            sans position. Score de 0 à 112 ; un score égal à un seuil reste dans la classe du dessous. Vider les trois champs retire les seuils.
          </p>
          <fieldset :disabled="!ecriture" class="space-y-3 min-w-0">
            <legend class="sr-only">Seuils du score de consommation alimentaire</legend>
            <div class="grid grid-cols-2 gap-3">
              <label :class="etiquette">Seuil 1<input v-model="seuils.seuil1" type="text" inputmode="decimal" autocomplete="off" :class="champ" /></label>
              <label :class="etiquette">Seuil 2<input v-model="seuils.seuil2" type="text" inputmode="decimal" autocomplete="off" :class="champ" /></label>
            </div>
            <label :class="etiquette">Source (obligatoire)
              <input v-model="seuils.source" type="text" maxlength="200" autocomplete="off" :required="!!(seuils.seuil1 || seuils.seuil2)" placeholder="Document, édition et page" :class="champ" />
            </label>
            <p v-if="erreurSeuils" role="alert" class="p-2.5 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreurSeuils }}</p>
            <button v-if="ecriture" type="submit" :disabled="envoi !== ''" :class="boutonSecondaire">
              <Save class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'seuils' ? 'Enregistrement…' : 'Enregistrer les seuils' }}
            </button>
          </fieldset>
        </form>
      </details>

      <p v-if="erreur && !edition" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
      <p v-if="!data.entretiens.length" class="rounded-xl border border-dashed border-creme2 p-3 text-xs text-gris">Aucun entretien pour ce client.</p>

      <article v-for="e in data.entretiens" :key="e._id" class="rounded-xl border border-creme2 p-3 space-y-2 min-w-0" :aria-label="`Entretien ${e.statut.toLowerCase()}`">
        <div class="flex flex-wrap items-center gap-2">
          <span :class="['px-2 py-0.5 rounded-full text-[11px] font-bold', CLASSES_STATUT[e.statut]]">{{ e.statut }}</span>
          <span class="text-xs text-gris">{{ lignesDates(e) }}</span>
        </div>
        <!-- Même couleur neutre quelle que soit la position -->
        <p class="rounded-lg bg-creme px-3 py-2 text-xs text-noir font-semibold">{{ ligneScore(e) }}</p>
        <p class="text-xs">Diversité du rappel de 24 h : {{ ligneDiversite(e) }}</p>
        <div v-if="ecriture && edition !== e._id" class="flex flex-wrap gap-2">
          <button v-if="accordActif" type="button" :disabled="envoi !== ''" :class="boutonSecondaire" @click="editer(e)">Voir et corriger</button>
          <button type="button" :disabled="envoi !== ''" class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-3 text-xs font-bold text-red-700 hover:underline disabled:opacity-60" @click="supprimer(e)">
            <Trash2 class="w-4 h-4" aria-hidden="true" /> Supprimer
          </button>
        </div>

        <!-- Correction -->
        <form v-if="edition === e._id" class="space-y-4 pt-3 border-t border-creme2" novalidate @submit.prevent="enregistrer">
          <fieldset class="space-y-2 min-w-0">
            <legend :class="etiquette">Jours par groupe, ces 7 derniers jours (foyer)</legend>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
              <label v-for="code in CODES_GROUPES_SCA" :key="code" class="flex items-center justify-between gap-2 text-xs">
                <span class="min-w-0">{{ LIBELLES_GROUPES_SCA[code].libelle }}</span>
                <select v-model="form.sca[code]" class="shrink-0 min-h-11 px-2 rounded-xl border border-creme2 bg-creme text-sm">
                  <option :value="null">—</option>
                  <option v-for="n in 8" :key="n" :value="n - 1">{{ n - 1 }}</option>
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset class="space-y-2 min-w-0">
            <legend :class="etiquette">Rappel de 24 h (le client lui-même)</legend>
            <p v-if="!form.lignes.length" class="text-xs text-gris">Aucune ligne.</p>
            <div v-for="(l, i) in form.lignes" :key="l.cle" class="flex flex-wrap items-end gap-2 rounded-xl bg-creme/60 p-2">
              <label class="flex-[2_1_11rem] min-w-0 text-xs">{{ LIBELLES_RAPPEL.aliment }}
                <input v-model="l.aliment" type="text" maxlength="80" autocomplete="off" :class="champ" />
              </label>
              <label class="flex-[1_1_7rem] min-w-0 text-xs">Quantité
                <input v-model="l.quantite" type="text" maxlength="40" autocomplete="off" :class="champ" />
              </label>
              <label class="flex-[1_1_8rem] min-w-0 text-xs">Moment
                <select v-model="l.moment" :class="champ"><option v-for="m in MOMENTS_RAPPEL" :key="m" :value="m">{{ m }}</option></select>
              </label>
              <label class="flex-[2_1_11rem] min-w-0 text-xs">Famille (FAO)
                <select v-model="l.famille" :class="champ">
                  <option :value="null">À classer</option>
                  <option v-for="f in FAMILLES" :key="f.code" :value="f.code">{{ f.nom }}</option>
                </select>
              </label>
              <button type="button" :aria-label="`Retirer la ligne ${i + 1}`" class="cursor-pointer shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-xl border border-creme2 bg-white text-gris hover:text-red-700" @click="retirerLigne(l)">
                <X class="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <button type="button" :disabled="form.lignes.length >= MAX_LIGNES_RAPPEL" :class="boutonSecondaire" @click="ajouterLigne">
              <Plus class="w-4 h-4" aria-hidden="true" /> Ajouter une ligne
            </button>
          </fieldset>

          <fieldset class="min-w-0">
            <legend :class="etiquette">Moments sans repas</legend>
            <div class="flex flex-wrap gap-x-4">
              <label v-for="m in MOMENTS_RAPPEL" :key="m" class="flex items-center gap-2 min-h-11 text-xs cursor-pointer">
                <input v-model="form.momentsVides" type="checkbox" :value="m" class="w-5 h-5 accent-foret shrink-0" /> {{ m }}
              </label>
            </div>
          </fieldset>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label :class="etiquette">Moyen de l'entretien
              <select v-model="form.moyen" :class="champ">
                <option value="">À choisir</option>
                <option v-for="m in MOYENS_ENTRETIEN" :key="m" :value="m">{{ m }}</option>
              </select>
            </label>
            <label :class="etiquette">Date de l'entretien<input v-model="form.date" type="date" :max="aujourdhui" :class="champ" /></label>
          </div>

          <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
          <div class="flex flex-col sm:flex-row gap-2">
            <button type="submit" :disabled="envoi !== ''" :class="boutonSecondaire">
              <Save class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'enregistrer' ? 'Enregistrement…' : 'Enregistrer' }}
            </button>
            <button v-if="e.statut !== 'Validé'" type="button" :disabled="envoi !== ''" :class="boutonPrincipal" @click="valider">
              <CheckCircle2 class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'valider' ? 'Validation…' : 'Valider' }}
            </button>
            <button type="button" :disabled="envoi !== ''" class="cursor-pointer min-h-11 px-4 rounded-xl text-xs font-bold text-gris hover:text-noir" @click="edition = null">Fermer</button>
          </div>
        </form>
      </article>
    </template>
  </section>
</template>
