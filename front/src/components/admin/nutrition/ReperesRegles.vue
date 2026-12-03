<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import { Target, Plus, Trash2, Save, Send } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { FAMILLES, INDICATEURS, TRANCHES_COMPTEES, motInterdit } from '@/config/nutrition'
import {
  LIBELLES_INDICATEURS, LIBELLES_TRANCHES, apercuTexteRegle, corpsReperes, exemplesRegle, nombreOuNull, nouvelleRegle, valeursEnFormulaire,
  type Regle, type ReponseReperes, type ValeursReperes,
} from '@/services/reperesNutrition'
import NavigationNutrition from './NavigationNutrition.vue'
import SimulationReperes from './SimulationReperes.vue'

// Repères et règles (lot 1 des repères alimentaires, concept 4.3 et 4.4) : la nutritionniste ou l'admin enregistre le
// brouillon, l'admin seul le publie (le serveur fait foi : 403 sinon). Les textes sont contrôlés ici aussi contre
// les mots interdits (config/nutrition.ts, même règle que le serveur). Simulation : foyer fictif seulement.

const toast = useToast()
const queryClient = useQueryClient()
const auth = useAuthStore()
const ecriture = computed(() => peutEcrire(auth.role.value, 'nutrition'))
const estAdmin = computed(() => auth.role.value === 'admin')

const CLE = ['nutrition', 'reperes']
const { data, isLoading, isError } = useQuery({
  queryKey: CLE,
  queryFn: async (): Promise<ReponseReperes> => (await api.get('/api/admin/nutrition/reperes')).data,
})

// Formulaire rempli une fois au chargement, puis après chaque enregistrement
const valeurs = ref<ValeursReperes>(valeursEnFormulaire(null))
let rempli = false
watch(data, d => {
  if (!d || rempli) return
  valeurs.value = valeursEnFormulaire(d.brouillon)
  rempli = true
}, { immediate: true })

const enJson = (v: ValeursReperes | null) => JSON.stringify(corpsReperes(valeursEnFormulaire(v)))
const modifie = computed(() => !!data.value && JSON.stringify(corpsReperes(valeurs.value)) !== enJson(data.value.brouillon))
const aPublier = computed(() => !!data.value && (!data.value.publie || enJson(data.value.brouillon) !== enJson(data.value.publie)))

const onglet = ref<'valeurs' | 'simulation'>('valeurs')
const dateHeure = (d: string) => new Date(d).toLocaleString('fr-FR', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Porto-Novo',
})
const STYLE_SWAL = { confirmButtonColor: 'var(--color-foret)', cancelButtonColor: 'var(--color-gris)', customClass: { popup: 'rounded-2xl font-body' } }

// --- Mots interdits : message sous le champ, enregistrement refusé tant qu'il en reste ---
const messageMot = (texte: string) => {
  const mot = motInterdit(texte)
  return mot ? `Mot à éviter : « ${mot} ». Reformulez sans ce mot.` : ''
}
const decrit = (id: string, texte: string, aide = '') => [aide, motInterdit(texte) ? `${id}-mot` : ''].filter(Boolean).join(' ') || undefined
const textes = computed(() => [
  { id: 'reperes-source-energie', texte: valeurs.value.sourceEnergie },
  { id: 'reperes-source-fruits', texte: valeurs.value.sourceFruitsLegumes },
  { id: 'reperes-source-lipides', texte: valeurs.value.sourceLipides },
  ...valeurs.value.regles.map(r => ({ id: `regle-${r.id}-texte`, texte: r.texte })),
  ...valeurs.value.objectifs.map((texte, i) => ({ id: `objectif-${i}`, texte })),
])

