import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import api from '@/stores/api'
import { photoDuCode, type PhotosSite } from '@/services/valeursSite'
import OngletPhotos from '../OngletPhotos.vue'
import { copierPhotos, photosPubliees } from '../champsSite'

// Lot 5 du Site public v2 : pastille « Envoyée, pas encore publiée », envoi par glisser-déposer (adresses fictives)
type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('@/stores/api', () => ({ default: { post: vi.fn<Requete>() } }))
vi.mock('@/services/images', () => ({
  reduireImage: vi.fn<(f: File) => Promise<File>>(async f => f),
  nomFichierPhoto: () => 'photo.webp',
  sourcesPhoto: () => null,
}))
afterEach(() => { vi.clearAllMocks(); document.body.innerHTML = '' })

const URL_ESSAI = 'https://res.cloudinary.com/essai/image/upload/v1/site/photo-essai.webp'
const SITE = photosPubliees(undefined) // Rien de publié : les photos par défaut

function monter(photos: PhotosSite, publiees: PhotosSite = SITE) {
  const vue = mount(OngletPhotos, {
    props: {
      photos, 'onUpdate:photos': (v: PhotosSite) => vue.setProps({ photos: v }),
      publiees, erreur: { champ: '', message: '' }, lectureSeule: false,
    },
    attachTo: document.body,
  })
  return vue
}
const carte = (vue: ReturnType<typeof monter>, n: number) => vue.findAll('ol > li')[n]!

describe('photos de la frise', () => {
  it('photo envoyée : « Envoyée, pas encore publiée » jusqu\'à sa publication', async () => {
    const photos = copierPhotos(SITE)
    photos.fermeProduction = { url: URL_ESSAI, publicId: 'site/photo-essai', alt: '', droits: false }
    const vue = monter(photos)
    expect(carte(vue, 0).text()).toContain('Envoyée, pas encore publiée')
    expect(carte(vue, 0).text()).toContain('Après la publication')
    expect(carte(vue, 1).text()).not.toContain('Envoyée')
    expect(carte(vue, 1).text()).toContain('Photo actuelle du site')
    // Publiée : la photo du site est désormais celle-ci
    await vue.setProps({ publiees: copierPhotos({ ...SITE, fermeProduction: { ...photos.fermeProduction, alt: 'Producteur au champ de maïs', droits: true } }) })
    await vue.setProps({ photos: { ...photos, fermeProduction: { ...photos.fermeProduction, alt: 'Producteur au champ de maïs', droits: true } } })
    expect(carte(vue, 0).text()).not.toContain('Envoyée, pas encore publiée')
    expect(carte(vue, 0).text()).toContain('Photo publiée')
    expect(carte(vue, 0).text()).toContain('Photo actuelle du site')
    vue.unmount()
  })

  it('une photo glissée sur la carte est envoyée, puis marquée « Envoyée, pas encore publiée »', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { url: URL_ESSAI, publicId: 'site/photo-essai' } })
    const vue = monter(copierPhotos(SITE))
    const fichier = new File(['x'], 'champ.jpg', { type: 'image/jpeg' })
    const dataTransfer = { types: ['Files'], files: [fichier], dropEffect: 'none' }
    await carte(vue, 2).trigger('dragover', { dataTransfer })
    expect(carte(vue, 2).text()).toContain('Déposez la photo ici')
    await carte(vue, 2).trigger('drop', { dataTransfer })
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/api/admin/site/photo', expect.any(FormData))
    expect(vue.props('photos').fermePreparation).toEqual({ url: URL_ESSAI, publicId: 'site/photo-essai', alt: '', droits: false })
    expect(carte(vue, 2).text()).toContain('Envoyée, pas encore publiée')
    expect(carte(vue, 2).text()).not.toContain('Déposez la photo ici')
    expect(vue.props('photos').fermeProduction).toEqual(photoDuCode()) // Les autres emplacements ne changent pas
    vue.unmount()
  })
  it('un fichier lâché hors d\'une carte : le navigateur ne l\'ouvre pas à la place de l\'admin, rien n\'est envoyé', () => {
    const vue = monter(copierPhotos(SITE))
    const dataTransfer = { types: ['Files'], files: [new File(['x'], 'champ.jpg', { type: 'image/jpeg' })], dropEffect: 'copy' }
    const lacher = (type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'dataTransfer', { value: dataTransfer })
      document.body.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(lacher('dragover')).toBe(true)
    expect(dataTransfer.dropEffect).toBe('none')
    expect(lacher('drop')).toBe(true)
    expect(api.post).not.toHaveBeenCalled()
    vue.unmount()
  })
})
