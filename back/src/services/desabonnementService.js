const crypto = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/user');
const { EnvoiGroupe } = require('../models/envoiGroupe');

// Désinscription des messages groupés (e-mail et WhatsApp). Le lien de chaque e-mail porte l'identifiant du compte
// et un jeton signé avec JWT_SECRET : il ne s'invente pas et n'expire pas. Les messages liés aux commandes continuent.

function jetonDesabonnement(userId) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update(`desabonnement:${userId}`).digest('base64url');
}

function lienDesabonnement(userId) {
  const baseUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  return `${baseUrl}/desabonnement?c=${userId}&j=${jetonDesabonnement(userId)}`;
}

function jetonValide(userId, jeton) {
  if (typeof jeton !== 'string') return false;
  const attendu = Buffer.from(jetonDesabonnement(userId));
  const recu = Buffer.from(jeton);
  return attendu.length === recu.length && crypto.timingSafeEqual(attendu, recu);
}

// Désinscrit un client ; renvoie false s'il l'était déjà (ou si ce n'est pas un client). Il sort aussi des files
// WhatsApp encore à envoyer : un client qui se désinscrit par l'e-mail ne reçoit pas le même message sur WhatsApp.
async function desinscrire(userId) {
  const id = new mongoose.Types.ObjectId(String(userId));
  const { modifiedCount } = await User.updateOne(
    { _id: id, role: 'user', desinscritMessagesLe: null },
    { $set: { desinscritMessagesLe: new Date() } }
  );
  if (!modifiedCount) return false;
  await EnvoiGroupe.updateMany(
    { destinataires: { $elemMatch: { user: id, whatsapp: 'a_faire' } } },
    { $set: { 'destinataires.$[d].whatsapp': null } },
    { arrayFilters: [{ 'd.user': id, 'd.whatsapp': 'a_faire' }] }
  );
  return true;
}

module.exports = { jetonDesabonnement, lienDesabonnement, jetonValide, desinscrire };
