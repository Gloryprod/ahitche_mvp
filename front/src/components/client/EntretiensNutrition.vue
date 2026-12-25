<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import Swal from 'sweetalert2'
import { useToast } from 'vue-toastification'
import { ClipboardList, Plus, RotateCw, X } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import {
  CODES_GROUPES_SCA, CONSENTEMENT_ENTRETIENS, INFORMATION_QUESTIONNAIRE, LIBELLES_GROUPES_SCA, LIBELLES_RAPPEL, MAX_LIGNES_RAPPEL,
  MOMENTS_RAPPEL, QUESTION_SCA, REPONSE_SCA, VERSION_ENTRETIENS, motInterdit,
  type AccordEntretiens, type LigneRappel, type MomentRappel, type Sca,
} from '@/config/nutrition'

// Entretiens avec la nutritionniste (étape 2), dans l'onglet « Alimentation » : accord distinct et révocable (case jamais
// cochée d'avance), puis questionnaire du foyer sur 7 jours (SCA du PAM) et rappel de 24 h du client lui-même. Le client
// voit ses réponses seulement : l'API ne lui renvoie aucun score et rien ici n'en affiche. Un moment sans repas ne
// demande jamais pourquoi (un jeûne révélerait une religion). Chargé à la demande par OngletAlimentation, qui sait si le
// suivi alimentaire est rempli (l'accord en dépend).
const props = defineProps<{ suiviRempli: boolean }>()

interface EnCours { _id: string; statut: 'Brouillon' | 'Envoyé'; sca: Sca; rappel24h: LigneRappel[]; momentsVides: MomentRappel[]; updatedAt: string }
interface Valide { _id: string; dateEntretien: string | null; sca: Sca; rappel24h: LigneRappel[]; momentsVides: MomentRappel[] }
interface MesEntretiens { accord: AccordEntretiens; versionEntretiens: string; enCours: EnCours | null; valides: Valide[] }

const toast = useToast()
const donnees = ref<MesEntretiens | null>(null)
const chargement = ref(false)
const erreurChargement = ref(false)
const envoi = ref<'' | 'accord' | 'enregistrer' | 'envoyer' | 'supprimer' | 'retirer'>('')
const consentement = ref(false)

// Accord en vigueur : donné avec le texte affiché ici (un accord à une ancienne version se redemande, comme le fait le serveur)
const accordActif = computed(() => donnees.value?.accord.actif === true && donnees.value.accord.version === VERSION_ENTRETIENS)
const enCours = computed(() => donnees.value?.enCours ?? null)

// --- Saisie : jours par groupe ; rappel avec au moins une ligne par moment (les lignes laissées vides ne partent pas) ---
interface Ligne extends LigneRappel { cle: number }
let compteur = 0
const nouvelleLigne = (moment: MomentRappel, l?: LigneRappel): Ligne => ({ cle: ++compteur, moment, aliment: l?.aliment ?? '', quantite: l?.quantite ?? '' })
const sca = reactive({} as Sca)
const lignes = ref<Ligne[]>([])
const momentsVides = ref<MomentRappel[]>([])

function remplir(e: EnCours | null) {
  Object.assign(sca, Object.fromEntries(CODES_GROUPES_SCA.map(c => [c, e?.sca[c] ?? null])))
  momentsVides.value = [...(e?.momentsVides ?? [])]
  lignes.value = MOMENTS_RAPPEL.flatMap(m => {
    const remplies = (e?.rappel24h ?? []).filter(l => l.moment === m).map(l => nouvelleLigne(m, l))
    return remplies.length ? remplies : [nouvelleLigne(m)]
  })
}
remplir(null)

