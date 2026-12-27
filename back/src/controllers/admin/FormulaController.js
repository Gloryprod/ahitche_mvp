const mongoose = require('mongoose');
const Formule = require('../../models/formules');
const Product = require('../../models/product');
const { TYPES_VENDUS } = require('../../models/product');
const ContenuSite = require('../../models/contenuSite');
const { calculerCompositionPack, nbProduitsDuPack } = require('../../services/compositionService');
const { TYPE_PACK, listerPacks } = require('../../services/packService');
const { journaliser } = require('../../services/journalService');
const { lienWhatsAppFormule, prixDeVente } = require('../../services/formuleService');
const {
  CONTENUS, SLUGS_VITRINE, egal, cartesAffichees, publicationEffective, etatCarte, carteAutomatique, validerTextesPack,
} = require('../../services/contenuSiteService');
const { annulerTransaction } = require('../../services/transactionService');

// Composition et valeur catalogue d'un pack (lecture seule, voir services/compositionService.js)
async function getPackDetails(req, res) {
  try {
    const type = String(req.params.packType).toLowerCase(); // 'essentiel', 'equilibre', 'confort', 'reserve' ou 'fraicheur'

    if (!TYPE_PACK.test(type)) {
      return res.status(400).json({ message: "Type de pack invalide." });
    }

    const composition = await calculerCompositionPack(type);
    if (!composition) {
      return res.status(404).json({ message: `Configuration de la formule pour ${type} introuvable.` });
    }

    // Le prix de vente (prixActuel / prixCommercial) n'est jamais modifié ici :
    // la valeur issue du catalogue est renvoyée à part, dans prixCalcule.
    return res.status(200).json(composition);
  } catch (error) {
    console.error("Erreur getPackDetails:", error);
    return res.status(500).json({ message: "Erreur lors de la génération du pack." });
  }
}

// Prix de vente d'un pack (prixCommercial), fixé par l'admin et journalisé : écran Formules
// (PATCH /formulas/:packType/price, { prixFixe }) et écran Référentiel (PATCH /referentiel/packs/:packType/prix, { prix })
const updateFormulaPrice = (req, res) => changerPrixFormule(req, res, req.body?.prixFixe);

async function changerPrixFormule(req, res, prixFixe) {
  try {
    const type = String(req.params.packType).toLowerCase();
    if (!TYPE_PACK.test(type)) {
      return res.status(400).json({ success: false, message: 'Type de pack invalide.' });
    }

    if (typeof prixFixe !== 'number' || !Number.isFinite(prixFixe) || prixFixe < 0) {
      return res.status(400).json({ 
        success: false, 
        message: 'Le prix proposé est invalide' 
      });
    }

    // Mise à jour de la formule en BDD MongoDB
    const updatedFormula = await Formule.findOne(
      { slug: `ahi-${type}`, statut: 'actif' },
    );

    if (!updatedFormula) {
      return res.status(404).json({ success: false, message: 'Formule introuvable' });
    }

    const ancienPrix = updatedFormula.prixCommercial ?? updatedFormula.prixActuel ?? 'à définir';
    updatedFormula.prixCommercial = prixFixe;
    updatedFormula.lienWhatsApp = lienWhatsAppFormule(updatedFormula);
    await updatedFormula.save();

    // Journal des modifications : qui a changé le prix de vente, et quand
    await journaliser(req, {
      action: 'Modification', entite: 'Prix formule', entiteId: updatedFormula._id,
      resume: `Prix de ${updatedFormula.nom} : ${ancienPrix} -> ${prixFixe} FCFA`,
      avant: { prix: ancienPrix }, apres: { prix: prixFixe }
    });

    res.status(200).json({
      success: true,
      message: 'Prix commercial mis à jour avec succès',
      data: updatedFormula
    });
  } catch (error) {
    console.error('Erreur updateFormulaPrice:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de la mise à jour du prix.' });
  }
}

// Cycle de relance : jours entre la livraison et la relance du client (alerte à J-5 au tableau de bord).
// Réglé par l'admin ; il ne change pas les textes du site (« par mois »), qui restent dans front/src/config/formules.ts.
const CYCLE_MIN = 1;
const CYCLE_MAX = 365;

