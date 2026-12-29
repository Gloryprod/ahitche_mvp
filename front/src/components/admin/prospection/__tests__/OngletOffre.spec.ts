import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import api from '@/stores/api'
import { ALERTE_OFFRE_DIRECTE, AIDE_MERCI, type OffreProspection } from '@/config/prospection'
import OngletOffre from '../OngletOffre.vue'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { put: vi.fn<Requete>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))

// Offre enregistrée, telle que GET /api/admin/prospection/offre la renvoie
const OFFRE: OffreProspection = {
  titre: 'Remise enquête',
  avantage: { type: 'pourcentage', valeur: 10 },
  dateFin: '2099-01-31',
  conditions: '',
  mode: 'merci_puis_oui',
  messageMerci: 'Bonjour {prenom}, ici Ahitché : merci ! Vous aviez signalé : {besoins}.',
  messageOffre: 'Ahitché : {avantage} jusqu’au {date_fin}.',
}
const STOP = '\n\nRépondez STOP pour ne plus recevoir nos messages.'
const put = vi.mocked(api.put)
const monter = (estAdmin = true, offre: OffreProspection | null = OFFRE) => mount(OngletOffre, {
  props: { offre, chargement: false, erreurChargement: false, estAdmin },
  global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
})
const bulles = (vue: ReturnType<typeof monter>) => vue.findAll('figure p').map(p => p.text())
const alertes = (vue: ReturnType<typeof monter>) => vue.findAll('[role="alert"]').map(a => a.text())

beforeEach(() => vi.clearAllMocks())

describe('onglet Offre de la prospection', () => {
  it('montre l’aperçu des deux messages envoyés à Awa, avec la ligne STOP, et le met à jour en direct', async () => {
    const vue = monter()
    expect(bulles(vue)).toEqual([
      `Bonjour Awa, ici Ahitché : merci ! Vous aviez signalé : Formule : Équilibré ; En plus : Riz local ; Souhaité : légumes frais.${STOP}`,
      `Ahitché : -10 % jusqu’au 31/01/2099.${STOP}`,
    ])
    expect(vue.findAll('figcaption').map(f => f.text())).toEqual([expect.stringContaining('1. Merci'), expect.stringContaining('2. Offre, après un OUI')])
    expect(vue.text()).toContain('La remise s’applique à la commande par l’admin, motif « Offre enquête ».')
    expect(vue.text()).toContain(AIDE_MERCI)

    await vue.find('input[type="number"]').setValue(2000)
    await vue.findAll('input[name="prospection-avantage"]')[1]!.setValue() // En montant
    expect(bulles(vue)[1]).toContain('-2 000 F jusqu’au 31/01/2099.')
  })

  it('compte les caractères du message (700 au plus) et ceux du message envoyé', async () => {
    const vue = monter()
    const champ = vue.get('#prospection-messageOffre')
    expect(champ.attributes('maxlength')).toBe('700')
    expect(vue.get('#prospection-messageOffre-compteur').text()).toContain(`${OFFRE.messageOffre.length} / 700 caractères`)
    await champ.setValue('Bonjour {prenom}')
    expect(vue.get('#prospection-messageOffre-compteur').text()).toContain('16 / 700 caractères')
    expect(vue.findAll('figcaption')[1]!.text()).toContain(`${bulles(vue)[1]!.length} caractères envoyés`)
  })

  it('prévient tout de suite d’une variable non permise et n’enregistre pas', async () => {
    const vue = monter()
    await vue.get('#prospection-messageOffre').setValue('Bonjour {prenom}, payez {prix}.')
    expect(vue.get('#prospection-messageOffre-erreur').text()).toContain('{prix}')
    expect(vue.get('#prospection-messageOffre-erreur').attributes('role')).toBe('alert')
    await vue.get('form').trigger('submit')
    expect(put).not.toHaveBeenCalled()
    expect(alertes(vue)).toContain('Message de l’offre : la variable {prix} n’est pas permise dans ce message.')
  })

  it('refuse l’offre dans le merci et les réponses dans l’offre', async () => {
    const vue = monter()
    await vue.get('#prospection-messageMerci').setValue('Merci {prenom} : {avantage} !')
    expect(vue.get('#prospection-messageMerci-erreur').text()).toContain('{avantage}')
    await vue.get('#prospection-messageOffre').setValue('Pour {besoins} : {avantage}')
    expect(vue.get('#prospection-messageOffre-erreur').text()).toContain('{besoins}')
  })

  it('signale le repère à remplacer et n’enregistre pas les modèles tels quels', async () => {
    const vue = monter(true, null)
    expect(vue.text()).toContain('Aucune offre enregistrée : voici les modèles de l\'avis de conformité.')
    expect(bulles(vue)[0]).toMatch(/^Bonjour Awa, ici Ahitché\./)
    expect(vue.get('#prospection-messageMerci-erreur').text()).toContain('Repère à remplacer avant d\'enregistrer : [CE QUI A CHANGÉ].')
    await vue.get('input[type="date"]').setValue('2099-01-31')
    await vue.get('form').trigger('submit')
    expect(put).not.toHaveBeenCalled()
    expect(alertes(vue)).toContain('Merci : remplacez le repère [CE QUI A CHANGÉ] avant d’enregistrer.')
  })

  it('propose « Merci d’abord » par défaut et alerte sur l’offre directe', async () => {
    const vue = monter(true, null)
    const modes = vue.findAll<HTMLInputElement>('input[name="prospection-mode"]')
    expect(modes[0]!.element.checked).toBe(true)
    expect(modes[0]!.element.closest('label')!.textContent).toContain('Merci d’abord, offre après un OUI')
    expect(vue.text()).not.toContain(ALERTE_OFFRE_DIRECTE)
    expect(modes[1]!.element.closest('label')!.textContent).toContain('L’offre part dès le premier message, seulement pour les personnes qui ont accepté les offres '
      + '(case de l’enquête ou source dont l’accord les couvre) ; les autres reçoivent d’abord le merci.')
    await modes[1]!.setValue()
    expect(vue.text()).toContain(ALERTE_OFFRE_DIRECTE)
  })

  it('enregistre l’offre de l’admin et affiche le refus du serveur', async () => {
    put.mockResolvedValueOnce({ data: { offre: OFFRE } })
    const vue = monter()
    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(put).toHaveBeenCalledWith('/api/admin/prospection/offre', expect.objectContaining({ titre: 'Remise enquête', dateFin: '2099-01-31', mode: 'merci_puis_oui' }))

    put.mockRejectedValueOnce({ isAxiosError: true, response: { status: 400, data: { message: 'Message de l’offre : de 1 à 700 caractères.' } } })
    await vue.get('form').trigger('submit')
    await flushPromises()
    expect(alertes(vue)).toContain('Message de l’offre : de 1 à 700 caractères.')
  })

  it('reste en lecture seule pour le coordinateur', () => {
    const vue = monter(false)
    expect(vue.get('fieldset').attributes('disabled')).toBeDefined()
    expect(vue.find('button[type="submit"]').exists()).toBe(false)
    expect(vue.text()).toContain('Lecture seule : seul l\'administrateur règle l\'offre.')
  })
})
