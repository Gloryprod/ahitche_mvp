<script setup lang="ts">
import PageJuridique from '@/components/juridique/PageJuridique.vue'
import ContactAhitche from '@/components/juridique/ContactAhitche.vue'
import { infosSite } from '@/config/contact'

// Politique de confidentialité (version et date : config/conditions.ts).
// Texte de la conformité (BROUILLONS-cg-confidentialite-2026-12-08.md, section 2 et bloc B du complément ; avis sur les
// messages groupés), complété par les réponses du porteur du 13/12/2026. Responsable des données : « Site public ».

// Chaque usage : données, but, base, durée et accès (une liste de lignes devient une sous-liste)
interface Usage { id: string; titre: string; points: [string, string | string[]][] }
const USAGES: Usage[] = [
  {
    id: 'usage-compte', titre: 'Votre compte', points: [
      ['Données', 'nom complet, adresse e-mail, numéro WhatsApp / Mobile Money, dates de création, de dernière connexion et de dernier changement de mot de passe, version et date d\'acceptation des conditions générales (ou de leur lecture, si vous étiez inscrit avant). Votre mot de passe est enregistré sous une forme protégée : personne ne peut le lire.'],
      ['Pour quoi faire', 'vous connecter à votre espace, vous envoyer l\'e-mail de bienvenue et, à votre demande, un lien pour changer de mot de passe.'],
      ['Base', 'nécessaire au service que vous demandez.'],
      ['Durée', 'jusqu\'à la suppression de votre compte, à votre demande. Un compte resté sans commande n\'est pas supprimé automatiquement.'],
      ['Qui les voit', 'vous, et notre équipe selon son rôle (voir « Qui peut voir vos données ? »).'],
    ],
  },
  {
    id: 'usage-commandes', titre: 'Vos commandes et vos livraisons', points: [
      ['Données', 'quartier, zone, adresse et repères, lien de localisation (facultatif), pack habituel.'],
      ['Pour chaque commande', 'référence, pack ou produits, prix, remise, mode de paiement, référence Mobile Money ou remarque pour les espèces, jour et créneau, livreur, étapes et dates, vos notes et demandes.'],
      ['Pour quoi faire', 'préparer, livrer et encaisser votre commande, vous donner votre reçu, appliquer la garantie, tenir nos comptes.'],
      ['Base', 'nécessaire à votre commande, et nos obligations comptables.'],
      ['Durée', '10 ans, comme nos pièces comptables.'],
      ['Après la suppression de votre compte', 'vos commandes restent, sans votre nom, pour nos comptes, notre stock et nos finances.'],
      ['Qui les voit', 'notre équipe des commandes et de la comptabilité, et le livreur de votre tournée (voir plus bas).'],
    ],
  },
  {
    id: 'usage-whatsapp', titre: 'Vos commandes par WhatsApp', points: [
      ['Données', 'ce que vous nous écrivez (nom, numéro, quartier, adresse, commande) et nos échanges.'],
      ['Pour quoi faire', 'prendre, confirmer et livrer votre commande, et vous répondre.'],
      ['Base', 'nécessaire à votre commande.'],
      ['Durée', 'votre commande est notée par notre équipe, hors du site, et gardée comme les autres commandes. Nos échanges restent dans WhatsApp ; nous les effaçons à votre demande.'],
      ['Qui les voit', 'l\'équipe qui gère le WhatsApp d\'Ahitché. WhatsApp transmet ces messages selon ses propres règles.'],
    ],
  },
  {
    id: 'usage-renouvellement', titre: 'Le renouvellement de votre pack', points: [
      ['Données', 'nom, numéro, pack et date de votre dernière livraison ; votre choix de ne plus être relancé et sa date.'],
      ['Pour quoi faire', 'vous recontacter sur WhatsApp avant la fin de votre pack.'],
      ['Base', 'notre intérêt à vous proposer de renouveler un pack déjà commandé. Vous pouvez refuser à tout moment.'],
      ['Durée', 'la même que pour vos commandes.'],
      ['Qui les voit', 'notre équipe des commandes.'],
    ],
  },
  {
    id: 'usage-messages', titre: 'Nos informations et nos offres', points: [
      ['Données', 'nom, e-mail, numéro WhatsApp, zone, statut VIP, date d\'inscription, commandes passées, accord aux offres ou refus et leur date, désinscription et sa date.'],
      ['Pour quoi faire', 'vous prévenir d\'un changement de notre service et vous présenter nos offres.'],
      ['Base', 'pour les informations, le service que vous utilisez ; pour les offres, votre accord ou, si vous avez déjà été livré, notre intérêt à vous proposer des produits semblables.'],
      ['Arrêter', 'le lien en bas de chaque e-mail, ou STOP sur WhatsApp. Cela arrête les deux canaux ; les messages liés à vos commandes et à leur renouvellement continuent. Pour arrêter aussi les rappels de renouvellement, dites-le-nous sur WhatsApp.'],
      ['Durée', 'votre désinscription est gardée tant que votre compte existe. L\'historique des envois est gardé 2 ans.'],
      ['Qui les voit', 'l\'administrateur et le coordinateur. Resend et WhatsApp transmettent les messages.'],
    ],
  },
  {
    id: 'usage-vip', titre: 'Statut VIP et achats libres', points: [
      ['Données', 'statut VIP, date d\'obtention, code utilisé, date d\'un éventuel retrait, produits et demandes libres de vos achats.'],
      ['Pour quoi faire', 'vous donner accès aux achats au prix VIP.'],
      ['Base', 'nécessaire au service que vous demandez.'],
      ['Durée', 'le statut, tant que votre compte existe ; vos achats, comme vos commandes.'],
      ['Qui les voit', 'l\'administrateur et le coordinateur. Les gestionnaires voient la liste des clients VIP pour saisir un achat avec vous. Pour vos achats, notre équipe des commandes.'],
    ],
  },
  {
    id: 'usage-bonus', titre: 'Vos bonus', points: [
      ['Données', 'type de bonus, libellé, montant éventuel, commande liée, état (à remettre, remis, annulé).'],
      ['Pour quoi faire', 'vous montrer ce qui vous est offert ou remplacé.'],
      ['Base', 'nécessaire au service.'],
      ['Durée', 'comme vos commandes. Effacés quand votre compte est supprimé.'],
      ['Qui les voit', 'vous, l\'administrateur et le coordinateur.'],
    ],
  },
  {
    id: 'usage-avis', titre: 'Votre avis', points: [
      ['Données', 'le prénom et le quartier que vous choisissez, votre note, votre texte, la date de votre accord, la décision de notre équipe et sa raison.'],
      ['Pour quoi faire', 'publier votre avis sur l\'accueil du site, si vous le souhaitez.'],
      ['Base', 'votre accord, que vous pouvez retirer à tout moment.'],
      ['Durée', 'jusqu\'à ce que vous le supprimiez. Un avis refusé est effacé un an après notre décision. Effacé quand votre compte est supprimé.'],
      ['Qui le voit', 'une fois publié, tout le monde voit le prénom, le quartier, la note et le texte. Avant cela, seuls l\'administrateur et le coordinateur le voient.'],
    ],
  },
  {
    id: 'usage-suivi', titre: 'Votre suivi alimentaire', points: [
      ['Données', [
        'nombre de personnes du foyer par tranche d\'âge (jamais de nom ni d\'âge exact) ;',
        'souhaits choisis dans une liste ;',
        'plats aimés et aliments non aimés ;',
        'date de votre accord et du prochain point ;',
        'conseils et notes de la nutritionniste.',
      ]],
      ['Pour quoi faire', 'vous proposer des idées de repas et des conseils adaptés à votre pack. Les conseils visibles dans votre espace peuvent aussi vous être envoyés sur WhatsApp, depuis le numéro d\'Ahitché, si vous avez coché la case « Je souhaite aussi recevoir ces repères et idées sur WhatsApp » en activant l\'analyse de vos livraisons.'],
      ['Base', 'votre accord.'],
      ['Durée', 'jusqu\'à ce que vous supprimiez vos réponses (bouton « Supprimer mes réponses »). Le suivi est aussi effacé automatiquement s\'il a plus de 12 mois et que vous n\'avez reçu aucune commande depuis 12 mois. Effacé quand votre compte est supprimé. Vos entretiens avec la nutritionniste sont effacés en même temps que votre suivi.'],
      ['Qui les voit', 'vous (sauf les notes internes de la nutritionniste), la nutritionniste et l\'administrateur.'],
    ],
  },
  {
    id: 'usage-analyse', titre: 'L\'analyse de vos livraisons (seulement si vous l\'activez)', points: [
      ['Données', 'produits et quantités livrés à votre foyer (6 derniers mois au plus), composition du foyer, familles d\'aliments achetées ailleurs, objectif du mois choisi, accord pour recevoir sur WhatsApp les repères, les idées et les conseils de la nutritionniste.'],
      ['Pour quoi faire', 'estimer les familles d\'aliments et l\'énergie de vos livraisons, les comparer à des repères généraux (OMS, FAO), vous proposer des idées de repas et, à part, des produits Ahitché.'],
      ['Comment', 'un calcul automatique, refait à chaque affichage. Les résultats ne sont pas enregistrés. Aucune décision n\'est prise à votre sujet. Aucune donnée n\'est envoyée à un service d\'intelligence artificielle.'],
      ['Base', 'votre accord, distinct de celui du suivi.'],
      ['Durée', 'tant que l\'option est active. Si vous la désactivez, vos accords, vos familles achetées ailleurs et votre objectif du mois sont effacés.'],
      ['Qui les voit', 'vous, la nutritionniste et l\'administrateur.'],
    ],
  },
  {
    id: 'usage-entretiens', titre: 'Les entretiens avec la nutritionniste (seulement si vous les acceptez)', points: [
      ['Données', [
        'pour votre foyer : le nombre de jours où il a mangé chacun des 8 groupes d\'aliments, sur les 7 derniers jours ;',
        'pour vous seulement : ce que vous avez mangé pendant 24 heures, repas par repas, avec l\'aliment et la quantité (louche, cuillère, boule…), sans nom ni âge ;',
        'les corrections et compléments de la nutritionniste, la famille d\'aliments de chaque réponse et les calculs qu\'elle en tire ;',
        'la date et la version de votre accord, la date et le moyen de chaque entretien (téléphone, WhatsApp ou visite).',
      ]],
      ['Pour quoi faire', 'connaître les habitudes de repas de votre foyer, pour préparer avec vous des conseils et des idées de repas adaptés à votre foyer.'],
      ['Comment', 'vous répondez dans votre espace. Pendant un entretien sur rendez-vous, la nutritionniste revoit vos réponses avec vous, les corrige ou les complète, puis les valide. Ses calculs (variété et fréquence des repas du foyer, variété de votre journée) restent dans son outil : ils ne s\'affichent pas dans votre espace. Nous ne vous demandons rien sur votre santé ni sur votre religion.'],
      ['Base', 'votre accord, distinct de celui du suivi alimentaire et de l\'analyse de vos livraisons, et l\'autorisation de l\'APDP n° [À COMPLÉTER] du [À COMPLÉTER].'],
      ['Durée', 'effacement automatique un an après votre dernier entretien ou, s\'il n\'y en a pas eu, un an après vos dernières réponses. Effacement immédiat si vous retirez votre accord, si votre suivi alimentaire est effacé ou si votre compte est supprimé. Une copie chiffrée peut rester 35 jours au plus dans nos sauvegardes.'],
      ['Qui les voit', 'vous (vos réponses), la nutritionniste et l\'administrateur. Personne d\'autre dans l\'équipe. Elles ne sont ni vendues ni cédées.'],
      ['Vos droits', 'vos réponses sont dans votre espace. Sur WhatsApp, vous pouvez demander à voir aussi les calculs de la nutritionniste, et faire corriger ou supprimer vos données. Vous pouvez retirer votre accord à tout moment depuis votre espace. En cas de difficulté, vous pouvez saisir l\'APDP.'],
      ['Hébergement', 'vos réponses sont enregistrées dans notre base de données MongoDB Atlas, hébergée [À COMPLÉTER : pays ou région du cluster], donc hors du Bénin. Si un entretien se fait par WhatsApp, nos messages restent dans WhatsApp ; nous les effaçons à votre demande.'],
    ],
  },
  {
    id: 'usage-enquete', titre: 'L\'enquête de satisfaction', points: [
      ['Données', 'vos notes, votre pack, votre avis sur les produits, vos suggestions. Votre prénom et votre numéro, seulement si vous les donnez avec votre accord pour être recontacté. Votre accord pour recevoir nos offres, si vous le donnez.'],
      ['Pour quoi faire', 'améliorer nos packs et notre service. Vous recontacter au sujet de vos réponses, si vous l\'avez accepté. Vous envoyer nos offres sur WhatsApp, si vous l\'avez accepté.'],
      ['Base', 'votre participation volontaire et, pour être recontacté, votre accord.'],
      ['Durée', 'effacement automatique au bout d\'un an.'],
      ['Qui les voit', 'l\'administrateur et le coordinateur. Sans numéro, vos réponses sont anonymes.'],
    ],
  },
  // Avis de conformité du 27/12/2026 sur la prospection des participants (partie 7), mot pour mot
  {
    id: 'usage-prospection', titre: 'Les suites de nos enquêtes', points: [
      ['Données', 'prénom, numéro, nom de l\'enquête, ce que vous souhaitiez, dates de nos messages, votre OUI, NON ou STOP et sa date.'],
      ['Pour quoi faire', 'vous remercier, vous dire ce que vos réponses ont changé et vous envoyer nos offres sur WhatsApp : après votre OUI, ou d\'emblée si vous les aviez acceptées sur le formulaire.'],
      ['Base', 'votre accord pour être recontacté ; pour les offres, votre OUI ou l\'accord donné sur le formulaire.'],
      ['Durée', 'sans réponse, effacement un an au plus après l\'enquête ; après un OUI, un an après votre dernière réponse ou commande ; après un NON ou un STOP, seuls le numéro et la date restent, pour ne plus vous écrire.'],
      ['Qui les voit', 'l\'administrateur et le coordinateur.'],
    ],
  },
  {
    id: 'usage-securite', titre: 'La sécurité du site', points: [
      ['Données', 'l\'adresse IP de votre appareil (connexion, inscription, mot de passe oublié, commandes, avis, codes VIP, enquête, désinscription, mesure d\'audience) ; l\'adresse e-mail saisie (connexion, mot de passe oublié) ; l\'identifiant de votre compte (commandes, avis, codes VIP).'],
      ['Pour quoi faire', 'bloquer les essais répétés et les envois en masse.'],
      ['Base', 'notre intérêt à protéger les comptes et le service.'],
      ['Durée', 'gardées dans la mémoire du serveur un peu plus d\'une heure au plus, jamais enregistrées dans notre base.'],
      ['Qui les voit', 'personne. Le serveur les compte automatiquement.'],
    ],
  },
  {
    id: 'usage-journal', titre: 'Le journal des modifications', points: [
      ['Données', 'qui, dans l\'équipe, a fait quelle action et quand. Votre nom peut y figurer, par exemple pour un bonus, un statut VIP ou un achat saisi par l\'équipe. Un code VIP n\'y figure jamais en entier.'],
      ['Si votre compte est supprimé', 'le journal garde la trace de la suppression, sans votre nom. Les lignes plus anciennes qui vous citent restent telles quelles, pour la traçabilité.'],
      ['Pour quoi faire', 'savoir qui a modifié quoi et contrôler nos comptes.'],
      ['Base', 'notre intérêt et le contrôle de nos comptes.'],
      ['Durée', '10 ans, comme les pièces comptables qu\'il trace.'],
      ['Qui le voit', 'l\'administrateur, le comptable, le coordinateur et l\'auditeur.'],
    ],
  },
]
</script>

