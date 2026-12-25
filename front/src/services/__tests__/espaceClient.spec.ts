import { describe, expect, it } from 'vitest'
import {
  commandesEnCours, etapeAtteinte, filtrerCommandes, jourMois, listeBonus, prochainRenouvellement, resumeClient, texteCreneau,
  type BonusClient, type CommandeClient, type FormuleClient,
} from '../espaceClient'
import { messageCommandePack, messageDemandeChangement, messageModificationCommande, messageSignalement } from '../messagesCommande'
import { infosCommandeRecu, lignesTableauRecu, recapitulatifRecu, type RecuData } from '../pdfRecuCommande'

const espaces = (texte: string) => texte.replace(/\s/g, ' ') // Séparateurs de milliers insécables -> espaces

let n = 0
const commande = (champs: Partial<CommandeClient>): CommandeClient => ({
  _id: `66aa00000000000000000${String(++n).padStart(3, '0')}`,
  reference: `CMD-${String(n).padStart(4, '0')}`,
  formule: 'AHI Équilibré',
  formuleSlug: 'ahi-equilibre',
  typeCommande: 'pack',
  total: 22500,
  remise: 0,
  statut: 'Livrée',
  createdAt: '2026-10-01T09:00:00.000Z',
  ...champs,
})
const formule = (slug: string, cycleJours: number | null): FormuleClient => ({
  _id: slug, slug, nom: slug, emoji: '', prixActuel: 22500, cible: '', cycleJours,
})

describe('commandes en cours et frise de suivi', () => {
  it('garde En attente, Confirmée, En préparation et En livraison', () => {
    const liste = (['En attente', 'Confirmée', 'En préparation', 'En livraison', 'Livrée', 'Échec', 'Annulée'] as const)
      .map(statut => commande({ statut }))
    expect(commandesEnCours(liste).map(c => c.statut)).toEqual(['En attente', 'Confirmée', 'En préparation', 'En livraison'])
  })
  it('place chaque statut dans la frise Confirmée → Livrée', () => {
    expect(etapeAtteinte('En attente')).toBe(-1)
    expect(etapeAtteinte('Confirmée')).toBe(0)
    expect(etapeAtteinte('En livraison')).toBe(2)
    expect(etapeAtteinte('Livrée')).toBe(3)
  })
  it('écrit le créneau prévu, avec ses horaires', () => {
    expect(texteCreneau({ date: '2026-12-01T00:00:00.000Z', periode: 'Matin' })).toBe('mardi 1 décembre, matin (8 h – 13 h)')
    expect(texteCreneau({ date: '2026-12-01T00:00:00.000Z', periode: null })).toBe('mardi 1 décembre')
    expect(texteCreneau({ date: null, periode: 'Matin' })).toBe('')
    expect(texteCreneau(undefined)).toBe('')
  })
})

describe('prochain renouvellement', () => {
  const maintenant = new Date('2026-11-20T10:00:00.000Z')

  it('ajoute le cycle de la formule à la dernière livraison de pack', () => {
    const r = prochainRenouvellement([
      commande({ dateLivraison: '2026-10-05T10:00:00.000Z' }),
      commande({ dateLivraison: '2026-11-10T10:00:00.000Z' }),
    ], [formule('ahi-equilibre', 14)], maintenant)
    expect(jourMois(r!.date)).toBe('24/11')
    expect(r!.depasse).toBe(false)
    expect(r!.formule).toBe('AHI Équilibré')
  })

  it('prend 30 jours sans cycle connu, 7 pour Fraîcheur', () => {
    const livraison = { dateLivraison: '2026-11-10T10:00:00.000Z' }
    expect(jourMois(prochainRenouvellement([commande(livraison)], [], maintenant)!.date)).toBe('10/12')
    expect(jourMois(prochainRenouvellement([commande(livraison)], [formule('ahi-equilibre', null)], maintenant)!.date)).toBe('10/12')
    const fraicheur = commande({ ...livraison, formuleSlug: 'ahi-fraicheur', formule: 'AHI Fraîcheur' })
    expect(jourMois(prochainRenouvellement([fraicheur], [], maintenant)!.date)).toBe('17/11')
  })

  it('ignore les achats libres VIP et renvoie rien sans livraison de pack', () => {
    const achatLibre = commande({ typeCommande: 'achat-libre', formuleSlug: 'achat-libre', dateLivraison: '2026-11-18T10:00:00.000Z' })
    const pack = commande({ dateLivraison: '2026-10-01T10:00:00.000Z' })
    expect(jourMois(prochainRenouvellement([achatLibre, pack], [], maintenant)!.date)).toBe('31/10')
    expect(prochainRenouvellement([achatLibre], [], maintenant)).toBeNull()
    expect(prochainRenouvellement([commande({ statut: 'En attente' })], [], maintenant)).toBeNull()
  })

  it('signale une date dépassée, au jour près (heure de Cotonou)', () => {
    const r = prochainRenouvellement([commande({ dateLivraison: '2026-10-01T10:00:00.000Z' })], [], maintenant)
    expect(r!.depasse).toBe(true)
    // Le jour même n'est pas « dépassé », même plus tard dans la journée
    const jourJ = prochainRenouvellement([commande({ dateLivraison: '2026-10-21T08:00:00.000Z' })], [], maintenant)
    expect(jourMois(jourJ!.date)).toBe('20/11')
    expect(jourJ!.depasse).toBe(false)
  })

  it('note qu’une commande de pack est déjà en cours', () => {
    const livree = commande({ dateLivraison: '2026-10-01T10:00:00.000Z' })
    expect(prochainRenouvellement([livree], [], maintenant)!.dejaCommande).toBe(false)
    expect(prochainRenouvellement([livree, commande({ statut: 'En attente' })], [], maintenant)!.dejaCommande).toBe(true)
    expect(prochainRenouvellement([livree, commande({ statut: 'Confirmée', typeCommande: 'achat-libre' })], [], maintenant)!.dejaCommande).toBe(false)
  })

  it('reprend la date de commande d’une ancienne livraison sans date de livraison', () => {
    const r = prochainRenouvellement([commande({ dateLivraison: null, createdAt: '2026-11-01T10:00:00.000Z' })], [], maintenant)
    expect(jourMois(r!.date)).toBe('01/12')
  })
})

