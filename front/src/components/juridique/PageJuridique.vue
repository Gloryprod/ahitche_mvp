<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import LienAccueil from '@/components/ui/LienAccueil.vue'
import { DATE_EN_VIGUEUR, VERSION_CONDITIONS } from '@/config/conditions'

// Mise en page commune des conditions générales, de la politique de confidentialité et des mentions légales :
// titre, version, sommaire (titres h2 qui ont un id), texte, puis liens vers les deux autres pages
defineProps<{ titre: string; version?: boolean }>()

const PAGES = [
  { vers: '/conditions-generales', texte: 'Conditions générales de vente et d\'utilisation' },
  { vers: '/confidentialite', texte: 'Politique de confidentialité' },
  { vers: '/mentions-legales', texte: 'Mentions légales' },
]
const route = useRoute()
const autresPages = computed(() => PAGES.filter(p => p.vers !== route.path))

const contenu = useTemplateRef<HTMLElement>('contenu')
const sommaire = ref<{ id: string; titre: string }[]>([])
onMounted(() => {
  const titres = Array.from(contenu.value?.querySelectorAll<HTMLElement>('h2[id]') ?? [])
  sommaire.value = titres.map(h => ({ id: h.id, titre: h.textContent?.trim() ?? '' }))
  // Le routeur garde la position de la page précédente (lien en bas d'une autre page) : un long texte se lit du début,
  // ou depuis la partie visée par l'adresse (#livraison), arrivée avant que le texte n'existe
  const cible = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null
  if (cible) cible.scrollIntoView()
  else window.scrollTo(0, 0)
})
</script>

<template>
  <div class="min-h-screen bg-creme px-4 py-8 md:py-16">
    <article class="max-w-3xl mx-auto bg-white rounded-3xl border border-creme2 p-5 sm:p-8 md:p-10 font-body">
      <LienAccueil />
      <h1 class="mt-6 font-display text-3xl md:text-4xl font-bold text-foret break-words">{{ titre }}</h1>
      <p v-if="version" class="mt-2 text-sm text-gris">Version {{ VERSION_CONDITIONS }} — en vigueur depuis le {{ DATE_EN_VIGUEUR }}</p>

      <!-- Sommaire des pages longues seulement (conditions générales, politique) -->
      <details v-if="sommaire.length > 8" class="mt-6 rounded-2xl bg-creme px-4 py-2 text-sm">
        <summary class="cursor-pointer py-2 font-bold text-noir">Sommaire</summary>
        <ol class="pb-2 sm:columns-2 gap-x-6">
          <li v-for="s in sommaire" :key="s.id">
            <a :href="`#${s.id}`" class="inline-block py-1.5 text-foret hover:text-savane hover:underline underline-offset-4">{{ s.titre }}</a>
          </li>
        </ol>
      </details>

      <!-- Styles du texte des pages (titres, paragraphes, listes, liens) -->
      <div
        ref="contenu"
        class="mt-2 text-gris leading-relaxed break-words [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:scroll-mt-4 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-noir [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:font-bold [&_h3]:text-noir [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ul_ul]:mt-1 [&_strong]:text-noir [&_a]:font-semibold [&_a]:text-foret [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-savane"
      >
        <slot />
      </div>

      <nav aria-labelledby="titre-autres-pages" class="mt-10 pt-6 border-t border-creme2 text-sm">
        <h2 id="titre-autres-pages" class="font-bold text-noir">À lire aussi</h2>
        <ul class="mt-1">
          <li v-for="p in autresPages" :key="p.vers">
            <RouterLink :to="p.vers" class="inline-flex items-center min-h-11 font-semibold text-foret underline underline-offset-4 hover:text-savane">{{ p.texte }}</RouterLink>
          </li>
        </ul>
      </nav>
    </article>
  </div>
</template>
