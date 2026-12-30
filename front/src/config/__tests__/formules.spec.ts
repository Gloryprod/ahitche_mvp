import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  FORMULES, FORMULES_DU_CODE, PRIX_D_APPEL, PRIX_D_APPEL_DU_CODE, TEXTES_FORMULES_DU_CODE, appliquerFormules, composerFormules,
} from '../formules'
import { fusionnerTextesFormules, lirePrix, trierParOrdre, type TexteFormule, type TextesFormules } from '@/services/valeursSite'
import { donneesCommerce } from '@/services/referencement'
import type { Pack } from '@/services/packs'
import {
  PACKS_DU_CODE, champDeLErreur, champsFormules, changements, controlerFormules, formulesAEnvoyer, formulesApresEnvoi, formulesEnFormulaire, formulesPubliees,
  lireReponseSite,
} from '@/components/admin/site/champsSite'
import OngletFormules from '@/components/admin/site/OngletFormules.vue'
import FormuleCard from '@/components/ui/FormuleCard.vue'
import HeroSection from '@/components/sections/HeroSection.vue'
import NosFormules from '@/components/sections/NosFormules.vue'

// Valeurs estimées (prix barrés) de la section des formules : aucune dans ces tests
vi.mock('@/stores/api', () => ({ default: { get: async () => ({ data: {} }) } }))
// L'éditeur d'une carte se place en haut de l'écran à l'ouverture : scrollIntoView, absent de jsdom
beforeEach(() => { Element.prototype.scrollIntoView = vi.fn<() => void>() })

const SLUGS = ['ahi-essentiel', 'ahi-equilibre', 'ahi-confort']
const recommandees = () => FORMULES.filter(f => f.recommandee).map(f => f.slug)

// Textes publiés valides (copie de ceux du code, à modifier dans chaque test)
const publies = () => structuredClone(TEXTES_FORMULES_DU_CODE)

// Carte d'un pack créé dans l'admin (pack fictif)
const nouvelle = (reglages: Partial<Record<keyof TexteFormule, unknown>> = {}) => ({
  afficher: true, ordre: 3, emoji: '🎒', couleur: '#7A3E9D', niveau: 1, cible: 'Petit foyer · par mois',
  accroche: 'Une carte de démonstration.', repas: '10–15', heures: '1–2h', foyer: '', recommandee: false, ...reglages,
})
const PRIX = { 'ahi-essentiel': 10800, 'ahi-equilibre': 22500, 'ahi-confort': 50300, 'ahi-decouverte': 15000 }
const NOMS: Record<string, string> = {
  'ahi-essentiel': 'AHI ESSENTIEL', 'ahi-equilibre': 'AHI ÉQUILIBRÉ', 'ahi-confort': 'AHI CONFORT', 'ahi-decouverte': 'AHI Découverte',
}
const nomsSans = (slug: string) => Object.fromEntries(Object.entries(NOMS).filter(([s]) => s !== slug))
const slugs = (cartes: { slug: string }[]) => cartes.map(f => f.slug)
const PACKS: Pack[] = [
  ...PACKS_DU_CODE, { type: 'decouverte', slug: 'ahi-decouverte', nom: 'AHI Découverte', statut: 'actif', bientotDisponible: false, ordre: null },
]

afterEach(() => appliquerFormules(null, null)) // Retour aux valeurs du code

describe('textes des formules publiés', () => {
  it('reprend les valeurs du code tant que rien n’est publié', () => {
    expect(composerFormules(null, null)).toEqual(FORMULES_DU_CODE.map(f => ({ ...f, recommandee: !!f.recommandee })))
    expect(recommandees()).toEqual(['ahi-equilibre'])
  })

  it('remplace champ par champ et garde le code pour un champ mal formé ou une formule absente', () => {
    const recu: Record<string, unknown> = publies()
    recu['ahi-essentiel'] = { ...publies()['ahi-essentiel'], accroche: 'Votre mois organisé.', repas: 'beaucoup', heures: 42 }
    recu['ahi-equilibre'] = { ...publies()['ahi-equilibre'], cible: 'x'.repeat(61) }
    delete recu['ahi-confort']
    const v = fusionnerTextesFormules(TEXTES_FORMULES_DU_CODE, recu)
    expect(v['ahi-essentiel']).toMatchObject({ accroche: 'Votre mois organisé.', repas: '20–30', heures: '2–4h' })
    expect(v['ahi-equilibre']!.cible).toBe(TEXTES_FORMULES_DU_CODE['ahi-equilibre']!.cible)
    expect(v['ahi-confort']).toEqual(TEXTES_FORMULES_DU_CODE['ahi-confort'])
  })

  it('suit la formule recommandée publiée, ou aucune', () => {
    const confort = publies()
    confort['ahi-equilibre']!.recommandee = false
    confort['ahi-confort']!.recommandee = true
    appliquerFormules(confort, null)
    expect(recommandees()).toEqual(['ahi-confort'])

    const aucune = publies()
    aucune['ahi-equilibre']!.recommandee = false
    appliquerFormules(aucune, null)
    expect(recommandees()).toEqual([])
  })

  it('garde la recommandée du code si plusieurs sont publiées ou si une formule n’a pas de booléen', () => {
    const deux = publies()
    deux['ahi-confort']!.recommandee = true
    appliquerFormules(deux, null)
    expect(recommandees()).toEqual(['ahi-equilibre'])

    const incomplet: Record<string, unknown> = publies()
    incomplet['ahi-essentiel'] = { ...publies()['ahi-essentiel'], recommandee: 'oui' }
    appliquerFormules(incomplet, null)
    expect(recommandees()).toEqual(['ahi-equilibre'])
  })

  it('garde les foyers publiés, même si deux formules visent la même taille', () => {
    const doublon = publies()
    doublon['ahi-confort']!.foyer = '2-3'
    expect(SLUGS.map(s => fusionnerTextesFormules(TEXTES_FORMULES_DU_CODE, doublon)[s]!.foyer)).toEqual(['1', '2-3', '2-3'])
    const echange = publies()
    echange['ahi-essentiel']!.foyer = '2-3'
    echange['ahi-equilibre']!.foyer = '1'
    expect(SLUGS.map(s => fusionnerTextesFormules(TEXTES_FORMULES_DU_CODE, echange)[s]!.foyer)).toEqual(['2-3', '1', '4-6'])
  })
})

