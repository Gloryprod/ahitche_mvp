const mongoose = require('mongoose');
const ContenuSite = require('../../models/contenuSite');
const { NB_VERSIONS } = require('../../models/contenuSite');
const User = require('../../models/user');
const { CLES, contenu, egal, refusPhoto, cartesAutomatiques, detailsPacks } = require('../../services/contenuSiteService');
const { prixVitrine } = require('../../services/formuleService');
const { listerPacks } = require('../../services/packService');
const { journaliser } = require('../../services/journalService');

// Écran « Site public » (docs-internes/admin/CONTRAT-site-public-A.md à -D.md), section « site » : lecture admin et
// coordinateur, écriture (publication, retour à une version) admin seulement, contrôlée par acces() dans routes/admin.js.
// Chaque publication remplace les valeurs, s'ajoute en tête des versions (10 au plus) et est journalisée
// (entité « Site public »). Validation propre à chaque contenu : services/contenuSiteService.js.

// Contenu tel que renvoyé à l'écran : valeurs publiées et liste des versions, sans leurs valeurs
const versEcran = (doc) => (doc ? {
  valeurs: doc.valeurs,
  updatedAt: doc.updatedAt,
  versions: (doc.versions || []).map(v => ({ _id: v._id, publieLe: v.publieLe, publiePar: { nom: v.publiePar?.nom || '' } }))
} : null);
const SANS_VALEURS_DES_VERSIONS = { 'versions.valeurs': 0, 'versions.publiePar.id': 0 };

// Date d'une version pour le journal, à l'heure de Cotonou : « 02/11/2026 14:05 »
const dateVersion = (d) => new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Porto-Novo', dateStyle: 'short', timeStyle: 'short' });

// Clé de l'adresse ; envoie le 404 et renvoie null si elle est inconnue
function definition(req, res) {
  const def = contenu(req.params.cle);
  if (!def) res.status(404).json({ message: 'Contenu du site inconnu.' });
  return def;
}

/**
 * Publie des valeurs déjà validées : remplace les valeurs, ajoute la version en tête (10 au plus), journalise.
 * `contexte` : données lues par def.charger() pour la validation, reprises par la phrase du journal.
 * @returns {Promise<{ inchange: true, doc } | { doc }>}
 */
async function publier(req, cle, def, valeurs, contexte, versionRestauree = null) {
  const avant = await ContenuSite.findOne({ cle }).select('valeurs').lean();
  if (avant && egal(avant.valeurs, valeurs)) {
    return { inchange: true, doc: await ContenuSite.findOne({ cle }).select(SANS_VALEURS_DES_VERSIONS).lean() };
  }

  const auteur = await User.findById(req.user.id).select('username').lean();
  const version = {
    _id: new mongoose.Types.ObjectId(), valeurs, publieLe: new Date(),
    publiePar: { id: req.user.id, nom: auteur?.username || '' }
  };
  const ecrire = () => ContenuSite.findOneAndUpdate(
    { cle },
    { $set: { valeurs }, $push: { versions: { $each: [version], $position: 0, $slice: NB_VERSIONS } } },
    { upsert: true, returnDocument: 'after', runValidators: true, projection: SANS_VALEURS_DES_VERSIONS }
  ).lean();
  let doc;
  try {
    doc = await ecrire();
  } catch (error) {
    if (error?.code !== 11000) throw error;
    doc = await ecrire(); // Deux premières publications simultanées : la seconde met à jour le document créé par la première
  }

  const resume = def.resumer(avant?.valeurs ?? null, valeurs, contexte)
    + (versionRestauree ? ` (retour à la version du ${dateVersion(versionRestauree.publieLe)})` : '');
  await journaliser(req, {
    action: avant ? 'Modification' : 'Création', entite: 'Site public', entiteId: cle, resume,
    avant: avant?.valeurs ?? null, apres: valeurs
  });
  return { doc };
}

// GET /api/admin/site -> { contenus: { infos: { valeurs, updatedAt, versions: [{ _id, publieLe, publiePar: { nom } }] } | null, bandeau: …, formules: …,
//   faq: … (toutes les questions, masquées comprises), actualites: …, photos: …, temoignages: … (tous, avec accordLe et visible) },
//   prix: { [slug]: number | null } (prix de vente de la vitrine, en lecture : il se modifie dans « Formules et prix »),
//   cartesAuto: { [slug]: { carte: <carte> | null, manquants: string[] } } } (packs ouverts à la commande sans entrée
//   publiée : carte automatique servie au site, valeur par défaut de l'onglet ; null si un texte manque, voir manquants)
async function listerContenus(req, res) {
  try {
    const [docs, prix, packs] = await Promise.all([
      ContenuSite.find({ cle: { $in: CLES } }).select(SANS_VALEURS_DES_VERSIONS).lean(),
      // Prix de chaque pack : l'aperçu d'une carte de pack créé l'affiche aussi
      listerPacks().then(packs => prixVitrine(packs.map(p => p.slug))),
      detailsPacks(),
    ]);
    const contenus = Object.fromEntries(CLES.map(cle => [cle, versEcran(docs.find(d => d.cle === cle))]));
    // Publication relue comme le fait le site (illisible : rien de publié)
    const formules = contenus.formules ? (contenu('formules').valider(contenus.formules.valeurs).valeurs ?? null) : null;
    return res.status(200).json({ contenus, prix, cartesAuto: cartesAutomatiques(formules, packs) });
  } catch (error) {
    console.error("Erreur listerContenus:", error);
    return res.status(500).json({ message: "Erreur lors du chargement des contenus du site." });
  }
}

