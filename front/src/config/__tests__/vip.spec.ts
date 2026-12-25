import { describe, it, expect } from 'vitest'
import { quantiteEtUnite } from '../vip'

describe('quantiteEtUnite', () => {
  it('accorde les unités en un mot et laisse les symboles invariables', () => {
    expect(quantiteEtUnite(3, 'unité')).toBe('3 unités')
    expect(quantiteEtUnite(1, 'boîte')).toBe('1 boîte')
    expect(quantiteEtUnite(2, 'lots')).toBe('2 lots')
    expect(quantiteEtUnite(1.5, 'kg')).toBe('1,5 kg')
    expect(quantiteEtUnite(2, 'L')).toBe('2 L')
  })

  it('met le pluriel sur le premier mot d’une unité avec son poids net', () => {
    expect(quantiteEtUnite(2, 'paquet de 500 g')).toBe('2 paquets de 500 g')
    expect(quantiteEtUnite(5, 'sachet de 200 g')).toBe('5 sachets de 200 g')
    expect(quantiteEtUnite(1, 'sachet de 1 kg')).toBe('1 sachet de 1 kg')
    expect(quantiteEtUnite(3, 'kg de riz')).toBe('3 kg de riz')
  })

  it('multiplie une unité chiffrée', () => {
    expect(quantiteEtUnite(2, '500 g')).toBe('2 × 500 g')
  })
})
