<script setup lang="ts">
// Historique de l'écran Référentiel : journal des produits, prix et formules (GET /api/admin/referentiel/historique),
// du plus récent au plus ancien, filtrable par produit. « Charger plus » relit avec une limite plus haute (500 au plus).
import { ref, watch } from 'vue'
import { useQuery, keepPreviousData } from '@tanstack/vue-query'
import api from '@/stores/api'
import type { ProduitReferentiel } from '@/services/referentielCalcul'

interface EntreeHistorique { id: string; date: string; auteur: string | null; action: string; entite: string; resume: string }

defineProps<{ produits: ProduitReferentiel[] }>()

const PAS = 50
const LIMITE_MAX = 500 // Plafond du serveur
const produit = ref('')
const limite = ref(PAS)
watch(produit, () => (limite.value = PAS))

const { data: entrees, isLoading, isError, isFetching } = useQuery({
  queryKey: ['referentiel', 'historique', produit, limite],
  queryFn: async () => (await api.get('/api/admin/referentiel/historique', { params: { produit: produit.value || undefined, limite: limite.value } })).data.entrees as EntreeHistorique[],
  placeholderData: keepPreviousData, // « Charger plus » sans vider la liste
})

const dateHeure = (d: string) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
</script>

<template>
  <div class="space-y-3">
    <div class="bg-white rounded-2xl p-4">
      <label for="historique-produit" class="block text-xs font-bold text-noir">Produit</label>
      <select id="historique-produit" v-model="produit" class="mt-1 w-full sm:w-80 min-h-11 px-3 rounded-xl border border-creme2 bg-creme text-sm text-noir">
        <option value="">Tous les changements (produits, prix et formules)</option>
        <option v-for="p in produits" :key="p.id" :value="p.id">{{ p.reference ? `${p.reference} · ` : '' }}{{ p.nom }}</option>
      </select>
    </div>

    <p v-if="isLoading" class="bg-white rounded-2xl p-6 text-center">Chargement de l'historique…</p>
    <p v-else-if="isError" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center">L'historique n'a pas pu être chargé.</p>
    <p v-else-if="!entrees?.length" class="bg-white rounded-2xl p-6 text-center">Aucun changement enregistré{{ produit ? ' pour ce produit' : '' }}.</p>
    <template v-else>
      <ul class="bg-white rounded-2xl divide-y divide-creme2" aria-label="Changements du référentiel">
        <li v-for="e in entrees" :key="e.id" class="p-4 space-y-1">
          <p class="text-xs flex flex-wrap gap-x-2">
            <time :datetime="e.date" class="font-bold text-noir">{{ dateHeure(e.date) }}</time>
            <span>{{ e.auteur ?? 'Auteur inconnu' }}</span>
            <span>· {{ e.action }} · {{ e.entite }}</span>
          </p>
          <p class="text-noir break-words">{{ e.resume }}</p>
        </li>
      </ul>
      <button
        v-if="entrees.length >= limite && limite < LIMITE_MAX" type="button" :disabled="isFetching" @click="limite = Math.min(limite + PAS, LIMITE_MAX)"
        class="cursor-pointer w-full sm:w-auto min-h-11 px-5 rounded-xl border border-foret text-foret bg-white text-xs font-bold hover:bg-foret/5 disabled:opacity-60"
      >
        {{ isFetching ? 'Chargement…' : 'Charger plus' }}
      </button>
    </template>
  </div>
</template>
