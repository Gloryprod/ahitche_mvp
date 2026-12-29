<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import { ImagePlus, Loader2, RotateCcw, Undo2 } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { nomFichierPhoto, reduireImage } from '@/services/images'
import { EMPLACEMENTS_FRISE, REGLES_PHOTO, photoDuCode, urlPhotoValide, type EmplacementFrise, type PhotosSite } from '@/services/valeursSite'
import { PHOTOS, TITRES_FRISE, composerFrise, photoAffichee } from '@/config/photos'
import PhotoAFournir from '@/components/ui/PhotoAFournir.vue'
import FermeAVous from '@/components/sections/FermeAVous.vue'
import ApercuDansCadre from './ApercuDansCadre.vue'
import { CLASSES_FORMULAIRE, idChamp, idPhoto, photosAEnvoyer } from './champsSite'

// Onglet « Photos » de l'écran « Site public » (docs-internes/admin/CONTRAT-site-public-D.md) : une carte par photo de
// la frise « De la ferme à vous ». « Remplacer la photo », ou une photo glissée sur la carte, la réduit dans le
// navigateur (1600 px au plus) puis l'envoie (POST /api/admin/site/photo) : elle reste « Envoyée, pas encore publiée »
// jusqu'à « Publier ». La photo du haut de l'accueil reste dans le code.
// Publication, confirmation et historique : SitePublic.vue.
const photos = defineModel<PhotosSite>('photos', { required: true })
const televersement = defineModel<EmplacementFrise | ''>('televersement', { default: '' }) // Emplacement en cours d'envoi
const props = defineProps<{
  publiees: PhotosSite // Photos du site, pour « Remettre la photo du site »
  erreur: { champ: string; message: string }
  lectureSeule: boolean
}>()

const FORMATS = ['image/jpeg', 'image/png', 'image/webp']
const TAILLE_ENVOI = 1600 // px, côté le plus long (le serveur ramène aussi à 1600)
const POIDS_MAX = 5 * 1024 * 1024 // Limite du serveur

// Erreur d'envoi, sous la carte de l'emplacement concerné (et erreur de publication sur la photo elle-même)
const erreursEnvoi = reactive<Record<EmplacementFrise, string>>(
  Object.fromEntries(EMPLACEMENTS_FRISE.map(cle => [cle, ''])) as Record<EmplacementFrise, string>,
)
const annonce = ref('')
const erreurDe = (cle: EmplacementFrise, champ: 'url' | 'alt' | 'droits') => (props.erreur.champ === idPhoto(cle, champ) ? props.erreur.message : '')
const erreurPhoto = (cle: EmplacementFrise) => erreursEnvoi[cle] || erreurDe(cle, 'url')
const id = (cle: EmplacementFrise, champ: 'url' | 'alt' | 'droits') => idChamp(idPhoto(cle, champ))

const envoi = computed(() => photosAEnvoyer(photos.value))
const modifiee = (cle: EmplacementFrise) => JSON.stringify(envoi.value[cle]) !== JSON.stringify(photosAEnvoyer(props.publiees)[cle])
// Photo envoyée depuis cet écran, qui n'est pas encore celle du site
const envoyee = (cle: EmplacementFrise) => !!photos.value[cle].url && photos.value[cle].url !== props.publiees[cle].url
function etat(cle: EmplacementFrise): { texte: string; classe: string } {
  if (envoyee(cle)) return { texte: 'Envoyée, pas encore publiée', classe: 'bg-or/25 text-noir' }
  if (modifiee(cle)) return { texte: 'Modifiée, à publier', classe: 'bg-or/25 text-noir' }
  return photos.value[cle].url ? { texte: 'Photo publiée', classe: 'bg-foret/10 text-foret' } : { texte: 'Photo par défaut', classe: 'bg-creme2 text-noir' }
}

// Aperçu : la vraie frise de l'accueil avec les photos du formulaire
const frise = computed(() => composerFrise(envoi.value))

