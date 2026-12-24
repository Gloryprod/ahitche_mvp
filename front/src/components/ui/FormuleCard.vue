<script setup lang="ts">
import { computed } from 'vue'
import BaseButton from './BaseButton.vue'
import { lienWhatsApp as lienWa } from '@/config/contact'
import { formaterPrix, COULEURS_NIVEAU, type FormuleVitrine } from '@/config/formules'
import { messageCommandeVitrine } from '@/services/messagesCommande'
import { estTheme, type ThemeFormule } from '@/services/valeursSite'
import { BLANC, contraste, couleurTexte } from '@/services/couleurs'

const props = defineProps<{
  formule: FormuleVitrine
  valeurEstimee?: number | null // D-03 : matières × coefficient, affichée barrée au-dessus du prix
  conseillee?: boolean // Formule conseillée par le comparateur « taille du foyer »
  autreConseillee?: boolean // Une autre formule est conseillée : « Le plus choisi » s'efface
  enteteSeule?: boolean // Aperçu de l'admin sans prix connu : l'en-tête seulement
  apercu?: boolean // Compte connecté : « Commander » ouvre l'aperçu du pack (événement apercu) au lieu de WhatsApp
}>()
const emit = defineEmits<{ apercu: [] }>()

const lienWhatsApp = computed(() => lienWa(messageCommandeVitrine(props.formule)))

// Prix barré seulement s'il dépasse le prix de vente
const prixBarre = computed(() => (props.valeurEstimee && props.valeurEstimee > props.formule.prix ? props.valeurEstimee : null))

// Mise en avant : la formule conseillée pour le foyer choisi, sinon la plus choisie
const enAvant = computed(() => props.conseillee || (props.formule.recommandee && !props.autreConseillee))

// Couleurs de chaque pack (classes écrites en entier pour que Tailwind les génère).
// Contrastes du texte ≥ 4,5 : 1 : savane sur fond clair, blanc sur forêt, or et blanc sur marine, marine sur blanc.
interface Theme {
  bandeau: string; pastille: string; titre: string; cible: string
  accent: string; bordure: string; lisere: boolean
  styles?: { bandeau: { backgroundColor: string }; accent?: { color: string }; bordure?: { borderColor: string } }
}
const THEMES: Record<ThemeFormule, Theme> = {
  savane: {
    bandeau: 'bg-savane/10', pastille: 'bg-white shadow-sm', titre: 'text-savane', cible: 'text-gris',
    accent: 'text-savane', bordure: 'border-savane/25', lisere: false,
  },
  foret: {
    bandeau: 'bg-foret', pastille: 'bg-creme shadow-sm', titre: 'text-white', cible: 'text-white/80',
    accent: 'text-foret', bordure: 'border-foret/25', lisere: false,
  },
  marine: {
    bandeau: 'bg-marine', pastille: 'bg-white/10 ring-1 ring-or/60', titre: 'text-or', cible: 'text-white/80',
    accent: 'text-marine', bordure: 'border-marine/30', lisere: true,
  },
}
// Couleur libre (choix du porteur, hors charte) : bandeau de cette couleur, titre et cible en blanc ou en noir, le plus
// lisible ; chiffres et bordure de cette couleur s'ils se lisent sur le blanc de la carte (4,5 : 1), sinon en noir
function themeLibre(hex: string): Theme {
  const texte = couleurTexte(hex) === 'blanc' ? 'text-white' : 'text-noir'
  const lisible = contraste(hex, BLANC) >= 4.5
  return {
    bandeau: '', pastille: 'bg-white shadow-sm', titre: texte, cible: texte,
    accent: lisible ? '' : 'text-noir', bordure: lisible ? '' : 'border-noir/20', lisere: false,
    styles: {
      bandeau: { backgroundColor: hex },
      accent: lisible ? { color: hex } : undefined,
      bordure: lisible ? { borderColor: `${hex}4D` } : undefined, // 30 % d'opacité, comme les bordures des thèmes
    },
  }
}
const theme = computed(() => (estTheme(props.formule.couleur) ? THEMES[props.formule.couleur] : themeLibre(props.formule.couleur)))
</script>

