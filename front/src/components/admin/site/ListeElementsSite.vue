<script setup lang="ts" generic="T extends { id: string }">
import { nextTick, ref, watch } from 'vue'
import Swal from 'sweetalert2'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { motion } from 'motion-v'
import { ArrowDown, ArrowUp, ChevronDown, Ellipsis, GripVertical, Plus, Trash2 } from 'lucide-vue-next'
import { STYLE_SWAL, TRANSITION_DOUCE, apparition, deplacerElement } from './champsSite'
import { useGlisser } from './glisser'

// Liste des onglets « Questions fréquentes », « Actualités » et « Témoignages » : une ligne compacte par élément
// (poignée pour glisser, titre qui ouvre ses champs, menu « … » : Monter, Descendre, Supprimer confirmé), puis
// « Ajouter ». Le menu ne propose que les actions utiles ; une liste d'un seul élément n'a pas de poignée. Chaque
// déplacement est annoncé aux lecteurs d'écran. Lecture seule : ni poignée, ni menu, ni ajout. Les champs d'un élément
// sont fournis par l'onglet (emplacement « panneau »). Publication : SitePublic.vue.
const liste = defineModel<T[]>('liste', { required: true })
const props = defineProps<{
  prefixe: 'faq' | 'actualites' | 'temoignages'
  nom: string // « question », « carte » (féminin), « témoignage » (avec masculin)
  masculin?: boolean
  max: number
  lectureSeule: boolean
  champErreur: string // Champ en erreur (« faq.<id>.reponse ») : sa ligne s'ouvre
  titre: (e: T) => string
  creer: (ids: string[]) => T
}>()

const ouverts = ref<Record<string, boolean>>({})
const ajoute = ref('') // Élément tout juste ajouté : il apparaît en douceur
const annonce = ref('')
const idBouton = (action: string, id: string) => `site-${props.prefixe}-${action}-${id}`
const idPanneau = (id: string) => `site-${props.prefixe}-panneau-${id}`
const idLigne = (id: string) => `site-${props.prefixe}-ligne-${id}`
const idAjout = `site-${props.prefixe}-ajouter`
const nomMajuscule = props.nom.charAt(0).toUpperCase() + props.nom.slice(1)
const titreDe = (e: T) => props.titre(e).trim() || `${nomMajuscule} sans titre`
// Accords : « la question », « une carte », « déplacée » ; « le témoignage », « un témoignage », « déplacé »
const le = props.masculin ? 'le' : 'la'
const un = props.masculin ? 'un' : 'une'
const accord = props.masculin ? '' : 'e'

watch(() => props.champErreur, champ => {
  const id = champ.split('.')[1]
  if (id) ouverts.value[id] = true
})

// La liste du modèle ne suit qu'après le rendu du parent : l'annonce lit la liste qu'on vient de lui donner
const annoncerPlace = (id: string, elements: readonly T[] = liste.value) => {
  const i = elements.findIndex(e => e.id === id)
  if (i >= 0) annonce.value = `${nomMajuscule} « ${titreDe(elements[i]!)} » déplacé${accord} en position ${i + 1} sur ${elements.length}.`
}
function deplacer(de: number, vers: number): boolean {
  const copie = deplacerElement(liste.value, de, vers)
  if (!copie) return false
  liste.value = copie
  return true
}
// Menu « … » : le focus revient ensuite sur son bouton, qui suit l'élément
function monterDescendre(i: number, sens: -1 | 1) {
  const copie = deplacerElement(liste.value, i, i + sens)
  if (!copie) return
  liste.value = copie
  annoncerPlace(copie[i + sens]!.id, copie)
}

// Glisser par la poignée (souris ou doigt) : glisser.ts
const lignes = ref<HTMLOListElement | null>(null)
const { glisse, saisir } = useGlisser({
  liste: lignes,
  ordre: () => liste.value.map(e => e.id),
  deplacer,
  idLigne,
  lache: annoncerPlace,
})

// « Supprimer » : la confirmation s'ouvre une fois le menu fermé, sans que le menu lui reprenne le focus
let aSupprimer = ''
function fermetureMenu(e: Event) {
  if (!aSupprimer) return
  e.preventDefault()
  const id = aSupprimer
  aSupprimer = ''
  void supprimer(id)
}
async function supprimer(id: string) {
  const i = liste.value.findIndex(e => e.id === id)
  const element = liste.value[i]
  if (!element) return
  const choix = await Swal.fire({
    ...STYLE_SWAL,
    title: `Supprimer ${le} ${props.nom} ${i + 1} ?`,
    text: `« ${titreDe(element)} » disparaîtra du site à la prochaine publication.`,
    showCancelButton: true, confirmButtonText: 'Supprimer', cancelButtonText: 'Annuler', focusCancel: true, returnFocus: false,
  })
  if (!choix.isConfirmed) {
    document.querySelector<HTMLElement>(`#${idLigne(id)} [data-menu]`)?.focus()
    return
  }
  const reste = liste.value.filter(e => e.id !== id)
  liste.value = reste
  annonce.value = `${nomMajuscule} supprimé${accord}. ${reste.length} restant${accord}${reste.length > 1 ? 's' : ''}.`
  await nextTick()
  document.getElementById(idAjout)?.focus()
}

async function ajouter() {
  if (liste.value.length >= props.max) return
  const element = props.creer(liste.value.map(e => e.id))
  const nouvelle = [...liste.value, element]
  liste.value = nouvelle
  ouverts.value[element.id] = true
  ajoute.value = element.id
  annonce.value = `${nomMajuscule} ajouté${accord} en position ${nouvelle.length}.`
  await nextTick()
  const panneau = document.getElementById(idPanneau(element.id))
  panneau?.querySelector<HTMLElement>('input[type="text"], textarea')?.focus()
}

