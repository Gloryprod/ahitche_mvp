// Repères alimentaires, lot 1 : calcul pur (calculerReperes), mots interdits, fiches nutritionnelles, repères (brouillon,
// publication par l'admin, versions), simulation d'un foyer fictif, droits et journal. Valeurs fictives seulement :
// aucune valeur nutritionnelle copiée d'une table.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { demarrer, BACK } = require('./aide');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const { calculerReperes, champsManquants } = require(path.join(BACK, 'src/services/reperesLivraisonsService'));
const { motInterdit, FAMILLES } = require(path.join(BACK, 'src/config/nutrition'));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);
const N = '/api/admin/nutrition';

let ctx, c, Product, FicheNutrition, AuditLog;
const P = {};
const id = (cle) => String(P[cle]._id);

// ------------------------------------------------------------------
// Calcul pur
// ------------------------------------------------------------------

const fiche = (famille, poidsUniteG, energieKcal, lipidesG, extra = {}) => ({
  famille, poidsUniteG, partComestiblePct: 100, pour100g: { energieKcal, proteinesG: 1, lipidesG, glucidesG: 1 },
  source: { base: 'Autre', code: '', note: 'Valeur fictive des tests' }, horsCalcul: false, etat: 'Validée', ...extra,
});
const VALEURS_CALCUL = {
  coefficients: { '6-12': 0.5, '13-17': null, '18-59': 1, '60+': null },
  energieReferenceKcal: 2000, fruitsLegumesMinG: 400, lipidesMaxPct: 30,
  regles: [
    { id: 'fl', indicateur: 'fruitsLegumes', seuil: null, texte: 'Environ {valeur} g (repère : {repere} g).', famillesSuggerees: ['legumes'] },
    { id: 'lip', indicateur: 'lipides', seuil: null, texte: 'Lipides : {valeur} % (repère : {repere} %).', famillesSuggerees: [] },
    { id: 'fam5', indicateur: 'familles', seuil: 5, texte: '{valeur} familles (repère : {repere}).', famillesSuggerees: [] },
    { id: 'fam2', indicateur: 'familles', seuil: 2, texte: 'Jamais affiché.', famillesSuggerees: [] },
    { id: 'poissons', indicateur: 'familleAbsente', famille: 'poissons', seuil: null, texte: 'Pas de poisson.', famillesSuggerees: ['poissons'] },
    { id: 'fruits', indicateur: 'familleAbsente', famille: 'fruits', seuil: null, texte: 'Pas de fruits ({valeur} g).', famillesSuggerees: ['fruits'] },
    { id: 'cereales', indicateur: 'familleAbsente', famille: 'cereales', seuil: null, texte: 'Jamais affiché.', famillesSuggerees: [] },
  ],
  objectifs: [],
};
const FICHES_CALCUL = new Map(Object.entries({
  a: fiche('cereales', 1000, 300, 10),
  b: fiche('legumes', 500, 50, 0, { partComestiblePct: 80 }),
  c: fiche('huiles', 900, 800, 90),
  d: fiche('sucres', 1000, 400, 0, { etat: 'Brouillon' }),
  e: fiche('divers', 100, 100, 0, { horsCalcul: true }),
}));
const LIGNES_CALCUL = [
  { produitId: 'a', nom: 'Produit A', quantite: 3 }, { produitId: 'b', nom: 'Produit B', quantite: 2 },
  { produitId: 'c', nom: 'Produit C', quantite: 1 }, { produitId: 'd', nom: 'Produit D', quantite: 1 },
  { produitId: 'e', nom: 'Produit E', quantite: 1 }, { produitId: 'f', nom: 'Produit F', quantite: 2 },
];
const calcul = (modif = {}) => calculerReperes({
  lignes: LIGNES_CALCUL, fiches: FICHES_CALCUL, foyer: { '0-5': 2, '6-12': 1, '18-59': 2 },
  famillesAilleurs: ['poissons'], joursCouverts: 30, valeurs: VALEURS_CALCUL, ...modif,
});

test('1. calculerReperes : grammes, énergie, équivalents adultes sans les 0-5 ans, familles et produits non comptés', () => {
  const r = calcul();
  // A : 3 × 1000 g = 3000 g, 9000 kcal, 300 g de lipides ; B : 2 × 500 × 80 % = 800 g, 400 kcal ; C : 900 g, 7200 kcal, 810 g
  verif(r.equivalentsAdultes === 2.5, '1 × 0,5 + 2 × 1, les deux 0-5 ans non comptés', r.equivalentsAdultes);
  verif(r.joursCouverts === 30 && r.energieTotaleKcal === 16600, 'énergie totale', r);
  verif(r.joursRepas === 3, '16 600 ÷ (2 000 × 2,5) = 3,32 → 3', r.joursRepas);
  verif(r.lipidesPctEnergie === 60.2, '1 110 × 9 ÷ 16 600 = 60,18 % → 60,2', r.lipidesPctEnergie);
  verif(r.fruitsLegumesGParPersonneJour === 11, '800 ÷ 2,5 ÷ 30 = 10,67 → 11', r.fruitsLegumesGParPersonneJour);
  verif(JSON.stringify(r.familles.map(f => f.code)) === JSON.stringify(FAMILLES.map(f => f.code)), 'les 12 familles dans l’ordre', r.familles.map(f => f.code));
  const cereales = r.familles.find(f => f.code === 'cereales');
  verif(cereales.grammes === 3000 && cereales.energieKcal === 9000 && cereales.gParPersonneJour === 40 && cereales.presente && !cereales.ailleurs, 'céréales', cereales);
  verif(JSON.stringify(cereales.produits) === JSON.stringify([{ nom: 'Produit A', grammes: 3000 }]), 'produits de la famille', cereales.produits);
  verif(r.familles.find(f => f.code === 'legumes').grammes === 800, 'part comestible appliquée');
  verif(r.famillesPresentes === 3, 'céréales, légumes, huiles', r.famillesPresentes);
  verif(JSON.stringify(r.produitsNonComptes) === JSON.stringify(['Produit D', 'Produit E', 'Produit F']), 'brouillon, hors calcul et sans fiche non comptés', r.produitsNonComptes);
  verif(r.familles.find(f => f.code === 'sucres').grammes === 0 && !r.familles.find(f => f.code === 'divers').presente, 'brouillon et hors calcul absents des familles');
  const poissons = r.familles.find(f => f.code === 'poissons');
  verif(poissons.ailleurs && !poissons.presente, 'famille achetée ailleurs signalée', poissons);
});

