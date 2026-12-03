import { describe, expect, it } from 'vitest'
import { FAMILLES, INDICATEURS, MOTS_INTERDITS, SOURCES, TRANCHES_COMPTEES, motInterdit } from '../nutrition'
import ReperesLivraisons from '@/components/nutrition/ReperesLivraisons.vue?raw'
import ValeursNutritionnelles from '@/components/admin/nutrition/ValeursNutritionnelles.vue?raw'
import ReperesRegles from '@/components/admin/nutrition/ReperesRegles.vue?raw'
import SimulationReperes from '@/components/admin/nutrition/SimulationReperes.vue?raw'
import NavigationNutrition from '@/components/admin/nutrition/NavigationNutrition.vue?raw'
import servicesReperes from '@/services/reperesNutrition.ts?raw'

describe('constantes des repères alimentaires (miroir de back/src/config/nutrition.js)', () => {
  it('garde les 12 familles, les sources, les tranches comptées et les indicateurs du serveur', () => {
    expect(FAMILLES.map(f => f.code)).toEqual([
      'cereales', 'racines', 'legumes', 'fruits', 'viandes', 'oeufs', 'poissons', 'legumineuses', 'laitiers', 'huiles', 'sucres', 'divers',
    ])
    expect(SOURCES).toEqual(['USDA FoodData Central', 'Ciqual (ANSES)', 'Étiquette du produit', 'Autre'])
    expect(TRANCHES_COMPTEES).not.toContain('0-5')
    expect(INDICATEURS).toEqual(['fruitsLegumes', 'lipides', 'familles', 'familleAbsente'])
    expect(MOTS_INTERDITS).toHaveLength(29)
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
    ['ReperesRegles.vue', ReperesRegles],
    ['SimulationReperes.vue', SimulationReperes],
    ['NavigationNutrition.vue', NavigationNutrition],
    ['services/reperesNutrition.ts', servicesReperes],
  ])('%s ne contient aucun mot interdit', (_fichier, source) => {
    expect(motInterdit(source)).toBeNull()
  })
})
