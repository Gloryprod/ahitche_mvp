<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { TooltipArrow, TooltipContent, TooltipPortal, TooltipProvider, TooltipRoot, TooltipTrigger } from 'reka-ui'
import { Plus } from 'lucide-vue-next'
import { VARIABLES_TEXTE, remplacerVariables, type NomVariable, type ValeursVariables } from '@/services/valeursSite'
import { CLASSES_FORMULAIRE, idChamp, insererAuCurseur } from './champsSite'

// Texte long qui accepte des variables (réponse d'une question, résumé d'une actualité) : une pastille par variable,
// au libellé simple (« Mode de paiement »), l'insère à l'endroit du curseur ; sa bulle (survol, clavier) dit ce qu'elle
// affiche sur le site. Sous le champ, le texte tel que le site l'affichera, variables remplacées.
const texte = defineModel<string>({ required: true })
const props = defineProps<{
  champ: string // « faq.<id>.reponse »
  libelle: string
  max: number
  erreur: string
  valeurs: ValeursVariables
  aide: string
}>()

const zone = ref<HTMLTextAreaElement | null>(null)
const id = idChamp(props.champ)
const annonce = ref('')
const valeurAffichee = (nom: NomVariable) => props.valeurs[nom].trim() || 'rien pour le moment'
const avecVariable = computed(() => /\{[a-z_]+\}/.test(texte.value))
const surLeSite = computed(() => remplacerVariables(texte.value, props.valeurs))

async function inserer(v: (typeof VARIABLES_TEXTE)[number]) {
  const debut = zone.value?.selectionStart ?? texte.value.length
  const fin = zone.value?.selectionEnd ?? texte.value.length
  const resultat = insererAuCurseur(texte.value, debut, fin, `{${v.nom}}`)
  if (resultat.texte.length > props.max) {
    annonce.value = `Plus de place : ${props.max} caractères au plus.`
    return
  }
  texte.value = resultat.texte
  annonce.value = `« ${v.libelle} » ajouté. Sur le site : ${valeurAffichee(v.nom)}.`
  await nextTick()
  zone.value?.focus()
  zone.value?.setSelectionRange(resultat.curseur, resultat.curseur)
}

// Sur une seule ligne : Entrée ne crée pas de retour à la ligne (le serveur les refuse)
const sansRetourLigne = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault() }
</script>

<template>
  <div>
    <label :for="id" :class="CLASSES_FORMULAIRE.etiquette">{{ libelle }} *</label>
    <textarea
      :id="id"
      ref="zone"
      v-model="texte"
      rows="4"
      required
      :maxlength="max"
      :class="[CLASSES_FORMULAIRE.champ, 'resize-y']"
      :aria-invalid="erreur ? 'true' : undefined"
      :aria-describedby="`${id}-aide${erreur ? ` ${id}-erreur` : ''}`"
      @keydown="sansRetourLigne"
    ></textarea>
    <p :id="`${id}-aide`" class="mt-1 text-sm flex justify-between gap-2"><span>{{ aide }}</span><span class="shrink-0 tabular-nums">{{ texte.length }}/{{ max }}</span></p>
    <p v-if="erreur" :id="`${id}-erreur`" :class="CLASSES_FORMULAIRE.erreur">{{ erreur }}</p>

    <!-- Variables : pastilles à toucher, la valeur vient des Infos pratiques et reste à jour (masquées en lecture seule) -->
    <div class="mt-2 in-[fieldset:disabled]:hidden" role="group" :aria-labelledby="`${id}-variables`">
      <p :id="`${id}-variables`" class="text-sm"><strong class="text-noir">Ajouter une info du site</strong> à l'endroit du curseur : le site affiche sa valeur des Infos pratiques.</p>
      <p class="sr-only" role="status">{{ annonce }}</p>
      <TooltipProvider :delay-duration="300">
        <ul class="mt-1.5 flex flex-wrap gap-2">
          <li v-for="v in VARIABLES_TEXTE" :key="v.nom">
            <TooltipRoot>
              <TooltipTrigger as-child>
                <button
                  type="button"
                  class="cursor-pointer inline-flex items-center gap-1 min-h-11 px-3 rounded-full border border-savane/30 bg-creme text-foret text-sm font-bold hover:bg-creme2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foret disabled:opacity-50 disabled:cursor-not-allowed"
                  @click="inserer(v)"
                >
                  <Plus class="w-4 h-4 shrink-0" aria-hidden="true" />{{ v.libelle }}
                </button>
              </TooltipTrigger>
              <TooltipPortal>
                <TooltipContent side="top" :side-offset="6" :collision-padding="12" class="z-50 max-w-64 rounded-xl bg-noir px-3 py-2 text-sm text-white shadow-lg font-body">
                  {{ v.description }}. Sur le site : « {{ valeurAffichee(v.nom) }} ».
                  <TooltipArrow class="fill-noir" :width="12" :height="6" />
                </TooltipContent>
              </TooltipPortal>
            </TooltipRoot>
          </li>
        </ul>
      </TooltipProvider>
    </div>
    <p v-if="avecVariable" class="mt-2 p-2.5 rounded-xl bg-creme text-sm text-noir break-words"><strong>Sur le site :</strong> {{ surLeSite }}</p>
  </div>
</template>
