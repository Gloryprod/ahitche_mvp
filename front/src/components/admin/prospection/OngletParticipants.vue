<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import { ListOrdered, RefreshCw, Search } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { formaterNumero } from '@/services/valeursSite'
import {
  API_PROSPECTION, MODES_OFFRE, STATUTS_PROSPECT, etapesProspect, formaterJour, nombre, statutProspect,
  type ModeOffre, type Prospect, type ResumeProspection, type SourceProspection, type StatutProspect,
} from '@/config/prospection'
import ActionsParticipant from './ActionsParticipant.vue'
import CarteParticipant from './CarteParticipant.vue'

// Participants : résumé, filtres, liste (cartes sur téléphone, tableau sur ordinateur) et file WhatsApp, un clic par
// participant « à contacter ».

const props = defineProps<{ mode: ModeOffre | null; sources: SourceProspection[]; ecriture: boolean; estAdmin: boolean }>()
const toast = useToast()
const queryClient = useQueryClient()

// --- Résumé ---
const { data: resume, isLoading: chargementResume, isError: erreurResume } = useQuery({
  queryKey: ['prospection', 'resume'],
  queryFn: async (): Promise<ResumeProspection> => (await api.get(`${API_PROSPECTION}/resume`)).data,
})
const chiffres = computed(() => resume.value && [
  ...STATUTS_PROSPECT.map(s => ({ libelle: s.resume, valeur: resume.value!.parStatut[s.id] ?? 0 })),
  { libelle: 'Commandes « Offre enquête »', valeur: resume.value.commandesOffreEnquete ?? 0 },
])
const libelleMode = computed(() => MODES_OFFRE.find(m => m.id === props.mode)?.libelle ?? '')

// --- Filtres et liste ---
const filtres = reactive({ statut: '' as StatutProspect | '', source: '', q: '' })
const page = ref(1)
const recherche = ref('')
let minuterie: number | undefined
watch(recherche, (valeur) => { // Envoyée 400 ms après la dernière frappe, comme l'écran Clients
  window.clearTimeout(minuterie)
  minuterie = window.setTimeout(() => { filtres.q = valeur.trim() }, 400)
})
onBeforeUnmount(() => window.clearTimeout(minuterie))
watch(filtres, () => { page.value = 1 })

const parametres = computed(() => {
  const p: Record<string, string | number> = { page: page.value }
  if (filtres.statut) p.statut = filtres.statut
  if (filtres.source) p.source = filtres.source
  if (filtres.q) p.q = filtres.q
  return p
})
// Plus anciens d'abord, 50 par page : la file se traite dans l'ordre d'arrivée
const { data: liste, isLoading, isError, isPlaceholderData } = useQuery({
  queryKey: ['prospection', 'prospects', parametres],
  queryFn: async (): Promise<{ prospects: Prospect[]; total: number; parPage: number }> =>
    (await api.get(`${API_PROSPECTION}/prospects`, { params: parametres.value })).data,
  placeholderData: keepPreviousData,
})
const prospects = computed(() => liste.value?.prospects ?? [])
const pages = computed(() => Math.max(1, Math.ceil((liste.value?.total ?? 0) / (liste.value?.parPage || 50))))
const nomSource = (p: Prospect) => p.source?.nom ?? 'Source supprimée'
// Un refus supprime le participant (seul son numéro reste, bloqué) : rien à filtrer sous ce statut
const statutsFiltre = STATUTS_PROSPECT.filter(s => s.id !== 'refus')

// --- Mise à jour depuis l'enquête du site ---
const synchronisation = ref(false)
async function synchroniser() {
  if (synchronisation.value) return
  synchronisation.value = true
  try {
    const { data } = await api.post<{ crees: number; deja: number; exclus: number }>(`${API_PROSPECTION}/synchroniser`)
    toast.success(`${nombre(data.crees, 'participant ajouté', 'participants ajoutés')}, ${nombre(data.deja, 'déjà présent', 'déjà présents')}, ${nombre(data.exclus, 'exclu')}.`)
  } catch (err) {
    toast.error(messageErreur(err, 'La mise à jour depuis l’enquête a échoué. Réessayez dans un instant.'))
  } finally {
    synchronisation.value = false
    void queryClient.invalidateQueries({ queryKey: ['prospection'] })
  }
}

// --- File : les participants « à contacter », un par un ---
// shortcut: la file parcourt la première page des « à contacter » ; plus de 50 participants passés d'affilée la
// terminent plus tôt (rouvrir la file) : à revoir si l'équipe passe souvent des participants.
const fileActive = ref(false)
const traites = ref(new Set<string>()) // Contactés, passés ou sortis de la file pendant cette file
const ouverts = ref(0)
const panneauFile = ref<HTMLElement | null>(null)
const aContacter = computed(() => resume.value?.parStatut.a_contacter ?? 0)
const suivant = computed(() => (fileActive.value ? prospects.value.find(p => p.statut === 'a_contacter' && !traites.value.has(p._id)) ?? null : null))

