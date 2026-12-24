<script setup lang="ts">
import { computed, onMounted, defineAsyncComponent, h, type Component } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from 'vue-toastification'
import { MailIcon, LogOutIcon, GlobeIcon, HouseIcon, ShoppingBagIcon, ReceiptIcon, GiftIcon, SaladIcon, CircleUserIcon } from 'lucide-vue-next'
import { useDeconnexion } from '@/composables/useDeconnexion'
import { fournirEspaceClient } from '@/composables/useEspaceClient'
import OngletAccueil from '@/components/client/OngletAccueil.vue'

// Espace client : en-tête, onglets (Accueil, Commandes, Reçus, Bonus, Alimentation, Mon compte) et chargement des données partagées.
// L'onglet ouvert est dans l'adresse (?onglet=commandes) : un lien ou un retour arrière rouvre le bon onglet.
// Seul l'Accueil est dans le fichier de la page ; les autres onglets se chargent à leur première ouverture.

// Chargement d'un onglet : message après 200 ms, trois essais si la connexion lâche, puis message d'erreur
const EnChargement = () => h('p', { class: 'py-16 text-center text-sm text-gris', role: 'status' }, 'Chargement…')
const EnErreur = () => h('div', { class: 'py-12 text-center space-y-3', role: 'alert' }, [
  h('p', { class: 'text-sm text-noir font-semibold' }, "Cet onglet n'a pas pu être chargé. Vérifiez votre connexion."),
  h('button', { type: 'button', class: 'cursor-pointer min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold', onClick: () => location.reload() }, 'Recharger la page'),
])
const ongletDiffere = (charger: () => Promise<Component>) => defineAsyncComponent({
  loader: charger,
  loadingComponent: EnChargement,
  errorComponent: EnErreur,
  delay: 200,
  onError: (_erreur, reessayer, abandonner, essais) => (essais < 3 ? reessayer() : abandonner()),
})

const ONGLETS = [
  { id: 'accueil', libelle: 'Accueil', icone: HouseIcon, composant: OngletAccueil },
  { id: 'commandes', libelle: 'Commandes', icone: ShoppingBagIcon, composant: ongletDiffere(() => import('@/components/client/OngletCommandes.vue')) },
  { id: 'recus', libelle: 'Reçus', icone: ReceiptIcon, composant: ongletDiffere(() => import('@/components/client/OngletRecus.vue')) },
  { id: 'bonus', libelle: 'Bonus', icone: GiftIcon, composant: ongletDiffere(() => import('@/components/client/OngletBonus.vue')) },
  { id: 'alimentation', libelle: 'Alimentation', icone: SaladIcon, composant: ongletDiffere(() => import('@/components/client/OngletAlimentation.vue')) },
  { id: 'compte', libelle: 'Mon compte', icone: CircleUserIcon, composant: ongletDiffere(() => import('@/components/client/OngletCompte.vue')) },
] as const
type IdOnglet = (typeof ONGLETS)[number]['id']

const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const espace = fournirEspaceClient()
const { apercuPack, confirmerApercu } = espace
// Aperçu du pack avant la commande (« Commander » de l'Accueil et de « Mon compte »), chargé au premier clic
const ApercuPack = defineAsyncComponent(() => import('@/components/packs/ApercuPack.vue'))

// Onglet de l'adresse ; anciens liens : « Donnez votre avis » (#mon-avis) ouvre « Mon compte », #suivi « Alimentation »
const ANCRES: Record<string, IdOnglet> = { '#mon-avis': 'compte', '#suivi': 'alimentation' }
const onglet = computed<IdOnglet>(() => {
  const demande = ONGLETS.find(o => o.id === route.query.onglet)
  if (demande) return demande.id
  return ANCRES[route.hash] ?? 'accueil'
})
const ongletActif = computed(() => ONGLETS.find(o => o.id === onglet.value) ?? ONGLETS[0])

function ouvrir(id: IdOnglet) {
  if (id === onglet.value) return
  router.push({ path: route.path, query: { ...route.query, onglet: id === 'accueil' ? undefined : id }, hash: '' })
}

// Initiale du nom pour l'avatar
const avatarInitiale = computed(() => authStore.user.value?.username?.charAt(0).toUpperCase() || 'C')

// Déconnexion : confirmation, fermeture de la session puis retour à l'accueil du site
const { seDeconnecter, deconnexionEnCours } = useDeconnexion()

onMounted(async () => {
  await authStore.checkSession()
  if (!authStore.isAuthenticated.value) {
    toast.error('Accès refusé. Veuillez vous connecter.')
    router.push('/')
    return
  }
  await espace.charger()
})
</script>

