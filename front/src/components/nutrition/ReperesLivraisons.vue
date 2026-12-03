<script setup lang="ts">
import { computed, useId } from 'vue'
import { Info, ChevronDown } from 'lucide-vue-next'
import { FAMILLES, type Indicateur } from '@/config/nutrition'
import {
  LIBELLES_INDICATEURS, formaterGrammes, formaterNombre, largeurBarre, type FamilleResultat, type ResultatReperes,
} from '@/services/reperesNutrition'

// Repères sur les livraisons d'un foyer : affiche un résultat du calcul du serveur (calculerReperes,
// back/src/services/reperesLivraisonsService.js). Simulation de l'admin au lot 1, espace client au lot 2 :
// rien ici ne dépend de l'admin. Repères et suggestions restent dans deux cadres séparés (lois 2007-21 et 2025-02).
const props = defineProps<{ resultat: ResultatReperes }>()

// Encadré permanent, mot pour mot (concept, section 1)
const ENCADRE = 'Estimation, pas un bilan : calculée sur les seuls produits livrés par Ahitché, pour l\'ensemble de votre foyer. Elle ne tient pas compte de ce que vous achetez ailleurs, de vos restes ni de vos réserves, et ne dit rien de la santé de chacun. Ces conseils ne remplacent pas l\'avis d\'un professionnel de santé.'

const id = useId()
const aCompleter = computed(() => props.resultat.reperes.filter(r => r.etat === 'a-completer'))

// « Repère atteint » : indicateur calculé, sans repère « à compléter » (fruits et légumes : seulement s'ils ne sont
// pas achetés ailleurs, sinon la famille le dit déjà)
const atteints = computed(() => {
  const r = props.resultat
  const ailleurs = r.familles.some(f => (f.code === 'legumes' || f.code === 'fruits') && f.ailleurs)
  const indicateurs: [Indicateur, number | null, string][] = [
    ['fruitsLegumes', ailleurs ? null : r.fruitsLegumesGParPersonneJour, ''],
    ['lipides', r.lipidesPctEnergie, r.lipidesPctEnergie === null ? '' : ` (${formaterNombre(r.lipidesPctEnergie, 1)} % de l'énergie)`],
  ]
  return indicateurs
    .filter(([i, valeur]) => valeur !== null && r.indicateursEvalues.includes(i) && !aCompleter.value.some(a => a.indicateur === i))
    .map(([i, , detail]) => `${LIBELLES_INDICATEURS[i]}${detail}`)
})

// Familles des compléments à proposer : jamais mêlées aux repères
const suggestions = computed(() => {
  const codes = new Set(aCompleter.value.flatMap(r => r.famillesSuggerees))
  return FAMILLES.filter(f => codes.has(f.code)).map(f => f.nom)
})

const plusGrande = computed(() => Math.max(0, ...props.resultat.familles.map(f => f.grammes)))
function quantite(f: FamilleResultat): string {
  if (f.grammes <= 0) return f.ailleurs ? 'complétée hors Ahitché' : 'non livrée'
  const parJour = f.gParPersonneJour === null ? '' : ` · ≈ ${formaterNombre(f.gParPersonneJour)} g par personne et par jour`
  return `${formaterGrammes(f.grammes)}${parJour}${f.ailleurs ? ' · complétée hors Ahitché' : ''}`
}
const nonComptes = computed(() => {
  const n = props.resultat.produitsNonComptes.length
  return n === 1 ? '1 produit non compté' : `${n} produits non comptés`
})
</script>

