<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import {
  CANAUX, TYPES_MESSAGE, dateHeure, lienWhatsAppClient, type DestinataireEnvoi, type DetailEnvoi, type EtatWhatsApp,
} from '@/config/messagesGroupes'

// Suivi d'un envoi : résultat de l'e-mail et file WhatsApp (un clic par client ouvre WhatsApp avec le message
// personnalisé par le serveur ; le porteur appuie lui-même sur Envoyer).

const props = defineProps<{ id: string; ecriture: boolean }>()
const emit = defineEmits<{ fermer: [] }>()
const toast = useToast()
const queryClient = useQueryClient()

const cle = computed(() => ['message', props.id])
const { data: envoi, isLoading, isError } = useQuery({
  queryKey: cle,
  queryFn: async (): Promise<DetailEnvoi> => (await api.get(`/api/admin/messages/${props.id}`)).data,
  staleTime: 30_000, // Réponse de l'envoi déjà en cache : pas de second chargement tout de suite
})

const titre = ref<HTMLElement | null>(null)
onMounted(() => titre.value?.focus())

const libelleType = computed(() => TYPES_MESSAGE.find(t => t.id === envoi.value?.type)?.libelle ?? '')
const nomsCanaux = computed(() => CANAUX.filter(c => envoi.value?.canaux.includes(c.id)).map(c => c.libelle).join(' et '))
const destinataires = computed(() => envoi.value?.destinataires ?? [])
const emailEnvoyes = computed(() => destinataires.value.filter(d => d.email === 'envoye').length)
const emailEchecs = computed(() => destinataires.value.filter(d => d.email === 'echec').length)
const causes = computed(() => [...new Set(destinataires.value.filter(d => d.email === 'echec').map(d => d.erreur || 'Cause inconnue'))])
const file = computed(() => destinataires.value.filter(d => d.whatsapp !== null))
const faits = computed(() => file.value.filter(d => d.whatsapp === 'fait').length)
const sansTelephone = computed(() => destinataires.value.length - file.value.length)

// Suivi de la file, affiché tout de suite et annulé si le serveur refuse
const enCours = ref<string | null>(null)
async function marquer(d: DestinataireEnvoi, fait: boolean) {
  const avant = d.whatsapp
  const changer = (etat: EtatWhatsApp) => queryClient.setQueryData<DetailEnvoi>(cle.value, e => e && {
    ...e, destinataires: e.destinataires.map(x => (x.user === d.user ? { ...x, whatsapp: etat } : x)),
  })
  changer(fait ? 'fait' : 'a_faire')
  enCours.value = d.user
  try {
    await api.patch(`/api/admin/messages/${props.id}/whatsapp/${d.user}`, { fait })
  } catch (err) {
    changer(avant)
    toast.error(messageErreur(err, 'Le suivi de la file n\'a pas pu être enregistré.'))
  } finally {
    enCours.value = null
    queryClient.invalidateQueries({ queryKey: ['messages-historique'] })
  }
}

const sousTitre = 'font-bold text-noir'
</script>

