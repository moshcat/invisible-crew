import { render } from '@testing-library/react'
import fc from 'fast-check'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { CrewPlugin } from '../../../src/lib/api/contractTypes.ts'
import { renderPlugins } from '../../../src/plugins/registry.tsx'

// Feature: web, Property 25: Plugin rendering is ordered, skips unknown ids, and isolates failures
// **Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.14**

const KNOWN_IDS = ['roster', 'molor', 'promos', 'phases', 'handover'] as const
const UNKNOWN_IDS = ['nope', 'x', 'toString', 'constructor', '__proto__', 'hasOwnProperty', 'Roster', '']

function Ok({ id, config }: { id: string; config: Record<string, unknown> }) {
  return <span data-ok={id} data-config={JSON.stringify(config)} />
}

function Boom(): ReactNode {
  throw new Error('plugin render failure')
}

const configArb = fc.dictionary(fc.stringMatching(/^[a-z][a-z0-9_]{0,6}$/), fc.jsonValue(), { maxKeys: 4 })

const pluginArb = fc.record({
  id: fc.oneof(fc.constantFrom(...KNOWN_IDS), fc.constantFrom(...UNKNOWN_IDS)),
  config: configArb,
})

describe('Property 25: renderPlugins is ordered, skips unknown ids and isolates failures', () => {
  it('renders known ids in config order with config unchanged, skipping unknown ids', () => {
    fc.assert(
      fc.property(
        fc.array(pluginArb, { maxLength: 8 }),
        fc.subarray([...KNOWN_IDS]),
        (plugins: CrewPlugin[], throwing) => {
          vi.spyOn(console, 'error').mockImplementation(() => {})
          const seen: Array<{ id: string; config: Record<string, unknown> }> = []
          const registry = Object.fromEntries(
            KNOWN_IDS.map((id) => [
              id,
              (config: Record<string, unknown>) => {
                seen.push({ id, config })
                return throwing.includes(id) ? <Boom /> : <Ok id={id} config={config} />
              },
            ]),
          )
          const before = structuredClone(plugins)
          let nodes: ReactNode[] = []
          expect(() => {
            nodes = renderPlugins(plugins, {}, registry)
          }).not.toThrow()
          const { container, unmount } = render(<div>{nodes}</div>)
          try {
            const expected = plugins.filter((p) => (KNOWN_IDS as readonly string[]).includes(p.id))
            // Order and skipping: one wrapper per known id, in array order.
            const wrappers = Array.from(container.querySelectorAll('[data-plugin]'))
            expect(wrappers.map((w) => w.getAttribute('data-plugin'))).toEqual(expected.map((p) => p.id))
            // Config passed through unchanged (same reference, deep-equal, not mutated).
            expect(seen.map((s) => s.id)).toEqual(expected.map((p) => p.id))
            seen.forEach((s, i) => expect(s.config).toBe(expected[i].config))
            expect(plugins).toEqual(before)
            // Failure isolation: each throwing plugin is contained, every other one still renders.
            wrappers.forEach((wrapper, i) => {
              const ok = wrapper.querySelector('[data-ok]')
              if ((throwing as readonly string[]).includes(expected[i].id)) {
                expect(ok).toBeNull()
                expect(wrapper.textContent).not.toBe('')
              } else {
                expect(ok?.getAttribute('data-ok')).toBe(expected[i].id)
                expect(ok?.getAttribute('data-config')).toBe(JSON.stringify(expected[i].config))
              }
            })
          } finally {
            unmount()
            vi.restoreAllMocks()
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
