const crypto = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../../models/user');
const Order = require('../../models/order');
const { EnvoiGroupe, CANAUX, TYPES } = require('../../models/envoiGroupe');
const emailService = require('../../services/emailServices');
const { lienDesabonnement, desinscrire } = require('../../services/desabonnementService');
const { journaliser } = require('../../services/journalService');
const { echapperRegex, normaliserTelephone } = require('../../utils/texte');
const { filtrePeriode } = require('../../utils/dates');
const { clientsLivres, peutRecevoirOffre } = require('../../services/offresService');
const { numerosOpposes } = require('../../services/prospectionService');

// Messages groupés aux clients (section « messages » : admin et coordinateur). E-mail par Resend en un appel groupé,
// WhatsApp par une file de liens wa.me que l'équipe ouvre un par un. Contrat : docs-internes/admin/CONTRAT-messages-groupes.md.
// Jamais d'adresse e-mail ni de numéro dans les journaux.

const TEXTE_MAX = 2000;
const OBJET_MAX = 120;
const DESTINATAIRES_MAX = 500;
const EMAILS_MAX = 100; // Un appel groupé de Resend, et la limite du plan gratuit
const CLIENTS_MAX = 1000;
const HISTORIQUE_MAX = 50;
const LIGNE_STOP = 'Pour ne plus recevoir ces messages, répondez STOP.';
const SLUG = /^[a-z0-9-]{1,60}$/;
const DOUBLON_MS = 2 * 60 * 1000;
const DEJA_ENVOYE = "Ce message vient d'être envoyé.";
const envoisEnCours = new Set(); // Empreintes (auteur, type, objet, texte, destinataires) des envois en cours de traitement

const idValide = (valeur) => typeof valeur === 'string' && mongoose.isObjectIdOrHexString(valeur);
const vide = (valeur) => valeur === undefined || valeur === '';
// Clients qui peuvent recevoir un message groupé
const ELIGIBLES = { role: 'user', actif: { $ne: false }, desinscritMessagesLe: null };

// {prenom} : premier mot du nom du compte (fonction de remplacement : un « $& » dans un nom reste tel quel)
function personnaliser(texte, username) {
  const prenom = String(username ?? '').trim().split(/\s+/)[0] || '';
  return texte.replaceAll('{prenom}', () => prenom);
}

const texteWhatsApp = (texte, username) => `${personnaliser(texte, username)}\n\n${LIGNE_STOP}`;

function compteurs(destinataires) {
  const n = (champ, valeur) => destinataires.filter(d => d[champ] === valeur).length;
  return {
    destinataires: destinataires.length,
    emailEnvoyes: n('email', 'envoye'), emailEchecs: n('email', 'echec'),
    whatsappFait: n('whatsapp', 'fait'), whatsappAFaire: n('whatsapp', 'a_faire')
  };
}

// Détail d'un envoi (POST et GET /messages/:id) ; null s'il n'existe pas. Un numéro entré dans la liste d'opposition
// de la prospection (STOP) après l'envoi sort de la file WhatsApp : plus de lien pour lui.
async function detail(id) {
  const e = await EnvoiGroupe.findById(id)
    .populate('auteur', 'username')
    .populate('destinataires.user', 'username telephone')
    .lean();
  if (!e) return null;
  const opposes = await numerosOpposes(e.destinataires.filter(d => d.whatsapp === 'a_faire').map(d => d.user?.telephone || ''));
  for (const d of e.destinataires) if (d.whatsapp === 'a_faire' && opposes.has(normaliserTelephone(d.user?.telephone))) d.whatsapp = null;
  return {
    _id: e._id, createdAt: e.createdAt, auteur: e.auteur?.username ?? 'Compte supprimé',
    type: e.type, canaux: e.canaux, objet: e.objet, texte: e.texte,
    destinataires: e.destinataires.map(d => ({
      user: d.user?._id ?? null,
      username: d.user?.username ?? 'Compte supprimé',
      telephone: d.user?.telephone || '',
      email: d.email, erreur: d.erreur || '', whatsapp: d.whatsapp,
      texteWhatsApp: texteWhatsApp(e.texte, d.user?.username)
    }))
  };
}

