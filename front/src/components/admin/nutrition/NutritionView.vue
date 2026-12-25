<script setup lang="ts">
import { ref, reactive, computed, watch, nextTick, defineAsyncComponent } from 'vue'
import axios from 'axios'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { Scale, Search, MessageCircle, X, ShieldCheck, ArrowDownWideNarrow, RotateCw } from 'lucide-vue-next'
import api from '@/stores/api'
import { messageErreur } from '@/services/erreurs'
import { useAuthStore } from '@/stores/auth'
import { peutEcrire } from '@/config/roles'
import { formaterPeriode, nomMois, type ObjectifDuMois, type ReperesFicheClient, type ResumeReperes } from '@/services/reperesNutrition'
import ReperesLivraisons from '@/components/nutrition/ReperesLivraisons.vue'
import HistoriqueReperes from '@/components/nutrition/HistoriqueReperes.vue'
import NavigationNutrition from './NavigationNutrition.vue'
// Entretiens nutritionnels (étape 2, accord du client) : section à part, chargée à l'ouverture d'une fiche
const EntretiensClient = defineAsyncComponent(() => import('./EntretiensClient.vue'))

// Suivi alimentaire : clients ayant rempli le questionnaire (avec leur accord) et journal.
// Les idées de repas ont leur propre écran (IdeesRepas.vue).
// v1 sans données de santé (autorisation APDP préalable, voir docs/conception-menu-admin.md, point 4.2).
// Repères (lot 3) : seulement pour un client dont l'analyse est active (consentement v2, ouverture aux clients) ;
// sinon le serveur renvoie reperes: null dans la liste et 409 pour la fiche, et seuls questionnaire et journal s'affichent.

interface ClientSuivi {
  userId: string; nom: string; telephone: string; quartier: string; formule: string; personnes: number; prochainPoint: string | null
  dernierSuivi: { date: string; type: string } | null; reperes?: ResumeReperes | null; objectifDuMois?: ObjectifDuMois | null
  entretienEnvoye?: boolean; dernierEntretien?: string | null // Questionnaire des entretiens envoyé, dernier entretien validé
}
interface Fiche {
  client: { username: string; telephone: string; quartier: string; adresse: string; formuleHabituelle: string }
  profil: { foyer: Record<string, number>; objectifs: string[]; platsAimes: string; alimentsNonAimes: string; prochainPoint: string | null; consentement: { date: string; version: string }
    accordWhatsApp?: { actif: boolean; date: string | null } } // Absent sur un ancien profil : pas d'accord
  journal: { _id: string; type: string; contenu: string; visibleClient: boolean; createdAt: string; auteur?: { username: string } }[]
}

const LIBELLES_TRANCHES: Record<string, string> = { '0-5': '0-5 ans', '6-12': '6-12 ans', '13-17': '13-17 ans', '18-59': '18-59 ans', '60+': '60 ans et +' }

const authStore = useAuthStore()
const ecriture = computed(() => peutEcrire(authStore.role.value, 'nutrition'))
const queryClient = useQueryClient()
const onglet = ref<'clients'>('clients')
const notification = ref({ text: '', type: '' })
const notifier = (text: string, type: string) => {
  notification.value = { text, type }
  setTimeout(() => notification.value = { text: '', type: '' }, 4000)
}
const dateFr = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

// --- Clients suivis ---
const recherche = ref('')
const rechercheDifferee = ref('')
let minuteur: ReturnType<typeof setTimeout>
watch(recherche, v => { clearTimeout(minuteur); minuteur = setTimeout(() => { rechercheDifferee.value = v }, 400) })

