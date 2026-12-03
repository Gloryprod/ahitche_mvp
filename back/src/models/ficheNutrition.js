const mongoose = require('mongoose');
const { CODES_FAMILLES, SOURCES } = require('../config/nutrition');

// Fiche nutritionnelle d'un produit vendu (P ou V, jamais MP ni EMB), saisie par la nutritionniste (lot 1 des repères
// alimentaires). Une valeur absente reste vide (null) : aucune valeur n'est inventée. Seules les fiches « Validée »
// et hors « horsCalcul » entrent dans le calcul (services/reperesLivraisonsService.js) ; toute modification remet la
// fiche en « Brouillon » (contrôleur). Valeurs validées par controllers/admin/ReperesNutritionController.js.
const ETATS_FICHE = ['Brouillon', 'Validée'];
const nombre = (min, max) => ({ type: Number, min, max, default: null });

const ficheNutritionSchema = new mongoose.Schema({
  produitId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, unique: true },
  famille: { type: String, enum: CODES_FAMILLES, default: null },
  // Poids d'une unité du produit en grammes (1 000 pour « kg », masse d'un litre pour « L », poids net d'un sachet)
  poidsUniteG: { ...nombre(0, 100000), validate: { validator: v => v === null || v > 0, message: 'Poids d’une unité invalide.' } },
  partComestiblePct: { type: Number, min: 1, max: 100, default: 100 },
  // Pour 100 g comestibles
  pour100g: {
    energieKcal: nombre(0, 900),
    proteinesG: nombre(0, 100),
    lipidesG: nombre(0, 100),
    glucidesG: nombre(0, 100),
  },
  source: {
    base: { type: String, enum: SOURCES, default: null },
    code: { type: String, trim: true, maxlength: 60, default: '' },
    note: { type: String, trim: true, maxlength: 300, default: '' },
  },
  // Produit qui pourrait révéler la santé (lait infantile, « pour diabétiques »…) : jamais compté
  horsCalcul: { type: Boolean, default: false },
  etat: { type: String, enum: ETATS_FICHE, default: 'Brouillon' },
  validePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  valideLe: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('FicheNutrition', ficheNutritionSchema);
module.exports.ETATS_FICHE = ETATS_FICHE;
