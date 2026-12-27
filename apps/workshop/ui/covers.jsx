import { $t } from '@partscope/i18n'
import React, { createContext, useContext, useMemo, useState } from 'react'

// Projects outlive installed packages. Resolve by identity and version, never by
// an archived project's old /assets/ or /thumb/ path.
const CatalogCovers = createContext(new Map())

export function CoverSource({ products = [], revision, children }) {
  const covers = useMemo(
    () => new Map(products.map((p) => [p.id, p.cover])),
    [products, revision],
  )
  return <CatalogCovers.Provider value={covers}>{children}</CatalogCovers.Provider>
}

export function useWorkCover(project) {
  const catalog = useContext(CatalogCovers)
  return catalog.get(project.id) || (/^\/?api\/(projects|factory|crew|live)\//.test(project.cover || '') ? project.cover : '')
}

export function useInstalledProject(id) {
  return useContext(CatalogCovers).has(id)
}

export function WorkPhoto({ project, fallback = null, alt = '' }) {
  const src = useWorkCover(project)
  const [failed, setFailed] = useState('')
  return src && src !== failed
    ? <img src={src} alt={$t(alt)} loading="lazy" onError={() => setFailed(src)} />
    : fallback
}