describe('prix de vente de la base', () => {
  it('n’accepte qu’un nombre entier positif ; sinon le prix du code reste', () => {
    expect(lirePrix(SLUGS, { 'ahi-essentiel': 12000, 'ahi-equilibre': null, 'ahi-confort': '50300' }))
      .toEqual({ 'ahi-essentiel': 12000, 'ahi-equilibre': null, 'ahi-confort': null })
    expect(lirePrix(SLUGS, { 'ahi-essentiel': 0, 'ahi-equilibre': -5, 'ahi-confort': 10.5 }))
      .toEqual({ 'ahi-essentiel': null, 'ahi-equilibre': null, 'ahi-confort': null })
    expect(lirePrix(SLUGS, undefined)).toEqual({ 'ahi-essentiel': null, 'ahi-equilibre': null, 'ahi-confort': null })
  })

  it('met à jour les cartes, le prix d’appel et les offres pour Google', () => {
    appliquerFormules(null, { 'ahi-essentiel': 12000, 'ahi-equilibre': 25000, 'ahi-confort': null })
    expect(FORMULES.map(f => f.prix)).toEqual([12000, 25000, 50300])
    expect(PRIX_D_APPEL.value).toBe(12000)
    expect(PRIX_D_APPEL_DU_CODE).toBe(10800)
    const offres = donneesCommerce().hasOfferCatalog.itemListElement
    expect(offres.map(o => o.price)).toEqual([12000, 25000, 50300])
    appliquerFormules(null, null)
    expect(PRIX_D_APPEL.value).toBe(10800)
  })

  it('met le prix publié dans le message WhatsApp de la carte', () => {
    appliquerFormules(null, { 'ahi-essentiel': 12000 })
    const carte = mount(FormuleCard, { props: { formule: FORMULES[0]! } })
    const lien = decodeURIComponent(carte.get('a').attributes('href')!)
    expect(lien).toContain('la formule AHI ESSENTIEL (12 000 FCFA)')
    expect(carte.text()).toContain('12 000')
  })
})

describe('prix d’appel du haut de l’accueil', () => {
  const monter = async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })
    await router.push('/')
    return mount(HeroSection, { global: { plugins: [router] } })
  }

  it('affiche le prix du code, puis le plus petit prix publié sans changer de case', async () => {
    const hero = await monter()
    const prix = () => hero.findAll('strong span').map(s => s.text())
    expect(prix()).toEqual(['10 800 FCFA', '10 800 FCFA'])
    appliquerFormules(null, { 'ahi-essentiel': 9500, 'ahi-equilibre': 22500, 'ahi-confort': 50300 })
    await hero.vm.$nextTick()
    // Le prix du code, invisible, garde la largeur ; le prix affiché est celui de la base
    expect(prix()).toEqual(['10 800 FCFA', '9 500 FCFA'])
    expect(hero.findAll('strong span')[0]!.classes()).toContain('invisible')
    expect(hero.find('strong').classes()).toEqual(expect.arrayContaining(['inline-grid', 'tabular-nums']))
  })
})

