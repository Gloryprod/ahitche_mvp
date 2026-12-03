<script setup lang="ts">
// Synthèse des packs (feuille 3 de l'Excel) : coût des matières, coût réel, prix calculé et marge réelle, recalculés
// avec les cellules saisies dans la grille et le prix de vente saisi ici. Le prix de vente s'enregistre par l'admin seul
// (PATCH /api/admin/referentiel/packs/:type/prix, journalisé) : c'est le prix affiché sur le site.
import { reactive, computed } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { libelleCourt } from '@/services/packs'
import { lireNombre, synthesePacks, texteNombre, type PackReferentiel, type ParametresReferentiel, type ProduitReferentiel } from '@/services/referentielCalcul'

const props = defineProps<{ produits: ProduitReferentiel[]; packs: PackReferentiel[]; parametres: ParametresReferentiel; estAdmin: boolean }>()

const toast = useToast()
const queryClient = useQueryClient()

// Prix de vente saisis (admin), par type de pack : la marge suit la saisie avant même l'enregistrement
const prixSaisis = reactive<Record<string, string>>({})
const enCours = reactive<Record<string, boolean>>({})

function lirePrix(pack: PackReferentiel) {
  const texte = prixSaisis[pack.type]
  if (texte === undefined) return { texte: texteNombre(pack.prixVente), valeur: pack.prixVente, erreur: undefined, modifie: false }
  const { valeur, erreur } = lireNombre(texte)
  return { texte, valeur, erreur: erreur ?? (valeur === null || valeur <= 0 ? 'Prix de vente positif attendu.' : undefined), modifie: valeur !== pack.prixVente }
}

const cartes = computed(() => {
  const prix = props.packs.map(lirePrix)
  const packs = props.packs.map((p, i) => (prix[i]!.modifie && !prix[i]!.erreur ? { ...p, prixVente: prix[i]!.valeur } : p))
  return synthesePacks(props.produits, packs, props.parametres).map((s, i) => ({ ...s, pack: props.packs[i]!, prix: prix[i]! }))
})

const fcfa = (n: number) => `${n.toLocaleString('fr-FR')} FCFA`
const pourcent = (n: number) => `${n.toLocaleString('fr-FR')} %`
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

