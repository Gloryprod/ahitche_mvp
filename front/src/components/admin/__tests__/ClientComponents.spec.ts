import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { AxiosError, AxiosHeaders } from 'axios'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import Swal, { type SweetAlertOptions } from 'sweetalert2'
import api from '@/stores/api'
import ClientComponents from '../ClientComponents.vue'

type Requete = (url: string, config?: unknown) => Promise<{ data: unknown }>
const { role, toast } = vi.hoisted(() => ({
  role: { valeur: 'admin' },
  toast: { success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() },
}))
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>(), patch: vi.fn<Requete>() } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ role: ref(role.valeur) }) }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<(options: SweetAlertOptions) => Promise<unknown>>() } }))

// Réponses fictives de l'API (forme du contrat de la suppression d'un compte)
const CLIENT = { _id: 'c1', username: 'Cliente Fictive', telephone: '22997000001', quartier: 'Fidjrossè', adresse: '', formuleHabituelle: '', email: 'cliente@exemple.bj' }
const APERCU = { nom: 'Cliente Fictive', complete: false, commandes: 3, commandesEnCours: [], suivi: true, avis: false, bonus: 2, vip: false }

const get = vi.mocked(api.get)
const post = vi.mocked(api.post)
const patch = vi.mocked(api.patch)
const fire = Swal.fire as unknown as Mock<(options: SweetAlertOptions) => Promise<unknown>>

function repondre(apercu: object) {
  get.mockImplementation(async (url: string) => {
    if (url === '/api/admin/users') return { data: { users: [CLIENT], hasMore: false, total: 1 } }
    if (url === '/api/admin/users/c1/suppression') return { data: apercu }
    throw new Error(`Adresse inattendue : ${url}`)
  })
}
async function monter() {
  const vue = mount(ClientComponents, {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] },
  })
  await flushPromises()
  return vue
}
const bouton = (vue: Awaited<ReturnType<typeof monter>>) => vue.find('button[aria-label="Supprimer le compte de Cliente Fictive"]')
async function cliquerSupprimer(vue: Awaited<ReturnType<typeof monter>>) {
  await bouton(vue).trigger('click')
  await flushPromises()
  return fire.mock.calls[fire.mock.calls.length - 1]![0]
}

beforeEach(() => {
  vi.clearAllMocks()
  role.valeur = 'admin'
})

