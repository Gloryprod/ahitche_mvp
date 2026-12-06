import { describe, expect, it } from 'vitest'
import { etatSaisies, lireNombre, normaliserUnite, synthesePacks, uniteChangee, type PackReferentiel, type ProduitReferentiel } from '../referentielCalcul'

const produit = (id: string, prix: number | null, quantites: Record<string, number | null>, type: ProduitReferentiel['type'] = 'base fixe'): ProduitReferentiel => ({
  id, reference: id.toUpperCase(), nom: `Produit ${id}`, type, unite: 'kg', prix, quantites, statut: 'disponible', categorie: null,
})
const pack = (type: string, prixVente: number | null): PackReferentiel => ({
  type, slug: `ahi-${type}`, nom: `AHI ${type}`, statut: 'actif', bientotDisponible: false, ordre: 1, prixVente,
})

describe('lecture d’une cellule', () => {
  it('accepte la virgule, les espaces de milliers et le vide (absent)', () => {
    expect(lireNombre('1,5')).toEqual({ valeur: 1.5 })
    expect(lireNombre('10 800')).toEqual({ valeur: 10800 })
    expect(lireNombre('  ')).toEqual({ valeur: null })
    expect(lireNombre('0')).toEqual({ valeur: 0 })
  })
  it('refuse un nombre négatif ou illisible', () => {
    expect(lireNombre('-2').erreur).toBe('Nombre négatif refusé.')
    expect(lireNombre('2kg').erreur).toBe('Nombre illisible.')
    expect(lireNombre('1e3').erreur).toBe('Nombre illisible.')
  })
})

describe('lignes envoyées', () => {
  const produits = [produit('p1', 1000, { essentiel: 2, confort: 4 }), produit('p2', 500, { essentiel: 1 }), produit('v1', 300, {}, 'extra')]
  const types = ['essentiel', 'confort']

  it('n’envoie que les produits et les champs modifiés', () => {
    const etat = etatSaisies(produits, { p1: { prix: '1200', quantites: { essentiel: '2', confort: '5' } }, p2: { prix: '500' } }, types)
    expect(etat.lignes).toEqual([{ reference: 'P1', produit: 'Produit p1', prix: 1200, quantites: { confort: 5 } }])
    expect([...etat.modifiees].sort()).toEqual(['p1:prix', 'p1:q:confort'])
  })
  it('un champ vidé devient null (absent du pack)', () => {
    const etat = etatSaisies(produits, { p2: { quantites: { essentiel: '' } } }, types)
    expect(etat.lignes).toEqual([{ reference: 'P2', produit: 'Produit p2', quantites: { essentiel: null } }])
    expect(etat.produits[1]?.quantites.essentiel).toBeNull()
  })
  it('signale les cellules illisibles sans les envoyer', () => {
    const etat = etatSaisies(produits, { p1: { prix: '-5' }, p2: { quantites: { confort: 'deux' } } }, types)
    expect(etat.lignes).toEqual([])
    expect(etat.erreurs).toEqual({ 'p1:prix': 'Nombre négatif refusé.', 'p2:q:confort': 'Nombre illisible.' })
    expect(etat.modifiees.size).toBe(2)
    expect(etat.produits[0]?.prix).toBe(1000) // La synthèse garde la valeur de la base
  })
  it('refuse un prix vidé (le serveur garderait l’ancien sans le dire)', () => {
    expect(etatSaisies(produits, { p1: { prix: '' } }, types).erreurs).toEqual({ 'p1:prix': 'Prix obligatoire.' })
    expect(etatSaisies([produit('p9', null, {})], { p9: { prix: '' } }, types).modifiees.size).toBe(0)
  })
  it('un produit variable entre dans un pack quand on lui donne une quantité', () => {
    const etat = etatSaisies(produits, { v1: { prix: '350', quantites: { essentiel: '3' } } }, types)
    expect(etat.lignes).toEqual([{ reference: 'V1', produit: 'Produit v1', prix: 350, quantites: { essentiel: 3 } }])
    expect(etat.produits[2]?.quantites.essentiel).toBe(3)
  })
})

