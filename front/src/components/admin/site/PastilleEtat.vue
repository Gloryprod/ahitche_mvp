<script setup lang="ts">
import { Check, CircleDashed, PenLine } from 'lucide-vue-next'
import { LIBELLES_ETAT, type EtatPartie } from './etatSite'

// État d'une partie du site : une forme par état (coche, crayon, cercle pointillé) et toujours son texte, affiché
// (`texte`) ou lu seulement par les lecteurs d'écran : jamais la couleur seule
defineProps<{ etat: EtatPartie; texte?: boolean }>()

const STYLES = {
  enLigne: { icone: Check, classe: 'bg-foret text-white' },
  brouillon: { icone: PenLine, classe: 'bg-amber-100 text-amber-900 ring-1 ring-amber-300' },
  defaut: { icone: CircleDashed, classe: 'bg-creme2 text-gris' },
} as const
</script>

<template>
  <span class="inline-flex items-center gap-1.5 shrink-0" :title="texte ? undefined : LIBELLES_ETAT[etat]">
    <span :class="['inline-flex items-center justify-center w-5 h-5 rounded-full shrink-0', STYLES[etat].classe]" aria-hidden="true">
      <component :is="STYLES[etat].icone" class="w-3 h-3" :stroke-width="3" />
    </span>
    <span :class="texte ? 'text-sm font-bold text-noir' : 'sr-only'">{{ LIBELLES_ETAT[etat] }}</span>
  </span>
</template>
