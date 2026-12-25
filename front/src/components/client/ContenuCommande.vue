<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import axios from 'axios'
import { X } from 'lucide-vue-next'
import { useToast } from 'vue-toastification'
import api from '@/stores/api'
import { lienWhatsApp } from '@/config/contact'
import { ANNULABLES_PAR_CLIENT } from '@/config/commandes'
import { formaterFcfa, quantiteEtUnite } from '@/config/vip'
import { messageErreur } from '@/services/erreurs'
import { messageDemandeChangement, messageModificationCommande } from '@/services/messagesCommande'
import { prixDeVente, referenceCommande, type CommandeClient } from '@/services/espaceClient'
import { useEspaceClient } from '@/composables/useEspaceClient'

// Contenu d'une commande de pack, après la commande (Accueil et Commandes de l'espace client) : produits et quantités
// (contenu du pack à ce jour tant qu'Ahitché ne l'a pas confirmée, puis celui préparé pour la commande) et compléments
// ajoutés. Tant qu'elle est modifiable (« En attente ») : changer de pack, ajouter des compléments de la semaine (le serveur
// fixe le prix), puis prévenir Ahitché sur WhatsApp. « En attente » et « Confirmée » : demande de changement sur WhatsApp.
const props = defineProps<{ commande: CommandeClient }>()
const emit = defineEmits<{ fermer: [] }>()

const toast = useToast()
const { formules, charger } = useEspaceClient()

const MAX_QUANTITE = 10 // Miroir du serveur (OrderController, MAX_QUANTITE_COMPLEMENT)

interface Ligne { nom: string; quantite: number; unite: string }
interface Contenu {
  reference: string
  formule: string
  formuleSlug: string
  statut: CommandeClient['statut']
  total: number
  source: 'catalogue' | 'commande'
  lignes: Ligne[]
  complements: (Ligne & { produit: string })[]
  modifiable: boolean
  complementsDisponibles: { produit: string; nom: string; prix: number; unite: string }[]
}
const contenu = ref<Contenu | null>(null)
const etat = ref<'chargement' | 'pret' | 'erreur'>('chargement')
const vue = ref<'contenu' | 'modifier'>('contenu')

async function chargerContenu() {
  etat.value = 'chargement'
  try {
    contenu.value = (await api.get(`/api/auth/orders/${encodeURIComponent(props.commande._id)}/contenu`)).data
    etat.value = 'pret'
  } catch {
    etat.value = 'erreur'
  }
}

const reference = computed(() => contenu.value?.reference || referenceCommande(props.commande))
const statut = computed(() => contenu.value?.statut ?? props.commande.statut)
const lienChangement = computed(() => lienWhatsApp(messageDemandeChangement({
  reference: reference.value, formule: contenu.value?.formule ?? props.commande.formule,
})))

// --- Modification : pack ouvert à la commande et compléments de la semaine (prix du site) ---
const formulesOuvertes = computed(() => formules.value.filter(f => !f.bientotDisponible && (prixDeVente(f) ?? 0) > 0))
const packChoisi = ref('')
const quantites = ref<Record<string, number>>({})
// Complément déjà dans la commande mais plus proposé cette semaine : retiré si le client enregistre
const plusProposes = computed(() => (contenu.value?.complements ?? [])
  .filter(c => !contenu.value?.complementsDisponibles.some(p => p.produit === c.produit)))
const totalIndicatif = computed(() => {
  const pack = formulesOuvertes.value.find(f => f.slug === packChoisi.value)
  const complements = (contenu.value?.complementsDisponibles ?? []).reduce((s, p) => s + p.prix * (quantites.value[p.produit] ?? 0), 0)
  return (pack ? prixDeVente(pack) ?? 0 : 0) + complements
})

const titre = ref<HTMLElement | null>(null)
async function changerDeVue(nouvelle: 'contenu' | 'modifier') {
  vue.value = nouvelle
  await nextTick()
  titre.value?.focus() // Le titre change : il est lu par les lecteurs d'écran
}

function ouvrirModification() {
  const c = contenu.value
  if (!c) return
  packChoisi.value = formulesOuvertes.value.some(f => f.slug === c.formuleSlug) ? c.formuleSlug : ''
  quantites.value = Object.fromEntries(c.complementsDisponibles.map(p => [p.produit, c.complements.find(x => x.produit === p.produit)?.quantite ?? 0]))
  changerDeVue('modifier')
}