<template>
  <div class="max-w-6xl mx-auto px-4 py-6 sm:py-10 font-body antialiased text-noir">
    <!-- CHARGEMENT INITIAL -->
    <div v-if="!authStore.isInitialized.value" class="flex flex-col items-center justify-center py-32 gap-4" role="status">
      <div class="w-12 h-12 border-[3px] border-foret border-t-transparent rounded-full animate-spin motion-reduce:animate-none" aria-hidden="true"></div>
      <p class="text-gris text-sm font-medium tracking-wide">Validation de vos accès...</p>
    </div>

    <div v-else class="space-y-6 apparition-douce">
      <!-- EN-TÊTE -->
      <div class="bg-white rounded-2xl p-5 sm:p-6 border border-creme2 flex flex-col sm:flex-row items-center justify-between gap-5 shadow-sm">
        <div class="flex items-center gap-4 sm:gap-5 text-center sm:text-left flex-col sm:flex-row min-w-0">
          <div class="w-16 h-16 shrink-0 bg-foret/10 text-foret font-display text-2xl font-bold rounded-2xl flex items-center justify-center border border-foret/20 select-none" aria-hidden="true">
            {{ avatarInitiale }}
          </div>
          <div class="min-w-0">
            <h1 class="font-display text-2xl font-bold tracking-tight break-words">
              Bonjour, {{ authStore.user.value?.username || 'Client' }} 👋
            </h1>
            <p class="text-gris text-sm mt-0.5 font-medium flex items-center gap-1.5 justify-center sm:justify-start min-w-0">
              <MailIcon class="w-4 h-4 opacity-70 shrink-0" aria-hidden="true" /> <span class="truncate">{{ authStore.user.value?.email }}</span>
            </p>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:flex gap-3 w-full sm:w-auto">
          <!-- Consulter le site sans se déconnecter : « Mon espace », dans le menu du site, ramène ici -->
          <RouterLink
            to="/"
            class="w-full sm:w-auto min-h-11 px-5 py-2.5 rounded-xl border border-foret/20 text-foret hover:bg-foret/5 font-semibold transition-colors text-sm flex items-center justify-center gap-2"
          >
            <GlobeIcon class="w-4 h-4" aria-hidden="true" />
            <span>Voir le site</span>
          </RouterLink>
          <button
            type="button"
            :disabled="deconnexionEnCours"
            class="cursor-pointer w-full sm:w-auto min-h-11 px-5 py-2.5 rounded-xl border border-creme2 text-gris hover:text-red-700 hover:bg-red-50 hover:border-red-100 font-semibold transition-colors text-sm disabled:opacity-50 flex items-center justify-center gap-2"
            @click="seDeconnecter"
          >
            <LogOutIcon class="w-4 h-4" aria-hidden="true" />
            <span>{{ deconnexionEnCours ? 'Déconnexion...' : 'Déconnexion' }}</span>
          </button>
        </div>
      </div>

      <!-- ONGLETS : 2 rangées de 3 au téléphone (« Alimentation » ne tient pas en 6 colonnes à 375 px), une rangée dès 640 px -->
      <div v-onglets role="tablist" aria-label="Mon espace" class="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-white rounded-2xl border border-creme2 shadow-sm">
        <button
          v-for="o in ONGLETS"
          :id="`onglet-${o.id}`"
          :key="o.id"
          type="button"
          role="tab"
          :aria-selected="onglet === o.id"
          :aria-controls="onglet === o.id ? 'panneau-espace' : undefined"
          :class="[
            'cursor-pointer min-w-0 min-h-14 lg:min-h-11 px-1 lg:px-3 rounded-xl flex flex-col lg:flex-row items-center justify-center gap-0.5 lg:gap-2 text-xs lg:text-sm font-bold leading-tight text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foret',
            onglet === o.id ? 'bg-foret text-white' : 'text-gris hover:bg-creme hover:text-foret',
          ]"
          @click="ouvrir(o.id)"
        >
          <component :is="o.icone" class="w-5 h-5 lg:w-4 lg:h-4 shrink-0" aria-hidden="true" />
          <span>{{ o.libelle }}</span>
        </button>
      </div>

      <div id="panneau-espace" role="tabpanel" :aria-labelledby="`onglet-${onglet}`">
        <!-- Onglets gardés en mémoire : un formulaire en cours ou les bonus chargés restent à leur retour -->
        <KeepAlive>
          <component :is="ongletActif.composant" @ouvrir="ouvrir" />
        </KeepAlive>
      </div>
      <ApercuPack v-if="apercuPack" :slug="apercuPack.slug" @confirmer="confirmerApercu" @fermer="apercuPack = null" />
    </div>
  </div>
</template>

<style scoped>
/* Apparition douce au chargement ; aucune si les animations sont réduites */
.apparition-douce {
  animation: apparition 0.4s ease-out both;
}
@keyframes apparition {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  .apparition-douce { animation: none; }
}
</style>
