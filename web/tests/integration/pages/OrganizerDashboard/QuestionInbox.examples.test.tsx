import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { t, translateError } from '../../../../src/i18n/index.ts'
import type { OrganizerQuestion } from '../../../../src/lib/api/contractTypes.ts'
import { BASE_URL, SLUG, renderPanel } from '../../../support/groupCPanelHarness.tsx'
import { server } from '../../../support/server.ts'
import QuestionInbox from '../../../../src/pages/OrganizerDashboard/QuestionInbox.tsx'

// Example tests for the Question_Inbox (task 10.2). Requirements 11.3, 11.6, 11.8, 22.11, 22.13.

function question(id: string, q: string): OrganizerQuestion {
  return {
    id,
    q,
    status: 'pending',
    answer: null,
    locale: 'en',
    asked_at: '2027-01-16T09:00:00+08:00',
    answered_at: null,
    faq_id: null,
  }
}

type Calls = { lists: number; answers: { id: string; body: unknown }[] }

function mockInbox(
  pending: OrganizerQuestion[],
  answerResponse: () => Response = () => HttpResponse.json({ ...pending[0], status: 'answered' }),
  afterAnswer: OrganizerQuestion[] = [],
): Calls {
  const calls: Calls = { lists: 0, answers: [] }
  let current = pending
  server.use(
    http.get(`${BASE_URL}/events/${SLUG}/questions`, () => {
      calls.lists += 1
      return HttpResponse.json({ questions: current })
    }),
    http.post(`${BASE_URL}/questions/:id/answer`, async ({ request, params }) => {
      calls.answers.push({ id: String(params.id), body: await request.json() })
      current = afterAnswer
      return answerResponse()
    }),
  )
  return calls
}

const answerBox = () => screen.getByLabelText(t('inbox.answer_label'))
const send = () => fireEvent.click(screen.getByRole('button', { name: t('inbox.submit') }))

describe('Question_Inbox examples', () => {
  it('answers a question, sends it once and removes it from the list', async () => {
    const calls = mockInbox([question('q1', 'Where is the lab?')])
    renderPanel(<QuestionInbox slug={SLUG} />)
    await screen.findByText('Where is the lab?')

    // Empty answers are not sent.
    send()
    await screen.findByText(t('inbox.answer_empty'))
    expect(calls.answers).toHaveLength(0)

    fireEvent.change(answerBox(), { target: { value: 'Room 2, building C.' } })
    send()
    await screen.findByText(t('inbox.sent'))
    expect(calls.answers).toEqual([{ id: 'q1', body: { answer: 'Room 2, building C.', add_to_faq: false } }])
    await waitFor(() => expect(screen.queryByText('Where is the lab?')).toBeNull())
    expect(screen.getByText(t('inbox.empty'))).toBeDefined()
  })

  it('sends nothing for an FAQ answer until the Organizer taps yes in the Confirm_Step', async () => {
    const calls = mockInbox([question('q1', 'Is there parking?')])
    renderPanel(<QuestionInbox slug={SLUG} />)
    await screen.findByText('Is there parking?')

    fireEvent.change(answerBox(), { target: { value: 'Yes, behind the hall.' } })
    fireEvent.click(screen.getByRole('switch', { name: t('inbox.add_to_faq') }))
    send()
    await screen.findByRole('heading', { name: t('inbox.confirm_title') })
    expect(calls.answers).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }))
    expect(screen.queryByRole('heading', { name: t('inbox.confirm_title') })).toBeNull()
    expect(calls.answers).toHaveLength(0)

    send()
    await screen.findByRole('heading', { name: t('inbox.confirm_title') })
    fireEvent.click(screen.getByRole('button', { name: t('inbox.confirm_yes') }))
    await screen.findByText(t('inbox.sent'))
    expect(calls.answers).toEqual([{ id: 'q1', body: { answer: 'Yes, behind the hall.', add_to_faq: true } }])
  })

  it('on question_already_answered, shows the message and reloads the pending list', async () => {
    const calls = mockInbox(
      [question('q1', 'Who is speaking?')],
      () => HttpResponse.json({ error: { code: 'question_already_answered' } }, { status: 409 }),
      [],
    )
    renderPanel(<QuestionInbox slug={SLUG} />)
    await screen.findByText('Who is speaking?')
    fireEvent.change(answerBox(), { target: { value: 'A mentor.' } })
    send()

    await screen.findByText(translateError('question_already_answered'))
    await waitFor(() => expect(calls.lists).toBeGreaterThanOrEqual(2))
    await waitFor(() => expect(screen.queryByText('Who is speaking?')).toBeNull())
    expect(calls.answers).toHaveLength(1)
  })

  it('renders question text containing HTML tags as literal text', async () => {
    const raw = '<b>bold</b> <img src=x onerror="alert(1)"> <script>alert(2)</script>'
    mockInbox([question('q1', raw)])
    const { container } = renderPanel(<QuestionInbox slug={SLUG} />)
    const shown = await screen.findByText(raw)
    expect(shown.textContent).toBe(raw)
    expect(container.querySelector('b, img, script')).toBeNull()
  })
})
