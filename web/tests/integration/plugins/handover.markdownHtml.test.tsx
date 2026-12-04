import { screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { BASE_URL, renderPanel, SLUG } from '../../support/groupCPanelHarness.tsx'
import { server } from '../../support/server.ts'
import HandoverPanel from '../../../src/plugins/HandoverPanel.tsx'

// Property: Markdown content never produces elements from raw HTML tags.
// **Validates: Requirements 18.2, 18.4**

const TAGS = ['script', 'img', 'iframe', 'b', 'i', 'button', 'style', 'video', 'marquee', 'form', 'input'] as const
const word = fc.stringMatching(/^[a-z]{1,8}$/)

const htmlMarkdown = fc
  .tuple(word, fc.constantFrom(...TAGS), word, fc.boolean())
  .map(([before, tag, inner, selfClosing]) =>
    selfClosing
      ? `# Title\n\n${before} <${tag} data-injected="1" src="x" /> end`
      : `# Title\n\n${before} <${tag} data-injected="1">${inner}</${tag}> end\n\n<${tag} data-injected="1">${inner}</${tag}>`,
  )

describe('HandoverPanel Markdown rendering', () => {
  it('creates no elements from HTML tags inside the Markdown', async () => {
    await fc.assert(
      fc.asyncProperty(htmlMarkdown, async (content) => {
        server.use(
          http.get(`${BASE_URL}/programs/:slug/handover`, () =>
            HttpResponse.json({ content, generated_at: '2027-01-01T00:00:00Z' }),
          ),
        )
        const { container, unmount } = renderPanel(<HandoverPanel slug={SLUG} />)
        try {
          await waitFor(() => expect(screen.getByRole('heading', { name: 'Title', level: 1 })).toBeTruthy())
          expect(container.querySelector('[data-injected]')).toBeNull()
          expect(container.querySelector(TAGS.join(','))).toBeNull()
        } finally {
          unmount()
        }
      }),
      { numRuns: 20 },
    )
  }, 60_000)
})
