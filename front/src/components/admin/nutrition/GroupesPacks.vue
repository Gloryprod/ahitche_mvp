<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import { Layers, Info } from 'lucide-vue-next'
import api from '@/stores/api'
import { quantiteEtUnite } from '@/config/vip'
import NavigationNutrition from './NavigationNutrition.vue'

// Groupes d'aliments du score de consommation alimentaire (SCA, PAM) couverts par chaque pack, d'après la famille des
// fiches nutritionnelles et les quantités du catalogue (GET /api/admin/nutrition/groupes-packs) : outil de la
// nutritionniste pour conseiller des compléments. Aucune donnée de client et aucun score de pack (avis de conformité
// du 24/12/2026). Section nutrition : admin et nutritionniste.
interface GroupeSca { code: string; nom: string; poids: number }
interface PackGroupes {
  type: string
  nom: string
  bientotDisponible: boolean
  groupes: { code: string; produits: { nom: string; quantite: number; unite: string }[] }[]
  absents: string[]
  complements: { code: string; produits: { nom: string; cetteSemaine: boolean }[] }[]
  condiments: string[]
  aClasser: string[]
}

const { data, isLoading, isError } = useQuery({
  queryKey: ['nutrition', 'groupes-packs'],
  queryFn: async (): Promise<{ groupes: GroupeSca[]; packs: PackGroupes[] }> => (await api.get('/api/admin/nutrition/groupes-packs')).data,
})
const groupe = (code: string) => data.value?.groupes.find(g => g.code === code)
const nomGroupe = (code: string) => groupe(code)?.nom ?? code
const poids = (code: string) => (groupe(code)?.poids ?? 0).toLocaleString('fr-FR')
const nbGroupes = computed(() => data.value?.groupes.length ?? 8)
// Groupes absents : poids le plus fort d'abord, les compléments les plus utiles en tête
const parPoids = (codes: string[]) => [...codes].sort((a, b) => (groupe(b)?.poids ?? 0) - (groupe(a)?.poids ?? 0))
const produitsDuGroupe = (g: PackGroupes['groupes'][number]) => g.produits.map(p => `${p.nom} (${quantiteEtUnite(p.quantite, p.unite)})`).join(', ')
const complementsDuGroupe = (c: PackGroupes['complements'][number]) => c.produits.map(p => p.nom + (p.cetteSemaine ? ' (cette semaine)' : '')).join(', ')
</script>

<template>
  <div class="space-y-4 text-sm text-noir">
    <div class="bg-white p-4 rounded-2xl space-y-2">
      <h1 class="font-display font-bold text-xl flex items-center gap-2"><Layers class="w-5 h-5 text-foret" aria-hidden="true" /> Groupes d'aliments des packs</h1>
      <p class="text-xs text-gris">
        Pour chaque pack, les {{ nbGroupes }} groupes du score de consommation alimentaire (SCA, PAM) que couvrent ses
        produits, d'après la famille de leur fiche nutritionnelle et les quantités du catalogue. Les groupes absents
        indiquent les compléments à conseiller.
      </p>
      <p class="text-xs text-gris flex items-start gap-1.5">
        <Info class="w-3.5 h-3.5 shrink-0 mt-0.5 text-savane" aria-hidden="true" />
        <span>
          Le SCA mesure ce qu'un foyer mange sur 7 jours : un pack n'a pas de score. Aucune donnée de client n'est utilisée.
          Le questionnaire SCA d'un foyer et le rappel de 24 h se font dans la fiche d'un client suivi (« Entretiens »), avec son accord.
        </span>
      </p>
    </div>

    <NavigationNutrition />

    <p v-if="isLoading" class="bg-white rounded-2xl p-6 text-center text-gris">Chargement des packs…</p>
    <p v-else-if="isError" role="alert" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center">Les groupes des packs n'ont pas pu être chargés.</p>
    <p v-else-if="!data?.packs.length" class="bg-white rounded-2xl p-6 text-center text-gris">Aucun pack actif.</p>

    <div v-else class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      <section v-for="pack in data.packs" :key="pack.type" class="bg-white rounded-2xl p-4 space-y-3 min-w-0" :aria-labelledby="`pack-${pack.type}`">
        <div class="flex flex-wrap items-center gap-2">
          <h2 :id="`pack-${pack.type}`" class="font-display font-bold text-lg">{{ pack.nom }}</h2>
          <span v-if="pack.bientotDisponible" class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-creme2 text-noir">Bientôt disponible</span>
        </div>
        <p>Groupes présents dans ce pack : <strong class="font-display text-lg text-foret">{{ pack.groupes.length }} sur {{ nbGroupes }}</strong></p>

        <ul v-if="pack.groupes.length" class="space-y-2">
          <li v-for="g in pack.groupes" :key="g.code">
            <p class="font-bold">{{ nomGroupe(g.code) }} <span class="font-normal text-xs text-gris">· poids {{ poids(g.code) }}</span></p>
            <p class="text-xs text-gris">{{ produitsDuGroupe(g) }}</p>
          </li>
        </ul>

        <div v-if="pack.absents.length" class="p-3 rounded-xl bg-creme space-y-1">
          <p><span class="font-bold">Absents :</span> {{ parPoids(pack.absents).map(c => `${nomGroupe(c)} (poids ${poids(c)})`).join(', ') }}</p>
          <template v-if="pack.complements.length">
            <p class="font-bold">Compléments à proposer :</p>
            <ul class="text-xs space-y-0.5">
              <li v-for="c in pack.complements" :key="c.code"><span class="font-semibold">{{ nomGroupe(c.code) }} :</span> {{ complementsDuGroupe(c) }}</li>
            </ul>
          </template>
          <p v-else class="text-xs text-gris">Aucun extra du catalogue dans ces groupes pour le moment.</p>
        </div>
        <p v-else class="text-xs text-foret font-semibold">Les {{ nbGroupes }} groupes sont présents.</p>

        <p v-if="pack.condiments.length" class="text-xs text-gris">Hors des {{ nbGroupes }} groupes (condiments) : {{ pack.condiments.join(', ') }}</p>
        <p v-if="pack.aClasser.length" class="text-xs">
          <span class="font-bold">À classer :</span> {{ pack.aClasser.join(', ') }}. Renseignez leur famille dans
          <RouterLink to="/dashboard/admin/valeurs-nutritionnelles" class="font-bold text-foret underline underline-offset-2">Valeurs nutritionnelles</RouterLink>.
        </p>
      </section>
    </div>
  </div>
</template>
