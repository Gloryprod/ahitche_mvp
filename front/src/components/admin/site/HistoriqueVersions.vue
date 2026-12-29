<script setup lang="ts">
import { computed, reactive } from 'vue'
import { ChevronDown, Eye, History, RotateCcw } from 'lucide-vue-next'
import { messageErreur } from '@/services/erreurs'
import { dateHeure, type EcartsVersion, type Version } from './champsSite'
import EtatVide from './EtatVide.vue'
import SqueletteSite from './SqueletteSite.vue'

// Historique d'un contenu de l'écran « Site public » : les 10 dernières publications. Une version ouverte montre ce
// qu'elle a changé par rapport à la précédente (contenus chargés à l'ouverture seulement, par `ecarts`), et se voit
// en entier ou se republie.
const props = defineProps<{
  cle: string
  versions: Version[]
  ecriture: boolean
  occupe: boolean
  ecarts: (version: Version) => Promise<EcartsVersion>
}>()
defineEmits<{ voir: [version: Version]; revenir: [version: Version] }>()

const idTitre = computed(() => `titre-historique-${props.cle}`)
const enLigne = (v: Version) => props.versions[0]?._id === v._id
const auteur = (v: Version) => v.publiePar.nom || 'un administrateur'

interface Detail { ouvert: boolean; chargement: boolean; erreur: string; resultat: EcartsVersion | null }
const details = reactive<Record<string, Detail>>({})

async function basculer(v: Version) {
  details[v._id] ??= { ouvert: false, chargement: false, erreur: '', resultat: null }
  const d = details[v._id]!
  d.ouvert = !d.ouvert
  if (!d.ouvert || d.resultat || d.chargement) return
  d.chargement = true
  d.erreur = ''
  try {
    d.resultat = await props.ecarts(v)
  } catch (err) {
    d.erreur = messageErreur(err, 'Les changements de cette version n\'ont pas pu être chargés. Refermez et rouvrez pour réessayer.')
  } finally {
    d.chargement = false
  }
}

const INTRO: Record<EcartsVersion['reference'], string> = {
  precedente: 'Ce qui a changé par rapport à la version précédente :',
  defaut: 'Première publication : ce qui a changé par rapport au contenu par défaut :',
  inconnue: 'La version précédente n\'est plus gardée : ses changements ne peuvent pas être affichés.',
}
const bouton = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl text-sm font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed bg-creme text-foret hover:bg-creme2'
</script>

<template>
  <section class="bg-white rounded-2xl p-4 space-y-3" :aria-labelledby="idTitre">
    <h3 :id="idTitre" class="font-bold text-noir text-base">Historique (10 dernières publications)</h3>
    <EtatVide v-if="!versions.length" :icone="History" titre="Aucune publication pour l'instant">Le site affiche le contenu par défaut. Chaque publication s'ajoutera ici.</EtatVide>
    <ul v-else class="divide-y divide-creme2">
      <li v-for="v in versions" :key="v._id" class="py-1">
        <button
          type="button"
          class="cursor-pointer w-full flex items-center gap-2 min-h-11 px-1 rounded-lg text-left hover:text-foret focus-visible:outline-2 focus-visible:outline-foret"
          :aria-expanded="!!details[v._id]?.ouvert"
          :aria-controls="`version-${cle}-${v._id}`"
          @click="basculer(v)"
        >
          <ChevronDown :class="['w-4 h-4 shrink-0 text-foret transition-transform motion-reduce:transition-none', details[v._id]?.ouvert ? 'rotate-180' : '']" aria-hidden="true" />
          <span class="flex-1 min-w-0 text-noir">{{ dateHeure(v.publieLe) }} <span class="text-gris">par {{ auteur(v) }}</span></span>
          <span v-if="enLigne(v)" class="shrink-0 px-2 py-0.5 rounded-full text-xs font-bold bg-foret/10 text-foret">En ligne</span>
        </button>

        <div v-if="details[v._id]?.ouvert" :id="`version-${cle}-${v._id}`" class="pl-1 sm:pl-7 pb-3 pt-1 space-y-3 text-sm">
          <SqueletteSite v-if="details[v._id]!.chargement" libelle="Chargement des changements…" :nombre="2" />
          <p v-else-if="details[v._id]!.erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 font-semibold">{{ details[v._id]!.erreur }}</p>
          <template v-else-if="details[v._id]!.resultat">
            <p>{{ INTRO[details[v._id]!.resultat!.reference] }}</p>
            <template v-if="details[v._id]!.resultat!.reference !== 'inconnue'">
              <ul v-if="details[v._id]!.resultat!.liste.length" class="space-y-2">
                <li v-for="(c, i) in details[v._id]!.resultat!.liste" :key="i" class="rounded-xl bg-creme p-3 space-y-0.5">
                  <p class="font-bold text-noir">{{ c.libelle }}</p>
                  <p class="break-words"><span class="font-semibold">Avant :</span> {{ c.avant }}</p>
                  <p class="break-words text-noir"><span class="font-semibold">Après :</span> {{ c.apres }}</p>
                </li>
              </ul>
              <p v-else class="text-noir">Aucune différence.</p>
            </template>
          </template>
          <div class="flex flex-wrap gap-2">
            <button type="button" :class="bouton" :aria-label="`Voir toute la version du ${dateHeure(v.publieLe)}`" @click="$emit('voir', v)">
              <Eye class="w-4 h-4" aria-hidden="true" /> Voir toute la version
            </button>
            <button v-if="ecriture && !enLigne(v)" type="button" :disabled="occupe" :class="bouton" :aria-label="`Revenir à la version du ${dateHeure(v.publieLe)}`" @click="$emit('revenir', v)">
              <RotateCcw class="w-4 h-4" aria-hidden="true" /> Revenir à cette version
            </button>
          </div>
        </div>
      </li>
    </ul>
  </section>
</template>