test('2. calculerReperes : chaque type de règle, {valeur} et {repere}, familles achetées ailleurs sans alerte', () => {
  const r = calcul();
  verif(JSON.stringify(r.reperes.map(x => x.id)) === JSON.stringify(['fl', 'lip', 'fam5', 'fruits']), 'seules les règles « à compléter »', r.reperes);
  const parId = Object.fromEntries(r.reperes.map(x => [x.id, x]));
  verif(parId.fl.texte === 'Environ 11 g (repère : 400 g).' && parId.fl.valeur === 11 && parId.fl.etat === 'a-completer', 'fruits et légumes : repère général si le seuil est vide', parId.fl);
  verif(JSON.stringify(parId.fl.famillesSuggerees) === '["legumes"]', 'familles suggérées', parId.fl);
  verif(JSON.stringify(r.indicateursEvalues) === '["fruitsLegumes","lipides","familles"]', 'indicateurs comparés à un repère', r.indicateursEvalues);
  verif(JSON.stringify(calcul({ valeurs: { ...VALEURS_CALCUL, regles: [] } }).indicateursEvalues) === '[]', 'sans règle : aucun « Repère atteint » possible');
  verif(parId.lip.texte === 'Lipides : 60,2 % (repère : 30 %).' && parId.lip.valeur === 60.2, 'lipides, virgule décimale', parId.lip);
  verif(parId.fam5.texte === '4 familles (repère : 5).' && parId.fam5.valeur === 4, 'familles livrées + achetées ailleurs (poissons)', parId.fam5);
  verif(parId.fruits.texte === 'Pas de fruits (0 g).' && parId.fruits.valeur === 0, 'famille absente', parId.fruits);
  // Seuil propre à la règle prioritaire sur le repère général
  const seuils = calcul({ valeurs: { ...VALEURS_CALCUL, regles: [
    { id: 'fl', indicateur: 'fruitsLegumes', seuil: 10, texte: '{valeur}/{repere}' },
    { id: 'lip', indicateur: 'lipides', seuil: 61, texte: '{valeur}/{repere}' },
  ] } });
  verif(seuils.reperes.length === 0, '11 ≥ 10 g et 60,2 ≤ 61 % : rien à compléter', seuils.reperes);
  // Fruits ou légumes achetés ailleurs : le repère fruits et légumes ne concerne plus le foyer
  const ailleurs = calcul({ famillesAilleurs: ['poissons', 'fruits'] });
  verif(!ailleurs.reperes.some(x => x.id === 'fl' || x.id === 'fruits'), 'fruits achetés ailleurs : ni « fl » ni « fruits »', ailleurs.reperes);
  verif(ailleurs.familles.find(f => f.code === 'fruits').ailleurs === true, 'fruits « complétés hors Ahitché »');
});

test('3. calculerReperes : coefficient manquant ou foyer sans personne comptée → null, aucune valeur inventée', () => {
  const sansCoef = calcul({ foyer: { '18-59': 1, '60+': 1 } });
  verif(sansCoef.equivalentsAdultes === null && sansCoef.joursRepas === null && sansCoef.fruitsLegumesGParPersonneJour === null, 'coefficient 60+ manquant', sansCoef);
  verif(sansCoef.familles.every(f => f.gParPersonneJour === null), 'pas de grammes par personne');
  verif(!sansCoef.reperes.some(x => x.id === 'fl') && sansCoef.reperes.some(x => x.id === 'lip'), 'règle sans valeur non évaluée, les autres oui', sansCoef.reperes);
  verif(sansCoef.energieTotaleKcal === 16600 && sansCoef.lipidesPctEnergie === 60.2, 'énergie et lipides calculés quand même');
  const bebes = calcul({ foyer: { '0-5': 3 } });
  verif(bebes.equivalentsAdultes === null && bebes.joursRepas === null, 'seulement des 0-5 ans : total 0 → null', bebes);
  const sansReference = calcul({ valeurs: { ...VALEURS_CALCUL, energieReferenceKcal: null, fruitsLegumesMinG: null, lipidesMaxPct: null } });
  verif(sansReference.joursRepas === null && !sansReference.reperes.some(x => x.id === 'fl' || x.id === 'lip'), 'repères vides : règles non évaluées', sansReference.reperes);
  const sansJours = calcul({ joursCouverts: 0 });
  verif(sansJours.fruitsLegumesGParPersonneJour === null && sansJours.joursRepas === 3, 'aucun jour couvert : pas de valeur par jour', sansJours);
  const vide = calculerReperes({ lignes: [], fiches: {}, foyer: { '18-59': 1 }, valeurs: VALEURS_CALCUL, joursCouverts: 30 });
  verif(vide.energieTotaleKcal === 0 && vide.lipidesPctEnergie === null && vide.famillesPresentes === 0, 'aucune ligne', vide);
});

