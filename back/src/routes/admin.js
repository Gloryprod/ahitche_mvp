const express = require('express');
const router = express.Router();
const userC = require('../controllers/admin/UserController');
const categoryC = require('../controllers/admin/CategoryController');
const compositionRuleC = require('../controllers/admin/CompositionRuleController');
const productC = require('../controllers/admin/ProductController');
const formulaC = require('../controllers/admin/FormulaController');
const orderC = require('../controllers/admin/OrderController');
const stockC = require('../controllers/admin/StockController');
const invC = require('../controllers/admin/InventoryController');
const postC = require('../controllers/admin/PostController');
const partnerC = require('../controllers/admin/PartnerController');
const zoneC = require('../controllers/ZoneController');
const logistiqueC = require('../controllers/admin/LogistiqueController');
const financeC = require('../controllers/admin/FinanceController');
const simulateurC = require('../controllers/admin/SimulateurController');
const parametresC = require('../controllers/admin/ParametresController');
const nutritionC = require('../controllers/NutritionController');
const reperesC = require('../controllers/admin/ReperesNutritionController');
const complementC = require('../controllers/admin/ComplementController');
const mesureC = require('../controllers/admin/MesureController');
const avisC = require('../controllers/AvisController');
const ficheC = require('../controllers/FicheController');
const vipC = require('../controllers/VipController');
const equipeC = require('../controllers/admin/EquipeController');
const compteurC = require('../controllers/admin/CompteurController');
const siteC = require('../controllers/admin/SiteController');
const referentielC = require('../controllers/admin/ReferentielController');
const bonusC = require('../controllers/admin/BonusController');
const enqueteC = require('../controllers/admin/EnqueteController');
const messageC = require('../controllers/admin/MessageController');
const prospectionC = require('../controllers/admin/ProspectionController');
const { verifyToken, checkRole, acces } = require('../middlewares/auth');
const { EQUIPE, ACCES } = require('../config/roles');
const { limiteTentatives } = require('../middlewares/limiteTentatives');
const uploadC  = require('../controllers/admin/UploadController');
// Importation du middleware Multer/Cloudinary
const upload = require('../config/cloudinary');

// Toutes les routes admin exigent une session valide ET un rôle de l'équipe
router.use(verifyToken, checkRole(EQUIPE));

// Droits par section (lecture = GET, écriture = autres méthodes), voir config/roles.js
router.use(['/users', '/clients'], acces(ACCES.clients));
router.use(['/commandes', '/orders'], acces(ACCES.commandes));
router.use(['/categories', '/composition-rules', '/products', '/formulas'], acces(ACCES.donneesBase));
router.use(['/posts', '/upload'], acces(ACCES.contenus));
router.use('/complements', acces(ACCES.complements));
router.use('/mesures', acces(ACCES.mesures));
router.use(['/stock', '/inventory', '/mouvements', '/bons-commande'], acces(ACCES.stock));
router.use('/prestataires', acces(ACCES.prestataires));
router.use(['/zones', '/logistique'], acces(ACCES.logistique));
router.use('/finances', acces(ACCES.finances));
router.use('/simulateurs', acces(ACCES.simulateurs));
router.use('/nutrition', acces(ACCES.nutrition));
router.use('/parametres', acces(ACCES.parametres));
router.use('/repas', acces(ACCES.repas));
router.use('/avis', acces(ACCES.avis));
router.use('/fiches', acces(ACCES.fiches));
router.use('/vip', acces(ACCES.vip));
router.use('/equipe', acces(ACCES.equipe));
router.use('/site', acces(ACCES.site));
router.use('/referentiel', acces(ACCES.referentiel));
router.use('/bonus', acces(ACCES.bonus));
router.use('/enquete', acces(ACCES.enquete));
router.use('/messages', acces(ACCES.messages));
router.use('/prospection', acces(ACCES.prospection));

