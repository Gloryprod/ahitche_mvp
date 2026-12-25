const mongoose = require('mongoose');
const Order = require('../models/order');
const Formule = require('../models/formules');
const User = require('../models/user');
const Product = require('../models/product');
const OrderProductSnapshot = require('../models/orderProductSnapshot');
const { genererReferenceCommande } = require('../services/orderReferenceService');
const { ANNULABLES_PAR_CLIENT } = require('../services/commandeService');
const { prixDeVente } = require('../services/formuleService');
const { calculerCompositionPack } = require('../services/compositionService');
const { typeDepuisSlug } = require('../services/packService');
const { CRITERES_COMPLEMENTS } = require('./public/ComplementController');
const { lireAchatLibre, preparerLignes, enregistrerAchatLibre } = require('../services/achatLibreService');

const MAX_COMPLEMENTS = 20; // Lignes de compléments ajoutées par le client à une commande
const MAX_QUANTITE_COMPLEMENT = 10;

const CHAMPS_CLIENT = 'reference formule formuleSlug typeCommande total modePaiement statut creneau dateLivraison paiement.statut paiement.date paiement.reference remise.montant remise.statut createdAt demandesLibres';

// Commande telle que renvoyée au client (liste et réponse à la création) : jamais le coût interne de la course,
// le livreur, les notes internes, l'historique avec les identifiants de l'équipe, ni les prix du catalogue d'un pack.
// Achat libre : ses lignes (au prix VIP, celui que paie le client) et ses demandes libres, sans le motif interne.
// Reçu de livraison : la remise seulement validée (jamais son motif ni qui l'a demandée), la référence Mobile Money
// seulement une fois payé.
// Pack : modifiable dit si le client peut encore le changer lui-même (composee : lignes du pack posées par l'équipe).
function versClient(o, lignes = [], composee = false) {
    const paye = o.paiement?.statut === 'Payé';
    const commande = {
        _id: o._id, reference: o.reference, formule: o.formule, formuleSlug: o.formuleSlug,
        typeCommande: o.typeCommande || 'pack', total: o.total,
        remise: o.remise?.statut === 'Validée' ? (o.remise.montant ?? 0) : 0,
        modePaiement: o.modePaiement, statut: o.statut,
        creneau: o.creneau ?? { date: null, periode: null }, dateLivraison: o.dateLivraison ?? null,
        paiement: {
            statut: o.paiement?.statut ?? 'En attente', date: o.paiement?.date ?? null,
            reference: paye && o.modePaiement === 'Mobile Money' ? (o.paiement?.reference || '') : ''
        },
        createdAt: o.createdAt
    };
    if (commande.typeCommande !== 'achat-libre') return { ...commande, modifiable: modifiableParClient(o, composee) };
    return {
        ...commande,
        lignes: lignes.map(l => ({ nom: l.name, quantite: l.quantity, unite: l.unit, prixUnitaire: l.unitPrice, total: l.totalPrice })),
        demandesLibres: (o.demandesLibres || []).map(d => ({ _id: d._id, designation: d.designation, quantite: d.quantite, prix: d.prix ?? null, retiree: !!d.retiree }))
    };
}

async function index(req, res){

    try {
        const orders = await Order.find({ userId: req.user.id, deletedAt: null })
            .select(CHAMPS_CLIENT)
            .sort({ createdAt: -1 })
            .lean();
        // Lignes des achats libres seulement (une requête) : celles d'un pack portent le prix du catalogue
        const achatsLibres = orders.filter(o => o.typeCommande === 'achat-libre').map(o => o._id);
        const lignesParCommande = new Map();
        if (achatsLibres.length) {
            const lignes = await OrderProductSnapshot.find({ orderId: { $in: achatsLibres } })
                .select('orderId name quantity unit unitPrice totalPrice').lean();
            for (const l of lignes) {
                const cle = String(l.orderId);
                if (!lignesParCommande.has(cle)) lignesParCommande.set(cle, []);
                lignesParCommande.get(cle).push(l);
            }
        }
        // Packs « En attente » déjà composés par l'équipe (une requête) : plus modifiables par le client
        const enAttente = orders.filter(o => o.typeCommande !== 'achat-libre' && o.statut === 'En attente').map(o => o._id);
        const composees = new Set(enAttente.length
            ? (await OrderProductSnapshot.distinct('orderId', { orderId: { $in: enAttente }, isExtra: false })).map(String)
            : []);
        res.status(200).json(orders.map(o => versClient(o, lignesParCommande.get(String(o._id)), composees.has(String(o._id)))));
    } catch (error) {
        console.error("Erreur index commandes client:", error);
        res.status(500).json({ message: "Erreur lors de la récupération des commandes" });
    }
    
}

