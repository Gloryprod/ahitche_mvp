import { describe, expect, it } from 'vitest'
import { INFOS_PAR_DEFAUT } from '@/config/contact'
import type { Pack } from '@/services/packs'
import type { TemoignageSite } from '@/services/valeursSite'
import { alertesSite, estCleContenu, etatPartie, heureCourte, texteModifications } from '../etatSite'
import {
  CHAMPS_BANDEAU, NB_VERSIONS, PACKS_DU_CODE, bandeauPublie, changements, ecartsValeurs, versionPrecedente,
  type ContenusSite, type Version,
} from '../champsSite'

const AUCUN: ContenusSite = { infos: null, bandeau: null, formules: null, faq: null, actualites: null, photos: null, temoignages: null }
const contenu = <T>(valeurs: T) => ({ valeurs, updatedAt: '', versions: [] })
const pack = (slug: string, nom: string, autre: Partial<Pack> = {}): Pack => ({ type: slug, slug, nom, statut: 'actif', bientotDisponible: false, ordre: null, ...autre })
const PRIX = { 'ahi-essentiel': 10800, 'ahi-equilibre': 22500, 'ahi-confort': 50300 }
const alertes = (contenus: Partial<ContenusSite> = {}, autre: Partial<Parameters<typeof alertesSite>[0]> = {}) =>
  alertesSite({ contenus: { ...AUCUN, ...contenus }, cartesAuto: {}, packs: PACKS_DU_CODE, prix: PRIX, aujourdhui: '2026-12-27', ...autre })
const MENTIONS = { editeur: 'Gloria A.', responsablePublication: 'Gloria A., fondatrice', responsableDonnees: 'Ahitché' }

describe('état d\'une partie', () => {
  it('modifications non publiées d\'abord, puis en ligne ou contenu par défaut', () => {
    expect(etatPartie(true, false)).toBe('enLigne')
    expect(etatPartie(false, false)).toBe('defaut')
    expect(etatPartie(true, true)).toBe('brouillon')
    expect(etatPartie(false, true)).toBe('brouillon')
  })
  it('partie lue dans l\'adresse : seulement une clé connue', () => {
    expect(estCleContenu('faq')).toBe(true)
    expect(estCleContenu('toString')).toBe(false)
    expect(estCleContenu(['faq'])).toBe(false)
    expect(estCleContenu(undefined)).toBe(false)
  })
})

describe('nombre de modifications', () => {
  it('celui de la liste « ce qui change », au singulier ou au pluriel', () => {
    const site = bandeauPublie(null)
    const liste = changements(CHAMPS_BANDEAU, site, { ...site, actif: true, message: 'Livraisons du 24 décembre.' })
    expect(liste.map(c => c.libelle)).toEqual(['Bandeau affiché', 'Message du bandeau'])
    expect(texteModifications(liste.length)).toBe('2 modifications non publiées')
    expect(texteModifications(1)).toBe('1 modification non publiée')
  })
  it('heure de publication à Cotonou', () => {
    expect(heureCourte('2026-12-27T13:32:00Z')).toBe('14 h 32')
  })
})