// Compteurs du menu admin (pastilles) : lecture pour toute l'équipe, aucune écriture. Ce n'est pas une section :
// chaque clé de la réponse n'est donnée qu'aux rôles qui lisent sa section (commandes, avis), voir le contrôleur.
router.get('/compteurs', acces({ lecture: EQUIPE, ecriture: [] }), compteurC.compteurs);

// Users
router.get('/users', userC.index);
// Suppression d'un compte client (aperçu : lecture des Clients ; suppression : écriture, admin). Anonymisé s'il a des commandes.
router.get('/users/:id/suppression', userC.apercuSuppression);
router.post('/users/:id/suppression', userC.supprimerCompte);
router.patch('/clients/:id/relances', userC.changerRelances); // { nePasRelancer } : case « Ne pas relancer » (admin, journalisée)

// Commandes
router.get('/commandes', userC.getOrders)
// Achat libre VIP saisi par l'équipe au nom d'un client VIP : réservé aux rôles qui écrivent dans les Commandes (admin,
// gestionnaires), y compris les deux listes du formulaire. Chemins fixes, à garder avant toute route /commandes/:id.
const saisieCommandes = (req, res, next) => (ACCES.commandes.ecriture.includes(req.user.role)
  ? next()
  : res.status(403).json({ message: 'Votre rôle ne permet pas de saisir une commande.' }));
router.get('/commandes/achat-libre/clients', saisieCommandes, orderC.clientsAchatLibre); // Clients VIP du périmètre
router.get('/commandes/achat-libre/catalogue', saisieCommandes, orderC.catalogueAchatLibre); // Prix VIP, jamais priceUnit
router.post('/commandes/achat-libre', saisieCommandes, orderC.creerAchatLibre);
router.post('/orders', orderC.createAdminOrder);
router.put('/orders/:id', orderC.updateAdminOrder);
router.patch('/orders/:id/status', orderC.updateOrderStatus);
router.patch('/orders/:id/remise', orderC.deciderRemise); // Admin seulement (contrôlé dans le contrôleur)
router.patch('/orders/:id/demandes', orderC.chiffrerDemandes); // Achat libre VIP : chiffrage ou retrait des demandes libres (écriture de la section vip, contrôlée dans le contrôleur)
router.patch('/orders/:id/paiement', orderC.changerModePaiement); // Achat libre VIP : Mobile Money ou Espèces, avant le paiement (écriture des Commandes)
router.delete('/orders/:id', orderC.deleteAdminOrder);

// Category
router.route('/categories')
  .get(categoryC.getAllCategories)
  .post(categoryC.createCategory);

router.route('/categories/:id')
  .put(categoryC.updateCategory)
  .delete(categoryC.deleteCategory);

// Règles
router.route('/composition-rules')
  .get(compositionRuleC.getAllRules)
  .post(compositionRuleC.createRule);

router.route('/composition-rules/:id')
  .put(compositionRuleC.updateRule)
  .delete(compositionRuleC.deleteRule);

// Produits
router.route('/products')
  .get(productC.getAllProducts)
  .post(productC.createProduct);

// Import du référentiel (jusqu'à 200 produits par appel, admin seulement) : 30 appels par compte en 10 minutes
router.post('/products/referentiel/import', limiteTentatives({
  nom: 'importReferentiel', minutes: 10, maxParCompte: 30, maxParIp: 60, compteDe: (req) => String(req.user?.id ?? ''), message: "Trop d'imports à la suite."
}), productC.importerReferentielProduits);
router.route('/products/:id')
  .put(productC.updateProduct)
  .delete(productC.deleteProduct);

// Fréquentation du site (mesure d'audience sans cookie)
router.get('/mesures', mesureC.resumeFrequentation);

// Compléments de la semaine (extras du catalogue affichés sur l'accueil)
router.route('/complements')
  .get(complementC.listerComplements)
  .post(complementC.creerComplement);
router.post('/complements/photo', upload.uploadPhotoProduit.single('photo'), complementC.televerserPhoto);
router.route('/complements/:id')
  .put(complementC.modifierComplement)
  .patch(complementC.modifierComplement);