<template>
  <div class="space-y-4 text-sm text-noir">
    <p role="note" class="flex items-start gap-2 p-3 rounded-xl bg-creme border border-creme2 text-xs leading-relaxed">
      <Info class="w-4 h-4 shrink-0 mt-0.5 text-savane" aria-hidden="true" />
      <span>{{ ENCADRE }}</span>
    </p>

    <!-- Trois chiffres -->
    <dl class="grid grid-cols-1 min-[480px]:grid-cols-3 gap-3">
      <div class="rounded-2xl bg-white border border-creme2 p-3">
        <dt class="text-xs font-bold text-gris">Jours de repas</dt>
        <dd class="font-display text-2xl font-bold text-foret">{{ resultat.joursRepas === null ? '—' : `≈ ${formaterNombre(resultat.joursRepas)}` }}</dd>
        <dd class="text-xs text-gris">{{ resultat.joursRepas === null ? 'Non calculé pour le moment.' : `De quoi préparer environ ${formaterNombre(resultat.joursRepas)} jours de repas pour votre foyer.` }}</dd>
      </div>
      <div class="rounded-2xl bg-white border border-creme2 p-3">
        <dt class="text-xs font-bold text-gris">Familles d'aliments</dt>
        <dd class="font-display text-2xl font-bold text-foret">{{ resultat.famillesPresentes }} sur 12</dd>
        <dd class="text-xs text-gris">Familles présentes dans vos livraisons, d'après la classification de la FAO.</dd>
      </div>
      <div class="rounded-2xl bg-white border border-creme2 p-3">
        <dt class="text-xs font-bold text-gris">Fruits et légumes</dt>
        <dd class="font-display text-2xl font-bold text-foret">{{ resultat.fruitsLegumesGParPersonneJour === null ? '—' : `≈ ${formaterNombre(resultat.fruitsLegumesGParPersonneJour)} g` }}</dd>
        <dd class="text-xs text-gris">{{ resultat.fruitsLegumesGParPersonneJour === null ? 'Non calculé pour le moment.' : 'Par personne et par jour.' }}</dd>
      </div>
    </dl>
    <p class="text-xs text-gris">Calculé sur {{ formaterNombre(resultat.joursCouverts) }} jours couverts par les livraisons.</p>

    <!-- Repères -->
    <section class="space-y-2" :aria-labelledby="`${id}-reperes`">
      <h3 :id="`${id}-reperes`" class="font-bold text-base">Repères</h3>
      <ul v-if="aCompleter.length" class="space-y-2">
        <li v-for="r in aCompleter" :key="r.id" class="rounded-xl border border-or/50 bg-or/10 p-3 space-y-1">
          <span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-bold bg-or/30 text-noir">À compléter</span>
          <p class="leading-relaxed">{{ r.texte }}</p>
        </li>
      </ul>
      <p v-if="atteints.length" class="flex flex-wrap items-center gap-1.5 text-xs">
        <span class="px-2 py-0.5 rounded-full font-bold bg-foret/10 text-foret">Repère atteint</span>
        <span>{{ atteints.join(' · ') }}</span>
      </p>
      <p v-if="!aCompleter.length && !atteints.length" class="text-xs text-gris">Aucun repère calculé pour le moment.</p>
    </section>

    <!-- Suggestions : cadre à part, signalé comme une offre -->
    <aside v-if="suggestions.length" class="rounded-2xl border-2 border-dashed border-savane/40 bg-white p-3 space-y-2" :aria-labelledby="`${id}-suggestion`">
      <p :id="`${id}-suggestion`" class="text-[11px] font-bold uppercase tracking-wide text-savane">Suggestion Ahitché (produit en vente)</p>
      <ul class="flex flex-wrap gap-2">
        <li v-for="nom in suggestions" :key="nom" class="px-3 py-1 rounded-full bg-creme text-xs font-semibold">{{ nom }}</li>
      </ul>
    </aside>

    <!-- Les 12 familles -->
    <section class="space-y-2" :aria-labelledby="`${id}-familles`">
      <h3 :id="`${id}-familles`" class="font-bold text-base">Familles d'aliments livrées</h3>
      <ul class="divide-y divide-creme2 rounded-2xl bg-white border border-creme2">
        <li v-for="f in resultat.familles" :key="f.code">
          <details class="group">
            <summary class="cursor-pointer list-none [&::-webkit-details-marker]:hidden p-3 space-y-1.5">
              <span class="flex flex-wrap items-baseline justify-between gap-x-2">
                <span class="font-semibold inline-flex items-center gap-1">
                  {{ f.nom }}
                  <ChevronDown class="w-3.5 h-3.5 text-gris transition-transform group-open:rotate-180" aria-hidden="true" />
                </span>
                <span class="text-xs text-gris">{{ quantite(f) }}</span>
              </span>
              <span class="block h-2 rounded-full bg-creme2 overflow-hidden" aria-hidden="true">
                <span class="block h-full rounded-full bg-savane" :style="{ width: `${largeurBarre(f.grammes, plusGrande)}%` }"></span>
              </span>
            </summary>
            <ul v-if="f.produits.length" class="px-3 pb-3 space-y-0.5 text-xs text-gris">
              <li v-for="p in f.produits" :key="p.nom">{{ p.nom }} : {{ formaterGrammes(p.grammes) }}</li>
            </ul>
            <p v-else class="px-3 pb-3 text-xs text-gris">Aucun produit de cette famille dans les livraisons.</p>
          </details>
        </li>
      </ul>
    </section>

    <p v-if="resultat.produitsNonComptes.length" class="text-xs text-gris">
      <strong class="text-noir">{{ nonComptes }}</strong> : {{ resultat.produitsNonComptes.join(', ') }}. Ils ne sont pas pris en compte dans ces repères.
    </p>
    <p class="text-xs text-gris">Les enfants de 0 à 5 ans ne sont pas comptés dans ces repères.</p>
  </div>
</template>
