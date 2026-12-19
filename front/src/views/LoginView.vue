<template>
    <div class="min-h-screen flex md:flex-row">
        <PanneauMarque titre="Le marché, organisé pour vous" texte="Votre partenaire de confiance pour les courses de votre foyer." />

        <div class="w-full md:w-1/2 p-8 md:p-10 flex flex-col justify-center bg-white">
            <div class="mb-4">
                <LienAccueil />
            </div>

            <!-- Pourquoi l'utilisateur arrive ici : inactivité, session expirée ou page protégée demandée -->
            <p v-if="sessionInactivite" role="status" class="mb-5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
                Par sécurité, vous avez été déconnecté après une période d'inactivité. Reconnectez-vous pour reprendre là où vous en étiez.
            </p>
            <p v-else-if="sessionExpiree" role="status" class="mb-5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
                Votre session a expiré. Reconnectez-vous pour reprendre là où vous en étiez.
            </p>
            <p v-else-if="pageDemandee" role="status" class="mb-5 p-3 rounded-xl bg-creme border border-creme2 text-noir text-sm">
                Connectez-vous pour accéder à cette page.
            </p>

            <div v-if="isForgotPassword">
                <div class="mb-6 text-center">
                    <h1 class="text-2xl font-bold text-foret font-display">Mot de passe oublié</h1>
                    <p class="text-sm text-gris mt-1">Saisissez votre e-mail pour recevoir un lien de réinitialisation.</p>
                </div>

                <form @submit.prevent="handleForgotPassword" class="flex flex-col gap-4">
                    <div>
                        <label for="oubli-email" class="block text-xs font-bold text-gris uppercase tracking-wider mb-1">Adresse Email</label>
                        <input 
                          id="oubli-email"
                          type="email" autocapitalize="none" autocomplete="email" spellcheck="false" 
                          v-model="forgotEmail" 
                          required 
                          placeholder="exemple@domaine.com"
                          class="w-full px-4 py-3 border border-creme2 rounded-xl text-sm focus:outline-none focus:border-foret focus:ring-1 focus:ring-foret transition-all"
                        />
                    </div>

                    <button 
                      type="submit" 
                      :disabled="isLoading"
                      class="cursor-pointer w-full bg-foret hover:bg-foret/90 text-white font-bold py-3.5 px-4 rounded-xl text-sm mt-2 transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {{ isLoading ? 'Envoi...' : 'Envoyer le lien' }}
                    </button>
                </form>

                <div class="flex items-center justify-center gap-1 mt-4">
                    <button @click="isForgotPassword = false" class="cursor-pointer text-sm text-gris hover:text-foret font-medium transition-all">
                        ← Retour à la connexion
                    </button>
                </div>
            </div>

            <div v-else>
                <div class="mb-6 text-center">
                    <h1 class="text-2xl font-bold text-foret font-display">Connexion</h1>
                    <p class="text-sm text-gris mt-1">Connectez-vous à votre compte pour accéder à vos commandes et préférences.</p>
                </div>

                <form @submit.prevent="handleLogin" @focusin.once="prechargerEspaces" class="flex flex-col gap-4">
                    <div>
                        <label for="connexion-email" class="block text-xs font-bold text-gris uppercase tracking-wider mb-1">Adresse Email</label>
                        <input 
                          id="connexion-email"
                          type="email" autocapitalize="none" autocomplete="email" spellcheck="false" 
                          v-model="formLogin.email" 
                          required 
                          placeholder="exemple@domaine.com"
                          class="w-full px-4 py-3 border border-creme2 rounded-xl text-sm focus:outline-none focus:border-foret focus:ring-1 focus:ring-foret transition-all"
                        />
                    </div>

                    <div>
                        <div class="flex justify-between items-center mb-1">
                            <label for="connexion-mot-de-passe" class="block text-xs font-bold text-gris uppercase tracking-wider">Mot de passe</label>
                            <button 
                              type="button" 
                              @click="isForgotPassword = true" 
                              class="text-xs text-foret font-bold hover:underline cursor-pointer"
                            >
                                Mot de passe oublié ?
                            </button>
                        </div>
                        <input 
                          id="connexion-mot-de-passe"
                          type="password" autocomplete="current-password"
                          v-model="formLogin.password" 
                          required 
                          placeholder="••••••••"
                          class="w-full px-4 py-3 border border-creme2 rounded-xl text-sm focus:outline-none focus:border-foret focus:ring-1 focus:ring-foret transition-all"
                        />
                    </div>

                    <button 
                      type="submit" 
                      :disabled="isLoading"
                      class="cursor-pointer w-full bg-foret hover:bg-foret/90 text-white font-bold py-3.5 px-4 rounded-xl text-sm mt-2 transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {{ isLoading ? 'Connexion...' : 'Se connecter' }}
                    </button>
                </form>

                <div class="flex items-center justify-center gap-1 mt-4">
                    <span class="text-sm text-gris">
                        Pas de compte ? <button @click="register" class="cursor-pointer text-foret hover:text-foret/90 font-bold">S'inscrire</button>
                    </span>
                </div>
            </div>

        </div>
    </div>
