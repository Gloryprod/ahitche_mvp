import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type DOMWrapper } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { AxiosError, AxiosHeaders } from 'axios'
import Swal from 'sweetalert2'
import api from '@/stores/api'
import type { ModeOffre, Prospect, StatutProspect } from '@/config/prospection'
import OngletParticipants from '../OngletParticipants.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>(), patch: vi.fn<Requete>(), delete: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<() => Promise<{ isConfirmed: boolean }>>(async () => ({ isConfirmed: true })) } }))

const SOURCE = { _id: 's1', nom: 'Enquête du site', type: 'enquete_site' as const, accordOffres: false }
const FICHE = { _id: 's2', nom: 'Fiche du marché', type: 'import' as const, accordOffres: true }
const LE = '2026-12-27T10:00:00.000Z'
const participant = (id: string, prenom: string, statut: StatutProspect = 'a_contacter', reste: Partial<Prospect> = {}): Prospect => ({
  _id: id, prenom, telephone: `2299700000${id.slice(1)}`, source: SOURCE, besoins: 'Formule : Confort', statut,
  contacteLe: null, interesseLe: null, accordOffresLe: null, messagesEnvoyes: [], ...reste,
})
const RESUME = {
  parStatut: { a_contacter: 2, contacte: 1, interesse: 0, client: 0, refus: 3 }, commandesOffreEnquete: 2,
  offre: { active: true, dateFin: '2099-01-31' },
}
let prospects: Prospect[] = []

const get = vi.mocked(api.get)
const post = vi.mocked(api.post)
const ordre: string[] = []
const fenetre = { opener: {} as unknown, close: vi.fn<() => void>(), location: { set href(lien: string) { ordre.push(`lien ${lien}`) } } }

function monter(mode: ModeOffre | null = 'merci_puis_oui', estAdmin = true) {
  return mount(OngletParticipants, {
    props: { mode, sources: [{ ...SOURCE, texteAccord: 'J’accepte…', collecteLe: null }], ecriture: true, estAdmin },
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] },
  })
}
type Vue = ReturnType<typeof monter>
// Les cartes (téléphone) et le tableau (ordinateur) sont tous deux dans la page : on agit dans les cartes
const carte = (vue: Vue, prenom: string) => vue.get('ul[aria-label="Participants"]').findAll('li').find(li => li.text().includes(prenom))!
const bouton = (zone: { findAll(s: 'button'): DOMWrapper<HTMLButtonElement>[] }, debut: string) => zone.findAll('button').find(b => b.text().startsWith(debut))
const refus409 = (message: string) => new AxiosError('409', 'ERR_BAD_REQUEST', undefined, undefined, {
  status: 409, statusText: 'Conflict', headers: {}, config: { headers: new AxiosHeaders() }, data: { message },
})

beforeEach(() => {
  vi.clearAllMocks()
  ordre.length = 0
  prospects = [participant('p1', 'Awa'), participant('p2', 'Koffi')]
  vi.spyOn(window, 'open').mockImplementation(() => { ordre.push('fenêtre'); return fenetre as unknown as Window })
  get.mockImplementation(async (url) => {
    if (url.endsWith('/resume')) return { data: RESUME }
    if (url.endsWith('/prospects')) return { data: { prospects, total: prospects.length, page: 1, parPage: 50 } }
    const id = url.match(/prospects\/(\w+)\/message$/)?.[1]
    if (id) { ordre.push(`message ${id}`); return { data: { type: 'merci', texte: 'Bonjour', lien: `https://wa.me/229970000${id}` } } }
    throw new Error(`Adresse inattendue : ${url}`)
  })
  post.mockImplementation(async (url) => { ordre.push(`post ${url.split('/').slice(-2).join('/')}`); return { data: {} } })
})
afterEach(() => vi.restoreAllMocks())

