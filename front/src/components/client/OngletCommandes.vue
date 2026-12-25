<script setup lang="ts">
import { ref, computed } from 'vue'
import { HistoryIcon, XIcon, DownloadIcon, PackageIcon } from 'lucide-vue-next'
import { useEspaceClient } from '@/composables/useEspaceClient'
import { ANNULABLES_PAR_CLIENT, classeStatut } from '@/config/commandes'
import { estAchatLibre, formaterFcfa, nombreAChiffrer } from '@/config/vip'
import { FILTRES_COMMANDES, dateCourte, filtrerCommandes, referenceCommande, type FiltreCommandes } from '@/services/espaceClient'
import LignesAchatLibre from '@/components/client/LignesAchatLibre.vue'
import SignalerProbleme from '@/components/client/SignalerProbleme.vue'

// Onglet « Commandes » : historique filtré (en cours, livrées, annulées ou échouées, toutes) ; tableau sur ordinateur,
// cartes sur téléphone ; contenu d'un pack (et modification tant qu'il est « En attente »), annulation, reçu,
// signalement et détail des achats libres VIP

const { commandes, chargement, erreurChargement, charger, annulerCommande, telechargerRecu, commandeOuverte } = useEspaceClient()

const filtre = ref<FiltreCommandes>('toutes')
const filtrees = computed(() => filtrerCommandes(commandes.value, filtre.value))
const nombre = (id: FiltreCommandes) => filtrerCommandes(commandes.value, id).length

// Détail d'un achat libre ouvert (tableau sur ordinateur)
const detailOuvert = ref<string | null>(null)

const boutonFiltre = (actif: boolean) => [
  'cursor-pointer min-h-11 px-4 rounded-full text-xs font-bold whitespace-nowrap border transition-colors',
  actif ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2 hover:border-foret/30',
]
</script>