describe('résumé chiffré', () => {
  it('compte les livraisons, additionne leurs totaux et date le client de sa première trace', () => {
    const r = resumeClient([
      commande({ total: 22500, createdAt: '2026-10-03T10:00:00.000Z' }),
      commande({ total: 10800, typeCommande: 'achat-libre', createdAt: '2026-11-03T10:00:00.000Z' }),
      commande({ total: 50300, statut: 'Annulée', createdAt: '2026-09-15T10:00:00.000Z' }),
      commande({ total: 22500, statut: 'En attente' }),
    ], '2026-09-20T10:00:00.000Z')
    expect(r.livrees).toBe(2)
    expect(r.totalPaye).toBe(33300)
    expect(r.clientDepuis?.toISOString()).toBe('2026-09-15T10:00:00.000Z')
  })
  it('reprend la création du compte sans commande, rien sans date', () => {
    expect(resumeClient([], '2026-11-02T10:00:00.000Z')).toEqual({ livrees: 0, totalPaye: 0, clientDepuis: new Date('2026-11-02T10:00:00.000Z') })
    expect(resumeClient([]).clientDepuis).toBeNull()
  })
})

describe('filtres de l’historique', () => {
  const liste = (['En attente', 'En livraison', 'Livrée', 'Échec', 'Annulée'] as const).map(statut => commande({ statut }))
  it('sépare en cours, livrées, annulées ou échouées et toutes', () => {
    expect(filtrerCommandes(liste, 'en-cours').map(c => c.statut)).toEqual(['En attente', 'En livraison'])
    expect(filtrerCommandes(liste, 'livrees').map(c => c.statut)).toEqual(['Livrée'])
    expect(filtrerCommandes(liste, 'arretees').map(c => c.statut)).toEqual(['Échec', 'Annulée'])
    expect(filtrerCommandes(liste, 'toutes')).toHaveLength(5)
  })
})

describe('bonus et remises', () => {
  const bonus = (champs: Partial<BonusClient>): BonusClient => ({
    id: 'b1', type: 'Produit offert', libelle: '1 kg de riz offert', montant: null, statut: 'À remettre',
    commandeReference: null, date: '2026-11-10T10:00:00.000Z', remisLe: null, ...champs,
  })

  it('fusionne bonus et remises validées, du plus récent au plus ancien', () => {
    const liste = listeBonus([
      bonus({ id: 'b1', date: '2026-11-10T10:00:00.000Z' }),
      bonus({ id: 'b2', type: 'Réduction', libelle: 'Geste commercial', montant: 1500, statut: 'Remis', remisLe: '2026-11-12T10:00:00.000Z', date: '2026-11-01T10:00:00.000Z', commandeReference: 'CMD-0042' }),
    ], [
      commande({ reference: 'CMD-0050', remise: 2000, createdAt: '2026-11-05T10:00:00.000Z' }),
      commande({ reference: 'CMD-0051', remise: 0 }),
      commande({ reference: 'CMD-0052', remise: 1000, statut: 'Annulée' }),
    ])
    expect(liste.map(e => e.cle.split('-')[0])).toEqual(['bonus', 'remise', 'bonus'])
    expect(liste[0]).toMatchObject({ type: 'Produit offert', texte: '1 kg de riz offert', montant: null, etat: 'À recevoir', recu: false })
    expect(espaces(liste[1]!.texte)).toBe('Remise sur la commande CMD-0050 : −2 000 FCFA')
    expect(liste[1]!.etat).toBe('Déduite du total')
    expect(liste[2]).toMatchObject({ etat: 'Reçu le 12/11', recu: true, commande: 'CMD-0042' })
    expect(espaces(liste[2]!.montant!)).toBe('−1 500 FCFA')
  })

  it('reste vide sans bonus ni remise, et ignore un statut inattendu', () => {
    expect(listeBonus([], [commande({})])).toEqual([])
    expect(listeBonus([{ ...bonus({}), statut: 'Annulé' as never }], [])).toEqual([])
  })
})

