import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../../../src/lib/api/apiClient.ts'
import * as api from '../../../../src/lib/api/contractApi.ts'
import type { ApiContext } from '../../../../src/lib/api/contractApi.ts'
import { saveToken } from '../../../../src/lib/auth/tokenStore.ts'
import { server } from '../../../support/server.ts'
import { listMockCrews } from '../../../../src/mocks/state.ts'
import { createMockHandlers, MOCK_ORGANIZER_TOKEN, mockCrewBindings, resetMockState } from '../../../../src/mocks/handlers/index.ts'

const [seriesCrew, programCrew] = listMockCrews()
const series: ApiContext = { crew: seriesCrew.name, baseUrl: seriesCrew.defaultBaseUrl, locale: 'id' }
const program: ApiContext = { crew: programCrew.name, baseUrl: programCrew.defaultBaseUrl, locale: 'id' }

async function apiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('expected the request to fail')
}

beforeEach(() => {
  resetMockState()
  server.use(...createMockHandlers())
})

describe('mock crew bindings', () => {
  it('mounts each crew at its VITE_CREWS base URL and skips crews missing from the map', () => {
    const bindings = mockCrewBindings({ [seriesCrew.name]: 'https://series.test/api/' })
    expect(bindings).toEqual([{ crewName: seriesCrew.name, baseUrl: 'https://series.test/api' }])
  })

  it('serves one series crew and one program crew at separate base URLs', async () => {
    expect(series.baseUrl).not.toBe(program.baseUrl)
    expect((await api.getCrewConfig(series)).kind).toBe('series')
    expect((await api.getCrewConfig(program)).kind).toBe('program')
  })
})

describe('organizer token checks', () => {
  it('answers 401 without a token and 403 with a wrong one', async () => {
    const missing = await apiError(api.postDelayPreview(program, 'pemira-2026', { minutes: 15 }))
    expect([missing.status, missing.code]).toEqual([401, 'organizer_token_required'])

    saveToken(program.crew, 'wrong-token')
    const invalid = await apiError(api.getEventQuestions(program, 'pemira-2026'))
    expect([invalid.status, invalid.code]).toEqual([403, 'organizer_token_invalid'])
  })
})

describe('delay preview and apply', () => {
  it('returns the contract plans, then updates today and announcements', async () => {
    saveToken(program.crew, MOCK_ORGANIZER_TOKEN)
    const before = await api.getAnnouncements(program, 'pemira-2026')
    const since = before.announcements[0].sent_at

    const preview = await api.postDelayPreview(program, 'pemira-2026', { minutes: 15 })
    expect(preview.remaining.map((s) => s.id)).toEqual(['s_7', 's_8', 's_9', 's_10'])
    expect(preview.compress.ends_at).toBe('2026-12-10T16:00:00+08:00')
    expect(preview.shift.overrun_minutes).toBe(15)

    const applied = await api.postDelayApply(program, 'pemira-2026', { plan: 'compress' })
    expect(applied.applied).toMatchObject({ minutes: 15, plan: 'compress' })
    expect(applied.reminders_rescheduled).toBe(3)

    const today = await api.getToday(program, 'pemira-2026')
    expect(today.delay).toMatchObject({ minutes: 15, plan: 'compress' })
    expect(today.sessions.find((s) => s.id === 's_7')?.start).toBe('2026-12-10T14:40:00+08:00')

    const after = await api.getAnnouncements(program, 'pemira-2026', { since })
    expect(after.announcements.map((a) => a.id)).toEqual([applied.notice.announcement_id])

    const again = await apiError(api.postDelayApply(program, 'pemira-2026', { plan: 'shift' }))
    expect(again.code).toBe('no_pending_delay')
  })
})

describe('ask and forwarded questions', () => {
  it('answers from documents and refuses opinions on a neutral crew', async () => {
    expect(await api.postAsk(program, 'pemira-2026', { q: 'Berapa lama waktu visi misi di debat?' })).toEqual({
      answer: 'Setiap pasangan calon mendapat 7 menit untuk menyampaikan visi dan misi.',
      source: {
        kind: 'document',
        document: 'Peraturan KPUM Nomor 1 Tahun 2026 tentang Pemilihan Raya Mahasiswa',
        section: 'Pasal 7 ayat (3) huruf a',
        quote: 'visi dan misi: 7 menit per pasangan calon;',
      },
      locale: 'id',
    })
    expect(await api.postAsk(program, 'pemira-2026', { q: 'Paslon mana yang paling bagus programnya?' })).toEqual({
      refused: 'opinion_refused',
    })
  })

  it('forwards an uncovered question, shows the answer and reuses it as an FAQ', async () => {
    const q = 'Boleh bawa teman yang belum daftar?'
    const forwarded = (await api.postAsk(series, 'kelas-web-dasar', { q })) as { forwarded: true; question_id: string }
    expect(forwarded.forwarded).toBe(true)
    expect(await api.getQuestion(series, forwarded.question_id)).toEqual({
      id: forwarded.question_id,
      status: 'pending',
      answer: null,
    })

    saveToken(series.crew, MOCK_ORGANIZER_TOKEN)
    const answered = await api.postQuestionAnswer(series, forwarded.question_id, { answer: 'Boleh.', add_to_faq: true })
    expect(answered.faq_id).not.toBeNull()
    expect((await api.getQuestion(series, forwarded.question_id)).status).toBe('answered')

    const pending = await api.getEventQuestions(series, 'kelas-web-dasar', { status: 'pending' })
    expect(pending.questions.map((x) => x.id)).not.toContain(forwarded.question_id)
    expect(Object.keys(pending.questions[0]).sort()).toEqual(
      ['answer', 'answered_at', 'asked_at', 'faq_id', 'id', 'locale', 'q', 'status'],
    )

    expect(await api.postAsk(series, 'kelas-web-dasar', { q })).toMatchObject({
      answer: 'Boleh.',
      source: { kind: 'faq', faq_id: answered.faq_id },
    })

    const twice = await apiError(api.postQuestionAnswer(series, forwarded.question_id, { answer: 'x', add_to_faq: false }))
    expect(twice.code).toBe('question_already_answered')
  })

  it('resetMockState drops questions created during a test', async () => {
    const forwarded = (await api.postAsk(series, 'kelas-web-dasar', { q: 'Ada lomba?' })) as { question_id: string }
    resetMockState()
    const gone = await apiError(api.getQuestion(series, forwarded.question_id))
    expect([gone.status, gone.code]).toEqual([404, 'not_found'])
  })
})
