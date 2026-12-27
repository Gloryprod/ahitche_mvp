<script setup lang="ts">
// « Créer un pack » (admin seulement, contrôlé aussi par le serveur) : POST /api/admin/formulas. Le pack créé est
// aussitôt reconnu partout (quantités du catalogue, import du référentiel, simulateurs, prévision d'achats). Il part
// des quantités d'un pack existant (AHI Essentiel par défaut, copiées par le serveur) ou vide, à ajuster dans le Référentiel.
// Textes de sa carte du site (facultatifs) : la carte automatique de l'accueil les reprend dès que le pack est ouvert.
import { ref, computed, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { X, Plus, Loader2 } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { usePacks } from '@/composables/usePacks'
import { TYPE_PACK, identifiantDepuisNom, textesManquants, type CopieQuantites, type Pack } from '@/services/packs'
import FormuleCard from '@/components/ui/FormuleCard.vue'
import ChampsCarte from './ChampsCarte.vue'
import { apercuCarte, corpsCarte, erreurSaisie, saisieVide, textesAbsents } from './carteDuPack'

const emit = defineEmits<{ fermer: []; cree: [pack: Pack, message: string, copie: CopieQuantites | null] }>()
const queryClient = useQueryClient()
const { packs } = usePacks()

// Pack de départ : '' = aucun (pack vide) ; AHI Essentiel tant que l'admin n'a rien choisi
const choixDepuis = ref<string | null>(null)
const depuis = computed({
  get: () => choixDepuis.value ?? (packs.value.some(p => p.type === 'essentiel') ? 'essentiel' : ''),
  set: (type: string) => { choixDepuis.value = type },
})

const nom = ref('')
const identifiant = ref('')
const identifiantModifie = ref(false) // Saisi à la main : on ne le propose plus à partir du nom
const cible = ref('')
const prix = ref<number | ''>('')
const cycleJours = ref<number | ''>(30)
const bientotDisponible = ref(true)
const carte = ref(saisieVide()) // Textes de la carte du site (la cible est celle du pack)
const erreur = ref('')
const enCours = ref(false)

watch(nom, (n) => {
  if (!identifiantModifie.value) identifiant.value = identifiantDepuisNom(n)
})

const identifiantValide = computed(() => TYPE_PACK.test(identifiant.value))
const cycleValide = computed(() => Number.isInteger(cycleJours.value) && (cycleJours.value as number) >= 1 && (cycleJours.value as number) <= 365)
const prixValide = computed(() => prix.value === '' || (Number.isFinite(prix.value) && prix.value >= 0))
// Ouvert dès la création : prix et produits exigés, comme « Ouvrir à la commande » (le serveur refuse sinon, 409)
const ouvertIncomplet = computed(() => !bientotDisponible.value && (prix.value === '' || !depuis.value))
const saisieCarte = computed(() => ({ ...carte.value, cible: cible.value }))
const erreurCarte = computed(() => erreurSaisie(saisieCarte.value))
const absents = computed(() => textesAbsents(saisieCarte.value))
const apercu = computed(() => apercuCarte(nom.value, saisieCarte.value, prix.value === '' ? null : prix.value))
const valide = computed(() => nom.value.trim().length >= 2 && identifiantValide.value && cible.value.trim() !== '' && prixValide.value && cycleValide.value && !ouvertIncomplet.value && !erreurCarte.value)

async function creer() {
  if (!valide.value) return
  enCours.value = true
  erreur.value = ''
  try {
    const { data } = await api.post<{ message: string; pack: Pack; copies?: number }>('/api/admin/formulas', {
      type: identifiant.value,
      nom: nom.value.trim(),
      cible: cible.value.trim(),
      prix: prix.value === '' ? null : prix.value,
      cycleJours: cycleJours.value,
      bientotDisponible: bientotDisponible.value,
      depuis: depuis.value || null,
      ...corpsCarte(carte.value, false),
    })
    await queryClient.invalidateQueries({ queryKey: ['packs'] })
    queryClient.invalidateQueries({ queryKey: ['referentiel'] }) // Nouvelle colonne et quantités copiées
    const source = packs.value.find(p => p.type === depuis.value)
    emit('cree', data.pack, data.message, source ? { nombre: data.copies ?? 0, depuis: source.nom } : null)
  } catch (err) {
    // 400 (champ refusé), 403 ou 409 (pack existant) : message du serveur
    erreur.value = messageErreur(err, 'Création du pack impossible. Réessayez dans un instant.')
  } finally {
    enCours.value = false
  }
}

const etiquette = 'block text-[10px] font-bold uppercase text-gris'
const champ = 'mt-1 w-full px-3 py-2 bg-creme border border-creme2 rounded-lg text-sm text-noir font-normal normal-case focus:border-foret'
</script>

<template>
  <section aria-labelledby="creer-pack-titre" class="bg-white p-5 rounded-2xl border border-creme2 shadow-sm space-y-4 animate-fadeIn">
    <div class="flex items-start justify-between gap-3">
      <div>
        <h2 id="creer-pack-titre" class="font-display font-bold text-lg text-noir">Créer un pack</h2>
        <p class="text-[11px] text-gris">Le pack est aussitôt reconnu dans le catalogue, l'import du référentiel et les simulateurs ; sa carte sur l'accueil se prépare plus bas.</p>
      </div>
      <button type="button" @click="emit('fermer')" aria-label="Fermer la création du pack" class="cursor-pointer p-1.5 rounded-lg hover:bg-creme text-gris">
        <X class="w-4 h-4" />
      </button>
    </div>

    <form @submit.prevent="creer" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label :class="etiquette">Nom du pack
        <input id="pack-nom" v-model="nom" type="text" required minlength="2" maxlength="40" placeholder="AHI Étudiant" autocomplete="off" :class="champ" />
      </label>
      <div>
        <label for="pack-identifiant" :class="etiquette">Identifiant</label>
        <input
          id="pack-identifiant" v-model="identifiant" type="text" required maxlength="20" pattern="[a-z][a-z0-9]{1,19}" placeholder="etudiant"
          autocomplete="off" autocapitalize="none" spellcheck="false" @input="identifiantModifie = true"
          :aria-invalid="identifiant !== '' && !identifiantValide" aria-describedby="pack-identifiant-aide"
          :class="[champ, 'font-mono']"
        />
        <p id="pack-identifiant-aide" :class="['mt-1 text-[11px]', identifiant !== '' && !identifiantValide ? 'text-red-700 font-semibold' : 'text-gris']">
          Minuscules et chiffres, sans accent ni espace, 2 à 20 caractères. Il sert de colonne <span class="font-mono">quantite_{{ identifiant || '…' }}</span> dans l'import.
        </p>
      </div>
      <!-- 60 caractères : la cible s'affiche aussi sur la carte du site, qui n'en accepte pas plus -->
      <label :class="[etiquette, 'sm:col-span-2']">Cible
        <input id="pack-cible" v-model="cible" type="text" required maxlength="60" placeholder="1 étudiant · par mois" autocomplete="off" :class="champ" />
      </label>
      <div class="sm:col-span-2">
        <label for="pack-depuis" :class="etiquette">Partir des quantités de</label>
        <select id="pack-depuis" v-model="depuis" aria-describedby="pack-depuis-aide" :class="champ">
          <option v-for="p in packs" :key="p.type" :value="p.type">{{ p.nom }}</option>
          <option value="">Aucun (pack vide)</option>
        </select>
        <p id="pack-depuis-aide" class="mt-1 text-[11px] text-gris">
          {{ depuis ? 'Chaque produit de ce pack reçoit la même quantité dans le nouveau pack.' : 'Aucun produit au départ.' }}
          Ajoutez, retirez ou ajustez ensuite les produits dans le Référentiel, produits variables compris.
        </p>
      </div>
      <label :class="etiquette">Prix (FCFA)
        <input id="pack-prix" v-model.number="prix" type="number" min="0" step="1" inputmode="numeric" placeholder="à définir" :class="[champ, 'font-mono']" />
      </label>
      <div>
        <label for="pack-cycle" :class="etiquette">Cycle de relance (jours)</label>
        <input
          id="pack-cycle" v-model.number="cycleJours" type="number" min="1" max="365" step="1" inputmode="numeric" required
          :aria-invalid="!cycleValide" :aria-describedby="cycleValide ? undefined : 'pack-cycle-erreur'" :class="[champ, 'font-mono']"
        />
        <p v-if="!cycleValide" id="pack-cycle-erreur" class="mt-1 text-[11px] font-semibold text-red-700">Un nombre entier de jours, entre 1 et 365.</p>
      </div>
      <label class="sm:col-span-2 flex items-start gap-2 text-xs text-noir cursor-pointer">
        <input id="pack-bientot" v-model="bientotDisponible" type="checkbox" class="mt-0.5 w-4 h-4 accent-foret" />
        <span><strong>Bientôt disponible</strong> <span class="text-gris">: visible, mais pas commandable tant que la case est cochée.</span></span>
      </label>
      <p v-if="ouvertIncomplet" role="status" class="sm:col-span-2 -mt-1 text-[11px] font-semibold text-red-700">
        Pour l'ouvrir dès la création, indiquez un prix et un pack de départ ; sinon, gardez la case cochée.
      </p>

      <!-- Carte du site : textes facultatifs, aperçu avec la vraie carte de l'accueil -->
      <div class="sm:col-span-2 pt-3 border-t border-creme2 min-w-0">
        <fieldset aria-describedby="pack-carte-aide" class="min-w-0">
          <legend class="font-bold text-noir text-sm">Carte du site</legend>
          <div class="mt-2 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
            <div class="space-y-3 min-w-0">
              <p id="pack-carte-aide" class="text-[11px] text-gris">
                La carte apparaît sur l'accueil dès que le pack est ouvert à la commande. Vous pourrez la retoucher dans Site public.
              </p>
              <ChampsCarte v-model:saisie="carte" prefixe="pack" />
              <p v-if="erreurCarte" id="pack-carte-erreur" class="text-[11px] font-semibold text-red-700" aria-live="polite">{{ erreurCarte }}</p>
              <p v-else-if="absents.length" id="pack-carte-manque" class="text-[11px] text-noir" aria-live="polite">
                Il manque {{ textesManquants(absents) }} : sans ces textes, la carte n'apparaîtra pas sur l'accueil.
              </p>
            </div>
            <div class="min-w-0 space-y-2">
              <p class="text-[10px] font-bold uppercase text-gris">Aperçu</p>
              <div class="pt-4 max-w-[300px] mx-auto lg:mx-0">
                <FormuleCard :formule="apercu" :entete-seule="prix === ''" />
              </div>
              <p v-if="prix === ''" class="text-[11px] text-gris">En-tête seulement : repas, heures et prix s'affichent avec le prix du pack.</p>
            </div>
          </div>
        </fieldset>
      </div>

      <p v-if="erreur" role="alert" class="sm:col-span-2 p-3 rounded-xl border bg-red-50 text-red-700 border-red-200 text-xs font-semibold">{{ erreur }}</p>

      <button
        type="submit" :disabled="enCours || !valide"
        class="sm:col-span-2 cursor-pointer inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-foret text-white text-xs font-bold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foret"
      >
        <Loader2 v-if="enCours" class="w-3.5 h-3.5 animate-spin" />
        <Plus v-else class="w-3.5 h-3.5" />
        {{ enCours ? 'Création…' : 'Créer le pack' }}
      </button>
    </form>
  </section>
</template>
