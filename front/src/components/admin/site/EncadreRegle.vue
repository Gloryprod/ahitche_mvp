<script setup lang="ts">
import type { Component } from 'vue'

// Règle importante de l'écran « Site public » (accord, droits, promesses, publication) : encadré crème, icône et texte
// foncé, au lieu d'une ligne de petit texte gris
defineProps<{ icone: Component }>()
</script>

<template>
  <p class="flex items-start gap-2.5 p-3 rounded-xl bg-creme text-sm text-noir">
    <component :is="icone" class="w-5 h-5 shrink-0 text-foret" aria-hidden="true" />
    <span class="min-w-0"><slot /></span>
  </p>
</template>
