<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useQuery, useMutation, useQueryClient, type QueryFunctionContext } from '@tanstack/vue-query'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire, peutLire } from '@/config/roles'
import { Layers, ShoppingBag, CheckCircle, ShieldAlert, Save, Loader2, Plus, AlertCircle, Info, X, PenLine } from 'lucide-vue-next'
import type { Formule, ProductItem } from '@/type'
import { usePacks } from '@/composables/usePacks'
import { libelleCourt, textesManquants, type CopieQuantites, type Pack } from '@/services/packs'
import { messageErreur } from '@/services/erreurs'
import { SLUGS_VITRINE } from '@/config/formules'
import CreerPack from './CreerPack.vue'
import TextesCarte from './TextesCarte.vue'

interface PackDetailsResponse {
  formule: Formule;
  itemCount: number;
  items: ProductItem[];
  prixCalcule: number; // Coût des matières aux prix du catalogue (le prix de vente reste formule.prixActuel)
  prixManquants: number; // Produits dont le prix est à renseigner : coût incomplet
}

const queryClient = useQueryClient()

// Onglets : un par pack de la base (GET /api/admin/packs), dans l'ordre de l'admin
const { packs } = usePacks()
const activePack = ref('essentiel')

// Créer un pack : admin seulement (le serveur refuse aussi les autres rôles). Le message reste jusqu'à sa fermeture :
// il mène au Référentiel, filtré sur le nouveau pack, pour ajuster les quantités copiées ou composer le pack vide.
const formCreation = ref(false)
const creation = ref<{ type: string; message: string; copie: CopieQuantites | null } | null>(null)
function packCree(pack: Pack, message: string, copie: CopieQuantites | null) {
  formCreation.value = false
  activePack.value = pack.type
  creation.value = { type: pack.type, message, copie }
}

// Champ pour le prix général fixé par l'admin
const customPrice = ref<number | null>(null)
const saveSuccess = ref(false)

// --- TANSTACK QUERY (GET) ---
const fetchPackDetails = async ({ queryKey }: QueryFunctionContext): Promise<PackDetailsResponse> => {
  const packType = String(queryKey[1]) // queryKey : ['packDetails', type de pack]
  const response = await api.get(`/api/admin/formulas/${packType}`)
  return response.data
}

const { data, isLoading, isError, error } = useQuery({
  queryKey: ['packDetails', activePack],
  queryFn: fetchPackDetails,
})

// Synchroniser le prix personnalisé lorsque les données du pack sont chargées ou changent
watch(data, (newData) => {
  if (newData?.formule) {
    // Si la formule a un prix fixé personnalisé, on l'utilise, sinon le prix généré
    customPrice.value = newData.formule.prixCommercial ?? newData.formule.prixActuel ?? null
  }
}, { immediate: true })

// Reset le message de succès au changement d'onglet
watch(activePack, () => {
  saveSuccess.value = false
  cycleEnregistre.value = false
  disponibiliteMutation.reset() // Un refus d'ouverture concerne le pack qu'on quitte
  textesOuverts.value = false
  messageCarte.value = ''
})

// --- CYCLE DE RELANCE (admin seulement, comme côté serveur) ---
// Jours entre la livraison et la relance du client (alerte à J-5 au tableau de bord)
const authStore = useAuthStore()
const peutModifierCycle = computed(() => peutEcrire(authStore.role.value, 'donneesBase'))
const estAdmin = computed(() => authStore.role.value === 'admin')
const CYCLES_COURANTS = [
  { jours: 7, libelle: 'Semaine (7 j)' },
  { jours: 14, libelle: '2 semaines (14 j)' },
  { jours: 30, libelle: 'Mois (30 j)' },
]
const cycleSaisi = ref<number | null>(null)
const cycleEnregistre = ref(false)
const cycleValide = computed(() => Number.isInteger(cycleSaisi.value) && (cycleSaisi.value as number) >= 1 && (cycleSaisi.value as number) <= 365)

