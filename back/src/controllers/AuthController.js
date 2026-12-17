const User = require('../models/user');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const emailService = require('../services/emailServices');
const crypto = require('crypto');
const { OPTIONS_COOKIE, sessionValide, ouvrirSession, actualiserSession } = require('../services/sessionService');
const { echapperRegex, normaliserEmail, EMAIL_VALIDE } = require('../utils/texte');
const { VERSION_CONDITIONS } = require('../config/conditions');

// Longueur minimale d'un mot de passe (inscription et réinitialisation), même valeur dans le front
const MOT_DE_PASSE_MIN = 5;

// Compte par adresse e-mail (déjà en minuscules). Les anciens comptes enregistrés avec des majuscules, avant la
// migration des adresses (migrerDonnees), restent trouvables.
async function trouverParEmail(email) {
    return await User.findOne({ email })
        || await User.findOne({ email: { $regex: `^${echapperRegex(email)}$`, $options: 'i' } });
}

// Les jetons de réinitialisation sont stockés hachés : une fuite de la base ne permet pas de les réutiliser
function hacherJeton(jeton) {
    return crypto.createHash('sha256').update(jeton).digest('hex');
}

// Champs jamais renvoyés au navigateur par /session et /me (mot de passe, jetons, détails internes du statut VIP)
const CHAMPS_CACHES = '-password -resetPasswordToken -resetPasswordExpires -vip.codeId -vip.retirePar -__v';
// Champs du suivi des accès : lus pour vérifier la session, retirés avant la réponse
const CHAMPS_SESSION = ['actif', 'versionSession', 'derniereConnexion', 'motDePasseModifieLe'];

function versAffichage(user) {
    const objet = user.toObject();
    for (const champ of CHAMPS_SESSION) delete objet[champ];
    // Conditions générales de la version en cours acceptées (inscription) ou lues (bandeau « J'ai lu »)
    objet.conditionsAJour = objet.conditionsAccepteesVersion === VERSION_CONDITIONS || objet.conditionsLuesVersion === VERSION_CONDITIONS;
    return objet;
}

// Vérifie que chaque valeur est une chaîne non vide.
// Bloque les injections d'opérateurs MongoDB envoyées en JSON (ex : { "$ne": null }).
function sontDesChaines(...valeurs) {
    return valeurs.every(v => typeof v === 'string' && v.length > 0);
}

async function register(req, res) {
    try {
        const { password, telephone, accepteOffres } = req.body;

        if (!sontDesChaines(req.body.username, req.body.email, password) || (telephone !== undefined && typeof telephone !== 'string')
            || (accepteOffres !== undefined && typeof accepteOffres !== 'boolean')) {
            return res.status(400).json({ message: "Données d'inscription invalides." });
        }
        const username = req.body.username.trim();
        const email = normaliserEmail(req.body.email);
        if (!username) return res.status(400).json({ message: "Indiquez votre nom." });
        if (!EMAIL_VALIDE.test(email)) return res.status(400).json({ message: "Adresse e-mail invalide." });
        if (password.length < MOT_DE_PASSE_MIN) {
            return res.status(400).json({ message: `Le mot de passe doit contenir au moins ${MOT_DE_PASSE_MIN} caractères.` });
        }
        if (req.body.accepteConditions !== true) {
            return res.status(400).json({ message: "Cochez la case pour accepter les conditions générales." });
        }

        // Vérifier si l'utilisateur existe déjà (adresse ou nom, tous deux uniques)
        if (await trouverParEmail(email)) return res.status(400).json({ message: "Cet email est déjà utilisé." });
        if (await User.exists({ username })) return res.status(400).json({ message: "Ce nom est déjà utilisé : ajoutez par exemple votre prénom." });

        // Hacher le mot de passe
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Créer et sauvegarder l'utilisateur
        // Accord aux offres : case facultative, jamais cochée d'avance ; la date sert de preuve
        // Conditions générales : version et date de l'acceptation, gardées comme preuve
        const maintenant = new Date();
        const newUser = new User({
            username, email, password: hashedPassword, telephone, accepteOffresLe: accepteOffres === true ? maintenant : null,
            conditionsAccepteesVersion: VERSION_CONDITIONS, conditionsAccepteesLe: maintenant
        });
        await newUser.save();

        // Le nouveau client est connecté d'office : il n'a pas à retaper son e-mail et son mot de passe
        ouvrirSession(res, newUser);

        // Appel de la fonction
        await emailService.sendWelcomeEmail(email, username);

        res.status(201).json({ message: "Compte créé : bienvenue chez Ahitché !" });
    } catch (error) {
        res.status(500).json({ message: "Erreur serveur lors de l'inscription." });
    }
}

