// Lecture des tableaux Markdown (GFM) d'un texte : import des fiches nutritionnelles. Un tableau = une ligne d'en-tête,
// une ligne de séparation (|---|:--:|, autant de cellules que l'en-tête), puis ses lignes jusqu'à une ligne vide ou
// sans « | ». Le texte autour (titres, paragraphes) est ignoré.

// Cellules d'une ligne de tableau, ou null (ligne vide ou sans « | ») ; « \| » est une barre dans une cellule
function cellules(ligne) {
  const t = ligne.trim();
  if (!t.includes('|')) return null;
  return t.replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());
}

/** Tableaux du texte, dans l'ordre : [{ entete: string[], lignes: [{ numero (ligne du texte, dès 1), cellules: string[] }] }] */
function lireTableauxMarkdown(texte) {
  const lignes = String(texte).replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const tableaux = [];
  for (let i = 0; i < lignes.length - 1; i++) {
    const entete = cellules(lignes[i]);
    const separation = cellules(lignes[i + 1]);
    if (!entete || separation?.length !== entete.length || !separation.every(c => /^:?-+:?$/.test(c))) continue;
    const tableau = { entete, lignes: [] };
    let j = i + 2;
    for (let c; j < lignes.length && (c = cellules(lignes[j])); j++) tableau.lignes.push({ numero: j + 1, cellules: c });
    tableaux.push(tableau);
    i = j - 1;
  }
  return tableaux;
}

module.exports = { lireTableauxMarkdown };
