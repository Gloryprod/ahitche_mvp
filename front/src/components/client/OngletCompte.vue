<script setup lang="ts">
import { ref, reactive } from 'vue'
import { useToast } from 'vue-toastification'
import { MapPinIcon, Edit3Icon, PhoneIcon, ShoppingBagIcon, ArrowRightIcon } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { useEspaceClient } from '@/composables/useEspaceClient'
import { formaterFcfa } from '@/config/vip'
import { prixDeVente, type FormuleClient } from '@/services/espaceClient'
import AchatsLibresVip from '@/components/client/AchatsLibresVip.vue'
import MonAvis from '@/components/client/MonAvis.vue'
import AccordOffres from '@/components/client/AccordOffres.vue'

// Onglet « Mon compte » : infos de livraison, formule préférée (« Commander rapidement »), code VIP et achats libres,
// avis. Blocs repris tels quels de l'ancienne page de l'espace client ; le suivi alimentaire est dans l'onglet « Alimentation ».

const toast = useToast()
const { clientInfos, zones, formules, chargement, nomZone, infosLivraison, charger, commander, commandeEnCours } = useEspaceClient()

// --- Infos de livraison ---
const AUTRE_QUARTIER = '__autre__'
const estEnEdition = ref(false)
const enCoursDeSauvegarde = ref(false)
const formFormulaire = reactive({
  telephone: '',
  choixQuartier: '', // "code-zone|Quartier" ou AUTRE_QUARTIER
  quartierLibre: '',
  adresse: '',
  lienLocalisation: '',
})

// Mode édition pré-rempli avec les infos existantes
const activerEdition = () => {
  formFormulaire.telephone = clientInfos.value.telephone || ''
  const { zone, quartier } = clientInfos.value
  formFormulaire.choixQuartier = zone ? `${zone}|${quartier}` : (quartier ? AUTRE_QUARTIER : '')
  formFormulaire.quartierLibre = zone ? '' : quartier || ''
  formFormulaire.adresse = clientInfos.value.adresse || ''
  formFormulaire.lienLocalisation = clientInfos.value.lienLocalisation || ''
  estEnEdition.value = true
}

const sauvegarderInfos = async () => {
  const autre = formFormulaire.choixQuartier === AUTRE_QUARTIER
  const [zone, quartierListe] = autre ? [null, ''] : formFormulaire.choixQuartier.split('|')
  const payload = {
    telephone: formFormulaire.telephone,
    quartier: autre ? formFormulaire.quartierLibre : quartierListe,
    zone,
    adresse: formFormulaire.adresse,
    lienLocalisation: formFormulaire.lienLocalisation,
  }

  enCoursDeSauvegarde.value = true
  try {
    const response = await api.post('/api/auth/user/delivery-info', payload)
    // L'affichage reprend ce que le serveur a enregistré
    const enregistre = response.data.user
    clientInfos.value.telephone = enregistre.telephone
    clientInfos.value.quartier = enregistre.quartier
    clientInfos.value.adresse = enregistre.adresse
    clientInfos.value.zone = enregistre.zone
    clientInfos.value.lienLocalisation = enregistre.lienLocalisation
    estEnEdition.value = false
    toast.success(response.data.message)
  } catch (error) {
    console.error("Erreur lors de l'enregistrement des infos", error)
    toast.error(messageErreur(error, "Impossible d'enregistrer vos informations de livraison."))
  } finally {
    enCoursDeSauvegarde.value = false
  }
}

// --- Formule préférée, enregistrée sur le compte ---
const sauvegardeEnCours = ref(false)
const changerFormule = async (formule: FormuleClient) => {
  clientInfos.value.formuleHabituelle = formule.nom
  sauvegardeEnCours.value = true
  try {
    const response = await api.put('/api/auth/user/preference-formule', { formule: formule.nom })
    toast.success(response.data.message)
  } catch (error) {
    toast.error(messageErreur(error, "Impossible d'enregistrer votre formule préférée."))
  } finally {
    sauvegardeEnCours.value = false
  }
}

const champ = 'w-full px-4 py-2.5 border border-creme2 rounded-xl text-sm focus:outline-none focus:border-foret focus:ring-2 focus:ring-foret/10 bg-creme/40 transition-all font-medium'
const etiquette = 'block text-xs font-bold uppercase tracking-wider text-gris mb-1.5'
</script>