async function login(req, res) {
    try {
        const { password } = req.body;

        if (!sontDesChaines(req.body.email, password)) {
            return res.status(400).json({ message: "Identifiants incorrects." });
        }

        // Pas de longueur minimale ici : les mots de passe créés avant la règle des 5 caractères restent valables
        const user = await trouverParEmail(normaliserEmail(req.body.email));
        if (!user) return res.status(400).json({ message: "Identifiants incorrects." });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ message: "Identifiants incorrects." });

        // Compte désactivé (écran « Équipe et accès ») : dit seulement après un mot de passe juste, pour ne rien
        // révéler à qui essaie des adresses. Le refus compte comme un essai dans la limite de tentatives.
        if (user.actif === false) {
            return res.status(403).json({ message: "Ce compte est désactivé. Contactez l'administrateur." });
        }

        // Jeton JWT dans un cookie HttpOnly : 1 jour, ou 1 h glissante pour l'équipe (sauf l'admin principal)
        const inactivite = ouvrirSession(res, user);
        // Date de dernière connexion enregistrée sans faire attendre la réponse ; un échec n'empêche pas la connexion
        User.updateOne({ _id: user._id }, { $set: { derniereConnexion: new Date() } })
            .catch(error => console.error("Erreur enregistrement derniereConnexion:", error.message));

        // On renvoie l'utilisateur au front, MAIS SANS LE TOKEN textuel.
        // Les champs profil sont nécessaires au dashboard pour pré-remplir la fiche client.
        res.json({
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                role: user.role || 'user',
                telephone: user.telephone || '',
                quartier: user.quartier || '',
                adresse: user.adresse || '',
                formuleHabituelle: user.formuleHabituelle || ''
            },
            message: "Connexion réussie !",
            inactivite // Minutes d'inactivité avant déconnexion automatique (null : pas de limite)
        });
    } catch (error) {
        res.status(500).json({ message: "Erreur serveur lors de la connexion." });
    }
}

async function logout(req, res) {
    // Supprime le cookie contenant le token
    res.clearCookie('token', OPTIONS_COOKIE);
    res.json({ message: "Déconnexion réussie !" });
}

// GET /api/auth/session : état de la session pour l'affichage (menu « Mon espace »…).
// Répond toujours 200, avec user: null pour un visiteur : aucune erreur dans la console des pages publiques.
async function session(req, res) {
    res.set('Cache-Control', 'no-store'); // Données personnelles : aucun cache (navigateur ni proxy d'opérateur)
    const sansSession = () => res.status(200).json({ user: null });
    const token = req.cookies?.token;
    if (!token) return sansSession();

    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        // Jeton expiré ou invalide : on le retire du navigateur
        res.clearCookie('token', OPTIONS_COOKIE);
        return sansSession();
    }

    try {
        // Statut VIP : actif, depuis, retireLe seulement (le code et l'auteur du retrait restent internes)
        const user = await User.findById(decoded.id).select(CHAMPS_CACHES);
        // Compte supprimé ou désactivé, ou sessions coupées depuis (version de session) : plus de session
        if (!sessionValide(decoded, user)) {
            res.clearCookie('token', OPTIONS_COOKIE);
            return sansSession();
        }
        // Session glissante prolongée, ou réémise si la politique du compte a changé (rôle, admin principal)
        const inactivite = actualiserSession(res, decoded, user);
        return res.status(200).json({ user: versAffichage(user), inactivite });
    } catch (error) {
        console.error("Erreur session:", error);
        return res.status(500).json({ message: "Erreur serveur lors de la vérification de la session." });
    }
}

