<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import BaseButton from '../ui/BaseButton.vue'
import CarteTemoignage from './CarteTemoignage.vue'
import api from '@/stores/api'
import { lienWhatsApp, MESSAGES_WHATSAPP } from '@/config/contact'
import { TEMOIGNAGES, type Temoignage } from '@/config/temoignages'
import { vApparition } from '@/directives/apparition'

// Avis publiés par l'admin depuis les espaces clients, placés avant les témoignages (ceux publiés dans « Site public »,
// sinon ceux du code). Chargés à l'approche de la section seulement : rien de plus à télécharger pour qui ne descend
// pas jusque-là.
const avisPublies = ref<Temoignage[]>([])
const avis = computed(() => [...avisPublies.value, ...TEMOIGNAGES.value])
// Ordinateur : rangées complètes de trois (six avis au plus, les plus récents d'abord) ; téléphone : tous, à faire glisser
const visiblesOrdinateur = computed(() => Math.min(6, Math.floor(avis.value.length / 3) * 3) || avis.value.length)

const section = ref<HTMLElement | null>(null)
let observateur: IntersectionObserver | undefined
async function chargerAvis() {
  observateur?.disconnect()
  try {
    avisPublies.value = (await api.get('/api/public/avis')).data
  } catch {
    // Les témoignages restent affichés
  }
}
onMounted(() => {
  if (!section.value || !('IntersectionObserver' in window)) return void chargerAvis()
  observateur = new IntersectionObserver(([entree]) => { if (entree?.isIntersecting) chargerAvis() }, { rootMargin: '600px 0px' })
  observateur.observe(section.value)
})
onBeforeUnmount(() => observateur?.disconnect())
</script>

<template>
  <div>
    <section id="temoignages" ref="section" class="scroll-mt-0 py-20 bg-creme">
      <div class="max-w-6xl mx-auto px-4">
        <div class="text-center mb-10">
          <span class="text-xs font-bold tracking-wider text-foret uppercase bg-savane/10 px-3 py-1 rounded-full">
            Ils nous font confiance
          </span>
          <h2 class="mt-4 text-4xl md:text-5xl font-display font-bold text-foret leading-tight">
            Ce que disent <em class="font-italic text-savane">nos clients</em>
          </h2>
        </div>

        <!-- Mobile : cartes à faire glisser ; ordinateur : trois colonnes. Aucun avis ni témoignage : liste retirée -->
        <ul v-if="avis.length" tabindex="0" aria-label="Avis de clients" class="flex md:grid md:grid-cols-3 gap-4 md:gap-6 -mx-4 px-4 md:mx-0 md:px-0 mb-6 overflow-x-auto md:overflow-visible snap-x snap-mandatory scroll-px-4 pb-2 [scrollbar-width:none]">
          <li
            v-for="(t, i) in avis"
            :key="`${t.prenom}-${i}`"
            v-apparition="(i % 3) * 100"
            :class="['snap-start shrink-0 w-[85%] sm:w-[60%] md:w-auto', i >= visiblesOrdinateur ? 'md:hidden' : '']"
          >
            <CarteTemoignage :temoignage="t" :rang="i" />
          </li>
        </ul>

        <p class="text-center text-sm text-gris mb-10">
          Déjà client&nbsp;? <RouterLink to="/dashboard/user#mon-avis" class="font-semibold text-foret underline underline-offset-2">Donnez votre avis</RouterLink> depuis votre espace.
        </p>

        <!-- Offre client fondateur, en complément des avis -->
        <div class="max-w-3xl mx-auto bg-white rounded-3xl p-6 md:p-8 border border-creme2 flex flex-col md:flex-row items-center gap-4 md:gap-6 text-center md:text-left">
          <p class="flex-1 text-foret">
            Rejoignez nos <strong>premiers clients fondateurs</strong> à Cotonou et Abomey-Calavi&nbsp;:
            <span class="text-gris">prix de lancement bloqué pendant 3 mois.</span>
          </p>
          <BaseButton :href="lienWhatsApp(MESSAGES_WHATSAPP.fondateur)" variant="primary" external class="shrink-0">
            Devenir client fondateur
          </BaseButton>
        </div>
      </div>
    </section>

    <section class="pb-20 bg-creme">
      <div class="max-w-4xl mx-auto px-4">
        <div class="bg-foret text-white rounded-3xl p-8 md:p-10 flex flex-col md:flex-row items-center md:items-start gap-6 shadow-lg">
          <div class="bg-white/10 w-16 h-16 flex items-center justify-center rounded-2xl shrink-0 text-or" aria-hidden="true">
            <svg class="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>
          </div>
          <div class="text-center md:text-left">
            <h3 class="text-xl font-bold font-body text-or mb-2">Garantie Ahitché</h3>
            <p class="text-white/90 text-sm md:text-base leading-relaxed">
              Si un produit de votre formule manque ou arrive abîmé, il est remplacé à l'identique à la prochaine livraison. <strong class="text-white font-bold">Signalez-le-nous sur WhatsApp dans les 24 heures.</strong>
            </p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