// --- Règles ---
// Bornes du serveur (lireRegle de ReperesNutritionController.js)
const SEUILS = {
  fruitsLegumes: { unite: 'g par personne et par jour', min: 1, max: 2000, pas: 'any' },
  lipides: { unite: '% de l’énergie', min: 1, max: 100, pas: 'any' },
  familles: { unite: 'familles sur 12', min: 1, max: 12, pas: '1' },
} as const
const repereSaisi = (n: number | null, unite: string) => (nombreOuNull(n) === null ? 'non renseigné' : `${nombreOuNull(n)} ${unite}`)
function aideRegle(r: Regle): string {
  const v = valeurs.value
  if (r.indicateur === 'fruitsLegumes') return `« À compléter » si la valeur est inférieure au seuil. Seuil vide : repère fruits et légumes (${repereSaisi(v.fruitsLegumesMinG, 'g')}). Sans effet si le foyer achète des fruits ou des légumes ailleurs.`
  if (r.indicateur === 'lipides') return `« À compléter » si la part de l’énergie apportée par les lipides dépasse le seuil. Seuil vide : repère matières grasses (${repereSaisi(v.lipidesMaxPct, '%')}).`
  if (r.indicateur === 'familles') return '« À compléter » si le nombre de familles livrées ou achetées ailleurs est inférieur au seuil, obligatoire (1 à 12).'
  return '« À compléter » si la famille n’est pas livrée et n’est pas achetée ailleurs.'
}
async function ajouterRegle() {
  const r = nouvelleRegle(valeurs.value.regles)
  valeurs.value.regles.push(r)
  await nextTick()
  document.getElementById(`regle-${r.id}-indicateur`)?.focus()
}
async function ajouterObjectif() {
  valeurs.value.objectifs.push('')
  await nextTick()
  document.getElementById(`objectif-${valeurs.value.objectifs.length - 1}`)?.focus()
}

// --- Enregistrer, publier ---
const envoi = ref<'' | 'enregistrer' | 'publier' | 'ouverture'>('')
const erreur = ref('')

async function enregistrer() {
  if (!ecriture.value || envoi.value) return
  erreur.value = ''
  const interdit = textes.value.find(t => motInterdit(t.texte))
  if (interdit) {
    erreur.value = `${messageMot(interdit.texte)} Le texte est signalé dans le formulaire.`
    document.getElementById(interdit.id)?.focus()
    return
  }
  envoi.value = 'enregistrer'
  try {
    const { data: r } = await api.put('/api/admin/nutrition/reperes', { valeurs: corpsReperes(valeurs.value) })
    toast.success(r?.message || 'Brouillon enregistré.')
    await queryClient.invalidateQueries({ queryKey: CLE })
    if (data.value) valeurs.value = valeursEnFormulaire(data.value.brouillon)
  } catch (err) {
    erreur.value = messageErreur(err, 'Enregistrement impossible. Réessayez.')
  } finally {
    envoi.value = ''
  }
}

async function publier() {
  if (!estAdmin.value || envoi.value || modifie.value || !aPublier.value) return
  erreur.value = ''
  const choix = await Swal.fire({
    ...STYLE_SWAL,
    title: 'Publier les repères ?',
    text: 'Le brouillon enregistré devient la version publiée, celle que verront les clients quand les repères seront ouverts dans leur espace. La version actuelle reste dans l’historique.',
    showCancelButton: true, confirmButtonText: 'Publier', cancelButtonText: 'Annuler', focusCancel: true,
  })
  if (!choix.isConfirmed) return
  envoi.value = 'publier'
  try {
    const { data: r } = await api.post('/api/admin/nutrition/reperes/publier')
    toast.success(r?.message || 'Repères publiés.')
    await queryClient.invalidateQueries({ queryKey: CLE })
  } catch (err) {
    erreur.value = messageErreur(err, 'Publication impossible. Réessayez.')
  } finally {
    envoi.value = ''
  }
}

