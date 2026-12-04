import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { AxiosError, AxiosHeaders } from 'axios'
import api from '@/stores/api'
import type { ReponseImportFiches } from '@/services/reperesNutrition'
import ImportFichesMarkdown from '../ImportFichesMarkdown.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { post: vi.fn<Requete>() } }))
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<() => Promise<{ isConfirmed: boolean }>>(async () => ({ isConfirmed: true })) } }))

// Réponses fictives de POST /api/admin/nutrition/fiches/import (forme du contrat, comme l'import du référentiel)
const reponse = (statut: 'creation' | 'erreur', message = 'Simulation : rien n’est enregistré.'): ReponseImportFiches => ({
  message,
  resume: { lignes: 1, creations: statut === 'creation' ? 1 : 0, modifications: 0, inchanges: 0, erreurs: statut === 'erreur' ? 1 : 0, validees: 0 },
  lignes: [{ ligne: 3, reference: 'P01', produit: 'Riz test', statut, changements: statut === 'creation' ? ['créée'] : [], messages: statut === 'erreur' ? ['Source inconnue.'] : [] }],
})
const TEXTE = '| Référence | Famille |\n|---|---|\n| P01 | Céréales |'

const post = vi.mocked(api.post)
const monter = () => mount(ImportFichesMarkdown, { props: { produits: [] } })
const boutonEnregistrer = (vue: ReturnType<typeof monter>) => vue.findAll('button').find(b => b.text().includes('Enregistrer'))!
async function verifier(vue: ReturnType<typeof monter>, texte = TEXTE) {
  await vue.get('textarea').setValue(texte)
  await vue.get('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => vi.clearAllMocks())

describe('import Markdown des fiches nutritionnelles', () => {
  it('« Vérifier » lance une simulation, puis « Enregistrer » est actif', async () => {
    post.mockResolvedValue({ data: reponse('creation') })
    const vue = monter()
    await verifier(vue)
    expect(post).toHaveBeenCalledWith('/api/admin/nutrition/fiches/import', { texte: TEXTE, appliquer: false, validerCompletes: false })
    expect(vue.text()).toContain('Riz test')
    expect(boutonEnregistrer(vue).attributes('disabled')).toBeUndefined()
  })

  it('désactive « Enregistrer » si le texte change depuis la vérification, et le réactive s’il revient au texte vérifié', async () => {
    post.mockResolvedValue({ data: reponse('creation') })
    const vue = monter()
    await verifier(vue)
    await vue.get('textarea').setValue(`${TEXTE}\n| P02 | Légumes |`)
    expect(boutonEnregistrer(vue).attributes('disabled')).toBeDefined()
    expect(vue.text()).toContain('a changé depuis la vérification')
    await vue.get('textarea').setValue(TEXTE)
    expect(boutonEnregistrer(vue).attributes('disabled')).toBeUndefined()
  })

  it('désactive aussi « Enregistrer » si la case « Valider les fiches complètes » change', async () => {
    post.mockResolvedValue({ data: reponse('creation') })
    const vue = monter()
    expect((vue.get('#import-fiches-valider').element as HTMLInputElement).checked).toBe(false)
    await verifier(vue)
    await vue.get('#import-fiches-valider').setValue(true)
    expect(boutonEnregistrer(vue).attributes('disabled')).toBeDefined()
  })

  it('montre les lignes en erreur et garde « Enregistrer » désactivé', async () => {
    post.mockRejectedValue(new AxiosError('400', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 400, statusText: 'Bad Request', headers: {}, config: { headers: new AxiosHeaders() }, data: { ...reponse('erreur'), message: '1 ligne en erreur.' },
    }))
    const vue = monter()
    await verifier(vue)
    expect(vue.text()).toContain('Source inconnue.')
    expect(vue.get('[role="alert"]').text()).toBe('1 ligne en erreur.')
    expect(boutonEnregistrer(vue).attributes('disabled')).toBeDefined()
  })

  it('enregistre après confirmation et transmet le message du serveur', async () => {
    post.mockResolvedValueOnce({ data: reponse('creation') }).mockResolvedValueOnce({ data: reponse('creation', '1 fiche créée.') })
    const vue = monter()
    await verifier(vue)
    await boutonEnregistrer(vue).trigger('click')
    await flushPromises()
    expect(post).toHaveBeenLastCalledWith('/api/admin/nutrition/fiches/import', { texte: TEXTE, appliquer: true, validerCompletes: false })
    expect(vue.emitted('importe')).toEqual([['1 fiche créée.']])
  })
})
