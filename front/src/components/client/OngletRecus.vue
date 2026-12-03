<script setup lang="ts">
import { computed } from 'vue'
import { ReceiptIcon, DownloadIcon } from 'lucide-vue-next'
import { useEspaceClient } from '@/composables/useEspaceClient'
import { estAchatLibre, formaterFcfa } from '@/config/vip'
import { dateCourte, referenceCommande } from '@/services/espaceClient'

// Onglet « Reçus » : un reçu de livraison (PDF) par commande livrée, de la plus récente à la plus ancienne

const { commandes, chargement, erreurChargement, charger, telechargerRecu } = useEspaceClient()

const livrees = computed(() => commandes.value
  .filter(c => c.statut === 'Livrée')
  .sort((a, b) => new Date(b.dateLivraison ?? b.createdAt).getTime() - new Date(a.dateLivraison ?? a.createdAt).getTime()))
</script>

<template>
  <section class="bg-white rounded-2xl p-5 sm:p-6 border border-creme2 shadow-sm" aria-labelledby="titre-recus">
    <div class="flex items-center gap-3 mb-2">
      <div class="p-2 bg-creme rounded-xl border border-creme2">
        <ReceiptIcon class="w-5 h-5 text-foret" aria-hidden="true" />
      </div>
      <h2 id="titre-recus" class="font-display font-bold text-xl">Mes reçus</h2>
    </div>
    <p class="text-sm text-gris mb-5">Un reçu de livraison est disponible pour chaque commande livrée.</p>

    <div v-if="chargement" class="flex flex-col items-center py-12 gap-3" role="status">
      <div class="w-10 h-10 border-[3px] border-foret border-t-transparent rounded-full animate-spin motion-reduce:animate-none" aria-hidden="true"></div>
      <p class="text-gris text-sm font-medium">Chargement des reçus…</p>
    </div>

    <div v-else-if="erreurChargement" class="text-center py-10 space-y-3" role="alert">
      <p class="text-sm text-noir font-semibold">Vos reçus n'ont pas pu être chargés. Vérifiez votre connexion.</p>
      <button type="button" class="cursor-pointer min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane" @click="charger">Réessayer</button>
    </div>

    <p v-else-if="!livrees.length" class="text-center py-10 text-gris text-sm border border-dashed border-creme2 rounded-xl bg-creme/40">
      Aucun reçu pour le moment : il apparaît ici après chaque livraison.
    </p>

    <ul v-else class="divide-y divide-creme2">
      <li v-for="c in livrees" :key="c._id" class="py-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div class="flex-1 min-w-0 space-y-0.5">
          <p class="font-bold text-noir">Reçu de livraison · <span class="text-foret">{{ referenceCommande(c) }}</span></p>
          <p class="text-sm text-noir">
            {{ c.formule }}
            <span v-if="estAchatLibre(c)" class="ml-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-or text-noir align-middle">VIP</span>
            · <strong>{{ formaterFcfa(Number(c.total)) }}</strong>
          </p>
          <p class="text-xs text-gris">
            Livrée le {{ dateCourte(c.dateLivraison ?? c.createdAt) }}<template v-if="c.modePaiement"> · {{ c.modePaiement }}</template>
          </p>
        </div>
        <button
          type="button"
          class="cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl bg-foret/10 text-foret border border-foret/20 text-sm font-bold hover:bg-foret hover:text-white transition-colors"
          @click="telechargerRecu(c)"
        >
          <DownloadIcon class="w-4 h-4" aria-hidden="true" />
          <span>Télécharger le reçu</span>
          <span class="sr-only">{{ referenceCommande(c) }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>
