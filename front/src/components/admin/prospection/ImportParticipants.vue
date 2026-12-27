<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import Swal from 'sweetalert2'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import {
  API_PROSPECTION, LIMITES_PROSPECTION, lireTableau, nombre, type ReponseImportProspects, type SourceProspection,
} from '@/config/prospection'

// Import d'une liste collée (admin) : vérification sans écriture, aperçu (nouveaux, puis chaque ligne non importée avec
// son motif : doublon, exclu ou invalide), puis import. Le serveur contrôle chaque numéro et applique les exclusions ; le journal ne garde
// que des nombres.

const props = defineProps<{ sources: SourceProspection[] }>()
const toast = useToast()
const queryClient = useQueryClient()

const source = ref('')
const texte = ref('')
const lu = computed(() => lireTableau(texte.value))
const verifie = ref<{ source: string; texte: string } | null>(null) // Source et texte de la dernière vérification
const apercu = ref<ReponseImportProspects | null>(null)
const erreur = ref('')
const enCours = ref<'' | 'verifier' | 'importer'>('')

const perime = computed(() => !!verifie.value && (verifie.value.texte !== texte.value || verifie.value.source !== source.value))
const importable = computed(() => !!apercu.value && !perime.value && apercu.value.nouveaux > 0)
const nomSource = computed(() => props.sources.find(s => s._id === source.value)?.nom ?? '')
// Ligne non importée -> son numéro dans le texte collé et son contenu (le serveur compte les lignes envoyées à partir de 1)
const refusees = computed(() => {
  const { lignes, numeros } = lireTableau(verifie.value?.texte ?? '')
  return (apercu.value?.invalides ?? []).map(i => ({
    ...i, numero: numeros[i.ligne - 1] ?? i.ligne, contenu: [lignes[i.ligne - 1]?.prenom, lignes[i.ligne - 1]?.telephone].filter(Boolean).join(' · '),
  }))
})

async function envoyer(appliquer: boolean) {
  erreur.value = ''
  const { lignes } = lu.value
  if (!source.value) erreur.value = 'Choisissez la source de cette liste.'
  else if (!lignes.length) erreur.value = 'Collez au moins une ligne : prénom, téléphone, besoins.'
  else if (lignes.length > LIMITES_PROSPECTION.lignesImport) erreur.value = `${LIMITES_PROSPECTION.lignesImport} lignes au plus par import : vous en avez collé ${lignes.length}. Importez la liste en plusieurs fois.`
  if (erreur.value) return
  const etat = { source: source.value, texte: texte.value }
  enCours.value = appliquer ? 'importer' : 'verifier'
  try {
    const { data } = await api.post<ReponseImportProspects>(`${API_PROSPECTION}/import`, { source: etat.source, lignes, appliquer })
    if (appliquer) {
      toast.success(`${nombre(data.nouveaux, 'participant importé', 'participants importés')} : ${data.nouveaux > 1 ? 'ils sont' : 'il est'} « à contacter ».`)
      texte.value = ''
      apercu.value = null
      verifie.value = null
      void queryClient.invalidateQueries({ queryKey: ['prospection'] })
      return
    }
    apercu.value = data
    verifie.value = etat
  } catch (err) {
    erreur.value = messageErreur(err, appliquer ? 'L’import a échoué. Réessayez dans un instant.' : 'La vérification a échoué. Réessayez dans un instant.')
  } finally {
    enCours.value = ''
  }
}