async function updateFormulaCycle(req, res) {
  try {
    const type = String(req.params.packType).toLowerCase();
    if (!TYPE_PACK.test(type)) {
      return res.status(400).json({ success: false, message: 'Type de pack invalide.' });
    }

    const { cycleJours } = req.body;
    if (!Number.isInteger(cycleJours) || cycleJours < CYCLE_MIN || cycleJours > CYCLE_MAX) {
      return res.status(400).json({
        success: false,
        message: `Le cycle doit être un nombre entier de jours, entre ${CYCLE_MIN} et ${CYCLE_MAX}.`
      });
    }

    const formule = await Formule.findOne({ slug: `ahi-${type}`, statut: 'actif' });
    if (!formule) {
      return res.status(404).json({ success: false, message: 'Formule introuvable' });
    }

    const avant = formule.cycleJours;
    if (avant === cycleJours) {
      return res.status(200).json({ success: true, message: 'Cycle de relance inchangé', data: formule });
    }
    formule.cycleJours = cycleJours;
    await formule.save();

    // Journal des modifications : qui a changé le cycle, et quand
    await journaliser(req, {
      action: 'Modification', entite: 'Formule', entiteId: formule._id,
      resume: `Cycle de relance de ${formule.nom} : ${avant} -> ${cycleJours} jours`,
      avant: { cycleJours: avant }, apres: { cycleJours }
    });

    return res.status(200).json({ success: true, message: 'Cycle de relance mis à jour', data: formule });
  } catch (error) {
    console.error('Erreur updateFormulaCycle:', error);
    return res.status(500).json({ success: false, message: 'Erreur serveur lors de la mise à jour du cycle.' });
  }
}

// Liste des packs (GET /api/admin/packs) : toute l'équipe (colonnes de quantités, simulateurs, prévision d'achats,
// idées de repas). Ordre de l'admin ; sans prix (le prix reste dans l'écran Formules, section données de base).
async function listerPacksEquipe(req, res) {
  try {
    return res.status(200).json(await listerPacks());
  } catch (error) {
    console.error('Erreur listerPacksEquipe:', error);
    return res.status(500).json({ message: 'Erreur lors du chargement des packs.' });
  }
}

// Ce qui manque pour ouvrir un pack à la commande (prix de vente, au moins un produit vendu) : message du 409, ou null
function refusOuverture(nom, prix, nbProduits) {
  const manque = [prix === null && 'le prix de vente', !nbProduits && 'les produits du pack (Référentiel)'].filter(Boolean);
  return manque.length ? `Pour ouvrir ${nom} à la commande, il manque : ${manque.join(' ; ')}.` : null;
}