describe('alertes de chaque partie', () => {
  it('contenu par défaut : seules les mentions légales manquent', () => {
    expect(alertes()).toEqual({
      infos: ['Mentions légales incomplètes : l\'éditeur du site, le responsable de la publication et le responsable des données manquent.'],
      bandeau: [], formules: [], faq: [], actualites: [], photos: [], temoignages: [],
    })
    expect(alertes({ infos: contenu({ ...INFOS_PAR_DEFAUT, ...MENTIONS, responsableDonnees: '' }) }).infos)
      .toEqual(['Mentions légales incomplètes : le responsable des données manque.'])
    expect(alertes({ infos: contenu({ ...INFOS_PAR_DEFAUT, ...MENTIONS }) }).infos).toEqual([])
  })

  it('bandeau terminé ou à venir, d\'après le jour de Cotonou (jours inclus)', () => {
    const bandeau = (b: object) => alertes({ bandeau: contenu({ actif: true, message: 'Livraisons de fin d\'année', ton: 'info', lien: '', texteLien: '', debut: '', fin: '', ...b }) }).bandeau
    expect(bandeau({ fin: '2026-12-24' })).toEqual(['Bandeau terminé : son dernier jour était le 24 décembre 2026. Il ne s\'affiche plus sur le site.'])
    expect(bandeau({ fin: '2026-12-27' })).toEqual([])
    expect(bandeau({ debut: '2027-01-02' })).toEqual(['Bandeau à venir : il s\'affichera à partir du 2 janvier 2027.'])
    expect(bandeau({ debut: '2026-12-27', fin: '2026-12-31' })).toEqual([])
    expect(alertes({ bandeau: contenu({ actif: false, message: '', ton: 'info', lien: '', texteLien: '', debut: '', fin: '2026-12-01' }) }).bandeau).toEqual([])
  })

  it('formules : pack ouvert sans carte, avec ce qui manque ; carte du code sans prix de vente', () => {
    const packs = [...PACKS_DU_CODE, pack('ahi-etudiant', 'AHI Étudiant')]
    const cartesAuto = { 'ahi-etudiant': { carte: null, manquants: ['accroche', 'repas'], brouillon: null } }
    expect(alertes({}, { packs, cartesAuto }).formules)
      .toEqual(['AHI Étudiant est ouvert à la commande, mais sa carte n\'apparaît pas : il manque « Accroche » et « Repas possibles ».'])
    expect(alertes({}, { prix: { ...PRIX, 'ahi-confort': null } }).formules)
      .toEqual(['Confort : pas de prix de vente dans « Formules et prix ». Le site affiche le prix de secours, 50 300 FCFA.'])
    // Pack « bientôt disponible » : sa carte ne s'affiche pas, son prix manquant n'est pas une alerte
    const bientot = PACKS_DU_CODE.map(p => (p.slug === 'ahi-confort' ? { ...p, bientotDisponible: true } : p))
    expect(alertes({}, { packs: bientot, prix: { ...PRIX, 'ahi-confort': null } }).formules).toEqual([])
  })

  it('questions masquées, actualités vides, témoignage sans date d\'accord', () => {
    const q = (id: string, visible: boolean) => ({ id, question: `Question ${id} ?`, reponse: 'Une réponse assez longue.', visible, lien: null })
    expect(alertes({ faq: contenu([q('a', true), q('b', false)]) }).faq).toEqual(['1 question masquée : « Question b ? » n\'apparaît pas sur le site.'])
    expect(alertes({ faq: contenu([q('a', true), q('b', false), q('c', false)]) }).faq).toEqual(['2 questions masquées : elles n\'apparaissent pas sur le site.'])
    expect(alertes({ actualites: contenu([]) }).actualites).toEqual(['Aucune actualité : la section n\'apparaît pas sur l\'accueil.'])
    const t = { id: 'awa', prenom: 'Awa', quartier: '', note: 4, texte: 'Les produits sont bons et le livreur est à l\'heure.', visible: true }
    // Publication ancienne, d'avant la date obligatoire
    expect(alertes({ temoignages: contenu([t as TemoignageSite]) }).temoignages)
      .toEqual(['Témoignage de Awa : sans date d\'accord. Si la personne a accepté par écrit, ajoutez la date ; sinon, supprimez ce témoignage et publiez.'])
    expect(alertes({ temoignages: contenu([{ ...t, accordLe: '2026-11-02' }]) }).temoignages).toEqual([])
  })
})

describe('historique : ce qu\'une version a changé', () => {
  const contexte = { packs: PACKS_DU_CODE, cartesAuto: {}, infos: INFOS_PAR_DEFAUT }
  const v = (id: string): Version => ({ _id: id, publieLe: '2026-12-20T10:00:00Z', publiePar: { nom: 'Gloria' } })

  it('différence entre deux versions, avec les libellés de la confirmation', () => {
    const b1 = { actif: true, message: 'Commandez avant le 22.', ton: 'info', lien: '', texteLien: '', debut: '', fin: '2026-12-24' }
    const b2 = { ...b1, message: 'Commandez avant le 20.', ton: 'important' }
    expect(ecartsValeurs('bandeau', b1, b2, contexte)).toEqual([
      { libelle: 'Message du bandeau', avant: 'Commandez avant le 22.', apres: 'Commandez avant le 20.' },
      { libelle: 'Couleur du bandeau', avant: 'info (fond vert foncé)', apres: 'important (fond or)' },
    ])
    expect(ecartsValeurs('bandeau', b2, b2, contexte)).toEqual([])
  })

  it('première publication : comparée au contenu par défaut', () => {
    expect(ecartsValeurs('infos', undefined, { ...INFOS_PAR_DEFAUT, paiement: 'MTN MoMo ou espèces' }, contexte))
      .toEqual([{ libelle: 'Moyens de paiement', avant: INFOS_PAR_DEFAUT.paiement, apres: 'MTN MoMo ou espèces' }])
    const faq = [{ id: 'paiement', question: 'Comment payer ?', reponse: 'À la livraison : {paiement}.', visible: true, lien: null }]
    expect(ecartsValeurs('faq', faq, [...faq, { ...faq[0]!, id: 'zones', question: 'Où livrez-vous ?' }], contexte))
      .toEqual([{ libelle: 'Question 2 ajoutée', avant: '—', apres: 'Où livrez-vous ?' }])
  })

  it('version à comparer : la précédente, sinon le contenu par défaut, sauf historique plein', () => {
    const liste = [v('c'), v('b'), v('a')]
    expect(versionPrecedente(liste, 'c')).toEqual({ precedente: v('b'), reference: 'precedente' })
    expect(versionPrecedente(liste, 'a')).toEqual({ precedente: null, reference: 'defaut' })
    const pleine = Array.from({ length: NB_VERSIONS }, (_, i) => v(`v${i}`))
    expect(versionPrecedente(pleine, `v${NB_VERSIONS - 1}`)).toEqual({ precedente: null, reference: 'inconnue' })
  })
})
