// Écran « Référentiel » (section referentiel) : lecture des cellules saisies, lignes envoyées à
// POST /api/admin/referentiel/enregistrer et synthèse coût / marge par pack, recalculée pendant la saisie.
// Même calcul que le serveur : composition (back/src/services/compositionService.js) et méthode du référentiel
// (SimulateurController.js) : coût réel = matières × coefficient ; prix calculé = coût réel ÷ (1 − marge cible).

export interface PackReferentiel {
  type: string
  slug: string
  nom: string
  statut: 'actif' | 'inactif'
  bientotDisponible: boolean
  ordre: number | null
  prixVente: number | null
}

export interface ProduitReferentiel {
  id: string
  reference: string | null // Sans référence (P01, V19…) : non modifiable ici, à compléter dans Produits
  nom: string
  type: 'base fixe' | 'extra'
  unite: string
  prix: number | null
  quantites: Record<string, number | null>
  statut: string
  categorie: string | null
}

export interface ParametresReferentiel {
  coefficient: number | null
  margeCiblePct: number | null
}

export interface DonneesReferentiel {
  packs: PackReferentiel[]
  produits: ProduitReferentiel[]
  parametres: ParametresReferentiel
}

// Textes saisis dans la grille, seulement pour les cellules touchées : id du produit -> prix, unité, conversion
// (nouvelles unités dans une ancienne) et quantité par type de pack
export type Saisies = Record<string, { prix?: string; unite?: string; conversion?: string; quantites?: Record<string, string> }>

export interface LigneEnvoyee {
  reference: string
  produit: string
  unite?: string
  conversion?: number
  prix?: number | null
  quantites?: Record<string, number | null>
}

// Copie exacte de normaliser() (back/src/utils/texte.js), que le serveur applique aux unités : casse, accents, tirets,
// apostrophes et espaces ignorés. « Kg » -> « kg » est un simple changement d'écriture, sans conversion.
export const normaliserUnite = (texte: string) =>
  texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-_']/g, ' ').replace(/\s+/g, ' ').trim()
export const uniteChangee = (ancienne: string, nouvelle: string) => normaliserUnite(ancienne) !== normaliserUnite(nouvelle)

export const CONVERSION_MAX = 1000 // Comme le serveur : un facteur aberrant multiplierait tout le stock du produit

// Cellule vide : absent du pack (quantité) ou prix à renseigner. Virgule décimale et espaces de milliers acceptés.
export function lireNombre(texte: string): { valeur: number | null; erreur?: string } {
  const t = texte.replace(/\s/g, '').replace(',', '.')
  if (!t) return { valeur: null }
  if (t.startsWith('-')) return { valeur: null, erreur: 'Nombre négatif refusé.' }
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return { valeur: null, erreur: 'Nombre illisible.' }
  return { valeur: Number(t) }
}

// Valeur affichée dans une cellule : 1.5 -> « 1,5 », vide si absent
export const texteNombre = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','))

// Clé d'une cellule : « <id>:prix » ou « <id>:q:<type> » (erreurs et surlignage) ; unité et conversion à part
export const cleCellule = (id: string, type?: string) => (type === undefined ? `${id}:prix` : `${id}:q:${type}`)
export const cleUnite = (id: string) => `${id}:unite`
export const cleConversion = (id: string) => `${id}:conversion`

export interface EtatSaisies {
  lignes: LigneEnvoyee[] // Produits modifiés, champs modifiés seulement (null = absent du pack)
  modifiees: Set<string> // Cellules qui diffèrent de la base, erreurs comprises
  erreurs: Record<string, string> // Cellule -> message affiché sous la cellule
  converties: Set<string> // Quantités non touchées, affichées dans la nouvelle unité (le serveur les convertit)
  unitesChangees: Set<string> // Produits dont l'unité change vraiment : conversion à saisir
  produits: ProduitReferentiel[] // Valeurs saisies lisibles à la place de celles de la base (synthèse en direct)
}

const fois = (x: number, f: number) => Math.round(x * f * 1000) / 1000 // Arrondi à 3 décimales, comme le serveur

// Message d'une conversion saisie (nombre de nouvelles unités dans une ancienne), ou son facteur
function lireConversion(texte: string): { facteur: number } | { erreur: string } {
  const { valeur, erreur } = lireNombre(texte)
  if (erreur) return { erreur }
  if (valeur === null) return { erreur: 'Conversion obligatoire.' }
  if (valeur === 0) return { erreur: 'Conversion à 0 impossible.' }
  if (valeur > CONVERSION_MAX) return { erreur: '1 000 au plus.' }
  return { facteur: valeur }
}

