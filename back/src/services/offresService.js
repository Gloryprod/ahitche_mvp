const Order = require('../models/order');

// Règle unique des offres (messages groupés de type « offre ») : lue par la section « messages » (liste des clients,
// contrôle à l'envoi) et par l'onglet Compte du client (GET et PATCH /api/auth/offres).

// Clients livrés au moins une fois (commande « Livrée » non supprimée) : ils peuvent recevoir une offre sans accord
async function clientsLivres(ids) {
  return new Set((await Order.distinct('userId', { userId: { $in: ids }, statut: 'Livrée', deletedAt: null })).map(String));
}

// Jamais après une désinscription ni un refus (case décochée) ; sinon accord donné ou client livré
const peutRecevoirOffre = (client, livres) => !client.desinscritMessagesLe && !client.refusOffresLe
  && (!!client.accepteOffresLe || livres.has(String(client._id)));

module.exports = { clientsLivres, peutRecevoirOffre };
