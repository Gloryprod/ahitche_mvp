import { describe, expect, it } from 'vitest'
import {
  FILTRES_VIDES, LIGNE_STOP, PIED_EMAIL, REPONSE_STOP, lienWhatsAppClient, numeroWhatsApp, parametresFiltres, personnaliser,
  peutEtreCoche, prenom, texteWhatsApp,
} from '../messagesGroupes'

describe('personnalisation des messages groupés (identique au serveur)', () => {
  it('remplace chaque {prenom} par le premier mot du nom', () => {
    expect(prenom('  Awa   Dossou ')).toBe('Awa')
    expect(personnaliser('Bonjour {prenom} ! {prenom}, à bientôt.', 'Awa Dossou')).toBe('Bonjour Awa ! Awa, à bientôt.')
  })

  it('laisse un vide quand le compte n’a pas de nom', () => {
    expect(personnaliser('Bonjour {prenom} !', '')).toBe('Bonjour  !')
    expect(personnaliser('Bonjour {prenom} !', null)).toBe('Bonjour  !')
  })

  it('termine le message WhatsApp par la ligne STOP, après une ligne vide', () => {
    expect(LIGNE_STOP).toBe('Pour ne plus recevoir ces messages, répondez STOP.')
    expect(texteWhatsApp('Bonjour {prenom}', 'Koffi')).toBe('Bonjour Koffi\n\nPour ne plus recevoir ces messages, répondez STOP.')
  })
})

describe('filtres envoyés à l’API', () => {
  it('n’envoie rien sans filtre', () => {
    expect(parametresFiltres(FILTRES_VIDES)).toEqual({})
  })

  it('envoie les filtres remplis, VIP en 1 et la recherche sans espaces autour', () => {
    expect(parametresFiltres({
      zone: 'COT-01', commandes: 'avec', formule: 'ahi-essentiel', vip: true, du: '2026-10-01', au: '2026-11-30', recherche: '  97 00 ',
    })).toEqual({ zone: 'COT-01', commandes: 'avec', formule: 'ahi-essentiel', vip: '1', du: '2026-10-01', au: '2026-11-30', recherche: '97 00' })
  })

  it('ignore la formule hors de « Avec commande »', () => {
    expect(parametresFiltres({ ...FILTRES_VIDES, commandes: 'sans', formule: 'ahi-confort' })).toEqual({ commandes: 'sans' })
    expect(parametresFiltres({ ...FILTRES_VIDES, formule: 'ahi-confort' })).toEqual({})
  })
})

describe('numéro des liens WhatsApp', () => {
  it('ajoute l’indicatif du Bénin comme normaliserTelephone du serveur', () => {
    expect(numeroWhatsApp('97 00 00 00')).toBe('22997000000')
    expect(numeroWhatsApp('01 97-00.00.00')).toBe('2290197000000')
    expect(numeroWhatsApp('+229 97 00 00 00')).toBe('22997000000')
    expect(numeroWhatsApp('0022997000000')).toBe('22997000000')
  })

  it('garde les seuls chiffres d’un numéro hors règle', () => {
    expect(numeroWhatsApp('+33 6 12 34 56 78')).toBe('33612345678')
  })

  it('encode le message dans le lien', () => {
    expect(lienWhatsAppClient('97000000', 'Bonjour Awa\n\nÀ bientôt & merci'))
      .toBe('https://wa.me/22997000000?text=Bonjour%20Awa%0A%0A%C3%80%20bient%C3%B4t%20%26%20merci')
  })
})

describe('type de message et textes de la conformité', () => {
  it('ne laisse cocher pour une offre que les clients d’accord ou déjà livrés, jamais un désinscrit', () => {
    const client = (offres: boolean, desinscritLe: string | null = null) => ({ offres, desinscritLe })
    expect(peutEtreCoche(client(false), 'information')).toBe(true)
    expect(peutEtreCoche(client(false), '')).toBe(true)
    expect(peutEtreCoche(client(false), 'offre')).toBe(false)
    expect(peutEtreCoche(client(true), 'offre')).toBe(true)
    expect(peutEtreCoche(client(true, '2026-11-15T10:00:00.000Z'), 'information')).toBe(false)
    expect(peutEtreCoche(client(true, '2026-11-15T10:00:00.000Z'), 'offre')).toBe(false)
  })

  it('garde les textes de l’avenant', () => {
    expect(PIED_EMAIL).toBe('Ahitché, livraison alimentaire à domicile à Cotonou et Abomey-Calavi. Vous recevez cet e-mail parce que vous avez un compte sur ahitchebj.com.')
    expect(REPONSE_STOP).toBe("C'est noté. Vous ne recevrez plus nos informations ni nos offres. Nous vous écrirons seulement au sujet de vos commandes et de leur renouvellement.")
  })
})