export function etatSaisies(produits: ProduitReferentiel[], saisies: Saisies, types: string[]): EtatSaisies {
  const etat: EtatSaisies = { lignes: [], modifiees: new Set(), erreurs: {}, converties: new Set(), unitesChangees: new Set(), produits: [] }
  const refuser = (cle: string, message: string) => {
    etat.erreurs[cle] = message
    etat.modifiees.add(cle)
  }
  for (const p of produits) {
    const s = saisies[p.id]
    const effectif: ProduitReferentiel = { ...p, quantites: { ...p.quantites } }
    const ligne: LigneEnvoyee = { reference: p.reference ?? '', produit: p.nom }

    // Unité : un simple changement d'écriture part seul ; un vrai changement exige la conversion (1 ancienne = N nouvelles)
    let facteur: number | null = null
    const unite = s?.unite?.replace(/\s+/g, ' ').trim() // Espaces ramenés à une, comme le serveur
    if (unite !== undefined && unite !== p.unite) {
      if (!unite) refuser(cleUnite(p.id), 'Unité obligatoire.')
      else {
        etat.modifiees.add(cleUnite(p.id))
        ligne.unite = effectif.unite = unite
        if (uniteChangee(p.unite, unite)) {
          etat.unitesChangees.add(p.id)
          const conversion = lireConversion(s?.conversion ?? '')
          if ('erreur' in conversion) refuser(cleConversion(p.id), conversion.erreur)
          else ligne.conversion = facteur = conversion.facteur
        }
      }
    }

    // Prix : avec une conversion, celui de la nouvelle unité est exigé ; proposé à ancien prix ÷ N, modifiable
    if (s?.prix !== undefined || facteur) {
      const propose = facteur && p.prix !== null ? Math.round(p.prix / facteur) : null
      const { valeur, erreur: illisible } = s?.prix !== undefined ? lireNombre(s.prix) : { valeur: propose, erreur: undefined }
      // Le serveur garde le prix actuel si la cellule est vide : on le dit plutôt que de l'ignorer
      const erreur = illisible ?? (valeur !== null ? undefined : facteur ? 'Prix de la nouvelle unité obligatoire.' : p.prix !== null ? 'Prix obligatoire.' : undefined)
      if (erreur) refuser(cleCellule(p.id), erreur)
      else if (facteur || valeur !== p.prix) {
        etat.modifiees.add(cleCellule(p.id))
        ligne.prix = effectif.prix = valeur
      }
    }

    // Quantités des produits fixes et variables (un variable entre dans un pack dès qu'il y a une quantité). Unité
    // convertie : les cellules non touchées s'affichent × N (synthèse juste) et ne partent pas, le serveur les convertit.
    for (const type of types) {
      const avant = p.quantites[type] ?? null
      const base = facteur && avant !== null ? fois(avant, facteur) : avant
      effectif.quantites[type] = base
      const cle = cleCellule(p.id, type)
      const texte = s?.quantites?.[type]
      if (texte !== undefined) {
        const { valeur, erreur } = lireNombre(texte)
        if (erreur) refuser(cle, erreur)
        else if (valeur !== base) {
          etat.modifiees.add(cle)
          ligne.quantites = { ...ligne.quantites, [type]: valeur }
          effectif.quantites[type] = valeur
        }
      }
      if (base !== avant && !etat.modifiees.has(cle)) etat.converties.add(cle)
    }

    if (ligne.unite !== undefined || 'prix' in ligne || ligne.quantites) etat.lignes.push(ligne)
    etat.produits.push(effectif)
  }
  return etat
}

export interface SynthesePack {
  type: string
  nom: string
  nbProduits: number // Produits vendus (fixes et variables) de quantité positive
  prixManquants: number
  coutMatieres: number // Somme des prix connus, arrondie au franc
  complet: boolean // Au moins un produit et aucun prix manquant : les valeurs suivantes sont calculées
  coutReel: number | null // null : incomplet ou coefficient à définir
  prixCalcule: number | null // null : incomplet, coefficient ou marge cible à définir
  prixVente: number | null
  margeReellePct: number | null // Négative : vendu sous le coût réel
}

// Arrondi à la fin seulement, comme le serveur (14 460 × 1,23 ÷ 0,8 = 22 232)
export function synthesePacks(produits: ProduitReferentiel[], packs: PackReferentiel[], parametres: ParametresReferentiel): SynthesePack[] {
  const { coefficient, margeCiblePct } = parametres
  return packs.map((pack) => {
    // GET /referentiel ne renvoie que les produits vendus : un variable compte dès qu'il a une quantité, comme au serveur
    const lignes = produits.filter((p) => (p.quantites[pack.type] ?? 0) > 0)
    const prixManquants = lignes.filter((p) => p.prix === null).length
    const matieres = lignes.reduce((s, p) => s + (p.prix ?? 0) * (p.quantites[pack.type] ?? 0), 0)
    const complet = lignes.length > 0 && prixManquants === 0
    // Un coût incomplet donnerait une marge trop belle : rien n'est calculé tant qu'un prix manque
    const cout = complet && coefficient !== null ? matieres * coefficient : null
    const prixCalcule = cout !== null && margeCiblePct !== null && margeCiblePct < 100 ? Math.round(cout / (1 - margeCiblePct / 100)) : null
    const { prixVente } = pack
    return {
      type: pack.type,
      nom: pack.nom,
      nbProduits: lignes.length,
      prixManquants,
      coutMatieres: Math.round(matieres),
      complet,
      coutReel: cout === null ? null : Math.round(cout),
      prixCalcule,
      prixVente,
      margeReellePct: cout !== null && prixVente ? Math.round(((prixVente - cout) / prixVente) * 1000) / 10 : null,
    }
  })
}
