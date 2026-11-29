// Lecture et écriture CSV pour les imports/exports des Finances.
// Excel en français utilise « ; » comme séparateur et la virgule décimale : on accepte les deux formats.

function detecterSeparateur(premiereLigne) {
  const pointsVirgules = (premiereLigne.match(/;/g) || []).length;
  const virgules = (premiereLigne.match(/,/g) || []).length;
  return pointsVirgules >= virgules ? ';' : ',';
}

// Découpe un texte CSV en lignes de cellules (gère les guillemets et les retours à la ligne entre guillemets).
// Séparateur facultatif (import des entrées de stock : « ; », tabulation ou « | ») ; sinon « ; » ou « , » détecté.
function lireCsv(texte, separateurImpose = null) {
  const contenu = String(texte).replace(/^﻿/, '');
  const separateur = separateurImpose || detecterSeparateur(contenu.split(/\r?\n/, 1)[0] || '');
  const lignes = [];
  let ligne = [], cellule = '', entreGuillemets = false;

  for (let i = 0; i < contenu.length; i++) {
    const c = contenu[i];
    if (entreGuillemets) {
      if (c === '"' && contenu[i + 1] === '"') { cellule += '"'; i++; }
      else if (c === '"') entreGuillemets = false;
      else cellule += c;
    } else if (c === '"') entreGuillemets = true;
    else if (c === separateur) { ligne.push(cellule.trim()); cellule = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && contenu[i + 1] === '\n') i++;
      ligne.push(cellule.trim()); cellule = '';
      if (ligne.some(v => v !== '')) lignes.push(ligne);
      ligne = [];
    } else cellule += c;
  }
  ligne.push(cellule.trim());
  if (ligne.some(v => v !== '')) lignes.push(ligne);
  return lignes;
}

// "1 234 567,50" ou "1234567.5" -> 1234567.5 ; vide -> 0 ; illisible -> NaN
function lireNombre(valeur) {
  const brut = String(valeur ?? '').replace(/[\s  ]/g, '');
  if (brut === '') return 0;
  const texte = brut.replace(/(FCFA|USD|\$|F)$/i, ''); // « USD » seul (en-tête) -> NaN, pas 0
  const normalise = texte.includes(',') && !texte.includes('.') ? texte.replace(',', '.') : texte.replace(/,/g, '');
  // Décimal seulement (notation 1.5E+05 d'Excel admise) : « 0x10 », « 0b1 » ou « Infinity » -> NaN
  return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(normalise) ? Number(normalise) : NaN;
}

// Tableau de lignes -> texte CSV pour Excel (séparateur « ; », BOM UTF-8 pour les accents)
function ecrireCsv(lignes) {
  const echapper = v => {
    const texte = v === null || v === undefined ? '' : String(v);
    return /[;"\n\r]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte;
  };
  return '﻿' + lignes.map(l => l.map(echapper).join(';')).join('\r\n');
}

// Nombre pour une cellule d'Excel en français (virgule décimale) ; vide si absent
const nombreCsv = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));

module.exports = { lireCsv, lireNombre, ecrireCsv, nombreCsv };
