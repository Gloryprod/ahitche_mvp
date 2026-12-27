const User = require('../models/user');
const Order = require('../models/order');
const { SourceProspection, OppositionProspection, CONSERVATION_MS } = require('../models/prospection');
const { clientsLivres } = require('./offresService');
const { jourCotonou } = require('./contenuSiteService');
const { formaterMontant } = require('./formuleService');
const { normaliserTelephone } = require('../utils/texte');

// Prospection des participants aux enquêtes (docs-internes/prospection/CONTRAT.md, sections 3 et 4) : exclusions
// appliquées par le serveur à la création d'un participant et avant chaque message, et messages WhatsApp construits
// par le serveur. Aucun envoi automatique : l'équipe ouvre chaque lien.

const NOM_ENQUETE = 'Enquête du site';
const ACCORD_ENQUETE = "J'accepte qu'Ahitché me recontacte au sujet de mes réponses"; // Case de la page /enquete
const VARIABLES = ['prenom', 'besoins', 'avantage', 'date_fin', 'conditions'];
// Le remerciement ne contient pas l'offre : en mode merci_puis_oui, elle part seulement après un OUI
const VARIABLES_OFFRE = ['avantage', 'date_fin', 'conditions'];
const LIGNE_STOP = 'Répondez STOP pour ne plus recevoir nos messages.';
const MOTIFS_EXCLUSION = {
  opposition: 'Ce numéro a répondu STOP : on ne lui écrit plus.',
  refus: "Ce numéro est celui d'un compte client qui a refusé les offres ou s'est désinscrit des messages : on ne lui écrit pas."
};
// Formule citée dans l'enquête (libellés de la page /enquete) ; « Autre » et « Je ne sais pas » ne disent rien du besoin
const FORMULES_ENQUETE = { 'ahi-essentiel': 'Essentiel', 'ahi-equilibre': 'Équilibré', 'ahi-confort': 'Confort' };
const BESOINS_MAX = 300;

// Dernière action de l'équipe sur un participant : son dossier est effacé un an plus tard (index TTL)
const datesAction = (maintenant = new Date()) => ({ derniereActionLe: maintenant, supprimerLe: new Date(maintenant.getTime() + CONSERVATION_MS) });

// Source « Enquête du site », créée d'office au premier besoin, ni modifiable ni supprimable
async function sourceEnquete() {
  const filtre = { type: 'enquete_site' };
  try {
    return await SourceProspection.findOneAndUpdate(filtre, { $setOnInsert: { nom: NOM_ENQUETE, texteAccord: ACCORD_ENQUETE } },
      { upsert: true, returnDocument: 'after', lean: true });
  } catch (error) {
    if (error.code === 11000) return SourceProspection.findOne(filtre).lean(); // Créée au même instant par une autre requête
    throw error;
  }
}

// « Formule : Confort ; En plus : Riz local, Sucre ; Souhaité : Lait en poudre » (produits peuplés : leur nom).
// La suggestion libre n'est pas copiée.
function besoinsEnquete(reponse) {
  const plus = [...reponse.produitsPlus, ...reponse.detail.filter(d => d.avis === 'plus').map(d => d.produit)]
    .filter(Boolean).map(p => p.name);
  const texte = [
    FORMULES_ENQUETE[reponse.formule] && `Formule : ${FORMULES_ENQUETE[reponse.formule]}`,
    plus.length && `En plus : ${[...new Set(plus)].join(', ')}`,
    reponse.produitSouhaite && `Souhaité : ${reponse.produitSouhaite}`
  ].filter(Boolean).join(' ; ');
  return texte.length > BESOINS_MAX ? `${texte.slice(0, BESOINS_MAX - 1)}…` : texte;
}

// --- Exclusions (section 3) ---

// Comptes clients par numéro normalisé. Les comptes gardent le numéro tel que saisi (« +229 01 97 00 00 00 »,
// « 97000000 ») : un $in exact en manquerait, ils sont donc lus en une requête et normalisés ici.
// shortcut: lit tous les comptes clients qui ont un numéro (quelques milliers au plus) ; au-delà, enregistrer un numéro normalisé indexé dans User
async function comptesParNumero(numeros) {
  const voulus = new Set(numeros);
  const parNumero = new Map();
  if (!voulus.size) return parNumero;
  const comptes = await User.find({ role: 'user', telephone: { $gt: '' } }).select('telephone desinscritMessagesLe refusOffresLe').lean();
  for (const c of comptes) {
    const n = normaliserTelephone(c.telephone);
    if (voulus.has(n)) parNumero.set(n, [...(parNumero.get(n) ?? []), c]);
  }
  return parNumero;
}

// État d'une liste de numéros en trois requêtes, quel que soit leur nombre : opposition (STOP), compte client
// désinscrit des messages ou qui a refusé les offres (exclu, compté « refus »), compte client avec une commande
// « Livrée » (dejaClient, sans exclusion : l'admin filtre).
// -> (numero) => { exclusion: 'opposition' | 'refus' | null, dejaClient, comptes }
async function etatNumeros(numeros) {
  const [opposes, parNumero] = await Promise.all([
    OppositionProspection.find({ telephone: { $in: numeros } }).select('telephone').lean(),
    comptesParNumero(numeros)
  ]);
  const opposition = new Set(opposes.map(o => o.telephone));
  const livres = await clientsLivres([...parNumero.values()].flat().map(c => c._id));
  return (numero) => {
    const comptes = parNumero.get(numero) ?? [];
    const exclusion = opposition.has(numero) ? 'opposition'
      : comptes.some(c => c.desinscritMessagesLe || c.refusOffresLe) ? 'refus' : null;
    return { exclusion, dejaClient: comptes.some(c => livres.has(String(c._id))), comptes };
  };
}

