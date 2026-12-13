// Préchargé dans l'API des tests des messages groupés (demarrer({ prechargement }), node --require) : remplace l'envoi
// groupé par Resend, qui n'est jamais appelé. Chaque appel est rangé dans la collection « essaisEnvoisGroupes » de la
// base des tests ; un objet qui contient « [échec] » simule une erreur de Resend.
const mongoose = require('mongoose');
const emailService = require('../src/services/emailServices');

emailService.envoyerMessagesGroupes = async function envoyerMessagesGroupesFactice(messages) {
  await mongoose.connection.collection('essaisEnvoisGroupes').insertOne({ messages, le: new Date() });
  if (messages.some((m) => m.subject.includes('[échec]'))) return { erreur: 'Clé API refusée (factice).' };
  return { ids: messages.map((_, i) => `factice-${i}`) };
};
// E-mail de bienvenue de l'inscription : rien n'est envoyé
emailService.sendWelcomeEmail = async function sendWelcomeEmailFactice() {};
