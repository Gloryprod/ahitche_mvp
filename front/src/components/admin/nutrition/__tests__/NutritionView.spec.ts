import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { AxiosError, AxiosHeaders } from 'axios'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { FAMILLES } from '@/config/nutrition'
import api from '@/stores/api'
import NutritionView from '../NutritionView.vue'

type Requete = (url: string, config?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>() } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ role: ref('nutritionniste') }) }))

// Réponses fictives de l'API (forme du contrat du lot 3)
const CLIENTS = [
  {
    userId: 'a1', nom: 'Cliente Active', telephone: '22997000001', quartier: 'Fidjrossè', formule: 'AHI ÉQUILIBRÉ', personnes: 4,
    prochainPoint: '2026-12-15T00:00:00.000Z', dernierSuivi: null,
    reperes: { famillesPresentes: 6, aCompleter: 2, fruitsLegumesGParPersonneJour: 33, livraisons: 3 },
    objectifDuMois: { texte: 'Ajouter des légumes à 3 repas par semaine', mois: '2026-12', date: '2026-12-02T09:00:00.000Z' },
  },
  {
    userId: 'q1', nom: 'Client Questionnaire', telephone: '22997000002', quartier: 'Akpakpa', formule: 'AHI ESSENTIEL', personnes: 2,
    prochainPoint: null, dernierSuivi: null, reperes: null, objectifDuMois: null,
    entretienEnvoye: true, dernierEntretien: '2026-12-03T10:00:00.000Z',
  },
]
const FICHE = {
  client: { username: 'Cliente Active', telephone: '22997000001', quartier: 'Fidjrossè', adresse: '', formuleHabituelle: 'AHI ÉQUILIBRÉ' },
  profil: { foyer: { '18-59': 2 }, objectifs: [], platsAimes: '', alimentsNonAimes: '', prochainPoint: null, consentement: { date: '2026-11-01T00:00:00.000Z', version: 'v1' } },
  journal: [],
}
const REPERES = {
  reperes: {
    equivalentsAdultes: 2, joursCouverts: 90, energieTotaleKcal: 300000, joursRepas: 75,
    familles: FAMILLES.map(f => ({ code: f.code, nom: f.nom, grammes: 0, gParPersonneJour: null, energieKcal: 0, presente: false, ailleurs: false, produits: [] })),
    famillesPresentes: 6, fruitsLegumesGParPersonneJour: 33, lipidesPctEnergie: null, produitsNonComptes: [],
    reperes: [{ id: 'r1', indicateur: 'fruitsLegumes', etat: 'a-completer', texte: 'Peu de fruits et légumes dans vos livraisons.', valeur: 33, famillesSuggerees: [] }],
    indicateursEvalues: ['fruitsLegumes'],
    periode: { du: '2026-09-07T00:00:00.000Z', au: '2026-12-06T10:00:00.000Z', livraisons: 3 },
  },
  historique: { mois: [{ mois: '2026-12', livraisons: 1, famillesPresentes: 6, fruitsLegumesGParPersonneJour: 33, joursRepas: 25 }] },
  objectifDuMois: CLIENTS[0]!.objectifDuMois,
}

const get = vi.mocked(api.get)
function repondre(reperes: () => Promise<{ data: unknown }> = async () => ({ data: REPERES })) {
  get.mockImplementation(async (url: string) => {
    if (url === '/api/admin/nutrition/clients') return { data: CLIENTS }
    if (/^\/api\/admin\/nutrition\/clients\/\w+$/.test(url)) return { data: FICHE }
    if (/^\/api\/admin\/nutrition\/clients\/\w+\/reperes$/.test(url)) return reperes()
    if (/^\/api\/admin\/nutrition\/clients\/\w+\/entretiens$/.test(url)) {
      return { data: { accord: { actif: false, date: null, version: '' }, seuils: { seuil1: null, seuil2: null, source: '' }, entretiens: [] } }
    }
    throw new Error(`Adresse inattendue : ${url}`)
  })
}
async function monter() {
  const vue = mount(NutritionView, {
    global: {
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      stubs: { NavigationNutrition: true },
    },
  })
  await flushPromises()
  return vue
}
const carte = (vue: Awaited<ReturnType<typeof monter>>, nom: string) => vue.findAll('button').find(b => b.text().includes(nom))!
const appelsReperes = () => get.mock.calls.filter(([url]) => url.endsWith('/reperes'))

