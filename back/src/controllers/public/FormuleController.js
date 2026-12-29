const { calculerCompositionPack } = require('../../services/compositionService');
const { listerPacks } = require('../../services/packService');
const Parametres = require('../../models/parametres');
const { valeurEstimeeAffichee } = require('../../services/contenuSiteService');
const { lirePublies } = require('./SiteController');

// Valeur estimée de chaque pack, affichée en prix barré sur l'accueil (D-03) :
// matières aux prix du catalogue × coefficient opérationnel (1,23 dans le référentiel v4).
// Aucune valeur de repli : sans coefficient ou avec un prix manquant, la valeur reste vide (rien n'est barré).
// Carte réglée « valeur estimée masquée » dans « Site public », ou carte automatique (non relue) : vide aussi, la valeur
// ne sort pas du serveur.

// GET /api/public/formules/valeurs -> { "ahi-essentiel": 17786, ... }
async function valeursEstimees(req, res) {
  try {
    const [parametres, { formules }] = await Promise.all([Parametres.obtenir(), lirePublies(['formules'])]);
    const coefficient = parametres.coefficient();
    const valeurs = {};
    // Packs actifs seulement (un pack créé puis désactivé n'est pas exposé)
    for (const { type } of (await listerPacks()).filter(p => p.statut === 'actif')) {
      const composition = await calculerCompositionPack(type);
      if (!composition) continue;
      const complete = composition.itemCount > 0 && composition.prixManquants === 0;
      const affichee = valeurEstimeeAffichee(formules, composition.formule.slug);
      valeurs[composition.formule.slug] = coefficient !== null && complete && affichee ? Math.round(composition.prixCalcule * coefficient) : null;
    }
    res.set('Cache-Control', 'public, max-age=300'); // Mobile : une petite réponse, gardée 5 minutes
    return res.status(200).json(valeurs);
  } catch (error) {
    console.error("Erreur valeursEstimees:", error);
    return res.status(500).json({ message: "Erreur lors du calcul des valeurs estimées." });
  }
}

module.exports = { valeursEstimees };
