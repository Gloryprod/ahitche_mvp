import { describe, expect, it, vi } from 'vitest'
import axios from 'axios'
import { useAuthStore } from '../auth'

type Requete = (url: string, corps?: unknown) => Promise<{ data: unknown }>
vi.mock('axios', () => ({ default: { defaults: {}, get: vi.fn<Requete>(), post: vi.fn<Requete>() } }))

describe('session relue au chargement de la page', () => {
  it('le compte renvoyé avec `_id` a toujours un `id`, comme après la connexion', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: { user: { _id: 'u-42', email: 'equipe@ahitche.test', role: 'admin' }, inactivite: 60 } })
    const auth = useAuthStore()
    await auth.checkSession()
    expect(auth.user.value).toMatchObject({ id: 'u-42', _id: 'u-42', email: 'equipe@ahitche.test', role: 'admin' })
    expect(auth.inactivite.value).toBe(60)
  })
  it('visiteur : aucun compte', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: { user: null } })
    const auth = useAuthStore()
    await auth.checkSession()
    expect(auth.user.value).toBeNull()
  })
})