async function saveOrder(req, res){

    try {
        // Le client n'envoie que la formule (slug ou nom) : le prix est toujours lu en base
        const { formule } = req.body;
        const userId = req.user.id; // Récupéré via le middleware verifyToken

        if (typeof formule !== 'string' || formule.length === 0) {
            return res.status(400).json({ message: "La formule est requise." });
        }

        const formuleInfo = await Formule.findOne({
            $or: [{ slug: formule }, { nom: formule }],
            statut: 'actif'
        });

        if (!formuleInfo) {
            return res.status(404).json({ message: "Cette formule n'est pas disponible à la commande." });
        }

        if (formuleInfo.bientotDisponible) {
            return res.status(409).json({ message: `${formuleInfo.nom} sera bientôt disponible. Choisissez une autre formule en attendant.` });
        }

        // Prix de vente : prix commercial fixé par l'admin, sinon prix officiel
        const total = prixDeVente(formuleInfo);
        if (total === null) {
            return res.status(400).json({ message: "Le prix de cette formule n'est pas encore fixé." });
        }

        if (!total || total <= 0) {
            return res.status(409).json({ message: "Le prix de cette formule n'est pas encore défini. Contactez-nous sur WhatsApp." });
        }

        const nouvelleCommande = new Order({
            userId,
            reference: await genererReferenceCommande(),
            formule: formuleInfo.nom,
            formuleSlug: formuleInfo.slug,
            total,
            statut: 'En attente',
            historique: [{ statut: 'En attente', date: new Date(), par: userId }]
        });

        await nouvelleCommande.save();

        return res.status(201).json({
            message: "Commande enregistrée avec succès !",
            commande: versClient(nouvelleCommande.toObject())
        });
    } catch (error) {
        console.error("Erreur lors de la création de la commande :", error);
        return res.status(500).json({ message: "Erreur interne du serveur." });
    }

}

// POST /api/auth/vip/commande  { lignes: [{ productId, quantite }], demandesLibres: [{ designation, quantite }], notes }
// Comptes VIP seulement. Le serveur vérifie chaque produit et fixe le total (prix VIP) ; les demandes libres
// restent sans prix jusqu'au chiffrage par l'admin. Ensuite, même parcours qu'un pack (WhatsApp, livraison, paiement).
async function saveAchatLibre(req, res) {
    try {
        const compte = await User.findById(req.user.id).select('role vip').lean();
        if (!compte) return res.status(401).json({ message: "Session expirée, reconnectez-vous." });
        if (compte.role !== 'user' || compte.vip?.actif !== true) {
            return res.status(403).json({ message: "Les achats libres sont réservés aux comptes VIP." });
        }

        const lu = lireAchatLibre(req.body);
        if (lu.erreur) return res.status(400).json({ message: lu.erreur });
        const prepa = await preparerLignes(lu.lignes);
        if (prepa.erreur) return res.status(400).json({ message: prepa.erreur });

        // Le client ne fixe jamais de prix : ses demandes libres restent « à chiffrer »
        const { commande, lignes } = await enregistrerAchatLibre({
            userId: req.user.id, snapshots: prepa.snapshots, demandes: lu.demandes, notes: lu.notes, par: req.user.id
        });

        return res.status(201).json({
            message: commande.demandesLibres.length
                ? "Commande enregistrée ! Nous vous confirmons le prix de vos demandes libres sur WhatsApp."
                : "Commande enregistrée avec succès !",
            commande: versClient(commande.toObject(), lignes.map(l => l.toObject()))
        });
    } catch (error) {
        console.error("Erreur saveAchatLibre:", error);
        return res.status(500).json({ message: "Erreur interne du serveur." });
    }
}

