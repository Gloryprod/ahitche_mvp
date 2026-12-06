import { describe, expect, it } from 'vitest'
import {
  apercuTexteRegle, controleEnergie, corpsActivation, corpsFiche, corpsModificationAnalyse, corpsReperes, corpsSimulation, detailsMois,
  etatAlimentation, exemplesRegle, ficheEnFormulaire, formaterGrammes, formaterNombre, formaterPeriode, largeurBarre, modeleFichesMarkdown,
  nomModeleFiches, nomMois, nouvelleRegle, reglagesIdentiques, valeursEnFormulaire, valeursVides, type FicheNutrition, type ProduitFiche, type Regle,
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

// ---------- Espace client (lot 2) ----------

describe('état de l’onglet « Alimentation »', () => {
  const analyse = (active: boolean, version = '2026-12-v2') => ({ active, date: '2026-12-03T10:00:00.000Z', version })
  it('« Bientôt » tant que l’admin n’a pas ouvert l’analyse, même déjà activée', () => {
    expect(etatAlimentation({ ouvertClients: false, analyse: null })).toBe('bientot')
    expect(etatAlimentation({ ouvertClients: false, analyse: analyse(true) })).toBe('bientot')
  })
  it('consentement tant que l’analyse n’est pas active, ou l’a été avec un autre texte', () => {
    expect(etatAlimentation({ ouvertClients: true, analyse: null })).toBe('inactive')
    expect(etatAlimentation({ ouvertClients: true, analyse: analyse(false) })).toBe('inactive')
    expect(etatAlimentation({ ouvertClients: true, analyse: analyse(true, '2026-10-v1') })).toBe('inactive')
  })
  it('repères quand l’analyse est active avec la version en vigueur', () => {
    expect(etatAlimentation({ ouvertClients: true, analyse: analyse(true) })).toBe('active')
  })
})

describe('corps envoyés pour l’analyse des livraisons', () => {
  it('activation : version du texte, accord pris de la case seulement, familles connues dans l’ordre et sans doublon', () => {
    expect(corpsActivation({ consentement: true, accordWhatsApp: false, famillesAilleurs: ['poissons', 'viandes', 'inconnue', 'poissons'] })).toEqual({
      consentement: true, version: '2026-12-v2', accordWhatsApp: false, famillesAilleurs: ['viandes', 'poissons'],
    })
    expect(corpsActivation({ consentement: false, accordWhatsApp: true, famillesAilleurs: [] }).consentement).toBe(false)
  })
  it('modification : familles et accord WhatsApp seulement', () => {
    expect(corpsModificationAnalyse({ accordWhatsApp: true, famillesAilleurs: ['fruits', 'legumes'] })).toEqual({ famillesAilleurs: ['legumes', 'fruits'], accordWhatsApp: true })
  })
  it('compare les réglages sans tenir compte de l’ordre des cases cochées', () => {
    expect(reglagesIdentiques({ accordWhatsApp: false, famillesAilleurs: ['fruits', 'legumes'] }, { accordWhatsApp: false, famillesAilleurs: ['legumes', 'fruits'] })).toBe(true)
    expect(reglagesIdentiques({ accordWhatsApp: true, famillesAilleurs: [] }, { accordWhatsApp: false, famillesAilleurs: [] })).toBe(false)
  })
})

describe('période et historique', () => {
  it('écrit la période à l’heure de Cotonou, avec le nombre de livraisons', () => {
    expect(formaterPeriode({ du: '2026-09-04T23:30:00.000Z', au: '2026-12-03T10:00:00.000Z', livraisons: 3 }))
      .toBe('Livraisons du 5 septembre 2026 au 3 décembre 2026 · 3 livraisons')
    expect(formaterPeriode({ du: '2026-09-05T00:00:00.000Z', au: '2026-12-03T00:00:00.000Z', livraisons: 1 })).toMatch(/· 1 livraison$/)
  })
  it('nomme le mois avec une majuscule', () => {
    expect(nomMois('2026-12')).toBe('Décembre 2026')
    expect(nomMois('2026-01')).toBe('Janvier 2026')
  })
  it('détaille un mois sans inventer les valeurs absentes', () => {
    expect(detailsMois({ mois: '2026-11', livraisons: 2, famillesPresentes: 7, fruitsLegumesGParPersonneJour: 82.4, joursRepas: 28 }))
      .toBe('2 livraisons · 7 familles sur 12 · fruits et légumes ≈ 82 g par personne et par jour · ≈ 28 jours de repas')
    expect(detailsMois({ mois: '2026-10', livraisons: 1, famillesPresentes: 1, fruitsLegumesGParPersonneJour: null, joursRepas: null }))
      .toBe('1 livraison · 1 famille sur 12')
    expect(detailsMois({ mois: '2026-09', livraisons: 0, famillesPresentes: null, fruitsLegumesGParPersonneJour: null, joursRepas: null })).toBe('Aucune livraison')
  })
})

describe('modèle Markdown des fiches nutritionnelles', () => {
  const fiche = (modif: Partial<FicheNutrition> = {}): FicheNutrition => ({
    famille: 'cereales', poidsUniteG: 1000, partComestiblePct: 100,
    pour100g: { energieKcal: 350, proteinesG: 7.5, lipidesG: 0.5, glucidesG: 78 },
    source: { base: 'USDA FoodData Central', code: 'FDC 000000', note: '' }, horsCalcul: false, etat: 'Validée', ...modif,
  })
  const produit = (modif: Partial<ProduitFiche> = {}): ProduitFiche => ({
    produitId: 'p1', reference: 'P01', nom: 'Riz test', type: 'P', unite: 'kg', statut: 'disponible', fiche: fiche(), ...modif,
  })
  const date = new Date('2026-12-04T23:30:00.000Z') // 5 décembre à Cotonou
  const tableau = (produits: ProduitFiche[]) => modeleFichesMarkdown(produits, date).split('\n').filter(l => l.startsWith('|'))

  it('nomme le fichier du jour à Cotonou', () => {
    expect(nomModeleFiches(date)).toBe('fiches-nutritionnelles-2026-12-05.md')
  })

  it('donne le titre, l’explication, les familles et les sources, puis l’en-tête attendu par le serveur', () => {
    const md = modeleFichesMarkdown([produit()], date)
    expect(md.startsWith('# Fiches nutritionnelles Ahitché\n')).toBe(true)
    expect(md).toContain('Modèle du 05/12/2026')
    expect(md).toContain('- Légumineuses, noix et graines')
    expect(md).toContain('- Ciqual (ANSES)')
    expect(md).toContain("- **Poids d'une unité (g)** : le poids en grammes d'une unité du produit (colonne Unité).")
    expect(md).not.toContain('Unités :')
    expect(tableau([produit()]).slice(0, 2)).toEqual([
      "| Référence | Produit | Unité | Famille | Poids d'une unité (g) | Part comestible (%) | Énergie (kcal) | Protéines (g) | Lipides (g) | Glucides (g) | Source | Code | Note | Hors calcul |",
      '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ])
  })

  it('pré-remplit une fiche existante, avec l’unité, la virgule décimale et le nom de la famille', () => {
    expect(tableau([produit()])[2]).toBe('| P01 | Riz test | kg | Céréales | 1000 | 100 | 350 | 7,5 | 0,5 | 78 | USDA FoodData Central | FDC 000000 |  | non |')
  })

  it('laisse vide la ligne d’un produit sans fiche (unité comprise), et la référence d’un produit qui n’en a pas', () => {
    expect(tableau([produit({ reference: null, nom: 'Gari test', unite: 'sachet', fiche: null })])[2]).toBe(`|  | Gari test | sachet |${'  |'.repeat(11)}`)
  })

  it('échappe les barres verticales et remplace les retours à la ligne d’une note', () => {
    const f = fiche({ source: { base: 'Autre', code: 'A|B', note: 'Étiquette | fournisseur\nlue le 01/12' }, horsCalcul: true, pour100g: { energieKcal: null, proteinesG: null, lipidesG: null, glucidesG: null } })
    const ligne = tableau([produit({ nom: 'Lait | test', fiche: f })])[2]
    expect(ligne).toBe(String.raw`| P01 | Lait \| test | kg | Céréales | 1000 | 100 |  |  |  |  | Autre | A\|B | Étiquette \| fournisseur lue le 01/12 | oui |`)
    // Chaque ligne garde 14 cellules : 15 barres non échappées
    expect(ligne?.match(/(?<!\\)\|/g)).toHaveLength(15)
  })
})