describe('participants de la prospection', () => {
  it('affiche le résumé par statut, le numéro en entier, la source et les étapes datées, sans lien avec les comptes', async () => {
    prospects = [participant('p1', 'Awa', 'contacte', { messagesEnvoyes: [{ type: 'merci', le: LE }] })]
    const vue = monter()
    await flushPromises()
    expect(vue.findAll('dt').map(d => d.text())).toEqual(['À contacter', 'Contactés', 'Intéressés', 'Clients', 'Refus', 'Commandes « Offre enquête »'])
    expect(vue.text()).not.toContain('Déjà client')
    expect(vue.text()).toContain('Offre en cours jusqu\'au 31/01/2099')
    expect(carte(vue, 'Awa').text()).toContain('+229 97 00 00 01')
    expect(carte(vue, 'Awa').text()).toContain('Enquête du site')
    expect(carte(vue, 'Awa').text()).toContain('Contacté')
    expect(carte(vue, 'Awa').text()).toContain('Merci envoyé le 27/12/2026')
  })

  it('ouvre la fenêtre pendant le clic, puis demande le message, y envoie WhatsApp et enregistre l’envoi', async () => {
    const vue = monter()
    await flushPromises()
    const envoyer = bouton(carte(vue, 'Awa'), 'Envoyer le merci')!
    expect(envoyer.attributes('aria-label')).toBe('Envoyer le merci à Awa sur WhatsApp (nouvel onglet)')
    await envoyer.trigger('click')
    await flushPromises()
    expect(ordre).toEqual(['fenêtre', 'message p1', 'lien https://wa.me/229970000p1', 'post p1/contacte'])
    expect(post).toHaveBeenCalledWith('/api/admin/prospection/prospects/p1/contacte', { type: 'merci' })
    expect(fenetre.opener).toBeNull()
  })

  it('un refus du serveur (409) ferme la fenêtre et affiche son message aux lecteurs d’écran', async () => {
    get.mockImplementation(async (url) => {
      if (url.endsWith('/message')) throw refus409('L\'offre est terminée : changez la date de fin.')
      if (url.endsWith('/resume')) return { data: RESUME }
      return { data: { prospects, total: 2, page: 1, parPage: 50 } }
    })
    const vue = monter()
    await flushPromises()
    await bouton(carte(vue, 'Awa'), 'Envoyer le merci')!.trigger('click')
    await flushPromises()
    expect(fenetre.close).toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
    expect(carte(vue, 'Awa').get('[role="alert"]').text()).toBe('L\'offre est terminée : changez la date de fin.')
  })

  it('cache « Effacer » au coordinateur et lui laisse STOP', async () => {
    const coordinateur = monter('merci_puis_oui', false)
    await flushPromises()
    expect(bouton(carte(coordinateur, 'Awa'), 'Effacer')).toBeUndefined()
    expect(bouton(carte(coordinateur, 'Awa'), 'STOP, NON ou ce n’est pas lui')).toBeDefined()
    const admin = monter('merci_puis_oui', true)
    await flushPromises()
    expect(bouton(carte(admin, 'Awa'), 'Effacer')).toBeDefined()
  })

  it('un seul merci, « A dit OUI » après lui, puis l’offre une seule fois, jamais de relance', async () => {
    const merci = [{ type: 'merci' as const, le: LE }]
    prospects = [
      participant('p1', 'Awa', 'contacte', { messagesEnvoyes: merci }),
      participant('p2', 'Koffi', 'interesse', { messagesEnvoyes: merci, interesseLe: LE }),
      participant('p3', 'Rose', 'interesse', { messagesEnvoyes: [...merci, { type: 'offre', le: LE }], interesseLe: LE }),
    ]
    const vue = monter()
    await flushPromises()
    const textes = (prenom: string) => carte(vue, prenom).findAll('button').map(b => b.text())
    expect(textes('Awa')).toEqual(['A dit OUI', 'A commandé', 'STOP, NON ou ce n’est pas lui', 'Effacer'])
    expect(textes('Koffi')).toEqual(['Envoyer l’offre', 'A commandé', 'STOP, NON ou ce n’est pas lui', 'Effacer'])
    expect(textes('Rose')).toEqual(['A commandé', 'STOP, NON ou ce n’est pas lui', 'Effacer'])

    await bouton(carte(vue, 'Awa'), 'A dit OUI')!.trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith('/api/admin/prospection/prospects/p1/statut', { statut: 'interesse' })
  })

  it('« A dit OUI » n’est pas proposé avant le merci', async () => {
    const vue = monter()
    await flushPromises()
    expect(bouton(carte(vue, 'Awa'), 'A dit OUI')).toBeUndefined()
  })

  it('mode direct : l’offre d’emblée seulement pour une source dont l’accord couvre les offres', async () => {
    prospects = [participant('p1', 'Awa'), participant('p2', 'Koffi', 'a_contacter', { source: FICHE })]
    const vue = monter('direct')
    await flushPromises()
    expect(bouton(carte(vue, 'Awa'), 'Envoyer le merci')).toBeDefined()
    expect(bouton(carte(vue, 'Koffi'), 'Envoyer l’offre')).toBeDefined()
  })

  it('badge « Offres acceptées » ; l’offre d’emblée en mode direct seulement, le merci d’abord sinon', async () => {
    prospects = [participant('p1', 'Awa', 'a_contacter', { accordOffresLe: LE }), participant('p2', 'Koffi')]
    const direct = monter('direct')
    await flushPromises()
    expect(carte(direct, 'Awa').text()).toContain('Offres acceptées')
    expect(carte(direct, 'Koffi').text()).not.toContain('Offres acceptées')
    expect(direct.get('table').findAll('tbody tr').map(tr => tr.text().includes('Offres acceptées'))).toEqual([true, false])
    expect(bouton(carte(direct, 'Awa'), 'Envoyer l’offre')).toBeDefined()
    expect(bouton(carte(direct, 'Koffi'), 'Envoyer le merci')).toBeDefined()
    const parDefaut = monter('merci_puis_oui')
    await flushPromises()
    expect(bouton(carte(parDefaut, 'Awa'), 'Envoyer le merci')).toBeDefined()
  })

  it('STOP, NON ou ce n’est pas lui : confirmation, puis numéro bloqué', async () => {
    const vue = monter()
    await flushPromises()
    await bouton(carte(vue, 'Koffi'), 'STOP, NON ou ce n’est pas lui')!.trigger('click')
    await flushPromises()
    expect(vi.mocked(Swal.fire).mock.calls[0]?.[0]).toEqual(expect.objectContaining({ text: expect.stringContaining('il ne sera plus jamais contacté') }))
    expect(post).toHaveBeenCalledWith('/api/admin/prospection/prospects/p2/refus')
  })

  it('Effacer : rien sans confirmation, puis la fiche est effacée', async () => {
    vi.mocked(Swal.fire).mockResolvedValueOnce({ isConfirmed: false } as Awaited<ReturnType<typeof Swal.fire>>)
    const vue = monter()
    await flushPromises()
    await bouton(carte(vue, 'Awa'), 'Effacer')!.trigger('click')
    await flushPromises()
    expect(api.delete).not.toHaveBeenCalled()
    await bouton(carte(vue, 'Awa'), 'Effacer')!.trigger('click')
    await flushPromises()
    expect(api.delete).toHaveBeenCalledWith('/api/admin/prospection/prospects/p1')
  })

  it('la file enchaîne les participants « à contacter », un clic chacun', async () => {
    const vue = monter()
    await flushPromises()
    await bouton(vue, 'Contacter à la file')!.trigger('click')
    await flushPromises()
    const file = () => vue.get('[aria-labelledby="titre-file"]')
    expect(file().text()).toContain('Awa')

    await bouton(file(), 'Envoyer le merci')!.trigger('click')
    await flushPromises()
    expect(file().text()).toContain('Koffi')
    expect(file().text()).toContain('1 message ouvert')

    await bouton(file(), 'Passer')!.trigger('click')
    expect(file().text()).toContain('Plus personne à contacter dans la file.')
    expect(get.mock.calls.some(([url, c]) => url.endsWith('/prospects') && (c as { params?: { statut?: string } })?.params?.statut === 'a_contacter')).toBe(true)
  })
})
