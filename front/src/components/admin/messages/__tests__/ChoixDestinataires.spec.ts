import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import api from '@/stores/api'
import type { ClientMessage, TypeMessage } from '@/config/messagesGroupes'
import ChoixDestinataires from '../ChoixDestinataires.vue'

type Requete = (url: string, config?: { params?: Record<string, string> }) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))

const CLIENTS: ClientMessage[] = [
  { _id: 'u1', username: 'Awa Dossou', telephone: '97000001', zone: 'COT-01', vip: true, inscritLe: '2026-11-02T10:00:00.000Z', desinscritLe: null, offres: true },
  { _id: 'u2', username: 'Koffi', telephone: '', zone: null, vip: false, inscritLe: '2026-10-20T10:00:00.000Z', desinscritLe: null, offres: false },
  { _id: 'u3', username: 'Rose', telephone: '97000003', zone: 'COT-01', vip: false, inscritLe: '2026-10-01T10:00:00.000Z', desinscritLe: '2026-11-15T10:00:00.000Z', offres: true },
]
const get = vi.mocked(api.get)

function monter(type: TypeMessage | '' = '') {
  const vue = mount(ChoixDestinataires, {
    props: {
      ecriture: true,
      type,
      modelValue: new Map<string, ClientMessage>(),
      'onUpdate:modelValue': (v: Map<string, ClientMessage>) => { void vue.setProps({ modelValue: v }) },
    },
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] },
  })
  return vue
}
const parametresEnvoyes = () => get.mock.calls.filter(([url]) => url === '/api/admin/messages/clients').pop()?.[1]?.params

describe('destinataires des messages groupés', () => {
  beforeEach(() => {
    get.mockImplementation(async (url) => {
      if (url === '/api/public/zones') return { data: [{ code: 'COT-01', nom: 'Cotonou 1', commune: 'Cotonou', quartiers: [], prioritaire: false }] }
      if (url === '/api/admin/packs') return { data: [{ type: 'essentiel', slug: 'ahi-essentiel', nom: 'AHI ESSENTIEL', statut: 'actif', bientotDisponible: false, ordre: 1 }] }
      if (url === '/api/admin/messages/clients') return { data: { clients: CLIENTS, total: 3, tronque: false } }
      throw new Error(`Adresse inattendue : ${url}`)
    })
  })
  afterEach(() => get.mockReset())

  it('envoie chaque filtre à l’API, la recherche 400 ms après la frappe', async () => {
    const vue = monter()
    await flushPromises()
    expect(parametresEnvoyes()).toEqual({})

    await vue.findAll('select')[0]!.setValue('COT-01')
    await vue.findAll('input[type="radio"]')[1]!.setValue() // « Avec commande »
    await flushPromises()
    await vue.findAll('select')[1]!.setValue('ahi-essentiel')
    await vue.findAll('input[type="checkbox"]')[0]!.setValue(true) // VIP
    await vue.findAll('input[type="date"]')[0]!.setValue('2026-10-01')
    await vue.findAll('input[type="date"]')[1]!.setValue('2026-11-30')
    await flushPromises()
    const sansRecherche = { zone: 'COT-01', commandes: 'avec', formule: 'ahi-essentiel', vip: '1', du: '2026-10-01', au: '2026-11-30' }
    expect(parametresEnvoyes()).toEqual(sansRecherche)

    await vue.get('#messages-recherche').setValue('Awa')
    await flushPromises()
    expect(parametresEnvoyes()).toEqual(sansRecherche) // Pas encore : délai de 400 ms
    await new Promise(r => setTimeout(r, 450))
    await flushPromises()
    expect(parametresEnvoyes()).toEqual({ ...sansRecherche, recherche: 'Awa' })

    await vue.findAll('input[type="radio"]')[2]!.setValue() // « Sans commande » : la formule n'est plus envoyée
    await flushPromises()
    expect(parametresEnvoyes()).toEqual({ zone: 'COT-01', commandes: 'sans', vip: '1', du: '2026-10-01', au: '2026-11-30', recherche: 'Awa' })
  })

  it('« Tout cocher » ne coche jamais un client désinscrit', async () => {
    const vue = monter()
    await flushPromises()
    expect(vue.text()).toContain('Désinscrit le')
    expect(vue.text()).toContain('Sans téléphone')
    const caseRose = vue.findAll('li').find(li => li.text().includes('Rose'))!.get('input[type="checkbox"]')
    expect(caseRose.attributes('disabled')).toBeDefined()

    const toutCocher = vue.findAll('label').find(l => l.text().startsWith('Tout cocher'))!
    expect(toutCocher.text()).toBe('Tout cocher (2)')
    await toutCocher.get('input').trigger('change')
    const coches = vue.emitted<[Map<string, ClientMessage>]>('update:modelValue')!.pop()![0]
    expect([...coches.keys()]).toEqual(['u1', 'u2'])
    expect(vue.text()).toContain('2 clients cochés')
  })

  it('en mode « Offre », grise les clients sans accord et les décoche', async () => {
    const vue = monter('information')
    await flushPromises()
    expect(vue.text()).not.toContain("Pas d'accord pour les offres")
    const toutCocher = () => vue.findAll('label').find(l => l.text().startsWith('Tout cocher'))!
    await toutCocher().get('input').trigger('change')
    expect(vue.text()).toContain('2 clients cochés')

    await vue.setProps({ type: 'offre' })
    await flushPromises()
    const caseKoffi = vue.findAll('li').find(li => li.text().includes('Koffi'))!
    expect(caseKoffi.text()).toContain("Pas d'accord pour les offres")
    expect(caseKoffi.get('input[type="checkbox"]').attributes('disabled')).toBeDefined()
    expect(toutCocher().text()).toBe('Tout cocher (1)')
    const coches = vue.emitted<[Map<string, ClientMessage>]>('update:modelValue')!.pop()![0]
    expect([...coches.keys()]).toEqual(['u1'])
    expect(vue.text()).toContain('1 client décoché : il ne peut pas recevoir ce message.')
  })
})