</template>

<script setup lang="ts">
import { messageErreur } from '@/services/erreurs'
import PanneauMarque from '@/components/ui/PanneauMarque.vue'
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import { chargerEspaceAdmin, chargerEspaceClient, chargerTableauDeBord } from '@/router/routes';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useToast } from 'vue-toastification';
import { espaceParDefaut } from '@/config/roles';
import LienAccueil from '@/components/ui/LienAccueil.vue';
import { cheminInterne } from '@/services/redirection';

const formLogin = ref({ email: '', password: '' })
const forgotEmail = ref('')
const isForgotPassword = ref(false)
const isLoading = ref(false)

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const toast = useToast()

// Page demandée avant la connexion (lien partagé, session expirée) : uniquement un chemin interne au site
const pageDemandee = computed(() => cheminInterne(route.query.redirect))
// Passage entre la connexion et « Mot de passe oublié » : le focus va au champ du formulaire affiché
// (sinon il se perd avec le bouton qui disparaît)
watch(isForgotPassword, oubli => nextTick(() => document.getElementById(oubli ? 'oubli-email' : 'connexion-email')?.focus()))
const sessionExpiree = computed(() => route.query.session === 'expiree')
const sessionInactivite = computed(() => route.query.session === 'inactivite')

// Préchargement des espaces (admin : menu et tableau de bord ; client : son espace) pendant la saisie :
// l'arrivée après connexion ne dépend plus du téléchargement de leur code. Au premier focus d'un champ ou
// quand le navigateur est inactif ; jamais en mode « économie de données ». Un échec reste silencieux :
// le routeur retentera le chargement à la navigation.
let espacesPrecharges = false
let attenteInactivite: number | undefined
let attenteMinuteur: ReturnType<typeof setTimeout> | undefined

function prechargerEspaces() {
  if (espacesPrecharges) return
  espacesPrecharges = true
  const connexion = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (connexion?.saveData) return
  for (const charger of [chargerEspaceAdmin, chargerTableauDeBord, chargerEspaceClient]) {
    charger().catch(() => { /* hors ligne ou fichier indisponible : rien à afficher */ })
  }
}

onMounted(() => {
  if ('requestIdleCallback' in window) attenteInactivite = window.requestIdleCallback(prechargerEspaces, { timeout: 4000 })
  else attenteMinuteur = setTimeout(prechargerEspaces, 2000)
})
onBeforeUnmount(() => {
  if (attenteInactivite !== undefined && 'cancelIdleCallback' in window) window.cancelIdleCallback(attenteInactivite)
  clearTimeout(attenteMinuteur)
})

const handleLogin = async () => {
  isLoading.value = true
  try {
    const data = await authStore.login(formLogin.value) 
    const userRole = data.user.role;

    toast.success(data.message);

    // Retour à la page demandée, sinon : client -> son espace ; équipe -> la première section de son rôle
    // (le routeur vérifie ensuite que le rôle donne bien accès à la page demandée).
    // « replace » : le bouton retour ne ramène pas sur le formulaire de connexion.
    router.replace(pageDemandee.value ?? espaceParDefaut(userRole))
  } catch (error) {
    toast.error(messageErreur(error, "Une erreur est survenue lors de la connexion."))
  } finally {
    isLoading.value = false
  }
}

const handleForgotPassword = async () => {
  isLoading.value = true
  try {
    const response = await authStore.forgotPassword({ email: forgotEmail.value })
    
    toast.success(response.message);
    isForgotPassword.value = false;
    forgotEmail.value = '';
  } catch (error) {
    toast.error(messageErreur(error, "Impossible de traiter la demande."))
  } finally {
    isLoading.value = false
  }
}

// La page demandée suit le visiteur qui crée son compte : il y arrive une fois inscrit
const register = () => {
  router.push({ path: '/register', query: pageDemandee.value ? { redirect: pageDemandee.value } : {} })
}
</script>