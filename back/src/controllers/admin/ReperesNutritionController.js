const mongoose = require('mongoose');
const Product = require('../../models/product');
const { TYPES_VENDUS, FAMILLES: FAMILLES_PRODUIT } = require('../../models/product');
const Formule = require('../../models/formules');
const FicheNutrition = require('../../models/ficheNutrition');
const ReperesNutrition = require('../../models/reperesNutrition');
const { NB_VERSIONS } = require('../../models/reperesNutrition');
const { TRANCHES_AGE } = require('../../models/nutrition');
const { FAMILLES, CODES_FAMILLES, GROUPES_SCA, SOURCES, TRANCHES_COMPTEES, INDICATEURS, motInterdit } = require('../../config/nutrition');
const { calculerReperes, champsManquants } = require('../../services/reperesLivraisonsService');
const { TYPE_PACK, listerPacks } = require('../../services/packService');
const { journaliser } = require('../../services/journalService');
const { annulerTransaction } = require('../../services/transactionService');
const { lireNombre, normaliser } = require('../../utils/texte');
const { lireTableauxMarkdown } = require('../../utils/markdown');

// Repères alimentaires, lot 1 (contrat : scratchpad CONTRAT-reperes-lot1.md ; concept :
// docs-internes/nutrition/CONCEPT-suivi-nutritionnel.md). Section « nutrition » : lecture et écriture admin et
// nutritionniste (acces() dans routes/admin.js) ; publication des repères réservée à l'admin (contrôlée ici).
// Aucune donnée de client n'est lue : la seule analyse est la simulation d'un foyer fictif.

// Saisie refusée : levée par les fonctions de lecture, renvoyée en 400 avec son message
class Refus extends Error {}
const refuser = (message) => { throw new Refus(message); };
const objet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const vide = (v) => v === undefined || v === null || v === '';
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Nombre facultatif (vide = null) entre min et max inclus, entier si demandé ; texte décimal accepté (« 1,5 »)
function nombre(v, min, max, libelle, entier = false) {
  if (vide(v)) return null;
  const n = lireNombre(v);
  if (!(n >= min && n <= max) || (entier && !Number.isInteger(n))) {
    refuser(`${libelle} : ${entier ? 'nombre entier' : 'nombre'} de ${String(min).replace('.', ',')} à ${max}.`);
  }
  return n;
}

