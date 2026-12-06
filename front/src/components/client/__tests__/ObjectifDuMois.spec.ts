import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import api from '@/stores/api'
import type { ObjectifDuMois as Objectif } from '@/services/reperesNutrition'
import ObjectifDuMois from '../ObjectifDuMois.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { put: vi.fn<Requete>(), delete: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() }) }))

// Objectifs publiés fictifs (rédigés par la nutritionniste, publiés par l'admin)
const OBJECTIFS = ['Ajouter des légumes à 3 repas par semaine', "Une famille d'aliments de plus ce mois-ci"]
const RETENU: Objectif = { texte: OBJECTIFS[1]!, mois: '2026-12', date: '2026-12-04T09:00:00.000Z' }

const put = vi.mocked(api.put)
const supprimer = vi.mocked(api.delete)
const monter = (objectif: Objectif | null = null) => mount(ObjectifDuMois, { props: { objectifs: OBJECTIFS, objectif } })
const bouton = (vue: ReturnType<typeof monter>, texte: string) => vue.findAll('button').find(b => b.text() === texte)

beforeEach(() => vi.clearAllMocks())

describe('« Mon objectif du mois »', () => {
  it('sans objectif : la liste fermée, sans champ libre, et « Choisir cet objectif » inactif tant que rien n’est choisi', () => {
    const vue = monter()
    expect(vue.findAll('input[type="radio"]').map(r => (r.element as HTMLInputElement).value)).toEqual(OBJECTIFS)
    expect(vue.find('input[type="text"], textarea').exists()).toBe(false)
    expect(bouton(vue, 'Choisir cet objectif')!.attributes('disabled')).toBeDefined()
    expect(vue.text()).toContain('Vos repères du mois suivant montreront si vos livraisons vont dans ce sens.')
  })

  it('le choix envoie l’objectif exact, puis affiche l’objectif retenu', async () => {
    put.mockResolvedValue({ data: { message: 'Objectif enregistré.', objectifDuMois: { ...RETENU, texte: OBJECTIFS[0] } } })
    const vue = monter()
    await vue.get(`input[value="${OBJECTIFS[0]}"]`).setValue(true)
    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(put).toHaveBeenCalledWith('/api/auth/nutrition/objectif', { objectif: OBJECTIFS[0] })
    expect(vue.emitted('maj')).toEqual([[{ ...RETENU, texte: OBJECTIFS[0] }]])
    await vue.setProps({ objectif: { ...RETENU, texte: OBJECTIFS[0]! } })
    expect(vue.text()).toContain('Décembre 2026')
    expect(vue.find('form').exists()).toBe(false)
  })

  it('objectif retenu : « Changer » rouvre la liste avec le choix actuel, « Annuler » la referme', async () => {
    const vue = monter(RETENU)
    expect(vue.text()).toContain(RETENU.texte)
    await bouton(vue, 'Changer')!.trigger('click')
    expect((vue.get(`input[value="${RETENU.texte}"]`).element as HTMLInputElement).checked).toBe(true)
    expect(bouton(vue, 'Choisir cet objectif')!.attributes('disabled')).toBeDefined() // Même objectif : rien à envoyer
    await bouton(vue, 'Annuler')!.trigger('click')
    expect(vue.find('form').exists()).toBe(false)
  })

  it('« Retirer » envoie DELETE sans corps et vide l’objectif', async () => {
    supprimer.mockResolvedValue({ data: { message: 'Objectif retiré.' } })
    const vue = monter(RETENU)
    await bouton(vue, 'Retirer')!.trigger('click')
    await flushPromises()
    expect(supprimer).toHaveBeenCalledWith('/api/auth/nutrition/objectif')
    expect(vue.emitted('maj')).toEqual([[null]])
  })

  it('un refus du serveur garde l’objectif affiché', async () => {
    supprimer.mockRejectedValue(new Error('réseau'))
    const vue = monter(RETENU)
    await bouton(vue, 'Retirer')!.trigger('click')
    await flushPromises()
    expect(vue.emitted('maj')).toBeUndefined()
    expect(vue.text()).toContain(RETENU.texte)
  })
})
