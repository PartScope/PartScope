import { $t, msgText, setModelText } from '@partscope/i18n'
import { loadEnglishText } from '@partscope/renderer/remote'
import { useLocale, LanguageSwitch } from '@partscope/i18n/react'
import '@partscope/i18n/style.css'
import { enableRecovery } from './recover.ts'
import { ReleaseNotice } from './ReleaseNotice.tsx'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useState, useLayoutEffect } from 'react'
import { HashRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { replaceCatalog } from './data.ts'
import { catalogKey, loadCatalog, loadRevision, inventoryKey } from './http.ts'
import '../styles.css'
import { FeedbackButton, FeedbackScope } from '../shared/Feedback.tsx'
import './platform.css'
const studio = import.meta.env.MODE === 'studio'
const Portal = lazy(() => import('../shell/main.tsx'))
const Packages = studio ? lazy(() => import('../features/packages/Packages.tsx')) : null
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30000, refetchOnWindowFocus: false } },
})
function Loading({ label = msgText('shell.openingPartscope') } = {}) {
  return (
    <div className="ps-loading" role="status">
      <img src="./mark.svg" alt="" />
      {label}
    </div>
  )
}
const noTranslations = new Map<string, string>()
function PortalRoot() {
  const locale = useLocale()
  const { data, error, refetch } = useQuery({
    queryKey: catalogKey,
    queryFn: ({ signal }) => loadCatalog(signal),
    structuralSharing: false,
  })
  const asset = data?.englishText
  const translations = useQuery({
    queryKey: ['model-text', asset?.url, asset?.size],
    enabled: !!asset && locale === 'en',
    queryFn: ({ signal }) => loadEnglishText(asset!, signal, data!.products),
    staleTime: Infinity,
    retry: 1,
  })
  useLayoutEffect(() => {
    setModelText(translations.data ?? noTranslations)
  }, [translations.data])
  const [ready, setReady] = useState<{ revision: number; empty: boolean }>()
  const status = useQuery({
    queryKey: ['revision'],
    queryFn: ({ signal }) => loadRevision(signal),
    enabled: studio,
    refetchInterval: 2600,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  useEffect(() => {
    if (data && status.data && status.data.revision > data.revision) {
      void refetch()
      void client.invalidateQueries({ queryKey: inventoryKey })
    }
  }, [data, status.data, refetch])
  useLayoutEffect(() => {
    if (!data) return
    replaceCatalog(data.products)
    setReady({ revision: data.revision, empty: !data.products.length })
  }, [data])
  // Navigation, the package manager and workshop don't need the first catalog fetch.
  const pending =
    error && !data ? (
      <div role="alert" className="ps-loading">
        <img src="./mark.svg" alt="" />
        <strong>{msgText('shell.couldnTLoadTheAtlas')}</strong>
        <LanguageSwitch />
        {$t(error.message)}
        <button onClick={() => void refetch()}>{msgText('shell.retry')}</button>
        <FeedbackButton className="fbRetry" entry={{ kind: 'bug' }}>
          {msgText('shell.bugReport')}
        </FeedbackButton>
      </div>
    ) : ready === undefined ? (
      <Loading label={msgText('shell.loadingCatalog')} />
    ) : null
  const portal = <Portal revision={ready?.revision ?? -1} catalogPending={pending} />
  const manager = Packages ? <Packages /> : null
  const view = ready?.empty
    ? manager || (
        <div className="ps-loading">
          {msgText('shell.noPublicModelsInstalled')}
          <LanguageSwitch />
        </div>
      )
    : portal
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        {studio && <Route path="packages/:selected?" element={manager} />}
        <Route path="build/*" element={view} />
        {studio && (
          <>
            <Route path="workshop/*" element={portal} />
            <Route path="live/*" element={portal} />
          </>
        )}
        <Route path="*" element={view} />
      </Routes>
    </Suspense>
  )
}
if (import.meta.env.PROD) enableRecovery()
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <HashRouter>
      <FeedbackScope>
        <PortalRoot />
        {!studio && import.meta.env.PROD && <ReleaseNotice />}
      </FeedbackScope>
    </HashRouter>
  </QueryClientProvider>,
)
if (location.protocol !== 'file:' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  const registry: unknown = import.meta.env.VITE_PARTSCOPE_CATALOG
  if (!studio && typeof registry === 'string' && registry && !navigator.serviceWorker.controller) {
    // The first page may have displayed images before the worker took control.
    const prefix = new URL('./objects/', registry).href
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      () => {
        // Resource Timing only lists completed requests. Images already in
        // flight at clients.claim() were also outside the worker's control.
        const covers = [
          ...performance.getEntriesByType('resource').map((e) => e.name),
          ...Array.from(document.images, (image) => image.currentSrc || image.src),
        ].filter((name) => name.startsWith(prefix) && /\.(webp|png|jpe?g)$/.test(name))
        navigator.serviceWorker.controller?.postMessage({ type: 'opened', covers })
      },
      { once: true },
    )
  }
  void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {})
}
