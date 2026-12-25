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

// Analyse des livraisons (lot 2) : consentement distinct, mot pour mot (concept, section 5.1). La version envoyée
// désigne ce texte : le changer oblige à changer la version, ici et sur le serveur (VERSION_ANALYSE).
// La phrase « ne constitue pas un bilan de santé » est une négation voulue par le texte, seule exception aux mots interdits.
export const VERSION_ANALYSE = '2026-12-v2'
export const CONSENTEMENT_ANALYSE = {
  titre: "Activer l'analyse de mes livraisons",
  paragraphes: [
    "Ahitché calcule automatiquement, à partir des produits et quantités livrés à votre foyer sur les 6 derniers mois et du nombre de personnes par tranche d'âge que vous avez indiqué : une estimation des familles d'aliments et de l'énergie de vos livraisons, des repères d'équilibre (OMS, FAO) et des idées de repas ou de produits Ahitché.",
    "Ce calcul n'utilise aucune donnée de santé (poids, maladie, allergie, grossesse…) et ne constitue pas un bilan de santé ; il ne prend aucune décision vous concernant.",
    "Les résultats sont visibles par vous, notre nutritionniste et l'administrateur d'Ahitché. Ils ne sont ni vendus ni cédés.",
    "Ils sont conservés tant que l'option est active. Vous pouvez la désactiver à tout moment depuis votre espace : le calcul s'arrête et les résultats sont effacés aussitôt. Vos commandes et vos prix ne changent pas. Sans commande pendant 12 mois, votre suivi est effacé.",
    "Accès, rectification, suppression : depuis votre espace ou sur WhatsApp. En cas de difficulté, vous pouvez saisir l'APDP.",
  ],
  accord: "J'active l'analyse de mes livraisons et j'ai lu ces informations.",
  accordWhatsApp: 'Je souhaite aussi recevoir ces repères et idées sur WhatsApp (facultatif, je peux refuser à tout moment).',
} as const

