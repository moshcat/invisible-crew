// TypeScript types for the HTTP contract in docs/api.md.
// Field names, nullability and literal unions match the contract exactly.
// When docs/api.md changes, update this file in the same change.

// ---------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------

/** Supported UI and content locales. */
export type Locale = 'id' | 'en'

/** ISO 8601 datetime with offset, e.g. `2027-01-09T09:00:00+08:00`. */
export type IsoDateTime = string

/** Date as `YYYY-MM-DD` in the event's timezone. */
export type IsoDate = string

/** Local wall-clock time as `HH:MM` (24 h). */
export type WallTime = string

export type CrewKind = 'series' | 'program'

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Error codes from the contract error table. */
export type ContractErrorCode =
  | 'validation_failed'
  | 'organizer_token_required'
  | 'organizer_token_invalid'
  | 'not_found'
  | 'kind_not_supported'
  | 'slug_taken'
  | 'not_an_occurrence'
  | 'exception_conflict'
  | 'file_required'
  | 'too_many_files'
  | 'file_type_unsupported'
  | 'file_too_large'
  | 'parse_failed'
  | 'agent_unavailable'
  | 'revision_mismatch'
  | 'program_already_confirmed'
  | 'program_not_confirmed'
  | 'no_event_today'
  | 'event_ended'
  | 'no_pending_delay'
  | 'delay_preview_stale'
  | 'checkin_code_invalid'
  | 'checkin_closed'
  | 'roster_empty'
  | 'swap_invalid'
  | 'member_unavailable'
  | 'question_already_answered'
  | 'promo_not_ready'
  | 'rate_limited'
  | 'internal_error'

/** Codes produced by the client itself, never by the backend. */
export type ClientErrorCode = 'network_error'

/** Refusal codes returned with status 200 by `POST /events/{slug}/ask`. */
export type RefusalCode = 'opinion_refused' | 'out_of_scope'

/** Field-level codes in `validation_failed` details. */
export type FieldErrorCode =
  | 'required'
  | 'invalid'
  | 'too_short'
  | 'too_long'
  | 'out_of_range'
  | 'unknown_field'

export type FieldError = {
  path: string
  code: FieldErrorCode
}

export type NotFoundResource =
  | 'series'
  | 'program'
  | 'event'
  | 'promo'
  | 'occurrence'
  | 'question'

/** `details` payloads per error code. Codes without details are omitted. */
export type ErrorDetailsByCode = {
  validation_failed: { fields: FieldError[] }
  not_found: { resource: NotFoundResource }
  kind_not_supported: { kind: CrewKind }
  slug_taken: { slug: string }
  not_an_occurrence: { date: IsoDate }
  exception_conflict: { date: IsoDate; conflicts_with?: IsoDate }
  too_many_files: { max: number }
  file_type_unsupported: { part_index: number; accepted: string[] }
  file_too_large: { part_index?: number; max_bytes: number }
  parse_failed: { stage: 'plan' | 'correction' }
  revision_mismatch: { current_revision: number }
  no_event_today: { next_date?: IsoDate }
  checkin_closed: { opens_at?: IsoDateTime }
  swap_invalid: { dates: IsoDate[] }
  member_unavailable: { member_id: string; date: IsoDate }
  promo_not_ready: { status: PromoStatus }
  rate_limited: { retry_after_seconds: number }
}

/** Body of every non-2xx response. */
export type ErrorBody = {
  error: {
    code: string
    details?: Record<string, unknown>
  }
}

// ---------------------------------------------------------------------------
// Crew
// ---------------------------------------------------------------------------

export type CrewPlugin = {
  id: string
  config: Record<string, unknown>
}

/** `GET /crew` response. */
export type CrewConfig = {
  name: string
  displayName: string
  kind: CrewKind
  default_locale: Locale
  locales: Locale[]
  roles: string[]
  plugins: CrewPlugin[]
}

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly'

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

export type Recurrence = {
  freq: RecurrenceFreq
  interval: number
  /** Required for `weekly`, forbidden otherwise. */
  weekdays?: Weekday[]
  start_date: IsoDate
  /** Exactly one of `until` and `count` is set. */
  until: IsoDate | null
  count: number | null
}

export type AgendaItem = {
  title: string
  minutes: number
  min_minutes?: number
}

/** Agenda item as returned by the backend (`min_minutes` always resolved). */
export type ResolvedAgendaItem = {
  title: string
  minutes: number
  min_minutes: number
}

export type ReminderSpec = {
  template: string
  before_minutes: number
}

export type Occurrence = {
  date: IsoDate
  start: IsoDateTime
  end: IsoDateTime
  moved_from: IsoDate | null
}

export type ExceptionAction = 'skip' | 'move'

