// Entretiens nutritionnels (étape 2) : accord distinct et révocable, questionnaire des 7 jours (SCA du PAM) et rappel de
// 24 h, parcours du client et de la nutritionniste, scores calculés à la lecture, seuils, conservation d'un an (TTL),
// effacements, droits, journal et journaux du serveur. Données fictives seulement : aucun client réel.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { demarrer, BACK } = require('./aide');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);
const A = '/api/auth/nutrition';
const N = '/api/admin/nutrition';
const JOUR = 86400 * 1000;
const AN = 365 * JOUR;
const ACCORD = { consentement: true, version: '2026-12-v1' };
const INCONNU = '0123456789abcdef01234567';
// Score : 7×2 + 3×3 + 5×1 + 2×1 + 4×4 + 1×4 + 6×0,5 + 7×0,5 = 56,5
const SCA = { feculents: 7, legumineuses: 3, legumes: 5, fruits: 2, 'viandes-poissons-oeufs': 4, laitiers: 1, sucres: 6, huiles: 7 };
const VIDE = Object.fromEntries(Object.keys(SCA).map(k => [k, null]));
const RAPPEL = [
  { moment: 'Matin', aliment: 'Bouillie de maïs fictive', quantite: '1 bol' },
  { moment: 'Midi', aliment: 'Pâte fictive', quantite: '2 boules' },
  { moment: 'Midi', aliment: 'Sauce gombo fictive', quantite: '1 louche' },
  { moment: 'Soir', aliment: 'Poisson frit fictif', quantite: '1 morceau' },
  { moment: 'Soir', aliment: 'Piment fictif', quantite: '' },
];
const classe = (familles) => RAPPEL.map((l, i) => ({ ...l, famille: familles[i] }));
const FAMILLES = ['cereales', 'cereales', 'legumes', 'poissons', 'divers']; // Diversité : 3 (« divers » hors compte)

let ctx, User, Order, AuditLog, ProfilNutrition, EntretienNutrition;
const U = {};
const c = {};
let valide; // Entretien validé du client « Test user » (D)
const profil = (userId, extra = {}) => ProfilNutrition.create({ userId, foyer: { '18-59': 2 }, consentement: { date: new Date(), version: '2026-10-v1' }, ...extra });
const accordActif = { entretiens: { actif: true, date: new Date(), version: ACCORD.version } };