async function demarrerFile() {
  filtres.statut = 'a_contacter'
  traites.value = new Set()
  ouverts.value = 0
  fileActive.value = true
  await nextTick()
  panneauFile.value?.focus()
}
async function avancer(p: Prospect, action: string) {
  traites.value = new Set(traites.value).add(p._id)
  if (action === 'contacte') ouverts.value++
  await nextTick()
  panneauFile.value?.querySelector<HTMLButtonElement>('button[aria-label$="sur WhatsApp (nouvel onglet)"]')?.focus()
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
const etiquette = 'block text-xs font-bold text-noir'
const badge = 'px-2 py-0.5 rounded-full text-[11px] font-bold'
const bouton = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed'
</script>

<template>
  <div class="space-y-4">
    <!-- Résumé -->
    <section aria-labelledby="titre-resume" class="space-y-3">
      <h2 id="titre-resume" class="sr-only">Résumé de la prospection</h2>
      <p v-if="chargementResume" role="status" class="bg-white rounded-2xl p-4 text-center">Chargement du résumé…</p>
      <p v-else-if="erreurResume" role="alert" class="bg-red-50 text-red-700 rounded-2xl p-4 text-center">Le résumé n'a pas pu être chargé.</p>
      <template v-else-if="resume && chiffres">
        <dl class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div v-for="c in chiffres" :key="c.libelle" class="bg-white rounded-2xl p-3">
            <dt class="text-xs">{{ c.libelle }}</dt>
            <dd class="font-display font-bold text-2xl text-foret tabular-nums">{{ c.valeur }}</dd>
          </div>
        </dl>
        <p class="p-3 rounded-xl text-xs font-semibold text-noir" :class="resume.offre.active ? 'bg-foret/5 border border-foret/30' : 'bg-or/15'">
          <template v-if="resume.offre.active && resume.offre.dateFin">Offre en cours jusqu'au {{ formaterJour(resume.offre.dateFin) }}<template v-if="libelleMode"> · {{ libelleMode }}</template>.</template>
          <template v-else-if="resume.offre.dateFin">L'offre est terminée (dernier jour : {{ formaterJour(resume.offre.dateFin) }}) : {{ estAdmin ? 'changez la date de fin dans l’onglet Offre' : 'l’administrateur doit changer la date de fin' }}.</template>
          <template v-else>Aucune offre enregistrée : {{ estAdmin ? 'réglez-la dans l’onglet Offre' : 'l’administrateur doit la régler' }} avant d'écrire aux participants.</template>
        </p>
      </template>
    </section>

    <!-- File WhatsApp -->
    <section
      v-if="fileActive" ref="panneauFile" tabindex="-1" aria-labelledby="titre-file"
      class="bg-white rounded-2xl p-4 border-2 border-foret space-y-3 outline-none"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titre-file" class="font-bold text-noir">File WhatsApp</h2>
        <p class="text-xs font-bold text-noir" role="status">{{ nombre(ouverts, 'message ouvert', 'messages ouverts') }} · {{ aContacter }} à contacter</p>
      </div>
      <p class="text-xs">Chaque clic ouvre WhatsApp avec le message prêt : appuyez sur Envoyer dans WhatsApp, puis revenez ici pour le participant suivant.</p>
      <article v-if="suivant" :key="suivant._id" class="rounded-xl border border-creme2 p-3" aria-label="Participant suivant">
        <CarteParticipant :participant="suivant" :source="nomSource(suivant)">
          <ActionsParticipant :participant="suivant" :mode="mode" :ecriture="ecriture" :est-admin="estAdmin" @fait="avancer(suivant, $event)">
            <button type="button" :class="`${bouton} px-3 bg-creme text-gris hover:bg-creme2`" @click="avancer(suivant, 'passe')">Passer</button>
          </ActionsParticipant>
        </CarteParticipant>
      </article>
      <p v-else-if="isLoading || isPlaceholderData" role="status" class="p-3 text-center">Chargement de la file…</p>
      <p v-else class="p-3 rounded-xl bg-creme text-noir text-center font-semibold">Plus personne à contacter dans la file.</p>
      <button type="button" :class="`${bouton} bg-white border border-creme2 text-foret hover:bg-creme`" @click="fileActive = false">Quitter la file</button>
    </section>

    <!-- Participants -->
    <section aria-labelledby="titre-participants" class="bg-white rounded-2xl p-4 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titre-participants" class="font-bold text-noir">Participants</h2>
        <div v-if="ecriture" class="flex flex-wrap gap-2">
          <button type="button" :disabled="synchronisation" :aria-busy="synchronisation" :class="`${bouton} bg-white border border-foret text-foret hover:bg-foret/5`" @click="synchroniser">
            <RefreshCw class="w-4 h-4" aria-hidden="true" /> {{ synchronisation ? 'Mise à jour…' : 'Mettre à jour depuis l’enquête' }}
          </button>
          <button v-if="!fileActive" type="button" :disabled="!aContacter || !mode" :class="`${bouton} bg-foret text-white hover:bg-savane`" @click="demarrerFile">
            <ListOrdered class="w-4 h-4" aria-hidden="true" /> Contacter à la file ({{ aContacter }})
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="sm:col-span-2">
          <label for="prospection-recherche" :class="etiquette">Prénom ou numéro</label>
          <div class="relative">
            <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 mt-0.5 text-gris" aria-hidden="true" />
            <input id="prospection-recherche" v-model="recherche" type="search" autocomplete="off" maxlength="60" :class="[champ, 'pl-9']" placeholder="Rechercher un participant" />
          </div>
        </div>
        <label :class="etiquette">Statut
          <select v-model="filtres.statut" :class="champ">
            <option value="">Tous les statuts</option>
            <option v-for="s in statutsFiltre" :key="s.id" :value="s.id">{{ s.libelle }}</option>
          </select>
        </label>
        <label :class="etiquette">Source
          <select v-model="filtres.source" :class="champ">
            <option value="">Toutes les sources</option>
            <option v-for="s in sources" :key="s._id" :value="s._id">{{ s.nom }}</option>
          </select>
        </label>
      </div>

      <p v-if="isLoading" class="p-4 text-center" role="status">Chargement des participants…</p>
      <p v-else-if="isError" class="p-4 rounded-xl bg-red-50 text-red-700 text-center" role="alert">Les participants n'ont pas pu être chargés.</p>
      <template v-else-if="liste">
        <p class="text-xs" role="status">{{ nombre(liste.total, 'participant trouvé', 'participants trouvés') }}</p>
        <p v-if="!prospects.length" class="p-4 rounded-xl bg-creme text-center">
          {{ filtres.statut || filtres.source || filtres.q ? 'Aucun participant ne correspond à ces filtres.' : 'Aucun participant pour le moment : mettez à jour depuis l’enquête ou importez une liste (onglet « Sources et import »).' }}
        </p>
        <template v-else>
          <!-- TÉLÉPHONE : CARTES -->
          <ul class="lg:hidden space-y-3 transition-opacity" :class="isPlaceholderData && 'opacity-60'" aria-label="Participants">
            <li v-for="p in prospects" :key="p._id" class="rounded-xl border border-creme2 p-3">
              <CarteParticipant :participant="p" :source="nomSource(p)">
                <ActionsParticipant :participant="p" :mode="mode" :ecriture="ecriture" :est-admin="estAdmin" />
              </CarteParticipant>
            </li>
          </ul>

          <!-- ORDINATEUR : TABLEAU -->
          <div class="hidden lg:block overflow-x-auto transition-opacity" :class="isPlaceholderData && 'opacity-60'">
            <table class="w-full text-left border-collapse text-xs">
              <caption class="sr-only">Participants</caption>
              <thead>
                <tr class="border-b border-creme2 text-[10px] font-bold text-gris uppercase tracking-wider">
                  <th scope="col" class="py-2 px-2">Participant</th>
                  <th scope="col" class="py-2 px-2">Source</th>
                  <th scope="col" class="py-2 px-2">Besoins</th>
                  <th scope="col" class="py-2 px-2">Statut</th>
                  <th scope="col" class="py-2 px-2">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-creme2 align-top">
                <tr v-for="p in prospects" :key="p._id">
                  <th scope="row" class="py-3 px-2 font-normal">
                    <span class="block font-bold text-noir">{{ p.prenom || 'Sans prénom' }}</span>
                    <span class="block text-sm text-noir tabular-nums whitespace-nowrap">{{ formaterNumero(p.telephone) }}</span>
                  </th>
                  <td class="py-3 px-2">{{ nomSource(p) }}</td>
                  <td class="py-3 px-2 max-w-64 break-words">{{ p.besoins || '—' }}</td>
                  <td class="py-3 px-2">
                    <span class="flex flex-wrap gap-1.5">
                      <span :class="[badge, statutProspect(p.statut).classe]">{{ statutProspect(p.statut).libelle }}</span>
                      <span v-if="p.accordOffresLe" :class="[badge, 'border border-foret text-foret']">Offres acceptées</span>
                    </span>
                    <span v-for="e in etapesProspect(p)" :key="e" class="mt-1 block text-gris">{{ e }}</span>
                  </td>
                  <td class="py-3 px-2 min-w-72">
                    <ActionsParticipant :participant="p" :mode="mode" :ecriture="ecriture" :est-admin="estAdmin" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <nav v-if="pages > 1" class="flex items-center justify-center gap-3" aria-label="Pages des participants">
            <button type="button" :disabled="page <= 1" :class="`${bouton} bg-white border border-creme2 text-foret`" @click="page--">Précédente</button>
            <span class="text-xs">Page {{ page }} sur {{ pages }}</span>
            <button type="button" :disabled="page >= pages" :class="`${bouton} bg-white border border-creme2 text-foret`" @click="page++">Suivante</button>
          </nav>
        </template>
      </template>
    </section>
  </div>
</template>