<template>
  <section class="bg-white rounded-2xl p-5 sm:p-6 border border-creme2 shadow-sm" aria-labelledby="titre-historique">
    <div class="flex items-center gap-3 mb-4">
      <div class="p-2 bg-creme rounded-xl border border-creme2">
        <HistoryIcon class="w-5 h-5 text-foret" aria-hidden="true" />
      </div>
      <h2 id="titre-historique" class="font-display font-bold text-xl">Historique de mes commandes</h2>
    </div>

    <div role="group" aria-label="Filtrer les commandes" class="flex flex-wrap gap-2 mb-5">
      <button
        v-for="f in FILTRES_COMMANDES" :key="f.id" type="button" :aria-pressed="filtre === f.id" :class="boutonFiltre(filtre === f.id)"
        @click="filtre = f.id"
      >
        {{ f.libelle }} ({{ nombre(f.id) }})
      </button>
    </div>

    <div v-if="chargement" class="flex flex-col items-center py-16 gap-3" role="status">
      <div class="w-10 h-10 border-[3px] border-foret border-t-transparent rounded-full animate-spin motion-reduce:animate-none" aria-hidden="true"></div>
      <p class="text-gris text-sm font-medium">Chargement des données...</p>
    </div>

    <div v-else-if="erreurChargement" class="text-center py-10 space-y-3" role="alert">
      <p class="text-sm text-noir font-semibold">Vos commandes n'ont pas pu être chargées. Vérifiez votre connexion.</p>
      <button type="button" class="cursor-pointer min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane" @click="charger">Réessayer</button>
    </div>

    <div v-else-if="commandes.length === 0" class="text-center py-16 text-gris font-medium border border-dashed border-creme2 rounded-xl bg-creme/40">
      Vous n'avez pas encore passé de commande active.
    </div>

    <div v-else-if="filtrees.length === 0" class="text-center py-10 text-gris text-sm border border-dashed border-creme2 rounded-xl bg-creme/40">
      Aucune commande dans cette catégorie.
    </div>

    <div v-else>
      <!-- ORDINATEUR : tableau -->
      <div v-defilable="'Historique de mes commandes'" class="hidden md:block overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="text-gris text-xs font-bold uppercase tracking-wider border-b border-creme2">
              <th class="pb-3 font-bold">N° Commande</th>
              <th class="pb-3 font-bold">Pack Commandé</th>
              <th class="pb-3 font-bold">Date</th>
              <th class="pb-3 font-bold">Total</th>
              <th class="pb-3 font-bold">Statut</th>
              <th class="pb-3 font-bold text-right">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-creme2 text-sm font-medium">
            <template v-for="commande in filtrees" :key="commande._id">
              <tr class="hover:bg-creme/50 transition-colors align-top">
                <td class="py-4 pr-3 font-bold text-foret whitespace-nowrap">{{ referenceCommande(commande) }}</td>
                <td class="py-4 pr-3 text-noir">
                  {{ commande.formule }}
                  <!-- Achat libre VIP : produits et demandes libres dans une ligne dépliable -->
                  <template v-if="estAchatLibre(commande)">
                    <span class="ml-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-or text-noir align-middle">VIP</span>
                    <button
                      type="button"
                      class="cursor-pointer flex items-center min-h-11 text-xs font-semibold text-foret underline"
                      :aria-expanded="detailOuvert === commande._id"
                      :aria-controls="`detail-${commande._id}`"
                      @click="detailOuvert = detailOuvert === commande._id ? null : commande._id"
                    >
                      {{ detailOuvert === commande._id ? 'Masquer le détail' : 'Voir le détail' }}
                    </button>
                  </template>
                </td>
                <td class="py-4 pr-3 text-gris font-normal whitespace-nowrap">{{ dateCourte(commande.createdAt) }}</td>
                <td class="py-4 pr-3 font-bold whitespace-nowrap">
                  {{ formaterFcfa(Number(commande.total)) }}
                  <span v-if="nombreAChiffrer(commande.demandesLibres)" class="block text-[11px] font-normal text-gris whitespace-normal">+ demandes libres (prix à confirmer)</span>
                </td>
                <td class="py-4 pr-3">
                  <span :class="['px-3 py-1 rounded-full text-xs font-bold tracking-wide inline-block whitespace-nowrap', classeStatut(commande.statut)]">
                    {{ commande.statut }}
                  </span>
                </td>
                <td class="py-4 text-right">
                  <div class="inline-flex flex-wrap items-center justify-end gap-2">
                    <button
                      v-if="!estAchatLibre(commande)"
                      type="button"
                      aria-haspopup="dialog"
                      class="cursor-pointer min-h-11 px-3 rounded-xl border border-foret/30 text-foret text-xs font-bold hover:bg-foret/5 whitespace-nowrap"
                      @click="commandeOuverte = commande"
                    >
                      {{ commande.statut === 'En attente' ? 'Contenu ou modifier' : 'Contenu' }}<span class="sr-only">, commande {{ referenceCommande(commande) }}</span>
                    </button>
                    <button
                      v-if="ANNULABLES_PAR_CLIENT.includes(commande.statut)"
                      type="button"
                      :aria-label="`Annuler la commande ${referenceCommande(commande)}`"
                      title="Annuler la commande"
                      class="cursor-pointer min-h-11 min-w-11 bg-red-50 text-red-800 rounded-xl hover:bg-red-600 hover:text-white transition-colors inline-flex items-center justify-center border border-red-100"
                      @click="annulerCommande(commande)"
                    >
                      <XIcon class="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div v-if="commande.statut === 'Livrée'" class="mt-2 flex flex-col items-end gap-2 max-w-60 ml-auto text-left">
                    <button
                      type="button"
                      class="cursor-pointer min-h-11 px-3 bg-foret/10 text-foret rounded-xl hover:bg-foret hover:text-white transition-colors inline-flex items-center justify-center border border-foret/20 text-xs font-bold gap-1.5"
                      @click="telechargerRecu(commande)"
                    >
                      <DownloadIcon class="w-4 h-4" aria-hidden="true" />
                      <span>Télécharger le reçu</span>
                    </button>
                    <SignalerProbleme :reference="referenceCommande(commande)" />
                  </div>
                </td>
              </tr>
              <tr v-if="estAchatLibre(commande) && detailOuvert === commande._id" :id="`detail-${commande._id}`">
                <td colspan="6" class="pb-4 pt-1">
                  <div class="rounded-xl bg-creme/60 px-4 py-2">
                    <LignesAchatLibre :lignes="commande.lignes" :demandes="commande.demandesLibres" />
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <!-- TÉLÉPHONE : cartes -->
      <ul class="block md:hidden space-y-4">
        <li v-for="commande in filtrees" :key="commande._id" class="bg-creme/50 rounded-xl p-4 border border-creme2 flex flex-col gap-3">
          <div class="flex justify-between items-start gap-2">
            <div class="min-w-0">
              <span class="text-xs text-gris font-bold uppercase block">N° Commande</span>
              <span class="font-bold text-foret">{{ referenceCommande(commande) }}</span>
            </div>
            <span :class="['px-3 py-1 rounded-full text-xs font-bold tracking-wide whitespace-nowrap', classeStatut(commande.statut)]">
              {{ commande.statut }}
            </span>
          </div>

          <div class="grid grid-cols-2 gap-2 border-t border-b border-creme2 py-2.5 text-sm">
            <div class="min-w-0">
              <span class="text-[11px] text-gris font-bold uppercase block">Formule</span>
              <span class="font-semibold text-noir">{{ commande.formule }}</span>
              <span v-if="estAchatLibre(commande)" class="ml-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-or text-noir align-middle">VIP</span>
            </div>
            <div class="min-w-0">
              <span class="text-[11px] text-gris font-bold uppercase block">Total</span>
              <span class="font-bold text-noir">{{ formaterFcfa(Number(commande.total)) }}</span>
              <span v-if="nombreAChiffrer(commande.demandesLibres)" class="block text-[11px] text-gris">+ demandes libres (prix à confirmer)</span>
            </div>
          </div>

          <!-- Achat libre VIP : produits et demandes libres -->
          <details v-if="estAchatLibre(commande)" class="rounded-xl bg-white border border-creme2 px-3">
            <summary class="cursor-pointer min-h-11 flex items-center text-sm font-semibold text-foret">Voir le détail</summary>
            <div class="pb-2">
              <LignesAchatLibre :lignes="commande.lignes" :demandes="commande.demandesLibres" />
            </div>
          </details>

          <button
            v-if="!estAchatLibre(commande)"
            type="button"
            aria-haspopup="dialog"
            class="cursor-pointer flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl border border-foret/30 text-foret text-sm font-bold hover:bg-foret/5"
            @click="commandeOuverte = commande"
          >
            <PackageIcon class="w-4 h-4" aria-hidden="true" />
            <span>{{ commande.statut === 'En attente' ? 'Voir le contenu ou modifier' : 'Voir le contenu du pack' }}</span>
            <span class="sr-only">, commande {{ referenceCommande(commande) }}</span>
          </button>

          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="text-gris font-medium">{{ dateCourte(commande.createdAt) }}</span>
            <button
              v-if="ANNULABLES_PAR_CLIENT.includes(commande.statut)"
              type="button"
              class="cursor-pointer flex items-center gap-1.5 min-h-11 px-3 bg-red-50 text-red-800 rounded-xl font-bold hover:bg-red-600 hover:text-white transition-colors"
              @click="annulerCommande(commande)"
            >
              <XIcon class="w-3.5 h-3.5" aria-hidden="true" />
              <span>Annuler</span>
            </button>
            <button
              v-else-if="commande.statut === 'Livrée'"
              type="button"
              class="cursor-pointer flex items-center gap-1.5 min-h-11 px-3 bg-foret/10 text-foret rounded-xl font-bold hover:bg-foret hover:text-white transition-colors"
              @click="telechargerRecu(commande)"
            >
              <DownloadIcon class="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reçu de livraison</span>
            </button>
          </div>
          <SignalerProbleme v-if="commande.statut === 'Livrée'" :reference="referenceCommande(commande)" />
        </li>
      </ul>
    </div>
  </section>
</template>