// « Les repères à compléter d'abord » : tri du serveur (?tri=alertes), puis le prochain point le plus proche
const triAlertes = ref(false)
const { data: clients, isLoading } = useQuery({
  queryKey: ['nutrition', 'clients', rechercheDifferee, triAlertes],
  queryFn: async (): Promise<ClientSuivi[]> => (await api.get('/api/admin/nutrition/clients', {
    params: { search: rechercheDifferee.value || undefined, tri: triAlertes.value ? 'alertes' : undefined },
  })).data,
})
// Point mensuel à faire dans les 5 prochains jours, ou en retard
const pointAFaire = (c: ClientSuivi) => !!c.prochainPoint && new Date(c.prochainPoint).getTime() <= Date.now() + 5 * 86400e3
const ligneSuivi = (c: ClientSuivi) => [
  c.prochainPoint ? `Prochain point : ${dateFr(c.prochainPoint)}` : '',
  c.dernierSuivi ? `Dernier suivi : ${c.dernierSuivi.type.toLowerCase()} du ${dateFr(c.dernierSuivi.date)}` : 'Aucun suivi pour le moment',
  c.dernierEntretien ? `Dernier entretien : ${dateFr(c.dernierEntretien)}` : '',
].filter(Boolean).join(' · ')

const clientOuvert = ref<string | null>(null)
const ficheEl = ref<HTMLElement | null>(null)
const { data: fiche } = useQuery({
  queryKey: ['nutrition', 'fiche', clientOuvert],
  queryFn: async (): Promise<Fiche> => (await api.get(`/api/admin/nutrition/clients/${clientOuvert.value}`)).data,
  enabled: computed(() => !!clientOuvert.value),
})

// Repères, historique et objectif du client : demandés sauf si la liste dit l'analyse inactive (reperes: null) ;
// un 409 (analyse désactivée entre-temps) donne le même message que la liste
const clientChoisi = computed(() => clients.value?.find(c => c.userId === clientOuvert.value))
const { data: reperesFiche, error: erreurReperes, isLoading: chargementReperes, refetch: rechargerReperes } = useQuery({
  queryKey: ['nutrition', 'reperes-client', clientOuvert],
  queryFn: async (): Promise<ReperesFicheClient> => (await api.get(`/api/admin/nutrition/clients/${clientOuvert.value}/reperes`)).data,
  enabled: computed(() => !!clientOuvert.value && clientChoisi.value?.reperes !== null),
  retry: false,
})
const sansAnalyse = computed(() => clientChoisi.value?.reperes === null
  || (axios.isAxiosError(erreurReperes.value) && erreurReperes.value.response?.status === 409))
const resultatFiche = computed(() => {
  const r = reperesFiche.value?.reperes
  return r && !r.vide ? r : null
})

// Au téléphone, la fiche s'affiche sous la liste : on l'amène à l'écran dès qu'elle est chargée
watch(fiche, async (f) => {
  if (!f) return
  await nextTick()
  if (window.innerWidth < 1024) ficheEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
})

const sousTitreFiche = computed(() => {
  if (!fiche.value) return ''
  const { client, profil } = fiche.value
  return [client.formuleHabituelle, client.telephone, `accord du ${dateFr(profil.consentement.date)}`].filter(Boolean).join(' · ')
})

const suivi = reactive({ type: 'Recommandation', contenu: '', visibleClient: true })
watch(() => suivi.type, t => { suivi.visibleClient = t !== 'Note interne' })
const envoi = ref(false)

async function ajouterSuivi() {
  envoi.value = true
  try {
    const { data } = await api.post(`/api/admin/nutrition/clients/${clientOuvert.value}/suivi`, suivi)
    notifier(data.message, 'success')
    suivi.contenu = ''
    // Liste (dernier suivi) et journal ; pas les repères, que le journal ne change pas
    queryClient.invalidateQueries({ queryKey: ['nutrition', 'clients'] })
    queryClient.invalidateQueries({ queryKey: ['nutrition', 'fiche'] })
  } catch (err) {
    notifier(messageErreur(err, 'Enregistrement impossible'), 'error')
  } finally {
    envoi.value = false
  }
}

