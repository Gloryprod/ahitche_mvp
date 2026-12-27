import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { ref } from 'vue'
import { AxiosError, AxiosHeaders } from 'axios'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import api from '@/stores/api'
import FormulaManagement from '../FormulaManagement.vue'
import CreerPack from '../CreerPack.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>(), patch: vi.fn<Requete>() } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ role: ref('admin') }) }))

// Valeurs fictives : AHI Essentiel ouvert (un produit fixe et un variable), AHI Étudiant créé et « bientôt disponible »
const PACKS = [
  { type: 'essentiel', slug: 'ahi-essentiel', nom: 'AHI Essentiel', statut: 'actif', bientotDisponible: false, ordre: 0 },
  { type: 'etudiant', slug: 'ahi-etudiant', nom: 'AHI Étudiant', statut: 'actif', bientotDisponible: true, ordre: 1 },
]
const formule = (nom: string, bientotDisponible: boolean, prix: number | null) => ({
  _id: nom, nom, cible: '', logiqueCommande: '', cycleJours: 30, bientotDisponible, prixActuel: prix, prixCommercial: null, statut: 'actif',
})
const ligne = (productId: string, name: string, type: string) => ({
  productId, reference: productId.toUpperCase(), name, type, category: 'Épicerie', regle: '', unit: 'kg', priceUnit: 1000, quantity: 2, totalPrice: 2000, indisponible: false, commentaire: '',
})
const DETAILS = {
  essentiel: { formule: formule('AHI Essentiel', false, 10000), itemCount: 2, prixCalcule: 4000, prixManquants: 0, items: [ligne('p01', 'Riz', 'base fixe'), ligne('v01', 'Mangues', 'extra')] },
  etudiant: { formule: formule('AHI Étudiant', true, null), itemCount: 0, prixCalcule: 0, prixManquants: 0, items: [] },
}
// Réponses de l'ancienne API (sans `carteSite`) ; la nouvelle ajoute `carteSite` et `champsManquants`
const INCOMPLET = { prixVente: null, nbProduits: 0, carteSiteVisible: false, ouvert: false }
const PRET = { prixVente: 15000, nbProduits: 4, carteSiteVisible: true, ouvert: false }
type Preparation = Record<string, unknown>

const get = vi.mocked(api.get)
const patch = vi.mocked(api.patch)
const post = vi.mocked(api.post)
function repondre(preparation: Preparation) {
  get.mockImplementation(async (url: string) => {
    if (url === '/api/admin/packs') return { data: PACKS }
    if (url === '/api/admin/formulas/essentiel') return { data: DETAILS.essentiel }
    if (url === '/api/admin/formulas/etudiant') return { data: DETAILS.etudiant }
    if (/^\/api\/admin\/formulas\/(essentiel|etudiant)\/preparation$/.test(url)) return { data: preparation }
    throw new Error(`Adresse inattendue : ${url}`)
  })
}
async function monter() {
  const vue = mount(FormulaManagement, {
    global: {
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      directives: { defilable: {}, onglets: {} },
      stubs: { RouterLink: RouterLinkStub },
    },
  })
  await flushPromises()
  return vue
}
type Vue = Awaited<ReturnType<typeof monter>>
const bouton = (vue: Vue, texte: string) => vue.findAll('button').find(b => b.text().includes(texte))!
async function ongletEtudiant(vue: Vue) {
  await vue.findAll('[role="tab"]').find(b => b.text() === 'Étudiant')!.trigger('click')
  await flushPromises()
}

beforeEach(() => vi.clearAllMocks())

describe('Formules et prix : composition', () => {
  it('affiche les produits variables du pack avec la mention « variable »', async () => {
    repondre(PRET)
    const vue = await monter()
    const lignes = vue.findAll('tbody tr')
    expect(lignes).toHaveLength(2)
    expect(lignes[0]!.text()).not.toContain('variable')
    expect(lignes[1]!.text()).toContain('Mangues')
    expect(lignes[1]!.text()).toContain('variable')
  })
})

