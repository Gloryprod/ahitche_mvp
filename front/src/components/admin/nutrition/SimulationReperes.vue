<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { Play } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { usePacks } from '@/composables/usePacks'
import { estOuvert } from '@/services/packs'
import { FAMILLES, type CodeFamille } from '@/config/nutrition'
import { LIBELLES_TRANCHES, TRANCHES_FOYER, corpsSimulation, type ResultatReperes, type TrancheFoyer } from '@/services/reperesNutrition'
import ReperesLivraisons from '@/components/nutrition/ReperesLivraisons.vue'

// Simulation des repères sur un foyer fictif (lot 1 : aucun client n'est analysé). Le serveur prend les quantités
// par pack du catalogue et les valeurs enregistrées (brouillon) ou publiées.
const props = defineProps<{ publieExiste: boolean; brouillonModifie: boolean }>()

const { packs, chargementPacks, erreurPacks } = usePacks()
const foyer = reactive<Record<TrancheFoyer, number | ''>>({ '0-5': 0, '6-12': 0, '13-17': 0, '18-59': 2, '60+': 0 })
const nombres = reactive<Record<string, number | ''>>({})
const ailleurs = ref<CodeFamille[]>([])
const version = ref<'brouillon' | 'publie'>('brouillon')
watch(() => props.publieExiste, existe => { if (!existe) version.value = 'brouillon' })

const corps = computed(() => corpsSimulation(foyer, nombres, ailleurs.value, version.value))
const resultat = ref<ResultatReperes | null>(null)
const erreur = ref('')
const envoi = ref(false)
const titreResultat = ref<HTMLElement | null>(null)

async function simuler() {
  if (envoi.value) return
  if (!corps.value.packs.length) {
    erreur.value = 'Choisissez au moins un pack.'
    return
  }
  envoi.value = true
  erreur.value = ''
  try {
    resultat.value = (await api.post('/api/admin/nutrition/simulation', corps.value)).data
    await nextTick()
    titreResultat.value?.focus()
  } catch (err) {
    erreur.value = messageErreur(err, 'La simulation a échoué. Réessayez.')
  } finally {
    envoi.value = false
  }
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir'
const legende = 'text-xs font-bold text-noir'
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] gap-4 items-start">
    <form class="bg-white rounded-2xl p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-simulation" @submit.prevent="simuler">
      <div class="space-y-1">
        <h2 id="titre-simulation" class="font-bold text-base">Simuler un foyer</h2>
        <p class="text-xs text-gris">Foyer fictif : aucune donnée de client n'est lue. Les quantités viennent des packs du catalogue.</p>
      </div>

      <fieldset class="space-y-2 min-w-0">
        <legend :class="legende">Personnes du foyer</legend>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-3">
          <div v-for="t in TRANCHES_FOYER" :key="t" class="min-w-0">
            <label :for="`simulation-${t}`" class="block text-xs text-gris">{{ LIBELLES_TRANCHES[t] }}</label>
            <input :id="`simulation-${t}`" v-model.number="foyer[t]" type="number" inputmode="numeric" min="0" max="20" step="1" :class="champ" />
          </div>
        </div>
        <p class="text-xs text-gris">Les enfants de 0 à 5 ans ne sont pas comptés dans les repères.</p>
      </fieldset>

      <fieldset class="space-y-2 min-w-0">
        <legend :class="legende">Packs livrés (nombre)</legend>
        <p v-if="chargementPacks" class="text-xs text-gris">Chargement des packs…</p>
        <p v-else-if="erreurPacks" role="alert" class="text-xs text-red-700">La liste des packs n'a pas pu être chargée.</p>
        <template v-else>
          <div v-for="p in packs" :key="p.type" class="flex items-center justify-between gap-3">
            <label :for="`simulation-pack-${p.type}`" class="text-sm min-w-0">{{ p.nom }}<span v-if="!estOuvert(p)" class="block text-xs text-gris">Pas encore commandable</span></label>
            <input :id="`simulation-pack-${p.type}`" v-model.number="nombres[p.type]" type="number" inputmode="numeric" min="0" max="12" step="1" placeholder="0" class="w-20 min-h-11 px-3 rounded-xl border border-creme2 bg-creme text-sm text-noir" />
          </div>
        </template>
        <p class="text-xs text-gris">Chaque pack ajoute son cycle (30 jours pour un pack mensuel) aux jours couverts.</p>
      </fieldset>

      <fieldset class="space-y-2 min-w-0">
        <legend :class="legende">Familles achetées ailleurs</legend>
        <div class="grid grid-cols-2 gap-x-3">
          <label v-for="f in FAMILLES" :key="f.code" class="flex items-center gap-2 min-h-11 text-sm cursor-pointer">
            <input v-model="ailleurs" type="checkbox" :value="f.code" class="w-4 h-4 accent-foret shrink-0" /> {{ f.nom }}
          </label>
        </div>
      </fieldset>

      <fieldset class="space-y-1 min-w-0">
        <legend :class="legende">Valeurs des repères</legend>
        <label class="flex items-center gap-2 min-h-11 text-sm cursor-pointer">
          <input v-model="version" type="radio" value="brouillon" name="version-simulation" class="w-4 h-4 accent-foret" /> Brouillon enregistré
        </label>
        <label class="flex items-center gap-2 min-h-11 text-sm" :class="publieExiste ? 'cursor-pointer' : 'text-gris'">
          <input v-model="version" type="radio" value="publie" name="version-simulation" :disabled="!publieExiste" class="w-4 h-4 accent-foret" /> Version publiée{{ publieExiste ? '' : ' (aucune pour l\'instant)' }}
        </label>
        <p v-if="version === 'brouillon' && brouillonModifie" class="text-xs p-2.5 rounded-xl bg-or/15 text-noir">La simulation utilise le brouillon enregistré : enregistrez vos changements pour les y voir.</p>
      </fieldset>

      <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
      <button type="submit" :disabled="envoi" class="cursor-pointer w-full inline-flex items-center justify-center gap-1.5 min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane disabled:opacity-60 disabled:cursor-not-allowed">
        <Play class="w-4 h-4" aria-hidden="true" /> {{ envoi ? 'Calcul…' : 'Lancer la simulation' }}
      </button>
    </form>

    <section class="bg-white rounded-2xl p-4 space-y-3 min-w-0" aria-labelledby="titre-resultat">
      <h2 id="titre-resultat" ref="titreResultat" tabindex="-1" class="font-bold text-base outline-none">Résultat de la simulation</h2>
      <ReperesLivraisons v-if="resultat" :resultat="resultat" />
      <p v-else class="text-xs text-gris">Le résultat s'affichera ici, sous la forme prévue pour l'espace client.</p>
    </section>
  </div>
</template>
