import { describe, expect, it } from 'vitest'
import {
  CODES_GROUPES_SCA, CONSENTEMENT_ANALYSE, CONSENTEMENT_ENTRETIENS, FAMILLES, INDICATEURS, INFORMATION_QUESTIONNAIRE, LIBELLES_GROUPES_SCA,
  LIBELLES_RAPPEL, MAX_LIGNES_RAPPEL, MOMENTS_RAPPEL, MOTS_INTERDITS, MOYENS_ENTRETIEN, POSITIONS_SCA, QUESTION_SCA, RAPPEL_NUTRITIONNISTE,
  REPONSE_SCA, SANS_SEUILS, SOURCES, TRANCHES_COMPTEES, VERSION_ANALYSE, VERSION_ENTRETIENS, motInterdit,
} from '../nutrition'
import ReperesLivraisons from '@/components/nutrition/ReperesLivraisons.vue?raw'
import OngletAlimentation from '@/components/client/OngletAlimentation.vue?raw'
import SuiviAlimentaire from '@/components/client/SuiviAlimentaire.vue?raw'
import NutritionView from '@/components/admin/nutrition/NutritionView.vue?raw'
import MentionsLegales from '@/views/MentionsLegalesView.vue?raw'
import ValeursNutritionnelles from '@/components/admin/nutrition/ValeursNutritionnelles.vue?raw'
import ImportFichesMarkdown from '@/components/admin/nutrition/ImportFichesMarkdown.vue?raw'
import ReperesRegles from '@/components/admin/nutrition/ReperesRegles.vue?raw'
import SimulationReperes from '@/components/admin/nutrition/SimulationReperes.vue?raw'
import NavigationNutrition from '@/components/admin/nutrition/NavigationNutrition.vue?raw'
import GroupesPacks from '@/components/admin/nutrition/GroupesPacks.vue?raw'
import EntretiensClient from '@/components/admin/nutrition/EntretiensClient.vue?raw'
import EntretiensNutrition from '@/components/client/EntretiensNutrition.vue?raw'
import ObjectifDuMois from '@/components/client/ObjectifDuMois.vue?raw'
import HistoriqueReperes from '@/components/nutrition/HistoriqueReperes.vue?raw'
import servicesReperes from '@/services/reperesNutrition.ts?raw'

describe('constantes des repères alimentaires (miroir de back/src/config/nutrition.js)', () => {
  it('garde les 12 familles, les sources, les tranches comptées et les indicateurs du serveur', () => {
    expect(FAMILLES.map(f => f.code)).toEqual([
      'cereales', 'racines', 'legumes', 'fruits', 'viandes', 'oeufs', 'poissons', 'legumineuses', 'laitiers', 'huiles', 'sucres', 'divers',
    ])
    expect(SOURCES).toEqual(['USDA FoodData Central', 'Ciqual (ANSES)', 'Étiquette du produit', 'Autre'])
    expect(TRANCHES_COMPTEES).not.toContain('0-5')
    expect(INDICATEURS).toEqual(['fruitsLegumes', 'lipides', 'familles', 'familleAbsente'])
    expect(MOTS_INTERDITS).toHaveLength(37)
  })
  it('garde les groupes du SCA, les moments du rappel de 24 h et les moyens des entretiens du serveur', () => {
    // GROUPES_SCA (back/src/config/nutrition.js) ; MOMENTS_RAPPEL, MOYENS_ENTRETIEN, MAX_LIGNES_RAPPEL, VERSION_ENTRETIENS (back/src/models/nutrition.js)
    expect(CODES_GROUPES_SCA).toEqual(['feculents', 'legumineuses', 'legumes', 'fruits', 'viandes-poissons-oeufs', 'laitiers', 'sucres', 'huiles'])
    expect(MOMENTS_RAPPEL).toEqual(['Matin', 'Midi', 'Soir', 'Entre les repas'])
    expect(MOYENS_ENTRETIEN).toEqual(['Téléphone', 'WhatsApp', 'Visite'])
    expect(MAX_LIGNES_RAPPEL).toBe(40)
    expect(VERSION_ENTRETIENS).toBe('2026-12-v1')
  })
})

describe('motInterdit (mêmes cas que back/test/reperesNutrition.test.js)', () => {
  it('trouve une expression sans tenir compte de la casse ni des espaces', () => {
    expect(motInterdit('Attention au RISQUE  DE manque')).toBe('risque de')
  })
  it('ignore les accents et la ligature œ', () => {
    expect(motInterdit('Une cure detox')).toBe('détox')
    expect(motInterdit('Anémie')).toBe('anémie')
    expect(motInterdit('Bon pour le coeur')).toBe('bon pour le cœur')
  })
  it('cherche des mots entiers : « traiteur » n’est pas « traiter »', () => {
    expect(motInterdit('Pour traiter la fatigue')).toBe('traiter')
    expect(motInterdit('Un plat de traiteur')).toBeNull()
  })
  it('refuse aussi les pluriels en s ou x', () => {
    expect(motInterdit('Nos patients')).toBe('patient')
    expect(motInterdit('Pas de carences')).toBe('carence')
    expect(motInterdit('Des traiteurs')).toBeNull()
  })
  it('accepte un texte autorisé ou vide', () => {
    expect(motInterdit('Ajouter des légumes à 3 repas')).toBeNull()
    expect(motInterdit('')).toBeNull()
    expect(motInterdit(null)).toBeNull()
  })
})