before(async () => {
  ctx = await demarrer();
  [User, Order, AuditLog] = ['user', 'order', 'auditLog'].map(modele);
  ({ ProfilNutrition, EntretienNutrition } = modele('nutrition'));
  // Clients de plus, avec le mot de passe des comptes de demarrer() ; client3 et client4 sans suivi alimentaire
  const hash = await bcrypt.hash('Essai-Local-2026', 4);
  U.user = ctx.comptes.user;
  for (const nom of ['client2', 'client3', 'client4']) U[nom] = await User.create({ username: `Test ${nom}`, email: `${nom}@essai.local`, password: hash, role: 'user' });
  for (const u of [U.user, U.client2]) await profil(u._id);
  for (const role of ['admin', 'nutritionniste', 'gestionnaire', 'comptable', 'coordinateur', 'user', 'client2', 'client3', 'client4']) c[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

const put = (corps, cookie = c.user) => ctx.appel(cookie, 'PUT', `${A}/entretiens/en-cours`, corps);
const fiche = (userId = U.user._id) => ctx.appel(c.nutritionniste, 'GET', `${N}/clients/${userId}/entretiens`);

test('A. Accord : comptes clients seulement, suivi alimentaire exigé, corps contrôlé', async () => {
  verif((await ctx.appel(null, 'POST', `${A}/entretiens/accord`, ACCORD)).statut === 401, 'visiteur : 401');
  verif((await ctx.appel(null, 'GET', `${A}/entretiens`)).statut === 401, 'visiteur (lecture) : 401');
  for (const role of ['admin', 'nutritionniste']) {
    for (const [methode, chemin, corps] of [['POST', '/accord', ACCORD], ['GET', ''], ['PUT', '/en-cours', { sca: SCA }]]) {
      verif((await ctx.appel(c[role], methode, `${A}/entretiens${chemin}`, corps)).statut === 403, `${role} ${methode} ${chemin} : 403`);
    }
  }
  let r = await ctx.appel(c.client3, 'POST', `${A}/entretiens/accord`, ACCORD);
  verif(r.statut === 409 && r.json.message === "Remplissez d'abord votre suivi alimentaire.", 'sans suivi : 409', r);
  for (const corps of [{}, [], { consentement: true }, { consentement: 'oui', version: ACCORD.version }, { consentement: true, version: '2026-10-v1' }]) {
    verif((await ctx.appel(c.user, 'POST', `${A}/entretiens/accord`, corps)).statut === 400, `corps ${JSON.stringify(corps)} : 400`);
  }
  r = await put({ sca: SCA });
  verif(r.statut === 409 && r.json.message === "Donnez d'abord votre accord aux entretiens nutritionnels.", 'écriture sans accord : 409', r);
  r = await ctx.appel(c.nutritionniste, 'POST', `${N}/clients/${U.user._id}/entretiens`);
  verif(r.statut === 409 && r.json.message === "Ce client n'a pas donné son accord aux entretiens nutritionnels.", 'ouverture par l’équipe sans accord : 409', r);
  verif(await EntretienNutrition.countDocuments() === 0, 'rien enregistré');

  r = await ctx.appel(c.user, 'POST', `${A}/entretiens/accord`, ACCORD);
  verif(r.statut === 200 && r.json.message === 'Accord aux entretiens nutritionnels enregistré.', 'accord : 200', r);
  verif(r.json.accord.actif === true && r.json.accord.version === ACCORD.version && !Number.isNaN(Date.parse(r.json.accord.date)), 'accord en vigueur', r.json);
  r = await ctx.appel(c.user, 'GET', `${A}/entretiens`);
  assert.deepStrictEqual({ ...r.json, accord: { ...r.json.accord, date: typeof r.json.accord.date } },
    { accord: { actif: true, date: 'string', version: ACCORD.version }, versionEntretiens: ACCORD.version, enCours: null, valides: [] });
});

test('B. Client : saisies refusées, brouillon (famille, moyen et date ignorés), moments sans repas, envoi, isolement', async () => {
  for (const corps of [
    { sca: 'x' }, { sca: { feculents: 8 } }, { sca: { feculents: 2.5 } }, { sca: { feculents: true } }, { sca: { laitiers: -1 } },
    { rappel24h: 'x' }, { rappel24h: Array.from({ length: 41 }, () => RAPPEL[0]) }, { rappel24h: ['riz'] },
    { rappel24h: [{ ...RAPPEL[0], moment: 'Collation' }] }, { rappel24h: [{ ...RAPPEL[0], aliment: '  ' }] },
    { rappel24h: [{ ...RAPPEL[0], aliment: 'x'.repeat(81) }] }, { rappel24h: [{ ...RAPPEL[0], quantite: 'x'.repeat(41) }] },
    { rappel24h: [{ ...RAPPEL[0], quantite: 3 }] }, { rappel24h: [{ ...RAPPEL[0], aliment: 'Tisane contre le diabète' }] },
    { momentsVides: ['Nuit'] }, { momentsVides: 'Midi' }, { rappel24h: RAPPEL, momentsVides: ['Midi'] }, { envoyer: 'oui' },
  ]) {
    const r = await put(corps);
    verif(r.statut === 400 && typeof r.json.message === 'string', `${JSON.stringify(corps).slice(0, 70)} : 400`, r);
  }
  let r = await put({ rappel24h: [{ ...RAPPEL[0], moment: 'Collation' }] });
  verif(r.json.message === 'Rappel de 24 h : choisissez le moment (Matin, Midi, Soir ou Entre les repas).', 'moments du rappel', r);
  r = await put({ rappel24h: RAPPEL, momentsVides: ['Midi'] });
  verif(r.json.message === 'Rappel de 24 h : « Midi » est noté sans repas alors que des aliments y sont indiqués.', 'contradiction', r);
  verif(await EntretienNutrition.countDocuments() === 0, 'rien enregistré');

  r = await put({ sca: { feculents: 3 }, rappel24h: [{ ...RAPPEL[0], famille: 'cereales' }], momentsVides: ['Entre les repas', 'Entre les repas'],
    moyen: 'Visite', dateEntretien: '2026-12-01', statut: 'Validé' });
  verif(r.statut === 201 && r.json.message === 'Vos réponses sont enregistrées.', 'brouillon : 201', r);
  assert.deepStrictEqual(Object.keys(r.json.enCours).sort(), ['_id', 'momentsVides', 'rappel24h', 'sca', 'statut', 'updatedAt']);
  assert.deepStrictEqual([r.json.enCours.statut, r.json.enCours.sca, r.json.enCours.rappel24h, r.json.enCours.momentsVides],
    ['Brouillon', { ...VIDE, feculents: 3 }, [RAPPEL[0]], ['Entre les repas']]);
  const e = await EntretienNutrition.findOne({ userId: U.user._id }).lean();
  verif(e.rappel24h[0].famille === null && e.moyen === null && e.dateEntretien === null && e.statut === 'Brouillon', 'famille, moyen, date et statut du client ignorés', e);

  r = await put({ sca: SCA, rappel24h: RAPPEL, envoyer: true });
  verif(r.statut === 200 && r.json.enCours.statut === 'Envoyé' && r.json.message === 'Vos réponses sont envoyées à notre nutritionniste.', 'envoi : 200', r);
  r = await put({});
  verif(r.statut === 200 && r.json.enCours.statut === 'Envoyé' && r.json.enCours.rappel24h.length === 5
    && JSON.stringify(r.json.enCours.momentsVides) === '["Entre les repas"]', 'champs absents inchangés, statut gardé', r);
  verif(await EntretienNutrition.countDocuments({ userId: U.user._id }) === 1, 'un seul entretien en cours');

  // Un autre client ne voit ni ne touche rien du premier
  r = await ctx.appel(c.client2, 'GET', `${A}/entretiens`);
  verif(r.statut === 200 && r.json.accord.actif === false && r.json.enCours === null && r.json.valides.length === 0, 'client2 : rien du client 1', r);
  verif((await put({ sca: SCA }, c.client2)).statut === 409, 'client2 sans accord : 409');
  r = await ctx.appel(c.client2, 'DELETE', `${A}/entretiens/en-cours`);
  verif(r.statut === 404 && await EntretienNutrition.countDocuments({ userId: U.user._id }) === 1, 'client2 ne supprime rien du client 1', r);
});

test('C. Droits : section nutrition seulement ; rien des entretiens dans les écrans des autres rôles', async () => {
  const e = await EntretienNutrition.findOne({ userId: U.user._id }).lean();
  const routes = [
    ['GET', `${N}/clients/${U.user._id}/entretiens`], ['POST', `${N}/clients/${U.user._id}/entretiens`],
    ['PUT', `${N}/entretiens/${e._id}`, { moyen: 'Visite' }], ['POST', `${N}/entretiens/${e._id}/validation`, {}],
    ['DELETE', `${N}/entretiens/${e._id}`], ['GET', `${N}/seuils-sca`], ['PUT', `${N}/seuils-sca`, { seuil1: 1, seuil2: 2, source: 'Source fictive' }],
  ];
  for (const [methode, chemin, corps] of routes) {
    verif((await ctx.appel(null, methode, chemin, corps)).statut === 401, `visiteur ${methode} ${chemin} : 401`);
    for (const role of ['gestionnaire', 'comptable', 'coordinateur', 'user']) {
      verif((await ctx.appel(c[role], methode, chemin, corps)).statut === 403, `${role} ${methode} ${chemin} : 403`);
    }
  }
  const apres = await EntretienNutrition.findById(e._id).lean();
  verif(apres && apres.statut === 'Envoyé' && apres.moyen === null && await AuditLog.countDocuments() === 0, 'rien modifié, rien journalisé', apres);
  for (const role of ['gestionnaire', 'comptable', 'coordinateur']) {
    for (const chemin of ['/api/admin/users?limit=100', `/api/admin/users/${U.user._id}/suppression`, '/api/admin/compteurs']) {
      const r = await ctx.appel(c[role], 'GET', chemin);
      verif(r.statut === 200 && !/entretien|rappel24h|momentsVides|Envoyé/i.test(JSON.stringify(r.json)), `${role} ${chemin} : rien des entretiens`, r);
    }
  }
});

test('D. Nutritionniste : reprise sans second entretien, complément, validation refusée si incomplète, scores exacts', async () => {
  let r = await fiche();
  verif(r.statut === 200, 'fiche : 200', r);
  assert.deepStrictEqual(Object.keys(r.json).sort(), ['accord', 'entretiens', 'seuils']);
  assert.deepStrictEqual([r.json.accord.actif, r.json.seuils, r.json.entretiens.length], [true, { seuil1: null, seuil2: null, source: '' }, 1]);
  const [envoye] = r.json.entretiens;
  assert.deepStrictEqual(envoye.scores, { sca: 56.5, diversite: 0, position: null }); // Rien de classé ; seuils vides
  verif(envoye.statut === 'Envoyé' && envoye.rappel24h.every(l => l.famille === null) && envoye.moyen === null, 'réponses du client, non classées', envoye);
  for (const [cible, attendu] of [['abc', 404], [INCONNU, 404], [U.client3._id, 404]]) {
    verif((await fiche(cible)).statut === attendu && (await ctx.appel(c.nutritionniste, 'POST', `${N}/clients/${cible}/entretiens`)).statut === attendu, `${cible} : ${attendu}`);
  }

  r = await ctx.appel(c.nutritionniste, 'POST', `${N}/clients/${U.user._id}/entretiens`);
  verif(r.statut === 200 && r.json.message === 'Un entretien est déjà en cours : il est repris.' && r.json.entretien._id === envoye._id, 'entretien en cours repris', r);
  verif(await EntretienNutrition.countDocuments({ userId: U.user._id }) === 1, 'jamais un second');

  const id = envoye._id;
  const modifier = (corps) => ctx.appel(c.nutritionniste, 'PUT', `${N}/entretiens/${id}`, corps);
  const valider = (corps) => ctx.appel(c.nutritionniste, 'POST', `${N}/entretiens/${id}/validation`, corps);
  for (const corps of [{ rappel24h: [{ ...RAPPEL[0], famille: 'inconnue' }] }, { moyen: 'Courrier' }, { dateEntretien: 'hier' },
    { dateEntretien: new Date(Date.now() + 2 * JOUR).toISOString() }, { sca: { huiles: 9 } }, { momentsVides: ['Midi'] }]) {
    verif((await modifier(corps)).statut === 400, `${JSON.stringify(corps)} : 400`);
  }
  for (const cible of ['abc', INCONNU]) {
    verif((await ctx.appel(c.nutritionniste, 'PUT', `${N}/entretiens/${cible}`, {})).statut === 404, `PUT ${cible} : 404`);
    verif((await ctx.appel(c.nutritionniste, 'POST', `${N}/entretiens/${cible}/validation`, {})).statut === 404, `validation ${cible} : 404`);
  }

  // Complément : un aliment encore à classer, moyen pas encore saisi
  r = await modifier({ rappel24h: classe(['cereales', 'cereales', 'legumes', null, 'divers']) });
  verif(r.statut === 200 && r.json.entretien.scores.diversite === 2 && r.json.entretien.statut === 'Envoyé', 'complément : diversité des lignes classées', r);
  r = await valider({ dateEntretien: new Date().toISOString() });
  verif(r.statut === 400 && r.json.message === "Avant de valider : classez 1 aliment du rappel de 24 h et indiquez le moyen de l'entretien.", 'moyen obligatoire', r);
  r = await modifier({ sca: { ...SCA, laitiers: null, fruits: '' }, rappel24h: classe(FAMILLES) });
  r = await valider({ moyen: 'Téléphone' });
  verif(r.statut === 400 && r.json.message === "Avant de valider : répondez à 2 groupes d'aliments et indiquez la date de l'entretien.", '8 groupes et date obligatoires', r);
  verif((await EntretienNutrition.findById(id).lean()).statut === 'Envoyé', 'refus : rien validé');

  await modifier({ sca: SCA });
  const date = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  r = await valider({ dateEntretien: date, moyen: 'WhatsApp' });
  verif(r.statut === 200 && r.json.message === 'Entretien validé.', 'validation : 200', r);
  valide = r.json.entretien;
  assert.deepStrictEqual([valide.statut, valide.moyen, valide.dateEntretien, valide.validePar?.username, typeof valide.valideLe],
    ['Validé', 'WhatsApp', date, 'Test nutritionniste', 'string']);
  assert.deepStrictEqual(valide.scores, { sca: 56.5, diversite: 3, position: null });
  verif((await valider({})).statut === 409, 'déjà validé : 409');

  // Correction d'un entretien validé : il reste validé et complet
  r = await modifier({ rappel24h: classe(['cereales', 'cereales', 'legumes', null, 'divers']) });
  verif(r.statut === 400 && r.json.message === 'Un entretien validé doit rester complet : classez 1 aliment du rappel de 24 h.', 'correction incomplète : 400', r);
  r = await modifier({ sca: { ...SCA, fruits: 4 } });
  verif(r.statut === 200 && r.json.entretien.statut === 'Validé' && r.json.entretien.scores.sca === 58.5, 'correction : statut gardé, score recalculé', r);
  await modifier({ sca: SCA });

  // Côté client : réponses seulement ; l'entretien validé ne se modifie plus, une saisie en ouvre un autre
  r = await ctx.appel(c.user, 'GET', `${A}/entretiens`);
  verif(r.json.enCours === null && r.json.valides.length === 1, 'validé : plus en cours', r);
  assert.deepStrictEqual(Object.keys(r.json.valides[0]).sort(), ['_id', 'dateEntretien', 'momentsVides', 'rappel24h', 'sca']);
  assert.deepStrictEqual([r.json.valides[0].sca, r.json.valides[0].rappel24h, r.json.valides[0].dateEntretien], [SCA, RAPPEL, date]);
  verif(!/score|position|diversite|moyen|famille|valide(Par|Le)/.test(JSON.stringify(r.json)), 'ni score, ni position, ni classement, ni moyen', r.json);
  r = await put({ sca: { feculents: 1 } });
  verif(r.statut === 201 && r.json.enCours._id !== id, 'nouvel entretien en cours', r);
  const garde = await EntretienNutrition.findById(id).lean();
  verif(garde.statut === 'Validé' && garde.sca.feculents === 7, 'entretien validé inchangé', garde);
  r = await ctx.appel(c.user, 'DELETE', `${A}/entretiens/en-cours`);
  verif(r.statut === 200 && await EntretienNutrition.countDocuments({ userId: U.user._id }) === 1, 'en cours supprimé, validé gardé', r);
  verif((await ctx.appel(c.user, 'DELETE', `${A}/entretiens/en-cours`)).statut === 404, 'plus rien en cours : 404');
});

test('E. Seuils du SCA : vides, contrôlés, positions exactes, journalisés, absents des paramètres des simulateurs', async () => {
  const S = `${N}/seuils-sca`;
  let r = await ctx.appel(c.nutritionniste, 'GET', S);
  assert.deepStrictEqual([r.statut, r.json], [200, { seuil1: null, seuil2: null, source: '' }]);
  for (const corps of [{ seuil1: 35, seuil2: 21, source: 'Source fictive' }, { seuil1: 21, seuil2: 21, source: 'Source fictive' },
    { seuil1: -1, seuil2: 35, source: 'Source fictive' }, { seuil1: 21, seuil2: 113, source: 'Source fictive' }, { seuil1: 21, seuil2: 35 },
    { seuil1: 21, seuil2: 35, source: 'ab' }, { seuil1: 21, seuil2: 35, source: 'x'.repeat(201) }, { seuil1: 21, source: 'Source fictive' },
    { seuil1: 'vingt', seuil2: 35, source: 'Source fictive' }]) {
    verif((await ctx.appel(c.nutritionniste, 'PUT', S, corps)).statut === 400, `${JSON.stringify(corps).slice(0, 60)} : 400`);
  }
  const position = async () => (await fiche()).json.entretiens[0].scores.position;
  verif(await position() === null, 'seuils vides : position null');
  // Score 56,5 ; un score égal à un seuil reste dans la tranche du dessous (convention du PAM)
  for (const [seuil1, seuil2, attendu] of [[21, 35, 'au-dessus-seuil-2'], [50, 56.5, 'entre-seuils'], ['56,5', 60, 'sous-seuil-1'], [56, 57, 'entre-seuils']]) {
    r = await ctx.appel(c.nutritionniste, 'PUT', S, { seuil1, seuil2, source: 'Source fictive des tests' });
    verif(r.statut === 200 && r.json.message === 'Seuils enregistrés.', `${seuil1} et ${seuil2} : 200`, r);
    verif(await position() === attendu, `${seuil1} et ${seuil2} : ${attendu}`);
  }
  r = await ctx.appel(c.admin, 'PUT', S, { seuil1: 21, seuil2: 35, source: '  PAM, valeurs fictives des tests  ' });
  assert.deepStrictEqual(r.json.seuils, { seuil1: 21, seuil2: 35, source: 'PAM, valeurs fictives des tests' });
  r = await ctx.appel(c.admin, 'PUT', S, { seuil1: '21', seuil2: 35, source: 'PAM, valeurs fictives des tests' });
  verif(r.statut === 200 && r.json.message === 'Aucun changement.', 'aucun changement', r);
  const journal = await AuditLog.find({ entite: 'Seuils du SCA' }).sort({ createdAt: 1, _id: 1 }).lean();
  assert.deepStrictEqual(journal.map(j => [j.action, j.resume]), [
    ['Modification', 'Seuils du SCA : 21 et 35 (source : Source fictive des tests)'],
    ['Modification', 'Seuils du SCA : 50 et 56,5 (source : Source fictive des tests)'],
    ['Modification', 'Seuils du SCA : 56,5 et 60 (source : Source fictive des tests)'],
    ['Modification', 'Seuils du SCA : 56 et 57 (source : Source fictive des tests)'],
    ['Modification', 'Seuils du SCA : 21 et 35 (source : PAM, valeurs fictives des tests)'],
  ]);
  assert.deepStrictEqual(journal.at(-1).apres, { seuil1: 21, seuil2: 35, source: 'PAM, valeurs fictives des tests' });
  for (const role of ['admin', 'comptable', 'coordinateur']) {
    const p = await ctx.appel(c[role], 'GET', '/api/admin/parametres');
    verif(p.statut === 200 && !('seuilsSca' in p.json), `${role} : paramètres sans les seuils`, p.json);
  }
  r = await ctx.appel(c.nutritionniste, 'PUT', S, { seuil1: null, seuil2: '', source: '' });
  verif(r.statut === 200 && r.json.seuils.seuil1 === null && await position() === null, 'retirés : position null', r);
  verif((await AuditLog.findOne({ entite: 'Seuils du SCA' }).sort({ _id: -1 }).lean()).resume === 'Seuils du SCA retirés', 'retrait journalisé');
});

test('F. Conservation : un an après la plus récente des dates (entretien ou réponses), pour tous les entretiens du client', async () => {
  const index = (await EntretienNutrition.collection.indexes()).find(i => i.name === 'effacement_un_an_apres_le_dernier_entretien');
  verif(index && JSON.stringify(index.key) === '{"supprimerLe":1}' && index.expireAfterSeconds === 0, 'index TTL', index);

  verif((await ctx.appel(c.client2, 'POST', `${A}/entretiens/accord`, ACCORD)).statut === 200, 'accord de client2');
  const ilYa = (jours) => new Date(Date.now() - jours * JOUR);
  const anciens = await EntretienNutrition.create([200, 100].map(j => ({
    userId: U.client2._id, statut: 'Validé', sca: SCA, moyen: 'Visite', dateEntretien: ilYa(j), reponsesLe: ilYa(j), supprimerLe: new Date(ilYa(j).getTime() + AN),
  })));
  const conservation = async () => (await EntretienNutrition.find({ userId: U.client2._id }).lean()).map(e => e.supprimerLe.getTime());
  const proche = (t, attendu) => Math.abs(t - attendu) < 60 * 1000;

  // Entretien ouvert par l'équipe, sans date : un an après sa création, pour les trois (réponses jamais revues comprises)
  const avant = Date.now();
  let r = await ctx.appel(c.nutritionniste, 'POST', `${N}/clients/${U.client2._id}/entretiens`);
  verif(r.statut === 201 && r.json.message === 'Entretien ouvert.' && r.json.entretien.statut === 'Brouillon', 'ouverture : 201', r);
  let t = await conservation();
  verif(t.length === 3 && new Set(t).size === 1 && proche(t[0], avant + AN), 'un an après les dernières réponses, pour les 3', t);
  verif(proche(Date.parse(r.json.entretien.supprimerLe), avant + AN), 'date d’effacement renvoyée à jour', r.json.entretien);

  // Date d'entretien plus récente que les réponses (demain au plus) : un an après elle
  const demain = new Date(Date.now() + 20 * 3600 * 1000);
  r = await ctx.appel(c.nutritionniste, 'PUT', `${N}/entretiens/${r.json.entretien._id}`, { dateEntretien: demain.toISOString() });
  t = await conservation();
  verif(r.statut === 200 && new Set(t).size === 1 && t[0] === demain.getTime() + AN, 'un an après la date d’entretien la plus récente', t);

  // Suppression du plus récent : recalcul sur ceux qui restent (le dernier date d'il y a 100 jours)
  r = await ctx.appel(c.nutritionniste, 'DELETE', `${N}/entretiens/${r.json.entretien._id}`);
  t = await conservation();
  verif(r.statut === 200 && t.length === 2 && new Set(t).size === 1 && t[0] === anciens[1].dateEntretien.getTime() + AN, 'recalculée sur ceux qui restent', t);
  verif((await ctx.appel(c.nutritionniste, 'DELETE', `${N}/entretiens/${anciens[0]._id}x`)).statut === 404, 'identifiant invalide : 404');
});

test('G. Liste des clients suivis : entretienEnvoye et dernierEntretien', async () => {
  verif((await put({ sca: SCA, envoyer: true }, c.client2)).statut === 201, 'client2 envoie ses réponses');
  const r = await ctx.appel(c.nutritionniste, 'GET', `${N}/clients`);
  const parNom = Object.fromEntries(r.json.map(x => [x.nom, x]));
  const dernier = (await EntretienNutrition.findOne({ userId: U.client2._id, statut: 'Validé' }).sort({ dateEntretien: -1 }).lean()).dateEntretien.toISOString();
  assert.deepStrictEqual([parNom['Test user'].entretienEnvoye, parNom['Test user'].dernierEntretien], [false, valide.dateEntretien]);
  assert.deepStrictEqual([parNom['Test client2'].entretienEnvoye, parNom['Test client2'].dernierEntretien], [true, dernier]);
  verif((await ctx.appel(c.gestionnaire, 'GET', `${N}/clients`)).statut === 403, 'gestionnaire : 403');
});

test('H. Effacements : retrait de l’accord, suivi supprimé, suivi inactif, suppression et anonymisation du compte', async () => {
  // Retrait de l'accord : accord retiré, tous les entretiens effacés ; toujours possible
  verif(await EntretienNutrition.countDocuments({ userId: U.client2._id }) === 3, 'client2 : 3 entretiens');
  let r = await ctx.appel(c.client2, 'DELETE', `${A}/entretiens/accord`);
  verif(r.statut === 200 && r.json.message === 'Accord retiré : vos entretiens nutritionnels sont effacés.' && await EntretienNutrition.countDocuments({ userId: U.client2._id }) === 0, 'retrait : entretiens effacés', r);
  assert.deepStrictEqual((await ProfilNutrition.findOne({ userId: U.client2._id }).lean()).entretiens, { actif: false, date: null, version: '' });
  verif((await ctx.appel(c.client2, 'DELETE', `${A}/entretiens/accord`)).statut === 200 && (await ctx.appel(c.client3, 'DELETE', `${A}/entretiens/accord`)).statut === 200, 'deux fois, ou sans suivi : 200');
  verif((await put({ sca: SCA }, c.client2)).statut === 409, 'plus d’écriture sans accord');

  // « Supprimer mes réponses » : profil, journal de suivi et entretiens
  verif(await EntretienNutrition.countDocuments({ userId: U.user._id }) === 1, 'Test user : 1 entretien validé');
  r = await ctx.appel(c.user, 'DELETE', A);
  verif(r.statut === 200 && await EntretienNutrition.countDocuments({ userId: U.user._id }) === 0 && !(await ProfilNutrition.exists({ userId: U.user._id })), 'suivi supprimé : entretiens effacés', r);

  // Suivi effacé automatiquement (12 mois sans commande livrée) : ses entretiens aussi, journal en nombres seulement
  const ilYa = (mois) => { const d = new Date(); d.setMonth(d.getMonth() - mois); return d; };
  const inactif = await User.create({ username: 'Client inactif fictif', email: 'inactif@essai.local', password: 'x', role: 'user' });
  const pi = await profil(inactif._id, accordActif);
  await ProfilNutrition.collection.updateOne({ _id: pi._id }, { $set: { createdAt: ilYa(13) } });
  await EntretienNutrition.create([{ userId: inactif._id, statut: 'Validé', sca: SCA, moyen: 'Visite', dateEntretien: ilYa(2) }, { userId: inactif._id }]);
  r = await ctx.appel(c.nutritionniste, 'GET', `${N}/clients`);
  verif(r.statut === 200 && await EntretienNutrition.countDocuments({ userId: inactif._id }) === 0 && !(await ProfilNutrition.exists({ userId: inactif._id })), 'suivi inactif : entretiens effacés', r);
  const ligne = await AuditLog.findOne({ entite: 'Suivi alimentaire' }).lean();
  assert.deepStrictEqual([ligne.resume, ligne.apres], ['Effacement automatique : 1 suivi alimentaire sans commande livrée depuis 12 mois (questionnaire et journal de suivi), 2 entretiens nutritionnels effacés', { nombre: 1, entretiens: 2 }]);

  // Suppression du compte : avec commandes (anonymisé) comme sans commande (supprimé), les entretiens sont effacés
  const avecCommande = await User.create({ username: 'Client avec commande fictif', email: 'avec-commande@essai.local', password: 'x', role: 'user' });
  const sansCommande = await User.create({ username: 'Client sans commande fictif', email: 'sans-commande@essai.local', password: 'x', role: 'user' });
  await Order.create({ userId: avecCommande._id, reference: 'CMD-E01', formule: 'AHI ESSENTIEL', formuleSlug: 'ahi-essentiel', total: 1000, modePaiement: 'Mobile Money', statut: 'Livrée' });
  for (const u of [avecCommande, sansCommande]) {
    await profil(u._id, accordActif);
    await EntretienNutrition.create({ userId: u._id, sca: SCA, statut: 'Envoyé' });
  }
  r = await ctx.appel(c.gestionnaire, 'GET', `/api/admin/users/${avecCommande._id}/suppression`);
  assert.deepStrictEqual(Object.keys(r.json).sort(), ['avis', 'bonus', 'commandes', 'commandesEnCours', 'complete', 'nom', 'suivi', 'vip']);
  for (const [u, complete] of [[avecCommande, false], [sansCommande, true]]) {
    r = await ctx.appel(c.admin, 'POST', `/api/admin/users/${u._id}/suppression`, { motif: 'Demande fictive' });
    verif(r.statut === 200 && r.json.complete === complete && await EntretienNutrition.countDocuments({ userId: u._id }) === 0, `${complete ? 'suppression' : 'anonymisation'} : entretiens effacés`, r);
  }
  verif((await User.findById(avecCommande._id).lean())?.supprimeLe && !(await User.exists({ _id: sansCommande._id })), 'compte anonymisé gardé, compte sans commande supprimé');
});

test('I. Journal : l’action seulement, ni réponse, ni score, ni nom ; journaux du serveur sans réponse', async () => {
  const lignes = await AuditLog.find({ entite: 'Entretien nutritionnel' }).sort({ createdAt: 1, _id: 1 }).lean();
  assert.deepStrictEqual([...new Set(lignes.map(l => `${l.action} : ${l.resume}`))].sort(), [
    'Création : Entretien nutritionnel ouvert', 'Modification : Entretien nutritionnel modifié',
    'Suppression : Entretien nutritionnel supprimé', 'Validation : Entretien nutritionnel validé',
  ]);
  verif(lignes.every(l => l.entiteId === '' && l.avant === null && l.apres === null), 'ni identifiant, ni avant, ni après', lignes);
  const journal = JSON.stringify(await AuditLog.find({ entite: { $ne: 'Seuils du SCA' } }).lean());
  // Les dates du journal (« …:56.532Z ») sont retirées : sinon « 56.5 » y apparaît une fois sur cent environ
  verif(!/fictif|fictive|Test (user|client)|56[.,]5|Téléphone|WhatsApp|Visite/.test(journal.replace(/Demande fictive/g, '').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, '')), 'aucune réponse, aucun score, aucun nom de client', journal);
  verif(!/Bouillie|Poisson frit|Sauce gombo|diabète/.test(ctx.journal()), 'journaux du serveur sans réponse', ctx.journal());
});

test('J. Limite : 60 écritures par compte en 10 minutes ; le retrait de l’accord n’est jamais limité', async () => {
  const essai = (ip) => fetch(`${ctx.api}${A}/entretiens/accord`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c.client4, 'X-Forwarded-For': ip }, body: JSON.stringify(ACCORD),
  });
  for (let i = 1; i <= 60; i++) verif((await essai('203.0.113.7')).status === 409, `essai ${i} : 409 (sans suivi)`);
  const r = await essai('203.0.113.8');
  verif(r.status === 429 && /Trop d'enregistrements/.test((await r.json()).message), '61e : 429', r.status);
  verif((await ctx.appel(c.client4, 'DELETE', `${A}/entretiens/accord`)).statut === 200, 'retrait : 200');
});
