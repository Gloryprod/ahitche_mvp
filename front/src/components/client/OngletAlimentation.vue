<script setup lang="ts">
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue'
import Swal from 'sweetalert2'
import { useToast } from 'vue-toastification'
import { ChartColumn, RotateCw } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { CONSENTEMENT_ANALYSE, FAMILLES } from '@/config/nutrition'
import {
  corpsActivation, corpsModificationAnalyse, etatAlimentation, formaterPeriode, reglagesIdentiques,
  type MoisHistorique, type ObjectifDuMois as Objectif, type ReperesClient, type SuiviClient,
} from '@/services/reperesNutrition'
import ReperesLivraisons from '@/components/nutrition/ReperesLivraisons.vue'
import HistoriqueReperes from '@/components/nutrition/HistoriqueReperes.vue'
import ObjectifDuMois from './ObjectifDuMois.vue'
import SuiviAlimentaire from './SuiviAlimentaire.vue'

// Onglet « Alimentation » de l'espace client (repères alimentaires, lot 2) :
//  - analyse pas encore ouverte par l'admin : le suivi alimentaire seul, avec « Bientôt » ;
//  - ouverte, pas activée : présentation, familles achetées ailleurs et consentement distinct (jamais coché d'office) ;
//  - activée : repères des 90 derniers jours, objectif du mois (lot 3), historique sur 6 mois, réglages et désactivation.
// Le questionnaire (SuiviAlimentaire) reste en bas dans tous les cas : il charge GET /api/auth/nutrition et nous en
// passe la réponse. Rien n'est enregistré : repères et historique sont recalculés par le serveur à chaque consultation.
// Sous le questionnaire, les entretiens avec la nutritionniste (étape 2, accord à part), chargés à la demande.
const EntretiensNutrition = defineAsyncComponent(() => import('./EntretiensNutrition.vue'))

const toast = useToast()
const suivi = ref<SuiviClient | null>(null)
const etat = computed(() => (suivi.value ? etatAlimentation(suivi.value) : null))

// Réglages en cours de saisie (familles achetées ailleurs, accord WhatsApp) ; consentement à cocher à chaque activation
const enregistres = computed(() => ({
  famillesAilleurs: [...(suivi.value?.famillesAilleurs ?? [])],
  accordWhatsApp: suivi.value?.accordWhatsApp?.actif ?? false,
}))
const reglages = reactive(enregistres.value)
const consentement = ref(false)
const reglagesModifies = computed(() => !reglagesIdentiques(reglages, enregistres.value))
function reprendreReglages() {
  Object.assign(reglages, enregistres.value)
  consentement.value = false
}

// --- Repères et historique, chargés quand l'analyse est active ---
const reperes = ref<ReperesClient | null>(null)
const historique = ref<MoisHistorique[]>([])
const chargementReperes = ref(false)
const erreurReperes = ref(false)

async function chargerReperes() {
  chargementReperes.value = true
  erreurReperes.value = false
  try {
    const [r, h] = await Promise.all([api.get('/api/auth/nutrition/reperes'), api.get('/api/auth/nutrition/historique')])
    reperes.value = r.data
    historique.value = h.data.mois ?? []
  } catch {
    erreurReperes.value = true
  } finally {
    chargementReperes.value = false
  }
}

watch(etat, (e) => {
  reprendreReglages()
  if (e === 'active') chargerReperes()
  else { reperes.value = null; historique.value = [] }
})
// Questionnaire modifié (composition du foyer) alors que l'analyse est active : les repères sont recalculés
watch(() => JSON.stringify((suivi.value?.profil as { foyer?: unknown } | null | undefined)?.foyer ?? null), (foyer, ancien) => {
  if (ancien !== 'null' && foyer !== ancien && etat.value === 'active') chargerReperes()
})

const resultat = computed(() => (reperes.value && !reperes.value.vide ? reperes.value : null))
const aDesSuggestions = computed(() => !!resultat.value?.reperes.some(r => r.etat === 'a-completer' && r.famillesSuggerees.length))
const dateActivation = computed(() => {
  const d = suivi.value?.analyse?.date
  return d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Porto-Novo' }) : ''
})

