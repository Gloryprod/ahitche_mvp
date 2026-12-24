<script setup lang="ts">
import { ref, computed, nextTick, onMounted, watch, defineAsyncComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { lienWhatsApp } from '@/config/contact'
import { messageCommandeVitrine } from '@/services/messagesCommande'
import FormuleCard from '../ui/FormuleCard.vue'
import ProduitsDeBase from './ProduitsDeBase.vue'
import { vApparition } from '@/directives/apparition'
import {
  FORMULES as formules, PRODUITS_INCLUS as produitsInclus,
  TAILLES_FOYER, formaterPrix, type TailleFoyer, type FormuleVitrine,
} from '@/config/formules'

// Aperçu du pack (comptes connectés) : « Commander » ouvre la liste des produits avant WhatsApp. Le retour de la
// connexion (« Voir le contenu du pack ») arrive sur /?apercu=<slug> et ouvre l'aperçu de ce pack.
const ApercuPack = defineAsyncComponent(() => import('../packs/ApercuPack.vue'))
const { isAuthenticated } = useAuthStore()
const route = useRoute()
const router = useRouter()
const apercu = ref<FormuleVitrine | null>(null)
function ouvrirDepuisLien() {
  const formule = isAuthenticated.value && formules.find(f => f.slug === route.query.apercu)
  if (!formule) return
  apercu.value = formule
  router.replace({ query: { ...route.query, apercu: undefined } })
  document.getElementById('formules')?.scrollIntoView() // Derrière la fenêtre, puis à sa fermeture : les cartes
}
onMounted(ouvrirDepuisLien)
watch(isAuthenticated, ouvrirDepuisLien) // Session vérifiée après l'affichage de la page

// Prix barrés (D-03) : valeur estimée de chaque pack, calculée par le serveur ; sans réponse, rien n'est barré
const valeursEstimees = ref<Record<string, number | null>>({})
onMounted(async () => {
  try {
    valeursEstimees.value = (await api.get('/api/public/formules/valeurs')).data
  } catch {
    // Connexion lente ou serveur indisponible : les cartes s'affichent sans valeur estimée
  }
})

// Comparateur « taille du foyer » : conseille la ou les formules de cette taille et les met en avant. Cartes, foyers
// et prix suivent les valeurs publiées depuis l'admin (config/formules.ts : tableau réactif, valeurs du code par
// défaut). Une carte sans foyer ('') n'est conseillée pour aucune taille ; une taille sans carte ne met aucune formule
// en avant.
const foyer = ref<TailleFoyer | null>(null)
const conseillees = computed(() => (foyer.value ? formules.filter(f => f.foyer === foyer.value) : []))
const libelleFoyer = computed(() => TAILLES_FOYER.find(t => t.valeur === foyer.value)?.libelle ?? '')

// Sur mobile, les cartes défilent horizontalement : la première formule conseillée est amenée à l'écran
const cartes: HTMLElement[] = [] // Rempli par index, dans l'ordre des formules
async function choisirFoyer(valeur: TailleFoyer) {
  foyer.value = valeur
  await nextTick()
  const index = formules.findIndex(f => f.foyer === valeur)
  const carte = cartes[index]
  const rangee = carte?.parentElement
  if (!carte || !rangee || rangee.scrollWidth <= rangee.clientWidth) return // Ordinateur : toutes les cartes sont visibles
  const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const decalage = carte.getBoundingClientRect().left - rangee.getBoundingClientRect().left
  rangee.scrollTo({ left: rangee.scrollLeft + decalage - (rangee.clientWidth - carte.clientWidth) / 2, behavior: reduit ? 'auto' : 'smooth' })
}
</script>

<template>
  <section id="formules" class="py-20 bg-creme2/40">
    <div class="max-w-6xl mx-auto px-4">
      <div class="text-center mb-10">
        <span class="text-xs font-bold tracking-wider text-foret uppercase bg-savane/10 px-3 py-1 rounded-full">
          Nos formules
        </span>
        <h2 class="mt-4 text-4xl md:text-5xl font-display font-bold text-foret leading-tight">
          Choisissez votre niveau<br />
          <em class="font-italic text-savane">de confort</em>
        </h2>
      </div>

      <!-- Comparateur : taille du foyer → formule conseillée et prix par mois -->
      <fieldset class="max-w-2xl mx-auto mb-10 text-center">
        <legend class="w-full text-base font-bold text-noir mb-4">Combien êtes-vous à la maison ?</legend>
        <div class="flex flex-wrap justify-center gap-2">
          <label v-for="t in TAILLES_FOYER" :key="t.valeur" class="cursor-pointer">
            <input
              type="radio"
              name="taille-foyer"
              class="peer sr-only"
              :value="t.valeur"
              :checked="foyer === t.valeur"
              @change="choisirFoyer(t.valeur)"
            />
            <span class="inline-flex items-center min-h-11 px-5 rounded-full border-2 border-foret/20 bg-white text-sm font-semibold text-foret transition-all duration-200 hover:border-foret peer-checked:bg-foret peer-checked:border-foret peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-or active:scale-97">
              {{ t.libelle }}
            </span>
          </label>
        </div>
        <p class="mt-4 min-h-12 text-sm text-gris" aria-live="polite">
          <Transition name="fondu" mode="out-in">
            <span v-if="conseillees.length" :key="foyer ?? ''">
              Pour {{ libelleFoyer }}, nous conseillons
              <template v-for="(f, i) in conseillees" :key="f.slug">{{ i ? ' ou ' : '' }}<strong class="text-foret">{{ f.nom }}</strong> :
              <strong class="text-foret whitespace-nowrap">{{ formaterPrix(f.prix) }} FCFA par mois</strong></template>.
            </span>
            <span v-else-if="foyer" key="comparer">Pour {{ libelleFoyer }}, comparez les formules ci-dessous.</span>
            <span v-else key="invite">Choisissez la taille de votre foyer : nous vous indiquons la formule adaptée.</span>
          </Transition>
        </p>
      </fieldset>

      <!-- Mobile : cartes côte à côte, à faire glisser ; ordinateur : trois cartes par rangée, la dernière centrée.
           La rangée apparaît d'un bloc (une carte à moitié visible sur mobile reste lisible), puis les jauges se remplissent. -->
      <div
        v-apparition
        class="flex md:flex-wrap md:justify-center gap-4 md:gap-8 items-stretch overflow-x-auto md:overflow-visible snap-x snap-mandatory -mx-4 px-4 pt-6 pb-4 md:pb-0 mb-12 [scrollbar-width:none]"
        role="list"
        aria-label="Formules Ahitché"
      >
        <div
          v-for="(formule, i) in formules"
          :key="formule.slug"
          :ref="el => { if (el) cartes[i] = el as HTMLElement }"
          role="listitem"
          class="snap-center shrink-0 w-[85%] sm:w-[60%] md:w-[calc((100%_-_4rem)/3)] flex"
        >
          <FormuleCard
            :formule="formule"
            :valeur-estimee="valeursEstimees[formule.slug] ?? null"
            :conseillee="conseillees.includes(formule)"
            :autre-conseillee="conseillees.length > 0 && !conseillees.includes(formule)"
            :apercu="isAuthenticated"
            @apercu="apercu = formule"
            class="w-full"
          />
        </div>
      </div>

      <div class="bg-white rounded-3xl p-8 border border-creme2 text-center max-w-4xl mx-auto shadow-xs">
        <p class="text-foret font-bold mb-2 font-body">Composition adaptée à vos besoins : {{ produitsInclus.length }} produits de base</p>
        <p class="text-gris text-sm mb-6">Les quantités varient selon la formule et la taille de votre foyer.</p>
        <ProduitsDeBase />
      </div>
    </div>
    <ApercuPack
      v-if="apercu"
      :slug="apercu.slug"
      :lien="lienWhatsApp(messageCommandeVitrine(apercu))"
      :mesure="`formule-${apercu.slug}`"
      @fermer="apercu = null"
    />
  </section>
</template>

<style scoped>
.fondu-enter-active,
.fondu-leave-active {
  transition: opacity 0.2s ease;
}
.fondu-enter-from,
.fondu-leave-to {
  opacity: 0;
}
</style>
