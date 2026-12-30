<script setup lang="ts">
import { Newspaper } from 'lucide-vue-next'
import CarteActualite from '@/components/sections/CarteActualite.vue'
import IconeActualite from '@/components/sections/IconeActualite.vue'
import { carteAffichee, type Actualite } from '@/config/actualites'
import {
  ICONES_ACTUALITE, REGLES_ACTUALITE, lienActualiteValide, nouvelId, remplacerVariables, type ValeursVariables,
} from '@/services/valeursSite'
import ApercuDansCadre from './ApercuDansCadre.vue'
import ChampAvecVariables from './ChampAvecVariables.vue'
import ChampsLien from './ChampsLien.vue'
import EtatVide from './EtatVide.vue'
import ListeElementsSite from './ListeElementsSite.vue'
import { AIDE_LIEN_ACTUALITE, CLASSES_FORMULAIRE, NOMS_ICONES, actualitesAEnvoyer, idChamp, idElement, type CarteFormulaire } from './champsSite'

// Onglet « Actualités » de l'écran « Site public » (docs-internes/admin/CONTRAT-site-public-C.md) : trois cartes au
// plus, chacune avec l'aperçu de la vraie carte de l'accueil. Aucune carte : la section n'apparaît plus sur l'accueil.
// Publication, confirmation et historique : SitePublic.vue.
const cartes = defineModel<CarteFormulaire[]>('cartes', { required: true })
const props = defineProps<{
  erreur: { champ: string; message: string }
  lectureSeule: boolean
  valeurs: ValeursVariables // Valeurs des variables d'après les infos publiées
}>()

const erreurDe = (id: string, champ: string) => (props.erreur.champ === idElement('actualites', id, champ) ? props.erreur.message : '')
const creer = (ids: string[]): CarteFormulaire => ({ id: nouvelId('actualite', ids), categorie: '', icone: 'lancement', titre: '', resume: '', lien: { texte: '', vers: '' } })

// Aperçu d'une carte : textes nettoyés comme à l'envoi, variables remplacées ; un lien n'apparaît que s'il est valide
function apercu(c: CarteFormulaire): Actualite {
  const e = actualitesAEnvoyer([c])[0]!
  return carteAffichee({
    ...e,
    categorie: e.categorie || 'Catégorie',
    titre: e.titre || 'Titre de la carte',
    resume: e.resume || 'Le résumé apparaîtra ici.',
    lien: e.lien && e.lien.texte && lienActualiteValide(e.lien.vers) ? e.lien : null,
  }, t => remplacerVariables(t, props.valeurs))
}

const CHAMPS_COURTS = [
  { nom: 'categorie', libelle: 'Catégorie', regle: REGLES_ACTUALITE.categorie },
  { nom: 'titre', libelle: 'Titre', regle: REGLES_ACTUALITE.titre },
] as const
</script>

<template>
  <div class="space-y-3">
    <ListeElementsSite
      v-model:liste="cartes"
      prefixe="actualites"
      nom="carte"
      :max="REGLES_ACTUALITE.max"
      :lecture-seule="lectureSeule"
      :champ-erreur="erreur.champ"
      :titre="c => c.titre"
      :creer="creer"
    >
      <template #vide>
        <EtatVide :icone="Newspaper" titre="Aucune actualité">La section « Ahitché en ce moment » n'apparaît plus sur l'accueil. Ajoutez une carte pour la faire revenir.</EtatVide>
      </template>
      <template #panneau="{ element }">
          <div class="space-y-3 min-w-0">
            <div v-for="c in CHAMPS_COURTS" :key="c.nom">
              <label :for="idChamp(idElement('actualites', element.id, c.nom))" :class="CLASSES_FORMULAIRE.etiquette">{{ c.libelle }} *</label>
              <input :id="idChamp(idElement('actualites', element.id, c.nom))" v-model="element[c.nom]" type="text" required :maxlength="c.regle.max" autocomplete="off" :class="CLASSES_FORMULAIRE.champ" :aria-invalid="erreurDe(element.id, c.nom) ? 'true' : undefined" :aria-describedby="`${idChamp(idElement('actualites', element.id, c.nom))}-aide${erreurDe(element.id, c.nom) ? ` ${idChamp(idElement('actualites', element.id, c.nom))}-erreur` : ''}`" />
              <p :id="`${idChamp(idElement('actualites', element.id, c.nom))}-aide`" class="mt-1 text-sm text-right tabular-nums">{{ element[c.nom].length }}/{{ c.regle.max }}</p>
              <p v-if="erreurDe(element.id, c.nom)" :id="`${idChamp(idElement('actualites', element.id, c.nom))}-erreur`" :class="CLASSES_FORMULAIRE.erreur">{{ erreurDe(element.id, c.nom) }}</p>
            </div>

            <fieldset :id="idChamp(idElement('actualites', element.id, 'icone'))" tabindex="-1">
              <legend :class="CLASSES_FORMULAIRE.etiquette">Icône</legend>
              <div class="mt-1 grid grid-cols-1 min-[420px]:grid-cols-3 gap-2">
                <label v-for="icone in ICONES_ACTUALITE" :key="icone" class="flex items-center gap-2 min-h-11 p-2 rounded-xl border cursor-pointer text-sm text-noir font-semibold" :class="element.icone === icone ? 'border-foret bg-foret/5' : 'border-creme2'">
                  <input v-model="element.icone" type="radio" :name="`icone-${element.id}`" :value="icone" class="w-4 h-4 accent-foret shrink-0" />
                  <IconeActualite :icone="icone" class="w-5 h-5 shrink-0 text-foret" />
                  <span class="min-w-0">{{ NOMS_ICONES[icone] }}</span>
                </label>
              </div>
              <p v-if="erreurDe(element.id, 'icone')" :class="CLASSES_FORMULAIRE.erreur">{{ erreurDe(element.id, 'icone') }}</p>
            </fieldset>

            <ChampAvecVariables
              v-model="element.resume"
              :champ="idElement('actualites', element.id, 'resume')"
              libelle="Résumé"
              :max="REGLES_ACTUALITE.resume.max"
              :erreur="erreurDe(element.id, 'resume')"
              :valeurs="valeurs"
              aide="10 caractères au moins."
            />
            <ChampsLien
              v-model:texte="element.lien.texte"
              v-model:vers="element.lien.vers"
              :base="`actualites.${element.id}`"
              :max-texte="REGLES_ACTUALITE.texteLien.max"
              exemple-vers="#formules"
              :aide="`En bas de la carte : ${AIDE_LIEN_ACTUALITE}`"
              :erreur-texte="erreurDe(element.id, 'lien.texte')"
              :erreur-vers="erreurDe(element.id, 'lien.vers')"
            />
          </div>
      </template>
    </ListeElementsSite>

    <!-- Aperçu (cadre de l'écran) : les vraies cartes de l'accueil, dans l'ordre (la couleur de l'en-tête suit le rang) -->
    <ApercuDansCadre cle="actualites">
      <ul v-if="cartes.length" class="p-4 space-y-4 bg-creme">
        <li v-for="(c, i) in cartes" :key="c.id" class="max-w-[300px] mx-auto">
          <CarteActualite :actualite="apercu(c)" :rang="i" apercu />
        </li>
      </ul>
      <p v-else class="p-4 text-sm text-gris">Aucune carte : la section « Ahitché en ce moment » n'apparaît pas sur l'accueil.</p>
    </ApercuDansCadre>
  </div>
</template>
