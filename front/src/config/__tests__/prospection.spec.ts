import { describe, expect, it } from 'vitest'
import {
  LIGNE_STOP_PROSPECTION, OFFRE_EXEMPLE, STATUTS_PROSPECT, VARIABLES_MERCI, VARIABLES_OFFRE, controlerOffre, etapesProspect, formaterAvantage,
  formaterJour, lireTableau, peutDireOui, prochainMessage, remplirMessage, repereARemplacer, statutProspect, variableInconnue,
} from '../prospection'

const VALEURS = { prenom: 'Awa', besoins: 'Formule : Confort', avantage: '-10 %', date_fin: '31/01/2027', conditions: 'Une fois par numéro.' }

describe('messages de la prospection (mêmes règles que le serveur)', () => {
  it('remplit chaque variable et termine par la ligne STOP après une ligne vide', () => {
    expect(remplirMessage('Bonjour {prenom}, {besoins}. {avantage} jusqu’au {date_fin}. {conditions}', VALEURS))
      .toBe('Bonjour Awa, Formule : Confort. -10 % jusqu’au 31/01/2027. Une fois par numéro.\n\nRépondez STOP pour ne plus recevoir nos messages.')
    expect(LIGNE_STOP_PROSPECTION).toBe('Répondez STOP pour ne plus recevoir nos messages.')
  })

  it('donne « Bonjour, » sans prénom', () => {
    expect(remplirMessage('Bonjour {prenom}, merci !', { ...VALEURS, prenom: '' })).toBe(`Bonjour, merci !\n\n${LIGNE_STOP_PROSPECTION}`)
  })

  it('ajoute toujours la ligne STOP, même à un message vide', () => {
    expect(remplirMessage('', VALEURS)).toBe(`\n\n${LIGNE_STOP_PROSPECTION}`)
    expect(remplirMessage('Merci', VALEURS).endsWith(`\n\n${LIGNE_STOP_PROSPECTION}`)).toBe(true)
  })

  it('écrit la remise et la date comme le serveur', () => {
    expect(formaterAvantage({ type: 'pourcentage', valeur: 10 })).toBe('-10 %')
    expect(formaterAvantage({ type: 'montant', valeur: 2000 })).toBe('-2 000 F')
    expect(formaterJour('2027-01-31')).toBe('31/01/2027')
  })

  it('signale la première variable non permise', () => {
    expect(variableInconnue('Bonjour {prenom}, {prix} et {date_fin}')).toBe('{prix}')
    expect(variableInconnue('Bonjour {prenom}')).toBeNull()
    expect(variableInconnue('Remise {avantage}', VARIABLES_MERCI)).toBe('{avantage}') // Le merci ne contient pas l'offre
    expect(variableInconnue('Vous aviez demandé {besoins}', VARIABLES_OFFRE)).toBe('{besoins}') // L'offre est la même pour tous
  })

  it('repère un texte entre crochets à remplacer', () => {
    expect(repereARemplacer(OFFRE_EXEMPLE.messageMerci)).toBe('[CE QUI A CHANGÉ]')
    expect(repereARemplacer('Merci pour vos réponses.')).toBeNull()
  })
})

describe('contrôle de l’offre avant l’enregistrement', () => {
  // Modèles de l'avis, repère remplacé par un vrai changement
  const offre = { ...OFFRE_EXEMPLE, dateFin: '2027-01-31', messageMerci: OFFRE_EXEMPLE.messageMerci.replace('[CE QUI A CHANGÉ]', 'livrer à jour fixe') }
  it('propose les modèles de l’avis, merci d’abord, et refuse le repère laissé tel quel', () => {
    expect(OFFRE_EXEMPLE.mode).toBe('merci_puis_oui')
    expect(controlerOffre({ ...OFFRE_EXEMPLE, dateFin: '2027-01-31' }, '2026-12-27')).toBe('Merci : remplacez le repère [CE QUI A CHANGÉ] avant d’enregistrer.')
    expect(controlerOffre(offre, '2026-12-27')).toBe('')
  })
  it('refuse une remise hors bornes, une date passée, une variable non permise et un message manquant', () => {
    expect(controlerOffre({ ...offre, avantage: { type: 'pourcentage', valeur: 95 } }, '2026-12-27')).toBe('La remise va de 1 à 90 %.')
    expect(controlerOffre({ ...offre, avantage: { type: 'montant', valeur: 50 } }, '2026-12-27')).toBe('La remise va de 100 à 100 000 F.')
    expect(controlerOffre(offre, '2027-02-01')).toBe('La date de fin est passée : choisissez aujourd’hui ou plus tard.')
    expect(controlerOffre({ ...offre, messageMerci: 'Merci ! {avantage}' }, '2026-12-27')).toBe('Merci : la variable {avantage} n’est pas permise dans ce message.')
    expect(controlerOffre({ ...offre, messageOffre: 'Pour {besoins}' }, '2026-12-27')).toBe('Message de l’offre : la variable {besoins} n’est pas permise dans ce message.')
    // Le merci part aussi en mode direct (sources sans accord pour les offres)
    expect(controlerOffre({ ...offre, mode: 'direct', messageMerci: ' ' }, '2026-12-27')).toBe('Écrivez le merci et le message de l’offre.')
    expect(controlerOffre({ ...offre, messageOffre: 'Notre offre : {avantage}.' }, '2026-12-27')).toBe('Message de l’offre : nommez Ahitché dans le message.')
  })
})