beforeEach(() => vi.clearAllMocks())

describe('Nutrition : clients suivis (repères, lot 3)', () => {
  it('liste : repères et objectif pour l’analyse active, « Questionnaire seul » sinon', async () => {
    repondre()
    const vue = await monter()
    const active = carte(vue, 'Cliente Active').text()
    expect(active).toContain('6/12 familles')
    expect(active).toContain('2 repères à compléter')
    expect(active).toContain('Objectif du mois : Ajouter des légumes à 3 repas par semaine')
    expect(active).toContain('Prochain point : 15 déc. 2026')
    expect(active).not.toContain('Questionnaire seul')
    const seul = carte(vue, 'Client Questionnaire').text()
    expect(seul).toContain('Questionnaire seul')
    expect(seul).not.toContain('/12')
  })

  it('liste : « Réponses d’entretien envoyées » et date du dernier entretien', async () => {
    repondre()
    const vue = await monter()
    const envoye = carte(vue, 'Client Questionnaire').text()
    expect(envoye).toContain('Réponses d’entretien envoyées')
    expect(envoye).toContain('Dernier entretien : 3 déc. 2026')
    expect(carte(vue, 'Cliente Active').text()).not.toMatch(/Réponses d’entretien envoyées|Dernier entretien/)
  })

  it('fiche : section « Entretiens » à part, chargée à l’ouverture', async () => {
    repondre()
    const vue = await monter()
    await carte(vue, 'Client Questionnaire').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(vue.text()).toContain("Le client n'a pas donné son accord aux entretiens"))
    expect(get).toHaveBeenCalledWith('/api/admin/nutrition/clients/q1/entretiens')
  })

  it('« Les repères à compléter d’abord » demande ?tri=alertes, puis revient à l’ordre habituel', async () => {
    repondre()
    const vue = await monter()
    expect(get).toHaveBeenLastCalledWith('/api/admin/nutrition/clients', { params: { search: undefined, tri: undefined } })
    const tri = carte(vue, 'Les repères à compléter d')
    await tri.trigger('click')
    await flushPromises()
    expect(tri.attributes('aria-pressed')).toBe('true')
    expect(get).toHaveBeenLastCalledWith('/api/admin/nutrition/clients', { params: { search: undefined, tri: 'alertes' } })
    await tri.trigger('click')
    expect(tri.attributes('aria-pressed')).toBe('false')
  })

  it('fiche d’un client à l’analyse active : objectif, repères et historique', async () => {
    repondre()
    const vue = await monter()
    await carte(vue, 'Cliente Active').trigger('click')
    await flushPromises()
    expect(appelsReperes().map(([url]) => url)).toEqual(['/api/admin/nutrition/clients/a1/reperes'])
    expect(vue.text()).toContain('Ajouter des légumes à 3 repas par semaine (Décembre 2026)')
    expect(vue.text()).toContain('Peu de fruits et légumes dans vos livraisons.')
    expect(vue.text()).toContain('6 derniers mois')
    expect(vue.text()).not.toContain("Ce client n'a pas activé l'analyse")
  })

  it('fiche d’un client sans analyse active : aucun repère demandé, la phrase seule', async () => {
    repondre()
    const vue = await monter()
    await carte(vue, 'Client Questionnaire').trigger('click')
    await flushPromises()
    expect(appelsReperes()).toEqual([])
    expect(vue.text()).toContain("Ce client n'a pas activé l'analyse de ses livraisons : seuls son questionnaire et votre journal sont visibles.")
  })

  it('analyse désactivée entre-temps (409) : la même phrase, sans repère', async () => {
    repondre(async () => {
      throw new AxiosError('Conflit', '409', undefined, undefined, {
        status: 409, statusText: 'Conflict', headers: {}, config: { headers: new AxiosHeaders() },
        data: { message: "Ce client n'a pas activé l'analyse de ses livraisons." },
      })
    })
    const vue = await monter()
    await carte(vue, 'Cliente Active').trigger('click')
    await flushPromises()
    expect(vue.text()).toContain('seuls son questionnaire et votre journal sont visibles')
    expect(vue.text()).not.toContain('6 derniers mois')
  })
})
