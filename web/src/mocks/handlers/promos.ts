// Mock handlers for promos (docs/api.md, "Promos"), all Organizer:
//
// - `GET  /events/{slug}/promos`
// - `GET  /promos/{id}/media`
// - `POST /promos/{id}/approve`
// - `POST /promos/{id}/reject`
//
// Sample promos are created in memory the first time a slug is listed.

import { http, type AnyHandler } from 'msw'
import type { FieldError, Promo } from '../../lib/api/contractTypes.ts'
import { crewNowMs, type MockCrewState } from '../state.ts'
import { formatIso } from '../time.ts'
import {
  checkOrganizer,
  checkRole,
  crewState,
  errorResponse,
  jsonResponse,
  readJsonObject,
  requestLocale,
  route,
  unknownFields,
  validationFailed,
  type MockCrewBinding,
} from './shared.ts'

type PromoStore = { promos: Map<string, Promo>; seeded: Set<string> }

const storeByState = new WeakMap<MockCrewState, PromoStore>()

// A 1x1 PNG.
const PNG_BYTES = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

function storeOf(state: MockCrewState): PromoStore {
  let store = storeByState.get(state)
  if (store === undefined) {
    store = { promos: new Map(), seeded: new Set() }
    storeByState.set(state, store)
  }
  return store
}

function seed(state: MockCrewState, slug: string): void {
  const store = storeOf(state)
  if (store.seeded.has(slug)) return
  store.seeded.add(slug)
  const now = crewNowMs(state)
  const make = (n: number, status: Promo['status'], ageDays: number, extra: Partial<Promo> = {}): Promo => ({
    id: `pr_${slug}_${n}`,
    event_slug: slug,
    target_date: formatIso(now + (7 - ageDays) * 86_400_000, '+00:00').slice(0, 10),
    status,
    locale: state.crew.default_locale,
    script: `Script promo ${n}: join us this week!`,
    caption: `Caption promo ${n} #${slug}`,
    media_url: status === 'rendering' || status === 'failed' ? null : `/promos/pr_${slug}_${n}/media`,
    created_at: formatIso(now - ageDays * 86_400_000, '+00:00'),
    decided_at: status === 'published' || status === 'rejected' ? formatIso(now - ageDays * 86_400_000 + 3_600_000, '+00:00') : null,
    reject_reason: null,
    ...extra,
  })
  for (const p of [
    make(1, 'ready', 0),
    make(2, 'published', 7),
    make(3, 'rejected', 14, { reject_reason: 'Caption too long.' }),
  ]) {
    store.promos.set(p.id, p)
  }
}

export function promoHandlers(binding: MockCrewBinding): AnyHandler[] {
  const decide = async (request: Request, id: string, kind: 'approve' | 'reject'): Promise<Response> => {
    const state = crewState(binding)
    const locale = requestLocale(request, state.crew)
    const denied = checkOrganizer(request, locale) ?? checkRole(state, 'promoter', locale)
    if (denied !== null) return denied
    let reason: string | null = null
    if (kind === 'reject') {
      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const errors: FieldError[] = unknownFields(body, ['reason'])
      if (body.reason !== undefined) {
        if (typeof body.reason !== 'string') errors.push({ path: 'reason', code: 'invalid' })
        else if ([...body.reason].length > 500) errors.push({ path: 'reason', code: 'too_long' })
        else reason = body.reason
      }
      if (errors.length > 0) return validationFailed(errors, locale)
    }
    const promo = storeOf(state).promos.get(id)
    if (promo === undefined) return errorResponse(404, 'not_found', locale, { resource: 'promo' })
    if (promo.status !== 'ready') return errorResponse(409, 'promo_not_ready', locale, { status: promo.status })
    promo.status = kind === 'approve' ? 'published' : 'rejected'
    promo.decided_at = formatIso(crewNowMs(state), '+00:00')
    if (reason !== null && reason !== '') promo.reject_reason = reason
    return jsonResponse({ ...promo }, locale)
  }

  return [
    http.get<{ slug: string }>(route(binding, '/events/:slug/promos'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkRole(state, 'promoter', locale)
      if (denied !== null) return denied
      seed(state, params.slug)
      const status = new URL(request.url).searchParams.get('status')
      const promos = [...storeOf(state).promos.values()]
        .filter((p) => p.event_slug === params.slug && (status === null || p.status === status))
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .map((p) => ({ ...p }))
      return jsonResponse({ promos }, locale)
    }),

    http.get<{ id: string }>(route(binding, '/promos/:id/media'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale)
      if (denied !== null) return denied
      const promo = storeOf(state).promos.get(params.id)
      if (promo === undefined || promo.media_url === null) {
        return errorResponse(404, 'not_found', locale, { resource: 'promo' })
      }
      return new Response(PNG_BYTES, { status: 200, headers: { 'Content-Type': 'image/png', 'Content-Language': locale } })
    }),

    http.post<{ id: string }>(route(binding, '/promos/:id/approve'), ({ request, params }) =>
      decide(request, params.id, 'approve'),
    ),
    http.post<{ id: string }>(route(binding, '/promos/:id/reject'), ({ request, params }) =>
      decide(request, params.id, 'reject'),
    ),
  ]
}
