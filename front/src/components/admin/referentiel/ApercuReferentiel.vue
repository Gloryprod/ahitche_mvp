<script setup lang="ts">
// Aperçu ligne par ligne d'un référentiel vérifié (simulation du serveur) : import collé dans Produits
// (bases/produits/ImportReferentiel.vue), grille de l'écran Référentiel (ReferentielView.vue) et import Markdown des
// fiches nutritionnelles (nutrition/ImportFichesMarkdown.vue).
import { ref, computed } from 'vue'
import { lignesAffichees, type ReponseReferentiel } from '@/services/importReferentiel'

// numeros : ligne du tableau collé ; nom : nom de la zone qui défile, lu par les lecteurs d'écran
const props = withDefaults(defineProps<{ apercu: ReponseReferentiel; numeros?: boolean; nom?: string }>(), { numeros: true, nom: 'Aperçu du référentiel' })
const masquerInchangees = ref(true)
const lignes = computed(() => lignesAffichees(props.apercu.lignes, masquerInchangees.value))

const libelleStatut = { creation: 'Création', modification: 'Modifiée', inchange: 'Inchangée', erreur: 'Erreur' }
const classeStatut = { creation: 'bg-savane/10 text-savane', modification: 'bg-foret/10 text-foret', inchange: 'bg-creme2 text-gris', erreur: 'bg-red-50 text-red-800' }
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id="referentiel-apercu-titre" class="font-bold text-noir text-sm">Aperçu</h3>
      <p class="text-[11px]" aria-live="polite">
        {{ apercu.message }}
        <span class="block sm:inline">
          {{ apercu.resume.modifications }} modifié(s) · {{ apercu.resume.creations }} créé(s) · {{ apercu.resume.inchanges }} inchangé(s)<span v-if="apercu.resume.erreurs" class="text-red-700 font-bold"> · {{ apercu.resume.erreurs }} en erreur</span>
        </span>
      </p>
    </div>
    <label class="inline-flex items-center gap-2 cursor-pointer text-[11px] font-semibold">
      <input v-model="masquerInchangees" type="checkbox" class="accent-foret" /> Masquer les lignes inchangées
    </label>

    <p v-if="!lignes.length" class="text-center py-4 text-gris">Toutes les lignes sont inchangées.</p>
    <div v-else v-defilable="nom" class="overflow-x-auto border border-creme2 rounded-xl">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-creme border-b border-creme2 text-[10px] font-bold uppercase tracking-wider text-gris">
            <!-- Statut et détail d'abord : ce qu'il faut corriger reste visible sur téléphone -->
            <th v-if="numeros" scope="col" class="py-2 px-3">Ligne</th>
            <th scope="col" class="py-2 px-3">Statut</th>
            <th scope="col" class="py-2 px-3">Détail</th>
            <th scope="col" class="py-2 px-3">Réf.</th>
            <th scope="col" class="py-2 px-3">Produit</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-creme2 text-noir">
          <tr v-for="l in lignes" :key="l.ligne" class="align-top">
            <td v-if="numeros" class="py-2 px-3 font-mono">{{ l.ligne }}</td>
            <td class="py-2 px-3"><span :class="[classeStatut[l.statut], 'px-2 py-0.5 rounded font-bold whitespace-nowrap']">{{ libelleStatut[l.statut] }}</span></td>
            <td class="py-2 px-3 min-w-[14rem]">
              <ul v-if="l.messages.length" class="space-y-0.5 text-red-800"><li v-for="(m, i) in l.messages" :key="i">{{ m }}</li></ul>
              <ul v-else-if="l.changements.length" class="space-y-0.5"><li v-for="(c, i) in l.changements" :key="i">{{ c }}</li></ul>
              <span v-else class="text-gris">—</span>
            </td>
            <td class="py-2 px-3 font-mono whitespace-nowrap">{{ l.reference || '—' }}</td>
            <td class="py-2 px-3 font-bold whitespace-nowrap">{{ l.produit || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
