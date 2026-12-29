<script setup lang="ts">
import AppFooter from '@/components/layout/AppFooter.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { annonceLivraison, type InfosSite } from '@/services/valeursSite'

// Aperçu des infos pratiques (écran « Site public ») : les vrais blocs du site avec les valeurs en cours de saisie,
// nettoyées comme à l'envoi. Boutons WhatsApp des sections (même texte, même lien pré-rempli), livraison et paiement,
// puis le vrai pied de page (numéro, horaires, réseaux).
const props = defineProps<{ infos: InfosSite; numeroValide: boolean }>()

const BOUTONS = [
  { cle: 'commande', ou: 'Menu, haut de l\'accueil et bouton flottant', texte: 'Commander sur WhatsApp', icone: true },
  { cle: 'premiereCommande', ou: 'Comment ça marche', texte: 'Passer ma première commande', icone: true },
  { cle: 'complements', ou: 'Disponible cette semaine', texte: 'Ajouter à ma formule', icone: true },
  { cle: 'fondateur', ou: 'Témoignages', texte: 'Devenir client fondateur', icone: false },
] as const
// Icône WhatsApp des boutons du site (HeroSection, CommentCaMarche, ProduitsSemaine)
const ICONE = 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.2.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2z'
const lien = (message: string) => `https://wa.me/${props.infos.whatsappNumero}?text=${encodeURIComponent(message)}`
</script>

<template>
  <div class="font-body text-noir">
    <div class="px-4 py-8 space-y-5 bg-creme">
      <p v-if="!numeroValide" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">Numéro incomplet : les boutons WhatsApp du site ne marcheraient pas.</p>
      <div v-for="b in BOUTONS" :key="b.cle" class="space-y-2">
        <p class="text-xs font-bold text-foret uppercase tracking-wider">{{ b.ou }}</p>
        <a
          v-if="b.cle === 'complements'"
          :href="lien(infos.messages[b.cle])"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center justify-center gap-2 min-h-11 bg-savane text-white font-bold text-sm px-6 rounded-full shadow-md"
        >
          <svg class="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONE" /></svg>
          {{ b.texte }}
        </a>
        <BaseButton v-else :href="lien(infos.messages[b.cle])" external>
          <svg v-if="b.icone" class="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONE" /></svg>
          {{ b.texte }}
        </BaseButton>
      </div>
      <div class="pt-2 space-y-1 text-sm">
        <p class="text-xs font-bold text-foret uppercase tracking-wider">Livraison et paiement</p>
        <p>{{ annonceLivraison(infos.joursLivraison) }}</p>
        <p>Vous payez à la livraison : {{ infos.paiement || '—' }}, une fois vos vivres reçus.</p>
      </div>
    </div>
    <AppFooter :infos="infos" />
  </div>
</template>
