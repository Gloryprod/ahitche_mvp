<script setup lang="ts">
// « Textes de la carte » d'un pack créé dans l'admin (admin seulement, comme le serveur) : PATCH
// /api/admin/formulas/:type/carte. La carte automatique de l'accueil les reprend ; le pack et sa préparation (ligne
// « Carte du site ») sont relus ensuite. Un champ vidé ne change rien.
import { computed, ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { Loader2, Save } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import type { Formule } from '@/type'
import ChampsCarte from './ChampsCarte.vue'
import { corpsCarte, erreurSaisie, saisieDuPack } from './carteDuPack'

const props = defineProps<{ type: string; formule: Formule }>()
const emit = defineEmits<{ fermer: []; enregistre: [message: string] }>()
const queryClient = useQueryClient()

const saisie = ref(saisieDuPack(props.formule))
const probleme = computed(() => erreurSaisie(saisie.value))
const corps = computed(() => corpsCarte(saisie.value, true))
const erreur = ref('')
const enCours = ref(false)

async function enregistrer() {
  if (probleme.value || !Object.keys(corps.value).length) return
  enCours.value = true
  erreur.value = ''
  try {
    const { data } = await api.patch<{ message: string }>(`/api/admin/formulas/${props.type}/carte`, corps.value)
    await queryClient.invalidateQueries({ queryKey: ['packDetails', props.type] }) // Pack et préparation
    queryClient.invalidateQueries({ queryKey: ['site-public'] }) // Cartes automatiques de « Site public »
    emit('enregistre', data.message)
  } catch (err) {
    erreur.value = messageErreur(err, 'Enregistrement des textes impossible. Réessayez dans un instant.')
  } finally {
    enCours.value = false
  }
}

const bouton = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed'
</script>

<template>
  <form id="textes-carte" class="p-3 rounded-xl bg-white text-noir space-y-3" aria-labelledby="textes-carte-titre" novalidate @submit.prevent="enregistrer">
    <p id="textes-carte-titre" class="text-[10px] font-bold uppercase text-gris">Textes de la carte</p>
    <ChampsCarte v-model:saisie="saisie" prefixe="carte" avec-cible />
    <p v-if="probleme" class="text-[11px] font-semibold text-red-700">{{ probleme }}</p>
    <p v-if="erreur" role="alert" class="text-[11px] font-semibold text-red-700">{{ erreur }}</p>
    <div class="flex flex-wrap gap-2">
      <button type="submit" :disabled="enCours || !!probleme || !Object.keys(corps).length" :class="[bouton, 'bg-noir text-white hover:bg-noir/85']">
        <Loader2 v-if="enCours" class="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        <Save v-else class="w-3.5 h-3.5" aria-hidden="true" />
        Enregistrer
      </button>
      <button type="button" :class="[bouton, 'border border-creme2 bg-white text-noir hover:bg-creme']" @click="emit('fermer')">Annuler</button>
    </div>
  </form>
</template>
