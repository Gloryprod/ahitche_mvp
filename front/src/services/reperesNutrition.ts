import { FAMILLES, SOURCES, TRANCHES_COMPTEES, VERSION_ANALYSE, type CodeFamille, type Indicateur, type TrancheComptee } from '@/config/nutrition'
import type { ReponseReferentiel } from '@/services/importReferentiel'

// Repères alimentaires (lot 1) : formes des réponses de l'API (section nutrition) et fonctions pures des écrans.
// Aucune fonction n'invente de valeur : un champ vide part vide (null) et le serveur refait tous les contrôles.

export const TRANCHES_FOYER = ['0-5', ...TRANCHES_COMPTEES] as const
export type TrancheFoyer = (typeof TRANCHES_FOYER)[number]
export const LIBELLES_TRANCHES: Record<TrancheFoyer, string> = {
  '0-5': '0 à 5 ans', '6-12': '6 à 12 ans', '13-17': '13 à 17 ans', '18-59': '18 à 59 ans', '60+': '60 ans et plus',
}

export const LIBELLES_INDICATEURS: Record<Indicateur, string> = {
  fruitsLegumes: 'Fruits et légumes',
  lipides: 'Matières grasses',
  familles: 'Familles d’aliments présentes',
  familleAbsente: 'Famille absente des livraisons',
}

export const nomFamille = (code: string | null) => FAMILLES.find(f => f.code === code)?.nom ?? ''

// Champ numérique d'un formulaire : '' quand il est effacé (v-model.number)
type Saisie = number | '' | null | undefined
export const nombreOuNull = (v: Saisie): number | null =>
  (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))

// ---------- Fiches nutritionnelles ----------

export interface Pour100g { energieKcal: number | null; proteinesG: number | null; lipidesG: number | null; glucidesG: number | null }
export interface SourceFiche { base: string; code: string; note: string }
export interface FicheNutrition {
  famille: CodeFamille | null
  poidsUniteG: number | null
  partComestiblePct: number | null
  pour100g: Pour100g
  source: { base: string | null; code: string; note: string }
  horsCalcul: boolean
  etat: 'Brouillon' | 'Validée'
  validePar?: string | null // Identifiant du compte (non peuplé par le serveur)
  valideLe?: string | null
}
export interface ProduitFiche {
  produitId: string
  reference: string | null
  nom: string
  type: 'P' | 'V'
  unite: string
  statut: string
  fiche: FicheNutrition | null
}
export interface ReponseFiches { produits: ProduitFiche[]; compteur: { validees: number; total: number } }

export type EtatFiche = 'À remplir' | 'Brouillon' | 'Validée'
export const etatProduit = (p: ProduitFiche): EtatFiche => p.fiche?.etat ?? 'À remplir'

export interface FormulaireFiche {
  famille: CodeFamille | ''
  poidsUniteG: Saisie
  partComestiblePct: Saisie
  pour100g: Record<keyof Pour100g, Saisie>
  source: SourceFiche
  horsCalcul: boolean
}

const estKg = (unite: string) => unite.trim().toLowerCase() === 'kg'

export function ficheEnFormulaire(fiche: FicheNutrition | null, unite: string): FormulaireFiche {
  const p = fiche?.pour100g
  return {
    famille: fiche?.famille ?? '',
    poidsUniteG: fiche?.poidsUniteG ?? (estKg(unite) ? 1000 : ''), // 1 kg = 1 000 g : une définition, pas une estimation
    partComestiblePct: fiche?.partComestiblePct ?? 100,
    pour100g: { energieKcal: p?.energieKcal ?? '', proteinesG: p?.proteinesG ?? '', lipidesG: p?.lipidesG ?? '', glucidesG: p?.glucidesG ?? '' },
    source: { base: fiche?.source?.base ?? '', code: fiche?.source?.code ?? '', note: fiche?.source?.note ?? '' },
    horsCalcul: fiche?.horsCalcul ?? false,
  }
}

