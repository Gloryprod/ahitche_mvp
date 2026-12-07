const mongoose = require('mongoose');
const Product = require('../../models/product');
const Formule = require('../../models/formules');
const Parametres = require('../../models/parametres');
const AuditLog = require('../../models/auditLog');
const { listerPacks } = require('../../services/packService');
const { syntheseCouts } = require('../../services/compositionService');
const { importerReferentiel } = require('../../services/referentielService');
const { annulerTransaction } = require('../../services/transactionService');
const { masquerPrixVip } = require('../../services/journalService');
const { ecrireCsv, nombreCsv } = require('../../utils/csv');
const { ACCES } = require('../../config/roles');
const { changerPrixFormule } = require('./FormulaController');

// Écran Référentiel (section « referentiel » : lecture admin, comptable, coordinateur ; écriture admin, comptable) :
// prix unitaires et quantités par pack des produits vendus, synthèse coût et marge par pack, historique, export.
// L'enregistrement passe par l'import du référentiel en mode écran (services/referentielService.js) : aperçu ligne
// par ligne, tout ou rien, journal ; seuls le prix, l'unité (avec conversion du stock, des quantités non envoyées et de
// la fiche nutritionnelle) et les quantités changent. Le prix de vente d'un pack : admin seul.

const MAX_LIGNES = 200;
const ENTITES_HISTORIQUE = ['Produit', 'Prix formule', 'Formule'];
const LIBELLES_TYPE = { 'base fixe': 'Fixe', extra: 'Variable' };
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nombreOuVide = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);

// Packs (avec prix de vente), produits vendus (P et V) et paramètres de la méthode, dans la forme de GET /referentiel
async function chargerReferentiel() {
  const [packs, formules, produits, parametres] = await Promise.all([
    listerPacks(),
    Formule.find({}).select('slug prixActuel prixCommercial').lean(),
    Product.find({ deletedAt: null, type: { $in: Product.TYPES_VENDUS } }).populate('category', 'name').sort({ reference: 1, name: 1 }).lean(),
    Parametres.obtenir()
  ]);
  const prixVente = new Map(formules.map(f => [f.slug, f.prixCommercial ?? f.prixActuel ?? null]));
  return {
    packs: packs.map(p => ({ ...p, prixVente: prixVente.get(p.slug) ?? null })),
    produits: produits.map(p => ({
      id: String(p._id), reference: p.reference ?? null, nom: p.name, type: p.type, unite: p.unit, prix: p.priceUnit ?? null,
      quantites: Object.fromEntries(packs.map(k => [k.type, p.quantites?.[k.type] ?? null])),
      statut: p.statut, categorie: p.category?.name ?? null
    })),
    parametres: { coefficient: parametres.coefficient(), margeCiblePct: parametres.margeCiblePct ?? null }
  };
}

// GET /api/admin/referentiel
async function obtenirReferentiel(req, res) {
  try {
    return res.status(200).json(await chargerReferentiel());
  } catch (error) {
    console.error('Erreur obtenirReferentiel:', error);
    return res.status(500).json({ message: 'Erreur lors du chargement du référentiel.' });
  }
}

// Corps de l'enregistrement -> tableau du référentiel (texte « ; ») lu par importerReferentiel ; rien n'est passé tel
// quel à Mongo. Prix absent ou vide : prix actuel gardé ; quantité absente : « = » (gardée, ou convertie si l'unité
// change), pour un produit fixe comme pour un variable ; null : « — » (hors pack). Unité absente ou null : unité
// actuelle gardée ; conversion : nouvelles unités dans une ancienne (règles du service : exigée si l'unité change
// vraiment, avec le prix de la nouvelle unité).
function lireCorps(corps, types) {
  const { lignes, appliquer } = corps ?? {};
  if (!Array.isArray(lignes) || !lignes.length || lignes.length > MAX_LIGNES) return { erreur: `Envoyez de 1 à ${MAX_LIGNES} lignes.` };
  if (typeof appliquer !== 'boolean') return { erreur: '« appliquer » doit valoir true ou false.' };
  const tableau = [['reference', 'produit', 'prix_unitaire_fcfa', 'unite', 'conversion', ...types.map(t => `quantite_${t}`)]];
  for (const [i, l] of lignes.entries()) {
    const n = `Ligne ${i + 1}`;
    if (!objetSimple(l)) return { erreur: `${n} : objet attendu.` };
    if (typeof l.reference !== 'string' || !l.reference.trim() || l.reference.length > 20) return { erreur: `${n} : référence attendue (20 caractères au plus).` };
    if (typeof l.produit !== 'string' || !l.produit.trim() || l.produit.length > 120) return { erreur: `${n} : nom du produit attendu (120 caractères au plus).` };
    if (l.prix !== undefined && !nombreOuVide(l.prix)) return { erreur: `${n} : prix invalide (nombre positif ou vide).` };
    // Espaces, tabulations et caractères de contrôle ramenés à une espace
    const unite = typeof l.unite === 'string' ? l.unite.replace(/[\p{Cc}\s]+/gu, ' ').trim() : l.unite;
    if (unite !== undefined && unite !== null && (typeof unite !== 'string' || !unite || unite.length > 40)) return { erreur: `${n} : unité invalide (1 à 40 caractères).` };
    const conversion = l.conversion ?? null;
    if (conversion !== null && !(typeof conversion === 'number' && Number.isFinite(conversion) && conversion > 0 && conversion <= 1000)) {
      return { erreur: `${n} : conversion invalide (nombre de nouvelles unités dans une ancienne, plus de 0 et 1 000 au plus).` };
    }
    if (l.quantites !== undefined && !objetSimple(l.quantites)) return { erreur: `${n} : quantités invalides.` };
    const quantites = l.quantites ?? {};
    const inconnu = Object.keys(quantites).find(k => !types.includes(k));
    if (inconnu !== undefined) return { erreur: `${n} : pack inconnu « ${inconnu.slice(0, 20)} ».` };
    if (!Object.values(quantites).every(nombreOuVide)) return { erreur: `${n} : quantité invalide (nombre positif ou vide).` };
    tableau.push([l.reference, l.produit, l.prix ?? '', unite ?? '', conversion ?? '', ...types.map(t => (
      !Object.hasOwn(quantites, t) ? '=' : quantites[t] === null ? '—' : quantites[t]
    ))]);
  }
  return { texte: ecrireCsv(tableau) };
}

