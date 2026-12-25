const express = require('express');
const router = express.Router();
const { verifyToken, checkRole } = require('../middlewares/auth');
const authC  = require('../controllers/AuthController');
const userC = require('../controllers/UserController');
const formuleC = require('../controllers/FormuleController');
const orderC = require('../controllers/OrderController');
const nutritionC = require('../controllers/NutritionController');
const avisC = require('../controllers/AvisController');
const ficheC = require('../controllers/FicheController');
const vipC = require('../controllers/VipController');
const bonusC = require('../controllers/admin/BonusController');
const { limiteTentatives } = require('../middlewares/limiteTentatives');

// Force brute : 5 échecs de connexion par compte en 15 minutes, 30 par adresse IP ;
// mot de passe oublié : 3 demandes par compte et 10 par IP en 1 heure ; inscription et réinitialisation : 10 par IP en 1 heure
const limiteConnexion = limiteTentatives({ nom: 'connexion', minutes: 15, maxParCompte: 5, maxParIp: 30, echecsSeulement: true });
const limiteOubli = limiteTentatives({ nom: 'oubli', minutes: 60, maxParCompte: 3, maxParIp: 10 });
const limiteInscription = limiteTentatives({ nom: 'inscription', minutes: 60, maxParCompte: 0, maxParIp: 10 });
const limiteReinitialisation = limiteTentatives({ nom: 'reinitialisation', minutes: 60, maxParCompte: 0, maxParIp: 10 });
// Commandes de l'espace client : contre l'envoi en masse (compte piraté, script), 10 par heure et par compte
const limiteCommandes = limiteTentatives({
  nom: 'commande', minutes: 60, maxParCompte: 10, maxParIp: 30,
  compteDe: (req) => (req.user?.id ? String(req.user.id) : ''),
  message: 'Trop de commandes envoyées en peu de temps. Contactez-nous sur WhatsApp si besoin.'
});
// Avis clients : 10 envois par heure et par compte
const limiteAvis = limiteTentatives({
  nom: 'avis', minutes: 60, maxParCompte: 10, maxParIp: 30,
  compteDe: (req) => (req.user?.id ? String(req.user.id) : ''),
  message: 'Trop d\'envois en peu de temps.'
});
// Codes VIP (force brute) : 5 codes refusés par heure et par compte, 30 par adresse IP ; un code accepté remet
// le compteur du compte à zéro
const limiteCodeVip = limiteTentatives({
  nom: 'code-vip', minutes: 60, maxParCompte: 5, maxParIp: 30, echecsSeulement: true,
  compteDe: (req) => (req.user?.id ? String(req.user.id) : ''),
  message: 'Trop de codes refusés : vérifiez votre code ou écrivez-nous sur WhatsApp.'
});
// Entretiens nutritionnels : 60 enregistrements par compte en 10 minutes, 120 par adresse IP (les retraits et
// suppressions ne sont jamais limités)
const limiteEntretiens = limiteTentatives({
  nom: 'entretiens', minutes: 10, maxParCompte: 60, maxParIp: 120,
  compteDe: (req) => (req.user?.id ? String(req.user.id) : ''),
  message: "Trop d'enregistrements en peu de temps."
});

// Authentification
router.post('/register', limiteInscription, authC.register);
router.post('/login', limiteConnexion, authC.login);
router.post('/logout', authC.logout);
router.post('/forgot-password', limiteOubli, authC.forgotPassword);
router.post('/reset-password', limiteReinitialisation, authC.resetPassword);

// Profil
router.get('/session', authC.session); // Toujours 200 (visiteur : user null)
router.get('/me', verifyToken, authC.getUser);
router.post('/user/delivery-info', verifyToken, userC.saveUserDetails);
router.route('/offres')
  .get(verifyToken, checkRole(['user']), userC.lireOffres) // État : accord, refus, désinscription, livré, reçoit les offres
  .patch(verifyToken, checkRole(['user']), userC.changerOffres); // { accepte } : accord aux offres (onglet Compte)
