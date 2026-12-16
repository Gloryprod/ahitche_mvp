<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import { Mail } from 'lucide-vue-next'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { messageErreur } from '@/services/erreurs'
import { dateCourte } from '@/services/espaceClient'
import { CASE_OFFRES } from '@/config/messagesGroupes'

// Accord aux offres (avenant du contrat des messages groupés) : même case qu'à l'inscription, jamais cochée d'avance.
// Case cochée = le client reçoit nos offres (accord donné, ou déjà livré sans refus). Cocher enregistre l'accord et annule
// une désinscription des messages groupés ; décocher enregistre un refus, respecté même pour un client déjà livré
// (les informations continuent). État lu par GET /api/auth/offres ; si la lecture échoue, celui de la session.

interface EtatOffres {
  accepteOffresLe: string | null
  refusOffresLe: string | null
  desinscritMessagesLe: string | null
  recoitOffres: boolean
}
const date = (v: unknown) => (typeof v === 'string' ? v : null)
// Sans recoitOffres (session, ancienne réponse) : seul un accord donné coche la case
const lireEtat = (d: Record<string, unknown> | null | undefined): EtatOffres => ({
  accepteOffresLe: date(d?.accepteOffresLe),
  refusOffresLe: date(d?.refusOffresLe),
  desinscritMessagesLe: date(d?.desinscritMessagesLe),
  recoitOffres: typeof d?.recoitOffres === 'boolean' ? d.recoitOffres : !!date(d?.accepteOffresLe),
})

const authStore = useAuthStore()
const toast = useToast()
const etat = ref<EtatOffres | null>(null) // null : chargement

onMounted(async () => {
  try {
    etat.value = lireEtat((await api.get('/api/auth/offres')).data)
  } catch {
    // Juste après la connexion, la session ne contient pas encore l'accord : elle est relue
    if (authStore.user.value?.accepteOffresLe === undefined) await authStore.checkSession()
    const u = authStore.user.value
    etat.value = lireEtat({ accepteOffresLe: u?.accepteOffresLe, desinscritMessagesLe: u?.desinscritMessagesLe })
  }
})

const enCours = ref(false)
async function changer(e: Event) {
  const caseOffres = e.target as HTMLInputElement
  const accepte = caseOffres.checked
  enCours.value = true
  try {
    const { data } = await api.patch('/api/auth/offres', { accepte })
    etat.value = lireEtat(data)
    const u = authStore.user.value
    if (u) {
      u.accepteOffresLe = etat.value.accepteOffresLe
      u.desinscritMessagesLe = etat.value.desinscritMessagesLe
    }
    toast.success('Votre choix est enregistré.')
  } catch (err) {
    caseOffres.checked = !accepte // Rien n'a changé sur le serveur
    toast.error(messageErreur(err, 'Votre choix n\'a pas pu être enregistré. Réessayez dans quelques minutes.'))
  } finally {
    enCours.value = false
  }
}
</script>

<template>
  <section class="bg-white rounded-2xl p-6 border border-creme2 shadow-sm space-y-4" aria-labelledby="titre-offres">
    <div class="flex items-center gap-3">
      <div class="p-2 bg-creme rounded-xl border border-creme2">
        <Mail class="w-5 h-5 text-foret" aria-hidden="true" />
      </div>
      <h2 id="titre-offres" class="font-display font-bold text-lg">Offres d'Ahitché</h2>
    </div>
    <p v-if="!etat" class="text-sm text-gris" role="status">Chargement…</p>
    <template v-else>
      <label class="flex items-start gap-3 text-sm text-noir cursor-pointer">
        <input type="checkbox" class="accent-foret w-5 h-5 mt-0.5 shrink-0" :checked="etat.recoitOffres" :disabled="enCours" @change="changer" />
        <span>{{ CASE_OFFRES }}</span>
      </label>
      <p v-if="etat.accepteOffresLe" class="text-xs text-gris">Accord donné le {{ dateCourte(etat.accepteOffresLe) }}.</p>
      <p v-else-if="etat.recoitOffres" class="text-xs text-gris">Vous recevez nos offres parce que vous avez déjà été livré. Décochez la case pour les refuser.</p>
      <p v-if="etat.refusOffresLe" class="text-xs text-gris">Vous avez refusé nos offres le {{ dateCourte(etat.refusOffresLe) }}.</p>
      <p v-if="etat.desinscritMessagesLe" class="text-xs text-gris">
        Vous ne recevez plus nos informations ni nos offres depuis le {{ dateCourte(etat.desinscritMessagesLe) }}. Cocher la case vous réinscrit.
      </p>
    </template>
  </section>
</template>
