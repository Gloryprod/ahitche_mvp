import { describe, expect, it } from 'vitest'
import {
  apercuTexteRegle, controleEnergie, corpsFiche, corpsReperes, corpsSimulation, exemplesRegle, ficheEnFormulaire, formaterGrammes,
  formaterNombre, largeurBarre, nouvelleRegle, valeursEnFormulaire, valeursVides, type Regle,
} from '../reperesNutrition'

// Intl met une espace fine insécable entre les milliers : comparée comme une espace simple
const sansEspacesSpeciales = (t: string) => t.replace(/\s/g, ' ')
const regle = (modif: Partial<Regle> = {}): Regle => ({ id: 'r1', indicateur: 'fruitsLegumes', famille: null, seuil: null, texte: '', famillesSuggerees: [], ...modif })

describe('controleEnergie : avertissement au-delà de 15 % d’écart', () => {
  it('accepte une énergie proche de protéines × 4 + lipides × 9 + glucides × 4', () => {
    // 7 × 4 + 1 × 9 + 78 × 4 = 349 kcal
    expect(controleEnergie({ energieKcal: 360, proteinesG: 7, lipidesG: 1, glucidesG: 78 })).toEqual({ calculeeKcal: 349, incoherente: false })
  })
  it('avertit au-delà de 15 %, pas à 15 % tout juste', () => {
    expect(controleEnergie({ energieKcal: 116, proteinesG: 0, lipidesG: 0, glucidesG: 25 })?.incoherente).toBe(true) // +16 %
    expect(controleEnergie({ energieKcal: 115, proteinesG: 0, lipidesG: 0, glucidesG: 25 })?.incoherente).toBe(false) // +15 %
    expect(controleEnergie({ energieKcal: 84, proteinesG: 0, lipidesG: 0, glucidesG: 25 })?.incoherente).toBe(true) // -16 %
  })
  it('traite le cas sans macronutriments (sel) et ne dit rien tant qu’une valeur manque', () => {
    expect(controleEnergie({ energieKcal: 0, proteinesG: 0, lipidesG: 0, glucidesG: 0 })?.incoherente).toBe(false)
    expect(controleEnergie({ energieKcal: 10, proteinesG: 0, lipidesG: 0, glucidesG: 0 })?.incoherente).toBe(true)
    expect(controleEnergie({ energieKcal: 360, proteinesG: '', lipidesG: 1, glucidesG: 78 })).toBeNull()
  })
})

describe('aperçu d’un texte de règle', () => {
  const valeurs = { ...valeursVides(), fruitsLegumesMinG: 400, lipidesMaxPct: 30 }
  it('remplace {valeur} et {repere} partout, comme le serveur (nombre seul, virgule décimale)', () => {
    const r = regle({ texte: 'Environ {valeur} g, repère {repere} g ({valeur} g).' })
    expect(apercuTexteRegle(r.texte, exemplesRegle(r, valeurs))).toBe('Environ 80 g, repère 400 g (80 g).')
    const lipides = regle({ indicateur: 'lipides', seuil: 32.5, texte: '{valeur} % pour {repere} %' })
    expect(apercuTexteRegle(lipides.texte, exemplesRegle(lipides, valeurs))).toBe('35,5 % pour 32,5 %')
  })
  it('prend le seuil s’il est saisi, sinon la valeur de référence, sinon « … »', () => {
    expect(exemplesRegle(regle({ seuil: 300 }), valeurs).repere).toBe('300')
    expect(exemplesRegle(regle(), valeursVides()).repere).toBe('…')
    expect(exemplesRegle(regle({ indicateur: 'familles', seuil: 8 }), valeurs)).toEqual({ valeur: '6', repere: '8' })
    expect(exemplesRegle(regle({ indicateur: 'familleAbsente', famille: 'poissons' }), valeurs)).toEqual({ valeur: '0', repere: '' })
  })
})

