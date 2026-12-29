<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { API_PROSPECTION, peutDireOui, prochainMessage, type MessageProspect, type ModeOffre, type Prospect } from '@/config/prospection'

// Actions sur un participant (carte, ligne du tableau, file) : WhatsApp ouvert avec le message construit par le serveur,
// puis envoi enregistré ; OUI, commande, STOP (ou NON, ou mauvais numéro) et effacement. Le serveur fait foi et refuse le reste.

const props = defineProps<{ participant: Prospect; mode: ModeOffre | null; ecriture: boolean; estAdmin: boolean }>()
const emit = defineEmits<{ fait: [action: string] }>()
const toast = useToast()
const queryClient = useQueryClient()

const url = computed(() => `${API_PROSPECTION}/prospects/${props.participant._id}`)
const nom = computed(() => props.participant.prenom || 'participant sans prénom')
const message = computed(() => prochainMessage(props.participant, props.mode))
const statut = computed(() => props.participant.statut)
const enCours = ref('')
const erreur = ref('')
const STYLE_SWAL = { confirmButtonColor: 'var(--color-foret)', cancelButtonColor: 'var(--color-gris)', customClass: { popup: 'rounded-2xl font-body' } }

async function ouvrirWhatsApp() {
  if (enCours.value) return
  // Onglet ouvert pendant le clic : ouvert après l'appel au serveur, il serait bloqué sur téléphone
  const fenetre = window.open('', '_blank')
  if (fenetre) fenetre.opener = null
  enCours.value = 'whatsapp'
  erreur.value = ''
  let lien = ''
  try {
    const { data } = await api.get<MessageProspect>(`${url.value}/message`)
    lien = data.lien
    if (fenetre) fenetre.location.href = lien
    await api.post(`${url.value}/contacte`, { type: data.type })
    emit('fait', 'contacte')
  } catch (err) {
    if (!lien) fenetre?.close() // 409 (participant exclu, offre terminée, OUI attendu) : le serveur dit pourquoi
    erreur.value = lien
      ? 'WhatsApp est ouvert, mais l’envoi n’a pas été enregistré : touchez de nouveau le même bouton pour l’enregistrer, sans renvoyer le message dans WhatsApp.'
      : messageErreur(err, 'Le message n’a pas pu être préparé. Réessayez dans un instant.')
  } finally {
    enCours.value = ''
    void queryClient.invalidateQueries({ queryKey: ['prospection'] })
  }
  if (lien && !fenetre) window.location.href = lien // Fenêtre refusée : WhatsApp s'ouvre dans cet onglet, après l'enregistrement
}

async function agir(action: string, requete: () => Promise<unknown>, succes: string) {
  if (enCours.value) return
  enCours.value = action
  erreur.value = ''
  try {
    await requete()
    toast.success(succes)
    emit('fait', action)
  } catch (err) {
    erreur.value = messageErreur(err, 'L’action n’a pas pu être enregistrée. Réessayez dans un instant.')
  } finally {
    enCours.value = ''
    void queryClient.invalidateQueries({ queryKey: ['prospection'] })
  }
}
const changerStatut = (statut: 'interesse' | 'client', succes: string) =>
  agir(statut, () => api.patch(`${url.value}/statut`, { statut }), succes)

// STOP, NON ou « ce n'est pas moi » : une seule action, le participant est retiré et son numéro bloqué
async function bloquer() {
  const choix = await Swal.fire({
    ...STYLE_SWAL,
    icon: 'warning',
    titleText: `Retirer ${props.participant.prenom || 'ce participant'} et bloquer son numéro ?`,
    text: 'Pour un STOP, un NON ou « ce n’est pas moi ». La fiche est supprimée et le numéro bloqué : il ne sera plus jamais contacté, même après un import ou une mise à jour depuis l’enquête.',
    showCancelButton: true,
    focusCancel: true,
    confirmButtonText: 'Retirer et bloquer',
    cancelButtonText: 'Annuler',
  })
  if (choix.isConfirmed) await agir('refus', () => api.post(`${url.value}/refus`), 'Participant retiré : ce numéro ne sera plus contacté.')
}

async function effacer() {
  const choix = await Swal.fire({
    ...STYLE_SWAL,
    icon: 'warning',
    titleText: `Effacer la fiche de ${props.participant.prenom || 'ce participant'} ?`,
    // Comme le serveur : un numéro importé passe dans l'opposition, pour qu'un nouvel import ne le recrée pas
    text: `Droit à l’effacement : la fiche est effacée sans retour possible et son contact est retiré des réponses à l’enquête.${props.participant.source?.type === 'import' ? ' Ce numéro importé est aussi bloqué : un nouvel import ne le recréera pas.' : ''} Si la personne ne veut plus de messages, choisissez plutôt « STOP, NON ou ce n’est pas lui ».`,
    showCancelButton: true,
    focusCancel: true,
    confirmButtonText: 'Effacer',
    cancelButtonText: 'Annuler',
  })
  if (choix.isConfirmed) await agir('efface', () => api.delete(url.value), 'Fiche effacée.')
}

const bouton = 'cursor-pointer inline-flex items-center justify-center gap-1 min-h-11 px-3 rounded-xl text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed'
const secondaire = `${bouton} bg-white border border-creme2 text-foret hover:bg-creme`
</script>

<template>
  <!-- Jamais de relance : un seul merci, une seule offre -->
  <div v-if="ecriture" class="space-y-2">
    <div class="flex flex-wrap gap-2">
      <button
        v-if="message" type="button" :disabled="!!enCours" :aria-busy="enCours === 'whatsapp'"
        :aria-label="`${message === 'merci' ? 'Envoyer le merci' : 'Envoyer l’offre'} à ${nom} sur WhatsApp (nouvel onglet)`"
        :class="`${bouton} bg-foret text-white hover:bg-savane`" @click="ouvrirWhatsApp"
      >{{ message === 'merci' ? 'Envoyer le merci' : 'Envoyer l’offre' }}</button>
      <button
        v-if="peutDireOui(participant)" type="button" :disabled="!!enCours" :class="secondaire"
        :aria-label="`A dit OUI : ${nom}`" @click="changerStatut('interesse', 'OUI enregistré : vous pouvez lui envoyer l’offre.')"
      >A dit OUI</button>
      <button
        v-if="statut === 'contacte' || statut === 'interesse'" type="button" :disabled="!!enCours" :class="secondaire"
        :aria-label="`A commandé : ${nom}`" @click="changerStatut('client', 'Participant passé en client.')"
      >A commandé</button>
      <button type="button" :disabled="!!enCours" :class="secondaire" :aria-label="`STOP, NON ou ce n’est pas lui : ${nom}`" @click="bloquer">
        STOP, NON ou ce n’est pas lui
      </button>
      <button
        v-if="estAdmin" type="button" :disabled="!!enCours" :class="`${bouton} bg-white border border-creme2 text-red-700 hover:bg-creme`"
        :aria-label="`Effacer la fiche : ${nom}`" @click="effacer"
      >Effacer</button>
      <slot />
    </div>
    <p v-if="erreur" role="alert" class="p-2.5 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
  </div>
</template>