const actionMenu = 'flex items-center gap-2 min-h-11 px-3 rounded-lg font-semibold text-noir cursor-pointer outline-none select-none data-highlighted:bg-creme'
</script>

<template>
  <div class="space-y-3">
    <p class="sr-only" role="status">{{ annonce }}</p>
    <slot v-if="!liste.length" name="vide" />
    <ol ref="lignes" class="space-y-2">
      <li
        v-for="(e, i) in liste"
        :id="idLigne(e.id)"
        :key="e.id"
        :class="[
          'relative rounded-xl border bg-white min-w-0',
          glisse?.id === e.id ? 'z-20 border-creme2 shadow-lg ring-2 ring-foret/40' : 'border-creme2',
        ]"
        :style="glisse?.id === e.id ? { transform: `translateY(${glisse.dy}px)` } : undefined"
      >
        <!-- Ligne tout juste ajoutée : apparition en fondu (le glisser, lui, déplace la ligne entière) -->
        <motion.div :initial="e.id === ajoute ? apparition({ opacity: 0 }) : false" :animate="{ opacity: 1 }" :transition="TRANSITION_DOUCE">
          <div class="flex items-center gap-1 p-1">
            <span
              v-if="!lectureSeule && liste.length > 1"
              :data-poignee="e.id"
              class="shrink-0 self-stretch w-11 flex items-center justify-center rounded-lg text-gris cursor-grab active:cursor-grabbing touch-none select-none hover:bg-creme2"
              title="Glisser pour changer la place"
              aria-hidden="true"
              @pointerdown="saisir($event, e.id)"
            >
              <GripVertical class="w-5 h-5" />
            </span>
            <h3 class="flex-1 min-w-0">
              <button
                :id="idBouton('titre', e.id)"
                type="button"
                class="cursor-pointer w-full flex items-center gap-2 min-h-11 px-2 rounded-lg text-left text-sm font-bold text-noir hover:text-foret focus-visible:outline-2 focus-visible:outline-foret"
                :aria-expanded="!!ouverts[e.id]"
                :aria-controls="idPanneau(e.id)"
                @click="ouverts[e.id] = !ouverts[e.id]"
              >
                <ChevronDown class="w-4 h-4 shrink-0 text-foret transition-transform motion-reduce:transition-none" :class="ouverts[e.id] ? 'rotate-180' : ''" aria-hidden="true" />
                <span class="shrink-0 tabular-nums text-gris">{{ i + 1 }}.</span>
                <span class="min-w-0 break-words">{{ titreDe(e) }}</span>
              </button>
            </h3>
            <slot name="badge" :element="e" />
            <DropdownMenuRoot v-if="!lectureSeule">
              <DropdownMenuTrigger
                :data-menu="e.id"
                class="cursor-pointer shrink-0 w-11 h-11 inline-flex items-center justify-center rounded-lg text-foret hover:bg-creme2 focus-visible:outline-2 focus-visible:outline-foret data-[state=open]:bg-creme2"
                :aria-label="`Actions : ${le} ${nom} ${i + 1}, ${titreDe(e)}`"
              >
                <Ellipsis class="w-5 h-5" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent
                  align="end" :side-offset="4" :collision-padding="12"
                  class="z-50 min-w-44 rounded-xl border border-creme2 bg-white p-1 shadow-lg font-body text-sm"
                  @close-auto-focus="fermetureMenu"
                >
                  <DropdownMenuItem v-if="i > 0" :class="actionMenu" @select="monterDescendre(i, -1)">
                    <ArrowUp class="w-4 h-4 text-foret" aria-hidden="true" /> Monter
                  </DropdownMenuItem>
                  <DropdownMenuItem v-if="i < liste.length - 1" :class="actionMenu" @select="monterDescendre(i, 1)">
                    <ArrowDown class="w-4 h-4 text-foret" aria-hidden="true" /> Descendre
                  </DropdownMenuItem>
                  <DropdownMenuItem :class="actionMenu" @select="aSupprimer = e.id">
                    <Trash2 class="w-4 h-4 text-foret" aria-hidden="true" /> Supprimer
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenuRoot>
          </div>
          <div v-show="ouverts[e.id]" :id="idPanneau(e.id)" class="px-3 pb-3 sm:px-4 sm:pb-4 pt-3 border-t border-creme2">
            <fieldset :disabled="lectureSeule" class="min-w-0">
              <legend class="sr-only">{{ nomMajuscule }} {{ i + 1 }}</legend>
              <slot name="panneau" :element="e" :index="i" />
            </fieldset>
          </div>
        </motion.div>
      </li>
    </ol>
    <div v-if="!lectureSeule">
      <button :id="idAjout" type="button" :disabled="liste.length >= max" class="cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-4 w-full sm:w-auto rounded-xl border border-foret text-foret text-sm font-bold hover:bg-foret/5 disabled:opacity-50 disabled:cursor-not-allowed" @click="ajouter">
        <Plus class="w-4 h-4" aria-hidden="true" /> Ajouter {{ un }} {{ nom }}
      </button>
      <p class="mt-1 text-sm">{{ liste.length }} sur {{ max }} au plus.<template v-if="liste.length > 1"> Pour changer l'ordre, glissez la poignée ou utilisez le menu « … ».</template></p>
    </div>
  </div>
</template>
