<script setup lang="ts">
// Chargement dans l'écran « Site public » : des blocs gris à la place du contenu attendu (cartes de la vue d'ensemble ou
// lignes d'une liste), annoncés aux lecteurs d'écran ; la pulsation s'arrête si le téléphone demande de réduire les
// animations
withDefaults(defineProps<{ libelle: string; nombre?: number; cartes?: boolean }>(), { nombre: 3, cartes: false })
</script>

<template>
  <div role="status" :class="cartes ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-2'">
    <span class="sr-only">{{ libelle }}</span>
    <div
      v-for="n in nombre"
      :key="n"
      aria-hidden="true"
      :class="['animate-pulse motion-reduce:animate-none', cartes ? 'bg-white rounded-2xl p-4 space-y-3' : 'flex items-center gap-3 h-14 px-3 rounded-xl border border-creme2']"
    >
      <template v-if="cartes">
        <div class="h-5 w-2/3 rounded-lg bg-creme2"></div>
        <div class="h-3.5 w-full rounded-lg bg-creme2"></div>
        <div class="h-3.5 w-1/2 rounded-lg bg-creme2"></div>
      </template>
      <template v-else>
        <div class="w-6 h-6 rounded-lg bg-creme2 shrink-0"></div>
        <div class="h-4 flex-1 max-w-56 rounded-lg bg-creme2"></div>
      </template>
    </div>
  </div>
</template>
