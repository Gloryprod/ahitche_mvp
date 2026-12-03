<script setup lang="ts">
import LienAccueil from '@/components/ui/LienAccueil.vue'
import { lienWhatsApp, WHATSAPP_AFFICHAGE, RESEAUX_SOCIAUX } from '@/config/contact'
</script>

<template>
  <div class="min-h-screen bg-creme px-4 py-10 md:py-16">
    <article class="max-w-3xl mx-auto bg-white rounded-3xl border border-creme2 p-6 md:p-10 text-gris leading-relaxed">
      <LienAccueil />

      <h1 class="mt-6 mb-8 font-display text-3xl md:text-4xl font-bold text-foret">Mentions légales</h1>

      <section class="mb-8">
        <h2 class="text-lg font-bold text-noir mb-2">Éditeur du site</h2>
        <p>
          Ahitché, service d'approvisionnement et de livraison alimentaire à domicile à Cotonou et Abomey-Calavi (Bénin).
        </p>
        <p class="mt-2">
          Contact : WhatsApp
          <a :href="lienWhatsApp()" target="_blank" rel="noopener noreferrer" class="font-semibold text-foret underline underline-offset-4">{{ WHATSAPP_AFFICHAGE }}</a>,
          du lundi au samedi, de 9h00 à 18h00.
        </p>
      </section>

      <section class="mb-8">
        <h2 class="text-lg font-bold text-noir mb-2">Cadre du projet</h2>
        <p>
          Ahitché est développé sous l'Agence de Développement de Sèmè City, à travers le programme Next Impact,
          avec le soutien financier du Programme de Formation Professionnelle et d'Entrepreneuriat des jeunes (FP2E),
          financé par la Banque mondiale.
        </p>
      </section>

      <section class="mb-8">
        <h2 class="text-lg font-bold text-noir mb-2">Données personnelles</h2>
        <p>
          Ahitché collecte les seules données nécessaires à votre service : nom, adresse e-mail, téléphone, quartier et
          adresse de livraison, historique de vos commandes (avec les notes et demandes que vous y ajoutez) et, si vous
          saisissez un code VIP, votre statut VIP, le code utilisé et sa date. Elles servent à préparer et livrer vos
          commandes, à vous donner accès aux achats au détail si vous êtes VIP, à vous recontacter pour leur renouvellement
          et à assurer votre suivi alimentaire. Elles ne sont ni vendues ni cédées. N'indiquez dans vos notes et demandes
          aucune information de santé ni de religion.
          Si vous donnez votre avis depuis votre espace client, le prénom et le quartier que vous indiquez, votre note et votre
          texte sont publiés sur le site avec votre accord, après validation par notre équipe.
        </p>
        <p class="mt-2">
          Si vous activez l'analyse de vos livraisons, les produits livrés et la composition de votre foyer servent aussi à
          calculer des repères d'équilibre alimentaire, sans aucune donnée de santé ; vous pouvez la désactiver à tout moment
          depuis votre espace client.
        </p>
        <p class="mt-2">
          Conformément à la loi n° 2017-20 du 20 avril 2018 portant Code du numérique en République du Bénin, vous pouvez
          demander l'accès à vos données, leur rectification ou leur suppression en nous écrivant sur WhatsApp.
          Les informations de votre suivi alimentaire et votre avis se suppriment aussi directement depuis votre espace client.
          Vous pouvez saisir l'Autorité de Protection des Données à caractère Personnel (APDP) en cas de difficulté.
        </p>
      </section>

      <section class="mb-8">
        <h2 class="text-lg font-bold text-noir mb-2">Enquête de satisfaction</h2>
        <p>
          Notre enquête de satisfaction se remplit sans compte. Seule la note globale est obligatoire ; le reste est facultatif :
          vos autres notes, votre pack, votre avis sur ses produits, vos suggestions et, seulement si vous les indiquez, votre
          prénom et votre téléphone, avec votre accord pour être recontacté au sujet de vos réponses. Sans numéro, vos réponses
          sont anonymes. Elles servent uniquement à améliorer nos packs et notre service, ne sont lues que par notre équipe et sont
          effacées automatiquement au bout d'un an. N'y indiquez aucune information de santé. Vous pouvez demander la suppression
          de vos réponses à tout moment en nous écrivant sur
          <a :href="lienWhatsApp()" target="_blank" rel="noopener noreferrer" class="font-semibold text-foret underline underline-offset-4">WhatsApp</a>.
        </p>
      </section>

      <section class="mb-8">
        <h2 class="text-lg font-bold text-noir mb-2">Cookies</h2>
        <p>
          Le site n'utilise qu'un cookie technique, déposé lorsque vous vous connectez à votre espace : il maintient votre
          session et disparaît à la déconnexion ou à son expiration. Aucun cookie publicitaire ni de mesure d'audience n'est utilisé.
        </p>
        <p class="mt-2">
          Mesure d'audience : pour améliorer le site, nous comptons chaque jour le nombre de pages vues et de clics vers
          WhatsApp, avec la section d'où vient le clic. Ces totaux ne contiennent ni cookie, ni identifiant, ni adresse IP :
          ils ne permettent pas de reconnaître un visiteur.
        </p>
      </section>

      <section class="mb-8">
        <h2 class="text-lg font-bold text-noir mb-2">Propriété intellectuelle</h2>
        <p>
          Le nom Ahitché, son logo et les textes du site appartiennent à Ahitché. Toute reproduction sans autorisation est interdite.
          Les témoignages sont publiés avec l'accord des clients concernés.
        </p>
      </section>

      <section>
        <h2 class="text-lg font-bold text-noir mb-2">Liens externes</h2>
        <p>
          Les commandes passent par WhatsApp<template v-if="RESEAUX_SOCIAUX.length">, et Ahitché est présent sur
            <template v-for="(reseau, i) in RESEAUX_SOCIAUX" :key="reseau.nom">
              <a :href="reseau.url" target="_blank" rel="noopener noreferrer" class="font-semibold text-foret underline underline-offset-4">{{ reseau.nom }}</a>{{ i < RESEAUX_SOCIAUX.length - 1 ? ' et ' : '' }}
            </template></template>.
          Ces services appliquent leurs propres conditions d'utilisation et règles de confidentialité.
        </p>
      </section>
    </article>
  </div>
</template>
