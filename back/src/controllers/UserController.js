const User = require('../models/user');
const Zone = require('../models/zone');
const { VERSION_CONDITIONS } = require('../config/conditions');
const { clientsLivres, peutRecevoirOffre } = require('../services/offresService');

async function saveUserDetails(req, res){
    const { telephone, quartier, adresse, zone, lienLocalisation } = req.body;

    // Validation rapide des entrées
    if (![telephone, quartier, adresse].every(v => typeof v === 'string' && v.trim())) {
        return res.status(400).json({ message: "Tous les champs de livraison sont obligatoires." });
    }

    // Lien de localisation facultatif (Google Maps, position WhatsApp…) : uniquement une adresse web
    const lien = typeof lienLocalisation === 'string' ? lienLocalisation.trim() : '';
    if (lien && (!/^https?:\/\//i.test(lien) || lien.length > 500)) {
        return res.status(400).json({ message: "Le lien de localisation doit être une adresse web (https://…)." });
    }

    try {
        // Quartier choisi dans la liste : il doit appartenir à la zone indiquée.
        // « Autre quartier » : pas de zone, le quartier est gardé en texte libre.
        let codeZone = null;
        if (typeof zone === 'string' && zone) {
            const zoneFiche = await Zone.findOne({ code: zone, actif: true });
            if (!zoneFiche || !zoneFiche.quartiers.includes(quartier.trim())) {
                return res.status(400).json({ message: "Ce quartier n'appartient pas à la zone choisie." });
            }
            codeZone = zoneFiche.code;
        }

        // req.user.id est injecté automatiquement par ton middleware de connexion (session ou JWT)
        const userId = req.user.id;

        // Mise à jour de l'utilisateur dans MongoDB
        const updatedUser = await User.findByIdAndUpdate(
            userId,
            {
                $set: {
                    telephone: telephone.trim(),
                    quartier: quartier.trim(),
                    adresse: adresse.trim(),
                    zone: codeZone,
                    lienLocalisation: lien
                }
            },
            { new: true, runValidators: true } // "new: true" renvoie le profil mis à jour
        );

        if (!updatedUser) {
            return res.status(404).json({ message: "Utilisateur non trouvé." });
        }

        return res.status(200).json({
            success: true,
            message: "Informations de livraison enregistrées avec succès.",
            user: {
                id: updatedUser._id,
                username: updatedUser.username,
                email: updatedUser.email,
                telephone: updatedUser.telephone,
                quartier: updatedUser.quartier,
                adresse: updatedUser.adresse,
                zone: updatedUser.zone,
                lienLocalisation: updatedUser.lienLocalisation
            }
        });

    } catch (error) {
        // Index unique du téléphone : numéro déjà enregistré sur un autre compte
        if (error.code === 11000 && error.keyPattern?.telephone) {
            return res.status(409).json({ message: "Ce numéro de téléphone est déjà utilisé par un autre compte. Contactez-nous sur WhatsApp si c'est bien le vôtre." });
        }
        console.error("Erreur backend /profile/delivery :", error);
        return res.status(500).json({ message: "Erreur interne du serveur lors de l'enregistrement." });
    }
}

async function updateFormulePreference(req, res){
    try {
        const userId = req.user.id; 
        const { formule } = req.body;

        if (!formule) {
            return res.status(400).json({ message: "Le nom de la formule est requis." });
        }

        // Mise à jour du champ correspondant dans le modèle User
        const userMisAJour = await User.findByIdAndUpdate(
        userId,
        { formuleHabituelle: formule },
        { new: true } // Renvoie le document modifié
        );

        if (!userMisAJour) {
            return res.status(404).json({ message: "Utilisateur non trouvé." });
        }

        return res.status(200).json({ 
            message: "Préférence de pack AHITCHE mise à jour avec succès !", 
            formuleHabituelle: userMisAJour.formuleHabituelle 
        });

    } catch (error) {
        console.error("Erreur updateFormulePreference:", error);
        return res.status(500).json({ message: "Erreur interne du serveur." });
    }
}

// État des offres d'un client (onglet Compte) ; null si le compte n'est pas un client.
// livre et recoitOffres suivent la règle des messages groupés (services/offresService.js).
async function etatOffres(userId) {
    const user = await User.findOne({ _id: userId, role: 'user' }).select('accepteOffresLe refusOffresLe desinscritMessagesLe').lean();
    if (!user) return null;
    const livres = await clientsLivres([user._id]);
    return {
        accepteOffresLe: user.accepteOffresLe ?? null, refusOffresLe: user.refusOffresLe ?? null,
        desinscritMessagesLe: user.desinscritMessagesLe ?? null,
        livre: livres.has(String(user._id)), recoitOffres: peutRecevoirOffre(user, livres)
    };
}

// GET /api/auth/offres (comptes clients) -> { accepteOffresLe, refusOffresLe, desinscritMessagesLe, livre, recoitOffres }
async function lireOffres(req, res) {
    try {
        const etat = await etatOffres(req.user.id);
        if (!etat) return res.status(404).json({ message: "Utilisateur non trouvé." });
        res.set('Cache-Control', 'no-store');
        return res.status(200).json(etat);
    } catch (error) {
        console.error("Erreur lireOffres:", error);
        return res.status(500).json({ message: "Erreur lors du chargement de votre choix." });
    }
}

// PATCH /api/auth/offres { accepte } (comptes clients) : accord aux offres de l'onglet Compte. Cocher enregistre la date
// de l'accord, efface un refus et annule une désinscription des messages groupés ; décocher retire l'accord et
// enregistre le refus (plus aucune offre, même livré). Réponse : même état que GET /api/auth/offres.
async function changerOffres(req, res) {
    try {
        if (typeof req.body?.accepte !== 'boolean') return res.status(400).json({ message: "Indiquez si vous acceptez les offres." });
        const maintenant = new Date();
        const maj = req.body.accepte
            ? { accepteOffresLe: maintenant, refusOffresLe: null, desinscritMessagesLe: null }
            : { accepteOffresLe: null, refusOffresLe: maintenant };
        await User.updateOne({ _id: req.user.id, role: 'user' }, { $set: maj });
        const etat = await etatOffres(req.user.id); // null : pas un compte client, rien n'a été écrit
        if (!etat) return res.status(404).json({ message: "Utilisateur non trouvé." });
        return res.status(200).json(etat);
    } catch (error) {
        console.error("Erreur changerOffres:", error);
        return res.status(500).json({ message: "Erreur lors de l'enregistrement de votre choix." });
    }
}

// POST /api/auth/conditions/lu { version } (comptes clients) : bandeau « J'ai lu » des clients inscrits avant les
// conditions générales en cours. La version envoyée doit être celle en cours (texte affiché à jour).
async function marquerConditionsLues(req, res) {
    try {
        if (req.body?.version !== VERSION_CONDITIONS) {
            return res.status(400).json({ message: "Ces conditions ne sont plus à jour : rechargez la page." });
        }
        const conditionsLuesLe = new Date();
        const maj = await User.updateOne({ _id: req.user.id, role: 'user' }, { $set: { conditionsLuesVersion: VERSION_CONDITIONS, conditionsLuesLe } });
        if (!maj.matchedCount) return res.status(404).json({ message: "Utilisateur non trouvé." });
        return res.status(200).json({ conditionsAJour: true, conditionsLuesVersion: VERSION_CONDITIONS, conditionsLuesLe });
    } catch (error) {
        console.error("Erreur marquerConditionsLues:", error);
        return res.status(500).json({ message: "Erreur lors de l'enregistrement de votre lecture." });
    }
}

module.exports = { saveUserDetails, updateFormulePreference, lireOffres, changerOffres, marquerConditionsLues };
