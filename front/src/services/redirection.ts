// Page demandée avant la connexion ou l'inscription (lien partagé, session expirée) : uniquement un chemin
// interne au site, jamais une adresse extérieure (« //site.com », « /\site.com », « https://… »)
export function cheminInterne(cible: unknown): string | null {
  return typeof cible === 'string' && /^\/(?![/\\])/.test(cible) && !cible.includes('://') ? cible : null
}
