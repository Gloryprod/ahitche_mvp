<script setup lang="ts">
import { computed, ref } from 'vue'
import { useToast } from 'vue-toastification'
import { Target } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { nomMois, type ObjectifDuMois } from '@/services/reperesNutrition'

// « Mon objectif du mois » (repères alimentaires, lot 3) : un objectif facultatif, choisi dans la liste fermée des
// objectifs publiés (aucun champ libre). Il ne vaut que pour le mois en cours : le serveur l'enregistre avec son mois.
// Choisir ou retirer est réversible à tout moment : pas de fenêtre de confirmation.
const props = defineProps<{ objectifs: string[]; objectif: ObjectifDuMois | null }>()
const emit = defineEmits<{ maj: [objectif: ObjectifDuMois | null] }>()

const toast = useToast()
const choix = ref('')
const enChangement = ref(false)
const envoi = ref<'' | 'choisir' | 'retirer'>('')
const formulaire = computed(() => !props.objectif || enChangement.value)

function changer() {
  choix.value = props.objectif?.texte ?? ''
  enChangement.value = true
}

async function choisir() {
  if (envoi.value || !choix.value) return
  envoi.value = 'choisir'
  try {
    const { data } = await api.put('/api/auth/nutrition/objectif', { objectif: choix.value })
    toast.success(data.message)
    enChangement.value = false
    emit('maj', data.objectifDuMois)
  } catch (err) {
    toast.error(messageErreur(err, 'Votre objectif n’a pas pu être enregistré. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

async function retirer() {
  if (envoi.value) return
  envoi.value = 'retirer'
  try {
    const { data } = await api.delete('/api/auth/nutrition/objectif')
    toast.success(data.message)
    choix.value = ''
    emit('maj', null)
  } catch (err) {
    toast.error(messageErreur(err, 'Votre objectif n’a pas pu être retiré. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

const boutonSecondaire = 'cursor-pointer inline-flex items-center justify-center min-h-11 px-4 rounded-xl border border-foret/20 text-foret text-sm font-bold hover:bg-foret/5 disabled:opacity-50 disabled:cursor-not-allowed'
</script>

<template>
  <section aria-labelledby="titre-objectif">
    <h2 id="titre-objectif" class="font-display font-bold text-lg flex items-center gap-2">
      <Target class="w-5 h-5 text-foret shrink-0" aria-hidden="true" /> Mon objectif du mois
    </h2>

    <form v-if="formulaire" class="space-y-3" @submit.prevent="choisir">
      <fieldset class="min-w-0">
        <legend class="text-sm text-gris">Choisissez un objectif pour ce mois (facultatif).</legend>
        <div class="mt-1">
          <label v-for="o in objectifs" :key="o" class="flex items-start gap-2.5 min-h-11 py-2 text-sm cursor-pointer">
            <input v-model="choix" type="radio" name="objectif-du-mois" :value="o" class="w-5 h-5 mt-0.5 accent-foret shrink-0" />
            <span>{{ o }}</span>
          </label>
        </div>
      </fieldset>
      <div class="flex flex-wrap gap-2">
        <button type="submit" :disabled="envoi !== '' || !choix || choix === objectif?.texte"
          class="cursor-pointer inline-flex items-center justify-center w-full sm:w-auto min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
          {{ envoi === 'choisir' ? 'Enregistrement…' : 'Choisir cet objectif' }}
        </button>
        <button v-if="objectif" type="button" :disabled="envoi !== ''" :class="boutonSecondaire" @click="enChangement = false">Annuler</button>
      </div>
    </form>

    <div v-else-if="objectif" class="space-y-3">
      <p class="rounded-xl bg-creme p-3 space-y-0.5">
        <span class="block text-xs font-bold text-gris">{{ nomMois(objectif.mois) }}</span>
        <span class="block font-semibold">{{ objectif.texte }}</span>
      </p>
      <div class="flex flex-wrap gap-2">
        <button type="button" :disabled="envoi !== ''" :class="boutonSecondaire" @click="changer">Changer</button>
        <button type="button" :disabled="envoi !== ''" :class="boutonSecondaire" @click="retirer">
          {{ envoi === 'retirer' ? 'Retrait…' : 'Retirer' }}
        </button>
      </div>
    </div>

    <p class="text-xs text-gris">Vos repères du mois suivant montreront si vos livraisons vont dans ce sens.</p>
  </section>
</template>