async function deleteOrder(req, res) {
    try {
        // On ne cible que les commandes actives appartenant à l'utilisateur connecté
        const order = await Order.findOne({ _id: req.params.id, userId: req.user.id, deletedAt: null });

        if (!order) {
            return res.status(404).json({ message: "Commande non trouvée." });
        }

        // Une fois la préparation commencée, l'annulation passe par l'équipe (WhatsApp)
        if (!ANNULABLES_PAR_CLIENT.includes(order.statut)) {
            return res.status(409).json({ message: `Commande ${order.statut.toLowerCase()} : contactez-nous sur WhatsApp pour l'annuler.` });
        }

        order.statut = 'Annulée';
        order.deletedAt = new Date();
        order.historique.push({ statut: 'Annulée', date: new Date(), par: req.user.id });
        await order.save();

        res.status(200).json({ message: 'Commande annulée.' });
    } catch (error) {
        console.error("Erreur deleteOrder:", error);
        res.status(500).json({ message: "Erreur serveur lors de la suppression de la commande." });
    }   
}

// Commande de pack que le client peut encore changer lui-même : « En attente », pas encore composée par l'équipe
// (aucune ligne du pack), sans remise ni paiement. Sinon le changement passe par WhatsApp.
const modifiableParClient = (commande, lignesDuPack) =>
    commande.statut === 'En attente' && !lignesDuPack && (commande.remise?.statut ?? 'Aucune') === 'Aucune'
    && commande.paiement?.statut !== 'Payé';

const refus = (statutHttp, message) => Object.assign(new Error(message), { statutHttp });

// GET /api/auth/orders/:id/contenu : contenu d'une commande de pack après la commande (espace client).
// Avant la confirmation, contenu actuel du pack (catalogue) ; ensuite, lignes préparées pour la commande.
// Produits et quantités seulement, jamais le prix du catalogue d'un produit du pack. Compléments de la semaine
// proposés (prix du site) seulement quand la commande est encore modifiable.
async function contenuCommande(req, res) {
    try {
        const commande = mongoose.isValidObjectId(req.params.id)
            ? await Order.findOne({ _id: req.params.id, userId: req.user.id, deletedAt: null })
                .select('reference formule formuleSlug typeCommande statut total remise.statut paiement.statut').lean()
            : null;
        if (!commande || commande.typeCommande === 'achat-libre') return res.status(404).json({ message: 'Commande introuvable.' });

        const lignes = await OrderProductSnapshot.find({ orderId: commande._id }).select('productId name quantity unit isExtra').lean();
        const duPack = lignes.filter(l => !l.isExtra);
        const versLigne = (l) => ({ nom: l.name, quantite: l.quantity, unite: l.unit });

        let produits = duPack.map(versLigne);
        if (!duPack.length) {
            const composition = await calculerCompositionPack(typeDepuisSlug(commande.formuleSlug));
            produits = (composition?.items || []).map(versLigne);
        }
        const modifiable = modifiableParClient(commande, duPack.length);
        const disponibles = modifiable
            ? await Product.find(CRITERES_COMPLEMENTS).select('name priceUnit unit').sort({ name: 1 }).lean()
            : [];

        return res.status(200).json({
            reference: commande.reference, formule: commande.formule, formuleSlug: commande.formuleSlug,
            statut: commande.statut, total: commande.total,
            source: duPack.length ? 'commande' : 'catalogue',
            lignes: produits,
            complements: lignes.filter(l => l.isExtra).map(l => ({ produit: l.productId, ...versLigne(l) })),
            modifiable,
            complementsDisponibles: disponibles.map(p => ({ produit: p._id, nom: p.name, prix: p.priceUnit, unite: p.unit }))
        });
    } catch (error) {
        console.error('Erreur contenuCommande:', error);
        return res.status(500).json({ message: 'Erreur lors du chargement du contenu de la commande.' });
    }
}

