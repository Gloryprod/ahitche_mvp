<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { CalendarClockIcon, CheckIcon, RefreshCwIcon, MessageCircleIcon, PackageIcon } from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import { useEspaceClient } from '@/composables/useEspaceClient'
import { classeStatut } from '@/config/commandes'
import { estAchatLibre, formaterFcfa } from '@/config/vip'
import {
  ETAPES_SUIVI, commandesEnCours, derniereLivree, etapeAtteinte, jourMois, prochainRenouvellement,
  referenceCommande, resumeClient, texteCreneau,
} from '@/services/espaceClient'
import SignalerProbleme from '@/components/client/SignalerProbleme.vue'
import BandeauConditions from '@/components/client/BandeauConditions.vue'

// Onglet « Accueil » de l'espace client : commandes en cours (frise de suivi), prochain renouvellement, résumé,
// signalement sur la dernière livraison et fiches produits

// Bandeau des fiches produits : chargé à part, sans retarder le reste de l'Accueil
const BandeauFiches = defineAsyncComponent(() => import('@/components/client/BandeauFiches.vue'))

const emit = defineEmits<{ ouvrir: [onglet: 'compte'] }>()

const authStore = useAuthStore()
const { commandes, formules, chargement, erreurChargement, charger, lancerCommande, commandeEnCours, commandeOuverte } = useEspaceClient()

const enCours = computed(() => commandesEnCours(commandes.value))
const renouvellement = computed(() => prochainRenouvellement(commandes.value, formules.value))
const resume = computed(() => resumeClient(commandes.value, authStore.user.value?.createdAt))
const derniere = computed(() => derniereLivree(commandes.value))

const moisAnnee = (d: Date) => d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Africa/Porto-Novo' })
const etatEtape = (i: number, etape: number) => (i < etape ? 'fait' : i === etape ? 'étape actuelle' : 'à venir')

const carte = 'bg-white rounded-2xl p-5 border border-creme2 shadow-sm'
</script>

