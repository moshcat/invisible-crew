// Feature: web, Property 16: Warning codes map to the correct description, with a generic fallback for unknown codes
// **Validates: Requirements 13.7, 13.8**
//
// The component part mocks the API wrappers: no file is sent, so jsdom's multipart hang is not hit.
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { t } from '../../../../src/i18n/index.ts'
import { uploadProgram } from '../../../../src/lib/api/contractApi.ts'
import type { DraftWarning } from '../../../../src/lib/api/contractTypes.ts'
import { buildProgram, phaseArbWith, renderPanel, showDraft } from '../../../support/programPanelTestKit.tsx'
import { warningMessageKey } from '../../../../src/pages/OrganizerDashboard/programWarnings.ts'

vi.mock('../../../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/lib/api/contractApi.ts')>()),
  uploadProgram: vi.fn(),
}))

const KNOWN = {
  min_minutes_defaulted: 'warnings.min_minutes_defaulted',
  timezone_defaulted: 'warnings.timezone_defaulted',
  date_inferred: 'warnings.date_inferred',
  low_confidence: 'warnings.low_confidence',
  source_conflict: 'warnings.source_conflict',
} as const

const codeArb = fc.oneof(
  fc.constantFrom(...Object.keys(KNOWN)),
  fc.constantFrom('__proto__', 'constructor', 'toString', 'hasOwnProperty', ''),
  fc.string({ maxLength: 20 }),
)

describe('Property 16: warningMessageKey', () => {
  it('maps the five known codes to their own key and every other code to the generic key', () => {
    fc.assert(
      fc.property(codeArb, (code) => {
        const expected = Object.hasOwn(KNOWN, code) ? KNOWN[code as keyof typeof KNOWN] : 'warnings.generic'
        expect(warningMessageKey(code)).toBe(expected)
      }),
      { numRuns: 200 },
    )
  })
})

// Paths use a 2 phase x 2 session draft. Oracle for highlighting is computed here
// from the path parts, independent of the panel's parser.
type PathSpec = { phase: number | '*'; session: number | '*' | null }
const idx = fc.oneof(fc.integer({ min: 0, max: 3 }), fc.constant('*' as const))
const pathSpecArb: fc.Arbitrary<PathSpec> = fc.record({
  phase: idx,
  session: fc.oneof(idx, fc.constant(null)),
})
const pathText = (p: PathSpec) => `phases[${p.phase}]` + (p.session === null ? '' : `.sessions[${p.session}]`)
const garbagePath = fc.constantFrom('', 'nonsense', 'phases', 'phases[x]', 'sessions[0]', 'phases[-1]')

const warningArb = fc.oneof(
  fc.record({ code: codeArb, spec: pathSpecArb.map((s) => ({ text: pathText(s), spec: s as PathSpec | null })) }),
  fc.record({ code: codeArb, spec: garbagePath.map((text) => ({ text, spec: null as PathSpec | null })) }),
)

const hits = (i: number | '*', actual: number) => i === '*' || i === actual

describe('Property 16: draft warnings in the Program_Panel', () => {
  it('shows each warning with its description and highlights only elements its path resolves to', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(warningArb, { maxLength: 5 }), fc.array(phaseArbWith(2, 2), { minLength: 2, maxLength: 2 }), async (generated, filled) => {
        const warnings: DraftWarning[] = generated.map((g) => ({ code: g.code, path: g.spec.text }))
        vi.mocked(uploadProgram).mockResolvedValue(buildProgram(filled, { warnings }))
        const { container, unmount } = renderPanel()
        await showDraft(container)

        const items = [...container.querySelectorAll('li[data-warning-code]')]
        expect(items).toHaveLength(warnings.length)
        warnings.forEach((w, i) => {
          expect(items[i].getAttribute('data-warning-code')).toBe(w.code)
          expect(items[i].textContent).toContain(t(warningMessageKey(w.code)))
          const key = Object.hasOwn(KNOWN, w.code) ? KNOWN[w.code as keyof typeof KNOWN] : 'warnings.generic'
          expect(items[i].textContent).toContain(t(key))
        })

        filled.forEach((phase, p) => {
          const phaseEl = container.querySelector(`li[data-phase-index="${p}"]`) as HTMLElement
          const phaseFlagged = generated.some((g) => g.spec.spec !== null && g.spec.spec.session === null && hits(g.spec.spec.phase, p))
          expect(phaseEl.getAttribute('data-highlighted') === 'true').toBe(phaseFlagged)
          phase.sessions.forEach((_, s) => {
            const sessionEl = phaseEl.querySelector(`li[data-session-index="${s}"]`) as HTMLElement
            const flagged = generated.some(
              (g) => g.spec.spec !== null && g.spec.spec.session !== null && hits(g.spec.spec.phase, p) && hits(g.spec.spec.session, s),
            )
            expect(sessionEl.getAttribute('data-highlighted') === 'true').toBe(flagged)
          })
        })
        unmount()
      }),
      { numRuns: 100 },
    )
  }, 120_000)
})
