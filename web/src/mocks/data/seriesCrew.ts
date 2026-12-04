// Seed of the sample series crew (apps/study-crew, samples/study/).
//
// Payloads follow the `kelas-web-dasar` examples in docs/api.md: the series
// after meeting 5 moved from 6 to 7 Feb 2027, and the mentor roster. The mock
// clock starts during meeting 2 (Saturday 16 Jan 2027, 09:20 WITA), so the
// public page shows a live timeline and the delay panel has sessions to plan.
//
// The crew name below is payload data, as returned by `GET /crew`. No handler
// branches on it.

import type { CrewConfig, ReminderSpec, ResolvedAgendaItem, RosterResponse, Series } from '../../lib/api/contractTypes.ts'
import type { MockCrewSeed, MockEvent } from '../state.ts'
import { addMinutes } from '../time.ts'
import type { MockSession } from '../timeline.ts'

const OFFSET = '+08:00'
const SLUG = 'kelas-web-dasar'
const TITLE = 'Kelas Web Dasar'
const LOCATION = 'Ruang Lab Komputer 2, Gedung C lantai 2, ITNR'

function crewConfig(): CrewConfig {
  return {
    name: 'study-crew',
    displayName: 'Study Crew',
    kind: 'series',
    default_locale: 'id',
    locales: ['id', 'en'],
    roles: ['herald', 'timekeeper', 'concierge', 'promoter', 'archivist', 'roster'],
    plugins: [
      { id: 'roster', config: { role: 'mentor' } },
      { id: 'homework', config: {} },
    ],
  }
}

function agenda(): ResolvedAgendaItem[] {
  return [
    { title: 'Check-in dan setup laptop', minutes: 15, min_minutes: 10 },
    { title: 'Review PR minggu lalu', minutes: 15, min_minutes: 10 },
    { title: 'Materi', minutes: 45, min_minutes: 35 },
    { title: 'Istirahat', minutes: 15, min_minutes: 10 },
    { title: 'Hands-on dengan mentor', minutes: 45, min_minutes: 35 },
    { title: 'Penjelasan PR dan penutup', minutes: 15, min_minutes: 10 },
  ]
}

function occurrence(date: string, movedFrom: string | null = null) {
  return {
    date,
    start: `${date}T09:00:00${OFFSET}`,
    end: `${date}T11:30:00${OFFSET}`,
    moved_from: movedFrom,
  }
}

function series(): Series {
  return {
    slug: SLUG,
    title: TITLE,
    timezone: 'Asia/Makassar',
    location: LOCATION,
    recurrence: {
      freq: 'weekly',
      interval: 1,
      weekdays: ['sat'],
      start_date: '2027-01-09',
      until: null,
      count: 6,
    },
    start_time: '09:00',
    agenda: agenda(),
    exceptions: [{ date: '2027-02-06', action: 'move', to: `2027-02-07T09:00:00${OFFSET}` }],
    occurrences: [
      occurrence('2027-01-09'),
      occurrence('2027-01-16'),
      occurrence('2027-01-23'),
      occurrence('2027-01-30'),
      occurrence('2027-02-07', '2027-02-06'),
      occurrence('2027-02-13'),
    ],
    occurrence_count: 6,
  }
}

function roster(): RosterResponse {
  return {
    role: 'mentor',
    members: [
      { id: 'm-putu', name: 'Putu Ardana', unavailable: ['2027-01-23'] },
      { id: 'm-made', name: 'Made Wulandari', unavailable: [] },
      { id: 'm-rizky', name: 'Rizky Saputra', unavailable: ['2027-02-07'] },
      { id: 'm-nadia', name: 'Nadia Kirana', unavailable: ['2027-01-09'] },
    ],
    assignments: [
      { date: '2027-01-09', member_id: 'm-putu', swapped: false },
      { date: '2027-01-16', member_id: 'm-made', swapped: false },
      { date: '2027-01-23', member_id: 'm-rizky', swapped: false },
      { date: '2027-01-30', member_id: 'm-nadia', swapped: false },
      { date: '2027-02-07', member_id: 'm-putu', swapped: false },
      { date: '2027-02-13', member_id: 'm-made', swapped: false },
    ],
    counts: { 'm-putu': 2, 'm-made': 2, 'm-rizky': 1, 'm-nadia': 1 },
    balanced: true,
  }
}

/** Agenda items of one occurrence as today's sessions, with ids `a_0`, `a_1`, … */
function occurrenceSessions(date: string): MockSession[] {
  let start = `${date}T09:00:00${OFFSET}`
  return agenda().map((item, index) => {
    const end = addMinutes(start, item.minutes, OFFSET)
    const session = { id: `a_${index}`, title: item.title, start, end, location: LOCATION, min_minutes: item.min_minutes }
    start = end
    return session
  })
}

