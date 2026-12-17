<template>
    <div class="min-h-screen flex md:flex-row">
        <PanneauMarque titre="Prêt à commander ?" texte="Créez votre compte en un instant pour planifier et recevoir vos formules." />

        <!-- Partie droite : Formulaire d'inscription -->
        <div class="w-full md:w-1/2 p-8 md:p-10 flex flex-col justify-center bg-white">

        <nav class="top-0 left-0 right-0 z-100 pb-4 padding transition-all duration-250">
            <div class="flex items-center">
                <!-- <a href="/" class="nav-logo">
                    <span class="logo-mark">Ahi</span><span class="logo-accent">tché</span>
                </a> -->
                <LienAccueil />
            </div>
        </nav>

        <div class="mb-6 text-center">
            <h1 class="text-2xl font-bold text-foret font-display">Rejoignez Ahitché</h1>
            <p class="text-sm text-gris mt-1">Créez votre profil pour finaliser votre commande.</p>
        </div>

        <form @submit.prevent="handleRegister" class="flex flex-col gap-4">
            <div>
            <label for="inscription-nom" class="block text-xs font-bold text-gris uppercase tracking-wider mb-1">Nom complet</label>
            <input 
                id="inscription-nom"
                type="text" autocomplete="name" 
                v-model="formRegister.username" 
                required 
                placeholder="Ex: Koffi Bénin"
                class="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-foret focus:ring-1 focus:ring-foret transition-all"
            />
            </div>

            <div>
            <label for="inscription-email" class="block text-xs font-bold text-gris uppercase tracking-wider mb-1">Adresse Email</label>
            <input 
                id="inscription-email"
                type="email" autocapitalize="none" autocomplete="email" spellcheck="false" 
                v-model="formRegister.email" 
                required 
                placeholder="exemple@domaine.com"
                class="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-foret focus:ring-1 focus:ring-foret transition-all"
            />
            </div>

            <div>
                <label for="inscription-telephone" class="block text-xs font-bold text-gris uppercase tracking-wider mb-1">Numéro WhatsApp / Mobile Money <span class="required">*</span></label>
                <vue-tel-input
                  class="champ-telephone w-full text-sm"
                  v-model="formRegister.telephone"
                  default-country="BJ"
                  mode="international"
                  :input-options="{ id: 'inscription-telephone', placeholder: 'Ex : 01 97 00 00 00', type: 'tel', 'aria-describedby': 'aide-telephone' }"
                  :dropdown-options="{ showFlags: true, showSearchBox: true, searchBoxPlaceholder: 'Rechercher un pays' }"
                ></vue-tel-input>
                <p id="aide-telephone" class="text-xs text-gris mt-1">Ce numéro sert à vos commandes, à vos livraisons et à vous proposer le renouvellement de votre pack sur WhatsApp. Vous pouvez refuser ces rappels à tout moment.</p>
            </div>

            <div>
            <label for="inscription-mot-de-passe" class="block text-xs font-bold text-gris uppercase tracking-wider mb-1">Mot de passe</label>
            <input 
                id="inscription-mot-de-passe"
                type="password" 
                v-model="formRegister.password"
                required
                minlength="5"
                autocomplete="new-password"
                aria-describedby="aide-mot-de-passe"
                placeholder="••••••••"
                class="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-foret focus:ring-1 focus:ring-foret transition-all"
            />
            <p id="aide-mot-de-passe" class="text-xs text-gris mt-1">5 caractères minimum.</p>
            </div>

            <!-- Accord aux offres : facultatif, jamais coché d'avance, séparé de toute autre case -->
            <label class="flex items-start gap-3 text-sm text-noir cursor-pointer">
                <input v-model="formRegister.accepteOffres" type="checkbox" class="accent-foret w-5 h-5 mt-0.5 shrink-0" />
                <span>{{ CASE_OFFRES }}</span>
            </label>

            <!-- Conditions générales : case obligatoire, jamais cochée d'avance ; liens dans un nouvel onglet (le formulaire reste) -->
            <div>
                <label class="flex items-start gap-3 text-sm text-noir cursor-pointer">
                    <input
                      ref="caseConditions"
                      v-model="formRegister.accepteConditions"
                      type="checkbox"
                      aria-required="true"
                      :aria-invalid="erreurConditions ? 'true' : undefined"
                      :aria-describedby="erreurConditions ? 'erreur-conditions' : undefined"
                      class="accent-foret w-5 h-5 mt-0.5 shrink-0"
                    />
                    <span>
                      J'ai lu et j'accepte les
                      <RouterLink to="/conditions-generales" target="_blank" class="font-semibold text-foret underline underline-offset-2">conditions générales<span class="sr-only"> (nouvel onglet)</span></RouterLink>.
                      J'ai pris connaissance de la
                      <RouterLink to="/confidentialite" target="_blank" class="font-semibold text-foret underline underline-offset-2">politique de confidentialité<span class="sr-only"> (nouvel onglet)</span></RouterLink>.
                    </span>
                </label>
                <p v-if="erreurConditions" id="erreur-conditions" role="alert" class="text-xs font-semibold text-red-700 mt-1">Cochez la case pour accepter les conditions générales.</p>
            </div>

            <button 
            type="submit" 
            :disabled="isLoading"
            class="cursor-pointer w-full bg-foret hover:bg-foret/90 text-white font-bold py-3.5 px-4 rounded-xl text-sm mt-2 transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
            >
            {{ isLoading ? 'Création du compte...' : 'Créer mon compte & Continuer' }}
            </button>
        </form>

        <div class="flex items-center justify-center gap-1 mt-4">
            <span class="text-sm text-gris">
                Déjà inscrit ? <button @click="login" class="cursor-pointer text-foret hover:text-foret/90 font-bold">Se connecter</button>
            </span>
        </div>

        </div>
    </div>
    