<template>
  <div
    :class="[
      'carte-formule relative flex flex-col bg-white rounded-3xl transition-all duration-300',
      enAvant ? 'border-2 border-or shadow-xl hover:shadow-2xl' : ['border shadow-sm hover:shadow-lg', theme.bordure],
      conseillee ? 'carte-conseillee ring-4 ring-or/30' : ''
    ]"
    :style="enAvant ? undefined : theme.styles?.bordure"
  >
    <div v-if="enAvant" class="absolute -top-4 left-1/2 -translate-x-1/2 z-10 bg-or text-noir text-xs font-bold px-4 py-1.5 rounded-full uppercase tracking-wider shadow-sm whitespace-nowrap">
      {{ conseillee ? 'Conseillé pour votre foyer' : 'Le plus choisi' }}
    </div>

    <!-- En-tête aux couleurs du pack, avec sa jauge de niveau de confort -->
    <div :class="['bandeau relative overflow-hidden rounded-t-[22px] px-6 sm:px-8 pt-11 pb-5', theme.bandeau, enteteSeule ? 'rounded-b-[22px]' : '']" :style="theme.styles?.bandeau">
      <span v-if="theme.lisere" class="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-or-deep via-or to-or-deep" aria-hidden="true"></span>
      <!-- Jauge « niveau de confort » façon barres de réseau, sur une pastille blanche : même lecture sur les
           trois en-têtes ; dans le coin, le nom du pack garde toute la largeur sur téléphone -->
      <div
        :class="['absolute right-4 sm:right-6 flex items-end gap-1.5 rounded-full bg-white/95 shadow-sm px-2.5 py-1', enAvant ? 'top-5' : 'top-3.5']"
        aria-hidden="true"
      >
        <span class="text-[9px] font-extrabold uppercase tracking-wider text-gris leading-none pb-px">Niveau</span>
        <span class="flex items-end gap-0.5">
          <span
            v-for="n in 3"
            :key="n"
            :style="{ '--i': n, '--carte': formule.niveau, height: `${4 + n * 3}px`, backgroundColor: n <= formule.niveau ? COULEURS_NIVEAU[n - 1] : undefined }"
            :class="['niveau-barre block w-1.5 rounded-sm', n <= formule.niveau ? '' : 'bg-gris-lt/40']"
          ></span>
        </span>
      </div>
      <div class="flex items-center gap-3 min-w-0">
        <span :class="['flex items-center justify-center w-12 h-12 rounded-2xl text-2xl shrink-0', theme.pastille]" aria-hidden="true">{{ formule.emoji }}</span>
        <div class="min-w-0">
          <h3 :class="['text-xl font-bold font-body tracking-tight', theme.titre]">{{ formule.nom }}</h3>
          <p :class="['text-sm', theme.cible]">{{ formule.cible }}</p>
        </div>
      </div>
      <span class="sr-only">Niveau de confort {{ formule.niveau }} sur 3</span>
    </div>

    <div v-if="!enteteSeule" class="flex flex-col justify-between flex-1 px-6 sm:px-8 pt-5 pb-6 sm:pb-8">
      <div>
        <p class="text-sm italic text-gris mb-6">« {{ formule.accroche }} »</p>

        <div class="grid grid-cols-2 gap-4 border-y border-creme2 py-4 mb-6">
          <div>
            <span :class="['block text-2xl font-bold font-body', theme.accent]" :style="theme.styles?.accent">{{ formule.repas }}</span>
            <span class="text-xs text-gris">repas possibles</span>
          </div>
          <div>
            <span :class="['block text-2xl font-bold font-body', theme.accent]" :style="theme.styles?.accent">{{ formule.heures }}</span>
            <span class="text-xs text-gris">économisées</span>
          </div>
        </div>
      </div>

      <div>
        <div class="mb-6">
          <span v-if="prixBarre" class="block text-sm text-gris">valeur estimée <s class="whitespace-nowrap">{{ formaterPrix(prixBarre) }} FCFA</s></span>
          <span :class="['text-3xl font-bold font-body', theme.accent]" :style="theme.styles?.accent">{{ formaterPrix(formule.prix) }} <small class="text-sm font-semibold">FCFA</small></span>
          <span class="block text-sm text-gris mt-1">par mois</span>
        </div>
        <BaseButton
          v-bind="apercu ? { 'aria-haspopup': 'dialog' } : { href: lienWhatsApp, external: true, 'data-mesure': `formule-${formule.slug}` }"
          :variant="enAvant ? 'primary' : 'secondary'"
          class="w-full"
          @click="apercu && emit('apercu')"
        >
          <svg class="w-5 h-5 fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.2.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2z"/></svg>
          Commander<span class="sr-only"> {{ formule.nom }}{{ apercu ? '' : ' sur WhatsApp' }}</span>
        </BaseButton>
        <!-- Visiteur : le contenu du pack est réservé aux comptes ; retour sur l'aperçu après la connexion -->
        <RouterLink
          v-if="!apercu"
          :to="{ path: '/login', query: { redirect: `/?apercu=${formule.slug}` } }"
          class="mt-3 flex items-center justify-center min-h-11 text-sm font-semibold text-foret underline underline-offset-2 hover:text-savane"
        >Voir le contenu du pack<span class="sr-only"> {{ formule.nom }}</span></RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.niveau-barre {
  transform-origin: bottom center;
}

/* Animations seulement si l'utilisateur ne demande pas à les réduire ; sinon la carte est complète d'emblée */
@media (prefers-reduced-motion: no-preference) {
  /* Jauge : les barres se remplissent l'une après l'autre quand la rangée de cartes apparaît (v-apparition) */
  .apparition:not(.apparition-visible) .niveau-barre {
    transform: scaleY(0);
  }
  .apparition-visible .niveau-barre {
    animation: remplir 0.45s cubic-bezier(0.16, 1, 0.3, 1) both;
    animation-delay: calc(250ms + var(--carte) * 200ms + var(--i) * 110ms);
  }

  /* Formule conseillée par le comparateur : une onde dorée part de la carte */
  .carte-conseillee::before {
    content: '';
    position: absolute;
    inset: -2px;
    border-radius: inherit;
    border: 3px solid var(--color-or);
    pointer-events: none;
    opacity: 0;
    animation: onde 1s ease-out;
  }

  /* Souris : la carte se soulève et un reflet traverse l'en-tête */
  @media (hover: hover) {
    .carte-formule:hover {
      transform: translateY(-4px);
    }
    .bandeau::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(105deg, transparent 35%, rgb(255 255 255 / 0.22) 50%, transparent 65%);
      transform: translateX(-120%);
      pointer-events: none;
    }
    .carte-formule:hover .bandeau::after {
      transform: translateX(120%);
      transition: transform 0.9s ease;
    }
  }
}

@keyframes remplir {
  from { transform: scaleY(0); }
  to { transform: scaleY(1); }
}
@keyframes onde {
  from { opacity: 0.9; transform: scale(1); }
  to { opacity: 0; transform: scale(1.06); }
}
</style>
