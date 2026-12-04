import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { server } from '../support/server.ts'

function Counter() {
  const [count, setCount] = useState(0)
  return <button onClick={() => setCount((c) => c + 1)}>count {count}</button>
}

describe('test harness', () => {
  it('renders React components in jsdom and handles user events', async () => {
    render(<Counter />)
    await userEvent.click(screen.getByRole('button', { name: 'count 0' }))
    expect(screen.getByRole('button', { name: 'count 1' })).toBeDefined()
  })

  it('serves fetch requests from the MSW Node server', async () => {
    server.use(
      http.get('https://crew.test/health', () => HttpResponse.json({ status: 'ok' })),
    )
    const res = await fetch('https://crew.test/health')
    expect(await res.json()).toEqual({ status: 'ok' })
  })
})