// GET /api/admin/messages/clients?zone=&commandes=avec|sans&formule=&vip=1&du=&au=&recherche=
// -> { clients: [{ _id, username, telephone, zone, vip, inscritLe, desinscritLe }], total, tronque } (sans e-mail)
async function listerClients(req, res) {
  try {
    const q = req.query;
    if (['zone', 'commandes', 'formule', 'vip', 'du', 'au', 'recherche'].some(c => !vide(q[c]) && typeof q[c] !== 'string')) {
      return res.status(400).json({ message: 'Filtre invalide.' });
    }
    const periode = filtrePeriode(q);
    if (!periode) return res.status(400).json({ message: 'Date invalide (format AAAA-MM-JJ).' });
    const filtre = { role: 'user', actif: { $ne: false }, ...periode };

    if (!vide(q.zone)) {
      if (!SLUG.test(q.zone)) return res.status(400).json({ message: 'Zone invalide.' });
      filtre.zone = q.zone;
    }
    if (!vide(q.vip)) {
      if (q.vip !== '1') return res.status(400).json({ message: 'Filtre VIP invalide.' });
      filtre['vip.actif'] = true;
    }
    if (!vide(q.commandes) && !['avec', 'sans'].includes(q.commandes)) return res.status(400).json({ message: 'Filtre des commandes invalide.' });
    if (!vide(q.formule)) {
      if (!SLUG.test(q.formule)) return res.status(400).json({ message: 'Formule invalide.' });
      if (q.commandes === 'sans') return res.status(400).json({ message: 'Une formule se choisit avec « Avec commande ».' });
    }
    const commandes = vide(q.formule) ? q.commandes : 'avec';
    if (commandes === 'avec' || commandes === 'sans') {
      // Commande non annulée (ni annulée par son statut, ni supprimée) ; de cette formule si elle est donnée
      const ids = await Order.distinct('userId', { statut: { $ne: 'Annulée' }, deletedAt: null, ...(!vide(q.formule) && { formuleSlug: q.formule }) });
      filtre._id = commandes === 'avec' ? { $in: ids } : { $nin: ids };
    }
    const recherche = (q.recherche || '').trim().slice(0, 60);
    if (recherche) {
      const numero = recherche.replace(/[\s.+()-]/g, '');
      filtre.$or = [
        { username: { $regex: echapperRegex(recherche), $options: 'i' } },
        ...(numero ? [{ telephone: { $regex: echapperRegex(numero) } }] : [])
      ];
    }

    const [clients, total] = await Promise.all([
      User.find(filtre).select('username telephone zone vip.actif createdAt desinscritMessagesLe accepteOffresLe refusOffresLe')
        .sort({ createdAt: -1, _id: -1 }).limit(CLIENTS_MAX).lean(),
      User.countDocuments(filtre)
    ]);
    const livres = await clientsLivres(clients.map(c => c._id));
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      clients: clients.map(c => ({
        _id: c._id, username: c.username, telephone: c.telephone || '', zone: c.zone ?? null,
        vip: c.vip?.actif === true, inscritLe: c.createdAt, desinscritLe: c.desinscritMessagesLe ?? null,
        offres: peutRecevoirOffre(c, livres)
      })),
      total,
      tronque: total > clients.length
    });
  } catch (error) {
    console.error('Erreur listerClients (messages):', error);
    return res.status(500).json({ message: 'Erreur lors du chargement des clients.' });
  }
}