// Texte facultatif (vide = ''), rogné, de min à max caractères ; vocabulaire de santé refusé si `controle`
function texte(v, max, libelle, { min = 0, controle = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') refuser(`${libelle} : texte attendu.`);
  const t = v.trim();
  if (t.length < min || t.length > max) refuser(min ? `${libelle} : ${min} à ${max} caractères.` : `${libelle} : ${max} caractères au plus.`);
  const mot = controle ? motInterdit(t) : null;
  if (mot) refuser(`${libelle} : le mot « ${mot} » n'est pas autorisé dans les repères. Reformulez sans vocabulaire de santé.`);
  return t;
}

// ------------------------------------------------------------------
// Fiches nutritionnelles des produits vendus (P et V)
// ------------------------------------------------------------------

// Champs d'une fiche, dans l'ordre du formulaire : comparaison et résumé du journal
const CHAMPS_FICHE = ['famille', 'poidsUniteG', 'partComestiblePct', 'pour100g.energieKcal', 'pour100g.proteinesG', 'pour100g.lipidesG',
  'pour100g.glucidesG', 'source.base', 'source.code', 'source.note', 'horsCalcul'];
const lireChamp = (o, chemin) => chemin.split('.').reduce((v, k) => v?.[k], o) ?? null;
const champsDe = (f) => f && Object.fromEntries(CHAMPS_FICHE.map(c => [c, lireChamp(f, c)]));

// Corps du PUT : une fiche en brouillon peut être incomplète (valeurs vides), mais chaque valeur donnée est contrôlée
function lireFiche(body) {
  if (!objet(body)) refuser('Fiche invalide.');
  const { famille = null, pour100g = null, source = null, horsCalcul = false } = body;
  if (!vide(famille) && !CODES_FAMILLES.includes(famille)) refuser("Famille d'aliments inconnue.");
  if (pour100g !== null && !objet(pour100g)) refuser('Valeurs pour 100 g invalides.');
  if (source !== null && !objet(source)) refuser('Source invalide.');
  if (!vide(source?.base) && !SOURCES.includes(source.base)) refuser('Source inconnue.');
  if (typeof horsCalcul !== 'boolean') refuser('« Hors calcul » : oui ou non.');
  const poidsUniteG = nombre(body.poidsUniteG, 0, 100000, "Poids d'une unité (g)");
  if (poidsUniteG === 0) refuser("Poids d'une unité (g) : nombre supérieur à 0.");
  return {
    famille: famille || null,
    poidsUniteG,
    partComestiblePct: nombre(body.partComestiblePct, 1, 100, 'Part comestible (%)') ?? 100,
    pour100g: {
      energieKcal: nombre(pour100g?.energieKcal, 0, 900, 'Énergie (kcal pour 100 g)'),
      proteinesG: nombre(pour100g?.proteinesG, 0, 100, 'Protéines (g pour 100 g)'),
      lipidesG: nombre(pour100g?.lipidesG, 0, 100, 'Lipides (g pour 100 g)'),
      glucidesG: nombre(pour100g?.glucidesG, 0, 100, 'Glucides (g pour 100 g)'),
    },
    source: {
      base: source?.base || null,
      code: texte(source?.code, 60, 'Code de la source'),
      note: texte(source?.note, 300, 'Note de la source'),
    },
    horsCalcul,
  };
}

const produitVendu = (id) => (typeof id === 'string' && mongoose.isObjectIdOrHexString(id)
  ? Product.findOne({ _id: id, deletedAt: null, type: { $in: TYPES_VENDUS } }).select('reference name unit type statut').lean()
  : null);
const nomProduit = (p) => `« ${p.name} »${p.reference ? ` (${p.reference})` : ''}`;
const INTROUVABLE = "Produit introuvable : seuls les produits vendus (P et V) ont une fiche nutritionnelle.";

// GET /api/admin/nutrition/fiches -> { produits: [{ produitId, reference, nom, type: 'P'|'V', unite, statut, fiche|null }],
//   compteur: { validees, total } } : produits P et V non supprimés, triés par référence
async function listerFiches(req, res) {
  try {
    const [produits, fiches] = await Promise.all([
      Product.find({ deletedAt: null, type: { $in: TYPES_VENDUS } }).select('reference name unit type statut').sort({ reference: 1, name: 1 }).lean(),
      FicheNutrition.find().select('-__v').lean(),
    ]);
    const parProduit = new Map(fiches.map(f => [String(f.produitId), f]));
    const liste = produits.map(p => ({
      produitId: p._id, reference: p.reference, nom: p.name, type: FAMILLES_PRODUIT[p.type], unite: p.unit, statut: p.statut,
      fiche: parProduit.get(String(p._id)) ?? null,
    }));
    return res.status(200).json({ produits: liste, compteur: { validees: liste.filter(p => p.fiche?.etat === 'Validée').length, total: liste.length } });
  } catch (error) {
    console.error("Erreur listerFiches (nutrition):", error);
    return res.status(500).json({ message: "Erreur lors du chargement des fiches nutritionnelles." });
  }
}

// PUT /api/admin/nutrition/fiches/:produitId  { famille, poidsUniteG, partComestiblePct, pour100g, source, horsCalcul }
//   -> 201 (création) ou 200 { message, fiche } ; toute modification remet la fiche en « Brouillon »
async function enregistrerFiche(req, res) {
  try {
    const produit = await produitVendu(req.params.produitId);
    if (!produit) return res.status(404).json({ message: INTROUVABLE });
    const donnees = lireFiche(req.body);

    const avant = await FicheNutrition.findOne({ produitId: produit._id }).select('-__v').lean();
    const modifies = CHAMPS_FICHE.filter(c => lireChamp(avant, c) !== lireChamp(donnees, c));
    // Rien de changé : la fiche garde son état (une fiche validée ne repasse pas en brouillon pour rien)
    if (avant && !modifies.length) return res.status(200).json({ message: 'Aucun changement : la fiche est inchangée.', fiche: avant });

    const fiche = await FicheNutrition.findOneAndUpdate(
      { produitId: produit._id },
      { $set: { ...donnees, etat: 'Brouillon', validePar: null, valideLe: null } },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true, projection: { __v: 0 } }
    ).lean();
    await journaliser(req, {
      action: avant ? 'Modification' : 'Création', entite: 'Fiche nutrition', entiteId: fiche._id,
      resume: avant
        ? `Fiche nutrition ${nomProduit(produit)} modifiée (${modifies.join(', ')}) : brouillon`
        : `Fiche nutrition ${nomProduit(produit)} créée : brouillon`,
      avant: champsDe(avant), apres: champsDe(donnees),
    });
    return res.status(avant ? 200 : 201).json({ message: 'Fiche enregistrée en brouillon : validez-la pour qu’elle entre dans les calculs.', fiche });
  } catch (error) {
    if (error instanceof Refus) return res.status(400).json({ message: error.message });
    console.error("Erreur enregistrerFiche (nutrition):", error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement de la fiche." });
  }
}

// POST /api/admin/nutrition/fiches/:produitId/validation -> { message, fiche } ; 400 { message, manquants: [chemins] }
async function validerFiche(req, res) {
  try {
    const produit = await produitVendu(req.params.produitId);
    if (!produit) return res.status(404).json({ message: INTROUVABLE });
    const fiche = await FicheNutrition.findOne({ produitId: produit._id }).select('-__v').lean();
    if (!fiche) return res.status(404).json({ message: "Aucune fiche enregistrée pour ce produit." });
    if (fiche.etat === 'Validée') return res.status(200).json({ message: 'Cette fiche est déjà validée.', fiche });
    const manquants = champsManquants(fiche);
    if (manquants.length) {
      return res.status(400).json({ message: `Fiche incomplète : ${manquants.map(m => m.libelle).join(', ')}.`, manquants: manquants.map(m => m.champ) });
    }
    // Valide exactement la version contrôlée : une modification entre-temps fait échouer la validation
    const validee = await FicheNutrition.findOneAndUpdate(
      { _id: fiche._id, etat: 'Brouillon', updatedAt: fiche.updatedAt },
      { $set: { etat: 'Validée', validePar: req.user.id, valideLe: new Date() } },
      { returnDocument: 'after', projection: { __v: 0 } }
    ).lean();
    if (!validee) return res.status(409).json({ message: "La fiche vient d'être modifiée : rechargez-la avant de la valider." });
    await journaliser(req, { action: 'Validation', entite: 'Fiche nutrition', entiteId: fiche._id, resume: `Fiche nutrition ${nomProduit(produit)} validée` });
    return res.status(200).json({ message: 'Fiche validée : elle entre dans les calculs.', fiche: validee });
  } catch (error) {
    console.error("Erreur validerFiche (nutrition):", error);
    return res.status(500).json({ message: "Erreur lors de la validation de la fiche." });
  }
}

// ------------------------------------------------------------------
// Import des fiches en Markdown (contrat : scratchpad CONTRAT-fiches-md.md) : aperçu, puis application, tout ou rien,
// sur le modèle de l'import du référentiel (services/referentielService.js). Chaque ligne passe par lireFiche, comme
// le PUT d'une fiche.
// ------------------------------------------------------------------

const MAX_LIGNES_MD = 200;
const MAX_OCTETS_MD = 100 * 1024;
// Casse, accents, espaces et ponctuation ignorés (« Poids d’une unite » = « Poids d'une unité »)
const cleTexte = (t) => normaliser(t).replace(/œ/g, 'oe').replace(/[^a-z0-9]/g, '');
const sansParentheses = (t) => t.replace(/\([^)]*\)/g, '');
// Colonnes du tableau (libellé du modèle, champ de la fiche) ; le texte entre parenthèses de l'en-tête ne compte pas.
// « Unité » : information pour la nutritionniste, jamais enregistrée (rappel si elle diffère du catalogue).
const COLONNES_MD = [['Référence', 'reference'], ['Produit', 'produit'], ['Unité', 'unite'], ['Famille', 'famille'], ["Poids d'une unité (g)", 'poidsUniteG'],
  ['Part comestible (%)', 'partComestiblePct'], ['Énergie (kcal)', 'pour100g.energieKcal'], ['Protéines (g)', 'pour100g.proteinesG'],
  ['Lipides (g)', 'pour100g.lipidesG'], ['Glucides (g)', 'pour100g.glucidesG'], ['Source', 'source.base'], ['Code', 'source.code'],
  ['Note', 'source.note'], ['Hors calcul', 'horsCalcul']];
