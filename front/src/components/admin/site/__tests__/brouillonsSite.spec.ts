import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INFOS_PAR_DEFAUT } from '@/config/contact'
import { TEXTES_FORMULES_DU_CODE } from '@/config/formules'
import { copierInfos } from '@/services/valeursSite'
import { brouillonLisible, cleBrouillon, ecrireBrouillon, effacerBrouillon, jeterBrouillons, lireBrouillon, memeForme } from '../brouillonsSite'

// Stockage en mémoire : le localStorage de jsdom est masqué par celui de Node (sans fichier, il n'existe pas)
function stockage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
}
beforeEach(() => { vi.stubGlobal('localStorage', stockage()) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('brouillon gardé dans le navigateur', () => {
  it('écrit puis relu, par compte et par contenu', () => {
    const infos = { ...copierInfos(INFOS_PAR_DEFAUT), paiement: 'Espèces' }
    expect(ecrireBrouillon('u1', 'infos', infos, 'v2', new Date('2026-12-27T13:02:00Z'))).toBe(true)
    expect(lireBrouillon('u1', 'infos')).toEqual({ valeurs: infos, modifieLe: '2026-12-27T13:02:00.000Z', base: 'v2' })
    expect(lireBrouillon('u2', 'infos')).toBeNull()
    expect(lireBrouillon('u1', 'bandeau')).toBeNull()
    effacerBrouillon('u1', 'infos')
    expect(lireBrouillon('u1', 'infos')).toBeNull()
  })
  it('contenu jamais publié : base nulle', () => {
    ecrireBrouillon('u1', 'faq', [], null)
    expect(lireBrouillon('u1', 'faq')?.base).toBeNull()
  })
  it('illisible ou d\'un autre format : ignoré et effacé', () => {
    localStorage.setItem(cleBrouillon('u1', 'infos'), '{pas du json')
    expect(lireBrouillon('u1', 'infos')).toBeNull()
    expect(localStorage.getItem(cleBrouillon('u1', 'infos'))).toBeNull()
    localStorage.setItem(cleBrouillon('u1', 'bandeau'), JSON.stringify({ format: 99, valeurs: {}, modifieLe: '', base: null }))
    expect(lireBrouillon('u1', 'bandeau')).toBeNull()
    expect(localStorage.getItem(cleBrouillon('u1', 'bandeau'))).toBeNull()
  })
  it('deux onglets sur la même partie : chacun n\'efface que son propre brouillon', async () => {
    // Un module par onglet (identifiant d'onglet tiré au chargement), un seul stockage pour le navigateur
    vi.resetModules()
    const premier = await import('../brouillonsSite')
    vi.resetModules()
    const second = await import('../brouillonsSite')
    premier.ecrireBrouillon('u1', 'faq', ['saisie du premier'], 'v1', new Date('2026-12-27T10:00:00Z'))
    second.ecrireBrouillon('u1', 'faq', ['saisie du second'], 'v1', new Date('2026-12-27T10:05:00Z'))
    expect(premier.lireBrouillon('u1', 'faq')?.valeurs).toEqual(['saisie du second']) // Le plus récent d'abord
    second.effacerBrouillon('u1', 'faq') // Le second publie : son brouillon part, celui du premier reste
    expect(premier.lireBrouillon('u1', 'faq')).toEqual({ valeurs: ['saisie du premier'], modifieLe: '2026-12-27T10:00:00.000Z', base: 'v1' })
    premier.jeterBrouillons('u1', 'faq') // « Reprendre » ou « Effacer » : tous ceux de la partie
    expect(second.lireBrouillon('u1', 'faq')).toBeNull()
  })
  it('plus récent inutile (identique au site) : effacé, le plus ancien utile est proposé', async () => {
    vi.resetModules()
    const premier = await import('../brouillonsSite')
    vi.resetModules()
    const second = await import('../brouillonsSite')
    premier.ecrireBrouillon('u1', 'faq', ['utile'], 'v1', new Date('2026-12-27T10:00:00Z'))
    second.ecrireBrouillon('u1', 'faq', ['comme le site'], 'v1', new Date('2026-12-27T10:05:00Z'))
    const utile = (b: { valeurs: unknown }) => JSON.stringify(b.valeurs) !== JSON.stringify(['comme le site'])
    expect(premier.lireBrouillon('u1', 'faq', utile)?.valeurs).toEqual(['utile'])
    expect(premier.lireBrouillon('u1', 'faq')?.valeurs).toEqual(['utile']) // L'inutile a été effacé
  })
  it('stockage refusé (navigation privée, espace plein) : rien ne casse', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(ecrireBrouillon('u1', 'infos', {}, null)).toBe(false)
    expect(lireBrouillon('u1', 'infos')).toBeNull()
    expect(() => effacerBrouillon('u1', 'infos')).not.toThrow()
    expect(() => jeterBrouillons('u1', 'infos')).not.toThrow()
  })
})

describe('brouillon lisible par le formulaire actuel', () => {
  it('même forme : mêmes clés et mêmes types, récursivement', () => {
    expect(memeForme({ a: '', b: { c: 1 } }, { a: 'x', b: { c: 2 } })).toBe(true)
    expect(memeForme({ a: '' }, { a: 'x', b: 1 })).toBe(false)
    expect(memeForme({ a: '', b: 1 }, { a: 'x' })).toBe(false)
    expect(memeForme({ a: '' }, { a: 3 })).toBe(false)
    expect(memeForme(['lundi'], ['mardi', 'samedi'])).toBe(true)
    expect(memeForme(['lundi'], ['mardi', 2])).toBe(false)
  })
  it('infos, listes et cartes des formules', () => {
    const infos = copierInfos(INFOS_PAR_DEFAUT)
    expect(brouillonLisible('infos', { ...infos, paiement: 'Espèces' }, infos)).toBe(true)
    expect(brouillonLisible('infos', { ...infos, messages: 'ancien format' }, infos)).toBe(false)
    const question = { id: 'q-1', question: 'Où ?', reponse: 'Ici.', visible: true, lien: { texte: '', vers: '' } }
    expect(brouillonLisible('faq', [question], [])).toBe(true)
    expect(brouillonLisible('faq', [{ ...question, lien: null }], [])).toBe(false)
    expect(brouillonLisible('formules', TEXTES_FORMULES_DU_CODE, {})).toBe(true)
    expect(brouillonLisible('formules', { 'ahi-essentiel': { afficher: true } }, {})).toBe(false)
  })
})
