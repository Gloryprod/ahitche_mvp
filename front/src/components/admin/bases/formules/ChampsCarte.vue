<script setup lang="ts">
// Champs des textes de la carte du site d'un pack créé dans l'admin (création du pack, « Textes de la carte ») :
// emoji, cible (si `avecCible`), accroche, repas et heures gagnées par mois (de… à…). Règles : carteDuPack.ts.
// Deux colonnes seulement si la place le permet (requête de conteneur : la colonne de « Formules et prix » est étroite).
import { MAX_HEURES, MAX_REPAS, type SaisieCarte } from './carteDuPack'

const saisie = defineModel<SaisieCarte>('saisie', { required: true })
defineProps<{
  prefixe: string // Début des identifiants des champs (deux formulaires peuvent être ouverts ensemble)
  avecCible?: boolean
}>()

const FOURCHETTES = [
  { cle: 'repas', libelle: 'Repas possibles par mois', de: 'repasDe', a: 'repasA', max: MAX_REPAS, exemple: ['20', '30'] },
  { cle: 'heures', libelle: 'Heures gagnées par mois', de: 'heuresDe', a: 'heuresA', max: MAX_HEURES, exemple: ['2', '4'] },
] as const

const etiquette = 'block text-[10px] font-bold uppercase text-gris'
const champ = 'mt-1 w-full px-3 py-2 bg-creme border border-creme2 rounded-lg text-sm text-noir font-normal normal-case focus:border-foret'
const nombre = 'min-w-0 flex-1 px-3 py-2 bg-creme border border-creme2 rounded-lg text-sm text-noir font-mono focus:border-foret'
</script>

<template>
  <div class="@container">
    <div class="grid grid-cols-1 @md:grid-cols-2 gap-3">
      <label :class="etiquette">Emoji
        <input :id="`${prefixe}-emoji`" v-model="saisie.emoji" type="text" maxlength="16" placeholder="🎓" autocomplete="off" :class="[champ, 'text-center text-lg']" />
      </label>
      <label v-if="avecCible" :class="etiquette">Cible
        <input :id="`${prefixe}-cible`" v-model="saisie.cible" type="text" maxlength="60" placeholder="1 étudiant · par mois" autocomplete="off" :class="champ" />
      </label>
      <label :class="[etiquette, '@md:col-span-2']">Accroche
        <input :id="`${prefixe}-accroche`" v-model="saisie.accroche" type="text" maxlength="120" placeholder="Les bases du mois, sans courir au marché." autocomplete="off" :class="champ" />
      </label>
      <fieldset v-for="f in FOURCHETTES" :key="f.cle" class="min-w-0">
        <legend :class="etiquette">{{ f.libelle }}</legend>
        <div class="mt-1 flex items-center gap-2 text-xs text-noir">
          <label :for="`${prefixe}-${f.cle}-de`">de</label>
          <input :id="`${prefixe}-${f.cle}-de`" v-model.number="saisie[f.de]" type="number" min="1" :max="f.max" step="1" inputmode="numeric" :placeholder="f.exemple[0]" :class="nombre" />
          <label :for="`${prefixe}-${f.cle}-a`">à</label>
          <input :id="`${prefixe}-${f.cle}-a`" v-model.number="saisie[f.a]" type="number" min="1" :max="f.max" step="1" inputmode="numeric" :placeholder="f.exemple[1]" :class="nombre" />
        </div>
      </fieldset>
    </div>
  </div>
</template>