export type SeriesException = {
  date: IsoDate
  action: ExceptionAction
  /** Set for `move`, `null` or absent for `skip`. */
  to?: IsoDateTime | null
}

export type NoticeTemplate =
  | 'occurrence_moved'
  | 'occurrence_skipped'
  | 'delay_notice'

export type Notice = {
  template: NoticeTemplate | (string & {})
  text: string
  /** `null` in a preview, because nothing has been announced yet. */
  announcement_id: string | null
}

/** `GET /series/{slug}` response, also embedded in `POST /series` responses. */
export type Series = {
  slug: string
  title: string
  timezone: string
  location: string
  recurrence: Recurrence
  start_time: WallTime
  agenda: ResolvedAgendaItem[]
  exceptions: SeriesException[]
  occurrences: Occurrence[]
  occurrence_count: number
}

/** `POST /series` request. */
export type CreateSeriesRequest = {
  slug: string
  title: string
  timezone: string
  location: string
  recurrence: Recurrence
  start_time: WallTime
  agenda: AgendaItem[]
  /** Omitted: crew defaults. Empty list: no reminders. */
  reminders?: ReminderSpec[]
  confirm: boolean
}

export type RenderedReminder = {
  template: string
  send_at: IsoDateTime
  occurrence_date: IsoDate
  text: string
}

/** `POST /series` response with `"confirm": false` (200). */
export type CreateSeriesPreviewResponse = {
  confirmed: false
  series: Series
  reminders: RenderedReminder[]
  reminder_count: number
}

/** `POST /series` response with `"confirm": true` (201). */
export type CreateSeriesConfirmedResponse = {
  confirmed: true
  series: Series
  reminder_count: number
}

export type CreateSeriesResponse =
  | CreateSeriesPreviewResponse
  | CreateSeriesConfirmedResponse

/** Query of `GET /series/{slug}` and `GET /series/{slug}/roster`. */
export type DateWindowQuery = {
  from?: IsoDate
  to?: IsoDate
}

/** `POST /series/{slug}/exceptions` request. */
export type SeriesExceptionRequest =
  | { date: IsoDate; action: 'move'; to: IsoDateTime; confirm: boolean }
  | { date: IsoDate; action: 'skip'; confirm: boolean }

/** `POST /series/{slug}/exceptions` response (200 preview, 201 confirmed). */
export type SeriesExceptionResponse = {
  confirmed: boolean
  exception: SeriesException
  /** `null` for `skip`. */
  occurrence: Occurrence | null
  reminders_cancelled: number
  reminders_scheduled: number
  /** `null` when the crew has no matching template. */
  notice: Notice | null
}

// ---------------------------------------------------------------------------
// Programs
// ---------------------------------------------------------------------------

export type ProgramStatus = 'draft' | 'confirmed'

export type ProgramSession = {
  id: string
  title: string
  start: IsoDateTime
  end: IsoDateTime
  min_minutes: number
  location: string
}

export type ProgramPhase = {
  id: string
  title: string
  start_date: IsoDate
  end_date: IsoDate
  sessions: ProgramSession[]
}

export type DraftWarningCode =
  | 'min_minutes_defaulted'
  | 'timezone_defaulted'
  | 'date_inferred'
  | 'low_confidence'
  | 'source_conflict'

export type DraftWarning = {
  /** Known codes are listed in `DraftWarningCode`; others may appear. */
  code: DraftWarningCode | (string & {})
  /** Points into `phases`, `[*]` means all items. */
  path: string
}

/** `Program` shape: `POST /programs` (201) and `POST /programs/{slug}/draft` (200). */
export type Program = {
  slug: string
  title: string
  timezone: string
  status: ProgramStatus
  revision: number
  phases: ProgramPhase[]
  warnings: DraftWarning[]
}

/** Accepted MIME types for `POST /programs` `file` parts. */
export type ProgramFileType =
  | 'image/jpeg'
  | 'image/png'
  | 'application/pdf'
  | 'text/plain'
  | 'text/markdown'

/** Non-file fields of the `POST /programs` multipart body. */
export type UploadProgramFields = {
  slug: string
  title?: string
  timezone?: string
}

/** `POST /programs` request, sent as `multipart/form-data`. */
export type UploadProgramRequest = UploadProgramFields & {
  /** 1 to 5 files, each sent as one `file` part in this order. */
  files: File[]
}

/** `POST /programs/{slug}/draft` request. */
export type ProgramCorrectionRequest = {
  correction: string
}

/** `POST /programs/{slug}/confirm` request. */
export type ProgramConfirmRequest = {
  revision: number
}

/** `POST /programs/{slug}/confirm` response. */
export type ProgramConfirmResponse = {
  slug: string
  status: 'confirmed'
  revision: number
  reminders_scheduled: number
}

