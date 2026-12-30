<script setup lang="ts">
import { computed, inject } from 'vue'
import { CLE_APERCU, type CleContenu } from './champsSite'

// Aperçu d'une partie de l'écran « Site public », rendu dans le cadre (CadreApercu) quand la partie est ouverte, et
// nulle part sinon. Sans cadre fourni (onglet testé seul), il reste à sa place.
const props = defineProps<{ cle: CleContenu }>()
const fournisseur = inject(CLE_APERCU, null)
const cible = computed(() => fournisseur?.(props.cle) ?? null)
</script>

<template>
  <Teleport v-if="!fournisseur || cible" :to="cible ?? 'body'" :disabled="!cible">
    <slot />
  </Teleport>
</template>
