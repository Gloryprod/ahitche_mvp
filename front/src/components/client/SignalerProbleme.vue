<script setup lang="ts">
import { MessageCircleWarningIcon } from 'lucide-vue-next'
import { lienWhatsApp } from '@/config/contact'
import { messageSignalement } from '@/services/messagesCommande'

// Produit manquant ou abîmé dans une commande livrée : message WhatsApp avec sa référence, et rappel de la garantie
defineProps<{ reference: string }>()
</script>

<template>
  <div class="space-y-1">
    <a
      :href="lienWhatsApp(messageSignalement(reference))"
      target="_blank"
      rel="noopener"
      class="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl border border-or/50 bg-or/10 text-noir text-xs font-bold hover:bg-or/20 transition-colors"
    >
      <MessageCircleWarningIcon class="w-4 h-4 text-or-deep shrink-0" aria-hidden="true" />
      <span>Produit manquant ou abîmé</span>
      <span class="sr-only">(commande {{ reference }}, message WhatsApp)</span>
    </a>
    <p class="text-[11px] leading-snug text-gris">Garantie : un produit manquant ou abîmé est remplacé à l'identique à la livraison suivante.</p>
  </div>
</template>