describe('onglet Formules de l’admin', () => {
  it('accepte deux formules sur la même taille de foyer', () => {
    const f = publies()
    f['ahi-confort']!.foyer = '1'
    expect(controlerFormules(formulesAEnvoyer(f))).toBeNull()
  })

  it('contrôle les textes avec les messages du serveur', () => {
    const f = publies()
    f['ahi-equilibre']!.repas = '--'
    expect(controlerFormules(formulesAEnvoyer(f))).toEqual({ champ: 'ahi-equilibre.repas', message: 'Équilibré : repas, chiffres et tiret seulement (ex. 20–30).' })
    f['ahi-equilibre']!.repas = '35–50'
    f['ahi-essentiel']!.accroche = '   '
    expect(controlerFormules(formulesAEnvoyer(f))?.champ).toBe('ahi-essentiel.accroche')
    expect(controlerFormules(formulesAEnvoyer(publies()))).toBeNull()
  })

  it('place l’erreur du serveur sous le bon champ', () => {
    expect(champDeLErreur('formules', 'Confort : accroche : 120 caractères au plus.')).toBe('ahi-confort.accroche')
    expect(champDeLErreur('formules', 'Essentiel : « Heures économisées », chiffres, tiret et « h » seulement (ex. 2–4h).')).toBe('ahi-essentiel.heures')
    expect(champDeLErreur('formules', 'Équilibré : taille de foyer, 1, 2-3 ou 4-6.')).toBe('ahi-equilibre.foyer')
    expect(champDeLErreur('formules', 'Confort : valeur estimée barrée, oui ou non.')).toBe('ahi-confort.valeurEstimee')
  })

  // Messages de back/src/services/contenuSiteService.js, mot pour mot, après la relecture des libellés
  it('libellés relus : l’erreur du serveur reste à côté du champ', () => {
    expect(champDeLErreur('formules', 'Carte recommandée : une seule au plus parmi les cartes affichées.')).toBe('recommandee')
    expect(champDeLErreur('formules', 'Essentiel : « Pour qui » : obligatoire.')).toBe('ahi-essentiel.cible')
    expect(champDeLErreur('formules', 'Confort : « Heures économisées » : 15 caractères au plus.')).toBe('ahi-confort.heures')
    expect(champDeLErreur('formules', 'Essentiel : afficher sur le site, oui ou non.')).toBe('ahi-essentiel.afficher')
    expect(champDeLErreur('bandeau', 'Couleur du bandeau : « info » ou « important ».')).toBe('ton')
    expect(champDeLErreur('infos', 'Message WhatsApp « Commander un pack » : obligatoire.')).toBe('messages.commande')
    expect(champDeLErreur('infos', 'Message WhatsApp « Compléments de la semaine » : 300 caractères au plus.')).toBe('messages.complements')
    // Le contrôle du navigateur donne le même message que le serveur
    const f = formulesEnFormulaire(formulesPubliees(undefined))
    f['ahi-essentiel']!.cible = ''
    expect(controlerFormules(formulesAEnvoyer(f))).toEqual({ champ: 'ahi-essentiel.cible', message: 'Essentiel : « Pour qui » : obligatoire.' })
  })

  it('valeur estimée barrée : affichée par défaut, masquable par carte, envoyée et annoncée à la confirmation', () => {
    expect(fusionnerTextesFormules(TEXTES_FORMULES_DU_CODE, publies())['ahi-essentiel']!.valeurEstimee).toBe(true)
    const masquee = { ...publies(), 'ahi-essentiel': { ...publies()['ahi-essentiel']!, valeurEstimee: false } }
    const lues = fusionnerTextesFormules(TEXTES_FORMULES_DU_CODE, masquee)
    expect(lues['ahi-essentiel']!.valeurEstimee).toBe(false)
    expect(lues['ahi-confort']!.valeurEstimee).toBe(true)
    expect(formulesAEnvoyer(lues)['ahi-essentiel']!.valeurEstimee).toBe(false)
    const ligne = champsFormules().find(c => c.id === 'ahi-essentiel.valeurEstimee')!
    expect(ligne.libelle).toBe('Essentiel : valeur estimée barrée')
    expect([ligne.lire(TEXTES_FORMULES_DU_CODE), ligne.lire(lues)]).toEqual(['affichée', 'masquée'])
  })
})

describe('cartes réglables pour chaque pack', () => {
  it('ajoute la carte publiée d’un autre pack, avec son nom en base et son prix', () => {
    const cartes = composerFormules({ ...publies(), 'ahi-decouverte': nouvelle() }, PRIX, NOMS)
    expect(slugs(cartes)).toEqual([...SLUGS, 'ahi-decouverte'])
    expect(cartes[3]).toMatchObject({ nom: 'AHI DÉCOUVERTE', prix: 15000, couleur: '#7A3E9D', emoji: '🎒', foyer: '' })
  })

  it('ne montre pas une nouvelle carte sans nom, sans prix, sans ses textes ou sans « afficher »', () => {
    expect(slugs(composerFormules({ 'ahi-decouverte': nouvelle() }, PRIX, undefined))).toEqual(SLUGS)
    expect(slugs(composerFormules({ 'ahi-decouverte': nouvelle() }, { ...PRIX, 'ahi-decouverte': null }, NOMS))).toEqual(SLUGS)
    expect(slugs(composerFormules({ 'ahi-decouverte': nouvelle({ repas: '' }) }, PRIX, NOMS))).toEqual(SLUGS)
    expect(slugs(composerFormules({ 'ahi-decouverte': nouvelle({ afficher: undefined }) }, PRIX, NOMS))).toEqual(SLUGS)
  })

  it('retire une carte masquée, ou dont le pack manque aux noms du serveur (pack inactif)', () => {
    const p = publies()
    p['ahi-confort']!.afficher = false
    expect(slugs(composerFormules(p, PRIX, NOMS))).toEqual(['ahi-essentiel', 'ahi-equilibre'])
    expect(slugs(composerFormules(publies(), PRIX, nomsSans('ahi-equilibre')))).toEqual(['ahi-essentiel', 'ahi-confort'])
  })

  it('range les cartes dans l’ordre publié', () => {
    const p: Record<string, unknown> = publies()
    Object.assign(p['ahi-confort']!, { ordre: 0 })
    Object.assign(p['ahi-equilibre']!, { ordre: 2 })
    Object.assign(p['ahi-essentiel']!, { ordre: 3 })
    p['ahi-decouverte'] = nouvelle({ ordre: 1 })
    expect(slugs(composerFormules(p, PRIX, NOMS))).toEqual(['ahi-confort', 'ahi-decouverte', 'ahi-equilibre', 'ahi-essentiel'])
  })

  it('lit une ancienne publication (textes seulement) avec les réglages du code', () => {
    const ancienne = Object.fromEntries(SLUGS.map(s => {
      const { accroche, repas, heures, foyer, recommandee } = TEXTES_FORMULES_DU_CODE[s]!
      return [s, { cible: 'Ancienne cible', accroche, repas, heures, foyer, recommandee }]
    }))
    const cartes = composerFormules(ancienne, PRIX, NOMS)
    expect(cartes.map(f => [f.slug, f.nom, f.couleur, f.emoji, f.niveau]))
      .toEqual(FORMULES_DU_CODE.map(f => [f.slug, f.nom, f.couleur, f.emoji, f.niveau]))
    expect(cartes.every(f => f.cible === 'Ancienne cible')).toBe(true)
  })

  it('garde les réglages du code pour une couleur, un emoji, un niveau ou un ordre mal formés', () => {
    const p: Record<string, unknown> = publies()
    p['ahi-essentiel'] = { ...publies()['ahi-essentiel'], couleur: '#12345', emoji: 'x'.repeat(9), niveau: 4, ordre: 120 }
    expect(composerFormules(p, PRIX, NOMS)[0]).toMatchObject({ couleur: 'savane', emoji: '🌿', niveau: 1, ordre: 0 })
  })

  it('ne compte que les cartes affichées pour la recommandée', () => {
    const masquee = { ...publies(), 'ahi-decouverte': nouvelle({ afficher: false, foyer: '2-3', recommandee: true }) }
    const v = fusionnerTextesFormules(TEXTES_FORMULES_DU_CODE, masquee)
    expect(v['ahi-equilibre']).toMatchObject({ recommandee: true, foyer: '2-3' })
    expect(v['ahi-decouverte']).toMatchObject({ recommandee: true, foyer: '2-3' })
    // Affichée, elle crée un conflit : la recommandée du code revient ; la taille de foyer peut être partagée
    const affichee = fusionnerTextesFormules(TEXTES_FORMULES_DU_CODE, { ...masquee, 'ahi-decouverte': nouvelle({ foyer: '2-3', recommandee: true }) })
    expect(affichee['ahi-equilibre']).toMatchObject({ recommandee: true, foyer: '2-3' })
    expect(affichee['ahi-decouverte']).toMatchObject({ recommandee: false, foyer: '2-3' })
  })

  it('garde les cartes du code si aucune carte ne reste affichée', () => {
    const p = publies()
    for (const s of SLUGS) p[s]!.afficher = false
    expect(slugs(composerFormules(p, PRIX, NOMS))).toEqual(SLUGS)
  })

  it('ajoute et retire des cartes du site ; une carte qui reste garde son objet', () => {
    const equilibre = FORMULES[1]
    appliquerFormules({ ...publies(), 'ahi-decouverte': nouvelle() }, PRIX, NOMS)
    expect(slugs(FORMULES)).toEqual([...SLUGS, 'ahi-decouverte'])
    expect(FORMULES[1]).toBe(equilibre)
    const p = publies()
    p['ahi-essentiel']!.afficher = false
    appliquerFormules(p, PRIX, NOMS)
    expect(slugs(FORMULES)).toEqual(['ahi-equilibre', 'ahi-confort'])
    expect(FORMULES[0]).toBe(equilibre)
    expect(PRIX_D_APPEL.value).toBe(22500)
    expect(PRIX_D_APPEL_DU_CODE).toBe(10800)
    expect(donneesCommerce().hasOfferCatalog.itemListElement.map(o => o.name)).toEqual(['AHI ÉQUILIBRÉ', 'AHI CONFORT'])
  })
})

