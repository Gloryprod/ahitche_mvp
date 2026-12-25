<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'

// Navigation entre les écrans de la nutrition (pages à part, chargées à la demande ; pas des onglets)
defineProps<{ nombreClients?: number }>()
const route = useRoute()

const ECRANS = [
  { chemin: '/dashboard/admin/nutrition', nom: 'Clients suivis' },
  { chemin: '/dashboard/admin/valeurs-nutritionnelles', nom: 'Valeurs nutritionnelles' },
  { chemin: '/dashboard/admin/groupes-packs', nom: 'Groupes des packs' },
  { chemin: '/dashboard/admin/reperes-alimentaires', nom: 'Repères et règles' },
  { chemin: '/dashboard/admin/idees-repas', nom: 'Idées de repas' },
]
const actif = (chemin: string) => route.path.replace(/\/$/, '') === chemin
</script>

<template>
  <nav aria-label="Nutrition" class="flex flex-wrap gap-2">
    <RouterLink v-for="e in ECRANS" :key="e.chemin" :to="e.chemin"
      :class="['inline-flex items-center min-h-11 px-4 rounded-full text-xs font-bold whitespace-nowrap border', actif(e.chemin) ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2 hover:text-foret']">
      {{ e.nom }}<template v-if="e.nom === 'Clients suivis' && nombreClients !== undefined"> ({{ nombreClients }})</template>
    </RouterLink>
  </nav>
</template>
