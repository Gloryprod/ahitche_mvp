import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { AxiosError, AxiosHeaders } from 'axios'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import Swal, { type SweetAlertOptions } from 'sweetalert2'
import api from '@/stores/api'
import EntretiensClient from '../EntretiensClient.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>(), put: vi.fn<Requete>(), delete: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() }) }))
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<(options: SweetAlertOptions) => Promise<unknown>>() } }))

// Réponses fictives de l'API (forme de entretiensClient, back/src/controllers/NutritionController.js)
const SCA = { feculents: 7, legumineuses: 3, legumes: 5, fruits: 2, 'viandes-poissons-oeufs': 4, laitiers: 1, sucres: 6, huiles: 7 }
const entretien = (id: string, modif: Record<string, unknown> = {}) => ({
  _id: id, statut: 'Validé', sca: SCA, momentsVides: [], moyen: 'Téléphone', dateEntretien: '2026-12-03T00:00:00.000Z',
  rappel24h: [{ moment: 'Midi', aliment: 'Pâte fictive', quantite: '2 boules', famille: 'cereales' }],
  validePar: { _id: 'n1', username: 'Nutritionniste fictive' }, valideLe: '2026-12-03T11:00:00.000Z',
  reponsesLe: '2026-12-02T09:00:00.000Z', supprimerLe: '2027-12-03T00:00:00.000Z', createdAt: '2026-12-02T09:00:00.000Z', updatedAt: '2026-12-03T11:00:00.000Z',
  scores: { sca: 28, diversite: 6, position: null }, ...modif,
})
const ACCORD = { actif: true, date: '2026-12-01T09:00:00.000Z', version: '2026-12-v1' }
const SEUILS = { seuil1: 21, seuil2: 35, source: 'PAM, guide fictif' }
const SANS_SEUILS = { seuil1: null, seuil2: null, source: '' }

const get = vi.mocked(api.get)
const post = vi.mocked(api.post)
const put = vi.mocked(api.put)
const supprimer = vi.mocked(api.delete)
const fire = Swal.fire as unknown as Mock<(options: SweetAlertOptions) => Promise<unknown>>

async function monter(reponse: object, ecriture = true) {
  get.mockResolvedValue({ data: reponse })
  const vue = mount(EntretiensClient, {
    props: { userId: 'c1', ecriture },
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] },
  })
  await flushPromises()
  return vue
}
type Vue = Awaited<ReturnType<typeof monter>>
const bouton = (vue: Vue, texte: string) => vue.findAll('button').find(b => b.text().includes(texte))!
const scores = (vue: Vue) => vue.findAll('article p').filter(p => p.text().startsWith('Score'))
const refus = (message: string) => new AxiosError('Refus', '400', undefined, undefined, {
  status: 400, statusText: 'Bad Request', headers: {}, config: { headers: new AxiosHeaders() }, data: { message },
})

beforeEach(() => vi.clearAllMocks())

