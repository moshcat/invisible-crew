// Seed of the sample program crew (apps/campus-election-crew, samples/campus-election/).
//
// Payloads follow the `pemira-2026` examples in docs/api.md. The program is
// seeded as confirmed revision 2 (the draft example after the correction), so
// its public pages work. An upload (`POST /programs`) under another slug
// returns draft revision 1 from the stand-in agent below, so the full
// upload, correction and confirm flow can be shown too.
// The mock clock starts on debate day at 14:25 WITA,
// right after the break, which is the moment of the contract's delay example:
// a 15-minute delay preview returns exactly the contract's `shift` and
// `compress` plans.
//
// The crew name below is payload data, as returned by `GET /crew`. No handler
// branches on it.

import type { CrewConfig, DraftWarning, Program, ProgramPhase, ProgramSession } from '../../lib/api/contractTypes.ts'
import type { MockCrewSeed, MockEvent, MockProgramAgent } from '../state.ts'
import { localDate } from '../time.ts'

const OFFSET = '+08:00'
const SLUG = 'pemira-2026'
const TITLE = 'Pemilihan Raya Mahasiswa ITNR 2026'
const AULA = 'Aula Gedung B lt. 3'
const DEBATE_DATE = '2026-12-10'

function crewConfig(): CrewConfig {
  return {
    name: 'campus-election-crew',
    displayName: 'Campus Election Crew',
    kind: 'program',
    default_locale: 'id',
    locales: ['id', 'en'],
    roles: ['herald', 'timekeeper', 'concierge', 'archivist'],
    plugins: [
      { id: 'phases', config: {} },
      { id: 'molor', config: {} },
      { id: 'handover', config: {} },
    ],
  }
}

function session(
  id: string,
  title: string,
  date: string,
  start: string,
  end: string,
  minMinutes: number,
  location: string = AULA,
): ProgramSession {
  return {
    id,
    title,
    start: `${date}T${start}:00${OFFSET}`,
    end: `${date}T${end}:00${OFFSET}`,
    min_minutes: minMinutes,
    location,
  }
}

function warnings(): DraftWarning[] {
  return [
    { code: 'min_minutes_defaulted', path: 'phases[*].sessions[*]' },
    { code: 'source_conflict', path: 'phases[4].sessions[0]' },
  ]
}

function program(): Program {
  return {
    slug: SLUG,
    title: TITLE,
    timezone: 'Asia/Makassar',
    status: 'confirmed',
    revision: 2,
    // Revision 2: the final result was moved to 10:00–11:00 by the correction example.
    phases: phases('10:00', '11:00'),
    warnings: warnings(),
  }
}

/**
 * What the stand-in agent reads from `jadwal-tahapan.md` plus `rundown.jpg`:
 * draft revision 1 of docs/api.md, where the final result is at 14:00–15:00.
 * `source_conflict` only appears when two or more files are merged.
 */
function programAgent(): MockProgramAgent {
  const [defaulted, conflict] = warnings()
  return { title: TITLE, phases: phases('14:00', '15:00'), warnings: [defaulted], mergeWarnings: [conflict] }
}

