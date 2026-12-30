import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import api from '@/stores/api'
import { INFOS_PAR_DEFAUT } from '@/config/contact'
import { copierInfos } from '@/services/valeursSite'
import SitePublic from '../SitePublic.vue'
import CadreApercu from '../CadreApercu.vue'
import { ecrireBrouillon, lireBrouillon } from '../brouillonsSite'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), put: vi.fn<Requete>(), post: vi.fn<Requete>() } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ role: ref('admin'), user: ref({ id: 'u1', username: 'Gloria' }) }) }))
vi.mock('/logo-ahitche-96.webp', () => ({ default: '/logo-ahitche-96.webp' })) // Logo du pied de page (aperçu des infos)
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
  // Cadre de l'aperçu remplacé : jsdom vide le document d'une iframe retirée (attachTo) avant que Vue n'en retire l'aperçu
  const vue = mount(RouterView, { global: { plugins: [router, [VueQueryPlugin, { queryClient }]], directives: { defilable: {}, onglets: {} }, stubs: { CadreApercu: true } }, ...options })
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
    expect(vue.text()).toContain('Modifications retrouvées')
    expect(vue.text()).toContain('Choisissez Reprendre ou Effacer pour pouvoir modifier.')
    expect(bloque(vue)).toBe(true)
    await vue.findAll('button').find(b => b.text() === 'Effacer')!.trigger('click')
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
    expect(vue.text()).toContain('Quelqu\'un a publié cette partie pendant que vous la modifiiez')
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
  it('refus immédiat du serveur après la confirmation : le focus finit sur le champ en faute, message affiché', async () => {
    const { vue } = await monter({ attachTo: document.body })
    const champ = paiement(vue).element
    champ.scrollIntoView = vi.fn<() => void>()
    await paiement(vue).setValue('Espèces')
    vi.mocked(api.put).mockRejectedValue(Object.assign(new Error('Refus'), {
      isAxiosError: true, response: { status: 400, data: { message: 'Moyens de paiement : texte refusé.' } },
    }))
    const publier = vue.findAll('button').find(b => b.text() === 'Publier')!
    publier.element.focus() // Comme un vrai clic : la fenêtre lui rendra le focus
    await publier.trigger('click')
    await flushPromises()
    document.querySelector<HTMLButtonElement>('.swal2-confirm')!.click()
    // La fenêtre rend le focus au bouton « Publier » 100 ms après sa fermeture
    await new Promise(r => setTimeout(r, 250))
    await flushPromises()
    expect(api.put).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(champ)
    expect(vue.text()).toContain('Moyens de paiement : texte refusé.')
    vue.unmount()
  })
})

describe('aperçu à côté du champ', () => {
  it('dès 1280 px, sans barre d\'onglets : le formulaire et le cadre ne sont plus des onglets', async () => {
    const ecouteurs = { addEventListener: vi.fn<() => void>(), removeEventListener: vi.fn<() => void>() }
    vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media === '(min-width: 1280px)', ...ecouteurs }))
    const { vue } = await monter()
    expect(vue.get('#vue-modifier').attributes('role')).toBeUndefined()
    expect(vue.get('#cadre-apercu').attributes('role')).toBeUndefined()
    expect(vue.get('#cadre-apercu').attributes('aria-labelledby')).toBeUndefined()
  })
  it('téléphone : « Modifier | Aperçu » bascule d\'une vue à l\'autre sans perdre la saisie', async () => {
    vi.stubGlobal('scrollBy', vi.fn<() => void>())
    const { vue } = await monter()
    const onglet = (id: string) => vue.get(`#onglet-${id}`)
    const cadre = () => vue.get('#cadre-apercu').classes()
    expect(onglet('modifier').attributes('aria-selected')).toBe('true')
    expect([vue.get('#vue-modifier').attributes('role'), vue.get('#cadre-apercu').attributes('role')]).toEqual(['tabpanel', 'tabpanel'])
    expect(cadre()).toContain('max-xl:invisible') // Masqué sous 1280 px mais mis en page : sa hauteur est connue d'avance
    await paiement(vue).setValue('Espèces')
    await onglet('apercu').trigger('click')
    await flushPromises()
    expect(onglet('apercu').attributes('aria-selected')).toBe('true')
    expect(onglet('modifier').attributes('aria-selected')).toBe('false')
    expect(vue.get('#vue-modifier').classes()).toContain('max-xl:hidden')
    expect(cadre()).not.toContain('max-xl:invisible')
    expect(vue.find('[aria-label="Publication"]').exists()).toBe(true) // La barre reste dans les deux vues
    await onglet('modifier').trigger('click')
    await flushPromises()
    expect(vue.get('#vue-modifier').classes()).not.toContain('max-xl:hidden')
    expect(paiement(vue).element.value).toBe('Espèces')
  })
  it('téléphone : « Publier » depuis « Aperçu » avec un champ refusé ramène sur « Modifier », message au champ', async () => {
    vi.stubGlobal('scrollBy', vi.fn<() => void>())
    const { vue } = await monter({ attachTo: document.body })
    const champ = vue.get<HTMLInputElement>('#champ-site-whatsappNumero')
    champ.element.scrollIntoView = vi.fn<() => void>()
    await champ.setValue('12')
    await vue.get('#onglet-apercu').trigger('click')
    await flushPromises()
    await vue.findAll('button').find(b => b.text() === 'Publier')!.trigger('click')
    await flushPromises()
    expect(vue.get('#vue-modifier').classes()).not.toContain('max-xl:hidden')
    expect(vue.get('#onglet-modifier').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(champ.element)
    expect(vue.text()).toContain('Numéro WhatsApp : 229 suivi de 8 ou 10 chiffres')
    vue.unmount()
  })
  it('infos pratiques : les vrais blocs du site suivent la saisie, dans le cadre', async () => {
    const { vue } = await monter()
    const corps = document.createElement('div') // Corps de l'iframe, fourni par le cadre une fois chargé
    vue.findComponent(CadreApercu).vm.$emit('pret', corps)
    await flushPromises()
    expect(corps.textContent).toContain('Vous payez à la livraison : MTN MoMo ou espèces')
    await paiement(vue).setValue('Espèces')
    await vue.get('#champ-site-whatsappNumero').setValue('+229 01 97 00 00 00')
    await vue.get('#champ-site-facebook').setValue('')
    await flushPromises()
    expect(corps.textContent).toContain('Vous payez à la livraison : Espèces')
    expect(corps.querySelector('footer')?.textContent).toContain('+229 01 97 00 00 00') // Pied de page du site
    const liens = [...corps.querySelectorAll('a')].map(a => a.getAttribute('href') ?? '')
    expect(liens.filter(l => l.startsWith('https://wa.me/')).every(l => l.startsWith('https://wa.me/2290197000000'))).toBe(true)
    expect(liens.filter(l => l.includes('?text=')).length).toBe(4) // Les 4 boutons des sections, message pré-rempli
    expect(liens.some(l => l.includes('facebook.com'))).toBe(false) // Lien vidé : masqué, comme sur le site
    expect(vue.find('#panneau-infos footer').exists()).toBe(false) // Rendu dans le cadre seulement
  })
})
