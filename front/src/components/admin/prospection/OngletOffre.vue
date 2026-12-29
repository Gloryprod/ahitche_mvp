<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import { TriangleAlert } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { jourCotonou } from '@/services/valeursSite'
import {
  AIDE_MERCI, ALERTE_OFFRE_DIRECTE, API_PROSPECTION, LIGNE_STOP_PROSPECTION, LIMITES_PROSPECTION, MODES_OFFRE, OFFRE_EXEMPLE, PARTICIPANT_EXEMPLE,
  RAPPEL_REMISE, VARIABLES_MERCI, VARIABLES_OFFRE, VARIABLES_PROSPECTION, controlerOffre, formaterAvantage, formaterJour, remplirMessage,
  repereARemplacer, variableInconnue, type OffreProspection,
} from '@/config/prospection'

// Offre envoyée aux participants : réglée par l'admin seulement (lecture seule pour le coordinateur), avec l'aperçu
// en direct des messages tels que le serveur les construira, sur un participant d'exemple.

const props = defineProps<{ offre: OffreProspection | null; chargement: boolean; erreurChargement: boolean; estAdmin: boolean }>()
const toast = useToast()
const queryClient = useQueryClient()

const form = reactive<OffreProspection>({ ...OFFRE_EXEMPLE, avantage: { ...OFFRE_EXEMPLE.avantage } })
let rempli = false
watch(() => props.offre, (offre) => { // Rempli une fois avec l'offre enregistrée, puis laissé à la saisie
  if (!offre || rempli) return
  rempli = true
  // Date du serveur : le jour à 0 h UTC, lu comme lui
  Object.assign(form, { ...offre, avantage: { ...offre.avantage }, dateFin: (offre.dateFin ?? '').slice(0, 10), messageMerci: offre.messageMerci ?? '' })
}, { immediate: true })

const aujourdhui = jourCotonou()
const jeton = (nom: string) => `{${nom}}`
const borne = computed(() => (form.avantage.type === 'pourcentage' ? LIMITES_PROSPECTION.pourcentage : LIMITES_PROSPECTION.montant))
const valeurs = computed(() => ({
  ...PARTICIPANT_EXEMPLE,
  avantage: formaterAvantage(form.avantage),
  date_fin: form.dateFin ? formaterJour(form.dateFin) : 'jj/mm/aaaa',
  conditions: form.conditions,
}))
// Les deux messages, dans les deux modes (le merci part aussi en mode direct aux sources sans accord pour les offres),
// avec leur aperçu et les problèmes que le serveur refusera, signalés pendant la saisie
const champsMessages = computed(() => [
  { cle: 'messageMerci' as const, libelle: 'Message 1 : le merci', apercu: '1. Merci', permises: VARIABLES_MERCI, aide: AIDE_MERCI },
  {
    cle: 'messageOffre' as const, libelle: 'Message 2 : l’offre', permises: VARIABLES_OFFRE, aide: 'Sans {besoins} : l’offre est la même pour tous.',
    apercu: form.mode === 'direct' ? '2. Offre, après un OUI ou d’emblée pour qui a accepté les offres' : '2. Offre, après un OUI',
  },
].map(c => ({
  ...c,
  inconnue: variableInconnue(form[c.cle], c.permises),
  repere: repereARemplacer(form[c.cle]),
  texte: remplirMessage(form[c.cle], valeurs.value),
})))

