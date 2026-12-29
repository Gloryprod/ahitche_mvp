<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  AlertCircle, ArrowLeft, ChevronDown, ChevronUp, Clock, Eye, EyeOff, GripVertical, Sparkles, Star, Tags,
} from 'lucide-vue-next'
import FormuleCard from '@/components/ui/FormuleCard.vue'
import ApercuDansCadre from './ApercuDansCadre.vue'
import { COULEURS_NIVEAU, FORMULES_DU_CODE, TAILLES_FOYER, formaterPrix, type FormuleVitrine } from '@/config/formules'
import {
  REGLES_EMOJI, REGLES_FORMULE, estTheme, trierParOrdre, type CouleurFormule, type PrixSite, type TextesFormules,
} from '@/services/valeursSite'
import { BLANC, contraste, contrasteTexte } from '@/services/couleurs'
import { textesManquants, type Pack } from '@/services/packs'
import {
  COULEUR_OR, LIBELLES_ETAT_CARTE, NOMS_THEMES, deplacerCarte, etatCarte, formulesAEnvoyer, nomCourt, nomSurLaCarte, placeVisee,
  type CartesAuto, type EtatCarte,
} from './champsSite'

// Partie « Formules » de l'écran « Site public » (plan v2, lot 3) : la liste des cartes, une ligne par pack (emoji, nom,
// prix, état, étoile de la recommandée), dans l'ordre de l'accueil, qui se change en glissant une ligne ou avec les
// flèches ; les packs « bientôt » à part, en bas. Toucher une ligne ouvre l'éditeur de cette carte seule, aperçu en
// haut, réglages en trois blocs (texte, apparence, mise en avant). Le prix se modifie dans « Formules et prix ».
// Une carte automatique laissée telle quelle n'est pas envoyée (formulesAEnvoyer). Publication : SitePublic.vue.
const textes = defineModel<TextesFormules>('textes', { required: true })
const carte = defineModel<string>('carte', { default: '' }) // Carte ouverte ('' : la liste) ; SitePublic la lit dans l'adresse
const props = defineProps<{
  packs: readonly Pack[] // Packs de la base, une carte chacun (clés de `textes`)
  prix: PrixSite // Prix de vente de la base par slug ; null ou absent : celui du code, sinon inconnu ici
  cartesAuto: CartesAuto // Packs ouverts à la commande sans carte publiée (GET /api/admin/site)
  site: TextesFormules // Cartes du site d'où part le formulaire (formulesPubliees) : une carte automatique non touchée
  erreur: { champ: string; message: string }
  lectureSeule?: boolean // Coordinateur, ou brouillon en attente : liste et éditeur visibles, rien ne se modifie
}>()

const idChamp = (id: string) => `champ-site-${id.replace(/\./g, '-')}`
const ordre = computed(() => trierParOrdre(textes.value))
const packDe = (slug: string): Pack => props.packs.find(p => p.slug === slug)
  ?? { type: '', slug, nom: slug, statut: 'actif', bientotDisponible: false, ordre: null }
const principales = computed(() => ordre.value.filter(s => !packDe(s).bientotDisponible))
const bientot = computed(() => ordre.value.filter(s => packDe(s).bientotDisponible))
const ouverte = computed(() => (carte.value && textes.value[carte.value] ? carte.value : ''))
const reglages = computed(() => (ouverte.value ? textes.value[ouverte.value] : undefined))

// Erreur de la dernière publication
const erreurDe = (champ: string) => (props.erreur.champ === champ ? props.erreur.message : '')
const attributsErreur = (champ: string, aide?: string) => {
  const erreur = erreurDe(champ) ? `${idChamp(champ)}-erreur` : ''
  const decrit = [aide, erreur].filter(Boolean).join(' ')
  return { ...(erreur ? { 'aria-invalid': 'true' as const } : {}), ...(decrit ? { 'aria-describedby': decrit } : {}) }
}

// --- État de chaque ligne ---
const envoiReel = computed(() => formulesAEnvoyer(textes.value, props.cartesAuto, props.site))
const etat = (slug: string): EtatCarte => etatCarte(packDe(slug), textes.value[slug]!, props.cartesAuto, envoiReel.value)
const STYLES_ETAT: Record<EtatCarte, { icone: typeof Eye; classe: string }> = {
  affichee: { icone: Eye, classe: 'bg-foret/10 text-foret' },
  masquee: { icone: EyeOff, classe: 'bg-creme2 text-noir' },
  automatique: { icone: Sparkles, classe: 'bg-or/25 text-noir' },
  bientot: { icone: Clock, classe: 'bg-creme2 text-noir' },
}
const recommandeeAffichee = (slug: string) => textes.value[slug]!.afficher && textes.value[slug]!.recommandee
// Pack ouvert à la commande dont la carte automatique attend un texte
const incomplete = (slug: string) => !!props.cartesAuto[slug] && !props.cartesAuto[slug]!.carte

