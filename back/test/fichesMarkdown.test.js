// Import des fiches nutritionnelles en Markdown (POST /api/admin/nutrition/fiches/import) : droits, envois invalides
// et injections, 256 Ko, lecture (texte autour du tableau, en-têtes variés, référence ou nom, famille par code ou par
// nom, virgules décimales, barres échappées), lignes en erreur, simulation sans écriture, application, « Valider les
// fiches complètes », « inchangé », colonnes absentes. Valeurs fictives seulement.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');

const ROUTE = '/api/admin/nutrition/fiches/import';
let ctx, c, FicheNutrition;
const P = {};
const col = (nom) => mongoose.connection.collection(nom);
const etat = async () => JSON.stringify(await Promise.all(['fichenutritions', 'auditlogs'].map((n) => col(n).find({}).sort({ _id: 1 }).toArray())));
const imp = (cookie, texte, appliquer = false, validerCompletes) => ctx.appel(cookie, 'POST', ROUTE, { texte, appliquer, validerCompletes });
const fiche = (cle) => FicheNutrition.findOne({ produitId: P[cle]._id }).lean();
const journal = async (depuis) => (await col('auditlogs').find({}).sort({ _id: 1 }).skip(depuis).toArray()).map((j) => `${j.action} | ${j.role} | ${j.resume}`);
const ENTETE = "| Référence | Produit | Famille | Poids d'une unité (g) | Part comestible (%) | Énergie (kcal) | Protéines (g) | Lipides (g) | Glucides (g) | Source | Code | Note | Hors calcul |";
const SEP = '|---|---|---|---|---|---|---|---|---|---|---|---|---|';
const md = (...lignes) => [ENTETE, SEP, ...lignes].join('\n');

