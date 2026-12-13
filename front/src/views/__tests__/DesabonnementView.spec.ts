import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { AxiosError, AxiosHeaders } from 'axios'
import api from '@/stores/api'
import { WHATSAPP_AFFICHAGE } from '@/config/contact'
import DesabonnementView from '../DesabonnementView.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { post: vi.fn<Requete>() } }))
const post = vi.mocked(api.post)

async function monter(adresse: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }, { path: '/desabonnement', component: DesabonnementView }],
  })
  await router.push(adresse)
  await router.isReady()
  return mount(DesabonnementView, { global: { plugins: [router] }, attachTo: document.body })
}
const refus400 = () => new AxiosError('Requête refusée', '400', undefined, undefined, {
  status: 400, statusText: 'Bad Request', headers: {}, config: { headers: new AxiosHeaders() }, data: { message: 'Lien invalide.' },
})

describe('page /desabonnement', () => {
  beforeEach(() => post.mockReset())

  it('ne fait rien à l’ouverture, puis désinscrit au clic sur « Confirmer »', async () => {
    const vue = await monter('/desabonnement?c=abc123&j=jeton')
    await flushPromises()
    expect(post).not.toHaveBeenCalled()
    expect(vue.get('h1').text()).toBe('Messages d\'Ahitché')
    expect(vue.text()).toContain('Vous ne souhaitez plus recevoir nos informations et nos offres ?')

    post.mockResolvedValueOnce({ data: { ok: true, desinscrit: true } })
    await vue.get('button').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/api/public/desabonnement', { c: 'abc123', j: 'jeton' })
    expect(vue.text()).toContain('C\'est fait. Vous ne recevrez plus nos informations ni nos offres, ni par e-mail ni sur WhatsApp. '
      + 'Nous vous écrirons seulement au sujet de vos commandes et de leur renouvellement. Pour arrêter aussi ces rappels, dites-le-nous sur WhatsApp')
    expect(vue.get('button').text()).toBe('Recevoir à nouveau nos messages')
    vue.unmount()
  })

  it('réinscrit au clic sur « Recevoir à nouveau nos messages »', async () => {
    const vue = await monter('/desabonnement?c=abc123&j=jeton')
    post.mockResolvedValueOnce({ data: { ok: true, desinscrit: true } })
    await vue.get('button').trigger('click')
    await flushPromises()

    post.mockResolvedValueOnce({ data: { ok: true, desinscrit: false } })
    await vue.get('button').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenLastCalledWith('/api/public/desabonnement', { c: 'abc123', j: 'jeton', reinscrire: true })
    expect(vue.text()).toContain('C\'est noté : vous recevrez à nouveau nos informations et nos offres.')
    vue.unmount()
  })

  it('signale un lien refusé par le serveur et donne le numéro WhatsApp', async () => {
    const vue = await monter('/desabonnement?c=abc123&j=faux')
    post.mockRejectedValueOnce(refus400())
    await vue.get('button').trigger('click')
    await flushPromises()
    expect(vue.text()).toContain(`Ce lien ne fonctionne pas. Pour ne plus recevoir nos messages, écrivez STOP sur WhatsApp au ${WHATSAPP_AFFICHAGE.value}`)
    expect(vue.get('a[href^="https://wa.me/"]').attributes('href')).toBe('https://wa.me/22998136635?text=STOP')
    vue.unmount()
  })

  it('n’envoie rien quand le lien est incomplet', async () => {
    const vue = await monter('/desabonnement?c=abc123')
    await flushPromises()
    expect(vue.text()).toContain('Ce lien ne fonctionne pas.')
    expect(vue.find('button').exists()).toBe(false)
    expect(post).not.toHaveBeenCalled()
    vue.unmount()
  })
})
