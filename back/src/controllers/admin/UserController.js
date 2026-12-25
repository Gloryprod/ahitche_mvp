const mongoose = require("mongoose")
const bcrypt = require("bcryptjs")
const crypto = require("crypto")
const User = require("../../models/user")
const Order = require("../../models/order")
const { STATUTS } = require("../../models/order")
const { ProfilNutrition, SuiviNutrition, EntretienNutrition } = require("../../models/nutrition")
const { Avis } = require("../../models/avis")
const { Bonus } = require("../../models/bonus")
const { TRANSITIONS } = require("../../services/commandeService")
const { annulerTransaction } = require("../../services/transactionService")
const { journaliser } = require("../../services/journalService")
const { echapperRegex } = require("../../utils/texte")
const { livreurDuCompte, filtreCommandesLivreur, clientsDuLivreur } = require("../../services/perimetreService")
const { demandesAChiffrer } = require("../../services/achatLibreService")

// Champs d'un client renvoyés à l'équipe : jamais le mot de passe ni le jeton de réinitialisation
const CHAMPS_CLIENT = 'username email telephone quartier adresse zone lienLocalisation formuleHabituelle role createdAt nePasRelancer nePasRelancerLe'

async function index(req, res) {
    try {
        // 1. Récupération et typage des query params envoyés par Vue
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || '';

        // 2. Construction dynamique du filtre MongoDB
        // On cible uniquement les clients normaux (role: 'user')
        // Comptes supprimés (gardés sans donnée personnelle pour leurs commandes) : jamais listés
        const query = { role: 'user', supprimeLe: null };

        // Gestionnaire livreur : seulement les clients de ses livraisons
        const livreurId = await livreurDuCompte(req);
        if (livreurId) query._id = { $in: await clientsDuLivreur(livreurId) };

        // Si une recherche est tapée, on applique un filtre textuel (Insensible à la casse 'i')
        if (search) {
            query.$or = [
                { username: { $regex: echapperRegex(search), $options: 'i' } },
                { telephone: { $regex: echapperRegex(search), $options: 'i' } },
                { quartier: { $regex: echapperRegex(search), $options: 'i' } }
            ];
        }

        // 3. Calcul du nombre de documents à sauter (Skip)
        const skip = (page - 1) * limit;

        // 4. Exécution des requêtes en parallèle pour de meilleures performances
        const [users, totalUsers] = await Promise.all([
            User.find(query)
                .select(CHAMPS_CLIENT)
                .sort({ createdAt: -1 }) // Les plus récents en premier, c'est mieux pour un admin !
                .skip(skip)
                .limit(limit),
            User.countDocuments(query) // Compte le total correspondant au filtre pour la pagination
        ]);

        // 5. Calcul du booléen hasMore (Y a-t-il une page suivante ?)
        const hasMore = skip + users.length < totalUsers;

        // 6. On renvoie l'objet exactement attendu par ton interface TypeScript
        return res.status(200).json({
            users,
            hasMore,
            total: totalUsers // Optionnel : pratique si tu veux afficher "Total : 42 clients"
        });

    } catch (error) {
        console.error("Erreur index users:", error);
        return res.status(500).json({ 
            message: "Erreur lors de la récupération des utilisateurs" 
        });
    }
}