// Fiches produits (publicité du bandeau de l'espace client ; sans lien avec les commandes ni le stock)
router.route('/fiches')
  .get(ficheC.listerFiches)
  .post(ficheC.creerFiche);
router.get('/fiches/produits', ficheC.produitsPourFiches); // Produits vendus proposés dans le formulaire, sans prix
router.post('/fiches/photo', upload.uploadPhotoFiche.single('photo'), ficheC.televerserPhoto);
router.route('/fiches/:id')
  .put(ficheC.modifierFiche)
  .patch(ficheC.modifierFiche)
  .delete(ficheC.supprimerFiche);

// Codes VIP et comptes VIP (achats libres au prix VIP)
router.route('/vip/codes')
  .get(vipC.listerCodes)
  .post(vipC.creerCode);
router.patch('/vip/codes/:id', vipC.modifierCode); // { actif } : désactivation ou réactivation
router.get('/vip/comptes', vipC.listerComptes);
router.post('/vip/comptes/:id/retrait', vipC.retirerVip);

// Équipe et accès : comptes de l'équipe (admin seulement ; garde-fous de l'admin principal dans le contrôleur)
router.route('/equipe')
  .get(equipeC.listerEquipe)
  .post(equipeC.creerMembre);
router.put('/equipe/:id', equipeC.modifierMembre);
router.post('/equipe/:id/mot-de-passe', equipeC.definirMotDePasse); // Provisoire, renvoyé une seule fois
router.patch('/equipe/:id/statut', equipeC.changerStatut); // { actif }
router.post('/equipe/:id/lien-reinitialisation', equipeC.envoyerLien);

// Site public : contenus du site modifiables sans code (infos pratiques, bandeau d'annonce, formules, questions fréquentes, actualités,
// photos de la frise, témoignages), chaque publication journalisée
router.post('/site/photo', upload.uploadPhotoSite.single('photo'), siteC.televerserPhoto); // Écriture (admin) : envoi seul, rien n'est publié
router.get('/site', siteC.listerContenus);
router.get('/site/:cle/versions/:id', siteC.voirVersion);
router.put('/site/:cle', siteC.publierContenu); // { valeurs }
router.post('/site/:cle/versions/:id/restaurer', siteC.restaurerVersion);

// Référentiel des packs : prix unitaires et quantités par pack (écriture admin et comptable), synthèse, historique, export
router.get('/referentiel', referentielC.obtenirReferentiel);
router.get('/referentiel/historique', referentielC.obtenirHistorique); // ?produit=<id>&limite=<n> (100 par défaut, 500 au plus)
router.get('/referentiel/export', referentielC.exporterReferentiel);
// Jusqu'à 200 produits par appel (aperçu puis enregistrement) : 60 appels par compte en 10 minutes
router.post('/referentiel/enregistrer', limiteTentatives({
  nom: 'referentielEcran', minutes: 10, maxParCompte: 60, maxParIp: 120, compteDe: (req) => String(req.user?.id ?? ''), message: "Trop d'enregistrements à la suite."
}), referentielC.enregistrerReferentiel);
router.patch('/referentiel/packs/:packType/prix', referentielC.changerPrixPack); // Prix de vente : admin seulement (contrôlé dans le contrôleur)

// Bonus des clients (produit offert, réduction, remplacement…) : information sans effet sur le prix d'une commande
router.get('/bonus', bonusC.listerBonus); // ?statut=<statut>&userId=<id>
router.get('/bonus/clients', bonusC.chercherClients); // ?q=<nom, téléphone ou e-mail> (2 caractères au moins)
router.post('/bonus', bonusC.creerBonus);
router.patch('/bonus/:id/statut', bonusC.changerStatut); // { statut, motif? }

