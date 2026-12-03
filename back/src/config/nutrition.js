// Repères alimentaires (niveau 1, sans donnée de santé) : constantes partagées avec le front, en miroir dans
// front/src/config/nutrition.ts. Concept : docs-internes/nutrition/CONCEPT-suivi-nutritionnel.md (sections 3, 4 et 9).
const { normaliser, echapperRegex } = require('../utils/texte');

// « 12 familles d'aliments, d'après la classification de la FAO » (jamais « score HDDS »)
const FAMILLES = [
  { code: 'cereales', nom: 'Céréales' },
  { code: 'racines', nom: 'Racines et tubercules' },
  { code: 'legumes', nom: 'Légumes' },
  { code: 'fruits', nom: 'Fruits' },
  { code: 'viandes', nom: 'Viandes' },
  { code: 'oeufs', nom: 'Œufs' },
  { code: 'poissons', nom: 'Poissons et fruits de mer' },
  { code: 'legumineuses', nom: 'Légumineuses, noix et graines' },
  { code: 'laitiers', nom: 'Lait et produits laitiers' },
  { code: 'huiles', nom: 'Huiles et graisses' },
  { code: 'sucres', nom: 'Sucre et miel' },
  { code: 'divers', nom: 'Divers (condiments, sel, boissons)' },
];
const CODES_FAMILLES = FAMILLES.map(f => f.code);

// « Autre » : note obligatoire. La table FAO d'Afrique de l'Ouest (WAFCT) n'est pas proposée : licence non commerciale.
const SOURCES = ['USDA FoodData Central', 'Ciqual (ANSES)', 'Étiquette du produit', 'Autre'];

// Tranches comptées dans les équivalents adultes : les 0-5 ans ne le sont jamais
const TRANCHES_COMPTEES = ['6-12', '13-17', '18-59', '60+'];

const INDICATEURS = ['fruitsLegumes', 'lipides', 'familles', 'familleAbsente'];

// Vocabulaire refusé dans les textes des repères (conformité, section 9 du concept)
const MOTS_INTERDITS = ['diagnostic', 'bilan nutritionnel', 'bilan de santé', 'carence', 'déficit', 'dénutrition', 'malnutrition',
  'anémie', 'risque de', 'surpoids', 'obésité', 'maigrir', 'mincir', 'perdre du poids', 'détox', 'guérir', 'soigner',
  'traiter', 'prévenir', 'immunité', 'bon pour le cœur', 'diabète', 'patient', 'prescription', 'ordonnance', 'minceur',
  'il vous manque', 'vous ne mangez pas assez', 'pour votre santé'];

// Casse, accents, ligatures (« cœur » = « coeur »), apostrophes, tirets et espaces multiples ignorés
const comparable = (texte) => normaliser(texte).replace(/œ/g, 'oe').replace(/æ/g, 'ae');
// Mot entier ou expression, au pluriel aussi (« patients », « carences ») : ni lettre ni chiffre juste avant ou juste
// après (« traiter » ne touche pas « traiteur »)
const MOTIFS = MOTS_INTERDITS.map(mot => ({
  mot, motif: new RegExp(`(?<![\\p{L}\\p{N}])${echapperRegex(comparable(mot))}[sx]?(?![\\p{L}\\p{N}])`, 'u'),
}));

/** Premier mot interdit trouvé dans le texte (tel qu'écrit dans MOTS_INTERDITS), ou null. */
function motInterdit(texte) {
  const t = comparable(texte);
  return MOTIFS.find(m => m.motif.test(t))?.mot ?? null;
}

module.exports = { FAMILLES, CODES_FAMILLES, SOURCES, TRANCHES_COMPTEES, INDICATEURS, MOTS_INTERDITS, motInterdit };