async function enregistrerPrix(pack: PackReferentiel) {
  const { valeur, erreur, modifie } = lirePrix(pack)
  if (erreur || valeur === null || !modifie) return
  // Le prix de vente est celui de la vitrine : une faute de frappe partirait sur le site
  const { isConfirmed } = await Swal.fire({
    title: `Prix de ${pack.nom} : ${fcfa(valeur)} ?`,
    text: `Ancien prix : ${pack.prixVente ? fcfa(pack.prixVente) : 'à définir'}. Le site affichera le nouveau prix ; le changement est inscrit au journal.`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Enregistrer le prix',
    cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (!isConfirmed) return
  enCours[pack.type] = true
  try {
    const { data } = await api.patch(`/api/admin/referentiel/packs/${pack.type}/prix`, { prix: valeur })
    await queryClient.invalidateQueries({ queryKey: ['referentiel'] })
    queryClient.invalidateQueries({ queryKey: ['packDetails'] }) // Écran Formules
    delete prixSaisis[pack.type]
    toast.success(data.message || 'Prix de vente enregistré.')
  } catch (err) {
    toast.error(messageErreur(err, "Le prix de vente n'a pas pu être enregistré."))
  } finally {
    enCours[pack.type] = false
  }
}
</script>

<template>
  <section aria-labelledby="synthese-titre" class="bg-white rounded-2xl p-4 space-y-3">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="synthese-titre" class="font-display font-bold text-lg text-noir">Synthèse des packs</h2>
      <RouterLink to="/dashboard/admin/simulateurs" class="text-xs font-bold text-foret underline underline-offset-2 hover:text-savane">Simulation détaillée dans Simulateurs</RouterLink>
    </div>
    <p class="text-xs">
      Coût réel = matières × coefficient<template v-if="parametres.coefficient !== null"> ({{ texteNombre(parametres.coefficient) }})</template> ;
      prix calculé = coût réel ÷ (1 − marge cible<template v-if="parametres.margeCiblePct !== null"> de {{ pourcent(parametres.margeCiblePct) }}</template>).
      <template v-if="parametres.coefficient === null || parametres.margeCiblePct === null">
        {{ parametres.coefficient === null ? 'Coefficient' : 'Marge cible' }} à définir dans Simulateurs, onglet Paramètres.
      </template>
      Les valeurs suivent la saisie, avant l'enregistrement.
    </p>

    <ul class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
      <li v-for="c in cartes" :key="c.type" class="rounded-xl border border-creme2 p-3 space-y-2">
        <h3 class="font-bold text-noir flex flex-wrap items-center gap-2">
          {{ c.nom }}
          <span v-if="c.pack.bientotDisponible" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-creme2 text-gris">Bientôt</span>
          <span v-if="c.pack.statut === 'inactif'" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-creme2 text-gris">Inactif</span>
        </h3>
        <!-- Valeurs recalculées pendant la saisie : annoncées sans interrompre -->
        <dl class="text-xs space-y-1" aria-live="polite">
          <div class="flex justify-between gap-2">
            <dt>Matières</dt>
            <dd class="text-right text-noir font-semibold">
              <template v-if="!c.nbProduits">Aucun produit</template>
              <template v-else>{{ fcfa(c.coutMatieres) }}<span v-if="c.prixManquants" class="block font-bold text-red-700">incomplet ({{ pluriel(c.prixManquants, 'prix manquant') }})</span></template>
            </dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt>Coût réel</dt>
            <dd class="text-right text-noir font-semibold">{{ c.coutReel !== null ? fcfa(c.coutReel) : c.complet ? 'à définir' : '—' }}</dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt>Prix calculé</dt>
            <dd class="text-right text-noir font-semibold">{{ c.prixCalcule !== null ? fcfa(c.prixCalcule) : c.complet ? 'à définir' : '—' }}</dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt>Prix de vente</dt>
            <dd class="text-right text-noir font-semibold">{{ c.prixVente ? fcfa(c.prixVente) : 'à définir' }}</dd>
          </div>
          <div class="flex justify-between gap-2 pt-1 border-t border-creme2">
            <dt class="font-bold text-noir">Marge réelle</dt>
            <dd class="text-right font-bold" :class="c.margeReellePct !== null && c.margeReellePct < 0 ? 'text-red-700' : 'text-foret'">
              <template v-if="c.margeReellePct === null">—</template>
              <template v-else>{{ pourcent(c.margeReellePct) }}<span v-if="c.margeReellePct < 0"> · sous le coût</span></template>
            </dd>
          </div>
        </dl>

        <!-- Le serveur ne change le prix que d'un pack actif -->
        <form v-if="estAdmin && c.pack.statut === 'actif'" class="pt-2 border-t border-creme2 space-y-1" @submit.prevent="enregistrerPrix(c.pack)">
          <label :for="`prix-vente-${c.type}`" class="block text-[11px] font-bold text-noir">Prix de vente de {{ libelleCourt(c.nom) }} (FCFA par mois)</label>
          <div class="flex gap-2">
            <input
              :id="`prix-vente-${c.type}`" type="text" inputmode="numeric" autocomplete="off" :value="c.prix.texte"
              :aria-invalid="!!c.prix.erreur" :aria-describedby="c.prix.erreur ? `prix-vente-erreur-${c.type}` : undefined"
              class="min-w-0 flex-1 min-h-10 px-3 rounded-lg border text-sm text-right text-noir focus:outline-none focus-visible:ring-2 focus-visible:ring-foret"
              :class="c.prix.erreur ? 'border-red-500 bg-red-50' : c.prix.modifie ? 'border-or-deep bg-or/15' : 'border-creme2 bg-creme'"
              @input="prixSaisis[c.type] = ($event.target as HTMLInputElement).value"
            />
            <button
              type="submit" :disabled="!c.prix.modifie || !!c.prix.erreur || enCours[c.type]"
              class="cursor-pointer shrink-0 min-h-10 px-3 rounded-lg bg-foret text-white text-xs font-bold hover:bg-savane disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {{ enCours[c.type] ? 'Envoi…' : 'Enregistrer le prix' }}
            </button>
          </div>
          <p v-if="c.prix.erreur" :id="`prix-vente-erreur-${c.type}`" class="text-[11px] font-semibold text-red-700">{{ c.prix.erreur }}</p>
        </form>
      </li>
    </ul>
  </section>
</template>
