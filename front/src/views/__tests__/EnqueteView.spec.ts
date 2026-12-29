import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import api from '@/stores/api'
import { OFFRES_INCOMPLET } from '@/config/enquete'
import EnqueteView from '../EnqueteView.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>() } }))
const post = vi.mocked(api.post)

async function monter() {
  const vide = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: vide }, { path: '/confidentialite', component: vide }, { path: '/enquete', component: EnqueteView }],
  })
  await router.push('/enquete')
  await router.isReady()
  const vue = mount(EnqueteView, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  await vue.get('#noteGlobale-4').setValue()
  return vue
}
type Vue = Awaited<ReturnType<typeof monter>>
const caseOffres = (vue: Vue) => vue.get<HTMLInputElement>('#enquete-accord-offres')
const corpsEnvoye = () => post.mock.calls[0]?.[1] as { contact?: Record<string, unknown> }

beforeEach(() => {
  vi.mocked(api.get).mockResolvedValue({ data: { produits: [] } })
  post.mockReset().mockResolvedValue({ data: { ok: true } })
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('page /enquete : accord aux offres (seconde case)', () => {
  it('case facultative jamais cochée d’avance, textes de l’avis de conformité', async () => {
    const vue = await monter()
    expect(caseOffres(vue).element.checked).toBe(false)
    expect(caseOffres(vue).element.closest('label')!.textContent!.trim())
      .toBe('J\'accepte aussi de recevoir les offres d\'Ahitché sur WhatsApp (facultatif). Je peux arrêter à tout moment en répondant STOP.')
    expect(vue.text()).toContain('Réponses anonymes si tu ne laisses pas ton numéro. Elles servent à améliorer nos packs et sont effacées au bout d\'un an. '
      + 'Ton numéro sert seulement à ce que tu as coché. Merci de ne pas indiquer d\'information de santé.')
    vue.unmount()
  })

  it('cochée sans numéro ou sans la première case : message du serveur sous la case, rien n’est envoyé', async () => {
    const vue = await monter()
    await caseOffres(vue).setValue(true)
    expect(vue.get('#enquete-accord-offres-rappel').text()).toBe(OFFRES_INCOMPLET)
    await vue.get('form').trigger('submit')
    expect(post).not.toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('enquete-accord-offres')

    await vue.get('input[type="tel"]').setValue('01 97 00 00 00')
    expect(vue.find('#enquete-accord-offres-rappel').exists()).toBe(true) // Numéro, mais pas l'accord pour être recontacté
    await vue.get('#enquete-accord').setValue(true)
    expect(vue.find('#enquete-accord-offres-rappel').exists()).toBe(false)
    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(corpsEnvoye().contact).toEqual({ prenom: undefined, telephone: '01 97 00 00 00', accordRecontact: true, accordOffres: true })
    vue.unmount()
  })

  it('non cochée : accordOffres n’est pas envoyé', async () => {
    const vue = await monter()
    await vue.get('input[type="tel"]').setValue('97 00 00 00')
    await vue.get('#enquete-accord').setValue(true)
    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(JSON.stringify(corpsEnvoye().contact)).toBe('{"telephone":"97 00 00 00","accordRecontact":true}')
    vue.unmount()
  })
})
