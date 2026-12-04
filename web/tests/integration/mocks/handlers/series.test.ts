import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../../../src/lib/api/apiClient.ts'
import * as api from '../../../../src/lib/api/contractApi.ts'
import type { ApiContext } from '../../../../src/lib/api/contractApi.ts'
import type { CreateSeriesRequest } from '../../../../src/lib/api/contractTypes.ts'
import { saveToken } from '../../../../src/lib/auth/tokenStore.ts'
import { server } from '../../../support/server.ts'
import { listMockCrews } from '../../../../src/mocks/state.ts'
import { createMockHandlers, MOCK_ORGANIZER_TOKEN, resetMockState } from '../../../../src/mocks/handlers/index.ts'

const [seriesCrew, programCrew] = listMockCrews()
const series: ApiContext = { crew: seriesCrew.name, baseUrl: seriesCrew.defaultBaseUrl, locale: 'id' }
const program: ApiContext = { crew: programCrew.name, baseUrl: programCrew.defaultBaseUrl, locale: 'id' }
const SLUG = 'kelas-web-dasar'
const WINDOW = { from: '2027-01-01', to: '2027-03-01' }

async function apiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('expected the request to fail')
}

/** The `POST /series` request of docs/api.md under another slug. */
function createRequest(overrides: Partial<CreateSeriesRequest> = {}): CreateSeriesRequest {
  return {
    slug: 'kelas-web-lanjut',
    title: 'Kelas Web Dasar',
    timezone: 'Asia/Makassar',
    location: 'Ruang Lab Komputer 2, Gedung C lantai 2, ITNR',
    recurrence: { freq: 'weekly', interval: 1, weekdays: ['sat'], start_date: '2027-01-09', until: null, count: 6 },
    start_time: '09:00',
    agenda: [
      { title: 'Check-in dan setup laptop', minutes: 15, min_minutes: 10 },
      { title: 'Review PR minggu lalu', minutes: 15, min_minutes: 10 },
      { title: 'Materi', minutes: 45, min_minutes: 35 },
      { title: 'Istirahat', minutes: 15, min_minutes: 10 },
      { title: 'Hands-on dengan mentor', minutes: 45, min_minutes: 35 },
      { title: 'Penjelasan PR dan penutup', minutes: 15, min_minutes: 10 },
    ],
    reminders: [
      { template: 'reminder_day_before', before_minutes: 1440 },
      { template: 'reminder_hour_before', before_minutes: 60 },
    ],
    confirm: false,
    ...overrides,
  }
}

beforeEach(() => {
  resetMockState()
  server.use(...createMockHandlers())
  saveToken(series.crew, MOCK_ORGANIZER_TOKEN)
})

describe('GET /series/{slug}', () => {
  it('returns the contract example for the window and defaults `from` to today', async () => {
    const body = await api.getSeries(series, SLUG, WINDOW)
    expect(body.occurrences.map((o) => [o.date, o.moved_from])).toEqual([
      ['2027-01-09', null],
      ['2027-01-16', null],
      ['2027-01-23', null],
      ['2027-01-30', null],
      ['2027-02-07', '2027-02-06'],
      ['2027-02-13', null],
    ])
    expect(body.occurrence_count).toBe(6)

    const fromToday = await api.getSeries(series, SLUG)
    expect(fromToday.occurrences[0].date).toBe('2027-01-16')
    expect(fromToday.occurrence_count).toBe(6)
  })

  it('answers kind_not_supported on a program crew and validation_failed for a reversed window', async () => {
    const wrongKind = await apiError(api.getSeries(program, 'pemira-2026'))
    expect([wrongKind.status, wrongKind.code, wrongKind.details]).toEqual([409, 'kind_not_supported', { kind: 'program' }])

    const reversed = await apiError(api.getSeries(series, SLUG, { from: '2027-02-01', to: '2027-01-01' }))
    expect(reversed.details).toEqual({ fields: [{ path: 'to', code: 'out_of_range' }] })

    const missing = await apiError(api.getSeries(series, 'tidak-ada'))
    expect([missing.status, missing.details]).toEqual([404, { resource: 'series' }])
  })
})

