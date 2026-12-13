<script setup lang="ts">
import { ref, computed } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import Swal from 'sweetalert2'
import { Send } from 'lucide-vue-next'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { messageErreur } from '@/services/erreurs'
import {
  CANAUX, LIMITES_MESSAGE, REGLE_OFFRE, TYPES_MESSAGE, dateHeure,
  type Canal, type ClientMessage, type DetailEnvoi, type ResumeEnvoi, type TypeMessage,
} from '@/config/messagesGroupes'
import ChoixDestinataires from './ChoixDestinataires.vue'
import RedactionMessage from './RedactionMessage.vue'
import SuiviEnvoi from './SuiviEnvoi.vue'

// Messages groupés aux clients inscrits (docs-internes/admin/CONTRAT-messages-groupes.md) : e-mail envoyé par le
// serveur et file de liens WhatsApp. Section « messages » : admin et coordinateur ; le serveur fait foi et journalise.

const auth = useAuthStore()
const queryClient = useQueryClient()
const ecriture = computed(() => peutEcrire(auth.role.value, 'messages'))

const onglet = ref<'nouveau' | 'historique'>(ecriture.value ? 'nouveau' : 'historique')
const envoiOuvert = ref<string | null>(null)
function ouvrir(id: string) {
  envoiOuvert.value = id
  window.scrollTo({ top: 0 })
}

// --- Historique : chargé à la première ouverture de l'onglet ---
const { data: historique, isLoading, isError } = useQuery({
  queryKey: ['messages-historique'],
  queryFn: async (): Promise<ResumeEnvoi[]> => (await api.get('/api/admin/messages')).data,
  enabled: computed(() => onglet.value === 'historique' && !envoiOuvert.value),
})
const libellesCanaux = (canaux: Canal[]) => CANAUX.filter(c => canaux.includes(c.id)).map(c => c.libelle)
const libelleType = (type: TypeMessage) => TYPES_MESSAGE.find(t => t.id === type)?.libelle ?? type

// --- Nouveau message ---
const type = ref<TypeMessage | ''>('') // Choisi par l'équipe avant l'envoi : jamais d'offre par défaut
const coches = ref(new Map<string, ClientMessage>())
const canaux = ref<Canal[]>(['email', 'whatsapp'])
const objet = ref('')
const texte = ref('')
const nomApercu = computed(() => coches.value.values().next().value?.username ?? '')
const email = computed(() => canaux.value.includes('email'))
const envoi = ref(false)
const erreur = ref('')

function controler(): string {
  const n = coches.value.size
  if (!type.value) return 'Choisissez le type du message : information ou offre.'
  if (!n) return 'Cochez au moins un client.'
  if (n > LIMITES_MESSAGE.destinataires) return `${LIMITES_MESSAGE.destinataires} destinataires au plus par envoi : vous en avez coché ${n}.`
  if (!canaux.value.length) return 'Choisissez l\'e-mail, WhatsApp ou les deux.'
  if (email.value && n > LIMITES_MESSAGE.destinatairesEmail) return `${LIMITES_MESSAGE.destinatairesEmail} destinataires au plus par envoi d'e-mails.`
  if (email.value && !objet.value.trim()) return 'Écrivez l\'objet de l\'e-mail.'
  if (!texte.value.trim()) return 'Écrivez le message.'
  return ''
}

