<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import { Apple, Search, X, Save, CheckCircle2, Info, TriangleAlert, Upload } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { normaliser } from '@/config/menuAdmin'
import { FAMILLES, SOURCES } from '@/config/nutrition'
import {
  aideUnite, controleEnergie, corpsFiche, etatProduit, ficheEnFormulaire, formaterNombre, nomFamille,
  type EtatFiche, type FormulaireFiche, type ProduitFiche, type ReponseFiches,
} from '@/services/reperesNutrition'
import NavigationNutrition from './NavigationNutrition.vue'

// Fiches nutritionnelles des produits vendus (P et V), saisies par la nutritionniste (lot 1 des repères alimentaires,
// docs-internes/nutrition/CONCEPT-suivi-nutritionnel.md, 4.2). Seules les fiches validées entrent dans les calculs ;
// tout enregistrement remet la fiche en brouillon (le serveur fait foi). Section nutrition : admin et nutritionniste.
// Import Markdown de plusieurs fiches : ImportFichesMarkdown.vue, chargé à l'ouverture du bloc.
const ImportFichesMarkdown = defineAsyncComponent(() => import('./ImportFichesMarkdown.vue'))

const toast = useToast()
const queryClient = useQueryClient()
const auth = useAuthStore()
const ecriture = computed(() => peutEcrire(auth.role.value, 'nutrition'))

const CLE = ['nutrition', 'fiches']
const { data, isLoading, isError } = useQuery({
  queryKey: CLE,
  queryFn: async (): Promise<ReponseFiches> => (await api.get('/api/admin/nutrition/fiches')).data,
})
const tous = computed(() => data.value?.produits ?? [])

// --- Liste : filtre par état et recherche ---
const ETATS: EtatFiche[] = ['À remplir', 'Brouillon', 'Validée']
const CLASSES_ETAT: Record<EtatFiche, string> = {
  'À remplir': 'bg-or/20 text-noir',
  'Brouillon': 'bg-creme2 text-gris',
  'Validée': 'bg-foret/10 text-foret',
}
const filtre = ref<'' | EtatFiche>('')
const recherche = ref('')
const produits = computed(() => {
  const mots = normaliser(recherche.value)
  return tous.value.filter(p => (!filtre.value || etatProduit(p) === filtre.value)
    && (!mots || normaliser(`${p.nom} ${p.reference ?? ''}`).includes(mots)))
})
const nombre = (e: EtatFiche) => tous.value.filter(p => etatProduit(p) === e).length

// --- Fiche ouverte ---
const ouvert = ref<string | null>(null)
const produit = computed(() => tous.value.find(p => p.produitId === ouvert.value) ?? null)
const formulaire = ref<FormulaireFiche | null>(null)
const titreFiche = ref<HTMLElement | null>(null)
const erreur = ref('')
const envoi = ref<'' | 'enregistrer' | 'valider'>('')

async function ouvrir(p: ProduitFiche) {
  ouvert.value = p.produitId
  formulaire.value = ficheEnFormulaire(p.fiche, p.unite)
  erreur.value = ''
  await nextTick()
  // Au téléphone, la fiche s'affiche sous la liste : on l'amène à l'écran
  if (window.innerWidth < 1024) titreFiche.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  titreFiche.value?.focus({ preventScroll: true })
}
function fermer() {
  ouvert.value = null
  formulaire.value = null
}
// Après un enregistrement : le formulaire reprend les valeurs du serveur
const recharger = async () => {
  await queryClient.invalidateQueries({ queryKey: CLE })
  if (produit.value) formulaire.value = ficheEnFormulaire(produit.value.fiche, produit.value.unite)
}

const modifie = computed(() => !!produit.value && !!formulaire.value
  && JSON.stringify(corpsFiche(formulaire.value)) !== JSON.stringify(corpsFiche(ficheEnFormulaire(produit.value.fiche, produit.value.unite))))
const peutEnregistrer = computed(() => ecriture.value && !envoi.value && (!produit.value?.fiche || modifie.value))
const peutValider = computed(() => ecriture.value && !envoi.value && produit.value?.fiche?.etat === 'Brouillon' && !modifie.value)
const energie = computed(() => (formulaire.value ? controleEnergie(formulaire.value.pour100g) : null))
const noteExigee = computed(() => formulaire.value?.source.base === 'Autre')