function event(): MockEvent {
  return {
    slug: SLUG,
    title: TITLE,
    timezone: 'Asia/Makassar',
    utcOffset: OFFSET,
    timezoneLabel: 'WITA',
    noticeSubject: { id: 'Kelas', en: 'The class' },
    published: true,
    clockStart: `2027-01-16T09:20:00${OFFSET}`,
    sessions: occurrenceSessions('2027-01-16'),
    delay: null,
    nextDate: '2027-01-23',
    // The series reminders fire a day and an hour before the occurrence, not per session.
    sessionReminderLeadMinutes: null,
    announcements: [
      {
        id: 'an_5d1f8e2a',
        kind: 'notice',
        template: 'occurrence_moved',
        text: {
          id: 'Pertemuan Sabtu, 6 Feb 2027 dipindah ke Minggu, 7 Feb 2027, 09:00–11:30 WITA.',
          en: 'The meeting on Saturday, 6 Feb 2027 moves to Sunday, 7 Feb 2027, 09:00–11:30 WITA.',
        },
        sent_at: `2027-01-12T10:00:00${OFFSET}`,
      },
      {
        id: 'an_71c3d0b4',
        kind: 'reminder',
        template: 'reminder_day_before',
        text: {
          id: `Besok: ${TITLE}, Sabtu 16 Jan 2027, 09:00 WITA di ${LOCATION}.`,
          en: `Tomorrow: ${TITLE}, Saturday 16 Jan 2027, 09:00 WITA at ${LOCATION}.`,
        },
        sent_at: `2027-01-15T09:00:00${OFFSET}`,
      },
      {
        id: 'an_a84f2e96',
        kind: 'reminder',
        template: 'reminder_hour_before',
        text: {
          id: `Satu jam lagi: ${TITLE} dimulai pukul 09:00 WITA.`,
          en: `In one hour: ${TITLE} starts at 09:00 WITA.`,
        },
        sent_at: `2027-01-16T08:00:00${OFFSET}`,
      },
    ],
    timelineVersion: 0,
    pendingDelay: null,
  }
}

/** `reminders` from apps/study-crew/crew.yaml. */
function reminders(): ReminderSpec[] {
  return [
    { template: 'reminder_day_before', before_minutes: 1440 },
    { template: 'reminder_hour_before', before_minutes: 60 },
  ]
}

export function createSeriesCrewSeed(): MockCrewSeed {
  return {
    defaultBaseUrl: 'http://localhost:8000',
    crew: crewConfig(),
    timezone: 'Asia/Makassar',
    timeline: { unit: 5, compressMin: 0.5 },
    defaultReminders: reminders(),
    templates: [
      'reminder_day_before',
      'reminder_hour_before',
      'occurrence_moved',
      'occurrence_skipped',
      'delay_notice',
    ],
    neutral: false,
    faq: [
      {
        id: 'faq_parkir',
        match: [['parkir'], ['parking']],
        answer: 'Motor di parkiran Gedung C, gratis. Mobil di halaman depan kampus.',
        locale: 'id',
      },
    ],
    documents: [
      {
        match: [['install'], ['instal']],
        answer: {
          id: 'Sebelum pertemuan 1, install browser Chrome atau Firefox, VS Code, dan Node.js versi 20 atau lebih baru.',
          en: 'Before meeting 1, install Chrome or Firefox, VS Code, and Node.js 20 or newer.',
        },
        document: 'Info Teknis Kelas Web Dasar',
        section: 'Yang perlu dibawa',
        quote: 'Sudah install sebelum pertemuan 1: browser Chrome atau Firefox, VS Code, dan Node.js versi 20 atau lebih baru.',
      },
      {
        match: [['wifi']],
        answer: {
          id: 'Ada. Nama jaringannya "ITNR-Lab", dan password diumumkan saat check-in.',
          en: 'Yes. The network is "ITNR-Lab", and the password is announced at check-in.',
        },
        document: 'Info Teknis Kelas Web Dasar',
        section: 'WiFi',
        quote: 'Nama jaringan: "ITNR-Lab". Password diumumkan saat check-in.',
      },
      {
        match: [['sertifikat'], ['certificate']],
        answer: {
          id: 'Ya, jika hadir paling sedikit 5 dari 6 pertemuan dan mengumpulkan mini project.',
          en: 'Yes, if you attend at least 5 of the 6 meetings and submit the mini project.',
        },
        document: 'Silabus Kelas Web Dasar · Komunitas Developer Nusantara Raya',
        section: 'Sertifikat',
        quote:
          'Peserta yang hadir paling sedikit 5 dari 6 pertemuan dan mengumpulkan mini project mendapat e-sertifikat',
      },
      {
        match: [['rekaman'], ['recording']],
        answer: {
          id: 'Tidak ada rekaman, tapi materi bisa dipelajari dari repo kelas.',
          en: 'There is no recording, but the material is in the class repository.',
        },
        document: 'Info Teknis Kelas Web Dasar',
        section: 'Kalau berhalangan hadir',
        quote: 'Rekaman tidak tersedia, tapi materi bisa dipelajari dari repo kelas.',
      },
    ],
    events: [event()],
    questions: [
      {
        id: 'q_Lp3vX9cN2mRt7Kw5Yb8d',
        q: 'Boleh bawa teman yang belum daftar?',
        status: 'pending',
        answer: null,
        locale: 'id',
        asked_at: `2027-01-14T20:15:00${OFFSET}`,
        answered_at: null,
        faq_id: null,
        eventSlug: SLUG,
      },
    ],
    series: [series()],
    seriesReminders: { [SLUG]: reminders() },
    rosters: { [SLUG]: roster() },
    programs: [],
    programAgent: null,
  }
}
