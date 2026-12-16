const mongoose = require('mongoose');
const { ROLES } = require('../config/roles');

const userSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true }, // Toujours en minuscules (migrerDonnees pour l'existant)
    password: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true, default: 'user' }, // client ('user') ou membre de l'équipe, voir config/roles.js
    telephone: { type: String, required: false }, // unique seulement s'il est renseigné (index plus bas)
    quartier: { type: String, required: false },
    adresse: { type: String, required: false }, // Repères (maison, rue…)
    zone: { type: String, default: null }, // Code de la zone de livraison (null : « Autre quartier »)
    lienLocalisation: { type: String, default: '' }, // Lien Google Maps ou position WhatsApp, facultatif
    formuleHabituelle: { type: String, required: false },
    // Admin principal : seul compte de l'équipe sans déconnexion après 1 h d'inactivité (services/sessionService.js).
    // Posé par scripts/createAdmin.js, ou par scripts/migrerDonnees.js sur le plus ancien admin.
    adminPrincipal: { type: Boolean, default: false },
    // Gestionnaire qui livre (D-17) : fiche livreur reliée ; il ne voit alors que les clients de ses livraisons
    livreurId: { type: mongoose.Schema.Types.ObjectId, ref: 'Partner', default: null },
    // Écran « Équipe et accès » (docs-internes/equipe/CONCEPT.md) : un compte désactivé ne se connecte plus et ses
    // sessions sont coupées ; rien n'est supprimé. Valeurs par défaut : aucun compte existant ne change.
    actif: { type: Boolean, default: true },
    derniereConnexion: { type: Date, default: null },
    motDePasseModifieLe: { type: Date, default: null },
    // Désinscription des messages groupés (e-mail et WhatsApp) : lien de l'e-mail ou réponse « STOP » enregistrée par
    // l'équipe. Les messages liés aux commandes continuent.
    desinscritMessagesLe: { type: Date, default: null },
    // Accord aux offres (case de l'inscription ou de l'onglet Compte) : date de l'accord, gardée comme preuve ; null sans accord
    accepteOffresLe: { type: Date, default: null },
    // Refus des offres (case décochée dans l'onglet Compte) : plus aucune offre, même après une livraison ; null sans refus
    refusOffresLe: { type: Date, default: null },
    // Conditions générales (config/conditions.js) : acceptées à l'inscription (case obligatoire), ou lues par un client
    // inscrit avant elles (bandeau « J'ai lu », sans blocage). Version et date gardées comme preuve.
    conditionsAccepteesVersion: { type: String, default: null },
    conditionsAccepteesLe: { type: Date, default: null },
    conditionsLuesVersion: { type: String, default: null },
    conditionsLuesLe: { type: Date, default: null },
    // Case « Ne pas relancer » de l'admin : le client sort des relances du tableau de bord
    nePasRelancer: { type: Boolean, default: false },
    nePasRelancerLe: { type: Date, default: null },
    // Version de session, recopiée dans le jeton (services/sessionService.js) : +1 coupe toutes les sessions ouvertes
    // (mot de passe ou e-mail changé, compte désactivé)
    versionSession: { type: Number, default: 0, min: 0 },
    // Statut VIP (achats libres au prix VIP) : obtenu avec un code VIP, sans fin jusqu'au retrait par l'admin
    vip: {
        actif: { type: Boolean, default: false },
        depuis: { type: Date, default: null },
        codeId: { type: mongoose.Schema.Types.ObjectId, ref: 'CodeVip', default: null },
        retireLe: { type: Date, default: null },
        retirePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    // Client supprimé depuis l'admin alors qu'il a des commandes : compte gardé sans donnée personnelle (les commandes
    // le référencent), absent des listes de clients. Voir UserController.supprimerCompte.
    supprimeLe: { type: Date, default: null },
    resetPasswordToken: {
        type: String,
        default: null
    },
    resetPasswordExpires: {
        type: Date,
        default: null
    }
}, { timestamps: true });

// Un même numéro ne peut servir qu'à un compte, mais les comptes sans téléphone (équipe, anciens clients)
// ne se bloquent plus entre eux. Remplace l'ancien index unique : voir scripts/migrerDonnees.js.
userSchema.index(
    { telephone: 1 },
    { unique: true, name: 'telephone_unique_si_renseigne', partialFilterExpression: { telephone: { $gt: '' } } }
);

module.exports = mongoose.model('User', userSchema);