// Objectif du mois : bloc affiché seulement si des objectifs sont publiés
const objectifsDuMois = computed(() => suivi.value?.objectifsDuMois ?? [])
function majObjectif(objectif: Objectif | null) {
  if (suivi.value) suivi.value = { ...suivi.value, objectifDuMois: objectif }
}

// --- Activation, modification, désactivation ---
const envoi = ref<'' | 'activer' | 'reglages' | 'desactiver'>('')

async function activer() {
  if (envoi.value || !consentement.value || !suivi.value) return
  envoi.value = 'activer'
  try {
    const { data } = await api.post('/api/auth/nutrition/analyse', corpsActivation({ ...reglages, consentement: consentement.value }))
    toast.success(data.message)
    suivi.value = { ...suivi.value, analyse: data.analyse, accordWhatsApp: data.accordWhatsApp, famillesAilleurs: data.famillesAilleurs }
  } catch (err) {
    toast.error(messageErreur(err, "L'analyse n'a pas pu être activée. Réessayez."))
  } finally {
    envoi.value = ''
  }
}

async function enregistrerReglages() {
  if (envoi.value || !reglagesModifies.value || !suivi.value) return
  envoi.value = 'reglages'
  const corps = corpsModificationAnalyse(reglages)
  try {
    const { data } = await api.patch('/api/auth/nutrition/analyse', corps)
    toast.success(data.message)
    suivi.value = {
      ...suivi.value,
      famillesAilleurs: data.famillesAilleurs ?? corps.famillesAilleurs,
      accordWhatsApp: data.accordWhatsApp ?? { actif: corps.accordWhatsApp, date: null },
    }
    reprendreReglages()
    await chargerReperes() // Les familles achetées ailleurs changent les repères
  } catch (err) {
    toast.error(messageErreur(err, 'Vos réglages n’ont pas pu être enregistrés. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

async function desactiver() {
  if (envoi.value || !suivi.value) return
  const choix = await Swal.fire({
    title: 'Désactiver l’analyse ?',
    text: 'Le calcul s’arrête ; vos accords, les familles achetées ailleurs et votre objectif du mois sont effacés. Votre questionnaire reste : « Supprimer mes réponses » l’efface. Vos commandes et vos prix ne changent pas.',
    icon: 'warning', showCancelButton: true, focusCancel: true,
    confirmButtonText: 'Oui, désactiver', cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)', cancelButtonColor: 'var(--color-gris)', customClass: { popup: 'rounded-2xl font-body' },
  })
  if (!choix.isConfirmed) return
  envoi.value = 'desactiver'
  try {
    const { data } = await api.delete('/api/auth/nutrition/analyse')
    toast.success(data.message)
    const analyse = suivi.value.analyse ? { ...suivi.value.analyse, active: false } : null
    suivi.value = { ...suivi.value, analyse, accordWhatsApp: { actif: false, date: null }, famillesAilleurs: [], objectifDuMois: null }
  } catch (err) {
    toast.error(messageErreur(err, 'L’analyse n’a pas pu être désactivée. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

const carte = 'bg-white rounded-2xl p-5 sm:p-6 border border-creme2 shadow-sm min-w-0'
const caseFamille = 'flex items-center gap-2 min-h-11 text-xs cursor-pointer'
const boutonPrincipal = 'cursor-pointer inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
</script>

<template>
  <div class="space-y-6">
    <!-- PAS ENCORE OUVERT AUX CLIENTS -->
    <p v-if="etat === 'bientot'" class="bg-white rounded-2xl px-5 py-4 border border-creme2 shadow-sm text-sm text-gris">
      <strong class="text-savane">Bientôt :</strong> des repères calculés à partir de vos livraisons Ahitché.
    </p>

    <!-- OUVERT, ANALYSE PAS ACTIVÉE : présentation et consentement -->
    <section v-else-if="etat === 'inactive' && suivi" :class="[carte, 'space-y-5']" aria-labelledby="titre-analyse">
      <div class="space-y-2 max-w-3xl">
        <h2 id="titre-analyse" class="font-display font-bold text-xl flex items-center gap-2">
          <ChartColumn class="w-5 h-5 text-foret shrink-0" aria-hidden="true" /> Repères sur vos livraisons
        </h2>
        <p class="text-sm text-gris leading-relaxed">
          À partir des produits qu'Ahitché livre à votre foyer, l'analyse estime de quoi préparer combien de jours de repas et
          quelles familles d'aliments vos livraisons contiennent, puis les compare à des repères généraux (OMS, FAO).
          Elle est facultative : rien ne s'active sans votre accord.
        </p>
        <div class="rounded-xl bg-creme p-3 text-sm space-y-1">
          <p class="text-xs font-bold text-gris">Exemple</p>
          <p>« Vos livraisons apportent de quoi préparer environ 25 jours de repas pour votre foyer. »</p>
          <p>« Familles d'aliments présentes dans vos livraisons : 7 sur 12. »</p>
        </div>
      </div>

      <p v-if="!suivi.profil" class="rounded-xl border border-dashed border-creme2 p-4 text-sm text-center">
        Remplissez d'abord le questionnaire « Mon suivi alimentaire », juste en dessous : le nombre de personnes de votre foyer sert au calcul.
      </p>

      <form v-else class="space-y-5" @submit.prevent="activer">
        <fieldset class="min-w-0">
          <legend class="text-sm font-bold">Familles d'aliments que vous achetez aussi ailleurs (facultatif)</legend>
          <p class="text-xs text-gris mt-1">Elles seront indiquées « complétées hors Ahitché » et ne donneront aucun repère « à compléter ».</p>
          <div class="mt-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3">
            <label v-for="f in FAMILLES" :key="f.code" :class="caseFamille">
              <input v-model="reglages.famillesAilleurs" type="checkbox" :value="f.code" class="w-4 h-4 accent-foret shrink-0" /> {{ f.nom }}
            </label>
          </div>
        </fieldset>

        <!-- Consentement distinct v2, mot pour mot (concept, section 5.1) -->
        <div class="rounded-xl border-2 border-foret/20 p-4 space-y-2 text-sm leading-relaxed max-w-3xl" role="group" aria-labelledby="titre-consentement">
          <h3 id="titre-consentement" class="font-bold text-base">{{ CONSENTEMENT_ANALYSE.titre }}</h3>
          <p v-for="(paragraphe, i) in CONSENTEMENT_ANALYSE.paragraphes" :key="i">{{ paragraphe }}</p>
          <label class="flex items-start gap-2.5 pt-2 cursor-pointer font-semibold">
            <input v-model="consentement" type="checkbox" required class="w-5 h-5 mt-0.5 accent-foret shrink-0" />
            <span>{{ CONSENTEMENT_ANALYSE.accord }}</span>
          </label>
          <label class="flex items-start gap-2.5 pt-1 cursor-pointer">
            <input v-model="reglages.accordWhatsApp" type="checkbox" class="w-5 h-5 mt-0.5 accent-foret shrink-0" />
            <span>{{ CONSENTEMENT_ANALYSE.accordWhatsApp }}</span>
          </label>
        </div>

        <button type="submit" :disabled="envoi !== '' || !consentement" :class="boutonPrincipal">
          {{ envoi === 'activer' ? 'Activation…' : CONSENTEMENT_ANALYSE.titre }}
        </button>
      </form>
    </section>

    <!-- ANALYSE ACTIVE -->
    <div v-else-if="etat === 'active'" class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-6 items-start">
      <section :class="[carte, 'space-y-4']" aria-labelledby="titre-analyse">
        <div class="space-y-1">
          <h2 id="titre-analyse" class="font-display font-bold text-xl flex items-center gap-2">
            <ChartColumn class="w-5 h-5 text-foret shrink-0" aria-hidden="true" /> Repères sur vos livraisons
          </h2>
          <p v-if="resultat" class="text-sm text-gris">{{ formaterPeriode(resultat.periode) }}</p>
        </div>

        <p v-if="chargementReperes" class="py-8 text-center text-sm text-gris" role="status">Calcul de vos repères…</p>
        <div v-else-if="erreurReperes" class="py-6 text-center space-y-3" role="alert">
          <p class="text-sm font-semibold">Vos repères n'ont pas pu être chargés. Vérifiez votre connexion.</p>
          <button type="button" class="cursor-pointer inline-flex items-center gap-2 min-h-11 px-5 rounded-xl border border-foret/20 text-foret text-sm font-bold hover:bg-foret/5" @click="chargerReperes">
            <RotateCw class="w-4 h-4" aria-hidden="true" /> Réessayer
          </button>
        </div>
        <p v-else-if="reperes?.vide" class="rounded-xl border border-dashed border-creme2 p-4 text-sm text-center text-gris">
          Aucune livraison sur les 90 derniers jours : vos repères s'afficheront après votre prochaine livraison.
        </p>
        <template v-else-if="resultat">
          <ReperesLivraisons :resultat="resultat" />
          <a v-if="aDesSuggestions" href="/#variables" class="inline-flex items-center min-h-11 text-sm font-bold text-savane underline underline-offset-4">
            Voir les compléments de la semaine
          </a>
        </template>
      </section>

      <div class="space-y-6 min-w-0">
        <ObjectifDuMois v-if="objectifsDuMois.length" :objectifs="objectifsDuMois" :objectif="suivi?.objectifDuMois ?? null"
          :class="[carte, 'space-y-3']" @maj="majObjectif" />

        <!-- Historique : un mois par ligne, barre = familles présentes sur 12 -->
        <section v-if="historique.length" :class="[carte, 'space-y-3']" aria-labelledby="titre-historique">
          <h2 id="titre-historique" class="font-display font-bold text-lg">Vos 6 derniers mois</h2>
          <HistoriqueReperes :mois="historique" />
        </section>

        <!-- Réglages et désactivation -->
        <section :class="[carte, 'space-y-4']" aria-labelledby="titre-reglages">
          <div class="space-y-1">
            <h2 id="titre-reglages" class="font-display font-bold text-lg">Vos réglages</h2>
            <p v-if="dateActivation" class="text-xs text-gris">Analyse activée le {{ dateActivation }}.</p>
          </div>
          <form class="space-y-4" @submit.prevent="enregistrerReglages">
            <fieldset class="min-w-0">
              <legend class="text-sm font-bold">Familles d'aliments que vous achetez aussi ailleurs</legend>
              <div class="mt-1 grid grid-cols-2 gap-x-3">
                <label v-for="f in FAMILLES" :key="f.code" :class="caseFamille">
                  <input v-model="reglages.famillesAilleurs" type="checkbox" :value="f.code" class="w-4 h-4 accent-foret shrink-0" /> {{ f.nom }}
                </label>
              </div>
            </fieldset>
            <label class="flex items-start gap-2.5 text-sm cursor-pointer">
              <input v-model="reglages.accordWhatsApp" type="checkbox" class="w-5 h-5 mt-0.5 accent-foret shrink-0" />
              <span>{{ CONSENTEMENT_ANALYSE.accordWhatsApp }}</span>
            </label>
            <button type="submit" :disabled="envoi !== '' || !reglagesModifies" :class="boutonPrincipal">
              {{ envoi === 'reglages' ? 'Enregistrement…' : 'Enregistrer mes réglages' }}
            </button>
          </form>
          <div class="pt-3 border-t border-creme2 space-y-1">
            <button type="button" :disabled="envoi !== ''" class="cursor-pointer min-h-11 text-sm font-bold text-red-700 hover:underline disabled:opacity-50" @click="desactiver">
              {{ envoi === 'desactiver' ? 'Désactivation…' : 'Désactiver l’analyse' }}
            </button>
            <p class="text-xs text-gris">Le calcul s'arrête aussitôt ; vos commandes et vos prix ne changent pas.</p>
          </div>
        </section>
      </div>
    </div>

    <!-- QUESTIONNAIRE, CONSEILS ET IDÉES DE REPAS (toujours présents) -->
    <SuiviAlimentaire @charge="suivi = $event" />

    <!-- ENTRETIENS AVEC LA NUTRITIONNISTE (une fois le suivi connu : l'accord exige un suivi rempli) -->
    <EntretiensNutrition v-if="suivi" :suivi-rempli="!!suivi.profil" />
  </div>
</template>
