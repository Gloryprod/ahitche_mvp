<script setup lang="ts">
import { detailsMois, largeurBarre, nomMois, type MoisHistorique } from '@/services/reperesNutrition'

// Historique des repères sur 6 mois (GET /api/auth/nutrition/historique) : un mois par ligne, barre = familles
// présentes sur 12. Espace client (OngletAlimentation) et fiche d'un client dans l'admin (NutritionView).
defineProps<{ mois: MoisHistorique[] }>()
</script>

<template>
  <div class="space-y-3">
    <ol class="space-y-3">
      <li v-for="m in mois" :key="m.mois" class="space-y-1">
        <p class="flex items-baseline justify-between gap-2 text-sm">
          <span class="font-semibold">{{ nomMois(m.mois) }}</span>
          <span v-if="m.livraisons && m.famillesPresentes !== null" class="text-xs font-bold text-foret">{{ m.famillesPresentes }}/12</span>
        </p>
        <span class="block h-2 rounded-full bg-creme2 overflow-hidden" aria-hidden="true">
          <span class="block h-full rounded-full bg-savane" :style="{ width: `${largeurBarre(m.famillesPresentes ?? 0, 12)}%` }"></span>
        </span>
        <p class="text-xs text-gris">{{ detailsMois(m) }}</p>
      </li>
    </ol>
    <p class="text-xs text-gris">Barres : familles d'aliments présentes dans les livraisons du mois, sur 12.</p>
  </div>
</template>
