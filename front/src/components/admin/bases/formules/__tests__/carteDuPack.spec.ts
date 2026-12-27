import { describe, expect, it } from 'vitest'
import { apercuCarte, corpsCarte, erreurSaisie, saisieDuPack, saisieVide, textesAbsents, type SaisieCarte } from '../carteDuPack'

// Textes de la carte d'un pack fictif
const saisie = (champs: Partial<SaisieCarte> = {}): SaisieCarte => ({ ...saisieVide(), ...champs })

describe('textes de la carte d’un pack créé', () => {
  it('n’envoie que les champs remplis ; une seule borne vaut pour les deux', () => {
    expect(corpsCarte(saisie(), true)).toEqual({})
    expect(corpsCarte(saisie({ emoji: ' 🎓 ', cible: '1 étudiant', accroche: ' Les bases. ', repasDe: 20, repasA: 30, heuresA: 2 }), true)).toEqual({
      emoji: '🎓', cible: '1 étudiant', accroche: 'Les bases.', repas: { min: 20, max: 30 }, heures: { min: 2, max: 2 },
    })
    // À la création, la cible est celle du pack, envoyée à part
    expect(corpsCarte(saisie({ cible: '1 étudiant' }), false)).toEqual({})
  })

  it('refuse les fourchettes hors limites ou à l’envers, et un emoji trop long', () => {
    expect(erreurSaisie(saisie({ repasDe: 20, repasA: 30, heuresDe: 2, heuresA: 4 }))).toBe('')
    expect(erreurSaisie(saisie({ repasDe: 30, repasA: 20 }))).toMatch(/^Repas par mois/)
    expect(erreurSaisie(saisie({ repasDe: 1000 }))).toMatch(/^Repas par mois/)
    expect(erreurSaisie(saisie({ heuresDe: 2.5 }))).toMatch(/^Heures gagnées par mois/)
    expect(erreurSaisie(saisie({ heuresDe: 0 }))).toMatch(/^Heures gagnées par mois/)
    expect(erreurSaisie(saisie({ emoji: '🎓🎓🎓🎓🎓🎓🎓🎓🎓' }))).toMatch(/^Emoji/)
    expect(erreurSaisie(saisie({ accroche: '<b>' }))).toMatch(/< et >/)
  })

  it('liste les textes qui manquent encore à la carte', () => {
    expect(textesAbsents(saisie({ cible: 'x', repasDe: 20 }))).toEqual(['accroche', 'heures'])
    expect(textesAbsents(saisie({ cible: 'x', accroche: 'y', repasDe: 20, heuresDe: 2 }))).toEqual([])
  })

  it('aperçu : la carte automatique du site, avec « 20–30 » et « 2h »', () => {
    const carte = apercuCarte('AHI Étudiant', saisie({ cible: '1 étudiant', accroche: 'Les bases.', repasDe: 20, repasA: 30, heuresDe: 2 }), 9000)
    expect(carte).toMatchObject({ nom: 'AHI ÉTUDIANT', emoji: '🌾', couleur: 'savane', niveau: 1, repas: '20–30', heures: '2h', prix: 9000, recommandee: false })
    expect(apercuCarte('', saisie(), null)).toMatchObject({ nom: '…', cible: '…', accroche: '…', repas: '…', heures: '…', prix: 0 })
  })

  it('reprend les valeurs du pack, vides comprises', () => {
    expect(saisieDuPack({
      emoji: '🎓', cible: '1 étudiant', phraseAccroche: '', estimationRepas: { min: 20, max: 30 }, heuresEconomisees: { min: null, max: null },
    })).toEqual({ emoji: '🎓', cible: '1 étudiant', accroche: '', repasDe: 20, repasA: 30, heuresDe: '', heuresA: '' })
  })
})
