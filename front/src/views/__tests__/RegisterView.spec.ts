import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import axios from 'axios'
import RegisterView from '../RegisterView.vue'

// Panneau de la marque : son logo (fichier de public/) ne se charge pas dans les tests
vi.mock('@/components/ui/PanneauMarque.vue', () => ({ default: { render: () => null } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))

async function monter() {
  const vide = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      ...['/', '/login', '/conditions-generales', '/confidentialite'].map(path => ({ path, component: vide })),
      { path: '/register', component: RegisterView },
    ],
  })
  await router.push('/register')
  await router.isReady()
  return mount(RegisterView, { global: { plugins: [router] } })
}
const caseDe = (vue: VueWrapper, debut: string) => vue.findAll('label').find(l => l.text().startsWith(debut))!.get('input[type="checkbox"]')
const envoyer = async (vue: VueWrapper) => {
  await vue.get('form').trigger('submit')
  await flushPromises()
}

describe('inscription : conditions générales et accord aux offres', () => {
  afterEach(() => vi.restoreAllMocks())

  it('deux cases séparées, décochées ; envoie accepteConditions et accepteOffres', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { message: 'Inscription réussie !' } })
    const vue = await monter()
    const caseOffres = caseDe(vue, 'Recevoir les offres d\'Ahitché')
    const caseConditions = caseDe(vue, 'J\'ai lu et j\'accepte les conditions générales')
    expect(vue.findAll('input[type="checkbox"]')).toHaveLength(2)
    expect((caseOffres.element as HTMLInputElement).checked).toBe(false)
    expect((caseConditions.element as HTMLInputElement).checked).toBe(false)

    await caseConditions.setValue(true)
    await envoyer(vue)
    expect(post).toHaveBeenLastCalledWith('api/auth/register', expect.objectContaining({ accepteConditions: true, accepteOffres: false }))

    // Formulaire vidé après l'inscription : la case des conditions est à recocher
    await caseConditions.setValue(true)
    await caseOffres.setValue(true)
    await envoyer(vue)
    expect(post).toHaveBeenLastCalledWith('api/auth/register', expect.objectContaining({ accepteConditions: true, accepteOffres: true }))
  })

  it('bloque l’inscription sans la case des conditions générales, avec son message', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    const vue = await monter()
    await envoyer(vue)
    expect(post).not.toHaveBeenCalled()
    expect(vue.get('[role="alert"]').text()).toBe('Cochez la case pour accepter les conditions générales.')
    const caseConditions = caseDe(vue, 'J\'ai lu et j\'accepte les conditions générales')
    expect(caseConditions.attributes('aria-invalid')).toBe('true')

    // Liens ouverts dans un nouvel onglet : le formulaire reste
    const liens = vue.findAll('label a').map(a => [a.attributes('href'), a.attributes('target')])
    expect(liens).toEqual([['/conditions-generales', '_blank'], ['/confidentialite', '_blank']])

    await caseConditions.setValue(true)
    expect(vue.find('[role="alert"]').exists()).toBe(false)
  })

  it('texte du téléphone : commandes, livraisons et rappels de renouvellement refusables', async () => {
    const vue = await monter()
    expect(vue.text()).toContain('Ce numéro sert à vos commandes, à vos livraisons et à vous proposer le renouvellement de votre pack sur WhatsApp. Vous pouvez refuser ces rappels à tout moment.')
  })

  it('chaque étiquette est reliée à son champ (lecteurs d’écran)', async () => {
    const vue = await monter()
    // Le champ téléphone est chargé à la demande (defineAsyncComponent) : on attend qu'il apparaisse
    await vi.waitFor(async () => {
      await flushPromises()
      expect(vue.find('input#inscription-telephone').exists()).toBe(true)
    })
    for (const id of ['inscription-nom', 'inscription-email', 'inscription-telephone', 'inscription-mot-de-passe']) {
      expect(vue.find(`label[for="${id}"]`).exists()).toBe(true)
      expect(vue.find(`input#${id}`).exists()).toBe(true)
    }
    expect(vue.get('input#inscription-telephone').attributes('aria-describedby')).toBe('aide-telephone')
  })
})
