import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import axios from 'axios'
import RegisterView from '../RegisterView.vue'

// Panneau de la marque : son logo (fichier de public/) ne se charge pas dans les tests
vi.mock('@/components/ui/PanneauMarque.vue', () => ({ default: { render: () => null } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))

async function monter() {
  const vide = { template: '<div />' }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: vide }, { path: '/login', component: vide }, { path: '/register', component: RegisterView }] })
  await router.push('/register')
  await router.isReady()
  return mount(RegisterView, { global: { plugins: [router] } })
}

describe('inscription et accord aux offres', () => {
  afterEach(() => vi.restoreAllMocks())

  it('propose la case des offres, décochée, et envoie accepteOffres', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { message: 'Inscription réussie !' } })
    const vue = await monter()
    const caseOffres = vue.findAll('label').find(l => l.text().startsWith('Recevoir les offres d\'Ahitché'))!.get('input[type="checkbox"]')
    expect((caseOffres.element as HTMLInputElement).checked).toBe(false)
    expect(vue.findAll('input[type="checkbox"]')).toHaveLength(1) // Séparée de toute autre case

    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenLastCalledWith('api/auth/register', expect.objectContaining({ accepteOffres: false }))

    await caseOffres.setValue(true)
    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenLastCalledWith('api/auth/register', expect.objectContaining({ accepteOffres: true }))
  })
})
