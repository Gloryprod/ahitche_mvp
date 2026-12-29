<script setup lang="ts">
import type { Component } from 'vue'
import { motion } from 'motion-v'
import { TRANSITION_DOUCE, apparition } from './champsSite'

// Liste vide de l'écran « Site public » (questions, actualités, témoignages, historique) : une icône, ce qui manque et
// ce que voit le visiteur. Apparition douce, sauf si le téléphone demande de réduire les animations.
defineProps<{ icone: Component; titre: string }>()
</script>

<template>
  <motion.div
    :initial="apparition()" :animate="{ opacity: 1, y: 0 }" :transition="TRANSITION_DOUCE"
    class="flex flex-col items-center gap-2 p-5 rounded-2xl border-2 border-dashed border-creme2 text-center"
  >
    <span class="flex items-center justify-center w-12 h-12 rounded-full bg-creme text-foret" aria-hidden="true">
      <component :is="icone" class="w-6 h-6" />
    </span>
    <p class="font-bold text-noir">{{ titre }}</p>
    <p class="text-sm max-w-sm"><slot /></p>
  </motion.div>
</template>