describe('Formules et prix : prêt à ouvrir', () => {
  it('pack incomplet : ce qui manque, lien vers le Référentiel filtré, bouton désactivé', async () => {
    repondre(INCOMPLET)
    const vue = await monter()
    await ongletEtudiant(vue)
    const liste = vue.find('#pret-liste')
    expect(liste.text()).toContain('Prix de vente : à fixer')
    expect(liste.text()).toContain('Aucun produit')
    expect(liste.text()).toContain('Carte du site masquée')
    const liens = vue.findAllComponents(RouterLinkStub).map(l => l.props('to'))
    expect(liens).toContain('/dashboard/admin/referentiel?pack=etudiant')
    expect(liens).toContain('/dashboard/admin/site')
    expect(bouton(vue, 'Ouvrir à la commande').attributes('disabled')).toBeDefined()
  })

  it('pack prêt : bouton actif, et le refus 409 du serveur s’affiche', async () => {
    repondre(PRET)
    const vue = await monter()
    await ongletEtudiant(vue)
    expect(vue.find('#pret-liste').text()).toMatch(/Prix de vente : 15\s000 FCFA/)
    expect(vue.find('#pret-liste').text()).toContain('4 produits dans le pack')
    expect(vue.find('#pret-liste').text()).toContain('Carte du site visible')
    const ouvrir = bouton(vue, 'Ouvrir à la commande')
    expect(ouvrir.attributes('disabled')).toBeUndefined()

    const message = 'Pour ouvrir AHI Étudiant à la commande, il manque : les produits du pack (Référentiel).'
    patch.mockRejectedValue(new AxiosError('Conflit', '409', undefined, undefined, {
      status: 409, statusText: 'Conflict', headers: {}, config: { headers: new AxiosHeaders() }, data: { message },
    }))
    await ouvrir.trigger('click')
    await flushPromises()
    expect(patch).toHaveBeenCalledWith('/api/admin/formulas/etudiant/disponibilite', { bientotDisponible: false })
    expect(vue.find('[role="alert"]').text()).toBe(message)
  })

  it('pack ouvert : pas de liste, repasser « bientôt disponible » reste possible', async () => {
    repondre(PRET)
    const vue = await monter()
    expect(vue.find('#pret-liste').exists()).toBe(false)
    expect(bouton(vue, 'Repasser en « bientôt disponible »').attributes('disabled')).toBeUndefined()
    // Ancienne API : pas de ligne « Carte du site »
    expect(vue.find('#carte-site').exists()).toBe(false)
  })
})

describe('Formules et prix : carte du site', () => {
  const avecCarte = (carteSite: string, champsManquants: string[] = []) => ({ ...PRET, ouvert: true, carteSite, champsManquants })

  it.each([
    ['automatique', 'affichée automatiquement'],
    ['publiee', 'réglée dans Site public'],
    ['masquee', 'masquée dans Site public'],
    ['fermee', 'pas de carte tant que le pack n\'est pas ouvert à la commande'],
  ])('« %s » : « Carte du site : %s », avec le lien vers l’onglet Formules', async (etat, libelle) => {
    repondre(avecCarte(etat))
    const vue = await monter()
    expect(vue.find('#carte-site').text()).toBe(`Carte du site : ${libelle}`)
    expect(vue.findAllComponents(RouterLinkStub).map(l => l.props('to'))).toContain('/dashboard/admin/site?onglet=formules')
  })

  it('pack ouvert sans tous ses textes : la carte n’apparaît pas, avec ce qui manque', async () => {
    repondre(avecCarte('incomplete', ['cible', 'accroche', 'emoji']))
    const vue = await monter()
    expect(vue.find('#carte-site').text()).toBe('Carte du site : n\'apparaît pas : il manque la cible, l\'accroche et l\'emoji')
  })

  it('pack bientôt disponible : « pas de carte » remplace « Carte du site masquée » de la liste', async () => {
    repondre({ ...avecCarte('fermee'), ...INCOMPLET, ouvert: false })
    const vue = await monter()
    await ongletEtudiant(vue)
    expect(vue.find('#pret-liste').text()).not.toContain('Carte du site')
    expect(vue.find('#carte-site').text()).toContain('pas de carte tant que le pack n\'est pas ouvert à la commande')
  })

  it('état inconnu du serveur : pas de ligne', async () => {
    repondre(avecCarte('autre'))
    const vue = await monter()
    expect(vue.find('#carte-site').exists()).toBe(false)
  })
})

describe('Créer un pack : partir des quantités d’un pack', () => {
  async function remplir(vue: Vue) {
    await bouton(vue, 'Créer un pack').trigger('click')
    await vue.find('#pack-nom').setValue('AHI Étudiant')
    await vue.find('#pack-cible').setValue('1 étudiant · par mois')
  }

  it('AHI Essentiel par défaut : envoyé, puis « N produits copiés » avec le lien vers le Référentiel', async () => {
    repondre(PRET)
    post.mockResolvedValue({ data: { message: 'Pack AHI Étudiant créé.', pack: PACKS[1], copies: 17 } })
    const vue = await monter()
    await remplir(vue)
    expect((vue.find('#pack-depuis').element as HTMLSelectElement).value).toBe('essentiel')
    await vue.find('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/api/admin/formulas', expect.objectContaining({ type: 'etudiant', depuis: 'essentiel' }))
    expect(vue.findComponent(CreerPack).exists()).toBe(false)
    const statut = vue.find('[role="status"]')
    expect(statut.text()).toContain('17 produits copiés depuis AHI Essentiel : ajustez-les dans le Référentiel.')
    expect(statut.findComponent(RouterLinkStub).props('to')).toBe('/dashboard/admin/referentiel?pack=etudiant')
  })

  it('« Aucun (pack vide) » : depuis vide, message pour composer le pack', async () => {
    repondre(PRET)
    post.mockResolvedValue({ data: { message: 'Pack AHI Étudiant créé.', pack: PACKS[1], copies: 0 } })
    const vue = await monter()
    await remplir(vue)
    await vue.find('#pack-depuis').setValue('')
    await vue.find('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/api/admin/formulas', expect.objectContaining({ depuis: null }))
    expect(vue.find('[role="status"]').text()).toContain('Pack vide : composez-le dans le Référentiel')
  })
})