// Créer un pack (POST /api/admin/formulas) : admin seulement, journalisé. Le pack est aussitôt reconnu partout
// (quantités du catalogue, import du référentiel, composition, prévision d'achats) ; « bientôt disponible » par
// défaut : visible côté client mais pas commandable tant que l'admin ne l'ouvre pas.
// `depuis` (type d'un pack existant, facultatif) : chaque produit vendu (P ou V) non supprimé de ce pack reçoit la même
// quantité pour le nouveau, dans la même transaction que la création ; sans `depuis`, le pack part vide. Un pack créé
// déjà ouvert (bientotDisponible: false) exige un prix et des produits après la copie, comme « Ouvrir à la commande » (409).
// Textes de la carte du site, facultatifs (contenuSiteService.validerTextesPack) : `emoji`, `accroche`, `repas` et
// `heures` ({ min, max }) ; complets, ils donnent sa carte automatique au pack dès son ouverture.
// Réponse : { message, pack, copies } (copies : nombre de produits copiés, 0 sans `depuis`).
async function creerPack(req, res) {
  let session = null;
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin peut créer un pack." });
    const { type, nom, cible, prix = null, cycleJours = 30, bientotDisponible = true, depuis = null, emoji, accroche, repas, heures } = req.body ?? {};
    if (typeof type !== 'string' || !TYPE_PACK.test(type)) {
      return res.status(400).json({ message: 'Identifiant du pack : minuscules et chiffres, sans accent ni espace, 2 à 20 caractères (ex. etudiant).' });
    }
    const nomPack = typeof nom === 'string' ? nom.trim() : '';
    if (nomPack.length < 2 || nomPack.length > 40) return res.status(400).json({ message: 'Nom du pack : 2 à 40 caractères (ex. AHI Étudiant).' });
    const ciblePack = typeof cible === 'string' ? cible.trim() : '';
    if (!ciblePack || ciblePack.length > 80) return res.status(400).json({ message: 'Cible du pack : 1 à 80 caractères (ex. 1 étudiant · par mois).' });
    if (prix !== null && (typeof prix !== 'number' || !Number.isFinite(prix) || prix < 0 || prix > 10000000)) {
      return res.status(400).json({ message: 'Prix invalide : nombre de FCFA, ou vide (à définir).' });
    }
    if (!Number.isInteger(cycleJours) || cycleJours < CYCLE_MIN || cycleJours > CYCLE_MAX) {
      return res.status(400).json({ message: `Le cycle doit être un nombre entier de jours, entre ${CYCLE_MIN} et ${CYCLE_MAX}.` });
    }
    if (typeof bientotDisponible !== 'boolean') return res.status(400).json({ message: '« bientotDisponible » doit valoir true ou false.' });
    const textes = validerTextesPack({ emoji, accroche, repas, heures }, { nom: nomPack, creation: true });
    if (textes.erreur) return res.status(400).json({ message: textes.erreur });
    const packs = await listerPacks();
    const source = depuis === null ? null : packs.find(p => typeof depuis === 'string' && p.type === depuis);
    if (depuis !== null && !source) return res.status(400).json({ message: 'Pack de départ inconnu : choisissez un pack existant, ou aucun (pack vide).' });
    const slug = `ahi-${type}`;
    if (await Formule.exists({ slug })) return res.status(409).json({ message: `Le pack ${slug} existe déjà.` });

    const ordre = Math.max(packs.length, ...packs.map(p => (p.ordre ?? -1) + 1)); // Après les packs existants
    const formule = new Formule({ slug, nom: nomPack, cible: ciblePack, prixActuel: prix, cycleJours, bientotDisponible, statut: 'actif', ordre, lienWhatsApp: '-', ...textes.valeurs });
    formule.lienWhatsApp = lienWhatsAppFormule(formule);
    session = await mongoose.startSession();
    session.startTransaction();
    await formule.save({ session });
    // Copie des quantités du pack de départ (type validé par TYPE_PACK : clé sûre) ; jamais MP ni EMB
    const copies = source ? (await Product.collection.updateMany(
      { deletedAt: null, type: { $in: TYPES_VENDUS }, [`quantites.${source.type}`]: { $gt: 0 } },
      [{ $set: { [`quantites.${type}`]: `$quantites.${source.type}` } }],
      { session }
    )).matchedCount : 0;
    // Créé déjà ouvert : même garde-fou que « Ouvrir à la commande » (prix et produits après la copie)
    const refus = bientotDisponible ? null : refusOuverture(nomPack, prix, copies);
    if (refus) {
      await annulerTransaction(session);
      return res.status(409).json({ message: refus });
    }
    const copie = source ? ` ; quantités copiées depuis ${source.nom} : ${copies} produit${copies > 1 ? 's' : ''}` : '';
    const { manquants } = carteAutomatique(formule.toObject());
    const carte = manquants.length ? `, textes de la carte à compléter (${manquants.join(', ')})` : ', textes de la carte renseignés';
    await journaliser(req, {
      action: 'Création', entite: 'Formule', entiteId: formule._id,
      resume: `Pack ${nomPack} (${slug}) créé : prix ${prix ?? 'à définir'}, cycle ${cycleJours} jours${bientotDisponible ? ', bientôt disponible' : ', ouvert'}${carte}${copie}`
    }, session);
    await session.commitTransaction();
    return res.status(201).json({ message: `Pack ${nomPack} créé.`, pack: (await listerPacks()).find(p => p.slug === slug), copies });
  } catch (error) {
    await annulerTransaction(session);
    if (error.code === 11000) return res.status(409).json({ message: 'Ce pack existe déjà.' });
    console.error('Erreur creerPack:', error.name, error.code ?? '');
    return res.status(500).json({ message: 'Erreur lors de la création du pack.' });
  } finally {
    session?.endSession();
  }
}