describe('POST /series', () => {
  it('previews without side effects, then confirms and serves the new series', async () => {
    const preview = await api.postSeries(series, createRequest())
    expect(preview.confirmed).toBe(false)
    expect(preview.series.occurrences).toHaveLength(6)
    expect(preview.series.occurrences[5]).toEqual({
      date: '2027-02-13',
      start: '2027-02-13T09:00:00+08:00',
      end: '2027-02-13T11:30:00+08:00',
      moved_from: null,
    })
    expect(preview).toMatchObject({
      reminders: [
        {
          template: 'reminder_day_before',
          send_at: '2027-01-08T09:00:00+08:00',
          occurrence_date: '2027-01-09',
          text: 'Besok: Kelas Web Dasar, Sabtu 9 Jan 2027, 09:00 WITA di Ruang Lab Komputer 2, Gedung C lantai 2, ITNR.',
        },
        {
          template: 'reminder_hour_before',
          send_at: '2027-01-09T08:00:00+08:00',
          occurrence_date: '2027-01-09',
          text: 'Satu jam lagi: Kelas Web Dasar dimulai pukul 09:00 WITA.',
        },
      ],
      reminder_count: 12,
    })
    expect((await apiError(api.getSeries(series, 'kelas-web-lanjut'))).code).toBe('not_found')

    const confirmed = await api.postSeries(series, createRequest({ confirm: true }))
    expect(confirmed).toEqual({ confirmed: true, series: preview.series, reminder_count: 12 })
    expect((await api.getSeries(series, 'kelas-web-lanjut', WINDOW)).occurrence_count).toBe(6)
    expect((await api.getToday(series, 'kelas-web-lanjut')).sessions.map((s) => s.id)).toEqual(
      ['a_0', 'a_1', 'a_2', 'a_3', 'a_4', 'a_5'],
    )
  })

  it('returns field errors, slug_taken and kind_not_supported', async () => {
    const invalid = await apiError(
      api.postSeries(series, {
        ...createRequest({
          recurrence: { freq: 'weekly', interval: 1, start_date: '2027-01-09', until: null, count: 0 },
          agenda: [{ title: 'Materi', minutes: 30, min_minutes: 45 }],
        }),
        extra: true,
      } as CreateSeriesRequest),
    )
    expect(invalid.status).toBe(422)
    expect(invalid.details).toEqual({
      fields: expect.arrayContaining([
        { path: 'extra', code: 'unknown_field' },
        { path: 'recurrence.weekdays', code: 'required' },
        { path: 'recurrence.count', code: 'out_of_range' },
        { path: 'agenda[0].min_minutes', code: 'out_of_range' },
      ]),
    })

    const taken = await apiError(api.postSeries(series, createRequest({ slug: SLUG })))
    expect([taken.status, taken.code, taken.details]).toEqual([409, 'slug_taken', { slug: SLUG }])

    saveToken(program.crew, MOCK_ORGANIZER_TOKEN)
    expect((await apiError(api.postSeries(program, createRequest()))).code).toBe('kind_not_supported')
  })
})

describe('POST /series/{slug}/exceptions', () => {
  it('rejects dates that are not occurrences or already carry an exception', async () => {
    const notOccurrence = await apiError(api.postSeriesException(series, SLUG, { date: '2027-02-07', action: 'skip', confirm: false }))
    expect([notOccurrence.status, notOccurrence.code, notOccurrence.details]).toEqual([
      422,
      'not_an_occurrence',
      { date: '2027-02-07' },
    ])

    const twice = await apiError(
      api.postSeriesException(series, SLUG, { date: '2027-02-06', action: 'move', to: '2027-02-07T09:00:00+08:00', confirm: false }),
    )
    expect([twice.status, twice.code, twice.details]).toEqual([409, 'exception_conflict', { date: '2027-02-06' }])

    const clash = await apiError(
      api.postSeriesException(series, SLUG, { date: '2027-01-30', action: 'move', to: '2027-01-23T09:00:00+08:00', confirm: false }),
    )
    expect(clash.details).toEqual({ date: '2027-01-30', conflicts_with: '2027-01-23' })
  })

  it('previews a move with the rendered notice and normalizes `to` to the series timezone', async () => {
    const preview = await api.postSeriesException(series, SLUG, {
      date: '2027-01-30',
      action: 'move',
      to: '2027-01-31T02:00:00Z',
      confirm: false,
    })
    expect(preview).toEqual({
      confirmed: false,
      exception: { date: '2027-01-30', action: 'move', to: '2027-01-31T10:00:00+08:00' },
      occurrence: {
        date: '2027-01-31',
        start: '2027-01-31T10:00:00+08:00',
        end: '2027-01-31T12:30:00+08:00',
        moved_from: '2027-01-30',
      },
      reminders_cancelled: 2,
      reminders_scheduled: 2,
      notice: {
        template: 'occurrence_moved',
        text: 'Pertemuan Sabtu, 30 Jan 2027 dipindah ke Minggu, 31 Jan 2027, 10:00–12:30 WITA.',
        announcement_id: null,
      },
    })
    expect((await api.getSeries(series, SLUG, WINDOW)).exceptions).toHaveLength(1)
  })

  it('confirms a skip: occurrences, announcements and roster change on the next request', async () => {
    const latest = (await api.getAnnouncements(series, SLUG)).announcements[0].sent_at
    const confirmed = await api.postSeriesException(series, SLUG, { date: '2027-02-13', action: 'skip', confirm: true })
    expect(confirmed).toMatchObject({
      confirmed: true,
      exception: { date: '2027-02-13', action: 'skip', to: null },
      occurrence: null,
      reminders_cancelled: 2,
      reminders_scheduled: 0,
      notice: { template: 'occurrence_skipped', text: 'Pertemuan Sabtu, 13 Feb 2027 ditiadakan.' },
    })
    const announcementId = confirmed.notice?.announcement_id
    expect(typeof announcementId).toBe('string')

    const after = await api.getSeries(series, SLUG, WINDOW)
    expect(after.occurrence_count).toBe(5)
    expect(after.occurrences.map((o) => o.date)).not.toContain('2027-02-13')

    const announcements = await api.getAnnouncements(series, SLUG, { since: latest })
    expect(announcements.announcements.map((a) => [a.id, a.template])).toEqual([[announcementId, 'occurrence_skipped']])

    const roster = await api.getRoster(series, SLUG, WINDOW)
    expect(roster.assignments.map((a) => a.date)).not.toContain('2027-02-13')
    expect(roster.counts).toEqual({ 'm-putu': 2, 'm-made': 1, 'm-rizky': 1, 'm-nadia': 1 })
  })
})