// Corps de PUT /api/admin/nutrition/fiches/:produitId
export function corpsFiche(f: FormulaireFiche) {
  return {
    famille: f.famille || null,
    poidsUniteG: nombreOuNull(f.poidsUniteG),
    partComestiblePct: nombreOuNull(f.partComestiblePct),
    pour100g: {
      energieKcal: nombreOuNull(f.pour100g.energieKcal),
      proteinesG: nombreOuNull(f.pour100g.proteinesG),
      lipidesG: nombreOuNull(f.pour100g.lipidesG),
      glucidesG: nombreOuNull(f.pour100g.glucidesG),
    },
    source: { base: f.source.base, code: f.source.code.trim(), note: f.source.note.trim() },
    horsCalcul: f.horsCalcul,
  }
}

// Aide au poids d'une unité, selon l'unité du catalogue
export function aideUnite(unite: string): string {
  const u = unite.trim().toLowerCase()
  if (u === 'kg') return 'Unité « kg » : 1 000 g.'
  if (u === 'g') return 'Unité « g » : 1 g.'
  if (['l', 'litre', 'litres'].includes(u)) return 'Unité « L » : la masse d’un litre en grammes, d’après la source (un litre d’huile pèse moins de 1 000 g).'
  return `Unité « ${unite} » : le poids net d’une unité, lu sur l’emballage ou pesé.`
}

// Énergie attendue d'après les macronutriments (protéines × 4 + lipides × 9 + glucides × 4) ; avertissement au-delà
// de 15 % d'écart. Non bloquant : les fibres et l'alcool expliquent parfois un écart.
export function controleEnergie(p: Record<keyof Pour100g, Saisie>): { calculeeKcal: number; incoherente: boolean } | null {
  const energie = nombreOuNull(p.energieKcal)
  const proteines = nombreOuNull(p.proteinesG)
  const lipides = nombreOuNull(p.lipidesG)
  const glucides = nombreOuNull(p.glucidesG)
  if (energie === null || proteines === null || lipides === null || glucides === null) return null
  const calculeeKcal = proteines * 4 + lipides * 9 + glucides * 4
  const incoherente = calculeeKcal === 0 ? energie > 0 : Math.abs(energie - calculeeKcal) / calculeeKcal > 0.15
  return { calculeeKcal, incoherente }
}

// ---------- Repères et règles ----------

export interface Regle {
  id: string
  indicateur: Indicateur
  famille: CodeFamille | null // familleAbsente seulement
  seuil: number | null
  texte: string
  famillesSuggerees: CodeFamille[]
}
export interface ValeursReperes {
  coefficients: Record<TrancheComptee, number | null>
  energieReferenceKcal: number | null
  sourceEnergie: string
  fruitsLegumesMinG: number | null
  sourceFruitsLegumes: string
  lipidesMaxPct: number | null
  sourceLipides: string
  regles: Regle[]
  objectifs: string[]
}
export interface VersionReperes { id: string; date: string; auteur: string }
export interface ReponseReperes {
  brouillon: ValeursReperes | null
  publie: ValeursReperes | null
  publieLe: string | null
  publiePar: string | null
  versions: VersionReperes[]
  ouvertClients: boolean // Analyse ouverte aux clients par l'admin (lot 2)
}

export const valeursVides = (): ValeursReperes => ({
  coefficients: { '6-12': null, '13-17': null, '18-59': null, '60+': null },
  energieReferenceKcal: null, sourceEnergie: '',
  fruitsLegumesMinG: null, sourceFruitsLegumes: '',
  lipidesMaxPct: null, sourceLipides: '',
  regles: [],
  objectifs: [],
})

// Copie modifiable des valeurs du serveur (formulaire), complétée des champs absents
export function valeursEnFormulaire(v: ValeursReperes | null): ValeursReperes {
  const vides = valeursVides()
  if (!v) return vides
  return {
    ...vides,
    ...v,
    coefficients: { ...vides.coefficients, ...v.coefficients },
    regles: (v.regles ?? []).map(r => ({ ...r, famille: r.famille ?? null, seuil: r.seuil ?? null, famillesSuggerees: [...(r.famillesSuggerees ?? [])] })),
    objectifs: [...(v.objectifs ?? [])],
  }
}

