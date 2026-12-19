<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import PageJuridique from '@/components/juridique/PageJuridique.vue'
import ContactAhitche from '@/components/juridique/ContactAhitche.vue'
import { infosSite, RESEAUX_SOCIAUX } from '@/config/contact'
import { lignesEditeur } from '@/config/conditions'

// Mentions légales, version allégée (BROUILLONS-cg-confidentialite-2026-12-08.md, section 3, et avis sur les messages
// groupés) : les données personnelles sont détaillées dans la politique de confidentialité. Éditeur et responsable
// de la publication : « Site public » (ligne masquée si vide).
const lignes = computed(() => lignesEditeur(infosSite))
</script>

<template>
  <PageJuridique titre="Mentions légales">
    <section>
      <h2 id="editeur">Éditeur du site</h2>
      <ul>
        <li v-for="l in lignes" :key="l.libelle"><strong>{{ l.libelle }} :</strong> {{ l.valeur }}</li>
        <li><strong>Contact :</strong> <ContactAhitche /></li>
      </ul>
      <p>Ahitché est un service d'approvisionnement et de livraison alimentaire à domicile, à Cotonou et Abomey-Calavi (Bénin).</p>
    </section>

    <section>
      <h2 id="cadre">Cadre du projet</h2>
      <!-- C35 : mention gardée pendant la convention N°171, décision à reprendre à sa fin -->
      <p>
        Ahitché est développé sous l'Agence de Développement de Sèmè City, à travers le programme Next Impact,
        avec le soutien financier du Programme de Formation Professionnelle et d'Entrepreneuriat des jeunes (FP2E),
        financé par la Banque mondiale.
      </p>
    </section>

    <section>
      <h2 id="hebergement">Hébergement</h2>
      <!-- À CONFIRMER (C31) : adresses légales et lieux d'hébergement des prestataires, à ajouter une fois vérifiés -->
      <ul>
        <li><strong>Pages du site :</strong> Vercel</li>
        <li><strong>Serveur du site :</strong> Render, derrière Cloudflare</li>
        <li><strong>Base de données :</strong> MongoDB Atlas</li>
        <li><strong>Photos :</strong> Cloudinary</li>
        <li><strong>E-mails :</strong> Resend</li>
      </ul>
    </section>

    <section>
      <h2 id="propriete">Propriété intellectuelle</h2>
      <p>Le nom Ahitché, son logo et les textes du site appartiennent à l'éditeur du site. Toute reproduction sans autorisation est interdite.</p>
      <p>Les photos du site appartiennent à l'éditeur du site ou sont utilisées avec l'accord de leur auteur.</p>
      <p>Les avis et témoignages sont publiés avec l'accord des clients concernés, qui peuvent les retirer à tout moment.</p>
    </section>

    <section>
      <h2 id="liens">Liens externes</h2>
      <p>
        Les commandes passent par WhatsApp<template v-if="RESEAUX_SOCIAUX.length">, et Ahitché est présent sur
          <template v-for="(reseau, i) in RESEAUX_SOCIAUX" :key="reseau.nom">
            <a :href="reseau.url" target="_blank" rel="noopener noreferrer">{{ reseau.nom }}</a>{{ i < RESEAUX_SOCIAUX.length - 1 ? ' et ' : '' }}
          </template></template>.
        Ces services appliquent leurs propres conditions d'utilisation et règles de confidentialité.
      </p>
    </section>

    <section>
      <h2 id="donnees">Données personnelles et cookies</h2>
      <p>Tout est expliqué dans notre <RouterLink to="/confidentialite">Politique de confidentialité</RouterLink>.</p>
      <p>En bref : Ahitché ne dépose qu'un seul cookie, technique, pour votre session ; les vidéos YouTube du blog suivent les règles de YouTube. La mesure d'audience se fait sans cookie et sans identifiant, et n'enregistre aucune adresse IP.</p>
      <p>Pour ne plus recevoir nos informations et nos offres : lien en bas de chaque e-mail, ou STOP sur WhatsApp.</p>
    </section>

    <section>
      <h2 id="conditions">Conditions générales</h2>
      <p>Voir nos <RouterLink to="/conditions-generales">Conditions générales de vente et d'utilisation</RouterLink>.</p>
    </section>
  </PageJuridique>
</template>
