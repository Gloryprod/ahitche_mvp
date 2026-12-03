import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { FAMILLES } from '@/config/nutrition'
import type { ResultatReperes } from '@/services/reperesNutrition'
import ReperesLivraisons from '../ReperesLivraisons.vue'

const ENCADRE = 'Estimation, pas un bilan : calculée sur les seuls produits livrés par Ahitché, pour l\'ensemble de votre foyer. Elle ne tient pas compte de ce que vous achetez ailleurs, de vos restes ni de vos réserves, et ne dit rien de la santé de chacun. Ces conseils ne remplacent pas l\'avis d\'un professionnel de santé.'

// Résultat fictif, de la forme de calculerReperes (back/src/services/reperesLivraisonsService.js)
const resultat = (modif: Partial<ResultatReperes> = {}): ResultatReperes => ({
  equivalentsAdultes: 2.5,
  joursCouverts: 30,
  energieTotaleKcal: 150000,
  joursRepas: 30,
  familles: FAMILLES.map(f => ({
    code: f.code, nom: f.nom, grammes: f.code === 'cereales' ? 12500 : 0, gParPersonneJour: f.code === 'cereales' ? 167 : null, energieKcal: 0,
    presente: f.code === 'cereales', ailleurs: f.code === 'poissons', produits: f.code === 'cereales' ? [{ nom: 'Riz local', grammes: 12500 }] : [],
  })),
  famillesPresentes: 1,
  fruitsLegumesGParPersonneJour: 80,
  lipidesPctEnergie: 28.4,
  produitsNonComptes: ['Produit sans fiche', 'Lait'],
  reperes: [{ id: 'fl', indicateur: 'fruitsLegumes', etat: 'a-completer', texte: 'Vos livraisons contiennent peu de légumes : environ 80 g.', valeur: 80, famillesSuggerees: ['fruits', 'legumes'] }],
  indicateursEvalues: ['fruitsLegumes', 'lipides'],
  ...modif,
})

describe('ReperesLivraisons', () => {
  it('affiche l’encadré mot pour mot, les trois chiffres et la mention des 0 à 5 ans', () => {
    const texte = mount(ReperesLivraisons, { props: { resultat: resultat() } }).text()
    expect(texte).toContain(ENCADRE)
    expect(texte).toContain('≈ 30')
    expect(texte).toContain('1 sur 12')
    expect(texte).toContain('≈ 80 g')
    expect(texte).toContain('Les enfants de 0 à 5 ans ne sont pas comptés dans ces repères.')
    expect(texte).toContain('2 produits non comptés')
  })

  it('sépare les suggestions des repères, dans un cadre étiqueté comme une offre', () => {
    const vue = mount(ReperesLivraisons, { props: { resultat: resultat() } })
    const cadre = vue.get('aside')
    expect(cadre.text()).toContain('Suggestion Ahitché (produit en vente)')
    expect(cadre.findAll('li').map(li => li.text())).toEqual(['Légumes', 'Fruits'])
    expect(cadre.text()).not.toContain('peu de légumes')
    // Fruits et légumes à compléter, matières grasses sans alerte
    expect(vue.text()).toContain('Repère atteint')
    expect(vue.text()).toContain('Matières grasses (28,4 % de l\'énergie)')
    expect(vue.text()).not.toMatch(/Repère atteint[^]*Fruits et légumes/)
  })

  it('n’affiche « Repère atteint » que pour un indicateur comparé à un repère', () => {
    const texte = mount(ReperesLivraisons, { props: { resultat: resultat({ indicateursEvalues: ['fruitsLegumes'] }) } }).text()
    expect(texte).not.toContain('Repère atteint')
  })

  it('signale les familles complétées hors Ahitché et n’invente rien quand une valeur manque', () => {
    const texte = mount(ReperesLivraisons, {
      props: { resultat: resultat({ joursRepas: null, fruitsLegumesGParPersonneJour: null, lipidesPctEnergie: null, reperes: [], produitsNonComptes: [] }) },
    }).text()
    expect(texte).toContain('complétée hors Ahitché')
    expect(texte).toContain('Non calculé pour le moment.')
    expect(texte).toContain('Aucun repère calculé pour le moment.')
    expect(texte).not.toContain('Suggestion Ahitché')
    expect(texte).not.toContain('non compté')
  })
})