async function getOrders(req, res) {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const statutFiltre = req.query.statut || 'Toutes';
    const search = req.query.search || '';
    const skip = (page - 1) * limit;

    // 1. Filtre de l'onglet. Une annulation pose le statut « Annulée » ET deletedAt ; le bouton « Supprimer »
    // pose seulement deletedAt (commande archivée, quel que soit son statut).
    // - « Annulée » : le statut, avec ou sans deletedAt (les anciennes commandes annulées n'en ont pas toujours) ;
    // - « Archivées » : supprimées sans être annulées ;
    // - « Toutes » et les autres statuts : commandes actives seulement, ni archivées ni annulées.
    let query;
    if (statutFiltre === 'Annulée' || statutFiltre === 'Annulé') {
      query = { statut: 'Annulée' };
    } else if (statutFiltre === 'Archivées') {
      query = { deletedAt: { $ne: null }, statut: { $ne: 'Annulée' } };
    } else {
      query = { deletedAt: null, statut: { $ne: 'Annulée' } };
      if (statutFiltre !== 'Toutes' && STATUTS.includes(statutFiltre)) {
        query.statut = statutFiltre;
      }
    }

    // Gestionnaire livreur : ses commandes et celles qui restent à planifier
    const livreurId = await livreurDuCompte(req);
    if (livreurId) Object.assign(query, filtreCommandesLivreur(livreurId));

    let orders = await Order.find(query)
    .populate(
     [
      {
        path: 'userId',
        select: 'username telephone nePasRelancer'
      },
      {
        path: 'productsSnapshot'
      }
    ]
    )
    .sort({ createdAt: -1 });

    // Filtrage côté serveur si une recherche textuelle est soumise sur le nom du client
    if (search) {   
      const searchLower = search.toLowerCase();
      orders = orders.filter(order => 
        order.userId?.username?.toLowerCase().includes(searchLower) ||
        order.statut?.toLowerCase().includes(searchLower)
      );
    }

    // 4. Pagination manuelle suite au filtrage textuel potentiel
    const totalOrders = orders.length;
    const paginatedOrders = orders.slice(skip, skip + limit);
    const hasMore = skip + paginatedOrders.length < totalOrders;

    // 5. Formatage de la réponse
    const formattedOrders = paginatedOrders.map(order => {
      // Formatage de la date en JJ/MM
      const dateObj = new Date(order.createdAt);
      const dateFormatee = `${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}`;

      return {
        id: order._id,
        userId: order.userId ? order.userId._id : null,
        clientName: order.userId ? order.userId.username : 'Client supprimé',
        whatsapp: order.userId ? order.userId.telephone : 'N/A',
        nePasRelancer: order.userId?.nePasRelancer === true, // Case de l'admin : client hors relances du tableau de bord
        formule: order.formule,
        total: order.total,
        prixFormule: order.prixFormule,
        montantExtras: order.montantExtras,
        remise: order.remise,
        date: dateFormatee,
        formuleSlug: order.formuleSlug,
        // Achat libre VIP : lignes au prix VIP dans productsSnapshot, demandes libres à chiffrer par l'admin
        typeCommande: order.typeCommande || 'pack',
        demandesLibres: order.demandesLibres || [],
        demandesAChiffrer: demandesAChiffrer(order.demandesLibres),
        modePaiement: order.modePaiement,
        notes: order.notes,
        statut: order.statut,
        productsSnapshot: order.productsSnapshot || [],
        deletedAt: order.deletedAt,
        dateLivraison: order.dateLivraison,
        reference: order.reference,
        zone: order.zone,
        creneau: order.creneau,
        livreurId: order.livreurId,
        paiement: order.paiement
      };
    });

    return res.status(200).json({
      orders: formattedOrders,
      hasMore,
      total: totalOrders
    });

  } catch (error) {
    console.error("Erreur récupération commandes admin:", error);
    return res.status(500).json({ 
      message: "Erreur lors de la récupération des commandes" 
    });
  }
}

// Statuts qui ont encore une suite : le compte n'est supprimé qu'une fois ses commandes livrées ou annulées
const STATUTS_EN_COURS = Object.keys(TRANSITIONS).filter(s => TRANSITIONS[s].length);

// Client encore présent et ce que sa suppression effacerait ; null si l'identifiant n'est pas celui d'un client.
// Lectures l'une après l'autre : une transaction n'accepte pas d'opérations en parallèle.
async function etatSuppression(id, session = null) {
  if (!mongoose.isValidObjectId(id)) return null;
  const client = await User.findOne({ _id: id, role: 'user', supprimeLe: null }).select('username vip').session(session).lean();
  if (!client) return null;
  const userId = client._id;
  const commandes = await Order.countDocuments({ userId }).session(session); // Supprimées comprises
  const enCours = await Order.find({ userId, deletedAt: null, statut: { $in: STATUTS_EN_COURS } })
    .select('reference').sort({ createdAt: 1 }).session(session).lean();
  const suivi = !!(await ProfilNutrition.exists({ userId }).session(session) || await SuiviNutrition.exists({ userId }).session(session));
  const avis = !!(await Avis.exists({ userId }).session(session));
  const bonus = await Bonus.countDocuments({ userId }).session(session);
  return {
    userId,
    apercu: {
      nom: client.username, complete: commandes === 0,
      commandes, commandesEnCours: enCours.map(c => c.reference),
      suivi, avis, bonus, vip: client.vip?.actif === true
    }
  };
}

// GET /api/admin/users/:id/suppression -> { nom, complete, commandes, commandesEnCours, suivi, avis, bonus, vip }
async function apercuSuppression(req, res) {
  try {
    const etat = await etatSuppression(req.params.id);
    // Gestionnaire livreur : seulement les clients de ses livraisons
    const livreurId = etat && await livreurDuCompte(req);
    const horsPerimetre = livreurId && !(await clientsDuLivreur(livreurId)).some(c => String(c) === String(etat.userId));
    if (!etat || horsPerimetre) return res.status(404).json({ message: "Client introuvable." });
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(etat.apercu);
  } catch (error) {
    console.error("Erreur apercuSuppression:", error);
    return res.status(500).json({ message: "Erreur lors de la préparation de la suppression." });
  }
}

