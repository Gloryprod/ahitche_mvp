<script setup lang="ts">
import { ref, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import axios from 'axios'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { lienWhatsApp, WHATSAPP_AFFICHAGE } from '@/config/contact'
import LienAccueil from '@/components/ui/LienAccueil.vue'
import BaseButton from '@/components/ui/BaseButton.vue'

// Désinscription des messages groupés, ouverte depuis le lien des e-mails (?c=<compte>&j=<jeton>).
// Rien n'est envoyé à l'ouverture : les filtres anti-spam qui ouvrent les liens ne désinscrivent personne.
// POST /api/public/desabonnement ne renvoie ni nom ni adresse.

const route = useRoute()
const lire = (valeur: unknown) => (typeof valeur === 'string' ? valeur : '')
const c = lire(route.query.c)
const j = lire(route.query.j)

type Etat = 'attente' | 'desinscrit' | 'reinscrit' | 'invalide'
const etat = ref<Etat>(c && j ? 'attente' : 'invalide')
const envoi = ref(false)
const erreur = ref('')
const message = ref<HTMLElement | null>(null)

async function envoyer(reinscrire: boolean) {
  if (envoi.value) return
  envoi.value = true
  erreur.value = ''
  try {
    const { data } = await api.post('/api/public/desabonnement', { c, j, ...(reinscrire ? { reinscrire: true } : {}) })
    etat.value = data?.desinscrit ? 'desinscrit' : 'reinscrit'
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 400) etat.value = 'invalide'
    else erreur.value = messageErreur(err, 'Action impossible pour le moment. Réessayez dans quelques minutes.')
  } finally {
    envoi.value = false
  }
  await nextTick()
  message.value?.focus() // Lecteurs d'écran : le nouveau texte est lu
}

const texte = 'text-noir leading-relaxed outline-none'
</script>

<template>
  <div class="min-h-screen bg-creme px-4 py-6 md:py-12">
    <div class="max-w-xl mx-auto">
      <LienAccueil />
      <h1 class="mt-4 font-display text-3xl md:text-4xl font-bold text-foret">Messages d'Ahitché</h1>

      <section class="mt-6 bg-white rounded-2xl border border-creme2 p-4 sm:p-6 space-y-4">
        <p v-if="etat === 'invalide'" ref="message" tabindex="-1" :class="texte">
          Ce lien ne fonctionne pas. Pour ne plus recevoir nos messages, écrivez STOP sur WhatsApp au
          <a
            :href="lienWhatsApp('STOP')" target="_blank" rel="noopener noreferrer" data-mesure="desabonnement"
            class="font-semibold text-foret underline underline-offset-2 whitespace-nowrap"
          >{{ WHATSAPP_AFFICHAGE }}<span class="sr-only"> (WhatsApp, nouvel onglet)</span></a>.
        </p>

        <template v-else-if="etat === 'desinscrit'">
          <p ref="message" tabindex="-1" :class="texte">
            C'est fait. Vous ne recevrez plus nos informations ni nos offres, ni par e-mail ni sur WhatsApp.
            Nous vous écrirons seulement au sujet de vos commandes et de leur renouvellement. Pour arrêter aussi ces rappels,
            <a
              :href="lienWhatsApp()" target="_blank" rel="noopener noreferrer" data-mesure="desabonnement"
              class="font-semibold text-foret underline underline-offset-2"
            >dites-le-nous sur WhatsApp<span class="sr-only"> (nouvel onglet)</span></a>.
          </p>
          <BaseButton variant="secondary" :disabled="envoi" :aria-busy="envoi" @click="envoyer(true)">Recevoir à nouveau nos messages</BaseButton>
        </template>

        <p v-else-if="etat === 'reinscrit'" ref="message" tabindex="-1" :class="texte">
          C'est noté : vous recevrez à nouveau nos informations et nos offres.
        </p>

        <template v-else>
          <p :class="texte">
            Vous ne souhaitez plus recevoir nos informations et nos offres ? Vous recevrez toujours les messages liés à vos commandes.
          </p>
          <BaseButton :disabled="envoi" :aria-busy="envoi" @click="envoyer(false)">{{ envoi ? 'Envoi…' : 'Confirmer' }}</BaseButton>
        </template>

        <p v-if="erreur" role="alert" class="p-3 rounded-xl border border-or bg-white text-sm font-semibold text-noir">{{ erreur }}</p>
      </section>
    </div>
  </div>
</template>