const COLONNE_PAR_CLE = new Map(COLONNES_MD.map(([libelle, champ]) => [cleTexte(sansParentheses(libelle)), champ]));
const LIBELLE_MD = Object.fromEntries(COLONNES_MD.map(([libelle, champ]) => [champ, libelle]));
const FAMILLE_PAR_CLE = new Map(FAMILLES.flatMap(f => [[cleTexte(f.code), f.code], [cleTexte(f.nom), f.code]]));
const SOURCE_PAR_CLE = new Map(SOURCES.flatMap(s => [[cleTexte(s), s], [cleTexte(sansParentheses(s)), s]]));
const OUI_NON = { oui: true, vrai: true, x: true, non: false, faux: false, '': false };
// Cellule -> valeur passée à lireFiche ; une valeur non reconnue passe telle quelle et lireFiche la refuse
const LECTURES_MD = {
  famille: (v) => FAMILLE_PAR_CLE.get(cleTexte(v)),
  'source.base': (v) => SOURCE_PAR_CLE.get(cleTexte(v)),
  horsCalcul: (v) => OUI_NON[cleTexte(v)],
};
const FICHE_VIDE = JSON.stringify(champsDe(lireFiche({})));
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const montrer = (champ, v) => (v === null || v === '' ? 'vide' : typeof v === 'boolean' ? (v ? 'oui' : 'non')
  : typeof v === 'number' ? String(v).replace('.', ',') : champ === 'famille' ? FAMILLES.find(f => f.code === v).nom : String(v).slice(0, 60));

// Premier tableau dont l'en-tête contient Référence ou Produit, et Famille ; erreur de fichier (sans aperçu) sinon
function lireTableauFiches(texte) {
  const tableau = lireTableauxMarkdown(texte).find(t => {
    const champs = t.entete.map(nom => COLONNE_PAR_CLE.get(cleTexte(sansParentheses(nom))));
    return champs.includes('famille') && (champs.includes('reference') || champs.includes('produit'));
  });
  if (!tableau) return { erreur: "Aucun tableau reconnu : il faut un tableau Markdown (en-tête, puis ligne |---|---|) dont l'en-tête contient « Référence » ou « Produit », et « Famille »." };
  const colonnes = [];
  for (const nom of tableau.entete) {
    const champ = nom ? COLONNE_PAR_CLE.get(cleTexte(sansParentheses(nom))) : null;
    if (nom && !champ) return { erreur: `En-tête : colonne inconnue « ${nom.slice(0, 40)} ». Colonnes possibles : ${COLONNES_MD.map(([l]) => l).join(', ')}.` };
    if (champ && colonnes.includes(champ)) return { erreur: `En-tête : colonne « ${nom.slice(0, 40)} » en double.` };
    colonnes.push(champ);
  }
  const lignes = tableau.lignes.filter(l => l.cellules.some(Boolean)); // Lignes entièrement vides ignorées
  if (!lignes.length) return { erreur: "Aucune ligne sous l'en-tête du tableau." };
  if (lignes.length > MAX_LIGNES_MD) return { erreur: `${MAX_LIGNES_MD} lignes au plus par import (${lignes.length} reçues).` };
  return { colonnes, lignes };
}