<template>
  <div class="space-y-8">
    <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
      <!-- INFOS DE LIVRAISON -->
      <section class="bg-white rounded-2xl p-6 border border-creme2 shadow-sm" aria-labelledby="titre-livraison">
        <div class="flex items-center justify-between mb-6">
          <div class="flex items-center gap-3">
            <div class="p-2 bg-creme rounded-xl border border-creme2">
              <MapPinIcon class="w-5 h-5 text-foret" aria-hidden="true" />
            </div>
            <h2 id="titre-livraison" class="font-display font-bold text-lg">Infos de livraison</h2>
          </div>
          <button
            v-if="!estEnEdition"
            type="button"
            class="cursor-pointer min-h-11 px-2 text-sm text-foret hover:text-savane font-semibold transition-colors flex items-center gap-1"
            @click="activerEdition"
          >
            <Edit3Icon class="w-3.5 h-3.5" aria-hidden="true" />
            <span>{{ clientInfos.telephone ? 'Modifier' : 'Ajouter' }}</span>
          </button>
        </div>

        <!-- Lecture -->
        <div v-if="!estEnEdition">
          <div v-if="clientInfos.telephone || clientInfos.quartier" class="p-4 rounded-xl border border-creme2">
            <p class="font-bold text-foret text-base mb-1">{{ clientInfos.quartier || "" }}</p>
            <p v-if="nomZone(clientInfos.zone)" class="text-xs text-gris mb-1">{{ nomZone(clientInfos.zone) }}</p>
            <p class="text-gris text-sm leading-relaxed mb-3 font-medium break-words">{{ clientInfos.adresse || "" }}</p>
            <a v-if="clientInfos.lienLocalisation" :href="clientInfos.lienLocalisation" target="_blank" rel="noopener" class="inline-flex items-center gap-1 min-h-11 text-xs font-semibold text-savane underline">
              <MapPinIcon class="w-3.5 h-3.5" aria-hidden="true" /> Voir ma localisation
            </a>
            <div class="flex">
              <div class="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-creme2 rounded-lg text-sm font-semibold shadow-sm">
                <PhoneIcon class="w-4 h-4 text-foret opacity-80" aria-hidden="true" />
                <span>{{ clientInfos.telephone }}</span>
              </div>
            </div>
          </div>
          <div v-else class="text-sm text-gris italic py-4 flex flex-col items-center gap-2 border border-dashed border-creme2 rounded-xl bg-creme/40">
            <p>Aucune information enregistrée pour la livraison.</p>
          </div>
        </div>

        <!-- Formulaire -->
        <form v-else class="space-y-4" @submit.prevent="sauvegarderInfos">
          <div>
            <label for="livraison-telephone" :class="etiquette">Téléphone (WhatsApp)</label>
            <input id="livraison-telephone" v-model="formFormulaire.telephone" type="tel" placeholder="Ex: 97000000" required :class="champ" />
          </div>

          <div>
            <label for="livraison-quartier" :class="etiquette">Quartier</label>
            <select id="livraison-quartier" v-model="formFormulaire.choixQuartier" required :class="champ">
              <option value="" disabled>Choisissez votre quartier</option>
              <optgroup v-for="zone in zones" :key="zone.code" :label="`${zone.nom} · ${zone.commune}`">
                <option v-for="q in zone.quartiers" :key="q" :value="`${zone.code}|${q}`">{{ q }}</option>
              </optgroup>
              <option :value="AUTRE_QUARTIER">Autre quartier (je le saisis)</option>
            </select>
          </div>

          <div v-if="formFormulaire.choixQuartier === AUTRE_QUARTIER">
            <label for="livraison-quartier-libre" :class="etiquette">Nom du quartier</label>
            <input id="livraison-quartier-libre" v-model="formFormulaire.quartierLibre" type="text" placeholder="Ex : Calavi Kpota" required :class="champ" />
          </div>

          <div>
            <label for="livraison-adresse" :class="etiquette">Précisions (Maison, repère...)</label>
            <textarea
              id="livraison-adresse" v-model="formFormulaire.adresse" rows="2" placeholder="Ex: Maison verte en face de la pharmacie..." required
              :class="[champ, 'resize-none']"
            ></textarea>
          </div>

          <div>
            <label for="livraison-lien" :class="etiquette">Lien de localisation (facultatif)</label>
            <input id="livraison-lien" v-model="formFormulaire.lienLocalisation" type="url" inputmode="url" placeholder="https://maps.app.goo.gl/…" :class="champ" />
            <p class="text-[11px] text-gris mt-1">Lien Google Maps ou position partagée sur WhatsApp : votre livreur vous trouve plus vite.</p>
          </div>

          <div class="flex items-center gap-3 pt-2">
            <button
              type="submit"
              :disabled="enCoursDeSauvegarde"
              class="cursor-pointer flex-1 min-h-11 bg-foret text-white text-sm font-bold px-4 py-3 rounded-xl hover:bg-savane transition-colors shadow-sm disabled:opacity-50"
            >
              {{ enCoursDeSauvegarde ? 'Enregistrement...' : 'Enregistrer les détails' }}
            </button>
            <button type="button" class="cursor-pointer min-h-11 px-4 py-3 border border-creme2 rounded-xl text-sm font-semibold hover:bg-creme transition-colors" @click="estEnEdition = false">
              Annuler
            </button>
          </div>
        </form>
      </section>

      <!-- COMMANDER RAPIDEMENT (formule préférée) -->
      <section id="commander-rapidement" class="bg-white rounded-2xl p-6 border border-creme2 flex flex-col justify-between shadow-sm" aria-labelledby="titre-commander">
        <div>
          <div class="flex items-center justify-between gap-2 mb-4">
            <div class="flex items-center gap-3">
              <div class="p-2 bg-creme rounded-xl border border-creme2">
                <ShoppingBagIcon class="w-5 h-5 text-foret" aria-hidden="true" />
              </div>
              <h2 id="titre-commander" class="font-display font-bold text-lg">Commander rapidement</h2>
            </div>
            <span v-if="sauvegardeEnCours" class="text-xs bg-or/15 text-noir px-2.5 py-1 rounded-full font-semibold border border-or/30" role="status">Mise à jour...</span>
          </div>

          <p class="text-gris text-sm leading-relaxed mb-6 font-medium">
            Faites le choix du pack qui vous convient et lancez la commande en un clic.
          </p>

          <div v-if="chargement" class="space-y-3 mb-4 animate-pulse motion-reduce:animate-none" aria-hidden="true">
            <div class="h-14 bg-creme2 rounded-xl w-full"></div>
            <div class="h-14 bg-creme2 rounded-xl w-full"></div>
          </div>

          <!-- Formules : la formule choisie devient la formule préférée du compte -->
          <div v-else class="space-y-3 mb-6">
            <button
              v-for="formule in formules"
              :key="formule._id"
              type="button"
              :aria-pressed="clientInfos.formuleHabituelle === formule.nom"
              :aria-disabled="formule.bientotDisponible ? 'true' : undefined"
              :class="[
                'w-full text-left flex items-center justify-between gap-3 p-4 rounded-xl border transition-colors duration-200 select-none',
                formule.bientotDisponible
                  ? 'border-dashed border-creme2 bg-creme/50 opacity-70 cursor-not-allowed'
                  : clientInfos.formuleHabituelle === formule.nom
                    ? 'cursor-pointer border-foret bg-foret/[0.02] shadow-sm ring-2 ring-foret/20'
                    : 'cursor-pointer border-creme2 hover:border-foret/30 hover:shadow-sm bg-white',
              ]"
              @click="!formule.bientotDisponible && changerFormule(formule)"
            >
              <span class="flex items-center gap-4 min-w-0">
                <span class="text-2xl select-none" aria-hidden="true">{{ formule.emoji }}</span>
                <span class="min-w-0">
                  <span class="block font-bold text-sm" :class="clientInfos.formuleHabituelle === formule.nom ? 'text-foret' : 'text-noir'">{{ formule.nom }}</span>
                  <span class="block text-xs text-gris font-medium mt-0.5">{{ prixDeVente(formule) === null ? 'Prix à définir' : formaterFcfa(prixDeVente(formule)!) }} · {{ formule.cible.split('·')[0] }}</span>
                </span>
              </span>

              <span v-if="formule.bientotDisponible" class="text-[11px] font-bold uppercase tracking-wider text-foret bg-savane/10 px-2.5 py-1 rounded-full whitespace-nowrap shrink-0">
                Bientôt
              </span>
              <span
                v-else
                aria-hidden="true"
                :class="[
                  'w-5 h-5 shrink-0 rounded-full border flex items-center justify-center transition-colors duration-200',
                  clientInfos.formuleHabituelle === formule.nom ? 'border-foret bg-foret' : 'border-gris-lt',
                ]"
              >
                <span v-if="clientInfos.formuleHabituelle === formule.nom" class="w-2 h-2 rounded-full bg-white"></span>
              </span>
            </button>
          </div>
        </div>

        <button
          type="button"
          :disabled="commandeEnCours"
          class="cursor-pointer inline-flex items-center justify-center gap-2 w-full min-h-11 px-5 py-3.5 bg-foret text-white font-bold rounded-xl hover:bg-savane shadow-sm transition-colors text-sm disabled:opacity-50"
          aria-haspopup="dialog"
          @click="commander()"
        >
          <span>{{ commandeEnCours ? 'Enregistrement...' : 'Confirmer et commander' }}</span>
          <ArrowRightIcon class="w-4 h-4" aria-hidden="true" />
        </button>
      </section>
    </div>

    <!-- ACCORD AUX OFFRES (case facultative, comme à l'inscription) -->
    <AccordOffres />

    <!-- CODE VIP, PUIS ACHATS LIBRES AU PRIX VIP -->
    <AchatsLibresVip :livraison="infosLivraison" @commandee="charger" />

    <!-- MON AVIS (publié sur l'accueil après validation de l'admin) -->
    <MonAvis />
  </div>
</template>
