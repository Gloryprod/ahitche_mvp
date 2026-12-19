<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useQuery, useQueryClient, keepPreviousData, type QueryFunctionContext } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import type { Client } from '@/type'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { messageErreur } from '@/services/erreurs'
import { Search, Trash2 } from 'lucide-vue-next'

// Interface pour la réponse paginée de ton API backend
interface PaginatedClientsResponse {
  users: Client[]
  hasMore: boolean
  total?: number
}

// 1. États réactifs
const page = ref(1)
const search = ref('')
const debouncedSearch = ref('')

// Debounce fait maison (évite d'installer une dépendance lourde)
let timeoutId: ReturnType<typeof setTimeout>
watch(search, (newValue) => {
  clearTimeout(timeoutId)
  timeoutId = setTimeout(() => {
    debouncedSearch.value = newValue
    page.value = 1 // Réinitialise bien la page à chaque nouvelle recherche stable
  }, 400) // Attend 400ms d'inactivité avant de lancer la recherche
})

// 2. Fonction de fetch corrigée avec transmission des Query Params au backend
const fetchUsers = async ({ queryKey }: QueryFunctionContext): Promise<PaginatedClientsResponse> => {
  const [, currentPage, currentSearch] = queryKey
  
  const response = await api.get('/api/admin/users', {
    params: {
      page: currentPage,
      search: currentSearch,
      limit: 6 // Optionnel : fixe la limite par page
    }
  })
  
  if (!response?.data) throw new Error('Aucune donnée reçue du serveur')
  return response.data
}

// 3. Gestion de la requête (Syntaxe TanStack Query v5 conforme)
const { data, isLoading, isError, error, isPlaceholderData } = useQuery({
  // On écoute 'debouncedSearch' au lieu de 'search' direct pour économiser le réseau
  queryKey: ['users', page, debouncedSearch], 
  queryFn: fetchUsers,
  placeholderData: keepPreviousData,
})

// 4. Suppression d'un compte client (admin, section « clients » en écriture ; le serveur fait foi et journalise).
// Avec des commandes : données personnelles effacées, commandes gardées sans nom ; sans commande : compte supprimé.
interface ApercuSuppression {
  nom: string
  complete: boolean
  commandes: number
  commandesEnCours: string[]
  suivi: boolean
  avis: boolean
  bonus: number
  vip: boolean
}
const MOTIF_SUPPRESSION = { min: 3, max: 200 } // Mêmes limites que le serveur

const auth = useAuthStore()
const toast = useToast()
const queryClient = useQueryClient()
const ecriture = computed(() => peutEcrire(auth.role.value, 'clients'))
const suppressionEnCours = ref<string | null>(null)

// « Ne pas relancer » (admin) : le client sort des relances de renouvellement du tableau de bord
const relanceEnCours = ref<string | null>(null)
async function changerRelances(client: Client, e: Event) {
  const caseRelance = e.target as HTMLInputElement
  const nePasRelancer = caseRelance.checked
  relanceEnCours.value = client._id
  try {
    await api.patch(`/api/admin/clients/${client._id}/relances`, { nePasRelancer })
    toast.success(nePasRelancer ? 'Ce client ne sera plus relancé.' : 'Ce client sera de nouveau relancé.')
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['users'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-orders'] }),
    ])
  } catch (err) {
    caseRelance.checked = !nePasRelancer // Rien n'a changé sur le serveur
    toast.error(messageErreur(err, 'Le choix n\'a pas pu être enregistré.'))
  } finally {
    relanceEnCours.value = null
  }
}

// Contenu de la fenêtre : textes du code et nombres seulement (le nom du client passe par titleText, jamais en HTML)
function detailSuppression(a: ApercuSuppression): string {
  const effaces = [
    'Nom, e-mail, téléphone, adresse et quartier',
    ...(a.commandes ? ['Notes écrites par le client dans ses commandes'] : []),
    ...(a.suivi ? ['Suivi alimentaire'] : []),
    ...(a.avis ? ['Avis (retiré du site)'] : []),
    ...(a.bonus ? [`${a.bonus} bonus`] : []),
    ...(a.vip ? ['Statut VIP'] : []),
  ]
  const s = a.commandes > 1 ? 's' : ''
  const garde = a.complete
    ? 'Aucune commande : le compte sera supprimé entièrement.'
    : `${a.commandes} commande${s} gardée${s} sans nom pour la comptabilité et le stock.`
  return `<div class="text-left text-sm text-gris space-y-2">
    <p class="font-bold text-noir">Effacé</p>
    <ul class="list-disc pl-5 space-y-0.5">${effaces.map(e => `<li>${e}</li>`).join('')}</ul>
    <p class="font-bold text-noir">Gardé</p>
    <p>${garde}</p>
    <p class="font-bold text-noir">Action définitive.</p>
  </div>`
}

