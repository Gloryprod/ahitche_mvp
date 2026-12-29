import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import Swal from 'sweetalert2'
import ListeElementsSite from '../ListeElementsSite.vue'
import { deplacerElement } from '../champsSite'

// Lot 5 du Site public v2 : lignes compactes, menu « … » (Monter, Descendre, Supprimer), poignée pour glisser
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<() => Promise<{ isConfirmed: boolean }>>() } }))
afterEach(() => { vi.clearAllMocks(); document.body.innerHTML = '' })

interface Question { id: string; question: string }
const QUESTIONS: Question[] = [{ id: 'q1', question: 'Comment commander ?' }, { id: 'q2', question: 'Comment payer ?' }, { id: 'q3', question: 'Où livrez-vous ?' }]

function monter(liste: Question[] = QUESTIONS, lectureSeule = false) {
  const vue = mount(ListeElementsSite<Question>, {
    props: {
      liste, 'onUpdate:liste': (v: Question[]) => vue.setProps({ liste: v }),
      prefixe: 'faq' as const, nom: 'question', max: 15, lectureSeule, champErreur: '', titre: (q: Question) => q.question, creer: () => ({ id: 'q4', question: '' }),
    },
    attachTo: document.body,
  })
  return vue
}
const ordre = (vue: ReturnType<typeof monter>) => vue.props('liste').map(q => q.id)
const annonce = (vue: ReturnType<typeof monter>) => vue.get('[role="status"]').text()
// Ouvre le menu « … » d'une ligne au clavier, puis touche une action
async function action(vue: ReturnType<typeof monter>, id: string, libelle: string) {
  await vue.get(`[data-menu="${id}"]`).trigger('keydown', { key: 'Enter' })
  await flushPromises()
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(e => e.textContent?.trim() === libelle)
  if (!item) throw new Error(`Action absente : ${libelle}`)
  item.click()
  await flushPromises()
  await new Promise(r => setTimeout(r, 20)) // Fermeture du menu
  await flushPromises()
}
const actions = async (vue: ReturnType<typeof monter>, id: string) => {
  await vue.get(`[data-menu="${id}"]`).trigger('keydown', { key: 'Enter' })
  await flushPromises()
  const libelles = [...document.querySelectorAll('[role="menuitem"]')].map(e => e.textContent?.trim())
  await vue.get(`[data-menu="${id}"]`).trigger('keydown', { key: 'Escape' })
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await flushPromises()
  return libelles
}

describe('menu « … » d\'une ligne', () => {
  it('Monter, Descendre : l\'élément change de place, sa nouvelle position est annoncée', async () => {
    const vue = monter()
    await action(vue, 'q3', 'Monter')
    expect(ordre(vue)).toEqual(['q1', 'q3', 'q2'])
    expect(annonce(vue)).toBe('Question « Où livrez-vous ? » déplacée en position 2 sur 3.')
    expect(document.activeElement?.getAttribute('data-menu')).toBe('q3') // Le focus suit l'élément déplacé
    await action(vue, 'q3', 'Monter')
    expect(ordre(vue)).toEqual(['q3', 'q1', 'q2'])
    await action(vue, 'q1', 'Descendre')
    expect(ordre(vue)).toEqual(['q3', 'q2', 'q1'])
    expect(annonce(vue)).toBe('Question « Comment commander ? » déplacée en position 3 sur 3.')
    vue.unmount()
  })

  it('seules les actions utiles : pas de Monter en tête, pas de Descendre en bas', async () => {
    const vue = monter()
    expect(await actions(vue, 'q1')).toEqual(['Descendre', 'Supprimer'])
    expect(await actions(vue, 'q2')).toEqual(['Monter', 'Descendre', 'Supprimer'])
    expect(await actions(vue, 'q3')).toEqual(['Monter', 'Supprimer'])
    vue.unmount()
  })

  it('Supprimer : confirmé, l\'élément disparaît et le focus va sur « Ajouter »', async () => {
    vi.mocked(Swal.fire).mockResolvedValue({ isConfirmed: true } as never)
    const vue = monter()
    await action(vue, 'q2', 'Supprimer')
    expect(Swal.fire).toHaveBeenCalledWith(expect.objectContaining({ title: 'Supprimer la question 2 ?' }))
    expect(ordre(vue)).toEqual(['q1', 'q3'])
    expect(annonce(vue)).toBe('Question supprimée. 2 restantes.')
    expect(document.activeElement?.id).toBe('site-faq-ajouter')
    vue.unmount()
  })

  it('Supprimer puis Annuler : rien ne change, le focus revient sur le menu de la ligne', async () => {
    vi.mocked(Swal.fire).mockResolvedValue({ isConfirmed: false } as never)
    const vue = monter()
    await action(vue, 'q2', 'Supprimer')
    expect(ordre(vue)).toEqual(['q1', 'q2', 'q3'])
    expect(document.activeElement?.getAttribute('data-menu')).toBe('q2')
    vue.unmount()
  })

  it('un seul élément : pas de poignée ; lecture seule : ni poignée, ni menu, ni ajout', () => {
    const seule = monter([QUESTIONS[0]!])
    expect(seule.find('[data-poignee]').exists()).toBe(false)
    expect(seule.find('[data-menu]').exists()).toBe(true)
    seule.unmount()
    const lecture = monter(QUESTIONS, true)
    expect(lecture.find('[data-poignee]').exists()).toBe(false)
    expect(lecture.find('[data-menu]').exists()).toBe(false)
    expect(lecture.find('#site-faq-ajouter').exists()).toBe(false)
    lecture.unmount()
  })
})

describe('glisser', () => {
  it('un simple clic sur la poignée ne déplace rien et n\'annonce rien', async () => {
    const vue = monter()
    await vue.get('[data-poignee="q1"]').trigger('pointerdown')
    window.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(ordre(vue)).toEqual(['q1', 'q2', 'q3'])
    expect(annonce(vue)).toBe('')
  })
  it('la liste prend l\'élément à la place visée', () => {
    expect(deplacerElement(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(deplacerElement(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(deplacerElement(['a', 'b', 'c'], 1, 1)).toBeNull()
    expect(deplacerElement(['a', 'b', 'c'], 2, 3)).toBeNull()
  })
})
