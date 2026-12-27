import { describe, expect, it } from 'vitest'
import { ENTREES_MENU, filtrerMenu } from '../menuAdmin'
import { ACCES } from '../roles'

const noms = (recherche: string) => filtrerMenu('admin', recherche).flatMap(g => g.entrees.map(e => e.nom))

describe('menu du back-office', () => {
  it('garde les groupes dans l’ordre prévu', () => {
    expect(filtrerMenu('admin').map(g => g.titre)).toEqual([
      'Aujourd’hui', 'Clients', 'Vitrine du site', 'Stock et achats', 'Gestion', 'Réglages',
    ])
  })

  it('donne une icône différente à chaque entrée et des adresses uniques', () => {
    expect(new Set(ENTREES_MENU.map(e => e.icone)).size).toBe(ENTREES_MENU.length)
    expect(new Set(ENTREES_MENU.map(e => e.chemin)).size).toBe(ENTREES_MENU.length)
  })

  it('trouve un outil par son nom ou ses mots-clés, sans tenir compte des accents', () => {
    expect(noms('prix')).toEqual(['Site public', 'Formules et prix', 'Produits (catalogue)', 'Référentiel'])
    expect(noms('livreur')).toEqual(['Logistique', 'Équipe et accès'])
    expect(noms('fournisseur')).toEqual(['Bons de commande', 'Prestataires'])
    expect(noms('photo')).toEqual(['Site public', 'Compléments de la semaine', 'Fiches produits'])
    expect(noms('equipe')).toEqual(['Équipe et accès'])
    expect(noms('xyz')).toEqual([])
  })

  it('met « Site public » en tête de la vitrine, lisible par l’admin et le coordinateur seulement', () => {
    expect(filtrerMenu('admin').find(g => g.id === 'vitrine')?.entrees[0]?.nom).toBe('Site public')
    expect(noms('bandeau')).toEqual(['Site public'])
    expect(noms('horaires')).toEqual(['Site public'])
    expect(noms('tiktok')).toEqual(['Site public'])
    expect(noms('accroche')).toEqual(['Site public'])
    expect(noms('faq')).toEqual(['Site public'])
    expect(noms('questions')).toEqual(['Site public'])
    expect(noms('actualités')).toEqual(['Site public'])
    expect(noms('actualité')).toEqual(['Site public', 'Articles du blog'])
    expect(noms('photos')).toEqual(['Site public'])
    expect(noms('frise')).toEqual(['Site public'])
    expect(noms('témoignages')).toEqual(['Site public'])
    expect(noms('témoignage')).toEqual(['Avis clients', 'Site public'])
    expect(noms('formules')).toEqual(['Site public', 'Formules et prix'])
    expect(noms('whatsapp')).toEqual(['Commandes', 'Messages', 'Prospection', 'Site public'])
    const ids = (role: Parameters<typeof filtrerMenu>[0]) => filtrerMenu(role).flatMap(g => g.entrees.map(e => e.id))
    expect(ids('coordinateur')).toContain('site')
    expect(ids('gestionnaire')).not.toContain('site')
  })

  it('ouvre le « Référentiel » à l’admin, au comptable et au coordinateur, pas au gestionnaire', () => {
    const ids = (role: Parameters<typeof filtrerMenu>[0]) => filtrerMenu(role).flatMap(g => g.entrees.map(e => e.id))
    for (const role of ['admin', 'comptable', 'coordinateur'] as const) expect(ids(role)).toContain('referentiel')
    expect(ids('gestionnaire')).not.toContain('referentiel')
    expect(noms('excel')).toEqual(['Référentiel'])
  })

  it('range « Bonus clients » avec les clients, lisible par l’admin et le coordinateur seulement', () => {
    const ids = (role: Parameters<typeof filtrerMenu>[0]) => filtrerMenu(role).flatMap(g => g.entrees.map(e => e.id))
    expect(filtrerMenu('admin').find(g => g.id === 'clients')?.entrees.map(e => e.id)).toEqual(['clients', 'avis', 'enquete', 'vip', 'bonus', 'messages', 'prospection'])
    expect(ids('coordinateur')).toContain('bonus')
    for (const role of ['gestionnaire', 'comptable', 'nutritionniste', 'auditeur'] as const) expect(ids(role)).not.toContain('bonus')
    expect(ACCES.bonus).toEqual({ lecture: ['admin', 'coordinateur'], ecriture: ['admin'] })
    expect(noms('cadeau')).toEqual(['Bonus clients'])
  })

  it('ouvre « Messages » à l’admin et au coordinateur seulement', () => {
    const ids = (role: Parameters<typeof filtrerMenu>[0]) => filtrerMenu(role).flatMap(g => g.entrees.map(e => e.id))
    for (const role of ['admin', 'coordinateur'] as const) expect(ids(role)).toContain('messages')
    for (const role of ['gestionnaire', 'comptable', 'nutritionniste', 'auditeur'] as const) expect(ids(role)).not.toContain('messages')
    expect(ACCES.messages).toEqual({ lecture: ['admin', 'coordinateur'], ecriture: ['admin', 'coordinateur'] })
    expect(noms('désinscription')).toEqual(['Messages'])
  })

  it('ouvre « Prospection » à l’admin et au coordinateur seulement, à côté de « Messages »', () => {
    const ids = (role: Parameters<typeof filtrerMenu>[0]) => filtrerMenu(role).flatMap(g => g.entrees.map(e => e.id))
    for (const role of ['admin', 'coordinateur'] as const) expect(ids(role)).toContain('prospection')
    for (const role of ['gestionnaire', 'comptable', 'nutritionniste', 'auditeur'] as const) expect(ids(role)).not.toContain('prospection')
    expect(ACCES.prospection).toEqual({ lecture: ['admin', 'coordinateur'], ecriture: ['admin', 'coordinateur'] })
    expect(noms('participant')).toEqual(['Prospection'])
  })

  it('n’affiche que les sections que le rôle peut lire', () => {
    for (const groupe of filtrerMenu('gestionnaire')) {
      for (const entree of groupe.entrees) expect(ACCES[entree.section].lecture).toContain('gestionnaire')
    }
    expect(filtrerMenu('gestionnaire').flatMap(g => g.entrees.map(e => e.id))).not.toContain('finances')
    expect(filtrerMenu(undefined)).toEqual([])
  })
})
