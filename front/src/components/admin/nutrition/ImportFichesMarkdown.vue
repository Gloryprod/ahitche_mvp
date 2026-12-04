<script setup lang="ts">
// Import des fiches nutritionnelles depuis un tableau Markdown (admin et nutritionniste) : modèle à télécharger, fichier
// .md ou .txt (lu dans le navigateur) ou texte collé, vérification (simulation), puis enregistrement en une fois.
// Tout ou rien : le serveur lit, contrôle et journalise (POST /api/admin/nutrition/fiches/import), comme pour l'import
// du référentiel (bases/produits/ImportReferentiel.vue).
import { computed, ref } from 'vue'
import axios from 'axios'
import Swal from 'sweetalert2'
import { Download, FileUp, X } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { peutAppliquerReferentiel } from '@/services/importReferentiel'
import {
  modeleFichesMarkdown, nomModeleFiches, TAILLE_MAX_FICHES_MD, type ProduitFiche, type ReponseImportFiches,
} from '@/services/reperesNutrition'
import ApercuReferentiel from '@/components/admin/referentiel/ApercuReferentiel.vue'

const props = defineProps<{ produits: ProduitFiche[] }>()
const emit = defineEmits<{ fermer: []; importe: [message: string] }>()

const texte = ref('')
const validerCompletes = ref(false)
const verifie = ref<{ texte: string; valider: boolean } | null>(null) // Texte et case de la dernière vérification
const apercu = ref<ReponseImportFiches | null>(null)
const erreur = ref('')
const fichierLu = ref('')
const enCours = ref<'' | 'verifier' | 'enregistrer'>('')

// L'aperçu ne vaut que pour le texte et la case vérifiés
const perime = computed(() => !!verifie.value && (texte.value !== verifie.value.texte || validerCompletes.value !== verifie.value.valider))
const enregistrable = computed(() => !perime.value && peutAppliquerReferentiel(apercu.value, texte.value, verifie.value?.texte ?? null))

function telechargerModele() {
  const maintenant = new Date()
  const url = URL.createObjectURL(new Blob([modeleFichesMarkdown(props.produits, maintenant)], { type: 'text/markdown;charset=utf-8' }))
  Object.assign(document.createElement('a'), { href: url, download: nomModeleFiches(maintenant) }).click()
  URL.revokeObjectURL(url)
}

async function choisirFichier(evenement: Event) {
  const champ = evenement.target as HTMLInputElement
  const fichier = champ.files?.[0]
  if (!fichier) return
  erreur.value = ''
  fichierLu.value = ''
  try {
    if (!/\.(md|markdown|txt)$/i.test(fichier.name)) erreur.value = 'Choisissez un fichier .md ou .txt.'
    else if (fichier.size > TAILLE_MAX_FICHES_MD) erreur.value = 'Fichier trop lourd : 100 Ko au plus.'
    else {
      texte.value = await fichier.text()
      fichierLu.value = fichier.name
    }
  } catch {
    erreur.value = 'Lecture du fichier impossible. Collez son contenu dans la zone de texte.'
  } finally {
    champ.value = '' // Le même fichier, corrigé, peut être choisi de nouveau
  }
}

async function envoyer(appliquer: boolean) {
  const etat = { texte: texte.value, valider: validerCompletes.value }
  enCours.value = appliquer ? 'enregistrer' : 'verifier'
  erreur.value = ''
  try {
    const { data } = await api.post<ReponseImportFiches>('/api/admin/nutrition/fiches/import', { texte: etat.texte, appliquer, validerCompletes: etat.valider })
    if (appliquer) {
      emit('importe', data.message)
      return
    }
    apercu.value = data
    verifie.value = etat
  } catch (err) {
    // Refus ligne par ligne (tout ou rien) : l'aperçu montre les lignes en cause ; sinon erreur du texte (tableau introuvable…)
    const corps = axios.isAxiosError<Partial<ReponseImportFiches>>(err) ? err.response?.data : undefined
    const parLigne = Array.isArray(corps?.lignes) && !!corps.resume
    apercu.value = parLigne ? (corps as ReponseImportFiches) : null
    verifie.value = parLigne ? etat : null
    erreur.value = messageErreur(err, appliquer ? "L'enregistrement des fiches a échoué. Réessayez dans un instant." : 'La vérification des fiches a échoué. Réessayez dans un instant.')
  } finally {
    enCours.value = ''
  }
}

