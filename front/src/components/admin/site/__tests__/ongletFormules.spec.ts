import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { trierParOrdre, type TexteFormule, type TextesFormules } from '@/services/valeursSite'
import type { Pack } from '@/services/packs'
import OngletFormules from '../OngletFormules.vue'
import {
  COULEUR_OR, PACKS_DU_CODE, champsFormules, changements, deplacerCarte, etatCarte, formulesAEnvoyer, formulesApresEnvoi, formulesEnFormulaire,
  formulesPubliees, lireReponseSite, placeVisee,
} from '../champsSite'

// Lot 3 du Site public v2 : liste des cartes (état, ordre par glisser ou flèches), éditeur d'une carte (packs fictifs)
const pack = (type: string, nom: string, reste: Partial<Pack> = {}): Pack => ({
  type, slug: `ahi-${type}`, nom, statut: 'actif', bientotDisponible: false, ordre: null, ...reste,
})
const PACKS: Pack[] = [...PACKS_DU_CODE, pack('etudiant', 'AHI Étudiant'), pack('reserve', 'AHI Réserve', { bientotDisponible: true })]
const SLUGS = ['ahi-essentiel', 'ahi-equilibre', 'ahi-confort']
const ETUDIANT: TexteFormule = {
  afficher: true, ordre: 99, emoji: '🎓', couleur: 'savane', niveau: 1, cible: '1 étudiant · par mois',
  accroche: 'Les bases du mois, sans courir au marché.', repas: '20', heures: '2h', foyer: '', recommandee: false, valeurEstimee: false,
}
// Réponse de GET /api/admin/site : rien de publié, Étudiant a sa carte automatique
const { cartesAuto, prix } = lireReponseSite({
  contenus: {}, prix: { 'ahi-essentiel': 10800, 'ahi-equilibre': 22500, 'ahi-confort': 50300, 'ahi-etudiant': 9000 },
  cartesAuto: { 'ahi-etudiant': { carte: ETUDIANT, manquants: [] } },
})
const site = formulesPubliees(undefined, PACKS, cartesAuto)
const formulaire = () => formulesEnFormulaire(site)
const packDe = (slug: string) => PACKS.find(p => p.slug === slug)!

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn<() => void>() // Absent de jsdom
})

describe('ordre des cartes', () => {
  it('flèches : Monter et Descendre échangent la carte avec sa voisine', () => {
    const f = formulaire()
    const liste = () => trierParOrdre(f).filter(s => !packDe(s).bientotDisponible)
    expect(liste()).toEqual([...SLUGS, 'ahi-etudiant'])
    expect(deplacerCarte(f, liste(), 1, 0)).toBe(true) // Monter l'Équilibré
    expect(liste()).toEqual(['ahi-equilibre', 'ahi-essentiel', 'ahi-confort', 'ahi-etudiant'])
    expect(deplacerCarte(f, liste(), 1, 2)).toBe(true) // Descendre l'Essentiel
    expect(liste()).toEqual(['ahi-equilibre', 'ahi-confort', 'ahi-essentiel', 'ahi-etudiant'])
    // Rien au-delà des bouts de la liste
    expect(deplacerCarte(f, liste(), 0, -1)).toBe(false)
    expect(deplacerCarte(f, liste(), 3, 4)).toBe(false)
  })

  it('glisser : la carte va à la place visée, les packs « bientôt » gardent leur numéro', () => {
    const f = formulaire()
    const liste = trierParOrdre(f).filter(s => !packDe(s).bientotDisponible)
    const reserve = f['ahi-reserve']!.ordre
    // Lignes de 72 px tous les 80 px : milieux à 36, 116, 196, 276 ; le pointeur descend à 200 px
    const milieux = [36, 116, 196, 276]
    expect(placeVisee(milieux, 0, 200)).toBe(2)
    expect(placeVisee(milieux, 0, 30)).toBe(0)
    expect(placeVisee(milieux, 3, 10)).toBe(0)
    expect(placeVisee(milieux, 3, 150)).toBe(2)
    expect(deplacerCarte(f, liste, 0, placeVisee(milieux, 0, 200))).toBe(true)
    expect(trierParOrdre(f)).toEqual(['ahi-equilibre', 'ahi-confort', 'ahi-essentiel', 'ahi-etudiant', 'ahi-reserve'])
    expect(f['ahi-reserve']!.ordre).toBe(reserve)
    expect(Object.values(f).map(t => t.ordre).sort()).toEqual([0, 1, 2, 3, 4]) // Mêmes numéros, partagés autrement
  })

  it('une carte automatique déplacée puis remise à sa place n’est pas envoyée', () => {
    const f = formulaire()
    const liste = () => trierParOrdre(f).filter(s => !packDe(s).bientotDisponible)
    deplacerCarte(f, liste(), 3, 0)
    expect(formulesAEnvoyer(f, cartesAuto, site)['ahi-etudiant']).toMatchObject({ ordre: 0 })
    deplacerCarte(f, liste(), 0, 3)
    expect(Object.keys(formulesAEnvoyer(f, cartesAuto, site))).toEqual(SLUGS)
  })
})

