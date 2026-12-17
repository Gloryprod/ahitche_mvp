import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import NavBar from '../NavBar.vue'

// Logos (fichiers de public/) : ils ne se chargent pas dans les tests
vi.mock('@/components/ui/PanneauMarque.vue', () => ({ default: { render: () => null } }))
vi.mock('/logo-ahitche-96.webp', () => ({ default: '/logo-ahitche-96.webp' }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))

async function monter() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })
  await router.push('/')
  await router.isReady()
  return mount(NavBar, { attachTo: document.body, global: { plugins: [router] } })
}
const bouton = () => document.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!
const fenetre = () => document.querySelector<HTMLElement>('[role="dialog"]')
const touche = (key: string, shiftKey = false) =>
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }))

describe('fenêtre de connexion du menu', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('boîte de dialogue nommée, champs reliés à leurs étiquettes, focus sur l’e-mail', async () => {
    const vue = await monter()
    bouton().focus()
    bouton().click()
    await flushPromises()
    expect(fenetre()!.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(fenetre()!.getAttribute('aria-labelledby')!)!.textContent).toBe('Connexion')
    for (const id of ['fenetre-email', 'fenetre-mot-de-passe']) {
      expect(document.querySelector(`label[for="${id}"]`)).not.toBeNull()
      expect(document.getElementById(id)!.tagName).toBe('INPUT')
    }
    expect(document.activeElement!.id).toBe('fenetre-email')

    // « Mot de passe oublié ? » : nouveau titre, focus sur son champ
    ;[...document.querySelectorAll('button')].find(b => b.textContent!.includes('Mot de passe oublié'))!.click()
    await flushPromises()
    expect(document.getElementById(fenetre()!.getAttribute('aria-labelledby')!)!.textContent).toBe('Mot de passe oublié')
    expect(document.activeElement!.id).toBe('fenetre-oubli-email')
    vue.unmount()
  })

  it('Échap ferme la fenêtre, rend le focus au bouton « Connexion », et la fenêtre se rouvre sur la connexion', async () => {
    const vue = await monter()
    bouton().focus()
    bouton().click()
    await flushPromises()
    ;[...document.querySelectorAll('button')].find(b => b.textContent!.includes('Mot de passe oublié'))!.click()
    await flushPromises()
    touche('Escape')
    await flushPromises()
    expect(fenetre()).toBeNull()
    expect(document.activeElement).toBe(bouton())

    // Rouverte : toujours sur la connexion, pas sur « Mot de passe oublié »
    bouton().click()
    await flushPromises()
    expect(document.getElementById(fenetre()!.getAttribute('aria-labelledby')!)!.textContent).toBe('Connexion')
    expect(document.activeElement!.id).toBe('fenetre-email')
    vue.unmount()
  })

  it('Tab et Maj+Tab restent dans la fenêtre', async () => {
    const vue = await monter()
    bouton().click()
    await flushPromises()
    const elements = fenetre()!.querySelectorAll<HTMLElement>('button:not([disabled]), input, a[href]')
    const premier = elements[0]!
    const dernier = elements[elements.length - 1]!
    dernier.focus()
    touche('Tab')
    expect(document.activeElement).toBe(premier)
    touche('Tab', true)
    expect(document.activeElement).toBe(dernier)
    vue.unmount()
  })
})
