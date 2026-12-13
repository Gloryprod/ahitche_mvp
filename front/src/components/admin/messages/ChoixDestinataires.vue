<script setup lang="ts">
import { ref, reactive, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import { Search } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { dateCourte } from '@/services/espaceClient'
import { usePacks } from '@/composables/usePacks'
import type { ZoneLivraison } from '@/type'
import {
  FILTRES_VIDES, REPONSE_STOP, SANS_ACCORD_OFFRES, parametresFiltres, peutEtreCoche,
  type ClientMessage, type FiltresClients, type TypeMessage,
} from '@/config/messagesGroupes'

// Destinataires d'un message groupé : clients inscrits filtrés par le serveur (1000 au plus), cochés un par un ou tous.
// Un client désinscrit, ou sans accord pour une offre, reste affiché, grisé et non cochable.

const props = defineProps<{ ecriture: boolean; type: TypeMessage | '' }>()
// Clients cochés, gardés quand les filtres changent (nom pour l'aperçu, accord aux offres si le type change)
const coches = defineModel<Map<string, ClientMessage>>({ required: true })

const toast = useToast()
const queryClient = useQueryClient()
const { packs } = usePacks()
const { data: zones } = useQuery({
  queryKey: ['zones-publiques'],
  queryFn: async (): Promise<ZoneLivraison[]> => (await api.get('/api/public/zones')).data,
  staleTime: 10 * 60_000,
})
const nomZone = (code: string | null) => zones.value?.find(z => z.code === code)?.nom ?? ''

const filtres = reactive<FiltresClients>({ ...FILTRES_VIDES })
// Recherche envoyée 400 ms après la dernière frappe, comme l'écran Clients
const recherche = ref('')
let minuterie: number | undefined
watch(recherche, (valeur) => {
  window.clearTimeout(minuterie)
  minuterie = window.setTimeout(() => { filtres.recherche = valeur }, 400)
})
onBeforeUnmount(() => window.clearTimeout(minuterie))

const parametres = computed(() => parametresFiltres(filtres))
const { data, isLoading, isError, isPlaceholderData } = useQuery({
  queryKey: ['messages-clients', parametres],
  queryFn: async (): Promise<{ clients: ClientMessage[]; total: number; tronque: boolean }> =>
    (await api.get('/api/admin/messages/clients', { params: parametres.value })).data,
  placeholderData: keepPreviousData,
})

const clients = computed(() => data.value?.clients ?? [])
const cochable = (c: ClientMessage) => peutEtreCoche(c, props.type)
const eligibles = computed(() => clients.value.filter(cochable))
const tousCoches = computed(() => eligibles.value.length > 0 && eligibles.value.every(c => coches.value.has(c._id)))
const certainsCoches = computed(() => !tousCoches.value && eligibles.value.some(c => coches.value.has(c._id)))
const horsListe = computed(() => {
  const affiches = new Set(clients.value.map(c => c._id))
  return [...coches.value.keys()].filter(id => !affiches.has(id)).length
})

function modifier(action: (suite: Map<string, ClientMessage>) => void) {
  const suite = new Map(coches.value)
  action(suite)
  coches.value = suite
}
const basculer = (c: ClientMessage) => modifier(s => { if (s.has(c._id)) s.delete(c._id); else s.set(c._id, c) })
function basculerTout() {
  const cocher = !tousCoches.value
  modifier(s => { for (const c of eligibles.value) { if (cocher) s.set(c._id, c); else s.delete(c._id) } })
}
const toutDecocher = () => { coches.value = new Map() }

// Passage à « Offre », ou client désinscrit entre-temps : il ne reste pas coché (dernières données connues du client)
const decoches = ref(0)
watch([clients, () => props.type], ([liste]) => {
  const frais = new Map(liste.map(c => [c._id, c]))
  const aRetirer = [...coches.value.values()].filter(c => !cochable(frais.get(c._id) ?? c))
  decoches.value = aRetirer.length
  if (aRetirer.length) modifier(s => { for (const c of aRetirer) s.delete(c._id) })
})

// Client qui a répondu STOP sur WhatsApp : l'équipe l'enregistre ; lui seul peut se réinscrire (lien des e-mails)
const stopEnCours = ref<string | null>(null)
const desinscritA = ref<string | null>(null) // Nom du client à qui renvoyer la réponse à STOP
const boutonCopier = ref<HTMLButtonElement | null>(null)
async function aReponduStop(c: ClientMessage) {
  const choix = await Swal.fire({
    titleText: `${c.username || 'Ce client'} a répondu STOP ?`,
    text: 'Il ne recevra plus aucun message groupé, ni par e-mail ni par WhatsApp. Les messages liés à ses commandes et à leur renouvellement continuent. Seul le client pourra se réinscrire, par le lien de nos e-mails.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Le désinscrire',
    cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (!choix.isConfirmed) return
  stopEnCours.value = c._id
  try {
    const { data: reponse } = await api.post(`/api/admin/messages/desinscription/${c._id}`)
    toast.success(reponse?.message || 'Client désinscrit des messages groupés.')
    modifier(s => { s.delete(c._id) })
    desinscritA.value = c.username || 'ce client'
    await nextTick()
    boutonCopier.value?.focus() // Le bouton STOP disparaît : le focus va à la réponse à copier
  } catch (err) {
    toast.error(messageErreur(err, 'Désinscription impossible pour le moment.'))
  } finally {
    stopEnCours.value = null
    queryClient.invalidateQueries({ queryKey: ['messages-clients'] })
  }
}

async function copierReponse() {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Presse-papiers indisponible')
    await navigator.clipboard.writeText(REPONSE_STOP)
    toast.success('Texte copié : collez-le dans WhatsApp.')
  } catch {
    toast.error('Copie impossible : sélectionnez le texte à la main.')
  }
}

const COMMANDES: { id: FiltresClients['commandes']; libelle: string }[] = [
  { id: '', libelle: 'Tous' },
  { id: 'avec', libelle: 'Avec commande' },
  { id: 'sans', libelle: 'Sans commande' },
]
const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
const etiquette = 'block text-xs font-bold text-noir'
const badge = 'px-2 py-0.5 rounded-full text-[11px] font-bold'
</script>

<template>
  <div class="space-y-4">
    <!-- Filtres -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="sm:col-span-2">
        <label for="messages-recherche" :class="etiquette">Nom ou téléphone</label>
        <div class="relative">
          <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 mt-0.5 text-gris" aria-hidden="true" />
          <input id="messages-recherche" v-model="recherche" type="search" autocomplete="off" maxlength="60" :class="[champ, 'pl-9']" placeholder="Rechercher un client" />
        </div>
      </div>
      <label :class="[etiquette, 'sm:col-span-2']">Zone de livraison
        <select v-model="filtres.zone" :class="champ">
          <option value="">Toutes les zones</option>
          <option v-for="z in zones" :key="z.code" :value="z.code">{{ z.nom }} · {{ z.commune }}</option>
        </select>
      </label>
      <label :class="etiquette">Inscrits du
        <input v-model="filtres.du" type="date" :max="filtres.au || undefined" :class="champ" />
      </label>
      <label :class="etiquette">au
        <input v-model="filtres.au" type="date" :min="filtres.du || undefined" :class="champ" />
      </label>
      <label :class="[etiquette, 'flex items-center gap-2 min-h-11 sm:mt-5 cursor-pointer']">
        <input v-model="filtres.vip" type="checkbox" class="accent-foret w-5 h-5 shrink-0" />
        Clients VIP seulement
      </label>
    </div>
    <div class="flex flex-col sm:flex-row sm:items-end gap-3">
      <fieldset>
        <legend :class="etiquette">Commandes</legend>
        <div class="mt-1 flex flex-wrap gap-2">
          <label v-for="o in COMMANDES" :key="o.libelle" class="cursor-pointer">
            <input v-model="filtres.commandes" :value="o.id" type="radio" name="messages-commandes" class="peer sr-only" />
            <span class="inline-flex items-center min-h-11 px-4 rounded-full border text-xs font-bold whitespace-nowrap bg-white text-gris border-creme2 peer-checked:bg-foret peer-checked:text-white peer-checked:border-foret peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-or">{{ o.libelle }}</span>
          </label>
        </div>
      </fieldset>
      <label v-if="filtres.commandes === 'avec'" :class="[etiquette, 'sm:w-64']">Formule commandée
        <select v-model="filtres.formule" :class="champ">
          <option value="">Toutes les formules</option>
          <option v-for="p in packs" :key="p.slug" :value="p.slug">{{ p.nom }}</option>
        </select>
      </label>
    </div>

    <!-- Réponse à renvoyer au client qui a écrit STOP -->
    <div v-if="desinscritA" class="p-3 rounded-xl border border-foret/30 bg-foret/5 space-y-2" role="status">
      <p class="text-xs font-bold text-noir">Désinscription enregistrée. Texte à renvoyer à {{ desinscritA }} sur WhatsApp :</p>
      <p class="text-sm text-noir">{{ REPONSE_STOP }}</p>
      <div class="flex flex-wrap gap-2">
        <button ref="boutonCopier" type="button" class="cursor-pointer min-h-11 px-4 rounded-xl bg-foret text-white text-xs font-bold hover:bg-savane" @click="copierReponse">Copier</button>
        <button type="button" class="cursor-pointer min-h-11 px-4 rounded-xl bg-white border border-creme2 text-gris text-xs font-bold hover:bg-creme" @click="desinscritA = null">Fermer</button>
      </div>
    </div>

    <!-- Liste -->
    <p v-if="isLoading" class="p-4 text-center" role="status">Chargement des clients…</p>
    <p v-else-if="isError" class="p-4 rounded-xl bg-red-50 text-red-700 text-center" role="alert">Les clients n'ont pas pu être chargés.</p>
    <template v-else-if="data">
      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-creme2 pt-3">
        <label class="inline-flex items-center gap-2 min-h-11 font-bold text-noir" :class="eligibles.length ? 'cursor-pointer' : 'opacity-60'">
          <input
            type="checkbox" class="accent-foret w-5 h-5" :checked="tousCoches" :indeterminate="certainsCoches"
            :disabled="!eligibles.length" @change="basculerTout"
          />
          Tout cocher ({{ eligibles.length }})
        </label>
        <p class="text-xs" role="status">{{ data.total }} client{{ data.total > 1 ? 's' : '' }} trouvé{{ data.total > 1 ? 's' : '' }}</p>
      </div>
      <p v-if="data.tronque" class="text-xs p-2.5 rounded-xl bg-or/15 text-noir font-semibold">
        Seuls les {{ clients.length }} clients les plus récents sont affichés : affinez les filtres.
      </p>
      <p v-if="!clients.length" class="p-4 text-center">Aucun client ne correspond à ces filtres.</p>
      <ul
        v-else aria-label="Clients" class="max-h-[28rem] overflow-y-auto rounded-xl border border-creme2 divide-y divide-creme2 transition-opacity"
        :class="isPlaceholderData && 'opacity-60'"
      >
        <li v-for="c in clients" :key="c._id" class="flex flex-wrap items-center justify-between gap-2 p-3" :class="!cochable(c) && 'bg-creme'">
          <label class="flex items-start gap-3 flex-1 min-w-0" :class="cochable(c) ? 'cursor-pointer' : 'opacity-60'">
            <input
              type="checkbox" class="accent-foret w-5 h-5 mt-0.5 shrink-0" :checked="coches.has(c._id)"
              :disabled="!cochable(c)" @change="basculer(c)"
            />
            <span class="min-w-0">
              <span class="block font-bold text-noir break-words">{{ c.username || 'Sans nom' }}</span>
              <span class="block text-xs break-words">
                {{ [c.telephone, nomZone(c.zone), c.inscritLe ? `inscrit le ${dateCourte(c.inscritLe)}` : ''].filter(Boolean).join(' · ') }}
              </span>
              <span v-if="c.vip || !c.telephone || !cochable(c)" class="mt-1 flex flex-wrap gap-1.5">
                <span v-if="c.desinscritLe" :class="[badge, 'bg-creme2 text-noir']">Désinscrit le {{ dateCourte(c.desinscritLe) }}</span>
                <span v-else-if="!cochable(c)" :class="[badge, 'bg-creme2 text-noir']">{{ SANS_ACCORD_OFFRES }}</span>
                <span v-if="c.vip" :class="[badge, 'bg-or/25 text-noir']">VIP</span>
                <span v-if="!c.telephone" :class="[badge, 'bg-creme2 text-noir']">Sans téléphone</span>
              </span>
            </span>
          </label>
          <button
            v-if="ecriture && !c.desinscritLe" type="button" :disabled="stopEnCours === c._id"
            :aria-label="`A répondu STOP : ${c.username || 'client sans nom'}`"
            class="cursor-pointer min-h-11 px-3 rounded-xl border border-creme2 bg-white text-xs font-bold text-gris hover:bg-creme disabled:opacity-60"
            @click="aReponduStop(c)"
          >A répondu STOP</button>
        </li>
      </ul>
      <div class="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
        <p class="font-bold text-noir">
          {{ coches.size }} client{{ coches.size > 1 ? 's' : '' }} coché{{ coches.size > 1 ? 's' : '' }}
          <span v-if="horsListe" class="font-normal text-gris">, dont {{ horsListe }} hors de cette liste</span>
          <span v-if="decoches" class="block text-xs font-normal text-gris">
            {{ decoches }} client{{ decoches > 1 ? 's' : '' }} décoché{{ decoches > 1 ? 's' : '' }} : {{ decoches > 1 ? 'ils ne peuvent' : 'il ne peut' }} pas recevoir ce message.
          </span>
        </p>
        <button v-if="coches.size" type="button" class="cursor-pointer min-h-11 px-3 rounded-xl bg-creme text-gris text-xs font-bold hover:bg-creme2" @click="toutDecocher">
          Tout décocher
        </button>
      </div>
    </template>
  </div>
</template>
