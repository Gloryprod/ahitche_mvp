<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useToast } from 'vue-toastification'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { jourCotonou } from '@/services/valeursSite'
import { API_PROSPECTION, LIMITES_PROSPECTION, formaterJour, type SourceProspection } from '@/config/prospection'
import ImportParticipants from './ImportParticipants.vue'

// Sources des participants : l'enquête du site (créée d'office, intouchable) et les fiches importées par l'admin, chacune
// avec le texte exact de l'accord donné. Ajout, modification et import réservés à l'admin.

const props = defineProps<{ sources: SourceProspection[]; chargement: boolean; erreurChargement: boolean; estAdmin: boolean }>()
const toast = useToast()
const queryClient = useQueryClient()
const sourcesImport = computed(() => props.sources.filter(s => s.type === 'import'))
const aujourdhui = jourCotonou() // La collecte est passée : aujourd'hui au plus tard, comme le serveur

const form = reactive({ nom: '', texteAccord: '', collecteLe: '', accordOffres: false })
const enEdition = ref<string | null>(null) // Source modifiée ; null : ajout
const envoi = ref(false)
const erreur = ref('')
const champNom = ref<HTMLInputElement | null>(null)

function vider() {
  Object.assign(form, { nom: '', texteAccord: '', collecteLe: '', accordOffres: false })
  enEdition.value = null
  erreur.value = ''
}
async function modifier(s: SourceProspection) {
  Object.assign(form, { nom: s.nom, texteAccord: s.texteAccord, collecteLe: s.collecteLe?.slice(0, 10) ?? '', accordOffres: s.accordOffres === true })
  enEdition.value = s._id
  erreur.value = ''
  await nextTick()
  champNom.value?.focus()
}

