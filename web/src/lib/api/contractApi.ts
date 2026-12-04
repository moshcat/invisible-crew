// One named wrapper per endpoint of docs/api.md (see its "Endpoint index").
// Each wrapper fixes the path, the method and whether the endpoint is
// Organizer or Public, so page code never builds a path string.
//
// Organizer wrappers read the token from the Token_Store at call time and pass
// it to the API_Client. Public wrappers never pass a token (Requirements 3.8, 3.9).
// `GET /health` is left out: the contract reserves it for the Gateway.

import { apiRequest, buildUrl } from './apiClient.ts'
import type {
  AnnouncementsQuery,
  AnnouncementsResponse,
  AnswerQuestionRequest,
  AnswerQuestionResponse,
  AskRequest,
  CheckinCodeResponse,
  CheckinRequest,
  CheckinResponse,
  CreateLessonRequest,
  CreateLessonResponse,
  CreateSeriesRequest,
  CreateSeriesResponse,
  CrewConfig,
  DateWindowQuery,
  DelayApplyRequest,
  DelayApplyResponse,
  DelayPreview,
  DelayPreviewRequest,
  HandoverResponse,
  Locale,
  Program,
  ProgramConfirmRequest,
  ProgramConfirmResponse,
  ProgramCorrectionRequest,
  PromoDecisionResponse,
  PromosQuery,
  PromosResponse,
  PublicQuestion,
  QuestionsQuery,
  QuestionsResponse,
  RecapResponse,
  RejectPromoRequest,
  RosterResponse,
  RosterSwapRequest,
  RosterSwapResponse,
  Series,
  SeriesExceptionRequest,
  SeriesExceptionResponse,
  SetRosterRequest,
  TodayResponse,
  UploadProgramRequest,
} from './contractTypes.ts'
import { getToken } from '../auth/tokenStore.ts'

/** Everything a wrapper needs about the current route. Never holds the token. */
export type ApiContext = {
  /** Crew name from the route, used to read the token from the Token_Store. */
  crew: string
  /** Base URL that the Crew_Registry holds for `crew`. */
  baseUrl: string
  /** Active locale, sent as `Accept-Language`. */
  locale: Locale
  /** Optional abort signal, e.g. from React Query. */
  signal?: AbortSignal
}

function seg(value: string): string {
  return encodeURIComponent(value)
}

function base(ctx: ApiContext) {
  return { baseUrl: ctx.baseUrl, locale: ctx.locale, signal: ctx.signal }
}

function organizer(ctx: ApiContext) {
  return { ...base(ctx), organizerToken: getToken(ctx.crew) }
}

// ---------------------------------------------------------------------------
// Crew
// ---------------------------------------------------------------------------

/** `GET /crew` (Public). */
export function getCrewConfig(ctx: ApiContext): Promise<CrewConfig> {
  return apiRequest<CrewConfig>({ ...base(ctx), path: '/crew' })
}

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------

/** `POST /series` (Organizer). 200 preview with `confirm: false`, 201 with `confirm: true`. */
export function postSeries(ctx: ApiContext, body: CreateSeriesRequest): Promise<CreateSeriesResponse> {
  return apiRequest<CreateSeriesResponse>({ ...organizer(ctx), method: 'POST', path: '/series', json: body })
}

/** `GET /series/{slug}` (Public). */
export function getSeries(ctx: ApiContext, slug: string, query: DateWindowQuery = {}): Promise<Series> {
  return apiRequest<Series>({ ...base(ctx), path: `/series/${seg(slug)}`, query })
}

/** `POST /series/{slug}/exceptions` (Organizer). */
export function postSeriesException(
  ctx: ApiContext,
  slug: string,
  body: SeriesExceptionRequest,
): Promise<SeriesExceptionResponse> {
  return apiRequest<SeriesExceptionResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/series/${seg(slug)}/exceptions`,
    json: body,
  })
}

// ---------------------------------------------------------------------------
// Roster
// ---------------------------------------------------------------------------

/** `GET /series/{slug}/roster` (Public). */
export function getRoster(ctx: ApiContext, slug: string, query: DateWindowQuery = {}): Promise<RosterResponse> {
  return apiRequest<RosterResponse>({ ...base(ctx), path: `/series/${seg(slug)}/roster`, query })
}

/** `POST /series/{slug}/roster` (Organizer). */
export function postRoster(ctx: ApiContext, slug: string, body: SetRosterRequest): Promise<RosterResponse> {
  return apiRequest<RosterResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/series/${seg(slug)}/roster`,
    json: body,
  })
}