// --- Formules / Packs ---
// Liste des packs (Formules en base) : toute l'équipe ; création : admin seulement (écriture des données de base)
router.get('/packs', formulaC.listerPacksEquipe);
router.post('/formulas', formulaC.creerPack);
router.get('/formulas/:packType', formulaC.getPackDetails);
router.get('/formulas/:packType/preparation', formulaC.getPackPreparation); // prix, produits et carte : prêt à ouvrir ?
router.patch('/formulas/:packType/price', formulaC.updateFormulaPrice);
router.patch('/formulas/:packType/cycle', formulaC.updateFormulaCycle); // cycle de relance, réglé par l'admin
router.patch('/formulas/:packType/disponibilite', formulaC.updateFormulaDisponibilite); // ouvrir à la commande (admin)
router.patch('/formulas/:packType/carte', formulaC.updateFormulaCarte); // textes de la carte du site d'un pack créé (admin)

// --- Posts / Contenus ---
router.get('/posts', postC.getPosts);
router.post('/posts', postC.createPost);
router.put('/posts/:id', postC.updatePost);
router.delete('/posts/:id', postC.deletePost);
// Route d'upload : attend un champ nommé 'image'
router.post('/upload', upload.single('image'), uploadC.uploadImage);

// Stocks
router.route('/stock/lots')
  .get(stockC.obtenirLotsStock)
  .post(stockC.enregistrerEntreeStock);
// Import groupé (jusqu'à 200 lots par appel) : 60 appels par compte en 10 minutes
router.post('/stock/lots/import', limiteTentatives({
  nom: 'importStock', minutes: 10, maxParCompte: 60, maxParIp: 120, compteDe: (req) => String(req.user?.id ?? ''), message: "Trop d'imports à la suite."
}), stockC.importerEntreesStock);

router.route('/stock/lots/:id')
  .put(stockC.modifierLotStock)
  .delete(stockC.supprimerLotStock);
router.post('/stock/lots/:id/comptage', stockC.compterLot);
router.post('/stock/lots/:id/correction', stockC.corrigerLot);
router.post('/stock/essais', stockC.enregistrerEssai);
router.get('/stock/prevision-achats', simulateurC.simulerAchats); // Besoins et achats pour N commandes, sans marge
router.post('/stock/transformations', stockC.enregistrerTransformation);

// État et Historique
router.get('/inventory/global', invC.obtenirInventaireGlobal); // ?famille=P|V|MP|EMB
router.get('/mouvements', invC.obtenirHistoriqueMouvements);

// Bons de commande fournisseurs (ancien format : items ; nouveau format : lignes de la facture d'achat)
router.post('/bons-commande', invC.creerBonCommande);
router.get('/bons-commande', invC.obtenirBonsCommande);
router.put('/bons-commande/:id', invC.modifierBonCommande);
router.delete('/bons-commande/:id', invC.supprimerBonCommande);
router.post('/bons-commande/:id/reception', invC.receptionnerBon); // Un lot par ligne reçue, en transaction

// Prestataires (fournisseurs, livreurs, autres)
router.route('/prestataires')
  .get(partnerC.listerPrestataires)
  .post(partnerC.creerPrestataire);

router.route('/prestataires/:id')
  .put(partnerC.modifierPrestataire)
  .delete(partnerC.supprimerPrestataire);

// Zones de livraison (tarif de course, priorité, activation)
router.get('/zones', zoneC.listerZonesAdmin);
router.put('/zones/:code', zoneC.modifierZone);

// Logistique : planning du jour et planification (créneau + livreur)
router.get('/logistique', logistiqueC.obtenirPlanning);
router.patch('/logistique/commandes/:id/planification', logistiqueC.planifierCommande);

// Finances : budget Next Impact, exploitation, taux USD/FCFA, journal des modifications
router.get('/finances/synthese', financeC.obtenirSynthese);
router.get('/finances/journal', financeC.obtenirJournal);
router.route('/finances/taux')
  .get(financeC.obtenirTaux)
  .post(financeC.enregistrerTaux);
router.post('/finances/lignes/import', financeC.importerLignes);
router.route('/finances/lignes')
  .get(financeC.listerLignes)
  .post(financeC.creerLigne);
router.route('/finances/lignes/:id')
  .put(financeC.modifierLigne)
  .delete(financeC.supprimerLigne);