// Envoi d'une recommandation au client sur WhatsApp (question 31)
const lienWhatsApp = (telephone: string, nom: string, texte: string) =>
  `https://wa.me/${telephone.replace(/\D/g, '')}?text=${encodeURIComponent(`Bonjour ${nom} 👋\nConseil de votre nutritionniste Ahitché :\n\n${texte}`)}`

</script>

<template>
  <div class="space-y-4 animate-fadeIn text-sm text-noir">
    <div v-if="notification.text" role="status" :class="[notification.type === 'success' ? 'bg-green-50 text-green-800 border-green-200' : 'bg-red-50 text-red-700 border-red-200', 'p-4 rounded-xl border text-xs font-semibold fixed top-4 right-4 left-4 sm:left-auto z-50 max-w-sm']">
      {{ notification.text }}
    </div>

    <div class="bg-white p-4 rounded-2xl space-y-2">
      <h1 class="font-display font-bold text-xl flex items-center gap-2"><Scale class="w-5 h-5 text-foret" /> Nutrition</h1>
      <p class="text-xs text-gris flex items-start gap-1.5"><ShieldCheck class="w-3.5 h-3.5 shrink-0 mt-0.5 text-savane" /> Seuls les clients qui ont rempli le questionnaire et donné leur accord apparaissent ici. Aucune information sur la santé ni sur la religion n'est demandée ; les entretiens ne se font qu'avec l'accord distinct du client.</p>
    </div>

    <NavigationNutrition :nombre-clients="clients?.length ?? 0" />

    <!-- CLIENTS SUIVIS -->
    <div v-if="onglet === 'clients'" class="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
      <div class="lg:col-span-2 space-y-3">
        <div class="relative">
          <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gris-lt" />
          <input v-model="recherche" type="search" aria-label="Rechercher un client" placeholder="Nom ou téléphone" class="w-full pl-9 pr-4 py-2.5 bg-white border border-creme2 rounded-xl text-xs" />
        </div>
        <button type="button" :aria-pressed="triAlertes" @click="triAlertes = !triAlertes"
          :class="['cursor-pointer inline-flex items-center gap-2 min-h-11 px-4 rounded-full border text-xs font-bold', triAlertes ? 'bg-foret text-white border-foret' : 'bg-white text-gris border-creme2 hover:text-foret']">
          <ArrowDownWideNarrow class="w-4 h-4 shrink-0" aria-hidden="true" /> Les repères à compléter d'abord
        </button>
        <p v-if="isLoading" class="text-gris text-center py-6">Chargement...</p>
        <p v-else-if="!clients?.length" class="bg-white rounded-2xl p-6 text-center text-gris text-xs border border-dashed border-creme2">Aucun client n'a encore rempli le questionnaire (espace client, onglet « Alimentation »).</p>
        <button v-for="c in clients" :key="c.userId" @click="clientOuvert = c.userId"
          :class="['cursor-pointer w-full text-left bg-white rounded-2xl border p-4 space-y-1', clientOuvert === c.userId ? 'border-foret ring-2 ring-foret/15' : 'border-creme2']">
          <span class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-bold">{{ c.nom }}</span>
            <span class="flex flex-wrap gap-1">
              <span v-if="!c.reperes" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-creme text-gris">Questionnaire seul</span>
              <span v-if="c.entretienEnvoye" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-or/20">Réponses d’entretien envoyées</span>
              <span v-if="pointAFaire(c)" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-or/20">Point à faire</span>
            </span>
          </span>
          <span class="block text-xs text-gris">{{ c.formule || 'Formule non choisie' }} · {{ c.personnes }} personne(s)<span v-if="c.quartier"> · {{ c.quartier }}</span></span>
          <!-- Repères des 90 derniers jours : analyse active seulement -->
          <span v-if="c.reperes" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span v-if="!c.reperes.livraisons" class="text-gris">Aucune livraison sur les 90 derniers jours</span>
            <template v-else>
              <span><strong class="text-foret">{{ c.reperes.famillesPresentes ?? '—' }}/12</strong> familles</span>
              <span v-if="c.reperes.aCompleter" class="px-2 py-0.5 rounded-full font-bold bg-or/30">{{ c.reperes.aCompleter }} repère{{ c.reperes.aCompleter > 1 ? 's' : '' }} à compléter</span>
              <span v-else class="text-gris">aucun repère à compléter</span>
            </template>
          </span>
          <span v-if="c.reperes && c.objectifDuMois" class="block text-xs"><span class="text-gris">Objectif du mois :</span> {{ c.objectifDuMois.texte }}</span>
          <span class="block text-[11px] text-gris">{{ ligneSuivi(c) }}</span>
        </button>
      </div>

      <!-- Fiche -->
      <div v-if="clientOuvert && fiche" ref="ficheEl" class="scroll-mt-20 lg:col-span-3 bg-white rounded-2xl border border-creme2 p-4 space-y-4">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h2 class="font-bold text-base">{{ fiche.client.username }}</h2>
            <p class="text-xs text-gris">{{ sousTitreFiche }}</p>
          </div>
          <button @click="clientOuvert = null" class="p-1.5 rounded-lg bg-creme" aria-label="Fermer la fiche"><X class="w-4 h-4" /></button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div class="rounded-xl bg-creme/60 p-3 space-y-1">
            <p class="font-bold uppercase text-[10px] text-gris">Foyer</p>
            <p v-for="(n, t) in fiche.profil.foyer" v-show="n" :key="t">{{ n }} × {{ LIBELLES_TRANCHES[t] }}</p>
          </div>
          <div class="rounded-xl bg-creme/60 p-3 space-y-1">
            <p class="font-bold uppercase text-[10px] text-gris">Souhaits</p>
            <p>{{ fiche.profil.objectifs.join(', ') || '-' }}</p>
            <p v-if="fiche.profil.platsAimes"><strong>Aime :</strong> {{ fiche.profil.platsAimes }}</p>
            <p v-if="fiche.profil.alimentsNonAimes"><strong>N'aime pas :</strong> {{ fiche.profil.alimentsNonAimes }}</p>
          </div>
        </div>
        <p v-if="fiche.profil.prochainPoint" class="text-xs">Prochain point mensuel : <strong>{{ dateFr(fiche.profil.prochainPoint) }}</strong></p>

        <!-- Repères du client (lot 3) : mêmes chiffres que dans son espace, analyse active seulement -->
        <section class="space-y-3" aria-labelledby="titre-reperes-client">
          <h3 id="titre-reperes-client" class="font-bold text-sm">Repères sur ses livraisons</h3>
          <p v-if="sansAnalyse" class="rounded-xl border border-dashed border-creme2 p-3 text-xs text-gris">
            Ce client n'a pas activé l'analyse de ses livraisons : seuls son questionnaire et votre journal sont visibles.
          </p>
          <p v-else-if="chargementReperes" role="status" class="text-xs text-gris">Calcul des repères…</p>
          <div v-else-if="erreurReperes" role="alert" class="flex flex-wrap items-center gap-2 text-xs">
            <span>{{ messageErreur(erreurReperes, "Les repères n'ont pas pu être chargés.") }}</span>
            <button type="button" class="cursor-pointer inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl border border-foret/20 text-foret font-bold" @click="rechargerReperes()">
              <RotateCw class="w-3.5 h-3.5" aria-hidden="true" /> Réessayer
            </button>
          </div>
          <template v-else-if="reperesFiche">
            <p class="rounded-xl bg-creme/60 p-3 text-xs space-y-0.5">
              <span class="block font-bold uppercase text-[10px] text-gris">Objectif du mois</span>
              <span v-if="reperesFiche.objectifDuMois" class="block">{{ reperesFiche.objectifDuMois.texte }} ({{ nomMois(reperesFiche.objectifDuMois.mois) }})</span>
              <span v-else class="block text-gris">Aucun objectif choisi ce mois-ci.</span>
            </p>
            <p class="text-xs text-gris">{{ formaterPeriode(reperesFiche.reperes.periode) }}</p>
            <ReperesLivraisons v-if="resultatFiche" :resultat="resultatFiche" />
            <p v-else class="rounded-xl border border-dashed border-creme2 p-3 text-xs text-gris">Aucune livraison sur les 90 derniers jours.</p>
            <div v-if="reperesFiche.historique.mois.length" class="space-y-2">
              <h3 class="font-bold text-sm">6 derniers mois</h3>
              <HistoriqueReperes :mois="reperesFiche.historique.mois" />
            </div>
          </template>
        </section>

        <EntretiensClient :key="clientOuvert" :user-id="clientOuvert" :ecriture="ecriture" class="pt-3 border-t border-creme2" />

        <form v-if="ecriture" @submit.prevent="ajouterSuivi" class="space-y-2 rounded-xl border border-creme2 p-3">
          <div class="flex flex-wrap gap-2 items-center">
            <label class="sr-only" for="type-suivi">Type</label>
            <select id="type-suivi" v-model="suivi.type" class="px-3 py-2 rounded-lg border border-creme2 bg-creme text-xs">
              <option>Recommandation</option><option>Point mensuel</option><option>Note interne</option>
            </select>
            <label class="flex items-center gap-1.5 text-xs"><input v-model="suivi.visibleClient" :disabled="suivi.type === 'Note interne'" type="checkbox" class="accent-foret w-4 h-4" /> Visible dans l'espace client</label>
          </div>
          <label class="sr-only" for="contenu-suivi">Contenu</label>
          <textarea id="contenu-suivi" v-model="suivi.contenu" required aria-describedby="consigne-suivi" rows="3" maxlength="2000" placeholder="Ex : privilégier le riz local deux fois par semaine, ajouter des légumes au dîner…" class="w-full px-3 py-2 rounded-lg border border-creme2 bg-creme text-sm resize-none"></textarea>
          <p id="consigne-suivi" class="text-[11px] text-gris"><template v-if="suivi.type === 'Note interne'">Note interne, jamais visible du client. </template>Notez seulement les goûts et les habitudes du client : plats aimés, quantités, rythme des repas.</p>
          <button type="submit" :disabled="envoi" class="cursor-pointer w-full px-3 py-2 rounded-xl bg-foret text-white text-xs font-bold disabled:opacity-50">Ajouter au journal</button>
        </form>

        <div class="space-y-2">
          <h3 class="font-bold text-sm">Journal</h3>
          <p v-if="!fiche.journal.length" class="text-xs text-gris">Aucune entrée.</p>
          <article v-for="e in fiche.journal" :key="e._id" class="rounded-xl border border-creme2 p-3 text-xs space-y-1">
            <p class="text-gris">{{ e.type }} · {{ dateFr(e.createdAt) }} · {{ e.auteur?.username }} · {{ e.visibleClient ? 'visible par le client' : 'interne' }}</p>
            <p class="whitespace-pre-line text-noir">{{ e.contenu }}</p>
            <!-- Envoi depuis le numéro d'Ahitché, seulement avec l'accord WhatsApp du client (C30) -->
            <a v-if="e.visibleClient && fiche.client.telephone && fiche.profil.accordWhatsApp?.actif === true" :href="lienWhatsApp(fiche.client.telephone, fiche.client.username, e.contenu)" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-savane font-semibold"><MessageCircle class="w-3.5 h-3.5" /> Envoyer sur WhatsApp</a>
            <p v-else-if="e.visibleClient && fiche.profil.accordWhatsApp?.actif !== true" class="text-gris">Pas d'envoi sur WhatsApp : le client n'a pas donné son accord.</p>
          </article>
        </div>
      </div>
    </div>

    <!-- MENUS TYPES -->
  </div>
</template>