describe('comparateur « taille du foyer »', () => {
  it('ne conseille jamais une carte sans foyer ; une taille sans carte ne met rien en avant', async () => {
    const p: Record<string, unknown> = publies()
    Object.assign(p['ahi-essentiel']!, { foyer: '' })
    p['ahi-decouverte'] = nouvelle()
    appliquerFormules(p, PRIX, NOMS)
    const section = mount(NosFormules, { global: { stubs: { ProduitsDeBase: true } } })
    expect(section.findAll('[role="listitem"]')).toHaveLength(4)
    await section.get('input[value="1"]').setValue()
    expect(section.text()).toContain('Pour 1 personne, comparez les formules ci-dessous.')
    expect(section.findAll('.carte-conseillee')).toHaveLength(0)
    await section.get('input[value="2-3"]').setValue()
    expect(section.text()).toContain('nous conseillons AHI ÉQUILIBRÉ')
    expect(section.findAll('.carte-conseillee')).toHaveLength(1)
  })

  it('conseille ensemble deux cartes de la même taille, dans l’ordre des cartes', async () => {
    appliquerFormules({ ...publies(), 'ahi-decouverte': nouvelle({ foyer: '1' }) }, PRIX, NOMS)
    const section = mount(NosFormules, { global: { stubs: { ProduitsDeBase: true } } })
    await section.get('input[value="1"]').setValue()
    expect(section.get('[aria-live]').text().replace(/\s+/g, ' ')).toBe(
      'Pour 1 personne, nous conseillons AHI ESSENTIEL : 10 800 FCFA par mois ou AHI DÉCOUVERTE : 15 000 FCFA par mois.')
    const enAvant = section.findAll('[role="listitem"]').map(c => c.find('.carte-conseillee').exists())
    expect(enAvant).toEqual([true, false, false, true])
    expect(section.text()).not.toContain('Le plus choisi')
  })
})

describe('carte à couleur libre', () => {
  const carte = (couleur: string) => mount(FormuleCard, { props: { formule: { ...FORMULES_DU_CODE[0]!, couleur: couleur as `#${string}` } } })

  it('foncée : bandeau de cette couleur, titre et cible en blanc, chiffres de cette couleur', () => {
    const c = carte('#4B1D6B')
    expect(c.get('.bandeau').attributes('style')).toContain('background-color')
    expect(c.get('h3').classes()).toContain('text-white')
    expect(c.get('h3 + p').classes()).toContain('text-white')
    expect(c.get('.text-3xl').attributes('style')).toContain('color')
  })

  it('claire : titre en noir et chiffres en noir de la charte (trop clairs sur le blanc de la carte)', () => {
    const c = carte('#F7E27A')
    expect(c.get('h3').classes()).toContain('text-noir')
    expect(c.get('.text-3xl').classes()).toContain('text-noir')
    expect(c.get('.text-3xl').attributes('style')).toBeUndefined()
  })

  it('laisse les trois thèmes tels quels', () => {
    const c = carte('foret')
    expect(c.get('.bandeau').classes()).toContain('bg-foret')
    expect(c.get('.bandeau').attributes('style')).toBeUndefined()
    expect(c.get('h3').classes()).toContain('text-white')
  })
})

