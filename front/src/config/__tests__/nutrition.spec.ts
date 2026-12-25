import { describe, expect, it } from 'vitest'
import { CONSENTEMENT_ANALYSE, FAMILLES, INDICATEURS, MOTS_INTERDITS, SOURCES, TRANCHES_COMPTEES, VERSION_ANALYSE, motInterdit } from '../nutrition'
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