describe('message suivant d’un participant (jamais de relance)', () => {
  const ENQUETE = { _id: 's1', nom: 'Enquête du site', type: 'enquete_site' as const, accordOffres: false }
  const FICHE = { _id: 's2', nom: 'Fiche du marché', type: 'import' as const, accordOffres: true }
  const LE = '2026-12-27T10:00:00.000Z'
  const nouveau = { statut: 'a_contacter' as const, messagesEnvoyes: [], source: ENQUETE, accordOffresLe: null }
  const merciEnvoye = { ...nouveau, statut: 'contacte' as const, messagesEnvoyes: [{ type: 'merci' as const, le: LE }] }

  it('le merci une seule fois, puis rien tant que le OUI n’est pas noté', () => {
    expect(prochainMessage(nouveau, 'merci_puis_oui')).toBe('merci')
    expect(prochainMessage(merciEnvoye, 'merci_puis_oui')).toBeNull()
    expect(peutDireOui(nouveau)).toBe(false) // « A dit OUI » seulement après le merci
    expect(peutDireOui(merciEnvoye)).toBe(true)
  })
  it('l’offre une seule fois, après le OUI', () => {
    const oui = { ...merciEnvoye, statut: 'interesse' as const }
    expect(prochainMessage(oui, 'merci_puis_oui')).toBe('offre')
    expect(peutDireOui(oui)).toBe(false)
    expect(prochainMessage({ ...oui, messagesEnvoyes: [...oui.messagesEnvoyes, { type: 'offre' as const, le: LE }] }, 'merci_puis_oui')).toBeNull()
  })
  it('mode direct : l’offre d’emblée seulement pour une source dont l’accord couvre les offres', () => {
    expect(prochainMessage(nouveau, 'direct')).toBe('merci') // Enquête du site : merci d'abord
    expect(prochainMessage({ ...nouveau, source: FICHE }, 'direct')).toBe('offre')
    expect(prochainMessage({ ...nouveau, source: FICHE }, 'merci_puis_oui')).toBe('merci')
    // Offre directe envoyée, puis retour au mode par défaut : pas de merci après l'offre
    const servi = { ...nouveau, source: FICHE, statut: 'contacte' as const, messagesEnvoyes: [{ type: 'offre' as const, le: LE }] }
    expect(prochainMessage(servi, 'merci_puis_oui')).toBeNull()
  })
  it('offres acceptées sur l’enquête : l’offre d’emblée en mode direct seulement, une fois', () => {
    const accepte = { ...nouveau, accordOffresLe: LE } // Source « Enquête du site », sans accord aux offres
    expect(prochainMessage(accepte, 'direct')).toBe('offre')
    expect(prochainMessage(accepte, 'merci_puis_oui')).toBe('merci') // Merci d'abord, même avec l'accord
    expect(prochainMessage({ ...accepte, statut: 'contacte', messagesEnvoyes: [{ type: 'merci', le: LE }] }, 'direct')).toBe('offre')
    expect(prochainMessage({ ...accepte, statut: 'contacte', messagesEnvoyes: [{ type: 'offre', le: LE }] }, 'direct')).toBeNull()
  })
  it('rien pour un client, un refus, ou sans offre', () => {
    expect(prochainMessage({ ...nouveau, statut: 'client' }, 'direct')).toBeNull()
    expect(prochainMessage({ ...nouveau, statut: 'refus' }, 'direct')).toBeNull()
    expect(prochainMessage(nouveau, null)).toBeNull()
  })
  it('date chaque étape à l’heure de Cotonou', () => {
    expect(etapesProspect({ messagesEnvoyes: [{ type: 'offre', le: '2026-12-29T23:30:00.000Z' }, { type: 'merci', le: LE }], interesseLe: '2026-12-28T09:00:00.000Z' }))
      .toEqual(['Merci envoyé le 27/12/2026', 'OUI le 28/12/2026', 'Offre envoyée le 30/12/2026'])
    expect(etapesProspect({ messagesEnvoyes: [], interesseLe: null })).toEqual([])
  })
})

describe('libellés des statuts', () => {
  it('nomme chaque statut en clair, au singulier et dans le résumé', () => {
    expect(STATUTS_PROSPECT.map(s => [s.id, s.libelle, s.resume])).toEqual([
      ['a_contacter', 'À contacter', 'À contacter'],
      ['contacte', 'Contacté', 'Contactés'],
      ['interesse', 'Intéressé', 'Intéressés'],
      ['client', 'Client', 'Clients'],
      ['refus', 'Refus', 'Refus'],
    ])
    expect(statutProspect('interesse').libelle).toBe('Intéressé')
  })
})

describe('lecture du tableau collé', () => {
  it('lit un collage de tableur avec en-tête, dans l’ordre des colonnes de l’en-tête', () => {
    expect(lireTableau('Téléphone\tPrénom\tBesoins\n97 00 00 01\tAwa\tRiz\n\n01 97 00 00 02\tKoffi\t')).toEqual({
      lignes: [{ prenom: 'Awa', telephone: '97 00 00 01', besoins: 'Riz' }, { prenom: 'Koffi', telephone: '01 97 00 00 02', besoins: '' }],
      numeros: [2, 4],
    })
  })
  it('lit le point-virgule sans en-tête et le tableau Markdown', () => {
    expect(lireTableau('Awa;97000001;besoin de riz').lignes).toEqual([{ prenom: 'Awa', telephone: '97000001', besoins: 'besoin de riz' }])
    expect(lireTableau('| Prénom | Téléphone | Besoins |\n|---|---|---|\n| Rose | 97000003 | Huile |')).toEqual({
      lignes: [{ prenom: 'Rose', telephone: '97000003', besoins: 'Huile' }],
      numeros: [3],
    })
  })
})
