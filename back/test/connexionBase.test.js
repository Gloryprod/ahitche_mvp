// Démarrage de l'API sans base joignable : la connexion est relancée et l'API répond dès que la base revient
// (avant, une première tentative ratée laissait l'API sans base jusqu'au redémarrage).
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const { BACK } = require('./aide');

const portLibre = () => new Promise((ok, ko) => {
  const serveur = net.createServer().once('error', ko).listen(0, '127.0.0.1', () => {
    const { port } = serveur.address();
    serveur.close(() => ok(port));
  });
});
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

test('base injoignable au démarrage : connexion relancée, API rétablie quand la base revient', async () => {
  const portBase = await portLibre();
  const portApi = await portLibre();
  const api = `http://127.0.0.1:${portApi}`;
  // Même garde-fou que aide.js : environnement imposé, dossier sans .env, base locale seulement
  const env = {
    PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT,
    MONGO_URI: `mongodb://127.0.0.1:${portBase}/ahitche_tests?directConnection=true&serverSelectionTimeoutMS=500`,
    PORT: String(portApi), NODE_ENV: 'test', JWT_SECRET: 'secret-des-tests', RESEND_API_KEY: 're_tests',
    FRONTEND_URL: 'http://localhost:4173', SENTRY_DSN: '', ADMIN_PASSWORD: '',
    CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '',
  };
  const processus = spawn(process.execPath, [path.join(BACK, 'index.js')], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let journal = '';
  processus.stdout.on('data', (d) => { journal += d; });
  processus.stderr.on('data', (d) => { journal += d; });
  let base;
  try {
    // Premier essai raté : l'API tourne, sans base
    for (let i = 0; !journal.includes('essai 1'); i++) {
      assert.ok(i < 60, `Aucun échec de connexion signalé :\n${journal}`);
      await attendre(500);
    }
    assert.strictEqual((await fetch(`${api}/api/sante`)).status, 503);

    // La base revient sur le même port : l'API s'y connecte seule
    base = await MongoMemoryServer.create({ instance: { port: portBase }, binary: { version: process.env.MONGOMS_VERSION || '8.2.6' } });
    let statut = 0;
    for (let i = 0; statut !== 200; i++) {
      assert.ok(i < 60, `API toujours sans base 30 s après son retour :\n${journal}`);
      await attendre(500);
      statut = (await fetch(`${api}/api/sante`)).status;
    }
    assert.match(journal, /Connecté avec succès/);
  } finally {
    processus.kill();
    await base?.stop();
  }
});
