// @vitest-environment node
//
// Program handlers are tested in the Node environment: under jsdom, multipart
// uploads never finish (see src/lib/apiClient.multipart.test.ts). Node has no
// sessionStorage, so these tests pass the organizer token to `apiRequest`
// directly instead of going through the Token_Store.

import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError, apiRequest } from '../../../../src/lib/api/apiClient.ts'
import type { Program, ProgramConfirmResponse, TodayResponse } from '../../../../src/lib/api/contractTypes.ts'
import { server } from '../../../support/server.ts'
import { listMockCrews } from '../../../../src/mocks/state.ts'
import { createMockHandlers, MOCK_ORGANIZER_TOKEN, resetMockState } from '../../../../src/mocks/handlers/index.ts'

const [seriesCrew, programCrew] = listMockCrews()
const NEW_SLUG = 'pemira-2026-ulang'

function md(name = 'jadwal-tahapan.md', text = '# Jadwal tahapan', type = 'text/markdown'): File {
  return new File([text], name, { type })
}

function uploadForm(files: File[], fields: Record<string, string> = { slug: NEW_SLUG, timezone: 'Asia/Makassar' }): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.append(name, value)
  for (const file of files) form.append('file', file, file.name)
  return form
}

function upload(form: FormData, baseUrl = programCrew.defaultBaseUrl, token: string | null = MOCK_ORGANIZER_TOKEN) {
  return apiRequest<Program>({ baseUrl, path: '/programs', method: 'POST', locale: 'id', organizerToken: token, form })
}

function postJson<T>(path: string, json: unknown) {
  return apiRequest<T>({
    baseUrl: programCrew.defaultBaseUrl,
    path,
    method: 'POST',
    locale: 'id',
    organizerToken: MOCK_ORGANIZER_TOKEN,
    json,
  })
}

function today(slug: string) {
  return apiRequest<TodayResponse>({ baseUrl: programCrew.defaultBaseUrl, path: `/events/${slug}/today`, locale: 'id' })
}

async function apiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('expected the request to fail')
}

function finalResult(program: Program) {
  return program.phases.flatMap((p) => p.sessions).find((s) => s.id === 's_14')
}

beforeEach(() => {
  resetMockState()
  server.use(...createMockHandlers())
})

describe('POST /programs', () => {
  it('merges two files into draft revision 1, which stays off the public pages', async () => {
    const draft = await upload(uploadForm([md(), new File(['jpeg'], 'rundown.jpg', { type: 'image/jpeg' })]))
    expect(draft).toMatchObject({
      slug: NEW_SLUG,
      title: 'Pemilihan Raya Mahasiswa ITNR 2026',
      timezone: 'Asia/Makassar',
      status: 'draft',
      revision: 1,
      warnings: [
        { code: 'min_minutes_defaulted', path: 'phases[*].sessions[*]' },
        { code: 'source_conflict', path: 'phases[4].sessions[0]' },
      ],
    })
    expect(draft.phases).toHaveLength(10)
    expect(finalResult(draft)).toMatchObject({ start: '2026-12-18T14:00:00+08:00', end: '2026-12-18T15:00:00+08:00' })

    const hidden = await apiError(today(NEW_SLUG))
    expect([hidden.status, hidden.code]).toEqual([404, 'not_found'])
    const notConfirmed = await apiError(postJson(`/events/${NEW_SLUG}/delay`, { minutes: 10 }))
    expect(notConfirmed.code).toBe('program_not_confirmed')
  })

  it('applies the title field, defaults the timezone and infers a missing .md type', async () => {
    const draft = await upload(uploadForm([md('catatan.md', '# Catatan', '')], { slug: NEW_SLUG, title: 'Pemira Ulang' }))
    expect(draft.title).toBe('Pemira Ulang')
    expect(draft.warnings).toEqual([
      { code: 'min_minutes_defaulted', path: 'phases[*].sessions[*]' },
      { code: 'timezone_defaulted', path: 'phases[*].sessions[*]' },
    ])
  })

  it('returns the upload errors of the contract', async () => {
    const none = await apiError(upload(uploadForm([])))
    expect([none.status, none.code]).toEqual([422, 'file_required'])

    const many = await apiError(upload(uploadForm(Array.from({ length: 6 }, (_, i) => md(`f${i}.md`)))))
    expect([many.status, many.code, many.details]).toEqual([422, 'too_many_files', { max: 5 }])

    const gif = await apiError(upload(uploadForm([md(), new File(['GIF'], 'poster.gif', { type: 'image/gif' })])))
    expect([gif.status, gif.code]).toEqual([415, 'file_type_unsupported'])
    expect(gif.details).toEqual({
      part_index: 1,
      accepted: ['image/jpeg', 'image/png', 'application/pdf', 'text/plain', 'text/markdown'],
    })

    const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'scan.pdf', { type: 'application/pdf' })
    const large = await apiError(upload(uploadForm([big])))
    expect([large.status, large.code, large.details]).toEqual([413, 'file_too_large', { part_index: 0, max_bytes: 10485760 }])

    const empty = await apiError(upload(uploadForm([md('kosong.md', '')])))
    expect([empty.status, empty.code, empty.details]).toEqual([422, 'parse_failed', { stage: 'plan' }])

    const taken = await apiError(upload(uploadForm([md()], { slug: 'pemira-2026' })))
    expect([taken.status, taken.code, taken.details]).toEqual([409, 'slug_taken', { slug: 'pemira-2026' }])

    const badSlug = await apiError(upload(uploadForm([md()], { slug: 'Pemira 2026', extra: 'x' })))
    expect(badSlug.details).toEqual({
      fields: [
        { path: 'extra', code: 'unknown_field' },
        { path: 'slug', code: 'invalid' },
      ],
    })

    const wrongKind = await apiError(upload(uploadForm([md()]), seriesCrew.defaultBaseUrl))
    expect([wrongKind.status, wrongKind.code, wrongKind.details]).toEqual([409, 'kind_not_supported', { kind: 'series' }])

    const noToken = await apiError(upload(uploadForm([md()]), programCrew.defaultBaseUrl, null))
    expect([noToken.status, noToken.code]).toEqual([401, 'organizer_token_required'])
  })
})