router.post('/conditions/lu', verifyToken, checkRole(['user']), userC.marquerConditionsLues); // { version } : bandeau « J'ai lu »

// Formules
router.get('/formules', verifyToken, formuleC.index);
router.put('/user/preference-formule', verifyToken, userC.updateFormulePreference);

// Commandes 
router.post('/save/orders', verifyToken, limiteCommandes, orderC.saveOrder);
router.get('/my-orders', verifyToken, orderC.index);
router.delete('/delete/order/:id', verifyToken, orderC.deleteOrder);
// Après la commande : contenu du pack, puis changement de pack ou compléments de la semaine tant qu'elle est « En attente »
router.get('/orders/:id/contenu', verifyToken, orderC.contenuCommande);
router.put('/orders/:id', verifyToken, limiteCommandes, orderC.modifierCommande);

// Suivi alimentaire (questionnaire, recommandations, menus ; suppression à la demande)
router.route('/nutrition')
  .get(verifyToken, nutritionC.monSuivi)
  .put(verifyToken, nutritionC.enregistrerProfil)
  .delete(verifyToken, nutritionC.supprimerMonSuivi);
// Analyse des livraisons (repères alimentaires, lot 2) : comptes clients seulement, après l'ouverture par l'admin
router.route('/nutrition/analyse')
  .post(verifyToken, checkRole(['user']), nutritionC.activerAnalyse)
  .patch(verifyToken, checkRole(['user']), nutritionC.modifierAnalyse)
  .delete(verifyToken, checkRole(['user']), nutritionC.desactiverAnalyse);
router.get('/nutrition/reperes', verifyToken, checkRole(['user']), nutritionC.mesReperes); // 90 derniers jours
router.get('/nutrition/historique', verifyToken, checkRole(['user']), nutritionC.monHistorique); // 6 mois civils
// Objectif du mois (lot 3) : un des objectifs publiés (liste fermée), analyse active
router.route('/nutrition/objectif')
  .put(verifyToken, checkRole(['user']), nutritionC.choisirObjectif)
  .delete(verifyToken, checkRole(['user']), nutritionC.retirerObjectif);
// Entretiens nutritionnels (étape 2) : accord distinct et révocable (son retrait efface les entretiens)
router.route('/nutrition/entretiens/accord')
  .post(verifyToken, checkRole(['user']), limiteEntretiens, nutritionC.accepterEntretiens)
  .delete(verifyToken, checkRole(['user']), nutritionC.retirerAccordEntretiens);
// Réponses du client seulement (jamais un score) ; un entretien non validé à la fois, accord obligatoire pour écrire
router.get('/nutrition/entretiens', verifyToken, checkRole(['user']), nutritionC.mesEntretiens);
router.route('/nutrition/entretiens/en-cours')
  .put(verifyToken, checkRole(['user']), limiteEntretiens, nutritionC.enregistrerMonEntretien)
  .delete(verifyToken, checkRole(['user']), nutritionC.supprimerMonEntretien);

// Mon avis (publié sur l'accueil après validation de l'admin ; un avis par client)
router.route('/avis')
  .get(verifyToken, avisC.monAvis)
  .put(verifyToken, limiteAvis, avisC.enregistrerAvis)
  .delete(verifyToken, avisC.supprimerMonAvis);

// Fiches produits (bandeau publicitaire de l'espace client)
router.get('/fiches', verifyToken, ficheC.fichesPubliees);

// VIP : saisie d'un code, catalogue au prix VIP et achat libre (même limite que les autres commandes)
router.post('/vip/code', verifyToken, limiteCodeVip, vipC.utiliserCode);
router.get('/vip/catalogue', verifyToken, vipC.catalogueVip);
router.post('/vip/commande', verifyToken, limiteCommandes, orderC.saveAchatLibre);

// Mes bonus (saisis par l'admin ; sans les annulés)
router.get('/bonus', verifyToken, bonusC.mesBonus);

module.exports = router;
        