// Produit, fiche lue (lireFiche), statut et changements de chaque ligne ; motifs d'erreur dans messages
async function preparerFiches({ colonnes, lignes: lues }, validerCompletes, s) {
  const produits = await Product.find({ deletedAt: null }).select('reference name type unit').session(s).lean();
  const parRef = new Map(produits.filter(p => p.reference).map(p => [p.reference.toUpperCase(), p]));
  const parNom = new Map();
  for (const p of produits) parNom.set(normaliser(p.name), parNom.has(normaliser(p.name)) ? 'double' : p);

  const lignes = lues.map(({ numero, cellules }) => {
    const v = Object.fromEntries(colonnes.map((c, j) => [c, cellules[j] ?? '']).filter(([c]) => c));
    const l = { ligne: numero, reference: (v.reference ?? '').slice(0, 20), produit: (v.produit ?? '').slice(0, 120), statut: null, changements: [], messages: [], v };
    const erreur = (m) => { l.messages.push(m); return l; };
    if (cellules.slice(colonnes.length).some(Boolean)) return erreur(`${cellules.length} cellules pour ${colonnes.length} colonnes : dans un texte, écrivez \\| pour une barre verticale`);
    // Ligne coupée (note sur plusieurs lignes…) : ses cellules manquantes effaceraient des valeurs sans le dire
    if (cellules.length < colonnes.length) return erreur(`${cellules.length} cellules pour ${colonnes.length} colonnes : ligne incomplète (un texte doit tenir sur une seule ligne)`);
    let p;
    if (l.reference) {
      p = parRef.get(l.reference.toUpperCase());
      if (!p) return erreur(`Référence ${l.reference} inconnue`);
      if (l.produit && normaliser(l.produit) !== normaliser(p.name)) return erreur(`La référence ${p.reference} est « ${p.name} » en base, pas « ${l.produit} » : corrigez la référence ou le nom`);
    } else if (l.produit) {
      p = parNom.get(normaliser(l.produit));
      if (p === 'double') return erreur('Plusieurs produits portent ce nom : indiquez la référence');
      if (!p) return erreur(`Produit « ${l.produit} » inconnu (nom exact ou référence)`);
    } else return erreur('Référence ou nom du produit manquant');
    if (!TYPES_VENDUS.includes(p.type)) return erreur(`${nomProduit(p)} : ${p.type}, sans fiche nutritionnelle (produits vendus P et V seulement)`);
    Object.assign(l, { p, reference: p.reference ?? '', produit: p.name });
    return l;
  });
  const vus = new Map();
  for (const l of lignes.filter(x => x.p)) {
    const k = String(l.p._id);
    const premiere = vus.get(k);
    if (!premiere) { vus.set(k, l); continue; }
    const message = `Produit en double (lignes ${premiere.ligne} et ${l.ligne})`;
    if (!premiere.messages.length) premiere.messages.push(message); // Un seul motif sur la première, même répétée
    l.messages.push(message);
  }

  const fiches = await FicheNutrition.find({ produitId: { $in: [...vus.keys()] } }).select('-__v').session(s).lean();
  const parProduit = new Map(fiches.map(f => [String(f.produitId), f]));
  for (const l of lignes.filter(x => x.p && !x.messages.length)) {
    const avant = parProduit.get(String(l.p._id)) ?? null;
    // Colonne absente : valeur de la fiche existante gardée ; cellule vide : champ vide (comme le PUT)
    const corps = avant
      ? { famille: avant.famille, poidsUniteG: avant.poidsUniteG, partComestiblePct: avant.partComestiblePct, pour100g: { ...avant.pour100g }, source: { ...avant.source }, horsCalcul: avant.horsCalcul }
      : { pour100g: {}, source: {} };
    for (const [champ, cellule] of Object.entries(l.v)) {
      if (['reference', 'produit', 'unite'].includes(champ)) continue;
      const [a, b] = champ.split('.');
      const valeur = LECTURES_MD[champ]?.(cellule) ?? cellule;
      if (b) corps[a][b] = valeur; else corps[a] = valeur;
    }
    let donnees;
    try {
      donnees = lireFiche(corps);
    } catch (error) {
      if (!(error instanceof Refus)) throw error;
      l.messages.push(error.message);
      continue;
    }
    const modifies = CHAMPS_FICHE.filter(c => lireChamp(avant, c) !== lireChamp(donnees, c));
    const manquants = champsManquants(donnees);
    // Brouillon complet identique et « valider » coché (fichier réimporté après vérification) : seulement validé
    if (avant && !modifies.length && validerCompletes && avant.etat !== 'Validée' && !manquants.length) {
      Object.assign(l, { statut: 'modification', avant, donnees, modifies, valider: true, changements: ['validée'] });
      continue;
    }
    // Identique à l'existant : rien ne change, validée comprise ; ligne sans aucune valeur : pas de fiche vide créée
    if (avant ? !modifies.length : JSON.stringify(champsDe(donnees)) === FICHE_VIDE) {
      l.statut = 'inchange';
      if (!avant) l.changements.push('aucune valeur : pas de fiche créée');
      continue;
    }
    Object.assign(l, { statut: avant ? 'modification' : 'creation', avant, donnees, modifies, valider: validerCompletes && !manquants.length });
    l.changements.push(...(avant
      ? modifies.map(c => (c === 'source.note' ? 'note modifiée' : `${LIBELLE_MD[c]} : ${montrer(c, lireChamp(avant, c))} → ${montrer(c, lireChamp(donnees, c))}`))
      : [`créée : ${CHAMPS_FICHE.filter(c => !['', null, false].includes(lireChamp(donnees, c))).map(c => `${LIBELLE_MD[c]} ${montrer(c, lireChamp(donnees, c))}`).join(' · ')}`]));
    l.changements.push(l.valider ? 'validée'
      : validerCompletes ? `reste en brouillon, manquants : ${manquants.map(m => m.libelle).join(', ')}`
        : avant?.etat === 'Validée' ? 'repasse en brouillon' : 'en brouillon');
  }
  for (const l of lignes) {
    if (l.messages.length) Object.assign(l, { statut: 'erreur', changements: [], valider: false });
    else if (l.v.unite && cleTexte(l.v.unite) !== cleTexte(l.p.unit)) l.changements.push(`unité du catalogue : ${l.p.unit}`);
  }
  return lignes;
}

