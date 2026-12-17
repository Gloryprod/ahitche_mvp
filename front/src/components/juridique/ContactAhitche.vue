<script setup lang="ts">
import { HORAIRES, WHATSAPP_AFFICHAGE, lienWhatsApp } from '@/config/contact'
import { EMAIL_CONTACT } from '@/config/conditions'

// Coordonnées des pages juridiques : numéro et horaires publiés depuis « Site public », adresse e-mail du code
</script>

<template>
  <span>
    WhatsApp au
    <a :href="lienWhatsApp()" target="_blank" rel="noopener noreferrer" class="whitespace-nowrap">{{ WHATSAPP_AFFICHAGE }}<span class="sr-only"> (WhatsApp, nouvel onglet)</span></a>
    ({{ HORAIRES }}). E-mail : <a :href="`mailto:${EMAIL_CONTACT}`" class="break-words">{{ EMAIL_CONTACT }}</a>.
  </span>
</template>
