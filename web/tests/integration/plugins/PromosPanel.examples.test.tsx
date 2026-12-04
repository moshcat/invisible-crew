import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { t } from '../../../src/i18n/index.ts'
import type { Promo } from '../../../src/lib/api/contractTypes.ts'
import { BASE_URL, SLUG, renderPanel } from '../../support/groupCPanelHarness.tsx'
import { server } from '../../support/server.ts'
import PromosPanel from '../../../src/plugins/PromosPanel.tsx'

// Example tests for the Promos panel (task 20.2). Requirements 19.4, 19.5, 19.6, 19.8, 19.9.

function promo(id: string, status: Promo['status'], extra: Partial<Promo> = {}): Promo {
  return {
    id,
    event_slug: SLUG,
    target_date: '2027-01-16',
    status,
    locale: 'en',
    script: `Script ${id}`,
    caption: `Caption ${id}`,
    media_url: null,
    created_at: '2027-01-10T00:00:00+00:00',
    decided_at: null,
    reject_reason: null,
    ...extra,
  }
}

type Calls = { approves: string[]; rejects: { id: string; body: unknown }[]; lists: number }

function mockPromos(
  promos: () => Promo[],
  options: { approve?: () => Response; reject?: () => Response; media?: () => Response } = {},
): Calls {
  const calls: Calls = { approves: [], rejects: [], lists: 0 }
  server.use(
    http.get(`${BASE_URL}/events/${SLUG}/promos`, () => {
      calls.lists += 1
      return HttpResponse.json({ promos: promos() })
    }),
    http.post(`${BASE_URL}/promos/:id/approve`, ({ params }) => {
      calls.approves.push(String(params.id))
      return options.approve?.() ?? HttpResponse.json(promo(String(params.id), 'published'))
    }),
    http.post(`${BASE_URL}/promos/:id/reject`, async ({ params, request }) => {
      calls.rejects.push({ id: String(params.id), body: await request.json() })
      return options.reject?.() ?? HttpResponse.json(promo(String(params.id), 'rejected'))
    }),
    http.get(`${BASE_URL}/promos/:id/media`, () => options.media?.() ?? new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } })),
  )
  return calls
}

const created: string[] = []
const revoked: string[] = []