const enregistrement = ref(false)
async function enregistrer() {
  const c = contenu.value
  if (enregistrement.value || !packChoisi.value || !c) return
  // L'onglet WhatsApp s'ouvre pendant le clic : ouvert après l'appel API, il serait bloqué par les navigateurs mobiles
  const fenetreWhatsApp = window.open('', '_blank')
  if (fenetreWhatsApp) fenetreWhatsApp.opener = null
  enregistrement.value = true
  const choisis = c.complementsDisponibles.filter(p => (quantites.value[p.produit] ?? 0) > 0)
  try {
    const { data } = await api.put(`/api/auth/orders/${encodeURIComponent(props.commande._id)}`, {
      formule: packChoisi.value,
      complements: choisis.map(p => ({ produit: p.produit, quantite: quantites.value[p.produit] })),
    })
    const lien = lienWhatsApp(messageModificationCommande({
      reference: data.commande.reference, formule: data.commande.formule, total: data.commande.total,
      complements: choisis.map(p => ({ nom: p.nom, quantite: quantites.value[p.produit] ?? 0, unite: p.unite })),
    }))
    toast.success(`Commande ${data.commande.reference} modifiée. Envoyez le message WhatsApp pour que nous la confirmions.`)
    if (fenetreWhatsApp) fenetreWhatsApp.location.href = lien
    else window.location.href = lien // Popup refusée : on bascule dans l'onglet courant
    emit('fermer')
    charger()
  } catch (erreur) {
    fenetreWhatsApp?.close()
    toast.error(messageErreur(erreur, "Votre commande n'a pas pu être modifiée."))
    // Confirmée ou préparée entre-temps : la fenêtre montre l'état à jour
    if (axios.isAxiosError(erreur) && erreur.response?.status === 409) {
      await changerDeVue('contenu')
      chargerContenu()
      charger()
    }
  } finally {
    enregistrement.value = false
  }
}

// --- Fenêtre modale : Échap et clic à côté ferment, le focus reste dans la fenêtre et revient ensuite au bouton d'origine ---
const fenetre = ref<HTMLElement | null>(null)
const boutonFermer = ref<HTMLButtonElement | null>(null)
const origine = document.activeElement as HTMLElement | null
function garderFocus(evenement: KeyboardEvent) {
  const elements = fenetre.value?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])')
  if (!elements?.length) return
  const premier = elements[0]!
  const dernier = elements[elements.length - 1]!
  if (evenement.shiftKey && document.activeElement === premier) {
    evenement.preventDefault()
    dernier.focus()
  } else if (!evenement.shiftKey && document.activeElement === dernier) {
    evenement.preventDefault()
    premier.focus()
  }
}

onMounted(() => {
  chargerContenu()
  nextTick(() => boutonFermer.value?.focus())
})
onBeforeUnmount(() => origine?.focus?.())

const bouton = 'cursor-pointer inline-flex items-center justify-center min-h-11 px-4 rounded-xl font-bold text-center'
</script>

