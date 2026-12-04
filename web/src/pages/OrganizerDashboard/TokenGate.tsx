import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import LoadingState from '../../components/LoadingState.tsx'
import { t, useLocale, type MessageKey } from '../../i18n/index.ts'
import { isOrganizerMeta, subscribeOrganizerAuthError } from '../../lib/auth/organizerAuth.ts'
import { clearToken, getToken, saveToken, stripTokenParam, TOKEN_PARAM } from '../../lib/auth/tokenStore.ts'

type TokenGateProps = {
  /** Crew name from the route. Scopes the saved token. */
  crew: string
  /** Event slug from the route, for the link to the Public_Event_Page. */
  slug: string
  children: ReactNode
}

/** Reads `t` from a query string: the token, `''` for an empty `t`, or `null` when absent. */
function readUrlToken(search: string): string | null {
  return new URLSearchParams(search).get(TOKEN_PARAM)
}

/**
 * Route-level gate of the Organizer_Dashboard, and the only place that reads
 * the `t` query parameter.
 *
 * - With `t`: saves it (9.1), then replaces the history entry with `t` removed
 *   and every other parameter kept (9.2). Nothing is rendered meanwhile, so
 *   no child ever runs while the token is in the address bar.
 * - Without `t`: renders `children` when a token is saved for the crew (9.3);
 *   the Organizer wrappers in `contractApi` read it at call time (9.5).
 *   Otherwise shows the "organizer link needed" screen (9.4).
 * - When an Organizer request fails with `organizer_token_required` or
 *   `organizer_token_invalid`, the global handler clears the token and this
 *   gate shows the "organizer link is invalid" screen (9.7, 9.8).
 *
 * The token is never rendered, logged, put in a query key or the document title (9.6).
 */
export default function TokenGate({ crew, slug, children }: TokenGateProps) {
  useLocale()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [invalid, setInvalid] = useState(false)

  const urlToken = readUrlToken(location.search)

  useEffect(() => {
    const token = readUrlToken(location.search)
    if (token === null) return
    if (token !== '') {
      saveToken(crew, token)
      setInvalid(false)
    }
    navigate(
      { pathname: location.pathname, search: stripTokenParam(location.search), hash: location.hash },
      { replace: true },
    )
  }, [crew, location.pathname, location.search, location.hash, navigate])

  useEffect(
    () =>
      subscribeOrganizerAuthError((failedCrew) => {
        if (failedCrew !== null && failedCrew !== crew) return
        clearToken(crew)
        // Drop this crew's Organizer results so a new link starts from fresh requests.
        queryClient.removeQueries({
          predicate: (query) => isOrganizerMeta(query.meta) && query.meta.crew === crew,
        })
        setInvalid(true)
      }),
    [crew, queryClient],
  )

  if (urlToken !== null) return <LoadingState />
  if (invalid) return <OrganizerLinkScreen variant="invalid" crew={crew} slug={slug} />
  if (getToken(crew) === null) return <OrganizerLinkScreen variant="needed" crew={crew} slug={slug} />
  return <>{children}</>
}

const SCREEN_TEXT = {
  needed: { title: 'token_gate.needed_title', body: 'token_gate.needed_body' },
  invalid: { title: 'token_gate.invalid_title', body: 'token_gate.invalid_body' },
} as const satisfies Record<'needed' | 'invalid', { title: MessageKey; body: MessageKey }>

type OrganizerLinkScreenProps = {
  variant: 'needed' | 'invalid'
  crew: string
  slug: string
}

/**
 * "Organizer link needed" / "organizer link is invalid" screen. It has no
 * field to type a token and links to the Public_Event_Page of the same event (9.8).
 */
function OrganizerLinkScreen({ variant, crew, slug }: OrganizerLinkScreenProps) {
  const publicPath = `/${encodeURIComponent(crew)}/e/${encodeURIComponent(slug)}`

  return (
    <section
      data-testid={`token-gate-${variant}`}
      role={variant === 'invalid' ? 'alert' : undefined}
      className="flex flex-col gap-4 rounded-md border border-gray-300 bg-white p-4"
    >
      <h2 className="text-xl font-semibold">{t(SCREEN_TEXT[variant].title)}</h2>
      <p className="text-base">{t(SCREEN_TEXT[variant].body)}</p>
      <Link
        to={publicPath}
        className="inline-flex min-h-11 items-center self-start rounded-md border border-gray-300 bg-white px-4 text-base font-medium text-blue-800 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        {t('token_gate.to_public_page')}
      </Link>
    </section>
  )
}