beforeEach(() => {
  created.length = 0
  revoked.length = 0
  let n = 0
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:test/${(n += 1)}`
    created.push(url)
    return url
  })
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url)
  })
})

afterEach(() => {
  cleanup()
})

describe('Promos panel examples', () => {
  it('sends no approve request until the Organizer taps yes in the Confirm_Step', async () => {
    const calls = mockPromos(() => [promo('p1', 'ready')])
    renderPanel(<PromosPanel slug={SLUG} />)
    fireEvent.click(await screen.findByRole('button', { name: t('promos.approve') }))
    await screen.findByRole('heading', { name: t('promos.approve_confirm_title') })
    expect(calls.approves).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }))
    expect(screen.queryByRole('heading', { name: t('promos.approve_confirm_title') })).toBeNull()
    expect(calls.approves).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: t('promos.approve') }))
    fireEvent.click(await screen.findByRole('button', { name: t('common.confirm') }))
    await waitFor(() => expect(calls.approves).toEqual(['p1']))
  })

  it('shows approve and reject buttons only for ready promos', async () => {
    mockPromos(() => [
      promo('p1', 'ready', { created_at: '2027-01-14T00:00:00+00:00' }),
      promo('p2', 'published', { created_at: '2027-01-13T00:00:00+00:00' }),
      promo('p3', 'rejected', { created_at: '2027-01-12T00:00:00+00:00' }),
      promo('p4', 'rendering', { created_at: '2027-01-11T00:00:00+00:00' }),
      promo('p5', 'failed', { created_at: '2027-01-10T00:00:00+00:00' }),
    ])
    renderPanel(<PromosPanel slug={SLUG} />)
    await screen.findByText('Script p1')
    expect(screen.getAllByRole('button', { name: t('promos.approve') })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: t('promos.reject') })).toHaveLength(1)
    const ready = document.querySelector('[data-promo="p1"]') as HTMLElement
    expect(ready.querySelector('button')).not.toBeNull()
    for (const id of ['p2', 'p3', 'p4', 'p5']) {
      expect((document.querySelector(`[data-promo="${id}"]`) as HTMLElement).querySelector('button')).toBeNull()
    }
  })

  it('refetches the list when approve answers promo_not_ready', async () => {
    let status: Promo['status'] = 'ready'
    const calls = mockPromos(() => [promo('p1', status)], {
      approve: () => {
        status = 'rejected'
        return HttpResponse.json(
          { error: { code: 'promo_not_ready', message: 'not ready', details: { status: 'rejected' } } },
          { status: 409 },
        )
      },
    })
    renderPanel(<PromosPanel slug={SLUG} />)
    fireEvent.click(await screen.findByRole('button', { name: t('promos.approve') }))
    fireEvent.click(await screen.findByRole('button', { name: t('common.confirm') }))
    await waitFor(() => expect(calls.lists).toBeGreaterThanOrEqual(2))
    await waitFor(() => expect(screen.queryByRole('button', { name: t('promos.approve') })).toBeNull())
    expect(screen.getByText(t('promos.status.rejected'), { exact: false })).toBeTruthy()
  })

  it('refetches the list when reject answers promo_not_ready', async () => {
    let status: Promo['status'] = 'ready'
    const calls = mockPromos(() => [promo('p1', status)], {
      reject: () => {
        status = 'published'
        return HttpResponse.json(
          { error: { code: 'promo_not_ready', message: 'not ready', details: { status: 'published' } } },
          { status: 409 },
        )
      },
    })
    renderPanel(<PromosPanel slug={SLUG} />)
    fireEvent.click(await screen.findByRole('button', { name: t('promos.reject') }))
    fireEvent.click(screen.getByRole('button', { name: t('promos.reject_confirm') }))
    await waitFor(() => expect(calls.lists).toBeGreaterThanOrEqual(2))
    await waitFor(() => expect(screen.queryByRole('button', { name: t('promos.reject') })).toBeNull())
  })

  it('limits the reject reason to 500 code points', async () => {
    const calls = mockPromos(() => [promo('p1', 'ready')])
    renderPanel(<PromosPanel slug={SLUG} />)
    fireEvent.click(await screen.findByRole('button', { name: t('promos.reject') }))
    const box = screen.getByLabelText(t('promos.reason_label'))
    const confirm = screen.getByRole('button', { name: t('promos.reject_confirm') })

    // 500 astral code points (1000 UTF-16 units) are allowed.
    fireEvent.change(box, { target: { value: '😀'.repeat(500) } })
    expect((confirm as HTMLButtonElement).disabled).toBe(false)

    fireEvent.change(box, { target: { value: '😀'.repeat(501) } })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(confirm)
    expect(calls.rejects).toHaveLength(0)

    fireEvent.change(box, { target: { value: 'a'.repeat(500) } })
    expect((confirm as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(confirm)
    await waitFor(() => expect(calls.rejects).toEqual([{ id: 'p1', body: { reason: 'a'.repeat(500) } }]))
  })

  it('sends an empty body when the reject reason is blank', async () => {
    const calls = mockPromos(() => [promo('p1', 'ready')])
    renderPanel(<PromosPanel slug={SLUG} />)
    fireEvent.click(await screen.findByRole('button', { name: t('promos.reject') }))
    fireEvent.click(screen.getByRole('button', { name: t('promos.reject_confirm') }))
    await waitFor(() => expect(calls.rejects).toEqual([{ id: 'p1', body: {} }]))
  })

  it('renders script, caption and reject_reason as plain text', async () => {
    const markup = '<img src=x onerror=alert(1)><b>bold</b>'
    mockPromos(() => [
      promo('p1', 'rejected', {
        script: `S ${markup}`,
        caption: `C ${markup}`,
        reject_reason: `R ${markup}`,
      }),
    ])
    const { container } = renderPanel(<PromosPanel slug={SLUG} />)
    await screen.findByText(`S ${markup}`)
    expect(screen.getByText(`C ${markup}`)).toBeTruthy()
    expect(screen.getByText(t('promos.reject_reason', { reason: `R ${markup}` }))).toBeTruthy()
    expect(container.querySelector('b')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
  })

  it('previews image media from an object URL and revokes it on unmount', async () => {
    mockPromos(() => [promo('p1', 'ready', { media_url: '/promos/p1/media' })])
    const { unmount } = renderPanel(<PromosPanel slug={SLUG} />)
    const img = await screen.findByRole('img', { name: t('promos.media_label') })
    expect(created).toHaveLength(1)
    expect(img.getAttribute('src')).toBe(created[0])
    expect(revoked).toHaveLength(0)
    unmount()
    expect(revoked).toEqual(created)
  })

  it('previews video media with a video element', async () => {
    mockPromos(() => [promo('p1', 'ready', { media_url: '/promos/p1/media' })], {
      media: () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'video/mp4' } }),
    })
    const { unmount } = renderPanel(<PromosPanel slug={SLUG} />)
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull())
    expect(document.querySelector('video')?.getAttribute('src')).toBe(created[0])
    expect(document.querySelector('img')).toBeNull()
    unmount()
    expect(revoked).toEqual(created)
  })
})