// --- Ouverture aux clients (lot 2) : admin seulement, repères publiés exigés pour ouvrir ---
const ouvert = computed(() => data.value?.ouvertClients === true)
async function changerOuverture() {
  if (!estAdmin.value || envoi.value || (!ouvert.value && !data.value?.publie)) return
  erreur.value = ''
  const choix = await Swal.fire({
    ...STYLE_SWAL,
    ...(ouvert.value
      ? {
          title: 'Fermer l’analyse aux clients ?',
          text: 'Les clients ne pourront plus activer l’analyse de leurs livraisons ni voir leurs repères. Leurs accords sont gardés : ceux qui l’ont activée retrouveront leurs repères à la réouverture.',
          confirmButtonText: 'Fermer aux clients',
        }
      : {
          title: 'Ouvrir l’analyse aux clients ?',
          text: 'Chaque client pourra activer l’analyse de ses livraisons depuis son espace (onglet « Alimentation »), avec son accord. Il verra les repères de la version publiée.',
          confirmButtonText: 'Ouvrir aux clients',
        }),
    showCancelButton: true, cancelButtonText: 'Annuler', focusCancel: true,
  })
  if (!choix.isConfirmed) return
  envoi.value = 'ouverture'
  try {
    const { data: r } = await api.patch('/api/admin/nutrition/reperes/ouverture', { ouvert: !ouvert.value })
    toast.success(r?.message || (ouvert.value ? 'Analyse fermée aux clients.' : 'Analyse ouverte aux clients.'))
    await queryClient.invalidateQueries({ queryKey: CLE })
  } catch (err) {
    erreur.value = messageErreur(err, 'Changement impossible. Réessayez.')
  } finally {
    envoi.value = ''
  }
}

const carte = 'bg-white rounded-2xl p-4 space-y-3 min-w-0'
const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal aria-invalid:border-red-400'
const etiquette = 'block text-xs font-bold text-noir'
const erreurChamp = 'mt-1 text-xs font-semibold text-red-700'
const bouton = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl text-sm font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed'
const boutonOnglet = (actif: boolean) => [
  'cursor-pointer shrink-0 min-h-11 px-4 rounded-xl text-sm font-bold transition-colors',
  actif ? 'bg-foret text-white' : 'bg-white text-foret hover:bg-creme2',
]
</script>

