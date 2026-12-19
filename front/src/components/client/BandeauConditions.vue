<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { FileText } from 'lucide-vue-next'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { messageErreur } from '@/services/erreurs'
import { DATE_EN_VIGUEUR, VERSION_CONDITIONS } from '@/config/conditions'

// Information des clients inscrits avant la version en vigueur des conditions générales (texte 4b de la conformité).
// Ne bloque rien ; « J'ai lu » enregistre la version lue (POST /api/auth/conditions/lu) et le bandeau disparaît.
// Il revient à la version suivante (session : conditionsAJour === false).

const authStore = useAuthStore()
// Comptes clients seulement : le serveur renvoie aussi false pour l'équipe, à qui « J'ai lu » est refusé (403)
const visible = computed(() => authStore.user.value?.role === 'user' && authStore.user.value.conditionsAJour === false)
const envoi = ref(false)
const echec = ref('')

// Juste après la connexion, la session ne contient pas encore conditionsAJour : on la relit (comme le statut VIP)
onMounted(() => {
  if (authStore.user.value?.role === 'user' && authStore.user.value.conditionsAJour === undefined) void authStore.checkSession()
})

async function marquerLu() {
  envoi.value = true
  echec.value = ''
  try {
    await api.post('/api/auth/conditions/lu', { version: VERSION_CONDITIONS })
    if (authStore.user.value) authStore.user.value.conditionsAJour = true
  } catch (err) {
    // Le bandeau reste ; rien d'autre n'est bloqué (version périmée : message du serveur, « rechargez la page »)
    echec.value = messageErreur(err, 'Votre lecture n\'a pas pu être enregistrée. Réessayez plus tard.')
  } finally {
    envoi.value = false
  }
}
</script>

<template>
  <section v-if="visible" class="bg-white rounded-2xl p-5 border border-or/60 shadow-sm space-y-3" aria-labelledby="titre-conditions">
    <h2 id="titre-conditions" class="font-display font-bold text-lg text-noir flex items-center gap-2">
      <FileText class="w-5 h-5 shrink-0 text-foret" aria-hidden="true" /> Nos conditions générales sont en ligne
    </h2>
    <p class="text-sm text-gris">
      Elles expliquent comment nous livrons, comment vous payez et comment nous protégeons vos données.
      Version {{ VERSION_CONDITIONS }}, en vigueur depuis le {{ DATE_EN_VIGUEUR }}. Vos commandes en cours gardent les conditions convenues avec vous.
    </p>
    <p class="text-sm text-gris">
      Nous pouvons aussi vous présenter nos offres. Pour les refuser, répondez STOP sur WhatsApp ou utilisez le lien en bas de nos e-mails.
    </p>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <RouterLink to="/conditions-generales" target="_blank" class="inline-flex items-center min-h-11 font-semibold text-foret underline underline-offset-4 hover:text-savane">
        Conditions générales<span class="sr-only"> (nouvel onglet)</span>
      </RouterLink>
      <RouterLink to="/confidentialite" target="_blank" class="inline-flex items-center min-h-11 font-semibold text-foret underline underline-offset-4 hover:text-savane">
        Politique de confidentialité<span class="sr-only"> (nouvel onglet)</span>
      </RouterLink>
      <button
        type="button"
        :disabled="envoi"
        class="cursor-pointer min-h-11 px-5 rounded-xl bg-foret text-white font-bold hover:bg-savane disabled:opacity-50"
        @click="marquerLu"
      >
        {{ envoi ? 'Enregistrement…' : 'J\'ai lu' }}
      </button>
    </div>
    <p v-if="echec" role="status" class="text-xs text-gris">{{ echec }}</p>
  </section>
</template>
