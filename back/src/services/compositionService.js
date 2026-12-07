const Product = require('../models/product');
const { TYPES_VENDUS } = require('../models/product');
const Formule = require('../models/formules');

// Calcul de la composition d'un pack à partir du catalogue (référentiel packs v4).
// Partagé par l'écran Formules, la préparation des commandes (Logistique) et les Simulateurs.
// Lecture seule : ne modifie jamais le prix de vente de la formule.
//
// Règle (décision D-14) : la quantité de chaque produit dans chaque pack est une donnée du catalogue
// (Product.quantites) et fait foi ; une quantité vide signifie que le produit est absent du pack.
// Les produits vendus (fixes P et variables V) qui ont une quantité > 0 pour ce pack en font partie ; un produit
// variable sans quantité reste un extra, ajouté à la demande. MP et EMB n'entrent jamais dans un pack.

// Types des packs : collection Formules (services/packService.js) ; un pack inconnu ou inactif n'a pas de composition
// 'ahi-equilibre' -> 'equilibre'
const { typeDepuisSlug } = require('./packService');

/**
 * @param {string} type - 'essentiel', 'equilibre', 'confort', 'reserve' ou 'fraicheur'
 * @returns {Promise<null | { formule, prixCalcule, prixManquants, itemCount, items }>} null si la formule est introuvable ou inactive
 */
async function calculerCompositionPack(type) {
  const formuleData = await Formule.findOne({ slug: `ahi-${type}`, statut: 'actif' });
  if (!formuleData) return null;

  const products = await Product.find({ deletedAt: null, type: { $in: TYPES_VENDUS } })
    .populate('category', 'name')
    .populate('compositionRule', 'name')
    .sort({ reference: 1, name: 1 });

  const items = [];
  for (const product of products) {
    const quantite = product.quantites?.[type];
    if (quantite === null || quantite === undefined || quantite <= 0) continue; // Absent du pack

    const prix = product.priceUnit; // null : prix à renseigner, le coût de la ligne reste inconnu
    items.push({
      productId: product._id,
      reference: product.reference,
      name: product.name,
      type: product.type, // « extra » : produit variable du pack
      category: product.category?.name || 'Non classé',
      regle: product.compositionRule?.name || '',
      unit: product.unit,
      priceUnit: prix,
      quantity: quantite,
      totalPrice: prix === null || prix === undefined ? null : quantite * prix,
      indisponible: product.statut === 'indisponible', // Signalé à la préparation
      commentaire: product.commentaire || ''
    });
  }

  const prixConnus = items.filter(i => i.totalPrice !== null);
  return {
    formule: formuleData,
    prixCalcule: prixConnus.reduce((s, i) => s + i.totalPrice, 0), // Coût des matières aux prix du catalogue
    prixManquants: items.length - prixConnus.length,
    itemCount: items.length,
    items
  };
}

/**
 * Synthèse coût et marge par pack (écran Référentiel et son export), même règle que calculerCompositionPack : produits
 * vendus (P et V) actifs, quantité positive, quantité × prix ; un prix manquant rend le coût incomplet. Méthode du
 * référentiel : coût réel = matières × coefficient ; prix calculé = coût réel ÷ (1 − marge cible) ; marge réelle =
 * 1 − coût réel ÷ prix de vente. Arrondi au franc à la fin seulement (comme le simulateur). Coût incomplet, pack sans
 * produit ou coefficient inconnu : coût réel, prix calculé et marge réelle vides (aucune valeur inventée).
 * @param {{ type, prix, quantites, deletedAt? }[]} produits - forme de GET /api/admin/referentiel
 * @param {{ type, nom, prixVente }[]} packs
 * @param {{ coefficient: number|null, margeCiblePct: number|null }} parametres
 * @returns {{ type, nom, prixManquants, coutMatieres, coutReel, prixCalcule, prixVente, margeReellePct }[]}
 */
function syntheseCouts(produits, packs, { coefficient, margeCiblePct }) {
  return packs.map(({ type, nom, prixVente }) => {
    const lignes = produits.filter(p => TYPES_VENDUS.includes(p.type) && !p.deletedAt && p.quantites?.[type] > 0);
    const connues = lignes.filter(p => p.prix !== null && p.prix !== undefined);
    const matieres = connues.reduce((s, p) => s + p.quantites[type] * p.prix, 0);
    const complet = lignes.length > 0 && connues.length === lignes.length;
    const cout = complet && coefficient !== null && coefficient !== undefined ? matieres * coefficient : null;
    return {
      type, nom,
      prixManquants: lignes.length - connues.length,
      coutMatieres: Math.round(matieres), // Somme des prix connus : incomplète si prixManquants > 0
      coutReel: cout === null ? null : Math.round(cout),
      prixCalcule: cout === null || margeCiblePct === null || margeCiblePct === undefined ? null : Math.round(cout / (1 - margeCiblePct / 100)),
      prixVente: prixVente ?? null,
      margeReellePct: cout === null || !prixVente ? null : Math.round((1 - cout / prixVente) * 1000) / 10
    };
  });
}

// Nombre de produits d'un pack, même règle que calculerCompositionPack (ouverture d'un pack, route « preparation »)
const nbProduitsDuPack = (type) => Product.countDocuments({ deletedAt: null, type: { $in: TYPES_VENDUS }, [`quantites.${type}`]: { $gt: 0 } });

module.exports = { typeDepuisSlug, calculerCompositionPack, syntheseCouts, nbProduitsDuPack };
