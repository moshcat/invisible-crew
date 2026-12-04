import { fireEvent, screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { t } from '../../src/i18n/index.ts'
import type { Announcement, OrganizerQuestion, Program } from '../../src/lib/api/contractTypes.ts'
import AnnouncementFeed from '../../src/pages/PublicEventPage/AnnouncementFeed.tsx'
import AskBox from '../../src/pages/PublicEventPage/AskBox.tsx'
import ProgramPanel from '../../src/pages/OrganizerDashboard/ProgramPanel.tsx'
import QuestionInbox from '../../src/pages/OrganizerDashboard/QuestionInbox.tsx'
import { renderInCrew, TEST_BASE_URL, TEST_SLUG } from '../support/safetyHarness.tsx'
import { server } from '../support/server.ts'

// Feature: web, Property 17: Untrusted text is always rendered as literal text
// **Validates: Requirements 6.3, 7.12, 7.13, 11.3, 13.11, 21.4, 21.5, 21.8**

// `uploadProgram` is multipart, which hangs under jsdom. Only it is replaced.
const hoisted = vi.hoisted(() => ({ draft: null as unknown }))
vi.mock('../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/api/contractApi.ts')>()),
  uploadProgram: async () => hoisted.draft as Program,
}))

const FRAGMENTS = [
  '<b>bold</b>',
  '<i>x</i>',
  '<u>u</u>',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<svg onload=alert(1)>',
  '<style>*{display:none}</style>',
  '<a href="javascript:alert(1)">link</a>',
  '&lt;b&gt; &amp; "quoted" \'single\'',
  '</div><b>',
]
// The UI's own decorative icons are `<svg aria-hidden="true">`; an injected `<svg>` would not carry that.
const INJECTED = 'b, i, u, script, img, iframe, svg:not([aria-hidden="true"]), style, a'

/** Attendee/organizer text with markup: always has at least one tag fragment, no leading/trailing whitespace. */
const hostileArb = fc
  .tuple(
    fc.array(fc.constantFrom(...FRAGMENTS), { minLength: 1, maxLength: 3 }),
    fc.string({ unit: 'grapheme-ascii', maxLength: 12 }),
  )
  .map(([fragments, filler]) => [...fragments, filler].join(' ').trim())

function hasTextNode(root: HTMLElement, text: string): boolean {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.nodeValue ?? '').includes(text)) return true
  }
  return false
}

function expectLiteral(container: HTMLElement, ...texts: string[]) {
  for (const text of texts) expect(hasTextNode(container, text)).toBe(true)
  expect(container.querySelector(INJECTED)).toBeNull()
}

const RUNS = { numRuns: 100 }
const TIMEOUT = 180_000

describe('Property 17: untrusted text is rendered as literal text', () => {
  it('announcement text', async () => {
    await fc.assert(
      fc.asyncProperty(hostileArb, async (text) => {
        const item: Announcement = {
          id: 'a1',
          kind: 'notice',
          template: 'notice',
          text,
          locale: 'en',
          sent_at: '2027-01-09T09:00:00+08:00',
        }
        server.use(http.get(`${TEST_BASE_URL}/events/${TEST_SLUG}/announcements`, () => HttpResponse.json({ announcements: [item] })))
        const { container, unmount } = renderInCrew(<AnnouncementFeed slug={TEST_SLUG} />)
        try {
          await waitFor(() => expect(container.querySelector('[data-announcement-id]')).not.toBeNull())
          expectLiteral(container, text)
        } finally {
          unmount()
        }
      }),
      RUNS,
    )
  }, TIMEOUT)

  it('ask answers: the echoed question, the answer and the source fields', async () => {
    await fc.assert(
      fc.asyncProperty(hostileArb, hostileArb, hostileArb, hostileArb, async (question, answer, section, quote) => {
        server.use(
          http.post(`${TEST_BASE_URL}/events/${TEST_SLUG}/ask`, () =>
            HttpResponse.json({ answer, locale: 'en', source: { kind: 'document', document: 'doc.md', section, quote } }),
          ),
        )
        const { container, unmount } = renderInCrew(<AskBox slug={TEST_SLUG} />)
        try {
          fireEvent.change(screen.getByLabelText(t('ask.label')), { target: { value: question } })
          fireEvent.click(screen.getByRole('button', { name: t('ask.submit') }))
          await screen.findByText(t('ask.source_title'))
          expectLiteral(container, question, answer, section, quote)
        } finally {
          unmount()
        }
      }),
      RUNS,
    )
  }, TIMEOUT)

  it('inbox questions and the answer shown in the FAQ Confirm_Step', async () => {
    await fc.assert(
      fc.asyncProperty(hostileArb, hostileArb, async (q, answer) => {
        const question: OrganizerQuestion = {
          id: 'q1',
          q,
          status: 'pending',
          answer: null,
          locale: 'en',
          asked_at: '2027-01-09T09:00:00+08:00',
          answered_at: null,
          faq_id: null,
        }
        server.use(http.get(`${TEST_BASE_URL}/events/${TEST_SLUG}/questions`, () => HttpResponse.json({ questions: [question] })))
        const { container, unmount } = renderInCrew(<QuestionInbox slug={TEST_SLUG} />)
        try {
          await waitFor(() => expect(container.querySelector('article')).not.toBeNull())
          expectLiteral(container, q)
          fireEvent.change(screen.getByLabelText(t('inbox.answer_label')), { target: { value: answer } })
          fireEvent.click(screen.getByRole('switch'))
          fireEvent.click(screen.getByRole('button', { name: t('inbox.submit') }))
          await screen.findByText(t('inbox.confirm_body'))
          expectLiteral(container, q, answer)
        } finally {
          unmount()
        }
      }),
      RUNS,
    )
  }, TIMEOUT)

  it('program draft text', async () => {
    await fc.assert(
      fc.asyncProperty(hostileArb, hostileArb, hostileArb, hostileArb, async (title, phaseTitle, sessionTitle, location) => {
        hoisted.draft = {
          slug: 'pemira-2026',
          title,
          timezone: 'Asia/Makassar',
          status: 'draft',
          revision: 1,
          warnings: [],
          phases: [
            {
              id: 'p1',
              title: phaseTitle,
              start_date: '2027-01-09',
              end_date: '2027-01-10',
              sessions: [
                { id: 's1', title: sessionTitle, start: '2027-01-09T09:00:00+08:00', end: '2027-01-09T10:00:00+08:00', min_minutes: 30, location },
              ],
            },
          ],
        } satisfies Program
        const { container, unmount } = renderInCrew(<ProgramPanel slug="pemira-2026" />)
        try {
          const file = new File(['x'], 'program.txt', { type: 'text/plain' })
          fireEvent.change(screen.getByLabelText(t('program_panel.files_label')), { target: { files: [file] } })
          fireEvent.click(screen.getByRole('button', { name: t('program_panel.upload_submit') }))
          await screen.findByText(t('program_panel.draft_heading'))
          expectLiteral(container, title, phaseTitle, sessionTitle, location)
        } finally {
          unmount()
        }
      }),
      RUNS,
    )
  }, TIMEOUT)
})