// POST /api/admin/users/:id/suppression { motif } (admin) : sans commande, le compte est supprimé ; avec des commandes,
// il est vidé de ses données personnelles et gardé pour les commandes, le stock et les finances. Dans tous les cas,
// suivi alimentaire, avis et bonus sont effacés. Une seule transaction : rien n'est écrit en cas de refus ou d'erreur.
async function supprimerCompte(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Client introuvable." });
  const motif = typeof req.body?.motif === 'string' ? req.body.motif.trim() : '';
  if (motif.length < 3 || motif.length > 200) {
    return res.status(400).json({ message: "Indiquez le motif de la suppression (3 à 200 caractères)." });
  }
  const session = await mongoose.startSession();
  try {
    // Mot de passe que personne ne connaît, haché avant la transaction pour la garder courte
    const password = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    session.startTransaction();
    const etat = await etatSuppression(req.params.id, session);
    if (!etat) {
      await annulerTransaction(session);
      return res.status(404).json({ message: "Client introuvable." });
    }
    const { userId, apercu: { commandes, commandesEnCours } } = etat;
    if (commandesEnCours.length) {
      await annulerTransaction(session);
      const plusieurs = commandesEnCours.length > 1;
      return res.status(409).json({ message: `${plusieurs ? "Commandes" : "Commande"} en cours : ${commandesEnCours.join(", ")}. ${plusieurs ? "Livrez-les ou annulez-les" : "Livrez-la ou annulez-la"} d'abord.` });
    }

    // Suppression comme anonymisation : entretiens nutritionnels compris (jamais cités dans l'aperçu, lu hors de la
    // section nutrition)
    for (const Modele of [ProfilNutrition, SuiviNutrition, EntretienNutrition, Avis, Bonus]) await Modele.deleteMany({ userId }, { session });
    if (commandes === 0) {
      await User.deleteOne({ _id: userId }, { session });
    } else {
      const id = String(userId);
      // Notes : texte libre du client ; montants, produits, paiement et dates ne changent pas
      await Order.updateMany({ userId }, { $set: { notes: '' } }, { session, timestamps: false });
      await User.updateOne({ _id: userId }, {
        $set: {
          username: `Client supprimé · ${id.slice(-6)}`,
          email: `supprime-${id}@ahitche.invalid`,
          password,
          telephone: null, quartier: null, adresse: null, formuleHabituelle: null, zone: null, lienLocalisation: '',
          vip: { actif: false, depuis: null, codeId: null, retireLe: null, retirePar: null },
          resetPasswordToken: null, resetPasswordExpires: null,
          actif: false, supprimeLe: new Date()
        },
        $inc: { versionSession: 1 } // Sessions ouvertes coupées
      }, { session });
    }
    // Jamais le nom, l'e-mail ni le téléphone dans le journal
    await journaliser(req, {
      action: 'Suppression', entite: 'Client', entiteId: userId,
      resume: commandes === 0
        ? `Compte client supprimé entièrement (aucune commande). Motif : ${motif}`
        : `Compte client supprimé (données personnelles effacées, ${commandes} commande(s) gardée(s) sans nom). Motif : ${motif}`
    }, session);
    await session.commitTransaction();
    return res.status(200).json({ message: "Compte supprimé.", complete: commandes === 0, commandesGardees: commandes });
  } catch (error) {
    await annulerTransaction(session);
    // Compte modifié en même temps (conflit d'écriture) ou nom anonyme déjà pris (index unique)
    if (error.code === 11000 || error.code === 112) {
      return res.status(409).json({ message: "Le compte vient d'être modifié : réessayez." });
    }
    console.error("Erreur supprimerCompte:", error);
    return res.status(500).json({ message: "Erreur lors de la suppression du compte." });
  } finally {
    session.endSession();
  }
}

// PATCH /api/admin/clients/:id/relances { nePasRelancer } (écriture des Clients, admin) -> { nePasRelancer, nePasRelancerLe }
// Case « Ne pas relancer » : comptes clients seulement ; journalisée quand elle change.
async function changerRelances(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Client introuvable." });
    const { nePasRelancer } = req.body ?? {};
    if (typeof nePasRelancer !== 'boolean') return res.status(400).json({ message: "Indiquez si le client doit être relancé (oui ou non)." });
    const client = await User.findOne({ _id: req.params.id, role: 'user', supprimeLe: null }).select('nePasRelancer nePasRelancerLe').lean();
    if (!client) return res.status(404).json({ message: "Client introuvable." });
    // Même valeur : rien à écrire, la date d'origine est gardée
    if ((client.nePasRelancer === true) === nePasRelancer) {
      return res.status(200).json({ nePasRelancer, nePasRelancerLe: client.nePasRelancerLe ?? null });
    }
    const nePasRelancerLe = nePasRelancer ? new Date() : null;
    await User.updateOne({ _id: client._id }, { $set: { nePasRelancer, nePasRelancerLe } });
    // Jamais le nom, l'e-mail ni le téléphone dans le journal
    await journaliser(req, {
      action: 'Modification', entite: 'Client', entiteId: client._id,
      resume: `Relances : ${nePasRelancer ? 'arrêtées' : 'reprises'}`,
      avant: { nePasRelancer: !nePasRelancer }, apres: { nePasRelancer }
    });
    return res.status(200).json({ nePasRelancer, nePasRelancerLe });
  } catch (error) {
    console.error("Erreur changerRelances:", error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du choix de relance." });
  }
}

module.exports = { index, getOrders, apercuSuppression, supprimerCompte, changerRelances };  
