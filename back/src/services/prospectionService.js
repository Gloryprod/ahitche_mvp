const User = require('../models/user');
const { SourceProspection, OppositionProspection, CONSERVATION_MS } = require('../models/prospection');
const { jourCotonou } = require('./contenuSiteService');
const { formaterMontant } = require('./formuleService');
const { normaliserTelephone } = require('../utils/texte');

// Prospection des participants aux enquêtes (docs-internes/prospection/CONTRAT.md, sections 3 et 4), corrigée par
// l'avis de conformité du 27/12/2026 (docs-internes/conformite/AVIS-prospection-enquete-2026-12-27.md) :
// - aucun rapprochement avec les comptes clients : seulement la lecture oui / non des exclusions, rien n'en est gardé ;
// - l'offre part après un OUI noté, ou d'emblée en mode direct pour qui a accepté les offres (garde-fou unique : offrePermise) ;
// - messages construits par le serveur, ligne STOP toujours ajoutée, aucun envoi automatique (l'équipe ouvre chaque lien).

const NOM_ENQUETE = 'Enquête du site';
const ACCORD_ENQUETE = "J'accepte qu'Ahitché me recontacte au sujet de mes réponses"; // Case de la page /enquete
const VARIABLES = ['prenom', 'besoins', 'avantage', 'date_fin', 'conditions'];
// Le remerciement ne contient pas l'offre (elle part seulement après un OUI) ; l'offre est la même pour tous, sans les réponses
const INTERDITES = { merci: ['avantage', 'date_fin', 'conditions'], offre: ['besoins'] };
const LIGNE_STOP = 'Répondez STOP pour ne plus recevoir nos messages.';
const MOTIFS_EXCLUSION = {
  opposition: 'Ce numéro a répondu STOP : on ne lui écrit plus.',
  refus: "Ce numéro est celui d'un compte client qui a refusé les offres ou s'est désinscrit des messages : on ne lui écrit pas."
};
const REFUS = {
  client: 'Ce participant a déjà commandé : il ne reçoit plus de message de prospection.',
  sansOffre: "Aucune offre n'est réglée : l'admin la règle dans l'onglet Offre.",
  terminee: "L'offre est terminée : changez la date de fin.",
  merciDeja: "Le merci est déjà parti : un seul par participant. L'offre attend un OUI noté ; sans réponse, on ne relance pas.",
  offreDeja: "L'offre a déjà été envoyée à ce participant : une seule fois par numéro.",
  ouiAttendu: "L'offre part seulement après un OUI noté (« A répondu OUI »)."
};
// Formule citée dans l'enquête (libellés de la page /enquete) ; « Autre » et « Je ne sais pas » ne disent rien du besoin
const FORMULES_ENQUETE = { 'ahi-essentiel': 'Essentiel', 'ahi-equilibre': 'Équilibré', 'ahi-confort': 'Confort' };
const BESOINS_MAX = 300;

// Date d'effacement : un an après l'enquête (participant sans réponse) ou après le OUI ou la commande de la personne
const echeance = (date) => new Date(date.getTime() + CONSERVATION_MS);

