import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import api from '@/stores/api'
import { DATE_EN_VIGUEUR, VERSION_CONDITIONS } from '@/config/conditions'
import BandeauConditions from '../BandeauConditions.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { post: vi.fn<Requete>() } }))
const utilisateur = ref<Record<string, unknown> | null>(null)
const checkSession = vi.fn<() => Promise<void>>()
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: utilisateur, checkSession }) }))
const post = vi.mocked(api.post)

async function monter() {
  const vide = { template: '<div />' }
  const router = createRouter({ history: createMemoryHistory(), routes: ['/', '/conditions-generales', '/confidentialite'].map(path => ({ path, component: vide })) })
  await router.push('/')
  await router.isReady()
  return mount(BandeauConditions, { global: { plugins: [router] } })
}
const TITRE = 'Nos conditions générales sont en ligne'

describe('bandeau des conditions générales (espace client)', () => {
  beforeEach(() => { post.mockReset(); checkSession.mockReset() })

  it('affiché seulement pour un client qui n’a pas lu la version en vigueur', async () => {
    for (const [compte, attendu] of [
      [{ role: 'user', conditionsAJour: false }, true],
      [{ role: 'user', conditionsAJour: true }, false],
      [{ role: 'user' }, false], // Réponse de la connexion : champ absent
      [{ role: 'admin', conditionsAJour: false }, false], // Équipe : jamais
    ] as const) {
      utilisateur.value = { ...compte }
      expect((await monter()).text().includes(TITRE)).toBe(attendu)
    }
  })

  it('relit la session juste après la connexion (champ absent), pas sinon', async () => {
    utilisateur.value = { role: 'user' }
    await monter()
    expect(checkSession).toHaveBeenCalledTimes(1)
    checkSession.mockReset()
    utilisateur.value = { role: 'user', conditionsAJour: true }
    await monter()
    utilisateur.value = { role: 'admin' }
    await monter()
    expect(checkSession).not.toHaveBeenCalled()
  })

  it('« J’ai lu » enregistre la version lue et retire le bandeau', async () => {
    utilisateur.value = { role: 'user', conditionsAJour: false }
    const vue = await monter()
    expect(vue.text()).toContain(`Version ${VERSION_CONDITIONS}, en vigueur depuis le ${DATE_EN_VIGUEUR}.`)
    expect(vue.findAll('a').map(a => a.attributes('href'))).toEqual(['/conditions-generales', '/confidentialite'])

    post.mockResolvedValueOnce({ data: { conditionsAJour: true } })
    await vue.get('button').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/api/auth/conditions/lu', { version: VERSION_CONDITIONS })
    expect(utilisateur.value?.conditionsAJour).toBe(true)
    expect(vue.text()).not.toContain(TITRE)
  })

  it('échec : message discret, le bandeau reste', async () => {
    utilisateur.value = { role: 'user', conditionsAJour: false }
    const vue = await monter()
    post.mockRejectedValueOnce(new Error('Réseau'))
    await vue.get('button').trigger('click')
    await flushPromises()
    expect(vue.text()).toContain(TITRE)
    expect(vue.get('[role="status"]').text()).toBe('Votre lecture n\'a pas pu être enregistrée. Réessayez plus tard.')
    expect((vue.get('button').element as HTMLButtonElement).disabled).toBe(false)
  })
})
