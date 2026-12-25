import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { FAMILLES } from '@/config/nutrition'
import api from '@/stores/api'
import OngletAlimentation from '../OngletAlimentation.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { get: vi.fn<Requete>(), post: vi.fn<Requete>(), patch: vi.fn<Requete>(), delete: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() }) }))

// Réponse fictive de GET /api/auth/nutrition (forme de monSuivi, NutritionController.js)
const suivi = (modif: Record<string, unknown> = {}) => ({
  profil: { foyer: { '0-5': 0, '6-12': 1, '13-17': 0, '18-59': 2, '60+': 0 }, objectifs: [], platsAimes: '', alimentsNonAimes: '', prochainPoint: null },
  recommandations: [], menus: [], mentionSante: '', objectifsPossibles: [], tranches: ['0-5', '6-12', '13-17', '18-59', '60+'],
  ouvertClients: true,
  analyse: { active: false, date: null, version: '' },
  accordWhatsApp: { actif: false, date: null },
  famillesAilleurs: [],
  versionAnalyse: '2026-12-v2',
  ...modif,
})
const resultat = {
  equivalentsAdultes: 2.7, joursCouverts: 30, energieTotaleKcal: 150000, joursRepas: 28,
  familles: FAMILLES.map(f => ({ code: f.code, nom: f.nom, grammes: 0, gParPersonneJour: null, energieKcal: 0, presente: false, ailleurs: false, produits: [] })),
  famillesPresentes: 0, fruitsLegumesGParPersonneJour: null, lipidesPctEnergie: null, produitsNonComptes: [], reperes: [], indicateursEvalues: [],
  periode: { du: '2026-09-04T23:00:00.000Z', au: '2026-12-03T10:00:00.000Z', livraisons: 2 },
}

const get = vi.mocked(api.get)
const post = vi.mocked(api.post)
function repondre(donnees: ReturnType<typeof suivi>) {
  get.mockImplementation(async (url: string) => {
    if (url === '/api/auth/nutrition') return { data: donnees }
    if (url === '/api/auth/nutrition/reperes') return { data: resultat }
    if (url === '/api/auth/nutrition/historique') return { data: { mois: [{ mois: '2026-12', livraisons: 1, famillesPresentes: 6, fruitsLegumesGParPersonneJour: 40, joursRepas: 25 }] } }
    if (url === '/api/auth/nutrition/entretiens') return { data: { accord: { actif: false, date: null, version: '' }, versionEntretiens: '2026-12-v1', enCours: null, valides: [] } }
    throw new Error(`Adresse inattendue : ${url}`)
  })
}
const monter = async () => {
  const vue = mount(OngletAlimentation)
  await flushPromises()
  return vue
}

beforeEach(() => vi.clearAllMocks())

describe('onglet « Alimentation »', () => {
  it('pas encore ouvert : le suivi seul, avec la ligne « Bientôt »', async () => {
    repondre(suivi({ ouvertClients: false }))
    const vue = await monter()
    expect(vue.text()).toContain('Bientôt : des repères calculés à partir de vos livraisons Ahitché.')
    expect(vue.text()).toContain('Mon suivi alimentaire')
    expect(vue.text()).not.toContain("Activer l'analyse de mes livraisons")
  })

  it('ouvert sans questionnaire : demande de le remplir d’abord, sans formulaire d’accord', async () => {
    repondre(suivi({ profil: null }))
    const vue = await monter()
    expect(vue.text()).toContain("Remplissez d'abord le questionnaire")
    expect(vue.find('input[required]').exists()).toBe(false)
  })

  it('consentement non coché par défaut ; l’activation envoie l’accord, la version et les familles cochées', async () => {
    repondre(suivi())
    const vue = await monter()
    const [accord, whatsApp] = vue.findAll('[role="group"] input[type="checkbox"]')
    expect((accord!.element as HTMLInputElement).checked).toBe(false)
    expect((whatsApp!.element as HTMLInputElement).checked).toBe(false)
    expect(vue.get('button[type="submit"]').attributes('disabled')).toBeDefined()

    post.mockResolvedValue({ data: {
      message: 'Analyse activée.', analyse: { active: true, date: '2026-12-04T09:00:00.000Z', version: '2026-12-v2' },
      accordWhatsApp: { actif: false, date: null }, famillesAilleurs: ['poissons'],
    } })
    await vue.get('input[value="poissons"]').setValue(true)
    await accord!.setValue(true)
    await vue.get('form').trigger('submit')
    await flushPromises()

    expect(post).toHaveBeenCalledWith('/api/auth/nutrition/analyse', { consentement: true, version: '2026-12-v2', accordWhatsApp: false, famillesAilleurs: ['poissons'] })
    // Analyse active : repères et historique chargés
    expect(vue.text()).toContain('Livraisons du 5 septembre 2026 au 3 décembre 2026 · 2 livraisons')
    expect(vue.text()).toContain('Décembre 2026')
    expect(vue.text()).toContain('Désactiver l’analyse')
  })

  const ACTIVE = { analyse: { active: true, date: '2026-12-01T09:00:00.000Z', version: '2026-12-v2' } }
  it('analyse active : « Mon objectif du mois » seulement si des objectifs sont publiés', async () => {
    repondre(suivi({ ...ACTIVE, objectifsDuMois: [], objectifDuMois: null }))
    expect((await monter()).text()).not.toContain('Mon objectif du mois')

    repondre(suivi({ ...ACTIVE, objectifsDuMois: ['Ajouter des légumes à 3 repas par semaine'], objectifDuMois: null }))
    const vue = await monter()
    expect(vue.text()).toContain('Mon objectif du mois')
    expect(vue.find('input[type="radio"][value="Ajouter des légumes à 3 repas par semaine"]').exists()).toBe(true)
  })

  it('analyse inactive : pas de bloc objectif, même avec des objectifs publiés', async () => {
    repondre(suivi({ objectifsDuMois: ['Ajouter des légumes à 3 repas par semaine'] }))
    expect((await monter()).text()).not.toContain('Mon objectif du mois')
  })

  it('entretiens avec la nutritionniste : sous le suivi, chargés à la demande ; sans suivi, la phrase seule', async () => {
    repondre(suivi({ profil: null }))
    const sansSuivi = await monter()
    await vi.waitFor(() => expect(sansSuivi.text()).toContain('Entretiens avec la nutritionniste'))
    expect(sansSuivi.text()).toContain("Remplissez d'abord votre suivi alimentaire, juste au-dessus")
    expect(get).not.toHaveBeenCalledWith('/api/auth/nutrition/entretiens')

    repondre(suivi())
    const avecSuivi = await monter()
    await vi.waitFor(() => expect(avecSuivi.text()).toContain('Accepter les entretiens avec la nutritionniste'))
    expect(get).toHaveBeenCalledWith('/api/auth/nutrition/entretiens')
    expect(avecSuivi.text().indexOf('Mon suivi alimentaire')).toBeLessThan(avecSuivi.text().indexOf('Entretiens avec la nutritionniste'))
  })
})
