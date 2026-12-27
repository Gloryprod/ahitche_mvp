<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import PageJuridique from '@/components/juridique/PageJuridique.vue'
import ContactAhitche from '@/components/juridique/ContactAhitche.vue'
import { infosSite, PAIEMENT_ANNONCE } from '@/config/contact'
import { PRODUITS_INCLUS } from '@/config/formules'
import { LIEN_DESINSCRIPTION } from '@/config/messagesGroupes'
import { editeurAvecMention } from '@/config/conditions'

// Conditions générales de vente et d'utilisation (version et date : config/conditions.ts).
// Texte de la conformité (BROUILLONS-cg-confidentialite-2026-12-08.md, section 1, bloc A du complément, clause
// « Nos messages » de l'avis sur les messages groupés), complété par les réponses du porteur du 13/12/2026.
// Numéro, horaires, paiement et éditeur : valeurs publiées depuis « Site public ».
const editeur = computed(() => editeurAvecMention(infosSite.editeur))
</script>

<template>
  <PageJuridique titre="Conditions générales de vente et d'utilisation" version>
    <section>
      <h2 id="qui-sommes-nous">Qui sommes-nous ?</h2>
      <p>Ahitché livre à domicile des produits alimentaires de base, à Cotonou et à Abomey-Calavi (Bénin).</p>
      <p>
        <template v-if="editeur">Le site ahitchebj.com est édité par {{ editeur }}. </template>
        Toutes nos coordonnées sont dans les <RouterLink to="/mentions-legales">Mentions légales</RouterLink>.
      </p>
      <p>Pour nous joindre : <ContactAhitche /></p>
    </section>

    <section>
      <h2 id="objet">À quoi servent ces conditions ?</h2>
      <p>Elles fixent les règles entre vous et Ahitché : le site, votre espace client, nos packs, la commande, la livraison et le paiement.</p>
      <p>Vous les acceptez en créant votre compte, en cochant la case prévue.</p>
      <p>Elles ne retirent aucun des droits que la loi vous donne.</p>
    </section>

    <section>
      <h2 id="sans-compte">Vous commandez par WhatsApp, sans compte ?</h2>
      <p>Vous pouvez commander par WhatsApp sans créer de compte. Vous n'avez alors rien à accepter sur le site.</p>
      <p>Votre commande repose sur ce que nous convenons ensemble par écrit sur WhatsApp : le pack, le prix, l'adresse, le jour et le créneau de livraison.</p>
      <p>Nos engagements sont les mêmes que pour un client inscrit : prix annoncé, paiement à la livraison, garantie Ahitché.</p>
      <p>Ces conditions restent consultables sur le site, si vous souhaitez les lire.</p>
    </section>

    <section>
      <h2 id="compte">Votre compte</h2>
      <p>Pour créer un compte, nous demandons :</p>
      <ul>
        <li>votre nom complet ;</li>
        <li>votre adresse e-mail ;</li>
        <li>votre numéro WhatsApp / Mobile Money ;</li>
        <li>un mot de passe de 5 caractères au moins.</li>
      </ul>
      <p>Vous devez avoir 18 ans au moins pour créer un compte.</p>
      <p>Vous pouvez aussi choisir de recevoir nos offres : la case est facultative et ne change rien à vos commandes.</p>
      <p>Une adresse e-mail ou un numéro de téléphone ne sert qu'à un seul compte.</p>
      <p>Gardez votre mot de passe pour vous. Si vous l'oubliez, nous vous envoyons par e-mail un lien valable 1 heure.</p>
      <p>Sur un appareil, votre connexion dure 1 jour au plus. Après plusieurs essais de connexion manqués, la connexion est bloquée un moment pour protéger votre compte.</p>
      <p>Pour être livré, gardez votre numéro et votre adresse à jour. Vous pouvez les modifier dans votre espace.</p>
      <p>
        Vous pouvez demander la suppression de votre compte sur WhatsApp. Elle n'est possible que lorsqu'aucune commande n'est en cours.
        Ce qui est effacé est expliqué dans notre <RouterLink to="/confidentialite#supprimer-compte">Politique de confidentialité</RouterLink>.
      </p>
    </section>

    <section>
      <h2 id="packs">Nos packs</h2>
      <p>Nos packs, leurs noms et leurs prix sont ceux affichés sur le site au moment de votre commande. Chaque pack couvre un mois. Le site indique pour chacun la taille de foyer conseillée.</p>
      <p>Chaque pack contient les mêmes {{ PRODUITS_INCLUS.length }} produits de base (riz local, gari, haricots, huile, tomates, oignons…), en quantités adaptées au pack.</p>
      <p>
        Après votre commande, votre espace client affiche la liste des produits de votre pack et leurs quantités, dans l'unité de chaque produit (kg, litre, sachet, lot…).
        Sur WhatsApp, avec ou sans compte, nous vous l'envoyons à votre demande, même avant de commander.
      </p>
      <p>
        Selon la saison, un produit peut être remplacé par un produit de même usage : nous vous le disons sur WhatsApp
        avant de confirmer votre commande, et vous pouvez alors l'annuler sans frais.
      </p>
      <p>Les packs marqués «&nbsp;Bientôt disponible&nbsp;» ne peuvent pas encore être commandés.</p>
      <p>Compléments de la semaine : vous pouvez ajouter des produits, au prix affiché. Ils sont livrés avec votre pack.</p>
      <p>
        Tant que votre commande est «&nbsp;En attente&nbsp;», vous pouvez, dans votre espace client, changer de pack, ajouter ou retirer
        des compléments de la semaine. Si notre équipe a déjà composé votre pack ou vous a accordé une remise, ou si votre pack
        n'est plus proposé, demandez le changement sur WhatsApp.
      </p>
    </section>

    <section>
      <h2 id="prix">Nos prix</h2>
      <p>Les prix sont en francs CFA (FCFA), toutes taxes comprises, par mois. Ce sont ceux affichés sur le site au moment de votre commande.</p>
      <p>Le prix de votre commande est fixé par notre système au moment où elle est enregistrée.</p>
      <p>
        Si vous changez de pack, ajoutez ou retirez des compléments ensuite, le total est recalculé au tarif du jour.
        Vous le voyez dans votre espace client avant d'enregistrer, ou nous vous le donnons sur WhatsApp.
      </p>
      <p>
        Le montant barré «&nbsp;valeur estimée&nbsp;» est une estimation, faite par Ahitché, de la valeur des produits du pack.
        Il n'apparaît que lorsqu'il est connu. Ce n'est pas un prix à payer.
      </p>
      <p>Une remise peut être accordée par Ahitché au cas par cas. Elle ne compte qu'une fois validée par notre équipe.</p>
      <p>Une offre spéciale (par exemple «&nbsp;clients fondateurs&nbsp;») s'applique selon les conditions annoncées avec elle.</p>
      <p>
        Une offre limitée dans le temps vaut pour les commandes passées jusqu'à sa date de fin incluse, annoncée avec elle.
        Une commande modifiée après cette date est recalculée au tarif du jour, sans l'offre.
      </p>
    </section>

    <section>
      <h2 id="commander">Commander</h2>
      <p>Vous commandez sur WhatsApp, avec le message prêt à envoyer du site, ou depuis votre espace client.</p>
      <p>Votre commande passe par ces étapes :</p>
      <ul>
        <li>En attente : nous l'avons reçue ;</li>
        <li>Confirmée : nous avons convenu avec vous du pack, de l'adresse, du jour et du créneau ;</li>
        <li>En préparation ;</li>
        <li>En livraison ;</li>
        <li>Livrée : vous avez reçu et payé votre commande.</li>
      </ul>
      <p>Une commande peut aussi être «&nbsp;Annulée&nbsp;». Elle passe en «&nbsp;Échec&nbsp;» si la livraison n'a pas pu se faire.</p>
      <p>Si nous ne pouvons pas livrer votre quartier, nous vous le disons. Vous n'avez rien payé : rien ne vous est demandé.</p>
    </section>

    <section>
      <h2 id="annuler">Annuler</h2>
      <p>Depuis votre espace client, vous pouvez annuler une commande tant qu'elle est «&nbsp;En attente&nbsp;» ou «&nbsp;Confirmée&nbsp;».</p>
      <p>Ensuite, écrivez-nous sur WhatsApp : l'annulation reste possible, sans frais, tant que votre commande est «&nbsp;En préparation&nbsp;».</p>
      <p>Comme rien n'est payé à l'avance, vous n'avez aucun remboursement à demander.</p>
    </section>

    <section>
      <h2 id="livraison">Livraison</h2>
      <p>
        Nous livrons dans 22 zones de Cotonou et d'Abomey-Calavi. Si votre quartier n'est pas dans la liste, choisissez «&nbsp;Autre quartier&nbsp;» :
        nous vous disons si nous pouvons vous livrer.
      </p>
      <p>Nous livrons à jour fixe. Le jour et le créneau de livraison (matin ou après-midi) vous sont confirmés à la commande.</p>
      <p>Le livreur vous appelle avant d'arriver. C'est un membre de notre équipe ou un livreur partenaire.</p>
      <p>Frais de livraison : aucun, la livraison est gratuite.</p>
      <p>Absence ou refus à la livraison : un nouveau passage est convenu avec vous sur WhatsApp. Après deux échecs, la commande est annulée.</p>
    </section>

    <section>
      <h2 id="paiement">Paiement</h2>
      <p>Vous payez à la livraison, une fois vos produits reçus : {{ PAIEMENT_ANNONCE }}. Rien n'est à régler à l'avance.</p>
      <p>Pour un paiement Mobile Money, nous notons la référence de la transaction. Pour un paiement en espèces, nous ajoutons une remarque à la commande.</p>
      <p>Votre reçu est disponible dans votre espace client.</p>
    </section>

    <section>
      <h2 id="garantie">Garantie Ahitché</h2>
      <p>Tout produit manquant ou abîmé à la livraison est remplacé à l'identique à la livraison suivante.</p>
      <p>Pour le signaler : écrivez-nous sur WhatsApp dans les 24 heures qui suivent la livraison, avec une photo du produit abîmé, ou de votre livraison s'il manque un produit.</p>
      <p>
        S'il n'y a pas de livraison suivante, nous vous remboursons ce produit : au prix payé s'il s'agit d'un complément de la semaine
        ou d'un achat VIP ; pour un produit du pack, à sa part dans le prix du pack, calculée par Ahitché.
        Nous vous indiquons le montant sur WhatsApp avant de vous le verser.
      </p>
      <p>La garantie ne prévoit pas de compensation automatique en cas de retard de livraison.</p>
      <p>Ces engagements s'ajoutent aux droits que la loi vous donne.</p>
    </section>

    <section>
      <h2 id="renouvellement">Renouvellement</h2>
      <p>Il n'y a pas d'abonnement : chaque pack est une commande à part.</p>
      <p>Avant la fin de votre pack, nous vous recontactons sur WhatsApp pour vous proposer de le renouveler, ou de choisir un autre pack si le vôtre n'est plus proposé. Vous restez libre de le faire ou non.</p>
      <p>Vous ne voulez plus de ces messages ? Dites-le-nous sur WhatsApp : nous arrêtons.</p>
    </section>

    <section>
      <h2 id="messages">Nos messages</h2>
      <p>Nous pouvons vous écrire par e-mail ou sur WhatsApp, à l'adresse et au numéro de votre compte :</p>
      <ul>
        <li>au sujet de vos commandes ;</li>
        <li>pour vous prévenir d'un changement de notre service (horaires, jours de livraison) ;</li>
        <li>pour vous proposer de renouveler votre pack ;</li>
        <li>
          pour vous présenter nos offres (promotions, nouveaux packs, compléments de la semaine), si vous l'avez accepté en cochant la case
          «&nbsp;Recevoir les offres d'Ahitché&nbsp;», ou une fois que vous avez reçu une première commande, sauf si vous les avez refusées.
        </li>
      </ul>
      <p>
        Vous pouvez refuser ces informations et ces offres dès maintenant ou à tout moment, gratuitement : cliquez sur «&nbsp;{{ LIEN_DESINSCRIPTION }}&nbsp;»
        en bas de nos e-mails, ou répondez STOP sur WhatsApp. Pour refuser seulement nos offres, vous pouvez aussi décocher
        «&nbsp;Recevoir les offres d'Ahitché&nbsp;» dans l'onglet Compte de votre espace : vous continuez alors à recevoir nos informations.
        Les messages liés à vos commandes et à leur renouvellement continuent ; pour arrêter aussi les rappels de renouvellement, dites-le-nous sur WhatsApp.
        Vous pouvez changer d'avis quand vous voulez.
      </p>
    </section>

    <section>
      <h2 id="vip">Statut VIP et achats libres</h2>
      <p>
        Ahitché peut vous remettre un code VIP, à saisir dans votre espace client. Un code personnel sert une seule fois.
        Un code partagé sert à un nombre limité de comptes.
      </p>
      <p>Avec le statut VIP, vous pouvez acheter des produits à l'unité, au prix VIP. Vous le faites depuis votre espace client ou avec notre équipe.</p>
      <p>
        Vous pouvez aussi demander un produit absent de la liste («&nbsp;demande libre&nbsp;»). Nous vous confirmons son prix avant la livraison.
        Si nous ne pouvons pas le fournir, nous le retirons de la commande et vous en donnons la raison.
        Votre commande n'est confirmée qu'une fois chaque demande chiffrée ou retirée.
      </p>
      <p>
        Le statut VIP n'a pas de date de fin. Ahitché peut le retirer en cas d'abus, si le code a été obtenu sans y avoir droit,
        ou à votre demande.
      </p>
      <p>Après plusieurs codes refusés, la saisie est bloquée pendant une heure au plus.</p>
      <p>Livraison et paiement : comme pour un pack.</p>
    </section>

    <section>
      <h2 id="bonus">Bonus</h2>
      <p>Ahitché peut vous accorder un bonus : produit offert, réduction, remplacement… Il est affiché dans votre espace client.</p>
      <p>Un bonus ne change pas à lui seul le prix d'une commande. Une réduction s'applique sur une commande, après validation de notre équipe.</p>
      <p>Un bonus est valable 3 mois, sauf mention contraire.</p>
    </section>

    <section>
      <h2 id="avis">Avis clients</h2>
      <p>Depuis votre espace client, vous pouvez donner un avis : prénom, quartier, note et texte. Un avis par compte.</p>
      <p>
        Il n'est publié sur le site qu'avec votre accord et après validation de notre équipe. Si nous ne le publions pas, vous voyez la raison
        dans votre espace. Nous ne publions pas un avis qui contient des propos injurieux, des données personnelles d'un tiers,
        une information de santé ou de la publicité, ni un avis hors sujet.
      </p>
      <p>Vous pouvez le modifier ou le supprimer à tout moment. Un avis modifié quitte le site jusqu'à sa nouvelle validation.</p>
      <p>N'y écrivez aucune information sur la santé ni sur la religion.</p>
    </section>

    <section>
      <h2 id="suivi-alimentaire">Suivi alimentaire</h2>
      <p>Le suivi alimentaire est gratuit et facultatif. Il se trouve dans votre espace client.</p>
      <p>
        Il ne vous demande aucune information sur la santé ni sur la religion, et ne donne aucun avis médical.
        Ces conseils ne remplacent pas l'avis d'un professionnel de santé.
      </p>
      <p>
        L'analyse de vos livraisons ne démarre qu'avec votre accord, donné à part. Elle donne une estimation calculée sur les seuls produits
        livrés par Ahitché : elle ne connaît pas les quantités que vous achetez ailleurs. Si vous indiquez les familles d'aliments que vous
        achetez aussi ailleurs, elles sont signalées «&nbsp;complétées hors Ahitché&nbsp;» et ne donnent aucun repère «&nbsp;à compléter&nbsp;».
      </p>
      <p>Les produits proposés à l'achat sont présentés à part et signalés comme des offres.</p>
      <p>
        Les entretiens avec la nutritionniste ne commencent qu'avec votre accord, donné à part. Vous pouvez retirer cet accord à tout moment
        depuis votre espace : vos réponses sont alors effacées aussitôt.
      </p>
      <p>Vous pouvez arrêter à tout moment. Refuser ou arrêter ne change ni vos commandes ni vos prix.</p>
    </section>

    <section>
      <h2 id="site">Le site</h2>
      <p>Le site peut être momentanément indisponible (maintenance, panne). Vous pouvez toujours commander sur WhatsApp.</p>
      <p>Le nom Ahitché, son logo et les textes du site sont protégés : voir les <RouterLink to="/mentions-legales">Mentions légales</RouterLink>.</p>
    </section>

    <section>
      <h2 id="donnees">Vos données personnelles</h2>
      <p>Leur utilisation est expliquée dans notre <RouterLink to="/confidentialite">Politique de confidentialité</RouterLink>.</p>
    </section>

    <section>
      <h2 id="changements">Changements de ces conditions</h2>
      <p>Chaque nouvelle version porte un numéro et une date. Nous l'annonçons dans votre espace client.</p>
      <p>Votre commande suit la version en vigueur le jour où vous l'avez passée.</p>
    </section>

    <section>
      <h2 id="droit">Droit applicable et désaccord</h2>
      <p>Ces conditions relèvent du droit béninois.</p>
      <p>En cas de désaccord, écrivez-nous d'abord sur WhatsApp : nous cherchons une solution avec vous.</p>
      <!-- C23 : tribunaux de Cotonou, proposition retenue par le porteur, à faire valider par un juriste -->
      <p>À défaut d'accord, les tribunaux de Cotonou sont compétents.</p>
    </section>
  </PageJuridique>
</template>