<template>
  <PageJuridique titre="Politique de confidentialité" version>
    <section>
      <h2 id="en-bref">En bref</h2>
      <ul>
        <li>Nous utilisons le strict nécessaire pour préparer, livrer et renouveler vos commandes et, si vous le demandez, pour votre suivi alimentaire et vos entretiens avec la nutritionniste.</li>
        <li>Nous ne vendons ni ne cédons vos données.</li>
        <li>Nous ne vous demandons aucune information sur votre santé ni sur votre religion.</li>
        <li>Pas de cookie publicitaire. Notre mesure d'audience n'utilise ni cookie ni identifiant.</li>
        <li>Un clic ou STOP suffit pour ne plus recevoir nos offres.</li>
        <li>Vous pouvez demander à tout moment à voir, corriger ou supprimer vos données.</li>
      </ul>
    </section>

    <section>
      <h2 id="responsable">Qui est responsable de vos données ?</h2>
      <p v-if="infosSite.responsableDonnees">Responsable de vos données : {{ infosSite.responsableDonnees }}.</p>
      <p>Contact : <ContactAhitche /></p>
      <p>
        Vos données sont protégées par la loi n° 2017-20 du 20 avril 2018 portant Code du numérique en République du Bénin.
        L'autorité de contrôle est l'APDP.
      </p>
    </section>

    <section>
      <h2 id="usages">Ce que nous utilisons, et pourquoi</h2>
      <p>Chaque usage est présenté en cinq points : données, but, base, durée et accès.</p>
      <template v-for="u in USAGES" :key="u.id">
        <h3 :id="u.id">{{ u.titre }}</h3>
        <ul>
          <li v-for="[libelle, texte] in u.points" :key="libelle">
            <strong>{{ libelle }} :</strong>
            <template v-if="typeof texte === 'string'">{{ ' ' + texte }}</template>
            <ul v-else>
              <li v-for="ligne in texte" :key="ligne">{{ ligne }}</li>
            </ul>
          </li>
        </ul>
      </template>
      <h3 id="usage-mesure">La mesure d'audience</h3>
      <p>
        Nous comptons chaque jour les pages vues et les clics vers WhatsApp, avec la section d'où vient le clic.
        Ces totaux ne contiennent ni cookie, ni identifiant, ni adresse IP : ils ne permettent pas de reconnaître un visiteur.
        Les robots ne sont pas comptés.
      </p>
    </section>

    <section>
      <h2 id="non-recueilli">Ce que nous ne recueillons pas</h2>
      <ul>
        <li>
          <strong>Santé et religion :</strong> nous ne vous demandons aucune information sur la santé (maladie, allergie, traitement, grossesse, poids…) ni sur la religion.
          N'en écrivez pas dans vos notes, vos demandes, votre avis, l'enquête, vos réponses aux entretiens ou vos messages WhatsApp.
          Si vos réponses aux entretiens en contiennent, la nutritionniste les efface.
        </li>
        <li>
          <strong>Carte bancaire :</strong> aucune donnée de carte. Le paiement Mobile Money se fait chez votre opérateur (MTN, Moov).
          Nous gardons seulement la référence de la transaction.
        </li>
        <li><strong>Publicité :</strong> aucun cookie ni pixel publicitaire.</li>
      </ul>
    </section>

    <section>
      <h2 id="acces">Qui peut voir vos données ?</h2>
      <p>Chaque membre de l'équipe ne voit que ce dont il a besoin :</p>
      <ul>
        <li><strong>Administrateur :</strong> toutes les sections.</li>
        <li><strong>Gestionnaires :</strong> commandes, livraisons et liste des clients. Un gestionnaire qui livre ne voit que les clients de ses livraisons.</li>
        <li><strong>Comptable :</strong> liste des clients, commandes, livraisons et finances, y compris le journal des modifications.</li>
        <li>
          <strong>Coordinateur :</strong> lecture des clients, des commandes, des avis, des bonus, des statuts VIP, de l'enquête et des finances ; envoi des messages groupés.
          Il n'a accès ni au suivi alimentaire ni aux entretiens avec la nutritionniste.
        </li>
        <li><strong>Nutritionniste :</strong> suivi alimentaire des clients qui l'ont rempli, entretiens des clients qui les ont acceptés, et liste des clients en lecture.</li>
        <li><strong>Auditeur :</strong> finances et stock en lecture, y compris le journal des modifications.</li>
      </ul>
      <p>Les comptes de l'équipe sont déconnectés après 1 heure sans activité, sauf celui de l'administrateur principal.</p>
      <p>
        <strong>Livreurs partenaires :</strong> pour votre tournée, le livreur reçoit sur WhatsApp votre nom, votre numéro, votre quartier,
        votre adresse, votre lien de localisation, le montant et le mode de paiement.
      </p>
    </section>

    <section>
      <h2 id="prestataires">Nos prestataires techniques</h2>
      <p>Ils travaillent pour notre compte, pour faire fonctionner le service :</p>
      <ul>
        <li><strong>MongoDB Atlas :</strong> base de données ;</li>
        <li><strong>Render, derrière Cloudflare :</strong> serveur du site ;</li>
        <li><strong>Vercel :</strong> pages du site ;</li>
        <li><strong>Cloudinary :</strong> photos du site ;</li>
        <li><strong>Resend :</strong> envoi des e-mails (bienvenue, mot de passe, informations et offres) ;</li>
        <!-- À CONFIRMER (C31-C33) : pays ou régions d'hébergement et adresses légales des prestataires (C31), sauvegarde
             hebdomadaire active (C32 : secrets SAUVEGARDE_* dans GitHub), Sentry actif en production (C33 : SENTRY_DSN sur
             Render). Retirer Sentry ou GitHub s'ils ne sont pas actifs, préciser les pays une fois vérifiés. -->
        <li><strong>Sentry :</strong> suivi des erreurs techniques, sans cookie, sans adresse IP et sans le contenu des formulaires ;</li>
        <li><strong>GitHub :</strong> sauvegarde chaque semaine de la base, chiffrée et gardée 35 jours ;</li>
        <li><strong>YouTube (Google) :</strong> vidéos de certains articles du blog ;</li>
        <li><strong>WhatsApp :</strong> nos échanges avec vous.</li>
      </ul>
      <p>Ces prestataires sont des sociétés établies hors du Bénin. Vos données peuvent donc être hébergées à l'étranger.</p>
      <p>
        Comme sur tout site, nos hébergeurs reçoivent l'adresse IP de votre appareil pour vous envoyer les pages et les photos.
        Ils gèrent ces journaux techniques selon leurs propres règles.
      </p>
    </section>

    <section>
      <h2 id="conservation">Combien de temps nous gardons vos données</h2>
      <p>Les durées sont indiquées pour chaque usage, plus haut.</p>
      <p>
        Si vous supprimez votre compte, nous gardons seulement vos commandes, sans votre nom, pour nos comptes. Le reste est effacé
        (voir « <a href="#supprimer-compte">Supprimer votre compte</a> »).
      </p>
      <p>Une donnée effacée peut rester jusqu'à 35 jours dans nos sauvegardes chiffrées, puis elle disparaît.</p>
    </section>

    <section>
      <h2 id="protection">Comment nous protégeons vos données</h2>
      <ul>
        <li>Le site et le serveur fonctionnent en HTTPS.</li>
        <li>Le cookie de session ne peut pas être lu par les scripts de la page.</li>
        <li>Le mot de passe et le lien de réinitialisation sont enregistrés sous forme protégée. Le lien est valable 1 heure.</li>
        <li>Changer de mot de passe ferme toutes vos sessions ouvertes.</li>
        <li>Les essais répétés sont bloqués.</li>
        <li>L'accès de l'équipe est limité selon le rôle de chacun.</li>
        <li>Les sauvegardes sont chiffrées.</li>
      </ul>
    </section>

    <section>
      <h2 id="cookies">Cookies et stockage dans votre navigateur</h2>
      <ul>
        <li>
          <strong>Cookie de session :</strong> un seul cookie, technique, déposé quand vous vous connectez. Il garde votre session.
          Il disparaît à la déconnexion ou au bout d'un jour (1 heure sans activité pour l'équipe).
        </li>
        <li><strong>Bandeau d'annonce :</strong> si vous le fermez, votre navigateur s'en souvient jusqu'à la fermeture de l'onglet, sans identifiant.</li>
        <li>
          <strong>Vidéos du blog :</strong> une vidéo YouTube s'affiche dans le lecteur « sans cookie » de YouTube (youtube-nocookie.com).
          À l'affichage de la page, YouTube (Google) reçoit l'adresse IP de votre appareil et peut enregistrer des informations dans votre
          navigateur, selon ses propres règles.
        </li>
        <li><strong>Pages de l'équipe :</strong> le navigateur garde l'état du menu et l'heure de la dernière activité.</li>
        <li><strong>Aucun cookie</strong> publicitaire ni de mesure d'audience déposé par Ahitché.</li>
      </ul>
    </section>

    <section>
      <h2 id="droits">Vos droits</h2>
      <ul>
        <li>
          <strong>Voir, corriger ou supprimer vos données :</strong> écrivez-nous sur WhatsApp. Pour protéger vos données, nous vérifions que
          la demande vient bien de vous : elle doit venir du numéro WhatsApp de votre compte, ou de celui de vos commandes si vous commandez sans compte. Nous vous répondons sous 30 jours.
        </li>
        <li>
          <strong>Directement dans votre espace :</strong>
          <ul>
            <li>modifier vos informations de livraison ;</li>
            <li>supprimer vos réponses au suivi alimentaire ;</li>
            <li>désactiver l'analyse de vos livraisons ;</li>
            <li>retirer votre accord WhatsApp (repères, idées et conseils de la nutritionniste) ;</li>
            <li>retirer votre accord aux entretiens avec la nutritionniste (vos réponses et ses calculs sont effacés aussitôt) ;</li>
            <li>modifier ou supprimer votre avis.</li>
          </ul>
        </li>
        <li><strong>Refuser nos messages de renouvellement :</strong> dites-le-nous sur WhatsApp.</li>
        <li><strong>Ne plus recevoir nos informations et nos offres :</strong> lien en bas de chaque e-mail, ou STOP sur WhatsApp.</li>
        <li><strong>Retirer votre accord :</strong> vous pouvez le faire à tout moment. Cela vaut pour la suite.</li>
        <li>
          <strong>En cas de difficulté :</strong> vous pouvez saisir l'APDP
          (<a href="https://apdp.bj" target="_blank" rel="noopener noreferrer">apdp.bj<span class="sr-only"> (nouvel onglet)</span></a>).
        </li>
      </ul>

      <h3 id="supprimer-compte" class="scroll-mt-4">Supprimer votre compte</h3>
      <p>
        Demandez-le sur WhatsApp. La suppression n'est possible que lorsqu'aucune commande n'est en cours (ni livrée, ni annulée).
        Si une commande est en cours, attendez sa livraison ou annulez-la d'abord.
      </p>
      <p><strong>Si vous n'avez jamais commandé :</strong> votre compte est entièrement supprimé.</p>
      <p><strong>Si vous avez déjà commandé :</strong></p>
      <ul>
        <li>votre nom est remplacé par « Client supprimé », suivi d'un code interne de 6 caractères (par exemple « Client supprimé · 4f2a9c ») ;</li>
        <li>votre e-mail, votre téléphone, votre adresse, votre quartier, votre zone, votre lien de localisation, votre pack habituel et les notes que vous avez écrites dans vos commandes sont effacés ;</li>
        <li>votre statut VIP est retiré ;</li>
        <li>vous ne pouvez plus vous connecter ;</li>
        <li>vos commandes restent, sans votre nom ni vos coordonnées, pour nos comptes, notre stock et nos finances : produits, demandes libres, prix, paiement, zone et dates de livraison.</li>
      </ul>
      <p><strong>Dans les deux cas :</strong> votre suivi alimentaire, vos entretiens avec la nutritionniste, votre avis et vos bonus sont effacés.</p>
      <p><strong>Ce qui reste :</strong></p>
      <ul>
        <li>Le journal des modifications garde la trace de la suppression, sans votre nom. Les lignes plus anciennes qui vous citent restent telles quelles.</li>
        <li>Nos sauvegardes chiffrées gardent l'ancien état 35 jours au plus.</li>
        <li>Les messages déjà échangés sur WhatsApp, avec nous ou avec un livreur, ne sont pas effacés par le site.</li>
        <li>L'historique de nos messages groupés garde, 2 ans au plus, la trace d'un envoi, sans votre nom ni vos coordonnées.</li>
      </ul>
      <p>
        <strong>Vos réponses à l'enquête de satisfaction</strong> ne sont pas liées à votre compte. Pour les supprimer, demandez-le-nous sur WhatsApp.
      </p>
    </section>

    <section>
      <h2 id="changements">Changements de cette politique</h2>
      <p>Chaque nouvelle version porte un numéro et une date. Nous l'annonçons dans votre espace client.</p>
    </section>

    <section>
      <h2 id="nous-ecrire">Nous écrire</h2>
      <p><ContactAhitche /></p>
    </section>
  </PageJuridique>
</template>