describe('onglet Formules de l’admin : une carte par pack', () => {
  const formulaire = () => formulesEnFormulaire(formulesPubliees(undefined, PACKS))
  const textesComplets = { cible: 'Petit foyer', accroche: 'Une carte.', repas: '10–15', heures: '1–2h' }

  it('propose un pack créé masqué, avec les réglages de départ', () => {
    const f = formulaire()
    expect(Object.keys(f)).toEqual([...SLUGS, 'ahi-decouverte'])
    expect(f['ahi-decouverte']).toMatchObject({ afficher: false, ordre: 3, emoji: '🌾', couleur: 'savane', niveau: 1, cible: '', repas: '', heures: '', foyer: '' })
    expect(f['ahi-confort']).toMatchObject({ afficher: true, couleur: 'marine', emoji: '👑', niveau: 3 })
  })

  it('envoie toutes les cartes, sauf celle d’un pack créé, masquée et encore sans texte', () => {
    const f = formulaire()
    expect(Object.keys(formulesAEnvoyer(f))).toEqual(SLUGS)
    f['ahi-decouverte']!.cible = 'Petit foyer'
    const envoi = formulesAEnvoyer(f)
    expect(Object.keys(envoi)).toEqual([...SLUGS, 'ahi-decouverte'])
    expect(controlerFormules(envoi, PACKS)).toEqual({
      champ: 'ahi-decouverte.accroche',
      message: 'Découverte : accroche : obligatoire. Carte masquée : remplissez ses quatre textes, ou videz-les tous.',
    })
  })

  it('numérote les cartes envoyées, met une couleur libre en capitales et retire la recommandée masquée', () => {
    const f = formulaire()
    f['ahi-equilibre']!.afficher = false
    f['ahi-essentiel']!.couleur = '#7a3e9d'
    const envoi = formulesAEnvoyer(f)
    expect(envoi['ahi-equilibre']!.recommandee).toBe(false)
    expect(envoi['ahi-essentiel']!.couleur).toBe('#7A3E9D')
    expect(Object.values(envoi).map(t => t.ordre)).toEqual([0, 1, 2])
  })

  it('contrôle l’emoji d’un pack créé, et exige une carte affichée', () => {
    const f = formulaire()
    Object.assign(f['ahi-decouverte']!, textesComplets, { afficher: true, foyer: '1' })
    expect(controlerFormules(formulesAEnvoyer(f), PACKS)).toBeNull()
    f['ahi-decouverte']!.emoji = ' '
    expect(controlerFormules(formulesAEnvoyer(f), PACKS)?.champ).toBe('ahi-decouverte.emoji')
    f['ahi-decouverte']!.emoji = '🎒'
    for (const t of Object.values(f)) t.afficher = false
    expect(controlerFormules(formulesAEnvoyer(f), PACKS)).toEqual({ champ: '', message: 'Cartes de l\'accueil : affichez au moins une carte d\'un pack actif.' })
  })

  it('liste ce qui change sur l’accueil : carte affichée, place, couleur', () => {
    const avant = formulesPubliees(undefined, PACKS)
    const f = formulesEnFormulaire(avant)
    Object.assign(f['ahi-decouverte']!, textesComplets, { afficher: true, couleur: '#7A3E9D' })
    const liste = changements(champsFormules(PACKS), avant, formulesAEnvoyer(f))
    expect(liste.find(c => c.libelle === 'Découverte : afficher')).toMatchObject({ avant: 'non', apres: 'oui' })
    expect(liste.find(c => c.libelle === 'Découverte : ordre')).toMatchObject({ avant: 'masquée', apres: '4e place' })
    expect(liste.find(c => c.libelle === 'Découverte : couleur')).toMatchObject({ avant: 'Vert clair', apres: 'couleur libre #7A3E9D' })
    expect(changements(champsFormules(PACKS), avant, formulesAEnvoyer(formulesEnFormulaire(avant)))).toEqual([])
  })

  it('place les erreurs du serveur d’une carte créée sous le bon champ', () => {
    expect(champDeLErreur('formules', 'AHI DÉCOUVERTE : emoji : 8 caractères au plus.', [], PACKS)).toBe('ahi-decouverte.emoji')
    expect(champDeLErreur('formules', 'AHI Découverte : niveau de confort, 1, 2 ou 3.', [], PACKS)).toBe('ahi-decouverte.niveau')
    expect(champDeLErreur('formules', 'Essentiel : couleur, savane, foret, marine ou un code #RRGGBB (ex. #1C2E4A).', [], PACKS)).toBe('ahi-essentiel.couleur')
    expect(champDeLErreur('formules', 'Cartes de l\'accueil : au moins une carte doit être affichée (pack actif).', [], PACKS)).toBe('')
  })
})

