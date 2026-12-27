import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import api from '@/stores/api'
import type { SourceProspection } from '@/config/prospection'
import OngletSources from '../OngletSources.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { post: vi.fn<Requete>(), put: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<() => Promise<{ isConfirmed: boolean }>>(async () => ({ isConfirmed: true })) } }))

const SOURCES: SourceProspection[] = [
  { _id: 's1', nom: 'Enquête du site', type: 'enquete_site', texteAccord: 'J’accepte qu’Ahitché me recontacte au sujet de mes réponses', accordOffres: false, collecteLe: null },
  { _id: 's2', nom: 'Fiche du marché', type: 'import', texteAccord: 'J’accepte de recevoir les offres d’Ahitché', accordOffres: true, collecteLe: '2026-11-15' },
]
const post = vi.mocked(api.post)
const monter = (estAdmin = true) => mount(OngletSources, {
  props: { sources: SOURCES, chargement: false, erreurChargement: false, estAdmin },
  global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
})
type Vue = ReturnType<typeof monter>
const formulaire = (vue: Vue) => vue.get('form[aria-labelledby="titre-form-source"]')
const alertes = (vue: Vue) => vue.findAll('[role="alert"]').map(a => a.text())

beforeEach(() => vi.clearAllMocks())

describe('sources et import de la prospection', () => {
  it('montre chaque source avec sa date de collecte, son accord et le badge des offres', () => {
    const vue = monter()
    const fiche = vue.findAll('ul[aria-label="Sources"] li')[1]!
    expect(fiche.text()).toContain('Collectée le 15/11/2026')
    expect(fiche.text()).toContain('L\'accord couvre les offres')
    expect(vue.findAll('ul[aria-label="Sources"] li')[0]!.text()).not.toContain('L\'accord couvre les offres')
  })

  it('cache l’ajout de source et l’import au coordinateur', () => {
    const vue = monter(false)
    expect(vue.find('form').exists()).toBe(false)
    expect(vue.find('#titre-import').exists()).toBe(false)
    expect(vue.find('button').exists()).toBe(false) // Ni « Modifier »
    expect(vue.text()).toContain('L\'ajout d\'une source et l\'import d\'une liste sont réservés à l\'administrateur.')
  })

  it('exige la date de collecte et envoie l’accord aux offres, décoché par défaut', async () => {
    post.mockResolvedValue({ data: { source: {} } })
    const vue = monter()
    const form = formulaire(vue)
    const caseOffres = form.get<HTMLInputElement>('#source-accord-offres')
    expect(caseOffres.element.checked).toBe(false)
    expect(form.text()).toContain('À cocher seulement si le texte de l\'accord ci-dessus parle d\'offres.')

    await form.get('input[type="text"]').setValue('Fiche de la foire')
    await form.get('textarea').setValue('J’accepte qu’Ahitché me recontacte')
    await form.trigger('submit')
    expect(post).not.toHaveBeenCalled()
    expect(alertes(vue)).toContain('Indiquez la date de la collecte.')

    await form.get('input[type="date"]').setValue('2026-12-20')
    await form.trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/api/admin/prospection/sources', {
      nom: 'Fiche de la foire', texteAccord: 'J’accepte qu’Ahitché me recontacte', collecteLe: '2026-12-20', accordOffres: false,
    })
  })

  it('vérifie l’import sans écrire et liste chaque ligne non importée avec son motif', async () => {
    post.mockResolvedValue({ data: {
      nouveaux: 1, doublons: 1, exclus: 1,
      invalides: [{ ligne: 2, motif: 'Numéro invalide' }, { ligne: 3, motif: 'Doublon dans le collage' }, { ligne: 4, motif: 'Opposé (STOP)' }],
    } })
    const vue = monter()
    const zone = vue.get('section[aria-labelledby="titre-import"]')
    await zone.get('select').setValue('s2')
    await zone.get('textarea').setValue('Prénom;Téléphone;Besoins\nAwa;97000001;Riz\nKoffi;12;\n\nAwa bis;97000001;\nRose;97000003;Huile')
    expect(zone.text()).toContain('4 lignes lues')
    await zone.get('form').trigger('submit')
    await flushPromises()

    expect(post).toHaveBeenCalledWith('/api/admin/prospection/import', expect.objectContaining({ source: 's2', appliquer: false }))
    expect(zone.findAll('dl dd').map(d => d.text())).toEqual(['1', '1', '1', '1']) // Nouveaux, doublons, exclus, invalides
    // Numéro de la ligne dans le texte collé (en-tête et ligne vide comptés)
    expect(zone.findAll('ul[aria-label="Lignes non importées"] li').map(li => li.text())).toEqual([
      'Ligne 3 (Koffi · 12) : Numéro invalide',
      'Ligne 5 (Awa bis · 97000001) : Doublon dans le collage',
      'Ligne 6 (Rose · 97000003) : Opposé (STOP)',
    ])

    await zone.get('textarea').setValue('Awa;97000001;Riz')
    expect(zone.text()).toContain('Le tableau ou la source a changé depuis la vérification')
  })
})