router.get('/finances/depenses/export', financeC.exporterDepenses);
// Registres obligatoires (livre de caisse, factures, achats) et clôture mensuelle
router.get('/finances/registres/caisse', financeC.exporterLivreCaisse);
router.get('/finances/registres/factures', financeC.exporterRegistreFactures);
router.get('/finances/registres/achats', financeC.exporterRegistreAchats);
router.get('/finances/clotures', financeC.listerClotures);
router.post('/finances/clotures/:mois', financeC.changerCloture);
router.route('/finances/depenses')
  .get(financeC.listerDepenses)
  .post(financeC.creerDepense);
router.route('/finances/depenses/:id')
  .put(financeC.modifierDepense)
  .delete(financeC.supprimerDepense);
router.patch('/finances/depenses/:id/effectuer', financeC.effectuerDepense);
router.patch('/finances/depenses/:id/audit', financeC.changerValiditeAudit);
// Justificatifs en stockage privé : ajout, lien signé temporaire, suppression
router.post('/finances/depenses/:id/justificatifs', upload.uploadJustificatif.single('fichier'), financeC.ajouterJustificatif);
router.get('/finances/depenses/:id/justificatifs/:jid/lien', financeC.lienJustificatif);
router.delete('/finances/depenses/:id/justificatifs/:jid', financeC.supprimerJustificatif);

// Simulateurs (lecture seule : aucun enregistrement, aucun prix modifié)
router.get('/simulateurs/pack/:type', simulateurC.simulerPack);
router.route('/parametres')
  .get(parametresC.obtenirParametres)
  .put(parametresC.modifierParametres);

// Nutrition : clients suivis (avec leur accord), journal de suivi, menus types
router.get('/nutrition/clients', nutritionC.listerClientsSuivis);
router.get('/nutrition/clients/:userId', nutritionC.ficheClient);
router.get('/nutrition/clients/:userId/reperes', nutritionC.reperesClient); // Lot 3 : seulement si l'analyse du client est active
router.post('/nutrition/clients/:userId/suivi', nutritionC.ajouterSuivi);
// Entretiens nutritionnels (étape 2, accord du client) : scores calculés à la lecture, écritures journalisées sans réponse
router.route('/nutrition/clients/:userId/entretiens')
  .get(nutritionC.entretiensClient)
  .post(nutritionC.ouvrirEntretien); // Reprend l'entretien non validé s'il existe
router.route('/nutrition/entretiens/:id')
  .put(nutritionC.modifierEntretien)
  .delete(nutritionC.supprimerEntretien);
router.post('/nutrition/entretiens/:id/validation', nutritionC.validerEntretien);
// Seuils du score de consommation alimentaire (source obligatoire, journalisés)
router.route('/nutrition/seuils-sca')
  .get(nutritionC.obtenirSeuilsSca)
  .put(nutritionC.enregistrerSeuilsSca);
// Repères alimentaires (lot 1) : fiches nutritionnelles, repères et règles, simulation d'un foyer fictif
router.get('/nutrition/fiches', reperesC.listerFiches);
router.get('/nutrition/groupes-packs', reperesC.groupesDesPacks); // Groupes du SCA couverts par chaque pack (aucun client)
router.put('/nutrition/fiches/:produitId', reperesC.enregistrerFiche);
router.post('/nutrition/fiches/:produitId/validation', reperesC.validerFiche);
// Import Markdown des fiches (200 lignes au plus) : vérifier puis enregistrer, 60 appels par compte en 10 minutes
router.post('/nutrition/fiches/import', limiteTentatives({
  nom: 'importFichesNutrition', minutes: 10, maxParCompte: 60, maxParIp: 120, compteDe: (req) => String(req.user?.id ?? ''), message: "Trop d'imports à la suite."
}), reperesC.importerFiches);
router.route('/nutrition/reperes')
  .get(reperesC.lireReperes)
  .put(reperesC.enregistrerBrouillon);
