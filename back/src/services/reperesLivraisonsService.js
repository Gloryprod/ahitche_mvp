// Repères sur les livraisons (lot 1, docs-internes/nutrition/CONCEPT-suivi-nutritionnel.md, section 4.3) : calcul pur,
// sans accès à la base, refait à chaque demande et jamais enregistré. Au lot 1, seule la simulation d'un foyer fictif
// l'appelle (POST /api/admin/nutrition/simulation) : aucun client n'est analysé.
const { FAMILLES, TRANCHES_COMPTEES, INDICATEURS } = require('../config/nutrition');

// Champs d'une fiche nutritionnelle exigés pour la valider (et pour la compter) : chemins et libellés
const CHAMPS_FICHE = [
  ['famille', 'famille', f => f.famille],
  ['poidsUniteG', "poids d'une unité", f => f.poidsUniteG],
  ['pour100g.energieKcal', 'énergie', f => f.pour100g?.energieKcal],
  ['pour100g.proteinesG', 'protéines', f => f.pour100g?.proteinesG],
  ['pour100g.lipidesG', 'lipides', f => f.pour100g?.lipidesG],
  ['pour100g.glucidesG', 'glucides', f => f.pour100g?.glucidesG],
  ['source.base', 'source', f => f.source?.base],
];

/** Champs manquants d'une fiche : [{ champ, libelle }] (vide = fiche complète). */
function champsManquants(fiche) {
  // Hors calcul (lait infantile, produit « pour diabétiques »…) : jamais compté, seule la famille est exigée
  const exiges = fiche.horsCalcul ? CHAMPS_FICHE.slice(0, 1) : CHAMPS_FICHE;
  const manquants = exiges.filter(([, , lire]) => lire(fiche) == null || lire(fiche) === '').map(([champ, libelle]) => ({ champ, libelle }));
  if (fiche.source?.base === 'Autre' && !String(fiche.source?.note ?? '').trim()) manquants.push({ champ: 'source.note', libelle: 'note de la source « Autre »' });
  return manquants;
}

const arrondi = Math.round;
const arrondi1 = (n) => Math.round(n * 10) / 10;
// Nombre affiché dans un texte : virgule décimale (« 32,5 »)
const enTexte = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));

/**
 * Repères d'un foyer à partir des produits livrés (forme : contrat du lot 1).
 * @param {object} p
 * @param {{ produitId, nom, quantite }[]} p.lignes - une ligne par produit, quantité dans l'unité du produit
 * @param {Map<string, object>|object} p.fiches - fiche nutritionnelle par identifiant de produit (en texte)
 * @param {object} p.foyer - nombre de personnes par tranche ('0-5' jamais compté)
 * @param {string[]} p.famillesAilleurs - familles que le foyer achète ailleurs
 * @param {number} p.joursCouverts - Σ cycle des packs livrés
 * @param {object} p.valeurs - valeurs des repères (brouillon ou publiées)
 */
