// Repères alimentaires (lot 1) : constantes partagées avec le serveur.
// À garder identique à back/src/config/nutrition.js (le serveur fait foi et refait tous les contrôles).

// 12 familles d'aliments, d'après la classification de la FAO (jamais « score HDDS »)
export const FAMILLES = [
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
] as const
export type CodeFamille = (typeof FAMILLES)[number]['code']

// « Autre » : note obligatoire. La table FAO d'Afrique de l'Ouest (WAFCT) n'est pas proposée : licence non commerciale.
export const SOURCES = ['USDA FoodData Central', 'Ciqual (ANSES)', 'Étiquette du produit', 'Autre'] as const

// Tranches d'âge comptées dans les équivalents adultes : les 0-5 ans ne le sont jamais
export const TRANCHES_COMPTEES = ['6-12', '13-17', '18-59', '60+'] as const
export type TrancheComptee = (typeof TRANCHES_COMPTEES)[number]

export const INDICATEURS = ['fruitsLegumes', 'lipides', 'familles', 'familleAbsente'] as const
export type Indicateur = (typeof INDICATEURS)[number]

export const MOTS_INTERDITS = [
  'diagnostic', 'bilan nutritionnel', 'bilan de santé', 'carence', 'déficit', 'dénutrition', 'malnutrition',
  'anémie', 'risque de', 'surpoids', 'obésité', 'maigrir', 'mincir', 'perdre du poids', 'détox', 'guérir', 'soigner',
  'traiter', 'prévenir', 'immunité', 'bon pour le cœur', 'diabète', 'patient', 'prescription', 'ordonnance', 'minceur',
  'il vous manque', 'vous ne mangez pas assez', 'pour votre santé',
] as const

// Casse, accents, ligatures (« cœur » = « coeur »), apostrophes, tirets et espaces multiples ignorés
// (même règle que normaliser() de back/src/utils/texte.js)
const comparable = (texte: string | null | undefined) => String(texte ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[-_']/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
const echapperRegex = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Mot entier ou expression, au pluriel aussi (« patients », « carences ») : ni lettre ni chiffre juste avant ou juste
// après (« traiter » ne touche pas « traiteur »)
const MOTIFS = MOTS_INTERDITS.map(mot => ({
  mot, motif: new RegExp(`(?<![\\p{L}\\p{N}])${echapperRegex(comparable(mot))}[sx]?(?![\\p{L}\\p{N}])`, 'u'),
}))

// Premier mot interdit trouvé dans le texte (tel qu'écrit dans MOTS_INTERDITS), sinon null
export function motInterdit(texte: string | null | undefined): string | null {
  const t = comparable(texte)
  return MOTIFS.find(m => m.motif.test(t))?.mot ?? null
}