<template>
  <div class="space-y-6">
    <!-- CONDITIONS GÉNÉRALES : information des clients qui n'ont pas lu la version en vigueur -->
    <BandeauConditions />

    <div v-if="chargement" class="flex flex-col items-center py-16 gap-3" role="status">
      <div class="w-10 h-10 border-[3px] border-foret border-t-transparent rounded-full animate-spin motion-reduce:animate-none" aria-hidden="true"></div>
      <p class="text-gris text-sm font-medium">Chargement de vos commandes…</p>
    </div>

    <div v-else-if="erreurChargement" :class="[carte, 'text-center space-y-3']" role="alert">
      <p class="text-sm text-noir font-semibold">Vos commandes n'ont pas pu être chargées. Vérifiez votre connexion.</p>
      <button type="button" class="cursor-pointer min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane" @click="charger">Réessayer</button>
    </div>

    <template v-else>
      <!-- COMMANDES EN COURS -->
      <section :class="carte" aria-labelledby="titre-en-cours">
        <h2 id="titre-en-cours" class="font-display font-bold text-lg text-noir mb-4">
          {{ enCours.length > 1 ? 'Mes commandes en cours' : 'Ma commande en cours' }}
        </h2>

        <div v-if="!enCours.length" class="text-sm text-gris space-y-3">
          <p>Aucune commande en cours.</p>
          <button type="button" class="cursor-pointer min-h-11 px-5 rounded-xl border border-foret/30 text-foret font-bold hover:bg-foret/5" @click="emit('ouvrir', 'compte')">
            Commander un pack
          </button>
        </div>

        <ul v-else class="space-y-4">
          <li v-for="c in enCours" :key="c._id" class="rounded-xl border border-creme2 bg-creme/40 p-4 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-bold text-foret">{{ referenceCommande(c) }}</p>
                <p class="text-sm text-noir">
                  {{ c.formule }}
                  <span v-if="estAchatLibre(c)" class="ml-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-or text-noir align-middle">VIP</span>
                  <span class="text-gris"> · {{ formaterFcfa(Number(c.total)) }}</span>
                </p>
              </div>
              <span :class="['px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap', classeStatut(c.statut)]">{{ c.statut }}</span>
            </div>

            <p v-if="etapeAtteinte(c.statut) < 0" class="text-xs text-gris">
              En attente de confirmation par Ahitché.<template v-if="!estAchatLibre(c)"> Vous pouvez encore changer de pack ou ajouter des compléments.</template>
            </p>
            <ol class="grid grid-cols-4 gap-1.5" :aria-label="`Suivi de la commande ${referenceCommande(c)}`">
              <li v-for="(etape, i) in ETAPES_SUIVI" :key="etape" :aria-current="i === etapeAtteinte(c.statut) ? 'step' : undefined">
                <span class="block h-1.5 rounded-full" :class="i <= etapeAtteinte(c.statut) ? 'bg-savane' : 'bg-creme2'" aria-hidden="true"></span>
                <span
                  class="mt-1.5 flex items-start justify-center gap-0.5 text-[11px] leading-tight text-center"
                  :class="i === etapeAtteinte(c.statut) ? 'font-bold text-foret' : i < etapeAtteinte(c.statut) ? 'text-noir' : 'text-gris'"
                >
                  <CheckIcon v-if="i < etapeAtteinte(c.statut)" class="hidden sm:block w-3 h-3 shrink-0 text-savane" aria-hidden="true" />
                  {{ etape }}
                </span>
                <span class="sr-only">({{ etatEtape(i, etapeAtteinte(c.statut)) }})</span>
              </li>
            </ol>

            <p v-if="texteCreneau(c.creneau)" class="text-xs text-noir flex items-start gap-1.5">
              <CalendarClockIcon class="w-4 h-4 shrink-0 text-foret" aria-hidden="true" />
              <span>Livraison prévue le {{ texteCreneau(c.creneau) }}</span>
            </p>

            <!-- Contenu du pack après la commande, et modification tant qu'elle est « En attente » -->
            <button
              v-if="!estAchatLibre(c)"
              type="button"
              aria-haspopup="dialog"
              class="cursor-pointer inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-11 px-4 rounded-xl border border-foret/30 text-foret text-sm font-bold hover:bg-foret/5"
              @click="commandeOuverte = c"
            >
              <PackageIcon class="w-4 h-4" aria-hidden="true" />
              <span>{{ c.statut === 'En attente' ? 'Voir le contenu ou modifier' : 'Voir le contenu du pack' }}</span>
              <span class="sr-only">, commande {{ referenceCommande(c) }}</span>
            </button>
          </li>
        </ul>
      </section>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <!-- PROCHAIN RENOUVELLEMENT (dernier pack livré + cycle de sa formule) -->
        <section v-if="renouvellement" :class="carte" aria-labelledby="titre-renouvellement">
          <h2 id="titre-renouvellement" class="font-display font-bold text-lg text-noir flex items-center gap-2">
            <RefreshCwIcon class="w-5 h-5 text-foret" aria-hidden="true" /> Prochain renouvellement
          </h2>
          <p class="mt-2 flex flex-wrap items-center gap-2">
            <span class="font-display text-2xl font-bold text-foret">vers le {{ jourMois(renouvellement.date) }}</span>
            <span v-if="renouvellement.depasse" class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-or/25 text-noir">dépassé</span>
          </p>
          <p class="text-sm text-gris mt-1">{{ renouvellement.formule }}, livré le {{ jourMois(renouvellement.livreeLe) }}.</p>
          <p v-if="renouvellement.dejaCommande" class="mt-4 text-sm text-noir font-semibold">Votre prochaine commande est déjà en cours.</p>
          <button
            v-else
            type="button"
            :disabled="commandeEnCours"
            class="cursor-pointer mt-4 inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane disabled:opacity-50"
            @click="lancerCommande({ nom: renouvellement.formule, slug: renouvellement.formuleSlug })"
          >
            <MessageCircleIcon class="w-4 h-4" aria-hidden="true" />
            <span>{{ commandeEnCours ? 'Enregistrement…' : 'Commander' }}</span>
            <span class="sr-only">{{ renouvellement.formule }} sur WhatsApp</span>
          </button>
        </section>

        <!-- RÉSUMÉ -->
        <section :class="carte" aria-labelledby="titre-resume">
          <h2 id="titre-resume" class="font-display font-bold text-lg text-noir mb-3">Mon résumé</h2>
          <dl class="divide-y divide-creme2 text-sm">
            <div class="flex items-baseline justify-between gap-3 py-2">
              <dt class="text-gris">Commandes livrées</dt>
              <dd class="font-bold text-noir">{{ resume.livrees }}</dd>
            </div>
            <div class="flex items-baseline justify-between gap-3 py-2">
              <dt class="text-gris">Total payé</dt>
              <dd class="font-bold text-noir text-right">{{ formaterFcfa(resume.totalPaye) }}</dd>
            </div>
            <div v-if="resume.clientDepuis" class="flex items-baseline justify-between gap-3 py-2">
              <dt class="text-gris">Client depuis</dt>
              <dd class="font-bold text-noir text-right">{{ moisAnnee(resume.clientDepuis) }}</dd>
            </div>
          </dl>
        </section>
      </div>

      <!-- DERNIÈRE LIVRAISON : signaler un produit manquant ou abîmé -->
      <section v-if="derniere" :class="carte" aria-labelledby="titre-derniere">
        <h2 id="titre-derniere" class="font-display font-bold text-lg text-noir">Un souci avec votre dernière livraison ?</h2>
        <p class="text-sm text-gris mt-1 mb-3">
          {{ referenceCommande(derniere) }} · {{ derniere.formule }}<template v-if="derniere.dateLivraison">, livrée le {{ jourMois(derniere.dateLivraison) }}</template>
        </p>
        <SignalerProbleme :reference="referenceCommande(derniere)" />
      </section>
    </template>

    <!-- FICHES PRODUITS (bandeau publicitaire ; caché s'il n'y a aucune fiche) -->
    <BandeauFiches />
  </div>
</template>