</template>

<script setup lang="ts">
import { messageErreur } from '@/services/erreurs'
import PanneauMarque from '@/components/ui/PanneauMarque.vue'
import { ref, h, defineAsyncComponent, useTemplateRef, watch } from 'vue';
import axios from 'axios';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { espaceParDefaut } from '@/config/roles';
import { cheminInterne } from '@/services/redirection';
import { useToast } from 'vue-toastification';
import LienAccueil from '@/components/ui/LienAccueil.vue';
import { CASE_OFFRES } from '@/config/messagesGroupes';
// Champ téléphone chargé après l'affichage de la page : il embarque la numérotation de tous les pays (~150 Ko),
// ce qui retardait l'affichage sur mobile. Pendant le chargement, un champ de même taille évite le décalage.
const VueTelInput = defineAsyncComponent({
  loader: async () => {
    const [module] = await Promise.all([import('vue-tel-input'), import('vue-tel-input/vue-tel-input.css')])
    return module.VueTelInput
  },
  loadingComponent: { render: () => h('div', { class: 'champ-telephone h-12 w-full', 'aria-busy': 'true' }) },
  delay: 0,
})

const formRegister = ref({ username: '', email: '', password: '', telephone:'', accepteOffres: false, accepteConditions: false })
const isLoading = ref(false)
const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
// Page demandée avant l'inscription (venue de la connexion) : uniquement un chemin interne au site
const pageDemandee = cheminInterne(route.query.redirect)
const toast = useToast()

// Le serveur refuse aussi l'inscription sans acceptation (il enregistre la version et la date)
const erreurConditions = ref(false)
const caseConditions = useTemplateRef<HTMLInputElement>('caseConditions')
watch(() => formRegister.value.accepteConditions, coche => { if (coche) erreurConditions.value = false })

const handleRegister = async () => {
  if (!formRegister.value.accepteConditions) {
    erreurConditions.value = true
    caseConditions.value?.focus()
    return
  }
  isLoading.value = true
  try {
    const response = await axios.post('api/auth/register', formRegister.value)
    toast.success(response.data.message || "Inscription réussie !")
    // Le serveur a ouvert la session : on la relit, puis le client arrive dans son espace (ou la page demandée).
    // « replace » : le bouton retour ne ramène pas sur le formulaire d'inscription.
    await authStore.checkSession()
    router.replace(pageDemandee ?? espaceParDefaut('user'))
  } catch (error) {
    toast.error(messageErreur(error, "Une erreur est survenue lors de l'inscription."))
  } finally {
    isLoading.value = false
  }
}

const login = () => {
  router.push({ path: '/login', query: pageDemandee ? { redirect: pageDemandee } : {} })
}
</script>
<style scoped>
/* Aligne vue-tel-input sur les autres champs du formulaire (charte Ahitché) */
.champ-telephone {
  border: 1px solid #e5e7eb; /* gray-200, comme les autres champs */
  border-radius: 0.75rem;
  background: #fff;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.champ-telephone:focus-within {
  border-color: var(--color-foret);
  box-shadow: 0 0 0 1px var(--color-foret);
}
.champ-telephone :deep(.vti__dropdown) {
  padding: 0 0.5rem 0 0.75rem;
  border-radius: 0.75rem 0 0 0.75rem;
}
.champ-telephone :deep(.vti__input) {
  padding: 0.75rem 1rem 0.75rem 0.5rem;
  border-radius: 0 0.75rem 0.75rem 0;
  font-size: 0.875rem;
  font-family: inherit;
  background: transparent;
}
</style>