<template>
  <div
    class="fixed inset-0 z-300 flex items-end sm:items-center justify-center sm:p-4 bg-noir/60 overflow-y-auto overscroll-contain"
    @click.self="emit('fermer')"
    @keydown.esc="emit('fermer')"
    @keydown.tab="garderFocus"
  >
    <div
      ref="fenetre"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contenu-commande-titre"
      class="w-full sm:max-w-md mt-auto sm:my-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 space-y-4 text-sm text-gris"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 id="contenu-commande-titre" ref="titre" tabindex="-1" class="font-display font-bold text-lg text-noir focus:outline-none">
            {{ vue === 'modifier' ? 'Modifier ma commande' : 'Contenu de ma commande' }}
          </h2>
          <p class="text-xs">
            {{ reference }} · {{ contenu?.formule ?? commande.formule }} · {{ formaterFcfa(Number(contenu?.total ?? commande.total)) }}
          </p>
        </div>
        <button ref="boutonFermer" type="button" class="cursor-pointer w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-lg bg-creme text-noir" aria-label="Fermer" @click="emit('fermer')">
          <X class="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <p v-if="etat === 'chargement'" role="status" class="py-6 text-center">Chargement du contenu…</p>

      <div v-else-if="etat === 'erreur'" role="alert" class="p-3 rounded-xl bg-creme text-noir space-y-2">
        <p class="font-semibold">Le contenu de la commande n'a pas pu être chargé. Vérifiez votre connexion.</p>
        <button type="button" :class="[bouton, 'border border-foret/30 text-foret']" @click="chargerContenu">Réessayer</button>
      </div>

      <!-- CONTENU -->
      <template v-else-if="contenu && vue === 'contenu'">
        <ul v-if="contenu.lignes.length" class="divide-y divide-creme2 border-y border-creme2" aria-label="Produits du pack">
          <li v-for="(ligne, i) in contenu.lignes" :key="i" class="flex items-baseline justify-between gap-3 py-2">
            <span class="min-w-0 text-noir">{{ ligne.nom }}</span>
            <span class="shrink-0 tabular-nums whitespace-nowrap">{{ quantiteEtUnite(ligne.quantite, ligne.unite) }}</span>
          </li>
        </ul>
        <p v-else class="p-3 rounded-xl bg-creme text-noir">Le contenu de ce pack n'est pas disponible pour le moment. Écrivez-nous sur WhatsApp.</p>

        <div v-if="contenu.complements.length" class="space-y-1">
          <h3 class="text-xs font-bold uppercase tracking-wider text-gris">Compléments ajoutés</h3>
          <ul class="divide-y divide-creme2 border-y border-creme2" aria-label="Compléments ajoutés">
            <li v-for="c in contenu.complements" :key="c.produit" class="flex items-baseline justify-between gap-3 py-2">
              <span class="min-w-0 text-noir">{{ c.nom }}</span>
              <span class="shrink-0 tabular-nums whitespace-nowrap">{{ quantiteEtUnite(c.quantite, c.unite) }}</span>
            </li>
          </ul>
        </div>

        <p class="text-xs leading-relaxed">
          <template v-if="contenu.source === 'catalogue'">
            Contenu du pack à ce jour. Selon la saison, un produit peut être remplacé par un produit de même usage : nous vous
            le disons sur WhatsApp avant de confirmer votre commande, et vous pouvez alors l'annuler sans frais.
          </template>
          <template v-else>Contenu préparé pour votre commande.</template>
          Tout produit manquant ou abîmé à la livraison est remplacé à l'identique à la livraison suivante.
        </p>
        <p v-if="contenu.modifiable" class="text-xs text-noir font-semibold">
          Tant que votre commande est « En attente », vous pouvez changer de pack, ajouter ou retirer des compléments de la semaine.
        </p>
      </template>

      <!-- MODIFICATION -->
      <form v-else-if="contenu && vue === 'modifier'" id="form-modifier-commande" class="space-y-5" @submit.prevent="enregistrer">
        <fieldset class="space-y-1">
          <legend class="font-bold text-noir mb-1">Pack</legend>
          <label
            v-for="f in formulesOuvertes" :key="f.slug"
            class="flex items-center justify-between gap-3 min-h-11 px-3 rounded-xl border cursor-pointer"
            :class="packChoisi === f.slug ? 'border-foret bg-foret/5' : 'border-creme2'"
          >
            <span class="flex items-center gap-2 min-w-0 text-noir">
              <input v-model="packChoisi" type="radio" name="pack" :value="f.slug" class="w-4 h-4 accent-foret shrink-0" />
              {{ f.nom }}
            </span>
            <span class="shrink-0 tabular-nums">{{ formaterFcfa(prixDeVente(f) ?? 0) }}</span>
          </label>
          <p v-if="!formulesOuvertes.length" class="text-xs">Aucun pack n'est ouvert à la commande pour le moment.</p>
        </fieldset>

        <fieldset class="space-y-1">
          <legend class="font-bold text-noir mb-1">Compléments de la semaine</legend>
          <div v-for="p in contenu.complementsDisponibles" :key="p.produit" class="flex items-center justify-between gap-3 min-h-11">
            <label :for="`quantite-${p.produit}`" class="min-w-0 min-h-11 flex flex-col justify-center">
              <span class="block text-noir">{{ p.nom }}</span>
              <span class="block text-xs">{{ formaterFcfa(p.prix) }} · {{ p.unite }}</span>
            </label>
            <select
              :id="`quantite-${p.produit}`"
              v-model.number="quantites[p.produit]"
              class="shrink-0 min-h-11 min-w-16 px-2 rounded-lg border border-creme2 bg-white text-noir tabular-nums"
            >
              <option v-for="n in MAX_QUANTITE + 1" :key="n" :value="n - 1">{{ n - 1 }}</option>
            </select>
          </div>
          <p v-if="!contenu.complementsDisponibles.length" class="text-xs">Aucun complément n'est proposé cette semaine.</p>
        </fieldset>

        <p v-if="plusProposes.length" class="p-3 rounded-xl bg-creme text-noir text-xs" role="note">
          {{ plusProposes.map(c => c.nom).join(', ') }} : plus proposé cette semaine, retiré si vous enregistrez.
        </p>

        <div class="flex items-baseline justify-between gap-3 border-t border-creme2 pt-3">
          <span class="font-bold text-noir">Nouveau total</span>
          <span class="font-bold text-noir tabular-nums">{{ formaterFcfa(totalIndicatif) }}</span>
        </div>
        <p class="text-xs">Le prix est fixé par Ahitché à l'enregistrement. Ensuite, prévenez-nous sur WhatsApp : nous confirmons la commande.</p>
      </form>

      <!-- ACTIONS -->
      <div class="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2 pt-1">
        <template v-if="vue === 'contenu'">
          <button type="button" :class="[bouton, 'border border-creme2 text-noir']" @click="emit('fermer')">Fermer</button>
          <a
            v-if="ANNULABLES_PAR_CLIENT.includes(statut)"
            :href="lienChangement"
            target="_blank"
            rel="noopener noreferrer"
            :class="[bouton, 'border border-foret/30 text-foret hover:bg-foret/5']"
          >Demander un changement</a>
          <button v-if="contenu?.modifiable" type="button" :class="[bouton, 'bg-foret text-white hover:bg-savane']" @click="ouvrirModification">
            Modifier ma commande
          </button>
        </template>
        <template v-else>
          <button type="button" :class="[bouton, 'border border-creme2 text-noir']" @click="changerDeVue('contenu')">Retour</button>
          <button
            type="submit"
            form="form-modifier-commande"
            :disabled="enregistrement || !packChoisi"
            :class="[bouton, 'bg-foret text-white hover:bg-savane disabled:opacity-50']"
          >{{ enregistrement ? 'Enregistrement…' : 'Enregistrer et prévenir Ahitché' }}</button>
        </template>
      </div>
    </div>
  </div>
</template>