describe('entretiens nutritionnels dans la fiche d’un client (admin, nutritionniste)', () => {
  it('libellés neutres : une seule couleur pour les trois positions, jamais « alerte »', async () => {
    const vue = await monter({ accord: ACCORD, seuils: SEUILS, entretiens: [
      entretien('e1', { scores: { sca: 18, diversite: 1, position: 'sous-seuil-1' } }),
      entretien('e2', { scores: { sca: 28, diversite: 6, position: 'entre-seuils' } }),
      entretien('e3', { scores: { sca: 56.5, diversite: 0, position: 'au-dessus-seuil-2' } }),
    ] })
    expect(get).toHaveBeenCalledWith('/api/admin/nutrition/clients/c1/entretiens')
    expect(scores(vue).map(p => p.text())).toEqual([
      "Score 18 · Jusqu'au premier seuil (21 et 35 · source : PAM, guide fictif)",
      'Score 28 · Entre les deux seuils (21 et 35 · source : PAM, guide fictif)',
      'Score 56,5 · Au-dessus du second seuil (21 et 35 · source : PAM, guide fictif)',
    ])
    expect(new Set(scores(vue).map(p => p.classes().join(' '))).size).toBe(1)
    expect(scores(vue)[0]!.classes().join(' ')).not.toMatch(/red|orange|green|emerald|amber|yellow/)
    expect(vue.text()).not.toMatch(/alerte/i)
    expect(vue.text()).toContain('Diversité du rappel de 24 h : 1 famille sur 11')
    expect(vue.text()).toContain('Diversité du rappel de 24 h : 6 familles sur 11')
    expect(vue.text()).toContain('N\'enregistrez aucune information sur la santé ou la religion')
    expect(vue.text()).toContain('Téléphone')
    expect(vue.text()).toContain('validé par Nutritionniste fictive le 3 déc. 2026')
  })

  it('seuils non réglés : le score seul, sans position ; groupes sans réponse : pas de score', async () => {
    const vue = await monter({ accord: ACCORD, seuils: SANS_SEUILS, entretiens: [
      entretien('e1'),
      entretien('e2', { statut: 'Envoyé', sca: { ...SCA, fruits: null, laitiers: null }, scores: { sca: null, diversite: 0, position: null },
        rappel24h: [{ moment: 'Matin', aliment: 'Bouillie fictive', quantite: '1 bol', famille: null }] }),
    ] })
    expect(scores(vue).map(p => p.text())).toEqual(['Score 28 · Seuils non réglés', 'Score non calculé : 2 groupes sans réponse'])
    expect(vue.text()).toContain('0 famille sur 11 · 1 aliment à classer')
    expect(vue.text()).toContain('Seuils du score : non réglés')
    expect(vue.text()).toContain("Les seuils sont vides tant que la nutritionniste ne les a pas réglés d'après sa source.")
  })

  it('seuils : source envoyée avec les deux valeurs', async () => {
    const vue = await monter({ accord: ACCORD, seuils: SANS_SEUILS, entretiens: [] })
    put.mockResolvedValue({ data: { message: 'Seuils enregistrés.', seuils: SEUILS } })
    const [seuil1, seuil2, source] = vue.get('details').findAll('input')
    await seuil1!.setValue('21')
    await seuil2!.setValue('35,5')
    await source!.setValue('PAM, guide fictif')
    await vue.get('details form').trigger('submit')
    await flushPromises()
    expect(put).toHaveBeenCalledWith('/api/admin/nutrition/seuils-sca', { seuil1: '21', seuil2: '35,5', source: 'PAM, guide fictif' })
  })

  it('ouvrir, corriger et valider : le refus du serveur dit ce qui manque', async () => {
    const ouvert = entretien('e9', { statut: 'Envoyé', moyen: null, dateEntretien: null, validePar: null, valideLe: null,
      rappel24h: [{ moment: 'Midi', aliment: 'Pâte fictive', quantite: '2 boules', famille: null }], scores: { sca: 28, diversite: 0, position: null } })
    const vue = await monter({ accord: ACCORD, seuils: SANS_SEUILS, entretiens: [] })
    post.mockResolvedValueOnce({ data: { message: 'Un entretien est déjà en cours : il est repris.', entretien: ouvert } })
    get.mockResolvedValue({ data: { accord: ACCORD, seuils: SANS_SEUILS, entretiens: [ouvert] } }) // Fiche relue après l'ouverture
    await bouton(vue, 'Ouvrir un entretien').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/api/admin/nutrition/clients/c1/entretiens')
    const form = vue.get('article form')
    await form.findAll('select').find(s => s.find('option[value="cereales"]').exists())!.setValue('cereales')
    await form.get('input[type="checkbox"][value="Soir"]').setValue(true)
    await form.findAll('select').find(s => s.find('option[value="Visite"]').exists())!.setValue('Visite')
    await form.get('input[type="date"]').setValue('2026-12-24')

    put.mockResolvedValue({ data: { message: 'Entretien enregistré.', entretien: ouvert } })
    post.mockRejectedValueOnce(refus("Avant de valider : répondez à 1 groupe d'aliments."))
    await bouton(vue, 'Valider').trigger('click')
    await flushPromises()
    expect(put).toHaveBeenCalledWith('/api/admin/nutrition/entretiens/e9', {
      sca: SCA, rappel24h: [{ moment: 'Midi', aliment: 'Pâte fictive', quantite: '2 boules', famille: 'cereales' }],
      momentsVides: ['Soir'], moyen: 'Visite', dateEntretien: '2026-12-24',
    })
    expect(post).toHaveBeenLastCalledWith('/api/admin/nutrition/entretiens/e9/validation', {})
    expect(vue.get('[role="alert"]').text()).toBe("Avant de valider : répondez à 1 groupe d'aliments.")
    expect(vue.find('article form').exists()).toBe(true)
  })

  it('supprimer demande une confirmation ; sans accord, rien ne s’ouvre ni ne se corrige', async () => {
    const vue = await monter({ accord: ACCORD, seuils: SANS_SEUILS, entretiens: [entretien('e1')] })
    fire.mockResolvedValueOnce({ isConfirmed: false })
    await bouton(vue, 'Supprimer').trigger('click')
    await flushPromises()
    expect(supprimer).not.toHaveBeenCalled()
    fire.mockResolvedValueOnce({ isConfirmed: true })
    supprimer.mockResolvedValue({ data: { message: 'Entretien supprimé.' } })
    await bouton(vue, 'Supprimer').trigger('click')
    await flushPromises()
    expect(supprimer).toHaveBeenCalledWith('/api/admin/nutrition/entretiens/e1')

    const sansAccord = await monter({ accord: { actif: false, date: null, version: '' }, seuils: SANS_SEUILS, entretiens: [entretien('e1')] })
    expect(sansAccord.text()).toContain("Le client n'a pas donné son accord aux entretiens")
    expect(sansAccord.text()).not.toContain('Ouvrir un entretien')
    expect(sansAccord.text()).not.toContain('Voir et corriger')
  })
})