// Fiches créées ou modifiées : « Brouillon », ou « Validée » par l'auteur de l'import ; journal par fiche
async function ecrireFiches(lignes, req, s) {
  const maintenant = new Date();
  for (const l of lignes.filter(x => x.statut === 'creation' || x.statut === 'modification')) {
    const etat = l.valider ? { etat: 'Validée', validePar: req.user.id, valideLe: maintenant } : { etat: 'Brouillon', validePar: null, valideLe: null };
    const fiche = await FicheNutrition.findOneAndUpdate({ produitId: l.p._id }, { $set: { ...l.donnees, ...etat } },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true, session: s, projection: { _id: 1 } }).lean();
    // Brouillon identique seulement validé : aucune modification à journaliser, la validation seule
    if (!l.avant || l.modifies.length) await journaliser(req, {
      action: l.avant ? 'Modification' : 'Création', entite: 'Fiche nutrition', entiteId: fiche._id,
      resume: `Fiche nutrition ${nomProduit(l.p)} ${l.avant ? `modifiée (${l.modifies.join(', ')})` : 'créée'} par import Markdown${l.valider ? '' : ' : brouillon'}`,
      avant: champsDe(l.avant), apres: champsDe(l.donnees),
    }, s);
    if (l.valider) await journaliser(req, { action: 'Validation', entite: 'Fiche nutrition', entiteId: fiche._id, resume: `Fiche nutrition ${nomProduit(l.p)} validée par import Markdown` }, s);
  }
}

// POST /api/admin/nutrition/fiches/import  { texte, appliquer, validerCompletes? } -> { message, resume: { lignes, creations,
//   modifications, inchanges, erreurs, validees }, lignes: [{ ligne (du texte), reference, produit, statut, changements, messages }] } :
//   200 simulation, 201 application, 400 avec les lignes (ligne en erreur à l'application), 400 { message } (texte illisible)
async function importerFiches(req, res) {
  const { texte, appliquer, validerCompletes = false } = objet(req.body) ? req.body : {};
  if (typeof texte !== 'string' || !texte.trim()) return res.status(400).json({ message: 'Collez le tableau Markdown des fiches ou choisissez un fichier.' });
  if (typeof appliquer !== 'boolean') return res.status(400).json({ message: '« appliquer » doit valoir true ou false.' });
  if (typeof validerCompletes !== 'boolean') return res.status(400).json({ message: '« Valider les fiches complètes » : oui ou non.' });
  if (Buffer.byteLength(texte, 'utf8') > MAX_OCTETS_MD) return res.status(400).json({ message: 'Texte trop long : 100 Ko au plus par import.' });
  const lu = lireTableauFiches(texte);
  if (lu.erreur) return res.status(400).json({ message: lu.erreur });
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const lignes = await preparerFiches(lu, validerCompletes, session);
    const compte = (statut) => lignes.filter(l => l.statut === statut).length;
    const resume = { lignes: lignes.length, creations: compte('creation'), modifications: compte('modification'), inchanges: compte('inchange'), erreurs: compte('erreur'), validees: lignes.filter(l => l.valider).length };
    const corps = (message) => ({
      message, resume,
      lignes: lignes.map(({ ligne, reference, produit, statut, changements, messages }) => ({ ligne, reference, produit, statut, changements, messages })),
    });
    if (resume.erreurs) {
      await annulerTransaction(session);
      return res.status(appliquer ? 400 : 200).json(corps(`${pluriel(resume.erreurs, 'ligne')} à corriger : rien ${appliquer ? "n'a été" : 'ne sera'} enregistré.`));
    }
    if (!resume.creations && !resume.modifications) {
      await annulerTransaction(session);
      return res.status(200).json(corps('Aucun changement : les fiches suivent déjà le fichier.'));
    }
    await ecrireFiches(lignes, req, session);
    const bilan = [resume.creations && pluriel(resume.creations, 'création'), resume.modifications && pluriel(resume.modifications, 'modification')]
      .filter(Boolean).join(', ') + (resume.validees ? `, dont ${pluriel(resume.validees, 'validée')}` : '');
    if (!appliquer) {
      await annulerTransaction(session);
      return res.status(200).json(corps(`Prêt : ${bilan}.`));
    }
    await journaliser(req, { action: 'Import', entite: 'Fiche nutrition', resume: `Import Markdown des fiches : ${bilan}` }, session);
    await session.commitTransaction();
    return res.status(201).json(corps(`Fiches importées : ${bilan}.`));
  } catch (error) {
    await annulerTransaction(session);
    // Fiche créée ou modifiée en même temps par un autre écran (index unique, conflit d'écriture)
    if (error.code === 11000 || error.code === 112) return res.status(409).json({ message: "Une fiche vient d'être modifiée : relancez la vérification." });
    console.error("Erreur importerFiches (nutrition):", error);
    return res.status(500).json({ message: "Erreur lors de l'import des fiches." });
  } finally {
    session.endSession();
  }
}

// ------------------------------------------------------------------
// Repères : brouillon (nutritionniste ou admin), publication (admin), versions
// ------------------------------------------------------------------

function lireRegle(r, n, ids) {
  const libelle = `Règle ${n}`;
  if (!objet(r)) refuser(`${libelle} invalide.`);
  // Identifiant donné par l'écran ; une nouvelle règle sans identifiant en reçoit un
  const id = vide(r.id) ? new mongoose.Types.ObjectId().toString() : r.id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) refuser(`${libelle} : identifiant invalide.`);
  if (ids.has(id)) refuser(`${libelle} : identifiant en double.`);
  ids.add(id);
  if (!INDICATEURS.includes(r.indicateur)) refuser(`${libelle} : indicateur inconnu.`);
  if (r.indicateur === 'familleAbsente' && !CODES_FAMILLES.includes(r.famille)) refuser(`${libelle} : choisissez la famille d'aliments.`);
  const seuil = {
    fruitsLegumes: () => nombre(r.seuil, 1, 2000, `${libelle}, seuil (g par personne et par jour)`),
    lipides: () => nombre(r.seuil, 1, 100, `${libelle}, seuil (% de l'énergie)`),
    familles: () => nombre(r.seuil, 1, 12, `${libelle}, seuil (nombre de familles)`, true)
      ?? refuser(`${libelle} : indiquez le nombre de familles (1 à 12).`),
    familleAbsente: () => null,
  }[r.indicateur]();
  const suggerees = r.famillesSuggerees ?? [];
  if (!Array.isArray(suggerees) || suggerees.some(c => !CODES_FAMILLES.includes(c))) refuser(`${libelle} : famille suggérée inconnue.`);
  // Jamais de produit sucré proposé (concept, 4.4 : conformité)
  if (suggerees.includes('sucres')) refuser(`${libelle} : la famille « Sucre et miel » ne peut pas être suggérée.`);
  return {
    id, indicateur: r.indicateur, famille: r.indicateur === 'familleAbsente' ? r.famille : null, seuil,
    texte: texte(r.texte, 400, libelle, { min: 3, controle: true }), famillesSuggerees: [...new Set(suggerees)],
  };
}