// POST /api/admin/messages { type, canaux, objet, texte, destinataires: [userId…] } -> détail de l'envoi
async function envoyer(req, res) {
  try {
    const { type, canaux, objet, texte, destinataires } = req.body ?? {};
    if (!TYPES.includes(type)) return res.status(400).json({ message: 'Choisissez le type du message : information ou offre.' });
    if (!Array.isArray(canaux) || !canaux.length || new Set(canaux).size !== canaux.length || !canaux.every(c => CANAUX.includes(c))) {
      return res.status(400).json({ message: "Choisissez l'e-mail, WhatsApp ou les deux." });
    }
    const parEmail = canaux.includes('email');
    const t = typeof texte === 'string' ? texte.trim() : '';
    if (!t || t.length > TEXTE_MAX) return res.status(400).json({ message: `Le texte doit faire de 1 à ${TEXTE_MAX} caractères.` });
    if (!vide(objet) && typeof objet !== 'string') return res.status(400).json({ message: 'Objet invalide.' });
    const o = (objet || '').trim();
    if (o.length > OBJET_MAX || (parEmail && !o)) return res.status(400).json({ message: `L'objet de l'e-mail doit faire de 1 à ${OBJET_MAX} caractères.` });
    if (!Array.isArray(destinataires) || !destinataires.length || destinataires.length > DESTINATAIRES_MAX) {
      return res.status(400).json({ message: `Choisissez de 1 à ${DESTINATAIRES_MAX} destinataires.` });
    }
    if (!destinataires.every(idValide)) return res.status(400).json({ message: 'Destinataire invalide.' });
    if (new Set(destinataires).size !== destinataires.length) return res.status(400).json({ message: 'Un client est coché deux fois.' });
    if (parEmail && destinataires.length > EMAILS_MAX) return res.status(400).json({ message: `${EMAILS_MAX} destinataires au plus par envoi d'e-mails.` });

    const clients = await User.find({ _id: { $in: destinataires }, ...ELIGIBLES }).select('username email telephone accepteOffresLe refusOffresLe').lean();
    const exclus = destinataires.length - clients.length;
    if (exclus) {
      return res.status(400).json({ message: exclus > 1 ? `${exclus} destinataires ne peuvent plus recevoir de message.` : '1 destinataire ne peut plus recevoir de message.' });
    }
    // Offre : accord donné ou commande livrée, contrôlé ici quel que soit l'écran
    if (type === 'offre') {
      const livres = await clientsLivres(destinataires);
      const sansAccord = clients.filter(c => !peutRecevoirOffre(c, livres)).length;
      if (sansAccord) {
        return res.status(400).json({ message: sansAccord > 1 ? `${sansAccord} destinataires ne peuvent pas recevoir d'offre.` : "1 destinataire ne peut pas recevoir d'offre." });
      }
    }
    const parId = new Map(clients.map(c => [String(c._id), c]));
    const ordre = destinataires.map(id => parId.get(id));

    // Double envoi (double clic, nouvel essai) : même auteur, type, objet, texte et ensemble de destinataires (ordre
    // indifférent) depuis moins de 2 minutes ; un autre lot de clients avec le même texte passe. Le verrou en mémoire couvre
    // deux requêtes simultanées. shortcut: verrou valable pour une seule instance de l'API, passer à un verrou en base si l'API tourne sur plusieurs instances
    const ensemble = [...destinataires].sort().join(',');
    const cle = crypto.createHash('sha256').update(JSON.stringify([req.user.id, type, o, t, ensemble])).digest('base64url');
    if (envoisEnCours.has(cle)) return res.status(409).json({ message: DEJA_ENVOYE });
    envoisEnCours.add(cle);
    try {
      const recents = await EnvoiGroupe.find({ auteur: req.user.id, type, objet: o, texte: t, createdAt: { $gte: new Date(Date.now() - DOUBLON_MS) } })
        .select('destinataires.user').lean();
      if (recents.some(e => e.destinataires.map(d => String(d.user)).sort().join(',') === ensemble)) {
        return res.status(409).json({ message: DEJA_ENVOYE });
      }
      return await creerEtEnvoyer(req, res, { type, canaux, o, t, ordre });
    } finally {
      envoisEnCours.delete(cle);
    }
  } catch (error) {
    console.error('Erreur envoyer (messages):', error);
    return res.status(500).json({ message: "Erreur lors de l'envoi du message." });
  }
}