// Corps de PUT /api/admin/nutrition/reperes ({ valeurs }) : nombres vides à null, textes sans espaces autour,
// famille seulement pour « famille absente » (sans seuil), objectifs vides retirés
export function corpsReperes(v: ValeursReperes): ValeursReperes {
  return {
    coefficients: Object.fromEntries(TRANCHES_COMPTEES.map(t => [t, nombreOuNull(v.coefficients[t])])) as Record<TrancheComptee, number | null>,
    energieReferenceKcal: nombreOuNull(v.energieReferenceKcal),
    sourceEnergie: v.sourceEnergie.trim(),
    fruitsLegumesMinG: nombreOuNull(v.fruitsLegumesMinG),
    sourceFruitsLegumes: v.sourceFruitsLegumes.trim(),
    lipidesMaxPct: nombreOuNull(v.lipidesMaxPct),
    sourceLipides: v.sourceLipides.trim(),
    regles: v.regles.map(r => ({
      id: r.id,
      indicateur: r.indicateur,
      famille: r.indicateur === 'familleAbsente' ? r.famille : null,
      seuil: r.indicateur === 'familleAbsente' ? null : nombreOuNull(r.seuil),
      texte: r.texte.trim(),
      famillesSuggerees: FAMILLES.map(f => f.code).filter(c => r.famillesSuggerees.includes(c)),
    })),
    objectifs: v.objectifs.map(o => o.trim()).filter(Boolean),
  }
}

// Identifiant court et unique d'une nouvelle règle : r1, r2…
export function nouvelleRegle(regles: Regle[]): Regle {
  const n = Math.max(0, ...regles.map(r => Number(/^r(\d+)$/.exec(r.id)?.[1] ?? 0))) + 1
  return { id: `r${n}`, indicateur: 'fruitsLegumes', famille: null, seuil: null, texte: '', famillesSuggerees: [] }
}

// Nombre écrit dans un texte de règle, comme le serveur (enTexte de reperesLivraisonsService.js) : « 32,5 », sans unité
const enTexte = (n: number) => String(n).replace('.', ',')

// Exemples de l'aperçu d'une règle : valeur fictive ; repère tiré du seuil, sinon de la valeur de référence
// (« … » s'il est vide : la règle ne sera pas évaluée). « Famille absente » : valeur 0 et repère vide, comme le serveur.
export function exemplesRegle(r: Regle, v: ValeursReperes): { valeur: string; repere: string } {
  const seuil = nombreOuNull(r.seuil)
  const repere = (n: number | null) => (n === null ? '…' : enTexte(n))
  if (r.indicateur === 'fruitsLegumes') return { valeur: '80', repere: repere(seuil ?? nombreOuNull(v.fruitsLegumesMinG)) }
  if (r.indicateur === 'lipides') return { valeur: '35,5', repere: repere(seuil ?? nombreOuNull(v.lipidesMaxPct)) }
  if (r.indicateur === 'familles') return { valeur: '6', repere: repere(seuil) }
  return { valeur: '0', repere: '' }
}

export const apercuTexteRegle = (texte: string, ex: { valeur: string; repere: string }) =>
  texte.split('{valeur}').join(ex.valeur).split('{repere}').join(ex.repere)

// ---------- Simulation d'un foyer fictif (POST /api/admin/nutrition/simulation) ----------

// Nombre de personnes vide = 0 ; seuls les packs choisis (1 ou plus) partent ; aucun produit ajouté au lot 1
export function corpsSimulation(
  foyer: Record<TrancheFoyer, Saisie>, nombres: Record<string, Saisie>, famillesAilleurs: CodeFamille[], version: 'brouillon' | 'publie',
) {
  return {
    foyer: Object.fromEntries(TRANCHES_FOYER.map(t => [t, nombreOuNull(foyer[t]) ?? 0])) as Record<TrancheFoyer, number>,
    packs: Object.entries(nombres).map(([type, n]) => ({ type, nombre: nombreOuNull(n) ?? 0 })).filter(p => p.nombre > 0),
    produits: [] as { produitId: string; quantite: number }[],
    famillesAilleurs: FAMILLES.map(f => f.code).filter(c => famillesAilleurs.includes(c)),
    version,
  }
}

