const { Resend } = require('resend');

// Initialisation du client Resend avec la clé d'API
const resend = new Resend(process.env.RESEND_API_KEY);

// Adresse d'expéditeur officielle de l'application
const FROM_EMAIL = 'L\'équipe Ahitche <contact@ahitchebj.com>';

// Échappe les caractères HTML des données saisies par l'utilisateur (nom, etc.)
// avant de les insérer dans le corps des e-mails
function echapperHtml(texte) {
  return String(texte ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Envoie un e-mail de bienvenue à un nouvel utilisateur
 * @param {string} to - L'adresse e-mail de l'utilisateur
 * @param {string} username - Le nom d'utilisateur
 */
async function sendWelcomeEmail(to, username) {
  try {
    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: [to],
      subject: 'Bienvenue sur Ahitche ! ✨',
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
            <h1 style="color: #1e3a1f;">Ravi de vous compter parmi nous, ${echapperHtml(username)} !</h1>
            <p style="font-size: 16px; color: #334155; line-height: 1.5;">
                Votre compte a été créé avec succès. Vous pouvez dès à présent vous connecter et explorer toutes nos fonctionnalités.
            </p>
            <div style="margin: 30px 0; text-align: center;">
                <a href="https://ahitchebj.com/login" style="background-color: #1e3a1f; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                    Accéder à mon espace
                </a>
            </div>
            <p style="font-size: 14px; color: #64748b;">
                Si vous n'avez pas créé ce compte, vous pouvez ignorer cet e-mail.
            </p>
        </div>
      `,
    });

    // Resend renvoie { data, error } sans lever d'exception : un échec doit aller au journal des erreurs
    if (error) throw new Error(`Resend : ${error.name} ${error.message}`);
    console.log(`📧 E-mail de bienvenue envoyé (ID : ${data.id})`);
  } catch (error) {
    console.error("❌ Erreur lors de l'envoi de l'e-mail de bienvenue :", error);
  }
}

/**
 * Envoie un e-mail de réinitialisation de mot de passe
 * @param {object} user - L'utilisateur concerné
 * @param {string} resetUrl - Lien de réinitialisation
 */
async function sendForgotPasswordMail(user, resetUrl) {
  try {
    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: [user.email],
      subject: 'Ahitché - Réinitialisation de votre mot de passe',
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee;">
            <h2 style="color: #0d5e42; text-align: center;">Réinitialisation de votre mot de passe</h2>
            <p>Bonjour <strong>${echapperHtml(user.username)}</strong>,</p>
            <p>Vous avez demandé la réinitialisation de votre mot de passe sur Ahitché. Cliquez sur le bouton ci-dessous pour en configurer un nouveau :</p>
            <div style="text-align: center; margin: 30px 0;">
                <a href="${resetUrl}" style="background-color: #0d5e42; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold;">Réinitialiser mon mot de passe</a>
            </div>
            <p style="color: #777; font-size: 12px;">Ce lien est valable pendant 1 heure. Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail en toute sécurité.</p>
        </div>
      `,
    });

    if (error) throw new Error(`Resend : ${error.name} ${error.message}`);
    console.log(`📧 E-mail de réinitialisation envoyé (ID : ${data.id})`);
  } catch (error) {
    console.error("❌ Erreur lors de l'envoi de l'e-mail de réinitialisation :", error);
  }
}

// Adresses e-mail masquées dans un message d'erreur de Resend avant de le journaliser ou de l'enregistrer
const sansAdresse = (texte) => String(texte ?? '').replace(/[^\s<>"'`(),;:]+@[^\s<>"'`(),;:]+/g, '[adresse]');

const PIED_TEXTE = 'Ahitché, livraison alimentaire à domicile à Cotonou et Abomey-Calavi. Vous recevez cet e-mail parce que vous avez un compte sur ahitchebj.com.';

/**
 * Message groupé prêt pour Resend (texte déjà personnalisé) : HTML échappé, version texte, lien de désinscription en
 * pied de page et dans l'en-tête List-Unsubscribe.
 * @param {object} o
 * @param {string} o.to - Adresse du client
 * @param {string} o.objet
 * @param {string} o.texte
 * @param {string} o.lien - Lien de désinscription (services/desabonnementService.js)
 */
function messageGroupe({ to, objet, texte, lien }) {
  return {
    from: FROM_EMAIL,
    to: [to],
    subject: objet,
    html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
            <h1 style="color: #1A5C38; font-size: 20px;">${echapperHtml(objet)}</h1>
            <p style="font-size: 16px; color: #111111; line-height: 1.5;">${echapperHtml(texte).replace(/\r?\n/g, '<br>')}</p>
            <p style="margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #4A5568;">
                ${PIED_TEXTE}<br>
                <a href="${echapperHtml(lien)}" style="color: #1A5C38;">Ne plus recevoir ces messages</a>
            </p>
        </div>
      `,
    text: `${texte}\n\n--\n${PIED_TEXTE}\nNe plus recevoir ces messages : ${lien}`,
    headers: { 'List-Unsubscribe': `<${lien}>` },
  };
}

/**
 * Envoie des messages groupés (messageGroupe) en un seul appel à Resend, 100 au plus. Ne lève jamais d'exception.
 * Appelée par l'objet du module (emailService.envoyerMessagesGroupes) : les tests la remplacent.
 * @param {object[]} messages
 * @returns {Promise<{ ids: string[] } | { erreur: string }>} ids dans l'ordre des messages
 */
async function envoyerMessagesGroupes(messages) {
  if (!messages.length || messages.length > 100) return { erreur: 'De 1 à 100 messages par envoi groupé.' };
  try {
    // Resend 6 renvoie { data, error } sans lever d'exception
    const { data, error } = await resend.batch.send(messages);
    if (error) {
      const erreur = sansAdresse(error.message || error.name || 'Erreur inconnue').slice(0, 200);
      console.error(`❌ Envoi groupé refusé par Resend (${messages.length} messages) : ${error.name || ''} ${erreur}`);
      return { erreur };
    }
    const ids = (data?.data || []).map(d => d.id);
    console.log(`📧 Envoi groupé accepté par Resend : ${ids.length} messages.`);
    return { ids };
  } catch (error) {
    console.error(`❌ Erreur lors de l'envoi groupé (${messages.length} messages) : ${sansAdresse(error?.message)}`);
    return { erreur: "Le service d'e-mails ne répond pas." };
  }
}

module.exports = { sendWelcomeEmail, sendForgotPasswordMail, messageGroupe, envoyerMessagesGroupes };