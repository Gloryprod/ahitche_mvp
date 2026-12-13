import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import api from '@/stores/api'
import AccordOffres from '../AccordOffres.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { patch: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))
const utilisateur = ref<Record<string, unknown> | null>(null)
const checkSession = vi.fn<() => Promise<void>>(async () => { utilisateur.value = { ...utilisateur.value, accepteOffresLe: null, desinscritMessagesLe: null } })
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: utilisateur, checkSession }) }))
const patch = vi.mocked(api.patch)

describe('accord aux offres dans l’onglet Compte', () => {
  beforeEach(() => {
    patch.mockReset()
    checkSession.mockClear()
  })

  it('relit la session juste après la connexion et ne coche jamais d’avance', async () => {
    utilisateur.value = { username: 'Awa' } // Réponse de la connexion : sans l'accord
    const vue = mount(AccordOffres)
    await flushPromises()
    expect(checkSession).toHaveBeenCalledOnce()
    expect(vue.text()).toContain('Recevoir les offres d\'Ahitché par e-mail et sur WhatsApp. Je peux arrêter à tout moment.')
    expect((vue.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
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
    expect((vue.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true) // Refus : la case revient
  })
})
