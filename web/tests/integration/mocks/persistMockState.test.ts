// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { getMockCrew, persistMockState } from '../../../src/mocks/state.ts'

describe('persistMockState', () => {
  it('restores the saved state after a reload', () => {
    persistMockState(sessionStorage)
    const event = [...getMockCrew('campus-election-crew').events.values()][0]
    event.delay = { minutes: 12, plan: 'compress', applied_at: '2026-12-10T14:26:00+08:00' }
    event.sessions[0] = { ...event.sessions[0], start: '2026-12-10T14:37:00+08:00' }
    window.dispatchEvent(new Event('pagehide'))

    // A "reload": drop the in-memory state, then restore from storage.
    sessionStorage.setItem('probe', '1')
    const raw = sessionStorage.getItem('invisible-crew:mock-state:v1')
    expect(raw).not.toBeNull()
    persistMockState(sessionStorage)
    const restored = [...getMockCrew('campus-election-crew').events.values()][0]
    expect(restored.delay).toEqual({ minutes: 12, plan: 'compress', applied_at: '2026-12-10T14:26:00+08:00' })
    expect(restored.sessions[0].start).toBe('2026-12-10T14:37:00+08:00')
    expect(getMockCrew('study-crew').series instanceof Map).toBe(true)
  })
})