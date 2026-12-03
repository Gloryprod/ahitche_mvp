const mongoose = require('mongoose');
const User = require('../../models/user');
const Order = require('../../models/order');
const { Bonus, TYPES_BONUS, STATUTS_BONUS } = require('../../models/bonus');
const { journaliser } = require('../../services/journalService');
const { echapperRegex, lireNombre } = require('../../utils/texte');

// Bonus des clients (section « bonus » : lecture admin et coordinateur, écriture admin ; espace client en lecture).
// Un bonus est une information : il ne change jamais le prix d'une commande (une réduction passe par la remise).

const LIBELLE_MIN = 3;
const LIBELLE_MAX = 160;
const MOTIF_MIN = 3;
const MOTIF_MAX = 300;
const MONTANT_MAX = 1000000;
const LIMITE_LISTE = 500;
const LIMITE_RECHERCHE = 20;

// Passages de statut autorisés
const PASSAGES = { 'À remettre': ['Remis', 'Annulé'], 'Remis': ['À remettre'], 'Annulé': [] };

// Texte d'une saisie : espaces et retours à la ligne ramenés à un seul espace
const nettoyer = (valeur) => (typeof valeur === 'string' ? valeur.replace(/\s+/g, ' ').trim() : '');
// Identifiant reçu : un texte de 24 caractères hexadécimaux (jamais un objet comme { $ne: null })
const idValide = (valeur) => typeof valeur === 'string' && mongoose.isObjectIdOrHexString(valeur);
const vide = (valeur) => valeur === undefined || valeur === null || valeur === '';

const POPULATE = [
  { path: 'userId', select: 'username telephone' },
  { path: 'commandeId', select: 'reference' },
  { path: 'creePar', select: 'username' }
];

// Bonus tel que renvoyé à l'équipe (bonus peuplé)
const versAdmin = (b) => ({
  id: b._id,
  client: { id: b.userId?._id ?? null, nom: b.userId?.username ?? 'Compte supprimé', telephone: b.userId?.telephone || '' },
  type: b.type, libelle: b.libelle, montant: b.montant ?? null, statut: b.statut,
  commandeReference: b.commandeId?.reference ?? null,
  motifAnnulation: b.motifAnnulation || '',
  creeLe: b.createdAt, remisLe: b.remisLe ?? null,
  creePar: b.creePar?.username ?? null
});

// ------------------------------------------------------------------
// Back-office
// ------------------------------------------------------------------

// GET /api/admin/bonus?statut=&userId= -> { bonus: [...] }, du plus récent au plus ancien, 500 au plus
async function listerBonus(req, res) {
  try {
    const { statut, userId } = req.query;
    const filtre = {};
    if (!vide(statut)) {
      if (!STATUTS_BONUS.includes(statut)) return res.status(400).json({ message: "Statut de bonus invalide." });
      filtre.statut = statut;
    }
    if (!vide(userId)) {
      if (!idValide(userId)) return res.status(400).json({ message: "Client invalide." });
      filtre.userId = userId;
    }
    const bonus = await Bonus.find(filtre).sort({ createdAt: -1, _id: -1 }).limit(LIMITE_LISTE).populate(POPULATE).lean();
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ bonus: bonus.map(versAdmin) });
  } catch (error) {
    console.error("Erreur listerBonus:", error);
    return res.status(500).json({ message: "Erreur lors du chargement des bonus." });
  }
}

// GET /api/admin/bonus/clients?q= -> { clients: [{ id, nom, telephone, email }] } : comptes clients actifs, 20 au plus
async function chercherClients(req, res) {
  try {
    const q = nettoyer(req.query.q).slice(0, 60);
    if (q.length < 2) return res.status(400).json({ message: "Tapez au moins 2 caractères." });
    const motif = { $regex: echapperRegex(q), $options: 'i' };
    const clients = await User.find({
      role: 'user', actif: { $ne: false },
      $or: [{ username: motif }, { telephone: motif }, { email: motif }]
    }).select('username telephone email').sort({ username: 1 }).limit(LIMITE_RECHERCHE).lean();
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      clients: clients.map(c => ({ id: c._id, nom: c.username, telephone: c.telephone || '', email: c.email }))
    });
  } catch (error) {
    console.error("Erreur chercherClients (bonus):", error);
    return res.status(500).json({ message: "Erreur lors de la recherche des clients." });
  }
}

