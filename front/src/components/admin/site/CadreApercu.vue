<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Monitor, Smartphone } from 'lucide-vue-next'
import type { TailleApercu } from './champsSite'

// Cadre de l'aperçu de l'écran « Site public » (lot 4) : une iframe où l'aperçu de la partie ouverte est rendu
// (Teleport, ApercuDansCadre), pour que les tailles d'écran des blocs du site (sm:, md:…) suivent la largeur du cadre
// et non celle de l'admin. Téléphone : 375 px. Ordinateur : la page à 1280 px, réduite à la largeur disponible.
// Les styles de la page sont copiés dans l'iframe, puis suivis (feuilles chargées à la demande).
defineProps<{ titre: string }>()
const taille = defineModel<TailleApercu>('taille', { required: true })
const emit = defineEmits<{ pret: [corps: HTMLElement | null] }>()

const LARGEUR_ORDINATEUR = 1280
const DOCUMENT = '<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body></body></html>'
const iframe = ref<HTMLIFrameElement | null>(null)
const zone = ref<HTMLElement | null>(null)
const hauteur = ref(0) // Hauteur du contenu de l'iframe, à sa largeur
const largeurZone = ref(0)
const echelle = computed(() => (taille.value === 'ordinateur' && largeurZone.value ? Math.min(1, largeurZone.value / LARGEUR_ORDINATEUR) : 1))
const hauteurAffichee = computed(() => Math.max(hauteur.value, 120))

const empreinte = (e: Element) => (e.tagName === 'LINK' ? (e as HTMLLinkElement).href : (e.textContent ?? ''))
function copierStyles(doc: Document) {
  const sources = [...document.querySelectorAll('head style, head link[rel="stylesheet"]')]
  const voulues = new Set(sources.map(empreinte))
  for (const e of Array.from(doc.head.children)) if (e.tagName !== 'META' && !voulues.has(empreinte(e))) e.remove() // Copie : la liste vivante raccourcit
  const presentes = new Set([...doc.head.children].map(empreinte))
  for (const s of sources) if (!presentes.has(empreinte(s))) doc.head.append(s.cloneNode(true))
}
// Liens de l'aperçu : seuls ceux qui ouvrent un nouvel onglet (WhatsApp, réseaux) partent ; un lien interne
// chargerait le site dans le cadre ou ferait quitter l'écran de l'admin
const bloquerLiens = (e: Event) => {
  const lien = (e.target as Element | null)?.closest?.('a')
  if (lien && lien.target !== '_blank') e.preventDefault()
}

let styles: MutationObserver | null = null
let contenu: ResizeObserver | null = null
let largeur: ResizeObserver | null = null
function preparer() {
  const doc = iframe.value?.contentDocument
  const fenetre = iframe.value?.contentWindow as (Window & typeof globalThis) | null | undefined
  if (!doc?.body || !fenetre || styles) return
  copierStyles(doc)
  styles = new MutationObserver(() => copierStyles(doc))
  styles.observe(document.head, { childList: true, subtree: true, characterData: true })
  doc.addEventListener('click', bloquerLiens, true)
  // Fichier lâché sur l'aperçu : le cadre ne l'ouvre pas à la place du site
  doc.addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none' })
  doc.addEventListener('drop', (e) => e.preventDefault())
  if ('ResizeObserver' in fenetre) {
    // Cadre masqué (vue « Modifier » sur téléphone) : hauteur 0 ignorée, la dernière est gardée
    contenu = new fenetre.ResizeObserver(() => { const h = Math.ceil(doc.body.getBoundingClientRect().height); if (h > 0) hauteur.value = h })
    contenu.observe(doc.body)
  }
  emit('pret', doc.body)
}
onMounted(() => {
  if (!zone.value || !('ResizeObserver' in window)) return
  largeur = new ResizeObserver(([e]) => { if (e && e.contentRect.width > 0) largeurZone.value = e.contentRect.width })
  largeur.observe(zone.value)
})
onBeforeUnmount(() => {
  styles?.disconnect()
  contenu?.disconnect()
  largeur?.disconnect()
  emit('pret', null)
})

const TAILLES = [
  { cle: 'telephone', libelle: 'Téléphone', icone: Smartphone },
  { cle: 'ordinateur', libelle: 'Ordinateur', icone: Monitor },
] as const
</script>

<template>
  <div :class="['min-w-0 space-y-2', taille === 'telephone' ? 'xl:sticky xl:top-4 xl:w-[379px]' : '']">
    <div class="flex flex-wrap items-center gap-2">
      <p class="mr-auto text-xs font-bold text-foret uppercase tracking-wider">Aperçu</p>
      <div class="hidden xl:flex gap-1 p-1 rounded-xl bg-white border border-creme2" role="group" aria-label="Largeur de l'aperçu">
        <button
          v-for="t in TAILLES" :key="t.cle" type="button" :aria-pressed="taille === t.cle"
          :class="['cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-3 rounded-lg text-sm font-bold focus-visible:outline-2 focus-visible:outline-foret', taille === t.cle ? 'bg-foret text-white' : 'text-foret hover:bg-creme']"
          @click="taille = t.cle"
        >
          <component :is="t.icone" class="w-4 h-4" aria-hidden="true" /> {{ t.libelle }}
        </button>
      </div>
    </div>
    <!-- Téléphone, sur ordinateur : le cadre reste à l'écran et défile seul ; 11rem = marge du haut, choix de la largeur
         et barre de publication (84 px à 1280), qui ne le recouvre donc pas -->
    <div
      ref="zone"
      tabindex="0"
      role="region"
      :aria-label="`${titre}, ${taille === 'telephone' ? 'sur téléphone' : 'sur ordinateur'}`"
      :class="[
        'rounded-2xl border-2 border-creme2 bg-creme overflow-hidden focus-visible:outline-2 focus-visible:outline-foret',
        taille === 'telephone' ? 'mx-auto max-w-[379px] xl:max-h-[calc(100vh-11rem)] xl:overflow-y-auto' : 'relative',
      ]"
      :style="taille === 'ordinateur' ? { height: `${Math.ceil(hauteurAffichee * echelle)}px` } : undefined"
    >
      <iframe
        ref="iframe"
        :title="titre"
        :srcdoc="DOCUMENT"
        :class="['block border-0', taille === 'telephone' ? 'w-full' : 'absolute top-0 left-0 origin-top-left']"
        :style="taille === 'telephone'
          ? { height: `${hauteurAffichee}px` }
          : { width: `${LARGEUR_ORDINATEUR}px`, height: `${hauteurAffichee}px`, transform: `scale(${echelle})` }"
        @load="preparer"
      ></iframe>
    </div>
  </div>
</template>