// Publication « formules » relue comme le fait le site : { valeurs } ou { erreur } (rien de publié : valeurs null)
async function lirePublicationFormules() {
  const doc = await ContenuSite.findOne({ cle: 'formules' }).select('valeurs').lean();
  return doc ? CONTENUS.formules.valider(doc.valeurs) : { valeurs: null };
}

// GET /api/admin/formulas/:packType/preparation (section données de base, lecture) : ce qu'il faut pour ouvrir le pack.
// carteSiteVisible : carte du pack affichée sur l'accueil d'après la publication effective « formules » (règle de
// cartesAffichees ; rien de publié = cartes par défaut, plus les cartes automatiques) ; null si ce contenu est illisible.
// carteSite et champsManquants : contenuSiteService.etatCarte (contenu illisible : lu comme rien de publié, comme le site).
async function getPackPreparation(req, res) {
  try {
    const type = String(req.params.packType).toLowerCase();
    if (!TYPE_PACK.test(type)) return res.status(400).json({ message: 'Type de pack invalide.' });
    const formule = await Formule.findOne({ slug: `ahi-${type}`, statut: 'actif' }).lean();
    if (!formule) return res.status(404).json({ message: 'Formule introuvable' });
    const [nbProduits, publie, packs] = await Promise.all([nbProduitsDuPack(type), lirePublicationFormules(), listerPacks()]);
    const publication = publie.valeurs ?? null;
    return res.status(200).json({
      prixVente: prixDeVente(formule),
      nbProduits,
      // Seule la carte de ce pack compte : sa carte automatique suffit
      carteSiteVisible: publie.erreur ? null : cartesAffichees(publicationEffective(publication, [formule]), packs).some(p => p.slug === formule.slug),
      ouvert: !formule.bientotDisponible,
      ...etatCarte(publication, formule)
    });
  } catch (error) {
    console.error('Erreur getPackPreparation:', error.name, error.code ?? '');
    return res.status(500).json({ message: 'Erreur lors de la lecture de la préparation du pack.' });
  }
}

// Textes de la carte du site d'un pack créé (PATCH /api/admin/formulas/:packType/carte) : admin seulement, journalisé.
// Corps : { emoji?, cible?, accroche?, repas?: { min, max }, heures?: { min, max } } (absent ou null : inchangé), aux
// règles de la carte (contenuSiteService.validerTextesPack). Ils font la carte automatique du pack tant que « Site public »
// n'a pas d'entrée pour lui ; les 3 cartes du code se règlent dans « Site public ».
// Réponse : { message, carteSite, champsManquants } (contenuSiteService.etatCarte).
const LIBELLES_CARTE = { emoji: 'emoji', cible: 'cible', phraseAccroche: 'accroche', estimationRepas: 'repas', heuresEconomisees: 'heures' };