async function getUser(req, res) {
    try {
        // req.user.id vient du middleware verifyToken juste au-dessus
        const user = await User.findById(req.user.id).select(CHAMPS_CACHES);
        if (!user) return res.status(404).json({ message: "Utilisateur non trouvé." });

        res.json({ user: versAffichage(user) });
    } catch (error) {
        res.status(500).json({ message: "Erreur serveur lors de la récupération du profil." });
    }   
}

// Lien de réinitialisation (1 heure) envoyé par e-mail : mot de passe oublié, ou envoi par l'admin depuis l'écran
// « Équipe et accès ». Seul le lien contient le jeton en clair ; la base n'en garde que l'empreinte.
async function envoyerLienReinitialisation(user) {
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = hacherJeton(resetToken);
    user.resetPasswordExpires = new Date(Date.now() + 3600000); // 1 heure dans le futur
    await user.save();

    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    await emailService.sendForgotPasswordMail(user, `${baseUrl}/reset-password?token=${resetToken}`);
}

async function forgotPassword(req, res) {
    try {
    if (!sontDesChaines(req.body.email)) {
      return res.status(400).json({ message: "Adresse e-mail invalide." });
    }

    // 1. Vérifier si l'utilisateur existe
    const user = await trouverParEmail(normaliserEmail(req.body.email));
    if (!user) {
      // Sécurité : on renvoie un message générique pour éviter le "User Enumeration"
      return res.status(200).json({ 
        message: "Si ce compte existe, un lien de réinitialisation vous a été envoyé !" 
      });
    }

    await envoyerLienReinitialisation(user);

    return res.status(200).json({
      message: "Si ce mail existe, un lien de réinitialisation vous a été envoyé. Veuillez vérifier votre boîte mail !" 
    });

  } catch (error) {
    console.error("Erreur forgotPassword:", error);
    return res.status(500).json({ message: "Une erreur interne est survenue." });
  }
}

async function resetPassword(req, res) {
    try {
        const { token, password } = req.body;

        if (!sontDesChaines(token, password)) {
            return res.status(400).json({
                message: "Le lien de réinitialisation est invalide ou a expiré."
            });
        }
        if (password.length < MOT_DE_PASSE_MIN) {
            return res.status(400).json({ message: `Le mot de passe doit contenir au moins ${MOT_DE_PASSE_MIN} caractères.` });
        }

        // 1. Chercher l'utilisateur avec le jeton valide ET non expiré
        // $gt: Date.now() vérifie que la date d'expiration est supérieure à l'heure actuelle
        const user = await User.findOne({
        resetPasswordToken: hacherJeton(token),
        resetPasswordExpires: { $gt: Date.now() }
        });

        if (!user) {
        return res.status(400).json({ 
            message: "Le lien de réinitialisation est invalide ou a expiré." 
        });
        }

        // 2. Hacher le nouveau mot de passe
        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(password, salt);

        // 3. Nettoyer les jetons pour qu'ils ne soient plus réutilisables
        user.resetPasswordToken = null;
        user.resetPasswordExpires = null;
        // Nouveau mot de passe : date consignée et sessions ouvertes coupées (version de session)
        user.motDePasseModifieLe = new Date();
        user.versionSession = (user.versionSession ?? 0) + 1;

        // 4. Sauvegarder les modifications
        await user.save();

        return res.status(200).json({ 
        message: "Votre mot de passe a été réinitialisé avec succès ! Vous pouvez maintenant vous connecter." 
        });

    } catch (error) {
        console.error("Erreur resetPassword:", error);
        return res.status(500).json({ message: "Une erreur interne est survenue." });
    }
}

module.exports = { register, login, logout, session, getUser, forgotPassword, resetPassword, envoyerLienReinitialisation, MOT_DE_PASSE_MIN };