test('4. calculerReperes : arrondis à la fin seulement', () => {
  const fiches = { x: fiche('cereales', 0.4, 900, 30.04), y: fiche('cereales', 0.4, 900, 30.04) };
  const valeurs = { coefficients: { '18-59': 0.333 }, regles: [{ id: 'lip', indicateur: 'lipides', seuil: 30, texte: '{valeur}' }] };
  const r = calculerReperes({ lignes: [{ produitId: 'x', nom: 'X', quantite: 1 }, { produitId: 'y', nom: 'Y', quantite: 1 }], fiches, foyer: { '18-59': 1 }, joursCouverts: 1, valeurs });
  const cereales = r.familles.find(f => f.code === 'cereales');
  verif(cereales.grammes === 1 && JSON.stringify(cereales.produits.map(p => p.grammes)) === '[0,0]', '0,4 + 0,4 = 0,8 → 1 g (pas 0 + 0)', cereales);
  verif(r.energieTotaleKcal === 7 && r.equivalentsAdultes === 0.33, '7,2 kcal → 7 ; 0,333 → 0,33', r);
  verif(r.lipidesPctEnergie === 30 && r.reperes.length === 0, '30,04 % affiché 30 : pas au-delà de 30', r);
  const au = calculerReperes({ lignes: [{ produitId: 'x', nom: 'X', quantite: 1 }], fiches: { x: fiche('cereales', 100, 900, 30.06) }, foyer: {}, valeurs });
  verif(au.lipidesPctEnergie === 30.1 && au.reperes[0]?.texte === '30,1', '30,06 % → 30,1 : à compléter', au);
});

test('5. motInterdit : expressions, casse et accents, mots entiers', () => {
  verif(motInterdit('Attention au RISQUE  DE manque') === 'risque de', 'expression, casse, espaces');
  verif(motInterdit('Une cure detox') === 'détox' && motInterdit('Anémie') === 'anémie', 'accents ignorés');
  verif(motInterdit('Bon pour le coeur') === 'bon pour le cœur', 'ligature œ');
  verif(motInterdit('Pour traiter la fatigue') === 'traiter', 'mot entier trouvé');
  verif(motInterdit('Un plat de traiteur') === null, 'faux positifs évités (traiteur)');
  verif(motInterdit('Nos patients') === 'patient' && motInterdit('Pas de carences') === 'carence' && motInterdit('Des traiteurs') === null, 'pluriels refusés, traiteurs accepté');
  verif(champsManquants({ famille: 'divers', horsCalcul: true }).length === 0 && champsManquants({ horsCalcul: true }).length === 1, 'hors calcul : seule la famille est exigée');
  verif(motInterdit('Ajouter des légumes à 3 repas') === null && motInterdit('') === null && motInterdit(null) === null, 'texte autorisé ou vide');
});

// ------------------------------------------------------------------
// Routes
// ------------------------------------------------------------------

