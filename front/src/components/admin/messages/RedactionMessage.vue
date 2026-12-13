<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  CANAUX, LIMITES_MESSAGE, PIED_EMAIL, LIEN_DESINSCRIPTION, personnaliser, texteWhatsApp, type Canal,
} from '@/config/messagesGroupes'

// Rédaction d'un message groupé : canaux, objet de l'e-mail, texte avec {prenom}, aperçus tels que le client les reçoit
// (même personnalisation que le serveur).

const props = defineProps<{ nombre: number; nomApercu: string }>()
const canaux = defineModel<Canal[]>('canaux', { required: true })
const objet = defineModel<string>('objet', { required: true })
const texte = defineModel<string>('texte', { required: true })

const email = computed(() => canaux.value.includes('email'))
const whatsapp = computed(() => canaux.value.includes('whatsapp'))
const apercuEmail = computed(() => personnaliser(texte.value.trim(), props.nomApercu))
const apercuWhatsApp = computed(() => texteWhatsApp(texte.value.trim(), props.nomApercu))

// {prenom} inséré à l'endroit du curseur
const champTexte = ref<HTMLTextAreaElement | null>(null)
async function insererPrenom() {
  const el = champTexte.value
  const debut = el?.selectionStart ?? texte.value.length
  const fin = el?.selectionEnd ?? debut
  const suite = texte.value.slice(0, debut) + '{prenom}' + texte.value.slice(fin)
  if (suite.length > LIMITES_MESSAGE.texte) return
  texte.value = suite
  await nextTick()
  el?.focus()
  el?.setSelectionRange(debut + 8, debut + 8)
}

const champ = 'mt-1 w-full min-h-11 px-3 py-2 rounded-xl border border-creme2 bg-creme text-sm text-noir font-normal'
const etiquette = 'block text-xs font-bold text-noir'
</script>

<template>
  <div class="space-y-4">
    <fieldset>
      <legend :class="etiquette">Canaux</legend>
      <div class="mt-1 flex flex-wrap gap-2">
        <label v-for="c in CANAUX" :key="c.id" class="cursor-pointer">
          <input v-model="canaux" :value="c.id" type="checkbox" class="peer sr-only" />
          <span class="inline-flex items-center min-h-11 px-4 rounded-full border text-xs font-bold bg-white text-gris border-creme2 peer-checked:bg-foret peer-checked:text-white peer-checked:border-foret peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-or">
            {{ c.libelle }}
          </span>
        </label>
      </div>
    </fieldset>

    <p v-if="email && nombre > LIMITES_MESSAGE.destinatairesEmail" class="p-2.5 rounded-xl bg-or/15 text-xs font-semibold text-noir">
      L'e-mail part à {{ LIMITES_MESSAGE.destinatairesEmail }} clients au plus par envoi : vous en avez coché {{ nombre }}.
      Décochez-en ou envoyez seulement par WhatsApp.
    </p>

    <label v-if="email" :class="etiquette">Objet de l'e-mail
      <input v-model="objet" type="text" :maxlength="LIMITES_MESSAGE.objet" autocomplete="off" :class="champ" placeholder="Ex. Nouveautés de décembre" />
    </label>

    <div>
      <div class="flex flex-wrap items-end justify-between gap-2">
        <label for="messages-texte" :class="etiquette">Message</label>
        <button type="button" class="cursor-pointer min-h-11 px-3 rounded-xl border border-creme2 bg-white text-xs font-bold text-foret hover:bg-creme" @click="insererPrenom">
          Insérer {prenom}
        </button>
      </div>
      <textarea
        id="messages-texte" ref="champTexte" v-model="texte" rows="6" :maxlength="LIMITES_MESSAGE.texte" :class="[champ, 'resize-y']"
        placeholder="Bonjour {prenom}, …" aria-describedby="messages-compteur messages-aide-prenom"
      ></textarea>
      <div class="mt-1 flex flex-wrap justify-between gap-x-3 text-xs">
        <p id="messages-aide-prenom">{prenom} sera remplacé par le prénom de chaque client.</p>
        <p id="messages-compteur">{{ texte.length }} / {{ LIMITES_MESSAGE.texte }} caractères</p>
      </div>
    </div>

    <!-- Aperçus -->
    <div v-if="email || whatsapp" class="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <figure v-if="email" class="rounded-xl border border-creme2 bg-white overflow-hidden">
        <figcaption class="px-3 py-2 bg-creme text-xs font-bold text-noir">Aperçu de l'e-mail{{ nomApercu ? ` pour ${nomApercu}` : '' }}</figcaption>
        <div class="p-3 space-y-3">
          <p class="text-xs break-words"><span class="font-bold text-noir">Objet :</span> {{ objet.trim() || '(à écrire)' }}</p>
          <p class="border-t-4 border-foret pt-3 text-sm text-noir whitespace-pre-line break-words">{{ apercuEmail || 'Votre message apparaîtra ici.' }}</p>
          <p class="border-t border-creme2 pt-2 text-xs">
            {{ PIED_EMAIL }} <span class="font-semibold text-foret underline underline-offset-2">{{ LIEN_DESINSCRIPTION }}</span>
          </p>
        </div>
      </figure>
      <figure v-if="whatsapp" class="rounded-xl border border-creme2 bg-creme overflow-hidden">
        <figcaption class="px-3 py-2 bg-creme2 text-xs font-bold text-noir">Aperçu du message WhatsApp{{ nomApercu ? ` pour ${nomApercu}` : '' }}</figcaption>
        <div class="p-3">
          <p class="ml-auto w-fit max-w-full rounded-xl rounded-tr-none bg-white p-3 text-sm text-noir whitespace-pre-wrap break-words shadow-sm">{{ apercuWhatsApp }}</p>
        </div>
      </figure>
    </div>
  </div>
</template>
