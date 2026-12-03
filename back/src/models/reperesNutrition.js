const mongoose = require('mongoose');

// Repères alimentaires (lot 1) : un seul document, cle « general ». La nutritionniste ou l'admin enregistre le
// brouillon, l'admin seul le publie. Chaque publication s'ajoute en tête des versions (10 au plus), comme le Site public.
// « valeurs » (coefficients, repères et leurs sources, règles, objectifs) est toujours validé par le contrôleur
// (controllers/admin/ReperesNutritionController.js) avant l'écriture.
const NB_VERSIONS = 10;

const versionSchema = new mongoose.Schema({
  valeurs: { type: mongoose.Schema.Types.Mixed, required: true },
  date: { type: Date, required: true },
  auteur: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
});

const reperesNutritionSchema = new mongoose.Schema({
  cle: { type: String, required: true, unique: true, enum: ['general'] },
  brouillon: { type: mongoose.Schema.Types.Mixed, required: true },
  publie: { type: mongoose.Schema.Types.Mixed, default: null },
  publieLe: { type: Date, default: null },
  publiePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  versions: { type: [versionSchema], default: [] },
  // Lot 2 : tant que l'admin n'a pas ouvert l'analyse aux clients (repères publiés exigés), aucun client ne l'active
  ouvertClients: { type: Boolean, default: false },
}, { timestamps: true, minimize: false });

module.exports = mongoose.model('ReperesNutrition', reperesNutritionSchema);
module.exports.NB_VERSIONS = NB_VERSIONS;
