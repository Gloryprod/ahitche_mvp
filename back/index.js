// Suivi des erreurs : à charger en premier (inactif sans SENTRY_DSN)
const Sentry = require('./instrument');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const dns = require('node:dns')
dns.setDefaultResultOrder('ipv4first');

require('dotenv').config();

const app = express();
// Derrière un proxy (hébergeur) : TRUST_PROXY=1 pour lire la vraie adresse IP du visiteur (limite des tentatives)
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
const PORT = process.env.PORT || 5000;
const authRoutes = require('./src/routes/auth');
const adminRoutes = require('./src/routes/admin');
const publicRoutes = require('./src/routes/public');

// Middlewares
// En-têtes de sécurité HTTP (nosniff, HSTS, frameguard, etc.)
// Ressources lisibles par le même site (ahitchebj.com et api.ahitchebj.com) : « same-origin » (défaut) bloquait la
// réponse de la mesure d'audience (sendBeacon, requête sans CORS) et affichait une erreur sur chaque page
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));

const allowedOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://ahitche-mvp.vercel.app',
    'https://ahitchebj.com',   
    'https://www.ahitchebj.com'
];

app.use(cors({
    origin: function (origin, callback) {
        // Permet aux requêtes sans origine (comme Postman ou les outils internes) de passer
        if (!origin) return callback(null, true);
        
        if (allowedOrigins.indexOf(origin) !== -1) {
            callback(null, true);
        } else {
            callback(new Error('Bloqué par la politique CORS de l\'application'));
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], // PATCH : statuts, remises, paiements…
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// Import groupé des entrées de stock : 100 Ko de texte, qui en JSON (tabulations, guillemets échappés) dépassent 100 Ko
app.use('/api/admin/stock/lots/import', express.json({ limit: '256kb' }));
app.use('/api/admin/products/referentiel/import', express.json({ limit: '256kb' })); // Import du référentiel : même cas
app.use('/api/admin/referentiel/enregistrer', express.json({ limit: '256kb' })); // Écran Référentiel : 200 lignes au plus
app.use('/api/admin/nutrition/fiches/import', express.json({ limit: '256kb' })); // Import Markdown des fiches : même cas
app.use('/api/admin/prospection/import', express.json({ limit: '512kb' })); // 500 lignes (prénom, numéro, besoins de 300 caractères accentués)
app.use(express.json());

app.use(cookieParser());
// Route exemple
// Adresse de contrôle pour la surveillance (UptimeRobot…) : 200 si l'API répond et que la base est joignable, 503 sinon.
// Aucun détail technique dans la réponse.
app.get('/api/sante', (req, res) => {
    const base = mongoose.connection.readyState === 1;
    res.set('Cache-Control', 'no-store');
    res.status(base ? 200 : 503).json({ statut: base ? 'ok' : 'indisponible', base: base ? 'connectée' : 'injoignable' });
});
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/public', publicRoutes);

// Erreurs non gérées : transmises au suivi des erreurs, puis réponse ci-dessous
if (process.env.SENTRY_DSN) Sentry.setupExpressErrorHandler(app);

// Refus de multer (téléversements), par code d'erreur
const MOTIFS_MULTER = {
  LIMIT_UNEXPECTED_FILE: 'un seul fichier attendu, dans le champ prévu',
  LIMIT_FILE_COUNT: 'trop de fichiers',
  STREAM_DESTROYED: 'envoi interrompu',
};

// Erreurs non gérées par les routes (téléversement, CORS…) : message en français, jamais de page HTML ni de détail technique
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  // Corps de requête refusé par express.json (body-parser) : trop gros, illisible, compression inconnue ou corrompue
  if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Requête trop volumineuse.' });
  if (err.type === 'encoding.unsupported' || err.type === 'charset.unsupported') return res.status(415).json({ message: 'Format de requête non pris en charge.' });
  if (['entity.parse.failed', 'entity.verify.failed', 'request.size.invalid', 'request.aborted'].includes(err.type)
    || (err.status === 400 && !err.http_code) || err.code === 'Z_DATA_ERROR' || err.code === 'Z_BUF_ERROR') {
    return res.status(400).json({ message: 'Requête illisible.' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ message: 'Fichier trop lourd.' });
  // Autres refus de multer : son message est en anglais (« Unexpected file field »), remplacé par un motif en français
  if (err.name === 'MulterError') return res.status(400).json({ message: `Fichier refusé : ${MOTIFS_MULTER[err.code] || 'envoi invalide'}.` });
  if (/CORS/.test(err.message || '')) return res.status(403).json({ message: 'Origine non autorisée.' });
  console.error('Erreur non gérée :', err.message || err.error?.message || JSON.stringify(err));
  // Échec du stockage des fichiers (Cloudinary) : le fichier n'a pas été enregistré
  if (err.http_code || err.error?.http_code || /\/justificatifs|\/upload$|\/photo$/.test(req.path)) return res.status(502).json({ message: "Le fichier n'a pas pu être enregistré. Réessayez dans un instant." });
  return res.status(500).json({ message: 'Erreur serveur.' });
});

// Connexion à MongoDB. Une première tentative ratée (base ou réseau injoignable au démarrage) est relancée :
// sans cela, l'API resterait sans base jusqu'au prochain redémarrage. Une fois connecté, le pilote se reconnecte seul.
function connecterBase(essai = 1) {
  mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('✅ Connecté avec succès à MongoDB Atlas !'))
    .catch((error) => {
      const delai = Math.min(5 * essai, 60);
      console.error(`❌ Erreur de connexion à MongoDB (essai ${essai}, nouvel essai dans ${delai} s) :`, error.message);
      setTimeout(() => connecterBase(essai + 1), delai * 1000);
    });
}
connecterBase();

app.listen(PORT, () => {
    console.log(`Serveur actif sur http://localhost:${PORT}`);
});
