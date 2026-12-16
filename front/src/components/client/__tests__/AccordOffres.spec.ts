import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import api from '@/stores/api'
import AccordOffres from '../AccordOffres.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), patch: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))
const utilisateur = ref<Record<string, unknown> | null>(null)
const checkSession = vi.fn<() => Promise<void>>(async () => { utilisateur.value = { ...utilisateur.value, accepteOffresLe: null, desinscritMessagesLe: null } })
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: utilisateur, checkSession }) }))
const get = vi.mocked(api.get)
const patch = vi.mocked(api.patch)
const caseOffres = (vue: ReturnType<typeof mount>) => vue.get('input[type="checkbox"]').element as HTMLInputElement
const LIVRE_SANS_ACCORD = 'Vous recevez nos offres parce que vous avez déjà été livré. Décochez la case pour les refuser.'

describe('accord aux offres dans l’onglet Compte', () => {
  beforeEach(() => {
    get.mockReset()
    patch.mockReset()
    checkSession.mockClear()
  })

  describe('lecture de l’état impossible (GET /api/auth/offres en échec) : état de la session', () => {
    beforeEach(() => {
      get.mockRejectedValue(new Error('Réseau')) // Bloc : une fonction renvoyée serait appelée comme nettoyage
    })

    it('relit la session juste après la connexion et ne coche jamais d’avance', async () => {
      utilisateur.value = { username: 'Awa' } // Réponse de la connexion : sans l'accord
      const vue = mount(AccordOffres)
      await flushPromises()
      expect(checkSession).toHaveBeenCalledOnce()
      expect(vue.text()).toContain('Recevoir les offres d\'Ahitché par e-mail et sur WhatsApp. Je peux arrêter à tout moment.')
      expect(caseOffres(vue).checked).toBe(false)
    })

    it('enregistre l’accord et affiche l’état renvoyé par le serveur', async () => {
      utilisateur.value = { username: 'Awa', accepteOffresLe: null, desinscritMessagesLe: '2026-11-15T10:00:00.000Z' }
      const vue = mount(AccordOffres)
      await flushPromises()
      expect(checkSession).not.toHaveBeenCalled()
      expect(vue.text()).toContain('Vous ne recevez plus nos informations ni nos offres depuis le')

      patch.mockResolvedValueOnce({ data: { accepteOffresLe: '2026-12-08T10:00:00.000Z', desinscritMessagesLe: null } })
      await vue.get('input[type="checkbox"]').setValue(true)
      await flushPromises()
      expect(patch).toHaveBeenCalledWith('/api/auth/offres', { accepte: true })
      expect(vue.text()).toContain('Accord donné le 8 déc. 2026.')
      expect(vue.text()).not.toContain('Vous ne recevez plus nos informations ni nos offres')

      patch.mockRejectedValueOnce(new Error('Réseau'))
      await vue.get('input[type="checkbox"]').setValue(false)
      await flushPromises()
      expect(patch).toHaveBeenLastCalledWith('/api/auth/offres', { accepte: false })
      expect(caseOffres(vue).checked).toBe(true) // Refus : la case revient
    })
  })

  it('client livré sans accord : case cochée ; la décocher enregistre un refus', async () => {
    utilisateur.value = { username: 'Awa' }
    get.mockResolvedValueOnce({ data: { accepteOffresLe: null, refusOffresLe: null, desinscritMessagesLe: null, livre: true, recoitOffres: true } })
    const vue = mount(AccordOffres)
    await flushPromises()
    expect(get).toHaveBeenCalledWith('/api/auth/offres')
    expect(checkSession).not.toHaveBeenCalled()
    expect(caseOffres(vue).checked).toBe(true)
    expect(vue.text()).toContain(LIVRE_SANS_ACCORD)

    patch.mockResolvedValueOnce({ data: { accepteOffresLe: null, refusOffresLe: '2026-12-16T10:00:00.000Z', desinscritMessagesLe: null, recoitOffres: false } })
    await vue.get('input[type="checkbox"]').setValue(false)
    await flushPromises()
    expect(patch).toHaveBeenCalledWith('/api/auth/offres', { accepte: false })
    expect(caseOffres(vue).checked).toBe(false)
    expect(vue.text()).toContain('Vous avez refusé nos offres le 16 déc. 2026.')
    expect(vue.text()).not.toContain(LIVRE_SANS_ACCORD)
  })

  it('refus déjà enregistré : case décochée à l’ouverture, même pour un client livré', async () => {
    utilisateur.value = { username: 'Awa' }
    get.mockResolvedValueOnce({ data: { accepteOffresLe: null, refusOffresLe: '2026-12-10T10:00:00.000Z', desinscritMessagesLe: null, livre: true, recoitOffres: false } })
    const vue = mount(AccordOffres)
    await flushPromises()
    expect(caseOffres(vue).checked).toBe(false)
    expect(vue.text()).toContain('Vous avez refusé nos offres le 10 déc. 2026.')
    expect(vue.text()).not.toContain(LIVRE_SANS_ACCORD)
  })
})