// Carte automatique : pack ouvert à la commande sans carte publiée, composée par le serveur d'après le pack (fictif)
describe('carte automatique d’un pack ouvert', () => {
  const AUTO: TexteFormule = {
    afficher: true, ordre: 99, emoji: '🎓', couleur: 'savane', niveau: 1, cible: '1 étudiant · par mois',
    accroche: 'Les bases du mois, sans courir au marché.', repas: '20', heures: '2h', foyer: '', recommandee: false, valeurEstimee: false,
  }
  const pack = (type: string, nom: string): Pack => ({ type, slug: `ahi-${type}`, nom, statut: 'actif', bientotDisponible: false, ordre: null })
  const PACKS_AUTO: Pack[] = [...PACKS, pack('etudiant', 'AHI Étudiant')]
  // Réponse de GET /api/admin/site : Étudiant a sa carte, Découverte n'en a pas (textes manquants)
  const reponse = () => lireReponseSite({
    contenus: {}, prix: { ...PRIX, 'ahi-etudiant': 9000 },
    cartesAuto: { 'ahi-etudiant': { carte: AUTO, manquants: [] }, 'ahi-decouverte': { carte: null, manquants: ['cible', 'emoji'] } },
  })

  it('sert de valeur par défaut à la carte du pack ; sans changement, rien n’est à publier', () => {
    const { cartesAuto } = reponse()
    const avant = formulesPubliees(undefined, PACKS_AUTO, cartesAuto)
    expect(avant['ahi-etudiant']).toEqual(AUTO)
    expect(avant['ahi-decouverte']).toMatchObject({ afficher: false, cible: '', emoji: '🌾' }) // Carte nouvelle
    const f = formulesEnFormulaire(avant)
    // Laissée telle quelle, elle n'est pas envoyée et reste automatique (Découverte vide ne l'est pas non plus)
    const envoi = formulesAEnvoyer(f, cartesAuto, avant)
    expect(Object.keys(envoi)).toEqual(SLUGS)
    expect(changements(champsFormules(PACKS_AUTO), avant, formulesApresEnvoi(envoi, avant, cartesAuto))).toEqual([])
    expect(controlerFormules(envoi, PACKS_AUTO)).toBeNull()
    // Sans état de départ (aperçu de l'onglet), elle compte comme envoyée, 4e
    expect(formulesAEnvoyer(f, cartesAuto)['ahi-etudiant']).toEqual({ ...AUTO, ordre: 3 })
  })

  it('une carte publiée l’emporte, même masquée', () => {
    const publie = { valeurs: { ...publies(), 'ahi-etudiant': { ...AUTO, afficher: false, emoji: '📚' } }, updatedAt: '', versions: [] }
    expect(formulesPubliees(publie, PACKS_AUTO, reponse().cartesAuto)['ahi-etudiant']).toMatchObject({ afficher: false, emoji: '📚' })
  })

  it('lit prudemment la réponse : réglage mal formé remplacé, entrée illisible ignorée', () => {
    const { cartesAuto } = lireReponseSite({ cartesAuto: { 'ahi-etudiant': { carte: { ...AUTO, niveau: 7 }, manquants: ['cible', 3] }, 'ahi-x': 'non' } })
    expect(Object.keys(cartesAuto)).toEqual(['ahi-etudiant'])
    expect(cartesAuto['ahi-etudiant']).toMatchObject({ carte: { niveau: 1, emoji: '🎓' }, manquants: ['cible'] })
    expect(lireReponseSite(undefined).cartesAuto).toEqual({})
  })

  it('onglet Formules : mention de la carte automatique, et ce qui manque à un pack incomplet', async () => {
    const { cartesAuto, prix } = reponse()
    const site = formulesPubliees(undefined, PACKS_AUTO, cartesAuto)
    const onglet = mount(OngletFormules, {
      props: { textes: formulesEnFormulaire(site), packs: PACKS_AUTO, prix, cartesAuto, site, erreur: { champ: '', message: '' }, carte: '' },
      global: { stubs: { RouterLink: RouterLinkStub } },
    })
    // Liste : la carte automatique et le pack incomplet se repèrent sans ouvrir l'éditeur
    expect(onglet.get('#resume-ahi-etudiant').text()).toContain('Automatique')
    expect(onglet.get('#resume-ahi-decouverte').text()).toContain('Textes à compléter')
    await onglet.setProps({ carte: 'ahi-etudiant' })
    expect(onglet.get('#carte-auto-ahi-etudiant').text()).toBe(
      'Carte automatique, créée d\'après le pack. Elle est déjà sur le site. Modifiez-la et publiez pour la régler vous-même.',
    )
    // Carte automatique affichée : réglages repris, aperçu avec le prix de la base
    expect((onglet.get('#champ-site-ahi-etudiant-afficher').element as HTMLInputElement).checked).toBe(true)
    expect((onglet.get('#champ-site-ahi-etudiant-repas').element as HTMLInputElement).value).toBe('20')
    await onglet.setProps({ carte: 'ahi-decouverte' })
    expect(onglet.get('#carte-auto-ahi-decouverte').text()).toBe(
      'Ce pack est ouvert à la commande, mais sa carte n\'apparaît pas : il manque « Pour qui » et « Emoji » (à compléter ici ou dans Formules et prix).',
    )
    await onglet.setProps({ carte: 'ahi-essentiel' })
    expect(onglet.find('[id^="carte-auto-"]').exists()).toBe(false)
  })

  it('site public : la carte reçue avec son nom, son prix et ses quatre textes s’affiche en dernier', () => {
    const noms = { ...NOMS, 'ahi-etudiant': 'AHI Étudiant' }
    const prix = { ...PRIX, 'ahi-etudiant': 9000 }
    // Rien de publié : le serveur n'envoie que la carte automatique
    for (const textes of [{ 'ahi-etudiant': AUTO }, { ...publies(), 'ahi-etudiant': AUTO }]) {
      const cartes = composerFormules(textes, prix, noms)
      expect(slugs(cartes)).toEqual([...SLUGS, 'ahi-etudiant'])
      expect(cartes[3]).toEqual({
        slug: 'ahi-etudiant', nom: 'AHI ÉTUDIANT', emoji: '🎓', couleur: 'savane', niveau: 1, ordre: 99, cible: AUTO.cible,
        accroche: AUTO.accroche, repas: '20', heures: '2h', prix: 9000, foyer: '', recommandee: false,
      })
    }
  })
})

