import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import Swal, { type SweetAlertOptions } from 'sweetalert2'
import api from '@/stores/api'
import EntretiensNutrition from '../EntretiensNutrition.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>(), put: vi.fn<Requete>(), delete: vi.fn<Requete>() } }))
const toast = vi.hoisted(() => ({ success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<(options: SweetAlertOptions) => Promise<unknown>>() } }))

// Réponses fictives de l'API (forme de mesEntretiens et enregistrerMonEntretien, back/src/controllers/NutritionController.js)
const SANS_REPONSE = { feculents: null, legumineuses: null, legumes: null, fruits: null, 'viandes-poissons-oeufs': null, laitiers: null, sucres: null, huiles: null }
const SCA = { feculents: 7, legumineuses: 3, legumes: 5, fruits: 2, 'viandes-poissons-oeufs': 4, laitiers: 1, sucres: 6, huiles: 7 }
const RAPPEL = [{ moment: 'Midi', aliment: 'Pâte fictive', quantite: '2 boules' }, { moment: 'Midi', aliment: 'Sauce gombo fictive', quantite: '1 louche' }]
const ACCORD = { actif: true, date: '2026-12-24T09:00:00.000Z', version: '2026-12-v1' }
const reponse = (modif: Record<string, unknown> = {}) => ({ accord: ACCORD, versionEntretiens: '2026-12-v1', enCours: null, valides: [], ...modif })
const enCours = (modif: Record<string, unknown> = {}) => ({ _id: 'e1', statut: 'Brouillon', sca: SANS_REPONSE, rappel24h: [], momentsVides: [], updatedAt: '2026-12-25T09:00:00.000Z', ...modif })

const get = vi.mocked(api.get)
const post = vi.mocked(api.post)
const put = vi.mocked(api.put)
const supprimer = vi.mocked(api.delete)
const fire = Swal.fire as unknown as Mock<(options: SweetAlertOptions) => Promise<unknown>>

async function monter(donnees: object, suiviRempli = true) {
  get.mockResolvedValue({ data: donnees })
  const vue = mount(EntretiensNutrition, { props: { suiviRempli } })
  await flushPromises()
  return vue
}
type Vue = Awaited<ReturnType<typeof monter>>
const bouton = (vue: Vue, texte: string) => vue.findAll('button').find(b => b.text() === texte)!
// Une case « Je n'ai rien mangé à ce moment » et un bloc de lignes par moment, dans l'ordre de la journée
const caseRienMange = (vue: Vue, i: number) => vue.findAll('input[type="checkbox"]')[i]!
const lignesDuMoment = (vue: Vue, i: number) => vue.findAll('form > fieldset')[1]!.findAll('fieldset')[i]!

beforeEach(() => vi.clearAllMocks())

