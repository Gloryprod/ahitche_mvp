<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { GiftIcon } from 'lucide-vue-next'
import api from '@/stores/api'
import { useEspaceClient } from '@/composables/useEspaceClient'
import { listeBonus, type BonusClient } from '@/services/espaceClient'

// Onglet « Bonus » : bonus accordés par Ahitché (GET /api/auth/bonus, chargé seulement à l'ouverture de l'onglet)
// et remises validées des commandes. Si les bonus ne se chargent pas, les remises restent affichées.

const { commandes } = useEspaceClient()

const bonus = ref<BonusClient[]>([])
const chargement = ref(true)
const erreur = ref(false)

async function charger() {
  chargement.value = true
  erreur.value = false
  try {
    bonus.value = (await api.get('/api/auth/bonus')).data.bonus ?? []
  } catch {
    erreur.value = true
  } finally {
    chargement.value = false
  }
}
onMounted(charger)

const elements = computed(() => listeBonus(bonus.value, commandes.value))
</script>

<template>
  <section class="bg-white rounded-2xl p-5 sm:p-6 border border-creme2 shadow-sm" aria-labelledby="titre-bonus">
    <div class="flex items-center gap-3 mb-2">
      <div class="p-2 bg-creme rounded-xl border border-creme2">
        <GiftIcon class="w-5 h-5 text-foret" aria-hidden="true" />
      </div>
      <h2 id="titre-bonus" class="font-display font-bold text-xl">Mes bonus</h2>
    </div>
    <p class="text-sm text-gris mb-5">Produits offerts, remplacements et remises accordés par Ahitché.</p>

    <p v-if="chargement" class="text-sm text-gris py-6 text-center" role="status">Chargement de vos bonus…</p>

    <template v-else>
      <div v-if="erreur" class="mb-4 p-3 rounded-xl bg-creme border border-creme2 text-sm text-noir flex flex-wrap items-center justify-between gap-2" role="alert">
        <span>Vos bonus n'ont pas pu être chargés. Vérifiez votre connexion.</span>
        <button type="button" class="cursor-pointer min-h-11 px-4 rounded-xl bg-foret text-white text-xs font-bold hover:bg-savane" @click="charger">Réessayer</button>
      </div>

      <p v-if="!elements.length && !erreur" class="text-center py-10 text-gris text-sm border border-dashed border-creme2 rounded-xl bg-creme/40">
        Aucun bonus pour le moment.
      </p>

      <ul v-else-if="elements.length" class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <li v-for="e in elements" :key="e.cle" class="rounded-xl border border-creme2 p-4 space-y-2" :class="e.recu ? 'bg-creme/40' : 'bg-white'">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-foret/10 text-foret">{{ e.type }}</span>
            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold" :class="e.recu ? 'bg-creme2 text-noir' : 'bg-or/25 text-noir'">{{ e.etat }}</span>
          </div>
          <p class="text-sm text-noir font-semibold break-words">{{ e.texte }}</p>
          <p v-if="e.montant || e.commande" class="text-xs text-gris flex flex-wrap gap-x-3">
            <span v-if="e.montant" class="font-bold text-foret text-sm">{{ e.montant }}</span>
            <span v-if="e.commande">Commande {{ e.commande }}</span>
          </p>
        </li>
      </ul>
    </template>
  </section>
</template>