function choisir(cle: EmplacementFrise, event: Event) {
  const input = event.target as HTMLInputElement
  const fichier = input.files?.[0]
  input.value = '' // Permet de reprendre le même fichier après une erreur
  void envoyer(cle, fichier)
}

// Glisser-déposer d'un fichier sur la carte d'un emplacement (ordinateur)
const survol = ref<EmplacementFrise | ''>('')
const avecFichier = (e: DragEvent) => !props.lectureSeule && !!e.dataTransfer?.types.includes('Files')
function survoler(cle: EmplacementFrise, e: DragEvent) {
  if (!avecFichier(e)) return
  e.preventDefault() // Dépôt permis
  e.dataTransfer!.dropEffect = televersement.value ? 'none' : 'copy'
  survol.value = cle
}
function quitter(e: DragEvent) {
  if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) survol.value = ''
}
// Fichier lâché hors d'une carte (entre deux cartes, ailleurs dans l'écran) : le navigateur ouvrirait l'image à la place
// de l'admin. Une carte qui accepte le dépôt l'a déjà traité (defaultPrevented).
useEventListener(window, 'dragover', (e: DragEvent) => {
  if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'none'
})
useEventListener(window, 'drop', (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
function deposer(cle: EmplacementFrise, e: DragEvent) {
  survol.value = ''
  if (!avecFichier(e)) return
  e.preventDefault() // Le navigateur n'ouvre pas le fichier
  void envoyer(cle, e.dataTransfer?.files[0])
}

async function envoyer(cle: EmplacementFrise, fichier: File | undefined) {
  if (!fichier || televersement.value) return
  erreursEnvoi[cle] = ''
  if (!FORMATS.includes(fichier.type)) {
    erreursEnvoi[cle] = 'Photo au format JPEG, PNG ou WebP.'
    return
  }
  televersement.value = cle
  annonce.value = `Envoi de la photo « ${TITRES_FRISE[cle]} »…`
  try {
    // Photo de téléphone (3 à 5 Mo) réduite dans le navigateur avant l'envoi : connexions lentes
    const image = await reduireImage(fichier, TAILLE_ENVOI)
    if (image.size > POIDS_MAX) {
      erreursEnvoi[cle] = 'Photo trop lourde, même réduite : 5 Mo au plus. Essayez une autre photo.'
      annonce.value = ''
      return
    }
    const donnees = new FormData()
    donnees.append('photo', image, nomFichierPhoto(image, fichier))
    const { url, publicId } = (await api.post('/api/admin/site/photo', donnees)).data ?? {}
    if (typeof url !== 'string' || typeof publicId !== 'string' || !urlPhotoValide(url, publicId)) {
      erreursEnvoi[cle] = 'La photo a été envoyée mais son adresse n\'est pas reconnue. Prévenez l\'équipe technique.'
      annonce.value = ''
      return
    }
    // Nouvelle photo : sa description et la case des droits sont à remplir pour elle
    photos.value[cle] = { url, publicId, alt: '', droits: false }
    annonce.value = `Photo « ${TITRES_FRISE[cle]} » envoyée : décrivez-la, cochez la case des droits, puis publiez.`
    await nextTick()
    document.getElementById(id(cle, 'alt'))?.focus()
  } catch (err) {
    erreursEnvoi[cle] = messageErreur(err, 'La photo n\'a pas pu être envoyée. Vérifiez la connexion et réessayez.')
    annonce.value = ''
  } finally {
    televersement.value = ''
  }
}

function revenirAuCode(cle: EmplacementFrise) {
  photos.value[cle] = photoDuCode()
  erreursEnvoi[cle] = ''
  annonce.value = `Étape « ${TITRES_FRISE[cle]} » : la photo par défaut reviendra à la publication.`
}
function annuler(cle: EmplacementFrise) {
  photos.value[cle] = { ...props.publiees[cle] }
  erreursEnvoi[cle] = ''
  annonce.value = `Étape « ${TITRES_FRISE[cle]} » : photo du site rétablie dans le formulaire.`
}

// Description sur une seule ligne : Entrée ne crée pas de retour à la ligne (le serveur les refuse)
const sansRetourLigne = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault() }
const bouton = 'cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl text-sm font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed'
</script>

<template>
  <div class="space-y-5">
    <p class="sr-only" role="status">{{ annonce }}</p>
    <ol class="grid grid-cols-1 gap-3">
      <li
        v-for="(cle, i) in EMPLACEMENTS_FRISE"
        :key="cle"
        :class="['relative rounded-2xl border p-3 sm:p-4 space-y-3 min-w-0', survol === cle ? 'border-foret border-dashed bg-foret/5' : 'border-creme2']"
        @dragenter="survoler(cle, $event)"
        @dragover="survoler(cle, $event)"
        @dragleave="quitter"
        @drop="deposer(cle, $event)"
      >
        <div class="flex items-start justify-between gap-2">
          <h3 class="font-bold text-noir text-sm">Étape {{ i + 1 }} · {{ TITRES_FRISE[cle] }}</h3>
          <!-- Nouvel état : la pastille apparaît en douceur -->
          <span
            :key="etat(cle).texte"
            :class="['motion-safe:animate-fadeIn shrink-0 px-2 py-0.5 rounded-full text-xs font-bold', etat(cle).classe]"
          >
            {{ etat(cle).texte }}
          </span>
        </div>

        <div class="grid grid-cols-1 min-[420px]:grid-cols-[10rem_minmax(0,1fr)] gap-3 items-start">
          <figure class="w-full max-w-60 space-y-1">
            <div class="rounded-2xl overflow-hidden">
              <PhotoAFournir :photo="photoAffichee(cle, photos[cle])" tailles="(min-width: 420px) 160px, 90vw" compact />
            </div>
            <figcaption class="text-sm">{{ modifiee(cle) ? 'Après la publication' : 'Photo actuelle du site' }}</figcaption>
          </figure>
          <dl class="text-sm space-y-1.5 min-w-0">
            <div>
              <dt class="font-bold text-noir">Sujet attendu</dt>
              <dd>{{ PHOTOS[cle].sujet }}</dd>
            </div>
            <div>
              <dt class="font-bold text-noir">Cadrage</dt>
              <dd>{{ PHOTOS[cle].cadrage }} · {{ PHOTOS[cle].dimensions }}, recadrée en {{ PHOTOS[cle].ratio.replace(' / ', ':') }} sur le site</dd>
            </div>
          </dl>
        </div>

        <div v-if="!lectureSeule" class="flex flex-wrap gap-2">
          <label
            class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl bg-foret text-white text-sm font-bold hover:bg-savane has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foret"
            :class="{ 'opacity-60 pointer-events-none': televersement !== '' }"
          >
            <Loader2 v-if="televersement === cle" class="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <ImagePlus v-else class="w-4 h-4" aria-hidden="true" />
            {{ televersement === cle ? 'Envoi…' : 'Remplacer la photo' }}<span class="sr-only"> « {{ TITRES_FRISE[cle] }} »</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" :disabled="televersement !== ''" :aria-describedby="`aide-photo-${cle}`" @change="choisir(cle, $event)" />
          </label>
          <button v-if="photos[cle].url" type="button" :disabled="televersement !== ''" :class="[bouton, 'bg-creme text-foret hover:bg-creme2']" @click="revenirAuCode(cle)">
            <RotateCcw class="w-4 h-4" aria-hidden="true" /> Revenir à la photo par défaut<span class="sr-only"> « {{ TITRES_FRISE[cle] }} »</span>
          </button>
          <button v-if="modifiee(cle)" type="button" :disabled="televersement !== ''" :class="[bouton, 'bg-creme text-gris hover:bg-creme2']" @click="annuler(cle)">
            <Undo2 class="w-4 h-4" aria-hidden="true" /> Remettre la photo du site<span class="sr-only"> « {{ TITRES_FRISE[cle] }} »</span>
          </button>
        </div>
        <p v-if="!lectureSeule" :id="`aide-photo-${cle}`" class="text-sm">JPEG, PNG ou WebP<span class="pointer-coarse:hidden">, à choisir ou à glisser sur cette carte</span>, réduite à 1600 px avant l'envoi.</p>
        <!-- Fichier glissé au-dessus de la carte -->
        <p v-if="survol === cle" class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl bg-creme/90 text-foret text-base font-bold" aria-hidden="true">
          <ImagePlus class="w-8 h-8" />{{ televersement ? 'Un envoi est déjà en cours' : 'Déposez la photo ici' }}
        </p>
        <!-- Erreur d'envoi ou adresse refusée à la publication : sous la photo de cet emplacement -->
        <p v-if="erreurPhoto(cle)" :id="id(cle, 'url')" role="alert" tabindex="-1" class="p-3 rounded-xl bg-red-50 text-red-800 text-sm font-semibold">{{ erreurPhoto(cle) }}</p>

        <template v-if="photos[cle].url">
          <div>
            <label :for="id(cle, 'alt')" :class="CLASSES_FORMULAIRE.etiquette">Description de la photo *</label>
            <textarea
              :id="id(cle, 'alt')" v-model="photos[cle].alt" rows="2" required :maxlength="REGLES_PHOTO.alt.max" :placeholder="PHOTOS[cle].alt" :disabled="lectureSeule"
              :class="[CLASSES_FORMULAIRE.champ, 'resize-y']" :aria-invalid="erreurDe(cle, 'alt') ? 'true' : undefined"
              :aria-describedby="`${id(cle, 'alt')}-aide${erreurDe(cle, 'alt') ? ` ${id(cle, 'alt')}-erreur` : ''}`"
              @keydown="sansRetourLigne"
            ></textarea>
            <p :id="`${id(cle, 'alt')}-aide`" class="mt-1 text-sm flex justify-between gap-2"><span>Ce que montre la photo, lu aux personnes malvoyantes ; {{ REGLES_PHOTO.alt.min }} caractères au moins.</span><span class="shrink-0 tabular-nums">{{ photos[cle].alt.length }}/{{ REGLES_PHOTO.alt.max }}</span></p>
            <p v-if="erreurDe(cle, 'alt')" :id="`${id(cle, 'alt')}-erreur`" :class="CLASSES_FORMULAIRE.erreur">{{ erreurDe(cle, 'alt') }}</p>
          </div>
          <div>
            <label :for="id(cle, 'droits')" class="flex items-start gap-3 min-h-11 p-3 rounded-xl border cursor-pointer" :class="photos[cle].droits ? 'border-foret bg-foret/5' : 'border-creme2'">
              <input :id="id(cle, 'droits')" v-model="photos[cle].droits" type="checkbox" :disabled="lectureSeule" class="mt-0.5 w-5 h-5 shrink-0 accent-foret" :aria-invalid="erreurDe(cle, 'droits') ? 'true' : undefined" :aria-describedby="erreurDe(cle, 'droits') ? `${id(cle, 'droits')}-erreur` : undefined" />
              <span class="text-sm text-noir">Droits vérifiés : photo de l'équipe Ahitché, de son auteur avec son accord écrit, ou sous licence ; et accord écrit de chaque personne visible *</span>
            </label>
            <p v-if="erreurDe(cle, 'droits')" :id="`${id(cle, 'droits')}-erreur`" :class="CLASSES_FORMULAIRE.erreur">{{ erreurDe(cle, 'droits') }}</p>
          </div>
        </template>
      </li>
    </ol>

    <!-- Aperçu (cadre de l'écran) : la vraie frise de l'accueil -->
    <ApercuDansCadre cle="photos">
      <FermeAVous :photos="frise" apercu />
    </ApercuDansCadre>
  </div>
</template>