describe('entretiens avec la nutritionniste (espace client)', () => {
  it('sans suivi alimentaire : une phrase qui invite à le remplir, sans requête', async () => {
    const vue = await monter(reponse(), false)
    expect(vue.text()).toContain("Remplissez d'abord votre suivi alimentaire")
    expect(get).not.toHaveBeenCalled()
    expect(vue.find('input').exists()).toBe(false)
  })

  it('accord obligatoire : case jamais cochée d’avance, aucun questionnaire avant l’accord, version envoyée', async () => {
    const vue = await monter(reponse({ accord: { actif: false, date: null, version: '' } }))
    expect(get).toHaveBeenCalledWith('/api/auth/nutrition/entretiens')
    expect(vue.text()).toContain('Accepter les entretiens avec la nutritionniste')
    expect(vue.text()).toContain('Tout est effacé automatiquement un an après votre dernier entretien')
    expect(vue.get('a[href="/confidentialite#usage-entretiens"]').text()).toContain('En savoir plus')
    const accord = vue.get('input[type="checkbox"]')
    expect((accord.element as HTMLInputElement).checked).toBe(false)
    expect(vue.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(vue.find('input[type="radio"]').exists()).toBe(false)
    expect(vue.text()).not.toContain('Envoyer à la nutritionniste')

    // Accord donné à une ancienne version : redemandé
    post.mockResolvedValue({ data: { message: 'Accord aux entretiens nutritionnels enregistré.', accord: ACCORD } })
    await accord.setValue(true)
    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/api/auth/nutrition/entretiens/accord', { consentement: true, version: '2026-12-v1' })
    expect(vue.text()).toContain('Questionnaire des entretiens')
    expect(vue.findAll('input[type="radio"]')).toHaveLength(8 * 8)
  })

  it('un accord donné à un autre texte se redemande', async () => {
    const vue = await monter(reponse({ accord: { ...ACCORD, version: '2026-11-v0' } }))
    expect(vue.text()).toContain("J'accepte les entretiens avec la nutritionniste et j'ai lu ces informations.")
    expect(vue.find('input[type="radio"]').exists()).toBe(false)
  })

  it('case « rien mangé » : les lignes du moment sont vidées et désactivées, et ne partent pas', async () => {
    const vue = await monter(reponse())
    const [alimentMatin, quantiteMatin, alimentMidi] = vue.findAll('input[type="text"]')
    await alimentMatin!.setValue('Bouillie de maïs fictive')
    await quantiteMatin!.setValue('1 bol')
    await alimentMidi!.setValue('Pâte fictive')
    await caseRienMange(vue, 1).setValue(true) // Midi

    const midi = lignesDuMoment(vue, 1)
    expect((midi.element as HTMLFieldSetElement).disabled).toBe(true)
    expect(midi.findAll('input[type="text"]').map(i => (i.element as HTMLInputElement).value)).toEqual(['', ''])
    expect((lignesDuMoment(vue, 0).element as HTMLFieldSetElement).disabled).toBe(false)
    expect(vue.text()).not.toMatch(/pourquoi/i)

    put.mockResolvedValue({ data: { message: 'Vos réponses sont enregistrées.', enCours: enCours({
      rappel24h: [{ moment: 'Matin', aliment: 'Bouillie de maïs fictive', quantite: '1 bol' }], momentsVides: ['Midi'],
    }) } })
    await vue.get('form').trigger('submit') // « Enregistrer »
    await flushPromises()
    expect(put).toHaveBeenCalledWith('/api/auth/nutrition/entretiens/en-cours', {
      sca: SANS_REPONSE, rappel24h: [{ moment: 'Matin', aliment: 'Bouillie de maïs fictive', quantite: '1 bol' }], momentsVides: ['Midi'], envoyer: false,
    })
    expect(vue.text()).toContain('Statut : Brouillon')
    expect((caseRienMange(vue, 1).element as HTMLInputElement).checked).toBe(true)

    // Décochée : les lignes du moment reviennent, vides
    await caseRienMange(vue, 1).setValue(false)
    expect((lignesDuMoment(vue, 1).element as HTMLFieldSetElement).disabled).toBe(false)
  })

  it('envoi : jours choisis au doigt et lignes remplies, « Envoyé » ensuite ; un mot de santé ne part pas', async () => {
    const vue = await monter(reponse({ enCours: enCours({ rappel24h: RAPPEL }) }))
    expect(vue.text()).toContain('Statut : Brouillon')
    await vue.get('input[name="sca-feculents"][value="7"]').setValue(true)
    await vue.get('input[name="sca-huiles"][value="0"]').setValue(true)
    await vue.findAll('input[type="text"]')[0]!.setValue('Tisane contre le diabète') // Matin
    await bouton(vue, 'Envoyer à la nutritionniste').trigger('click')
    await flushPromises()
    expect(put).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('« diabète » n\'a pas sa place ici'))

    await vue.findAll('input[type="text"]')[0]!.setValue('  Bouillie de maïs fictive ')
    put.mockResolvedValue({ data: { message: 'Vos réponses sont envoyées à notre nutritionniste.', enCours: enCours({ statut: 'Envoyé' }) } })
    await bouton(vue, 'Envoyer à la nutritionniste').trigger('click')
    await flushPromises()
    expect(put).toHaveBeenCalledWith('/api/auth/nutrition/entretiens/en-cours', {
      sca: { ...SANS_REPONSE, feculents: 7, huiles: 0 },
      rappel24h: [{ moment: 'Matin', aliment: 'Bouillie de maïs fictive', quantite: '' }, ...RAPPEL],
      momentsVides: [], envoyer: true,
    })
    expect(toast.success).toHaveBeenCalledWith('Vos réponses sont envoyées à notre nutritionniste.')
    expect(vue.text()).toContain('Statut : Envoyé')
  })

  it('jamais de score côté client, même si l’API en renvoyait un ; entretiens validés en lecture seule', async () => {
    const vue = await monter(reponse({
      enCours: enCours({ sca: SCA, scores: { sca: 56.5, diversite: 3, position: 'entre-seuils' } }),
      valides: [{
        _id: 'v1', dateEntretien: '2026-12-03T10:00:00.000Z', sca: SCA, momentsVides: ['Soir'], moyen: 'Visite',
        rappel24h: RAPPEL.map(l => ({ ...l, famille: 'cereales' })), scores: { sca: 56.5, diversite: 3, position: 'entre-seuils' },
      }],
    }))
    const texte = vue.text()
    expect(texte).toContain('Entretien du 3 décembre 2026')
    expect(texte).toContain('Céréales, racines et tubercules : 7 jours')
    expect(texte).toContain('Midi : Pâte fictive (2 boules), Sauce gombo fictive (1 louche)')
    expect(texte).toContain('Soir : rien mangé à ce moment')
    expect(texte).not.toMatch(/score|seuil|56[,.]5|diversit|famille|Céréales :|Visite|Entre les deux/i)
    expect(vue.html()).not.toMatch(/56[,.]5|entre-seuils|cereales/)
  })

  it('retrait de l’accord et suppression des réponses en cours : confirmation d’abord', async () => {
    const vue = await monter(reponse({ enCours: enCours(), valides: [{ _id: 'v1', dateEntretien: '2026-12-03T10:00:00.000Z', sca: SCA, rappel24h: [], momentsVides: [] }] }))
    fire.mockResolvedValue({ isConfirmed: false })
    await bouton(vue, 'Supprimer mes réponses en cours').trigger('click')
    await bouton(vue, 'Retirer mon accord').trigger('click')
    await flushPromises()
    expect(fire).toHaveBeenCalledTimes(2)
    expect(supprimer).not.toHaveBeenCalled()

    fire.mockResolvedValue({ isConfirmed: true })
    supprimer.mockResolvedValue({ data: { message: 'Vos réponses en cours sont supprimées.' } })
    await bouton(vue, 'Supprimer mes réponses en cours').trigger('click')
    await flushPromises()
    expect(supprimer).toHaveBeenLastCalledWith('/api/auth/nutrition/entretiens/en-cours')
    expect(vue.text()).not.toContain('Statut :')
    expect(vue.text()).toContain('Vos entretiens validés')

    supprimer.mockResolvedValue({ data: { message: 'Accord retiré : vos entretiens nutritionnels sont effacés.' } })
    await bouton(vue, 'Retirer mon accord').trigger('click')
    await flushPromises()
    expect(supprimer).toHaveBeenLastCalledWith('/api/auth/nutrition/entretiens/accord')
    expect(vue.text()).not.toContain('Vos entretiens validés')
    expect((vue.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
    expect(vue.text()).toContain("J'accepte les entretiens avec la nutritionniste")
  })
})
