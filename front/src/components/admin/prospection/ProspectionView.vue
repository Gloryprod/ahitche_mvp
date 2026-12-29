<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { UserPlus } from 'lucide-vue-next'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { API_PROSPECTION, type OffreProspection, type SourceProspection } from '@/config/prospection'
import OngletParticipants from './OngletParticipants.vue'
import OngletOffre from './OngletOffre.vue'
import OngletSources from './OngletSources.vue'

// Prospection des participants aux enquêtes (docs-internes/prospection/CONTRAT.md), section « prospection » : admin et
// coordinateur ; l'offre, les sources, l'import et la suppression restent à l'admin. Le serveur fait foi et journalise.

const auth = useAuthStore()
const ecriture = computed(() => peutEcrire(auth.role.value, 'prospection'))
const estAdmin = computed(() => auth.role.value === 'admin')

type Onglet = 'participants' | 'offre' | 'sources'
const ONGLETS: { id: Onglet; libelle: string }[] = [
  { id: 'participants', libelle: 'Participants' },
  { id: 'offre', libelle: 'Offre' },
  { id: 'sources', libelle: 'Sources et import' },
]
const onglet = ref<Onglet>('participants')

// Offre et sources : partagées par les onglets (mode d'envoi des boutons WhatsApp, filtre par source)
const { data: offre, isLoading: chargementOffre, isError: erreurOffre } = useQuery({
  queryKey: ['prospection', 'offre'],
  queryFn: async (): Promise<OffreProspection | null> => (await api.get(`${API_PROSPECTION}/offre`)).data.offre ?? null,
})
const { data: sources, isLoading: chargementSources, isError: erreurSources } = useQuery({
  queryKey: ['prospection', 'sources'],
  queryFn: async (): Promise<SourceProspection[]> => (await api.get(`${API_PROSPECTION}/sources`)).data.sources ?? [],
})

const boutonOnglet = (actif: boolean) => [
  'cursor-pointer shrink-0 min-h-11 px-3 sm:px-4 rounded-xl text-sm font-bold transition-colors', // px-3 : les trois onglets tiennent à 375 px
  actif ? 'bg-foret text-white' : 'bg-white text-foret hover:bg-creme2',
]
</script>

<template>
  <div class="space-y-5 text-sm text-gris">
    <div class="bg-white p-4 rounded-2xl">
      <h1 class="font-display font-bold text-xl text-noir flex items-center gap-2"><UserPlus class="w-5 h-5 text-or-deep" aria-hidden="true" /> Prospection</h1>
      <p class="text-xs mt-1">
        Les participants des enquêtes qui ont laissé leur numéro : un seul merci, puis l'offre après un OUI (ou d'emblée, en
        mode direct, pour qui a accepté les offres : case de l'enquête ou source dont l'accord les couvre), un clic par
        participant sur WhatsApp, jamais de relance. STOP, NON ou « ce n'est
        pas moi » : le numéro n'est plus jamais contacté. Une fiche s'efface un an après l'enquête, ou après le OUI ou la commande.
      </p>
    </div>

    <div v-onglets role="tablist" aria-label="Prospection" class="flex gap-2 overflow-x-auto pb-1">
      <button
        v-for="o in ONGLETS" :id="`onglet-${o.id}`" :key="o.id" type="button" role="tab" :aria-selected="onglet === o.id"
        :aria-controls="`panneau-${o.id}`" :class="boutonOnglet(onglet === o.id)" @click="onglet = o.id"
      >{{ o.libelle }}</button>
    </div>

    <!-- v-show : la saisie d'un onglet reste quand on passe à un autre -->
    <div v-show="onglet === 'participants'" id="panneau-participants" role="tabpanel" aria-labelledby="onglet-participants">
      <OngletParticipants :mode="offre?.mode ?? null" :sources="sources ?? []" :ecriture="ecriture" :est-admin="estAdmin" />
    </div>
    <div v-show="onglet === 'offre'" id="panneau-offre" role="tabpanel" aria-labelledby="onglet-offre">
      <OngletOffre :offre="offre ?? null" :chargement="chargementOffre" :erreur-chargement="erreurOffre" :est-admin="estAdmin" />
    </div>
    <div v-show="onglet === 'sources'" id="panneau-sources" role="tabpanel" aria-labelledby="onglet-sources">
      <OngletSources :sources="sources ?? []" :chargement="chargementSources" :erreur-chargement="erreurSources" :est-admin="estAdmin" />
    </div>
  </div>
</template>