function calculerReperes({ lignes = [], fiches, foyer = {}, famillesAilleurs = [], joursCouverts = 0, valeurs = {} }) {
  const fiche = (id) => (fiches instanceof Map ? fiches.get(String(id)) : fiches?.[String(id)]);

  // Équivalents adultes : 0-5 ans jamais comptés ; un coefficient manquant pour une tranche présente = pas de calcul
  let equivalents = 0;
  for (const tranche of TRANCHES_COMPTEES) {
    const personnes = Number(foyer?.[tranche]) || 0;
    if (!personnes) continue;
    const coefficient = valeurs.coefficients?.[tranche];
    if (typeof coefficient !== 'number') { equivalents = null; break; }
    equivalents += personnes * coefficient;
  }
  if (!equivalents) equivalents = null;
  const jours = Number(joursCouverts) || 0;
  const parPersonneJour = (g) => (equivalents && jours > 0 ? g / equivalents / jours : null);

  const parFamille = new Map(FAMILLES.map(f => [f.code, { ...f, grammes: 0, energieKcal: 0, produits: [] }]));
  const produitsNonComptes = [];
  let energieTotale = 0;
  let lipidesG = 0;
  for (const ligne of lignes) {
    const f = fiche(ligne.produitId);
    // Aucune valeur inventée : sans fiche validée et complète, le produit n'est pas compté
    if (!f || f.etat !== 'Validée' || f.horsCalcul || champsManquants(f).length || !parFamille.has(f.famille)) {
      produitsNonComptes.push(ligne.nom);
      continue;
    }
    const grammes = (Number(ligne.quantite) || 0) * f.poidsUniteG * (f.partComestiblePct ?? 100) / 100;
    const energie = grammes * f.pour100g.energieKcal / 100;
    const famille = parFamille.get(f.famille);
    famille.grammes += grammes;
    famille.energieKcal += energie;
    famille.produits.push({ nom: ligne.nom, grammes });
    energieTotale += energie;
    lipidesG += grammes * f.pour100g.lipidesG / 100;
  }

  const ailleurs = new Set(famillesAilleurs);
  const familles = [...parFamille.values()].map(f => ({
    code: f.code, nom: f.nom, grammes: arrondi(f.grammes),
    gParPersonneJour: parPersonneJour(f.grammes) === null ? null : arrondi(parPersonneJour(f.grammes)),
    energieKcal: arrondi(f.energieKcal), presente: f.grammes > 0, ailleurs: ailleurs.has(f.code),
    produits: f.produits.map(p => ({ nom: p.nom, grammes: arrondi(p.grammes) })),
  }));
  const famillesPresentes = familles.filter(f => f.presente).length;
  const fruitsLegumes = parPersonneJour(parFamille.get('legumes').grammes + parFamille.get('fruits').grammes);
  const fruitsLegumesGParPersonneJour = fruitsLegumes === null ? null : arrondi(fruitsLegumes);
  const lipidesPctEnergie = energieTotale > 0 ? arrondi1(lipidesG * 9 / energieTotale * 100) : null;
  const energieReference = valeurs.energieReferenceKcal;
  const joursRepas = typeof energieReference === 'number' && energieReference > 0 && equivalents
    ? arrondi(energieTotale / (energieReference * equivalents)) : null;

  // Règles : seules celles « à compléter » produisent un résultat ; valeur ou repère vide = règle non évaluée.
  // Comparaison sur les valeurs arrondies, celles qu'on affiche (30,0 % n'est jamais « au-delà de 30 % »).
  const reperes = [];
  const evalues = new Set(); // Indicateurs comparés à un repère : seuls eux peuvent s'afficher « Repère atteint »
  for (const regle of valeurs.regles || []) {
    let valeur = null;
    let repere = null;
    let aCompleter = false;
    if (regle.indicateur === 'fruitsLegumes') {
      valeur = fruitsLegumesGParPersonneJour;
      repere = regle.seuil ?? valeurs.fruitsLegumesMinG ?? null;
      // Fruits ou légumes achetés ailleurs : ce repère ne concerne plus le foyer (concept, 4.4)
      aCompleter = valeur !== null && repere !== null && valeur < repere && !ailleurs.has('legumes') && !ailleurs.has('fruits');
    } else if (regle.indicateur === 'lipides') {
      valeur = lipidesPctEnergie;
      repere = regle.seuil ?? valeurs.lipidesMaxPct ?? null;
      aCompleter = valeur !== null && repere !== null && valeur > repere;
    } else if (regle.indicateur === 'familles') {
      valeur = familles.filter(f => f.presente || f.ailleurs).length; // Familles achetées ailleurs comprises
      repere = regle.seuil ?? null;
      aCompleter = repere !== null && valeur < repere;
    } else if (regle.indicateur === 'familleAbsente') {
      const famille = familles.find(f => f.code === regle.famille);
      if (!famille) continue;
      valeur = famille.grammes;
      aCompleter = !famille.presente && !famille.ailleurs;
    }
    if (regle.indicateur !== 'familleAbsente' && valeur !== null && repere !== null) evalues.add(regle.indicateur);
    if (!aCompleter) continue;
    reperes.push({
      id: regle.id, indicateur: regle.indicateur, etat: 'a-completer',
      texte: String(regle.texte ?? '').replaceAll('{valeur}', enTexte(valeur)).replaceAll('{repere}', enTexte(repere)),
      valeur, famillesSuggerees: regle.famillesSuggerees || [],
    });
  }

  return {
    equivalentsAdultes: equivalents === null ? null : Math.round(equivalents * 100) / 100,
    joursCouverts: jours,
    energieTotaleKcal: arrondi(energieTotale),
    joursRepas,
    familles,
    famillesPresentes,
    fruitsLegumesGParPersonneJour,
    lipidesPctEnergie,
    produitsNonComptes,
    reperes,
    indicateursEvalues: INDICATEURS.filter(i => evalues.has(i)),
  };
}

module.exports = { calculerReperes, champsManquants };