/** The phases of `pemira-2026`; `resultStart`/`resultEnd` set the final result session. */
function phases(resultStart: string, resultEnd: string): ProgramPhase[] {
  const d = DEBATE_DATE
  return [
    { id: 'ph_1', title: 'Pendaftaran bakal calon', start_date: '2026-11-16', end_date: '2026-11-20', sessions: [] },
    { id: 'ph_2', title: 'Verifikasi berkas', start_date: '2026-11-23', end_date: '2026-11-25', sessions: [] },
    {
      id: 'ph_3',
      title: 'Penetapan calon dan pengundian nomor urut',
      start_date: '2026-11-26',
      end_date: '2026-11-26',
      sessions: [session('s_11', 'Penetapan calon dan pengundian nomor urut', '2026-11-26', '15:00', '17:00', 90)],
    },
    { id: 'ph_4', title: 'Masa kampanye', start_date: '2026-11-30', end_date: '2026-12-13', sessions: [] },
    {
      id: 'ph_5',
      title: 'Debat terbuka calon',
      start_date: d,
      end_date: d,
      sessions: [
        session('s_1', 'Registrasi dan check-in audiens', d, '12:30', '13:00', 25),
        session('s_2', 'Pembukaan oleh MC', d, '13:00', '13:10', 10),
        session('s_3', 'Sambutan Ketua KPUM', d, '13:10', '13:20', 10),
        session('s_4', 'Penyampaian visi dan misi', d, '13:20', '13:35', 15),
        session('s_5', 'Segmen 1: pertanyaan panelis', d, '13:35', '14:15', 30),
        session('s_6', 'Jeda', d, '14:15', '14:25', 10),
        session('s_7', 'Segmen 2: tanya jawab antarpasangan calon', d, '14:25', '14:55', 25),
        session('s_8', 'Segmen 3: pertanyaan audiens', d, '14:55', '15:30', 30),
        session('s_9', 'Pernyataan penutup', d, '15:30', '15:40', 10),
        session('s_10', 'Penutupan dan foto bersama', d, '15:40', '16:00', 15),
      ],
    },
    { id: 'ph_6', title: 'Masa tenang', start_date: '2026-12-14', end_date: '2026-12-14', sessions: [] },
    {
      id: 'ph_7',
      title: 'Pemungutan suara',
      start_date: '2026-12-15',
      end_date: '2026-12-15',
      sessions: [
        session('s_12', 'Pemungutan suara', '2026-12-15', '08:00', '16:00', 360, 'TPS Lobi Gedung A dan Gedung C'),
      ],
    },
    {
      id: 'ph_8',
      title: 'Penghitungan suara',
      start_date: '2026-12-15',
      end_date: '2026-12-15',
      sessions: [
        session('s_13', 'Penghitungan suara', '2026-12-15', '16:30', '19:00', 115, 'Aula Gedung B lt. 3 (terbuka)'),
      ],
    },
    { id: 'ph_9', title: 'Masa sanggah', start_date: '2026-12-16', end_date: '2026-12-17', sessions: [] },
    {
      id: 'ph_10',
      title: 'Penetapan hasil akhir',
      start_date: '2026-12-18',
      end_date: '2026-12-18',
      sessions: [session('s_14', 'Penetapan hasil akhir', '2026-12-18', resultStart, resultEnd, 45)],
    },
  ]
}

function event(source: Program): MockEvent {
  const sessions = source.phases
    .flatMap((phase) => phase.sessions)
    .filter((s) => localDate(s.start) === DEBATE_DATE)
    .map((s) => ({ ...s }))

  return {
    slug: SLUG,
    title: TITLE,
    timezone: 'Asia/Makassar',
    utcOffset: OFFSET,
    timezoneLabel: 'WITA',
    noticeSubject: { id: 'Debat', en: 'The debate' },
    published: source.status === 'confirmed',
    clockStart: `${DEBATE_DATE}T14:25:00${OFFSET}`,
    sessions,
    delay: null,
    nextDate: '2026-12-15',
    // crew.yaml: reminder_session_start fires 15 minutes before each session.
    sessionReminderLeadMinutes: 15,
    announcements: [
      {
        id: 'an_4b8e2f10',
        kind: 'reminder',
        template: 'reminder_day_before',
        text: {
          id: `Besok: Debat terbuka calon, Kamis 10 Des 2026, 12:30 WITA di ${AULA}.`,
          en: `Tomorrow: Debat terbuka calon, Thursday 10 Dec 2026, 12:30 WITA at ${AULA}.`,
        },
        sent_at: `2026-12-09T12:30:00${OFFSET}`,
      },
      {
        id: 'an_e1d97c35',
        kind: 'reminder',
        template: 'reminder_session_start',
        text: {
          id: `15 menit lagi: Segmen 1: pertanyaan panelis, 13:35 WITA di ${AULA}.`,
          en: `In 15 minutes: Segmen 1: pertanyaan panelis, 13:35 WITA at ${AULA}.`,
        },
        sent_at: `${DEBATE_DATE}T13:20:00${OFFSET}`,
      },
      {
        id: 'an_3f6a0b82',
        kind: 'reminder',
        template: 'reminder_session_start',
        text: {
          id: `15 menit lagi: Segmen 2: tanya jawab antarpasangan calon, 14:25 WITA di ${AULA}.`,
          en: `In 15 minutes: Segmen 2: tanya jawab antarpasangan calon, 14:25 WITA at ${AULA}.`,
        },
        sent_at: `${DEBATE_DATE}T14:10:00${OFFSET}`,
      },
    ],
    timelineVersion: 0,
    pendingDelay: null,
  }
}