// GET /api/admin/site/:cle/versions/:id -> { valeurs, publieLe, publiePar: { nom } }
async function voirVersion(req, res) {
  try {
    if (!definition(req, res)) return;
    const version = mongoose.isValidObjectId(req.params.id)
      ? (await ContenuSite.findOne({ cle: req.params.cle }, { versions: { $elemMatch: { _id: req.params.id } } }).lean())?.versions?.[0]
      : null;
    if (!version) return res.status(404).json({ message: 'Version introuvable.' });
    return res.status(200).json({ valeurs: version.valeurs, publieLe: version.publieLe, publiePar: { nom: version.publiePar?.nom || '' } });
  } catch (error) {
    console.error("Erreur voirVersion:", error);
    return res.status(500).json({ message: "Erreur lors du chargement de la version." });
  }
}

// PUT /api/admin/site/:cle  { valeurs } -> { message, contenu }
async function publierContenu(req, res) {
  try {
    const def = definition(req, res);
    if (!def) return;
    const contexte = def.charger ? await def.charger() : undefined; // Ex. packs de la base, pour les formules
    const { valeurs, erreur } = def.valider(req.body?.valeurs, contexte);
    if (erreur) return res.status(400).json({ message: erreur });

    const { inchange, doc } = await publier(req, req.params.cle, def, valeurs, contexte);
    return res.status(200).json({
      message: inchange ? "Aucun changement : rien n'a été publié." : 'Publication enregistrée : le site est à jour.',
      contenu: versEcran(doc)
    });
  } catch (error) {
    console.error("Erreur publierContenu:", error);
    return res.status(500).json({ message: "Erreur lors de la publication." });
  }
}

// POST /api/admin/site/:cle/versions/:id/restaurer -> { message, contenu } : republie les valeurs de cette version
// comme une nouvelle publication (les règles actuelles s'appliquent)
async function restaurerVersion(req, res) {
  try {
    const def = definition(req, res);
    if (!def) return;
    const version = mongoose.isValidObjectId(req.params.id)
      ? (await ContenuSite.findOne({ cle: req.params.cle }, { versions: { $elemMatch: { _id: req.params.id } } }).lean())?.versions?.[0]
      : null;
    if (!version) return res.status(404).json({ message: 'Version introuvable.' });
    const contexte = def.charger ? await def.charger() : undefined;
    const { valeurs, erreur } = def.valider(version.valeurs, contexte);
    if (erreur) return res.status(400).json({ message: `Cette version ne respecte plus les règles actuelles : ${erreur}` });

    const { inchange, doc } = await publier(req, req.params.cle, def, valeurs, contexte, version);
    return res.status(200).json({
      message: inchange ? "Cette version est déjà celle du site : rien n'a été publié." : 'Version rétablie : le site est à jour.',
      contenu: versEcran(doc)
    });
  } catch (error) {
    console.error("Erreur restaurerVersion:", error);
    return res.status(500).json({ message: "Erreur lors du retour à cette version." });
  }
}

// POST /api/admin/site/photo : champ « photo » (JPEG, PNG ou WebP, 5 Mo au plus, réduite dans le navigateur avant l'envoi,
// ramenée à 1600 px par Cloudinary, dossier « site ») -> { url, publicId }. L'envoi seul ne publie rien : la photo n'apparaît
// sur le site qu'avec la publication des photos de la frise (PUT /api/admin/site/photos). Les photos remplacées restent
// dans Cloudinary, pour que « Revenir à cette version » fonctionne. Erreurs de téléversement : gestionnaire de back/index.js.
async function televerserPhoto(req, res) {
  if (!req.file) return res.status(400).json({ message: 'Photo manquante ou format non accepté (JPEG, PNG ou WebP).' });
  const { path: url, filename: publicId } = req.file;
  // Réponse de Cloudinary contrôlée comme une publication : une photo envoyée ici doit pouvoir être publiée
  const motif = refusPhoto(url, publicId);
  if (motif) {
    console.error('Erreur televerserPhoto (site) : réponse de Cloudinary inattendue :', motif, { url, publicId });
    return res.status(502).json({ message: "La photo a été envoyée mais son adresse n'est pas reconnue. Prévenez l'équipe technique." });
  }
  return res.status(200).json({ url, publicId });
}

module.exports = { listerContenus, voirVersion, publierContenu, restaurerVersion, televerserPhoto };