before(async () => {
  ctx = await demarrer();
  Product = modele('product');
  FicheNutrition = modele('ficheNutrition');
  AuditLog = modele('auditLog');
  for (const [cle, name, reference, unit, extra] of [
    ['riz', 'Riz fictif', 'P01', 'kg', { quantites: { essentiel: 3, confort: 6 } }],
    ['oignon', 'Oignon fictif', 'P02', 'kg', { quantites: { essentiel: 1 } }],
    ['huile', 'Huile fictive', 'P03', 'L', { quantites: { essentiel: 1 } }],
    ['sucre', 'Sucre fictif', 'P04', 'kg', { quantites: { essentiel: 2 }, statut: 'indisponible' }],
    ['gari', 'Gari fictif', 'V01', 'kg', { type: 'extra' }],
    ['mais', 'Maïs grain', 'MP01', 'kg', { type: 'matière première' }],
    ['ancien', 'Ancien produit', 'P99', 'kg', { deletedAt: new Date() }],
  ]) P[cle] = await Product.create({ name, reference, unit, priceUnit: 500, ...extra });
  c = {};
  for (const role of ['admin', 'nutritionniste', 'gestionnaire', 'comptable', 'coordinateur', 'user']) c[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

const ficheComplete = (famille, poidsUniteG, energieKcal, lipidesG, extra = {}) => ({
  famille, poidsUniteG, partComestiblePct: 100, pour100g: { energieKcal, proteinesG: 2, lipidesG, glucidesG: 3 },
  source: { base: 'USDA FoodData Central', code: 'FICTIF-1', note: '' }, horsCalcul: false, ...extra,
});
const valeursBase = () => ({
  coefficients: { '6-12': 0.5, '13-17': 0.8, '18-59': 1, '60+': 0.9 },
  energieReferenceKcal: 2000, sourceEnergie: 'Source fictive des tests',
  fruitsLegumesMinG: 100, sourceFruitsLegumes: 'Source fictive', lipidesMaxPct: 40, sourceLipides: 'Source fictive',
  regles: [
    { id: 'fl', indicateur: 'fruitsLegumes', seuil: null, texte: 'Environ {valeur} g par personne et par jour (repère : {repere} g).', famillesSuggerees: ['legumes', 'fruits'] },
    { id: 'lip', indicateur: 'lipides', seuil: null, texte: 'Matières grasses : {valeur} % (repère : {repere} %).', famillesSuggerees: [] },
    { id: 'fam', indicateur: 'familles', seuil: 6, texte: '{valeur} familles sur 12.', famillesSuggerees: [] },
    { id: 'poisson', indicateur: 'familleAbsente', famille: 'poissons', seuil: null, texte: 'Pas de poisson dans les livraisons.', famillesSuggerees: ['poissons'] },
    { id: 'fruits', indicateur: 'familleAbsente', famille: 'fruits', seuil: null, texte: 'Pas de fruits dans les livraisons.', famillesSuggerees: ['fruits'] },
  ],
  objectifs: ['Ajouter des légumes à 3 repas par semaine'],
});

test('A. Droits : admin et nutritionniste ; gestionnaire, comptable, coordinateur et client 403 ; visiteur 401', async () => {
  for (const [methode, chemin, corps] of [
    ['GET', `${N}/fiches`], ['PUT', `${N}/fiches/${id('riz')}`, ficheComplete('cereales', 1000, 300, 1)],
    ['POST', `${N}/fiches/${id('riz')}/validation`], ['GET', `${N}/reperes`], ['PUT', `${N}/reperes`, { valeurs: valeursBase() }],
    ['POST', `${N}/reperes/publier`], ['POST', `${N}/simulation`, { foyer: { '18-59': 1 }, packs: [{ type: 'essentiel', nombre: 1 }] }],
  ]) {
    verif((await ctx.appel(null, methode, chemin, corps)).statut === 401, `visiteur ${methode} ${chemin} : 401`);
    for (const role of ['gestionnaire', 'comptable', 'coordinateur', 'user']) {
      const r = await ctx.appel(c[role], methode, chemin, corps);
      verif(r.statut === 403, `${role} ${methode} ${chemin} : 403`, r);
    }
  }
  verif(await FicheNutrition.countDocuments() === 0, 'rien enregistré par les refus');
  for (const role of ['admin', 'nutritionniste']) {
    verif((await ctx.appel(c[role], 'GET', `${N}/fiches`)).statut === 200 && (await ctx.appel(c[role], 'GET', `${N}/reperes`)).statut === 200, `${role} lit`);
  }
});

test('B. Liste des fiches : produits P et V non supprimés, triés par référence', async () => {
  const r = await ctx.appel(c.nutritionniste, 'GET', `${N}/fiches`);
  verif(r.statut === 200, '200', r);
  verif(JSON.stringify(r.json.produits.map(p => p.reference)) === '["P01","P02","P03","P04","V01"]', 'ni MP ni supprimé', r.json.produits);
  verif(JSON.stringify(r.json.produits[0]) === JSON.stringify({ produitId: id('riz'), reference: 'P01', nom: 'Riz fictif', type: 'P', unite: 'kg', statut: 'disponible', fiche: null }), 'forme d’une ligne', r.json.produits[0]);
  verif(r.json.produits[4].type === 'V' && r.json.produits[3].statut === 'indisponible', 'type V, statut');
  verif(JSON.stringify(r.json.compteur) === '{"validees":0,"total":5}', 'compteur', r.json.compteur);
});

test('C. Fiche : brouillon incomplet, validation refusée, complétée, validée, inchangée, modifiée → brouillon', async () => {
  const chemin = `${N}/fiches/${id('riz')}`;
  const r1 = await ctx.appel(c.nutritionniste, 'PUT', chemin, { famille: 'cereales', poidsUniteG: '1 000', source: { base: 'Autre' } });
  verif(r1.statut === 201 && r1.json.fiche.etat === 'Brouillon' && r1.json.fiche.poidsUniteG === 1000 && r1.json.fiche.partComestiblePct === 100, 'création en brouillon, part comestible 100 par défaut', r1);
  verif(r1.json.fiche.pour100g.energieKcal === null && r1.json.fiche.horsCalcul === false, 'valeurs vides, jamais inventées', r1.json.fiche);

  const v1 = await ctx.appel(c.nutritionniste, 'POST', `${chemin}/validation`);
  verif(v1.statut === 400 && JSON.stringify(v1.json.manquants) === JSON.stringify(['pour100g.energieKcal', 'pour100g.proteinesG', 'pour100g.lipidesG', 'pour100g.glucidesG', 'source.note']), 'champs manquants, note de « Autre » comprise', v1);
  verif(/^Fiche incomplète : énergie, protéines, lipides, glucides, note de la source « Autre »\.$/.test(v1.json.message), 'message en français', v1.json.message);

  const complete = ficheComplete('cereales', 1000, 350, 1);
  const r2 = await ctx.appel(c.nutritionniste, 'PUT', chemin, complete);
  verif(r2.statut === 200 && r2.json.fiche.etat === 'Brouillon', 'modification : 200', r2);
  const v2 = await ctx.appel(c.nutritionniste, 'POST', `${chemin}/validation`);
  verif(v2.statut === 200 && v2.json.fiche.etat === 'Validée' && v2.json.fiche.validePar === String(ctx.comptes.nutritionniste._id) && v2.json.fiche.valideLe, 'validée par la nutritionniste', v2);
  const v3 = await ctx.appel(c.admin, 'POST', `${chemin}/validation`);
  verif(v3.statut === 200 && v3.json.message === 'Cette fiche est déjà validée.', 'déjà validée', v3);

  const r3 = await ctx.appel(c.nutritionniste, 'PUT', chemin, complete);
  verif(r3.statut === 200 && r3.json.fiche.etat === 'Validée' && /Aucun changement/.test(r3.json.message), 'même fiche : reste validée', r3);
  const r4 = await ctx.appel(c.admin, 'PUT', chemin, { ...complete, pour100g: { ...complete.pour100g, energieKcal: 351 } });
  verif(r4.statut === 200 && r4.json.fiche.etat === 'Brouillon' && r4.json.fiche.validePar === null && r4.json.fiche.valideLe === null, 'modifiée : repasse en brouillon', r4);
  const v4 = await ctx.appel(c.admin, 'POST', `${chemin}/validation`);
  verif(v4.statut === 200 && v4.json.fiche.etat === 'Validée', 'revalidée par l’admin', v4);
  const liste = await ctx.appel(c.admin, 'GET', `${N}/fiches`);
  verif(liste.json.compteur.validees === 1 && liste.json.produits[0].fiche.pour100g.energieKcal === 351, 'compteur et fiche dans la liste', liste.json.compteur);
});

test('D. Fiche : corps invalides, injection et produits refusés (rien enregistré)', async () => {
  const chemin = `${N}/fiches/${id('oignon')}`;
  const base = ficheComplete('legumes', 1000, 40, 0);
  for (const [libelle, corps] of [
    ['corps tableau', []],
    ['famille injectée', { ...base, famille: { $ne: null } }],
    ['famille inconnue', { ...base, famille: 'sel' }],
    ['poids 0', { ...base, poidsUniteG: 0 }],
    ['poids négatif', { ...base, poidsUniteG: -1 }],
    ['poids trop grand', { ...base, poidsUniteG: 100001 }],
    ['poids injecté', { ...base, poidsUniteG: { $gt: 0 } }],
    ['poids hexadécimal', { ...base, poidsUniteG: '0x10' }],
    ['part 0', { ...base, partComestiblePct: 0 }],
    ['part 101', { ...base, partComestiblePct: 101 }],
    ['énergie 901', { ...base, pour100g: { ...base.pour100g, energieKcal: 901 } }],
    ['lipides 101', { ...base, pour100g: { ...base.pour100g, lipidesG: 101 } }],
    ['pour100g texte', { ...base, pour100g: 'beaucoup' }],
    ['source inconnue', { ...base, source: { base: 'WAFCT' } }],
    ['source injectée', { ...base, source: { base: { $ne: null } } }],
    ['code trop long', { ...base, source: { base: 'Autre', code: 'x'.repeat(61), note: 'ok' } }],
    ['note trop longue', { ...base, source: { base: 'Autre', note: 'x'.repeat(301) } }],
    ['note objet', { ...base, source: { base: 'Autre', note: { $ne: '' } } }],
    ['hors calcul texte', { ...base, horsCalcul: 'oui' }],
  ]) {
    const r = await ctx.appel(c.nutritionniste, 'PUT', chemin, corps);
    verif(r.statut === 400 && typeof r.json?.message === 'string', `${libelle} : 400`, r);
  }
  for (const [libelle, produitId] of [
    ['matière première', id('mais')], ['produit supprimé', id('ancien')], ['identifiant invalide', 'abc'],
    ['identifiant inconnu', '0123456789abcdef01234567'], ['injection dans l’adresse', encodeURIComponent('{"$ne":null}')],
  ]) {
    const r = await ctx.appel(c.nutritionniste, 'PUT', `${N}/fiches/${produitId}`, base);
    verif(r.statut === 404, `${libelle} : 404`, r);
    verif((await ctx.appel(c.nutritionniste, 'POST', `${N}/fiches/${produitId}/validation`)).statut === 404, `${libelle} : validation 404`);
  }
  verif((await ctx.appel(c.nutritionniste, 'POST', `${chemin}/validation`)).statut === 404, 'validation sans fiche : 404');
  verif(await FicheNutrition.countDocuments() === 1, 'seule la fiche du riz existe');
});

test('E. Repères : brouillon par défaut, corps invalides et mots interdits', async () => {
  const r0 = await ctx.appel(c.nutritionniste, 'GET', `${N}/reperes`);
  verif(r0.statut === 200 && JSON.stringify(r0.json) === JSON.stringify({
    brouillon: { coefficients: { '6-12': null, '13-17': null, '18-59': null, '60+': null }, energieReferenceKcal: null, sourceEnergie: '',
      fruitsLegumesMinG: null, sourceFruitsLegumes: '', lipidesMaxPct: null, sourceLipides: '', regles: [], objectifs: [] },
    publie: null, publieLe: null, publiePar: null, versions: [], ouvertClients: false,
  }), 'repères vides au départ', r0.json);
  const p0 = await ctx.appel(c.admin, 'POST', `${N}/reperes/publier`);
  verif(p0.statut === 400, 'publier sans brouillon : 400', p0);

  const v = valeursBase();
  const regle = (modif) => ({ ...v, regles: [{ ...v.regles[0], ...modif }] });
  for (const [libelle, valeurs, attendu] of [
    ['valeurs absentes', undefined, /manquantes/],
    ['valeurs en texte', 'tout', /manquantes/],
    ['coefficient 3', { ...v, coefficients: { ...v.coefficients, '18-59': 3 } }, /Coefficient des 18-59 ans/],
    ['coefficient 0,05', { ...v, coefficients: { ...v.coefficients, '6-12': 0.05 } }, /0,1 à 2/],
    ['coefficient injecté', { ...v, coefficients: { '18-59': { $gt: 0 } } }, /Coefficient/],
    ['énergie 500', { ...v, energieReferenceKcal: 500 }, /1000 à 4000/],
    ['lipides 101', { ...v, lipidesMaxPct: 101 }, /lipides/],
    ['source trop longue', { ...v, sourceEnergie: 'x'.repeat(201) }, /200 caractères/],
    ['source objet', { ...v, sourceLipides: { $ne: '' } }, /texte attendu/],
    ['mot interdit dans une source', { ...v, sourceFruitsLegumes: 'Pour prévenir le diabète' }, /« prévenir »/],
    ['mot interdit dans une règle', regle({ texte: 'Les légumes aident à traiter la fatigue.' }), /Règle 1 : le mot « traiter » n'est pas autorisé/],
    ['mot interdit, accents', regle({ texte: 'Votre CARENCE en légumes' }), /« carence »/],
    ['mot interdit dans un objectif', { ...v, objectifs: ['Maigrir avant les fêtes'] }, /Objectif 1 : le mot « maigrir »/],
    ['texte de 2 caractères', regle({ texte: 'ab' }), /3 à 400 caractères/],
    ['texte trop long', regle({ texte: 'a'.repeat(401) }), /3 à 400 caractères/],
    ['indicateur inconnu', regle({ indicateur: 'sel' }), /indicateur inconnu/],
    ['indicateur injecté', regle({ indicateur: { $ne: null } }), /indicateur inconnu/],
    ['familles sans seuil', regle({ indicateur: 'familles', seuil: null }), /nombre de familles/],
    ['familles 13', regle({ indicateur: 'familles', seuil: 13 }), /1 à 12/],
    ['familles 2,5', regle({ indicateur: 'familles', seuil: 2.5 }), /entier/],
    ['famille absente sans famille', regle({ indicateur: 'familleAbsente', famille: null }), /choisissez la famille/],
    ['famille suggérée inconnue', regle({ famillesSuggerees: ['bonbons'] }), /famille suggérée inconnue/],
    ['famille sucrée suggérée', regle({ famillesSuggerees: ['legumes', 'sucres'] }), /Sucre et miel/],
    ['identifiant invalide', regle({ id: 'a b' }), /identifiant invalide/],
    ['identifiants en double', { ...v, regles: [v.regles[0], { ...v.regles[1], id: 'fl' }] }, /en double/],
    ['31 règles', { ...v, regles: Array.from({ length: 31 }, (_, i) => ({ ...v.regles[2], id: `r${i}` })) }, /30 au plus/],
    ['11 objectifs', { ...v, objectifs: Array.from({ length: 11 }, (_, i) => `Objectif fictif ${i}`) }, /10 au plus/],
    ['objectif trop court', { ...v, objectifs: ['ok'] }, /3 à 120/],
    ['objectif en double', { ...v, objectifs: ['Une famille de plus', 'une famille de plus'] }, /en double/],
  ]) {
    const r = await ctx.appel(c.nutritionniste, 'PUT', `${N}/reperes`, { valeurs });
    verif(r.statut === 400 && attendu.test(r.json?.message), `${libelle} : 400`, r);
  }
  verif(await modele('reperesNutrition').countDocuments() === 0, 'rien enregistré');
});

test('F. Repères : brouillon par la nutritionniste, publication par l’admin seulement, versions (10 au plus)', async () => {
  const v = valeursBase();
  // « traiteur » n'est pas « traiter » ; une règle sans identifiant en reçoit un ; clés inconnues ignorées
  v.regles.push({ indicateur: 'familleAbsente', famille: 'oeufs', texte: 'Un plat de traiteur aux œufs ?', $where: 'x' });
  const r1 = await ctx.appel(c.nutritionniste, 'PUT', `${N}/reperes`, { valeurs: { ...v, inconnu: 1 } });
  verif(r1.statut === 200 && r1.json.brouillon.regles.length === 6 && /^[a-f0-9]{24}$/.test(r1.json.brouillon.regles[5].id), 'brouillon enregistré, identifiant donné', r1);
  verif(!('inconnu' in r1.json.brouillon) && !('$where' in r1.json.brouillon.regles[5]) && r1.json.brouillon.regles[0].famille === null, 'clés inconnues ignorées', r1.json.brouillon);
  verif(r1.json.publie === null && r1.json.versions.length === 0, 'rien de publié', r1.json);
  const inchange = await ctx.appel(c.nutritionniste, 'PUT', `${N}/reperes`, { valeurs: r1.json.brouillon });
  verif(inchange.statut === 200 && /Aucun changement/.test(inchange.json.message), 'brouillon inchangé', inchange);

  const sim0 = await ctx.appel(c.admin, 'POST', `${N}/simulation`, { foyer: { '18-59': 1 }, packs: [{ type: 'essentiel', nombre: 1 }], version: 'publie' });
  verif(sim0.statut === 400 && /Aucun repère publié/.test(sim0.json.message), 'simulation « publié » avant publication : 400', sim0);

  const refus = await ctx.appel(c.nutritionniste, 'POST', `${N}/reperes/publier`);
  verif(refus.statut === 403 && refus.json.message === "Seul l'admin publie les repères.", 'nutritionniste : 403', refus);
  const p1 = await ctx.appel(c.admin, 'POST', `${N}/reperes/publier`);
  verif(p1.statut === 200 && JSON.stringify(p1.json.publie) === JSON.stringify(r1.json.brouillon) && p1.json.publiePar === 'Test admin' && p1.json.publieLe, 'publié : copie du brouillon', p1);
  verif(p1.json.versions.length === 1 && p1.json.versions[0].auteur === 'Test admin' && p1.json.versions[0].id && p1.json.versions[0].date && !('valeurs' in p1.json.versions[0]), 'version { id, date, auteur }', p1.json.versions);
  const p2 = await ctx.appel(c.admin, 'POST', `${N}/reperes/publier`);
  verif(p2.statut === 200 && /Aucun changement/.test(p2.json.message) && p2.json.versions.length === 1, 'republier sans changement : pas de version', p2);

  for (let i = 1; i <= 11; i++) {
    const vi = valeursBase();
    vi.objectifs = [`Objectif fictif numéro ${i}`];
    if (i === 11) vi.objectifs = valeursBase().objectifs; // La dernière publication remet les valeurs de base
    verif((await ctx.appel(c.nutritionniste, 'PUT', `${N}/reperes`, { valeurs: vi })).statut === 200, `brouillon ${i}`);
    verif((await ctx.appel(c.admin, 'POST', `${N}/reperes/publier`)).statut === 200, `publication ${i}`);
  }
  const g = await ctx.appel(c.nutritionniste, 'GET', `${N}/reperes`);
  verif(g.json.versions.length === 10, '10 versions au plus', g.json.versions.length);
  verif(new Date(g.json.versions[0].date) >= new Date(g.json.versions[9].date), 'la plus récente en tête');
  const doc = await modele('reperesNutrition').findOne({ cle: 'general' }).lean();
  verif(JSON.stringify(doc.versions.map(x => x.valeurs.objectifs[0])) === JSON.stringify([valeursBase().objectifs[0], ...[10, 9, 8, 7, 6, 5, 4, 3, 2].map(i => `Objectif fictif numéro ${i}`)]), 'les 10 dernières, dans l’ordre', doc.versions.map(x => x.valeurs.objectifs));
  verif(JSON.stringify(doc.publie) === JSON.stringify(doc.brouillon), 'publié = brouillon');
});

test('G. Simulation d’un pack fictif : quantités du catalogue × nombre, produits ajoutés, totaux', async () => {
  // Fiches fictives : riz déjà validé (céréales, 1 000 g, 351 kcal, 1 g de lipides pour 100 g)
  for (const [cle, corps, valider] of [
    ['oignon', ficheComplete('legumes', 1000, 40, 0, { partComestiblePct: 90 }), true],
    ['huile', ficheComplete('huiles', 920, 880, 100), true],
    ['sucre', ficheComplete('sucres', 1000, 400, 0), false],
    ['gari', ficheComplete('racines', 1000, 350, 0.5), true],
  ]) {
    verif((await ctx.appel(c.nutritionniste, 'PUT', `${N}/fiches/${id(cle)}`, corps)).statut === 201, `fiche ${cle}`);
    if (valider) verif((await ctx.appel(c.nutritionniste, 'POST', `${N}/fiches/${id(cle)}/validation`)).statut === 200, `validation ${cle}`);
  }
  const corps = { foyer: { '0-5': 1, '18-59': 2 }, packs: [{ type: 'essentiel', nombre: 2 }], produits: [{ produitId: id('gari'), quantite: 1 }, { produitId: id('riz'), quantite: '0,5' }], famillesAilleurs: ['poissons'], version: 'publie' };
  const r = await ctx.appel(c.nutritionniste, 'POST', `${N}/simulation`, corps);
  verif(r.statut === 200, '200', r);
  const s = r.json;
  // Riz 2 × 3 + 0,5 = 6,5 kg → 6 500 g, 22 815 kcal, 65 g de lipides ; oignon 2 kg × 90 % = 1 800 g, 720 kcal ;
  // huile 2 L × 920 g = 1 840 g, 16 192 kcal, 1 840 g de lipides ; gari 1 kg : 3 500 kcal, 5 g ; sucre : brouillon
  verif(s.equivalentsAdultes === 2 && s.joursCouverts === 60, '2 adultes (0-5 ans non comptés), 2 packs de 30 jours', s);
  verif(s.energieTotaleKcal === 43227 && s.joursRepas === 11, '43 227 kcal ÷ (2 000 × 2) = 10,8 → 11', s);
  verif(s.fruitsLegumesGParPersonneJour === 15 && s.lipidesPctEnergie === 39.8, '1 800 ÷ 2 ÷ 60 = 15 ; 1 910 × 9 ÷ 43 227 = 39,77 % → 39,8', s);
  verif(s.famillesPresentes === 4 && JSON.stringify(s.produitsNonComptes) === '["Sucre fictif"]', 'familles présentes, sucre non compté', s);
  const cereales = s.familles.find(f => f.code === 'cereales');
  verif(cereales.grammes === 6500 && cereales.gParPersonneJour === 54 && cereales.produits.length === 1, 'riz du pack et riz ajouté sur une seule ligne', cereales);
  verif(s.familles.find(f => f.code === 'poissons').ailleurs === true, 'poissons achetés ailleurs');
  verif(JSON.stringify(s.reperes.map(x => x.id)) === '["fl","fam","fruits"]', 'fruits et légumes, familles, fruits absents ; lipides sous 40 % ; poisson acheté ailleurs', s.reperes);
  verif(s.reperes[0].texte === 'Environ 15 g par personne et par jour (repère : 100 g).' && s.reperes[1].texte === '5 familles sur 12.', 'textes (règle « familles » : 4 livrées + poissons achetés ailleurs)', s.reperes);
});

test('H. Simulation : corps invalides, version brouillon par défaut', async () => {
  const ok = { foyer: { '18-59': 1 }, packs: [{ type: 'essentiel', nombre: 1 }] };
  for (const [libelle, corps] of [
    ['foyer 21', { ...ok, foyer: { '18-59': 21 } }],
    ['foyer décimal', { ...ok, foyer: { '18-59': 1.5 } }],
    ['foyer injecté', { ...ok, foyer: { '18-59': { $gt: 0 } } }],
    ['ni pack ni produit', { foyer: { '18-59': 1 } }],
    ['pack inconnu', { ...ok, packs: [{ type: 'inconnu', nombre: 1 }] }],
    ['pack injecté', { ...ok, packs: [{ type: { $ne: null }, nombre: 1 }] }],
    ['13 packs', { ...ok, packs: [{ type: 'essentiel', nombre: 13 }] }],
    ['nombre manquant', { ...ok, packs: [{ type: 'essentiel' }] }],
    ['produit injecté', { ...ok, produits: [{ produitId: { $ne: null }, quantite: 1 }] }],
    ['matière première', { ...ok, produits: [{ produitId: id('mais'), quantite: 1 }] }],
    ['produit supprimé', { ...ok, produits: [{ produitId: id('ancien'), quantite: 1 }] }],
    ['quantité 0', { ...ok, produits: [{ produitId: id('gari'), quantite: 0 }] }],
    ['quantité 1001', { ...ok, produits: [{ produitId: id('gari'), quantite: 1001 }] }],
    ['famille ailleurs inconnue', { ...ok, famillesAilleurs: ['sel'] }],
    ['version inconnue', { ...ok, version: 'ancienne' }],
  ]) {
    const r = await ctx.appel(c.admin, 'POST', `${N}/simulation`, corps);
    verif(r.statut === 400 && typeof r.json?.message === 'string', `${libelle} : 400`, r);
  }
  const brouillon = await ctx.appel(c.admin, 'POST', `${N}/simulation`, ok);
  verif(brouillon.statut === 200 && brouillon.json.joursCouverts === 30 && brouillon.json.equivalentsAdultes === 1, 'version brouillon par défaut', brouillon.json);
});

test('I. Journal : fiches (création, modification, validation) et repères (enregistrement, publication), rien pour les refus', async () => {
  const fiches = await AuditLog.find({ entite: 'Fiche nutrition' }).sort({ createdAt: 1, _id: 1 }).lean();
  const resumes = fiches.map(f => `${f.action} | ${f.role} | ${f.resume}`);
  verif(JSON.stringify(resumes.slice(0, 6)) === JSON.stringify([
    'Création | nutritionniste | Fiche nutrition « Riz fictif » (P01) créée : brouillon',
    'Modification | nutritionniste | Fiche nutrition « Riz fictif » (P01) modifiée (pour100g.energieKcal, pour100g.proteinesG, pour100g.lipidesG, pour100g.glucidesG, source.base, source.code) : brouillon',
    'Validation | nutritionniste | Fiche nutrition « Riz fictif » (P01) validée',
    'Modification | admin | Fiche nutrition « Riz fictif » (P01) modifiée (pour100g.energieKcal) : brouillon',
    'Validation | admin | Fiche nutrition « Riz fictif » (P01) validée',
    'Création | nutritionniste | Fiche nutrition « Oignon fictif » (P02) créée : brouillon',
  ]), 'fiches : une ligne par action réelle (ni « déjà validée » ni « aucun changement »)', resumes);
  verif(fiches.length === 12 && fiches[3].avant['pour100g.energieKcal'] === 350 && fiches[3].apres['pour100g.energieKcal'] === 351, 'avant et après', fiches.length);
  const reperes = await AuditLog.find({ entite: 'Repères nutrition' }).sort({ createdAt: 1, _id: 1 }).lean();
  const actions = reperes.map(x => `${x.action}/${x.role}`);
  verif(actions[0] === 'Création/nutritionniste' && actions[1] === 'Validation/admin', 'premier brouillon puis première publication', actions);
  verif(actions.filter(a => a === 'Validation/admin').length === 12 && actions.filter(a => a === 'Modification/nutritionniste').length === 11 && reperes.length === 24, '12 publications, 12 brouillons', actions);
  verif(reperes[1].resume === 'Repères alimentaires publiés (6 règles, 1 objectif)' && reperes[0].resume === 'Brouillon des repères alimentaires enregistré (6 règles, 1 objectif)', 'résumés', reperes.slice(0, 2).map(x => x.resume));
});