async function enregistrer() {
  const r = apercu.value?.resume
  if (!r || !enregistrable.value) return
  const etats = verifie.value?.valider ? ` : ${r.validees} validée(s), les autres en brouillon` : ', en brouillon'
  const { isConfirmed } = await Swal.fire({
    title: 'Enregistrer les fiches ?',
    text: `${r.creations} fiche(s) créée(s) et ${r.modifications} modifiée(s)${etats}. Chaque changement est inscrit au journal.`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Oui, enregistrer',
    cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (isConfirmed) await envoyer(true)
}

const boutonSecondaire = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl border border-creme2 bg-white text-xs font-bold text-noir hover:bg-creme'
</script>

<template>
  <section id="import-fiches" aria-labelledby="import-fiches-titre" class="bg-white p-4 rounded-2xl border border-creme2 space-y-4 min-w-0">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 id="import-fiches-titre" class="font-display font-bold text-lg">Importer un fichier Markdown</h2>
        <p class="text-xs text-gris">Remplissez le modèle dans un éditeur de texte ou de notes (Obsidian, Notion, Typora…), puis importez-le : vérification, aperçu, enregistrement en une fois.</p>
      </div>
      <button type="button" @click="emit('fermer')" class="cursor-pointer shrink-0 p-2.5 rounded-xl bg-creme" aria-label="Fermer l'import Markdown"><X class="w-4 h-4" aria-hidden="true" /></button>
    </div>

    <div class="flex flex-col sm:flex-row gap-2">
      <button type="button" @click="telechargerModele" :class="boutonSecondaire">
        <Download class="w-4 h-4" aria-hidden="true" /> Télécharger le modèle (.md)
      </button>
      <label :class="[boutonSecondaire, 'focus-within:ring-2 focus-within:ring-foret']">
        <FileUp class="w-4 h-4" aria-hidden="true" /> Choisir un fichier (.md ou .txt)
        <input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" class="sr-only" @change="choisirFichier" />
      </label>
    </div>
    <p v-if="fichierLu" role="status" class="text-xs text-gris">Fichier « {{ fichierLu }} » chargé dans la zone de texte : vérifiez-le.</p>

    <form @submit.prevent="envoyer(false)" class="space-y-3" novalidate>
      <div>
        <label for="import-fiches-texte" class="block text-xs font-bold">Tableau des fiches</label>
        <textarea id="import-fiches-texte" v-model="texte" rows="8" spellcheck="false" placeholder="Choisissez un fichier ou collez ici le modèle rempli."
          class="mt-1 w-full px-3 py-2 rounded-xl border border-creme2 bg-creme font-mono text-[11px] text-noir" :aria-describedby="erreur ? 'import-fiches-erreur' : undefined"></textarea>
      </div>

      <label for="import-fiches-valider" class="flex items-start gap-3 min-h-11 p-3 rounded-xl border cursor-pointer" :class="validerCompletes ? 'border-foret bg-foret/5' : 'border-creme2'">
        <input id="import-fiches-valider" v-model="validerCompletes" type="checkbox" class="mt-0.5 w-5 h-5 accent-foret shrink-0" />
        <span><strong>Valider les fiches complètes</strong><span class="block text-xs text-gris">Valider, c'est confirmer que les valeurs viennent d'une source fiable.</span></span>
      </label>

      <p v-if="erreur" id="import-fiches-erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>

      <button type="submit" :disabled="!!enCours || !texte.trim()" class="cursor-pointer w-full sm:w-auto inline-flex items-center justify-center min-h-11 px-6 rounded-xl border border-foret text-foret text-sm font-bold hover:bg-foret/5 disabled:opacity-60 disabled:cursor-not-allowed">
        {{ enCours === 'verifier' ? 'Vérification…' : 'Vérifier' }}
      </button>
    </form>

    <section v-if="apercu" aria-labelledby="referentiel-apercu-titre" class="space-y-3 text-xs">
      <ApercuReferentiel :apercu="apercu" nom="Aperçu des fiches nutritionnelles" />

      <p v-if="perime" class="p-2.5 rounded-xl bg-or/15 text-noir">Le texte ou la case « Valider » a changé depuis la vérification : cliquez de nouveau sur « Vérifier ».</p>
      <p v-else-if="apercu.resume.erreurs" class="p-2.5 rounded-xl bg-red-50 text-red-800">Corrigez les lignes en erreur, puis vérifiez de nouveau. Rien n'est enregistré tant qu'une ligne est en erreur.</p>
      <p v-else-if="verifie?.valider" class="text-gris">{{ apercu.resume.validees }} fiche(s) complète(s) validée(s) à l'enregistrement ; les autres restent en brouillon.</p>

      <button type="button" @click="enregistrer" :disabled="!enregistrable || !!enCours" class="cursor-pointer w-full inline-flex items-center justify-center min-h-11 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane disabled:opacity-60 disabled:cursor-not-allowed">
        {{ enCours === 'enregistrer' ? 'Enregistrement…' : 'Enregistrer' }}
      </button>
    </section>
  </section>
</template>