async function updateFormulaCarte(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin peut modifier la carte d'un pack." });
    const type = String(req.params.packType).toLowerCase();
    if (!TYPE_PACK.test(type)) return res.status(400).json({ message: 'Type de pack invalide.' });
    if (SLUGS_VITRINE.includes(`ahi-${type}`)) {
      return res.status(400).json({ message: "Les cartes de l'Essentiel, de l'Équilibré et du Confort se règlent dans Site public." });
    }
    const formule = await Formule.findOne({ slug: `ahi-${type}`, statut: 'actif' }).lean();
    if (!formule) return res.status(404).json({ message: 'Formule introuvable' });
    const { valeurs, erreur } = validerTextesPack(req.body, { nom: formule.nom });
    if (erreur) return res.status(400).json({ message: erreur });
    if (!Object.keys(valeurs).length) {
      return res.status(400).json({ message: 'Indiquez au moins un texte de la carte : emoji, cible, accroche, repas ou heures.' });
    }

    const modifies = Object.keys(valeurs).filter(cle => !egal(formule[cle], valeurs[cle]));
    if (modifies.length) {
      const apres = Object.fromEntries(modifies.map(cle => [cle, valeurs[cle]]));
      await Formule.updateOne({ _id: formule._id }, { $set: apres }, { runValidators: true });
      await journaliser(req, {
        action: 'Modification', entite: 'Formule', entiteId: formule._id,
        resume: `Textes de la carte de ${formule.nom} modifiés : ${modifies.map(cle => LIBELLES_CARTE[cle]).join(', ')}`,
        avant: Object.fromEntries(modifies.map(cle => [cle, formule[cle] ?? null])), apres
      });
    }
    const etat = etatCarte((await lirePublicationFormules()).valeurs ?? null, { ...formule, ...valeurs });
    const reglee = etat.carteSite === 'publiee' || etat.carteSite === 'masquee';
    return res.status(200).json({
      message: `Textes de la carte de ${formule.nom} ${modifies.length ? 'enregistrés' : 'inchangés'}.`
        + (reglee ? ' La carte de ce pack est réglée dans Site public : ces textes ne la changent pas.' : ''),
      ...etat
    });
  } catch (error) {
    console.error('Erreur updateFormulaCarte:', error.name, error.code ?? '');
    return res.status(500).json({ message: 'Erreur lors de la modification de la carte du pack.' });
  }
}

// Ouvrir un pack à la commande, ou le repasser « bientôt disponible » (PATCH /api/admin/formulas/:packType/disponibilite) :
// admin seulement, journalisé. Un pack « bientôt disponible » est visible mais pas commandable, et n'a pas de prix
// public : sa carte n'apparaît pas sur l'accueil. Ouvrir exige un prix de vente et au moins un produit (409 sinon) ;
// repasser « bientôt disponible » reste toujours possible.
async function updateFormulaDisponibilite(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin peut ouvrir un pack à la commande." });
    const type = String(req.params.packType).toLowerCase();
    if (!TYPE_PACK.test(type)) return res.status(400).json({ message: 'Type de pack invalide.' });
    const { bientotDisponible } = req.body ?? {};
    if (typeof bientotDisponible !== 'boolean') return res.status(400).json({ message: '« bientotDisponible » doit valoir true ou false.' });
    const formule = await Formule.findOne({ slug: `ahi-${type}`, statut: 'actif' });
    if (!formule) return res.status(404).json({ message: 'Formule introuvable' });
    if (!bientotDisponible && formule.bientotDisponible) {
      const refus = refusOuverture(formule.nom, prixDeVente(formule), await nbProduitsDuPack(type));
      if (refus) return res.status(409).json({ message: refus });
    }
    if (formule.bientotDisponible !== bientotDisponible) {
      formule.bientotDisponible = bientotDisponible;
      await formule.save();
      await journaliser(req, {
        action: 'Modification', entite: 'Formule', entiteId: formule._id,
        resume: `${formule.nom} : ${bientotDisponible ? 'repassé « bientôt disponible » (non commandable)' : 'ouvert à la commande'}`,
        avant: { bientotDisponible: !bientotDisponible }, apres: { bientotDisponible }
      });
    }
    return res.status(200).json({ message: bientotDisponible ? `${formule.nom} : bientôt disponible.` : `${formule.nom} : ouvert à la commande.`, data: formule });
  } catch (error) {
    console.error('Erreur updateFormulaDisponibilite:', error.name, error.code ?? '');
    return res.status(500).json({ message: 'Erreur lors du changement de disponibilité.' });
  }
}

module.exports = {
  getPackDetails,
  getPackPreparation,
  updateFormulaPrice,
  changerPrixFormule,
  updateFormulaCycle,
  updateFormulaDisponibilite,
  updateFormulaCarte,
  listerPacksEquipe,
  creerPack
};