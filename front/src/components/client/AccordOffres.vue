<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useToast } from 'vue-toastification'
import { Mail } from 'lucide-vue-next'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { messageErreur } from '@/services/erreurs'
import { dateCourte } from '@/services/espaceClient'
import { CASE_OFFRES } from '@/config/messagesGroupes'

// Accord aux offres (avenant du contrat des messages groupés) : même case qu'à l'inscription, jamais cochée d'avance.
// Cocher enregistre la date de l'accord et annule une désinscription des messages groupés ; décocher retire l'accord.

const authStore = useAuthStore()
const toast = useToast()

// Juste après la connexion, la session ne contient pas encore l'accord : elle est relue
const connu = ref(authStore.user.value?.accepteOffresLe !== undefined)
onMounted(async () => {
  if (connu.value) return
  await authStore.checkSession()
  connu.value = true
})
const accepteLe = computed(() => authStore.user.value?.accepteOffresLe ?? null)
const desinscritLe = computed(() => authStore.user.value?.desinscritMessagesLe ?? null)

const enCours = ref(false)
async function changer(e: Event) {
  const caseOffres = e.target as HTMLInputElement
  const accepte = caseOffres.checked
  enCours.value = true
  try {
    const { data } = await api.patch('/api/auth/offres', { accepte })
    const u = authStore.user.value
    if (u) {
      u.accepteOffresLe = data?.accepteOffresLe ?? null
      u.desinscritMessagesLe = data?.desinscritMessagesLe ?? null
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
    <p v-if="!connu" class="text-sm text-gris" role="status">Chargement…</p>
    <template v-else>
      <label class="flex items-start gap-3 text-sm text-noir cursor-pointer">
        <input type="checkbox" class="accent-foret w-5 h-5 mt-0.5 shrink-0" :checked="!!accepteLe" :disabled="enCours" @change="changer" />
        <span>{{ CASE_OFFRES }}</span>
      </label>
      <p v-if="accepteLe" class="text-xs text-gris">Accord donné le {{ dateCourte(accepteLe) }}.</p>
      <p v-if="desinscritLe" class="text-xs text-gris">
        Vous ne recevez plus nos informations ni nos offres depuis le {{ dateCourte(desinscritLe) }}. Cocher la case vous réinscrit.
      </p>
    </template>
  </section>
</template>