// ---------------------------------------------------------------------------
// Live timeline and delays
// ---------------------------------------------------------------------------

export type SessionState = 'done' | 'live' | 'upcoming'

export type TodayStatus = 'none' | 'upcoming' | 'live' | 'ended'

export type DelayPlanName = 'shift' | 'compress'

export type TodaySession = {
  id: string
  title: string
  start: IsoDateTime
  end: IsoDateTime
  location: string
  state: SessionState
}

export type AppliedDelay = {
  minutes: number
  plan: DelayPlanName
  applied_at: IsoDateTime
}

/** `GET /events/{slug}/today` response. */
export type TodayResponse = {
  slug: string
  kind: CrewKind
  title: string
  timezone: string
  date: IsoDate
  now: IsoDateTime
  status: TodayStatus
  sessions: TodaySession[]
  delay: AppliedDelay | null
  next_date: IsoDate | null
}

/** `POST /events/{slug}/delay` request. */
export type DelayPreviewRequest = {
  minutes: number
}

export type RemainingSession = {
  id: string
  title: string
  start: IsoDateTime
  end: IsoDateTime
  min_minutes: number
}

export type PlannedSession = {
  id: string
  start: IsoDateTime
  end: IsoDateTime
}

export type DelayPlan = {
  sessions: PlannedSession[]
  ends_at: IsoDateTime
  overrun_minutes: number
}

/** `POST /events/{slug}/delay` response. */
export type DelayPreview = {
  minutes: number
  expires_at: IsoDateTime
  remaining: RemainingSession[]
  shift: DelayPlan
  compress: DelayPlan
}

/** `POST /events/{slug}/delay/apply` request. */
export type DelayApplyRequest = {
  plan: DelayPlanName
}

