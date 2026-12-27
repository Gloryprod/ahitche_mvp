// Rôles de l'équipe Ahitché et droits par section du back-office.
// Référence : docs/conception-menu-admin.md (section 3, Rôles) et décision D-17.
//  - admin          : tout (le porteur est l'admin principal)
//  - gestionnaire   : commandes, stock, logistique, prestataires, compléments de la semaine, fiches produits ;
//                     ni marges ni finances (D-17), ni codes ni prix VIP.
//                     Un gestionnaire relié à une fiche livreur ne voit que les clients de ses livraisons.
//  - comptable      : finances ; le reste en lecture seule
//  - nutritionniste : nutrition, idées de repas ; les clients et le catalogue en lecture seule
//  - coordinateur   : lecture de toutes les sections de gestion et droits du comptable (finances, paramètres) :
//                     DJEGUI est coordinateur et comptable (D-17)
//  - auditeur       : lecture seule des finances et du stock, compte créé à la demande
//  Idées de repas (D-18) : rédigées par les gestionnaires et le nutritionniste, publiées par l'admin
//  Avis clients : rédigés par les clients dans leur espace, publiés (ou refusés) par l'admin
//  Codes VIP, prix VIP et chiffrage des achats libres : admin seulement, coordinateur en lecture
//  Site public (infos pratiques, bandeau d'annonce…) : publié par l'admin seulement, coordinateur en lecture
//  Enquête de satisfaction : réponses lues par l'admin et le coordinateur, supprimées par l'admin seulement
//  Messages groupés (e-mail et file WhatsApp) : envoyés par l'admin et le coordinateur
//  Prospection des participants aux enquêtes : admin et coordinateur ; offre, sources, import et suppression réservés
//  à l'admin (contrôlés dans le contrôleur)

const ROLES = ['user', 'admin', 'gestionnaire', 'comptable', 'nutritionniste', 'coordinateur', 'auditeur'];
const EQUIPE = ['admin', 'gestionnaire', 'comptable', 'nutritionniste', 'coordinateur', 'auditeur'];

// Pour chaque section : rôles autorisés en lecture (GET) et en écriture (POST, PUT, PATCH, DELETE)
const ACCES = {
  clients:       { lecture: ['admin', 'gestionnaire', 'comptable', 'nutritionniste', 'coordinateur'], ecriture: ['admin'] },
  commandes:     { lecture: ['admin', 'gestionnaire', 'comptable', 'coordinateur'], ecriture: ['admin', 'gestionnaire'] },
  // Lecture ouverte à toute l'équipe, volontairement plus large que l'écran (front/src/config/roles.ts) : l'entrée en
  // stock, les bons de commande et la création d'une commande lisent produits et composition des packs. L'écran cache
  // seulement les écrans de gestion du catalogue (Produits, Formules, Catégories, Règles) au gestionnaire et à l'auditeur.
  donneesBase:   { lecture: EQUIPE,                                                 ecriture: ['admin'] },
  contenus:      { lecture: ['admin'],                                               ecriture: ['admin'] },
  // Fréquentation du site (mesure d'audience sans cookie), affichée au tableau de bord
  mesures:       { lecture: ['admin', 'gestionnaire', 'comptable', 'coordinateur'], ecriture: [] },
  // Compléments de la semaine (extras du catalogue : photo, description, prix de vente, affichage sur le site)
  complements:   { lecture: ['admin', 'gestionnaire', 'coordinateur'],              ecriture: ['admin', 'gestionnaire'] },
  // Fiches produits (publicité de l'espace client : format, prix affiché, mention, photo), sans lien avec les commandes
  fiches:        { lecture: ['admin', 'gestionnaire', 'coordinateur'],              ecriture: ['admin', 'gestionnaire'] },
  // Codes VIP et comptes VIP ; les prix VIP se saisissent dans Produits (admin) et ne sont lus que par ces rôles
  vip:           { lecture: ['admin', 'coordinateur'],                              ecriture: ['admin'] },
  // Équipe et accès : comptes de l'équipe, mots de passe provisoires, désactivation (docs-internes/equipe/CONCEPT.md)
  equipe:        { lecture: ['admin'],                                               ecriture: ['admin'] },
  // Site public : contenus du site modifiables sans code (docs-internes/admin/CONTRAT-site-public-A.md)
  site:          { lecture: ['admin', 'coordinateur'],                              ecriture: ['admin'] },
  stock:         { lecture: ['admin', 'gestionnaire', 'comptable', 'coordinateur', 'auditeur'], ecriture: ['admin', 'gestionnaire'] },
  prestataires:  { lecture: ['admin', 'gestionnaire', 'comptable', 'coordinateur'], ecriture: ['admin', 'gestionnaire'] },
  logistique:    { lecture: ['admin', 'gestionnaire', 'comptable', 'coordinateur'], ecriture: ['admin', 'gestionnaire'] },
  finances:      { lecture: ['admin', 'comptable', 'coordinateur', 'auditeur'],     ecriture: ['admin', 'comptable', 'coordinateur'] },
  // Marges et coûts : pas les gestionnaires (D-17) ; la prévision d'achats est un calcul (POST) sans enregistrement
  simulateurs:   { lecture: ['admin', 'comptable', 'coordinateur'],                 ecriture: ['admin', 'comptable', 'coordinateur'] },
  nutrition:     { lecture: ['admin', 'nutritionniste'],                            ecriture: ['admin', 'nutritionniste'] },
  repas:         { lecture: ['admin', 'gestionnaire', 'nutritionniste', 'coordinateur'], ecriture: ['admin', 'gestionnaire', 'nutritionniste'] },
  avis:          { lecture: ['admin', 'coordinateur'],                              ecriture: ['admin'] },
  // Bonus des clients (produit offert, réduction, remplacement…) : information sans effet sur le prix d'une commande
  bonus:         { lecture: ['admin', 'coordinateur'],                              ecriture: ['admin'] },
  // Référentiel des packs : prix unitaires et quantités par pack, coût et marge par pack (pas les gestionnaires, D-17) ;
  // le prix de vente d'un pack reste à l'admin (contrôlé dans le contrôleur)
  referentiel:   { lecture: ['admin', 'comptable', 'coordinateur'],                 ecriture: ['admin', 'comptable'] },
  // Enquête de satisfaction (page publique /enquete) : synthèse et réponses ; suppression journalisée
  enquete:       { lecture: ['admin', 'coordinateur'],                              ecriture: ['admin'] },
  // Messages groupés aux clients (e-mail par Resend, file de liens WhatsApp) et désinscriptions « STOP »
  messages:      { lecture: ['admin', 'coordinateur'],                              ecriture: ['admin', 'coordinateur'] },
  // Prospection des participants aux enquêtes (docs-internes/prospection/CONTRAT.md) : contacter, statuts, mise à jour
  // depuis l'enquête ; l'offre, les sources, l'import et la suppression restent à l'admin (contrôlés dans le contrôleur)
  prospection:   { lecture: ['admin', 'coordinateur'],                              ecriture: ['admin', 'coordinateur'] },
  // Réglages des simulateurs (charges, objectifs, coefficient, marge) : journalisés (Q 10.4)
  parametres:    { lecture: ['admin', 'comptable', 'coordinateur'],                 ecriture: ['admin', 'comptable', 'coordinateur'] },
};

module.exports = { ROLES, EQUIPE, ACCES };