// --- Prix : lecture seule, il vient de la base ---
const prixDuCode = (slug: string) => FORMULES_DU_CODE.find(f => f.slug === slug)?.prix ?? null
const prixAffiche = (slug: string) => props.prix[slug] ?? prixDuCode(slug)
const lignePrix = (slug: string) => (prixAffiche(slug) === null ? 'Sans prix de vente' : `${formaterPrix(prixAffiche(slug)!)} FCFA par mois`)

// --- Ordre : flèches (clavier, téléphone) et glisser ---
const annonceOrdre = ref('')
const rang = (n: number) => (n === 1 ? '1re' : `${n}e`)
const annoncer = (slug: string) => {
  annonceOrdre.value = `${packDe(slug).nom} : ${rang(principales.value.indexOf(slug) + 1)} sur ${principales.value.length}.`
}
// Le focus reste sur la flèche utilisée, ou passe sur l'autre en bout de liste
async function deplacer(slug: string, sens: -1 | 1) {
  const i = principales.value.indexOf(slug)
  if (!deplacerCarte(textes.value, principales.value, i, i + sens)) return
  annoncer(slug)
  await nextTick()
  const fleche = (cote: string) => document.getElementById(`${idChamp(`${slug}.ordre`)}-${cote}`) as HTMLButtonElement | null
  const memeFleche = fleche(sens < 0 ? 'monter' : 'descendre')
  ;(memeFleche && !memeFleche.disabled ? memeFleche : fleche(sens < 0 ? 'descendre' : 'monter'))?.focus()
}

// Glisser par la poignée (souris ou doigt) : la ligne suit le pointeur et prend sa nouvelle place dès qu'elle passe le
// milieu d'une voisine. Le pointeur est suivi sur la fenêtre : la ligne déplacée dans la page perd la capture du
// pointeur. shortcut: pas de défilement automatique en bord d'écran, à ajouter si la liste dépasse un écran.
const liste = ref<HTMLOListElement | null>(null)
const glisse = ref<{ slug: string; y0: number; dy: number; attente: boolean } | null>(null)
function saisir(e: PointerEvent, slug: string) {
  if (props.lectureSeule || e.button !== 0) return
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  glisse.value = { slug, y0: e.clientY, dy: 0, attente: false }
  window.addEventListener('pointermove', bouger)
  window.addEventListener('pointerup', lacher)
  window.addEventListener('pointercancel', lacher)
}
async function bouger(e: PointerEvent) {
  const g = glisse.value
  if (!g || !liste.value) return
  if (!e.buttons) return lacher() // Bouton relâché hors de la fenêtre
  g.dy = e.clientY - g.y0
  if (g.attente) return
  const lignes = [...liste.value.children] as HTMLElement[]
  const de = principales.value.indexOf(g.slug)
  const vers = placeVisee(lignes.map(l => { const r = l.getBoundingClientRect(); return r.top + r.height / 2 }), de, e.clientY)
  const avant = lignes[de]?.offsetTop ?? 0
  if (!deplacerCarte(textes.value, principales.value, de, vers)) return
  g.attente = true
  await nextTick()
  // La ligne a changé de place : le décalage repart de sa nouvelle position (offsetTop ignore le déplacement affiché)
  g.y0 += (document.getElementById(`ligne-${g.slug}`)?.offsetTop ?? avant) - avant
  g.dy = e.clientY - g.y0
  g.attente = false
}
function lacher() {
  window.removeEventListener('pointermove', bouger)
  window.removeEventListener('pointerup', lacher)
  window.removeEventListener('pointercancel', lacher)
  if (!glisse.value) return
  annoncer(glisse.value.slug)
  glisse.value = null
}
onBeforeUnmount(lacher)

// --- Éditeur d'une carte ---
const editeur = ref<HTMLElement | null>(null)
const titreEditeur = ref<HTMLElement | null>(null)
let champEnAttente = '' // Champ en erreur à atteindre dès que l'éditeur de sa carte est affiché
const ouvrir = (slug: string) => { carte.value = slug }
const fermer = () => { carte.value = '' }
// Ouverture : l'éditeur en haut de l'écran, focus sur son titre (ou sur le champ en erreur) ; retour : focus sur la ligne
watch(ouverte, async (slug, avant) => {
  await nextTick()
  if (slug) {
    const champ = champEnAttente ? document.getElementById(idChamp(champEnAttente)) : null
    champEnAttente = ''
    if (champ) {
      champ.focus()
      champ.scrollIntoView({ block: 'center' })
      return
    }
    editeur.value?.scrollIntoView({ block: 'start' })
    titreEditeur.value?.focus({ preventScroll: true })
  } else if (avant) {
    const ligne = document.getElementById(`ligne-formule-${avant}`)
    ligne?.focus({ preventScroll: true })
    ligne?.scrollIntoView({ block: 'center' })
  }
})
// Erreur d'un champ d'une carte : son éditeur s'ouvre (l'ordre, lui, se règle dans la liste)
watch(() => props.erreur.champ, champ => {
  const slug = champ.split('.')[0] ?? ''
  if (!textes.value[slug] || champ.endsWith('.ordre') || ouverte.value === slug) return
  champEnAttente = champ
  carte.value = slug
})

