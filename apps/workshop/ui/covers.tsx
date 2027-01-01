import { $t } from '@partscope/i18n'
import React, { createContext, useContext, useMemo, useState } from 'react'

// Projects outlive installed packages. Resolve by identity and version, never by
// an archived project's old /assets/ or /thumb/ path.
type PhotoSource = { id: string; cover?: string }
const CatalogCovers = createContext(new Map<string, string | undefined>())

export function CoverSource({
  products = [],
  revision,
  children,
}: React.PropsWithChildren<{ products?: PhotoSource[]; revision?: string | number }>) {
  const covers = useMemo(() => new Map(products.map((p) => [p.id, p.cover])), [products, revision])
  return <CatalogCovers.Provider value={covers}>{children}</CatalogCovers.Provider>
}

export function useWorkCover(project: PhotoSource) {
  const catalog = useContext(CatalogCovers)
  return (
    catalog.get(project.id) ||
    (/^\/?api\/(projects|factory|crew|live)\//.test(project.cover || '') ? project.cover : '')
  )
}

export function useInstalledProject(id: string) {
  return useContext(CatalogCovers).has(id)
}

export function WorkPhoto({
  project,
  fallback = null,
  alt = '',
}: {
  project: PhotoSource
  fallback?: React.ReactNode
  alt?: string
}) {
  const src = useWorkCover(project)
  const [failed, setFailed] = useState('')
  return src && src !== failed ? (
    <img src={src} alt={$t(alt)} loading="lazy" onError={() => setFailed(src)} />
  ) : (
    fallback
  )
}