watch(data, (newData) => {
  if (newData?.formule) cycleSaisi.value = newData.formule.cycleJours ?? null
}, { immediate: true })

const updateCycleMutation = useMutation({
  mutationFn: async (jours: number) => {
    const response = await api.patch(`/api/admin/formulas/${activePack.value}/cycle`, { cycleJours: jours })
    return response.data
  },
  onSuccess: () => {
    // Cet onglet et le tableau de bord (relances) lisent le cycle dans le même cache
    queryClient.invalidateQueries({ queryKey: ['packDetails'] })
    cycleEnregistre.value = true
    setTimeout(() => {
      cycleEnregistre.value = false
    }, 3000)
  }
})
const erreurCycle = computed(() => {
  const erreur = updateCycleMutation.error.value as { response?: { data?: { message?: string } } } | null
  return erreur ? (erreur.response?.data?.message || "Erreur lors de l'enregistrement du cycle.") : ''
})

const enregistrerCycle = () => {
  if (cycleValide.value) updateCycleMutation.mutate(cycleSaisi.value as number)
}

// Ouverture à la commande (admin) : un pack « bientôt disponible » n'est pas commandable et n'a pas de carte sur l'accueil
const disponibiliteMutation = useMutation({
  mutationFn: async (bientotDisponible: boolean) =>
    (await api.patch(`/api/admin/formulas/${activePack.value}/disponibilite`, { bientotDisponible })).data,
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: ['packDetails'] })
    queryClient.invalidateQueries({ queryKey: ['packs'] })
  }
})
// 409 si le prix de vente ou les produits manquent : le message du serveur liste ce qui manque
const erreurDisponibilite = computed(() => (disponibiliteMutation.error.value ? messageErreur(disponibiliteMutation.error.value, 'Erreur lors du changement de disponibilité.') : ''))

// « Prêt à ouvrir » d'un pack bientôt disponible : prix de vente et produits exigés, carte du site pour information ;
// état de la carte du site de chaque pack (`carteSite`, absent d'une ancienne API : seule la ligne « Prêt à ouvrir » reste).
// Clé sous ['packDetails', pack] : rafraîchie avec le prix enregistré ici, l'ouverture et le Référentiel.
type EtatCarteSite = 'publiee' | 'automatique' | 'masquee' | 'incomplete' | 'fermee'
interface Preparation {
  prixVente: number | null; nbProduits: number; carteSiteVisible: boolean | null; ouvert: boolean
  carteSite?: EtatCarteSite; champsManquants?: string[]
}
const { data: preparation, isError: erreurPreparation } = useQuery({
  queryKey: ['packDetails', activePack, 'preparation'],
  queryFn: async () => (await api.get<Preparation>(`/api/admin/formulas/${activePack.value}/preparation`)).data,
  enabled: computed(() => !!data.value?.formule),
})
const ETATS_CARTE_SITE: Record<Exclude<EtatCarteSite, 'incomplete'>, string> = {
  automatique: 'affichée automatiquement',
  publiee: 'réglée dans Site public',
  masquee: 'masquée dans Site public',
  fermee: 'pas de carte tant que le pack n\'est pas ouvert à la commande',
}
// '' : état inconnu (ancienne API), la ligne n'est pas affichée
const carteSite = computed(() => {
  const p = preparation.value
  if (p?.carteSite === 'incomplete') return `n'apparaît pas : il manque ${textesManquants(p.champsManquants ?? [])}`
  return (p?.carteSite && ETATS_CARTE_SITE[p.carteSite]) || ''
})
const carteAffichee = computed(() => preparation.value?.carteSite === 'automatique' || preparation.value?.carteSite === 'publiee')
const peutVoirSite = computed(() => peutLire(authStore.role.value, 'site'))