/** `POST /series/{slug}/roster/swap` (Organizer). */
export function postRosterSwap(ctx: ApiContext, slug: string, body: RosterSwapRequest): Promise<RosterSwapResponse> {
  return apiRequest<RosterSwapResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/series/${seg(slug)}/roster/swap`,
    json: body,
  })
}

// ---------------------------------------------------------------------------
// Programs
// ---------------------------------------------------------------------------

/**
 * `POST /programs` (Organizer), sent as `multipart/form-data` with one `file`
 * part per file, in the given order (Requirements 3.2, 13.4).
 */
export function uploadProgram(ctx: ApiContext, request: UploadProgramRequest): Promise<Program> {
  const form = new FormData()
  form.append('slug', request.slug)
  if (request.title !== undefined) form.append('title', request.title)
  if (request.timezone !== undefined) form.append('timezone', request.timezone)
  for (const file of request.files) form.append('file', file, file.name)
  return apiRequest<Program>({ ...organizer(ctx), method: 'POST', path: '/programs', form })
}

/** `POST /programs/{slug}/draft` (Organizer). */
export function postProgramCorrection(
  ctx: ApiContext,
  slug: string,
  body: ProgramCorrectionRequest,
): Promise<Program> {
  return apiRequest<Program>({
    ...organizer(ctx),
    method: 'POST',
    path: `/programs/${seg(slug)}/draft`,
    json: body,
  })
}

/** `POST /programs/{slug}/confirm` (Organizer). */
export function postProgramConfirm(
  ctx: ApiContext,
  slug: string,
  body: ProgramConfirmRequest,
): Promise<ProgramConfirmResponse> {
  return apiRequest<ProgramConfirmResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/programs/${seg(slug)}/confirm`,
    json: body,
  })
}

/** `GET /programs/{slug}/handover` (Organizer). */
export function getHandover(ctx: ApiContext, slug: string): Promise<HandoverResponse> {
  return apiRequest<HandoverResponse>({ ...organizer(ctx), path: `/programs/${seg(slug)}/handover` })
}

// ---------------------------------------------------------------------------
// Live timeline and delays
// ---------------------------------------------------------------------------

/** `GET /events/{slug}/today` (Public). */
export function getToday(ctx: ApiContext, slug: string): Promise<TodayResponse> {
  return apiRequest<TodayResponse>({ ...base(ctx), path: `/events/${seg(slug)}/today` })
}

/** `POST /events/{slug}/delay` (Organizer). */
export function postDelayPreview(ctx: ApiContext, slug: string, body: DelayPreviewRequest): Promise<DelayPreview> {
  return apiRequest<DelayPreview>({
    ...organizer(ctx),
    method: 'POST',
    path: `/events/${seg(slug)}/delay`,
    json: body,
  })
}

/** `POST /events/{slug}/delay/apply` (Organizer). */
export function postDelayApply(ctx: ApiContext, slug: string, body: DelayApplyRequest): Promise<DelayApplyResponse> {
  return apiRequest<DelayApplyResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/events/${seg(slug)}/delay/apply`,
    json: body,
  })
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

/** `GET /events/{slug}/announcements` (Public). */
export function getAnnouncements(
  ctx: ApiContext,
  slug: string,
  query: AnnouncementsQuery = {},
): Promise<AnnouncementsResponse> {
  return apiRequest<AnnouncementsResponse>({
    ...base(ctx),
    path: `/events/${seg(slug)}/announcements`,
    query,
  })
}

// ---------------------------------------------------------------------------
// Concierge and forwarded questions
// ---------------------------------------------------------------------------

/**
 * `POST /events/{slug}/ask` (Public).
 *
 * Resolves with the raw body as `unknown`: the Ask_Box must check that it
 * matches exactly one `AskResponse` shape before using it (Requirement 7.14).
 */
export function postAsk(ctx: ApiContext, slug: string, body: AskRequest): Promise<unknown> {
  return apiRequest<unknown>({ ...base(ctx), method: 'POST', path: `/events/${seg(slug)}/ask`, json: body })
}

/** `GET /questions/{id}` (Public). */
export function getQuestion(ctx: ApiContext, id: string): Promise<PublicQuestion> {
  return apiRequest<PublicQuestion>({ ...base(ctx), path: `/questions/${seg(id)}` })
}

/** `GET /events/{slug}/questions` (Organizer). */
export function getEventQuestions(
  ctx: ApiContext,
  slug: string,
  query: QuestionsQuery = {},
): Promise<QuestionsResponse> {
  return apiRequest<QuestionsResponse>({ ...organizer(ctx), path: `/events/${seg(slug)}/questions`, query })
}

/** `POST /questions/{id}/answer` (Organizer). */
export function postQuestionAnswer(
  ctx: ApiContext,
  id: string,
  body: AnswerQuestionRequest,
): Promise<AnswerQuestionResponse> {
  return apiRequest<AnswerQuestionResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/questions/${seg(id)}/answer`,
    json: body,
  })
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

