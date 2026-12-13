const mongoose = require('mongoose');
const User = require('../../models/user');
const { jetonValide, desinscrire } = require('../../services/desabonnementService');

// Page publique /desabonnement (lien en pied des messages groupés) : rien ne se fait à l'ouverture de la page, seulement
// au clic sur le bouton (les filtres anti-spam ouvrent les liens). La réponse ne contient ni nom ni adresse.

// POST /api/public/desabonnement { c, j, reinscrire? } -> { ok: true, desinscrit }
async function desabonner(req, res) {
  try {
    const { c, j, reinscrire } = req.body ?? {};
    const filtre = { _id: c, role: 'user' };
    const valide = typeof c === 'string' && mongoose.isObjectIdOrHexString(c) && jetonValide(c, j) && await User.exists(filtre);
    if (!valide) return res.status(400).json({ message: 'Lien invalide.' });
    if (reinscrire === true) await User.updateOne(filtre, { $set: { desinscritMessagesLe: null } });
    else await desinscrire(c);
    return res.status(200).json({ ok: true, desinscrit: reinscrire !== true });
  } catch (error) {
    console.error('Erreur desabonner:', error);
    return res.status(500).json({ message: 'Erreur serveur, réessayez dans un instant.' });
  }
}

module.exports = { desabonner };