describe('roster', () => {
  it('returns the contract roster and the contract swap result', async () => {
    const roster = await api.getRoster(series, SLUG, WINDOW)
    expect(roster.role).toBe('mentor')
    expect(roster.assignments.map((a) => a.member_id)).toEqual(['m-putu', 'm-made', 'm-rizky', 'm-nadia', 'm-putu', 'm-made'])
    expect(roster.counts).toEqual({ 'm-putu': 2, 'm-made': 2, 'm-rizky': 1, 'm-nadia': 1 })
    expect(roster.balanced).toBe(true)

    expect(await api.postRosterSwap(series, SLUG, { dates: ['2027-01-16', '2027-01-30'] })).toEqual({
      assignments: [
        { date: '2027-01-16', member_id: 'm-nadia', swapped: true },
        { date: '2027-01-30', member_id: 'm-made', swapped: true },
      ],
      counts: { 'm-putu': 2, 'm-made': 2, 'm-rizky': 1, 'm-nadia': 1 },
      balanced: true,
    })
    const after = await api.getRoster(series, SLUG, WINDOW)
    expect(after.assignments.find((a) => a.date === '2027-01-16')).toEqual({
      date: '2027-01-16',
      member_id: 'm-nadia',
      swapped: true,
    })
  })

  it('rejects unavailable members, invalid swaps and empty rosters', async () => {
    const unavailable = await apiError(api.postRosterSwap(series, SLUG, { dates: ['2027-01-23', '2027-02-07'] }))
    expect([unavailable.status, unavailable.code, unavailable.details]).toEqual([
      422,
      'member_unavailable',
      { member_id: 'm-putu', date: '2027-01-23' },
    ])

    const past = await apiError(api.postRosterSwap(series, SLUG, { dates: ['2027-01-09', '2027-01-16'] }))
    expect([past.code, past.details]).toEqual(['swap_invalid', { dates: ['2027-01-09', '2027-01-16'] }])

    await api.postSeries(series, createRequest({ confirm: true }))
    const empty = await api.getRoster(series, 'kelas-web-lanjut')
    expect(empty).toEqual({ role: 'mentor', members: [], assignments: [], counts: {}, balanced: true })
    const swapEmpty = await apiError(api.postRosterSwap(series, 'kelas-web-lanjut', { dates: ['2027-01-16', '2027-01-23'] }))
    expect([swapEmpty.status, swapEmpty.code]).toEqual([409, 'roster_empty'])
  })

  it('sets members, keeps past assignments and recomputes from today', async () => {
    const duplicate = await apiError(
      api.postRoster(series, SLUG, {
        role: 'mentor',
        members: [
          { id: 'm-made', name: 'Made Wulandari' },
          { id: 'm-made', name: 'Made lagi' },
        ],
      }),
    )
    expect(duplicate.details).toEqual({ fields: [{ path: 'members[1].id', code: 'invalid' }] })

    const updated = await api.postRoster(series, SLUG, {
      role: 'mentor',
      members: [
        { id: 'm-made', name: 'Made Wulandari' },
        { id: 'm-nadia', name: 'Nadia Kirana', unavailable: ['2027-01-23', '2027-01-09', '2027-01-23'] },
      ],
    })
    expect(updated.members[1].unavailable).toEqual(['2027-01-09', '2027-01-23'])
    expect(updated.assignments.map((a) => [a.date, a.member_id])).toEqual([
      ['2027-01-16', 'm-made'],
      ['2027-01-23', 'm-made'],
      ['2027-01-30', 'm-nadia'],
      ['2027-02-07', 'm-nadia'],
      ['2027-02-13', 'm-made'],
    ])
    expect(updated.counts).toEqual({ 'm-made': 3, 'm-nadia': 2 })

    const full = await api.getRoster(series, SLUG, WINDOW)
    expect(full.assignments[0]).toEqual({ date: '2027-01-09', member_id: 'm-putu', swapped: false })
  })
})
