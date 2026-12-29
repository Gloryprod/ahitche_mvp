import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type RouteComponent } from 'vue-router'
import { INFOS_PAR_DEFAUT, appliquerInfos } from '@/config/contact'
import { DATE_EN_VIGUEUR, lignesEditeur, VERSION_CONDITIONS } from '@/config/conditions'
import { fusionnerInfos } from '@/services/valeursSite'
import ConditionsGeneralesView from '../ConditionsGeneralesView.vue'
import ConfidentialiteView from '../ConfidentialiteView.vue'
import MentionsLegalesView from '../MentionsLegalesView.vue'

async function monter(page: RouteComponent, path: string) {
  const vide = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/conditions-generales', '/confidentialite', '/mentions-legales'].map(p => ({ path: p, component: p === path ? page : vide })),
  })
  await router.push(path)
  await router.isReady()
  return mount(page, { global: { plugins: [router] } })
}

describe('éditeur et responsables (« Site public »)', () => {
  beforeEach(() => vi.spyOn(window, 'scrollTo').mockImplementation(() => {}))
  afterEach(() => {
    appliquerInfos(INFOS_PAR_DEFAUT)
    vi.restoreAllMocks()
  })

  it('une ligne vide n’est pas affichée, sans « non renseigné »', () => {
    expect(lignesEditeur({ editeur: '', responsablePublication: '' })).toEqual([{ libelle: 'Adresse', valeur: 'Cotonou, Bénin' }])
    expect(lignesEditeur({ editeur: 'Awa K.', responsablePublication: 'Awa K., porteuse du projet' })).toEqual([
      { libelle: 'Éditeur', valeur: 'Awa K. (projet en cours d\'immatriculation)' },
      { libelle: 'Adresse', valeur: 'Cotonou, Bénin' },
      { libelle: 'Responsable de la publication', valeur: 'Awa K., porteuse du projet' },
    ])
  })

  it('valeurs publiées lues prudemment : absentes (ancien contenu) ou mal formées, vides', () => {
    const v = fusionnerInfos(INFOS_PAR_DEFAUT, { editeur: '  Awa K.  ', responsableDonnees: 42 })
    expect([v.editeur, v.responsablePublication, v.responsableDonnees]).toEqual(['Awa K.', '', ''])
  })

  it('pages sans valeur : ni ligne vide ni crochet à confirmer', async () => {
    const ml = (await monter(MentionsLegalesView, '/mentions-legales')).text()
    expect(ml).toContain('Adresse : Cotonou, Bénin')
    expect(ml).not.toContain('Éditeur :')
    expect(ml).not.toContain('Responsable de la publication')
    expect(ml).not.toMatch(/non renseigné|RCCM|IFU/)

    const cg = (await monter(ConditionsGeneralesView, '/conditions-generales')).text()
    expect(cg).not.toContain('est édité par')
    expect(cg).toContain(`Version ${VERSION_CONDITIONS} — en vigueur depuis le ${DATE_EN_VIGUEUR}`)

    const pc = (await monter(ConfidentialiteView, '/confidentialite')).text()
    expect(pc).not.toContain('Responsable de vos données')
    expect(pc).toContain('Données : nom complet') // Espace après le libellé en gras (défaut du testeur, 17/12)
    for (const texte of [ml, cg, pc]) {
      expect(texte).not.toMatch(/À CONFIRMER|\[C\d/)
      expect(texte).toContain('contact@ahitchebj.com')
    }
  })

  it('entretiens avec la nutritionniste : section visée par « En savoir plus » de l’espace client', async () => {
    const pc = await monter(ConfidentialiteView, '/confidentialite')
    expect(pc.get('h3#usage-entretiens').text()).toBe('Les entretiens avec la nutritionniste (seulement si vous les acceptez)')
    expect(pc.text()).toContain('Il n\'a accès ni au suivi alimentaire ni aux entretiens avec la nutritionniste.')
    expect((await monter(ConditionsGeneralesView, '/conditions-generales')).text())
      .toContain("Les entretiens avec la nutritionniste ne commencent qu'avec votre accord, donné à part.")
  })

  it('suites des enquêtes : les cinq points de l’avis de conformité du 27/12', async () => {
    const pc = await monter(ConfidentialiteView, '/confidentialite')
    expect(pc.get('h3#usage-prospection').text()).toBe('Les suites de nos enquêtes')
    expect(pc.get('h3#usage-prospection + ul').findAll(':scope > li').map(li => li.text())).toEqual([
      'Données : prénom, numéro, nom de l\'enquête, ce que vous souhaitiez, dates de nos messages, votre OUI, NON ou STOP et sa date.',
      'Pour quoi faire : vous remercier, vous dire ce que vos réponses ont changé et vous envoyer nos offres sur WhatsApp : après votre OUI, ou d\'emblée si vous les aviez acceptées sur le formulaire.',
      'Base : votre accord pour être recontacté ; pour les offres, votre OUI ou l\'accord donné sur le formulaire.',
      'Durée : sans réponse, effacement un an au plus après l\'enquête ; après un OUI, un an après votre dernière réponse ou commande ; après un NON ou un STOP, seuls le numéro et la date restent, pour ne plus vous écrire.',
      'Qui les voit : l\'administrateur et le coordinateur.',
    ])
    // Seconde case de l'enquête (avis du 27/12, question 5)
    const enquete = pc.get('h3#usage-enquete + ul').text()
    expect(enquete).toContain('Votre accord pour recevoir nos offres, si vous le donnez.')
    expect(enquete).toContain('Vous envoyer nos offres sur WhatsApp, si vous l\'avez accepté.')
  })

  it('pages avec les valeurs publiées', async () => {
    appliquerInfos({ ...INFOS_PAR_DEFAUT, editeur: 'Awa K.', responsablePublication: 'Awa K., porteuse du projet', responsableDonnees: 'Awa K.' })
    const ml = (await monter(MentionsLegalesView, '/mentions-legales')).text()
    expect(ml).toContain('Éditeur : Awa K. (projet en cours d\'immatriculation)')
    expect(ml).toContain('Responsable de la publication : Awa K., porteuse du projet')
    expect((await monter(ConditionsGeneralesView, '/conditions-generales')).text())
      .toContain('Le site ahitchebj.com est édité par Awa K. (projet en cours d\'immatriculation).')
    expect((await monter(ConfidentialiteView, '/confidentialite')).text()).toContain('Responsable de vos données : Awa K.')
  })
})