// « Textes de la carte » (admin) : pack créé dans l'admin, sans carte réglée dans Site public. Les trois cartes du code
// et les cartes publiées se règlent dans Site public (lien ci-dessus).
const textesOuverts = ref(false)
const messageCarte = ref('')
const textesModifiables = computed(() => estAdmin.value && !!data.value?.formule && !SLUGS_VITRINE.includes(`ahi-${activePack.value}`)
  && ['automatique', 'incomplete', 'fermee'].includes(preparation.value?.carteSite ?? ''))
function carteEnregistree(message: string) {
  textesOuverts.value = false
  messageCarte.value = message
}
const pretAOuvrir = computed(() => !!preparation.value && preparation.value.prixVente !== null && preparation.value.nbProduits > 0)
// Liste illisible (erreur) : le bouton reste possible, le serveur refuse lui-même un pack incomplet
const ouvertureBloquee = computed(() => !!data.value?.formule?.bientotDisponible && !erreurPreparation.value && !pretAOuvrir.value)

const libelleCycle = (jours?: number | null) => {
  if (!jours) return 'à renseigner'
  if (jours === 30) return 'chaque mois'
  if (jours === 7) return 'chaque semaine'
  if (jours === 14) return 'toutes les 2 semaines'
  return `tous les ${jours} jours`
}

// --- TANSTACK MUTATION (UPDATE PRIX) ---
const updatePriceMutation = useMutation({
  mutationFn: async (price: number) => {
    const response = await api.patch(`/api/admin/formulas/${activePack.value}/price`, {
      prixFixe: price
    })
    return response.data
  },
  onSuccess: () => {
    // Invalider le cache pour rafraîchir les données
    queryClient.invalidateQueries({ queryKey: ['packDetails', activePack] })
    saveSuccess.value = true
    setTimeout(() => {
      saveSuccess.value = false
    }, 3000)
  }
})

const handleSavePrice = () => {
  if (customPrice.value !== null && customPrice.value >= 0) {
    updatePriceMutation.mutate(customPrice.value)
  }
}

// 2. Couleurs des packs du référentiel (synthèse et onglet choisi) ; repli neutre de la charte pour un pack créé ensuite
const COULEURS_SYNTHESE: Record<string, string> = {
  essentiel: 'border-gris bg-creme text-noir',
  equilibre: 'border-foret bg-foret/10 text-foret',
  confort: 'border-savane bg-amber-50 text-savane',
  reserve: 'border-indigo-600 bg-indigo-50 text-indigo-700',
  fraicheur: 'border-rose-500 bg-rose-50 text-rose-700',
}
const getPackColorClass = (pack: string) => COULEURS_SYNTHESE[pack] ?? 'border-gris-lt bg-creme text-noir'
const COULEURS_ONGLET: Record<string, string> = {
  essentiel: 'bg-white text-noir',
  equilibre: 'bg-foret text-white',
  confort: 'bg-savane text-white',
  reserve: 'bg-indigo-600 text-white',
  fraicheur: 'bg-rose-500 text-white',
}
const classeOnglet = (pack: string) => activePack.value === pack
  ? `${COULEURS_ONGLET[pack] ?? 'bg-gris text-white'} shadow-xs font-bold`
  : 'text-gris hover:text-noir'

// 3. Texte dynamique pour la période couverte
// Logique de commande et cycle : lus dans la formule (référentiel packs v4)
const getPeriodText = computed(() => {
  const f = data.value?.formule
  if (!f) return ''
  return `${f.logiqueCommande || 'à renseigner'} · cycle : ${libelleCycle(f.cycleJours)}`
})
</script>