const envoi = ref(false)
const erreur = ref('')
async function enregistrer() {
  if (envoi.value) return
  erreur.value = controlerOffre(form, aujourdhui)
  if (erreur.value) return
  envoi.value = true
  try {
    await api.put(`${API_PROSPECTION}/offre`, {
      ...form,
      titre: form.titre.trim(),
      conditions: form.conditions.trim(),
      messageOffre: form.messageOffre.trim(),
      messageMerci: form.messageMerci.trim(),
    })
    toast.success('Offre enregistrée : les prochains messages l’utilisent.')
    void queryClient.invalidateQueries({ queryKey: ['prospection'] })
  } catch (err) {
    erreur.value = messageErreur(err, 'L’offre n’a pas pu être enregistrée. Réessayez dans un instant.')
  } finally {
    envoi.value = false
  }
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal disabled:opacity-80 aria-invalid:border-red-400'
const etiquette = 'block text-xs font-bold text-noir'
const pastille = 'inline-flex items-center min-h-11 px-4 rounded-full border text-xs font-bold bg-white text-gris border-creme2 peer-checked:bg-foret peer-checked:text-white peer-checked:border-foret peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-or peer-disabled:opacity-80'
</script>

<template>
  <div class="space-y-4">
    <p class="p-3 rounded-xl bg-creme text-noir text-xs font-semibold">{{ RAPPEL_REMISE }}</p>
    <p v-if="chargement" role="status" class="bg-white rounded-2xl p-4 text-center">Chargement de l'offre…</p>
    <p v-else-if="erreurChargement" role="alert" class="bg-red-50 text-red-700 rounded-2xl p-4 text-center">L'offre n'a pas pu être chargée : rechargez la page avant de la modifier.</p>

    <div v-else class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
      <form class="bg-white rounded-2xl p-4 space-y-4 min-w-0" novalidate aria-labelledby="titre-offre" @submit.prevent="enregistrer">
        <div class="space-y-1">
          <h2 id="titre-offre" class="font-bold text-noir text-base">Offre aux participants</h2>
          <p v-if="!offre" class="text-xs p-2.5 rounded-xl bg-or/15 text-noir">Aucune offre enregistrée : voici les modèles de l'avis de conformité. Remplacez [CE QUI A CHANGÉ] par un changement qui vient vraiment des enquêtes.</p>
          <p v-if="!estAdmin" class="text-xs">Lecture seule : seul l'administrateur règle l'offre.</p>
        </div>

        <fieldset :disabled="!estAdmin" class="space-y-4 min-w-0">
          <legend class="sr-only">Réglages de l'offre</legend>
          <label :class="etiquette">Titre *
            <input v-model="form.titre" type="text" required :maxlength="LIMITES_PROSPECTION.titre" autocomplete="off" :class="champ" />
          </label>

          <fieldset>
            <legend :class="etiquette">Remise (une fois par numéro) *</legend>
            <div class="mt-1 flex flex-wrap gap-2">
              <label v-for="t in ([{ id: 'pourcentage', libelle: 'En pourcentage' }, { id: 'montant', libelle: 'En montant' }] as const)" :key="t.id" class="cursor-pointer">
                <input v-model="form.avantage.type" :value="t.id" type="radio" name="prospection-avantage" class="peer sr-only" />
                <span :class="pastille">{{ t.libelle }}</span>
              </label>
            </div>
            <label class="mt-2 block text-xs font-bold text-noir">Valeur ({{ form.avantage.type === 'pourcentage' ? '%' : 'FCFA' }})
              <input
                v-model.number="form.avantage.valeur" type="number" inputmode="numeric" step="1" required :min="borne.min" :max="borne.max"
                :class="[champ, 'block max-w-48']" aria-describedby="prospection-aide-valeur"
              />
            </label>
            <p id="prospection-aide-valeur" class="mt-1 text-xs">
              De {{ borne.min }} à {{ borne.max.toLocaleString('fr-FR') }} {{ form.avantage.type === 'pourcentage' ? '%' : 'F' }}. Dans le message : « {{ formaterAvantage(form.avantage) }} ».
            </p>
          </fieldset>

          <label :class="etiquette">Dernier jour de l'offre *
            <input v-model="form.dateFin" type="date" required :min="aujourdhui" :class="[champ, 'block max-w-56']" />
          </label>

          <label :class="etiquette">Conditions
            <textarea v-model="form.conditions" rows="2" :maxlength="LIMITES_PROSPECTION.conditions" :class="[champ, 'resize-y']" placeholder="Ex. Valable sur une première commande, une fois par numéro."></textarea>
            <span class="mt-1 block text-xs font-normal text-gris text-right tabular-nums">{{ form.conditions.length }} / {{ LIMITES_PROSPECTION.conditions }}</span>
          </label>

          <fieldset>
            <legend :class="etiquette">Envoi *</legend>
            <div class="mt-1 space-y-2">
              <label v-for="m in MODES_OFFRE" :key="m.id" class="flex items-start gap-3 min-h-11 p-3 rounded-xl border cursor-pointer" :class="form.mode === m.id ? 'border-foret bg-foret/5' : 'border-creme2'">
                <input v-model="form.mode" :value="m.id" type="radio" name="prospection-mode" class="mt-0.5 w-5 h-5 accent-foret shrink-0" />
                <span><strong class="text-noir">{{ m.libelle }}</strong><span class="block text-xs">{{ m.aide }}</span></span>
              </label>
            </div>
            <p v-if="form.mode === 'direct'" role="status" class="mt-2 flex items-start gap-2 p-3 rounded-xl bg-creme border border-or text-noir text-xs font-semibold">
              <TriangleAlert class="w-4 h-4 shrink-0 mt-px text-or-deep" aria-hidden="true" />
              <span>{{ ALERTE_OFFRE_DIRECTE }}</span>
            </p>
          </fieldset>

          <div v-for="c in champsMessages" :key="c.cle">
            <label :for="`prospection-${c.cle}`" :class="etiquette">{{ c.libelle }} *</label>
            <textarea
              :id="`prospection-${c.cle}`" v-model="form[c.cle]" rows="6" required :maxlength="LIMITES_PROSPECTION.message" :class="[champ, 'resize-y']"
              :aria-invalid="c.inconnue || c.repere ? 'true' : undefined"
              :aria-describedby="`prospection-${c.cle}-compteur${c.inconnue || c.repere ? ` prospection-${c.cle}-erreur` : ''}`"
            ></textarea>
            <p :id="`prospection-${c.cle}-compteur`" class="mt-1 text-xs flex flex-wrap justify-between gap-x-3">
              <span>{{ c.aide }}</span><span class="tabular-nums">{{ form[c.cle].length }} / {{ LIMITES_PROSPECTION.message }} caractères</span>
            </p>
            <div v-if="c.inconnue || c.repere" :id="`prospection-${c.cle}-erreur`" role="alert" class="mt-1 space-y-0.5 text-xs font-semibold text-red-700">
              <p v-if="c.inconnue">Variable non permise dans ce message : {{ c.inconnue }}. Le serveur la refusera.</p>
              <p v-if="c.repere">Repère à remplacer avant d'enregistrer : {{ c.repere }}. Le serveur le refusera.</p>
            </div>
          </div>
        </fieldset>

        <details class="rounded-xl bg-creme p-3 text-xs">
          <summary class="cursor-pointer min-h-11 flex items-center font-bold text-noir">Variables permises</summary>
          <ul class="mt-1 space-y-1">
            <li v-for="v in VARIABLES_PROSPECTION" :key="v.nom"><span class="font-mono font-bold text-noir">{{ jeton(v.nom) }}</span> : {{ v.description }}.</li>
          </ul>
          <p class="mt-2">Le merci accepte seulement {prenom} et {besoins} ; l’offre, {prenom}, {avantage}, {date_fin} et {conditions}. La ligne « {{ LIGNE_STOP_PROSPECTION }} » est toujours ajoutée à la fin du message.</p>
        </details>

        <template v-if="estAdmin">
          <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
          <button type="submit" :disabled="envoi" :aria-busy="envoi" class="cursor-pointer w-full sm:w-auto inline-flex items-center justify-center min-h-11 px-6 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane disabled:opacity-60">
            {{ envoi ? 'Enregistrement…' : 'Enregistrer l’offre' }}
          </button>
        </template>
      </form>

      <!-- Aperçu -->
      <section class="bg-white rounded-2xl p-4 space-y-3 lg:sticky lg:top-4" aria-labelledby="titre-apercu-offre">
        <h2 id="titre-apercu-offre" class="font-bold text-noir">Aperçu</h2>
        <p class="text-xs">Participant d'exemple : <strong class="text-noir">{{ PARTICIPANT_EXEMPLE.prenom }}</strong> · {{ PARTICIPANT_EXEMPLE.besoins }}</p>
        <figure v-for="c in champsMessages" :key="c.cle" class="rounded-xl border border-creme2 bg-creme overflow-hidden">
          <figcaption class="px-3 py-2 bg-creme2 text-xs font-bold text-noir flex flex-wrap justify-between gap-2">
            <span>{{ c.apercu }}</span>
            <span class="font-normal tabular-nums">{{ c.texte.length }} caractères envoyés</span>
          </figcaption>
          <div class="p-3">
            <p class="ml-auto w-fit max-w-full rounded-xl rounded-tr-none bg-white p-3 text-sm text-noir whitespace-pre-wrap break-words shadow-sm">{{ c.texte }}</p>
          </div>
        </figure>
      </section>
    </div>
  </div>
</template>