const lignesDu = (m: MomentRappel) => lignes.value.filter(l => l.moment === m)
const estVide = (m: MomentRappel) => momentsVides.value.includes(m)
// « Je n'ai rien mangé à ce moment » : les lignes du moment sont vidées, et désactivées tant que la case reste cochée
function basculerVide(m: MomentRappel, vide: boolean) {
  momentsVides.value = vide ? [...momentsVides.value, m] : momentsVides.value.filter(x => x !== m)
  lignes.value = [...lignes.value.filter(l => l.moment !== m), nouvelleLigne(m)]
}
function ajouter(m: MomentRappel) {
  if (lignes.value.length < MAX_LIGNES_RAPPEL) lignes.value.push(nouvelleLigne(m))
}
function retirer(l: Ligne) {
  lignes.value = lignes.value.filter(x => x.cle !== l.cle)
  if (!lignesDu(l.moment).length) lignes.value.push(nouvelleLigne(l.moment))
}
// Lignes envoyées : dans l'ordre de la journée, sans les lignes vides ni celles d'un moment sans repas
const rappelEnvoye = () => MOMENTS_RAPPEL.flatMap(m => (estVide(m) ? [] : lignesDu(m)))
  .map(l => ({ moment: l.moment, aliment: l.aliment.trim(), quantite: l.quantite.trim() }))
  .filter(l => l.aliment || l.quantite)

async function charger() {
  chargement.value = true
  erreurChargement.value = false
  try {
    const { data } = await api.get('/api/auth/nutrition/entretiens')
    donnees.value = data
    remplir(data.enCours)
    consentement.value = false
  } catch {
    erreurChargement.value = true
  } finally {
    chargement.value = false
  }
}
// Suivi rempli, supprimé (ses entretiens partent avec lui) ou recréé : l'état est relu
watch(() => props.suiviRempli, (rempli) => {
  if (rempli) charger()
  else donnees.value = null
}, { immediate: true })