// Valeurs des repères (forme du contrat), toujours reconstruites : clés inconnues ignorées, aucun objet passé tel quel
function lireValeurs(v) {
  if (!objet(v)) refuser('Valeurs des repères manquantes.');
  const coefficients = v.coefficients ?? {};
  if (!objet(coefficients)) refuser('Coefficients invalides.');
  const regles = v.regles ?? [];
  if (!Array.isArray(regles) || regles.length > 30) refuser('Règles : 30 au plus.');
  const objectifs = v.objectifs ?? [];
  if (!Array.isArray(objectifs) || objectifs.length > 10) refuser('Objectifs du mois : 10 au plus.');
  const ids = new Set();
  const objectifsVus = new Set();
  return {
    coefficients: Object.fromEntries(TRANCHES_COMPTEES.map(t => [t, nombre(coefficients[t], 0.1, 2, `Coefficient des ${t} ans`)])),
    energieReferenceKcal: nombre(v.energieReferenceKcal, 1000, 4000, 'Énergie de référence (kcal par équivalent adulte et par jour)'),
    sourceEnergie: texte(v.sourceEnergie, 200, "Source de l'énergie de référence", { controle: true }),
    fruitsLegumesMinG: nombre(v.fruitsLegumesMinG, 1, 2000, 'Repère fruits et légumes (g par personne et par jour)'),
    sourceFruitsLegumes: texte(v.sourceFruitsLegumes, 200, 'Source du repère fruits et légumes', { controle: true }),
    lipidesMaxPct: nombre(v.lipidesMaxPct, 1, 100, "Repère lipides (% de l'énergie)"),
    sourceLipides: texte(v.sourceLipides, 200, 'Source du repère lipides', { controle: true }),
    regles: regles.map((r, i) => lireRegle(r, i + 1, ids)),
    objectifs: objectifs.map((o, i) => {
      const t = texte(o, 120, `Objectif ${i + 1}`, { min: 3, controle: true });
      if (objectifsVus.has(t.toLowerCase())) refuser(`Objectif ${i + 1} : en double.`);
      objectifsVus.add(t.toLowerCase());
      return t;
    }),
  };
}

// État renvoyé à l'écran : { brouillon, publie, publieLe, publiePar, versions: [{ id, date, auteur }], ouvertClients }
// (noms des auteurs)
async function etatReperes() {
  const doc = await ReperesNutrition.findOne({ cle: 'general' }).select({ 'versions.valeurs': 0 })
    .populate('publiePar', 'username').populate('versions.auteur', 'username').lean();
  return {
    brouillon: doc?.brouillon ?? lireValeurs({}),
    publie: doc?.publie ?? null,
    publieLe: doc?.publieLe ?? null,
    publiePar: doc?.publiePar ? doc.publiePar.username : null,
    versions: (doc?.versions || []).map(v => ({ id: v._id, date: v.date, auteur: v.auteur?.username ?? '' })),
    ouvertClients: doc?.ouvertClients === true,
  };
}
const resumeValeurs = (v) => `${v.regles.length} règle${v.regles.length > 1 ? 's' : ''}, ${v.objectifs.length} objectif${v.objectifs.length > 1 ? 's' : ''}`;

// GET /api/admin/nutrition/reperes
async function lireReperes(req, res) {
  try {
    return res.status(200).json(await etatReperes());
  } catch (error) {
    console.error("Erreur lireReperes:", error);
    return res.status(500).json({ message: "Erreur lors du chargement des repères." });
  }
}

// PUT /api/admin/nutrition/reperes  { valeurs } -> { message, ...état }
async function enregistrerBrouillon(req, res) {
  try {
    const valeurs = lireValeurs(req.body?.valeurs);
    const avant = await ReperesNutrition.findOne({ cle: 'general' }).select('brouillon').lean();
    if (avant && egal(avant.brouillon, valeurs)) return res.status(200).json({ message: 'Aucun changement : le brouillon est inchangé.', ...(await etatReperes()) });
    await ReperesNutrition.findOneAndUpdate({ cle: 'general' }, { $set: { brouillon: valeurs } }, { upsert: true, runValidators: true });
    await journaliser(req, {
      action: avant ? 'Modification' : 'Création', entite: 'Repères nutrition', entiteId: 'general',
      resume: `Brouillon des repères alimentaires enregistré (${resumeValeurs(valeurs)})`, avant: avant?.brouillon ?? null, apres: valeurs,
    });
    return res.status(200).json({ message: "Brouillon enregistré. Il s'appliquera après la publication par l'admin.", ...(await etatReperes()) });
  } catch (error) {
    if (error instanceof Refus) return res.status(400).json({ message: error.message });
    console.error("Erreur enregistrerBrouillon (repères):", error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du brouillon." });
  }
}

// POST /api/admin/nutrition/reperes/publier -> { message, ...état } : admin seulement ; le brouillon est revérifié
// avec les règles actuelles, copié dans « publie » et ajouté en tête des versions (10 au plus)
async function publierReperes(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin publie les repères." });
    const doc = await ReperesNutrition.findOne({ cle: 'general' }).select('brouillon publie').lean();
    if (!doc) return res.status(400).json({ message: "Aucun brouillon à publier : enregistrez d'abord les repères." });
    const valeurs = lireValeurs(doc.brouillon);
    if (doc.publie && egal(doc.publie, valeurs)) return res.status(200).json({ message: 'Aucun changement : ces repères sont déjà publiés.', ...(await etatReperes()) });
    const date = new Date();
    await ReperesNutrition.updateOne({ cle: 'general' }, {
      $set: { publie: valeurs, publieLe: date, publiePar: req.user.id },
      $push: { versions: { $each: [{ valeurs, date, auteur: req.user.id }], $position: 0, $slice: NB_VERSIONS } },
    }, { runValidators: true });
    await journaliser(req, {
      action: 'Validation', entite: 'Repères nutrition', entiteId: 'general',
      resume: `Repères alimentaires publiés (${resumeValeurs(valeurs)})`, avant: doc.publie ?? null, apres: valeurs,
    });
    return res.status(200).json({ message: 'Repères publiés.', ...(await etatReperes()) });
  } catch (error) {
    if (error instanceof Refus) return res.status(400).json({ message: `Le brouillon ne respecte plus les règles actuelles : ${error.message}` });
    console.error("Erreur publierReperes:", error);
    return res.status(500).json({ message: "Erreur lors de la publication des repères." });
  }
}