// PUT /api/auth/orders/:id  { formule, complements: [{ produit, quantite }] }
// Le client change de pack ou ajoute des compléments de la semaine tant que la commande est modifiable ;
// le serveur fixe le prix (pack + compléments au prix du site). Ahitché est prévenu ensuite sur WhatsApp.
async function modifierCommande(req, res) {
    try {
        const { formule, complements = [] } = req.body || {};
        if (typeof formule !== 'string' || !formule) return res.status(400).json({ message: 'Choisissez un pack.' });
        if (!Array.isArray(complements) || complements.length > MAX_COMPLEMENTS) {
            return res.status(400).json({ message: `${MAX_COMPLEMENTS} compléments au plus.` });
        }
        const ids = complements.map(c => String(c?.produit ?? ''));
        if (ids.some(id => !mongoose.isValidObjectId(id)) || new Set(ids).size !== ids.length) {
            return res.status(400).json({ message: 'Liste de compléments invalide.' });
        }
        if (complements.some(c => !Number.isInteger(c.quantite) || c.quantite < 1 || c.quantite > MAX_QUANTITE_COMPLEMENT)) {
            return res.status(400).json({ message: `Quantité d'un complément : de 1 à ${MAX_QUANTITE_COMPLEMENT}.` });
        }
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Commande introuvable.' });

        const formuleInfo = await Formule.findOne({ slug: formule, statut: 'actif' });
        if (!formuleInfo) return res.status(404).json({ message: "Ce pack n'est pas disponible à la commande." });
        if (formuleInfo.bientotDisponible) return res.status(409).json({ message: `${formuleInfo.nom} sera bientôt disponible. Choisissez un autre pack.` });
        const prixFormule = prixDeVente(formuleInfo);
        if (!(prixFormule > 0)) return res.status(409).json({ message: "Le prix de ce pack n'est pas encore fixé." });

        const produits = ids.length ? await Product.find({ ...CRITERES_COMPLEMENTS, _id: { $in: ids } }).lean() : [];
        if (produits.length !== ids.length) {
            return res.status(400).json({ message: "Un complément n'est plus proposé cette semaine. Rechargez la page." });
        }
        const parId = new Map(produits.map(p => [String(p._id), p]));
        const lignes = complements.map(c => {
            const p = parId.get(String(c.produit));
            return { productId: p._id, name: p.name, quantity: c.quantite, unit: p.unit, unitPrice: p.priceUnit, totalPrice: c.quantite * p.priceUnit, isExtra: true };
        });
        const montantExtras = lignes.reduce((s, l) => s + l.totalPrice, 0);

        // Transaction : la vérification du statut et le remplacement des compléments vont ensemble
        // (l'équipe peut confirmer la commande au même moment)
        const session = await mongoose.startSession();
        let commande;
        try {
            await session.withTransaction(async () => {
                commande = await Order.findOne({ _id: req.params.id, userId: req.user.id, deletedAt: null }).session(session);
                if (!commande || commande.typeCommande === 'achat-libre') throw refus(404, 'Commande introuvable.');
                const duPack = await OrderProductSnapshot.exists({ orderId: commande._id, isExtra: false }).session(session);
                if (!modifiableParClient(commande, duPack)) {
                    throw refus(409, commande.statut === 'En attente'
                        ? 'Ahitché prépare déjà cette commande : demandez le changement sur WhatsApp.'
                        : `Commande ${commande.statut.toLowerCase()} : demandez le changement sur WhatsApp.`);
                }
                await OrderProductSnapshot.deleteMany({ orderId: commande._id }, { session });
                const enregistrees = lignes.length
                    ? await OrderProductSnapshot.insertMany(lignes.map(l => ({ ...l, orderId: commande._id })), { session })
                    : [];
                commande.formule = formuleInfo.nom;
                commande.formuleSlug = formuleInfo.slug;
                commande.prixFormule = prixFormule;
                commande.montantExtras = montantExtras;
                commande.total = prixFormule + montantExtras;
                commande.productsSnapshot = enregistrees.map(l => l._id);
                await commande.save({ session });
            });
        } finally {
            await session.endSession();
        }

        return res.status(200).json({ message: 'Commande modifiée.', commande: versClient(commande.toObject()) });
    } catch (error) {
        if (error.statutHttp) return res.status(error.statutHttp).json({ message: error.message });
        console.error('Erreur modifierCommande:', error);
        return res.status(500).json({ message: 'Erreur interne du serveur.' });
    }
}

module.exports = {index, saveOrder, saveAchatLibre, deleteOrder, contenuCommande, modifierCommande};