describe('correction and confirm', () => {
  it('corrects, rejects a stale revision, confirms and publishes the timeline', async () => {
    await upload(uploadForm([md()]))

    const corrected = await postJson<Program>(`/programs/${NEW_SLUG}/draft`, {
      correction: 'Penetapan hasil akhir dimajukan jadi pukul 10:00–11:00.',
    })
    expect(corrected.revision).toBe(2)
    expect(finalResult(corrected)).toMatchObject({ start: '2026-12-18T10:00:00+08:00', end: '2026-12-18T11:00:00+08:00' })

    const unclear = await apiError(postJson(`/programs/${NEW_SLUG}/draft`, { correction: 'Tolong dicek lagi ya.' }))
    expect([unclear.status, unclear.code, unclear.details]).toEqual([422, 'parse_failed', { stage: 'correction' }])

    const stale = await apiError(postJson(`/programs/${NEW_SLUG}/confirm`, { revision: 1 }))
    expect([stale.status, stale.code, stale.details]).toEqual([409, 'revision_mismatch', { current_revision: 2 }])

    const confirmed = await postJson<ProgramConfirmResponse>(`/programs/${NEW_SLUG}/confirm`, { revision: 2 })
    expect(confirmed).toEqual({ slug: NEW_SLUG, status: 'confirmed', revision: 2, reminders_scheduled: 28 })

    const live = await today(NEW_SLUG)
    expect(live.status).toBe('live')
    expect(live.sessions.map((s) => s.id)).toEqual(['s_1', 's_2', 's_3', 's_4', 's_5', 's_6', 's_7', 's_8', 's_9', 's_10'])

    const again = await apiError(postJson(`/programs/${NEW_SLUG}/confirm`, { revision: 2 }))
    expect([again.status, again.code]).toEqual([409, 'program_already_confirmed'])
    const late = await apiError(postJson(`/programs/${NEW_SLUG}/draft`, { correction: 'Jeda jadi 14:15–14:30.' }))
    expect(late.code).toBe('program_already_confirmed')
  })

  it('validates the bodies and answers not_found for an unknown program', async () => {
    const invalid = await apiError(postJson('/programs/pemira-2026/confirm', { revision: '2' }))
    expect(invalid.details).toEqual({ fields: [{ path: 'revision', code: 'invalid' }] })

    const tooLong = await apiError(postJson('/programs/pemira-2026/draft', { correction: 'x'.repeat(2001) }))
    expect(tooLong.details).toEqual({ fields: [{ path: 'correction', code: 'too_long' }] })

    const missing = await apiError(postJson('/programs/tidak-ada/confirm', { revision: 1 }))
    expect([missing.status, missing.details]).toEqual([404, { resource: 'program' }])
  })
})