async function accepter() {
  if (envoi.value || !consentement.value || !donnees.value) return
  envoi.value = 'accord'
  try {
    const { data } = await api.post('/api/auth/nutrition/entretiens/accord', { consentement: consentement.value === true, version: VERSION_ENTRETIENS })
    toast.success(data.message)
    donnees.value = { ...donnees.value, accord: data.accord }
    consentement.value = false
  } catch (err) {
    toast.error(messageErreur(err, 'Votre accord n’a pas pu être enregistré. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

async function enregistrer(envoyer: boolean) {
  if (envoi.value || !donnees.value) return
  const rappel24h = rappelEnvoye()
  // Même refus que le serveur, avant l'envoi : un mot de santé ne quitte pas le téléphone
  const mot = rappel24h.map(l => motInterdit(l.aliment) ?? motInterdit(l.quantite)).find(Boolean)
  if (mot) {
    toast.error(`Rappel de 24 h : « ${mot} » n'a pas sa place ici. Indiquez seulement l'aliment ou le plat et sa quantité.`)
    return
  }
  envoi.value = envoyer ? 'envoyer' : 'enregistrer'
  try {
    const { data } = await api.put('/api/auth/nutrition/entretiens/en-cours', { sca: { ...sca }, rappel24h, momentsVides: momentsVides.value, envoyer })
    toast.success(data.message)
    donnees.value = { ...donnees.value, enCours: data.enCours }
    remplir(data.enCours)
  } catch (err) {
    toast.error(messageErreur(err, 'Vos réponses n’ont pas pu être enregistrées. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

const confirmer = async (title: string, text: string, confirmButtonText: string) => (await Swal.fire({
  title, text, icon: 'warning', showCancelButton: true, focusCancel: true, confirmButtonText, cancelButtonText: 'Annuler',
  confirmButtonColor: 'var(--color-foret)', cancelButtonColor: 'var(--color-gris)', customClass: { popup: 'rounded-2xl font-body' },
})).isConfirmed

async function supprimerEnCours() {
  if (envoi.value || !donnees.value) return
  if (!await confirmer('Supprimer vos réponses en cours ?', 'Vos réponses au questionnaire en cours sont effacées. Vos entretiens validés restent.', 'Oui, supprimer')) return
  envoi.value = 'supprimer'
  try {
    const { data } = await api.delete('/api/auth/nutrition/entretiens/en-cours')
    toast.success(data.message)
    donnees.value = { ...donnees.value, enCours: null }
    remplir(null)
  } catch (err) {
    toast.error(messageErreur(err, 'Vos réponses n’ont pas pu être supprimées. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

async function retirerAccord() {
  if (envoi.value || !donnees.value) return
  if (!await confirmer('Retirer votre accord ?', 'Vos réponses aux entretiens et les calculs de la nutritionniste sont effacés aussitôt. Votre suivi alimentaire reste.', 'Oui, retirer mon accord')) return
  envoi.value = 'retirer'
  try {
    const { data } = await api.delete('/api/auth/nutrition/entretiens/accord')
    toast.success(data.message)
    donnees.value = { ...donnees.value, accord: { actif: false, date: null, version: '' }, enCours: null, valides: [] }
    remplir(null)
  } catch (err) {
    toast.error(messageErreur(err, 'Votre accord n’a pas pu être retiré. Réessayez.'))
  } finally {
    envoi.value = ''
  }
}

const dateLongue = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Porto-Novo' })
const jours = (n: number | null) => (n === null ? 'sans réponse' : `${n} jour${n > 1 ? 's' : ''}`)
const repasDu = (e: Valide, m: MomentRappel) => (e.momentsVides.includes(m) ? 'rien mangé à ce moment'
  : e.rappel24h.filter(l => l.moment === m).map(l => (l.quantite ? `${l.aliment} (${l.quantite})` : l.aliment)).join(', ') || '—')

const champ = 'mt-1 block w-full min-h-11 px-3 rounded-xl border border-creme2 bg-white text-sm text-noir disabled:bg-creme'
const boutonPrincipal = 'cursor-pointer inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const boutonSecondaire = 'cursor-pointer inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-11 px-5 rounded-xl border border-foret/20 text-foret text-sm font-bold hover:bg-foret/5 disabled:opacity-50 disabled:cursor-not-allowed'
const lienEffacer = 'cursor-pointer min-h-11 text-sm font-bold text-red-700 hover:underline disabled:opacity-50'
</script>

<template>
  <section class="bg-white rounded-2xl p-5 sm:p-6 border border-creme2 shadow-sm space-y-5 min-w-0" aria-labelledby="titre-entretiens">
    <div class="flex items-center gap-3">
      <div class="p-2 bg-creme rounded-xl border border-creme2"><ClipboardList class="w-5 h-5 text-foret" aria-hidden="true" /></div>
      <h2 id="titre-entretiens" class="font-display font-bold text-xl">Entretiens avec la nutritionniste</h2>
    </div>

    <p v-if="!suiviRempli" class="rounded-xl border border-dashed border-creme2 p-4 text-sm text-center text-gris">
      Remplissez d'abord votre suivi alimentaire, juste au-dessus : vous pourrez ensuite accepter les entretiens avec la nutritionniste.
    </p>
    <p v-else-if="chargement && !donnees" class="text-sm text-gris" role="status">Chargement…</p>
    <div v-else-if="erreurChargement" class="py-4 text-center space-y-3" role="alert">
      <p class="text-sm font-semibold">Vos entretiens n'ont pas pu être chargés. Vérifiez votre connexion.</p>
      <button type="button" :class="boutonSecondaire" @click="charger"><RotateCw class="w-4 h-4" aria-hidden="true" /> Réessayer</button>
    </div>

    <!-- SANS ACCORD : texte d'information mot pour mot, case jamais cochée d'avance -->
    <form v-else-if="donnees && !accordActif" class="space-y-4" @submit.prevent="accepter">
      <div class="rounded-xl border-2 border-foret/20 p-4 space-y-2 text-sm leading-relaxed max-w-3xl" role="group" aria-labelledby="titre-accord-entretiens">
        <h3 id="titre-accord-entretiens" class="font-bold text-base">{{ CONSENTEMENT_ENTRETIENS.titre }}</h3>
        <p v-for="(paragraphe, i) in CONSENTEMENT_ENTRETIENS.paragraphes" :key="i">{{ paragraphe }}</p>
        <a href="/confidentialite#usage-entretiens" target="_blank" rel="noopener" class="inline-flex items-center min-h-11 font-semibold text-foret underline underline-offset-4 hover:text-savane">
          En savoir plus<span class="sr-only"> (politique de confidentialité, nouvel onglet)</span>
        </a>
        <label class="flex items-start gap-2.5 pt-1 cursor-pointer font-semibold">
          <input v-model="consentement" type="checkbox" required class="w-5 h-5 mt-0.5 accent-foret shrink-0" />
          <span>{{ CONSENTEMENT_ENTRETIENS.accord }}</span>
        </label>
      </div>
      <button type="submit" :disabled="envoi !== '' || !consentement" :class="boutonPrincipal">
        {{ envoi === 'accord' ? 'Enregistrement…' : CONSENTEMENT_ENTRETIENS.titre }}
      </button>
    </form>

    <!-- AVEC ACCORD : questionnaire, entretiens validés (réponses seulement), retrait de l'accord -->
    <template v-else-if="donnees">
      <div class="rounded-xl bg-creme p-4 space-y-1 text-sm leading-relaxed">
        <h3 class="font-bold text-base">{{ INFORMATION_QUESTIONNAIRE.titre }}</h3>
        <p>{{ INFORMATION_QUESTIONNAIRE.texte }}</p>
      </div>

      <p v-if="enCours" class="text-sm">
        Statut : <strong>{{ enCours.statut }}</strong> · réponses du {{ dateLongue(enCours.updatedAt) }}
      </p>

      <form class="space-y-6" novalidate @submit.prevent="enregistrer(false)">
        <!-- Partie 1 : le foyer, ces 7 derniers jours -->
        <fieldset class="space-y-3 min-w-0">
          <legend class="font-bold text-base">Ce que votre foyer a mangé ces 7 derniers jours</legend>
          <div>
            <p class="text-sm">{{ QUESTION_SCA }}</p>
            <p class="text-xs text-gris">{{ REPONSE_SCA }}</p>
          </div>
          <fieldset v-for="code in CODES_GROUPES_SCA" :key="code" class="min-w-0 border-t border-creme2 pt-3">
            <legend class="text-sm font-semibold">{{ LIBELLES_GROUPES_SCA[code].libelle }}</legend>
            <p class="text-xs text-gris">{{ LIBELLES_GROUPES_SCA[code].exemples }}</p>
            <div class="mt-2 grid grid-cols-4 sm:grid-cols-8 gap-1 max-w-md">
              <label v-for="n in 8" :key="n">
                <input v-model="sca[code]" type="radio" :name="`sca-${code}`" :value="n - 1" :aria-label="jours(n - 1)" class="peer sr-only" />
                <span aria-hidden="true" class="flex items-center justify-center min-h-11 rounded-lg border border-creme2 text-sm font-bold cursor-pointer peer-checked:bg-foret peer-checked:border-foret peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-savane">{{ n - 1 }}</span>
              </label>
            </div>
          </fieldset>
        </fieldset>

        <!-- Partie 2 : le client lui-même, repas par repas (jamais pourquoi un moment est sans repas) -->
        <fieldset class="space-y-3 min-w-0">
          <legend class="font-bold text-base">Ce que vous avez mangé vous-même hier, repas par repas</legend>
          <div v-for="m in MOMENTS_RAPPEL" :key="m" class="rounded-xl border border-creme2 p-3 space-y-2 min-w-0">
            <h4 class="font-semibold text-sm">{{ m }}</h4>
            <label class="flex items-center gap-2.5 min-h-11 text-sm cursor-pointer">
              <input type="checkbox" :checked="estVide(m)" class="w-5 h-5 accent-foret shrink-0" @change="basculerVide(m, ($event.target as HTMLInputElement).checked)" />
              {{ LIBELLES_RAPPEL.rienMange }}
            </label>
            <fieldset :disabled="estVide(m)" class="space-y-2 min-w-0 disabled:opacity-50">
              <legend class="sr-only">Aliments du moment « {{ m }} »</legend>
              <div v-for="(l, i) in lignesDu(m)" :key="l.cle" class="flex flex-wrap items-end gap-2">
                <label class="flex-[2_1_12rem] min-w-0 text-xs text-gris">{{ LIBELLES_RAPPEL.aliment }}
                  <input v-model="l.aliment" type="text" maxlength="80" autocomplete="off" aria-describedby="consigne-rappel" :class="champ" />
                </label>
                <label class="flex-[1_1_10rem] min-w-0 text-xs text-gris">{{ LIBELLES_RAPPEL.quantite }}
                  <input v-model="l.quantite" type="text" maxlength="40" autocomplete="off" aria-describedby="consigne-rappel" :class="champ" />
                </label>
                <button type="button" :aria-label="`Retirer la ligne ${i + 1} (${m})`" class="cursor-pointer shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-xl border border-creme2 text-gris hover:text-red-700 disabled:cursor-not-allowed" @click="retirer(l)">
                  <X class="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <button type="button" :disabled="lignes.length >= MAX_LIGNES_RAPPEL" class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 text-sm font-bold text-foret disabled:opacity-50 disabled:cursor-not-allowed" @click="ajouter(m)">
                <Plus class="w-4 h-4" aria-hidden="true" /> Ajouter une ligne
              </button>
            </fieldset>
          </div>
          <p id="consigne-rappel" class="text-xs text-gris">{{ LIBELLES_RAPPEL.consigne }}</p>
        </fieldset>

        <div class="flex flex-col sm:flex-row gap-2">
          <button type="submit" :disabled="envoi !== ''" :class="boutonSecondaire">{{ envoi === 'enregistrer' ? 'Enregistrement…' : 'Enregistrer' }}</button>
          <button type="button" :disabled="envoi !== ''" :class="boutonPrincipal" @click="enregistrer(true)">{{ envoi === 'envoyer' ? 'Envoi…' : 'Envoyer à la nutritionniste' }}</button>
        </div>
        <button v-if="enCours" type="button" :disabled="envoi !== ''" :class="lienEffacer" @click="supprimerEnCours">
          {{ envoi === 'supprimer' ? 'Suppression…' : 'Supprimer mes réponses en cours' }}
        </button>
      </form>

      <section v-if="donnees.valides.length" class="space-y-2" aria-labelledby="titre-entretiens-valides">
        <h3 id="titre-entretiens-valides" class="font-bold text-base">Vos entretiens validés</h3>
        <p class="text-xs text-gris">Vos réponses revues avec la nutritionniste, en lecture seule.</p>
        <details v-for="e in donnees.valides" :key="e._id" class="rounded-xl border border-creme2">
          <summary class="cursor-pointer min-h-11 flex items-center px-4 py-2 text-sm font-semibold">
            Entretien{{ e.dateEntretien ? ` du ${dateLongue(e.dateEntretien)}` : '' }}
          </summary>
          <div class="px-4 pb-4 space-y-3 text-sm">
            <div>
              <p class="text-xs font-bold text-gris">Votre foyer, ces 7 derniers jours</p>
              <ul class="mt-1 space-y-0.5">
                <li v-for="code in CODES_GROUPES_SCA" :key="code">{{ LIBELLES_GROUPES_SCA[code].libelle }} : {{ jours(e.sca[code]) }}</li>
              </ul>
            </div>
            <div>
              <p class="text-xs font-bold text-gris">Vous, sur 24 heures</p>
              <ul class="mt-1 space-y-0.5">
                <li v-for="m in MOMENTS_RAPPEL" :key="m"><strong>{{ m }} :</strong> {{ repasDu(e, m) }}</li>
              </ul>
            </div>
          </div>
        </details>
      </section>

      <div class="pt-3 border-t border-creme2 space-y-1">
        <p v-if="donnees.accord.date" class="text-xs text-gris">Accord donné le {{ dateLongue(donnees.accord.date) }}.</p>
        <button type="button" :disabled="envoi !== ''" :class="lienEffacer" @click="retirerAccord">
          {{ envoi === 'retirer' ? 'Retrait…' : 'Retirer mon accord' }}
        </button>
        <p class="text-xs text-gris">Vos réponses et les calculs de la nutritionniste sont alors effacés aussitôt.</p>
      </div>
    </template>
  </section>
</template>