<template>
  <section class="bg-white rounded-2xl p-4 space-y-4" aria-labelledby="titre-envoi">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 id="titre-envoi" ref="titre" tabindex="-1" class="font-bold text-noir outline-none">
        Envoi{{ envoi ? ` du ${dateHeure(envoi.createdAt)}` : '' }}
      </h2>
      <button type="button" class="cursor-pointer min-h-11 px-4 rounded-xl border border-creme2 bg-white text-xs font-bold text-foret hover:bg-creme" @click="emit('fermer')">
        <span aria-hidden="true">←</span> Retour
      </button>
    </div>

    <p v-if="isLoading" class="p-4 text-center" role="status">Chargement de l'envoi…</p>
    <p v-else-if="isError" class="p-4 rounded-xl bg-red-50 text-red-700 text-center" role="alert">L'envoi n'a pas pu être chargé.</p>
    <template v-else-if="envoi">
      <p class="text-xs">
        <template v-if="libelleType">{{ libelleType }} · </template>Par {{ envoi.auteur || 'un membre de l’équipe' }} · {{ nomsCanaux }} ·
        {{ destinataires.length }} destinataire{{ destinataires.length > 1 ? 's' : '' }}
      </p>
      <details class="rounded-xl border border-creme2 p-3">
        <summary class="cursor-pointer min-h-11 flex items-center font-bold text-noir">Message envoyé</summary>
        <p v-if="envoi.objet" class="mt-2 text-xs break-words"><span class="font-bold text-noir">Objet :</span> {{ envoi.objet }}</p>
        <p class="mt-2 text-sm text-noir whitespace-pre-line break-words">{{ envoi.texte }}</p>
      </details>

      <!-- E-mail -->
      <div v-if="envoi.canaux.includes('email')" class="rounded-xl border border-creme2 p-3 space-y-1">
        <h3 :class="sousTitre">E-mail</h3>
        <p>
          <strong class="text-foret">{{ emailEnvoyes }} envoyé{{ emailEnvoyes > 1 ? 's' : '' }}</strong> ·
          <strong :class="emailEchecs ? 'text-red-700' : 'text-noir'">{{ emailEchecs }} échec{{ emailEchecs > 1 ? 's' : '' }}</strong>
        </p>
        <ul v-if="causes.length" class="text-xs list-disc pl-5" aria-label="Causes des échecs">
          <li v-for="c in causes" :key="c" class="break-words">{{ c }}</li>
        </ul>
      </div>

      <!-- File WhatsApp -->
      <div v-if="envoi.canaux.includes('whatsapp')" class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 :class="sousTitre">File WhatsApp</h3>
          <p class="font-bold text-noir" role="status">{{ faits }} / {{ file.length }}</p>
        </div>
        <div class="h-2 rounded-full bg-creme2 overflow-hidden" aria-hidden="true">
          <div class="h-full bg-foret transition-all" :style="{ width: file.length ? `${(faits / file.length) * 100}%` : '0%' }"></div>
        </div>
        <p v-if="sansTelephone" class="text-xs">
          {{ sansTelephone }} client{{ sansTelephone > 1 ? 's' : '' }} sans téléphone {{ sansTelephone > 1 ? 'ne sont' : 'n’est' }} pas dans la file.
        </p>
        <p v-if="ecriture && file.length" class="text-xs">Chaque bouton ouvre WhatsApp avec le message prêt : appuyez sur Envoyer dans WhatsApp, puis revenez ici.</p>
        <p v-if="!file.length" class="p-4 text-center">Aucun client à joindre sur WhatsApp.</p>
        <ul v-else class="rounded-xl border border-creme2 divide-y divide-creme2" aria-label="File WhatsApp">
          <li v-for="d in file" :key="d.user" class="flex flex-wrap items-center justify-between gap-2 p-3" :class="d.whatsapp === 'fait' && 'bg-creme'">
            <div class="min-w-0">
              <p class="font-bold text-noir break-words">{{ d.username || 'Sans nom' }}</p>
              <p class="text-xs">{{ d.telephone }}</p>
            </div>
            <template v-if="ecriture">
              <a
                v-if="d.whatsapp === 'a_faire'" :href="lienWhatsAppClient(d.telephone ?? '', d.texteWhatsApp)" target="_blank" rel="noopener noreferrer"
                :aria-label="`Ouvrir WhatsApp pour ${d.username || 'ce client'} (nouvel onglet)`"
                class="inline-flex items-center min-h-11 px-4 rounded-xl bg-foret text-white text-xs font-bold hover:bg-savane"
                @click="marquer(d, true)"
              >Ouvrir WhatsApp</a>
              <span v-else class="inline-flex flex-wrap items-center gap-2">
                <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-foret/10 text-foret">Fait</span>
                <button
                  type="button" :disabled="enCours === d.user" class="cursor-pointer min-h-11 px-3 rounded-xl bg-white border border-creme2 text-gris text-xs font-bold hover:bg-creme2 disabled:opacity-60"
                  :aria-label="`Remettre à faire : ${d.username || 'ce client'}`" @click="marquer(d, false)"
                >Remettre à faire</button>
              </span>
            </template>
            <span v-else class="px-2 py-0.5 rounded-full text-[11px] font-bold" :class="d.whatsapp === 'fait' ? 'bg-foret/10 text-foret' : 'bg-or/25 text-noir'">
              {{ d.whatsapp === 'fait' ? 'Fait' : 'À faire' }}
            </span>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>