before(async () => {
  ctx = await demarrer();
  const Product = require(path.join(BACK, 'src/models/product'));
  FicheNutrition = require(path.join(BACK, 'src/models/ficheNutrition'));
  for (const [cle, name, reference, type, extra] of [
    ['riz', 'Riz fictif', 'P01', 'base fixe'], ['huile', 'Huile fictive', 'P02', 'base fixe'], ['sucre', 'Sucre fictif', 'P03', 'base fixe'],
    ['sel', 'Sel fictif', 'P04', 'base fixe'], ['oignon', 'Oignon fictif', 'P05', 'base fixe'], ['gari', 'Gari fictif', 'V03', 'extra'],
    ['poisson', 'Poisson fictif', 'V04', 'extra'], ['mais', 'Maïs grain', 'MP01', 'matière première'],
    ['ancien', 'Ancien produit', 'P99', 'base fixe', { deletedAt: new Date() }],
  ]) P[cle] = await Product.create({ name, reference, type, unit: 'kg', priceUnit: 500, ...extra });
  c = {};
  for (const role of ['admin', 'nutritionniste', 'gestionnaire', 'comptable', 'coordinateur', 'user']) c[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

test('droits : admin et nutritionniste ; gestionnaire, comptable, coordinateur et client 403 ; visiteur 401', async () => {
  const texte = md('| P01 | Riz fictif | cereales | | | | | | | | | | |');
  for (const role of ['gestionnaire', 'comptable', 'coordinateur', 'user']) assert.strictEqual((await imp(c[role], texte)).statut, 403, role);
  assert.strictEqual((await ctx.appel(null, 'POST', ROUTE, { texte, appliquer: false })).statut, 401);
  for (const role of ['admin', 'nutritionniste']) {
    const r = await imp(c[role], texte);
    assert.ok(r.statut === 200 && r.json.resume.creations === 1, `${role} : ${JSON.stringify(r)}`);
  }
  assert.strictEqual(await FicheNutrition.countDocuments(), 0, 'simulation : rien enregistré');
});

test('envois invalides, injections et fichiers illisibles : 400 { message } sans aperçu', async () => {
  const valide = md('| P01 | | cereales | | | | | | | | | | |');
  for (const [corps, motif] of [
    [{ appliquer: false }, /Collez/], [{ texte: { $ne: '' }, appliquer: false }, /Collez/], [{ texte: '   ', appliquer: false }, /Collez/],
    [{ texte: valide, appliquer: 'true' }, /appliquer/], [{ texte: valide, appliquer: { $ne: false } }, /appliquer/],
    [{ texte: valide, appliquer: true, validerCompletes: 'oui' }, /Valider/], [{ texte: valide, appliquer: true, validerCompletes: { $ne: null } }, /Valider/],
    [{ texte: 'é'.repeat(52000), appliquer: false }, /100 Ko/],
  ]) {
    const r = await ctx.appel(c.admin, 'POST', ROUTE, corps);
    assert.ok(r.statut === 400 && motif.test(r.json?.message) && !r.json.lignes, JSON.stringify(r).slice(0, 200));
  }
  for (const [texte, motif] of [
    ['Juste du texte, sans tableau.', /Aucun tableau reconnu/],
    ['| Référence | Énergie |\n|---|---|\n| P01 | 1 |', /Aucun tableau reconnu/], // Famille absente
    ['| Produit | Famille |\n| Riz fictif | cereales |', /Aucun tableau reconnu/], // Sans ligne de séparation
    ['| Produit | Famille | Couleur |\n|---|---|---|\n| Riz fictif | cereales | rouge |', /colonne inconnue « Couleur »/],
    ['| Produit | Famille | famille (code) |\n|---|---|---|\n| Riz fictif | cereales | cereales |', /colonne « famille \(code\) » en double/],
    ['| Produit | Famille |\n|---|---|\n|  |  |', /Aucune ligne/],
    [md(...Array(201).fill('| P01 | | cereales | | | | | | | | | | |')), /200 lignes au plus par import \(201 reçues\)/],
  ]) {
    const r = await imp(c.admin, texte);
    assert.ok(r.statut === 400 && motif.test(r.json?.message) && !r.json.lignes, JSON.stringify(r).slice(0, 300));
  }
  assert.strictEqual(await FicheNutrition.countDocuments(), 0);
});

test('256 Ko : texte de moins de 100 Ko dont le JSON dépasse 100 Ko accepté ; 200 lignes acceptées', async () => {
  const texte = `${'"'.repeat(60000)}\n\n| Produit | Famille |\n|---|---|\n| Riz fictif | cereales |`;
  assert.ok(Buffer.byteLength(texte) < 102400 && Buffer.byteLength(JSON.stringify({ texte, appliquer: false })) > 102400);
  const r = await imp(c.admin, texte);
  assert.ok(r.statut === 200 && r.json.message === 'Prêt : 1 création.', JSON.stringify(r).slice(0, 300));
  const trop = await imp(c.admin, 'é'.repeat(140000)); // Plus de 256 Ko de JSON
  assert.strictEqual(trop.statut, 413, JSON.stringify(trop));
  const l200 = await imp(c.admin, md(...Array(200).fill('| P01 | | cereales | | | | | | | | | | |')));
  assert.ok(l200.statut === 200 && l200.json.resume.lignes === 200 && l200.json.resume.erreurs === 200, JSON.stringify(l200.json?.resume));
  assert.deepStrictEqual([l200.json.lignes[0].messages, l200.json.lignes[2].messages], [['Produit en double (lignes 3 et 4)'], ['Produit en double (lignes 3 et 5)']]);
});

// Contenu autour du tableau, premier tableau non reconnu, en-têtes variés (casse, accents, apostrophe courbe,
// parenthèses, espaces), référence ou nom, famille par nom ou par code, virgule ou point décimal, « \| »
const RICHE = [
  '# Fiches nutritionnelles (essai)', //                                                                              1
  '', //                                                                                                              2
  'Valeurs fictives | pour les tests.', //                                                                            3
  '', //                                                                                                              4
  '| Code | Famille |', //                                                                                            5
  '|---|---|', //                                                                                                     6
  '| cereales | Céréales |', //                                                                                       7
  '', //                                                                                                              8
  '| REFERENCE | produit | famille | Poids d’une unite | part comestible | Énergie (kcal pour 100 g) | PROTEINES | Lipides (g) | glucides | Source | code | Note | Hors  calcul |', // 9
  '|:--|---|---|--:|---|---|---|---|---|---|---|---|:-:|', //                                                         10
  '| P01 | riz FICTIF | Céréales | 1 000 | 100 | 350,5 | 7 | 1,2 | 78 | usda fooddata central | FICTIF-1 | | non |', // 11
  '| | Oignon fictif | legumes | 1000 | 90 | 40 | 1,1 | 0.1 | 9 | Autre | | Étiquette \\| fournisseur fictif | |', // 12
  '| v03 | | Racines et tubercules | 1000 | | 350 | | | | | | | |', //                                              13
  '|  |  |  |  |  |  |  |  |  |  |  |  |  |', //                                                                    14 : ignorée
  '| P02 | Huile fictive | | | | | | | | | | | |', //                                                                15 : aucune valeur
  '', //                                                                                                              16
  'Texte après le tableau.', //                                                                                       17
].join('\n');
const CREE_RIZ = "créée : Famille Céréales · Poids d'une unité (g) 1000 · Part comestible (%) 100 · Énergie (kcal) 350,5 · Protéines (g) 7 · Lipides (g) 1,2 · Glucides (g) 78 · Source USDA FoodData Central · Code FICTIF-1";
const CREE_OIGNON = "créée : Famille Légumes · Poids d'une unité (g) 1000 · Part comestible (%) 90 · Énergie (kcal) 40 · Protéines (g) 1,1 · Lipides (g) 0,1 · Glucides (g) 9 · Source Autre · Note Étiquette | fournisseur fictif";
const CREE_GARI = "créée : Famille Racines et tubercules · Poids d'une unité (g) 1000 · Part comestible (%) 100 · Énergie (kcal) 350";

test('lecture et simulation : aperçu ligne par ligne, rien n’est écrit', async () => {
  const avant = await etat();
  const r = await imp(c.nutritionniste, RICHE);
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.strictEqual(r.json.message, 'Prêt : 3 créations.');
  assert.deepStrictEqual(r.json.resume, { lignes: 4, creations: 3, modifications: 0, inchanges: 1, erreurs: 0, validees: 0 });
  assert.deepStrictEqual(r.json.lignes, [
    { ligne: 11, reference: 'P01', produit: 'Riz fictif', statut: 'creation', changements: [CREE_RIZ, 'en brouillon'], messages: [] },
    { ligne: 12, reference: 'P05', produit: 'Oignon fictif', statut: 'creation', changements: [CREE_OIGNON, 'en brouillon'], messages: [] },
    { ligne: 13, reference: 'V03', produit: 'Gari fictif', statut: 'creation', changements: [CREE_GARI, 'en brouillon'], messages: [] },
    { ligne: 15, reference: 'P02', produit: 'Huile fictive', statut: 'inchange', changements: ['aucune valeur : pas de fiche créée'], messages: [] },
  ]);
  assert.strictEqual(await etat(), avant);
});

const ERREURS = md(
  '| P77 | | cereales | | | | | | | | | | |', //                                3 : référence inconnue
  '| | Tomate fictive | legumes | | | | | | | | | | |', //                      4 : nom inconnu
  '| MP01 | Maïs grain | cereales | | | | | | | | | | |', //                    5 : matière première
  '| P99 | | cereales | | | | | | | | | | |', //                                6 : produit supprimé
  '| P01 | Oignon fictif | cereales | | | | | | | | | | |', //                  7 : référence et nom différents
  '| P05 | | legumes | 1000 | | 901 | | | | | | | |', //                        8 : énergie hors bornes
  '| V03 | | racines | 0 | | | | | | | | | |', //                               9 : poids 0
  '| P02 | | huiles | | | | | | | WAFCT | | | |', //                            10 : source inconnue
  '| P03 | | {"$ne":null} | | | | | | | | | | |', //                            11 : famille injectée
  '| P04 | | divers | | | | | | | | | | peut-être |', //                        12 : hors calcul illisible
  '| V04 | | poissons | | | | | | | Autre | | a | b | non |', //               13 : barre non échappée
  '| | | cereales | | | | | | | | | | |', //                                    14 : ni référence ni nom
  '| P01 | | cereales | | | | | | | | | | |', //                                15 : en double avec 16
  '| | riz fictif | cereales | | | | | | | | | | |', //                         16
  '| P03 | | cereales | 1000 |', //                                             17 : ligne coupée
);

test('lignes en erreur : motifs en français ; simulation 200, application 400, rien n’est écrit', async () => {
  const avant = await etat();
  const r = await imp(c.nutritionniste, ERREURS);
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.strictEqual(r.json.message, '15 lignes à corriger : rien ne sera enregistré.');
  assert.deepStrictEqual(r.json.resume, { lignes: 15, creations: 0, modifications: 0, inchanges: 0, erreurs: 15, validees: 0 });
  assert.ok(r.json.lignes.every((l) => l.statut === 'erreur' && !l.changements.length && l.messages.length === 1), JSON.stringify(r.json.lignes));
  assert.deepStrictEqual(r.json.lignes.map((l) => [l.ligne, l.messages[0]]), [
    [3, 'Référence P77 inconnue'],
    [4, 'Produit « Tomate fictive » inconnu (nom exact ou référence)'],
    [5, '« Maïs grain » (MP01) : matière première, sans fiche nutritionnelle (produits vendus P et V seulement)'],
    [6, 'Référence P99 inconnue'],
    [7, 'La référence P01 est « Riz fictif » en base, pas « Oignon fictif » : corrigez la référence ou le nom'],
    [8, 'Énergie (kcal pour 100 g) : nombre de 0 à 900.'],
    [9, "Poids d'une unité (g) : nombre supérieur à 0."],
    [10, 'Source inconnue.'],
    [11, "Famille d'aliments inconnue."],
    [12, '« Hors calcul » : oui ou non.'],
    [13, '14 cellules pour 13 colonnes : dans un texte, écrivez \\| pour une barre verticale'],
    [14, 'Référence ou nom du produit manquant'],
    [15, 'Produit en double (lignes 15 et 16)'],
    [16, 'Produit en double (lignes 15 et 16)'],
    [17, '4 cellules pour 13 colonnes : ligne incomplète (un texte doit tenir sur une seule ligne)'],
  ]);
  const a = await imp(c.nutritionniste, ERREURS, true);
  assert.ok(a.statut === 400 && a.json.message === "15 lignes à corriger : rien n'a été enregistré." && a.json.lignes.length === 15, JSON.stringify(a).slice(0, 300));
  assert.strictEqual(await etat(), avant);
});

test('application : fiches créées en brouillon, valeurs lues, journal par fiche et résumé', async () => {
  const depuis = await col('auditlogs').countDocuments();
  const r = await imp(c.nutritionniste, RICHE, true);
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.strictEqual(r.json.message, 'Fiches importées : 3 créations.');
  const riz = await fiche('riz');
  assert.deepStrictEqual([riz.famille, riz.poidsUniteG, riz.partComestiblePct, riz.pour100g, riz.source, riz.horsCalcul, riz.etat, riz.validePar],
    ['cereales', 1000, 100, { energieKcal: 350.5, proteinesG: 7, lipidesG: 1.2, glucidesG: 78 }, { base: 'USDA FoodData Central', code: 'FICTIF-1', note: '' }, false, 'Brouillon', null]);
  const oignon = await fiche('oignon');
  assert.deepStrictEqual([oignon.famille, oignon.partComestiblePct, oignon.pour100g.lipidesG, oignon.source.note], ['legumes', 90, 0.1, 'Étiquette | fournisseur fictif']);
  const gari = await fiche('gari');
  assert.deepStrictEqual([gari.famille, gari.pour100g.energieKcal, gari.pour100g.proteinesG, gari.source.base], ['racines', 350, null, null]);
  assert.strictEqual(await fiche('huile'), null, 'ligne sans valeur : pas de fiche');
  assert.deepStrictEqual(await journal(depuis), [
    'Création | nutritionniste | Fiche nutrition « Riz fictif » (P01) créée par import Markdown : brouillon',
    'Création | nutritionniste | Fiche nutrition « Oignon fictif » (P05) créée par import Markdown : brouillon',
    'Création | nutritionniste | Fiche nutrition « Gari fictif » (V03) créée par import Markdown : brouillon',
    'Import | nutritionniste | Import Markdown des fiches : 3 créations',
  ]);
});

test('inchangé : relance sans effet ; avec « valider », validée identique inchangée, brouillon complet identique validé', async () => {
  const depuis = await col('auditlogs').countDocuments();
  const r = await imp(c.nutritionniste, RICHE, true);
  assert.ok(r.statut === 200 && r.json.message === 'Aucun changement : les fiches suivent déjà le fichier.' && r.json.resume.inchanges === 4, JSON.stringify(r.json));
  assert.strictEqual((await ctx.appel(c.nutritionniste, 'POST', `/api/admin/nutrition/fiches/${P.riz._id}/validation`)).statut, 200);
  const validee = await fiche('riz');
  const oignonAvant = await fiche('oignon');
  // Même fichier réimporté, case cochée : riz (validé) inchangé, oignon (brouillon complet) validé, gari (incomplet) en brouillon
  const r2 = await imp(c.admin, RICHE, true, true);
  assert.strictEqual(r2.statut, 201, JSON.stringify(r2));
  assert.strictEqual(r2.json.message, 'Fiches importées : 1 modification, dont 1 validée.');
  assert.deepStrictEqual(r2.json.resume, { lignes: 4, creations: 0, modifications: 1, inchanges: 3, erreurs: 0, validees: 1 });
  assert.deepStrictEqual(r2.json.lignes.map((l) => [l.ligne, l.statut, l.changements]), [
    [11, 'inchange', []], [12, 'modification', ['validée']], [13, 'inchange', []], [15, 'inchange', ['aucune valeur : pas de fiche créée']],
  ]);
  assert.deepStrictEqual(await fiche('riz'), validee, 'validée, même valideur');
  const oignon = await fiche('oignon');
  assert.deepStrictEqual([oignon.etat, String(oignon.validePar), oignon.pour100g, oignon.source], ['Validée', String(ctx.comptes.admin._id), oignonAvant.pour100g, oignonAvant.source]);
  assert.ok(oignon.valideLe);
  assert.strictEqual((await fiche('gari')).etat, 'Brouillon', 'incomplète : reste en brouillon');
  assert.deepStrictEqual(await journal(depuis), [
    'Validation | nutritionniste | Fiche nutrition « Riz fictif » (P01) validée',
    'Validation | admin | Fiche nutrition « Oignon fictif » (P05) validée par import Markdown',
    'Import | admin | Import Markdown des fiches : 1 modification, dont 1 validée',
  ]);
  const r3 = await imp(c.admin, RICHE, true, true);
  assert.ok(r3.statut === 200 && r3.json.resume.inchanges === 4 && r3.json.resume.validees === 0, `relance : ${JSON.stringify(r3.json)}`);
});

test('« Valider les fiches complètes » : complètes validées par l’auteur, incomplète en brouillon ; modifiée sans valider : brouillon', async () => {
  const depuis = await col('auditlogs').countDocuments();
  const texte = md(
    '| P01 | Riz fictif | cereales | 1000 | 100 | 351 | 7 | 1,2 | 78 | USDA FoodData Central | FICTIF-1 | | non |',
    '| V03 | Gari fictif | racines | 1000 | | 350 | 1 | | | | | | |',
    '| P03 | Sucre fictif | Sucre et miel | 1000 | | 400 | 0 | 0 | 100 | Étiquette du produit | | | |',
  );
  const r = await imp(c.admin, texte, true, true);
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.strictEqual(r.json.message, 'Fiches importées : 1 création, 2 modifications, dont 2 validées.');
  assert.deepStrictEqual(r.json.resume, { lignes: 3, creations: 1, modifications: 2, inchanges: 0, erreurs: 0, validees: 2 });
  assert.deepStrictEqual(r.json.lignes.map((l) => [l.statut, l.changements]), [
    ['modification', ['Énergie (kcal) : 350,5 → 351', 'validée']],
    ['modification', ['Protéines (g) : vide → 1', 'reste en brouillon, manquants : lipides, glucides, source']],
    ['creation', ["créée : Famille Sucre et miel · Poids d'une unité (g) 1000 · Part comestible (%) 100 · Énergie (kcal) 400 · Protéines (g) 0 · Lipides (g) 0 · Glucides (g) 100 · Source Étiquette du produit", 'validée']],
  ]);
  const admin = String(ctx.comptes.admin._id);
  const [riz, gari, sucre] = await Promise.all(['riz', 'gari', 'sucre'].map(fiche));
  assert.deepStrictEqual([riz.etat, String(riz.validePar), riz.pour100g.energieKcal], ['Validée', admin, 351]);
  assert.deepStrictEqual([gari.etat, gari.validePar, gari.pour100g.proteinesG], ['Brouillon', null, 1]);
  assert.deepStrictEqual([sucre.etat, String(sucre.validePar), sucre.famille], ['Validée', admin, 'sucres']);
  assert.ok(riz.valideLe && sucre.valideLe);
  assert.deepStrictEqual(await journal(depuis), [
    'Modification | admin | Fiche nutrition « Riz fictif » (P01) modifiée (pour100g.energieKcal) par import Markdown',
    'Validation | admin | Fiche nutrition « Riz fictif » (P01) validée par import Markdown',
    'Modification | admin | Fiche nutrition « Gari fictif » (V03) modifiée (pour100g.proteinesG) par import Markdown : brouillon',
    'Création | admin | Fiche nutrition « Sucre fictif » (P03) créée par import Markdown',
    'Validation | admin | Fiche nutrition « Sucre fictif » (P03) validée par import Markdown',
    'Import | admin | Import Markdown des fiches : 1 création, 2 modifications, dont 2 validées',
  ]);
  // Fiche validée modifiée sans « valider » : l'aperçu annonce le retour en brouillon
  const s = await imp(c.admin, md('| P01 | | cereales | 1000 | 100 | 352 | 7 | 1,2 | 78 | USDA FoodData Central | FICTIF-1 | | non |'));
  assert.deepStrictEqual(s.json.lignes[0].changements, ['Énergie (kcal) : 351 → 352', 'repasse en brouillon']);
});

test('colonnes absentes : valeurs de la fiche gardées ; seules les colonnes présentes changent', async () => {
  const avant = await fiche('oignon');
  const r = await imp(c.nutritionniste, 'Familles à corriger :\n\n| Produit | Famille |\n| --- | --- |\n| Oignon fictif | Fruits |', true);
  assert.ok(r.statut === 201 && JSON.stringify(r.json.lignes[0].changements) === '["Famille : Légumes → Fruits","repasse en brouillon"]', JSON.stringify(r.json));
  const apres = await fiche('oignon');
  assert.deepStrictEqual([apres.famille, apres.pour100g, apres.source, apres.partComestiblePct, apres.etat, apres.validePar],
    ['fruits', avant.pour100g, avant.source, avant.partComestiblePct, 'Brouillon', null]);
});

test('colonne « Unité » : information seulement, rappel si elle diffère du catalogue, jamais une erreur', async () => {
  const avant = await etat();
  const texte = [
    "| Référence | Produit | unite | Famille | Poids d'une unité (g) | Énergie (kcal) |",
    '|---|---|---|---|---|---|',
    '| P01 | Riz fictif | KG | cereales | 1000 | 351 |', //        3 : même unité (casse ignorée), fiche identique
    '| P05 | Oignon fictif | sachet | fruits | 1000 | 41 |', //    4 : unité différente, énergie modifiée
    '| P02 | Huile fictive | litre | | | |', //                     5 : unité différente, aucune valeur
    '| P77 | | sachet | cereales | | |', //                          6 : erreur, sans rappel
  ].join('\n');
  const r = await imp(c.admin, texte);
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.deepStrictEqual(r.json.resume, { lignes: 4, creations: 0, modifications: 1, inchanges: 2, erreurs: 1, validees: 0 });
  assert.deepStrictEqual(r.json.lignes.map((l) => [l.ligne, l.statut, l.changements, l.messages]), [
    [3, 'inchange', [], []],
    [4, 'modification', ['Énergie (kcal) : 40 → 41', 'en brouillon', 'unité du catalogue : kg'], []],
    [5, 'inchange', ['aucune valeur : pas de fiche créée', 'unité du catalogue : kg'], []],
    [6, 'erreur', [], ['Référence P77 inconnue']],
  ]);
  assert.strictEqual(await etat(), avant, 'simulation : rien enregistré');
});