// PATCH /api/admin/nutrition/reperes/ouverture  { ouvert: boolean } -> { message, ...état } : admin seulement ; ouvrir
// exige des repères publiés. Fermer n'efface rien : les clients déjà activés retrouvent leurs repères à la réouverture.
async function ouvrirClients(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin ouvre l'analyse aux clients." });
    const ouvert = req.body?.ouvert;
    if (typeof ouvert !== 'boolean') return res.status(400).json({ message: 'Ouverture aux clients : oui ou non.' });
    const doc = await ReperesNutrition.findOne({ cle: 'general' }).select('publie ouvertClients').lean();
    if (ouvert && !doc?.publie) return res.status(400).json({ message: "Publiez d'abord les repères avant d'ouvrir l'analyse aux clients." });
    if ((doc?.ouvertClients === true) === ouvert) {
      return res.status(200).json({ message: `Aucun changement : l'analyse est déjà ${ouvert ? 'ouverte' : 'fermée'} aux clients.`, ...(await etatReperes()) });
    }
    await ReperesNutrition.updateOne({ cle: 'general' }, { $set: { ouvertClients: ouvert } });
    await journaliser(req, {
      action: 'Modification', entite: 'Repères nutrition', entiteId: 'general',
      resume: `Analyse des livraisons ${ouvert ? 'ouverte' : 'fermée'} aux clients`,
      avant: { ouvertClients: !ouvert }, apres: { ouvertClients: ouvert },
    });
    return res.status(200).json({ message: ouvert ? 'Analyse ouverte aux clients.' : 'Analyse fermée aux clients.', ...(await etatReperes()) });
  } catch (error) {
    console.error("Erreur ouvrirClients (repères):", error);
    return res.status(500).json({ message: "Erreur lors de l'ouverture aux clients." });
  }
}

// ------------------------------------------------------------------
// Simulation d'un foyer fictif (aucune donnée de client)
// ------------------------------------------------------------------