describe('état de chaque ligne', () => {
  const etat = (f: TextesFormules, slug: string, packs = PACKS) =>
    etatCarte(packs.find(p => p.slug === slug)!, f[slug]!, cartesAuto, formulesAEnvoyer(f, cartesAuto, site))

  it('affichée, masquée, automatique ou bientôt', () => {
    const f = formulaire()
    expect(etat(f, 'ahi-equilibre')).toBe('affichee')
    expect(etat(f, 'ahi-etudiant')).toBe('automatique')
    expect(etat(f, 'ahi-reserve')).toBe('bientot')
    f['ahi-confort']!.afficher = false
    expect(etat(f, 'ahi-confort')).toBe('masquee')
    // Pack inactif : pas de carte sur le site, même cochée
    const inactif = PACKS.map(p => (p.slug === 'ahi-essentiel' ? { ...p, statut: 'inactif' as const } : p))
    expect(etat(f, 'ahi-essentiel', inactif)).toBe('masquee')
  })

  it('carte automatique modifiée : carte normale, envoyée ; remise comme avant : de nouveau automatique, pas envoyée', () => {
    const f = formulaire()
    const liste = () => changements(champsFormules(PACKS), site, formulesApresEnvoi(formulesAEnvoyer(f, cartesAuto, site), site, cartesAuto))
    expect(liste()).toEqual([])
    f['ahi-etudiant']!.accroche = 'Tout le mois, sans courir.'
    expect(etat(f, 'ahi-etudiant')).toBe('affichee')
    expect(formulesAEnvoyer(f, cartesAuto, site)['ahi-etudiant']).toMatchObject({ accroche: 'Tout le mois, sans courir.', ordre: 3 })
    expect(liste().map(c => c.libelle)).toEqual(['Étudiant : accroche'])
    f['ahi-etudiant']!.accroche = ETUDIANT.accroche
    expect(etat(f, 'ahi-etudiant')).toBe('automatique')
    expect(Object.keys(formulesAEnvoyer(f, cartesAuto, site))).toEqual(SLUGS)
  })

  it('la couleur « Or » se lit en clair dans la confirmation', () => {
    const f = formulaire()
    f['ahi-essentiel']!.couleur = COULEUR_OR
    expect(changements(champsFormules(PACKS), site, formulesAEnvoyer(f))).toContainEqual({ libelle: 'Essentiel : couleur', avant: 'Savane clair', apres: 'Or' })
  })
})

