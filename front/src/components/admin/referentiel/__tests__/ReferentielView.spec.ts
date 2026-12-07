import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import api from '@/stores/api'
import ReferentielView from '../ReferentielView.vue'
import SyntheseReferentiel from '../SyntheseReferentiel.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>() } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ role: ref('admin') }) }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }))
vi.mock('vue-router', () => ({ useRoute: () => route, onBeforeRouteLeave: vi.fn<() => void>() }))

// Référentiel fictif : un produit fixe dans les deux packs, un variable hors packs, un nouveau pack « étudiant »
const DONNEES = {
  packs: [
    { type: 'essentiel', slug: 'ahi-essentiel', nom: 'AHI Essentiel', statut: 'actif', bientotDisponible: false, ordre: 0, prixVente: 10000 },
    { type: 'etudiant', slug: 'ahi-etudiant', nom: 'AHI Étudiant', statut: 'actif', bientotDisponible: true, ordre: 1, prixVente: null },
  ],
  produits: [
    { id: 'p1', reference: 'P01', nom: 'Coquillettes', type: 'base fixe', unite: 'kg', prix: 1000, quantites: { essentiel: 2, etudiant: 1 }, statut: 'disponible', categorie: null },
    { id: 'v1', reference: 'V01', nom: 'Mangues', type: 'extra', unite: 'lot', prix: 500, quantites: { essentiel: null, etudiant: null }, statut: 'disponible', categorie: null },
  ],
  parametres: { coefficient: 1.2, margeCiblePct: 20 },
}
const APERCU = { message: 'Prêt : 1 modification.', resume: { lignes: 1, creations: 0, modifications: 1, inchanges: 0, erreurs: 0 }, lignes: [] }

const get = vi.mocked(api.get)
const post = vi.mocked(api.post)
async function monter() {
  get.mockResolvedValue({ data: DONNEES })
  post.mockResolvedValue({ data: APERCU })
  const vue = mount(ReferentielView, {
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
const champ = (vue: Vue, libelle: string) => vue.find(`input[aria-label^="${libelle}"]`)
const valeur = (vue: Vue, libelle: string) => (champ(vue, libelle).element as HTMLInputElement).value
const lignesVisibles = (vue: Vue) => vue.findAll('tbody th[scope="row"]').map(th => th.text())
async function verifier(vue: Vue) {
  await vue.findAll('button').find(b => b.text() === 'Vérifier et enregistrer')!.trigger('click')
  await flushPromises()
  return (post.mock.calls[0]?.[1] as { lignes: unknown[] } | undefined)?.lignes
}

beforeEach(() => {
  vi.clearAllMocks()
  route.query = {}
})

describe('Référentiel : unité modifiable avec conversion', () => {
  it('prix ÷ N, quantités × N « converties », synthèse identique, corps sans les quantités', async () => {
    const vue = await monter()
    const synthese = vue.findComponent(SyntheseReferentiel).text()
    expect(champ(vue, 'Conversion de Coquillettes').exists()).toBe(false)

    await champ(vue, 'Unité de Coquillettes').setValue('Sachet 200 g')
    expect(champ(vue, 'Conversion de Coquillettes').exists()).toBe(true)
    expect(vue.text()).toContain('Conversion obligatoire.')
    await champ(vue, 'Conversion de Coquillettes').setValue('5')

    expect(valeur(vue, 'Prix unitaire de Coquillettes (FCFA par Sachet 200 g)')).toBe('200')
    expect(valeur(vue, 'Quantité de Coquillettes dans AHI Essentiel')).toBe('10')
    expect(valeur(vue, 'Quantité de Coquillettes dans AHI Étudiant')).toBe('5')
    expect(vue.findAll('p').filter(p => p.text() === 'convertie')).toHaveLength(2)
    expect(vue.findComponent(SyntheseReferentiel).text()).toBe(synthese)

    expect(await verifier(vue)).toEqual([{ reference: 'P01', produit: 'Coquillettes', unite: 'Sachet 200 g', conversion: 5, prix: 200 }])
  })

  it('simple changement d’écriture : pas de conversion demandée', async () => {
    const vue = await monter()
    await champ(vue, 'Unité de Coquillettes').setValue('KG')
    expect(champ(vue, 'Conversion de Coquillettes').exists()).toBe(false)
    expect(await verifier(vue)).toEqual([{ reference: 'P01', produit: 'Coquillettes', unite: 'KG' }])
  })
})

describe('Référentiel : composer un pack', () => {
  it('les cellules d’un produit variable se modifient et la synthèse le compte', async () => {
    const vue = await monter()
    const mangues = champ(vue, 'Quantité de Mangues dans AHI Étudiant')
    expect(mangues.attributes('disabled')).toBeUndefined()
    await mangues.setValue('3')
    expect(vue.findComponent(SyntheseReferentiel).text()).toMatch(/Étudiant BientôtMatières2\s500/) // 1 × 1 000 + 3 × 500
    expect(await verifier(vue)).toEqual([{ reference: 'V01', produit: 'Mangues', quantites: { etudiant: 3 } }])
  })

  it('?pack= choisit le pack, met sa colonne en avant et filtre dans ou hors du pack', async () => {
    route.query = { pack: 'etudiant' }
    const vue = await monter()
    expect((vue.find('select').element as HTMLSelectElement).value).toBe('etudiant')
    expect(vue.find('#colonne-etudiant').classes()).toContain('bg-foret')
    expect(vue.find('#colonne-essentiel').classes()).not.toContain('bg-foret')
    expect(lignesVisibles(vue)).toHaveLength(2)

    const bouton = (texte: string) => vue.findAll('button').find(b => b.text() === texte)!
    await bouton('Hors du pack').trigger('click')
    expect(lignesVisibles(vue).map(t => t.split('V01')[0])).toEqual(['Mangues'])
    await bouton('Dans le pack').trigger('click')
    expect(lignesVisibles(vue)).toHaveLength(1)
    expect(lignesVisibles(vue)[0]).toContain('Coquillettes')
  })

  it('sans ?pack= : aucun pack choisi, pas de filtre de présence', async () => {
    const vue = await monter()
    expect((vue.find('select').element as HTMLSelectElement).value).toBe('')
    expect(vue.findAll('button').some(b => b.text() === 'Hors du pack')).toBe(false)
  })
})
