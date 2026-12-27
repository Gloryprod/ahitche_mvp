<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { ChevronRight, TriangleAlert } from 'lucide-vue-next'
import PastilleEtat from './PastilleEtat.vue'
import type { ResumePartie } from './etatSite'

// Vue d'ensemble « Votre site » de l'écran « Site public » : une carte par partie (état, dernière publication, alertes).
// Toute la carte ouvre la partie (lien « Modifier » étendu à la carte) ; la partie se lit dans l'adresse (?onglet=…).
defineProps<{ parties: ResumePartie[]; ecriture: boolean }>()
</script>

<template>
  <ul class="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <li
      v-for="p in parties"
      :key="p.cle"
      class="relative bg-white rounded-2xl p-4 flex flex-col gap-2 min-w-0 transition-shadow hover:shadow-md motion-reduce:transition-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foret"
    >
      <div class="flex items-start gap-2">
        <h3 class="flex-1 min-w-0 pt-2 font-bold text-noir text-base">{{ p.titre }}</h3>
        <!-- Lien étendu à toute la carte (::after) : la carte entière se touche -->
        <RouterLink v-slot="{ href, navigate }" :to="{ query: { onglet: p.cle } }" custom>
          <a
            :href="href"
            class="shrink-0 inline-flex items-center gap-1 min-h-11 px-3 rounded-xl bg-creme text-foret text-sm font-bold hover:bg-creme2 focus-visible:outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']"
            :aria-label="`${ecriture ? 'Modifier' : 'Voir'} : ${p.titre}`"
            @click="navigate"
          >
            {{ ecriture ? 'Modifier' : 'Voir' }} <ChevronRight class="w-4 h-4" aria-hidden="true" />
          </a>
        </RouterLink>
      </div>
      <p class="text-sm">{{ p.description }}</p>
      <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <PastilleEtat :etat="p.etat" texte />
        <span>{{ p.publication }}</span>
      </p>
      <ul v-if="p.alertes.length" class="rounded-xl border border-amber-200 bg-amber-50 p-2.5 space-y-1.5 text-sm text-amber-900">
        <li v-for="a in p.alertes" :key="a" class="flex items-start gap-2">
          <TriangleAlert class="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
          <span class="min-w-0 break-words"><span class="sr-only">Alerte : </span>{{ a }}</span>
        </li>
      </ul>
    </li>
  </ul>
</template>
