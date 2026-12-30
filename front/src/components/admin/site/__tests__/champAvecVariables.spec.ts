import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import ChampAvecVariables from '../ChampAvecVariables.vue'
import { insererAuCurseur } from '../champsSite'
import type { ValeursVariables } from '@/services/valeursSite'

// Lot 5 du Site public v2 : variables en pastilles, insérées à l'endroit du curseur
const VALEURS: ValeursVariables = {
  paiement: 'MTN MoMo ou espèces', livraison: 'Livraison à jour fixe', jours_livraison: '', horaires: 'Lundi – Samedi, 9h00 – 18h00',
  whatsapp: '+229 98 13 66 35', nb_produits: '17',
}

describe('insérer une variable au curseur', () => {
  it('remplace la sélection et s\'espace de ce qui l\'entoure', () => {
    expect(insererAuCurseur('Vous payez : .', 13, 13, '{paiement}')).toEqual({ texte: 'Vous payez : {paiement}.', curseur: 23 })
    expect(insererAuCurseur('Écrivez au.', 10, 10, '{whatsapp}')).toEqual({ texte: 'Écrivez au {whatsapp}.', curseur: 21 })
    expect(insererAuCurseur('Payez parici', 6, 9, '{paiement}')).toEqual({ texte: 'Payez {paiement} ici', curseur: 17 })
    expect(insererAuCurseur('', 0, 0, '{horaires}')).toEqual({ texte: '{horaires}', curseur: 10 })
  })

  it('la pastille « Moyens de paiement » insère {paiement} au curseur, le focus revient au champ', async () => {
    const texte = ref('Vous payez à la livraison : .')
    const vue = mount(ChampAvecVariables, {
      props: { modelValue: texte.value, 'onUpdate:modelValue': (v: string) => { texte.value = v; void vue.setProps({ modelValue: v }) }, champ: 'faq.paiement.reponse', libelle: 'Réponse', max: 700, erreur: '', valeurs: VALEURS, aide: '' },
      attachTo: document.body,
    })
    const zone = vue.get<HTMLTextAreaElement>('textarea').element
    zone.setSelectionRange(28, 28) // Juste avant le point
    const pastille = vue.findAll('button').find(b => b.text() === 'Moyens de paiement')!
    await pastille.trigger('click')
    await vue.vm.$nextTick()
    expect(texte.value).toBe('Vous payez à la livraison : {paiement}.')
    expect(document.activeElement).toBe(zone)
    expect(zone.selectionStart).toBe(38)
    // Le texte tel que le site l'affichera, et l'annonce aux lecteurs d'écran
    expect(vue.text()).toContain('Sur le site : Vous payez à la livraison : MTN MoMo ou espèces.')
    expect(vue.get('[role="status"]').text()).toBe('« Moyens de paiement » ajouté. Sur le site : MTN MoMo ou espèces.')
    vue.unmount()
  })

  it('rien n\'est ajouté au-delà de la longueur permise', async () => {
    const texte = ref('x'.repeat(295))
    const vue = mount(ChampAvecVariables, {
      props: { modelValue: texte.value, 'onUpdate:modelValue': (v: string) => { texte.value = v }, champ: 'actualites.a.resume', libelle: 'Résumé', max: 300, erreur: '', valeurs: VALEURS, aide: '' },
    })
    await vue.findAll('button').find(b => b.text() === 'Horaires')!.trigger('click')
    expect(texte.value).toHaveLength(295)
    expect(vue.get('[role="status"]').text()).toBe('Plus de place : 300 caractères au plus.')
  })
})
