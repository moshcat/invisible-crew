import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import ConfirmStep from '../components/ConfirmStep.tsx'
import ErrorState from '../components/ErrorState.tsx'
import LoadingState from '../components/LoadingState.tsx'
import { t, useLocale, type MessageKey } from '../i18n/index.ts'
import { isApiError } from '../lib/api/apiClient.ts'
import { getPromoMedia, getPromos, postPromoApprove, postPromoReject } from '../lib/api/contractApi.ts'
import type { Promo } from '../lib/api/contractTypes.ts'
import { useApiContext } from '../lib/crew/crewContext.ts'
import { organizerMeta } from '../lib/auth/organizerAuth.ts'

export const PROMO_REASON_MAX = 500

const BUTTON_CLASS =
  'min-h-11 min-w-11 rounded-md border-2 border-gray-800 bg-white px-4 text-base font-semibold text-gray-900 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'
const INPUT_CLASS =
  'w-full rounded-md border border-gray-500 bg-white px-3 py-2 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600'

/** Newest first, by `created_at`. */
export function sortPromos(promos: readonly Promo[]): Promo[] {
  return [...promos].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

type PromosPanelProps = {
  config?: Record<string, unknown>
  slug?: string
}

/** Promo review (Requirement 19). Shown for the role `promoter`. */
export default function PromosPanel({ config = {}, slug: slugProp }: PromosPanelProps) {
  useLocale()
  const slug = slugProp ?? (typeof config.slug === 'string' ? config.slug : '')
  return (
    <section aria-label={t('promos.heading')} className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('promos.heading')}</h2>
      {slug === '' ? <p>{t('promos.slug_required')}</p> : <PromosBody key={slug} slug={slug} />}
    </section>
  )
}

function PromosBody({ slug }: { slug: string }) {
  useLocale()
  const ctx = useApiContext()
  const promosQuery = useQuery({
    queryKey: [ctx.crew, 'promos', slug] as const,
    queryFn: ({ signal }) => getPromos({ ...ctx, signal }, slug),
    meta: organizerMeta(ctx.crew),
  })
  if (promosQuery.isPending) return <LoadingState />
  if (promosQuery.isError) return <ErrorState error={promosQuery.error} onRetry={() => void promosQuery.refetch()} />
  const promos = sortPromos(promosQuery.data.promos)
  if (promos.length === 0) return <p>{t('promos.empty')}</p>
  return (
    <ul className="flex flex-col gap-4">
      {promos.map((promo) => (
        <PromoItem key={promo.id} promo={promo} slug={slug} />
      ))}
    </ul>
  )
}

function statusLabel(status: Promo['status']): string {
  return t(`promos.status.${status}` as MessageKey)
}