describe('unité changée dans la grille', () => {
  const types = ['essentiel', 'confort']
  const coquillettes = produit('p1', 1000, { essentiel: 2, confort: 4 }) // 1 000 F le kg
  const autre = produit('p2', 500, { essentiel: 1 })

  it('compare les unités comme le serveur (casse, accents, tirets, espaces)', () => {
    expect(normaliserUnite('  Sachet-200  G ')).toBe('sachet 200 g')
    expect(uniteChangee('kg', 'KG')).toBe(false)
    expect(uniteChangee('boîte', 'Boite')).toBe(false)
    expect(uniteChangee('kg', 'sachet 200 g')).toBe(true)
  })
  it('simple changement d’écriture : envoyé sans conversion, rien de converti', () => {
    const etat = etatSaisies([coquillettes], { p1: { unite: 'KG' } }, types)
    expect(etat.lignes).toEqual([{ reference: 'P1', produit: 'Produit p1', unite: 'KG' }])
    expect(etat.unitesChangees.size).toBe(0)
    expect(etat.converties.size).toBe(0)
    expect(etat.erreurs).toEqual({})
  })
  it('unité remise à l’identique : aucun changement', () => {
    expect(etatSaisies([coquillettes], { p1: { unite: ' kg ', conversion: '5' } }, types).lignes).toEqual([])
  })
  it('vrai changement : conversion obligatoire, entre 0 et 1 000', () => {
    const sans = etatSaisies([coquillettes], { p1: { unite: 'sachet 200 g' } }, types)
    expect(sans.unitesChangees.has('p1')).toBe(true)
    expect(sans.erreurs).toEqual({ 'p1:conversion': 'Conversion obligatoire.' })
    expect(sans.produits[0]?.quantites).toEqual({ essentiel: 2, confort: 4 }) // Rien de converti sans facteur
    expect(etatSaisies([coquillettes], { p1: { unite: 'sachet', conversion: '0' } }, types).erreurs['p1:conversion']).toBe('Conversion à 0 impossible.')
    expect(etatSaisies([coquillettes], { p1: { unite: 'sachet', conversion: '1001' } }, types).erreurs['p1:conversion']).toBe('1 000 au plus.')
    expect(etatSaisies([coquillettes], { p1: { unite: '  ' } }, types).erreurs).toEqual({ 'p1:unite': 'Unité obligatoire.' })
  })
  it('conversion saisie : prix ÷ N, quantités × N marquées « converties », synthèse identique', () => {
    const parametres = { coefficient: 1.23, margeCiblePct: 20 }
    const packs = [pack('essentiel', 25000), pack('confort', 50000)]
    const avant = synthesePacks([coquillettes, autre], packs, parametres)
    const etat = etatSaisies([coquillettes, autre], { p1: { unite: 'sachet 200 g', conversion: '5' } }, types)
    expect(etat.erreurs).toEqual({})
    expect(etat.produits[0]).toMatchObject({ unite: 'sachet 200 g', prix: 200, quantites: { essentiel: 10, confort: 20 } })
    expect([...etat.converties].sort()).toEqual(['p1:q:confort', 'p1:q:essentiel'])
    expect([...etat.modifiees].sort()).toEqual(['p1:prix', 'p1:unite']) // Prix proposé : marqué comme modifié
    expect(synthesePacks(etat.produits, packs, parametres)).toEqual(avant)
    // Corps : unité, conversion et prix ; les quantités converties restent au serveur
    expect(etat.lignes).toEqual([{ reference: 'P1', produit: 'Produit p1', unite: 'sachet 200 g', conversion: 5, prix: 200 }])
  })
  it('prix proposé arrondi au franc et modifiable ; quantités touchées envoyées telles quelles', () => {
    const etat = etatSaisies([produit('p1', 1000, { essentiel: 1.5, confort: 4 })], { p1: { unite: 'sachet', conversion: '3', prix: '350', quantites: { confort: '10' } } }, types)
    expect(etat.lignes).toEqual([{ reference: 'P1', produit: 'Produit p1', unite: 'sachet', conversion: 3, prix: 350, quantites: { confort: 10 } }])
    expect(etat.produits[0]?.quantites).toEqual({ essentiel: 4.5, confort: 10 })
    expect([...etat.converties]).toEqual(['p1:q:essentiel'])
    expect(etatSaisies([produit('p1', 1000, { essentiel: 1 })], { p1: { unite: 'sachet', conversion: '3' } }, types).lignes[0]?.prix).toBe(333)
  })
  it('quantité saisie égale à la valeur convertie : pas envoyée (le serveur la convertit pareil)', () => {
    const etat = etatSaisies([coquillettes], { p1: { unite: 'sachet', conversion: '5', quantites: { essentiel: '10', confort: '4' } } }, types)
    expect(etat.lignes[0]?.quantites).toEqual({ confort: 4 }) // 4 sachets voulus, pas 20
  })
  it('conversion sans prix connu : le prix de la nouvelle unité est exigé', () => {
    const etat = etatSaisies([produit('p9', null, { essentiel: 1 })], { p9: { unite: 'sachet', conversion: '5' } }, types)
    expect(etat.erreurs).toEqual({ 'p9:prix': 'Prix de la nouvelle unité obligatoire.' })
    expect(etatSaisies([coquillettes], { p1: { unite: 'sachet', conversion: '5', prix: '' } }, types).erreurs['p1:prix']).toBe('Prix de la nouvelle unité obligatoire.')
  })
})