// ---------- Résultat du calcul (POST /api/admin/nutrition/simulation, plus tard l'espace client) ----------

export interface FamilleResultat {
  code: CodeFamille
  nom: string
  grammes: number
  gParPersonneJour: number | null
  energieKcal: number
  presente: boolean
  ailleurs: boolean
  produits: { nom: string; grammes: number }[]
}
export interface RepereResultat {
  id: string
  indicateur: Indicateur
  etat: 'atteint' | 'a-completer'
  texte: string
  valeur: number | null
  famillesSuggerees: CodeFamille[]
}
export interface ResultatReperes {
  equivalentsAdultes: number | null
  joursCouverts: number
  energieTotaleKcal: number
  joursRepas: number | null
  familles: FamilleResultat[]
  famillesPresentes: number
  fruitsLegumesGParPersonneJour: number | null
  lipidesPctEnergie: number | null
  produitsNonComptes: string[]
  reperes: RepereResultat[]
  indicateursEvalues: Indicateur[] // Comparés à un repère : seuls eux peuvent s'afficher « Repère atteint »
}

export const formaterNombre = (n: number, decimales = 0) =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: decimales }).format(n)

// 850 g, 1,2 kg
export const formaterGrammes = (g: number) => (g >= 1000 ? `${formaterNombre(g / 1000, 1)} kg` : `${formaterNombre(g)} g`)

// Largeur d'une barre en % de la plus grande ; une famille livrée reste visible (2 % au moins)
export const largeurBarre = (valeur: number, max: number) =>
  (max > 0 && valeur > 0 ? Math.max(2, Math.round((valeur / max) * 100)) : 0)

// ---------- Espace client : analyse des livraisons (lot 2) ----------

export interface AnalyseClient { active: boolean; date: string | null; version: string }
export interface AccordWhatsApp { actif: boolean; date: string | null }
// Objectif du mois (lot 3) : choisi dans la liste fermée des objectifs publiés ; ne vaut que pour son mois
export interface ObjectifDuMois { texte: string; mois: string /* AAAA-MM, heure de Cotonou */; date: string }
// Champs de GET /api/auth/nutrition utiles à l'onglet « Alimentation » (le reste sert à SuiviAlimentaire.vue)
export interface SuiviClient {
  profil: object | null // Questionnaire rempli (foyer)
  ouvertClients: boolean
  analyse: AnalyseClient | null
  accordWhatsApp: AccordWhatsApp | null
  famillesAilleurs: CodeFamille[]
  objectifDuMois?: ObjectifDuMois | null // null s'il date d'un mois précédent
  objectifsDuMois?: string[] // Objectifs publiés ; vide : pas de bloc « Mon objectif du mois »
}

// Pas encore ouverte par l'admin : « Bientôt » ; ouverte : consentement tant que l'analyse n'est pas active avec le
// texte affiché ici (un accord donné à une ancienne version se redemande, comme le fait le serveur)
export type EtatAlimentation = 'bientot' | 'inactive' | 'active'
export const etatAlimentation = (s: Pick<SuiviClient, 'ouvertClients' | 'analyse'>): EtatAlimentation => {
  if (!s.ouvertClients) return 'bientot'
  return s.analyse?.active && s.analyse.version === VERSION_ANALYSE ? 'active' : 'inactive'
}

// Familles connues, dans l'ordre de FAMILLES, sans doublon
const famillesConnues = (codes: readonly string[]): CodeFamille[] => FAMILLES.map(f => f.code).filter(c => codes.includes(c))

export interface ReglagesAnalyse { famillesAilleurs: string[]; accordWhatsApp: boolean }