export const MOTS_INTERDITS = [
  'diagnostic', 'bilan nutritionnel', 'bilan de santé', 'carence', 'déficit', 'dénutrition', 'malnutrition',
  'anémie', 'risque de', 'surpoids', 'obésité', 'maigrir', 'mincir', 'perdre du poids', 'détox', 'guérir', 'soigner',
  'traiter', 'prévenir', 'immunité', 'bon pour le cœur', 'diabète', 'patient', 'prescription', 'ordonnance', 'minceur',
  'il vous manque', 'vous ne mangez pas assez', 'pour votre santé',
  // Classement d'un foyer (SCA) : jamais à côté d'un client (avis de conformité du 24/12/2026)
  'insécurité alimentaire', 'sécurité alimentaire', 'consommation pauvre', 'consommation limite', 'vulnérable', 'précaire',
  'ménage pauvre', 'à risque',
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

// ---------- Entretiens nutritionnels (étape 2) ----------
// Textes relus par la conformité (docs-internes/nutrition/textes-entretiens-2026-12-25.md), repris mot pour mot.
// Moments, moyens et limites : miroir de back/src/models/nutrition.js ; groupes : codes de GROUPES_SCA
// (back/src/config/nutrition.js), dans le même ordre.

// Entretiens avec la nutritionniste : consentement distinct, mot pour mot. Changer le texte oblige à changer la version.
export const VERSION_ENTRETIENS = '2026-12-v1'
export const CONSENTEMENT_ENTRETIENS = {
  titre: 'Accepter les entretiens avec la nutritionniste',
  paragraphes: [
    "Avec votre accord, la nutritionniste d'Ahitché fait le point avec vous sur vos repas, par téléphone, par WhatsApp ou lors d'une visite, sur rendez-vous.",
    "Sont enregistrés avec votre compte : ce que votre foyer a mangé ces 7 derniers jours, par groupe d'aliments ; ce que vous avez mangé vous-même pendant 24 heures, avec les quantités ; les corrections et les calculs de la nutritionniste ; les dates des entretiens.",
    "Seules la nutritionniste et l'administrateur d'Ahitché y ont accès, et vous voyez vos réponses dans votre espace ; rien n'est vendu ni cédé.",
    "Tout est effacé automatiquement un an après votre dernier entretien ou, s'il n'y en a pas eu, un an après vos dernières réponses.",
    "Vous pouvez retirer votre accord à tout moment depuis votre espace : tout est alors effacé aussitôt.",
  ],
  accord: "J'accepte les entretiens avec la nutritionniste et j'ai lu ces informations.",
} as const

// Information au-dessus du questionnaire
export const INFORMATION_QUESTIONNAIRE = {
  titre: 'Questionnaire des entretiens',
  texte: "Ce questionnaire aide notre nutritionniste à connaître les habitudes de repas de votre foyer, pour préparer avec vous des conseils et des idées de repas adaptés à votre foyer. Il a deux parties : ce que votre foyer a mangé ces 7 derniers jours, puis ce que vous avez mangé vous-même hier, repas par repas. Il n'y a pas de bonne ou de mauvaise réponse : pendant l'entretien, la nutritionniste revoit vos réponses avec vous. N'écrivez rien sur votre santé ni sur votre religion. Ce questionnaire et les conseils de la nutritionniste ne remplacent pas l'avis d'un professionnel de santé.",
} as const

// Questionnaire du foyer (entretiens) : libellés pour le client, codes de GROUPES_SCA. Jamais de poids affiché.
export const QUESTION_SCA = 'Ces 7 derniers jours, combien de jours votre foyer a-t-il mangé des aliments de chacun de ces groupes, préparés ou mangés à la maison ?'
export const REPONSE_SCA = 'De 0 à 7 jours'
export const LIBELLES_GROUPES_SCA = {
  feculents: { libelle: 'Céréales, racines et tubercules', exemples: 'riz, maïs (pâte, akassa, bouillie), pain, pâtes, gari, tapioca, igname, manioc, patate douce, banane plantain' },
  legumineuses: { libelle: 'Haricots, arachides et noix', exemples: "niébé et autres haricots, soja et fromage de soja, voandzou, arachide et pâte d'arachide, noix de cajou" },
  legumes: { libelle: 'Légumes et feuilles', exemples: 'gombo, tomate, oignon, carotte, chou, aubergine, légumes-feuilles (gboma, crincrin, amanvivè)' },
  fruits: { libelle: 'Fruits', exemples: 'orange, mangue, ananas, papaye, banane douce, pastèque, avocat' },
  'viandes-poissons-oeufs': { libelle: 'Viande, poisson et œufs', exemples: 'poulet, pintade, bœuf, mouton, chèvre, abats, poisson frais, fumé ou séché, crevettes, crabe, œufs' },
  laitiers: { libelle: 'Lait et produits laitiers', exemples: 'lait frais, en poudre ou concentré, yaourt, wagassi (fromage peulh)' },
  sucres: { libelle: 'Sucre et produits sucrés', exemples: 'sucre, miel, confiture, bonbons, gâteaux, biscuits, boissons sucrées (sodas, jus sucrés)' },
  huiles: { libelle: 'Huiles et matières grasses', exemples: "huile d'arachide, de soja ou de palme, beurre, margarine" },
} as const
export type CodeGroupeSca = keyof typeof LIBELLES_GROUPES_SCA
export const CODES_GROUPES_SCA = Object.keys(LIBELLES_GROUPES_SCA) as CodeGroupeSca[]
// Jours de consommation de chaque groupe (0 à 7), null sans réponse
export type Sca = Record<CodeGroupeSca, number | null>

// Rappel de 24 h, du répondant seulement. Un moment sans repas ne demande jamais pourquoi (un jeûne révélerait une religion).
export const MOMENTS_RAPPEL = ['Matin', 'Midi', 'Soir', 'Entre les repas'] as const
export type MomentRappel = (typeof MOMENTS_RAPPEL)[number]
export const MAX_LIGNES_RAPPEL = 40 // Aliment : 80 caractères au plus ; quantité : 40
export interface LigneRappel { moment: MomentRappel; aliment: string; quantite: string }
export const LIBELLES_RAPPEL = {
  aliment: 'Aliment ou plat',
  quantite: 'Quantité (ex. : 1 louche, 2 cuillères à soupe, 1 boule, 1 assiette)',
  rienMange: "Je n'ai rien mangé à ce moment",
  consigne: "Écrivez seulement le nom de l'aliment ou du plat et la quantité.",
} as const

// Saisis par l'équipe
export const MOYENS_ENTRETIEN = ['Téléphone', 'WhatsApp', 'Visite'] as const
export interface AccordEntretiens { actif: boolean; date: string | null; version: string }

// Rappel affiché à la nutritionniste, dans la fiche d'un client
export const RAPPEL_NUTRITIONNISTE = "N'enregistrez aucune information sur la santé ou la religion (maladie, allergie, traitement, grossesse, poids, régime, jeûne…) : si une réponse en contient, effacez-la, et ne demandez jamais pourquoi un repas a été sauté. Ces réponses décrivent des habitudes de repas, rien de plus : n'en tirez et n'annoncez aucune conclusion sur la santé d'une personne, et employez seulement des mots neutres, sans jugement sur le foyer ni sur ses moyens."

// Position du score par rapport aux seuils, calculée par le serveur (un score égal à un seuil reste dans la classe du
// dessous) : libellés neutres, une seule couleur pour les trois, jamais le mot « alerte ». Seuil ou source manquant : SANS_SEUILS.
export const POSITIONS_SCA = {
  'sous-seuil-1': "Jusqu'au premier seuil",
  'entre-seuils': 'Entre les deux seuils',
  'au-dessus-seuil-2': 'Au-dessus du second seuil',
} as const
export type PositionSca = keyof typeof POSITIONS_SCA
export const SANS_SEUILS = 'Seuils non réglés'