function PromoItem({ promo, slug }: { promo: Promo; slug: string }) {
  useLocale()
  const ctx = useApiContext()
  const queryClient = useQueryClient()
  const reasonId = useId()
  const [confirmApprove, setConfirmApprove] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')

  const refresh = () => queryClient.invalidateQueries({ queryKey: [ctx.crew, 'promos', slug] })

  const approve = useMutation({
    mutationFn: () => postPromoApprove(ctx, promo.id),
    meta: organizerMeta(ctx.crew),
    onSuccess: async () => {
      setConfirmApprove(false)
      await refresh()
    },
    onError: async (error) => {
      setConfirmApprove(false)
      if (isApiError(error) && error.code === 'promo_not_ready') await refresh()
    },
  })

  const reject = useMutation({
    mutationFn: () => {
      const trimmed = reason.trim()
      return postPromoReject(ctx, promo.id, trimmed === '' ? {} : { reason: trimmed })
    },
    meta: organizerMeta(ctx.crew),
    onSuccess: async () => {
      setRejecting(false)
      setReason('')
      await refresh()
    },
    onError: async (error) => {
      if (isApiError(error) && error.code === 'promo_not_ready') {
        setRejecting(false)
        await refresh()
      }
    },
  })

  const reasonLength = [...reason].length
  const reasonTooLong = reasonLength > PROMO_REASON_MAX
  const isReady = promo.status === 'ready'
  const error = approve.error ?? reject.error

  return (
    <li className="flex flex-col gap-2 rounded-md border border-gray-300 p-3" data-promo={promo.id}>
      <p className="font-semibold">
        {promo.target_date} · {statusLabel(promo.status)}
      </p>
      {promo.media_url !== null && <PromoMedia id={promo.id} />}
      <p className="whitespace-pre-wrap">{promo.script}</p>
      <p className="whitespace-pre-wrap text-gray-800">{promo.caption}</p>
      {promo.reject_reason !== null && promo.reject_reason !== '' && (
        <p className="whitespace-pre-wrap">{t('promos.reject_reason', { reason: promo.reject_reason })}</p>
      )}
      {isReady && !confirmApprove && !rejecting && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={BUTTON_CLASS}
            onClick={() => {
              approve.reset()
              reject.reset()
              setConfirmApprove(true)
            }}
          >
            {t('promos.approve')}
          </button>
          <button
            type="button"
            className={BUTTON_CLASS}
            onClick={() => {
              approve.reset()
              reject.reset()
              setRejecting(true)
            }}
          >
            {t('promos.reject')}
          </button>
        </div>
      )}
      {isReady && confirmApprove && (
        <ConfirmStep
          titleKey="promos.approve_confirm_title"
          onConfirm={() => approve.mutate()}
          onCancel={() => setConfirmApprove(false)}
          pending={approve.isPending}
        >
          <p>{t('promos.approve_confirm_body', { date: promo.target_date })}</p>
        </ConfirmStep>
      )}
      {isReady && rejecting && (
        <div className="flex flex-col gap-2">
          <label htmlFor={reasonId} className="font-medium">
            {t('promos.reason_label')}
          </label>
          <textarea
            id={reasonId}
            className={INPUT_CLASS}
            rows={3}
            value={reason}
            aria-invalid={reasonTooLong}
            onChange={(e) => setReason(e.target.value)}
          />
          <p className={reasonTooLong ? 'text-sm text-red-800' : 'text-sm text-gray-700'}>
            {reasonLength}/{PROMO_REASON_MAX}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={BUTTON_CLASS}
              disabled={reasonTooLong || reject.isPending}
              onClick={() => reject.mutate()}
            >
              {t('promos.reject_confirm')}
            </button>
            <button type="button" className={BUTTON_CLASS} onClick={() => setRejecting(false)} disabled={reject.isPending}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {error !== null && error !== undefined && (
        <ErrorState code={isApiError(error) ? error.code : undefined} error={error} />
      )}
    </li>
  )
}

/** Fetches the media with the organizer token and shows it from an object URL, revoked on unmount. */
function PromoMedia({ id }: { id: string }) {
  useLocale()
  const ctx = useApiContext()
  const [media, setMedia] = useState<{ url: string; video: boolean } | null>(null)
  const [failed, setFailed] = useState(false)
  const { crew } = ctx

  useEffect(() => {
    const controller = new AbortController()
    let objectUrl: string | null = null
    getPromoMedia({ ...ctx, signal: controller.signal }, id).then(
      (blob) => {
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setMedia({ url: objectUrl, video: blob.type.startsWith('video/') })
      },
      () => {
        if (!controller.signal.aborted) setFailed(true)
      },
    )
    return () => {
      controller.abort()
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crew, id])

  if (failed) return <p role="alert">{t('promos.media_failed')}</p>
  if (media === null) return <LoadingState />
  return media.video ? (
    <video src={media.url} controls className="max-h-96 w-full" aria-label={t('promos.media_label')} />
  ) : (
    <img src={media.url} alt={t('promos.media_label')} className="max-h-96" />
  )
}
