import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import api from '@/stores/api'
import { INFOS_PAR_DEFAUT } from '@/config/contact'
import { copierInfos } from '@/services/valeursSite'
import SitePublic from '../SitePublic.vue'
import { ecrireBrouillon, lireBrouillon } from '../brouillonsSite'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), put: vi.fn<Requete>(), post: vi.fn<Requete>() } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ role: ref('admin'), user: ref({ id: 'u1', username: 'Gloria' }) }) }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>(), info: vi.fn<(m: string) => void>() }) }))

// Stockage en mémoire : le localStorage de jsdom est masqué par celui de Node
function stockage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
}

const PACKS = [{ type: 'essentiel', slug: 'ahi-essentiel', nom: 'AHI Essentiel', statut: 'actif', bientotDisponible: false, ordre: 0 }]
// Infos pratiques publiées : version `id`, moyen de paiement `paiement`
const reponse = (id: string, paiement: string) => ({
  contenus: {
    infos: { valeurs: { ...copierInfos(INFOS_PAR_DEFAUT), paiement }, updatedAt: '', versions: [{ _id: id, publieLe: '2026-12-20T13:32:00Z', publiePar: { nom: 'Thomas' } }] },
  },
  prix: {}, cartesAuto: {},
})
let site = reponse('v1', 'MTN MoMo ou espèces')
beforeEach(() => {
  vi.stubGlobal('localStorage', stockage())
  vi.stubGlobal('scrollTo', vi.fn<() => void>())
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/api/admin/site') return { data: site }
    if (url === '/api/admin/packs') return { data: PACKS }
    throw new Error(`Adresse inattendue : ${url}`)
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

async function monter(options: { attachTo?: HTMLElement } = {}) {
  site = reponse('v1', 'MTN MoMo ou espèces')
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/site', component: SitePublic }, { path: '/formules', name: 'formulas-page', component: SitePublic }] })
  await router.push('/site?onglet=infos')
  const vue = mount(RouterView, { global: { plugins: [router, [VueQueryPlugin, { queryClient }]], directives: { defilable: {}, onglets: {} } }, ...options })
  await flushPromises()
  // Nouvelle réponse du serveur (retour sur l'écran, publication faite ailleurs)
  const recharger = async (id: string, paiement: string) => {
    site = reponse(id, paiement)
    await queryClient.refetchQueries({ queryKey: ['site-public'] })
    await flushPromises()
  }
  return { vue, recharger }
}
const paiement = (vue: Awaited<ReturnType<typeof monter>>['vue']) => vue.get<HTMLInputElement>('#champ-site-paiement')
const bloque = (vue: Awaited<ReturnType<typeof monter>>['vue']) => paiement(vue).element.closest('fieldset')!.disabled

describe('brouillon retrouvé', () => {
  it('champs bloqués jusqu\'au choix : rien ne peut être saisi sans être gardé', async () => {
    ecrireBrouillon('u1', 'infos', { ...copierInfos(INFOS_PAR_DEFAUT), paiement: 'Espèces seulement' }, 'v1')
    const { vue } = await monter()
    expect(vue.text()).toContain('Brouillon retrouvé')
    expect(vue.text()).toContain('Choisissez d\'abord : Reprendre ou Jeter.')
    expect(bloque(vue)).toBe(true)
    await vue.findAll('button').find(b => b.text() === 'Jeter')!.trigger('click')
    expect(bloque(vue)).toBe(false)
    expect(lireBrouillon('u1', 'infos')).toBeNull()
    await paiement(vue).setValue('Espèces')
    await flushPromises()
    expect(lireBrouillon('u1', 'infos')?.valeurs).toMatchObject({ paiement: 'Espèces' }) // Saisie gardée, comme l'annonce la barre
  })
})

describe('nouvelle réponse du serveur', () => {
  it('partie non modifiée : reprend la version en ligne, sans modification fantôme', async () => {
    const { vue, recharger } = await monter()
    expect(paiement(vue).element.value).toBe('MTN MoMo ou espèces')
    await recharger('v2', 'MTN MoMo, Moov Money ou espèces')
    expect(paiement(vue).element.value).toBe('MTN MoMo, Moov Money ou espèces')
    expect(vue.text()).not.toContain('modification non publiée')
  })
  it('partie modifiée : garde la saisie et prévient que quelqu\'un a publié depuis', async () => {
    const { vue, recharger } = await monter()
    await paiement(vue).setValue('Espèces')
    await flushPromises()
    expect(vue.text()).not.toContain('Quelqu\'un a publié cette partie')
    await recharger('v2', 'MTN MoMo, Moov Money ou espèces')
    expect(paiement(vue).element.value).toBe('Espèces')
    expect(vue.text()).toContain('Quelqu\'un a publié cette partie depuis le début de vos modifications')
    expect(lireBrouillon('u1', 'infos')?.base).toBe('v1') // Le brouillon part toujours de la version d'origine
  })
})

describe('barre et clavier', () => {
  it('Tab après un clic sur un simple texte : le champ atteint sous la barre est ramené au milieu', async () => {
    const { vue } = await monter({ attachTo: document.body })
    await paiement(vue).setValue('Espèces')
    await flushPromises()
    const champ = paiement(vue).element
    const barre = vue.get('[aria-label="Publication"]').element.parentElement!
    vi.spyOn(barre, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 600, 375, 150))
    vi.spyOn(champ, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 640, 300, 44)) // Sous la barre
    champ.scrollIntoView = vi.fn<() => void>()
    // Clic sur un simple texte : le focus quitte le champ pour le body, hors de l'écran ; Tab part de là
    await vue.get('#panneau-infos').trigger('pointerdown')
    champ.blur()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    champ.focus()
    expect(champ.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    vue.unmount()
  })
})