// Deux cartes automatiques complètes (packs fictifs) : seule une carte modifiée ou déplacée est envoyée, les autres
// restent automatiques (le site les range après les cartes publiées, dans l'ordre des packs)
describe('cartes automatiques complètes laissées telles quelles', () => {
  const pack = (type: string, nom: string): Pack => ({ type, slug: `ahi-${type}`, nom, statut: 'actif', bientotDisponible: false, ordre: null })
  const PACKS_2: Pack[] = [...PACKS_DU_CODE, pack('etudiant', 'AHI Étudiant'), pack('solo', 'AHI Solo')]
  const ETUDIANT: TexteFormule = {
    afficher: true, ordre: 99, emoji: '🎓', couleur: 'savane', niveau: 1, cible: '1 étudiant · par mois',
    accroche: 'Les bases du mois, sans courir au marché.', repas: '20', heures: '2h', foyer: '', recommandee: false, valeurEstimee: false,
  }
  const SOLO: TexteFormule = { ...ETUDIANT, emoji: '🧺', cible: '1 personne · par mois', accroche: 'Le mois d\'une personne seule.', repas: '25' }
  const { cartesAuto } = lireReponseSite({ cartesAuto: { 'ahi-etudiant': { carte: ETUDIANT, manquants: [] }, 'ahi-solo': { carte: SOLO, manquants: [] } } })
  const avant = formulesPubliees(undefined, PACKS_2, cartesAuto)
  const formulaire = () => formulesEnFormulaire(avant)
  const envoyer = (f: TextesFormules) => formulesAEnvoyer(f, cartesAuto, avant)
  // Fenêtre « ce qui change », comme l'écran Site public
  const liste = (f: TextesFormules) => changements(champsFormules(PACKS_2), avant, formulesApresEnvoi(envoyer(f), avant, cartesAuto))
  const echanger = (f: TextesFormules, a: string, b: string) => { [f[a]!.ordre, f[b]!.ordre] = [f[b]!.ordre, f[a]!.ordre] }

  it('une autre carte modifiée : elles ne sont pas envoyées et restent automatiques ; sans changement, rien à publier', () => {
    const f = formulaire()
    expect(trierParOrdre(f)).toEqual([...SLUGS, 'ahi-etudiant', 'ahi-solo'])
    expect(liste(f)).toEqual([])
    f['ahi-essentiel']!.accroche = 'Une autre accroche.'
    expect(Object.keys(envoyer(f))).toEqual(SLUGS)
    expect(liste(f).map(c => c.libelle)).toEqual(['Essentiel : accroche'])
    expect(controlerFormules(envoyer(f), PACKS_2)).toBeNull()
  })

  it('modifiée, elle est envoyée ; la carte automatique placée avant elle aussi, pour garder sa place', () => {
    const f = formulaire()
    f['ahi-etudiant']!.accroche = 'Tout le mois, sans courir.'
    expect(Object.keys(envoyer(f))).toEqual([...SLUGS, 'ahi-etudiant']) // Solo reste automatique, après elle
    expect(envoyer(f)['ahi-etudiant']).toEqual({ ...ETUDIANT, ordre: 3, accroche: 'Tout le mois, sans courir.' })
    expect(liste(f).map(c => c.libelle)).toEqual(['Étudiant : accroche'])
    // Envoyée seule, Solo passerait devant Étudiant restée automatique : Étudiant part aussi, inchangée
    const g = formulaire()
    g['ahi-solo']!.accroche = 'Le mois, en solo.'
    expect(envoyer(g)).toMatchObject({ 'ahi-etudiant': { ...ETUDIANT, ordre: 3 }, 'ahi-solo': { ordre: 4, accroche: 'Le mois, en solo.' } })
    expect(liste(g).map(c => c.libelle)).toEqual(['Solo : accroche'])
  })

  it('déplacée, elle est envoyée avec sa nouvelle place', () => {
    const f = formulaire()
    echanger(f, 'ahi-etudiant', 'ahi-solo') // Solo monte d'une place
    expect(envoyer(f)).toMatchObject({ 'ahi-solo': { ordre: 3 }, 'ahi-etudiant': { ordre: 4 } })
    expect(liste(f)).toEqual([
      { libelle: 'Étudiant : ordre', avant: '4e place', apres: '5e place' },
      { libelle: 'Solo : ordre', avant: '5e place', apres: '4e place' },
    ])
    const g = formulaire()
    echanger(g, 'ahi-confort', 'ahi-etudiant') // Confort descend après Étudiant ; Solo reste automatique, en dernier
    expect(Object.keys(envoyer(g))).toEqual(['ahi-essentiel', 'ahi-equilibre', 'ahi-etudiant', 'ahi-confort'])
    expect(liste(g).map(c => c.libelle)).toEqual(['Confort : ordre', 'Étudiant : ordre'])
  })

  it('modifiée puis remise comme avant, ou déplacée puis remise à sa place : elle n’est pas envoyée', () => {
    const f = formulaire()
    f['ahi-essentiel']!.accroche = 'Une autre accroche.'
    f['ahi-etudiant']!.accroche = 'Autre chose.'
    f['ahi-etudiant']!.accroche = ` ${ETUDIANT.accroche}  ` // Espaces retirées à l'envoi : le même texte
    f['ahi-solo']!.afficher = false
    f['ahi-solo']!.afficher = true
    echanger(f, 'ahi-etudiant', 'ahi-solo')
    echanger(f, 'ahi-etudiant', 'ahi-solo')
    expect(Object.keys(envoyer(f))).toEqual(SLUGS)
    expect(liste(f).map(c => c.libelle)).toEqual(['Essentiel : accroche'])
  })

  const NOMS: Record<string, string> = { 'ahi-essentiel': 'Essentiel', 'ahi-equilibre': 'Équilibré', 'ahi-confort': 'Confort' }
  it('seules les cartes automatiques restent affichées : elles sont envoyées, le serveur exigeant une carte affichée', () => {
    const f = formulaire()
    for (const slug of SLUGS) f[slug]!.afficher = false
    expect(Object.keys(envoyer(f))).toEqual([...SLUGS, 'ahi-etudiant', 'ahi-solo'])
    expect(controlerFormules(envoyer(f), PACKS_2)).toBeNull()
    // Masquer les trois cartes du code fait monter les cartes automatiques, qui restent telles quelles
    expect(liste(f).map(c => c.libelle)).toEqual([
      ...SLUGS.flatMap(s => [`${NOMS[s]} : afficher`, `${NOMS[s]} : ordre`]), 'Étudiant : ordre', 'Solo : ordre',
      'Carte recommandée', // L'Équilibré, masqué, n'est plus mis en avant
    ])
  })
})