// Corps de POST /api/auth/nutrition/analyse : l'accord vient de la case cochée, jamais d'office
export const corpsActivation = (r: ReglagesAnalyse & { consentement: boolean }) => ({
  consentement: r.consentement === true,
  version: VERSION_ANALYSE,
  accordWhatsApp: r.accordWhatsApp === true,
  famillesAilleurs: famillesConnues(r.famillesAilleurs),
})

// Corps de PATCH /api/auth/nutrition/analyse
export const corpsModificationAnalyse = (r: ReglagesAnalyse) => ({
  famillesAilleurs: famillesConnues(r.famillesAilleurs),
  accordWhatsApp: r.accordWhatsApp === true,
})

export const reglagesIdentiques = (a: ReglagesAnalyse, b: ReglagesAnalyse) =>
  JSON.stringify(corpsModificationAnalyse(a)) === JSON.stringify(corpsModificationAnalyse(b))

// GET /api/auth/nutrition/reperes : 90 derniers jours ; sans livraison, { periode, vide: true }
export interface PeriodeReperes { du: string; au: string; livraisons: number }
export type ReperesClient = (ResultatReperes & { periode: PeriodeReperes; vide?: false }) | { periode: PeriodeReperes; vide: true }

// GET /api/auth/nutrition/historique : 6 mois, du plus récent au plus ancien ; valeurs null sans livraison
export interface MoisHistorique {
  mois: string // AAAA-MM
  livraisons: number
  famillesPresentes: number | null
  fruitsLegumesGParPersonneJour: number | null
  joursRepas: number | null
}

const pluriel = (n: number, mot: string) => `${formaterNombre(n)} ${mot}${n > 1 ? 's' : ''}`
const dateLongue = (d: string) =>
  new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Porto-Novo' })

// « Livraisons du 4 septembre 2026 au 3 décembre 2026 · 3 livraisons »
export const formaterPeriode = (p: PeriodeReperes) =>
  `Livraisons du ${dateLongue(p.du)} au ${dateLongue(p.au)} · ${pluriel(p.livraisons, 'livraison')}`

