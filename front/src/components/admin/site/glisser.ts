import { nextTick, onBeforeUnmount, ref, type Ref } from 'vue'
import { placeVisee } from './champsSite'

// Glisser une ligne par sa poignée (souris ou doigt) : la ligne suit le pointeur et prend sa nouvelle place dès qu'elle
// passe le milieu d'une voisine. Le pointeur est suivi sur la fenêtre : la ligne déplacée dans la page perd la capture
// du pointeur. La poignée est cachée aux lecteurs d'écran : le clavier passe par les flèches ou le menu de la ligne.
// shortcut: pas de défilement automatique en bord d'écran, à ajouter si une liste dépasse un écran.
// Cartes des formules (OngletFormules) et listes de la FAQ, des actualités et des témoignages (ListeElementsSite).
export function useGlisser(options: {
  liste: Ref<HTMLElement | null> // Conteneur : un enfant par ligne, dans l'ordre affiché
  ordre: () => readonly string[] // Identifiants des lignes, dans l'ordre affiché
  deplacer: (de: number, vers: number) => boolean // Change l'ordre ; false si rien ne bouge
  idLigne: (id: string) => string // Attribut id de la ligne dans la page
  lache: (id: string) => void // Fin d'un glisser qui a changé l'ordre : annonce de la nouvelle place
}) {
  const glisse = ref<{ id: string; y0: number; dy: number; attente: boolean; bouge: boolean } | null>(null)

  function saisir(e: PointerEvent, id: string) {
    if (e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    glisse.value = { id, y0: e.clientY, dy: 0, attente: false, bouge: false }
    // Sans ancrage du défilement pendant le glisser : la page ne bouge pas sous le doigt quand la ligne change de place
    document.body.style.overflowAnchor = 'none'
    window.addEventListener('pointermove', bouger)
    window.addEventListener('pointerup', lacher)
    window.addEventListener('pointercancel', lacher)
  }
  async function bouger(e: PointerEvent) {
    const g = glisse.value
    if (!g || !options.liste.value) return
    if (!e.buttons) return lacher() // Bouton relâché hors de la fenêtre
    g.dy = e.clientY - g.y0
    if (g.attente) return
    const lignes = [...options.liste.value.children] as HTMLElement[]
    const de = options.ordre().indexOf(g.id)
    const vers = placeVisee(lignes.map(l => { const r = l.getBoundingClientRect(); return r.top + r.height / 2 }), de, e.clientY)
    const avant = lignes[de]?.offsetTop ?? 0
    if (!options.deplacer(de, vers)) return
    g.bouge = true
    g.attente = true
    await nextTick()
    // La ligne a changé de place : le décalage repart de sa nouvelle position (offsetTop ignore le déplacement affiché)
    g.y0 += (document.getElementById(options.idLigne(g.id))?.offsetTop ?? avant) - avant
    g.dy = e.clientY - g.y0
    g.attente = false
  }
  function lacher() {
    window.removeEventListener('pointermove', bouger)
    window.removeEventListener('pointerup', lacher)
    window.removeEventListener('pointercancel', lacher)
    if (!glisse.value) return
    document.body.style.overflowAnchor = ''
    if (glisse.value.bouge) options.lache(glisse.value.id) // Un simple clic sur la poignée n'annonce rien
    glisse.value = null
  }
  onBeforeUnmount(lacher)

  return { glisse, saisir }
}