const validation = computed(() => {
  const f = produit.value?.fiche
  if (f?.etat !== 'Validée') return ''
  return `Validée${f.valideLe ? ` le ${new Date(f.valideLe).toLocaleDateString('fr-FR')}` : ''}.`
})

async function enregistrer() {
  if (!produit.value || !formulaire.value || !peutEnregistrer.value) return
  envoi.value = 'enregistrer'
  erreur.value = ''
  try {
    const { data: r } = await api.put(`/api/admin/nutrition/fiches/${produit.value.produitId}`, corpsFiche(formulaire.value))
    toast.success(r?.message || 'Fiche enregistrée en brouillon.')
    await recharger()
  } catch (err) {
    erreur.value = messageErreur(err, 'Enregistrement impossible. Réessayez.')
  } finally {
    envoi.value = ''
  }
}

async function valider() {
  if (!produit.value || !peutValider.value) return
  envoi.value = 'valider'
  erreur.value = ''
  try {
    const { data: r } = await api.post(`/api/admin/nutrition/fiches/${produit.value.produitId}/validation`)
    toast.success(r?.message || 'Fiche validée.')
    await recharger()
  } catch (err) {
    erreur.value = messageErreur(err, 'Validation impossible. Réessayez.') // 400 : « Fiche incomplète : énergie, … »
  } finally {
    envoi.value = ''
  }
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
const etiquette = 'block text-xs font-bold text-noir'

// --- Import Markdown : la liste, le compteur et la fiche ouverte reprennent les valeurs du serveur ---
const importOuvert = ref(false)
async function fichesImportees(message: string) {
  importOuvert.value = false
  toast.success(message || 'Fiches enregistrées.')
  // Une saisie non enregistrée dans la fiche ouverte est gardée
  if (modifie.value) await queryClient.invalidateQueries({ queryKey: CLE })
  else await recharger()
}

const VALEURS_100G = [
  { cle: 'energieKcal', nom: 'Énergie', unite: 'kcal', max: 900 },
  { cle: 'proteinesG', nom: 'Protéines', unite: 'g', max: 100 },
  { cle: 'lipidesG', nom: 'Lipides', unite: 'g', max: 100 },
  { cle: 'glucidesG', nom: 'Glucides', unite: 'g', max: 100 },
] as const
</script>

<template>
  <div class="space-y-4 text-sm text-noir">
    <div class="bg-white p-4 rounded-2xl space-y-2">
      <h1 class="font-display font-bold text-xl flex items-center gap-2"><Apple class="w-5 h-5 text-foret" aria-hidden="true" /> Valeurs nutritionnelles</h1>
      <p class="text-xs text-gris">
        Une fiche par produit vendu : famille d'aliments, poids d'une unité, valeurs pour 100 g et source. Seules les fiches validées entrent dans les repères.
        <template v-if="!ecriture"> Lecture seule.</template>
      </p>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p v-if="data" class="text-sm"><strong class="font-display text-lg text-foret">{{ data.compteur.validees }}/{{ data.compteur.total }}</strong> fiches validées</p>
        <button v-if="ecriture && data" type="button" :aria-expanded="importOuvert" aria-controls="import-fiches" @click="importOuvert = !importOuvert"
          class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-4 rounded-xl border border-creme2 bg-white text-xs font-bold text-noir hover:bg-creme">
          <Upload class="w-4 h-4" aria-hidden="true" /> Importer un fichier Markdown
        </button>
      </div>
      <p class="text-xs text-gris flex items-start gap-1.5"><Info class="w-3.5 h-3.5 shrink-0 mt-0.5 text-savane" aria-hidden="true" /> La table de composition des aliments d'Afrique de l'Ouest (FAO/INFOODS) n'est pas proposée : sa licence est non commerciale, il faut d'abord l'accord de la FAO.</p>
    </div>

    <NavigationNutrition />

    <ImportFichesMarkdown v-if="ecriture && data && importOuvert" :produits="tous" @fermer="importOuvert = false" @importe="fichesImportees" />

    <p v-if="isLoading" class="bg-white rounded-2xl p-6 text-center text-gris">Chargement des produits…</p>
    <p v-else-if="isError" role="alert" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center">La liste des produits n'a pas pu être chargée.</p>

    <div v-else class="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
      <!-- Liste -->
      <div class="lg:col-span-2 space-y-3 min-w-0">
        <div class="relative">
          <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gris" aria-hidden="true" />
          <input v-model="recherche" type="search" aria-label="Rechercher un produit" placeholder="Nom ou référence" class="w-full min-h-11 pl-9 pr-4 bg-white border border-creme2 rounded-xl text-sm" />
        </div>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Filtrer par état">
          <button v-for="e in (['', ...ETATS] as const)" :key="e" type="button" :aria-pressed="filtre === e" @click="filtre = e"
            :class="['cursor-pointer min-h-11 px-3 rounded-full text-xs font-bold border', filtre === e ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2']">
            {{ e || 'Toutes' }}<template v-if="e"> ({{ nombre(e) }})</template>
          </button>
        </div>

        <p v-if="!produits.length" class="bg-white rounded-2xl p-6 text-center text-gris text-xs border border-dashed border-creme2">Aucun produit{{ filtre ? ` « ${filtre.toLowerCase()} »` : '' }}{{ recherche ? ' pour cette recherche' : '' }}.</p>
        <ul v-else class="space-y-2">
          <li v-for="p in produits" :key="p.produitId">
            <button type="button" @click="ouvrir(p)" :aria-current="ouvert === p.produitId ? 'true' : undefined"
              :class="['cursor-pointer w-full text-left bg-white rounded-2xl border p-3 space-y-1', ouvert === p.produitId ? 'border-foret ring-2 ring-foret/15' : 'border-creme2']">
              <span class="flex items-start justify-between gap-2">
                <span class="font-bold min-w-0">{{ p.nom }}</span>
                <span :class="['shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold', CLASSES_ETAT[etatProduit(p)]]">{{ etatProduit(p) }}</span>
              </span>
              <span class="block text-xs text-gris">
                {{ [p.reference, p.unite].filter(Boolean).join(' · ') }}
                · {{ nomFamille(p.fiche?.famille ?? null) || 'famille à choisir' }}
                <template v-if="p.fiche?.source?.base"> · {{ p.fiche.source.base }}</template>
                <template v-if="p.fiche?.horsCalcul"> · hors calcul</template>
              </span>
            </button>
          </li>
        </ul>
      </div>

      <!-- Fiche -->
      <form v-if="produit && formulaire" class="lg:col-span-3 bg-white rounded-2xl border border-creme2 p-4 space-y-5 min-w-0" novalidate aria-labelledby="titre-fiche" @submit.prevent="enregistrer">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 id="titre-fiche" ref="titreFiche" tabindex="-1" class="scroll-mt-20 font-bold text-base outline-none">{{ produit.nom }}</h2>
            <p class="text-xs text-gris">{{ [produit.reference, `unité : ${produit.unite}`].filter(Boolean).join(' · ') }} · {{ etatProduit(produit) }}</p>
          </div>
          <button type="button" @click="fermer" class="cursor-pointer shrink-0 p-2.5 rounded-xl bg-creme" aria-label="Fermer la fiche"><X class="w-4 h-4" aria-hidden="true" /></button>
        </div>
        <p v-if="validation" class="text-xs p-2.5 rounded-xl bg-foret/10 text-foret font-semibold">{{ validation }} L'enregistrer la remet en brouillon jusqu'à une nouvelle validation.</p>

        <fieldset :disabled="!ecriture" class="space-y-5 min-w-0">
          <legend class="sr-only">Fiche nutritionnelle de {{ produit.nom }}</legend>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="sm:col-span-3">
              <label for="fiche-famille" :class="etiquette">Famille d'aliments</label>
              <select id="fiche-famille" v-model="formulaire.famille" :class="champ">
                <option value="">À choisir</option>
                <option v-for="f in FAMILLES" :key="f.code" :value="f.code">{{ f.nom }}</option>
              </select>
              <p class="mt-1 text-xs text-gris">12 familles d'aliments, d'après la classification de la FAO.</p>
            </div>
            <div class="sm:col-span-2">
              <label for="fiche-poids" :class="etiquette">Poids d'une unité (g)</label>
              <input id="fiche-poids" v-model.number="formulaire.poidsUniteG" type="number" inputmode="decimal" step="any" min="0" max="100000" :class="champ" aria-describedby="aide-poids" />
              <p id="aide-poids" class="mt-1 text-xs text-gris">{{ aideUnite(produit.unite) }}</p>
            </div>
            <div>
              <label for="fiche-part" :class="etiquette">Part comestible (%)</label>
              <input id="fiche-part" v-model.number="formulaire.partComestiblePct" type="number" inputmode="decimal" step="any" min="1" max="100" :class="champ" aria-describedby="aide-part" />
              <p id="aide-part" class="mt-1 text-xs text-gris">100 si tout se mange.</p>
            </div>
          </div>

          <fieldset class="space-y-2 min-w-0">
            <legend :class="etiquette">Pour 100 g comestibles</legend>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div v-for="v in VALEURS_100G" :key="v.cle" class="min-w-0">
                <label :for="`fiche-${v.cle}`" class="block text-xs text-gris">{{ v.nom }} ({{ v.unite }})</label>
                <input :id="`fiche-${v.cle}`" v-model.number="formulaire.pour100g[v.cle]" type="number" inputmode="decimal" step="any" min="0" :max="v.max" :class="champ" />
              </div>
            </div>
            <p v-if="energie?.incoherente" role="status" class="flex items-start gap-1.5 text-xs p-2.5 rounded-xl bg-or/15 text-noir">
              <TriangleAlert class="w-4 h-4 shrink-0 text-or-deep" aria-hidden="true" />
              <span>L'énergie saisie s'écarte de plus de 15 % du calcul protéines × 4 + lipides × 9 + glucides × 4 ({{ formaterNombre(energie.calculeeKcal, 1) }} kcal). Vérifiez la source ; l'enregistrement reste possible.</span>
            </p>
          </fieldset>

          <fieldset class="space-y-3 min-w-0">
            <legend :class="etiquette">Source des valeurs</legend>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="fiche-source" class="block text-xs text-gris">Base de données</label>
                <select id="fiche-source" v-model="formulaire.source.base" :class="champ">
                  <option value="">À choisir</option>
                  <option v-for="s in SOURCES" :key="s" :value="s">{{ s }}</option>
                </select>
              </div>
              <div>
                <label for="fiche-code" class="block text-xs text-gris">Code de l'aliment</label>
                <input id="fiche-code" v-model="formulaire.source.code" type="text" maxlength="60" autocomplete="off" placeholder="Ex. FDC 169756" :class="champ" />
              </div>
            </div>
            <div>
              <label for="fiche-note" class="block text-xs text-gris">Note{{ noteExigee ? ' (obligatoire pour « Autre »)' : '' }}</label>
              <textarea id="fiche-note" v-model="formulaire.source.note" rows="2" maxlength="300" :required="noteExigee" :class="[champ, 'resize-y']" aria-describedby="aide-note"></textarea>
              <p id="aide-note" class="mt-1 text-xs text-gris flex justify-between gap-2"><span>D'où viennent les valeurs, et leur date.</span><span class="shrink-0">{{ formulaire.source.note.length }}/300</span></p>
            </div>
          </fieldset>

          <label for="fiche-hors-calcul" class="flex items-start gap-3 min-h-11 p-3 rounded-xl border cursor-pointer" :class="formulaire.horsCalcul ? 'border-foret bg-foret/5' : 'border-creme2'">
            <input id="fiche-hors-calcul" v-model="formulaire.horsCalcul" type="checkbox" class="mt-0.5 w-5 h-5 accent-foret shrink-0" />
            <span><strong>Hors calcul</strong><span class="block text-xs text-gris">Produit qui pourrait renseigner sur la santé d'un client (lait infantile, produit de régime…). Il n'entre dans aucun repère ; seule la famille est exigée pour valider la fiche.</span></span>
          </label>
        </fieldset>

        <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>

        <div v-if="ecriture" class="pt-3 border-t border-creme2 flex flex-col sm:flex-row gap-2">
          <button type="submit" :disabled="!peutEnregistrer" class="cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane disabled:opacity-60 disabled:cursor-not-allowed">
            <Save class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'enregistrer' ? 'Enregistrement…' : 'Enregistrer' }}
          </button>
          <button type="button" :disabled="!peutValider" @click="valider" class="cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-5 rounded-xl border border-foret text-foret text-sm font-bold hover:bg-foret/5 disabled:opacity-60 disabled:cursor-not-allowed">
            <CheckCircle2 class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'valider' ? 'Validation…' : 'Valider la fiche' }}
          </button>
        </div>
        <p v-if="ecriture && modifie && produit.fiche" class="text-xs text-gris">Enregistrez d'abord vos changements, puis validez la fiche.</p>
      </form>
      <p v-else class="hidden lg:block lg:col-span-3 bg-white rounded-2xl p-6 text-center text-gris text-xs border border-dashed border-creme2">Choisissez un produit pour ouvrir sa fiche.</p>
    </div>
  </div>
</template>
