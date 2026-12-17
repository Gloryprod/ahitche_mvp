import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import LoginView from '../LoginView.vue'
import ResetPassword from '../ResetPassword.vue'

vi.mock('@/components/ui/PanneauMarque.vue', () => ({ default: { render: () => null } }))
// Code des espaces préchargé par la connexion : sans intérêt ici (et import circulaire avec le routeur)
vi.mock('@/router/routes', () => ({ chargerEspaceAdmin: vi.fn<() => Promise<void>>(async () => {}), chargerEspaceClient: vi.fn<() => Promise<void>>(async () => {}), chargerTableauDeBord: vi.fn<() => Promise<void>>(async () => {}) }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))

async function monter(vue: object, adresse: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }, { path: '/:chemin(.*)*', component: vue }],
  })
  await router.push(adresse)
  await router.isReady()
  return mount(vue, { attachTo: document.body, global: { plugins: [router] } })
}
const relies = (vue: VueWrapper, ids: string[]) => {
  for (const id of ids) {
    expect(vue.find(`label[for="${id}"]`).exists()).toBe(true)
    expect(vue.find(`input#${id}`).exists()).toBe(true)
  }
}

describe('connexion et réinitialisation : étiquettes reliées aux champs', () => {
  it('connexion, puis « Mot de passe oublié » avec le focus sur son champ', async () => {
    const vue = await monter(LoginView, '/login')
    relies(vue, ['connexion-email', 'connexion-mot-de-passe'])
    await vue.findAll('button').find(b => b.text().includes('Mot de passe oublié'))!.trigger('click')
    await flushPromises()
    relies(vue, ['oubli-email'])
    expect(document.activeElement!.id).toBe('oubli-email')
    await vue.findAll('button').find(b => b.text().includes('Retour à la connexion'))!.trigger('click')
    await flushPromises()
    expect(document.activeElement!.id).toBe('connexion-email')
    vue.unmount()
  })

  it('réinitialisation du mot de passe', async () => {
    const vue = await monter(ResetPassword, '/reset-password/jeton')
    relies(vue, ['nouveau-mot-de-passe', 'confirmation-mot-de-passe'])
    expect(vue.findAll('label:not([for])')).toHaveLength(0)
    vue.unmount()
  })
})