<template>
  <div class="space-y-4 text-sm text-noir">
    <div class="bg-white p-4 rounded-2xl space-y-2">
      <h1 class="font-display font-bold text-xl flex items-center gap-2"><Target class="w-5 h-5 text-foret" aria-hidden="true" /> Repères et règles</h1>
      <p class="text-xs text-gris">
        Équivalents adultes, repères de référence avec leurs sources, règles et objectifs du mois. La nutritionniste ou l'administrateur enregistre le brouillon ; l'administrateur le publie.
        {{ ouvert ? 'Les clients voient la version publiée s’ils ont activé l’analyse de leurs livraisons.' : 'Rien n’est encore visible des clients.' }}
      </p>
    </div>

    <NavigationNutrition />

    <p v-if="isLoading" class="bg-white rounded-2xl p-6 text-center text-gris">Chargement des repères…</p>
    <p v-else-if="isError" role="alert" class="bg-red-50 text-red-700 rounded-2xl p-6 text-center">Les repères n'ont pas pu être chargés.</p>

    <template v-else>
      <div v-onglets class="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Repères et règles">
        <button id="onglet-valeurs" type="button" role="tab" :aria-selected="onglet === 'valeurs'" aria-controls="panneau-valeurs" :class="boutonOnglet(onglet === 'valeurs')" @click="onglet = 'valeurs'">Valeurs et règles</button>
        <button id="onglet-simulation" type="button" role="tab" :aria-selected="onglet === 'simulation'" aria-controls="panneau-simulation" :class="boutonOnglet(onglet === 'simulation')" @click="onglet = 'simulation'">Simulation</button>
      </div>

      <!-- ============ VALEURS ET RÈGLES ============ -->
      <section v-show="onglet === 'valeurs'" id="panneau-valeurs" role="tabpanel" aria-labelledby="onglet-valeurs" class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
        <form id="formulaire-reperes" class="min-w-0" novalidate @submit.prevent="enregistrer">
          <fieldset :disabled="!ecriture || envoi !== ''" class="space-y-4 min-w-0">
            <legend class="sr-only">Valeurs des repères</legend>

            <!-- Équivalents adultes -->
            <div :class="carte">
              <h2 class="font-bold text-base">Équivalents adultes</h2>
              <p class="text-xs text-gris">Coefficient de chaque tranche d'âge, de 0,1 à 2. Vide : à renseigner (aucun calcul par personne tant qu'il manque pour une tranche présente). Les enfants de 0 à 5 ans ne sont pas comptés.</p>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div v-for="t in TRANCHES_COMPTEES" :key="t" class="min-w-0">
                  <label :for="`coefficient-${t}`" :class="etiquette">{{ LIBELLES_TRANCHES[t] }}</label>
                  <input :id="`coefficient-${t}`" v-model.number="valeurs.coefficients[t]" type="number" inputmode="decimal" step="0.01" min="0.1" max="2" :class="champ" />
                </div>
              </div>
            </div>

            <!-- Repères de référence -->
            <div :class="carte">
              <h2 class="font-bold text-base">Repères de référence</h2>
              <div class="grid grid-cols-1 sm:grid-cols-[14rem_minmax(0,1fr)] gap-3">
                <div>
                  <label for="reperes-energie" :class="etiquette">Énergie de référence (kcal)</label>
                  <input id="reperes-energie" v-model.number="valeurs.energieReferenceKcal" type="number" inputmode="numeric" step="1" min="1000" max="4000" :class="champ" aria-describedby="aide-energie" />
                </div>
                <div class="min-w-0">
                  <label for="reperes-source-energie" :class="etiquette">Source</label>
                  <input id="reperes-source-energie" v-model="valeurs.sourceEnergie" type="text" maxlength="200" autocomplete="off" :class="champ" :aria-invalid="motInterdit(valeurs.sourceEnergie) ? 'true' : undefined" :aria-describedby="decrit('reperes-source-energie', valeurs.sourceEnergie)" />
                  <p v-if="messageMot(valeurs.sourceEnergie)" id="reperes-source-energie-mot" :class="erreurChamp">{{ messageMot(valeurs.sourceEnergie) }}</p>
                </div>
                <p id="aide-energie" class="sm:col-span-2 -mt-1 text-xs text-gris">Par équivalent adulte et par jour, de 1 000 à 4 000 kcal : sert aux « jours de repas ».</p>

                <div>
                  <label for="reperes-fruits" :class="etiquette">Fruits et légumes, au moins (g)</label>
                  <input id="reperes-fruits" v-model.number="valeurs.fruitsLegumesMinG" type="number" inputmode="numeric" step="1" min="1" max="2000" :class="champ" aria-describedby="aide-fruits" />
                </div>
                <div class="min-w-0">
                  <label for="reperes-source-fruits" :class="etiquette">Source</label>
                  <input id="reperes-source-fruits" v-model="valeurs.sourceFruitsLegumes" type="text" maxlength="200" autocomplete="off" placeholder="Ex. OMS, Alimentation saine, 2026" :class="champ" :aria-invalid="motInterdit(valeurs.sourceFruitsLegumes) ? 'true' : undefined" :aria-describedby="decrit('reperes-source-fruits', valeurs.sourceFruitsLegumes)" />
                  <p v-if="messageMot(valeurs.sourceFruitsLegumes)" id="reperes-source-fruits-mot" :class="erreurChamp">{{ messageMot(valeurs.sourceFruitsLegumes) }}</p>
                </div>
                <p id="aide-fruits" class="sm:col-span-2 -mt-1 text-xs text-gris">Par personne et par jour.</p>

                <div>
                  <label for="reperes-lipides" :class="etiquette">Lipides, au plus (% de l'énergie)</label>
                  <input id="reperes-lipides" v-model.number="valeurs.lipidesMaxPct" type="number" inputmode="decimal" step="0.1" min="1" max="100" :class="champ" />
                </div>
                <div class="min-w-0">
                  <label for="reperes-source-lipides" :class="etiquette">Source</label>
                  <input id="reperes-source-lipides" v-model="valeurs.sourceLipides" type="text" maxlength="200" autocomplete="off" :class="champ" :aria-invalid="motInterdit(valeurs.sourceLipides) ? 'true' : undefined" :aria-describedby="decrit('reperes-source-lipides', valeurs.sourceLipides)" />
                  <p v-if="messageMot(valeurs.sourceLipides)" id="reperes-source-lipides-mot" :class="erreurChamp">{{ messageMot(valeurs.sourceLipides) }}</p>
                </div>
              </div>
            </div>

            <!-- Règles -->
            <div :class="carte">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="font-bold text-base">Règles ({{ valeurs.regles.length }}/30)</h2>
                <button v-if="ecriture" type="button" :disabled="valeurs.regles.length >= 30" :class="[bouton, 'bg-creme text-foret hover:bg-creme2']" @click="ajouterRegle"><Plus class="w-4 h-4" aria-hidden="true" /> Ajouter une règle</button>
              </div>
              <p class="text-xs text-gris">Une règle affiche son texte quand le repère est « à compléter ». Dans le texte, {valeur} et {repere} sont remplacés par les chiffres du foyer, sans unité : écrivez par exemple « environ {valeur} g ».</p>
              <p v-if="!valeurs.regles.length" class="text-xs text-gris p-3 rounded-xl border border-dashed border-creme2 text-center">Aucune règle pour l'instant.</p>

              <article v-for="(r, i) in valeurs.regles" :key="r.id" class="rounded-xl border border-creme2 p-3 space-y-3" :aria-label="`Règle ${i + 1}`">
                <div class="flex items-center justify-between gap-2">
                  <p class="font-bold">Règle {{ i + 1 }}</p>
                  <button v-if="ecriture" type="button" :class="[bouton, 'px-3 text-gris hover:text-red-700']" :aria-label="`Supprimer la règle ${i + 1}`" @click="valeurs.regles.splice(i, 1)"><Trash2 class="w-4 h-4" aria-hidden="true" /></button>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div class="min-w-0">
                    <label :for="`regle-${r.id}-indicateur`" :class="etiquette">Indicateur</label>
                    <select :id="`regle-${r.id}-indicateur`" v-model="r.indicateur" :class="champ">
                      <option v-for="ind in INDICATEURS" :key="ind" :value="ind">{{ LIBELLES_INDICATEURS[ind] }}</option>
                    </select>
                  </div>
                  <div v-if="r.indicateur === 'familleAbsente'" class="min-w-0">
                    <label :for="`regle-${r.id}-famille`" :class="etiquette">Famille</label>
                    <select :id="`regle-${r.id}-famille`" v-model="r.famille" :class="champ">
                      <option :value="null">À choisir</option>
                      <option v-for="f in FAMILLES" :key="f.code" :value="f.code">{{ f.nom }}</option>
                    </select>
                  </div>
                  <div v-else class="min-w-0">
                    <label :for="`regle-${r.id}-seuil`" :class="etiquette">Seuil ({{ SEUILS[r.indicateur].unite }})</label>
                    <input :id="`regle-${r.id}-seuil`" v-model.number="r.seuil" type="number" inputmode="decimal" :step="SEUILS[r.indicateur].pas" :min="SEUILS[r.indicateur].min" :max="SEUILS[r.indicateur].max" :class="champ" />
                  </div>
                </div>
                <p class="text-xs text-gris">{{ aideRegle(r) }}</p>

                <div>
                  <label :for="`regle-${r.id}-texte`" :class="etiquette">Texte affiché</label>
                  <textarea :id="`regle-${r.id}-texte`" v-model="r.texte" rows="3" maxlength="400" :class="[champ, 'resize-y']" placeholder="Ex. Vos livraisons contiennent peu de légumes : environ {valeur} g par personne et par jour." :aria-invalid="motInterdit(r.texte) ? 'true' : undefined" :aria-describedby="decrit(`regle-${r.id}-texte`, r.texte, `regle-${r.id}-compte`)"></textarea>
                  <p :id="`regle-${r.id}-compte`" class="mt-1 text-xs text-gris text-right">{{ r.texte.length }}/400</p>
                  <p v-if="messageMot(r.texte)" :id="`regle-${r.id}-texte-mot`" :class="erreurChamp">{{ messageMot(r.texte) }}</p>
                </div>
                <div v-if="r.texte.trim()" class="rounded-xl bg-creme p-3 text-xs">
                  <p class="font-bold text-gris">Aperçu, avec des chiffres d'exemple</p>
                  <p class="mt-1 text-noir leading-relaxed">{{ apercuTexteRegle(r.texte, exemplesRegle(r, valeurs)) }}</p>
                </div>

                <fieldset class="min-w-0">
                  <legend :class="etiquette">Suggestions Ahitché (familles des compléments à proposer, dans un cadre séparé)</legend>
                  <div class="mt-1 grid grid-cols-2 lg:grid-cols-3 gap-x-3">
                    <!-- « Sucre et miel » jamais suggéré (refusé aussi par le serveur) -->
                    <label v-for="f in FAMILLES.filter(f => f.code !== 'sucres')" :key="f.code" class="flex items-center gap-2 min-h-11 text-xs cursor-pointer">
                      <input v-model="r.famillesSuggerees" type="checkbox" :value="f.code" class="w-4 h-4 accent-foret shrink-0" /> {{ f.nom }}
                    </label>
                  </div>
                </fieldset>
              </article>
            </div>

            <!-- Objectifs du mois -->
            <div :class="carte">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="font-bold text-base">Objectifs du mois ({{ valeurs.objectifs.length }}/10)</h2>
                <button v-if="ecriture" type="button" :disabled="valeurs.objectifs.length >= 10" :class="[bouton, 'bg-creme text-foret hover:bg-creme2']" @click="ajouterObjectif"><Plus class="w-4 h-4" aria-hidden="true" /> Ajouter un objectif</button>
              </div>
              <p class="text-xs text-gris">Liste fermée parmi laquelle le client choisira un objectif (plus tard). Jamais d'objectif lié au poids ou à la santé.</p>
              <p v-if="!valeurs.objectifs.length" class="text-xs text-gris p-3 rounded-xl border border-dashed border-creme2 text-center">Aucun objectif pour l'instant.</p>
              <div v-for="(o, i) in valeurs.objectifs" :key="i">
                <div class="flex items-end gap-2">
                  <div class="flex-1 min-w-0">
                    <label :for="`objectif-${i}`" class="sr-only">Objectif {{ i + 1 }}</label>
                    <input :id="`objectif-${i}`" v-model="valeurs.objectifs[i]" type="text" maxlength="120" autocomplete="off" placeholder="Ex. Ajouter des légumes à 3 repas par semaine" :class="champ" :aria-invalid="motInterdit(o) ? 'true' : undefined" :aria-describedby="decrit(`objectif-${i}`, o)" />
                  </div>
                  <button v-if="ecriture" type="button" :class="[bouton, 'px-3 text-gris hover:text-red-700']" :aria-label="`Supprimer l'objectif ${i + 1}`" @click="valeurs.objectifs.splice(i, 1)"><Trash2 class="w-4 h-4" aria-hidden="true" /></button>
                </div>
                <p v-if="messageMot(o)" :id="`objectif-${i}-mot`" :class="erreurChamp">{{ messageMot(o) }}</p>
              </div>
            </div>
          </fieldset>
        </form>

        <!-- Publication et versions -->
        <aside class="bg-white rounded-2xl p-4 space-y-4 lg:sticky lg:top-4 min-w-0" aria-labelledby="titre-publication">
          <div class="space-y-1">
            <h2 id="titre-publication" class="font-bold text-base">Publication</h2>
            <p class="text-xs text-gris">{{ data?.publieLe ? `Publié le ${dateHeure(data.publieLe)}${data.publiePar ? ` par ${data.publiePar}` : ''}.` : 'Jamais publié.' }}</p>
            <p class="text-xs" :class="modifie ? 'text-noir font-semibold' : 'text-gris'">
              {{ modifie ? 'Changements non enregistrés.' : aPublier ? 'Le brouillon enregistré n’est pas encore publié.' : 'Le brouillon enregistré est identique à la version publiée.' }}
            </p>
          </div>
          <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
          <div v-if="ecriture" class="flex flex-col gap-2">
            <button type="submit" form="formulaire-reperes" :disabled="envoi !== '' || !modifie" :class="[bouton, 'bg-foret text-white hover:bg-savane']">
              <Save class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'enregistrer' ? 'Enregistrement…' : 'Enregistrer le brouillon' }}
            </button>
            <button v-if="estAdmin" type="button" :disabled="envoi !== '' || modifie || !aPublier" :class="[bouton, 'border border-foret text-foret hover:bg-foret/5']" @click="publier">
              <Send class="w-4 h-4" aria-hidden="true" /> {{ envoi === 'publier' ? 'Publication…' : 'Publier' }}
            </button>
            <p v-else class="text-xs text-gris">L'administrateur publie la version enregistrée.</p>
          </div>

          <!-- Ouverture aux clients : l'admin décide ; la nutritionniste voit l'état -->
          <section class="space-y-2 pt-4 border-t border-creme2" aria-labelledby="titre-ouverture">
            <h3 id="titre-ouverture" class="font-bold">Ouverture aux clients</h3>
            <p class="flex items-center gap-2 text-xs">
              <span :class="['px-2 py-0.5 rounded-full text-[11px] font-bold', ouvert ? 'bg-foret/10 text-foret' : 'bg-creme2 text-gris']">{{ ouvert ? 'Ouverte' : 'Fermée' }}</span>
              <span class="text-gris">{{ ouvert ? 'Les clients peuvent activer l’analyse de leurs livraisons.' : 'Aucun client ne peut activer l’analyse.' }}</span>
            </p>
            <template v-if="estAdmin">
              <button
                type="button" :disabled="envoi !== '' || (!ouvert && !data?.publie)" aria-describedby="aide-ouverture"
                :class="[bouton, 'w-full', ouvert ? 'border border-creme2 text-noir hover:bg-creme' : 'bg-foret text-white hover:bg-savane']"
                @click="changerOuverture"
              >
                {{ envoi === 'ouverture' ? 'Enregistrement…' : ouvert ? 'Fermer aux clients' : 'Ouvrir aux clients' }}
              </button>
              <p id="aide-ouverture" class="text-xs text-gris">
                {{ !ouvert && !data?.publie ? 'Publiez d’abord les repères.' : 'Les clients activent eux-mêmes l’analyse, avec leur accord ; personne n’est activé d’office.' }}
              </p>
            </template>
            <p v-else class="text-xs text-gris">L'administrateur ouvre ou ferme l'analyse aux clients.</p>
          </section>

          <section class="space-y-2" aria-labelledby="titre-versions">
            <h3 id="titre-versions" class="font-bold">Versions publiées</h3>
            <p v-if="!data?.versions.length" class="text-xs text-gris">Aucune publication pour l'instant.</p>
            <ul v-else class="divide-y divide-creme2 text-xs">
              <li v-for="(v, i) in data.versions" :key="v.id" class="py-2 flex flex-wrap items-center gap-x-2">
                <span>{{ dateHeure(v.date) }}</span>
                <span class="text-gris">par {{ v.auteur || 'un administrateur' }}</span>
                <span v-if="i === 0" class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-foret/10 text-foret">En cours</span>
              </li>
            </ul>
          </section>
        </aside>
      </section>

      <!-- ============ SIMULATION ============ -->
      <section v-show="onglet === 'simulation'" id="panneau-simulation" role="tabpanel" aria-labelledby="onglet-simulation">
        <SimulationReperes :publie-existe="!!data?.publie" :brouillon-modifie="modifie" />
      </section>
    </template>
  </div>
</template>