describe('synthèse des packs', () => {
  const parametres = { coefficient: 1.23, margeCiblePct: 20 }

  it('calcule matières, coût réel, prix calculé et marge (arrondi à la fin)', () => {
    const produits = [produit('p1', 7230, { essentiel: 2 }), produit('p2', 100, { essentiel: 0 }), produit('v1', 999, { confort: 5 }, 'extra')]
    const [s] = synthesePacks(produits, [pack('essentiel', 25000)], parametres)
    expect(s).toMatchObject({ nbProduits: 1, prixManquants: 0, coutMatieres: 14460, coutReel: 17786, prixCalcule: 22232, prixVente: 25000, complet: true })
    expect(s?.margeReellePct).toBe(28.9) // (25 000 − 17 785,8) ÷ 25 000
  })
  it('compte un produit variable qui a une quantité dans le pack', () => {
    const produits = [produit('p1', 1000, { essentiel: 2 }), produit('v1', 500, { essentiel: 3 }, 'extra'), produit('v2', 800, {}, 'extra')]
    expect(synthesePacks(produits, [pack('essentiel', 10000)], parametres)[0]).toMatchObject({ nbProduits: 2, coutMatieres: 3500 })
  })
  it('donne une marge négative si le pack est vendu sous le coût', () => {
    const [s] = synthesePacks([produit('p1', 10000, { essentiel: 1 })], [pack('essentiel', 10000)], parametres)
    expect(s?.margeReellePct).toBe(-23)
  })
  it('n’affiche pas de coût réel tant qu’un prix manque', () => {
    const produits = [produit('p1', 1000, { essentiel: 1 }), produit('p2', null, { essentiel: 2 }), produit('p3', null, { essentiel: 1 })]
    const [s] = synthesePacks(produits, [pack('essentiel', 5000)], parametres)
    expect(s).toMatchObject({ prixManquants: 2, coutMatieres: 1000, complet: false, coutReel: null, prixCalcule: null, margeReellePct: null })
  })
  it('laisse le prix calculé à définir sans coefficient ou sans marge cible', () => {
    const produits = [produit('p1', 1000, { essentiel: 1 })]
    expect(synthesePacks(produits, [pack('essentiel', 2000)], { coefficient: null, margeCiblePct: 20 })[0]).toMatchObject({ coutReel: null, prixCalcule: null, margeReellePct: null })
    expect(synthesePacks(produits, [pack('essentiel', 2000)], { coefficient: 1.23, margeCiblePct: null })[0]).toMatchObject({ coutReel: 1230, prixCalcule: null, margeReellePct: 38.5 })
  })
  it('sans prix de vente ni produit : pas de marge', () => {
    const [sansPrix, vide] = synthesePacks([produit('p1', 1000, { essentiel: 1 })], [pack('essentiel', null), pack('confort', 5000)], parametres)
    expect(sansPrix?.margeReellePct).toBeNull()
    expect(vide).toMatchObject({ nbProduits: 0, complet: false, coutReel: null })
  })
})
