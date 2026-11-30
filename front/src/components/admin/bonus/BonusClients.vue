<script setup lang="ts">
import { ref, reactive, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import { Gift, Check, RotateCcw, X, Search } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { formaterFcfa } from '@/config/vip'
import {
  TYPES_BONUS, LIBELLE_BONUS, MOTIF_ANNULATION, MONTANT_BONUS_MAX, longueurTexte, type StatutBonus, type TypeBonus,
} from '@/config/bonus'

// Bonus des clients : produit offert, réduction, remplacement d'un produit manquant ou abîmé… Saisis ici par l'admin,
// visibles du client dans l'onglet « Bonus » de son espace. Section « bonus » : écriture admin, lecture coordinateur
// (le serveur fait foi et journalise tout). Un bonus ne change jamais le prix d'une commande.

interface BonusAdmin {
  id: string
  client: { id: string | null; nom: string; telephone: string }
  type: TypeBonus
  libelle: string
  montant: number | null
  statut: StatutBonus
  commandeReference: string | null
  motifAnnulation: string
  creeLe: string
  remisLe: string | null
  creePar: string | null
}
interface ClientTrouve { id: string; nom: string; telephone: string; email: string }

const auth = useAuthStore()
const toast = useToast()
const queryClient = useQueryClient()
const ecriture = computed(() => peutEcrire(auth.role.value, 'bonus'))

const dateFr = (d: string | null) =>
  (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Porto-Novo' }) : '')

// --- Liste filtrée par statut ---
const FILTRES: { id: StatutBonus | ''; libelle: string }[] = [
  { id: 'À remettre', libelle: 'À remettre' },
  { id: 'Remis', libelle: 'Remis' },
  { id: 'Annulé', libelle: 'Annulé' },
  { id: '', libelle: 'Tous' },
]
const statut = ref<StatutBonus | ''>('À remettre')
const { data: bonus, isLoading, isError } = useQuery({
  queryKey: ['bonus', statut],
  queryFn: async () => (await api.get('/api/admin/bonus', { params: statut.value ? { statut: statut.value } : {} })).data.bonus as BonusAdmin[],
})

// --- Nouveau bonus (admin) : client cherché par nom, téléphone ou e-mail, après une courte attente ---
const recherche = ref('')
const resultats = ref<ClientTrouve[]>([])
const rechercheFaite = ref(false)
const rechercheEnCours = ref(false)
const erreurRecherche = ref('')
const client = ref<ClientTrouve | null>(null)
const champRecherche = ref<HTMLInputElement | null>(null)
let minuterie: number | undefined
let numeroRecherche = 0 // Seule la réponse à la dernière saisie s'affiche

watch(recherche, (valeur) => {
  window.clearTimeout(minuterie)
  const n = ++numeroRecherche
  const q = valeur.trim()
  resultats.value = []
  rechercheFaite.value = false
  erreurRecherche.value = ''
  rechercheEnCours.value = false
  if (q.length < 2) return
  minuterie = window.setTimeout(async () => {
    rechercheEnCours.value = true
    try {
      const { data } = await api.get('/api/admin/bonus/clients', { params: { q } })
      if (n !== numeroRecherche) return
      resultats.value = data.clients ?? []
      rechercheFaite.value = true
    } catch (err) {
      if (n === numeroRecherche) erreurRecherche.value = messageErreur(err, 'Recherche impossible pour le moment.')
    } finally {
      if (n === numeroRecherche) rechercheEnCours.value = false
    }
  }, 350)
})
onBeforeUnmount(() => window.clearTimeout(minuterie))

function choisirClient(c: ClientTrouve) {
  client.value = c
  recherche.value = ''
}
async function changerClient() {
  client.value = null
  await nextTick()
  champRecherche.value?.focus()
}

const form = reactive({ type: TYPES_BONUS[0] as TypeBonus, libelle: '', montant: '' as number | '', commandeReference: '' })
const longueurLibelle = computed(() => longueurTexte(form.libelle))
const reduction = computed(() => form.type === 'Réduction')
const envoi = ref(false)
const erreurCreation = ref('')

async function creer() {
  if (envoi.value) return
  erreurCreation.value = ''
  if (!client.value) {
    erreurCreation.value = 'Choisissez le client.'
    return
  }
  if (longueurLibelle.value < LIBELLE_BONUS.min || longueurLibelle.value > LIBELLE_BONUS.max) {
    erreurCreation.value = `Le texte du bonus doit faire entre ${LIBELLE_BONUS.min} et ${LIBELLE_BONUS.max} caractères.`
    return
  }
  if (reduction.value && !(Number(form.montant) >= 1)) {
    erreurCreation.value = 'Indiquez le montant de la réduction (1 FCFA au moins).'
    return
  }
  envoi.value = true
  try {
    const { data } = await api.post('/api/admin/bonus', {
      userId: client.value.id,
      type: form.type,
      libelle: form.libelle.trim(),
      ...(form.montant === '' ? {} : { montant: Number(form.montant) }),
      ...(form.commandeReference.trim() ? { commandeReference: form.commandeReference.trim().toUpperCase() } : {}),
    })
    toast.success(data.message)
    client.value = null
    form.libelle = ''
    form.montant = ''
    form.commandeReference = ''
    queryClient.invalidateQueries({ queryKey: ['bonus'] })
  } catch (err) {
    // Refus du serveur (client désactivé, commande d'un autre client…) : affiché tel quel, la saisie est gardée
    erreurCreation.value = messageErreur(err, "Le bonus n'a pas pu être ajouté.")
  } finally {
    envoi.value = false
  }
}

// --- Changement de statut (admin) ---
const actionEnCours = ref<string | null>(null)

async function changerStatut(b: BonusAdmin, nouveau: StatutBonus, motif?: string) {
  actionEnCours.value = b.id
  try {
    const { data } = await api.patch(`/api/admin/bonus/${b.id}/statut`, { statut: nouveau, ...(motif ? { motif } : {}) })
    toast.success(data.message)
  } catch (err) {
    toast.error(messageErreur(err, 'Action impossible.')) // 409 : passage interdit ou bonus modifié entre-temps
  } finally {
    actionEnCours.value = null
    queryClient.invalidateQueries({ queryKey: ['bonus'] })
  }
}

async function annuler(b: BonusAdmin) {
  const choix = await Swal.fire({
    title: `Annuler ce bonus pour ${b.client.nom} ?`,
    text: 'Il disparaît de l’espace du client. Le motif reste interne.',
    icon: 'warning',
    input: 'textarea',
    inputLabel: 'Motif de l’annulation (obligatoire)',
    inputPlaceholder: 'Ex. saisi par erreur, doublon',
    inputAttributes: { maxlength: String(MOTIF_ANNULATION.max), 'aria-label': 'Motif de l’annulation' },
    inputValidator: (valeur: string) => {
      const n = longueurTexte(valeur ?? '')
      return n < MOTIF_ANNULATION.min || n > MOTIF_ANNULATION.max
        ? `Indiquez le motif (${MOTIF_ANNULATION.min} à ${MOTIF_ANNULATION.max} caractères).`
        : null
    },
    showCancelButton: true,
    confirmButtonText: 'Annuler le bonus',
    cancelButtonText: 'Garder le bonus',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (!choix.isConfirmed) return
  await changerStatut(b, 'Annulé', String(choix.value).trim())
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
const boutonFiltre = (actif: boolean) => [
  'cursor-pointer min-h-11 px-4 rounded-full text-xs font-bold whitespace-nowrap border',
  actif ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2',
]
const CLASSES_STATUT: Record<StatutBonus, string> = {
  'À remettre': 'bg-or/25 text-noir',
  'Remis': 'bg-foret/10 text-foret',
  'Annulé': 'bg-creme2 text-gris',
}
</script>

<template>
  <div class="space-y-5 text-sm text-gris">
    <!-- En-tête -->
    <div class="bg-white p-4 rounded-2xl">
      <h1 class="font-display font-bold text-xl text-noir flex items-center gap-2"><Gift class="w-5 h-5 text-or-deep" aria-hidden="true" /> Bonus clients</h1>
      <p class="text-xs mt-1">
        Produit offert, remplacement d'un produit manquant ou abîmé, geste commercial : le client le voit dans l'onglet « Bonus » de son espace.
      </p>
      <p class="text-xs mt-2 p-2.5 rounded-xl bg-creme text-noir font-semibold">
        Un bonus ne change pas le prix d'une commande. Une réduction s'applique par la remise de la commande (écran Commandes).
      </p>
      <p v-if="!ecriture" class="text-xs mt-2">Lecture seule.</p>
    </div>

    <!-- Nouveau bonus (admin) -->
    <form v-if="ecriture" class="bg-white rounded-2xl p-4 space-y-3" aria-labelledby="titre-nouveau-bonus" @submit.prevent="creer">
      <h2 id="titre-nouveau-bonus" class="font-bold text-noir">Nouveau bonus</h2>

      <!-- Client -->
      <div v-if="client" class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-foret/30 bg-foret/5">
        <p class="min-w-0 text-noir">
          <span class="block text-xs font-bold text-gris">Client</span>
          <strong>{{ client.nom }}</strong>
          <span class="block text-xs text-gris break-all">{{ [client.telephone, client.email].filter(Boolean).join(' · ') }}</span>
        </p>
        <button type="button" class="cursor-pointer min-h-11 px-3 rounded-xl border border-creme2 bg-white text-xs font-bold text-foret" @click="changerClient">Changer</button>
      </div>
      <div v-else>
        <label for="bonus-recherche" class="block text-xs font-bold text-noir">Client *</label>
        <div class="relative">
          <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 mt-0.5 text-gris" aria-hidden="true" />
          <input
            id="bonus-recherche" ref="champRecherche" v-model="recherche" type="search" autocomplete="off" maxlength="60"
            :class="[champ, 'pl-9']" placeholder="Nom, téléphone ou e-mail" aria-describedby="aide-recherche"
          />
        </div>
        <p id="aide-recherche" class="text-xs mt-1">2 caractères au moins.</p>
        <p v-if="rechercheEnCours" class="text-xs mt-2" role="status">Recherche…</p>
        <p v-else-if="erreurRecherche" class="text-xs mt-2 text-red-700 font-semibold" role="alert">{{ erreurRecherche }}</p>
        <p v-else-if="rechercheFaite && !resultats.length" class="text-xs mt-2" role="status">Aucun client trouvé.</p>
        <ul v-if="resultats.length" class="mt-2 rounded-xl border border-creme2 divide-y divide-creme2 max-h-64 overflow-y-auto" aria-label="Clients trouvés">
          <li v-for="c in resultats" :key="c.id">
            <button type="button" class="cursor-pointer w-full text-left min-h-11 px-3 py-2 hover:bg-creme focus-visible:bg-creme" @click="choisirClient(c)">
              <span class="block font-bold text-noir">{{ c.nom }}</span>
              <span class="block text-xs break-all">{{ [c.telephone, c.email].filter(Boolean).join(' · ') }}</span>
            </button>
          </li>
        </ul>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label class="block text-xs font-bold text-noir">Type *
          <select v-model="form.type" :class="champ">
            <option v-for="t in TYPES_BONUS" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="block text-xs font-bold text-noir">Montant (FCFA){{ reduction ? ' *' : '' }}
          <input
            v-model.number="form.montant" type="number" inputmode="numeric" step="1" :min="reduction ? 1 : 0" :max="MONTANT_BONUS_MAX"
            :required="reduction" :class="champ" :placeholder="reduction ? 'Obligatoire' : 'Facultatif'"
          />
        </label>
        <label class="block text-xs font-bold text-noir">Commande (facultatif)
          <input
            v-model="form.commandeReference" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false"
            :class="[champ, 'uppercase placeholder:normal-case']" placeholder="Ex. CMD-0042"
          />
        </label>
      </div>

      <div>
        <label for="bonus-libelle" class="block text-xs font-bold text-noir">Texte visible du client *</label>
        <textarea
          id="bonus-libelle" v-model="form.libelle" rows="2" required :maxlength="LIBELLE_BONUS.max" :class="[champ, 'resize-none']"
          placeholder="Ex. 1 kg de riz offert à votre prochaine livraison" aria-describedby="compteur-libelle"
        ></textarea>
        <p id="compteur-libelle" class="text-xs mt-1 text-right" :class="longueurLibelle > 0 && longueurLibelle < LIBELLE_BONUS.min ? 'text-red-700 font-semibold' : ''">
          {{ longueurLibelle }} / {{ LIBELLE_BONUS.max }} caractères<template v-if="longueurLibelle > 0 && longueurLibelle < LIBELLE_BONUS.min"> ({{ LIBELLE_BONUS.min }} au moins)</template>
        </p>
      </div>

      <p v-if="erreurCreation" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreurCreation }}</p>
      <button type="submit" :disabled="envoi" class="cursor-pointer min-h-11 w-full sm:w-auto px-5 rounded-xl bg-foret text-white font-bold text-xs hover:bg-savane disabled:opacity-60">
        {{ envoi ? 'Ajout…' : 'Ajouter le bonus' }}
      </button>
    </form>

    <!-- Filtres -->
    <div role="group" aria-label="Filtrer par statut" class="flex flex-wrap gap-2">
      <button v-for="f in FILTRES" :key="f.libelle" type="button" :aria-pressed="statut === f.id" :class="boutonFiltre(statut === f.id)" @click="statut = f.id">
        {{ f.libelle }}
      </button>
    </div>

    <!-- Liste -->
    <p v-if="isLoading" class="bg-white rounded-2xl p-6 text-center" role="status">Chargement des bonus…</p>
    <p v-else-if="isError" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center" role="alert">Les bonus n'ont pas pu être chargés.</p>
    <p v-else-if="!bonus?.length" class="bg-white rounded-2xl p-6 text-center">Aucun bonus{{ statut ? ` « ${statut} »` : '' }} pour le moment.</p>
    <ul v-else class="grid grid-cols-1 lg:grid-cols-2 gap-3" aria-label="Bonus">
      <li v-for="b in bonus" :key="b.id" class="bg-white rounded-2xl p-4 space-y-2" :class="{ 'opacity-75': b.statut === 'Annulé' }">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-noir">{{ b.client.nom }}</p>
            <p v-if="b.client.telephone" class="text-xs">{{ b.client.telephone }}</p>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-creme2 text-noir">{{ b.type }}</span>
            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold" :class="CLASSES_STATUT[b.statut]">{{ b.statut }}</span>
          </div>
        </div>
        <p class="text-noir font-semibold break-words">{{ b.libelle }}</p>
        <p v-if="b.montant !== null || b.commandeReference" class="text-xs flex flex-wrap gap-x-3">
          <span v-if="b.montant !== null" class="font-bold text-foret">{{ b.type === 'Réduction' ? '−' : '' }}{{ formaterFcfa(b.montant) }}</span>
          <span v-if="b.commandeReference">Commande {{ b.commandeReference }}</span>
        </p>
        <p v-if="b.statut === 'Annulé' && b.motifAnnulation" class="text-xs">Motif de l'annulation : {{ b.motifAnnulation }}</p>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-creme2">
          <p class="text-[11px]">
            Créé le {{ dateFr(b.creeLe) }}<template v-if="b.creePar"> par {{ b.creePar }}</template><template v-if="b.remisLe"> · remis le {{ dateFr(b.remisLe) }}</template>
          </p>
          <div v-if="ecriture && b.statut !== 'Annulé'" class="flex flex-wrap gap-2">
            <template v-if="b.statut === 'À remettre'">
              <button type="button" :disabled="actionEnCours === b.id" class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl bg-foret text-white text-xs font-bold hover:bg-savane disabled:opacity-60" @click="changerStatut(b, 'Remis')">
                <Check class="w-4 h-4" aria-hidden="true" /> Marquer remis
              </button>
              <button type="button" :disabled="actionEnCours === b.id" class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl border border-red-200 text-red-700 text-xs font-bold hover:bg-red-50 disabled:opacity-60" @click="annuler(b)">
                <X class="w-4 h-4" aria-hidden="true" /> Annuler
              </button>
            </template>
            <button v-else type="button" :disabled="actionEnCours === b.id" class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl bg-creme text-gris text-xs font-bold hover:bg-creme2 disabled:opacity-60" @click="changerStatut(b, 'À remettre')">
              <RotateCcw class="w-4 h-4" aria-hidden="true" /> Remettre à remettre
            </button>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
