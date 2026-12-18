// Onglets de l'écran Commandes de l'admin (GET /api/admin/commandes?statut=…) : « Annulée » suit le statut,
// « Archivées » liste les commandes supprimées sans être annulées, « Toutes » et les autres onglets ne montrent que
// les commandes actives. Données fictives.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { demarrer, BACK } = require('./aide');

const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);
let ctx, cookie;

before(async () => {
  ctx = await demarrer();
  const Order = require(path.join(BACK, 'src/models', 'order'));
  const commande = (reference, extra) => Order.create({
    userId: ctx.comptes.user._id, reference, formule: 'AHI ESSENTIEL', formuleSlug: 'ahi-essentiel', total: 1000, modePaiement: 'Espèces', ...extra,
  });
  const hier = new Date(Date.now() - 86400000);
  await commande('CMD-001', { statut: 'En attente' });
  await commande('CMD-002', { statut: 'Livrée' });
  await commande('CMD-003', { statut: 'Annulée', deletedAt: hier }); // Annulée par le client ou l'admin
  await commande('CMD-004', { statut: 'Annulée' }); // Ancienne commande annulée, sans date de suppression
  await commande('CMD-005', { statut: 'Livrée', deletedAt: hier }); // Supprimée (archivée) avec le bouton « Supprimer »
  cookie = await ctx.connexion('admin');
});

after(async () => { await ctx?.arreter(); });

const references = async (statut) => {
  const r = await ctx.appel(cookie, 'GET', `/api/admin/commandes?limit=50${statut ? `&statut=${encodeURIComponent(statut)}` : ''}`);
  verif(r.statut === 200, `onglet ${statut || 'par défaut'} : 200`, r);
  return { refs: r.json.orders.map(o => o.reference).sort(), total: r.json.total };
};

test('« Annulée » : toutes les commandes au statut Annulée, avec ou sans date de suppression', async () => {
  const { refs, total } = await references('Annulée');
  verif(JSON.stringify(refs) === JSON.stringify(['CMD-003', 'CMD-004']) && total === 2, 'les deux annulées, pas l’archivée', { refs, total });
});

test('« Archivées » : supprimées sans être annulées', async () => {
  const { refs } = await references('Archivées');
  verif(JSON.stringify(refs) === JSON.stringify(['CMD-005']), 'seulement la commande archivée', refs);
});

test('« Toutes » et les onglets de statut : commandes actives seulement', async () => {
  for (const statut of [undefined, 'Toutes']) {
    const { refs } = await references(statut);
    verif(JSON.stringify(refs) === JSON.stringify(['CMD-001', 'CMD-002']), `onglet ${statut || 'par défaut'} : ni annulées ni archivées`, refs);
  }
  verif(JSON.stringify((await references('Livrée')).refs) === JSON.stringify(['CMD-002']), 'Livrée : sans la livrée archivée');
  verif(JSON.stringify((await references('En attente')).refs) === JSON.stringify(['CMD-001']), 'En attente');
});