// POST /api/admin/bonus  { userId, type, libelle, montant?, commandeReference? }
async function creerBonus(req, res) {
  try {
    const { userId, type, montant, commandeReference } = req.body ?? {};
    const libelle = nettoyer(req.body?.libelle);

    if (!idValide(userId)) return res.status(400).json({ message: "Choisissez un client." });
    if (!TYPES_BONUS.includes(type)) return res.status(400).json({ message: "Type de bonus inconnu." });
    if (libelle.length < LIBELLE_MIN || libelle.length > LIBELLE_MAX) {
      return res.status(400).json({ message: `Le texte du bonus doit faire entre ${LIBELLE_MIN} et ${LIBELLE_MAX} caractères.` });
    }
    let valeur = null;
    if (!vide(montant)) {
      valeur = lireNombre(montant);
      if (!Number.isInteger(valeur) || valeur < 0 || valeur > MONTANT_MAX) {
        return res.status(400).json({ message: "Le montant doit être un nombre entier de FCFA, entre 0 et 1 000 000." });
      }
    }
    if (type === 'Réduction' && !valeur) return res.status(400).json({ message: "Indiquez le montant de la réduction." });
    if (!vide(commandeReference) && typeof commandeReference !== 'string') {
      return res.status(400).json({ message: "Référence de commande invalide." });
    }

    const client = await User.findOne({ _id: userId, role: 'user' }).select('username actif').lean();
    if (!client) return res.status(404).json({ message: "Client introuvable." });
    if (client.actif === false) return res.status(400).json({ message: "Ce compte client est désactivé." });

    let commande = null;
    const reference = nettoyer(commandeReference).toUpperCase();
    if (reference) {
      commande = await Order.findOne({ reference, userId: client._id, deletedAt: null }).select('reference').lean();
      if (!commande) return res.status(400).json({ message: "Commande introuvable pour ce client." });
    }

    const bonus = await Bonus.create({
      userId: client._id, type, libelle, montant: valeur, commandeId: commande?._id ?? null, creePar: req.user.id
    });
    await journaliser(req, {
      action: 'Création', entite: 'Bonus', entiteId: bonus._id,
      resume: `Bonus ${type} pour ${client.username} : ${libelle}`,
      apres: { type, libelle, montant: valeur, commande: commande?.reference ?? null }
    });
    const cree = await Bonus.findById(bonus._id).populate(POPULATE).lean();
    return res.status(201).json({ message: 'Bonus ajouté.', bonus: versAdmin(cree) });
  } catch (error) {
    console.error("Erreur creerBonus:", error);
    return res.status(500).json({ message: "Erreur lors de l'ajout du bonus." });
  }
}

// PATCH /api/admin/bonus/:id/statut  { statut, motif? } : voir PASSAGES ; motif obligatoire pour une annulation
async function changerStatut(req, res) {
  try {
    if (!idValide(req.params.id)) return res.status(400).json({ message: "Identifiant de bonus invalide." });
    const { statut } = req.body ?? {};
    if (!STATUTS_BONUS.includes(statut)) return res.status(400).json({ message: "Statut de bonus invalide." });

    const bonus = await Bonus.findById(req.params.id).populate('userId', 'username').lean();
    if (!bonus) return res.status(404).json({ message: "Bonus introuvable." });
    const avant = bonus.statut;
    if (!PASSAGES[avant].includes(statut)) {
      const message = avant === statut ? `Ce bonus est déjà « ${statut} ».`
        : avant === 'Annulé' ? "Un bonus annulé ne change plus de statut."
          : "Un bonus remis ne s'annule pas : repassez-le d'abord « À remettre ».";
      return res.status(409).json({ message });
    }

    const changement = { statut };
    let motif = '';
    if (statut === 'Annulé') {
      motif = nettoyer(req.body.motif);
      if (motif.length < MOTIF_MIN || motif.length > MOTIF_MAX) {
        return res.status(400).json({ message: `Indiquez le motif de l'annulation (${MOTIF_MIN} à ${MOTIF_MAX} caractères).` });
      }
      changement.motifAnnulation = motif;
    } else {
      changement.remisLe = statut === 'Remis' ? new Date() : null;
    }

    // Mise à jour conditionnelle : deux décisions simultanées ne s'écrasent pas
    const maj = await Bonus.findOneAndUpdate({ _id: bonus._id, statut: avant }, { $set: changement }, { returnDocument: 'after' })
      .populate(POPULATE).lean();
    if (!maj) return res.status(409).json({ message: "Ce bonus vient d'être modifié : rechargez la liste." });

    const nom = bonus.userId?.username ?? 'compte supprimé';
    await journaliser(req, {
      action: 'Modification', entite: 'Bonus', entiteId: bonus._id,
      resume: `Bonus ${bonus.type} pour ${nom} : ${avant} → ${statut}${motif ? ` (${motif})` : ''}`,
      avant: { statut: avant }, apres: { statut, ...(motif ? { motif } : {}) }
    });
    const message = statut === 'Remis' ? 'Bonus marqué remis.' : statut === 'Annulé' ? 'Bonus annulé.' : 'Bonus repassé « À remettre ».';
    return res.status(200).json({ message, bonus: versAdmin(maj) });
  } catch (error) {
    console.error("Erreur changerStatut (bonus):", error);
    return res.status(500).json({ message: "Erreur lors du changement de statut du bonus." });
  }
}

// ------------------------------------------------------------------
// Espace client
// ------------------------------------------------------------------

// GET /api/auth/bonus -> { bonus: [...] } : bonus du compte connecté, sans les annulés ni aucune donnée interne
async function mesBonus(req, res) {
  try {
    const user = await User.findById(req.user.id).select('role').lean();
    if (!user) return res.status(401).json({ message: "Session expirée, reconnectez-vous." });
    if (user.role !== 'user') return res.status(403).json({ message: "Les bonus sont réservés aux clients." });

    const bonus = await Bonus.find({ userId: req.user.id, statut: { $ne: 'Annulé' } })
      .select('type libelle montant statut commandeId remisLe createdAt')
      .populate('commandeId', 'reference')
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    return res.status(200).json({
      bonus: bonus.map(b => ({
        id: b._id, type: b.type, libelle: b.libelle, montant: b.montant ?? null, statut: b.statut,
        commandeReference: b.commandeId?.reference ?? null, date: b.createdAt, remisLe: b.remisLe ?? null
      }))
    });
  } catch (error) {
    console.error("Erreur mesBonus:", error);
    return res.status(500).json({ message: "Erreur lors du chargement de vos bonus." });
  }
}

module.exports = { listerBonus, chercherClients, creerBonus, changerStatut, mesBonus };