const PERATURAN = 'Peraturan KPUM Nomor 1 Tahun 2026 tentang Pemilihan Raya Mahasiswa'

export function createProgramCrewSeed(): MockCrewSeed {
  const pemira = program()
  return {
    defaultBaseUrl: 'http://localhost:8001',
    crew: crewConfig(),
    timezone: 'Asia/Makassar',
    timeline: { unit: 5, compressMin: 0.75 },
    defaultReminders: [
      { template: 'reminder_day_before', before_minutes: 1440 },
      { template: 'reminder_session_start', before_minutes: 15 },
    ],
    templates: ['reminder_day_before', 'reminder_session_start', 'delay_notice'],
    neutral: true,
    faq: [
      {
        id: 'faq_parkir_motor',
        match: [['parkir'], ['parking']],
        answer: 'Motor parkir di basement Gedung B, gratis.',
        locale: 'id',
      },
    ],
    documents: [
      {
        match: [['visi', 'misi'], ['vision', 'mission']],
        answer: {
          id: 'Setiap pasangan calon mendapat 7 menit untuk menyampaikan visi dan misi.',
          en: 'Each candidate pair gets 7 minutes to present their vision and mission.',
        },
        document: PERATURAN,
        section: 'Pasal 7 ayat (3) huruf a',
        quote: 'visi dan misi: 7 menit per pasangan calon;',
      },
      {
        match: [['audiens', 'bertanya'], ['audience', 'ask']],
        answer: {
          id: 'Tulis pertanyaan di formulir yang dibagikan saat check-in. Moderator memilih paling banyak 5 pertanyaan.',
          en: 'Write your question on the form handed out at check-in. The moderator picks at most 5 questions.',
        },
        document: PERATURAN,
        section: 'Pasal 7 ayat (4)',
        quote:
          'Audiens mengajukan pertanyaan secara tertulis melalui formulir yang dibagikan saat check-in. Moderator memilih paling banyak 5 pertanyaan.',
      },
      {
        match: [['ktm']],
        answer: {
          id: 'Bisa. Pakai KTM digital di aplikasi akademik atau surat keterangan aktif kuliah dari bagian akademik.',
          en: 'Yes. Use the digital student card in the academic app or a certificate of active enrollment from the academic office.',
        },
        document: PERATURAN,
        section: 'Pasal 3 ayat (3)',
        quote: 'Pemilih yang kehilangan KTM dapat memakai surat keterangan aktif kuliah dari bagian akademik.',
      },
      {
        match: [['tps'], ['polling', 'station']],
        answer: {
          id: 'Bisa. Pemilih dapat memberikan suara di TPS mana pun yang disediakan KPUM.',
          en: 'Yes. You can vote at any polling station (TPS) provided by KPUM.',
        },
        document: PERATURAN,
        section: 'Pasal 3 ayat (4)',
        quote: 'Pemilih dapat memberikan suara di TPS mana pun yang disediakan KPUM.',
      },
      {
        match: [['kampanye', 'perpustakaan'], ['campaign', 'library']],
        answer: {
          id: 'Tidak. Kampanye dilarang di perpustakaan.',
          en: 'No. Campaigning is not allowed in the library.',
        },
        document: PERATURAN,
        section: 'Pasal 5 ayat (2)',
        quote:
          'Kampanye dilarang dilakukan di dalam ruang kelas saat perkuliahan berlangsung, di laboratorium, dan di perpustakaan.',
      },
    ],
    events: [event(pemira)],
    questions: [
      {
        id: 'q_7Hk2mP9vQx4LtR8sWc3n',
        q: 'Ada sertifikat untuk audiens debat?',
        status: 'pending',
        answer: null,
        locale: 'id',
        asked_at: `2026-12-08T19:42:00${OFFSET}`,
        answered_at: null,
        faq_id: null,
        eventSlug: SLUG,
      },
      {
        id: 'q_Rt5bN1xKz8YwQm2Pv6Ld',
        q: 'Ada konsumsi saat debat?',
        status: 'pending',
        answer: null,
        locale: 'id',
        asked_at: `2026-12-08T18:05:00${OFFSET}`,
        answered_at: null,
        faq_id: null,
        eventSlug: SLUG,
      },
    ],
    series: [],
    seriesReminders: {},
    rosters: {},
    programs: [pemira],
    programAgent: programAgent(),
  }
}
