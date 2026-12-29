<script setup lang="ts">
import { formaterNumero } from '@/services/valeursSite'
import { etapesProspect, statutProspect, type Prospect } from '@/config/prospection'

// Fiche d'un participant sur téléphone et dans la file : le numéro s'affiche en entier pour l'équipe.
defineProps<{ participant: Prospect; source: string }>()
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <p class="font-bold text-noir break-words">{{ participant.prenom || 'Sans prénom' }}</p>
        <p class="text-sm text-noir tabular-nums">{{ formaterNumero(participant.telephone) }}</p>
      </div>
      <span class="flex flex-wrap justify-end gap-1.5">
        <span class="px-2 py-0.5 rounded-full text-[11px] font-bold" :class="statutProspect(participant.statut).classe">
          {{ statutProspect(participant.statut).libelle }}
        </span>
        <span v-if="participant.accordOffresLe" class="px-2 py-0.5 rounded-full text-[11px] font-bold border border-foret text-foret">Offres acceptées</span>
      </span>
    </div>
    <p class="text-xs break-words"><span class="font-bold text-noir">Source :</span> {{ source }}</p>
    <p v-if="participant.besoins" class="text-xs break-words"><span class="font-bold text-noir">Besoins :</span> {{ participant.besoins }}</p>
    <p v-if="etapesProspect(participant).length" class="text-xs text-gris">{{ etapesProspect(participant).join(' · ') }}</p>
    <slot />
  </div>
</template>