async function envoyer() {
  if (envoi.value) return
  erreur.value = controler()
  if (erreur.value) return
  const n = coches.value.size
  const whatsapp = canaux.value.includes('whatsapp')
  const choix = await Swal.fire({
    titleText: `Envoyer ${type.value === 'offre' ? 'cette offre' : 'cette information'} à ${n} client${n > 1 ? 's' : ''} ?`,
    text: email.value
      ? `Les e-mails partent tout de suite.${whatsapp ? ' La file WhatsApp s’ouvre ensuite : un clic par client.' : ''}`
      : 'La file WhatsApp s’ouvre ensuite : un clic par client.',
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Envoyer',
    cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    allowOutsideClick: false, // Un double clic sur « Envoyer à N clients » ne referme pas la confirmation
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (!choix.isConfirmed) return
  envoi.value = true
  try {
    const { data } = await api.post<DetailEnvoi>('/api/admin/messages', {
      type: type.value,
      canaux: canaux.value,
      ...(email.value ? { objet: objet.value.trim() } : {}),
      texte: texte.value.trim(),
      destinataires: [...coches.value.keys()],
    })
    queryClient.setQueryData(['message', data._id], data)
    queryClient.invalidateQueries({ queryKey: ['messages-historique'] })
    coches.value = new Map()
    type.value = ''
    objet.value = ''
    texte.value = ''
    ouvrir(data._id)
  } catch (err) {
    // Refus du serveur (client désinscrit entre-temps, limite…) : affiché tel quel, la saisie est gardée
    erreur.value = messageErreur(err, 'L\'envoi n\'a pas pu être fait. Réessayez dans quelques minutes.')
  } finally {
    envoi.value = false
  }
}

const carte = 'bg-white rounded-2xl p-4 space-y-3'
const boutonOnglet = (actif: boolean) => [
  'cursor-pointer min-h-11 px-4 rounded-full text-xs font-bold whitespace-nowrap border',
  actif ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2',
]
</script>

<template>
  <div class="space-y-5 text-sm text-gris">
    <!-- En-tête -->
    <div class="bg-white p-4 rounded-2xl">
      <h1 class="font-display font-bold text-xl text-noir flex items-center gap-2"><Send class="w-5 h-5 text-or-deep" aria-hidden="true" /> Messages groupés</h1>
      <p class="text-xs mt-1">
        Un message aux clients inscrits : par e-mail (envoyé par le serveur) et par WhatsApp (un clic par client).
        Un client désinscrit ne reçoit plus aucun message groupé ; les messages liés à ses commandes et à leur renouvellement continuent.
      </p>
      <p v-if="!ecriture" class="text-xs mt-2">Lecture seule.</p>
    </div>

    <SuiviEnvoi v-if="envoiOuvert" :id="envoiOuvert" :ecriture="ecriture" @fermer="envoiOuvert = null" />

    <template v-else>
      <div v-if="ecriture" v-onglets role="tablist" aria-label="Messages groupés" class="flex gap-2 overflow-x-auto pb-1">
        <button id="onglet-nouveau" type="button" role="tab" :aria-selected="onglet === 'nouveau'" aria-controls="panneau-nouveau" :class="boutonOnglet(onglet === 'nouveau')" @click="onglet = 'nouveau'">
          Nouveau message
        </button>
        <button id="onglet-historique" type="button" role="tab" :aria-selected="onglet === 'historique'" aria-controls="panneau-historique" :class="boutonOnglet(onglet === 'historique')" @click="onglet = 'historique'">
          Historique
        </button>
      </div>

      <!-- Nouveau message (pas de <form> : Entrée dans la recherche ne doit pas envoyer) -->
      <div v-if="ecriture && onglet === 'nouveau'" id="panneau-nouveau" role="tabpanel" aria-labelledby="onglet-nouveau" class="space-y-5">
        <fieldset :class="carte">
          <legend class="float-left w-full font-bold text-noir">1. Type de message</legend>
          <div class="clear-left pt-3 flex flex-wrap gap-2">
            <label v-for="t in TYPES_MESSAGE" :key="t.id" class="cursor-pointer">
              <input v-model="type" :value="t.id" type="radio" name="messages-type" class="peer sr-only" />
              <span class="inline-flex items-center min-h-11 px-4 rounded-full border text-xs font-bold bg-white text-gris border-creme2 peer-checked:bg-foret peer-checked:text-white peer-checked:border-foret peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-or">{{ t.libelle }}</span>
            </label>
          </div>
          <p class="text-xs p-2.5 rounded-xl bg-creme text-noir font-semibold">{{ REGLE_OFFRE }}</p>
          <p class="text-xs">Une offre ne part qu'aux clients qui l'ont acceptée ou qui ont déjà été livrés : les autres sont grisés.</p>
        </fieldset>

        <section :class="carte" aria-labelledby="titre-destinataires">
          <h2 id="titre-destinataires" class="font-bold text-noir">2. Destinataires</h2>
          <ChoixDestinataires v-model="coches" :ecriture="ecriture" :type="type" />
        </section>

        <section :class="carte" aria-labelledby="titre-message">
          <h2 id="titre-message" class="font-bold text-noir">3. Message</h2>
          <RedactionMessage v-model:canaux="canaux" v-model:objet="objet" v-model:texte="texte" :nombre="coches.size" :nom-apercu="nomApercu" />
        </section>

        <section :class="carte" aria-labelledby="titre-envoi-nouveau">
          <h2 id="titre-envoi-nouveau" class="font-bold text-noir">4. Envoi</h2>
          <p v-if="coches.size > LIMITES_MESSAGE.destinataires" class="p-2.5 rounded-xl bg-or/15 text-xs font-semibold text-noir">
            {{ LIMITES_MESSAGE.destinataires }} destinataires au plus par envoi : vous en avez coché {{ coches.size }}.
          </p>
          <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
          <button
            type="button" :disabled="envoi" :aria-busy="envoi"
            class="cursor-pointer inline-flex items-center justify-center gap-2 min-h-11 w-full sm:w-auto px-5 rounded-xl bg-foret text-white font-bold text-xs hover:bg-savane disabled:opacity-60"
            @click="envoyer"
          >
            <Send class="w-4 h-4" aria-hidden="true" />
            {{ envoi ? 'Envoi…' : `Envoyer à ${coches.size} client${coches.size > 1 ? 's' : ''}` }}
          </button>
        </section>
      </div>

      <!-- Historique -->
      <section
        v-else id="panneau-historique" class="space-y-3" aria-labelledby="titre-historique"
        :role="ecriture ? 'tabpanel' : undefined"
      >
        <h2 id="titre-historique" class="font-bold text-noir">Envois passés</h2>
        <p v-if="isLoading" class="bg-white rounded-2xl p-6 text-center" role="status">Chargement des envois…</p>
        <p v-else-if="isError" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center" role="alert">Les envois n'ont pas pu être chargés.</p>
        <p v-else-if="!historique?.length" class="bg-white rounded-2xl p-6 text-center">Aucun message groupé pour le moment.</p>
        <ul v-else class="grid grid-cols-1 lg:grid-cols-2 gap-3" aria-label="Envois passés">
          <li v-for="e in historique" :key="e._id" class="bg-white rounded-2xl p-4 space-y-2">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <p class="min-w-0 font-bold text-noir break-words">{{ e.objet || e.extrait }}</p>
              <div class="flex flex-wrap gap-1.5">
                <span class="px-2 py-0.5 rounded-full text-[11px] font-bold" :class="e.type === 'offre' ? 'bg-or/25 text-noir' : 'bg-foret/10 text-foret'">{{ libelleType(e.type) }}</span>
                <span v-for="c in libellesCanaux(e.canaux)" :key="c" class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-creme2 text-noir">{{ c }}</span>
              </div>
            </div>
            <p v-if="e.objet" class="text-xs break-words">{{ e.extrait }}</p>
            <p class="text-xs">
              {{ dateHeure(e.createdAt) }} · {{ e.auteur || 'équipe' }} ·
              {{ e.compteurs.destinataires }} destinataire{{ e.compteurs.destinataires > 1 ? 's' : '' }}
            </p>
            <p class="text-xs text-noir">
              <template v-if="e.canaux.includes('email')">E-mail : {{ e.compteurs.emailEnvoyes }} envoyé{{ e.compteurs.emailEnvoyes > 1 ? 's' : '' }}, {{ e.compteurs.emailEchecs }} échec{{ e.compteurs.emailEchecs > 1 ? 's' : '' }}</template>
              <template v-if="e.canaux.length > 1"> · </template>
              <template v-if="e.canaux.includes('whatsapp')">WhatsApp : {{ e.compteurs.whatsappFait }} / {{ e.compteurs.whatsappFait + e.compteurs.whatsappAFaire }}</template>
            </p>
            <button
              type="button"
              :class="['cursor-pointer min-h-11 px-4 rounded-xl text-xs font-bold', ecriture && e.compteurs.whatsappAFaire ? 'bg-foret text-white hover:bg-savane' : 'bg-creme text-foret hover:bg-creme2']"
              @click="ouvrir(e._id)"
            >
              {{ ecriture && e.compteurs.whatsappAFaire ? `Reprendre la file WhatsApp (${e.compteurs.whatsappAFaire} à envoyer)` : 'Voir le détail' }}
            </button>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