router.post('/nutrition/reperes/publier', reperesC.publierReperes); // Admin seulement (contrôlé dans le contrôleur)
router.patch('/nutrition/reperes/ouverture', reperesC.ouvrirClients); // { ouvert } : admin seulement (contrôlé dans le contrôleur)
router.post('/nutrition/simulation', reperesC.simuler);
// Idées de repas (D-18) : section séparée, sans accès aux données des clients
router.route('/repas')
  .get(nutritionC.listerMenus)
  .post(nutritionC.creerMenu);
router.route('/repas/:id')
  .put(nutritionC.modifierMenu)
  .delete(nutritionC.supprimerMenu);
router.post('/repas/:id/decision', nutritionC.deciderMenu); // Admin seulement (contrôlé dans le contrôleur)

// Avis clients : publication ou refus motivé (admin), suppression des indésirables
router.get('/avis', avisC.listerAvis);
router.post('/avis/:id/decision', avisC.deciderAvis);
router.delete('/avis/:id', avisC.supprimerAvis);

// Enquête de satisfaction : synthèse et réponses (admin, coordinateur), suppression (admin, journalisée)
router.get('/enquete/synthese', enqueteC.synthese);
router.get('/enquete/reponses', enqueteC.listerReponses);
router.delete('/enquete/:id', enqueteC.supprimerReponse);

// Messages groupés aux clients (e-mail et file WhatsApp) ; chemins fixes avant /messages/:id
router.get('/messages/clients', messageC.listerClients); // ?zone=&commandes=avec|sans&formule=&vip=1&du=&au=&recherche=
router.get('/messages', messageC.listerEnvois);
router.post('/messages', messageC.envoyer);
router.post('/messages/desinscription/:userId', messageC.desinscrireClient); // Réponse « STOP » (pas de réinscription par l'équipe)
router.get('/messages/:id', messageC.detailEnvoi);
router.patch('/messages/:id/whatsapp/:userId', messageC.marquerWhatsapp); // { fait }

// Prospection des participants aux enquêtes (docs-internes/prospection/CONTRAT.md) ; offre, sources, import et
// suppression d'un participant : admin seulement (contrôlé dans le contrôleur)
router.get('/prospection/resume', prospectionC.resume);
router.get('/prospection/prospects', prospectionC.listerProspects); // ?statut=&source=&q=&page=
router.post('/prospection/synchroniser', limiteTentatives({
  nom: 'synchroniserProspection', minutes: 10, maxParCompte: 20, maxParIp: 40, compteDe: (req) => String(req.user?.id ?? ''), message: 'Trop de mises à jour à la suite.'
}), prospectionC.synchroniser);
router.get('/prospection/prospects/:id/message', prospectionC.message);
router.post('/prospection/prospects/:id/contacte', prospectionC.marquerContacte); // { type: 'merci' | 'offre' }
router.patch('/prospection/prospects/:id/statut', prospectionC.changerStatut); // { statut: 'interesse' | 'client' | 'a_contacter' }
router.post('/prospection/prospects/:id/refus', prospectionC.enregistrerRefus); // STOP, NON ou « ce n'est pas moi » : opposition, participant supprimé, enquête anonymisée
router.delete('/prospection/prospects/:id', prospectionC.supprimerProspect); // Effacement demandé (admin) : enquête anonymisée ; numéro importé mis en opposition
router.route('/prospection/offre')
  .get(prospectionC.lireOffre)
  .put(prospectionC.enregistrerOffre);
router.route('/prospection/sources')
  .get(prospectionC.listerSources)
  .post(prospectionC.creerSource);
router.put('/prospection/sources/:id', prospectionC.modifierSource);
// Import d'une liste collée (500 lignes au plus, simulation puis écriture) : 30 appels par compte en 10 minutes
router.post('/prospection/import', limiteTentatives({
  nom: 'importProspection', minutes: 10, maxParCompte: 30, maxParIp: 60, compteDe: (req) => String(req.user?.id ?? ''), message: "Trop d'imports à la suite."
}), prospectionC.importer); // { source, lignes: [{ prenom, telephone, besoins }], appliquer }

module.exports = router;
        