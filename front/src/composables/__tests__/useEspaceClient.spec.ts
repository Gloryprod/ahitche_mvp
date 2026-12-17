import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import Swal, { type SweetAlertOptions, type SweetAlertResult } from 'sweetalert2'
import api from '@/stores/api'
import type { CommandeClient } from '@/services/espaceClient'
import { fournirEspaceClient, type EspaceClient } from '../useEspaceClient'

vi.mock('sweetalert2', () => ({ default: { fire: vi.fn<(options: SweetAlertOptions) => Promise<SweetAlertResult>>() } }))
vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: { value: null } }) }))
vi.mock('@/stores/api', () => ({
  default: {
    get: vi.fn<(url: string) => Promise<{ data: unknown[] }>>(async () => ({ data: [] })),
    delete: vi.fn<(url: string) => Promise<{ data: { message: string } }>>(async () => ({ data: { message: 'Commande annulée' } })),
  },
}))

function espaceClient() {
  let espace!: EspaceClient
  mount(defineComponent({ setup() { espace = fournirEspaceClient(); return () => h('div') } }))
  return espace
}
const commande = { _id: 'c1', reference: 'CMD-001', formule: 'AHI ESSENTIEL', total: 25000, statut: 'En attente', createdAt: '2026-12-01T08:00:00Z' } as CommandeClient

describe('annulation d’une commande par le client', () => {
  afterEach(() => vi.clearAllMocks())

  it('« Non, la garder » : ni annulation ni message WhatsApp', async () => {
    vi.mocked(Swal.fire).mockResolvedValue({ isConfirmed: false } as SweetAlertResult)
    const ouvrir = vi.spyOn(window, 'open').mockReturnValue(null)
    await espaceClient().annulerCommande(commande)
    expect(Swal.fire).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Annuler la commande CMD-001\u00a0?', confirmButtonText: 'Oui, annuler', cancelButtonText: 'Non, la garder', focusCancel: true,
    }))
    expect(api.delete).not.toHaveBeenCalled()
    expect(ouvrir).not.toHaveBeenCalled()
  })

  it('« Oui, annuler » : WhatsApp ouvert au clic, avant l’appel au serveur, puis annulation', async () => {
    vi.mocked(Swal.fire).mockImplementation(async (options) => {
      ;(options as SweetAlertOptions).preConfirm?.(undefined)
      return { isConfirmed: true } as SweetAlertResult
    })
    const ouvrir = vi.spyOn(window, 'open').mockReturnValue(null)
    await espaceClient().annulerCommande(commande)
    expect(ouvrir).toHaveBeenCalledWith(expect.stringContaining('CMD-001'), '_blank')
    expect(api.delete).toHaveBeenCalledWith('/api/auth/delete/order/c1')
    expect(ouvrir.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(api.delete).mock.invocationCallOrder[0]!)
  })
})