describe('liste et éditeur de l’onglet Formules', () => {
  // `carte` absente : l'onglet garde lui-même la carte ouverte (dans l'écran, elle vient de l'adresse)
  const monter = (reste: Record<string, unknown> = {}, attachTo?: HTMLElement) => mount(OngletFormules, {
    props: { textes: formulaire(), packs: PACKS, prix, cartesAuto, site, erreur: { champ: '', message: '' }, ...reste },
    global: { stubs: { RouterLink: RouterLinkStub } },
    attachTo,
  })
  const textes = (o: ReturnType<typeof monter>) => o.props('textes') as TextesFormules
  const ordreAffiche = (o: ReturnType<typeof monter>) => o.findAll('ol > li').map(l => l.attributes('id'))

  it('une ligne par pack : prix, état et étoile ; les packs « bientôt » à part', () => {
    const o = monter()
    expect(ordreAffiche(o)).toEqual([...SLUGS, 'ahi-etudiant'].map(s => `ligne-${s}`))
    expect(o.get('#resume-ahi-equilibre').text()).toContain('22 500 FCFA par mois')
    expect(o.get('#resume-ahi-equilibre').text()).toContain('Affichée')
    expect(o.get('#resume-ahi-equilibre').text()).toContain('Recommandée')
    expect(o.get('#resume-ahi-essentiel').text()).not.toContain('Recommandée')
    expect(o.get('#resume-ahi-etudiant').text()).toContain('Automatique')
    expect(o.get('#titre-bientot').text()).toBe('Bientôt disponibles')
    expect(o.get('#resume-ahi-reserve').text()).toContain('Bientôt')
    expect(o.find('#ligne-ahi-reserve').exists()).toBe(false) // Hors de la liste à ranger
  })

  it('flèches : Descendre change la place, annoncée aux lecteurs d’écran', async () => {
    const o = monter()
    expect(o.get<HTMLButtonElement>('#champ-site-ahi-essentiel-ordre-monter').element.disabled).toBe(true)
    await o.get('#champ-site-ahi-essentiel-ordre-descendre').trigger('click')
    expect(ordreAffiche(o)).toEqual(['ligne-ahi-equilibre', 'ligne-ahi-essentiel', 'ligne-ahi-confort', 'ligne-ahi-etudiant'])
    expect(o.get('[aria-live="polite"]').text()).toBe('AHI Essentiel : 2e sur 4.')
  })

  it('glisser par la poignée : la ligne prend la place visée', async () => {
    const o = monter({}, document.body) // Dans la page : le pointeur est suivi sur la fenêtre
    o.findAll('ol > li').forEach((l, i) => {
      l.element.getBoundingClientRect = () => ({ top: i * 80, height: 72, bottom: i * 80 + 72, left: 0, right: 300, width: 300, x: 0, y: i * 80, toJSON: () => ({}) })
    })
    // Événements créés ici : trigger() ne sait pas donner clientY à un PointerEvent
    const poignee = o.get('#ligne-ahi-essentiel [title="Glisser pour changer la place"]').element
    const pointeur = async (type: string, clientY: number) => {
      poignee.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientY, buttons: type === 'pointerup' ? 0 : 1 }))
      await flushPromises()
    }
    await pointeur('pointerdown', 36)
    await pointeur('pointermove', 120) // Au-delà du milieu de la 2e ligne seulement : 2e place
    expect(ordreAffiche(o).slice(0, 3)).toEqual(['ligne-ahi-equilibre', 'ligne-ahi-essentiel', 'ligne-ahi-confort'])
    await pointeur('pointermove', 200)
    await pointeur('pointerup', 200)
    await pointeur('pointermove', 280) // Après le lâcher : plus rien ne bouge
    expect(ordreAffiche(o)).toEqual(['ligne-ahi-equilibre', 'ligne-ahi-confort', 'ligne-ahi-essentiel', 'ligne-ahi-etudiant'])
    expect(trierParOrdre(textes(o)).slice(0, 3)).toEqual(['ahi-equilibre', 'ahi-confort', 'ahi-essentiel'])
    expect(o.get('[aria-live="polite"]').text()).toBe('AHI Essentiel : 3e sur 4.')
    o.unmount()
  })

  it('toucher une ligne ouvre l’éditeur de cette carte seule, avec l’aperçu ; « Cartes » ramène à la liste', async () => {
    const o = monter()
    await o.get('#ligne-formule-ahi-equilibre').trigger('click')
    expect(o.emitted('update:carte')).toEqual([['ahi-equilibre']])
    expect(o.find('ol').exists()).toBe(false)
    expect(o.get('#titre-editeur').text()).toContain('Équilibré')
    expect(o.findAll('.carte-formule')).toHaveLength(1) // L'aperçu : la carte du site
    for (const bloc of ['#bloc-texte', '#bloc-apparence', '#bloc-mise-en-avant']) expect(o.find(bloc).exists()).toBe(true)
    await o.get('#champ-site-ahi-equilibre-accroche').setValue('Mieux manger, sans y passer vos soirées.')
    expect(textes(o)['ahi-equilibre']!.accroche).toBe('Mieux manger, sans y passer vos soirées.')
    expect(o.get('.carte-formule').text()).toContain('Mieux manger, sans y passer vos soirées.')
    await o.findAll('button').find(b => b.text().startsWith('Cartes'))!.trigger('click')
    expect(o.find('ol').exists()).toBe(true)
  })

  it('apparence et mise en avant : pastille Or, confort en barres, une seule recommandée', async () => {
    const o = monter()
    await o.get('#ligne-formule-ahi-essentiel').trigger('click')
    const radios = (nom: string) => o.findAll(`input[name="${nom}-ahi-essentiel"]`)
    await radios('couleur').find(r => r.attributes('value') === COULEUR_OR)!.setValue(true)
    expect(textes(o)['ahi-essentiel']!.couleur).toBe(COULEUR_OR)
    await radios('niveau')[2]!.setValue(true)
    expect(textes(o)['ahi-essentiel']!.niveau).toBe(3)
    expect(o.get('#aide-recommandee-ahi-essentiel').text()).toContain('elle remplacera Équilibré')
    await o.get('#champ-site-ahi-essentiel-recommandee').setValue(true)
    expect(Object.entries(textes(o)).filter(([, t]) => t.recommandee).map(([s]) => s)).toEqual(['ahi-essentiel'])
  })

  it('erreur du serveur sur un champ : l’éditeur de sa carte s’ouvre et le champ reçoit le focus', async () => {
    const o = monter({}, document.body)
    await o.setProps({ erreur: { champ: 'ahi-confort.accroche', message: 'Confort : accroche : 120 caractères au plus.' } })
    await flushPromises()
    expect(o.emitted('update:carte')).toEqual([['ahi-confort']])
    expect(o.get('#champ-site-ahi-confort-accroche-erreur').text()).toBe('Confort : accroche : 120 caractères au plus.')
    expect(document.activeElement?.id).toBe('champ-site-ahi-confort-accroche')
    o.unmount()
  })

  it('lecture seule : liste et éditeur visibles, ni poignée ni flèches, champs désactivés', async () => {
    const o = monter({ lectureSeule: true })
    expect(o.find('[title="Glisser pour changer la place"]').exists()).toBe(false)
    expect(o.find('#champ-site-ahi-essentiel-ordre-monter').exists()).toBe(false)
    expect(o.get('#ligne-formule-ahi-essentiel').attributes('aria-label')).toBe('Voir la carte AHI Essentiel')
    await o.get('#ligne-formule-ahi-essentiel').trigger('click')
    expect(o.get('#champ-site-ahi-essentiel-accroche').element.closest('fieldset')!.disabled).toBe(true)
  })
})
