// @vitest-environment node
//
// Multipart tests run in the Node environment. Under jsdom, `fetch` and
// `FormData` come from Node while `File`, `Blob` and typed arrays come from
// another realm, so Node cannot stream a file part and the request never
// finishes. Browsers have no such split. There is no sessionStorage here, so
// the Token_Store reads no token and organizer calls go out without one.

import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { server } from '../../../support/server.ts'
import { apiRequest } from '../../../../src/lib/api/apiClient.ts'
import { uploadProgram } from '../../../../src/lib/api/contractApi.ts'

const BASE = 'https://crew-a.test/api'

type SeenForm = {
  contentType: string | null
  lang: string | null
  fields: Record<string, string | null>
  files: { name: string; type: string; text: string }[]
}

function recordProgramsUpload(): { current?: SeenForm } {
  const seen: { current?: SeenForm } = {}
  server.use(
    http.post(`${BASE}/programs`, async ({ request }) => {
      const form = await request.formData()
      const files = await Promise.all(
        form.getAll('file').map(async (part) =>
          typeof part === 'string'
            ? { name: '', type: 'string', text: part }
            : { name: part.name, type: part.type, text: await part.text() },
        ),
      )
      const field = (name: string) => {
        const value = form.get(name)
        return typeof value === 'string' ? value : null
      }
      seen.current = {
        contentType: request.headers.get('Content-Type'),
        lang: request.headers.get('Accept-Language'),
        fields: { slug: field('slug'), title: field('title'), timezone: field('timezone') },
        files,
      }
      return HttpResponse.json({}, { status: 201 })
    }),
  )
  return seen
}

describe('multipart requests', () => {
  it('apiRequest sends FormData as multipart/form-data with the fetch-generated boundary', async () => {
    const seen = recordProgramsUpload()
    const form = new FormData()
    form.append('slug', 'pemira-2026')
    form.append('file', new File(['a'], 'a.md', { type: 'text/markdown' }))

    await apiRequest({ baseUrl: BASE, path: '/programs', method: 'POST', locale: 'id', form })

    expect(seen.current?.contentType).toMatch(/^multipart\/form-data; boundary=/)
    expect(seen.current?.lang).toBe('id')
    expect(seen.current?.files).toEqual([{ name: 'a.md', type: 'text/markdown', text: 'a' }])
  })

  it('uploadProgram sends the fields and one file part per file in the selected order', async () => {
    const seen = recordProgramsUpload()

    await uploadProgram(
      { crew: 'crew-a', baseUrl: BASE, locale: 'en' },
      {
        slug: 'pemira-2026',
        timezone: 'Asia/Makassar',
        files: [
          new File(['# jadwal'], 'jadwal-tahapan.md', { type: 'text/markdown' }),
          new File(['img'], 'rundown.jpg', { type: 'image/jpeg' }),
        ],
      },
    )

    expect(seen.current?.contentType).toMatch(/^multipart\/form-data; boundary=/)
    expect(seen.current?.fields).toEqual({ slug: 'pemira-2026', title: null, timezone: 'Asia/Makassar' })
    expect(seen.current?.files).toEqual([
      { name: 'jadwal-tahapan.md', type: 'text/markdown', text: '# jadwal' },
      { name: 'rundown.jpg', type: 'image/jpeg', text: 'img' },
    ])
  })
})
