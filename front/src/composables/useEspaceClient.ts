import { ref, computed, provide, inject, type InjectionKey } from 'vue'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import api from '@/stores/api'
import { useAuthStore } from '@/stores/auth'
import { messageErreur } from '@/services/erreurs'
import { lienWhatsApp } from '@/config/contact'
import { estAchatLibre, formaterFcfa } from '@/config/vip'
import { messageCommandePack, type InfosLivraison } from '@/services/messagesCommande'
import {
  dateCourte, dateNumerique, prixDeVente, referenceCommande,
  type CommandeClient, type FormuleClient,
} from '@/services/espaceClient'

// État et actions de l'espace client, partagés par ses onglets (Accueil, Commandes, Reçus, Bonus, Mon compte) :
// créé une fois par la page (fournirEspaceClient), lu par chaque onglet (useEspaceClient). Jamais au niveau du module :
// les données d'un client ne restent pas en mémoire après sa déconnexion.

export interface ZoneLivraison {
  code: string
  commune: string
  nom: string
  quartiers: string[]
  prioritaire: boolean
}

export interface InfosClient {
  quartier: string
  adresse: string
  formuleHabituelle: string
  telephone: string
  zone: string | null
  lienLocalisation: string
}

function creerEspaceClient() {
  const authStore = useAuthStore()
  const toast = useToast()

  const commandes = ref<CommandeClient[]>([])
  const formules = ref<FormuleClient[]>([])
  const zones = ref<ZoneLivraison[]>([])
  const chargement = ref(true)
  const erreurChargement = ref(false)
  const clientInfos = ref<InfosClient>({ quartier: '', adresse: '', formuleHabituelle: '', telephone: '', zone: null, lienLocalisation: '' })

  const nomZone = (code: string | null) => {
    const zone = zones.value.find(z => z.code === code)
    return zone ? `${zone.nom}, ${zone.commune}` : ''
  }

  // Infos de livraison reprises dans les messages WhatsApp (pack et achat libre VIP)
  const infosLivraison = computed<InfosLivraison>(() => ({
    quartier: clientInfos.value.quartier,
    zone: nomZone(clientInfos.value.zone),
    adresse: clientInfos.value.adresse,
    lienLocalisation: clientInfos.value.lienLocalisation,
    telephone: clientInfos.value.telephone,
  }))

  async function charger() {
    chargement.value = true
    erreurChargement.value = false
    const u = authStore.user.value
    clientInfos.value = {
      quartier: u?.quartier || '',
      adresse: u?.adresse || '',
      telephone: u?.telephone || '',
      formuleHabituelle: u?.formuleHabituelle || 'AHI ÉQUILIBRÉ',
      zone: u?.zone || null,
      lienLocalisation: u?.lienLocalisation || '',
    }
    try {
      const [commandesRes, formulesRes, zonesRes] = await Promise.all([
        api.get('/api/auth/my-orders'), // Historique des commandes
        api.get('/api/auth/formules'), // Formules actives (sélecteur, prix, cycle de renouvellement)
        api.get('/api/public/zones'), // Quartiers proposés pour l'adresse
      ])
      commandes.value = commandesRes.data
      formules.value = formulesRes.data
      zones.value = zonesRes.data
    } catch (error) {
      console.error('Erreur lors du chargement des données du dashboard', error)
      erreurChargement.value = true
    } finally {
      chargement.value = false
    }
  }

  // --- Commande d'un pack : enregistrée par le serveur (prix et référence), puis finalisée sur WhatsApp ---
  // Sans argument : formule préférée ; « Prochain renouvellement » passe la formule de la dernière livraison.
  const commandeEnCours = ref(false)
  async function lancerCommande(choix?: { nom: string; slug?: string }) {
    if (commandeEnCours.value) return
    const nom = choix?.nom ?? clientInfos.value.formuleHabituelle
    const formule = formules.value.find(f => (choix?.slug && f.slug === choix.slug) || f.nom === nom)
    const payload = { formule: formule?.slug || choix?.slug || nom } // Le serveur fixe lui-même le prix
    const message = (commande?: { reference: string; total: number }) => messageCommandePack({
      formule: nom,
      montant: commande?.total ?? (formule ? prixDeVente(formule) : null),
      reference: commande?.reference,
    }, infosLivraison.value)

    // L'onglet WhatsApp s'ouvre tout de suite, pendant le clic : ouvert après l'appel API, il serait bloqué
    // par les navigateurs mobiles
    const fenetreWhatsApp = window.open('', '_blank')
    if (fenetreWhatsApp) fenetreWhatsApp.opener = null

    commandeEnCours.value = true
    let lien: string
    try {
      const response = await api.post('/api/auth/save/orders', payload)
      const { reference, total } = response.data.commande
      toast.success(`Commande ${reference} enregistrée. Finalisez-la sur WhatsApp.`)
      lien = lienWhatsApp(message({ reference, total }))
    } catch (error) {
      // La commande reste possible sur WhatsApp, mais le client sait qu'elle n'est pas dans son historique
      toast.error(messageErreur(error, "Votre commande n'a pas pu être enregistrée. Vous pouvez la finaliser directement sur WhatsApp."))
      lien = lienWhatsApp(message())
    } finally {
      commandeEnCours.value = false
    }

    if (fenetreWhatsApp) fenetreWhatsApp.location.href = lien
    else window.location.href = lien // Popup refusée : on bascule dans l'onglet courant
    await charger()
  }

  // --- Aperçu du pack avant la commande : « Commander » ouvre la liste des produits (ProfileView), « Confirmer sur
  // WhatsApp » lance la commande. Formule introuvable (sans slug) : commande directe, comme avant l'aperçu ---
  const apercuPack = ref<{ nom: string; slug: string } | null>(null)
  function commander(choix?: { nom: string; slug?: string }) {
    const nom = choix?.nom ?? clientInfos.value.formuleHabituelle
    const slug = choix?.slug || formules.value.find(f => f.nom === nom)?.slug
    if (slug) apercuPack.value = { nom, slug }
    else lancerCommande(choix)
  }
  function confirmerApercu() {
    const choix = apercuPack.value
    apercuPack.value = null
    if (choix) lancerCommande(choix) // Pendant le clic : l'onglet WhatsApp peut s'ouvrir
  }

  // --- Annulation (statuts permis : ANNULABLES_PAR_CLIENT), puis message WhatsApp ---
  function lienAnnulation(commande: CommandeClient) {
    let message = `Bonjour Ahitché ! ❌\n\n`
    message += `Je souhaite annuler ma commande *${commande.reference || commande._id}*.\n\n`
    message += `📍 *Détails de la commande à annuler :*\n`
    message += `- *Formule :* ${commande.formule || clientInfos.value.formuleHabituelle}\n`
    message += `- *Montant :* ${formaterFcfa(Number(commande.total))}\n`
    message += `- *Date du lancement :* ${dateCourte(commande.createdAt)}\n\n`
    message += `Merci de prendre en compte ma demande d'annulation.`
    return lienWhatsApp(message)
  }

  // Confirmation d'abord : un clic par erreur n'annule plus rien. L'onglet WhatsApp s'ouvre au clic sur
  // « Oui, annuler » (preConfirm), avant l'appel API : ouvert après, il serait bloqué par les navigateurs mobiles.
  async function annulerCommande(commande: CommandeClient) {
    const choix = await Swal.fire({
      title: `Annuler la commande ${referenceCommande(commande)}\u00a0?`, // Espace insécable : le « ? » ne passe pas seul à la ligne
      text: 'Votre demande d’annulation sera aussi envoyée à Ahitché sur WhatsApp.',
      icon: 'warning', showCancelButton: true, focusCancel: true, confirmButtonColor: '#1A5C38',
      confirmButtonText: 'Oui, annuler', cancelButtonText: 'Non, la garder', customClass: { popup: 'rounded-2xl font-body' },
      preConfirm: () => { window.open(lienAnnulation(commande), '_blank') },
    })
    if (!choix.isConfirmed) return
    try {
      const response = await api.delete(`/api/auth/delete/order/${commande._id}`)
      toast.success(response.data.message)
    } catch (error) {
      console.error("Impossible d'annuler la commande", error)
      toast.error(messageErreur(error, "Impossible d'annuler la commande"))
    } finally {
      await charger()
    }
  }

  // --- Reçu de livraison (PDF) : jsPDF chargé seulement au premier téléchargement ---
  async function telechargerRecu(commande: CommandeClient) {
    try {
      const { genererRecuPDF } = await import('@/services/pdfRecuCommande')
      const u = authStore.user.value
      const paiement = commande.paiement
      genererRecuPDF({
        commandeId: commande._id,
        reference: commande.reference,
        formule: commande.formule,
        date: dateCourte(commande.createdAt),
        total: Number(commande.total),
        clientNom: u?.username || 'Client',
        clientEmail: u?.email || '',
        clientPhone: clientInfos.value.telephone,
        clientQuartier: clientInfos.value.quartier,
        clientAdresse: clientInfos.value.adresse,
        dateLivraison: commande.dateLivraison ? dateNumerique(commande.dateLivraison) : undefined,
        modePaiement: commande.modePaiement,
        payeLe: paiement?.date ? dateNumerique(paiement.date) : undefined,
        referencePaiement: paiement?.reference,
        remise: commande.remise ?? 0,
        payee: paiement ? paiement.statut === 'Payé' : undefined,
        // Achat libre VIP : le reçu détaille ses lignes et ses demandes libres
        ...(estAchatLibre(commande) ? { lignes: commande.lignes ?? [], demandesLibres: commande.demandesLibres ?? [] } : {}),
      })
      toast.success('Reçu téléchargé avec succès !')
    } catch (error) {
      console.error('Erreur génération PDF:', error)
      toast.error('Impossible de générer le reçu pour le moment.')
    }
  }

  return {
    commandes, formules, zones, chargement, erreurChargement, clientInfos, infosLivraison, nomZone,
    charger, commandeEnCours, lancerCommande, annulerCommande, telechargerRecu,
    apercuPack, commander, confirmerApercu,
  }
}

export type EspaceClient = ReturnType<typeof creerEspaceClient>
const CLE_ESPACE_CLIENT: InjectionKey<EspaceClient> = Symbol('espaceClient')

export function fournirEspaceClient() {
  const espace = creerEspaceClient()
  provide(CLE_ESPACE_CLIENT, espace)
  return espace
}

export function useEspaceClient() {
  const espace = inject(CLE_ESPACE_CLIENT)
  if (!espace) throw new Error("useEspaceClient : à utiliser dans l'espace client (ProfileView)")
  return espace
}