// « 2026-11 » : « Novembre 2026 »
export function nomMois(mois: string): string {
  const [annee = 0, numero = 1] = mois.split('-').map(Number)
  const nom = new Date(Date.UTC(annee, numero - 1, 15)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return nom.charAt(0).toUpperCase() + nom.slice(1)
}

// ---------- Admin : clients suivis (lot 3) ; repères visibles seulement si l'analyse du client est active ----------

// GET /api/admin/nutrition/clients : résumé des 90 derniers jours (même calcul que le client), null sans analyse active
export interface ResumeReperes { famillesPresentes: number | null; aCompleter: number; fruitsLegumesGParPersonneJour: number | null; livraisons: number }
// GET /api/admin/nutrition/clients/:userId/reperes (409 sans analyse active)
export interface ReperesFicheClient { reperes: ReperesClient; historique: { mois: MoisHistorique[] }; objectifDuMois: ObjectifDuMois | null }

// Détail d'un mois de l'historique ; une valeur manquante n'est pas affichée (jamais inventée)
export function detailsMois(m: MoisHistorique): string {
  if (!m.livraisons) return 'Aucune livraison'
  return [
    pluriel(m.livraisons, 'livraison'),
    m.famillesPresentes === null ? '' : `${pluriel(m.famillesPresentes, 'famille')} sur 12`,
    m.fruitsLegumesGParPersonneJour === null ? '' : `fruits et légumes ≈ ${formaterNombre(m.fruitsLegumesGParPersonneJour)} g par personne et par jour`,
    m.joursRepas === null ? '' : `≈ ${formaterNombre(m.joursRepas)} jours de repas`,
  ].filter(Boolean).join(' · ')
}

// ---------- Import Markdown des fiches (POST /api/admin/nutrition/fiches/import) ----------

// Même réponse que l'import du référentiel, plus le nombre de fiches validées (case « Valider les fiches complètes »)
export type ReponseImportFiches = ReponseReferentiel & { resume: ReponseReferentiel['resume'] & { validees: number } }

export const TAILLE_MAX_FICHES_MD = 100 * 1024 // 100 Ko, comme le serveur

// En-têtes lus par le serveur (casse, accents et texte entre parenthèses ignorés)
// « Unité » : pour information, ignorée à l'enregistrement
const COLONNES_MD = ['Référence', 'Produit', 'Unité', 'Famille', "Poids d'une unité (g)", 'Part comestible (%)', 'Énergie (kcal)', 'Protéines (g)',
  'Lipides (g)', 'Glucides (g)', 'Source', 'Code', 'Note', 'Hors calcul']

// Cellule : virgule décimale, « | » échappé, retour à la ligne remplacé par une espace (il couperait la ligne du tableau)
const celluleMd = (v: string | number | null | undefined) =>
  (typeof v === 'number' ? enTexte(v) : String(v ?? '')).replace(/\s*\r?\n\s*/g, ' ').replace(/\|/g, '\\|').trim()
const ligneMd = (cellules: (string | number | null | undefined)[]) => `| ${cellules.map(celluleMd).join(' | ')} |`

// Jour à Cotonou (UTC+1 toute l'année) : AAAA-MM-JJ
const jourCotonou = (d: Date) => new Date(d.getTime() + 3600 * 1000).toISOString().slice(0, 10)
export const nomModeleFiches = (d: Date) => `fiches-nutritionnelles-${jourCotonou(d)}.md`

// Modèle à remplir dans un éditeur de texte ou de notes (Obsidian, Notion, Typora…) : explication, puis une ligne par
// produit vendu, pré-remplie si la fiche existe, sinon vide
export function modeleFichesMarkdown(produits: ProduitFiche[], d: Date): string {
  const lignes = produits.map(({ reference, nom, unite, fiche: f }) => {
    const p = f?.pour100g
    return ligneMd([
      reference, nom, unite, nomFamille(f?.famille ?? null), f?.poidsUniteG, f?.partComestiblePct,
      p?.energieKcal, p?.proteinesG, p?.lipidesG, p?.glucidesG,
      f?.source?.base, f?.source?.code, f?.source?.note, f ? (f.horsCalcul ? 'oui' : 'non') : '',
    ])
  })
  return [
    '# Fiches nutritionnelles Ahitché',
    '',
    `Modèle du ${jourCotonou(d).split('-').reverse().join('/')} : une ligne par produit vendu. Les fiches déjà saisies sont pré-remplies. Complétez le tableau, puis importez ce fichier dans l'écran « Valeurs nutritionnelles » de l'administration.`,
    '',
    '## Comment remplir',
    '',
    '- **Référence**, **Produit** et **Unité** : ne les modifiez pas, ils désignent le produit.',
    '- **Famille** : un nom de la liste ci-dessous.',
    "- **Poids d'une unité (g)** : le poids en grammes d'une unité du produit (colonne Unité).",
    '- **Part comestible (%)** : 100 si tout se mange.',
    '- **Énergie**, **Protéines**, **Lipides**, **Glucides** : pour 100 g comestibles, avec une virgule ou un point décimal (7,5 ou 7.5).',
    "- **Source** : une source de la liste ci-dessous ; **Code** : le code de l'aliment dans cette source ; **Note** : d'où viennent les valeurs, et leur date (obligatoire avec « Autre » pour valider la fiche).",
    "- **Hors calcul** : oui ou non (vide = non). Oui pour un produit qui pourrait renseigner sur la santé d'un client (lait infantile, produit de régime…).",
    '- Une cellule vide laisse le champ vide. Une barre verticale dans un texte s’écrit `\\|`.',
    "- À l'import, toute fiche créée ou modifiée repasse en brouillon jusqu'à sa validation.",
    '',
    "## Familles d'aliments",
    '',
    ...FAMILLES.map(f => `- ${f.nom}`),
    '',
    '## Sources',
    '',
    ...SOURCES.map(s => `- ${s}`),
    '',
    '## Fiches',
    '',
    ligneMd(COLONNES_MD),
    `|${COLONNES_MD.map(() => '---').join('|')}|`,
    ...lignes,
    '',
  ].join('\n')
}