// Texte qui manque au pack et encore vide ici : signalé à côté du champ
const aCompleter = (slug: string, champ: 'cible' | 'accroche' | 'repas' | 'heures') =>
  incomplete(slug) && !!props.cartesAuto[slug]?.manquants.includes(champ) && !textes.value[slug]![champ].trim()
const longueur = (t: string) => Array.from(t.trim()).length
const TEXTES = [
  { champ: 'cible', libelle: 'Pour qui', exemple: '1 personne · par mois' },
  { champ: 'accroche', libelle: 'Accroche', exemple: 'Les bases de votre mois déjà organisées.' },
] as const
const CHIFFRES = [
  { champ: 'repas', libelle: 'Repas possibles', exemple: '20–30' },
  { champ: 'heures', libelle: 'Heures gagnées', exemple: '2–4h' },
] as const

// Couleur : trois thèmes réglés pour la lecture, l'or de la charte, ou une autre couleur (le titre suit le meilleur contraste)
const COULEURS: { valeur: CouleurFormule; nom: string; pastille: string }[] = [
  { valeur: 'savane', nom: NOMS_THEMES.savane, pastille: 'bg-savane/10 ring-1 ring-savane/40' },
  { valeur: 'foret', nom: NOMS_THEMES.foret, pastille: 'bg-foret' },
  { valeur: 'marine', nom: NOMS_THEMES.marine, pastille: 'bg-marine' },
  { valeur: COULEUR_OR, nom: 'Or', pastille: 'bg-or' },
]
const couleurChoisie = (c: CouleurFormule) => (estTheme(c) ? c : c.toUpperCase() === COULEUR_OR ? COULEUR_OR : 'autre')
const choisirCouleurLibre = (slug: string, e: Event) => {
  textes.value[slug]!.couleur = (e.target as HTMLInputElement).value.toUpperCase() as CouleurFormule
}
function alerteCouleur(c: CouleurFormule): string {
  if (estTheme(c)) return ''
  const rapport = contrasteTexte(c)
  if (rapport < 4.5) {
    return `Contraste faible (${rapport.toFixed(1).replace('.', ',')} : 1) : le texte de l'en-tête se lit mal. Choisissez une couleur plus claire ou plus foncée.`
  }
  return contraste(c, BLANC) < 4.5 ? 'Couleur claire : sur le blanc de la carte, les chiffres et le prix s\'affichent en noir.' : ''
}
const NIVEAUX = [1, 2, 3] as const

// Une seule recommandée parmi les cartes affichées : cocher celle-ci retire l'étoile des autres
const autreRecommandee = computed(() => ordre.value.find(s => s !== ouverte.value && recommandeeAffichee(s)) ?? '')
function recommander(slug: string, e: Event) {
  const oui = (e.target as HTMLInputElement).checked
  for (const s of ordre.value) textes.value[s]!.recommandee = oui ? s === slug : s !== slug && textes.value[s]!.recommandee
}