/** `POST /events/{slug}/delay/apply` response. */
export type DelayApplyResponse = {
  applied: AppliedDelay
  sessions: TodaySession[]
  reminders_rescheduled: number
  notice: Notice
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

export type AnnouncementKind = 'reminder' | 'notice'

export type Announcement = {
  id: string
  kind: AnnouncementKind
  template: string
  text: string
  locale: Locale
  sent_at: IsoDateTime
}

/** Query of `GET /events/{slug}/announcements`. */
export type AnnouncementsQuery = {
  since?: IsoDateTime
  /** 1 to 200, default 50. */
  limit?: number
}

/** `GET /events/{slug}/announcements` response. Newest first. */
export type AnnouncementsResponse = {
  announcements: Announcement[]
}

// ---------------------------------------------------------------------------
// Concierge
// ---------------------------------------------------------------------------

/** `POST /events/{slug}/ask` request. */
export type AskRequest = {
  q: string
}

export type DocumentSource = {
  kind: 'document'
  document: string
  section: string
  quote: string
}

export type FaqSource = {
  kind: 'faq'
  faq_id: string
}

export type AskDocumentAnswer = {
  answer: string
  source: DocumentSource
  locale: Locale
}

export type AskFaqAnswer = {
  answer: string
  source: FaqSource
  locale: Locale
}

export type AskForwarded = {
  forwarded: true
  question_id: string
}

export type AskRefused = {
  refused: RefusalCode
}

/** `POST /events/{slug}/ask` response (always status 200). */
export type AskResponse =
  | AskDocumentAnswer
  | AskFaqAnswer
  | AskForwarded
  | AskRefused

// ---------------------------------------------------------------------------
// Forwarded questions
// ---------------------------------------------------------------------------

export type QuestionStatus = 'pending' | 'answered'

/** `GET /questions/{id}` response (public view, no question text). */
export type PublicQuestion = {
  id: string
  status: QuestionStatus
  answer: string | null
}

/** Inbox entry and `POST /questions/{id}/answer` response. */
export type OrganizerQuestion = {
  id: string
  q: string
  status: QuestionStatus
  answer: string | null
  locale: Locale
  asked_at: IsoDateTime
  answered_at: IsoDateTime | null
  faq_id: string | null
}

/** Query of `GET /events/{slug}/questions`. */
export type QuestionsQuery = {
  status?: QuestionStatus
}

/** `GET /events/{slug}/questions` response. Newest first. */
export type QuestionsResponse = {
  questions: OrganizerQuestion[]
}

/** `POST /questions/{id}/answer` request. */
export type AnswerQuestionRequest = {
  answer: string
  add_to_faq: boolean
}

export type AnswerQuestionResponse = OrganizerQuestion

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

/** Query of `GET /events/{slug}/calendar.ics` (response is `text/calendar`). */
export type CalendarQuery = {
  lang?: Locale
}

// ---------------------------------------------------------------------------
// Check-in
// ---------------------------------------------------------------------------

/** `GET /events/{slug}/checkin-code` response. */
export type CheckinCodeResponse = {
  date: IsoDate
  code: string
  opens_at: IsoDateTime
  closes_at: IsoDateTime
}

/** `POST /events/{slug}/checkin` request. */
export type CheckinRequest = {
  name: string
  code: string
  attendee_id?: string
}

export type Attendance = {
  attended: number
  total: number
}

/** `POST /events/{slug}/checkin` response. */
export type CheckinResponse = {
  attendee_id: string
  date: IsoDate
  checked_in_at: IsoDateTime
  already_checked_in: boolean
  attendance: Attendance
}

// ---------------------------------------------------------------------------
// Roster
// ---------------------------------------------------------------------------

export type RosterMember = {
  id: string
  name: string
  /** Sorted list of dates. */
  unavailable: IsoDate[]
}

export type RosterAssignment = {
  date: IsoDate
  /** `null` when no member is available on that date. */
  member_id: string | null
  swapped: boolean
}

/** `GET /series/{slug}/roster` and `POST /series/{slug}/roster` response. */
export type RosterResponse = {
  role: string
  members: RosterMember[]
  assignments: RosterAssignment[]
  /** Member id to assignment count over the whole series. */
  counts: Record<string, number>
  balanced: boolean
}

export type RosterMemberInput = {
  id: string
  name: string
  /** Optional, defaults to `[]`. */
  unavailable?: IsoDate[]
}

/** `POST /series/{slug}/roster` request. */
export type SetRosterRequest = {
  role: string
  members: RosterMemberInput[]
}

/** `POST /series/{slug}/roster/swap` request. */
export type RosterSwapRequest = {
  dates: [IsoDate, IsoDate]
}

/** `POST /series/{slug}/roster/swap` response. */
export type RosterSwapResponse = {
  assignments: RosterAssignment[]
  counts: Record<string, number>
  balanced: boolean
}

// ---------------------------------------------------------------------------
// Promos
// ---------------------------------------------------------------------------

export type PromoStatus =
  | 'rendering'
  | 'ready'
  | 'published'
  | 'rejected'
  | 'failed'

export type Promo = {
  id: string
  event_slug: string
  target_date: IsoDate
  status: PromoStatus
  locale: Locale
  script: string
  caption: string
  /** Relative to the API base. `null` until rendering finishes. */
  media_url: string | null
  created_at: IsoDateTime
  decided_at: IsoDateTime | null
  reject_reason: string | null
}

/** Query of `GET /events/{slug}/promos`. */
export type PromosQuery = {
  status?: PromoStatus
}

/** `GET /events/{slug}/promos` response. Newest first. */
export type PromosResponse = {
  promos: Promo[]
}

/** `POST /promos/{id}/approve` request (empty object). */
export type ApprovePromoRequest = Record<string, never>

/** `POST /promos/{id}/reject` request. */
export type RejectPromoRequest = {
  /** Up to 500 characters. */
  reason?: string
}

/** `POST /promos/{id}/approve` and `/reject` response. */
export type PromoDecisionResponse = Promo

// ---------------------------------------------------------------------------
// Recap, lessons, handover
// ---------------------------------------------------------------------------

export type Lesson = {
  id: string
  text: string
  created_at: IsoDateTime
}

export type RecapByDate = {
  date: IsoDate
  checkins: number
  delay_minutes: number
}

/** `GET /events/{slug}/recap` response. */
export type RecapResponse = {
  slug: string
  held: number
  upcoming: number
  attendees_unique: number
  checkins_total: number
  /** Rounded to 1 decimal. */
  checkins_avg: number
  /** Share from 0 to 1. */
  returning_rate: number
  by_date: RecapByDate[]
  lessons: Lesson[]
}

/** `POST /events/{slug}/lessons` request. */
export type CreateLessonRequest = {
  text: string
}

/** `POST /events/{slug}/lessons` response (201). */
export type CreateLessonResponse = Lesson

export type HandoverSection =
  | 'phases'
  | 'attendance'
  | 'delays'
  | 'questions'
  | 'lessons'
  | 'memories'

/** `GET /programs/{slug}/handover` response. */
export type HandoverResponse = {
  slug: string
  locale: Locale
  generated_at: IsoDateTime
  format: 'markdown'
  /** Markdown, rendered with raw HTML disabled. */
  content: string
  sections: (HandoverSection | (string & {}))[]
}

// ---------------------------------------------------------------------------
// Aliases for the names used in .kiro/specs/web/design.md
// ---------------------------------------------------------------------------

export type SeriesResource = Series
export type SeriesOccurrence = Occurrence
export type ProgramDraft = Program
export type ForwardedQuestion = PublicQuestion