/**
 * URL of `GET /events/{slug}/calendar.ics` (Public) for the subscribe link.
 * Calendar apps fetch it themselves, so this returns the URL instead of fetching (Requirement 20.1).
 */
export function calendarUrl(ctx: Pick<ApiContext, 'baseUrl'>, slug: string, lang: Locale): string {
  return buildUrl(ctx.baseUrl, `/events/${seg(slug)}/calendar.ics`, { lang })
}

// ---------------------------------------------------------------------------
// Check-in
// ---------------------------------------------------------------------------

/** `GET /events/{slug}/checkin-code` (Organizer). */
export function getCheckinCode(ctx: ApiContext, slug: string): Promise<CheckinCodeResponse> {
  return apiRequest<CheckinCodeResponse>({ ...organizer(ctx), path: `/events/${seg(slug)}/checkin-code` })
}

/** `POST /events/{slug}/checkin` (Public). */
export function postCheckin(ctx: ApiContext, slug: string, body: CheckinRequest): Promise<CheckinResponse> {
  return apiRequest<CheckinResponse>({
    ...base(ctx),
    method: 'POST',
    path: `/events/${seg(slug)}/checkin`,
    json: body,
  })
}

// ---------------------------------------------------------------------------
// Promos
// ---------------------------------------------------------------------------

/** `GET /events/{slug}/promos` (Organizer). */
export function getPromos(ctx: ApiContext, slug: string, query: PromosQuery = {}): Promise<PromosResponse> {
  return apiRequest<PromosResponse>({ ...organizer(ctx), path: `/events/${seg(slug)}/promos`, query })
}

/**
 * `GET /promos/{id}/media` (Organizer, or Public once published). Always sends
 * the token, because unpublished media needs it (Requirement 19.2). The Blob's
 * `type` tells the caller whether to render `video` or `img`.
 */
export function getPromoMedia(ctx: ApiContext, id: string): Promise<Blob> {
  return apiRequest<Blob>({ ...organizer(ctx), path: `/promos/${seg(id)}/media`, responseType: 'blob' })
}

/** `POST /promos/{id}/approve` (Organizer), with an empty object body. */
export function postPromoApprove(ctx: ApiContext, id: string): Promise<PromoDecisionResponse> {
  return apiRequest<PromoDecisionResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/promos/${seg(id)}/approve`,
    json: {},
  })
}

/** `POST /promos/{id}/reject` (Organizer). */
export function postPromoReject(
  ctx: ApiContext,
  id: string,
  body: RejectPromoRequest = {},
): Promise<PromoDecisionResponse> {
  return apiRequest<PromoDecisionResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/promos/${seg(id)}/reject`,
    json: body,
  })
}

// ---------------------------------------------------------------------------
// Recap and lessons
// ---------------------------------------------------------------------------

/** `GET /events/{slug}/recap` (Organizer). */
export function getRecap(ctx: ApiContext, slug: string): Promise<RecapResponse> {
  return apiRequest<RecapResponse>({ ...organizer(ctx), path: `/events/${seg(slug)}/recap` })
}

/** `POST /events/{slug}/lessons` (Organizer). */
export function postLesson(ctx: ApiContext, slug: string, body: CreateLessonRequest): Promise<CreateLessonResponse> {
  return apiRequest<CreateLessonResponse>({
    ...organizer(ctx),
    method: 'POST',
    path: `/events/${seg(slug)}/lessons`,
    json: body,
  })
}