// POST /api/admin/nutrition/simulation  { foyer, packs: [{ type, nombre }], produits: [{ produitId, quantite }],
//   famillesAilleurs, version: 'brouillon'|'publie' } -> résultat de calculerReperes
async function simuler(req, res) {
  try {
    const corps = objet(req.body) ? req.body : {};
    const { foyer = {}, packs = [], produits = [], famillesAilleurs = [], version = 'brouillon' } = corps;
    if (!objet(foyer)) refuser('Foyer invalide.');
    const foyerLu = Object.fromEntries(TRANCHES_AGE.map(t => [t, nombre(foyer[t], 0, 20, `Foyer, ${t} ans`, true) ?? 0]));
    if (!Array.isArray(packs) || packs.length > 10) refuser('Packs : 10 lignes au plus.');
    if (!Array.isArray(produits) || produits.length > 50) refuser('Produits ajoutés : 50 au plus.');
    if (!Array.isArray(famillesAilleurs) || famillesAilleurs.some(c => !CODES_FAMILLES.includes(c))) refuser('Famille achetée ailleurs inconnue.');
    if (!['brouillon', 'publie'].includes(version)) refuser('Version des repères : brouillon ou publiée.');
    if (!packs.length && !produits.length) refuser('Choisissez au moins un pack ou un produit.');
    const packsLus = packs.map((p, i) => {
      if (!objet(p) || typeof p.type !== 'string' || !TYPE_PACK.test(p.type)) refuser(`Pack ${i + 1} inconnu.`);
      return { type: p.type, nombre: nombre(p.nombre, 1, 12, `Pack ${i + 1}, nombre`, true) ?? refuser(`Pack ${i + 1} : indiquez le nombre (1 à 12).`) };
    });
    const produitsLus = produits.map((p, i) => {
      if (!objet(p) || typeof p.produitId !== 'string' || !mongoose.isObjectIdOrHexString(p.produitId)) refuser(`Produit ${i + 1} inconnu.`);
      const quantite = nombre(p.quantite, 0, 1000, `Produit ${i + 1}, quantité`);
      if (!quantite) refuser(`Produit ${i + 1} : quantité supérieure à 0 (1 000 au plus).`);
      return { produitId: p.produitId, quantite };
    });

    const [formules, base, ajoutes, doc] = await Promise.all([
      Formule.find({ slug: { $in: packsLus.map(p => `ahi-${p.type}`) } }).select('slug cycleJours').lean(),
      packsLus.length ? Product.find({ deletedAt: null, type: { $in: TYPES_VENDUS } }).select('name quantites').lean() : [],
      Product.find({ _id: { $in: produitsLus.map(p => p.produitId) }, deletedAt: null, type: { $in: TYPES_VENDUS } }).select('name').lean(),
      ReperesNutrition.findOne({ cle: 'general' }).select('brouillon publie').lean(),
    ]);
    const cycles = new Map(formules.map(f => [f.slug.replace(/^ahi-/, ''), f.cycleJours]));
    const ajoutesParId = new Map(ajoutes.map(p => [String(p._id), p]));
    packsLus.forEach((p, i) => { if (!cycles.has(p.type)) refuser(`Pack ${i + 1} inconnu.`); });
    produitsLus.forEach((p, i) => { if (!ajoutesParId.has(p.produitId)) refuser(`Produit ${i + 1} inconnu ou non vendu.`); });
    const valeurs = version === 'publie' ? doc?.publie : (doc?.brouillon ?? lireValeurs({}));
    if (!valeurs) refuser("Aucun repère publié : simulez avec le brouillon.");

    // Une ligne par produit : quantités du catalogue par pack (produits vendus P et V) × nombre, plus les produits ajoutés
    const lignes = new Map();
    const ajouter = (p, quantite) => {
      const ligne = lignes.get(String(p._id)) ?? { produitId: String(p._id), nom: p.name, quantite: 0 };
      ligne.quantite += quantite;
      lignes.set(String(p._id), ligne);
    };
    for (const pack of packsLus) {
      for (const p of base) {
        const q = p.quantites?.[pack.type];
        if (typeof q === 'number' && q > 0) ajouter(p, q * pack.nombre);
      }
    }
    for (const p of produitsLus) ajouter(ajoutesParId.get(p.produitId), p.quantite);

    const fiches = await FicheNutrition.find({ produitId: { $in: [...lignes.keys()] } }).lean();
    return res.status(200).json(calculerReperes({
      lignes: [...lignes.values()],
      fiches: new Map(fiches.map(f => [String(f.produitId), f])),
      foyer: foyerLu,
      famillesAilleurs: [...new Set(famillesAilleurs)],
      joursCouverts: packsLus.reduce((s, p) => s + cycles.get(p.type) * p.nombre, 0),
      valeurs,
    }));
  } catch (error) {
    if (error instanceof Refus) return res.status(400).json({ message: error.message });
    console.error("Erreur simuler (repères):", error);
    return res.status(500).json({ message: "Erreur lors de la simulation." });
  }
}

// GET /api/admin/nutrition/groupes-packs -> { groupes: [{ code, nom, poids }], packs: [{ type, nom, bientotDisponible,
//   groupes: [{ code, produits: [{ nom, quantite, unite }] }], absents: [code], condiments: [nom], aClasser: [nom],
//   complements: [{ code, produits: [{ nom, cetteSemaine }] }] }] }
// Groupes du SCA couverts par chaque pack actif, d'après la famille des fiches nutritionnelles (brouillon ou validée) et
// les quantités du catalogue ; « Divers » à part, produits sans famille « à classer ». Compléments à proposer : extras
// (V) disponibles, hors de ce pack, d'un groupe absent. Aucune donnée de client, aucun score.
async function groupesDesPacks(req, res) {
  try {
    const [packs, produits, fiches] = await Promise.all([
      listerPacks(),
      Product.find({ deletedAt: null, type: { $in: TYPES_VENDUS } }).select('name unit type statut quantites cetteSemaine').sort({ reference: 1, name: 1 }).lean(),
      FicheNutrition.find({ famille: { $ne: null } }).select('produitId famille').lean(),
    ]);
    const familleDe = new Map(fiches.map(f => [String(f.produitId), f.famille]));
    const groupeDe = (p) => GROUPES_SCA.find(g => g.familles.includes(familleDe.get(String(p._id))))?.code ?? null;
    const resultat = packs.filter(p => p.statut === 'actif').map(({ type, nom, bientotDisponible }) => {
      const dansLePack = (p) => p.quantites?.[type] > 0;
      const lignes = produits.filter(dansLePack);
      const groupes = GROUPES_SCA
        .map(g => ({ code: g.code, produits: lignes.filter(p => groupeDe(p) === g.code).map(p => ({ nom: p.name, quantite: p.quantites[type], unite: p.unit })) }))
        .filter(g => g.produits.length);
      const absents = GROUPES_SCA.filter(g => !groupes.some(x => x.code === g.code)).map(g => g.code);
      const complements = absents
        .map(code => ({ code, produits: produits.filter(p => p.type === 'extra' && !dansLePack(p) && p.statut !== 'indisponible' && groupeDe(p) === code).map(p => ({ nom: p.name, cetteSemaine: !!p.cetteSemaine })) }))
        .filter(c => c.produits.length);
      return {
        type, nom, bientotDisponible, groupes, absents, complements,
        condiments: lignes.filter(p => familleDe.get(String(p._id)) === 'divers').map(p => p.name),
        aClasser: lignes.filter(p => !familleDe.has(String(p._id))).map(p => p.name),
      };
    });
    return res.status(200).json({ groupes: GROUPES_SCA.map(({ code, nom, poids }) => ({ code, nom, poids })), packs: resultat });
  } catch (error) {
    console.error("Erreur groupesDesPacks (nutrition):", error);
    return res.status(500).json({ message: "Erreur lors du calcul des groupes d'aliments des packs." });
  }
}

module.exports = { groupesDesPacks, listerFiches, enregistrerFiche, validerFiche, importerFiches, lireReperes, enregistrerBrouillon, publierReperes, ouvrirClients, simuler };