describe('corps envoyés au serveur', () => {
  it('fiche : champs vides à null, textes rognés ; 1 000 g proposé seulement pour « kg »', () => {
    const f = ficheEnFormulaire(null, 'sachet')
    f.famille = 'cereales'
    f.pour100g.energieKcal = 360
    f.source.code = '  FDC 1  '
    expect(corpsFiche(f)).toEqual({
      famille: 'cereales', poidsUniteG: null, partComestiblePct: 100,
      pour100g: { energieKcal: 360, proteinesG: null, lipidesG: null, glucidesG: null },
      source: { base: '', code: 'FDC 1', note: '' }, horsCalcul: false,
    })
    expect(ficheEnFormulaire(null, ' KG ').poidsUniteG).toBe(1000)
    expect(corpsFiche(ficheEnFormulaire(null, 'L')).famille).toBeNull()
  })

  it('repères : famille seulement pour « famille absente » (sans seuil), suggestions dans l’ordre des familles, objectifs vides retirés', () => {
    const v = valeursEnFormulaire({
      ...valeursVides(),
      sourceEnergie: '  OMS  ',
      regles: [
        regle({ id: 'a', seuil: '' as unknown as null, famille: 'oeufs', famillesSuggerees: ['fruits', 'legumes'] }),
        regle({ id: 'b', indicateur: 'familleAbsente', famille: 'poissons', seuil: 4, texte: ' Pas de poisson. ' }),
      ],
      objectifs: ['  Une famille de plus  ', '   '],
    })
    const corps = corpsReperes(v)
    expect(corps.sourceEnergie).toBe('OMS')
    expect(corps.regles).toEqual([
      { id: 'a', indicateur: 'fruitsLegumes', famille: null, seuil: null, texte: '', famillesSuggerees: ['legumes', 'fruits'] },
      { id: 'b', indicateur: 'familleAbsente', famille: 'poissons', seuil: null, texte: 'Pas de poisson.', famillesSuggerees: [] },
    ])
    expect(corps.objectifs).toEqual(['Une famille de plus'])
    expect(corps.coefficients).toEqual({ '6-12': null, '13-17': null, '18-59': null, '60+': null })
  })

  it('nouvelle règle : identifiant court et unique', () => {
    expect(nouvelleRegle([]).id).toBe('r1')
    expect(nouvelleRegle([regle({ id: 'r2' }), regle({ id: '65a1f0c2b3d4e5f6a7b8c9d0' })]).id).toBe('r3')
  })

  it('simulation : personnes vides à 0, seuls les packs choisis, familles dans l’ordre', () => {
    expect(corpsSimulation({ '0-5': 1, '6-12': '', '13-17': 0, '18-59': 2, '60+': '' }, { essentiel: 2, confort: '', equilibre: 0 }, ['fruits', 'cereales'], 'publie')).toEqual({
      foyer: { '0-5': 1, '6-12': 0, '13-17': 0, '18-59': 2, '60+': 0 },
      packs: [{ type: 'essentiel', nombre: 2 }],
      produits: [],
      famillesAilleurs: ['cereales', 'fruits'],
      version: 'publie',
    })
  })
})

describe('formats des chiffres de ReperesLivraisons', () => {
  it('écrit les nombres à la française', () => {
    expect(sansEspacesSpeciales(formaterNombre(12500))).toBe('12 500')
    expect(formaterNombre(28.46, 1)).toBe('28,5')
    expect(formaterNombre(83.4)).toBe('83')
  })
  it('passe en kilogrammes à partir de 1 000 g', () => {
    expect(formaterGrammes(850)).toBe('850 g')
    expect(formaterGrammes(1000)).toBe('1 kg')
    expect(formaterGrammes(12540)).toBe('12,5 kg')
  })
  it('donne une largeur de barre relative à la plus grande famille, visible dès qu’une famille est livrée', () => {
    expect(largeurBarre(5000, 10000)).toBe(50)
    expect(largeurBarre(10, 10000)).toBe(2)
    expect(largeurBarre(0, 10000)).toBe(0)
    expect(largeurBarre(0, 0)).toBe(0)
  })
})