// Commandes non annulées (ni annulées ni supprimées) des comptes au même numéro, créées après le premier contact,
// en une requête -> Map(id du participant -> nombre)
async function commandesDepuisContact(prospects, etat) {
  const resultat = new Map(prospects.map(p => [String(p._id), 0]));
  const contactes = prospects.filter(p => p.contacteLe);
  const comptes = new Map(contactes.map(p => [String(p._id), etat(p.telephone).comptes.map(c => String(c._id))]));
  const ids = [...comptes.values()].flat();
  if (!ids.length) return resultat;
  const depuis = contactes.reduce((min, p) => (p.contacteLe < min ? p.contacteLe : min), contactes[0].contacteLe);
  const commandes = await Order.find({ userId: { $in: ids }, statut: { $ne: 'Annulée' }, deletedAt: null, createdAt: { $gt: depuis } })
    .select('userId createdAt').lean();
  const parCompte = new Map();
  for (const c of commandes) parCompte.set(String(c.userId), [...(parCompte.get(String(c.userId)) ?? []), c.createdAt]);
  for (const p of contactes) {
    const dates = comptes.get(String(p._id)).flatMap(u => parCompte.get(u) ?? []);
    resultat.set(String(p._id), dates.filter(d => d > p.contacteLe).length);
  }
  return resultat;
}

// --- Messages (section 4) ---

// Variables hors de la liste permise : « {prix} » -> ['prix']
const variablesInconnues = (texte) => [...texte.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).filter(n => !VARIABLES.includes(n));

const jourDe = (date) => date.toISOString().slice(0, 10); // « AAAA-MM-JJ »
const offreActive = (offre, maintenant = new Date()) => !!offre && jourDe(offre.dateFin) >= jourCotonou(maintenant);
const formaterAvantage = ({ type, valeur }) => (type === 'pourcentage' ? `-${valeur} %` : `-${formaterMontant(valeur)} F`);
const formaterJour = (date) => jourDe(date).split('-').reverse().join('/'); // « 31/01/2027 »

// Texte envoyé : variables remplies (un prénom vide donne « Bonjour, »), puis la ligne STOP, toujours ajoutée.
// Fonction de remplacement : un « $& » dans un prénom ou des besoins reste tel quel.
function construireMessage(modele, prospect, offre) {
  const valeurs = {
    prenom: prospect.prenom || '', besoins: prospect.besoins || '', avantage: formaterAvantage(offre.avantage),
    date_fin: formaterJour(offre.dateFin), conditions: offre.conditions || ''
  };
  const texte = (valeurs.prenom ? modele : modele.replace(/[ \t]*\{prenom\}/g, ''))
    .replace(new RegExp(`\\{(${VARIABLES.join('|')})\\}`, 'g'), (_, nom) => valeurs[nom]);
  return `${texte.trim()}\n\n${LIGNE_STOP}`;
}

const lienWhatsApp = (telephone, texte) => `https://wa.me/${telephone}?text=${encodeURIComponent(texte)}`;

// Message suivant d'un participant non exclu -> { type: 'merci' | 'offre' } ou { refus: message } (409).
// Mode direct : l'offre seule. Mode merci_puis_oui : le merci, puis l'offre seulement après le OUI (interesseLe).
// Une offre déjà envoyée depuis le contact ne repart qu'après une remise « à contacter ».
function prochainMessage(p, offre, maintenant = new Date()) {
  if (p.statut === 'refus') return { refus: 'Ce participant est en refus : il ne reçoit plus de message.' };
  if (p.statut === 'client') return { refus: 'Ce participant a déjà commandé : il ne reçoit plus de message de prospection.' };
  if (!offre) return { refus: "Aucune offre n'est réglée : l'admin la règle dans l'onglet Offre." };
  if (!offreActive(offre, maintenant)) return { refus: "L'offre est terminée : changez la date de fin." };
  if (p.contacteLe && p.messagesEnvoyes.some(m => m.type === 'offre' && m.le >= p.contacteLe)) {
    return { refus: "L'offre a déjà été envoyée : remettez le participant « à contacter » pour la renvoyer." };
  }
  if (offre.mode === 'direct' || p.interesseLe) return { type: 'offre' };
  if (p.statut === 'a_contacter') return { type: 'merci' };
  return { refus: "En attente du OUI : marquez « A répondu OUI » avant d'envoyer l'offre." };
}

module.exports = {
  NOM_ENQUETE, ACCORD_ENQUETE, VARIABLES, VARIABLES_OFFRE, LIGNE_STOP, MOTIFS_EXCLUSION,
  datesAction, sourceEnquete, besoinsEnquete, comptesParNumero, etatNumeros, commandesDepuisContact,
  variablesInconnues, jourDe, offreActive, formaterAvantage, formaterJour, construireMessage, lienWhatsApp, prochainMessage
};