async function enregistrer() {
  if (envoi.value) return
  erreur.value = !form.nom.trim() ? 'Écrivez le nom de la source.'
    : !form.texteAccord.trim() ? 'Recopiez le texte exact de l’accord donné par les participants.'
    : !form.collecteLe ? 'Indiquez la date de la collecte.' : ''
  if (erreur.value) return
  envoi.value = true
  const corps = { nom: form.nom.trim(), texteAccord: form.texteAccord.trim(), collecteLe: form.collecteLe, accordOffres: form.accordOffres }
  try {
    if (enEdition.value) await api.put(`${API_PROSPECTION}/sources/${enEdition.value}`, corps)
    else await api.post(`${API_PROSPECTION}/sources`, corps)
    toast.success(enEdition.value ? 'Source modifiée.' : 'Source ajoutée : vous pouvez importer sa liste.')
    vider()
    void queryClient.invalidateQueries({ queryKey: ['prospection'] })
  } catch (err) {
    erreur.value = messageErreur(err, 'La source n’a pas pu être enregistrée. Réessayez dans un instant.')
  } finally {
    envoi.value = false
  }
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
const etiquette = 'block text-xs font-bold text-noir'
</script>

<template>
  <div class="space-y-4">
    <section aria-labelledby="titre-sources" class="bg-white rounded-2xl p-4 space-y-3">
      <h2 id="titre-sources" class="font-bold text-noir">Sources</h2>
      <p class="text-xs">Chaque participant vient d'une source, avec le texte exact de l'accord qu'il a donné.</p>
      <p v-if="chargement" role="status" class="p-4 text-center">Chargement des sources…</p>
      <p v-else-if="erreurChargement" role="alert" class="p-4 rounded-xl bg-red-50 text-red-700 text-center">Les sources n'ont pas pu être chargées.</p>
      <p v-else-if="!sources.length" class="p-4 rounded-xl bg-creme text-center">Aucune source pour le moment.</p>
      <ul v-else class="grid grid-cols-1 lg:grid-cols-2 gap-3" aria-label="Sources">
        <li v-for="s in sources" :key="s._id" class="rounded-xl border border-creme2 p-3 space-y-2">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <p class="min-w-0 font-bold text-noir break-words">{{ s.nom }}</p>
            <span class="flex flex-wrap gap-1.5">
              <span class="px-2 py-0.5 rounded-full text-[11px] font-bold" :class="s.type === 'enquete_site' ? 'bg-foret/10 text-foret' : 'bg-creme2 text-noir'">
                {{ s.type === 'enquete_site' ? 'Enquête du site' : 'Liste importée' }}
              </span>
              <span v-if="s.accordOffres" class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-or/25 text-noir">L'accord couvre les offres</span>
            </span>
          </div>
          <p v-if="s.collecteLe" class="text-xs">Collectée le {{ formaterJour(s.collecteLe) }}</p>
          <blockquote class="text-xs text-noir border-l-4 border-or pl-2.5 break-words"><span class="sr-only">Accord donné : </span>« {{ s.texteAccord }} »</blockquote>
          <button
            v-if="estAdmin && s.type === 'import'" type="button" :aria-label="`Modifier la source ${s.nom}`"
            class="cursor-pointer min-h-11 px-4 rounded-xl border border-creme2 bg-white text-xs font-bold text-foret hover:bg-creme" @click="modifier(s)"
          >Modifier</button>
        </li>
      </ul>
      <p v-if="!estAdmin" class="text-xs">L'ajout d'une source et l'import d'une liste sont réservés à l'administrateur.</p>
    </section>

    <template v-if="estAdmin">
      <form class="bg-white rounded-2xl p-4 space-y-3" novalidate aria-labelledby="titre-form-source" @submit.prevent="enregistrer">
        <h2 id="titre-form-source" class="font-bold text-noir">{{ enEdition ? 'Modifier la source' : 'Ajouter une source' }}</h2>
        <label :class="etiquette">Nom *
          <input ref="champNom" v-model="form.nom" type="text" required :maxlength="LIMITES_PROSPECTION.nomSource" autocomplete="off" :class="champ" placeholder="Ex. Formulaire du marché de Dantokpa" />
        </label>
        <label :class="etiquette">Texte exact de l'accord *
          <textarea v-model="form.texteAccord" rows="3" required :maxlength="LIMITES_PROSPECTION.texteAccord" :class="[champ, 'resize-y']" placeholder="Ex. J'accepte qu'Ahitché me recontacte au sujet de mes réponses"></textarea>
          <span class="mt-1 block text-xs font-normal text-gris">Recopié de la fiche, mot pour mot : c'est la preuve de l'accord des participants. {{ form.texteAccord.length }} / {{ LIMITES_PROSPECTION.texteAccord }}</span>
        </label>
        <label :class="etiquette">Date de la collecte *
          <input v-model="form.collecteLe" type="date" required :max="aujourdhui" :class="[champ, 'block max-w-56']" />
          <span class="mt-1 block text-xs font-normal text-gris">Les fiches sont effacées un an après cette date sans réponse des participants.</span>
        </label>
        <div class="flex items-start gap-3">
          <input id="source-accord-offres" v-model="form.accordOffres" type="checkbox" class="mt-0.5 w-5 h-5 accent-foret shrink-0 cursor-pointer" aria-describedby="source-accord-offres-aide" />
          <div>
            <label for="source-accord-offres" class="text-sm font-bold text-noir cursor-pointer">L'accord donné couvre aussi les offres d'Ahitché</label>
            <p id="source-accord-offres-aide" class="text-xs">À cocher seulement si le texte de l'accord ci-dessus parle d'offres.</p>
          </div>
        </div>
        <p v-if="erreur" role="alert" class="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{{ erreur }}</p>
        <div class="flex flex-wrap gap-2">
          <button type="submit" :disabled="envoi" :aria-busy="envoi" class="cursor-pointer inline-flex items-center justify-center min-h-11 px-5 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane disabled:opacity-60">
            {{ envoi ? 'Enregistrement…' : enEdition ? 'Enregistrer la source' : 'Ajouter la source' }}
          </button>
          <button v-if="enEdition" type="button" class="cursor-pointer min-h-11 px-4 rounded-xl bg-creme text-gris text-sm font-bold hover:bg-creme2" @click="vider">Annuler</button>
        </div>
      </form>

      <ImportParticipants :sources="sourcesImport" />
    </template>
  </div>
</template>
