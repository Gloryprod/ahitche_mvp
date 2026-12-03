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

// Textes saisis dans la grille, seulement pour les cellules touchées : id du produit -> prix, quantité par type de pack
export type Saisies = Record<string, { prix?: string; quantites?: Record<string, string> }>

export interface LigneEnvoyee {
  reference: string
  produit: string
  prix?: number | null
  quantites?: Record<string, number | null>
}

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

// Clé d'une cellule : « <id>:prix » ou « <id>:q:<type> » (erreurs et surlignage)
export const cleCellule = (id: string, type?: string) => (type === undefined ? `${id}:prix` : `${id}:q:${type}`)

export interface EtatSaisies {
  lignes: LigneEnvoyee[] // Produits modifiés, champs modifiés seulement (null = absent du pack)
  modifiees: Set<string> // Cellules qui diffèrent de la base, erreurs comprises
  erreurs: Record<string, string> // Cellule -> message affiché sous la cellule
  produits: ProduitReferentiel[] // Valeurs saisies lisibles à la place de celles de la base (synthèse en direct)
}

export function etatSaisies(produits: ProduitReferentiel[], saisies: Saisies, types: string[]): EtatSaisies {
  const etat: EtatSaisies = { lignes: [], modifiees: new Set(), erreurs: {}, produits: [] }
  for (const p of produits) {
    const s = saisies[p.id]
    const effectif: ProduitReferentiel = { ...p, quantites: { ...p.quantites } }
    const ligne: LigneEnvoyee = { reference: p.reference ?? '', produit: p.nom }

    if (s?.prix !== undefined) {
      const { valeur, erreur: illisible } = lireNombre(s.prix)
      // Le serveur garde le prix actuel si la cellule est vide : on le dit plutôt que de l'ignorer
      const erreur = illisible ?? (valeur === null && p.prix !== null ? 'Prix obligatoire.' : undefined)
      const cle = cleCellule(p.id)
      if (erreur) {
        etat.erreurs[cle] = erreur
        etat.modifiees.add(cle)
      } else if (valeur !== p.prix) {
        etat.modifiees.add(cle)
        ligne.prix = valeur
        effectif.prix = valeur
      }
    }
    // Un produit variable (extra) n'entre dans aucun pack : ses quantités ne se modifient pas
    if (p.type === 'base fixe') {
      for (const type of types) {
        const texte = s?.quantites?.[type]
        if (texte === undefined) continue
        const { valeur, erreur } = lireNombre(texte)
        const cle = cleCellule(p.id, type)
        if (erreur) {
          etat.erreurs[cle] = erreur
          etat.modifiees.add(cle)
        } else if (valeur !== (p.quantites[type] ?? null)) {
          etat.modifiees.add(cle)
          ligne.quantites = { ...ligne.quantites, [type]: valeur }
          effectif.quantites[type] = valeur
        }
      }
    }

    if ('prix' in ligne || ligne.quantites) etat.lignes.push(ligne)
    etat.produits.push(effectif)
  }
  return etat
}

export interface SynthesePack {
  type: string
  nom: string
  nbProduits: number // Produits « base fixe » de quantité positive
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
    const lignes = produits.filter((p) => p.type === 'base fixe' && (p.quantites[pack.type] ?? 0) > 0)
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