<template>
  <div class="space-y-6 animate-fadeIn text-xs font-medium text-gris">
    
    <div class="bg-white p-4 rounded-2xl flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-creme2 pb-4">
      <div>
        <h1 class="font-display font-bold text-xl text-noir">Formules et prix</h1>
        <p class="text-gris text-[11px] mt-0.5">Vue d'ensemble et simulation des dots mensuelles et commandes libres</p>
      </div>
      
      <div class="flex flex-wrap items-center gap-2 self-start xl:self-center">
        <!-- Sélecteur d'onglets : un par pack -->
        <div v-onglets role="tablist" aria-label="Packs" class="flex flex-wrap bg-creme rounded-xl border border-creme2">
          <button
            v-for="p in packs" :key="p.type" type="button" role="tab" :aria-selected="activePack === p.type"
            @click="activePack = p.type"
            :class="[classeOnglet(p.type), 'px-3 py-2 rounded-lg transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-foret']"
          >
            {{ libelleCourt(p.nom) }}
          </button>
        </div>
        <button
          v-if="estAdmin" type="button" @click="formCreation = !formCreation" :aria-expanded="formCreation"
          class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 bg-foret text-white text-xs font-bold rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foret"
        >
          <Plus class="w-3.5 h-3.5" /> Créer un pack
        </button>
      </div>
    </div>

    <CreerPack v-if="estAdmin && formCreation" @fermer="formCreation = false" @cree="packCree" />
    <div v-if="creation" role="status" class="p-3 rounded-xl border bg-foret/10 text-foret border-foret/20 text-xs font-semibold flex items-start gap-2">
      <p class="flex-1">
        {{ creation.message }}
        <span class="block mt-1 text-noir font-normal">
          <template v-if="creation.copie">{{ creation.copie.nombre }} produit{{ creation.copie.nombre > 1 ? 's' : '' }} copié{{ creation.copie.nombre > 1 ? 's' : '' }} depuis {{ creation.copie.depuis }} : </template>
          <template v-else>Pack vide : </template>
          <RouterLink :to="`/dashboard/admin/referentiel?pack=${creation.type}`" class="font-bold text-foret underline hover:text-savane">{{ creation.copie ? 'ajustez-les dans le Référentiel' : 'composez-le dans le Référentiel' }}</RouterLink>.
        </span>
      </p>
      <button type="button" @click="creation = null" aria-label="Fermer le message" class="cursor-pointer p-1 rounded-lg hover:bg-foret/10 text-foret"><X class="w-3.5 h-3.5" aria-hidden="true" /></button>
    </div>

    <div v-if="isLoading" class="text-sm font-medium text-gris p-12 text-center bg-white rounded-2xl border">
      Génération de la formule {{ activePack }} en cours...
    </div>
    
    <div v-else-if="isError" class="p-4 bg-red-50 text-red-700 text-sm rounded-xl border flex items-center gap-2">
      <ShieldAlert class="w-4 h-4 text-red-700" />
      <span>Erreur lors du chargement de la formule : {{ error?.message }}</span>
    </div>

    <div v-else class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      
      <!-- Table de composition -->
      <div class="lg:col-span-2 bg-white rounded-2xl border border-creme2 shadow-3xs overflow-hidden p-4">
        <h3 class="font-bold text-noir text-sm mb-3 flex items-center gap-2">
          <Layers class="w-4 h-4 text-gris" /> Composition de la dotation commerciale
        </h3>
        
        <div v-defilable="'Composition du pack'" class="overflow-x-auto">
          <table class="w-full text-left border-collapse min-w-137.5">
            <thead>
              <tr class="bg-creme/70 border-b border-creme2 text-[10px] font-bold uppercase tracking-wider text-gris">
                <th class="py-3 px-4">Produit</th>
                <th class="py-3 px-4">Catégorie</th>
                <th class="py-3 px-4">Règle (libellé)</th>
                <th class="py-3 px-4 text-right">Quantité Pack</th>
                <th class="py-3 px-4 text-right">Sous-total Prix</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-creme2 text-noir">
              <tr v-for="item in data?.items" :key="item.productId" class="hover:bg-creme/30 transition-colors">
                <td class="py-3 px-4 font-bold">
                  <span v-if="item.reference" class="font-mono text-gris mr-1">{{ item.reference }}</span>{{ item.name }}
                  <!-- Produit variable (V) entré dans ce pack : il reste aussi vendu à part -->
                  <span v-if="item.type === 'extra'" class="text-[9px] font-semibold text-savane px-1.5 bg-savane/10 rounded border border-savane/20 ml-1">variable</span>
                  <span v-if="item.indisponible" class="text-[9px] font-semibold text-red-700 px-1.5 bg-red-50 rounded border border-red-100 ml-1">Indisponible</span>
                  <span v-if="item.commentaire" class="block text-[10px] font-normal text-gris">{{ item.commentaire }}</span>
                </td>
                <td class="py-3 px-4">
                  <span class="px-2 py-0.5 bg-creme2 rounded-md text-[10px] text-gris">{{ item.category }}</span>
                </td>
                <td class="py-3 px-4 text-gris italic">{{ item.regle || '—' }}</td>
                <td class="py-3 px-4 text-right font-bold text-noir">
                  {{ item.quantity }} {{ item.unit }}
                </td>
                <td class="py-3 px-4 text-right font-mono text-noir font-semibold">
                  <span v-if="item.totalPrice === null" class="text-amber-800">prix à renseigner</span>
                  <span v-else>{{ item.totalPrice.toLocaleString('fr-FR') }} F</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Colonne Synthèse & Prix Général Admin -->
      <div class="space-y-6">
        
        <div :class="[getPackColorClass(activePack), 'p-5 rounded-2xl border shadow-sm space-y-4 transition-all']">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-bold uppercase tracking-widest opacity-80">Synthèse Formule ({{ activePack }})</span>
            <ShoppingBag class="w-4 h-4 opacity-70" />
          </div>
          
          <!-- Prix système généré -->
          <div>
            <span class="text-[10px] block font-bold">COÛT DES MATIÈRES (PRIX DU CATALOGUE)</span>
            <h2 class="text-2xl font-black tracking-tight font-mono">
              {{ data?.prixCalcule?.toLocaleString('fr-FR') }} <span class="text-sm font-bold">FCFA</span>
            </h2>
            <p v-if="data?.prixManquants" class="text-[10px] font-bold text-amber-800">Coût incomplet : {{ data.prixManquants }} produit(s) sans prix</p>
            <p class="text-[10px] mt-1">Prix de vente : <strong>{{ data?.formule?.prixCommercial ?? data?.formule?.prixActuel ?? 'à définir' }}</strong><span v-if="(data?.formule?.prixCommercial ?? data?.formule?.prixActuel) !== null && (data?.formule?.prixCommercial ?? data?.formule?.prixActuel) !== undefined"> FCFA</span></p>
          </div>

          <!-- NOUVEAU : Champ d'édition du Prix Général par l'Admin -->
          <div class="border-t border-black/10 pt-3 space-y-2">
            <label class="text-[10px] font-bold uppercase block opacity-80">
              Prix Général Fixé (Commercial)
            </label>
            
            <div class="flex items-center gap-2">
              <div class="relative flex-1">
                <input 
                  v-model.number="customPrice"
                  type="number"
                  aria-label="Prix de vente fixé (FCFA)"
                  placeholder="Ex: 22500"
                  class="w-full bg-white border border-creme2 focus:border-noir text-noir font-mono font-bold text-sm rounded-xl px-3 py-2 pr-12 outline-none transition-all shadow-2xs"
                />
                <span class="absolute right-3 top-2.5 text-[10px] font-bold text-gris">FCFA</span>
              </div>
              
              <button 
                @click="handleSavePrice"
                :disabled="updatePriceMutation.isPending.value"
                class="bg-noir hover:bg-noir/85 text-white font-bold px-3 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                <Loader2 v-if="updatePriceMutation.isPending.value" class="w-3.5 h-3.5 animate-spin" />
                <Save v-else class="w-3.5 h-3.5" />
                <span>Enregistrer</span>
              </button>
            </div>

            <!-- Messages de retour -->
            <p v-if="saveSuccess" class="text-[10px] font-bold text-savane flex items-center gap-1 mt-1">
              <CheckCircle class="w-3 h-3" /> Prix enregistré en base avec succès !
            </p>
            <p v-if="updatePriceMutation.isError.value" class="text-[10px] font-bold text-red-600 mt-1">
              Erreur lors de l'enregistrement.
            </p>
          </div>

          <!-- Cycle de relance : réglé par l'admin, lu par le tableau de bord pour les relances -->
          <div class="border-t border-black/10 pt-3 space-y-2">
            <template v-if="peutModifierCycle">
              <label for="cycle-relance" class="text-[10px] font-bold uppercase block opacity-80">
                Cycle de relance
              </label>
              <div class="flex items-center gap-2">
                <div class="relative flex-1">
                  <input
                    id="cycle-relance"
                    v-model.number="cycleSaisi"
                    type="number"
                    min="1"
                    max="365"
                    step="1"
                    inputmode="numeric"
                    aria-describedby="cycle-aide"
                    class="w-full bg-white border border-gris-lt focus:border-noir text-noir font-mono font-bold text-sm rounded-xl px-3 py-2 pr-14 outline-none transition-all shadow-2xs"
                  />
                  <span class="absolute right-3 top-2.5 text-[10px] font-bold text-gris">jours</span>
                </div>
                <button
                  type="button"
                  @click="enregistrerCycle"
                  :disabled="!cycleValide || updateCycleMutation.isPending.value"
                  class="bg-noir hover:bg-noir/85 text-white font-bold px-3 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  <Loader2 v-if="updateCycleMutation.isPending.value" class="w-3.5 h-3.5 animate-spin" />
                  <Save v-else class="w-3.5 h-3.5" />
                  <span>Enregistrer</span>
                </button>
              </div>

              <div class="flex flex-wrap gap-1.5" role="group" aria-label="Cycles courants">
                <button
                  v-for="c in CYCLES_COURANTS"
                  :key="c.jours"
                  type="button"
                  @click="cycleSaisi = c.jours"
                  :aria-pressed="cycleSaisi === c.jours"
                  :class="[cycleSaisi === c.jours ? 'bg-noir text-white border-noir' : 'bg-white text-noir border-gris-lt hover:border-noir', 'px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-all cursor-pointer']"
                >
                  {{ c.libelle }}
                </button>
              </div>

              <p id="cycle-aide" class="text-[10px] opacity-80 leading-relaxed">
                Délai entre la livraison et la relance du client, avec une alerte 5 jours avant au tableau de bord.
                Les textes du site (« par mois ») ne changent pas.
              </p>
              <p v-if="!cycleValide && cycleSaisi !== null" class="text-[10px] font-bold text-red-600">
                Un nombre entier de jours, entre 1 et 365.
              </p>
              <p v-if="cycleEnregistre" class="text-[10px] font-bold text-foret flex items-center gap-1">
                <CheckCircle class="w-3 h-3" /> Cycle enregistré : relance {{ libelleCycle(data?.formule?.cycleJours) }}.
              </p>
              <p v-if="erreurCycle" class="text-[10px] font-bold text-red-600">{{ erreurCycle }}</p>
            </template>

            <template v-else>
              <span class="text-[10px] font-bold uppercase block opacity-80">Cycle de relance</span>
              <p class="text-[11px]">Relance {{ libelleCycle(data?.formule?.cycleJours) }}</p>
            </template>
          </div>

          <!-- Commande : ouvrir le pack, ou le repasser « bientôt disponible » (admin) -->
          <div v-if="peutModifierCycle && data?.formule" class="border-t border-black/10 pt-3 space-y-2">
            <span class="text-[10px] font-bold uppercase block opacity-80">Commande</span>
            <p class="text-[11px]" aria-live="polite">
              {{ data.formule.bientotDisponible
                ? 'Bientôt disponible : visible des clients, pas encore commandable, sans carte sur l’accueil.'
                : 'Ouvert à la commande.' }}
            </p>
            <!-- Prêt à ouvrir : prix et produits exigés (comme le serveur), carte du site pour information -->
            <div v-if="data.formule.bientotDisponible" class="p-3 rounded-xl bg-white text-noir space-y-1.5">
              <p id="pret-a-ouvrir" class="text-[10px] font-bold uppercase text-gris">Prêt à ouvrir</p>
              <p v-if="erreurPreparation" class="text-[11px] text-gris">Liste indisponible : le serveur vérifie le pack à l'ouverture.</p>
              <p v-else-if="!preparation" class="text-[11px] text-gris">Vérification…</p>
              <ul v-else id="pret-liste" aria-labelledby="pret-a-ouvrir" class="space-y-1.5 text-[11px]">
                <li class="flex items-start gap-1.5">
                  <CheckCircle v-if="preparation.prixVente !== null" class="w-3.5 h-3.5 shrink-0 mt-px text-foret" aria-hidden="true" />
                  <AlertCircle v-else class="w-3.5 h-3.5 shrink-0 mt-px text-red-700" aria-hidden="true" />
                  <span v-if="preparation.prixVente !== null">Prix de vente : {{ preparation.prixVente.toLocaleString('fr-FR') }} FCFA</span>
                  <span v-else class="font-bold text-red-700">Prix de vente : à fixer (champ ci-dessus)</span>
                </li>
                <li class="flex items-start gap-1.5">
                  <CheckCircle v-if="preparation.nbProduits > 0" class="w-3.5 h-3.5 shrink-0 mt-px text-foret" aria-hidden="true" />
                  <AlertCircle v-else class="w-3.5 h-3.5 shrink-0 mt-px text-red-700" aria-hidden="true" />
                  <span v-if="preparation.nbProduits > 0">{{ preparation.nbProduits }} produit{{ preparation.nbProduits > 1 ? 's' : '' }} dans le pack</span>
                  <span v-else class="font-bold text-red-700">
                    Aucun produit : <RouterLink :to="`/dashboard/admin/referentiel?pack=${activePack}`" class="underline hover:text-noir">à composer dans le Référentiel</RouterLink>
                  </span>
                </li>
                <li v-if="!carteSite && preparation.carteSiteVisible !== null" class="flex items-start gap-1.5">
                  <CheckCircle v-if="preparation.carteSiteVisible" class="w-3.5 h-3.5 shrink-0 mt-px text-foret" aria-hidden="true" />
                  <Info v-else class="w-3.5 h-3.5 shrink-0 mt-px text-gris" aria-hidden="true" />
                  <span v-if="preparation.carteSiteVisible">Carte du site visible</span>
                  <span v-else>
                    Carte du site masquée : <RouterLink to="/dashboard/admin/site" class="font-bold underline hover:text-foret">à afficher dans Site public</RouterLink>
                    <span class="text-gris"> (pour information, sans blocage)</span>
                  </span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              @click="disponibiliteMutation.mutate(!data.formule.bientotDisponible)"
              :disabled="disponibiliteMutation.isPending.value || ouvertureBloquee"
              :aria-describedby="data.formule.bientotDisponible ? 'pret-liste' : undefined"
              class="bg-noir hover:bg-noir/85 text-white font-bold px-3 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Loader2 v-if="disponibiliteMutation.isPending.value" class="w-3.5 h-3.5 animate-spin" />
              <span>{{ data.formule.bientotDisponible ? 'Ouvrir à la commande' : 'Repasser en « bientôt disponible »' }}</span>
            </button>
            <p v-if="erreurDisponibilite" role="alert" class="text-[10px] font-bold text-red-700">{{ erreurDisponibilite }}</p>
          </div>

          <!-- Carte du site : réglée dans Site public, automatique (pack ouvert sans carte publiée) ou absente -->
          <div v-if="carteSite" class="border-t border-black/10 pt-3 space-y-1">
            <p id="carte-site" class="flex items-start gap-1.5 text-[11px]">
              <CheckCircle v-if="carteAffichee" class="w-3.5 h-3.5 shrink-0 mt-px text-foret" aria-hidden="true" />
              <AlertCircle v-else-if="preparation?.carteSite === 'incomplete'" class="w-3.5 h-3.5 shrink-0 mt-px text-red-700" aria-hidden="true" />
              <Info v-else class="w-3.5 h-3.5 shrink-0 mt-px text-gris" aria-hidden="true" />
              <span><strong class="font-bold">Carte du site :</strong> {{ carteSite }}</span>
            </p>
            <p v-if="messageCarte" role="status" class="flex items-start gap-1.5 text-[11px] font-bold text-foret">
              <CheckCircle class="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" /> {{ messageCarte }}
            </p>
            <div class="flex flex-wrap items-center gap-x-4">
              <button
                v-if="textesModifiables" type="button" :aria-expanded="textesOuverts" aria-controls="textes-carte"
                class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 text-[11px] font-bold underline underline-offset-2 hover:text-foret"
                @click="textesOuverts = !textesOuverts; messageCarte = ''"
              >
                <PenLine class="w-3.5 h-3.5" aria-hidden="true" /> Textes de la carte
              </button>
              <RouterLink v-if="peutVoirSite" to="/dashboard/admin/site?onglet=formules" class="inline-flex items-center min-h-11 text-[11px] font-bold underline underline-offset-2 hover:text-foret">
                Régler la carte dans Site public
              </RouterLink>
            </div>
            <TextesCarte
              v-if="textesModifiables && textesOuverts && data?.formule" :key="activePack" :type="activePack" :formule="data.formule"
              @fermer="textesOuverts = false" @enregistre="carteEnregistree"
            />
          </div>

          <div class="border-t border-black/10 pt-3 space-y-2 text-[11px]">
            <div class="flex justify-between">
              <span>Produits actifs inclus :</span>
              <strong class="font-bold">{{ data?.itemCount }}</strong>
            </div>
            <div class="flex justify-between">
              <span>Période / Logistique :</span>
              <span>{{ getPeriodText }}</span>
            </div>
          </div>
        </div>

        <div class="bg-white p-4 rounded-2xl border border-creme2 shadow-3xs space-y-2">
          <h4 class="font-bold text-noir text-xs flex items-center gap-1.5">
            <CheckCircle class="w-3.5 h-3.5 text-foret" /> Référentiel packs v4 (30/06/2026)
          </h4>
          <p class="text-gris text-[11px] leading-relaxed">
            Les quantités de chaque produit dans ce pack sont celles du catalogue (écran Produits) ; un produit sans quantité est absent du pack.
          </p>
          <dl v-if="data?.formule" class="text-[11px] space-y-1">
            <div v-if="data.formule.promesse"><dt class="inline font-bold text-noir">Promesse : </dt><dd class="inline">{{ data.formule.promesse }}</dd></div>
            <div v-if="data.formule.foyersCibles"><dt class="inline font-bold text-noir">Foyers cibles : </dt><dd class="inline">{{ data.formule.foyersCibles }}</dd></div>
            <div><dt class="inline font-bold text-noir">Personnalisation : </dt><dd class="inline">{{ data.formule.changementsMax ?? 'à renseigner' }} changement(s), ±{{ data.formule.variationQuantitePct ?? '…' }} % sur les quantités</dd></div>
            <div v-if="data.formule.bientotDisponible"><dd class="inline font-bold text-amber-800">Bientôt disponible : non commandable</dd></div>
          </dl>
        </div>

      </div>

    </div>
  </div>
</template>