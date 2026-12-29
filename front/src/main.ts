// Polices de la charte, servies par le site (axe des graisses seulement ; le navigateur ne télécharge que
// l'alphabet utile, latin le plus souvent : ~36 Ko pour Fraunces, ~27 Ko pour Plus Jakarta Sans)
import '@fontsource-variable/fraunces/wght.css'
import '@fontsource-variable/plus-jakarta-sans/wght.css'
import './assets/main.css'

import { createApp } from 'vue'
import { vDefilable } from './directives/defilable'
import { vOnglets } from './directives/onglets'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import axios from 'axios';
import Toast from 'vue-toastification'
import 'vue-toastification/dist/index.css'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { mesurerVisite, suivreClicsWhatsApp } from './services/mesure'
import { chargerContenuSite } from './services/contenuSite'


axios.defaults.withCredentials = true;

const app = createApp(App)
app.directive('onglets', vOnglets) // Barres d'onglets : flèches, Début et Fin (accessibilité)
app.directive('defilable', vDefilable) // Zones qui défilent : atteignables au clavier (accessibilité)
app.use(createPinia())  
app.use(router)

app.use(Toast, {
  position: 'top-right',
  timeout: 3000,
  closeOnClick: true
})

app.use(VueQueryPlugin)

// Mesure d'audience sans cookie : pages publiques vues et clics vers WhatsApp (totaux par jour)
router.afterEach(mesurerVisite)
suivreClicsWhatsApp()

// Valeurs publiées depuis l'admin (numéro, horaires, bandeau…) : demandées tout de suite, sans attendre la réponse
chargerContenuSite()

// Page ouverte sur une ancre (/#faq, « Voir sur le site » de l'admin) : saut direct, le navigateur la garde en place
// pendant que les contenus arrivent ; le défilement doux visait une position calculée trop tôt (titre sous le menu).
// Il revient au premier geste (liens du menu).
if (location.hash) {
  const racine = document.documentElement.style
  racine.scrollBehavior = 'auto'
  const retablir = () => { racine.scrollBehavior = '' }
  addEventListener('pointerdown', retablir, { once: true, capture: true })
  addEventListener('keydown', retablir, { once: true, capture: true })
}

app.mount('#app')