// Suite de envoyer(), une fois les contrôles passés : enregistrement, appel groupé à Resend, journal
async function creerEtEnvoyer(req, res, { type, canaux, o, t, ordre }) {
  const parEmail = canaux.includes('email');
  // Enregistré avant l'envoi : un envoi interrompu reste visible (e-mail sans statut). Pas de lien WhatsApp vers un
  // numéro de la liste d'opposition de la prospection : un STOP vaut pour le numéro, quelle que soit sa source.
  const opposes = canaux.includes('whatsapp') ? await numerosOpposes(ordre.map(c => c.telephone || '')) : new Set();
  const envoi = await EnvoiGroupe.create({
    auteur: req.user.id, type, canaux, objet: o, texte: t,
    destinataires: ordre.map(c => ({
      user: c._id, whatsapp: canaux.includes('whatsapp') && c.telephone && !opposes.has(normaliserTelephone(c.telephone)) ? 'a_faire' : null
    }))
  });

  if (parEmail) {
    const resultat = await emailService.envoyerMessagesGroupes(ordre.map(c => emailService.messageGroupe({
      to: c.email, objet: personnaliser(o, c.username), texte: personnaliser(t, c.username), lien: lienDesabonnement(c._id)
    })));
    envoi.destinataires.forEach((d, i) => {
      if (resultat.ids) Object.assign(d, { email: 'envoye', idResend: resultat.ids[i] || '' });
      else Object.assign(d, { email: 'echec', erreur: String(resultat.erreur || 'Erreur inconnue').slice(0, 200) });
    });
    await envoi.save();
  }

  const c = compteurs(envoi.destinataires);
  const nb = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`; // 0 et 1 au singulier
  const bilans = [
    ...(parEmail ? [`e-mail : ${nb(c.emailEnvoyes, 'envoyé')}, ${nb(c.emailEchecs, 'échec')}`] : []),
    ...(canaux.includes('whatsapp') ? [`WhatsApp : ${c.whatsappAFaire} à envoyer`] : [])
  ];
  await journaliser(req, {
    action: 'Création', entite: 'Message groupé', entiteId: envoi._id,
    resume: `Message groupé (${type})${o ? ` « ${o} »` : ''} : ${nb(c.destinataires, 'destinataire')} (${bilans.join(' ; ')})`
  });
  return res.status(201).json(await detail(envoi._id));
}

// GET /api/admin/messages -> les 50 derniers envois et leurs compteurs
async function listerEnvois(req, res) {
  try {
    const envois = await EnvoiGroupe.find().sort({ createdAt: -1, _id: -1 }).limit(HISTORIQUE_MAX).populate('auteur', 'username').lean();
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(envois.map(e => ({
      _id: e._id, createdAt: e.createdAt, auteur: e.auteur?.username ?? 'Compte supprimé',
      type: e.type, canaux: e.canaux, objet: e.objet, extrait: e.texte.slice(0, 80), compteurs: compteurs(e.destinataires)
    })));
  } catch (error) {
    console.error('Erreur listerEnvois (messages):', error);
    return res.status(500).json({ message: "Erreur lors du chargement de l'historique des messages." });
  }
}

// GET /api/admin/messages/:id
async function detailEnvoi(req, res) {
  try {
    const envoi = idValide(req.params.id) ? await detail(req.params.id) : null;
    if (!envoi) return res.status(404).json({ message: 'Message introuvable.' });
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(envoi);
  } catch (error) {
    console.error('Erreur detailEnvoi (messages):', error);
    return res.status(500).json({ message: 'Erreur lors du chargement du message.' });
  }
}

// PATCH /api/admin/messages/:id/whatsapp/:userId { fait } : suivi de la file WhatsApp (sans journal)
async function marquerWhatsapp(req, res) {
  try {
    const { id, userId } = req.params;
    if (typeof req.body?.fait !== 'boolean') return res.status(400).json({ message: 'Indiquez si le message est envoyé (fait : true ou false).' });
    const envoi = idValide(id) && idValide(userId) ? await EnvoiGroupe.findById(id) : null;
    const d = envoi?.destinataires.find(x => String(x.user) === userId);
    if (!d) return res.status(404).json({ message: 'Destinataire introuvable.' });
    if (d.whatsapp === null) return res.status(409).json({ message: "Ce client n'est pas dans la file WhatsApp." });
    d.whatsapp = req.body.fait ? 'fait' : 'a_faire';
    await envoi.save();
    return res.status(200).json({ user: userId, whatsapp: d.whatsapp });
  } catch (error) {
    console.error('Erreur marquerWhatsapp (messages):', error);
    return res.status(500).json({ message: 'Erreur lors de la mise à jour de la file WhatsApp.' });
  }
}

// POST /api/admin/messages/desinscription/:userId : le client a répondu STOP. Pas de réinscription par l'équipe.
async function desinscrireClient(req, res) {
  try {
    const { userId } = req.params;
    const client = idValide(userId) ? await User.exists({ _id: userId, role: 'user' }) : null;
    if (!client) return res.status(404).json({ message: 'Client introuvable.' });
    if (await desinscrire(userId)) {
      await journaliser(req, {
        action: 'Modification', entite: 'Client', entiteId: userId,
        resume: 'Désinscription des messages groupés enregistrée (réponse STOP)'
      });
    }
    return res.status(200).json({ ok: true, desinscrit: true });
  } catch (error) {
    console.error('Erreur desinscrireClient (messages):', error);
    return res.status(500).json({ message: 'Erreur lors de la désinscription du client.' });
  }
}

module.exports = { listerClients, envoyer, listerEnvois, detailEnvoi, marquerWhatsapp, desinscrireClient };