// Carte automatique incomplète : le serveur envoie aussi son brouillon (textes connus du pack, réglages par défaut)
describe('brouillon d’une carte automatique incomplète', () => {
  const pack = (type: string, nom: string): Pack => ({ type, slug: `ahi-${type}`, nom, statut: 'actif', bientotDisponible: false, ordre: null })
  const PACKS_B: Pack[] = [...PACKS_DU_CODE, pack('etudiant', 'AHI Étudiant')]
  const BROUILLON = {
    afficher: true, ordre: 99, emoji: '🎓', couleur: 'savane', niveau: 1, cible: '1 étudiant · par mois',
    accroche: '', repas: '20', heures: '', foyer: '', recommandee: false, valeurEstimee: false,
  }
  const { cartesAuto, prix } = lireReponseSite({
    contenus: {}, prix: { ...PRIX, 'ahi-etudiant': 9000 },
    cartesAuto: { 'ahi-etudiant': { carte: null, manquants: ['accroche', 'heures'], brouillon: BROUILLON } },
  })
  const formulaire = () => formulesEnFormulaire(formulesPubliees(undefined, PACKS_B, cartesAuto))

  it('pré-remplit la carte avec le brouillon, masquée comme sur le site', () => {
    expect(cartesAuto['ahi-etudiant']!.brouillon).toEqual({ ...BROUILLON, afficher: false })
    expect(formulaire()['ahi-etudiant']).toEqual({ ...BROUILLON, afficher: false, ordre: 3 })
  })

  it('laissé tel quel, il n’est pas envoyé et ne compte pas comme un changement', () => {
    const avant = formulesPubliees(undefined, PACKS_B, cartesAuto)
    const f = formulaire()
    f['ahi-essentiel']!.accroche = 'Une autre accroche.'
    const envoi = formulesAEnvoyer(f, cartesAuto)
    expect(Object.keys(envoi)).toEqual(SLUGS)
    expect(controlerFormules(envoi, PACKS_B)).toBeNull()
    const liste = changements(champsFormules(PACKS_B), avant, formulesApresEnvoi(envoi, avant, cartesAuto))
    expect(liste.map(c => c.libelle)).toEqual(['Essentiel : accroche'])
  })

  it('complété et affiché, il est envoyé ; à moitié rempli, les textes manquants sont signalés', () => {
    const f = formulaire()
    Object.assign(f['ahi-etudiant']!, { accroche: 'Les bases du mois.', afficher: true })
    expect(controlerFormules(formulesAEnvoyer(f, cartesAuto), PACKS_B)).toEqual({ champ: 'ahi-etudiant.heures', message: 'Étudiant : « Heures économisées » : obligatoire.' })
    f['ahi-etudiant']!.heures = '2h'
    const envoi = formulesAEnvoyer(f, cartesAuto)
    expect(envoi['ahi-etudiant']).toMatchObject({ afficher: true, cible: '1 étudiant · par mois', accroche: 'Les bases du mois.', repas: '20', heures: '2h' })
    expect(controlerFormules(envoi, PACKS_B)).toBeNull()
  })

  it('onglet Formules : éditeur de la carte, textes du pack repris, champs manquants marqués « À compléter »', async () => {
    const onglet = mount(OngletFormules, {
      props: {
        textes: formulaire(), packs: PACKS_B, prix, cartesAuto, site: formulesPubliees(undefined, PACKS_B, cartesAuto),
        erreur: { champ: '', message: '' }, carte: 'ahi-etudiant',
      },
      global: { stubs: { RouterLink: RouterLinkStub } },
    })
    expect(onglet.get('#carte-auto-ahi-etudiant').text()).toContain('il manque « Accroche » et « Heures économisées »')
    expect((onglet.get('#champ-site-ahi-etudiant-cible').element as HTMLInputElement).value).toBe('1 étudiant · par mois')
    const aide = (champ: string) => onglet.get(`#aide-${champ}-ahi-etudiant`).text()
    expect(aide('accroche')).toContain('À compléter')
    expect(aide('heures')).toContain('À compléter')
    expect(aide('cible')).not.toContain('À compléter')
    expect(aide('repas')).not.toContain('À compléter')
    await onglet.get('#champ-site-ahi-etudiant-accroche').setValue('Les bases du mois.')
    expect(aide('accroche')).not.toContain('À compléter')
  })
})
