// En-têtes de sécurité : ressources de l'API lisibles par le site (même site), pas par un autre site
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { demarrer } = require('./aide');

let ctx;
before(async () => { ctx = await demarrer(); });
after(async () => { await ctx?.arreter(); });

test('Cross-Origin-Resource-Policy : same-site (mesure d\'audience envoyée par sendBeacon depuis ahitchebj.com)', async () => {
  const r = await fetch(`${ctx.api}/api/public/mesure`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
  assert.strictEqual(r.headers.get('cross-origin-resource-policy'), 'same-site');
  assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff', 'les autres en-têtes de helmet restent');
});