describe('Clients : suppression d’un compte', () => {
  it('bouton réservé à l’admin', async () => {
    repondre(APERCU)
    role.valeur = 'coordinateur'
    expect(bouton(await monter()).exists()).toBe(false)
    role.valeur = 'admin'
    expect(bouton(await monter()).exists()).toBe(true)
  })

  it('commande en cours : refus avec les références, sans bouton de suppression', async () => {
    repondre({ ...APERCU, commandesEnCours: ['CMD-012', 'CMD-015'] })
    const options = await cliquerSupprimer(await monter())
    expect(options.text).toBe("Commandes en cours : CMD-012, CMD-015. Livrez-les ou annulez-les d'abord.")
    expect(options.showCancelButton).toBeUndefined()
    expect(options.input).toBeUndefined()
    expect(post).not.toHaveBeenCalled()
  })

  it('aperçu : ce qui est effacé et gardé, motif obligatoire, puis suppression', async () => {
    repondre(APERCU)
    fire.mockResolvedValueOnce({ isConfirmed: true, value: '  demande du client  ' })
    post.mockResolvedValueOnce({ data: { message: 'Compte supprimé.', complete: false, commandesGardees: 3 } })
    const options = await cliquerSupprimer(await monter())

    expect(options.titleText).toBe('Supprimer le compte de Cliente Fictive ?')
    expect(options.title).toBeUndefined() // Le nom ne passe jamais en HTML
    const html = String(options.html)
    for (const texte of ['Nom, e-mail, téléphone, adresse et quartier', 'Notes écrites par le client', 'Suivi alimentaire', '2 bonus', '3 commandes gardées sans nom pour la comptabilité et le stock.', 'Action définitive.']) {
      expect(html).toContain(texte)
    }
    expect(html).not.toContain('Avis')
    expect(html).not.toContain('Statut VIP')
    expect(html).not.toContain('Cliente Fictive')
    expect(options.confirmButtonText).toBe('Supprimer le compte')
    expect(options.cancelButtonText).toBe('Annuler')
    expect(options.inputPlaceholder).toMatch(/^Sans nom, par exemple : demande du client du \d{2}\/\d{2}$/)
    const valider = options.inputValidator as (v: string) => string | null
    expect(valider('  ab  ')).toBe('Indiquez le motif de la suppression (3 à 200 caractères).')
    expect(valider('x'.repeat(201))).not.toBeNull()
    expect(valider('abc')).toBeNull()

    expect(post).toHaveBeenCalledWith('/api/admin/users/c1/suppression', { motif: 'demande du client' })
    expect(toast.success).toHaveBeenCalledWith('Compte supprimé.')
    expect(get.mock.calls.filter(([url]) => url === '/api/admin/users')).toHaveLength(2) // Liste rechargée
  })

  it('aucune commande : suppression entière annoncée ; annulation sans appel', async () => {
    repondre({ ...APERCU, complete: true, commandes: 0, suivi: false, bonus: 0, avis: true, vip: true })
    fire.mockResolvedValueOnce({ isConfirmed: false })
    const html = String((await cliquerSupprimer(await monter())).html)
    expect(html).toContain('Aucune commande : le compte sera supprimé entièrement.')
    expect(html).toContain('Avis (retiré du site)')
    expect(html).toContain('Statut VIP')
    expect(html).not.toContain('Notes écrites')
    expect(post).not.toHaveBeenCalled()
  })

  it('refus du serveur : son message en toast', async () => {
    repondre(APERCU)
    fire.mockResolvedValueOnce({ isConfirmed: true, value: 'demande du client' })
    post.mockRejectedValueOnce(new AxiosError('Conflit', '409', undefined, undefined, {
      status: 409, statusText: 'Conflict', headers: {}, config: { headers: new AxiosHeaders() },
      data: { message: "Commande en cours : CMD-020. Livrez-la ou annulez-la d'abord." },
    }))
    await cliquerSupprimer(await monter())
    expect(toast.error).toHaveBeenCalledWith("Commande en cours : CMD-020. Livrez-la ou annulez-la d'abord.")
    expect(toast.success).not.toHaveBeenCalled()
  })
})

describe('Clients : « Ne pas relancer »', () => {
  const caseRelance = (vue: Awaited<ReturnType<typeof monter>>) => vue.findAll('label').find(l => l.text().startsWith('Ne pas relancer'))?.find('input[type="checkbox"]')

  it('case réservée à l’admin ; les autres rôles voient seulement le choix enregistré', async () => {
    get.mockImplementation(async () => ({ data: { users: [{ ...CLIENT, nePasRelancer: true }], hasMore: false, total: 1 } }))
    role.valeur = 'coordinateur'
    const vue = await monter()
    expect(caseRelance(vue)).toBeUndefined()
    expect(vue.text()).toContain('Ne pas relancer')

    role.valeur = 'admin'
    const admin = await monter()
    expect((caseRelance(admin)!.element as HTMLInputElement).checked).toBe(true)
    expect(admin.text()).toContain('Le client ne veut plus de rappels de renouvellement.')
  })

  it('cocher enregistre le choix et recharge la liste ; un refus remet la case', async () => {
    repondre(APERCU)
    const vue = await monter()
    patch.mockResolvedValueOnce({ data: { nePasRelancer: true, nePasRelancerLe: '2026-12-16T10:00:00.000Z' } })
    await caseRelance(vue)!.setValue(true)
    await flushPromises()
    expect(patch).toHaveBeenCalledWith('/api/admin/clients/c1/relances', { nePasRelancer: true })
    expect(toast.success).toHaveBeenCalledWith('Ce client ne sera plus relancé.')
    expect(get.mock.calls.filter(([url]) => url === '/api/admin/users')).toHaveLength(2) // Liste rechargée

    patch.mockRejectedValueOnce(new Error('Réseau'))
    const autre = await monter()
    await caseRelance(autre)!.setValue(true)
    await flushPromises()
    expect((caseRelance(autre)!.element as HTMLInputElement).checked).toBe(false)
    expect(toast.error).toHaveBeenCalled()
  })
})