// Source « Enquête du site », créée d'office au premier besoin, ni modifiable ni supprimable, accord aux offres : non
async function sourceEnquete() {
  const filtre = { type: 'enquete_site' };
  try {
    return await SourceProspection.findOneAndUpdate(filtre, { $setOnInsert: { nom: NOM_ENQUETE, texteAccord: ACCORD_ENQUETE, accordOffres: false } },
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

// Un numéro béninois s'écrit sur 8 chiffres (ancien plan) ou sur 10 avec « 01 » devant (plan de novembre 2024) : les
// deux formes désignent la même ligne. Doublons, exclusions et effacements valent pour les deux.
const formesNumero = (n) => (/^229\d{8}$/.test(n) ? [n, `22901${n.slice(3)}`] : /^22901\d{8}$/.test(n) ? [n, `229${n.slice(5)}`] : [n]);

// Numéros en opposition (STOP, NON, « ce n'est pas moi », effacement d'un import) parmi des numéros saisis sous
// n'importe quelle forme -> Set des numéros normalisés opposés, sous leurs deux formes. Lu aussi par les messages
// groupés (file WhatsApp).
async function numerosOpposes(telephones) {
  const numeros = [...new Set(telephones.map(normaliserTelephone).filter(Boolean))];
  if (!numeros.length) return new Set();
  return new Set((await OppositionProspection.find({ telephone: { $in: numeros.flatMap(formesNumero) } }).select('telephone').lean())
    .flatMap(o => formesNumero(o.telephone)));
}

// Numéros de comptes clients désinscrits des messages ou qui ont refusé les offres : un oui ou un non par numéro, rien
// d'autre n'est lu ni gardé. Les comptes gardent le numéro tel que saisi (« +229 01 97 00 00 00 », « 97000000 ») :
// un $in exact en manquerait, ils sont donc lus en une requête et normalisés ici.
// shortcut: lit les comptes clients désinscrits ou qui refusent les offres (quelques centaines au plus) ; au-delà, enregistrer un numéro normalisé indexé dans User
async function numerosRefus(numeros) {
  const voulus = new Set(numeros);
  if (!voulus.size) return new Set();
  const comptes = await User.find({ role: 'user', telephone: { $gt: '' }, $or: [{ desinscritMessagesLe: { $ne: null } }, { refusOffresLe: { $ne: null } }] })
    .select('telephone').lean();
  return new Set(comptes.flatMap(c => formesNumero(normaliserTelephone(c.telephone))).filter(n => voulus.has(n)));
}

// Exclusion de chaque numéro, en deux requêtes quel que soit leur nombre -> (numero) => 'opposition' | 'refus' | null
async function etatNumeros(numeros) {
  const [opposes, refus] = await Promise.all([numerosOpposes(numeros), numerosRefus(numeros)]);
  return (numero) => (opposes.has(numero) ? 'opposition' : refus.has(numero) ? 'refus' : null);
}

// --- Messages (section 4) ---

// Variables hors de la liste permise : « {prix} » -> ['prix']
const variablesInconnues = (texte) => [...texte.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).filter(n => !VARIABLES.includes(n));

const jourDe = (date) => date.toISOString().slice(0, 10); // « AAAA-MM-JJ »
const offreActive = (offre, maintenant = new Date()) => !!offre && jourDe(offre.dateFin) >= jourCotonou(maintenant);
const formaterAvantage = ({ type, valeur }) => (type === 'pourcentage' ? `-${valeur} %` : `-${formaterMontant(valeur)} F`);
const formaterJour = (date) => jourDe(date).split('-').reverse().join('/'); // « 31/01/2027 »

// Besoins vides : la phrase qui les cite est retirée (avis de conformité, message 1). Une phrase finit par . ! ? ou
// un retour à la ligne.
const PHRASE_BESOINS = /(?<=^|[.!?\n])[ \t]*[^.!?\n]*\{besoins\}[^.!?\n]*[.!?]?/g;

// Texte envoyé : variables remplies (un prénom vide donne « Bonjour, »), puis la ligne STOP, toujours ajoutée.
// Fonction de remplacement : un « $& » dans un prénom ou des besoins reste tel quel.
function construireMessage(modele, prospect, offre) {
  const valeurs = {
    prenom: prospect.prenom || '', besoins: prospect.besoins || '', avantage: formaterAvantage(offre.avantage),
    date_fin: formaterJour(offre.dateFin), conditions: offre.conditions || ''
  };
  let texte = valeurs.besoins ? modele : modele.replace(PHRASE_BESOINS, '');
  if (!valeurs.prenom) texte = texte.replace(/[ \t]*\{prenom\}/g, '');
  texte = texte.replace(new RegExp(`\\{(${VARIABLES.join('|')})\\}`, 'g'), (_, nom) => valeurs[nom]);
  return `${texte.trim()}\n\n${LIGNE_STOP}`;
}

// Numéro saisi sur 8 chiffres (ancien plan) : WhatsApp ne connaît plus que la forme à 10 chiffres, « 01 » devant
const lienWhatsApp = (telephone, texte) =>
  `https://wa.me/${/^229\d{8}$/.test(telephone) ? `22901${telephone.slice(3)}` : telephone}?text=${encodeURIComponent(texte)}`;

// ---------------------------------------------------------------------------------------------------------------
// GARDE-FOU DE L'OFFRE (avis de conformité du 27/12/2026, point 1 et question 5 ; décision du porteur du 28/12 : merci
// d'abord, offre dès le OUI). L'offre ne part qu'à un participant dont le OUI est noté (statut « interesse »), sauf en
// mode direct pour une personne qui a accepté les offres : seconde case de l'enquête (accordOffresLe), ou source dont
// l'admin a déclaré que l'accord couvre les offres (accordOffres). Seul endroit qui en décide (miroir :
// prochainMessage de front/src/config/prospection.ts).
// ---------------------------------------------------------------------------------------------------------------
const offrePermise = (p, offre, source) => p.statut === 'interesse'
  || (offre?.mode === 'direct' && (source?.accordOffres === true || !!p.accordOffresLe));

const dejaEnvoye = (p, type) => p.messagesEnvoyes.some(m => m.type === type);

// Envoi de ce message enregistré par l'équipe : raison du refus (409), ou null. Un seul merci et une seule offre par
// participant ; l'offre après le OUI (garde-fou). L'offre terminée n'empêche pas d'enregistrer un message déjà parti.
function refusEnregistrement(p, type, offre, source) {
  if (dejaEnvoye(p, 'offre')) return REFUS.offreDeja; // Après l'offre, plus rien : ni seconde offre, ni merci (mode changé)
  if (dejaEnvoye(p, type)) return REFUS.merciDeja;
  if (type === 'offre' && !offrePermise(p, offre, source)) return REFUS.ouiAttendu;
  return null;
}

// Message suivant d'un participant non exclu -> { type: 'merci' | 'offre' } ou { refus: message } (409)
function prochainMessage(p, offre, source, maintenant = new Date()) {
  if (p.statut === 'client') return { refus: REFUS.client };
  if (!offre) return { refus: REFUS.sansOffre };
  if (!offreActive(offre, maintenant)) return { refus: REFUS.terminee };
  const type = offrePermise(p, offre, source) ? 'offre' : 'merci';
  const refus = refusEnregistrement(p, type, offre, source);
  return refus ? { refus } : { type };
}

module.exports = {
  NOM_ENQUETE, ACCORD_ENQUETE, VARIABLES, INTERDITES, LIGNE_STOP, MOTIFS_EXCLUSION, REFUS,
  echeance, sourceEnquete, besoinsEnquete, formesNumero, numerosOpposes, etatNumeros,
  variablesInconnues, jourDe, offreActive, formaterAvantage, formaterJour, construireMessage, lienWhatsApp,
  offrePermise, refusEnregistrement, prochainMessage
};