// Aperçu (cadre de l'écran) : la carte du site avec les valeurs nettoyées comme à l'envoi et le prix que le site
// affichera. Sans prix connu ici (pack créé : il vient de « Formules et prix »), l'en-tête seulement. Liste : les
// cartes que l'accueil montre, dans l'ordre (affichées ou automatiques, commandables, avec un prix)
const envoi = computed(() => formulesAEnvoyer(textes.value, props.cartesAuto))
const surLeSite = computed(() => principales.value.filter(s => ['affichee', 'automatique'].includes(etat(s)) && prixAffiche(s) !== null))
const apercu = (slug: string): FormuleVitrine => {
  const t = envoi.value[slug] ?? textes.value[slug]!
  return {
    slug, nom: nomSurLaCarte(packDe(slug)), emoji: t.emoji.trim() || '…', couleur: t.couleur, niveau: t.niveau, ordre: t.ordre,
    cible: t.cible || '…', accroche: t.accroche || '…', repas: t.repas || '…', heures: t.heures || '…',
    foyer: t.foyer, recommandee: t.recommandee && t.afficher, prix: prixAffiche(slug) ?? 0,
  }
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal disabled:opacity-80 aria-invalid:border-red-400'
const etiquette = 'block text-sm font-bold text-noir'
const erreurChamp = 'mt-1 text-sm font-semibold text-red-700'
const titreBloc = 'text-xs font-bold text-foret uppercase tracking-wider'
const fleche = 'cursor-pointer inline-flex items-center justify-center w-11 h-11 rounded-xl border border-creme2 bg-white text-foret hover:bg-creme2 disabled:opacity-40 disabled:cursor-not-allowed'
const puce = 'inline-flex items-center min-h-11 rounded-xl border-2 border-creme2 bg-white font-semibold text-noir peer-checked:border-foret peer-checked:bg-foret/5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-or'
const caseACocher = 'flex items-center gap-3 min-h-11 p-3 rounded-xl border cursor-pointer text-sm font-semibold text-noir'
</script>

<template>
  <div class="space-y-4">
    <p class="sr-only" aria-live="polite">{{ annonceOrdre }}</p>
    <p v-if="erreurDe('recommandee')" :id="idChamp('recommandee')" tabindex="-1" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurDe('recommandee') }}</p>

    <!-- ============ LISTE DES CARTES ============ -->
    <template v-if="!reglages">
      <p>
        Une ligne par pack, dans l'ordre de l'accueil. Touchez une carte pour la {{ lectureSeule ? 'voir' : 'modifier' }}.<template v-if="!lectureSeule"> Pour changer l'ordre, glissez la poignée ou utilisez les flèches.</template>
        Le nom et le prix viennent de « Formules et prix ».
      </p>

      <!-- Une ligne par carte : toute la ligne ouvre l'éditeur (bouton étendu à la ligne) -->
      <ol ref="liste" class="space-y-2" aria-label="Cartes de l'accueil, dans l'ordre">
        <li
          v-for="(slug, i) in principales"
          :id="`ligne-${slug}`"
          :key="slug"
          :class="[
            'relative grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-1 rounded-xl border p-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foret',
            etat(slug) === 'affichee' || etat(slug) === 'automatique' ? 'border-creme2 bg-white' : 'border-dashed border-gris-lt bg-creme/50',
            glisse?.slug === slug ? 'z-20 shadow-lg ring-2 ring-foret/40' : 'hover:bg-creme/60',
          ]"
          :style="glisse?.slug === slug ? { transform: `translateY(${glisse.dy}px)` } : undefined"
        >
          <span
            v-if="!lectureSeule"
            class="relative z-10 row-span-2 self-stretch flex items-center justify-center rounded-lg text-gris cursor-grab active:cursor-grabbing touch-none select-none hover:bg-creme2"
            title="Glisser pour changer la place"
            aria-hidden="true"
            @pointerdown="saisir($event, slug)"
          >
            <GripVertical class="w-5 h-5" />
          </span>
          <span v-else class="row-span-2 self-stretch flex items-center justify-center text-xl" aria-hidden="true">{{ textes[slug]!.emoji }}</span>

          <p class="min-w-0 flex items-center gap-2 pt-1.5">
            <span v-if="!lectureSeule" class="text-xl shrink-0" aria-hidden="true">{{ textes[slug]!.emoji }}</span>
            <button
              :id="`ligne-formule-${slug}`"
              type="button"
              class="cursor-pointer min-w-0 truncate text-left font-bold text-noir text-base focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl after:content-['']"
              :aria-label="`${lectureSeule ? 'Voir' : 'Modifier'} la carte ${packDe(slug).nom}`"
              :aria-describedby="`resume-${slug}`"
              @click="ouvrir(slug)"
            >
              {{ packDe(slug).nom }}
            </button>
          </p>

          <div v-if="!lectureSeule" :id="idChamp(`${slug}.ordre`)" tabindex="-1" role="group" :aria-label="`Place de ${packDe(slug).nom} sur l'accueil`" class="relative z-10 flex gap-1">
            <button :id="`${idChamp(`${slug}.ordre`)}-monter`" type="button" :class="fleche" :disabled="i === 0" :aria-label="`Monter ${packDe(slug).nom} d'une place`" @click="deplacer(slug, -1)">
              <ChevronUp class="w-5 h-5" aria-hidden="true" />
            </button>
            <button :id="`${idChamp(`${slug}.ordre`)}-descendre`" type="button" :class="fleche" :disabled="i === principales.length - 1" :aria-label="`Descendre ${packDe(slug).nom} d'une place`" @click="deplacer(slug, 1)">
              <ChevronDown class="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <!-- Sous le nom et les flèches : prix, état, étoile de la recommandée -->
          <p :id="`resume-${slug}`" class="col-start-2 col-span-2 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 pb-1.5 text-sm">
            <span class="tabular-nums">{{ lignePrix(slug) }}</span>
            <span :class="['inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold', STYLES_ETAT[etat(slug)].classe]">
              <component :is="STYLES_ETAT[etat(slug)].icone" class="w-3.5 h-3.5" aria-hidden="true" />{{ LIBELLES_ETAT_CARTE[etat(slug)] }}
            </span>
            <span v-if="recommandeeAffichee(slug)" class="inline-flex items-center gap-1 font-semibold text-noir">
              <Star class="w-4 h-4 shrink-0 fill-or text-noir" :stroke-width="1.5" aria-hidden="true" />Recommandée
            </span>
            <span v-if="packDe(slug).statut === 'inactif'" class="font-semibold text-noir">Pack inactif</span>
            <span v-if="incomplete(slug)" class="inline-flex items-center gap-1 font-semibold text-red-700"><AlertCircle class="w-3.5 h-3.5" aria-hidden="true" />Textes à compléter</span>
          </p>
          <p v-if="erreurDe(`${slug}.ordre`)" :id="`${idChamp(`${slug}.ordre`)}-erreur`" :class="[erreurChamp, 'col-span-3 px-2']">{{ erreurDe(`${slug}.ordre`) }}</p>
        </li>
      </ol>

      <!-- Packs pas encore commandables : à part, sans place à régler -->
      <section v-if="bientot.length" aria-labelledby="titre-bientot" class="space-y-2 pt-2">
        <h3 id="titre-bientot" :class="titreBloc">Bientôt disponibles</h3>
        <p>Ces packs ne se commandent pas encore : leur carte se prépare ici.</p>
        <ul class="space-y-2">
          <li
            v-for="slug in bientot"
            :key="slug"
            class="relative flex items-center gap-3 min-h-14 rounded-xl border border-dashed border-gris-lt bg-creme/50 px-3 py-1.5 hover:bg-creme has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foret"
          >
            <span class="text-xl shrink-0" aria-hidden="true">{{ textes[slug]!.emoji }}</span>
            <span class="min-w-0 flex-1">
              <button
                :id="`ligne-formule-${slug}`"
                type="button"
                class="cursor-pointer block max-w-full truncate text-left font-bold text-noir text-base focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl after:content-['']"
                :aria-label="`${lectureSeule ? 'Voir' : 'Modifier'} la carte ${packDe(slug).nom}`"
                :aria-describedby="`resume-${slug}`"
                @click="ouvrir(slug)"
              >
                {{ packDe(slug).nom }}
              </button>
              <span :id="`resume-${slug}`" class="flex flex-wrap items-center gap-x-2 text-sm">
                <span class="tabular-nums">{{ lignePrix(slug) }}</span>
                <span :class="['inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold', STYLES_ETAT.bientot.classe]">
                  <Clock class="w-3.5 h-3.5" aria-hidden="true" />{{ LIBELLES_ETAT_CARTE.bientot }}
                </span>
              </span>
            </span>
          </li>
        </ul>
      </section>
    </template>

    <!-- ============ ÉDITEUR D'UNE CARTE ============ -->
    <div v-else ref="editeur" class="scroll-mt-32 space-y-4" role="region" aria-labelledby="titre-editeur">
      <div class="flex items-center gap-2">
        <button type="button" class="cursor-pointer shrink-0 inline-flex items-center gap-1.5 min-h-11 px-2 rounded-xl text-sm font-bold text-foret hover:bg-creme focus-visible:outline-2 focus-visible:outline-foret" @click="fermer">
          <ArrowLeft class="w-4 h-4" aria-hidden="true" /> Cartes<span class="sr-only"> : retour à la liste</span>
        </button>
        <h3 id="titre-editeur" ref="titreEditeur" tabindex="-1" class="flex-1 min-w-0 truncate font-bold text-noir text-base focus:outline-none">
          <span aria-hidden="true">{{ reglages.emoji }}</span> {{ nomCourt(packDe(ouverte).nom) }}
        </h3>
        <span :class="['shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold', STYLES_ETAT[etat(ouverte)].classe]">
          <component :is="STYLES_ETAT[etat(ouverte)].icone" class="w-3.5 h-3.5" aria-hidden="true" />{{ LIBELLES_ETAT_CARTE[etat(ouverte)] }}
        </span>
      </div>

      <!-- Pack ouvert à la commande sans carte publiée : carte automatique du serveur, ou ce qui lui manque -->
      <p v-if="cartesAuto[ouverte]?.carte" :id="`carte-auto-${ouverte}`" class="flex items-start gap-2 p-3 rounded-xl bg-creme text-sm text-noir">
        <Sparkles class="w-4 h-4 shrink-0 text-foret" aria-hidden="true" />
        <span>Carte automatique, créée d'après le pack. Elle est déjà sur le site. Modifiez-la et publiez pour la régler vous-même.</span>
      </p>
      <p v-else-if="cartesAuto[ouverte]" :id="`carte-auto-${ouverte}`" class="flex items-start gap-2 p-3 rounded-xl bg-or/15 text-sm text-noir">
        <AlertCircle class="w-4 h-4 shrink-0 text-red-700" aria-hidden="true" />
        <span>
          Ce pack est ouvert à la commande, mais sa carte n'apparaît pas : il manque {{ textesManquants(cartesAuto[ouverte]!.manquants) }}
          (à compléter ici ou dans <RouterLink :to="{ name: 'formulas-page' }" class="font-bold text-foret underline underline-offset-2 hover:text-savane">Formules et prix</RouterLink>).
        </span>
      </p>

      <fieldset :disabled="lectureSeule" class="min-w-0 space-y-6">
          <legend class="sr-only">Réglages de la carte {{ packDe(ouverte).nom }}</legend>

          <!-- Texte de la carte -->
          <section class="space-y-3" aria-labelledby="bloc-texte">
            <h4 id="bloc-texte" :class="titreBloc">Texte de la carte</h4>
            <div v-for="c in TEXTES" :key="c.champ">
              <div class="flex items-baseline justify-between gap-2">
                <label :for="idChamp(`${ouverte}.${c.champ}`)" :class="etiquette">{{ c.libelle }} *</label>
                <span :id="`aide-${c.champ}-${ouverte}`" class="shrink-0 text-sm"><strong v-if="aCompleter(ouverte, c.champ)" class="text-red-700">À compléter · </strong>{{ reglages[c.champ].length }}/{{ REGLES_FORMULE[c.champ].max }}</span>
              </div>
              <input :id="idChamp(`${ouverte}.${c.champ}`)" v-model="reglages[c.champ]" type="text" required :maxlength="REGLES_FORMULE[c.champ].max" autocomplete="off" :placeholder="c.exemple" :class="champ" v-bind="attributsErreur(`${ouverte}.${c.champ}`, `aide-${c.champ}-${ouverte}`)" />
              <p v-if="erreurDe(`${ouverte}.${c.champ}`)" :id="`${idChamp(`${ouverte}.${c.champ}`)}-erreur`" :class="erreurChamp">{{ erreurDe(`${ouverte}.${c.champ}`) }}</p>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div v-for="c in CHIFFRES" :key="c.champ" class="min-w-0">
                <label :for="idChamp(`${ouverte}.${c.champ}`)" :class="etiquette">{{ c.libelle }} *</label>
                <input :id="idChamp(`${ouverte}.${c.champ}`)" v-model="reglages[c.champ]" type="text" required :maxlength="REGLES_FORMULE[c.champ].max" autocomplete="off" :placeholder="c.exemple" :class="champ" v-bind="attributsErreur(`${ouverte}.${c.champ}`, `aide-${c.champ}-${ouverte}`)" />
                <p :id="`aide-${c.champ}-${ouverte}`" class="mt-1 text-sm"><strong v-if="aCompleter(ouverte, c.champ)" class="text-red-700">À compléter · </strong>Ex. {{ c.exemple }}</p>
              </div>
            </div>
            <p class="text-sm -mt-1">Chiffres et tiret (20–30), plus « h » pour les heures (2–4h) : des estimations, pas des promesses.</p>
            <template v-for="c in CHIFFRES" :key="c.champ">
              <p v-if="erreurDe(`${ouverte}.${c.champ}`)" :id="`${idChamp(`${ouverte}.${c.champ}`)}-erreur`" :class="erreurChamp">{{ erreurDe(`${ouverte}.${c.champ}`) }}</p>
            </template>
          </section>

          <!-- Apparence -->
          <section class="space-y-4" aria-labelledby="bloc-apparence">
            <h4 id="bloc-apparence" :class="titreBloc">Apparence</h4>
            <div>
              <div class="flex items-baseline gap-3">
                <label :for="idChamp(`${ouverte}.emoji`)" :class="etiquette">Emoji *</label>
                <span :id="`aide-emoji-${ouverte}`" class="text-sm">Ex. 🎓 · {{ longueur(reglages.emoji) }}/{{ REGLES_EMOJI.max }}</span>
              </div>
              <input :id="idChamp(`${ouverte}.emoji`)" v-model="reglages.emoji" type="text" required maxlength="16" autocomplete="off" :class="[champ, 'max-w-28 text-xl text-center']" v-bind="attributsErreur(`${ouverte}.emoji`, `aide-emoji-${ouverte}`)" />
              <p v-if="erreurDe(`${ouverte}.emoji`)" :id="`${idChamp(`${ouverte}.emoji`)}-erreur`" :class="erreurChamp">{{ erreurDe(`${ouverte}.emoji`) }}</p>
            </div>

            <!-- Couleur : trois thèmes, l'or, ou une autre couleur (hors charte, choix du porteur) -->
            <fieldset :id="idChamp(`${ouverte}.couleur`)" tabindex="-1" :aria-describedby="`aide-couleur-${ouverte}`" class="min-w-0">
              <legend :class="etiquette">Couleur du haut de la carte</legend>
              <div class="mt-1 flex flex-wrap gap-2">
                <label v-for="c in COULEURS" :key="c.valeur" class="cursor-pointer">
                  <input type="radio" :name="`couleur-${ouverte}`" :value="c.valeur" :checked="couleurChoisie(reglages.couleur) === c.valeur" class="peer sr-only" @change="reglages.couleur = c.valeur" />
                  <span :class="[puce, 'gap-2 px-3 text-sm']"><span :class="['w-5 h-5 rounded-full shrink-0', c.pastille]" aria-hidden="true"></span>{{ c.nom }}</span>
                </label>
                <label :for="idChamp(`${ouverte}.couleur-libre`)" :class="['inline-flex items-center gap-2 min-h-11 px-3 rounded-xl border-2 bg-white cursor-pointer text-sm font-semibold text-noir', couleurChoisie(reglages.couleur) === 'autre' ? 'border-foret bg-foret/5' : 'border-creme2']">
                  <input
                    :id="idChamp(`${ouverte}.couleur-libre`)"
                    type="color"
                    :value="couleurChoisie(reglages.couleur) === 'autre' ? reglages.couleur.toLowerCase() : '#2e7d4f'"
                    class="w-7 h-7 shrink-0 cursor-pointer rounded-md border border-creme2 bg-white p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-or"
                    @input="choisirCouleurLibre(ouverte, $event)"
                  />
                  Autre<span v-if="couleurChoisie(reglages.couleur) === 'autre'" class="font-normal tabular-nums">{{ reglages.couleur }}</span>
                </label>
              </div>
              <p :id="`aide-couleur-${ouverte}`" class="mt-1 text-sm">Avec « Autre », le nom passe en blanc ou en noir, le plus lisible.</p>
              <p class="mt-1 text-sm font-semibold text-noir" aria-live="polite">{{ alerteCouleur(reglages.couleur) }}</p>
              <p v-if="erreurDe(`${ouverte}.couleur`)" :id="`${idChamp(`${ouverte}.couleur`)}-erreur`" :class="erreurChamp">{{ erreurDe(`${ouverte}.couleur`) }}</p>
            </fieldset>

            <!-- Confort : la jauge de la carte, de 1 à 3 barres -->
            <fieldset :id="idChamp(`${ouverte}.niveau`)" tabindex="-1" class="min-w-0">
              <legend :class="etiquette">Niveau de confort (jauge du haut de la carte)</legend>
              <div class="mt-1 flex flex-wrap gap-2">
                <label v-for="n in NIVEAUX" :key="n" class="cursor-pointer">
                  <input v-model="reglages.niveau" type="radio" :name="`niveau-${ouverte}`" :value="n" class="peer sr-only" />
                  <span :class="[puce, 'min-w-16 justify-center gap-2 px-3 text-sm']">
                    <span class="flex items-end gap-0.5" aria-hidden="true">
                      <span
                        v-for="b in NIVEAUX"
                        :key="b"
                        :style="{ height: `${4 + b * 3}px`, backgroundColor: b <= n ? COULEURS_NIVEAU[b - 1] : undefined }"
                        :class="['block w-1.5 rounded-sm', b <= n ? '' : 'bg-gris-lt/40']"
                      ></span>
                    </span>
                    {{ n }}<span class="sr-only"> barre{{ n > 1 ? 's' : '' }} sur 3</span>
                  </span>
                </label>
              </div>
              <p v-if="erreurDe(`${ouverte}.niveau`)" :id="`${idChamp(`${ouverte}.niveau`)}-erreur`" :class="erreurChamp">{{ erreurDe(`${ouverte}.niveau`) }}</p>
            </fieldset>
          </section>

          <!-- Mise en avant -->
          <section class="space-y-3" aria-labelledby="bloc-mise-en-avant">
            <h4 id="bloc-mise-en-avant" :class="titreBloc">Mise en avant</h4>
            <div>
              <label :for="idChamp(`${ouverte}.afficher`)" :class="[caseACocher, reglages.afficher ? 'border-foret bg-foret/5' : 'border-creme2 bg-white']">
                <input :id="idChamp(`${ouverte}.afficher`)" v-model="reglages.afficher" type="checkbox" class="w-5 h-5 accent-foret" v-bind="attributsErreur(`${ouverte}.afficher`, `aide-afficher-${ouverte}`)" />
                Afficher sur l'accueil
              </label>
              <p :id="`aide-afficher-${ouverte}`" class="mt-1 text-sm">
                <template v-if="packDe(ouverte).statut === 'inactif'">Pack inactif : sa carte reste masquée sur l'accueil, même cochée.</template>
                <template v-else-if="packDe(ouverte).bientotDisponible">Bientôt disponible : ce pack ne peut pas encore être commandé.</template>
                <template v-else-if="!reglages.afficher">
                  Masquée : la carte n'apparaît pas sur l'accueil.<template v-if="!envoi[ouverte]"> Ses réglages ne sont enregistrés qu'avec ses quatre textes.</template>
                </template>
                <template v-else>Affichée : sa place se règle dans la liste des cartes.</template>
              </p>
              <p v-if="erreurDe(`${ouverte}.afficher`)" :id="`${idChamp(`${ouverte}.afficher`)}-erreur`" :class="erreurChamp">{{ erreurDe(`${ouverte}.afficher`) }}</p>
            </div>

            <div>
              <label :for="idChamp(`${ouverte}.recommandee`)" :class="[caseACocher, recommandeeAffichee(ouverte) ? 'border-foret bg-foret/5' : 'border-creme2 bg-white', reglages.afficher ? '' : 'opacity-70 cursor-not-allowed']">
                <input :id="idChamp(`${ouverte}.recommandee`)" type="checkbox" :checked="recommandeeAffichee(ouverte)" :disabled="!reglages.afficher" class="w-5 h-5 accent-foret" :aria-describedby="`aide-recommandee-${ouverte}`" @change="recommander(ouverte, $event)" />
                <Star class="w-4 h-4 shrink-0 fill-or text-noir" :stroke-width="1.5" aria-hidden="true" /> Recommandée
              </label>
              <p :id="`aide-recommandee-${ouverte}`" class="mt-1 text-sm">
                <template v-if="!reglages.afficher">Affichez d'abord la carte.</template>
                <template v-else>
                  Badge « Le plus choisi » tant que le visiteur n'a pas indiqué la taille de son foyer. Une seule carte à la fois<template v-if="autreRecommandee && !recommandeeAffichee(ouverte)"> : elle remplacera {{ nomCourt(packDe(autreRecommandee).nom) }}</template>.
                </template>
              </p>
            </div>

            <div>
              <label :for="idChamp(`${ouverte}.foyer`)" :class="etiquette">Conseillée pour</label>
              <select :id="idChamp(`${ouverte}.foyer`)" v-model="reglages.foyer" :class="champ" v-bind="attributsErreur(`${ouverte}.foyer`, `aide-foyer-${ouverte}`)">
                <option v-for="taille in TAILLES_FOYER" :key="taille.valeur" :value="taille.valeur">{{ taille.libelle }}</option>
                <option value="">Aucune taille</option>
              </select>
              <p :id="`aide-foyer-${ouverte}`" class="mt-1 text-sm">Réponse au comparateur « Combien êtes-vous à la maison ? ». Plusieurs cartes peuvent viser la même taille.</p>
              <p v-if="erreurDe(`${ouverte}.foyer`)" :id="`${idChamp(`${ouverte}.foyer`)}-erreur`" role="alert" :class="erreurChamp">{{ erreurDe(`${ouverte}.foyer`) }}</p>
            </div>

            <!-- Valeur estimée barrée (D-03) : à masquer pour une offre dont la valeur doit d'abord être validée par un juriste -->
            <div>
              <label :for="idChamp(`${ouverte}.valeurEstimee`)" :class="[caseACocher, 'border-creme2 bg-white']">
                <input :id="idChamp(`${ouverte}.valeurEstimee`)" v-model="reglages.valeurEstimee" type="checkbox" class="w-5 h-5 accent-foret" v-bind="attributsErreur(`${ouverte}.valeurEstimee`, `aide-valeur-${ouverte}`)" />
                Prix barré (valeur estimée)
              </label>
              <p :id="`aide-valeur-${ouverte}`" class="mt-1 text-sm">
                Montant barré au-dessus du prix, calculé par le serveur quand il est connu. Décochez pour une offre dont la valeur
                doit d'abord être validée par un juriste (par exemple un prix de lancement bien plus bas que la valeur).
              </p>
              <p v-if="erreurDe(`${ouverte}.valeurEstimee`)" :id="`${idChamp(`${ouverte}.valeurEstimee`)}-erreur`" :class="erreurChamp">{{ erreurDe(`${ouverte}.valeurEstimee`) }}</p>
            </div>

            <!-- Prix de vente : lecture seule, il vient de la base -->
            <div class="p-3 rounded-xl bg-creme text-sm space-y-1">
              <p v-if="typeof prix[ouverte] === 'number'" class="text-noir">
                Prix de vente : <strong class="tabular-nums">{{ formaterPrix(prix[ouverte]!) }} FCFA</strong> par mois
              </p>
              <p v-else-if="prixDuCode(ouverte) !== null" class="text-noir">
                Pas de prix de vente en base (formule inactive, bientôt disponible ou sans prix) : le site affiche le prix par défaut,
                <strong class="tabular-nums whitespace-nowrap">{{ formaterPrix(prixDuCode(ouverte)!) }} FCFA</strong>.
              </p>
              <p v-else class="text-noir">Le prix vient de l'écran « Formules et prix » : la carte ne s'affiche qu'avec un prix de vente en base et un pack ouvert à la commande (pas « bientôt disponible »).</p>
              <p v-if="typeof prix[ouverte] === 'number' && prixDuCode(ouverte) !== null && prix[ouverte] !== prixDuCode(ouverte)">Prix de secours, affiché si le serveur ne répond pas : <span class="tabular-nums whitespace-nowrap">{{ formaterPrix(prixDuCode(ouverte)!) }} FCFA</span>.</p>
              <RouterLink :to="{ name: 'formulas-page' }" class="inline-flex items-center gap-1.5 min-h-11 text-savane font-bold hover:text-foret">
                <Tags class="w-4 h-4 shrink-0" aria-hidden="true" /> Modifier le prix dans Formules et prix
              </RouterLink>
            </div>
          </section>
        </fieldset>
    </div>

    <!-- Aperçu (cadre de l'écran) : la carte ouverte (sans valeur estimée barrée, calculée par le serveur), sinon la
         rangée de cartes de l'accueil -->
    <ApercuDansCadre cle="formules">
      <div class="px-4 py-6 bg-creme2/40">
        <template v-if="reglages">
          <div :class="['max-w-[340px] mx-auto', apercu(ouverte).recommandee ? 'pt-4' : '']">
            <FormuleCard :formule="apercu(ouverte)" :entete-seule="prixAffiche(ouverte) === null" />
          </div>
          <p v-if="prixAffiche(ouverte) === null" class="mt-2 text-sm text-gris">En-tête seulement : repas, heures et prix s'affichent avec le prix de vente du pack.</p>
        </template>
        <!-- Même rangée que la section des formules : glissée sur téléphone, trois colonnes sur ordinateur -->
        <div v-else-if="surLeSite.length" class="flex md:flex-wrap md:justify-center gap-4 md:gap-8 items-stretch overflow-x-auto md:overflow-visible snap-x snap-mandatory -mx-4 px-4 pt-6 pb-4 [scrollbar-width:none]">
          <div v-for="slug in surLeSite" :key="slug" class="snap-center shrink-0 w-[85%] sm:w-[60%] md:w-[calc((100%_-_4rem)/3)] flex">
            <FormuleCard :formule="apercu(slug)" />
          </div>
        </div>
        <p v-else class="text-sm text-gris">Aucune carte affichée : la section des formules n'a pas de pack à montrer.</p>
      </div>
    </ApercuDansCadre>
  </div>
</template>
