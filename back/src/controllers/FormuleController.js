const Formule = require('../models/formules');
const { calculerCompositionPack } = require('../services/compositionService');
const { TYPE_PACK } = require('../services/packService');
const { prixVitrine } = require('../services/formuleService');

async function index(req, res){

    try {
        const formules = await Formule.find({ statut: 'actif' }).sort({ bientotDisponible: 1, prixActuel: 1 }); // Formules ouvertes d'abord
        res.status(200).json(formules);
    } catch (error) {
        res.status(500).json({ message: "Erreur lors de la récupération des formules" });
    }
    
}

// GET /api/auth/formules/:slug/contenu : aperçu d'un pack avant la commande (comptes connectés). Produits et quantités
// du catalogue, la même source que la préparation (compositionService) ; le prix du catalogue n'est jamais renvoyé.
async function contenuPack(req, res) {
  try {
    const slug = String(req.params.slug || '');
    const type = slug.replace(/^ahi-/, '');
    if (!slug.startsWith('ahi-') || !TYPE_PACK.test(type)) return res.status(404).json({ message: 'Pack introuvable.' });
    const prix = (await prixVitrine([slug]))[slug];
    const composition = prix === null ? null : await calculerCompositionPack(type);
    // Pack inactif, « bientôt disponible » ou sans prix : il ne se commande pas, donc pas d'aperçu
    if (!composition) return res.status(404).json({ message: "Ce pack n'est pas ouvert à la commande." });

    res.set('Cache-Control', 'private, max-age=300');
    return res.status(200).json({
      slug,
      nom: composition.formule.nom,
      prix,
      lignes: composition.items.map(i => ({ nom: i.name, quantite: i.quantity, unite: i.unit })),
    });
  } catch (error) {
    console.error('Erreur contenuPack:', error);
    return res.status(500).json({ message: 'Le contenu du pack n’a pas pu être chargé.' });
  }
}

module.exports = { index, contenuPack };
