<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, nextTick } from 'vue'
import axios from 'axios'
import { X } from 'lucide-vue-next'
import api from '@/stores/api'
import { formaterFcfa, quantiteEtUnite } from '@/config/vip'

// Aperçu d'un pack avant la commande (comptes connectés) : produits et quantités du catalogue, prix du pack, puis
// « Confirmer sur WhatsApp ». Sur l'accueil, la confirmation est le lien WhatsApp de la carte (lien) ; dans l'espace
// client, elle enregistre la commande (événement confirmer).
const props = defineProps<{
  slug: string
  lien?: string // Lien WhatsApp de la carte (accueil)
  mesure?: string // Origine du clic vers WhatsApp (services/mesure.ts)
}>()
const emit = defineEmits<{ fermer: []; confirmer: [] }>()

interface ContenuPack { nom: string; prix: number; lignes: { nom: string; quantite: number; unite: string }[] }
const contenu = ref<ContenuPack | null>(null)
const etat = ref<'chargement' | 'pret' | 'erreur' | 'ferme'>('chargement')

async function charger() {
  etat.value = 'chargement'
  try {
    contenu.value = (await api.get(`/api/auth/formules/${encodeURIComponent(props.slug)}/contenu`)).data
    etat.value = 'pret'
  } catch (erreur) {
    // 404 : pack fermé à la commande entre-temps ; sinon (réseau) la commande reste possible sans l'aperçu
    etat.value = axios.isAxiosError(erreur) && erreur.response?.status === 404 ? 'ferme' : 'erreur'
  }
}

// Fenêtre modale : Échap et clic à côté ferment, le focus reste dans la fenêtre et revient ensuite au bouton d'origine
const fenetre = ref<HTMLElement | null>(null)
const boutonFermer = ref<HTMLButtonElement | null>(null)
const origine = document.activeElement as HTMLElement | null
function garderFocus(evenement: KeyboardEvent) {
  const elements = fenetre.value?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')
  if (!elements?.length) return
  const premier = elements[0]!
  const dernier = elements[elements.length - 1]!
  if (evenement.shiftKey && document.activeElement === premier) {
    evenement.preventDefault()
    dernier.focus()
  } else if (!evenement.shiftKey && document.activeElement === dernier) {
    evenement.preventDefault()
    premier.focus()
  }
}

onMounted(() => {
  charger()
  nextTick(() => boutonFermer.value?.focus())
})
onBeforeUnmount(() => origine?.focus?.())
</script>

<template>
  <div
    class="fixed inset-0 z-300 flex items-end sm:items-center justify-center sm:p-4 bg-noir/60 overflow-y-auto overscroll-contain"
    @click.self="emit('fermer')"
    @keydown.esc="emit('fermer')"
    @keydown.tab="garderFocus"
  >
    <div
      ref="fenetre"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apercu-titre"
      class="w-full sm:max-w-md mt-auto sm:my-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 space-y-4 text-sm text-gris"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 id="apercu-titre" class="font-display font-bold text-lg text-noir">{{ contenu?.nom ?? 'Contenu du pack' }}</h2>
          <p v-if="contenu" class="text-xs">{{ contenu.lignes.length }} produits · prix du pack {{ formaterFcfa(contenu.prix) }}</p>
        </div>
        <button ref="boutonFermer" type="button" class="cursor-pointer w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-lg bg-creme text-noir" aria-label="Fermer" @click="emit('fermer')">
          <X class="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <p v-if="etat === 'chargement'" role="status" class="py-6 text-center">Chargement du contenu…</p>

      <div v-else-if="etat === 'erreur'" role="alert" class="p-3 rounded-xl bg-creme text-noir space-y-2">
        <p class="font-semibold">Le contenu du pack n'a pas pu être chargé. Vérifiez votre connexion.</p>
        <button type="button" class="cursor-pointer min-h-11 px-4 rounded-xl border border-foret/30 text-foret font-bold" @click="charger">Réessayer</button>
      </div>

      <p v-else-if="etat === 'ferme'" role="alert" class="p-3 rounded-xl bg-creme text-noir font-semibold">
        Ce pack n'est pas ouvert à la commande pour le moment. Écrivez-nous sur WhatsApp pour connaître les packs disponibles.
      </p>

      <template v-else-if="contenu">
        <ul class="divide-y divide-creme2 border-y border-creme2" aria-label="Produits du pack">
          <li v-for="(ligne, i) in contenu.lignes" :key="i" class="flex items-baseline justify-between gap-3 py-2">
            <span class="min-w-0 text-noir">{{ ligne.nom }}</span>
            <span class="shrink-0 tabular-nums whitespace-nowrap">{{ quantiteEtUnite(ligne.quantite, ligne.unite) }}</span>
          </li>
        </ul>
        <p class="text-xs leading-relaxed">
          Contenu du pack à ce jour. Selon la saison, un produit peut être remplacé par un produit de même usage : nous vous
          le disons sur WhatsApp avant de confirmer votre commande, et vous pouvez alors l'annuler sans frais. Tout produit
          manquant ou abîmé à la livraison est remplacé à l'identique à la livraison suivante.
        </p>
      </template>

      <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
        <button type="button" class="cursor-pointer min-h-11 px-4 rounded-xl border border-creme2 text-noir font-bold" @click="emit('fermer')">Fermer</button>
        <template v-if="etat !== 'ferme'">
          <a
            v-if="lien"
            :href="lien"
            target="_blank"
            rel="noopener noreferrer"
            :data-mesure="mesure"
            class="cursor-pointer inline-flex items-center justify-center min-h-11 px-5 rounded-xl bg-foret text-white font-bold hover:bg-savane"
            @click="emit('fermer')"
          >Confirmer sur WhatsApp</a>
          <button v-else type="button" class="cursor-pointer min-h-11 px-5 rounded-xl bg-foret text-white font-bold hover:bg-savane" @click="emit('confirmer')">
            Confirmer sur WhatsApp
          </button>
        </template>
      </div>
    </div>
  </div>
</template>