async function supprimerCompte(client: Client) {
  if (suppressionEnCours.value) return
  suppressionEnCours.value = client._id
  try {
    const apercu: ApercuSuppression = (await api.get(`/api/admin/users/${client._id}/suppression`)).data
    const enCours = apercu.commandesEnCours ?? []
    if (enCours.length) {
      // Refus : aucune suppression possible tant qu'une commande a une suite
      await Swal.fire({
        titleText: `Impossible de supprimer le compte de ${apercu.nom}`,
        text: enCours.length > 1
          ? `Commandes en cours : ${enCours.join(', ')}. Livrez-les ou annulez-les d'abord.`
          : `Commande en cours : ${enCours[0]}. Livrez-la ou annulez-la d'abord.`,
        confirmButtonText: 'Compris',
        confirmButtonColor: 'var(--color-foret)',
        customClass: { popup: 'rounded-2xl font-body', title: 'text-xl!' }, // Titre réduit : le nom tient à 375 px
      })
      return
    }
    const jour = new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Africa/Porto-Novo' })
    const choix = await Swal.fire({
      titleText: `Supprimer le compte de ${apercu.nom} ?`,
      html: detailSuppression(apercu),
      input: 'textarea',
      inputLabel: 'Motif (obligatoire, sans nom)',
      inputPlaceholder: `Sans nom, par exemple : demande du client du ${jour}`,
      inputAttributes: { maxlength: String(MOTIF_SUPPRESSION.max), 'aria-label': 'Motif de la suppression' },
      inputValidator: (valeur: string) => {
        const n = (valeur ?? '').trim().length
        return n < MOTIF_SUPPRESSION.min || n > MOTIF_SUPPRESSION.max
          ? `Indiquez le motif de la suppression (${MOTIF_SUPPRESSION.min} à ${MOTIF_SUPPRESSION.max} caractères).`
          : null
      },
      showCancelButton: true,
      confirmButtonText: 'Supprimer le compte',
      cancelButtonText: 'Annuler',
      confirmButtonColor: '#B91C1C', // Rouge des suppressions définitives (Compléments), absent de la charte
      cancelButtonColor: 'var(--color-gris)',
      customClass: { popup: 'rounded-2xl font-body', title: 'text-xl!' }, // Titre réduit : le nom tient à 375 px
    })
    if (!choix.isConfirmed) return
    await api.post(`/api/admin/users/${client._id}/suppression`, { motif: String(choix.value).trim() })
    toast.success('Compte supprimé.')
    if (data.value?.users.length === 1 && page.value > 1) page.value-- // La page vidée renvoie à la précédente
    await queryClient.invalidateQueries({ queryKey: ['users'] })
  } catch (err) {
    toast.error(messageErreur(err, 'Suppression impossible.')) // 404, 409 (commande créée entre-temps)…
  } finally {
    suppressionEnCours.value = null
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="bg-white p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-4">
      <h1 class="font-display font-bold text-xl text-noir">Base Clients</h1>
    </div>

    <div class="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-5 transition-opacity duration-200">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 pb-4 mb-4">
  
            <div class="flex items-center gap-2 text-xs font-semibold text-gris">
                <span>Nombre total de clients</span>
                <span class="px-2.5 py-1 bg-foret/10 text-foret rounded-full font-bold text-[11px]">
                {{ data?.total || 0 }}
                </span>
            </div>

            <div class="relative w-full sm:w-64">
                <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gris stroke-[2.5]" />
                
                <input 
                v-model="search"
                type="text" 
                placeholder="Rechercher un client..." 
                class="w-full pl-9 pr-4 py-2 bg-[#f9f9fb] border border-gray-200 rounded-xl text-xs font-medium text-noir placeholder-gray-400 focus:outline-none focus:border-foret focus:bg-white transition-all shadow-2xs"
                />
            </div>

        </div>
        

        <!-- États de chargement et d'erreur -->
        <div v-if="isLoading" class="text-sm font-medium text-gris py-4">
        Chargement initial des clients...
        </div>
    
        <div v-else-if="isError" class="p-4 bg-red-50 text-red-700 text-sm rounded-xl border border-red-100">
        Erreur : {{ error?.message || "Impossible de charger la liste." }}
        </div>

        <!-- Contenu principal -->
        <div v-else :style="{ opacity: isPlaceholderData ? 0.6 : 1 }" class="transition-opacity duration-200">        
            
            <!-- Message si la recherche ne donne aucun résultat -->
            <div v-if="!data?.users || data.users.length === 0" class="text-center py-8 text-sm text-gris">
                Aucun client ne correspond à votre recherche.
            </div>

            <!-- Boucle sur la clé .users de l'objet paginé -->
            <div 
            v-for="client in data?.users" 
            :key="client._id" 
            class="bg-white rounded-2xl p-5 border border-creme2 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all hover:shadow-2xl mb-4"
            >
            <div class="flex gap-4 items-start sm:items-center">
                <div class="w-12 h-12 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-center text-lg font-bold">
                👨‍💻
                </div>
                <div>
                <h3 class="font-bold text-base text-noir flex items-center gap-2">
                    <span>{{ client.username }}</span>
                    <span class="text-[11px] font-bold px-2 py-0.5 bg-green-50 text-green-700 border border-green-100 rounded-md">Actif</span>
                </h3>
                <p class="text-xs text-gris font-medium mt-0.5">📍 {{ client.quartier || 'Non renseigné' }}</p>
                <p class="text-xs text-gris font-normal">📞 {{ client.telephone || 'Non renseigné' }}</p>
                </div>
            </div>
            <div class="text-left sm:text-right border-t sm:border-t-0 border-gray-50 pt-3 sm:pt-0">
                <span class="text-xs text-gris font-medium block">Formule active</span>
                <span class="block text-sm font-bold text-foret">{{ client.formuleHabituelle || 'Aucune' }}</span>
                <div v-if="ecriture" class="mt-2">
                    <label class="inline-flex items-center gap-2 min-h-11 text-xs font-bold text-noir cursor-pointer">
                        <input
                          type="checkbox"
                          class="accent-foret w-5 h-5 shrink-0"
                          :checked="!!client.nePasRelancer"
                          :disabled="relanceEnCours === client._id"
                          :aria-describedby="`aide-relance-${client._id}`"
                          @change="changerRelances(client, $event)"
                        />
                        Ne pas relancer<span class="sr-only"> {{ client.username }}</span>
                    </label>
                    <p :id="`aide-relance-${client._id}`" class="text-[11px] text-gris">Le client ne veut plus de rappels de renouvellement.</p>
                </div>
                <span v-else-if="client.nePasRelancer" class="mt-2 inline-block text-[11px] font-bold px-2 py-0.5 bg-creme text-noir border border-creme2 rounded-md">Ne pas relancer</span>
                <button
                v-if="ecriture"
                type="button"
                :disabled="suppressionEnCours !== null"
                :aria-label="`Supprimer le compte de ${client.username}`"
                class="cursor-pointer mt-2 min-h-11 px-3 inline-flex items-center gap-1.5 rounded-xl border border-creme2 bg-white text-xs font-bold text-gris hover:text-red-700 hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed"
                @click="supprimerCompte(client)"
                >
                    <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
                    Supprimer le compte
                </button>
            </div>
            </div>

            <!-- Barre de Pagination de style Ahitché -->
            <div class="flex items-center justify-between pt-4 border-t border-gray-100 text-xs font-semibold text-gris">
            <button 
                :disabled="page === 1 || isPlaceholderData" 
                @click="page--"
                class="px-4 py-2 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
            >
                ← Précédent
            </button>
            
            <span class="bg-gray-100 px-3 py-1.5 rounded-lg text-noir">Page {{ page }}</span>
            
            <button 
                :disabled="!data?.hasMore || isPlaceholderData" 
                @click="page++"
                class="px-4 py-2 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
            >
                Suivant →
            </button>
            </div>
        </div>
    </div>
  </div>
</template> 