describe('messages WhatsApp', () => {
  const infos = { quartier: 'Akpakpa', zone: '', adresse: 'Maison verte', lienLocalisation: '', telephone: '97000000' }

  it('signale un produit manquant ou abîmé avec la référence de la commande', () => {
    expect(messageSignalement('CMD-0042')).toBe('Bonjour Ahitché, il manque un produit ou un produit est abîmé dans ma commande CMD-0042 : …')
  })

  it('commande un pack avec son montant et sa référence', () => {
    const message = espaces(messageCommandePack({ formule: 'AHI Équilibré', montant: 22500, reference: 'CMD-0043' }, infos))
    expect(message).toContain('Je souhaite commander la formule *AHI Équilibré* (22 500 FCFA).')
    expect(message).toContain('Référence de commande : *CMD-0043*')
    expect(message).toContain('*Quartier :* Akpakpa')
    expect(messageCommandePack({ formule: 'AHI Confort', montant: null }, infos)).toContain('*AHI Confort*.\n\n')
  })

  it('prévient Ahitché d’une commande modifiée : pack, compléments et nouveau total', () => {
    const message = espaces(messageModificationCommande({
      reference: 'CMD-0044', formule: 'AHI Confort', total: 31000,
      complements: [{ nom: 'Fromage', quantite: 2, unite: 'paquet de 500 g' }],
    }))
    expect(message).toContain("J'ai modifié ma commande *CMD-0044* :")
    expect(message).toContain('- *Pack :* AHI Confort')
    expect(message).toContain('• Fromage : 2 paquets de 500 g')
    expect(message).toContain('- *Nouveau total :* 31 000 FCFA')
    expect(messageModificationCommande({ reference: 'CMD-0045', formule: 'AHI Essentiel', total: 9000, complements: [] })).not.toContain('Compléments')
  })

  it('demande un changement avec la référence et le pack', () => {
    expect(messageDemandeChangement({ reference: 'CMD-0046', formule: 'AHI Équilibré' }))
      .toBe('Bonjour Ahitché ! Je souhaite un changement dans ma commande CMD-0046 (AHI Équilibré) : …')
  })
})

describe('reçu de livraison (PDF)', () => {
  const recu = (champs: Partial<RecuData>): RecuData => ({
    commandeId: 'x', reference: 'CMD-0042', formule: 'AHI Équilibré', date: '1 nov. 2026', total: 20500,
    clientNom: 'Awa', clientEmail: 'awa@exemple.bj', ...champs,
  })

  it('ajoute la date de livraison, le paiement et la référence Mobile Money quand elles existent', () => {
    expect(infosCommandeRecu(recu({
      dateLivraison: '05/11/2026', modePaiement: 'Mobile Money', payeLe: '05/11/2026', referencePaiement: ' MP2611.1234 ',
    }), 'CMD-0042', '30/11/2026')).toEqual([
      ['Réf. Commande :', 'CMD-0042'],
      ['Date de commande :', '1 nov. 2026'],
      ['Date de livraison :', '05/11/2026'],
      ['Date du reçu :', '30/11/2026'],
      ['Mode de paiement :', 'Mobile Money'],
      ['Payé le :', '05/11/2026'],
      ['Réf. Mobile Money :', 'MP2611.1234'],
    ])
    expect(infosCommandeRecu(recu({ modePaiement: 'Espèces', referencePaiement: '' }), 'CMD-0042', '30/11/2026').map(l => l[0]))
      .toEqual(['Réf. Commande :', 'Date de commande :', 'Date du reçu :', 'Mode de paiement :'])
  })

  it('montre la remise : formule avant remise, ligne « Remise », total payé', () => {
    expect(lignesTableauRecu(recu({ remise: 2000 })).map(l => l.map(espaces))).toEqual([['Formule : AHI Équilibré', '22 500 FCFA', '1', '22 500 FCFA']])
    expect(recapitulatifRecu(recu({ remise: 2000 })).map(l => l.map(espaces))).toEqual([['Remise :', '-2 000 FCFA'], ['TOTAL REÇU :', '20 500 FCFA']])
    expect(recapitulatifRecu(recu({ remise: 0 })).map(l => l.map(espaces))).toEqual([['TOTAL REÇU :', '20 500 FCFA']])
  })
})