// POST /api/admin/referentiel/enregistrer { lignes, appliquer } : même réponse que l'import du référentiel
async function enregistrerReferentiel(req, res) {
  let session = null;
  try {
    const lu = lireCorps(req.body, (await listerPacks()).map(p => p.type));
    if (lu.erreur) return res.status(400).json({ message: lu.erreur });
    session = await mongoose.startSession();
    const { statut, corps } = await importerReferentiel(req, lu.texte, req.body.appliquer, session, { ecran: true });
    // Une conversion d'unité cite le prix VIP : masqué pour les rôles hors section « vip » (comptable)
    if (!corps.lignes || ACCES.vip.lecture.includes(req.user.role)) return res.status(statut).json(corps);
    const lignes = corps.lignes.map(l => ({ ...l, changements: l.changements.map(texte => masquerPrixVip({ resume: texte }).resume) }));
    return res.status(statut).json({ ...corps, lignes });
  } catch (error) {
    await annulerTransaction(session);
    // Sans le message de l'erreur, qui peut citer une valeur saisie (prix)
    console.error('Erreur enregistrerReferentiel:', error.name, error.code ?? '', (error.stack || '').split('\n').slice(1, 4).join(' | '));
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du référentiel." });
  } finally {
    session?.endSession();
  }
}

// PATCH /api/admin/referentiel/packs/:packType/prix { prix } : prix de vente (prix commercial), admin seulement ;
// même logique et même journal que l'écran Formules
async function changerPrixPack(req, res) {
  if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin peut changer le prix de vente d'un pack." });
  return changerPrixFormule(req, res, req.body?.prix);
}

// GET /api/admin/referentiel/historique?produit=<id>&limite=<n> : journal des produits, prix et formules, du plus récent
// au plus ancien ; prix VIP masqués pour les rôles qui ne lisent pas la section « vip » (comme le journal des finances)
async function obtenirHistorique(req, res) {
  try {
    const { produit, limite } = req.query;
    if (produit !== undefined && (typeof produit !== 'string' || !/^[a-f0-9]{24}$/i.test(produit))) {
      return res.status(400).json({ message: 'Produit invalide.' });
    }
    const n = limite === undefined ? 100 : typeof limite === 'string' ? Number(limite) : NaN;
    if (!Number.isInteger(n) || n < 1) return res.status(400).json({ message: 'Limite invalide : nombre entier de 1 à 500.' });
    const filtre = produit ? { entite: 'Produit', entiteId: produit } : { entite: { $in: ENTITES_HISTORIQUE } };
    const entrees = await AuditLog.find(filtre).populate('utilisateur', 'username').sort({ createdAt: -1, _id: -1 }).limit(Math.min(n, 500)).lean();
    const voitPrixVip = ACCES.vip.lecture.includes(req.user.role);
    return res.status(200).json({
      entrees: entrees.map(e => (voitPrixVip ? e : masquerPrixVip(e))).map(e => ({
        id: String(e._id), date: e.createdAt, auteur: e.utilisateur?.username ?? null, action: e.action, entite: e.entite, resume: e.resume
      }))
    });
  } catch (error) {
    console.error('Erreur obtenirHistorique:', error);
    return res.status(500).json({ message: "Erreur lors du chargement de l'historique." });
  }
}

// GET /api/admin/referentiel/export : CSV pour Excel (« ; », BOM) : produits, ligne vide, synthèse par pack
async function exporterReferentiel(req, res) {
  try {
    const { packs, produits, parametres } = await chargerReferentiel();
    const lignes = [
      ['Référence', 'Produit', 'Type', 'Unité', 'Prix unitaire (FCFA)', ...packs.map(p => p.nom)],
      ...produits.map(p => [p.reference, p.nom, LIBELLES_TYPE[p.type], p.unite, nombreCsv(p.prix), ...packs.map(k => nombreCsv(p.quantites[k.type]))]),
      [],
      ['Pack', 'Coût des matières (FCFA)', 'Prix manquants', 'Coût réel (FCFA)', 'Prix calculé à la marge cible (FCFA)', 'Prix de vente (FCFA)', 'Marge réelle (%)'],
      ...syntheseCouts(produits, packs, parametres).map(s => [
        s.nom, ...[s.coutMatieres, s.prixManquants, s.coutReel, s.prixCalcule, s.prixVente, s.margeReellePct].map(nombreCsv)
      ])
    ];
    const jour = new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10); // Date de Cotonou (UTC+1)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="referentiel-${jour}.csv"`);
    return res.status(200).send(ecrireCsv(lignes));
  } catch (error) {
    console.error('Erreur exporterReferentiel:', error);
    return res.status(500).json({ message: "Erreur lors de l'export du référentiel." });
  }
}

module.exports = { obtenirReferentiel, enregistrerReferentiel, changerPrixPack, obtenirHistorique, exporterReferentiel };