async function importer() {
  const a = apercu.value
  if (!a || !importable.value || enCours.value) return
  const { isConfirmed } = await Swal.fire({
    titleText: `Importer ${nombre(a.nouveaux, 'participant')} ?`,
    text: `Rattachés à la source « ${nomSource.value} », ils seront « à contacter ». Les doublons, les numéros exclus et les lignes invalides ne sont pas importés.`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Importer',
    cancelButtonText: 'Annuler',
    confirmButtonColor: 'var(--color-foret)',
    cancelButtonColor: 'var(--color-gris)',
    customClass: { popup: 'rounded-2xl font-body' },
  })
  if (isConfirmed) await envoyer(true)
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
</script>

<template>
  <section aria-labelledby="titre-import" class="bg-white rounded-2xl p-4 space-y-4">
    <div>
      <h2 id="titre-import" class="font-bold text-noir">Importer une liste</h2>
      <p class="text-xs">
        Une ligne par participant : prénom, téléphone, besoins, séparés par une tabulation (copié d'un tableur), un point-virgule
        ou un tableau Markdown. Une ligne d'en-tête (Prénom, Téléphone, Besoins) est reconnue, dans n'importe quel ordre.
        {{ LIMITES_PROSPECTION.lignesImport }} lignes au plus.
      </p>
    </div>

    <p v-if="!sources.length" class="p-3 rounded-xl bg-or/15 text-noir text-xs font-semibold">Ajoutez d'abord la source de la liste, avec le texte exact de l'accord donné par les participants.</p>
    <form v-else class="space-y-3" novalidate @submit.prevent="envoyer(false)">
      <label class="block text-xs font-bold text-noir">Source *
        <select v-model="source" required :class="champ">
          <option value="" disabled>Choisissez la source</option>
          <option v-for="s in sources" :key="s._id" :value="s._id">{{ s.nom }}</option>
        </select>
      </label>
      <div>
        <label for="prospection-import-texte" class="block text-xs font-bold text-noir">Tableau collé *</label>
        <textarea
          id="prospection-import-texte" v-model="texte" rows="8" spellcheck="false" :class="[champ, 'font-mono text-xs resize-y']"
          placeholder="Prénom;Téléphone;Besoins&#10;Awa;97 00 00 01;Riz et huile chaque mois" aria-describedby="prospection-import-lues"
        ></textarea>
        <p id="prospection-import-lues" class="mt-1 text-xs">{{ nombre(lu.lignes.length, 'ligne lue', 'lignes lues') }}</p>
      </div>
      <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
      <button
        type="submit" :disabled="!!enCours || !texte.trim()" :aria-busy="enCours === 'verifier'"
        class="cursor-pointer w-full sm:w-auto inline-flex items-center justify-center min-h-11 px-6 rounded-xl border border-foret text-foret text-sm font-bold hover:bg-foret/5 disabled:opacity-60 disabled:cursor-not-allowed"
      >{{ enCours === 'verifier' ? 'Vérification…' : 'Vérifier' }}</button>
    </form>

    <section v-if="apercu" aria-labelledby="titre-apercu-import" class="space-y-3 border-t border-creme2 pt-3">
      <h3 id="titre-apercu-import" class="font-bold text-noir">Aperçu de l'import</h3>
      <dl class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div v-for="c in [{ libelle: 'Nouveaux', valeur: apercu.nouveaux }, { libelle: 'Doublons', valeur: apercu.doublons }, { libelle: 'Exclus', valeur: apercu.exclus }, { libelle: 'Invalides', valeur: apercu.invalides.length - apercu.doublons - apercu.exclus }]" :key="c.libelle" class="rounded-xl bg-creme p-2.5">
          <dt>{{ c.libelle }}</dt>
          <dd class="font-display font-bold text-xl text-foret tabular-nums">{{ c.valeur }}</dd>
        </div>
      </dl>
      <p class="text-xs">Doublons : numéros déjà dans la prospection ou répétés dans la liste. Exclus : numéros qui ont répondu STOP, ou comptes clients qui ont refusé les offres ou se sont désinscrits des messages.</p>
      <div v-if="refusees.length" class="space-y-1">
        <h4 class="text-xs font-bold text-noir">Lignes non importées</h4>
        <ul class="rounded-xl border border-creme2 divide-y divide-creme2 text-xs" aria-label="Lignes non importées">
          <li v-for="r in refusees" :key="r.ligne" class="p-2.5 break-words">
            <span class="font-bold text-noir">Ligne {{ r.numero }}</span><template v-if="r.contenu"> ({{ r.contenu }})</template> : {{ r.motif }}
          </li>
        </ul>
      </div>
      <p v-if="perime" class="p-2.5 rounded-xl bg-or/15 text-noir text-xs">Le tableau ou la source a changé depuis la vérification : cliquez de nouveau sur « Vérifier ».</p>
      <p v-else-if="!apercu.nouveaux" class="p-2.5 rounded-xl bg-creme text-noir text-xs">Aucun nouveau participant à importer.</p>
      <button
        type="button" :disabled="!importable || !!enCours" :aria-busy="enCours === 'importer'"
        class="cursor-pointer w-full inline-flex items-center justify-center min-h-11 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane disabled:opacity-60 disabled:cursor-not-allowed"
        @click="importer"
      >{{ enCours === 'importer' ? 'Import…' : `Importer ${nombre(apercu.nouveaux, 'participant')}` }}</button>
    </section>
  </section>
</template>