// Concept, section 9 : aucun mot interdit dans les textes des écrans des repères (ni dans leur code)
describe('vocabulaire des écrans des repères', () => {
  it.each([
    ['ReperesLivraisons.vue', ReperesLivraisons],
    ['ValeursNutritionnelles.vue', ValeursNutritionnelles],
    ['ImportFichesMarkdown.vue', ImportFichesMarkdown],
    ['ReperesRegles.vue', ReperesRegles],
    ['SimulationReperes.vue', SimulationReperes],
    ['NavigationNutrition.vue', NavigationNutrition],
    ['GroupesPacks.vue', GroupesPacks],
    ['EntretiensClient.vue', EntretiensClient],
    ['EntretiensNutrition.vue', EntretiensNutrition],
    ['services/reperesNutrition.ts', servicesReperes],
    ['OngletAlimentation.vue', OngletAlimentation],
    ['ObjectifDuMois.vue', ObjectifDuMois],
    ['HistoriqueReperes.vue', HistoriqueReperes],
    ['SuiviAlimentaire.vue', SuiviAlimentaire],
    ['NutritionView.vue', NutritionView],
    ['MentionsLegalesView.vue', MentionsLegales],
  ])('%s ne contient aucun mot interdit', (_fichier, source) => {
    expect(motInterdit(source)).toBeNull()
  })
})

// Concept, section 5.1 : texte du consentement v2 repris mot pour mot
describe('consentement à l’analyse des livraisons', () => {
  it('reprend le texte du concept, version 2026-12-v2', () => {
    expect(VERSION_ANALYSE).toBe('2026-12-v2')
    expect(CONSENTEMENT_ANALYSE.titre).toBe("Activer l'analyse de mes livraisons")
    expect(CONSENTEMENT_ANALYSE.paragraphes.join('\n')).toBe([
      "Ahitché calcule automatiquement, à partir des produits et quantités livrés à votre foyer sur les 6 derniers mois et du nombre de personnes par tranche d'âge que vous avez indiqué : une estimation des familles d'aliments et de l'énergie de vos livraisons, des repères d'équilibre (OMS, FAO) et des idées de repas ou de produits Ahitché.",
      "Ce calcul n'utilise aucune donnée de santé (poids, maladie, allergie, grossesse…) et ne constitue pas un bilan de santé ; il ne prend aucune décision vous concernant.",
      "Les résultats sont visibles par vous, notre nutritionniste et l'administrateur d'Ahitché. Ils ne sont ni vendus ni cédés.",
      "Ils sont conservés tant que l'option est active. Vous pouvez la désactiver à tout moment depuis votre espace : le calcul s'arrête et les résultats sont effacés aussitôt. Vos commandes et vos prix ne changent pas. Sans commande pendant 12 mois, votre suivi est effacé.",
      "Accès, rectification, suppression : depuis votre espace ou sur WhatsApp. En cas de difficulté, vous pouvez saisir l'APDP.",
    ].join('\n'))
    expect(CONSENTEMENT_ANALYSE.accord).toBe("J'active l'analyse de mes livraisons et j'ai lu ces informations.")
    expect(CONSENTEMENT_ANALYSE.accordWhatsApp).toBe('Je souhaite aussi recevoir ces repères et idées sur WhatsApp (facultatif, je peux refuser à tout moment).')
  })
  it('n’a pour seul mot interdit que la négation « ne constitue pas un bilan de santé »', () => {
    const texte = Object.values(CONSENTEMENT_ANALYSE).flat().join(' ')
    expect(motInterdit(texte)).toBe('bilan de santé')
    expect(motInterdit(texte.replace('ne constitue pas un bilan de santé', ''))).toBeNull()
  })
})

// Avis de conformité du 25/12/2026 (docs-internes/nutrition/textes-entretiens-2026-12-25.md) : textes repris mot pour mot
describe('textes des entretiens nutritionnels', () => {
  it('consentement distinct, version 2026-12-v1', () => {
    expect(CONSENTEMENT_ENTRETIENS.titre).toBe('Accepter les entretiens avec la nutritionniste')
    expect(CONSENTEMENT_ENTRETIENS.paragraphes.join('\n')).toBe([
      "Avec votre accord, la nutritionniste d'Ahitché fait le point avec vous sur vos repas, par téléphone, par WhatsApp ou lors d'une visite, sur rendez-vous.",
      "Sont enregistrés avec votre compte : ce que votre foyer a mangé ces 7 derniers jours, par groupe d'aliments ; ce que vous avez mangé vous-même pendant 24 heures, avec les quantités ; les corrections et les calculs de la nutritionniste ; les dates des entretiens.",
      "Seules la nutritionniste et l'administrateur d'Ahitché y ont accès, et vous voyez vos réponses dans votre espace ; rien n'est vendu ni cédé.",
      "Tout est effacé automatiquement un an après votre dernier entretien ou, s'il n'y en a pas eu, un an après vos dernières réponses.",
      "Vous pouvez retirer votre accord à tout moment depuis votre espace : tout est alors effacé aussitôt.",
    ].join('\n'))
    expect(CONSENTEMENT_ENTRETIENS.accord).toBe("J'accepte les entretiens avec la nutritionniste et j'ai lu ces informations.")
  })
  it('aucun mot interdit dans les textes du client et de la nutritionniste, jamais « alerte »', () => {
    const textes = [CONSENTEMENT_ENTRETIENS, INFORMATION_QUESTIONNAIRE, QUESTION_SCA, REPONSE_SCA, LIBELLES_GROUPES_SCA, LIBELLES_RAPPEL,
      RAPPEL_NUTRITIONNISTE, POSITIONS_SCA, SANS_SEUILS]
    expect(motInterdit(JSON.stringify(textes))).toBeNull()
    expect(JSON.stringify(POSITIONS_SCA) + SANS_SEUILS).not.toMatch(/alerte/i)
  })
})
